// node tests/labprograms.mjs   The programs that the physics lab writes for robots of other people. Each one
// runs in real Python and has to move its robot, in a way that somebody can see. The program of the Go2
// once only held it still, and a visitor thought that the page was broken.
import { readFile } from 'node:fs/promises';
import { Lab } from './lab.mjs';
import { moveProgram, pushes } from '../site/js/content/physics.js';
import { PHYSICAL } from '../site/js/content/robots.js';
import { listOf } from '../site/js/content/robotfiles.js';
import { flyProgram, walkProgram } from '../site/js/content/robotprograms.js';
import { fromHub } from '../site/js/data/gather.js';
import { fromPack } from '../site/js/data/pack.js';
import { DogWalk, Flyer, Hold, upright } from '../site/js/sim/labbrains.js';
import { gatherPhysics } from '../site/js/sim/openmodel.js';
import { loadMujoco, modelFrom } from '../site/js/sim/physics.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const f = String(u).split('/').pop();
  if (/github/.test(String(u))) throw new Error('no network in this test');
  if (!/vendor\/robots/.test(String(u))) return real(u, o);
  return new Response(await readFile(new URL(`../site/vendor/robots/${f}`, import.meta.url)));
};
const mj = await loadMujoco();
const ARM = {
  'arm.xml': `<mujoco><worldbody><geom type="plane" size="1 1 .1"/><body pos="0 0 .6"><joint name="shoulder" axis="0 1 0"/>
<geom type="capsule" fromto="0 0 0 .3 0 0" size=".02"/></body></worldbody>
<actuator><motor joint="shoulder" ctrllimited="true" ctrlrange="-8 8"/></actuator></mujoco>`,
};
async function world(id, change = (x) => x) {
  let files = null;
  let main = 'arm.xml';
  if (id === 'arm') files = new Map(Object.entries(ARM).map(([k, v]) => [k, new TextEncoder().encode(v)]));
  else {
    const r = PHYSICAL.find((x) => x.id === id);
    const src = fromPack(await fromHub(r.link, { list: listOf('physics', id)[0] }), 'physics', id);
    main = src.path;
    ({ files } = await gatherPhysics(src, main));
  }
  const l = await Lab.withPython();
  const m = modelFrom(mj, files, main);
  const force = m.nu > 0 && Array.from({ length: m.nu }, (_, i) => m.actuator_biastype[i]).every((x) => !x);
  const cmd = force ? '/effort_controller/commands' : '/position_controller/commands';
  l.sys.ownModel = { name: id, cmd, unit: 'one for each motor', held: false, make: () => m };
  const a = await l.term({ cols: 160 });
  a.submit('ros2 run kit_physics simulate --ros-args -p model:=own');
  await l.wait(600);
  const ph = l.sys.physics;
  if (!ph) {
    check(`${id} starts`, false, a.log.at(-1).out.slice(-300));
    return;
  }
  const dog = DogWalk.of(ph);
  const drone = Flyer.of(ph);
  ph.brain = dog || drone || (pushes(ph.motors) ? new Hold(ph) : null);
  if (ph.loose) upright(ph);
  await l.wait(1500);
  const code = change(
    dog ? walkProgram(dog, cmd) : drone ? flyProgram(drone, cmd) : moveProgram(ph.motors, cmd, ph.loose),
  );
  const start = Array.from(ph.d.qpos);
  l.sys.fs.put('/home/kit/move.py', code);
  const c = await l.term({ cols: 160 });
  c.submit('python3 move.py');
  const s = { up: 1, low: 9, high: 0, swing: 0, led: false };
  for (let i = 0; i < 280; i++) {
    await l.wait(50);
    const q = ph.d.qpos;
    s.led ||= ph.led;
    if (ph.loose) s.up = Math.min(s.up, upright(ph));
    s.low = Math.min(s.low, q[2]);
    s.high = Math.max(s.high, q[2]);
    s.swing = Math.max(s.swing, ...ph.joints.map((j) => Math.abs(q[j.q] - start[j.q])));
  }
  s.ahead = ph.d.qpos[0] - start[0];
  s.aside = ph.d.qpos[1] - start[1];
  if (!c.busy || !s.led) check(`${id}: its program is in control`, false, c.log.at(-1).out.slice(-500));
  return s;
}
const m = (x) => `${x.toFixed(2)} m`;
let s = await world('go2');
check(
  'Go2: its program walks',
  s.ahead > 2 && s.up > 0.9,
  `${m(s.ahead)} in 14 s, upright ${s.up.toFixed(2)}`,
);
s = await world('go2', (x) => x.replace(/STRIDE = [\d.]+/, 'STRIDE = -0.2'));
check('Go2: a negative stride walks backwards', s.ahead < -1 && s.up > 0.9, m(s.ahead));
s = await world('go2', (x) => x.replace('TURN = 0.0', 'TURN = 0.5'));
check('Go2: TURN walks a curve', s.aside > 0.3 && s.up > 0.9, `${m(s.aside)} to the left`);
s = await world('crazyflie');
check(
  'Crazyflie: its program climbs and sinks',
  s.high - s.low > 0.35 && s.low > 0.05 && s.up > 0.9,
  `${m(s.low)} to ${m(s.high)}`,
);
for (const id of ['panda', 'wx250s', 'shadow', 'arm']) {
  s = await world(id);
  check(`${id}: its program moves the joints`, s.swing > 0.12, `up to ${s.swing.toFixed(2)} rad`);
}
console.log(bad ? `${bad} wrong` : 'Every robot moves.');
process.exit(bad ? 1 : 0);
