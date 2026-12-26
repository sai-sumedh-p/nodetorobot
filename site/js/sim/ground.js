// Where the floor belongs under a robot. A robot with legs or wheels stands on them, no matter how
// high its first link is. An arm is mounted on the floor with its first part, and what hangs lower
// goes through it. All of this is calculated from the model alone, so a test can check it for every
// robot. Heights are metres in the frame of the first link.
import { TF_ID, tfMul } from '../engine/util.js';
import { jointTf } from './urdf.js';

/** The place of every link, as Map from its name to a transform. at(joint) is the value of a joint. */
export function poses(m, at = () => 0) {
  const hang = new Map();
  for (const j of m.joints) hang.set(j.parent, [...(hang.get(j.parent) || []), j]);
  const out = new Map([[m.root, TF_ID]]);
  // The map grows while it is read, so this goes from the first link to the last ones.
  for (const [name, tf] of out)
    for (const j of hang.get(name) || []) out.set(j.child, tfMul(tf, jointTf(j, at(j))));
  return out;
}

const boxes = new WeakMap();
/** Middle and half size of a list of corners. */
function boxOf(points) {
  let b = boxes.get(points);
  if (!b) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i++) {
      const k = i % 3;
      if (points[i] < lo[k]) lo[k] = points[i];
      if (points[i] > hi[k]) hi[k] = points[i];
    }
    b = [lo.map((x, k) => (x + hi[k]) / 2), lo.map((x, k) => (hi[k] - x) / 2)];
    boxes.set(points, b);
  }
  return b;
}
/** One shape in its place: a height that it does not go below, and its true lowest point. */
function under(tf, { origin, shape: s }, pointsOf) {
  const { t, q } = tfMul(tf, origin);
  // The height of a corner (x, y, z) of the shape is a x + b y + c z + t.z.
  let a = 2 * (q.x * q.z - q.w * q.y);
  let b = 2 * (q.y * q.z + q.w * q.x);
  let c = 1 - 2 * (q.x * q.x + q.y * q.y);
  const known = (h) => ({ bound: h, exact: () => h });
  const flat = Math.hypot(a, b);
  if (s.type === 'sphere') return known(t.z - s.r);
  if (s.type === 'cylinder') return known(t.z - (Math.abs(c) * s.h) / 2 - flat * s.r);
  if (s.type === 'capsule') return known(t.z - (Math.abs(c) * s.h) / 2 - s.r);
  if (s.type === 'box')
    return known(t.z - (Math.abs(a) * s.size[0] + Math.abs(b) * s.size[1] + Math.abs(c) * s.size[2]) / 2);
  const p = s.type === 'mesh' && s.file ? pointsOf(s.file) : null;
  if (!p?.length) return known(Infinity); // not loaded yet, or missing
  a *= s.scale[0];
  b *= s.scale[1];
  c *= s.scale[2];
  const [m, h] = boxOf(p);
  return {
    bound:
      t.z + a * m[0] + b * m[1] + c * m[2] - Math.abs(a) * h[0] - Math.abs(b) * h[1] - Math.abs(c) * h[2],
    exact() {
      let low = Infinity;
      for (let i = 0; i < p.length; i += 3) {
        const z = a * p[i] + b * p[i + 1] + c * p[i + 2];
        if (z < low) low = z;
      }
      return low + t.z;
    },
  };
}

/** The box around everything that can be seen, as [lowest corner, highest corner], or null. */
export function extent(m, at, pointsOf, of = 'visuals') {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const [n, link] of m.links) {
    if (!at.has(n)) continue;
    for (const { origin, shape: s } of link[of] || []) {
      let half;
      let middle = [0, 0, 0];
      if (s.type === 'sphere') half = [s.r, s.r, s.r];
      else if (s.type === 'cylinder') half = [s.r, s.r, s.h / 2];
      else if (s.type === 'capsule') half = [s.r, s.r, s.h / 2 + s.r];
      else if (s.type === 'box') half = s.size.map((x) => x / 2);
      else {
        const p = s.type === 'mesh' && s.file ? pointsOf(s.file) : null;
        if (!p?.length) continue;
        const [c, h] = boxOf(p);
        middle = c.map((x, k) => x * s.scale[k]);
        half = h.map((x, k) => Math.abs(x * s.scale[k]));
      }
      const { t, q } = tfMul(at.get(n), origin);
      const { x, y, z, w } = q;
      const R = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
      ];
      [t.x, t.y, t.z].forEach((from, k) => {
        const c = from + R[k].reduce((sum, r, i) => sum + r * middle[i], 0);
        const h = R[k].reduce((sum, r, i) => sum + Math.abs(r) * half[i], 0);
        lo[k] = Math.min(lo[k], c - h);
        hi[k] = Math.max(hi[k], c + h);
      });
    }
  }
  return lo[0] > hi[0] ? null : [lo, hi];
}

/**
 * The lowest point of some links. pointsOf(file) gives the corners of a shape file.
 * What cannot be lower than `enough` is not calculated exactly.
 */
export function lowest(m, at, pointsOf, { links = at.keys(), of = 'visuals', enough = Infinity } = {}) {
  const list = [];
  for (const n of links)
    for (const v of m.links.get(n)?.[of] || []) if (at.has(n)) list.push(under(at.get(n), v, pointsOf));
  list.sort((x, y) => x.bound - y.bound);
  let low = Infinity;
  for (const x of list) {
    if (x.bound >= Math.min(low, enough)) return Math.min(low, x.bound);
    low = Math.min(low, x.exact());
  }
  return low;
}

/**
 * Does the robot stand on legs or wheels? Then several parts reach down to the same height, they
 * hang on different branches, and nothing moves between the first link and the place where these
 * branches part. The two fingers of an arm part behind many joints, so an arm does not stand.
 */
export function stands(m, at, pointsOf, of = 'visuals') {
  const low = new Map([...at.keys()].map((n) => [n, lowest(m, at, pointsOf, { links: [n], of })]));
  const floor = Math.min(...low.values());
  if (!(floor < Math.min(0, low.get(m.root)) - 0.03)) return false;
  const up = new Map(m.joints.map((j) => [j.child, j]));
  const chain = (n) => {
    const out = [n];
    while (up.has(out[0]) && out.length < 200) out.unshift(up.get(out[0]).parent);
    return out;
  };
  const feet = [...low].filter(([, h]) => h < floor + 0.03).map(([n]) => chain(n));
  let k = 0;
  while (feet.every((c) => c.length > k && c[k] === feet[0][k])) k++;
  const branches = new Set(feet.map((c) => c[k]).filter(Boolean));
  const firm = feet[0].slice(1, k).every((n) => ['fixed', 'floating', 'planar'].includes(up.get(n).type));
  return branches.size > 1 && firm;
}

/** The height of the floor, and whether something of the robot is below it. */
export function floorUnder(m, at, pointsOf, { on = stands(m, at, pointsOf), of = 'visuals' } = {}) {
  const low = lowest(m, at, pointsOf, { of });
  const base = Math.min(0, lowest(m, at, pointsOf, { links: [m.root], of }));
  const height = on ? low : base;
  return Number.isFinite(low) ? { height, sunk: low < height - 0.012 } : { height: 0, sunk: false };
}
