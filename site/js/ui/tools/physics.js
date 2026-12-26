// The physics lab: MuJoCo in the browser. Robots that people drive by hand or
// with a ROS 2 program, things to push over, and models of one's own.
import { h, icon, inline, fill } from '../dom.js';
import { drop, gallery, openDialog, pickFolder, tabs } from '../tools.js';
import { Curves, mini, slider } from '../lab/parts.js';
import { SCENES } from '../lab/scenes.js';
import { Files } from '../editor.js';
import { mountTerminal } from '../terminal.js';
import { Graph, RobotView } from '../views.js';
import { OWN, moveProgram, pushes } from '../../content/physics.js';
import { PHYSICAL } from '../../content/robots.js';
import { drive, watch } from '../../core/drive.js';
import { python } from '../../core/links.js';
import { handoff } from '../../core/notes.js';
import { pathOf } from '../../core/routes.js';
import { asset } from '../../core/where.js';
import { fromFiles, fromHub, fromTexts, nameOf } from '../../data/gather.js';
import { fromPack } from '../../data/pack.js';
import { createMachine } from '../../engine/index.js';
import '../../sim/index.js';
import { PyClient } from '../../py/client.js';
import { gatherPhysics } from '../../sim/openmodel.js';
import { loadMujoco, modelFrom } from '../../sim/physics.js';

const HOME = '/home/kit';
const inHome = (p) => `${HOME}/${p}`;
const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
async function until(ok, ms) {
  for (let t = 0; t < ms && !ok(); t += 40) await sleep(40);
  return !!ok();
}
/** Names from older links. */
const OLD = { walker: 'dog' };
const PLACES = { Earth: 9.81, Moon: 1.62, Mars: 3.71, 'In orbit': 0 };

export default async function physics(root, given, actions) {
  const lab = new Lab(root, actions);
  await lab.begin(given);
  return () => lab.close(true);
}

class Lab {
  constructor(root, actions) {
    this.root = root;
    this.scene = null; // what is open: one of SCENES, or a model of one's own
    this.mine = null; // the files of a model of one's own: { src, main }
    this.paused = false;
    this.slow = 1;
    this.visit = 0;
    this.drawPage(actions);
  }

  // ---- the page ----

  drawPage(actions) {
    this.strip = gallery(
      'Things to try',
      [...SCENES, ...PHYSICAL.map((r) => ({ id: r.id, name: r.short, note: r.note }))].map((x) => ({
        id: x.id,
        name: x.name,
        note: x.note,
        pic: asset(`pics/lab/${x.id}.webp`).href,
      })),
      (id) => this.open(id),
      h(
        'button',
        { type: 'button', class: 'gal-item own', onclick: () => this.askForFiles() },
        h('span', { class: 'gal-pic' }, icon('plus', 30)),
        h('b', {}, 'Your model'),
        h('small', {}, 'MJCF or URDF'),
      ),
    );
    this.note = h('p', { class: 'tool-load', role: 'status', hidden: true });
    this.lack = h('div', { class: 'lack', hidden: true });
    this.see = h('div', { class: 'view' });
    this.read = h('p', { class: 'phys-read' });
    this.lead = h(
      'p',
      { class: 'lab-lead', role: 'status', hidden: true },
      icon('code', 16),
      'A ROS 2 program is in control',
    );
    this.wait = h('div', { class: 'lab-wait', role: 'status' }, h('span', {}, 'Loading the physics…'));
    this.control = h('div', { class: 'lab-control' });
    this.code = h('div', { class: 'lab-code' });
    this.curvesBox = h('div', {});
    this.graphBox = h('div', { class: 'view' });
    this.side = tabs('The lab', [
      ['control', 'Control', this.control],
      ['program', 'Program', this.code],
      ['world', 'World', this.worldPanel()],
      ['curves', 'Curves', this.curvesBox],
      ['graph', 'Graph', this.graphBox],
    ]);
    this.root.append(
      this.strip,
      this.note,
      this.lack,
      h(
        'div',
        { class: 'app-body' },
        h('div', { class: 'app-view' }, this.see, this.read, this.lead, this.wait),
        this.side,
      ),
    );
    this.pauseButton = mini('pause', 'Pause', () => this.pause(!this.paused));
    this.slowButton = mini('clock', 'Slow motion', () => this.setSlow(this.slow === 1 ? 0.2 : 1), {
      'aria-pressed': 'false',
    });
    actions.append(
      this.pauseButton,
      this.slowButton,
      mini('reset', 'Start again', () => this.again()),
    );
    drop(this.root, (list) => this.take(list));
  }

  worldPanel() {
    this.set = { gravity: 9.81, friction: 1, step: 2 };
    const s = {
      gravity: slider(
        'Gravity',
        { lo: 0, hi: 25, value: 9.81, step: 0.01, show: (x) => `${x.toFixed(2)} m/s²` },
        (x) => this.world({ gravity: x }),
      ),
      friction: slider(
        'Friction',
        { lo: 0, hi: 2, value: 1, step: 0.05, show: (x) => `× ${x.toFixed(2)}` },
        (x) => this.world({ friction: x }),
      ),
      step: slider(
        'Time step',
        { lo: 0.5, hi: 12, value: 2, step: 0.5, show: (x) => `${x.toFixed(1)} ms` },
        (x) => this.world({ step: x }),
      ),
    };
    this.worldSliders = s;
    return [
      s.gravity,
      h(
        'div',
        { class: 'side-bar' },
        Object.entries(PLACES).map(([name, g]) => mini('', name, () => this.world({ gravity: g }))),
      ),
      s.friction,
      s.step,
      h(
        'p',
        { class: 'fine' },
        'The time step says how often the physics is calculated. With small steps it is exact, with large ones it is fast, and with too large ones things shake or explode.',
      ),
    ];
  }
  /** Changes the world, or puts the settings into a model that was just loaded. */
  world(change = {}) {
    Object.assign(this.set, change);
    for (const [k, s] of Object.entries(this.worldSliders)) s.set(this.set[k]);
    const ph = this.sys?.physics;
    if (!ph) return;
    if (this.firm?.of !== ph) this.firm = { of: ph, values: Array.from(ph.m.geom_friction) };
    ph.m.opt.gravity[2] = -this.set.gravity;
    ph.m.opt.timestep = this.set.step / 1000;
    for (let i = 0; i < this.firm.values.length; i += 3)
      ph.m.geom_friction[i] = this.firm.values[i] * this.set.friction;
  }

  tell(text) {
    this.note.textContent = text;
    this.note.hidden = !text;
  }

  // ---- time ----

  pause(on) {
    this.paused = on;
    fill(this.pauseButton, icon(on ? 'play' : 'pause', 16), h('span', {}, on ? 'Go on' : 'Pause'));
    if (this.sys) this.sys.sched.paused = on;
  }
  setSlow(k) {
    this.slow = k;
    this.slowButton.setAttribute('aria-pressed', String(k !== 1));
    if (this.sys) this.sys.sched.speed = k;
  }
  again() {
    const ph = this.sys?.physics;
    if (!ph) return;
    ph.reset();
    this.hold(ph);
    this.world();
    this.running?.brain?.reset?.();
    if (this.paused) this.pause(false);
  }
  hold(ph) {
    this.scene.hold?.forEach((v, i) => {
      ph.d.ctrl[i] = v;
    });
  }

  // ---- opening and closing ----

  async begin(given) {
    const { link, src, main } = handoff.physics || {};
    handoff.physics = null;
    try {
      this.mj = await loadMujoco();
    } catch (e) {
      fill(
        this.wait,
        h('p', {}, `The physics engine did not load: ${e.message}`),
        mini('reset', 'Try again', () => this.begin(given)),
      );
      return;
    }
    if (src) {
      this.mine = { src, main };
      await this.openOwn();
    } else if (link || /^https?:\/\//.test(given)) await this.fromGitHub(link || given);
    else await this.open(OLD[given] || given || SCENES[0].id);
  }

  async open(id) {
    const robot = PHYSICAL.find((r) => r.id === id);
    if (robot) {
      await this.fromGitHub(robot.link, robot);
      return;
    }
    const scene = SCENES.find((s) => s.id === id) || (id === 'own' ? null : SCENES[0]);
    if (!scene) {
      this.mine ??= { src: fromTexts({ 'model.xml': OWN }), main: 'model.xml' };
      await this.openOwn();
      return;
    }
    const mine = this.start(scene);
    this.strip.set(scene.id);
    history.replaceState(history.state, '', pathOf(`#tools/physics/${scene.id}`));
    try {
      const m = await scene.model(this.mj);
      if (mine !== this.visit) {
        m.delete();
        return;
      }
      await this.run(m);
    } catch (e) {
      if (mine !== this.visit) return;
      console.error(e);
      fill(
        this.wait,
        h('p', {}, `This did not load: ${e.message}`),
        mini('reset', 'Try again', () => this.open(id)),
      );
    }
  }

  /** A clean room for a new scene. Returns the number of this visit. */
  start(scene) {
    this.close();
    this.scene = scene;
    fill(this.wait, h('span', {}, 'Loading…'));
    this.wait.hidden = false;
    this.lack.hidden = true;
    this.tell('');
    this.side.show(this.side.now === 'program' && !scene.topic ? 'control' : this.side.now);
    this.set = { gravity: 9.81, friction: 1, step: 2 };
    this.sys = createMachine();
    this.sys.sched.speed = this.slow;
    this.sys.sched.paused = this.paused;
    const { look = {} } = scene;
    this.view = new RobotView(this.see, this.sys, {
      layers: {},
      camera: { yaw: look.yaw ?? 0.8, pitch: look.pitch ?? 0.32, dist: look.dist ?? 1.4 },
    });
    this.view.onStage = (s) => this.aim(s);
    const { sys } = this;
    const d = drive(sys, { onFrame: (dt) => sys === this.sys && this.frame(dt) });
    this.unwatch = watch(this.root, d);
    return ++this.visit;
  }

  close(forGood = false) {
    if (forGood) this.visit++;
    this.running?.stop?.();
    this.running = null;
    this.unwatch?.();
    this.files?.destroy();
    this.term?.dispose();
    this.graph?.destroy();
    this.view?.destroy();
    this.files = this.term = this.graph = this.view = this.tty = null;
    if (this.sys) {
      const ph = this.sys.physics;
      this.sys.sched.paused = true;
      this.sys.py?.dispose?.();
      if (ph && !this.scene.topic) ph.free();
      this.sys.physics = null;
    }
    this.sys = null;
    python.onState = null;
    for (const box of [this.see, this.graphBox]) {
      box.replaceChildren();
      box.className = 'view';
    }
    for (const box of [this.control, this.code, this.curvesBox]) box.replaceChildren();
  }

  /** Starts the simulation of a model, and everything that belongs to it. */
  async run(m) {
    const { sys, scene } = this;
    sys.py = new PyClient(sys, python);
    this.bg = sys.newTty({ cols: 120 });
    await this.bg.boot();
    if (sys !== this.sys) return;
    if (scene.topic) {
      // The simulation is a ROS 2 node, as mujoco_ros2_control on a real computer.
      sys.ownModel = {
        name: scene.name,
        cmd: scene.topic,
        unit: scene.unit,
        imu: scene.imu,
        hold: scene.hold,
        start: scene.start,
        held: false,
        make: () => m,
      };
      this.bg.submit('ros2 run kit_physics simulate --ros-args -p model:=own');
      await until(() => sys.physics || sys !== this.sys, 8000);
    } else {
      const { Physics } = await import('../../sim/physics.js');
      if (sys !== this.sys) return;
      sys.physics = new Physics(this.mj, () => m, { start: scene.start });
      sys.emit('world');
    }
    const ph = sys.physics;
    if (sys !== this.sys || !ph) return;
    this.set.step = ph.dt * 1000;
    this.world();
    this.running = scene.run(this, ph);
    ph.brain = this.running.brain || null;
    fill(this.control, this.running.panel);
    this.curves = new Curves(scene.signals(ph), scene.curves);
    fill(this.curvesBox, this.curves.el);
    this.graph = new Graph(this.graphBox, sys);
    if (scene.topic) await this.programPanel();
    if (this.view?.stage) this.aim(this.view.stage);
  }

  aim(stage) {
    const { look = {} } = this.scene;
    const ph = this.sys?.physics;
    stage.still = look.follow === false || !!look.still;
    stage.lowPitch = 0.03;
    const narrow = Math.min(1, stage.cam.aspect * 0.85);
    const dist = look.dist ?? (ph ? Math.min(9, Math.max(0.35, ph.size * 1.5)) : 1.4);
    stage.look({ dist: dist / narrow, follow: look.follow !== false });
    if (look.target) stage.want.target.set(look.target[0], look.target[2], -look.target[1]);
    else if (look.follow === false && ph) stage.want.target.set(ph.middle.x, ph.middle.z * 0.7, -ph.middle.y);
    stage.onTap = (e) => {
      const hit = stage.phys?.at(e);
      const floor = !hit && stage.ground(e);
      this.running?.onTap?.(hit || (floor && { body: 0, point: [floor.x, floor.y, 0] }));
    };
    stage.canvas.addEventListener('pointermove', (e) => {
      if (stage.holding || e.buttons) return;
      const body = stage.phys?.at(e)?.body;
      stage.canvas.style.cursor = !body ? '' : this.running?.clickable?.(body) ? 'pointer' : 'grab';
    });
  }
  /** From which side the camera looks, as an angle on the floor. */
  eye() {
    return (this.view?.stage?.view.yaw ?? 0) - Math.PI / 2;
  }

  // ---- every frame ----

  frame(dt) {
    const ph = this.sys.physics;
    if (ph && !this.scene.topic && !this.paused && ph.advance(dt * this.slow)) this.again();
    this.view?.frame(dt);
    this.graph && this.side.now === 'graph' && this.graph.frame();
    if (!ph || !this.running) return;
    if (this.view?.stage?.phys?.items?.length) this.wait.hidden = true;
    this.running.frame?.();
    if (!this.paused) this.curves.add(ph);
    if (this.side.now === 'curves') this.curves.draw();
    this.lead.hidden = !ph.led;
    const now = performance.now();
    if (now - (this.last || 0) < 120) return;
    this.last = now;
    this.read.textContent = `${ph.time.toFixed(1)} s   ${ph.d.ncon} ${ph.d.ncon === 1 ? 'contact' : 'contacts'}`;
    if (this.tty && this.runButton) {
      const label = this.tty.busy ? 'Stop the program' : 'Run the program';
      if (this.runButton.lastChild.textContent !== label)
        fill(this.runButton, icon(this.tty.busy ? 'stop' : 'play', 14), h('span', {}, label));
    }
  }

  // ---- the program ----

  async programPanel() {
    const { sys, scene } = this;
    const { file, code } = scene.program(this);
    this.file = file;
    const editor = h('div', { class: 'view' });
    const box = h('div', { class: 'term-host' });
    const state = h(
      'span',
      { class: 'fine', role: 'status' },
      'The same as under “Control”, but as a ROS 2 node in Python. Change a number and run it.',
    );
    this.runButton = h(
      'button',
      { type: 'button', class: 'mini go', onclick: () => this.runProgram() },
      icon('play', 14),
      h('span', {}, 'Run the program'),
    );
    fill(
      this.code,
      h('div', { class: 'side-bar' }, this.runButton, state),
      editor,
      h('div', { class: 'phys-term' }, box),
    );
    const text = state.textContent;
    python.onState = (s) => {
      state.textContent = /load|run|mod/.test(s) ? 'Python is loading: 13 MB, only this once…' : text;
    };
    sys.fs.put(inHome(file), code, { sys: false });
    this.files = new Files(editor, sys, { onSave: () => this.running?.onSave?.() });
    this.tty = sys.newTty({ cols: 60, rows: 7 });
    await this.tty.boot();
    if (sys !== this.sys) return;
    await this.files.show(inHome(file));
    const term = await mountTerminal(box, this.tty, { size: 13, label: 'Terminal' });
    if (sys === this.sys) this.term = term;
    else term.dispose();
  }
  runProgram() {
    if (!this.tty) return;
    if (this.tty.busy) this.tty.interrupt();
    else this.tty.submit(`python3 ~/${this.file}`);
  }
  /** Puts a new program into the editor and shows it. */
  async program(file, code) {
    this.file = file;
    this.sys.fs.put(inHome(file), code, { sys: false });
    this.side.show('program');
    await this.files.show(inHome(file));
  }

  // ---- a model of one's own ----

  askForFiles() {
    openDialog({
      title: 'Open your model',
      text: 'A MuJoCo model (MJCF, .xml) or a URDF, together with its shapes. It is best to choose the whole folder.',
      accept: '.xml,.mjcf,.urdf,.stl,.obj,.msh,.png',
      take: (list) => this.take(list),
      hub: (link) => this.fromGitHub(link),
      more: h(
        'p',
        {},
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            onclick: () => {
              document.querySelector('dialog.open-own')?.close();
              this.mine = null;
              this.open('own');
            },
          },
          'Or write one from scratch: begin with a pendulum',
        ),
      ),
    });
  }
  /** Files from the computer: a new model, or the shapes that the open one was missing. */
  async take(list) {
    const src = fromFiles(list);
    if (!src.files.size) return;
    const main = await mainOf(src, '');
    if (main) this.mine = { src, main };
    else if (this.mine) this.mine.src.add(src);
    else {
      this.tell('There is no MuJoCo model and no URDF in these files.');
      return;
    }
    await this.openOwn();
  }
  async fromGitHub(link, robot = null) {
    this.strip.set(robot?.id ?? null);
    this.tell('Asking GitHub…');
    try {
      const { listOf } = await import('../../content/robotfiles.js');
      const src = await fromHub(link, { list: robot ? listOf('physics', robot.id)?.[0] : null });
      if (robot) fromPack(src, 'physics', robot.id);
      const main = await mainOf(src, src.path);
      if (!main)
        throw new Error(
          'There is no MuJoCo model and no URDF in this place. Give the address of the .xml file.',
        );
      this.mine = { src, main };
      history.replaceState(history.state, '', pathOf(`#tools/physics/${robot?.id || link.trim()}`));
      await this.openOwn(robot);
    } catch (e) {
      this.tell(e.message);
    }
  }

  async openOwn(robot = null) {
    const { src, main } = this.mine;
    const own = new OwnModel(this, src, main, robot);
    const visit = this.start(own.scene);
    this.strip.set(robot?.id ?? null);
    own.visit = visit;
    await own.load();
  }
}

/** The model in a source: a file that begins with <mujoco>, or a URDF. */
async function mainOf(src, under) {
  if (/\.(xml|mjcf|urdf)$/i.test(under) && src.has(under)) return under;
  const top = under && under !== src.name ? `${under.replace(/\/$/, '')}/` : '';
  // A file called scene.xml adds the floor to a robot, so it comes first.
  const rank = (p) => {
    const n = nameOf(p);
    const kind = /^scene\.xml$/i.test(n) ? 0 : /^scene/i.test(n) ? 1 : /\.urdf$/i.test(n) ? 3 : 2;
    return kind + p.split('/').length * 0.01;
  };
  const list = src.paths
    .filter((p) => p.startsWith(top) && /\.(xml|mjcf|urdf)$/i.test(p))
    .filter((p) => !/(package|manifest)\.xml$|\.launch\.xml$/i.test(p))
    .sort((a, b) => rank(a) - rank(b));
  for (const p of list.slice(0, 40)) if (/<(mujoco|robot)\b/.test(await src.text(p))) return p;
  return null;
}

/** A model from files: it can be edited, and is loaded again after every change. */
class OwnModel {
  constructor(lab, src, main, robot) {
    Object.assign(this, { lab, src, main, robot });
    this.texts = new Map(); // the files that somebody may edit
    this.bytes = new Map(); // the shapes, read once
    this.scene = {
      id: 'own',
      name: robot?.short || nameOf(main),
      look: { yaw: 0.8, pitch: 0.3 },
      topic: '/position_controller/commands',
      unit: 'one for each motor',
      run: (l, ph) => this.controls(ph),
      signals: (ph) =>
        Object.fromEntries(
          ph.joints.slice(0, 40).map((j) => [j.name, { unit: 'rad', read: (p) => p.d.qpos[j.q] ?? 0 }]),
        ),
      curves: [],
      program: () => ({ file: 'move.py', code: this.code || '# This model has no motors.\n' }),
    };
  }
  get here() {
    return this.visit === this.lab.visit;
  }
  async load() {
    const { lab } = this;
    lab.tell('Reading the model…');
    try {
      const g = await gatherPhysics(this.src, this.main, {
        keep: this.texts,
        have: this.bytes,
        on: (n, all) => this.here && lab.tell(`Loading ${all} files: ${n} done`),
      });
      if (!this.here) return;
      lab.tell('');
      if (g.missing.length) {
        this.lacking(g.missing);
        return;
      }
      const m = modelFrom(lab.mj, g.files, this.main);
      // Motors without an angle to follow push with a force.
      const force =
        m.nu > 0 && Array.from({ length: m.nu }, (_, i) => m.actuator_biastype[i]).every((x) => x === 0);
      this.scene.topic = force ? '/effort_controller/commands' : '/position_controller/commands';
      await lab.run(m);
      if (!this.here) return;
      const ph = lab.sys.physics;
      if (ph) {
        this.scene.curves = ph.joints.slice(0, 2).map((j) => j.name);
        this.scene.look.dist = Math.min(9, Math.max(0.35, ph.size * 1.5));
        this.scene.look.follow = ph.m.njnt > 0 && ph.m.jnt_type[0] === 0;
        if (lab.view?.stage) lab.aim(lab.view.stage);
      }
      for (const [p, text] of this.texts) lab.sys.fs.put(inHome(p), text, { sys: false });
    } catch (e) {
      if (!this.here) return;
      lab.tell('');
      this.failed(e.message);
    }
  }
  failed(text) {
    const { lab } = this;
    fill(
      lab.wait,
      h('p', {}, text),
      h(
        'p',
        {},
        mini('plus', 'Open other files', () => lab.askForFiles()),
      ),
    );
    lab.wait.hidden = false;
  }
  /** Which shapes are missing, and how to bring them. */
  lacking(names) {
    const { lab } = this;
    lab.lack.hidden = false;
    lab.wait.hidden = true;
    fill(
      lab.lack,
      h('b', {}, names.length === 1 ? 'One file is missing' : `${names.length} files are missing`),
      h(
        'p',
        {},
        'The model names shapes that are in other files. This page sees only what you open, so please open the whole folder of the robot, or drop it here. The files stay on your computer.',
      ),
      h(
        'div',
        { class: 'row' },
        pickFolder('Open the folder', (list) => lab.take(list), { mini: true }),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'Which files?'),
        h(
          'ul',
          {},
          names.map((n) => h('li', {}, h('code', {}, n))),
        ),
      ),
    );
  }
  controls(ph) {
    const { lab } = this;
    // A robot whose motors push with a force falls without a program. It is held until one runs.
    const falls = ph.m.njnt > 0 && ph.m.jnt_type[0] === 0 && pushes(ph.motors);
    ph.held = lab.sys.ownModel.held = falls;
    this.code = ph.motors.length ? moveProgram(ph.motors, this.scene.topic) : '';
    const rows = ph.motors.map((a, i) =>
      slider(a.name, { lo: a.lo, hi: a.hi, value: ph.d.ctrl[i] }, (x) => {
        ph.held = false;
        ph.d.ctrl[i] = x;
      }),
    );
    return {
      panel: [
        h(
          'p',
          { class: 'lab-say' },
          ph.motors.length
            ? `${this.scene.name}: ${ph.motors.length} motors, ${ph.joints.length} joints.`
            : 'This model has no motors. Pull at it with the mouse.',
        ),
        falls &&
          h(
            'p',
            {},
            'Its motors push with a force, so without a program it would fall. It is held until the program runs.',
          ),
        rows,
        h(
          'div',
          { class: 'side-bar' },
          mini('code', 'Edit the model', () => this.edit()),
        ),
        this.robot &&
          h('p', {
            class: 'fine',
            html: inline(
              `From the [MuJoCo Menagerie](${this.robot.link.replace(/\/scene[^/]*$/, '').replace('/blob/', '/tree/')}), the collection of the makers of MuJoCo.`,
            ),
          }),
      ],
      frame: () => {
        if (ph.led) rows.forEach((s, i) => s.set(ph.d.ctrl[i]));
      },
      onSave: () => this.changed(),
    };
  }
  async edit() {
    this.lab.side.show('program');
    await this.lab.files.show(inHome(this.main));
  }
  /** Somebody has changed a file of the model: load it again. */
  changed() {
    const { lab } = this;
    if (/\.py$/.test(lab.files?.open || '')) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.here) return;
      let edited = false;
      for (const p of this.texts.keys()) {
        const now = lab.sys.fs.isFile(inHome(p)) ? lab.sys.fs.read(inHome(p)) : null;
        if (now !== null && now !== this.texts.get(p)) {
          this.texts.set(p, now);
          edited = true;
        }
      }
      if (!edited) return;
      const tab = lab.side.now;
      this.visit = lab.start(this.scene);
      this.load().then(() => {
        if (tab === 'program' && this.here) this.edit();
      });
    }, 900);
  }
}
