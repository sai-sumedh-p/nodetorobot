// The scenes of the physics lab. A scene says which model it needs, how it is
// controlled by hand, and which ROS 2 program does the same.
//
//   model(mj)          makes the MuJoCo model
//   run(lab, ph)       starts the controller; returns { panel, brain, stop, onTap, ... }
//   program(lab)       { file, code } for the tab "Program"
import { h } from '../dom.js';
import { mini, pad, slider } from './parts.js';
import { ARM_SCENE, CUBE, CUBES, MODELS } from '../../content/labmodels.js';
import { BALANCE, HOVER, WALK, movesProgram } from '../../content/physics.js';
import { ArmHand, Picker } from '../../sim/armhand.js';
import { Balance, Hover, Trot, attitude } from '../../sim/labbrains.js';
import { modelFrom } from '../../sim/physics.js';
import { asset } from '../../core/where.js';
import { meter, sturdy } from '../../core/download.js';

const degrees = (x) => `${((x * 180) / Math.PI).toFixed(0)}°`;
const say = (...text) => h('p', { class: 'lab-say' }, ...text);
const fine = (text) => h('p', { class: 'fine' }, text);
const free = (ph, i) => ph.d.qpos[i];

// ---- the arm ----

let armFiles = null;
/** The files of the SO-101: 1.1 MB, once. */
const loadArm = (update) =>
  (armFiles ??= (async () => {
    const { openPack } = await import('../../data/pack.js');
    const r = await sturdy((...a) => fetch(...a), { tell: meter(update) })(
      asset('vendor/robots/so101.bin.gz'),
    );
    const raw = await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const pack = openPack(new Uint8Array(raw));
    const files = new Map();
    for (const [name, bytes] of pack) if (/\.stl$/i.test(name)) files.set(`assets/${name}`, bytes());
    files.set('so101.xml', pack.get('so101.xml')());
    files.set('scene.xml', new TextEncoder().encode(ARM_SCENE));
    return files;
  })().catch((e) => {
    armFiles = null;
    throw e;
  }));

const REST = [0, -1, 0.9, 1.1, 0];
const TOWER = [0.2, 0.1];
const SPOTS = CUBES.map(([x, y]) => [x, y]);
const ARM = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll'];

const arm = {
  id: 'arm',
  name: 'Arm and cubes',
  note: 'the SO-101 picks and stacks',
  look: { yaw: 0.95, pitch: 0.42, dist: 0.92, target: [0.14, 0.09, 0.02], follow: false },
  topic: '/position_controller/commands',
  unit: 'angles in rad: shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll, gripper',
  async model(mj, update) {
    const files = await loadArm(update);
    return modelFrom(mj, files, 'scene.xml');
  },
  start(d) {
    // The arm starts folded. Its joints come first in the list of positions.
    REST.forEach((q, i) => {
      d.qpos[i] = q;
      d.ctrl[i] = q;
    });
    d.qpos[5] = 0.75;
    d.ctrl[5] = 0.75;
  },
  run(lab, ph) {
    const hand = new ArmHand(ph, { joints: ARM, tip: 'gripperframe', palm: 'gripper' });
    const names = CUBES.map((_, i) => `cube_${i}`);
    const picker = new Picker(ph, hand, { things: names, half: CUBE, rest: REST });
    const bodies = names.map((n) => ph.bodies.indexOf(n));
    const status = say('');
    const tell = (t) => {
      status.textContent = t;
    };
    let auto = false;
    const show = () => {
      auto = true;
      tell('The arm builds a tower, all by itself. Click on a cube to take over.');
      picker.start(picker.show(...TOWER, SPOTS));
    };
    const idle = () => {
      const held = picker.holding !== null;
      tell(
        held
          ? 'Now click where the cube should go: on the floor, or on another cube.'
          : 'Click on a cube, and the arm picks it up.',
      );
    };
    /** Whatever somebody clicks on. */
    const onTap = (hit) => {
      if (!hit) return;
      const cube = bodies.indexOf(hit.body);
      const wasAuto = auto;
      auto = false;
      if (picker.busy && !wasAuto) {
        tell('One moment, the arm is still moving.');
        return;
      }
      if (picker.holding !== null) {
        const [x, y] = cube >= 0 ? picker.where(cube) : hit.point;
        if (cube === picker.holding) return;
        tell('Putting it down…');
        picker.start(picker.place(x, y), (ok) =>
          ok ? idle() : tell('The arm cannot reach that place. Try one that is closer.'),
        );
        return;
      }
      if (cube < 0) {
        if (wasAuto) picker.stop();
        idle();
        return;
      }
      tell('Picking it up…');
      picker.start(picker.pick(cube), (ok) =>
        ok ? idle() : tell('It slipped away. Click on it once more.'),
      );
    };
    const joints = ARM.map((n, i) => {
      const j = ph.joints.find((x) => x.name === n);
      return slider(n, { lo: j.lo, hi: j.hi, value: REST[i], show: degrees }, (x) => {
        auto = false;
        picker.stop();
        picker.q[i] = x;
        hand.hold(picker.q);
        tell('You move the joints yourself.');
      });
    });
    const grip = slider('gripper', { lo: -0.15, hi: 1.6, value: 0.75, show: degrees }, (x) => {
      auto = false;
      picker.stop();
      picker.holding = null;
      ph.d.ctrl[picker.motor] = x;
    });
    const count = h('b', {}, '0');
    const panel = [
      status,
      h(
        'div',
        { class: 'side-bar' },
        mini('play', 'Build a tower', show),
        mini('stop', 'Stop', () => {
          auto = false;
          picker.stop();
          idle();
        }),
        mini('reset', 'Fold the arm', () => {
          auto = false;
          picker.start(picker.home(), idle);
        }),
      ),
      h('h3', {}, 'Joints'),
      joints,
      grip,
      h('h3', {}, 'From your moves to a ROS 2 program'),
      h('p', {}, 'The lab has written down ', count, ' moves of the arm.'),
      h(
        'div',
        { class: 'side-bar' },
        mini('code', 'Write them as a program', () => {
          if (picker.way.length) lab.program('my_moves.py', movesProgram(picker.way));
        }),
        mini('x', 'Forget them', () => {
          picker.way.length = 0;
        }),
      ),
      fine(
        'The program is a real node in Python. On your own SO-101 with ros2_control, the same topic moves the real arm.',
      ),
    ];
    show();
    const brain = {
      tick: () => picker.tick(),
      // A ROS 2 program has moved the arm: go on from where it stands.
      takeOver() {
        picker.q = hand.held();
        picker.holding = null;
        auto = false;
        idle();
      },
      reset() {
        picker.stop();
        picker.q = [...REST];
        picker.holding = null;
        picker.way.length = 0;
        show();
      },
    };
    return {
      panel,
      brain,
      onTap,
      clickable: (body) => bodies.includes(body),
      frame() {
        const now = hand.held();
        joints.forEach((s, i) => s.set(now[i]));
        grip.set(ph.d.ctrl[picker.motor]);
        count.textContent = String(picker.way.length);
      },
      stop: () => hand.free(),
    };
  },
  signals: (ph) => ({
    ...Object.fromEntries(
      ph.joints.slice(0, 6).map((j) => [j.name, { unit: 'rad', read: (p) => p.d.qpos[j.q] }]),
    ),
    'force of the gripper': { unit: 'Nm', read: (p) => p.d.actuator_force[5] },
  }),
  curves: ['shoulder_pan', 'elbow_flex', 'gripper'],
  program: () => ({
    file: 'my_moves.py',
    // One cube from its place onto another one. These numbers were written down here.
    code: movesProgram(FIRST_MOVES),
  }),
};
const FIRST_MOVES = [
  [0.137, -0.226, 0.092, 1.417, 1.573, 0.75, 0.9],
  [0.137, 0.182, 0.156, 0.933, 1.569, 0.75, 0.5],
  [0.137, 0.182, 0.156, 0.933, 1.569, -0.05, 0.6],
  [0.137, -0.226, 0.092, 1.417, 1.573, -0.05, 0.6],
];

// ---- robots that drive ----

/** What all robots with a free body have in common. */
export const motion = {
  height: { unit: 'm', read: (p) => free(p, 2) },
  'speed ahead': {
    unit: 'm/s',
    read: (p) => p.d.qvel[0] * Math.cos(attitude(p).yaw) + p.d.qvel[1] * Math.sin(attitude(p).yaw),
  },
  'lean forwards': { unit: 'rad', read: (p) => attitude(p).pitch },
  'lean sideways': { unit: 'rad', read: (p) => attitude(p).roll },
  direction: { unit: 'rad', read: (p) => attitude(p).yaw },
};
const push = (ph, force) =>
  mini('wrench', 'Push it', () => {
    const a = Math.random() * 6.28;
    ph.push(1, [force * Math.cos(a), force * Math.sin(a), 0], 0.12);
  });
/** On a phone there are no arrow keys. */
const howTo = (what, up) =>
  globalThis.matchMedia?.('(pointer: coarse)').matches
    ? `${what} with these buttons.`
    : `${what} with the arrow keys or with W, A, S and D.${up ? ' R goes higher, F goes lower.' : ''}`;
/** A panel with the pad, a push, and one slider for every number of the controller. */
export function driver(ph, brain, { keys, text = '', force, up = false, numbers, more = [] }) {
  const drive = pad(brain.go, { up });
  const [title, target, list] = numbers;
  return {
    brain: {
      tick: () => brain.tick(),
      reset: () => brain.reset(),
      takeOver: () => {
        brain.reset();
        brain.resume?.();
      },
    },
    panel: [
      say(`${howTo(keys, up)} ${text}`.trim()),
      drive,
      h('div', { class: 'side-bar' }, push(ph, force)),
      h('h3', {}, title),
      Object.entries(list).map(([key, [name, lo, hi]]) =>
        slider(name, { lo, hi, value: target[key] }, (x) => {
          target[key] = x;
        }),
      ),
      more,
    ],
    stop: () => drive.stop(),
  };
}

const dog = {
  id: 'dog',
  name: 'Robot dog',
  note: 'drive it with the keys',
  look: { yaw: 0.9, pitch: 0.36, dist: 1.25, follow: true },
  topic: MODELS.walker.cmd,
  unit: MODELS.walker.unit,
  imu: true,
  hold: MODELS.walker.hold,
  start: MODELS.walker.start,
  model: (mj) => mj.MjModel.from_xml_string(MODELS.walker.xml),
  run(lab, ph) {
    const brain = new Trot(ph);
    return driver(ph, brain, {
      keys: 'Drive it',
      text: 'Two diagonal legs swing while the other two push.',
      force: 5,
      numbers: [
        'Its gait',
        brain.gait,
        {
          steps: ['steps per second', 2, 6],
          swing: ['swing of the hips', 0.05, 0.4],
          lift: ['lift of the feet', 0.1, 1],
        },
      ],
      more: fine('Make the swing larger and it gets faster, until it trips.'),
    });
  },
  signals: () => motion,
  curves: ['speed ahead', 'lean forwards', 'height'],
  program: () => ({ file: 'walk.py', code: WALK }),
};

const wobble = {
  id: 'balance',
  name: 'Balancing robot',
  note: 'two wheels and a controller',
  look: { yaw: 0.85, pitch: 0.3, dist: 0.95, follow: true },
  topic: MODELS.balance.cmd,
  unit: MODELS.balance.unit,
  imu: true,
  start: MODELS.balance.start,
  model: (mj) => mj.MjModel.from_xml_string(MODELS.balance.xml),
  run(lab, ph) {
    const brain = new Balance(ph);
    return driver(ph, brain, {
      keys: 'Drive it',
      text: 'It would fall over at once, but a controller moves the wheels under it, a hundred times a second. Push it, or pull at it with the mouse.',
      force: 2.2,
      numbers: [
        'The controller',
        brain.gains,
        {
          lean: ['how it answers to the lean', 0, 10],
          turn: ['how it brakes the fall', 0, 1.2],
          speed: ['how it brakes the wheels', 0, 2],
          place: ['how it returns to its place', 0, 2],
        },
      ],
      more: fine('Set one of them to zero and look at what happens. If it falls, press “Start again”.'),
    });
  },
  signals: () => ({
    ...motion,
    'left motor': { unit: 'Nm', read: (p) => p.d.ctrl[0] },
  }),
  curves: ['lean forwards', 'left motor', 'speed ahead'],
  program: () => ({ file: 'balance.py', code: BALANCE }),
};

const drone = {
  id: 'drone',
  name: 'Drone',
  note: 'four propellers hold it up',
  look: { yaw: 0.8, pitch: 0.24, dist: 1.5, follow: true },
  topic: MODELS.drone.cmd,
  unit: MODELS.drone.unit,
  imu: true,
  model: (mj) => mj.MjModel.from_xml_string(MODELS.drone.xml),
  run(lab, ph) {
    const brain = new Hover(ph);
    return driver(ph, brain, {
      keys: 'Fly it',
      force: 3,
      up: true,
      numbers: [
        'The controller',
        brain.gains,
        {
          height: ['how it holds the height', 0, 14],
          lean: ['how it answers to a lean', 0, 8],
          brake: ['how it brakes the turning', 0, 1.2],
        },
      ],
      more: fine(
        'It cannot fly sideways without leaning. So a controller first decides how much to lean, and then how fast every propeller has to turn.',
      ),
    });
  },
  signals: () => ({
    ...motion,
    'thrust front left': { unit: 'N', read: (p) => p.d.ctrl[0] },
  }),
  curves: ['height', 'lean forwards', 'thrust front left'],
  program: () => ({ file: 'hover.py', code: HOVER }),
};

// ---- things that fall ----

const things = {
  contacts: { unit: '', read: (p) => p.d.ncon },
};
const dominoes = {
  id: 'dominoes',
  name: 'Dominoes',
  note: 'forty stones and a ball',
  look: { yaw: 0.5, pitch: 0.6, follow: false },
  model: (mj) => mj.MjModel.from_xml_string(MODELS.dominoes.xml),
  run: (lab) => ({
    panel: [
      say('The ball rolls down the ramp and hits the first stone.'),
      h(
        'div',
        { class: 'side-bar' },
        mini('reset', 'Set them up again', () => lab.again()),
      ),
      h(
        'p',
        {},
        'Try it with the gravity of the Moon, or without friction, under “World”. What has to change so that the last stone stays up?',
      ),
    ],
  }),
  signals: () => things,
  curves: ['contacts'],
};
const tower = {
  id: 'tower',
  name: 'Tower',
  note: 'throw a ball at it',
  look: { yaw: 0.9, pitch: 0.28, follow: false },
  model: (mj) => mj.MjModel.from_xml_string(MODELS.tower.xml),
  run(lab, ph) {
    const ball = ph.joints.length ? 0 : ph.m.body_dofadr[ph.bodies.indexOf('ball')];
    const seat = ph.m.jnt_qposadr[ph.m.body_jntadr[ph.bodies.indexOf('ball')]];
    /** Throws the ball from where the camera stands to a height of the tower. */
    const shoot = (speed) => {
      const { d } = ph;
      const a = lab.eye();
      const from = [Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0.2];
      d.qpos.set([...from, 1, 0, 0, 0], seat);
      d.qvel.set([-Math.cos(a) * speed, -Math.sin(a) * speed, 0.35, 0, 0, 0], ball);
    };
    return {
      panel: [
        say('Pull single stones out with the mouse, or throw the ball.'),
        h(
          'div',
          { class: 'side-bar' },
          mini('target', 'Throw it gently', () => shoot(2)),
          mini('target', 'Throw it hard', () => shoot(6)),
        ),
        h(
          'p',
          {},
          'Then make the time step larger under “World”. From 12 ms on, the stones tremble, and at 25 ms the tower falls apart. This is how simulations go wrong: they calculate too rarely.',
        ),
      ],
    };
  },
  signals: () => things,
  curves: ['contacts'],
};

export const SCENES = [arm, dog, wobble, drone, dominoes, tower];
