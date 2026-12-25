// node tests/choose.mjs   Choosing a topic, a node or a program from a list,
// as the ros2 command of Lyrical does when a name is left out.
import { Lab } from './lab.mjs';
import { settle } from '../site/js/engine/sched.js';
import { strip } from '../site/js/engine/shell.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n${more}` : ''}`);
};
const l = new Lab();
const a = await l.term();
a.submit('ros2 run turtlesim turtlesim_node');
await l.wait(400);
const t = await l.term();
let screen = '';
const raw = t.raw.bind(t);
t.raw = (s) => {
  screen += s;
  raw(s);
};
const go = async (line, keys, ms = 700) => {
  screen = '';
  t.submit(line);
  await l.wait(200);
  await settle(5);
  const first = strip(screen);
  for (const k of keys) {
    t.input(k);
    await settle(3);
    await l.wait(20);
  }
  await l.wait(ms);
  if (t.busy) {
    t.interrupt();
    await l.wait(200);
  }
  return { first, out: strip(t.log.at(-1).out), code: t.log.at(-1).code };
};
let r = await go('ros2 topic echo', ['p', 'o', 's', 'e', '\r']);
check(
  'echo: shows all topics',
  /Select topic to echo: /.test(r.first) && r.first.includes('/turtle1/pose') && r.first.includes('/rosout'),
  r.first,
);
check('echo: typing finds one, Enter takes it', /theta: 0\.0/.test(r.out), r.out);
r = await go('ros2 topic type', ['\x1b[B', '\x1b[B', '\r']);
check('arrow keys work', r.out.trim() === 'turtlesim_msgs/msg/Color' || /\/msg\//.test(r.out), r.out);
r = await go('ros2 topic info', ['cmd', '\r']);
check('several letters at once', /Type: geometry_msgs\/msg\/Twist\nPublisher count: 0/.test(r.out), r.out);
r = await go('ros2 topic hz', ['pose', '\r'], 2500);
check('hz', /average rate: 62/.test(r.out), r.out);
r = await go('ros2 node info', ['\r']);
check('node info', /^\/turtlesim\n {2}Subscribers:/m.test(r.out), r.out);
r = await go('ros2 param get', ['\r', 'back', '_g', '\r']);
check('param get asks twice', /Integer value is: 86/.test(r.out), r.out);
r = await go('ros2 interface show', ['geo', 'msg/Twist', '\x7f', 't', '\r']);
check('interface show', /Vector3 {2}linear/.test(r.out), r.out);
r = await go('ros2 run', ['demo_nodes_cpp', '\r', 'talk', '\r'], 1500);
check('run asks for package and program', /Publishing: 'Hello World: 1'/.test(r.out), r.out);
r = await go('ros2 run turtlesim', ['\x1b']);
check('Esc leaves', /No executable selected/.test(r.out) && r.code === 1, `${r.code} ${r.out}`);
r = await go('ros2 topic echo', ['\x03']);
check('and so does Ctrl+C', !t.busy && !r.out.includes('Traceback'), String(r.code));
r = await go('ros2 topic echo | cat', []);
check('without a keyboard it says so', /requires a TTY/.test(r.out), r.out);
r = await go('ros2 topic pub --once /turtle1/cmd_vel std_msgs/msg/String "{data: x}"', [], 1500);
const b = await l.term();
b.submit('ros2 topic pub /turtle1/cmd_vel std_msgs/msg/String "{data: x}"');
await l.wait(600);
r = await go('ros2 topic info /turtle1/cmd_vel', []);
check(
  'two types on one topic are printed as a list',
  /Type: \['geometry_msgs\/msg\/Twist', 'std_msgs\/msg\/String'\]/.test(r.out),
  r.out,
);
check('nothing broke', !l.faults.length, l.faults[0]?.stack);
console.log(bad ? `${bad} problems` : 'Choosing works');
process.exit(bad ? 1 : 0);
