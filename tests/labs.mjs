// node tests/labs.mjs [quick]   The three labs "Block editor", "Route planner" and "Dynamics lab". The most
// important part: the program that the blocks become does the same as the blocks, in the simulator with ROS 2.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import * as B from '../site/js/labs/blocks.js';
import { madeOf } from '../site/js/labs/blockswork.js';
import { FLEETS, Fleet, SCENES, Tour, fits, mapOf, readMap } from '../site/js/labs/routes.js';
import { manyTrials, trial } from '../site/js/labs/trials.js';
import { FLOORS, FloorRobot, collision } from '../site/js/labs/floor.js';
import { pack, unpack } from '../site/js/core/pack.js';

if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status ?? 1,
  );
let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${name}  ${more}`);
};
const near = (a, b, d) => Math.abs(a - b) <= d;

// ---- the board ----
for (const id of Object.keys(B.EXAMPLES)) {
  const f = B.example(id);
  check(`${id}: can run`, B.check(f).chain, B.check(f).error);
  check(`${id}: survives the address`, JSON.stringify(B.clean(unpack(pack(f)))) === JSON.stringify(f));
  const floor = B.EXAMPLES[id][2];
  check(
    `${id}: no block lies on another`,
    f.nodes.every((a) =>
      f.nodes.every((b) => a === b || Math.abs(a.x - b.x) >= 34 || Math.abs(a.y - b.y) >= 19),
    ),
    JSON.stringify(f.nodes.map(({ x, y }) => [x, y])),
  );
  check(`${id}: keeps its floor`, B.clean(unpack(pack(f))).floor === floor);
  const tries = B.tryOut(B.check(f).chain);
  if (floor !== 'empty')
    check(
      `${id}: works on all floors`,
      tries.every((t) => t.good),
      JSON.stringify(tries.map((t) => t.says)),
    );
}
{
  const wall = () => B.example('wall');
  const wrong = [
    ['an empty board', () => ({ nodes: [], edges: [] })],
    ['no line', () => ({ ...wall(), edges: wall().edges.slice(1) })],
    ['two lidars', () => ({ ...wall(), nodes: [...wall().nodes, B.block('laser', 9, 0, 0)] })],
    ['no wheels', () => ({ nodes: wall().nodes.slice(0, 3), edges: wall().edges.slice(0, 2) })],
    [
      'distances straight to the wheels',
      () => ({ nodes: [wall().nodes[0], wall().nodes[3]], edges: [[1, 4]] }),
    ],
    [
      'the wrong topic',
      () => {
        const f = wall();
        f.nodes[3].topic = '/other';
        return f;
      },
    ],
    [
      'a name with a space',
      () => {
        const f = wall();
        f.nodes[1].name = 'my node';
        return f;
      },
    ],
    [
      'a block that is not connected',
      () => ({ ...wall(), nodes: [...wall().nodes, B.block('steer', 9, 0, 0)] }),
    ],
  ];
  for (const [name, f] of wrong) check(`${name} is not a program`, B.check(f()).error);
  check('nonsense in the address', B.clean(unpack('x!')) === null && B.clean({ nodes: 1 }) === null);
  const odd = B.clean({
    nodes: [
      { type: 'laser', id: 1 },
      { type: 'evil', id: 2 },
      { type: 'limit', id: 1 },
      { type: 'limit', id: 3, speed: 99 },
    ],
    edges: [
      [1, 3],
      [1, 3],
      [3, 7],
    ],
  });
  check(
    'only what makes sense is taken over',
    odd.nodes.length === 2 && odd.nodes[1].speed === 1.2 && odd.edges.length === 1,
    JSON.stringify(odd),
  );
}

// "Go around" has to get somewhere, and "Drive to the flag" has to arrive, wherever the flag stands.
{
  const { chain } = B.check(B.example('around'));
  for (const id of ['runway', 'depot', 'yard']) {
    const s = new FloorRobot(FLOORS[id]);
    const memory = new Map();
    const places = new Set();
    for (let i = 0; i < 1200; i++) {
      const { v, w } = B.pass(chain, s.scan, s.pose, memory);
      s.command(v, w);
      for (let k = 0; k < 5; k++) s.tick();
      places.add(`${Math.floor(s.x)},${Math.floor(s.y)}`);
    }
    check(
      `wandering on ${id}: sees the floor in two minutes`,
      places.size >= 24 && !s.hits,
      `${places.size} places`,
    );
  }
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const way = B.check(B.example('flag')).chain;
  let there = 0;
  let of = 0;
  for (const id of ['runway', 'depot', 'yard', 'empty'])
    for (let i = 0; i < 25; i++) {
      const m = FLOORS[id];
      let [x, y] = [0, 0];
      do [x, y] = [(rand() - 0.5) * m.w, (rand() - 0.5) * m.h];
      while (collision(m, x, y, 0.5));
      const s = new FloorRobot(m);
      const to = way.map((n) =>
        n.type === 'goal' ? { ...n, ahead: x - m.start[0], left: y - m.start[1] } : n,
      );
      const memory = new Map();
      of++;
      for (let t = 0; t < 600; t++) {
        const { v, w } = B.pass(to, s.scan, s.pose, memory);
        s.command(v, w);
        for (let k = 0; k < 5; k++) s.tick();
      }
      if (Math.hypot(s.x - x, s.y - y) < 0.25 && !s.hits) there++;
      else console.log(`     not there: ${id} ${x.toFixed(2)} ${y.toFixed(2)}, bumps ${s.hits}`);
    }
  check('a hundred flags: reached without a bump', there >= 98, `${there} of ${of}`);
  const old = B.clean({ nodes: [{ type: 'avoid', id: 1, yaw: -1.25 }], edges: [] });
  check('an old link with "turn right" still opens', old.nodes[0].yaw === 1.25);
}

// ---- the route planner ----
for (const [id, m] of Object.entries(FLEETS))
  for (const rule of [true, false])
    for (const speed of [0.5, 1, 1.2]) {
      const f = new Fleet(structuredClone(m), 0.1, rule);
      f.state = 'driving';
      for (let i = 0; i < 6000 && f.state === 'driving'; i++) f.tick(speed);
      const what = `fleet "${id}", ${rule ? 'with' : 'without'} the right of way, ${speed} m/s`;
      check(what, f.state === (rule ? 'done' : 'bump'), `${f.state} ${f.crash}`);
      const film = f.tours.every((t) => t.robot.frames.length <= f.frames);
      check(`${what}: can be seen again`, film && f.frames > 10);
    }
{
  const sent = unpack(pack({ ...mapOf(new Fleet(structuredClone(FLEETS.aisle)).whole), rule: 0 }));
  check('a floor with three robots can be sent', readMap(sent).mates.length === 2 && sent.rule === 0);
  for (const mates of [{}, [1], [{ start: [0, 0, 0], goals: [] }], Array(3).fill(FLEETS.crossing.mates[0])])
    try {
      readMap({ ...mapOf(FLEETS.crossing), mates });
      check('wrong robots are refused', false, JSON.stringify(mates));
    } catch {
      check('wrong robots are refused', true);
    }
}
for (const [id, m] of Object.entries(SCENES)) {
  const t = new Tour(structuredClone(m));
  t.state = 'driving';
  for (let i = 0; i < 6000 && t.state === 'driving'; i++) t.tick();
  check(
    `route "${id}": arrives without a bump`,
    t.state === 'done' && !t.robot.hits,
    `${t.state}, ${t.robot.hits}`,
  );
}
{
  const t = new Tour(structuredClone(SCENES.open));
  t.state = 'driving';
  for (let i = 0; i < 60; i++) t.tick();
  const before = t.length;
  check('a box fits in the way', fits(t, 'box', 0, 0) === '');
  check('no box on the robot', fits(t, 'box', t.robot.x + 0.3, t.robot.y) !== '');
  t.map.boxes.push([0, 0, 0.7, 0.7, 0.86]);
  t.replan();
  check('the new way goes around it', t.paths[0].length > 2, `${before} ${t.length}`);
  for (let i = 0; i < 6000 && t.state === 'driving'; i++) t.tick();
  check('and the robot arrives', t.state === 'done' && !t.robot.hits, t.state);
  const again = readMap(JSON.parse(JSON.stringify(mapOf(t.map))));
  check('a map can be saved and opened', again.boxes.length === 1 && again.goals.length === 1);
  const wall = new Tour({ ...structuredClone(SCENES.open), boxes: [[0, 0, 0.5, 7, 1]] });
  check('no way through a wall', wall.state === 'blocked', wall.state);
  for (const no of [null, {}, { w: 10, h: 7, start: [0, 0, 0], boxes: [], goals: [] }])
    try {
      readMap(no);
      check('a wrong map is refused', false, JSON.stringify(no));
    } catch {
      n++;
    }
}

// ---- the dynamics lab ----
for (const grip of [0.08, 0.12, 0.2]) {
  // The shortest way to stop on a slippery floor: v² / 2μg. The rolling resistance (0.012) helps a little.
  const { stats } = trial({ grip });
  const best = stats.speed ** 2 / (2 * (grip + 0.012) * 9.81);
  check(
    `grip ${grip}: stops as physics says`,
    near(stats.brake, best, 0.12 * best + 0.02),
    `${stats.brake} m, formula ${best.toFixed(3)} m`,
  );
}
check('more load needs more way to stop', trial({ cargo: 20 }).stats.brake > 1.5 * trial({}).stats.brake);
check(
  'a wheel of another size bends the way',
  Math.abs(trial({ skew: -4 }).s.y) > 5 * Math.abs(trial({}).s.y) + 0.02,
);
check(
  'a slippery floor confuses the odometry',
  trial({ grip: 0.08 }).stats.drift > 5 * trial({}).stats.drift,
);
check('the bump is felt', trial({}, 'impact').stats.impact > 1);
check(
  'the same seed gives the same robots',
  JSON.stringify(manyTrials({}, 'brake', 5)) === JSON.stringify(manyTrials({}, 'brake', 5)),
);

// ---- the programs, in the simulator ----
const steps = async (L, T, made) => {
  const home = L.sys.fs.home;
  let said = '';
  for (const step of made.steps)
    for (const x of step.items) {
      if (x.c) {
        const t = T[x.t - 1];
        const stays = /^ros2 (run|launch)/.test(x.c);
        said += `$ ${x.c}\n${await L.run(t, x.c, stays ? 1500 : 9000)}\n`;
        if (/ros2 run/.test(x.c)) await L.wait(5000);
      } else if (x.put) L.sys.fs.put(x.put.replace('~', home), x.text);
      else {
        const p = x.edit.replace('~', home);
        L.sys.fs.write(
          p,
          L.sys.fs.read(p).replace(x.from, () => x.to),
        );
      }
    }
  return said;
};
async function program(id, way, change = null, gazebo = false) {
  const f = B.example(id);
  change?.(f);
  const name = `${id}${change ? ', changed' : ''}, ${way}${gazebo ? ', in Gazebo' : ''}`;
  const { chain, error } = B.check(f);
  if (!chain) return check(name, false, error);
  const made = madeOf(chain, way, { floor: f.floor, gazebo });
  const long = made.text.split('\n').find((l) => l.length > 99);
  check(`${name}: no line is too long`, !long, long);
  const L = await Lab.withPython();
  if (way === 'cpp') attachCpp(L.sys);
  const T = [];
  for (let i = 0; i < 3; i++) T.push(await L.term({ cols: 150 }));
  let said = '';
  try {
    said = await steps(L, T, made);
  } catch (e) {
    return check(name, false, `${e.stack}\n${said}`);
  }
  const fault = /Traceback|Failed {3}<<<|error:|warning:|Unable to|not found/.exec(said);
  check(`${name}: builds and runs`, !fault, said.slice(-2500));
  // The same scan goes into the blocks, and into the program.
  const probe = async (topic) => {
    const o = await L.run(T[2], `ros2 topic echo ${topic} --once`, 5000);
    return o;
  };
  if (id === 'wall') await L.wait(9000); // the runway is long
  const cmd = await probe('/cmd_vel');
  const v = Number(/linear:\s+x: (-?[\d.e-]+)/.exec(cmd)?.[1]);
  const w = Number(/angular:\s+x: [\d.]+\s+y: [\d.]+\s+z: (-?[\d.e-]+)/.exec(cmd)?.[1]);
  const real = () => {
    const r = L.sys.robot || L.sys.gz?.truth;
    return r && { x: r.x, y: r.y, bumps: L.sys.robot?.bumps ?? L.sys.gz?.robot?.bumps ?? 0 };
  };
  if (id === 'flag') {
    const [to] = made.marks;
    for (let i = 0; i < 60 && Math.hypot(real().x - to.x, real().y - to.y) > 0.3; i++) await L.wait(1000);
    const r = real();
    check(
      `${name}: Kit reaches the flag without a bump`,
      Math.hypot(r.x - to.x, r.y - to.y) < 0.3 && !r.bumps,
      JSON.stringify({ r, to }),
    );
  } else if (id === 'circle') {
    const want = B.pass(chain, []);
    check(`${name}: the same speed as the blocks`, near(v, want.v, 1e-6) && near(w, want.w, 1e-6), cmd);
  } else {
    const scan = await probe('/scan');
    const ranges = [...(/ranges:\n([^]*?)\n\w/.exec(scan)?.[1] || '').matchAll(/- ([\d.a-z]+)/g)].map((x) =>
      x[1] === '.inf' ? Infinity : Number(x[1]),
    );
    if (id === 'wall')
      check(
        `${name}: stands still before the crate`,
        near(v, 0, 0.03) && w === 0,
        `${cmd}\n${ranges.slice(0, 3)}`,
      );
    else
      check(
        `${name}: drives or turns`,
        (near(v, 0.6, 1e-6) && w === 0) || (v === 0 && near(Math.abs(w), 1.25, 1e-6)),
        cmd,
      );
  }
  for (const p of L.faults) check(`${name}: the simulator`, false, p.stack);
  for (const p of [...L.sys.procs.values()]) p.signal('SIGKILL');
}
if (process.argv[2] !== 'quick') {
  for (const id of Object.keys(B.EXAMPLES)) for (const way of ['py', 'nodes']) await program(id, way);
  await program('around', 'cpp');
  await program('flag', 'cpp');
  await program('flag', 'py', null, true);
  await program('around', 'py', null, true);
  await program('wall', 'py', (f) => {
    f.nodes[0].topic = '/front/scan';
    f.nodes[2].topic = '/robot/cmd';
    f.nodes[3].topic = '/robot/cmd';
  });
}
console.log(bad ? `${bad} of ${n} checks failed` : `The labs work: ${n} checks`);
process.exit(bad ? 1 : 0);
