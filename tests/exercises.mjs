// node tests/exercises.mjs [three-17 stop ...]   The exercises: every robot of every kind is solved
// with its own solution, cannot be passed by printing text, and the tutor finds typical mistakes.
import { play } from './play.mjs';
import { createMachine } from '../site/js/engine/index.js';
import { Session } from '../site/js/core/session.js';
import { exercise } from '../site/js/content/exercises/index.js';
import { EXERCISES, EXERCISE_IDS } from '../site/js/content/exerciselist.js';
import { LEVELS } from '../site/js/content/levels.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n     ${more}` : ''}`);
};
const args = process.argv.slice(2);
const some = args.map((a) => /^mistakes:(\d)\/(\d)$/.exec(a)).find(Boolean);
/** Twelve questions in a row have twelve robots. For a quick look, one is enough: three-17. */
const want = (args.length ? args.filter((a) => !/^(mistakes|exam$)/.test(a)) : EXERCISE_IDS).flatMap((a) =>
  a.includes('-') ? [a] : Array.from({ length: Number(process.env.EACH) || 12 }, (_, i) => `${a}-${i + 1}`),
);
for (const id of want) {
  let r;
  try {
    const fake = {};
    r = await play(`exercise-${id}`, exercise(id), { record: fake });
    // One of each kind also has to resist somebody who only prints the right words.
    if (!r.problems.length && /-(1|\d\d+)$/.test(id)) {
      const again = await play(`exercise-${id}`, exercise(id), { fake });
      r.problems = again.problems.map((x) => `when faking: ${x}`);
    }
  } catch (e) {
    r = { problems: [e.stack], secs: 0 };
  }
  check(
    `${id}: ${exercise(id).title}, ${r.secs.toFixed(0)} s of lab time`,
    !r.problems.length,
    r.problems.join('\n     '),
  );
}
// ---- typical mistakes ----
// Each one changes the solution in one place. The tutor has to name it.
const text = (name, f) => (seq) =>
  seq.map((x) => {
    if (!x.put?.endsWith(`/${name}`)) return x;
    const y = f(x.text);
    if (y === x.text) throw new Error(`nothing changed in ${name}`);
    return { ...x, text: y };
  });
const rep = (name, a, b) => text(name, (t) => t.replace(a, b));
const cmd = (re, f) => (seq) => {
  let n = 0;
  const out = seq.flatMap((x) => {
    if (!x.c || !re.test(x.c)) return [x];
    n++;
    const y = f(x.c);
    return y === null ? [] : [{ ...x, c: y }];
  });
  if (!n) throw new Error(`no command fits ${re}`);
  return out;
};
const move = (name, to) => (seq) =>
  seq.map((x) => (x.put?.endsWith(`/${name}`) ? { ...x, put: x.put.replace(name, to) } : x));
/** Without the commands that match. */
const no = (re) => cmd(re, () => null);
/** Only until this command. */
const upTo = (re) => (seq) => seq.slice(0, seq.findLastIndex((x) => x.c && re.test(x.c)) + 1);
const both =
  (...f) =>
  (seq) =>
    f.reduce((s, g) => g(s), seq);
// three-9: the robot dog, with a quaternion. three-4: the hospital cart, below a limit. See the names below.
const id = (kind, robot) => {
  for (let n = 1; n < 40; n++) if (exercise(`${kind}-${n}`).title === robot) return `${kind}-${n}`;
  throw new Error(`no question of ${kind} is about ${robot}`);
};
const DOG = id('three', 'The robot dog');
const LIFT = id('three', 'The forklift');
const STOP = id('stop', 'The mower on the golf course');
const ASK = id('ask', 'The parcel sorter');
const JOB = id('job', 'The robot that waters plants');
const TELL = id('decide', 'The robot in the greenhouse');
const TWO = id('report', 'The boat without a crew');
const HARD = id('hard', 'The forklift');
const MISTAKES = [
  [LIFT, 'nothing done', () => [], /no workspace yet[\s\S]*mkdir -p ~\/forklift_ws\/src/],
  [LIFT, 'only the workspace', upTo(/^cd ~\/forklift_ws\/src/), /ros2 pkg create forklift_interfaces/],
  [
    LIFT,
    'the types are in a Python package',
    both(
      cmd(/pkg create forklift_interfaces/, (c) => c.replace('ament_cmake', 'ament_python')),
      (q) => q.filter((x) => !/interfaces\/(CMake|package)/.test(x.put || '')),
    ),
    /Types are always built with CMake/,
  ],
  [
    LIFT,
    'the folder is called msgs',
    move('msg/ForkState.msg', 'msgs/ForkState.msg'),
    /has to be `[^`]*msg\/ForkState\.msg`/,
  ],
  [LIFT, 'the file begins with a small letter', move('ForkState.msg', 'forkState.msg'), /letter by letter/],
  [
    LIFT,
    'a field has another type',
    rep('ForkState.msg', 'float64 load_kg', 'float32 load_kg'),
    /`load_kg` has the type `float32`/,
  ],
  [LIFT, 'a field is missing', rep('ForkState.msg', 'float64 height_m\n', ''), /no field `float64 height_m`/],
  [
    LIFT,
    'the fields are in another order',
    text('ForkState.msg', () => 'string truck_id\nfloat64 height_m\nfloat64 load_kg\n'),
    /are not in the order/,
  ],
  [
    LIFT,
    'CMakeLists.txt does not generate anything',
    text('CMakeLists.txt', (t) => t.replace(/rosidl_generate_interfaces\([^)]*\)/, '')),
    /`CMakeLists\.txt` does not know the file yet/,
  ],
  [
    LIFT,
    'the types are generated after ament_package()',
    text(
      'CMakeLists.txt',
      (t) =>
        `${t.replace('ament_package()\n', '').replace('rosidl_generate', 'ament_package()\nrosidl_generate')}`,
    ),
    /above `ament_package\(\)`/,
  ],
  [LIFT, 'no member_of_group', rep('package.xml', /.*member_of_group.*\n/, ''), /member_of_group/],
  [
    DOG,
    'DEPENDENCIES is missing',
    rep('CMakeLists.txt', /.*DEPENDENCIES.*\n/, ''),
    /DEPENDENCIES geometry_msgs/,
  ],
  [
    DOG,
    'geometry_msgs is not found',
    rep('CMakeLists.txt', /find_package\(geometry_msgs.*\n/, ''),
    /no `find_package\(geometry_msgs REQUIRED\)`/,
  ],
  [
    LIFT,
    'the sensor is too slow',
    rep('fork_sensor.py', /create_timer\([\d.]+/, 'create_timer(2.0'),
    /A message comes every 2\.00 seconds/,
  ],
  [LIFT, 'the values never change', rep('fork_sensor.py', /math\.sin\([^)]*\)/, '0.0'), /is the same/],
  [
    LIFT,
    'the name is missing',
    rep('fork_sensor.py', /.*msg\.truck_id.*\n/, ''),
    /The field `truck_id` says `nothing`/,
  ],
  [
    LIFT,
    'the guard compares the wrong way round',
    rep('tip_guard.py', 'moment > limit', 'moment < limit'),
    /One answer[\s\S]*has to begin with/,
  ],
  [
    LIFT,
    'the guard calculates something else',
    rep('tip_guard.py', 'msg.load_kg * msg.height_m', 'msg.load_kg + msg.height_m'),
    /One answer[\s\S]*the result is/,
  ],
  [
    LIFT,
    'the text begins with small letters',
    text('tip_guard.py', (t) => t.replace("f'DANGER", "f'danger").replace("f'SAFE", "f'safe")),
    /has to begin with `(SAFE|DANGER)`/,
  ],
  [
    LIFT,
    'there is no parameter',
    text('tip_guard.py', (t) =>
      t
        .replace(/.*declare_parameter.*\n/, '')
        .replace(/self\.get_parameter\('max_moment'\)\.value/, '1300.0'),
    ),
    /has no parameter `max_moment`/,
  ],
  [
    LIFT,
    'the guard publishes on another topic',
    rep('tip_guard.py', "'/forklift/safety'", "'/forklift/status'"),
    /sends to `\/forklift\/status`/,
  ],
  [
    LIFT,
    'the guard forgets to publish',
    rep('tip_guard.py', 'self.pub.publish(status)', 'pass'),
    /nothing comes out on `\/forklift\/safety`/,
  ],
  [
    LIFT,
    'the limit is read only once',
    text('tip_guard.py', (t) =>
      t
        .replace(/ {8}limit = self\.get_parameter.*\n/, '')
        .replace(
          /( {8}self\.create_subscription)/,
          "        self.limit = self.get_parameter('max_moment').value\n$1",
        )
        .replace(/> limit/, '> self.limit')
        .replace(/\{limit\}/, '{self.limit}'),
    ),
    /One answer|has to read the parameter inside/,
  ],
  [
    LIFT,
    'the logger forgets a field',
    rep('fork_logger.py', ', height {msg.height_m:.2f} m', ''),
    /does not show `height_m`/,
  ],
  [
    LIFT,
    'the logger does not listen to the status',
    rep('fork_logger.py', /.*self\.create_subscription\(String.*\n/, ''),
    /does not listen to `\/forklift\/safety`/,
  ],
  [
    LIFT,
    'a program is not in setup.py',
    (q) => q.map((x) => (x.add ? { ...x, to: x.to.replace(/.*fork_logger.*\n?/, '') } : x)),
    /does not know `fork_logger`/,
  ],
  [
    LIFT,
    'package.xml does not name the types',
    cmd(/pkg create forklift_control/, (c) => c.replace(' forklift_interfaces', '')),
    /does not name `forklift_interfaces`/,
  ],
  [LIFT, 'not looked at with commands', no(/^ros2 node info/), /One is missing: `ros2 node info/],
  [LIFT, 'the limit was not changed', no(/^ros2 param set/), /Now change the limit/],
  [LIFT, 'no message by hand', no(/^ros2 topic pub/), /send something bad/],
  [TELL, 'the sensor is not running', (q) => q.filter((x) => x.t !== 1), /The sensor is not running/],
  [
    TELL,
    'the guard has a timer',
    text('water_guard.py', (t) =>
      t.replace(
        /( {8}self\.pub = .*\n)/,
        '$1        self.create_timer(0.02, lambda: self.pub.publish(String(data="ENOUGH")))\n',
      ),
    ),
    /once for each message, and not in a timer|One answer/,
  ],
  [
    TWO,
    'only one of the two topics',
    text('boat_reporter.py', (t) => t.replace(/.*self\.(speed|place|heat)_pub\.publish.*\n/, '')),
    /Nothing comes out on/,
  ],
  [
    TWO,
    'an empty list',
    rep('boat_reporter.py', /msg\.voltages = .*/, 'msg.voltages = []'),
    /The list `voltages` is empty/,
  ],
  [
    STOP,
    'no time in the header',
    rep('mower_sim.py', /.*sensor\.header\.stamp.*\n/, ''),
    /The time in the header is 0/,
  ],
  [
    STOP,
    'the wrong frame',
    rep('mower_sim.py', "'front_sensor'", "'base_link'"),
    /names the frame `base_link`/,
  ],
  [
    STOP,
    'the speed is fixed',
    rep('mower_sim.py', "self.get_parameter('speed').value", '0.33'),
    /`linear\.x` is 0\.33/,
  ],
  [
    STOP,
    'the quaternion is zero',
    rep('mower_sim.py', 'pose.orientation.w = 1.0', 'pose.orientation.w = 0.0'),
    /not a valid quaternion/,
  ],
  [
    STOP,
    'the flag is always false',
    rep('stop_guard.py', 'Bool(data=danger)', 'Bool(data=False)'),
    /the flag has to be `True`/,
  ],
  [
    STOP,
    'STOP is never written',
    rep('safety_log.py', "'STOP' if msg.data else 'go'", "'go'"),
    /the word STOP/,
  ],
  [
    ASK,
    'the server forgets a rule',
    rep('shelf_server.py', 'if request.fragile:', 'if False:'),
    /`shelf` should be 1/,
  ],
  [
    ASK,
    'the service has another name',
    rep('shelf_server.py', "'/parcels/find_shelf'", "'find_shelf'"),
    /The service is called `\/find_shelf`/,
  ],
  [
    ASK,
    'the client never ends',
    rep('ask_shelf.py', 'rclpy.spin_until_future_complete(node, future)\n', 'rclpy.spin(node)\n'),
    /still running/,
  ],
  [JOB, 'no feedback', rep('water_server.py', /.*publish_feedback.*\n/, ''), /No feedback arrived/],
  [JOB, 'the goal is never marked as done', rep('water_server.py', 'goal.succeed()', 'pass'), /ABORTED/],
  [
    JOB,
    'nonsense is accepted',
    rep('water_server.py', /if 1 <= .*:/, 'if True:'),
    /accepted a goal of (0|\d+)/,
  ],
  [
    JOB,
    'only one thread',
    rep('water_server.py', ', executor=MultiThreadedExecutor()', ''),
    /second thread|cancel a goal/,
  ],
  [
    HARD,
    'the guard listens with RELIABLE',
    rep('tip_guard.py', 'self.on_message, qos_profile_sensor_data', 'self.on_message, 10'),
    /BEST_EFFORT/,
  ],
  [
    HARD,
    'the status is not kept',
    rep('tip_guard.py', "'/forklift/safety', late", "'/forklift/safety', 10"),
    /TRANSIENT_LOCAL/,
  ],
  [
    HARD,
    'the stop goes away by itself',
    rep(
      'tip_guard.py',
      "            self.say('DANGER')\n",
      "            self.say('DANGER')\n        else:\n            self.say('SAFE')\n",
    ),
    /without a reset/,
  ],
  [HARD, 'nobody looks at the clock', rep('tip_guard.py', /.*self\.create_timer.*\n/, ''), /needs a timer/],
  [
    HARD,
    'a reset always works',
    rep('tip_guard.py', 'response.success = self.fine', 'response.success = True'),
    /although there was still a problem|accepted a reset/,
  ],
  [
    HARD,
    'the settings are not installed',
    (q) => q.map((x) => (x.add?.includes('config') ? { ...x, to: x.from } : x)),
    /does not install|not installed/,
  ],
];
if (!args.length || some) {
  const [, a, b] = some || [0, 1, 1];
  for (const [q, name, change, re] of MISTAKES.filter((_, i) => i % b === a - 1)) {
    let said = null;
    try {
      const d = exercise(q);
      const [step] = d.steps;
      step.seq = change(step.seq);
      step.patience = 14;
      await play(`exercise-${q}`, d, {
        after: (S) => {
          said = S.at > 0 ? 'the exercise counts as solved' : step.look(S.ctx) || 'nothing';
        },
      });
    } catch (e) {
      said = e.stack;
    }
    check(`${q}, ${name}`, re.test(said), `the tutor says: ${said}`);
  }
}
// ---- as in an exam ----
if (!args.length || args.includes('exam')) {
  const seen = {};
  for (const [name, change] of [
    ['complete', (seq) => seq],
    ['half', (seq) => seq.slice(0, seq.findLastIndex((x) => /ros2 run/.test(x.c)) + 1)],
  ]) {
    const d = exercise('decide-3-exam');
    const [step] = d.steps;
    step.seq = change(step.seq);
    step.patience = 10;
    await play('exercise-decide-3-exam', d, {
      hold: true,
      after: (S) => {
        const at = S.at;
        const r = S.handIn();
        S.tick();
        seen[name] = { before: at, ...r, now: S.at };
      },
    });
  }
  const { complete: a, half: b } = seen;
  check(
    'an exam moves on only when it is handed in',
    a?.before === 0 && a.got === a.of && a.now === 1,
    JSON.stringify(a),
  );
  check(
    'half of the work is half of the goals',
    b?.got > 0 && b.got < b.of && b.now === 0,
    JSON.stringify(b),
  );
  const S = new Session({ id: 'x', def: exercise('inspect-1-exam'), makeSys: createMachine });
  S.hold = true;
  const { sheet } = S.def.steps[0];
  const said = sheet.map((x, i) => (x.ok ? S.write(i, i ? x.a : 'wrong') : null));
  check(
    'a sheet says nothing in an exam',
    said.every((x) => x === null),
    JSON.stringify(said),
  );
  const r = S.handIn();
  const asked = sheet.filter((x) => x.ok).length;
  check('and is judged at the end', r.got === asked - 1 && r.of === sheet.length, JSON.stringify([r, asked]));
}
for (const [id, [title, about, minutes, hard, levels]] of Object.entries(EXERCISES))
  if (!title || !about || !(minutes > 0) || ![1, 2, 3, 4].includes(hard) || !levels.every((l) => l in LEVELS))
    check(`the entry of ${id} in the list`, false);
console.log(bad ? `\n${bad} problems` : '\nall fine');
process.exit(bad ? 1 : 0);
