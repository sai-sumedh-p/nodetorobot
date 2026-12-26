// node tests/labrobots.mjs   The robots of other people in the physics lab.
// On 26 December 2026 the robot dog Go2 fell down as soon as somebody moved a slider, a robot without
// a floor in its file fell for ever, and nobody could fly the small drone. No test had tried it.
import { readFile } from 'node:fs/promises';
import { PHYSICAL } from '../site/js/content/robots.js';
import { listOf } from '../site/js/content/robotfiles.js';
import { fromHub } from '../site/js/data/gather.js';
import { fromPack } from '../site/js/data/pack.js';
import { xmlMistake } from '../site/js/data/xmlcheck.js';
import { gatherPhysics } from '../site/js/sim/openmodel.js';
import { DogWalk, Flyer, Hold, Wave, attitude, staysUp, upright } from '../site/js/sim/labbrains.js';
import { MODELS, Physics, loadMujoco, modelFrom } from '../site/js/sim/physics.js';

let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
globalThis.fetch = async (u) => {
  if (/github/.test(String(u))) throw new Error('no network in this test');
  return new Response(
    await readFile(new URL(`../site/vendor/robots/${String(u).split('/').pop()}`, import.meta.url)),
  );
};
const mj = await loadMujoco();
async function open(id, file = null) {
  const r = PHYSICAL.find((x) => x.id === id);
  const src = fromPack(await fromHub(r.link, { list: listOf('physics', id)[0] }), 'physics', id);
  const main = file ? src.path.replace(/[^/]*$/, file) : src.path;
  const { files } = await gatherPhysics(src, main);
  return new Physics(mj, () => modelFrom(mj, files, main));
}
const run = (ph, brain, seconds, each = () => {}) => {
  for (let i = 0; i < seconds * 100; i++) {
    brain?.tick();
    ph.advance(0.01);
    each();
  }
};

// ---- a robot dog ----
{
  const ph = await open('go2');
  const start = Array.from(ph.d.qpos.slice(0, 3));
  const dog = DogWalk.of(ph);
  check('Go2 is known as a dog, by its body', !!dog);
  upright(ph);
  run(ph, dog, 2);
  const slow = Math.hypot(...ph.d.qvel.slice(0, 6));
  check('it stands still', slow < 0.02 && ph.d.qpos[2] > 0.25, `${slow.toFixed(3)} m/s`);
  let low = 1;
  const watch = () => {
    low = Math.min(low, upright(ph));
  };
  const drive = (ahead, turn, seconds) => {
    Object.assign(dog.go, { ahead, turn });
    run(ph, dog, seconds, watch);
  };
  drive(1, 0, 4);
  const far = ph.d.qpos[0] - start[0];
  check('it walks ahead', far > 2 && low > 0.9, `${far.toFixed(2)} m in 4 s, never below ${low.toFixed(2)}`);
  let turned = 0;
  let was = attitude(ph).yaw;
  dog.go.ahead = 0;
  dog.go.turn = 1;
  run(ph, dog, 3, () => {
    const now = attitude(ph).yaw;
    turned += Math.atan2(Math.sin(now - was), Math.cos(now - was));
    was = now;
  });
  check('it turns to the left', turned > 1.5, `${turned.toFixed(1)} rad in 3 s`);
  let falls = 0;
  for (let k = 0; k < 8; k++) {
    ph.reset();
    dog.reset();
    drive(k % 2, k % 4 > 1 ? 0.7 : 0, 1.5);
    for (const a of [0.785 * k, 0.785 * k + 2]) {
      ph.push(1, [90 * Math.cos(a), 90 * Math.sin(a), 0], 0.12);
      run(ph, dog, 0.5);
    }
    drive(0, 0, 2);
    if (upright(ph) < 0.8) falls++;
  }
  check('it does not fall when it is pushed while it walks', falls === 0, `${falls} of 8`);
  ph.free();
}
{
  const ph = await open('go2', 'go2.xml'); // the file of the robot alone
  run(ph, new Hold(ph), 1.5);
  check('a robot without a floor gets one', ph.d.qpos[2] > 0.2, `height ${ph.d.qpos[2].toFixed(2)} m`);
  ph.free();
}

// ---- a drone ----
{
  const ph = await open('crazyflie');
  const pilot = Flyer.of(ph);
  check('the page finds out what the motors of the Crazyflie do', !!pilot);
  let low = 1;
  const watch = () => {
    low = Math.min(low, upright(ph));
  };
  upright(ph);
  run(ph, pilot, 3, watch);
  const high = ph.d.qpos[2];
  pilot.go.ahead = 1;
  run(ph, pilot, 3, watch);
  pilot.go.ahead = 0;
  pilot.go.up = 1;
  run(ph, pilot, 1, watch);
  pilot.go.up = 0;
  run(ph, pilot, 3, watch);
  check('it hovers', Math.abs(high - pilot.high) < 0.03, `${high.toFixed(2)} m`);
  check('it flies ahead and up', ph.d.qpos[0] > 0.4 && ph.d.qpos[2] > high + 0.5 && low > 0.95);
  ph.free();
}

// ---- arms and hands ----
for (const id of ['panda', 'shadow', 'wx250s', 'so101']) {
  const ph = await open(id);
  check(
    `${id}: neither a dog nor a drone`,
    !DogWalk.of(ph) && !Flyer.of(ph) && !ph.loose && ph.motors.every((a) => a.angle),
  );
  const wave = new Wave(ph);
  const first = Array.from(ph.d.ctrl);
  run(ph, wave, 0.5);
  const still = Array.from(ph.d.ctrl).every((x, i) => x === first[i]);
  wave.go();
  let most = 0;
  run(ph, wave, 4, () => {
    most = Math.max(most, ...ph.motors.map((a, i) => Math.abs(ph.d.ctrl[i] - first[i]) / (a.hi - a.lo)));
  });
  check(`${id}: moves only when it is asked to`, still && most > 0.08, `${(most * 100).toFixed(0)} %`);
  ph.free();
}

// ---- who can stand, and who has fallen ----
{
  const legs = (wide) =>
    `<mujoco><worldbody><geom type="plane" size="0 0 1"/><body pos="0 0 ${wide ? 0.3 : 0.5}"><freejoint/><geom type="box" size="${wide ? '.2 .2 .05' : '.03 .03 .2'}"/><body pos="0 0 -.1"><joint name="a" type="hinge" axis="0 1 0" range="-60 60" limited="true"/><geom type="box" pos="0 0 -.1" size="${wide ? '.15 .15 .1' : '.02 .02 .1'}"/></body></body></worldbody><actuator><motor joint="a" ctrllimited="true" ctrlrange="-20 20"/></actuator></mujoco>`;
  const wide = new Physics(mj, legs(true));
  const thin = new Physics(mj, legs(false));
  check('a wide robot stands by itself', staysUp(wide, new Hold(wide)));
  thin.d.qvel[4] = 0.3;
  thin.start = (d) => {
    d.qvel[4] = 0.6; // it begins to lean
  };
  thin.reset();
  check('a thin one does not, and is set back afterwards', !staysUp(thin, new Hold(thin)) && thin.time === 0);
  run(thin, new Hold(thin), 2.5);
  check('and it is seen that it has fallen', upright(thin) < 0.35, upright(thin).toFixed(2));
}
{
  const ph = new Physics(mj, MODELS.tower.xml, MODELS.tower);
  ph.m.opt.timestep = 0.025;
  run(ph, null, 6);
  let low = 9;
  for (let i = 28; i <= 30; i++) low = Math.min(low, ph.d.xpos[3 * i + 2]);
  check(
    'with a time step of 25 ms the tower falls apart, as the page says',
    low < 0.15,
    `${low.toFixed(2)} m`,
  );
  ph.free();
}
{
  const ph = new Physics(
    mj,
    '<mujoco><worldbody><geom type="plane" size="0 0 1"/><body pos="0 0 1"><freejoint/><geom size=".1"/></body></worldbody></mujoco>',
  );
  let burst = 0;
  for (let i = 0; i < 100; i++) {
    if (i === 50) ph.push(1, [1e15, 0, 0], 0.01);
    if (ph.advance(0.01)) burst++;
  }
  check('an explosion is noticed, although the engine hides it', burst > 0, `${burst} times`);
  ph.free();
}

// ---- mistakes in a text ----
for (const [xml, want] of [
  ['<mujoco>\n  <worldbody>\n  </body>\n</mujoco>', /line 3, a tag is closed that was not opened last/],
  ['<mujoco>\n  <worldbody>\n', /line 3, the text ends before/],
  ['<mujoco>\n  <geom size=".1"\n', /line 2, a tag begins there and does not end/],
  ['<mujoco model="a"/>', /^$/],
])
  check(
    `the place of a mistake: ${JSON.stringify(xml).slice(0, 40)}`,
    want.test(xmlMistake(xml)),
    xmlMistake(xml),
  );

console.log(bad ? `${bad} problems` : `Robots in the lab: ${n} checks, everything fine`);
process.exit(bad ? 1 : 0);
