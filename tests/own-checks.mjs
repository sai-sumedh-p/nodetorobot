import assert from 'node:assert/strict';
import { createMachine } from '../site/js/engine/index.js';
import '../site/js/sim/index.js';
import { Node } from '../site/js/engine/graph.js';
import { Session } from '../site/js/core/session.js';
import { assignment, validate, instruction, kinds } from '../site/js/content/exercises/assignment.js';
import { examples } from '../site/js/content/exercises/assignment-examples.js';
const begin = async (checks) => {
  const s = new Session({ id: 'own', def: assignment({ ...examples[0], checks }), makeSys: createMachine });
  await s.start();
  assert.equal(s.tick(), false);
  return s;
};
for (const q of examples) {
  validate(q);
  q.checks.forEach((c) => assert.ok(instruction(c)));
}
for (const patch of [
  { title: '' },
  { checks: [{ kind: ['node'], node: '/good' }] },
  { files: [{ path: '../oops', text: '' }] },
  { files: [{ path: '.bashrc', text: 'x' }] },
  { checks: [{ kind: 'node', node: 'bad' }] },
  { checks: [{ kind: 'other' }] },
  { checks: [{ kind: 'node', node: '/good', code: 'x' }] },
  { checks: [{ ...examples[0].checks[1], hz: -1 }] },
  { checks: [{ ...examples[0].checks[3], min: 4 }] },
  { task: 'a'.repeat(4001) },
])
  assert.throws(() => validate({ ...examples[0], ...patch }));
console.log('Five examples and rejected input checked.');
const [, pub, sub, range] = examples[0].checks;
const s = await begin([{ kind: 'node', node: '/driver' }, pub, sub, range, ...examples[3].checks]);
const driver = new Node(s.sys, { name: 'driver' }),
  reader = new Node(s.sys, { name: 'reader' });
driver.declare('speed', { t: 'double', v: 0.5 });
reader.sub(sub.topic, 'turtlesim_msgs/msg/Pose', () => {});
const send = driver.pub(pub.topic, pub.type);
for (let n = 0; n < 5; n++) {
  send.publish({ linear: { x: 0.5 } });
  await s.sys.sched.run(100);
}
assert.equal(s.tick(), false);
await driver.setParam('speed', { t: 'double', v: 1 });
send.publish({ linear: { x: 0.5 } });
assert.equal(s.tick(), false);
await s.sys.sched.run(100);
send.publish({ linear: { x: 1 } });
assert.ok(s.tick(), s.lastError?.message);
const parameter = s.ctx.mem.observers.at(-1);
assert.ok(parameter());
send.publish({ linear: { x: 0.5 } });
await s.sys.sched.run(100);
assert.equal(parameter(), false);
driver.destroy();
const replacement = new Node(s.sys, { name: 'driver' });
replacement.declare('speed', { t: 'double', v: 1 });
assert.equal(parameter(), false);
s.dispose();
console.log(
  'Live graph, matched publisher rate, subscription, nested range and changed parameter output passed.',
);
const service = examples[1].checks[1];
const r = await begin([service]);
const srv = new Node(r.sys, { name: 'server' });
srv.serve(service.service, service.type, (req, done) => done({ applied: req.speed }));
const client = srv.client(service.service, service.type);
for (const speed of [0, 1]) {
  client.callCb({ speed }, () => {});
  await r.sys.sched.run(10);
  assert.equal(r.tick(), !!speed);
}
const responds = r.ctx.mem.observers[0];
assert.ok(responds());
client.callCb({ speed: 0 }, () => {});
await r.sys.sched.run(10);
assert.equal(responds(), false);
client.callCb({ speed: 1 }, () => {});
await r.sys.sched.run(10);
assert.ok(responds());
srv.destroy();
new Node(r.sys, { name: 'server' }).serve(service.service, service.type, (_, done) => done({ applied: 0 }));
assert.equal(responds(), false);
r.dispose();
console.log('Service needs an observed reply with the requested value.');
for (const target of ['robot', 'turtle']) {
  const sim = await begin([
    { kind: 'move', target, amount: 1 },
    { kind: 'turn', target, amount: 10 },
    { kind: 'reach', target, x: 1, y: 0, radius: 0.1 },
  ]);
  const pose = { x: 0, y: 0, yaw: 3.12, theta: 3.12 };
  if (target === 'robot') sim.sys.robot = pose;
  else sim.sys.turtles.add({ turtles: new Map([['turtle1', pose]]) });
  sim.tick();
  pose.x = 1;
  pose.theta = pose.yaw = -3.12;
  assert.equal(sim.tick(), false);
  pose.theta = pose.yaw = -2.7;
  assert.ok(sim.tick());
  sim.dispose();
}
console.log('Robot and turtle pose fixtures cover travel, wraparound and target tolerance.');
const b = await begin([{ kind: 'build', pkg: 'orbit' }]);
for (const line of [
  "echo 'Finished <<< orbit [1s]'",
  'mkdir -p ws/src && cd ws/src && ros2 pkg create --build-type ament_cmake orbit',
  'cd ~/ws && colcon build',
]) {
  b.ttys[0].submit(line);
  await b.sys.sched.run(4000);
  assert.equal(
    b.tick(),
    line.includes('colcon'),
    JSON.stringify(b.ctx.progs().map((r) => [r.argv, r.code, r.out.slice(-140)])),
  );
}
const built = b.ctx.mem.observers[0];
assert.ok(built());
const previous = b.ctx.progs();
b.ctx.progs = () => [
  ...previous,
  { argv: ['colcon', 'build'], out: 'Starting >>> orbit\nFailed <<< orbit', code: 1 },
];
assert.equal(built(), false);
console.log('Stale service replies, parameter outputs and older builds no longer count.');
b.dispose();
const a = await begin(examples[4].checks);
a.shortAnswer = '   ';
assert.equal(a.tick(), false);
a.shortAnswer = 'Test answer';
assert.ok(a.tick());
a.dispose();
console.log(
  'A successful build is required. Empty answers rejected.',
  Object.keys(kinds).length,
  'check types.',
);
