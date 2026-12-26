// What the exercises have in common: names, rates, and the way through a solution.
import { F, entries, interfaces } from './code.js';

const FROM_ROS = '# ~/.bashrc runs every time a new terminal opens.\nsource /opt/ros/lyrical/setup.bash\n';
/** An empty home folder: the learner makes the workspace. */
export const bare = (s) => s.write('~/.bashrc', FROM_ROS);

export const RATES = [
  [2, 'twice a second'],
  [4, 'four times a second'],
  [5, 'five times a second'],
  [10, 'ten times a second'],
];
export const code = (lang, text) => `\`\`\`${lang}\n${text.trimEnd()}\n\`\`\``;
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'];
export const count = (n) => NUMBERS[n] || String(n);
/** "a, b and c" */
export const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l.at(-1)}`);

/** All names of a system around one robot. */
export function names(c, { r, no }) {
  const [hz, often] = r.pick(RATES);
  const limit = r.pick(c.limits);
  const who = r.pick(c.names);
  const x = {
    c,
    no,
    hz,
    often,
    limit,
    who,
    ws: `~/${c.id}_ws`,
    pkg: `${c.id}_control`,
    faces: `${c.id}_interfaces`,
    file: `msg/${c.msg}.msg`,
    type: `${c.id}_interfaces/msg/${c.msg}`,
    lines: c.fields.map((f) => f.join(' ')),
    deps: c.fields.some(([t]) => t.startsWith('geometry_msgs/')) ? ['geometry_msgs'] : [],
    sensor: c.sensor[0],
    topic: `/${c.id}/${c.sensor[1]}`,
    guard: c.guard[0],
    out: `/${c.id}/${c.guard[1]}`,
    logger: c.logger,
    param: c.param,
    // With this limit, ordinary messages are judged in another way.
    other: Math.round(limit * (c.over ? 0.6 : 1.5) * 100) / 100,
    name: [c.fields[0][1], who],
    value: c.value,
    unit: c.unit,
    calc: c.calc.split(':')[0].replace(/\. .*$/, ''),
    bad: `{${c.fields[0][1]}: 'by_hand', ${c.bad.slice(1)}`,
    good: `{${c.fields[0][1]}: 'by_hand', ${c.good.slice(1)}`,
    judge: (m, lim) => (c.over ? c.value(m) > lim : c.value(m) < lim),
    outs: [
      {
        topic: `/${c.id}/${c.guard[1]}`,
        says: (m, bad) => m.data.startsWith(c.words[bad ? 1 : 0]),
        want: (bad) => `the text has to begin with \`${c.words[bad ? 1 : 0]}\``,
      },
    ],
  };
  return x;
}

// ---- the way through a solution ----
const key = (t, c) => ({ t, c, shown: false });
const file = (path, text) => ({ put: path, text, shown: false });
/** Makes the workspace and its packages. */
export const makePackages = ({ ws, faces, pkg, uses }, { own = true, first = true } = {}) => [
  ...(first ? [key(1, `mkdir -p ${ws}/src`)] : []),
  key(1, `cd ${ws}/src`),
  ...(own ? [key(1, `ros2 pkg create ${faces} --build-type ament_cmake`)] : []),
  key(1, `ros2 pkg create ${pkg} --build-type ament_python --dependencies ${uses.join(' ')}`),
];
export const writeTypes = ({ ws, faces, deps }, defs) =>
  Object.entries(interfaces(faces, defs, deps)).map(([f, t]) => file(`${ws}/src/${faces}/${f}`, t));
export const writePrograms = ({ ws, pkg }, programs) => [
  ...Object.entries(programs).map(([f, t]) => file(`${ws}/src/${pkg}/${pkg}/${f}.py`, t)),
  {
    edit: `${ws}/src/${pkg}/setup.py`,
    from: "'console_scripts': [",
    to: `'console_scripts': [\n${entries(pkg, Object.keys(programs)).trimEnd()}`,
    add: entries(pkg, Object.keys(programs)),
    shown: false,
  },
];
export const build = ({ ws }, how = 'colcon build') => [
  key(1, `cd ${ws}`),
  key(1, how),
  key(1, 'source install/setup.bash'),
];
/** One terminal for each program. */
export const start = ({ ws, pkg }, exes, { from = 1, sourced = false } = {}) =>
  exes.flatMap((e, i) => [
    ...(i + from > 1 && !sourced ? [key(i + from, `source ${ws}/install/setup.bash`)] : []),
    key(i + from, `ros2 run ${pkg} ${e}`),
  ]);
export { F, file, key };
