// node tests/cppexercises.mjs [three-2 ...] [mistakes]
// The exercises in C++: complete solutions reach every goal, and the tutor speaks about C++.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { play } from './play.mjs';
import { SOLVED, inCpp } from './cppsolutions.mjs';

if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status ?? 1,
  );

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n     ${more}` : ''}`);
};
const args = process.argv.slice(2);
const some = args.filter((a) => a !== 'mistakes');
for (const id of some.length ? some : args.length ? [] : SOLVED) {
  const { d, step, all } = inCpp(id);
  step.seq = all;
  const r = await play(`exercise-${id}`, d).catch((e) => ({ problems: [e.stack], secs: 0 }));
  check(
    `${id} in C++: ${d.title}, ${r.secs.toFixed(0)} s of lab time`,
    !r.problems.length,
    r.problems.join('\n     '),
  );
}

// ---- what the tutor says ----
const swap = (l, name, f) =>
  l.map((x) => {
    if (!x.put?.endsWith(`/${name}`)) return x;
    const text = f(x.text);
    if (text === x.text) throw new Error(`nothing changed in ${name}`);
    return { ...x, text };
  });
const rep = (name, a, b) => (x) => ({ ...x, files: swap(x.files, name, (t) => t.replace(a, b)) });
const cm = (a, b) => (x) => ({ ...x, cmake: swap([x.cmake], 'CMakeLists.txt', (t) => t.replace(a, b))[0] });
const until = (re) => (l) =>
  l.slice(
    0,
    l.findIndex((x) => re.test(x.c || '')),
  );
/** Everything is written, and only the types are built. */
const types = (l) => [
  ...until(/colcon/)(l),
  { t: 1, c: 'colcon build --packages-select polisher_interfaces', shown: false },
];
const MISTAKES = [
  [
    'no program yet',
    (x) => ({ ...x, files: [], cmake: null }),
    types,
    /`force_sensor` is not written yet\. In C\+\+, make the file `~\/polisher_ws\/src\/polisher_control\/src\/force_sensor\.cpp`.*ament_python/,
  ],
  [
    'CMakeLists.txt as it was',
    (x) => ({ ...x, cmake: null }),
    types,
    /`CMakeLists\.txt` does not know `force_sensor` yet.*`add_executable\(force_sensor src\/force_sensor\.cpp\)`/,
  ],
  [
    'a file that is not there',
    cm('src/force_sensor.cpp', 'src/sensor.cpp'),
    types,
    /`force_sensor` is made from `src\/sensor\.cpp`, but there is no such file/,
  ],
  [
    'the same, and then a build',
    cm('src/force_guard.cpp', 'src/guard.cpp'),
    until(/ros2 run \w+ force_logger/),
    /`colcon build` stopped with an error.*names a file that is not there/,
  ],
  [
    'nothing is installed',
    cm(/install\([^)]*\)\n/, ''),
    types,
    /builds `force_sensor`, but does not install it/,
  ],
  ['not built', (x) => x, types, /not built.*`colcon build`/],
  [
    'a mistake in the code',
    rep('force_guard.cpp', 'out.data = strength', 'out.date = strength'),
    until(/ros2 (interface|run)/),
    /last `colcon build` stopped with an error/,
  ],
  [
    'a wrong topic',
    rep('force_guard.cpp', '"/polisher/force"', '"/polisher/forces"'),
    null,
    /`\/force_guard` listens to `\/polisher\/forces`\. The task asks for `\/polisher\/force`/,
  ],
  [
    'another name of the node',
    rep('force_guard.cpp', 'Node("force_guard")', 'Node("guard")'),
    null,
    /called `\/guard`.*The name is set where the constructor says `Node\("\.\.\."\)`/,
  ],
  [
    'no parameter',
    rep('force_guard.cpp', 'declare_parameter("max_force", 35.0);', 'declare_parameter("limit", 35.0);'),
    null,
    /ParameterNotDeclaredException: max_force`.*never declared/,
  ],
  [
    'no spin',
    rep('force_sensor.cpp', '  rclcpp::spin(std::make_shared<ForceSensor>());\n', ''),
    null,
    /`force_sensor` ended at once\. Does `main\(\)` call `rclcpp::spin\(\.\.\.\)`/,
  ],
  [
    'package.xml forgets one',
    (x) => ({
      ...x,
      seq: x.seq.map((y) =>
        /--build-type ament_cmake --dep/.test(y.c || '') ? { ...y, c: y.c.replace(' std_msgs', '') } : y,
      ),
    }),
    null,
    /does not name `std_msgs`, although your programs include it/,
  ],
  [
    'changed after the build',
    (x) => x,
    (l) => [
      ...l.slice(
        0,
        l.findIndex((x) => /ros2 node list/.test(x.c || '')),
      ),
      { put: l.find((x) => /force_guard\.cpp$/.test(x.put || '')).put, text: '// new\n', shown: false },
      { wait: 600 },
    ],
    /You have changed `force_guard\.cpp` since the last build/,
  ],
];
if (!some.length)
  for (const [name, change, cut, want] of MISTAKES) {
    const x = change(inCpp('three-2'));
    const { d, step } = x;
    const l = [...x.seq.slice(0, x.i), ...x.files, ...(x.cmake ? [x.cmake] : []), ...x.seq.slice(x.i)];
    step.seq = cut ? cut(l) : l;
    step.patience = 5;
    let said = '';
    await play('exercise-three-2', d, {
      after: (S) => {
        said = S.at > 0 ? 'solved' : S.def.steps[0].look(S.ctx);
      },
    }).catch((e) => {
      said = e.stack;
    });
    check(
      `the tutor: ${name}`,
      want.test(said) && !/self\.|rclpy|setup\.py|__init__|super\(\)/.test(said),
      said,
    );
  }
console.log(bad ? `\n${bad} wrong` : '\nall fine');
process.exit(bad ? 1 : 0);
