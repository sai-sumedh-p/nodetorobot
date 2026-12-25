// node tests/stand.mjs   Does every robot of the viewer stand on the floor, and not in it?
// On 25 December 2026 the robot dog had no lower legs: they were below the floor. No test had
// compared the two. This one opens the real models and calculates where the floor goes.
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { rng } from '../site/js/engine/util.js';
import { floorUnder, lowest, poses, stands } from '../site/js/sim/ground.js';
import { jointTf, movable, parseUrdf } from '../site/js/sim/urdf.js';
import { fromHub } from '../site/js/data/gather.js';
import { fromPack } from '../site/js/data/pack.js';
import { openText, readShapes, shapesOf } from '../site/js/sim/openmodel.js';
import { ROBOTS } from '../site/js/content/robots.js';
import { listOf } from '../site/js/content/robotfiles.js';

let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${name}  ${more}`);
};

// ---- the robots that lie on our own server ----
// id: does it stand on legs or wheels that are lower than its first link, and the height of the floor
const KNOWN = {
  so101: [false, -0.002],
  burger: [false, 0],
  turtlebot4: [false, 0],
  fr3: [false, 0],
  gen3: [false, 0],
  go2: [true, -0.379],
};
globalThis.fetch = async (u) => {
  if (/github/.test(String(u))) throw new Error('no network in this test');
  const name = String(u).split('/').pop();
  return new Response(await readFile(new URL(`../site/vendor/robots/${name}`, import.meta.url)));
};
globalThis.DecompressionStream ??= class {
  constructor() {
    const parts = [];
    Object.assign(
      this,
      new TransformStream({
        transform: (c) => void parts.push(c),
        flush: (c) => c.enqueue(gunzipSync(Buffer.concat(parts))),
      }),
    );
  }
};
for (const r of ROBOTS) {
  if (r.id === 'ur5e') continue; // its makers do not allow copies, so it comes from GitHub
  const want = KNOWN[r.id];
  check(`${r.id}: is known to this test`, want, 'add it to the list KNOWN');
  if (!want) continue;
  const lists = listOf('model', r.id);
  const all = await fromHub(r.link, { list: lists[0] });
  for (const [i, x] of (r.more || []).entries()) all.add(await fromHub(x, { list: lists[i + 1] }));
  const src = fromPack(all, 'model', r.id);
  const args = Object.fromEntries(
    (r.args || '')
      .split(' ')
      .filter(Boolean)
      .map((a) => a.replaceAll('"', '').split(':=')),
  );
  const { text } = await openText(src, src.path, { args });
  const m = parseUrdf(text);
  const have = new Map();
  const shapes = shapesOf(m, src, src.path);
  const lost = await readShapes(src, shapes.map((x) => x.path).filter(Boolean), { have });
  check(`${r.id}: every shape is here`, !lost.length && shapes.every((x) => x.path), lost.join(' '));
  const at = new Map(shapes.map((x) => [x.file, have.get(x.path)]));
  const pointsOf = (f) => at.get(f);
  // Where the sliders stand at first: at zero, or as near to it as the joint allows.
  const first = (j) => (j.type === 'continuous' ? 0 : Math.min(j.upper, Math.max(j.lower, 0)));
  const home = poses(m, (j) => (j.mimic || j.type === 'fixed' ? 0 : first(j)));
  const on = stands(m, home, pointsOf);
  check(`${r.id}: ${want[0] ? 'stands on its feet' : 'is on the floor with its first part'}`, on === want[0]);
  const f = floorUnder(m, home, pointsOf, { on });
  check(
    `${r.id}: the floor is at ${want[1]} m`,
    Math.abs(f.height - want[1]) < 0.003,
    `it is at ${f.height.toFixed(3)} m`,
  );
  check(`${r.id}: no part is in the floor`, !f.sunk, `${lowest(m, home, pointsOf).toFixed(3)} m is lower`);
  // Whatever stands on its feet does so in every pose.
  if (!on) continue;
  const x = rng(7);
  for (let i = 0; i < 40; i++) {
    const to = new Map(movable(m).map((j) => [j.name, j.lower + x() * (j.upper - j.lower)]));
    const now = poses(m, (j) => to.get(j.name) || 0);
    const g = floorUnder(m, now, pointsOf, { on });
    check(
      `${r.id}: pose ${i} is on the floor`,
      !g.sunk && Math.abs(g.height - lowest(m, now, pointsOf)) < 1e-9,
    );
  }
}

// ---- small models with one question each ----
const box = (z, s = '0.1 0.1 0.1') =>
  `<visual><origin xyz="0 0 ${z}"/><geometry><box size="${s}"/></geometry></visual>`;
const joint = (a, b, xyz, type = 'revolute') =>
  `<joint name="${a}_${b}" type="${type}"><parent link="${a}"/><child link="${b}"/><origin xyz="${xyz}"/><axis xyz="0 1 0"/><limit lower="-1" upper="1" effort="1" velocity="1"/></joint>`;
const model = (inner) => parseUrdf(`<robot name="r">${inner}</robot>`);
const none = () => null;
const ask = (m, at = poses(m)) => ({ on: stands(m, at, none), ...floorUnder(m, at, none) });

const cart = ask(
  model(
    `<link name="base">${box(0)}</link>${['left', 'right'].map((s, i) => `<link name="${s}"><visual><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.06" length="0.02"/></geometry></visual></link>${joint('base', s, `0 ${i ? -0.1 : 0.1} -0.08`, 'continuous')}`).join('')}`,
  ),
);
check('a cart stands on its wheels', cart.on && Math.abs(cart.height + 0.14) < 0.001, JSON.stringify(cart));
const hang = ask(
  model(
    `<link name="base">${box(0.05)}</link><link name="arm">${box(-0.2, '0.05 0.05 0.4')}</link><link name="hand"/><link name="f1">${box(-0.05)}</link><link name="f2">${box(-0.05)}</link>${joint('base', 'arm', '0.2 0 0.1')}${joint('arm', 'hand', '0 0 -0.4')}${joint('hand', 'f1', '0 0.05 0')}${joint('hand', 'f2', '0 -0.05 0')}`,
  ),
);
check(
  'an arm that hangs down does not stand on its fingers',
  !hang.on && hang.height === 0 && hang.sunk,
  JSON.stringify(hang),
);
const table = ask(
  model(
    `<link name="top">${box(0)}</link>${[0, 1, 2, 3].map((i) => `<link name="leg${i}">${box(-0.25, '0.03 0.03 0.5')}</link>${joint('top', `leg${i}`, `${i & 1} ${i >> 1} 0`, 'fixed')}`).join('')}`,
  ),
);
check(
  'a table stands on fixed legs',
  table.on && Math.abs(table.height + 0.5) < 0.001,
  JSON.stringify(table),
);
const free = ask(
  model(
    `<link name="world"/><link name="body">${box(0)}</link>${joint('world', 'body', '0 0 0', 'floating')}${[1, -1].map((s) => `<link name="leg${s}">${box(-0.4, '0.05 0.05 0.8')}</link>${joint('body', `leg${s}`, `0 ${s / 10} 0`)}`).join('')}`,
  ),
);
check(
  'two legs below a free body are legs',
  free.on && Math.abs(free.height + 0.8) < 0.001,
  JSON.stringify(free),
);
const empty = ask(
  model('<link name="base"><visual><geometry><mesh filename="nowhere.stl"/></geometry></visual></link>'),
);
check(
  'a robot without its shapes leaves the floor where it is',
  empty.height === 0 && !empty.sunk && !empty.on,
);
// The place of a link is the same as the one that robot_state_publisher sends.
const two = model(
  `<link name="a"/><link name="b"/><link name="c">${box(0)}</link>${joint('a', 'b', '0 0 1')}${joint('b', 'c', '1 0 0')}`,
);
const turned = poses(two, (j) => (j.name === 'a_b' ? Math.PI / 2 : 0)).get('c').t;
check(
  'joints are followed one after the other',
  Math.abs(turned.x) < 1e-9 && Math.abs(turned.z) < 1e-9,
  JSON.stringify(turned),
);
check('a joint at zero is where the file puts it', jointTf(two.joints[0], 0).t.z === 1);

console.log(bad ? `${bad} of ${n} failed` : `${n} checks: every robot stands on the floor, and none in it`);
process.exit(bad ? 1 : 0);
