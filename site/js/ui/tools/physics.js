// The physics lab: MuJoCo in the browser. Robots that people drive by hand or
// with a ROS 2 program, things to push over, and models of one's own.
import { h, icon, inline, fill } from '../dom.js';
import { drop, gallery, openDialog, pickFolder, tabs } from '../tools.js';
import { Curves, mini, slider } from '../lab/parts.js';
import { SCENES, driver, motion } from '../lab/scenes.js';
import { Files } from '../editor.js';
import { smallTerminals } from '../terminal.js';
import { available, inlineWindows } from '../terminal-actions.js';
import { Graph, RobotView } from '../views.js';
import { OWN, moveProgram, pushes } from '../../content/physics.js';
import { flyProgram, walkProgram } from '../../content/robotprograms.js';
import { PHYSICAL } from '../../content/robots.js';
import { drive, watch } from '../../core/drive.js';
import { mb, runtimeLabel } from '../../core/download.js';
import { python } from '../../core/links.js';
import { handoff } from '../../core/notes.js';
import { pathOf } from '../../core/routes.js';
import { asset } from '../../core/where.js';
import { dirOf, fromFiles, fromHub, fromTexts, nameOf } from '../../data/gather.js';
import { fromPack } from '../../data/pack.js';
import { createMachine } from '../../engine/index.js';
import '../../sim/index.js';
import { PyClient } from '../../py/client.js';
import { gatherPhysics } from '../../sim/openmodel.js';
import { DogWalk, Flyer, Hold, Wave, staysUp, upright } from '../../sim/labbrains.js';
import { loadMujoco, modelFrom } from '../../sim/physics.js';
import { xmlMistake } from '../../data/xmlcheck.js';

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
    this.visit = 0; // counts what was opened
    this.wish = 0; // counts what was asked for: GitHub may answer late, and then something else is wanted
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
    this.fell = h(
      'div',
      { class: 'lab-fell', role: 'status', hidden: true },
      h('span', {}, 'It has fallen over.'),
      mini('reset', 'Stand it up', () => this.again()),
    );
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
        h('div', { class: 'app-view' }, this.see, this.read, this.lead, this.fell, this.wait),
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
    this.normal = { gravity: 9.81, friction: 1, step: 2 };
    this.set = { ...this.normal };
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
        { lo: 0.5, hi: 25, value: 2, step: 0.5, show: (x) => `${x.toFixed(1)} ms` },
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
        'div',
        { class: 'side-bar' },
        mini('reset', 'Back to normal', () => this.world({ ...this.normal })),
      ),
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
    this.running?.again?.();
    this.down = 0;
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
      this.wait.textContent = 'Loading the physics engine…';
      this.mj = await loadMujoco((bytes) => {
        this.wait.textContent = 'Loading physics · ' + mb(bytes);
      });
    } catch (e) {
      fill(
        this.wait,
        h(
          'p',
          {},
          `The physics engine did not load. Check the connection or local server and try again. ${e.message}`,
        ),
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
    const wish = ++this.wish;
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
      const m = await scene.model(this.mj, (bytes) => {
        if (mine === this.visit && wish === this.wish)
          this.wait.textContent = 'Loading the robot · ' + mb(bytes);
      });
      if (mine !== this.visit || wish !== this.wish) {
        m.delete();
        return;
      }
      await this.enter();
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
    this.room = null;
    this.fell.hidden = true;
    this.down = 0;
    // Stones that only fall have neither motors nor a ROS 2 node.
    this.side.offer('program', !!scene.topic);
    this.side.offer('graph', !!scene.topic);
    this.sys = createMachine();
    this.off = this.sys.on('burst', () => this.burst());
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
    this.off?.();
    this.unwatch?.();
    this.tools?.destroy();
    this.tools = null;
    this.files?.destroy();
    this.term?.dispose();
    this.graph?.destroy();
    this.view?.destroy();
    this.files = this.term = this.graph = this.view = this.tty = this.bg = null;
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

  /** The computer of a scene, before there is a model in it. */
  async enter() {
    const { sys } = this;
    sys.py = new PyClient(sys, python);
    this.bg = sys.newTty({ cols: 120 });
    await this.bg.boot();
  }
  /**
   * Puts a model into the room, and starts everything that belongs to it. The one that was there
   * before goes away, and the editor and the terminal stay as they are.
   */
  async run(m) {
    const { sys, scene, bg } = this;
    const here = () => sys === this.sys;
    if (!here()) {
      m.delete();
      return;
    }
    if (sys.physics) {
      this.running?.stop?.();
      this.running = null;
      bg.interrupt();
      await until(() => !here() || (!sys.physics && !bg.busy), 4000);
    }
    if (!here()) {
      m.delete();
      return;
    }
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
      bg.submit('ros2 run kit_physics simulate --ros-args -p model:=own');
      await until(() => sys.physics || !here(), 8000);
    } else {
      const { Physics } = await import('../../sim/physics.js');
      if (!here()) return;
      sys.physics = new Physics(this.mj, () => m, { start: scene.start });
      sys.emit('world');
    }
    const ph = sys.physics;
    if (!here() || !ph) return;
    if (ph.loose && ph.motors.length) upright(ph);
    // The world is as the model wants it, and "Back to normal" goes back to that.
    this.normal = { gravity: Math.max(0, -ph.m.opt.gravity[2]), friction: 1, step: ph.dt * 1000 };
    this.set = { ...this.normal };
    this.world();
    this.running = scene.run(this, ph);
    ph.brain = this.running.brain || null;
    fill(this.control, this.running.panel);
    const { curves } = scene;
    this.curves = new Curves(scene.signals(ph), typeof curves === 'function' ? curves(ph) : curves);
    fill(this.curvesBox, this.curves.el);
    if (this.view?.stage) this.aim(this.view.stage);
    if (scene.topic) {
      this.graph ??= new Graph(this.graphBox, sys);
      if (!this.files) await this.programPanel();
    }
  }
  /** The time step was too large for the physics. */
  burst() {
    this.running?.again?.();
    this.tell(
      'The numbers exploded, so it began again. With this time step, the physics cannot be calculated. Take a smaller one under “World”.',
    );
    clearTimeout(this.calm);
    this.calm = setTimeout(() => this.tell(''), 9000);
  }

  /** Turns the camera to the scene, as somebody wants to see it first. */
  aim(stage, turn = false) {
    const { look = {} } = this.scene;
    const ph = this.sys?.physics;
    const follow = look.follow ?? !!(ph?.loose && ph.motors.length);
    stage.still = !follow || !!look.still;
    stage.lowPitch = 0.03;
    if (turn) stage.look({ yaw: look.yaw ?? 0.8, pitch: look.pitch ?? 0.32 });
    if (look.dist) {
      const narrow = Math.min(1, stage.cam.aspect * 0.85);
      stage.look({ dist: look.dist / narrow, follow });
      if (look.target) stage.want.target.set(look.target[0], look.target[2], -look.target[1]);
    } else {
      const box = stage.content();
      if (box) stage.frameBox(box, { pad: follow ? 0.25 : 0.12, bar: this.view.barHeight(), follow });
      // What is mounted on the floor needs more room as soon as it moves.
      const loose = ph && Array.from(ph.m.jnt_type.slice(0, ph.m.njnt)).includes(0);
      this.room = ph && !loose ? ph.box() : null;
    }
    stage.touched = false;
    if (stage.lab === this.visit) return;
    stage.lab = this.visit;
    this.view.fitButton(() => this.aim(stage, true));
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
  /** Something has moved out of the picture: the camera steps back, unless somebody has moved it. */
  follow(ph) {
    const { room } = this;
    const { stage } = this.view;
    if (!room || !stage || stage.touched) return;
    const [lo, hi] = ph.box() || [];
    if (!lo) return;
    const size = Math.hypot(...[0, 1, 2].map((k) => room[1][k] - room[0][k]));
    const out = [0, 1, 2].some((k) => lo[k] < room[0][k] - 0.03 * size || hi[k] > room[1][k] + 0.03 * size);
    if (!out) return;
    const more = 0.05 * size;
    this.room = [
      room[0].map((x, k) => (lo[k] < x ? lo[k] - more : x)),
      room[1].map((x, k) => (hi[k] > x ? hi[k] + more : x)),
    ];
    this.room[0][2] = Math.max(0, this.room[0][2]);
    stage.frameBox(stage.boxOf(this.room), { pad: 0.08, bar: this.view.barHeight() });
  }
  /** From which side the camera looks, as an angle on the floor. */
  eye() {
    return (this.view?.stage?.view.yaw ?? 0) - Math.PI / 2;
  }

  // ---- every frame ----

  frame(dt) {
    const ph = this.sys.physics;
    if (ph && !this.scene.topic && !this.paused && ph.advance(dt * this.slow)) {
      this.again();
      this.burst();
    }
    this.view?.frame(dt);
    this.tools?.frame(dt);
    this.graph && this.side.now === 'graph' && this.graph.frame();
    if (!ph || !this.running) return;
    if (this.view?.stage?.phys?.items?.length) this.wait.hidden = true;
    // Fifteen times a second is enough for numbers and sliders.
    const t = performance.now();
    if (t - (this.shown || 0) > 65) {
      this.shown = t;
      this.running.frame?.();
    }
    if (!this.paused) this.curves.add(ph);
    if (this.side.now === 'curves') this.curves.draw();
    this.lead.hidden = !ph.led;
    // Whoever has fallen does not get up again. Say so, and offer a hand.
    const lies = ph.stood && !ph.held && !ph.drag && upright(ph) < 0.35;
    this.down = lies ? (this.down || 0) + dt : 0;
    this.fell.hidden = this.down < 0.7;
    const now = performance.now();
    if (now - (this.last || 0) < 120) return;
    this.last = now;
    this.follow(ph);
    const { gravity } = this.set;
    this.read.textContent = `${ph.time.toFixed(1)} s   ${ph.d.ncon} ${ph.d.ncon === 1 ? 'contact' : 'contacts'}${Math.abs(gravity - this.normal.gravity) > 0.01 ? `   gravity ${gravity.toFixed(2)}` : ''}`;
    if (this.tty && this.runButton) {
      const label =
        this.tty.busy && this.tty.title === 'python3 ~/' + this.file ? 'Stop the program' : 'Run the program';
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
    const box = h('div', { class: 'small-shell' });
    const state = h(
      'span',
      { class: 'fine', role: 'status' },
      'A ROS 2 node in Python. Change a number and run it.',
    );
    this.wrong = h('p', { class: 'code-wrong', role: 'alert', hidden: true });
    this.runButton = h(
      'button',
      { type: 'button', class: 'mini go', onclick: () => this.runProgram() },
      icon('play', 14),
      h('span', {}, 'Run the program'),
    );
    fill(
      this.code,
      h('div', { class: 'side-bar' }, this.runButton, state),
      this.wrong,
      editor,
      h('div', { class: 'phys-term' }, box),
    );
    const text = state.textContent;
    python.onState = (s, x, bytes) => {
      state.textContent = runtimeLabel('Python', s, bytes) || text;
    };
    sys.fs.put(inHome(file), code, { sys: false });
    this.files = new Files(editor, sys, { onSave: () => this.scene.onSave?.() });
    this.tty = sys.newTty({ cols: 60, rows: 7 });
    await this.tty.boot();
    if (sys !== this.sys) return;
    await this.files.show(inHome(file));
    this.tools = inlineWindows(sys, this.see, { existing: (name) => name === 'robot' });
    const term = await smallTerminals(box, this.tty, this.code.querySelector('.side-bar'), {
      size: 13,
      label: 'Terminal',
    });
    if (sys === this.sys) this.term = term;
    else term.dispose();
  }
  async runProgram() {
    if (!this.term) return;
    const line = 'python3 ~/' + this.file;
    if (this.tty.busy && this.tty.title === line) return this.tty.interrupt();
    const tty = await available(this.term.tty, line, () => this.term.add());
    if (!tty || tty.sys !== this.sys) return;
    this.tty = tty;
    tty.submit(line);
  }
  /** Puts a new program into the editor and shows it. */
  async program(file, code) {
    this.file = file;
    this.sys.fs.put(inHome(file), code, { sys: false });
    this.side.show('program');
    await this.files.show(inHome(file));
  }
  /** What is wrong with the model that somebody is writing. It stands above the text. */
  mistake(text) {
    if (!this.wrong) return;
    this.wrong.textContent = text;
    this.wrong.hidden = !text;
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
    const wish = ++this.wish;
    const main = await mainOf(src, '');
    if (wish !== this.wish) return;
    if (main) this.mine = { src, main };
    else if (this.mine) this.mine.src.add(src);
    else {
      this.sorry('There is no MuJoCo model and no URDF in these files.');
      return;
    }
    await this.openOwn();
  }
  async fromGitHub(link, robot = null) {
    const wish = ++this.wish;
    const late = () => wish !== this.wish;
    this.strip.set(robot?.id ?? null);
    this.tell(robot ? `Loading ${robot.short}…` : 'Asking GitHub…');
    try {
      const { listOf } = await import('../../content/robotfiles.js');
      const src = await fromHub(link, { list: robot ? listOf('physics', robot.id)?.[0] : null });
      if (late()) return;
      if (robot)
        fromPack(src, 'physics', robot.id, (bytes) => {
          if (!late()) this.tell('Loading ' + robot.short + ' · ' + mb(bytes));
        });
      const main = await mainOf(src, src.path);
      if (late()) return;
      if (!main) {
        const drawn = src.paths.some((p) => /\.(urdf|xacro)$/i.test(p));
        this.sorry(
          'There is no MuJoCo model and no finished URDF in this project.',
          drawn &&
            h(
              'a',
              { class: 'mini', href: `#tools/model/${link.trim()}` },
              icon('robot', 16),
              h('span', {}, 'Open it in the robot viewer'),
            ),
        );
        return;
      }
      this.mine = { src, main };
      history.replaceState(history.state, '', pathOf(`#tools/physics/${robot?.id || link.trim()}`));
      await this.openOwn(robot);
    } catch (e) {
      if (!late()) this.sorry(e.message + ' Check the link or open a local model file.');
    }
  }
  /** Something did not open. What was there before stays, and the strip shows that again. */
  sorry(text, more = null) {
    this.strip.set(this.sys ? (this.scene.robot ?? this.scene.id) : null);
    if (this.sys) {
      fill(this.note, text, ' ', more);
      this.note.hidden = false;
      return;
    }
    this.tell('');
    fill(
      this.wait,
      h('p', {}, text),
      h(
        'div',
        { class: 'side-bar' },
        more,
        mini('plus', 'Open other files', () => this.askForFiles()),
        mini('play', 'Show me the arm', () => this.open(SCENES[0].id)),
      ),
    );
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

const many = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;

/** A model from files: it can be edited, and is loaded again after every change. */
class OwnModel {
  constructor(lab, src, main, robot) {
    Object.assign(this, { lab, src, main, robot });
    this.texts = new Map(); // the files that somebody may edit
    this.bytes = new Map(); // the shapes, read once
    // Many robots are called scene.xml. Then the folder says more.
    const plain = /^scene\w*\.xml$/i.test(nameOf(main)) ? nameOf(dirOf(main)) || nameOf(main) : nameOf(main);
    this.scene = {
      id: 'own',
      robot: robot?.id,
      name: robot?.short || plain,
      look: { yaw: 0.8, pitch: 0.3 },
      topic: '/position_controller/commands',
      unit: 'one for each motor',
      run: (l, ph) => this.controls(ph),
      signals: (ph) => ({
        ...(ph.loose && ph.motors.length ? motion : {}),
        ...Object.fromEntries(
          ph.joints
            .slice(0, 40)
            .map((j) => [j.name, { unit: j.slides ? 'm' : 'rad', read: (p) => p.d.qpos[j.q] ?? 0 }]),
        ),
      }),
      curves: (ph) =>
        ph.loose && ph.motors.length
          ? ['speed ahead', 'height', 'lean forwards']
          : ph.joints.slice(0, 3).map((j) => j.name),
      program: () => ({ file: 'move.py', code: this.code || '# This model has no motors.\n' }),
      onSave: () => this.changed(),
    };
  }
  get here() {
    return this.visit === this.lab.visit;
  }
  /** Reads the files and makes the model. first: nothing of it is in the room yet. */
  async load(first = true) {
    const { lab } = this;
    if (first) lab.tell('Reading the model…');
    let m = null;
    try {
      if (first) await lab.enter();
      const g = await gatherPhysics(this.src, this.main, {
        keep: this.texts,
        have: this.bytes,
        on: (n, all) => this.here && first && lab.tell(`Loading ${all} files: ${n} done`),
      });
      if (!this.here) return;
      if (first) lab.tell('');
      if (g.missing.length) {
        this.lacking(g.missing);
        return;
      }
      lab.lack.hidden = true;
      m = modelFrom(lab.mj, g.files, this.main);
      // Motors without an angle to follow push with a force.
      const force =
        m.nu > 0 && Array.from({ length: m.nu }, (_, i) => m.actuator_biastype[i]).every((x) => x === 0);
      this.scene.topic = force ? '/effort_controller/commands' : '/position_controller/commands';
      lab.mistake('');
    } catch (e) {
      if (!this.here) return;
      lab.tell('');
      await this.failed(e.message);
      return;
    }
    this.give();
    await lab.run(m);
    if (this.here) this.give();
  }
  /** Puts the texts into the home folder, where the editor finds them. */
  give() {
    const { fs } = this.lab.sys;
    for (const [p, text] of this.texts)
      if (!fs.isFile(inHome(p)) || fs.read(inHome(p)) !== text) fs.put(inHome(p), text, { sys: false });
  }
  /** The model cannot be read. The text stays open, with the mistake above it. */
  async failed(text) {
    const { lab } = this;
    const own = this.texts.get(this.main);
    const where = own && /not complete/.test(text) ? xmlMistake(own) : '';
    const say = where ? `MuJoCo cannot read this model: ${where}` : text;
    if (!lab.sys.physics) {
      fill(
        lab.wait,
        h('p', {}, say),
        h(
          'div',
          { class: 'side-bar' },
          mini('plus', 'Open other files', () => lab.askForFiles()),
        ),
      );
      lab.wait.hidden = false;
    }
    if (!own) return;
    this.give();
    if (!lab.files) await lab.programPanel();
    if (!this.here) return;
    lab.mistake(lab.sys.physics ? `${say}. The picture shows the last model that worked.` : say);
    if (!lab.sys.physics) await this.edit();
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

  /** What somebody can do with the model: drive it, or move its joints. */
  controls(ph) {
    const { lab } = this;
    const force = pushes(ph.motors);
    const topic = this.scene.topic;
    const dog = DogWalk.of(ph);
    const flyer = Flyer.of(ph);
    this.code = dog
      ? walkProgram(dog, topic)
      : flyer
        ? flyProgram(flyer, topic)
        : ph.motors.length
          ? moveProgram(ph.motors, topic, ph.loose)
          : '';
    const before = lab.sys.fs;
    if (lab.files && before.isFile(inHome('move.py')) && before.read(inHome('move.py')) === this.wrote)
      before.put(inHome('move.py'), this.code, { sys: false });
    this.wrote = this.code;

    const facts = `${this.scene.name}: ${many(ph.motors.length, 'motor')}, ${many(ph.joints.length, 'joint')}.`;
    const about = [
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
    ];
    const mass = ph.m.body_subtreemass[Math.min(1, ph.m.nbody - 1)];
    if (dog) {
      const { steps, stride, lift } = dog.gait;
      return driver(ph, dog, {
        text: facts,
        keys: 'Drive it',
        force: 4 * mass,
        numbers: [
          'Its gait',
          dog.gait,
          {
            steps: ['steps per second', steps * 0.6, steps * 1.4],
            stride: ['length of a step, in m', 0.02, stride * 1.5],
            lift: ['height of a step, in m', 0.01, lift * 1.8],
          },
        ],
        more: [
          h(
            'p',
            { class: 'fine' },
            'The page has found the four legs of this model and moves them with the same controller as every robot dog here: two diagonal feet push while the other two swing.',
          ),
          about,
        ],
      });
    }
    if (flyer)
      return driver(ph, flyer, {
        text: facts,
        keys: 'Fly it',
        force: 9 * mass,
        up: true,
        numbers: [
          'The controller',
          flyer.gains,
          {
            height: ['how it holds the height', 0, 14],
            lean: ['how it answers to a lean', 0, flyer.gains.lean * 2.5],
            brake: ['how it brakes the turning', 0, flyer.gains.brake * 2.5],
          },
        ],
        more: [
          h(
            'p',
            { class: 'fine' },
            'The page has measured what each motor of this model does, and flies it with that. Its first motors decide how quickly it can answer.',
          ),
          about,
        ],
      });

    const brain = force ? new Hold(ph) : ph.motors.length ? new Wave(ph) : null;
    // A robot on two legs falls without a program that balances it. So it is held until somebody moves it.
    const held = ph.loose && ph.motors.length > 0 && !staysUp(ph, brain);
    const wait = () => {
      ph.held = lab.sys.ownModel.held = held;
    };
    wait();
    lab.hold(ph);
    const rows = ph.motors.map((a, i) => {
      const { joint } = a;
      const turns = joint && !joint.slides && (a.angle || force);
      const [lo, hi] = !force ? [a.lo, a.hi] : joint.limited ? [joint.lo, joint.hi] : [-Math.PI, Math.PI];
      return slider(
        a.name,
        {
          lo,
          hi,
          value: force ? brain.goals[i] : ph.d.ctrl[i],
          show: turns
            ? (x) => `${((x * 180) / Math.PI).toFixed(0)}°`
            : joint?.slides && a.angle
              ? (x) => `${(x * 1000).toFixed(0)} mm`
              : (x) => x.toFixed(Math.abs(hi) >= 100 ? 0 : 2),
        },
        (x) => {
          ph.held = false;
          if (brain.stop) brain.stop();
          if (force) brain.goals[i] = x;
          else ph.d.ctrl[i] = x;
        },
      );
    });
    const all = mini('play', 'Move them all', () => {
      ph.held = false;
      if (brain.on) brain.stop();
      else brain.go();
    });
    let shown = null;
    return {
      brain,
      panel: [
        h(
          'p',
          { class: 'lab-say' },
          ph.motors.length ? facts : 'This model has no motors. Pull at it with the mouse.',
        ),
        held &&
          h(
            'p',
            {},
            'It cannot stand by itself, because no program balances it. So it is held until you move something.',
          ),
        !force && !ph.loose && ph.motors.length > 1 && h('div', { class: 'side-bar' }, all),
        rows,
        about,
      ],
      again: wait,
      frame() {
        if (lab.side.now !== 'control') return;
        rows.forEach((s, i) => s.set(force && !ph.led ? brain.goals[i] : ph.d.ctrl[i]));
        if (brain && brain.on !== shown && !force) {
          shown = brain.on;
          fill(all, icon(shown ? 'stop' : 'play', 16), h('span', {}, shown ? 'Stop' : 'Move them all'));
        }
      },
    };
  }
  async edit() {
    this.lab.side.show('program');
    await this.lab.files?.show(inHome(this.main));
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
      if (edited) this.load(false);
    }, 700);
  }
}
