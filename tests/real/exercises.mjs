// The exercises, the node maker, two levels and typical mistakes in packages with types, on two computers:
// the simulator and a real ROS 2 do the same, and every solution has to work in both.
// node tests/real/exercises.mjs out [WORD]   writes out/exercises.json (what to do, for workspaces.py)
// and out/exercises-sim.json (what the simulator answers). WORD: only scenes with this word.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { exercise } from '../../site/js/content/exercises/index.js';
import { ROBOTS as ASKED } from '../../site/js/content/exercises/ask.js';
import { ROBOTS as JOBS } from '../../site/js/content/exercises/job.js';
import { interfaces } from '../../site/js/content/exercises/code.js';
import { KINDS, define, make } from '../../site/js/content/nodemaker.js';
import { combine, parseLessons } from '../../site/js/content/parse.js';
import { SOLVED, inCpp } from '../cppsolutions.mjs';
import { HOME, both, command, withFlag } from './scene.mjs';

withFlag(fileURLToPath(import.meta.url));
const [out = 'out', only] = process.argv.slice(2);
const abs = (p) => p.replace('~', HOME);
const rx = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The way through a solution, as a list for both computers. */
const steps = (seq) =>
  seq.flatMap((x) =>
    x.c
      ? [command(x.t, x.c)]
      : x.put
        ? [{ files: { [abs(x.put)]: x.text }, gone: [] }]
        : x.edit
          ? [{ edit: x.edit, from: x.from, to: x.to }]
          : x.stop
            ? [{ stop: x.stop }]
            : x.wait
              ? [{ wait: x.wait / 1000 }]
              : [],
  );
/** What is there when an exercise begins: only the source. It is built for real, too. */
async function before(def, { how = 'colcon build', running = [] } = {}) {
  const files = {};
  const take = (p, text) => {
    if (!/\/(install|build|log)\//.test(p)) files[abs(p)] = text;
  };
  await def.setup({
    write: take,
    file: (p) => files[abs(p)] ?? '',
    fs: { link() {}, rm() {}, mkdir() {}, home: HOME },
    sys: { types: { register() {} } },
    background: (c) => running.push(c),
  });
  const src = Object.keys(files).some((p) => p.includes('/src/'));
  return [{ files, gone: [] }, ...(src ? [{ sh: `cd ~/ros2_ws && ${how}`, secs: 170 }] : [])];
}
/** Python does not know [^], which is "any letter" in JavaScript. */
const any = (say) => say.replaceAll('[^]', '[\\s\\S]');
const quick = (c, say, secs = 25) => ({ c, say: any(say), secs });

/** One exercise. The proof: the graph is as its table says, and messages flow on every topic. */
async function solved(id, cpp = false) {
  const { d: def, all: seq } = cpp ? inCpp(id) : { d: exercise(id) };
  const step = seq ? { ...def.steps[0], seq } : def.steps[0];
  const table = def.steps.find((x) => x.table)?.table;
  const list = await before(def);
  const proof = [];
  if (step.sheet) {
    // Somebody else has started the programs: here they run in terminals of their own.
    const running = [];
    await def.ready({ background: (c) => running.push(c) });
    running.forEach((c, i) => list.push(command(10 + i, c)));
    for (const x of step.sheet) list.push(command(1, x.how));
    // The parameter has another value by then, because one of the tasks was to change it.
    for (const x of step.sheet)
      if (x.ok && !/param get/.test(x.how))
        proof.push(quick(x.how, x.seen instanceof RegExp ? x.seen.source : rx(x.seen)));
  } else list.push(...steps(step.seq));
  const source = `source ${
    step.seq
      .find((x) => /_ws\/src/.test(x.c || x.put || ''))
      ?.c?.split(' ')
      .pop()
      .replace(/\/src.*$/, '') || '~/ros2_ws'
  }/install/setup.bash; `;
  if (table && !step.sheet)
    for (const t of table.topics) {
      proof.push(
        quick(
          `ros2 topic info ${t.topic}`,
          `Type: ${rx(t.type)}\\s+Publisher count: ${t.sends.length}\\s+Subscription count: ${t.gets.length}`,
        ),
      );
      if (!id.startsWith('hard') || t !== table.topics[0])
        proof.push(quick(`${source}ros2 topic echo --once ${t.topic}`, '^---$'));
    }
  if (id.startsWith('ask')) {
    const c = ASKED.find((x) => x.title === def.title);
    const call = step.seq.find((x) => /^ros2 service call/.test(x.c || '')).c.split(' "')[0];
    const yaml = (v) =>
      v && typeof v === 'object'
        ? `{${Object.entries(v)
            .map(([k, x]) => `${k}: ${yaml(x)}`)
            .join(', ')}}`
        : typeof v === 'number' && Number.isInteger(v)
          ? `${v}.0`
          : String(v);
    for (const q of c.probes)
      proof.push(
        quick(
          `${source}${call} "${yaml(q)}"`,
          Object.entries(c.solve(q))
            .map(
              ([k, v]) =>
                `${k}=${rx(typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v).slice(0, 5))}`,
            )
            .join('[^]*'),
        ),
      );
  }
  if (id.startsWith('job')) {
    const c = JOBS.find((x) => x.title === def.title);
    const send = step.seq.find((x) => /send_goal/.test(x.c || '')).c.replace(/: \d+\}"/, ': 3}"');
    proof.push(quick(`${source}${send}`, `done: 1[^]*done: 3[^]*${c.done}: 3[^]*SUCCEEDED`));
  }
  if (id.startsWith('hard'))
    proof.push(quick('ros2 param get /' + table.nodes[1] + ' timeout', 'value is: 1\\.0'));
  for (const x of new Set(
    step.seq.filter((s) => /^ros2 (run|launch)/.test(s.c || '') && !/ask_/.test(s.c)).map((s) => s.t),
  ))
    proof.push({ term: x, say: '^(?![^]*Traceback)[^]*$' });
  return { id: cpp ? `cpp-${id}` : id, steps: list, proof };
}

// ---- levels ----
const LESSONS = {
  c5: [quick('ros2 topic echo --once /turtle1/pose', '^x: (7\\.9|8\\.)[^]*^y: (2\\.9|3\\.)')],
  c6: [quick('ros2 topic echo --once /turtle1/pose', '^x: (4\\.9|5\\.)[^]*^y: (8\\.9|9\\.)')],
  e3: [
    quick(
      'ros2 action send_goal /fibonacci example_interfaces/action/Fibonacci "{order: 3}"',
      '- 2[^]*SUCCEEDED',
    ),
  ],
};
/** A level from its first step to its last, with the solutions that are shown there. */
async function lesson(id) {
  const from = (f) => fileURLToPath(new URL(`../../site/js/content/${f}`, import.meta.url));
  const logic = (await import(`../../site/js/content/${id[0]}.js`)).default[id];
  const def = combine(parseLessons(readFileSync(from(`${id[0]}.md`), 'utf8'))[id], logic);
  const running = [];
  const list = await before(def, { how: 'colcon build --symlink-install', running });
  running.forEach((c, i) => list.push(command(8 + i, c)));
  // Nobody types into an editor here: the files come from the solution.
  const seq = def.steps
    .flatMap((s) => s.seq)
    .map((x) => (x.c ? { ...x, c: x.c.replace(/ && nano .*/, '') } : x));
  return { id: `level-${id}`, steps: [...list, ...steps(seq)], proof: LESSONS[id] };
}

// ---- the node maker ----
const P = (kind, more = {}) => ({ ...KINDS[kind], kind, ...more });
const OWN = 'string name\ngeometry_msgs/Point position\nfloat64 speed';
define('my_interfaces/msg/RobotState', OWN);
const EVERYTHING = [
  P('pub'),
  P('sub', { name: '/status' }),
  P('param'),
  P('param', { name: 'robot_name', value: 'kit' }),
  P('param', { name: 'tries', value: '3' }),
  P('srv'),
  P('cli'),
  P('act'),
  P('goal'),
];
const MADE = {
  everything: EVERYTHING,
  drive: [
    P('param'),
    P('pub', { name: '/cmd_vel', type: 'geometry_msgs/msg/Twist', hz: 10 }),
    P('sub', { name: '/scan', type: 'sensor_msgs/msg/LaserScan' }),
    P('srv', { name: '/robot/stop', type: 'std_srvs/srv/Trigger' }),
    P('srv', { name: '/robot/lamp', type: 'std_srvs/srv/SetBool' }),
  ],
  types: ['Pose', 'PoseStamped']
    .map((t, i) => P('pub', { name: `/p${i}/x`, type: `geometry_msgs/msg/${t}` }))
    .concat(
      ['Range', 'Temperature', 'BatteryState', 'LaserScan', 'Imu', 'JointState'].map((t, i) =>
        P('pub', { name: `/s${i}/x`, type: `sensor_msgs/msg/${t}`, hz: 5 }),
      ),
    ),
  own: [P('pub', { name: '/state', type: 'my_interfaces/msg/RobotState' })],
};
function made(lang, name) {
  const m = make({
    lang,
    pkg: 'my_package',
    node: 'my_node',
    parts: MADE[name],
    own: name === 'own' ? [{ type: 'my_interfaces/msg/RobotState', text: OWN }] : [],
  });
  if (m.problems.length) throw new Error(JSON.stringify(m.problems));
  const list = m.steps.flatMap((s) => s.items);
  return {
    id: `made-${lang}-${name}`,
    steps: [
      { files: { [`${HOME}/.bashrc`]: 'source /opt/ros/lyrical/setup.bash\n' }, gone: [] },
      ...steps(list),
    ],
    proof: [
      quick(
        'ros2 node info /my_node',
        MADE[name]
          .filter((p) => p.type)
          .map((p) => `(?=[^]*${rx(p.name)}: ${rx(p.type)})`)
          .join('') + '[^]*',
      ),
      ...MADE[name]
        .filter((p) => p.kind === 'pub')
        .map((p) => quick(`source ~/ros2_ws/install/setup.bash; ros2 topic echo --once ${p.name}`, '^---$')),
      { term: 1, say: '^(?![^]*(Traceback|terminate called))[^]*my_node[^]*$' },
    ],
  };
}

// ---- mistakes in a package with types ----
const DEF = 'string name\ngeometry_msgs/Point position\nfloat64 weight\n';
const SRV = 'srv/Weigh.srv';
const ACTION = 'action/Lift.action';
const CM = 'CMakeLists.txt';
const MSG = 'msg/Crate.msg';
const pack = (files) => interfaces('depot_interfaces', files, ['geometry_msgs']);
const GOOD = pack({ [MSG]: DEF });
const GOOD_SRV = pack({ [SRV]: 'geometry_msgs/Point place\n---\nfloat64 weight\n' });
const GOOD_ACTION = pack({ [ACTION]: 'float64 height\n---\nbool done\n---\nfloat64 now\n' });
const put = (a, b) => ({ [MSG]: (t) => t.replace(a, b) });
const FACES = {
  dependencies: { [CM]: (t) => t.replace(/ *DEPENDENCIES.*\n/, '') },
  find: { [CM]: (t) => t.replace(/find_package\(geometry_msgs.*\n/, '') },
  generators: { [CM]: (t) => t.replace(/find_package\(rosidl.*\n/, '') },
  after: {
    [CM]: (t) =>
      t
        .replace('ament_package()\n', '')
        .replace('rosidl_generate_interfaces', 'ament_package()\n\nrosidl_generate_interfaces'),
  },
  file: { [CM]: (t) => t.replace('msg/Crate.msg', 'msg/Crates.msg') },
  camel: { [MSG]: (t) => t.replace('weight', 'weightKg') },
  type: { [MSG]: (t) => t.replace('string', 'strin') },
  unknown: { [MSG]: (t) => t.replace('Point', 'Pointt') },
  group: { 'package.xml': (t) => t.replace(/.*member_of_group.*\n/, '') },
  order: { [MSG]: (t) => t.replace('string name', 'name string') },
  // The name of a type as it stands in every program, but not in a .msg file.
  full: put('geometry_msgs/Point', 'geometry_msgs/msg/Point'),
  lonely: put('float64 weight', 'float64'),
  semicolon: put('float64 weight', 'float64 weight;'),
  own: put('float64 weight', 'Weight weight'),
  string: put('string name', 'String name'),
  header: put('string name', 'Header header\nstring name'),
  constant: put('string name', 'uint8 red=1\nstring name'),
  value: put('string name', 'uint8 RED=1000\nstring name'),
  default: put('float64 weight', 'float64 weight heavy'),
  twice: put('float64 weight', 'float64 weight\nfloat64 weight'),
  list: put('float64 weight', 'float64[x] weight'),
  class: put('string name', 'string class'),
  from: put('string name', 'string from'),
  nodash: { [SRV]: (t) => t.replace('---\n', '') },
  request: { [SRV]: (t) => t.replace('geometry_msgs/Point', 'geometry_msgs/msg/Point') },
  response: { [SRV]: (t) => t.replace('float64 weight', 'double weight') },
  srvdeps: { [SRV]: (t) => t, [CM]: (t) => t.replace(/ *DEPENDENCIES.*\n/, '') },
  onedash: { [ACTION]: (t) => t.replace('---\nfloat64 now\n', '') },
  feedback: { [ACTION]: (t) => t.replace('float64 now', 'float64 rightNow') },
};
function mistake(name) {
  const at = (f) => `${HOME}/ros2_ws/src/depot_interfaces/${f}`;
  const base = FACES[name][SRV] ? GOOD_SRV : FACES[name][ACTION] ? GOOD_ACTION : GOOD;
  const good = Object.fromEntries(Object.entries(base).map(([f, t]) => [at(f), t]));
  const bad = { ...good };
  for (const [f, change] of Object.entries(FACES[name])) bad[at(f)] = change(base[f]);
  if (Object.keys(bad).every((f) => bad[f] === good[f])) throw new Error(`nothing changed: ${name}`);
  const type = Object.keys(base).find((f) => /^(msg|srv|action)\//.test(f));
  const one = {
    msg: 'geometry_msgs/Point position\\s+float64 x',
    srv: '---\\s+float64 weight',
    action: 'float64 now',
  };
  return {
    id: `faces-${name}`,
    steps: [
      {
        files: { ...bad, [`${HOME}/.bashrc`]: 'source /opt/ros/lyrical/setup.bash\ncd ~/ros2_ws\n' },
        gone: [],
      },
      command(1, 'colcon build'),
      { files: good, gone: [] },
      command(1, 'colcon build'),
    ],
    proof: [
      quick(
        `source install/setup.bash && ros2 interface show depot_interfaces/${type.replace(/\.\w+$/, '')}`,
        one[type.split('/')[0]],
      ),
    ],
  };
}

const EXERCISES = [
  'three-1',
  'three-2',
  'three-4',
  'three-6',
  'three-9',
  'report-1',
  'report-2',
  'report-3',
  'report-4',
  'decide-2',
  'decide-5',
  'decide-7',
  'stop-1',
  'stop-2',
  'stop-3',
  'stop-5',
  'inspect-1',
  'inspect-2',
  'inspect-3',
  'ask-1',
  'ask-2',
  'ask-4',
  'job-1',
  'job-4',
  'hard-1',
  'hard-4',
];
const all = [];
for (const id of EXERCISES) all.push([id, () => solved(id)]);
for (const id of SOLVED) all.push([`cpp-${id}`, () => solved(id, true)]);
for (const id of Object.keys(LESSONS)) all.push([`level-${id}`, () => lesson(id)]);
for (const n of ['everything', 'drive', 'types', 'own']) all.push([`made-py-${n}`, () => made('py', n)]);
for (const n of ['everything', 'drive']) all.push([`made-cpp-${n}`, () => made('cpp', n)]);
for (const n of Object.keys(FACES)) all.push([`faces-${n}`, () => mistake(n)]);
const scenes = [];
for (const [id, f] of all) if (!only || only.split(',').some((w) => id.includes(w))) scenes.push(await f());
for (const s of scenes) s.cpp = /^(made-)?cpp-/.test(s.id);
for (const x of scenes) for (const p of x.proof) p.say = any(p.say);
await both(scenes, out, 'exercises', only);
process.exit(0);
