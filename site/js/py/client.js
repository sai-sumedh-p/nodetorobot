// The page's side of Python: turns operations from learners' programs into
// nodes, topics, services and timers in the graph, and sends events back.
import { Node, parseRosArgs, paramsFromFile, PREFIX, checkEnclave } from '../engine/machine.js';
import { LEVELS } from '../engine/graph.js';
import { bagsOf } from '../engine/cli2.js';
import { makeLifecycle } from '../engine/packages.js';
import { Lockstep } from '../engine/sched.js';
import { LOST, mb } from '../core/download.js';
import { asset } from '../core/where.js';
import { notFound, startOf } from '../engine/startscript.js';
import { imports } from './host.js';

// Runs CPython in a worker and restarts it if it stops answering.
export class WorkerLink {
  constructor(base) {
    this.base = base;
    this.w = null;
    this.state = 'off';
    this.replies = new Map();
    this.seq = 0;
    this.epoch = 0;
    this.onOps = null;
    this.onState = null;
    this.onCrash = null;
    this.step = new Lockstep();
  }

  start() {
    if (this.boot) return this.boot;
    const go = (n) =>
      this.begin().catch(async (e) => {
        this.w?.terminate();
        if (n > 1 || e.message.startsWith(LOST)) {
          this.set('failed');
          throw e;
        }
        await new Promise((r) => {
          setTimeout(r, 1500);
        });
        return go(n + 1);
      });
    this.boot = go(1);
    this.boot.catch(() => {
      this.boot = null;
    });
    return this.boot;
  }

  begin() {
    this.bytes = 0;
    this.set('loading', 0);
    return new Promise((resolve, reject) => {
      this.w = new Worker(asset('js/py/worker.js'), { type: 'module' });
      this.w.onmessage = (e) => {
        const m = e.data;
        this.last = performance.now();
        try {
          if (m.ready) {
            this.version = m.ready;
            this.set('ready');
            resolve();
          } else if (m.packageBytes !== undefined) {
            this.onState?.(m.packageBytes ? 'package' : this.state, this.part, m.packageBytes);
          } else if (m.progress) {
            this.bytes = m.bytes;
            if (this.state !== 'modules') this.set(this.state, m.progress);
          } else if (m.stage) this.set(m.stage, this.part);
          else if (m.ops) this.onOps?.(m.ops, m.ep);
          else if ('reply' in m) {
            this.replies.get(m.reply)?.(m.value);
            this.replies.delete(m.reply);
          } else if (m.failed) {
            if (this.state !== 'ready') reject(new Error(m.failed));
            else if (m.id !== undefined) {
              this.replies.get(m.id)?.({ error: m.failed });
              this.replies.delete(m.id);
            } else this.onCrash?.(m.failed, m.ep);
          }
        } finally {
          if (m.ops || 'reply' in m || (m.failed && this.state === 'ready')) this.step.answer();
        }
      };
      this.w.onerror = (e) => {
        reject(new Error(e.message || 'the Python worker could not start'));
      };
      this.w.postMessage({ t: 'boot', base: this.base });
    });
  }

  set(s, x) {
    this.state = s;
    this.part = x;
    this.onState?.(s, x, this.bytes);
  }
  send(m) {
    if (m.t !== 'speed') this.step.ask();
    this.w.postMessage(m);
  }
  special(m) {
    return new Promise((r) => {
      const id = ++this.seq;
      this.replies.set(id, r);
      this.send({ ...m, t: 'special', id });
    });
  }
  restart() {
    this.w?.terminate();
    this.boot = null;
    for (const r of this.replies.values()) r({ error: 'Python was restarted.' });
    this.replies.clear();
    this.step.clear();
    this.set('off');
  }
}

// The same interface without a worker, for tests in Node.
export class DirectLink {
  constructor(host) {
    this.host = host;
    this.state = 'ready';
    this.epoch = 0;
    this.onOps = null;
  }
  async start() {}
  async send(m) {
    if (m.t === 'spawn') await this.host.prepare(m);
    this.onOps?.(this.host.handle(m, m.now), m.ep);
  }
  async special(m) {
    await this.host.prepare(m);
    return this.host.special(m);
  }
  restart() {}
}

export class PyClient {
  constructor(sys, link) {
    this.sys = sys;
    this.link = link;
    this.jobs = new Map();
    this.synced = new Map();
    this.sentTypes = new Set();
    this.rid = 0;
    this.wait = new Map();
    // One Python serves every level that is opened. The number keeps answers
    // meant for a level that was left from reaching the next one.
    this.ep = ++link.epoch;
    this.dead = false;
    link.step?.join(sys.sched);
    link.onOps = (ops, ep) => {
      if (ep === this.ep) this.ops(ops);
    };
    link.onCrash = (msg, ep) => {
      if (ep !== undefined && ep !== this.ep) return;
      for (const j of this.jobs.values()) {
        j.p.err(`Python stopped: ${msg}\n`);
        this.end(j, 1);
      }
    };
    sys.on('change', () => {
      if (this.jobs.size && !this.dirty) {
        this.dirty = true;
        sys.sched.after(4, () => {
          this.dirty = false;
          for (const j of this.jobs.values())
            this.send({ t: 'graph', pid: j.p.pid, graph: this.snapshot(j) });
        });
      }
    });
  }

  // A program paused with Ctrl+Z gets its messages when it goes on.
  send(m) {
    if (this.dead) return null;
    const j = m.pid !== undefined && this.jobs.get(m.pid);
    if (j?.p?.held && m.t !== 'kill' && m.t !== 'signal') {
      (j.queue ??= []).push(m);
      return null;
    }
    if (j?.p) j.p.busy += 0.3;
    m.now = this.sys.sched.wallMs;
    m.ep = this.ep;
    return this.link.send(m);
  }

  // Stops this level's programs and clears its files out of Python.
  dispose() {
    if (this.dead) return;
    if (this.link.state === 'ready') {
      for (const pid of this.jobs.keys()) this.send({ t: 'kill', pid });
      if (this.synced.size) this.send({ t: 'files', files: {}, gone: [...this.synced.keys()] });
    }
    this.jobs.clear();
    this.synced.clear();
    this.dead = true;
  }

  async ready(p) {
    if (this.link.state === 'ready') return true;
    const { sched } = this.sys;
    let done = false;
    let failed = null;
    const boot = this.link.start().then(
      () => {
        done = true;
      },
      (e) => {
        done = true;
        failed = e;
      },
    );
    p?.err('\x1b[2m[lab] Starting Python. The first run takes a few seconds.\x1b[0m\n');
    // On a slow line, a line in the terminal counts along.
    const t0 = performance.now();
    let line = false;
    while (!done) {
      await (p ? p.wait(sched.sleep(50)) : sched.sleep(50));
      if (p && !done && performance.now() - t0 > 5000) {
        const s = this.link.state === 'modules' ? 'Starting it' : `Loading Python · ${mb(this.link.bytes)}`;
        if (s !== line) {
          p.err(`\r\x1b[2K\x1b[2m[lab] ${s}\x1b[0m`);
          line = s;
        }
      }
    }
    if (line) p.err('\r\x1b[2K');
    await boot;
    if (failed) {
      p?.err(
        `[lab] Python could not start: ${failed.message}. Check your connection or local server and run again.\n`,
      );
      return false;
    }
    this.synced.clear();
    this.sentTypes.clear();
    return true;
  }

  typesChanged() {
    this.sentTypes.clear();
  }

  // Sends changed files and new interface types before a program starts.
  sync(fs) {
    const T = this.sys.types;
    const defs = [];
    for (const [full, d] of T.map)
      if (!this.sentTypes.has(full)) {
        this.sentTypes.add(full);
        defs.push({
          full,
          pkg: d.pkg,
          kind: d.kind,
          name: d.name,
          part: /_(Request|Response|Goal|Result|Feedback)$/.test(full),
          builtin: T.builtin.has(full.replace(/_(Request|Response|Goal|Result|Feedback)$/, '')),
          fields: d.fields || [],
          consts: d.consts || [],
        });
      }
    if (defs.length) this.send({ t: 'define', defs });
    const now = new Map();
    const files = {};
    const gone = [];
    for (const f of [...fs.files(fs.home), ...fs.files('/tmp')]) {
      const d = fs.node(f).data;
      if (d.startsWith('\x7fELF') || d.startsWith('\x89MCAP')) continue;
      now.set(f, d);
      if (this.synced.get(f) !== d) files[f] = d;
    }
    for (const f of this.synced.keys()) if (!now.has(f)) gone.push(f);
    this.synced = now;
    if (Object.keys(files).length || gone.length) this.send({ t: 'files', files, gone });
  }

  base(p) {
    const env = p.env;
    const { sys } = this;
    const pk = {};
    const ifaces = [];
    const ros = (env.AMENT_PREFIX_PATH || '').includes(PREFIX);
    for (const n of sys.listPackages(env, p.fs)) {
      const k = sys.findPackage(env, n, p.fs);
      pk[n] = {
        share: k.share,
        prefix: k.prefix,
        ...(k.native?.settings ? { files: k.native.settings } : {}),
      };
      if ([...sys.types.map.keys()].some((t) => t.startsWith(`${n}/`))) ifaces.push(n);
    }
    const paths = [];
    for (const d of (env.PYTHONPATH || '').split(':')) {
      if (!d || !p.fs.isDir(d)) continue;
      paths.push(d);
    }
    return {
      pid: p.pid,
      env: { ...env },
      cwd: p.cwd,
      paths,
      ifaces,
      ros,
      packages: pk,
      prefixes: sys.prefixes(env),
      lacks: [...sys.missing]
        .filter((x) => x.startsWith(`${p.host}:py:`))
        .map((x) => x.slice(p.host.length + 4)),
    };
  }

  async run(p, path, args, code) {
    if (!(await this.ready(p))) return 1;
    const { sys } = this;
    let ra;
    const net = sys.netOf(p);
    const params = [];
    ra = parseRosArgs(args);
    for (const f of ra.files) {
      const q = p.fs.abs(f, p.cwd);
      if (!p.fs.isFile(q)) {
        p.err(
          `rclpy._rclpy_pybind11.RCLError: failed to initialize rcl: Couldn't parse params file: '--params-file ${f}'. Error: Error opening YAML file\n`,
        );
        return 1;
      }
      params.push(...paramsFromFile(p.fs.read(q), f));
    }
    params.push(...ra.params);
    if (net.secure) checkEnclave(p, net, ra);
    this.sync(p.fs);
    // Python knows the folders of the learner. A program from anywhere else is given to it on its own.
    if (path && !/^\/(home|tmp)\//.test(path))
      this.send({ t: 'files', files: { [path]: p.fs.read(path) }, gone: [] });
    const m = {
      t: 'spawn',
      ...this.base(p),
      argv: [path || '-c', ...args],
      path,
      code: code ?? null,
      source: path ? p.fs.read(path) : '',
      rosargs: { remaps: ra.remaps, params, level: ra.level ? LEVELS[ra.level] || 20 : null },
    };
    // A program of a package is started by a script that looks up its function first.
    const start = path && startOf(p.fs, m.source, m.paths);
    if (start && !start.module) {
      p.err(notFound(path, start.spec, start.name));
      return 1;
    }
    if (start) m.start = { ...start, path };
    // What the program and the files beside it import. Numpy is loaded only for those that need it, and
    // recordings travel to Python only if somebody wants to read them.
    const asks = (name) => {
      const re = imports(name);
      return (
        re.test(`${m.code || ''}\n${m.source}`) ||
        m.paths.some(
          (d) =>
            d.startsWith('/home') && p.fs.files(d).some((f) => f.endsWith('.py') && re.test(p.fs.read(f))),
        )
      );
    };
    if (asks('numpy') || asks('sensor_msgs_py')) m.source += '\nimport numpy\n';
    if (asks('rosbag2_py')) m.bags = bagsOf(p.fs, p.sys);
    const j = { p, net, nodes: new Map(), ents: new Map(), goals: new Map(), path };
    this.jobs.set(p.pid, j);
    p.python = true;
    p.onResume = () => {
      for (const x of j.queue?.splice(0) || []) this.send(x);
    };
    p.onSignal = (sig) => {
      if (sig === 'SIGKILL') {
        this.send({ t: 'kill', pid: p.pid });
        return false;
      }
      this.send({ t: 'signal', pid: p.pid, sig });
      this.watchdog(j);
      return true;
    };
    const done = new Promise((resolve) => {
      j.resolve = resolve;
    });
    p.defer(() => {
      if (this.jobs.has(p.pid)) {
        this.jobs.delete(p.pid);
        this.send({ t: 'kill', pid: p.pid });
      }
    });
    this.send({ ...m, graph: this.snapshot(j) });
    this.send({ t: 'graph', pid: p.pid, graph: this.snapshot(j) });
    return p.wait(done);
  }

  // A loop that never yields cannot see Ctrl+C, so the worker is replaced.
  watchdog(j) {
    if (!(this.link instanceof WorkerLink)) return;
    const t = performance.now();
    setTimeout(() => {
      if (!this.jobs.has(j.p.pid) || this.link.last > t) return;
      this.link.restart();
      this.synced.clear();
      this.sentTypes.clear();
      for (const k of [...this.jobs.values()]) {
        k.p.err('KeyboardInterrupt\n');
        this.end(k, 130);
      }
    }, 1200);
  }

  end(j, code) {
    this.jobs.delete(j.p.pid);
    this.sys.sched.woke = true;
    j.resolve(code);
  }

  async setup(dir, p) {
    if (!(await this.ready(p))) return { error: 'Python is not available.' };
    this.sync(p.fs);
    return this.link.special({
      kind: 'setup',
      ...this.base(p),
      argv: ['setup.py'],
      cwd: dir,
      path: `${dir}/setup.py`,
      rosargs: { remaps: [], params: [] },
    });
  }
  // Runs a file line by line for the view that steps through it.
  async trace(path, fs) {
    if (!(await this.ready(null))) return { error: 'Python is not available.', steps: [], texts: {} };
    this.sync(fs);
    return this.link.special({
      kind: 'trace',
      ...this.base({ pid: 0, env: { HOME: fs.home }, cwd: path.slice(0, path.lastIndexOf('/')), fs }),
      argv: [path],
      path,
      rosargs: { remaps: [], params: [] },
    });
  }
  async launch(file, p, given) {
    if (!(await this.ready(p))) return { error: 'Python is not available.' };
    this.sync(p.fs);
    const copy = file.startsWith('/home') || file.startsWith('/tmp') ? null : { [file]: p.fs.read(file) };
    if (copy) this.send({ t: 'files', files: copy, gone: [] });
    return this.link.special({
      kind: 'launch',
      ...this.base(p),
      argv: ['ros2'],
      path: file,
      given: { ...given },
      source: p.fs.read(file),
      rosargs: { remaps: [], params: [] },
    });
  }
  async test(dir, files, p) {
    const q = Object.create(p);
    q.cwd = dir;
    this.tests = null;
    const code = await this.run(
      Object.assign(q, { out() {}, err: (s) => p.err(s) }),
      null,
      [],
      `import pytest\nawait pytest._run(${JSON.stringify(files)})\n`,
    );
    return { tests: this.tests || [], code };
  }

  snapshot(j) {
    const g = this.sys.graph;
    const n = j.net;
    return {
      nodes: g.visibleNodes(n).map((x) => [x.name, x.ns]),
      topics: g.visibleTopics(n).map((t) => {
        const e = g.endpoints(t.name, n);
        return [t.name, t.types, e.pubs.length, e.subs.length];
      }),
      services: g.visibleServices(n).map((s) => [s.name, s.type]),
      actions: g
        .visibleActions(n)
        .map((a) => [a.name, a.type, g.parties(g.actions, a.name, n).servers.length > 0]),
    };
  }

  ops(list) {
    for (const o of list) {
      const j = this.jobs.get(o.pid);
      if (o.op === 'sleep') {
        this.sys.sched.after(o.ms, () => this.send({ t: 'wake', id: o.id }));
        continue;
      }
      if (j) this.op(o, j);
    }
  }

  op(o, j) {
    const { p } = j;
    const { sys } = this;
    const { sched } = sys;
    const pid = p.pid;
    const node = o.n === undefined ? null : j.nodes.get(o.n);
    const ent = j.ents.get(o.e);
    switch (o.op) {
      case 'out':
        if (o.err) p.err(o.s);
        else p.out(o.s);
        break;
      case 'exit':
        this.end(j, o.code);
        break;
      case 'file':
        if (p.fs.writable(o.path)) {
          p.fs.put(o.path, o.data);
          this.synced.set(o.path, o.data);
        }
        break;
      case 'input':
        (p.stdin ? p.stdin.readLine() : p.tty ? p.tty.readLine() : Promise.resolve(null)).then((v) => {
          if (this.jobs.has(pid)) this.send({ t: 'wake', id: o.id, value: v });
        });
        break;
      case 'node': {
        const n = new Node(sys, { name: o.name, ns: o.ns, proc: p, net: j.net, lang: 'py' });
        n.logLevel = 0;
        n.baseName = o.base;
        j.nodes.set(o.n, n);
        p.nodes.add(n);
        break;
      }
      case 'destroy':
        node?.destroy();
        j.nodes.delete(o.n);
        break;
      case 'params':
        node.onSet = (name, value, commit) => {
          const rid = ++this.rid;
          this.wait.set(rid, commit);
          this.send({ t: 'param_set', pid, e: o.e, rid, name, value });
          return 'async';
        };
        break;
      case 'param_res':
        this.wait.get(o.rid)?.({ ok: o.ok, reason: o.reason });
        this.wait.delete(o.rid);
        break;
      case 'declare':
      case 'param': {
        const old = node.params.get(o.name);
        node.params.set(o.name, { t: o.value.t, v: o.value.v ?? null, desc: o.desc || old?.desc || {} });
        node.event(old ? 'changed_parameters' : 'new_parameters', o.name);
        if (o.op === 'param') sys.emit('param', { node, name: o.name, value: o.value });
        break;
      }
      case 'pub':
        j.ents.set(o.e, node.pub(o.topic, o.type, o.qos));
        break;
      case 'events': {
        // The program wants to know who is connected, or that a message is late.
        ent.wants = new Set(o.kinds);
        ent.quiet = o.quiet;
        ent.onEvent = (kind, info) => {
          if (this.jobs.has(pid) && ent.wants.has(kind)) this.send({ t: 'event', pid, e: o.e, kind, info });
        };
        const there = [...ent.matched];
        ent.found = 0;
        for (const x of there) ent.matched.delete(x);
        for (const x of there) {
          ent.matched.add(x);
          sys.graph.met(ent, 1);
        }
        if (ent.wants.has('deadline') && o.deadline) {
          let seen = ent.count;
          let total = 0;
          const h = sched.every(o.deadline, () => {
            if (!ent.alive || !this.jobs.has(pid)) h.cancel();
            else if (ent.count && ent.count === seen)
              ent.onEvent('deadline', { total_count: ++total, total_count_change: 1 });
            seen = ent.count;
          });
        }
        break;
      }
      case 'publish':
        if (ent?.alive) ent.publish(sys.types.conform(ent.type, o.msg));
        break;
      case 'sub':
        j.ents.set(
          o.e,
          node.sub(o.topic, o.type, (msg) => this.send({ t: 'msg', pid, e: o.e, msg }), o.qos),
        );
        break;
      case 'timer': {
        ent?.cancel?.();
        const h = sched.every(
          Math.max(0.5, o.ms),
          () => this.jobs.has(pid) && this.send({ t: 'timer', pid, e: o.e }),
        );
        j.ents.set(o.e, h);
        p.defer(() => h.cancel());
        break;
      }
      case 'timer_cancel':
        ent?.cancel?.();
        break;
      case 'srv':
        j.ents.set(
          o.e,
          node.serve(o.name, o.type, (req, done) => {
            const rid = ++this.rid;
            this.wait.set(rid, done);
            this.send({ t: 'srv_req', pid, e: o.e, rid, req });
          }),
        );
        break;
      case 'srv_res':
        this.wait.get(o.rid)?.(o.res);
        this.wait.delete(o.rid);
        break;
      case 'client':
        j.ents.set(o.e, node.client(o.name, o.type));
        break;
      case 'request':
        ent.callCb(sys.types.conform(`${ent.type}_Request`, o.req), (res) =>
          this.send({ t: 'srv_res', pid, e: o.e, rid: o.rid, res }),
        );
        break;
      case 'aserver':
        j.ents.set(
          o.e,
          node.actionServer(o.name, o.type, {
            goal: (goal, h) => (answer) => {
              j.goals.set(h.id, h);
              this.wait.set(`g${h.id}`, answer);
              this.send({ t: 'goal', pid, e: o.e, gid: h.id, goal });
            },
            cancel: (h) => (go) => {
              this.wait.set(`c${h.id}`, go);
              this.send({ t: 'cancel', pid, e: o.e, gid: h.id });
            },
            execute() {},
          }),
        );
        break;
      case 'goal_res':
        this.wait.get(`g${o.gid}`)?.(o.ok);
        this.wait.delete(`g${o.gid}`);
        break;
      case 'cancel_res':
        this.wait.get(`c${o.gid}`)?.(o.ok);
        this.wait.delete(`c${o.gid}`);
        break;
      case 'feedback':
        j.goals.get(o.gid)?.feedback(o.msg);
        break;
      case 'result': {
        const h = j.goals.get(o.gid);
        j.goals.delete(o.gid);
        if (h) (({ 4: h.succeed, 5: h.canceled })[o.status] || h.abort)(o.msg);
        break;
      }
      case 'aclient':
        j.ents.set(o.e, node.actionClient(o.name, o.type));
        break;
      case 'send_goal': {
        let gid = '';
        const back = (t, x) => this.send({ t, pid, e: o.e, gid, ...x });
        ent.sendCb(sys.types.conform(`${ent.type}_Goal`, o.goal), {
          accepted: (h) => {
            gid = h?.id || '';
            if (h) j.goals.set(`s${gid}`, h);
            back('accepted', { rid: o.rid, ok: !!h });
          },
          feedback: (msg) => back('feedback', { msg }),
          result: (status, msg) =>
            back('result', { status, msg: sys.types.conform(`${ent.type}_Result`, msg || {}) }),
        });
        break;
      }
      case 'cancel':
        j.goals.get(`s${o.gid}`)?.cancel((ok) => this.send({ t: 'canceled', pid, e: o.e, gid: o.gid, ok }));
        break;
      case 'lifecycle': {
        const hook = (name, to) => () => (go) => {
          const rid = ++this.rid;
          this.wait.set(rid, go);
          this.send({ t: 'lc', pid, e: o.e, rid, name, from: node.state, to });
        };
        makeLifecycle(node, {
          configure: hook('configure', 'inactive'),
          activate: hook('activate', 'active'),
          deactivate: hook('deactivate', 'inactive'),
          cleanup: hook('cleanup', 'unconfigured'),
          shutdown: hook('shutdown', 'finalized'),
        });
        break;
      }
      case 'lc_res':
        this.wait.get(o.rid)?.(o.ok);
        this.wait.delete(o.rid);
        break;
      case 'drop':
        if (ent?.kind && ent.node) ent.node.drop(ent);
        j.ents.delete(o.e);
        break;
      case 'log': {
        const n = node || [...j.nodes.values()][0];
        if (n && o.name === n.logger) n.log(o.level, o.text);
        else {
          const c = { warn: '\x1b[33m', error: '\x1b[31m', fatal: '\x1b[31m' }[o.level];
          const l = `[${o.level.toUpperCase()}] [${sys.tstamp()}] [${o.name}]: ${o.text}`;
          p.err(c ? `${c}${l}\x1b[0m\n` : `${l}\n`);
        }
        break;
      }
      case 'cb':
        if (o.code) sys.emit('pycb', { p, file: o.code[0], first: o.code[1], last: o.code[2] });
        break;
      case 'tests':
        this.tests = o.tests;
        break;
      // Questions to a simulated part of the robot, answered later.
      case 'ask': {
        const back = (value) => {
          if (o.id && this.jobs.has(pid)) this.send({ t: 'wake', id: o.id, value });
        };
        const f = sys.answers?.[o.what];
        if (!f) {
          back(null);
          break;
        }
        Promise.resolve(
          f(o, j, (m) => {
            if (this.jobs.has(pid)) this.send({ pid, ...m });
          }),
        ).then(back, (e) => {
          sys.emit('fault', e);
          back(null);
        });
        break;
      }
      default:
        throw new Error(`unknown operation ${o.op}`);
    }
  }
}
