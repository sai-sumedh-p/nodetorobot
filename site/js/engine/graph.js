// The ROS graph: nodes, topics with QoS matching, services, actions and
// parameters. Discovery follows domain, host, middleware and security settings.
import { Emitter, hex, plural, rng } from './util.js';
import { YFloat, plain } from './yaml.js';

export const QOS = {
  default: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 10 },
  sensor: { reliability: 'best_effort', durability: 'volatile', history: 'keep_last', depth: 5 },
  latched: { reliability: 'reliable', durability: 'transient_local', history: 'keep_last', depth: 1 },
  params: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 1000 },
  rosout: { reliability: 'reliable', durability: 'transient_local', history: 'keep_last', depth: 1000 },
  tf: { reliability: 'reliable', durability: 'volatile', history: 'keep_last', depth: 100 },
};
export const qos = (q = {}) => ({
  ...QOS.default,
  deadline: Infinity,
  lifespan: Infinity,
  liveliness: 'automatic',
  lease: Infinity,
  ...(typeof q === 'number' ? { depth: q } : typeof q === 'string' ? QOS[q] : q),
});

// Request versus offered. Returns the policy that fails, or null.
export function qosClash(pub, sub) {
  if (pub.reliability === 'best_effort' && sub.reliability === 'reliable') return 'RELIABILITY';
  if (pub.durability === 'volatile' && sub.durability === 'transient_local') return 'DURABILITY';
  if (sub.deadline < pub.deadline) return 'DEADLINE';
  if (pub.liveliness === 'automatic' && sub.liveliness === 'manual_by_topic') return 'LIVELINESS';
  return null;
}

export const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, fatal: 50 };
const PARAM_SRVS = [
  ['describe_parameters', 'DescribeParameters'],
  ['get_parameter_types', 'GetParameterTypes'],
  ['get_parameters', 'GetParameters'],
  ['list_parameters', 'ListParameters'],
  ['set_parameters', 'SetParameters'],
  ['set_parameters_atomically', 'SetParametersAtomically'],
];
// rclcpp lets people change the quality of this publisher, but only at the start.
const PARAM_EVENTS = [
  ['depth', { t: 'integer', v: 1000 }],
  ['durability', { t: 'string', v: 'volatile' }],
  ['history', { t: 'string', v: 'keep_last' }],
  ['reliability', { t: 'string', v: 'reliable' }],
];
export const GOAL = {
  0: 'UNKNOWN',
  1: 'ACCEPTED',
  2: 'EXECUTING',
  3: 'CANCELING',
  4: 'SUCCEEDED',
  5: 'CANCELED',
  6: 'ABORTED',
};

export class Graph extends Emitter {
  constructor(sys) {
    super();
    this.sys = sys;
    this.nodes = new Set();
    this.topics = new Map(); // name -> { pubs:Set, subs:Set, count, last, times }
    this.services = new Map(); // name -> { servers:Set, clients:Set }
    this.actions = new Map(); // name -> { servers:Set, clients:Set }
    this.taps = new Map();
    this.warned = new Set();
    this.rand = rng(7);
    this.version = 0;
    this.loss = 0; // share of best-effort messages the network drops
  }

  changed() {
    this.version++;
    this.emit('change');
  }

  topic(name) {
    let t = this.topics.get(name);
    if (!t) {
      t = { name, pubs: new Set(), subs: new Set(), count: 0, last: -1e9, times: [] };
      this.topics.set(name, t);
    }
    return t;
  }

  slot(map, name) {
    let s = map.get(name);
    if (!s) {
      s = { name, servers: new Set(), clients: new Set() };
      map.set(name, s);
    }
    return s;
  }

  sees(a, b) {
    if (a.domain !== b.domain || a.rmw !== b.rmw) return false;
    if ((a.secure || null) !== (b.secure || null)) return false;
    if (a.host !== b.host) {
      if (a.range !== 'SUBNET' || b.range !== 'SUBNET') return false;
      if (!this.sys.linked(a.host, b.host)) return false;
    } else if (a.range === 'OFF' || b.range === 'OFF') return a.proc === b.proc;
    if (a.rmw === 'zenoh' && !this.sys.zenohReady(a.host, b.host)) return false;
    return true;
  }

  // Everything the CLI prints goes through these, so what a terminal can see
  // depends on that terminal's own environment.
  visibleNodes(net, { hidden = false } = {}) {
    return [...this.nodes]
      .filter((n) => this.sees(net, n.net) && (hidden || !n.hidden))
      .sort((a, b) => cmp(a.fq, b.fq));
  }

  visibleTopics(net, { hidden = false } = {}) {
    const out = new Map();
    out.set('/parameter_events', new Set(['rcl_interfaces/msg/ParameterEvent']));
    out.set('/rosout', new Set(['rcl_interfaces/msg/Log']));
    for (const t of this.topics.values()) {
      if (!hidden && isHidden(t.name)) continue;
      for (const e of [...t.pubs, ...t.subs]) {
        if (!this.sees(net, e.node.net)) continue;
        if (!out.has(t.name)) out.set(t.name, new Set());
        out.get(t.name).add(e.type);
      }
    }
    return [...out].map(([name, types]) => ({ name, types: [...types] })).sort((a, b) => cmp(a.name, b.name));
  }

  endpoints(name, net) {
    const t = this.topics.get(name);
    const f = (s) => [...(s || [])].filter((e) => this.sees(net, e.node.net));
    return { pubs: f(t?.pubs), subs: f(t?.subs) };
  }

  visibleServices(net, { hidden = false } = {}) {
    const out = new Map();
    for (const s of this.services.values()) {
      if (!hidden && isHidden(s.name)) continue;
      for (const e of s.servers) if (this.sees(net, e.node.net)) out.set(s.name, e.type);
    }
    return [...out].map(([name, type]) => ({ name, type })).sort((a, b) => cmp(a.name, b.name));
  }

  visibleActions(net) {
    const out = new Map();
    for (const a of this.actions.values())
      for (const e of [...a.servers, ...a.clients]) if (this.sees(net, e.node.net)) out.set(a.name, e.type);
    return [...out].map(([name, type]) => ({ name, type })).sort((a, b) => cmp(a.name, b.name));
  }

  parties(map, name, net) {
    const s = map.get(name);
    const f = (set) => [...(set || [])].filter((e) => this.sees(net, e.node.net));
    return { servers: f(s?.servers), clients: f(s?.clients) };
  }

  rematch(name) {
    const t = this.topics.get(name);
    if (!t) return;
    for (const s of t.subs)
      for (const p of s.matched)
        if (!p.alive) {
          s.matched.delete(p);
          this.met(s, -1);
        }
    for (const p of t.pubs) {
      const next = new Set();
      for (const s of t.subs) {
        if (p.type !== s.type || !this.sees(p.node.net, s.node.net)) continue;
        const clash = qosClash(p.qos, s.qos);
        if (clash) {
          this.warnClash(p, s, clash);
          continue;
        }
        next.add(s);
        if (
          !p.matched.has(s) &&
          p.qos.durability === 'transient_local' &&
          s.qos.durability === 'transient_local' &&
          s.qos.reliability !== 'best_effort' // like DDS: old messages only come to reliable subscribers
        ) {
          for (const m of p.kept.slice(-s.qos.depth))
            // Log messages live for ten seconds.
            if (p.topic !== '/rosout' || this.sys.sched.wallMs - m.t < 10000) this.deliver(p, s, m);
        }
        if (!s.matched.has(p)) {
          s.matched.add(p);
          this.met(s, 1);
        }
      }
      const was = p.matched;
      p.matched = next;
      for (const s of next) if (!was.has(s)) this.met(p, 1);
      for (const s of was)
        if (!next.has(s)) {
          s.matched.delete(p);
          this.met(p, -1);
        }
    }
  }

  /** Tells a program that a publisher or subscription has found somebody, or has lost somebody. */
  met(e, d) {
    if (d > 0) e.found = (e.found || 0) + 1;
    e.onEvent?.('matched', {
      total_count: e.found || 0,
      total_count_change: Math.max(d, 0),
      current_count: e.matched.size,
      current_count_change: d,
    });
    if (e.kind === 'sub')
      e.onEvent?.('liveliness', {
        alive_count: e.matched.size,
        not_alive_count: 0,
        alive_count_change: d,
        not_alive_count_change: 0,
      });
  }
  /** A clash of the settings. A program that wants to know it itself gets no warning in its log. */
  clash(e, policy, text) {
    e.clashes = (e.clashes || 0) + 1;
    const info = { total_count: e.clashes, total_count_change: 1, last_policy_kind: policy };
    if (e.wants?.has('incompatible_qos')) e.onEvent('incompatible_qos', info);
    else if (!e.quiet) e.node.log('warn', text);
  }

  warnClash(p, s, policy) {
    const key = `${p.gid}|${s.gid}`;
    if (this.warned.has(key)) return;
    this.warned.add(key);
    this.sys.sched.after(20, () => {
      const nm = (n) => (n.lang === 'cpp' ? `${policy}_QOS_POLICY` : policy);
      if (p.alive && !p.node.hidden)
        this.clash(
          p,
          policy,
          `New subscription discovered on topic '${p.topic}', requesting incompatible QoS. No messages will be sent to it. Last incompatible policy: ${nm(p.node)}`,
        );
      if (s.alive)
        this.clash(
          s,
          policy,
          `New publisher discovered on topic '${s.topic}', offering incompatible QoS. No messages will be received from it. Last incompatible policy: ${nm(s.node)}`,
        );
    });
  }

  deliver(p, s, m) {
    if (this.loss && s.qos.reliability === 'best_effort' && this.rand() < this.loss) return;
    const t = Math.max(this.sys.sched.now + 0.2 + this.rand() * 0.5, (s.nextAt || 0) + 0.002);
    s.nextAt = t;
    this.sys.sched.at(t, () => {
      if (!s.alive) return;
      s.count++;
      s.cb(m.msg, { stamp: m.t, size: m.size, pub: p });
    });
  }

  publish(p, msg) {
    if (this.sys.types.has(p.type)) this.sys.types.complete(p.type, msg);
    if (!p.alive) return;
    const now = this.sys.sched.now;
    const t = this.topic(p.topic);
    p.count++;
    t.count++;
    t.last = now;
    t.times.push(now);
    if (t.times.length > 60) t.times.shift();
    const m = { msg, t: this.sys.sched.wallMs };
    if (p.qos.durability === 'transient_local') {
      p.kept.push(m);
      if (p.kept.length > p.qos.depth) p.kept.shift();
    }
    for (const s of p.matched) this.deliver(p, s, m);
    const taps = this.taps.get(p.topic);
    if (taps) for (const fn of [...taps]) fn(msg, p);
    this.emit('pub', p);
  }

  // Silent observers, used by the page itself. They never appear in the graph.
  tap(name, fn) {
    if (!this.taps.has(name)) this.taps.set(name, new Set());
    this.taps.get(name).add(fn);
    return () => this.taps.get(name)?.delete(fn);
  }

  rate(name) {
    const t = this.topics.get(name);
    if (!t || t.times.length < 3 || this.sys.sched.now - t.last > 2500) return 0;
    const span = t.times[t.times.length - 1] - t.times[0];
    return span > 0 ? ((t.times.length - 1) * 1000) / span : 0;
  }
}

export const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const isHidden = (n) => n.split('/').some((p) => p.startsWith('_'));

export class Node {
  constructor(
    sys,
    {
      name,
      ns = '/',
      proc = null,
      remaps = [],
      overrides = [],
      net = {},
      hidden = false,
      lang = 'cpp',
      logLevel = 'info',
      bare = false,
    },
  ) {
    this.sys = sys;
    this.g = sys.graph;
    this.lang = lang;
    this.proc = proc;
    this.remaps = remaps;
    let nm = name;
    let space = ns;
    for (const r of remaps) {
      if (r.node && r.node !== name) continue;
      if (r.from === '__node' || r.from === '__name') nm = r.to;
      if (r.from === '__ns') space = r.to;
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nm))
      throw new NameError(
        `Invalid node name: node name must not contain characters other than alphanumerics or '_':\n  '${nm}'\n   ${' '.repeat(Math.max(0, nm.search(/[^A-Za-z0-9_]/)))}^`,
      );
    if (!space.startsWith('/')) space = `/${space}`;
    this.baseName = name;
    this.name = nm;
    this.ns = space.length > 1 ? space.replace(/\/$/, '') : '/';
    this.fq = this.ns === '/' ? `/${nm}` : `${this.ns}/${nm}`;
    this.logger = this.ns === '/' ? nm : `${this.ns.slice(1).replace(/\//g, '.')}.${nm}`;
    this.hidden = hidden || nm.startsWith('_');
    this.net = { domain: 0, host: 'laptop', range: 'SUBNET', rmw: 'dds', secure: null, ...net, proc };
    this.alive = true;
    this.pubs = new Set();
    this.subs = new Set();
    this.servers = new Set();
    this.clients = new Set();
    this.actionServers = new Set();
    this.actionClients = new Set();
    this.timers = new Set();
    this.params = new Map();
    this.overrides = overrides;
    this.onSet = null;
    this.logLevel = LEVELS[logLevel] ?? 20;
    this.born = sys.sched.now;
    this.g.nodes.add(this);
    if (!bare) {
      this.evPub = this.pub('/parameter_events', 'rcl_interfaces/msg/ParameterEvent', 'params');
      if (!this.hidden) {
        this.outPub = this.pub('/rosout', 'rcl_interfaces/msg/Log', 'rosout');
        for (const [s, t] of PARAM_SRVS)
          this.serve(`~/${s}`, `rcl_interfaces/srv/${t}`, (req, done) => this.paramService(t, req, done));
        this.serve(
          '~/get_type_description',
          'type_description_interfaces/srv/GetTypeDescription',
          (req, done) => done({ successful: false, failure_reason: 'Not part of this simulation' }),
        );
        if (lang === 'cpp')
          for (const [k, v] of PARAM_EVENTS)
            this.declare(`qos_overrides./parameter_events.publisher.${k}`, v, { read_only: true });
        this.declare(
          'start_type_description_service',
          { t: 'bool', v: true },
          {
            read_only: true,
            description: lang === 'py' ? 'If enabled, start the ~/get_type_description service.' : '',
          },
        );
        this.declare('use_sim_time', { t: 'bool', v: false });
      }
    }
    this.g.changed();
  }

  // ---- names ----
  expand(name) {
    if (name.startsWith('/')) return name;
    if (name === '~') return this.fq;
    if (name.startsWith('~/')) return `${this.fq}/${name.slice(2)}`;
    return this.ns === '/' ? `/${name}` : `${this.ns}/${name}`;
  }

  resolve(name) {
    const bad = badName(name);
    if (bad) throw new NameError(bad);
    const full = this.expand(name);
    for (const r of this.remaps) {
      if (r.from.startsWith('__') || (r.node && r.node !== this.baseName && r.node !== this.name)) continue;
      const from = r.from.startsWith('rostopic://') ? r.from.slice(11) : r.from;
      if (this.expand(from) === full) return this.expand(r.to);
    }
    return full;
  }

  // ---- topics ----
  pub(topic, type, q) {
    const e = {
      kind: 'pub',
      node: this,
      topic: this.resolve(topic),
      type,
      qos: qos(q),
      alive: true,
      count: 0,
      kept: [],
      matched: new Set(),
      gid: gid(this.g.rand),
    };
    e.publish = (msg) => this.g.publish(e, msg);
    this.pubs.add(e);
    this.g.topic(e.topic).pubs.add(e);
    this.g.rematch(e.topic);
    this.g.changed();
    return e;
  }

  sub(topic, type, cb, q) {
    const e = {
      kind: 'sub',
      node: this,
      topic: this.resolve(topic),
      type,
      qos: qos(q),
      alive: true,
      count: 0,
      cb,
      matched: new Set(),
      gid: gid(this.g.rand),
    };
    this.subs.add(e);
    this.g.topic(e.topic).subs.add(e);
    this.g.rematch(e.topic);
    this.g.changed();
    return e;
  }

  drop(e) {
    if (!e || !e.alive) return;
    e.alive = false;
    if (e.kind === 'pub' || e.kind === 'sub') {
      const t = this.g.topics.get(e.topic);
      const own = e.kind === 'pub' ? 'pubs' : 'subs';
      this[own].delete(e);
      if (t) {
        t[own].delete(e);
        this.g.rematch(e.topic);
        if (e.kind === 'pub') for (const s of e.matched) s.matched.delete(e);
        if (!t.pubs.size && !t.subs.size) this.g.topics.delete(e.topic);
      }
    } else {
      const [map, own, side] = {
        server: [this.g.services, 'servers', 'servers'],
        client: [this.g.services, 'clients', 'clients'],
        aserver: [this.g.actions, 'actionServers', 'servers'],
        aclient: [this.g.actions, 'actionClients', 'clients'],
      }[e.kind];
      this[own].delete(e);
      const s = map.get(e.name);
      if (s) {
        s[side].delete(e);
        if (!s.servers.size && !s.clients.size) map.delete(e.name);
      }
    }
    this.g.changed();
  }

  // ---- services ----
  serve(name, type, handler) {
    const e = {
      kind: 'server',
      node: this,
      name: this.resolve(name),
      type,
      handler,
      alive: true,
      gid: gid(this.g.rand),
      calls: 0,
    };
    this.servers.add(e);
    this.g.slot(this.g.services, e.name).servers.add(e);
    this.g.changed();
    return e;
  }

  client(name, type) {
    const g = this.g;
    const e = {
      kind: 'client',
      node: this,
      name: this.resolve(name),
      type,
      alive: true,
      gid: gid(this.g.rand),
      seq: 0,
    };
    e.server = () =>
      [...(g.services.get(e.name)?.servers || [])].find(
        (s) => s.type === e.type && g.sees(this.net, s.node.net),
      ) || null;
    e.ready = () => !!e.server();
    e.callCb = (req, cb) => {
      const srv = e.server();
      const seq = ++e.seq;
      if (!srv) return seq;
      srv.calls++;
      this.sys.sched.after(0.5, () => {
        if (!srv.alive) return;
        g.emit('call', { client: e, server: srv, req });
        srv.handler(
          req,
          (res) =>
            this.sys.sched.after(0.5, () => {
              g.emit('reply', { client: e, server: srv, req, res });
              if (e.alive) cb(res);
            }),
          { client: e, seq },
        );
      });
      return seq;
    };
    e.call = (req) =>
      new Promise((resolve) =>
        e.callCb(req, (res) => {
          this.sys.sched.woke = true;
          resolve(res);
        }),
      );
    this.clients.add(e);
    g.slot(g.services, e.name).clients.add(e);
    g.changed();
    return e;
  }

  // ---- actions ----
  // hooks: { goal(goal) -> bool, cancel(handle) -> bool, execute(handle) }
  actionServer(name, type, hooks) {
    const e = {
      kind: 'aserver',
      node: this,
      name: this.resolve(name),
      type,
      hooks,
      alive: true,
      goals: new Map(),
    };
    this.actionServers.add(e);
    this.g.slot(this.g.actions, e.name).servers.add(e);
    this.g.changed();
    return e;
  }

  actionClient(name, type) {
    const g = this.g;
    const { sched } = this.sys;
    const e = { kind: 'aclient', node: this, name: this.resolve(name), type, alive: true };
    e.server = () =>
      [...(g.actions.get(e.name)?.servers || [])].find(
        (s) => s.type === e.type && g.sees(this.net, s.node.net),
      ) || null;
    e.ready = () => !!e.server();
    // cbs: { accepted(handle|null), feedback(msg), result(status, msg) }
    e.sendCb = (goal, cbs) => {
      const srv = e.server();
      if (!srv) return;
      sched.after(1, () => {
        if (!srv.alive) return;
        const id = hex(32, g.rand);
        const done = (status, result) => {
          if (h.finished) return;
          h.finished = true;
          h.status = status;
          h.result = result;
          srv.goals.delete(id);
          g.emit('action', { phase: 'result', server: srv, client: e, id, status, result });
          sched.after(0.8, () => {
            if (e.alive) cbs.result?.(status, result);
          });
        };
        const h = {
          id,
          goal,
          status: 1,
          server: srv,
          client: e,
          finished: false,
          canceling: false,
          feedback: (fb) => {
            if (!h.finished) {
              h.fb = fb;
              g.emit('action', { phase: 'feedback', server: srv, client: e, id, feedback: fb });
              sched.after(0.5, () => {
                if (e.alive) cbs.feedback?.(fb);
              });
            }
          },
          succeed: (r) => done(4, r),
          canceled: (r) => done(5, r),
          abort: (r) => done(6, r),
          cancel: (cb) =>
            sched.after(1, () => {
              const ok = !h.finished && (srv.hooks.cancel ? srv.hooks.cancel(h) : true);
              const go = (yes) => {
                if (yes && !h.finished) {
                  h.canceling = true;
                  h.status = 3;
                  h.onCancel?.();
                }
                cb?.(yes);
              };
              if (typeof ok === 'function') ok(go);
              else go(ok);
            }),
        };
        const answer = (yes) => {
          g.emit('action', { phase: yes ? 'accepted' : 'rejected', server: srv, client: e, id, goal });
          sched.after(0.5, () => {
            if (e.alive) cbs.accepted?.(yes ? h : null);
          });
          if (yes) {
            srv.goals.set(id, h);
            h.status = 2;
            sched.after(1, () => srv.alive && srv.hooks.execute(h));
          }
        };
        const v = srv.hooks.goal ? srv.hooks.goal(goal, h) : true;
        if (typeof v === 'function') v(answer);
        else answer(v !== false);
      });
    };
    this.actionClients.add(e);
    g.slot(g.actions, e.name).clients.add(e);
    g.changed();
    return e;
  }

  // ---- timers ----
  timer(ms, fn) {
    const h = this.sys.sched.every(ms, () => {
      if (this.alive) fn();
    });
    this.timers.add(h);
    return h;
  }

  // ---- parameters ----
  declare(name, value, desc = {}) {
    if (this.params.has(name)) throw new ParamError(`parameter '${name}' has already been declared`);
    const d = { read_only: false, dynamic: false, ...desc };
    let v = value;
    for (const o of this.overrides) {
      if (o.name !== name || !matchNode(o.node, this)) continue;
      if (!d.dynamic && value.t !== 'not set' && o.value.t !== value.t) {
        const e = new ParamError(
          `parameter '${name}' has invalid type: Wrong parameter type, parameter {${name}} is of type {${value.t}}, setting it to {${o.value.t}} is not allowed.`,
        );
        e.param = name;
        e.want = value.t;
        e.got = o.value;
        this.lastParamError = e;
        throw e;
      }
      v = o.value;
    }
    const bad = rangeError(name, v, d);
    if (bad) throw new ParamError(bad);
    this.params.set(name, { ...v, desc: d });
    this.event('new_parameters', name);
    return v.v;
  }

  get(name) {
    return this.params.get(name)?.v;
  }

  // Resolves to { ok, reason }.
  setParam(name, value) {
    return new Promise((resolve) =>
      this.setParamCb(name, value, (r) => {
        this.sys.sched.woke = true;
        resolve(r);
      }),
    );
  }

  setParamCb(name, value, cb) {
    const p = this.params.get(name);
    if (!p) {
      cb({ ok: false, reason: `parameter '${name}' cannot be set because it was not declared` });
      return;
    }
    if (p.desc.read_only) {
      cb({
        ok: false,
        reason:
          this.lang === 'cpp'
            ? `parameter '${name}' cannot be set because it is read-only`
            : `Trying to set a read-only parameter: ${name}.`,
      });
      return;
    }
    if (!p.desc.dynamic && p.t !== 'not set' && value.t !== p.t) {
      cb({
        ok: false,
        reason:
          this.lang === 'cpp'
            ? `Wrong parameter type, parameter {${name}} is of type {${p.t}}, setting it to {${value.t}} is not allowed.`
            : `Wrong parameter type, expected 'Type.${pyParamType(p.t)}' got 'Type.${pyParamType(value.t)}'`,
      });
      return;
    }
    const bad = rangeError(name, value, p.desc);
    if (bad) {
      cb({ ok: false, reason: bad });
      return;
    }
    const commit = (r) => {
      if (r && r.ok === false) {
        cb({ ok: false, reason: r.reason || '' });
        return;
      }
      Object.assign(p, value);
      this.event('changed_parameters', name);
      this.g.emit('param', { node: this, name, value });
      cb({ ok: true, reason: '' });
    };
    const r = this.onSet ? this.onSet(name, value, commit) : null;
    if (r !== 'async') commit(r);
  }

  event(field, name) {
    if (!this.evPub) return;
    const ev = this.sys.types.create('rcl_interfaces/msg/ParameterEvent');
    ev.stamp = this.sys.sched.stamp();
    ev.node = this.fq;
    ev[field] = [{ name, value: toWire(this.params.get(name)) }];
    this.evPub.publish(ev);
  }

  paramService(kind, req, done) {
    if (kind === 'GetParameters') done({ values: req.names.map((n) => toWire(this.params.get(n))) });
    else if (kind === 'ListParameters')
      done({ result: { names: [...this.params.keys()].sort(), prefixes: [] } });
    else if (kind === 'GetParameterTypes')
      done({ types: req.names.map((n) => toWire(this.params.get(n)).type) });
    else if (kind === 'DescribeParameters')
      done({
        descriptors: req.names.map((n) => ({
          ...this.sys.types.create('rcl_interfaces/msg/ParameterDescriptor'),
          name: n,
          type: toWire(this.params.get(n)).type,
          description: this.params.get(n)?.desc.description || '',
        })),
      });
    else {
      const list = req.parameters;
      const out = [];
      const step = (i) => {
        if (i === list.length) {
          done(
            kind === 'SetParameters'
              ? { results: out }
              : { result: out.find((r) => !r.successful) || { successful: true, reason: '' } },
          );
          return;
        }
        this.setParamCb(list[i].name, fromWire(list[i].value), (r) => {
          out.push({ successful: r.ok, reason: r.reason });
          step(i + 1);
        });
      };
      step(0);
    }
  }

  // ---- logging ----
  log(level, text) {
    const n = LEVELS[level];
    if (n < this.logLevel || !this.alive) return;
    const st = this.sys.sched.stamp();
    const line = `[${level.toUpperCase()}] [${st.sec}.${String(st.nanosec).padStart(9, '0')}] [${this.logger}]: ${text}`;
    const c = { debug: '\x1b[32m', warn: '\x1b[33m', error: '\x1b[31m', fatal: '\x1b[31m' }[level];
    this.proc?.err(c ? `${c}${line}\x1b[0m\n` : `${line}\n`);
    this.outPub?.publish({
      stamp: st,
      level: n,
      name: this.logger,
      msg: text,
      file: '',
      function: '',
      line: 0,
    });
    this.g.emit('log', { node: this, level, text });
  }

  destroy() {
    if (!this.alive) return;
    for (const t of this.timers) t.cancel();
    for (const e of [
      ...this.pubs,
      ...this.subs,
      ...this.servers,
      ...this.clients,
      ...this.actionServers,
      ...this.actionClients,
    ])
      this.drop(e);
    this.alive = false;
    this.g.nodes.delete(this);
    this.g.changed();
  }
}

export class NameError extends Error {}
export class ParamError extends Error {}

function badName(n) {
  if (!n) return "Invalid topic name: topic name must not be empty string:\n  ''\n   ^";
  const at = (msg, i) => `Invalid topic name: ${msg}:\n  '${n}'\n   ${' '.repeat(i)}^`;
  const m = /[^A-Za-z0-9_/~{}]/.exec(n);
  if (m)
    return at(
      "topic name must not contain characters other than alphanumerics, '_', '~', '{', or '}'",
      m.index,
    );
  if (n.length > 1 && n.endsWith('/'))
    return at('topic name must not end with a forward slash', n.length - 1);
  const d = /(^|\/)[0-9]/.exec(n);
  if (d) return at('topic name token must not start with a number', d.index + d[0].length - 1);
  if (n.includes('//')) return at("topic name must not contain repeated '/'", n.indexOf('//') + 1);
  return null;
}

const matchNode = (pat, node) => {
  if (!pat || pat === '/**') return true;
  const p = pat.startsWith('/') ? pat : `/${pat}`;
  if (p === node.fq || pat === node.name || pat === node.baseName) return true;
  if (p.includes('*'))
    return new RegExp(
      `^${p
        .replace(/\*\*/g, '\u0001')
        .replace(/\*/g, '[^/]*')
        .replace(/\u0001/g, '.*')}$`,
    ).test(node.fq);
  return false;
};

function rangeError(name, v, d) {
  const r = v.t === 'integer' ? d.int_range : v.t === 'double' ? d.float_range : null;
  if (!r) return null;
  if (v.v < r[0] || v.v > r[1])
    return `Parameter {${name}} doesn't comply with ${v.t === 'integer' ? 'integer' : 'floating point'} range.`;
  return null;
}

const gid = (r) => {
  let s = '01.0f';
  for (let i = 0; i < 14; i++) s += `.${hex(2, r)}`;
  return s;
};

// ---- parameter values: { t: type name, v: JS value } ----
const WIRE = {
  'not set': 0,
  bool: 1,
  integer: 2,
  double: 3,
  string: 4,
  byte_array: 5,
  bool_array: 6,
  integer_array: 7,
  double_array: 8,
  string_array: 9,
};
const FIELD = {
  1: 'bool_value',
  2: 'integer_value',
  3: 'double_value',
  4: 'string_value',
  5: 'byte_array_value',
  6: 'bool_array_value',
  7: 'integer_array_value',
  8: 'double_array_value',
  9: 'string_array_value',
};
export const pyParamType = (t) =>
  ({ 'not set': 'NOT_SET', bool: 'BOOL', integer: 'INTEGER', double: 'DOUBLE', string: 'STRING' })[t] ||
  t.toUpperCase();
export function toWire(p) {
  const w = {
    type: 0,
    bool_value: false,
    integer_value: 0,
    double_value: 0,
    string_value: '',
    byte_array_value: [],
    bool_array_value: [],
    integer_array_value: [],
    double_array_value: [],
    string_array_value: [],
  };
  if (!p || p.t === 'not set') return w;
  w.type = WIRE[p.t];
  w[FIELD[w.type]] = p.v;
  return w;
}
export function fromWire(w) {
  const t = Object.keys(WIRE).find((k) => WIRE[k] === w.type) || 'not set';
  return { t, v: w.type ? w[FIELD[w.type]] : null };
}

// From a typed YAML value.
export function toParam(v) {
  if (v instanceof YFloat) return { t: 'double', v: v.v };
  if (typeof v === 'boolean') return { t: 'bool', v };
  if (typeof v === 'number') return { t: 'integer', v };
  if (typeof v === 'string') return { t: 'string', v };
  if (Array.isArray(v)) {
    if (!v.length) return { t: 'string_array', v: [] };
    const kinds = new Set(v.map((x) => toParam(x).t));
    if (kinds.size > 1)
      throw new ParamError(`Sequence should be of same type. Value type '${[...kinds][1]}' do not belong`);
    return { t: `${[...kinds][0]}_array`, v: v.map(plain) };
  }
  return { t: 'not set', v: null };
}

export const countText = (n, one) => plural(n, one);
