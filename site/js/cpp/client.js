// The page's side of C++: compiles files, and connects running programs to the
// ROS graph. Operations are the same as for Python; messages travel as bytes.
import { PyClient } from '../py/client.js';
import { parseRosArgs, paramsFromFile, checkEnclave } from '../engine/machine.js';
import { decode, encode } from '../engine/cdr.js';
import { basename, dirname } from '../engine/vfs.js';
import { FLAGS, LINK } from './toolchain.js';
import { headersFor } from './headers.js';
import { Lockstep } from '../engine/sched.js';
import { asset } from '../core/where.js';

// Two workers: one compiles, one runs. Both are started when first needed.
export class CppLink {
  constructor() {
    this.state = 'off';
    this.epoch = 0;
    this.onOps = null;
    this.onState = null;
    this.jobs = new Map();
    this.seq = 0;
    this.step = new Lockstep();
  }
  set(s, x) {
    this.state = s;
    this.onState?.(s, x, this.bytes);
  }
  get local() {
    return true;
  }
  get can() {
    return typeof WebAssembly === 'object' && typeof WebAssembly.Suspending === 'function';
  }
  tool(tool, args, files) {
    if (!this.b) {
      this.b = new Worker(asset('js/cpp/build-worker.js'), { type: 'module' });
      this.bytes = 0;
      this.set('loading', 0);
      this.b.onmessage = ({ data: d }) => {
        if (d.progress !== undefined) {
          this.bytes = d.bytes;
          this.set('loading', d.progress);
          return;
        }
        const j = this.jobs.get(d.id);
        this.jobs.delete(d.id);
        if (this.state !== 'ready' && d.r) this.set('ready');
        if (d.failed) {
          this.b.terminate();
          this.b = null;
          this.set('failed');
          j?.no(new Error(d.failed));
        } else j?.yes(d.r);
      };
      this.b.onerror = (e) => {
        this.b = null;
        this.set('failed');
        for (const j of this.jobs.values()) j.no(new Error(e.message || 'the compiler could not start'));
        this.jobs.clear();
      };
    }
    return new Promise((yes, no) => {
      const id = ++this.seq;
      this.jobs.set(id, { yes, no });
      this.b.postMessage({ id, tool, args, files });
    });
  }
  async start() {
    if (this.state !== 'ready') await this.tool(null);
  }
  send(m) {
    if (!this.r) {
      this.r = new Worker(asset('js/cpp/run-worker.js'), { type: 'module' });
      this.r.onmessage = ({ data }) => {
        this.last = performance.now();
        if (data.ops) this.onOps?.(data.ops);
        if (data.done) this.step.answer(data.done);
      };
    }
    this.step.ask();
    this.r.postMessage(m);
  }
  reset() {
    this.r?.postMessage({ t: 'reset' });
    this.step.clear();
  }
  // A program that never lets go of its worker can only be stopped with it.
  replace() {
    this.r?.terminate();
    this.r = null;
    this.step.clear();
  }
}
// The same without workers, for tests in Node.
export class CppDirect {
  constructor(tc, Host, opts) {
    this.tc = tc;
    this.can = true;
    this.state = 'ready';
    this.epoch = 0;
    this.host = new Host((o) => this.onOps?.([o]), opts);
    this.busy = 0;
  }
  get local() {
    return this.host.local;
  }
  async tool(...a) {
    this.busy++;
    try {
      return await this.tc.run(...a);
    } finally {
      this.busy--;
    }
  }
  async start() {}
  send(m) {
    this.host.handle(m);
  }
  reset() {
    this.host.progs.clear();
    this.host.waits.clear();
  }
  replace() {}
}

const MARK = '\x7fELF lab:';
let serial = 0;
const store = new Map(); // compiled programs, by the number in their file

export class CppClient extends PyClient {
  constructor(sys, link) {
    super(sys, link);
    link.onOps = (ops) => {
      if (!this.dead) this.ops(ops);
    };
    this.objects = new Map();
    sys.native = (n) => (this.is(n) ? (p) => this.exec(p, n) : null);
  }
  is(n) {
    return typeof n?.data === 'string' && n.data.startsWith(MARK);
  }
  dispose() {
    if (this.dead) return;
    this.jobs.clear();
    this.dead = true;
    this.link.reset();
  }

  // ---- compiling ----
  // Compiles sources and links them. Messages of the compiler go to `say`.
  async build(
    p,
    {
      sources,
      out,
      cwd,
      include = [],
      defines = [],
      std = 'c++20',
      extra = [],
      link = true,
      sanitize = null,
      test = false,
    },
  ) {
    if (!this.link.can)
      return {
        ok: false,
        err: 'C++ programs need a newer browser: Chrome or Edge 137, Firefox 153 or Safari 27.\n',
      };
    if (this.link.state === 'off') p.err('\x1b[2m[lab] Loading the C++ compiler for the first run…\x1b[0m\n');
    const T = this.sys.types;
    const abs = (f) => p.fs.abs(f, cwd);
    const texts = {};
    const walk = (d, deep) => {
      if (!p.fs.isDir(d)) return;
      for (const k of p.fs.ls(d)) {
        const q = `${d === '/' ? '' : d}/${k}`;
        if (p.fs.isDir(q)) {
          if (deep && !/^(build|install|log|\.git)$/.test(k)) walk(q, deep);
        } else if (/\.(h|hpp|hh|hxx|ipp|cpp|cc|cxx|c|inl)$/.test(k)) texts[q] = p.fs.node(q).data;
      }
    };
    for (const d of include) walk(abs(d), true);
    for (const s of sources) walk(dirname(abs(s)), false);
    for (const s of sources) if (p.fs.isFile(abs(s))) texts[abs(s)] = p.fs.read(abs(s));
    const gen = {};
    for (const [k, v] of Object.entries(headersFor(T, Object.values(texts)))) gen[`/gen/${k}`] = v;
    const objs = {};
    let err = ''; // With AddressSanitizer nothing is optimized, so no access is left out.
    const flags = [...FLAGS, '-std=c++20', sanitize === 'address' ? '-O0' : '-O1'];
    const pch = sanitize !== 'address' && !defines.length && !extra.some((x) => /^-[fmO]/.test(x));
    void std;
    for (const s of sources) {
      const f = abs(s);
      const c = f.endsWith('.c');
      const key = JSON.stringify([f, texts, extra, defines, include, sanitize === 'address']);
      let o = this.objects.get(key);
      if (!o) {
        const args = [
          ...flags.filter((x) => !c || !/^-std/.test(x)),
          ...(pch && !c ? ['-include-pch', '/n2r/rclcpp.pch'] : []),
          '-I/n2r/include',
          ...include.map((d) => `-I${abs(d)}`),
          '-I/gen',
          ...defines.map((d) => `-D${d}`),
          ...extra,
          '-c',
          f,
          '-o',
          '/out.o',
        ];
        const r = await this.work(p, this.link.tool(c ? 'clang' : 'clang++', args, { ...texts, ...gen }));
        o = { ok: r.ok, bytes: r.out['/out.o'], err: r.err };
        if (r.ok) {
          if (this.objects.size > 40) this.objects.clear();
          this.objects.set(key, o);
        }
      }
      err += tidy(o.err);
      if (!o.ok) return { ok: false, err, failed: s };
      objs[`/obj/${basename(f).replace(/\.\w+$/, '')}.${Object.keys(objs).length}.o`] = o.bytes;
    }
    if (!link) return { ok: true, err };
    if (
      !test &&
      !Object.values(objs).some(
        (b) => holds(b, '__main_argc_argv') || holds(b, '__main_void') || holds(b, '__original_main'),
      )
    )
      return {
        ok: false,
        err: `${err}/usr/bin/ld: /usr/lib/gcc/x86_64-linux-gnu/15/../../../x86_64-linux-gnu/Scrt1.o: in function \`_start':\n(.text+0x1b): undefined reference to \`main'\ncollect2: error: ld returned 1 exit status\n`,
        failed: 'link',
      };
    const r = await this.work(
      p,
      this.link.tool(
        'clang++',
        [
          ...LINK,
          ...Object.keys(objs),
          ...(test && !Object.values(texts).some((t) => /\bint\s+main\s*\(/.test(t))
            ? ['/n2r/gtest_main.o']
            : []),
          '/n2r/libn2r.a',
          '-o',
          '/a.out',
        ],
        objs,
      ),
    );
    if (!r.ok) return { ok: false, err: err + linkErrors(r.err), failed: 'link' };
    this.place(p.fs, out, { wasm: r.out['/a.out'], sanitize, sources: texts });
    return { ok: true, err };
  }
  // Waits for the compiler while the simulated clock goes on.
  async work(p, promise) {
    let done = false;
    promise.then(
      () => {
        done = true;
        this.sys.sched.woke = true;
      },
      () => {
        done = true;
        this.sys.sched.woke = true;
      },
    );
    while (!done) await Promise.race([p.sleep(60), promise.catch(() => {})]);
    return promise;
  }
  place(fs, path, prog) {
    const id = ++serial;
    store.set(id, prog);
    fs.mkdir(dirname(path), { parents: true });
    fs.write(path, `${MARK}${id}\n`, { exec: true });
    fs.node(path).big = prog.wasm.length;
  }

  // ---- running ----
  async exec(p, node, { debug = false } = {}) {
    const prog = store.get(Number(node.data.slice(MARK.length)));
    if (!prog) {
      p.err(`bash: ${p.argv[0]}: this program was built in an earlier session. Build it again.\n`);
      return 126;
    }
    if (!this.link.can) {
      p.err('C++ programs need a newer browser: Chrome or Edge 137, Firefox 153 or Safari 27.\n');
      return 126;
    }
    const args = p.argv.slice(1);
    const net = this.sys.netOf(p);
    const ra = parseRosArgs(args);
    const params = [];
    for (const f of ra.files) {
      const q = p.fs.abs(f, p.cwd);
      if (!p.fs.isFile(q)) {
        p.err(
          `[ERROR] [rcl]: Failed to parse global arguments\nterminate called after throwing an instance of 'rclcpp::exceptions::RCLInvalidROSArgsError'\n  what():  failed to initialize rcl: Couldn't parse params file: '--params-file ${f}'. Error: Error opening YAML file\n`,
        );
        return 134;
      }
      params.push(...paramsFromFile(p.fs.read(q), f));
    }
    params.push(...ra.params);
    if (net.secure) checkEnclave(p, net, ra);
    const clean = (s) => String(s).replace(/[\t\n]/g, ' ');
    const L = [
      `level\t${{ debug: 10, info: 20, warn: 30, error: 40, fatal: 50 }[ra.level] || 20}`,
      ...ra.remaps.map((r) => `remap\t${r.node || ''}\t${r.from}\t${r.to}`),
      ...params.map(({ node: n, name, value: v }) =>
        ['param', n || '', name, v.t, ...(Array.isArray(v.v) ? ['', ...v.v.map(clean)] : [clean(v.v)])].join(
          '\t',
        ),
      ),
    ];
    const env = {
      ...p.env,
      N2R_PACKAGES: this.sys
        .listPackages(p.env, p.fs)
        .map((n) => {
          const k = this.sys.findPackage(p.env, n, p.fs);
          return `${n}\t${k.prefix}`;
        })
        .join('\n'),
    };
    // The numbers of publishers and subscriptions begin with 1 in every program, so their types belong to it.
    const j = { p, net, nodes: new Map(), ents: new Map(), goals: new Map(), types: new Map() };
    this.jobs.set(p.pid, j);
    p.sanitize = prog.sanitize;
    if (this.link.local && !this.ticks)
      this.ticks = this.sys.sched.every(4, () => {
        if (this.jobs.size) this.link.send({ t: 'tick', now: this.sys.sched.now });
        else {
          this.ticks.cancel();
          this.ticks = null;
        }
      });
    p.cpp = true;
    p.onResume = () => {
      for (const x of j.queue?.splice(0) || []) this.send(x);
    };
    p.onSignal = (sig) => {
      this.send({ t: 'signal', pid: p.pid, sig });
      if (sig === 'SIGKILL') return false;
      this.watch(j);
      return true;
    };
    const done = new Promise((r) => {
      j.resolve = r;
    });
    p.defer(() => {
      if (this.jobs.has(p.pid)) {
        this.jobs.delete(p.pid);
        this.send({ t: 'kill', pid: p.pid });
      }
    });
    this.send({
      t: 'spawn',
      pid: p.pid,
      wasm: prog.wasm,
      argv: [p.argv[0], ...args],
      env,
      setup: L.join('\n'),
      epoch: Math.round(this.sys.sched.epoch),
      debug,
      threads: prog.sanitize === 'thread',
      memory: prog.sanitize === 'address',
      sources: prog.sources,
    });
    const code = await p.wait(done);
    if (code === 139 || code === 134 || code === 136)
      p.err(
        `${{ 139: 'Segmentation fault', 134: 'Aborted', 136: 'Floating point exception' }[code]} (core dumped)\n`,
      );
    return code;
  }
  watch(j) {
    if (!(this.link instanceof CppLink)) return;
    const t = performance.now();
    setTimeout(() => {
      if (!this.jobs.has(j.p.pid) || this.link.last > t) return;
      this.link.replace();
      for (const k of [...this.jobs.values()]) {
        k.p.err('Stopped: the program did not answer any more.\n');
        this.end(k, 137);
      }
    }, 2500);
  }

  send(m) {
    if (this.dead) return;
    const j = m.pid !== undefined && this.jobs.get(m.pid);
    if (j?.p?.held && !['kill', 'signal', 'wake'].includes(m.t)) {
      (j.queue ??= []).push(m);
      return;
    }
    const T = this.sys.types;
    const o = { t: m.t, pid: m.pid, now: this.sys.sched.now };
    const type = j?.types?.get(m.e);
    if (m.t === 'spawn') Object.assign(o, m);
    else if (m.t === 'graph') {
      if (!j?.graph) return;
      o.text = graphText(m.graph);
    } else if (m.t === 'param_set') {
      const { v, t } = m.value;
      o.text = [
        m.name,
        t,
        Array.isArray(v) ? '' : String(v),
        ...(Array.isArray(v) ? v.map(String) : []),
      ].join('\t');
    } else if (m.t === 'lc') o.text = m.name;
    else {
      const body = {
        msg: ['', m.msg],
        srv_req: ['_Request', m.req],
        srv_res: ['_Response', m.res],
        goal: ['_Goal', m.goal],
        feedback: ['_Feedback', m.msg],
        result: ['_Result', m.msg],
      }[m.t];
      if (body) {
        if (!type) return;
        o.data = encode(T, type + body[0], body[1]);
      }
    }
    for (const k of ['e', 'rid', 'gid', 'ok', 'status', 'id', 'value', 'sig'])
      if (m[k] !== undefined) o[k] = m[k];
    this.link.send(o);
  }
  op(o, j) {
    const T = this.sys.types;
    if (o.e !== undefined && o.type) {
      j.types.set(o.e, o.type);
      if (!T.has(o.type)) {
        j.p.err(`the type ${o.type} is not known in this terminal\n`);
        return;
      }
    }
    if (o.op === 'watch_graph') {
      j.graph = true;
      this.send({ t: 'graph', pid: j.p.pid, graph: this.snapshot(j) });
      return;
    }
    if (o.op === 'publish') {
      const e = j.ents.get(o.e);
      if (!e?.alive) return;
      j.p.busy += 0.01;
      this.local = j;
      e.publish(decode(T, e.type, o.data));
      this.local = null;
      return;
    }
    if (o.op === 'request') o.req = decode(T, `${j.types.get(o.e)}_Request`, o.data);
    else if (o.op === 'srv_res') o.res = decode(T, `${this.srvType(o.rid)}_Response`, o.data);
    else if (o.op === 'send_goal') o.goal = decode(T, `${j.types.get(o.e)}_Goal`, o.data);
    else if (o.op === 'feedback' || o.op === 'result') {
      const h = j.goals.get(o.gid);
      if (!h) return;
      o.msg = decode(
        T,
        `${h.type || h.server?.type || this.goalType.get(o.gid)}_${o.op === 'result' ? 'Result' : 'Feedback'}`,
        o.data,
      );
    }
    if (o.op === 'sub' && o.intra) {
      const n = j.nodes.get(o.n);
      const e = n.sub(
        o.topic,
        o.type,
        (msg) => {
          if (this.local === j) return;
          this.send({ t: 'msg', pid: j.p.pid, e: o.e, msg });
        },
        o.qos,
      );
      j.ents.set(o.e, e);
      return;
    }
    if (o.op === 'srv') {
      const n = j.nodes.get(o.n);
      const pid = j.p.pid;
      j.ents.set(
        o.e,
        n.serve(o.name, o.type, (req, done) => {
          const rid = ++this.rid;
          this.wait.set(rid, done);
          (this.rids ??= new Map()).set(rid, o.type);
          this.send({ t: 'srv_req', pid, e: o.e, rid, req });
        }),
      );
      return;
    }
    if (o.op === 'aserver') {
      const { type } = o;
      this.goalType ??= new Map();
      const old = this.sys.graph;
      void old;
      super.op(o, j);
      const w = this.goalType;
      const { set } = j.goals;
      if (!j.typed) {
        j.typed = true;
        j.goals.set = (k, v) => {
          w.set(k, type);
          return set.call(j.goals, k, v);
        };
      }
      return;
    }
    super.op(o, j);
    if (o.op === 'node') {
      const n = j.nodes.get(o.n);
      n.lang = 'cpp';
    }
  }
  srvType(rid) {
    const t = this.rids?.get(rid);
    this.rids?.delete(rid);
    return t;
  }
}
const graphText = (g) =>
  [
    ...g.nodes.map(([n, ns]) => `node\t${ns === '/' ? '' : ns}/${n}`),
    ...g.topics.map(([n, t, a, b]) => ['topic', n, a, b, ...t].join('\t')),
    ...g.services.map(([n]) => `service\t${n}`),
    ...g.actions.filter((a) => a[2]).map(([n]) => `action\t${n}`),
    '',
  ].join('\n');
const holds = (b, text) => {
  const t = new TextEncoder().encode(text);
  outer: for (let i = b.indexOf(t[0]); i >= 0; i = b.indexOf(t[0], i + 1)) {
    for (let k = 1; k < t.length; k++) if (b[i + k] !== t[k]) continue outer;
    return true;
  }
  return false;
};
// The linker says "wasm-ld"; people know these messages from g++.
const linkErrors = (s) =>
  s
    .replace(
      /^wasm-ld: error: \/obj\/([\w.-]+?)\.\d+\.o: undefined symbol: (.*)$/gm,
      (_, f, n) => `/usr/bin/ld: ${f}.o: undefined reference to \`${n}'`,
    )
    .replace(/^clang\+\+: error: linker command failed.*$/m, 'collect2: error: ld returned 1 exit status');

// ---- g++ on the command line ----
export async function gpp(p) {
  const a = p.argv.slice(1);
  const o = { sources: [], include: [], defines: [], extra: [], out: 'a.out', link: true, sanitize: null };
  if (!a.length) {
    p.err('g++: fatal error: no input files\ncompilation terminated.\n');
    return 1;
  }
  if (a[0] === '--version') {
    p.line('g++ (Ubuntu 15.2.0-4ubuntu4) 15.2.0\n[lab] In this lab, Clang 22 does the work of g++.');
    return 0;
  }
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const next = (k) => (x.length > k ? x.slice(k) : a[++i]);
    if (x === '-o') o.out = a[++i];
    else if (/^-I/.test(x)) o.include.push(next(2));
    else if (/^-D/.test(x)) o.defines.push(next(2));
    else if (x === '-c') o.link = false;
    else if (/^-fsanitize=/.test(x))
      o.sanitize = /thread/.test(x) ? 'thread' : /address/.test(x) ? 'address' : null;
    else if (/^-(std=|O|g|l|L|pthread|pedantic|march|fPIC)/.test(x)) {
      if (x === '-l' || x === '-L') i++;
    } else if (/^-[Wf]/.test(x)) o.extra.push(x);
    else if (x.startsWith('-')) {
      p.err(`g++: error: unrecognized command-line option '${x}'\n`);
      return 1;
    } else o.sources.push(x);
  }
  for (const s of o.sources)
    if (!p.fs.isFile(p.fs.abs(s, p.cwd))) {
      p.err(
        `g++: error: ${s}: No such file or directory\ng++: fatal error: no input files\ncompilation terminated.\n`,
      );
      return 1;
    }
  if (!o.sources.length) {
    p.err('g++: fatal error: no input files\ncompilation terminated.\n');
    return 1;
  }
  if (!p.sys.cpp) {
    p.err('C++ is not available in this session.\n');
    return 1;
  }
  const r = await p.sys.cpp.build(p, { ...o, out: p.fs.abs(o.out, p.cwd), cwd: p.cwd });
  if (r.err) p.err(shown(r.err, p));
  return r.ok ? 0 : 1;
}
// Shows file names the way they were given, and notes about our own files not at all.
// Notes that only list the insides of the standard library are left out.
export const tidy = (s) => {
  const out = [];
  let drop = false;
  for (const l of s.split('\n')) {
    const m = /^(\/?[^\s:|][^:]*):(\d+):(\d+): (\w+(?: error)?): /.exec(l);
    if (m) drop = m[4] === 'note' && /^\/(usr|n2r)\//.test(m[1]);
    else if (/^(In file included from|\d+ (warning|error)|gmake|compilation)/.test(l)) drop = false;
    if (!drop) out.push(l);
  }
  return out
    .join('\n')
    .replaceAll('/n2r/include/', '/opt/ros/lyrical/include/')
    .replaceAll('/gen/', '/opt/ros/lyrical/include/')
    .replace(/^In file included from <built-in>.*\n/gm, '');
};
export const shown = (s, p) =>
  s.replaceAll(`${p.cwd}/`, '').replace(/^\d+ (warnings?|errors?)( and \d+ errors?)? generated\.\n/gm, '');
