// The physics lab: every model loads and stays calm, and the two programs
// really balance and walk, over ROS 2 topics.
import { Lab } from './lab.mjs';
import { MODELS, Physics, lean, loadMujoco } from '../site/js/sim/physics.js';
import { BALANCE, OWN, WALK } from '../site/js/content/physics.js';

const mj = await loadMujoco();
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
for (const [k, M] of Object.entries({ ...MODELS, own: { xml: OWN } })) {
  const p = new Physics(mj, M.xml, M);
  if (M.hold)
    M.hold.forEach((v, i) => {
      p.d.ctrl[i] = v;
    });
  const broke = p.advance(0.5) || p.advance(0.5) || p.advance(0.5) || p.advance(0.5);
  check(
    `${k} runs for 2 s`,
    !broke && Math.abs(p.time - 2) < 0.01,
    `${p.d.ncon} contacts, ${p.motors.length} motors`,
  );
  if (k === 'balance')
    check(
      'without control the robot falls',
      Math.abs(lean(p.pose.q)) > 1,
      `lean ${(lean(p.pose.q) * 57.3).toFixed(0)} degrees`,
    );
  if (k === 'dominoes') {
    let n = 0;
    for (let i = 0; i < 16; i++) p.advance(0.5);
    for (let i = 1; i <= 40; i++) if (Math.abs(p.d.xmat[9 * i + 8]) < 0.8) n++;
    check('dominoes fall one after the other', n === 40, `${n} of 40 have fallen`);
  }
  if (k === 'tower') {
    let low = 9;
    for (let i = 0; i < 8; i++) p.advance(0.5);
    for (let i = 28; i <= 30; i++) low = Math.min(low, p.d.xpos[3 * i + 2]);
    check('the tower stands by itself', low > 0.25, `top at ${low.toFixed(3)} m`);
  }
  p.free();
}
for (const [xml, want] of [
  ['<mujoco><worldbody><geom type="ball"/></worldbody></mujoco>', /model: XML Error: invalid keyword/],
  ['<mujoco><worldbody>', /not complete/],
  ['hello', /not complete/],
  ['<mujoco><worldbody><body><freejoint/></body></worldbody></mujoco>', /mass|inertia/i],
]) {
  let said = '';
  try {
    new Physics(mj, xml, {}).free();
  } catch (e) {
    said = e.message;
  }
  check(`a mistake in the model is explained`, want.test(said), said.slice(0, 120));
}

async function world(kind, code, secs, during) {
  const l = await Lab.withPython();
  const a = await l.term({ cols: 160 });
  a.submit(`ros2 launch kit_physics ${kind}.launch.py`);
  await l.wait(500);
  const ph = l.sys.physics;
  if (!ph) {
    check(`${kind} starts`, false, a.log.at(-1).out.slice(-300));
    return null;
  }
  l.sys.fs.put(`/home/kit/${kind}.py`, code);
  const c = await l.term({ cols: 160 });
  const b = await l.term({ cols: 160 });
  c.submit(`python3 ${kind}.py`);
  await l.wait(200);
  await l.run(b, 'ros2 service call /mujoco/reset std_srvs/srv/Empty');
  const r = await during(l, ph, b);
  if (!c.busy) check(`${kind}.py keeps running`, false, c.log.at(-1).out.slice(-300));
  return r;
}
await world('balance', BALANCE, 8, async (l, ph) => {
  let worst = 0;
  const look = async (s) => {
    for (let i = 0; i < s * 20; i++) {
      await l.wait(50);
      worst = Math.max(worst, Math.abs(lean(ph.pose.q)));
    }
  };
  await look(3);
  check(
    'balance.py keeps the robot upright',
    worst < 0.12,
    `never more than ${(worst * 57.3).toFixed(1)} degrees`,
  );
  ph.push('body', [6, 0, 0], 0.1);
  await look(5);
  check(
    'and after a push',
    worst < 0.6 && Math.abs(lean(ph.pose.q)) < 0.05 && Math.abs(ph.pose.x) < 0.25,
    `${(worst * 57.3).toFixed(1)} degrees, back at ${ph.pose.x.toFixed(2)} m`,
  );
});
await world('walker', WALK, 10, async (l, ph, b) => {
  let up = 1;
  for (let i = 0; i < 100; i++) {
    await l.wait(100);
    const q = ph.pose.q;
    up = Math.min(up, 1 - 2 * (q.x * q.x + q.y * q.y));
  }
  check(
    'walk.py walks',
    up > 0.95 && ph.pose.x > 3,
    `${ph.pose.x.toFixed(2)} m in 10 s, upright ${up.toFixed(3)}`,
  );
  const out = await l.run(
    b,
    "ros2 topic pub --once /position_controller/commands std_msgs/msg/Float64MultiArray '{data: [1.0]}'",
  );
  await l.wait(100);
  check(
    'a wrong command is explained',
    /needs 8 numbers/.test(l.terms?.[0]?.log.at(-1).out || out) ||
      l.sys.ttys?.some?.((t) => /needs 8 numbers/.test(t.log?.at(-1)?.out || '')),
    '',
  );
});
console.log(bad ? `${bad} problems` : 'Physics: everything fine');
process.exit(bad ? 1 : 0);
