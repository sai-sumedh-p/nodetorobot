// One level in progress: the machine, its terminals, and which steps are done.
// It has no user interface, so the same code runs in the page and in tests.
import { Emitter, quatRpy, quatYaw } from '../engine/util.js';
import { TfBuffer } from '../engine/tf.js';
import { anywhere, foldersOf, short } from './folders.js';

export class Session extends Emitter {
  constructor({ id, def, makeSys }) {
    super();
    this.id = id;
    this.def = def;
    this.makeSys = makeSys;
    this.at = 0;
    this.hints = 0;
    this.shown = 0;
    this.ms = 0;
    this.over = false;
    this.answers = new Map();
    this.sheet = new Map();
    /** In an exam, nothing moves on and no answer is judged before the work is handed in. */
    this.hold = false;
  }

  async start({ files = null, at = 0 } = {}) {
    const { def } = this;
    this.sys = this.makeSys({ sourced: def.sourced !== false });
    this.at = at;
    this.ttys = [];
    this.ctx = new Ctx(this);
    this.t0 = this.sys.sched.now;
    this.tf = new TfBuffer();
    for (const [t, st] of [
      ['/tf', false],
      ['/tf_static', true],
    ])
      this.sys.graph.tap(t, (m) => m.transforms.forEach((x) => this.tf.set(x, st)));
    this.sys.on('framepick', (n) => {
      this.picked = n;
    });
    if (def.robot) this.sys.addHost('robot');
    if (def.made?.marks) this.sys.marks = def.made.marks;
    await def.setup?.(this.ctx);
    if (files) this.sys.fs.import(files);
    for (let i = 0; i < (def.terms || 1); i++) await this.addTerm();
    // For every command of the lesson, the folder it is written for.
    this.places = foldersOf(def.steps, this.ttys[0].shell.cwd, this.sys.fs.home);
    await def.ready?.(this.ctx);
    this.mark();
    this.emit('started');
  }

  get step() {
    return this.def.steps[this.at];
  }
  get helped() {
    return this.hints + this.shown * 2;
  }

  async addTerm(opts = {}) {
    const t = this.sys.newTty({ cols: 96, rows: 20, ...opts });
    this.ttys.push(t);
    await t.boot();
    this.emit('term', t);
    return t;
  }
  async dropTerm(t) {
    t.hangup();
    this.ttys = this.ttys.filter((x) => x !== t);
    this.emit('terms');
  }

  /**
   * What a learner has to type before a command of the lesson, if the terminal is in another folder:
   * "cd ~", or null if everything is right.
   */
  wayTo(x, t) {
    const want = this.places?.get(x);
    const { fs, cwd } = t.shell;
    if (!want || want === cwd || t.stack.length || anywhere(x.c) || !fs.isDir(want)) return null;
    return `cd ${short(want, fs.home)}`;
  }

  mark() {
    this.since = this.sys.sched.now;
    this.ctx.mem = {};
    this.step?.begin?.(this.ctx);
  }

  // Called a few times a second. Moves on when the current step is satisfied.
  tick() {
    if (this.over || !this.step) return false;
    const { step } = this;
    let ok = false;
    if (step.sheet) {
      // Some lines of a sheet are not questions, but something to do.
      step.sheet.forEach((x, i) => {
        if (!x.check || this.sheet.get(i)?.right) return;
        try {
          if (!x.check(this.ctx)) return;
        } catch (e) {
          this.oops(e);
          return;
        }
        this.sheet.set(i, { value: '', right: true });
        this.emit('part', i);
      });
      ok = step.sheet.every((_, i) => this.sheet.get(i)?.right);
    } else if (step.checks) {
      let n = 0;
      this.passed ??= new Set();
      step.checks.forEach((c, i) => {
        if (this.passed.has(i)) {
          n++;
          return;
        }
        let v = false;
        try {
          v = !!c.ok(this.ctx);
        } catch (e) {
          this.oops(e);
        }
        if (v) {
          this.passed.add(i);
          n++;
          this.emit('part', i);
        }
      });
      ok = n === step.checks.length;
    } else if (step.check) {
      try {
        ok = !!step.check(this.ctx);
      } catch (e) {
        this.oops(e);
      }
    }
    if (ok && !this.hold) this.advance();
    return ok;
  }
  /** The end of an exam: how many goals or questions of this step are right? */
  handIn() {
    this.hold = false;
    const { step } = this;
    if (step.sheet)
      for (const [i, x] of this.sheet) if (x.right === null) x.right = !!step.sheet[i].ok(x.value);
    const of = (step.sheet || step.checks).length;
    const got = step.sheet
      ? [...this.sheet.values()].filter((x) => x.right).length
      : (this.passed?.size ?? 0);
    return { got, of };
  }
  oops(e) {
    this.lastError = e;
    this.emit('checkerror', e);
  }

  answer(i) {
    const a = this.step?.ask;
    if (!a) return false;
    const ok = i === a.ok;
    if (ok) this.advance();
    else {
      this.hints++;
      this.emit('wrong', i);
    }
    return ok;
  }
  /** Writes an answer into a sheet of questions. Returns whether it is right. */
  write(i, value) {
    const x = this.step?.sheet?.[i];
    if (!x?.ok) return false;
    if (this.hold) {
      this.sheet.set(i, { value, right: null });
      return null;
    }
    const right = !!x.ok(value);
    if (!right) this.hints++;
    this.sheet.set(i, { value, right });
    this.emit('part', i);
    return right;
  }
  /**
   * The table of the messages: which node sends, and which one receives? cells is
   * { topic: { type, node: 'sends' | 'receives' | '' } }. Returns what is wrong: [[topic, column], ...].
   */
  fill(cells) {
    const t = this.step?.table;
    if (!t) return [];
    const wrong = [];
    for (const { topic, type, sends, gets } of t.topics) {
      const c = cells[topic] || {};
      if (c.type !== type) wrong.push([topic, 'type']);
      for (const n of t.nodes) {
        const want = sends.includes(n) ? 'sends' : gets.includes(n) ? 'receives' : '';
        if ((c[n] || '') !== want) wrong.push([topic, n]);
      }
    }
    if (wrong.length) this.hints++;
    else this.advance();
    return wrong;
  }
  advance() {
    const was = this.at;
    this.passed = null;
    this.at++;
    this.emit('step', was);
    if (this.at >= this.def.steps.length) {
      this.over = true;
      this.ms = this.sys.sched.now - this.t0;
      this.emit('finish');
    } else this.mark();
  }
  dispose() {
    for (const p of [...(this.sys?.procs.values() || [])]) p.signal('SIGKILL');
    this.sys?.py?.dispose?.();
    this.sys?.cpp?.dispose?.();
  }
}

const REPEATS = new Set([
  'echo',
  'printf',
  'cat',
  'less',
  'more',
  'head',
  'tail',
  'tee',
  'sed',
  'grep',
  'sort',
  'uniq',
  'diff',
  'history',
  'alias',
  'export',
  'man',
  ':',
  'true',
  'test',
  '[',
]);
const parrot = (argv) => REPEATS.has(argv[0]) || (/^python3?$/.test(argv[0]) && argv[1] === '-c');

// What a check can ask about the world.
export class Ctx {
  constructor(s) {
    this.s = s;
    this.mem = {};
  }
  get sys() {
    return this.s.sys;
  }
  get g() {
    return this.sys.graph;
  }
  get now() {
    return this.sys.sched.now;
  }
  get elapsed() {
    return this.now - this.s.since;
  }
  get robot() {
    return this.sys.robot;
  }
  get arm() {
    return this.sys.arm;
  }
  get fs() {
    return this.sys.fs;
  }
  get log() {
    return this.sys.ttys.flatMap((t) => t.log);
  }
  // Commands started since this step began (or ever, with all: true).
  cmds(all = false) {
    return this.log.filter((e) => all || e.t >= this.s.since || e.code === null);
  }
  // Programs that really ran, with the words they were given and what they
  // printed. Commands that only repeat text prove nothing and are left out,
  // unless a lesson about those commands asks for them with any: true.
  progs({ all = false, any = false } = {}) {
    return this.cmds(all).flatMap((e) =>
      (e.progs || []).filter(
        (r) => (all || r.t >= this.s.since || r.code === null) && (any || !parrot(r.argv)),
      ),
    );
  }
  ran(re, { all = false, live = false, any = false } = {}) {
    return this.progs({ all, any }).some(
      (r) =>
        re.test(r.line) &&
        (r.code === 0 ||
          (r.code === null && this.now - r.t > 250) ||
          (r.code === 130 && !live && r.out.length > 0)),
    );
  }
  tried(re) {
    return this.progs().some((r) => re.test(r.line) && (r.code !== null || this.now - r.t > 250));
  }
  saw(re, { all = false, any = false } = {}) {
    return this.progs({ all, any }).some((r) => re.test(r.out));
  }
  node(fq) {
    return [...this.g.nodes].find((n) => n.fq === fq) || null;
  }
  nodes(re) {
    return [...this.g.nodes].filter((n) => re.test(n.fq) && !n.hidden);
  }
  pubs(t, { cli = true } = {}) {
    return [...(this.g.topics.get(t)?.pubs || [])].filter((p) => cli || !p.node.hidden);
  }
  subs(t, { cli = true } = {}) {
    return [...(this.g.topics.get(t)?.subs || [])].filter((p) => cli || !p.node.hidden);
  }
  flows(t, node) {
    return this.subs(t).some((s) => (!node || s.node.fq === node) && s.count > 0 && s.matched.size > 0);
  }
  rate(t) {
    return this.g.rate(t);
  }
  param(node, name) {
    return this.node(node)?.get(name);
  }
  get win() {
    return [...this.sys.turtles][0] || null;
  }
  turtle(name = 'turtle1', w = this.win) {
    return w?.turtles.get(name) || null;
  }
  file(p) {
    const f = p.replace('~', this.fs.home);
    return this.fs.isFile(f) ? this.fs.read(f) : null;
  }
  write(p, text, opt) {
    this.fs.put(p.replace('~', this.fs.home), text, opt);
  }
  proc(re) {
    return (
      [...this.sys.procs.values()].find((p) => re.test(p.label || '') || re.test(p.argv.join(' '))) || null
    );
  }
  python(name) {
    return (
      [...this.g.nodes].find((n) => n.lang === 'py' && n.proc?.python && (!name || n.fq === name)) || null
    );
  }
  // Runs something in the background when a level opens, without a terminal.
  async background(line, { wait = 900, host = 'laptop', env = {} } = {}) {
    const t = this.sys.newTty({ cols: 120, host, fs: this.sys.hosts[host].fs });
    t.quiet = true;
    await t.boot();
    Object.assign(t.shell.env, env);
    t.submit(line);
    await this.sys.sched.run(wait);
    this.sys.ttys = this.sys.ttys.filter((x) => x !== t);
    t.keep = true;
    (this.s.hidden ??= []).push(t);
    return t;
  }
  // Frames as they are published right now: { parent, x, y, z, yaw, by }.
  static(child) {
    let hit = null;
    for (const p of this.g.topics.get('/tf_static')?.pubs || [])
      for (const m of p.kept)
        for (const t of m.msg.transforms)
          if (t.child_frame_id === child && (!hit || m.t >= hit.t)) {
            const q = t.transform.rotation;
            hit = {
              t: m.t,
              parent: t.header.frame_id,
              ...t.transform.translation,
              yaw: quatYaw(q),
              rpy: quatRpy(q),
              by: p.node.fq,
            };
          }
    return hit;
  }
  // The folder of each terminal, and whether a command was run in a folder.
  get cwds() {
    return this.s.ttys.map((t) => t.shell.cwd);
  }
  was(path) {
    const p = path.replace('~', '/home/kit');
    return this.cwds.includes(p) || this.progs({ any: true }).some((r) => r.cwd === p);
  }
  // Tells the learner something about the current step, once for each text.
  tell(msg) {
    const k = `${this.s.at}|${msg}`;
    const m = (this.s.told ??= new Set());
    if (!m.has(k)) {
      m.add(k);
      this.s.emit('tell', msg);
    }
  }
  // Runs a command out of sight and returns what it printed, or null while it
  // is still at work. The same key is run only once, so checks can call it often.
  probe(key, cmd, { host = 'laptop' } = {}) {
    const m = (this.s.probes ??= new Map());
    let r = m.get(key);
    if (!r) {
      r = {};
      m.set(key, r);
      const t = this.sys.newTty({ cols: 200, host, fs: this.sys.hosts[host].fs });
      t.quiet = true;
      this.sys.ttys = this.sys.ttys.filter((x) => x !== t);
      (this.s.hidden ??= []).push(t);
      t.boot().then(() => {
        t.submit(cmd);
        r.t = t;
      });
    }
    return r.t && !r.t.busy ? (r.t.log[0]?.out ?? '') : null;
  }
  look(target, source) {
    const r = this.s.tf.try(target, source);
    return r && { ...r.tf.t, yaw: quatYaw(r.tf.q), t: r.t };
  }
}
