// An official run of a challenge: sets the scene, starts the learner's
// program, watches, and gives a score. It has no user interface, so the same
// code runs in the page and in the tests.
import { Emitter, rng } from '../engine/util.js';
import { Node } from '../engine/graph.js';

export const MEDALS = ['gold', 'silver', 'bronze'];
export const medalOf = (def, score) =>
  MEDALS.find((m) => (def.less ? score <= def[m] : score >= def[m])) || null;
export const better = (def, a, b) => (def.less ? a < b : a > b);
export const show = (def, score) => `${score.toFixed(def.digits)}${def.unit ? ` ${def.unit}` : ''}`;

export class Trial extends Emitter {
  constructor(S, def, judge) {
    super();
    this.S = S;
    this.def = def;
    this.judge = judge;
    this.state = 'idle';
    this.n = 0;
    this.run = def.run.map((x) => ({ ...x }));
    this.bg = [];
    this.nodes = [];
    this.last = null;
  }
  get c() {
    return this.S.ctx;
  }
  get sys() {
    return this.S.sys;
  }
  sleep(ms) {
    return this.sys.sched.sleep(ms);
  }

  // Runs a command out of sight for as long as this scene lasts.
  async quiet(line, { wait = 0, host = 'laptop' } = {}) {
    const t = this.sys.newTty({ cols: 160, host, fs: this.sys.hosts[host].fs });
    t.quiet = true;
    await t.boot();
    this.sys.ttys = this.sys.ttys.filter((x) => x !== t);
    t.keep = true;
    this.bg.push(t);
    t.submit(line);
    if (wait) await this.sleep(wait);
    return t;
  }
  // A node that belongs to the referee.
  node(name) {
    const n = new Node(this.sys, { name, net: { host: 'laptop', domain: 0 } });
    this.nodes.push(n);
    return n;
  }
  // A fresh simulation with Kit at this place.
  async world(world, x = 0, y = 0, yaw = 0) {
    await this.quiet(
      `ros2 launch kit_sim world.launch.py world:=${world} x:=${x.toFixed(4)} y:=${y.toFixed(4)}`,
    );
    await this.until(() => this.c.robot && this.c.pubs('/scan').length);
    const r = this.c.robot;
    if (yaw) {
      r.yaw = yaw;
      r.start.yaw = yaw;
    }
    return r;
  }
  async until(ok, ms = 8000) {
    const end = this.sys.sched.now + ms;
    while (!ok() && this.sys.sched.now < end) await this.sleep(40);
    return ok();
  }

  async clear() {
    for (const n of this.nodes) n.destroy();
    this.nodes = [];
    const ts = this.bg;
    this.bg = [];
    for (const t of ts) if (t.busy) t.interrupt();
    await this.until(() => ts.every((t) => !t.busy), 3000);
    for (const t of ts) t.hangup();
    await this.sleep(60);
    this.sys.marks = null;
  }

  async start(seed = 1 + Math.floor(Math.random() * 99999)) {
    if (this.state !== 'idle') return;
    const { sys, judge } = this;
    const me = (this.k = { seed, rand: rng(seed), n: ++this.n, t: 0 });
    this.set('preparing');
    try {
      for (const x of this.run) while (this.S.ttys.length < x.t) await this.S.addTerm();
      const mine = this.S.ttys.slice(0, Math.max(...this.run.map((x) => x.t)));
      for (const t of mine)
        for (let i = 0; i < 3 && t.busy; i++) {
          t.interrupt();
          await this.until(() => !t.busy, 1200);
        }
      await this.clear();
      await judge.scene?.(this.c, me, this);
      if (this.k !== me) return;
      for (const x of this.run) {
        const t = this.S.ttys[x.t - 1];
        if (t.busy) throw new Error(`terminal ${x.t} is still busy`);
        t.submit(x.c);
        await this.sleep(x.wait || 30);
        if (this.k !== me) return;
      }
    } catch (e) {
      if (this.k === me) this.finish({ fail: `The run could not start: ${e.message}` });
      return;
    }
    me.t0 = sys.sched.now;
    me.go = null;
    this.set('waiting');
    this.timer = sys.sched.every(judge.every || 50, () => this.tick());
  }

  tick() {
    const { k, judge, c } = this;
    const { now } = this.sys.sched;
    const ttys = this.run.map((x) => this.S.ttys[x.t - 1]);
    let r = null;
    try {
      if (k.go === null) {
        if (judge.go ? judge.go(c, k, this) : true) {
          k.go = now;
          judge.begin?.(c, k, this);
          this.set('running');
        } else if (now - k.t0 > 60000) r = { fail: judge.quiet || 'Nothing happened for a minute.' };
      }
      if (k.go !== null && !r) {
        k.t = (now - k.go) / 1000;
        r = judge.tick?.(c, k, this) || null;
        if (!r && k.t >= judge.limit)
          r = judge.end?.(c, k, this) || {
            fail: judge.late || `The time limit of ${judge.limit} seconds is over.`,
          };
      }
      const gone = ttys.filter((t) => !t || !t.busy);
      if (
        !r &&
        !(judge.stay && k.go !== null) &&
        (judge.all === false ? gone.length === ttys.length : gone.length)
      ) {
        me: {
          k.idle ??= now;
          if (now - k.idle < 1500) break me;
          const code = gone[0]?.log.at(-1)?.code;
          r = (k.go !== null && judge.end?.(c, k, this)) || {
            fail: code
              ? `Your program stopped with an error (exit code ${code}). Look at the terminal.`
              : 'Your program ended before the work was done.',
          };
        }
      } else k.idle = undefined;
    } catch (e) {
      r = { fail: `The referee stumbled: ${e.message}` };
      this.S.oops(e);
    }
    if (r) this.finish(r);
  }

  finish(r) {
    const { k, def } = this;
    this.timer?.cancel();
    this.timer = null;
    const score = r.fail ? null : Number(r.score.toFixed(def.digits));
    this.last = {
      ...r,
      score,
      medal: r.fail ? null : medalOf(def, score),
      seed: k.seed,
      s: k.t || 0,
      n: this.n,
    };
    this.k = { ...k };
    for (const x of this.run) {
      const t = this.S.ttys[x.t - 1];
      if (t?.busy) t.interrupt();
    }
    this.judge.close?.(this.c, k, this);
    this.set('idle');
    this.emit('result', this.last);
  }
  cancel() {
    if (this.state === 'idle') return;
    const k = this.k;
    this.finish({ fail: 'You stopped the run.' });
    void k;
  }
  set(s) {
    this.state = s;
    this.emit('state', s);
  }
  get live() {
    if (this.state === 'preparing') return 'Setting the scene…';
    if (this.state === 'waiting') return this.judge.wait || 'Waiting for your program…';
    if (this.state !== 'running') return '';
    try {
      return this.judge.live?.(this.c, this.k, this) || '';
    } catch {
      return '';
    }
  }
}
