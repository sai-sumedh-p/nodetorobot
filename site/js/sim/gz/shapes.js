// Geometry for the small Gazebo: every shape becomes an outline on the floor with a lowest and a highest point.
// That is enough for wheels, walls, lidars and a camera, and it costs next to nothing.
import { qrot, tfMul } from '../../engine/util.js';

const hull = (pts) => {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1 && turn(out.at(-2), out.at(-1), q) <= 1e-12) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half(p.reverse())];
};
const fromPoints = (list) => ({
  pts: hull(list.map((p) => [p.x, p.y])),
  z0: Math.min(...list.map((p) => p.z)),
  z1: Math.max(...list.map((p) => p.z)),
});
/** One shape at a pose, as { pts | round, z0, z1 }. Nothing for planes and for shapes from files. */
export function solid(shape, tf) {
  const put = (x, y, z) => {
    const v = qrot(tf.q, { x, y, z });
    return { x: v.x + tf.t.x, y: v.y + tf.t.y, z: v.z + tf.t.z };
  };
  if (shape?.type === 'sphere')
    return {
      round: { x: tf.t.x, y: tf.t.y, r: shape.r },
      z0: tf.t.z - shape.r,
      z1: tf.t.z + shape.r,
      ball: shape.r,
    };
  if (shape?.type === 'box') {
    const [a, b, c] = shape.size.map((x) => x / 2);
    const out = [];
    for (const x of [-a, a]) for (const y of [-b, b]) for (const z of [-c, c]) out.push(put(x, y, z));
    return fromPoints(out);
  }
  if (shape?.type === 'cylinder' || shape?.type === 'capsule') {
    const h = shape.h / 2;
    const axis = qrot(tf.q, { x: 0, y: 0, z: 1 });
    if (Math.abs(axis.z) > 0.999)
      return { round: { x: tf.t.x, y: tf.t.y, r: shape.r }, z0: tf.t.z - h, z1: tf.t.z + h };
    const out = [];
    for (let i = 0; i < 24; i++)
      for (const z of [-h, h])
        out.push(put(Math.cos((i * Math.PI) / 12) * shape.r, Math.sin((i * Math.PI) / 12) * shape.r, z));
    return fromPoints(out);
  }
  return null;
}
/** All shapes of one sort of a model, in the frame of the model (already tilted, not yet turned). */
export const solidsOf = (model, what, tilt) =>
  model.links.flatMap((l) =>
    l[what].flatMap((c) => {
      const s = solid(c.shape, tfMul(tilt, tfMul(l.at, c.pose)));
      return s ? [Object.assign(s, { link: l.name, color: c.color })] : [];
    }),
  );
/** Turned and moved on the floor. */
export function place(s, x, y, yaw) {
  const c = Math.cos(yaw);
  const n = Math.sin(yaw);
  if (s.round) {
    const { x: a, y: b, r } = s.round;
    return { ...s, round: { x: x + a * c - b * n, y: y + a * n + b * c, r } };
  }
  return { ...s, pts: s.pts.map(([a, b]) => [x + a * c - b * n, y + a * n + b * c]) };
}

const middle = (p) => [
  p.reduce((s, q) => s + q[0], 0) / p.length,
  p.reduce((s, q) => s + q[1], 0) / p.length,
];
function polyRound(pts, { x, y, r }) {
  // The nearest point of the outline, and whether the middle of the circle is inside.
  let best = null;
  let inside = true;
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[(i + 1) % pts.length];
    const [ex, ey] = [bx - ax, by - ay];
    const u = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
    const [dx, dy] = [x - (ax + u * ex), y - (ay + u * ey)];
    const d = Math.hypot(dx, dy);
    if ((x - ax) * ey - (y - ay) * ex > 0) inside = false;
    if (!best || d < best.d) best = { d, dx, dy, ex, ey };
  }
  const long = Math.hypot(best.ex, best.ey) || 1;
  const [nx, ny] = best.d > 1e-9 ? [best.dx / best.d, best.dy / best.d] : [best.ey / long, -best.ex / long];
  if (inside) return { nx: -nx, ny: -ny, depth: r + best.d };
  return best.d < r ? { nx, ny, depth: r - best.d } : null;
}
/** The shortest way for a to get out of b, or nothing when they do not touch. */
export function apart(a, b) {
  if (a.z1 <= b.z0 + 1e-4 || b.z1 <= a.z0 + 1e-4) return null;
  if (a.round && b.round) {
    const [dx, dy] = [a.round.x - b.round.x, a.round.y - b.round.y];
    const d = Math.hypot(dx, dy);
    const depth = a.round.r + b.round.r - d;
    return depth > 0 ? { nx: d ? dx / d : 1, ny: d ? dy / d : 0, depth } : null;
  }
  if (a.round) return polyRound(b.pts, a.round);
  if (b.round) {
    const r = polyRound(a.pts, b.round);
    return r && { nx: -r.nx, ny: -r.ny, depth: r.depth };
  }
  let best = null;
  for (const [p, q] of [
    [a.pts, b.pts],
    [b.pts, a.pts],
  ])
    for (let i = 0; i < p.length; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[(i + 1) % p.length];
      const long = Math.hypot(bx - ax, by - ay);
      if (long < 1e-9) continue;
      const [nx, ny] = [(by - ay) / long, -(bx - ax) / long];
      const reach = (w) => {
        let [lo, hi] = [Infinity, -Infinity];
        for (const [x, y] of w) {
          const d = x * nx + y * ny;
          lo = Math.min(lo, d);
          hi = Math.max(hi, d);
        }
        return [lo, hi];
      };
      const [a0, a1] = reach(a.pts);
      const [b0, b1] = reach(b.pts);
      const depth = Math.min(a1, b1) - Math.max(a0, b0);
      if (depth <= 0) return null;
      if (!best || depth < best.depth) best = { nx, ny, depth };
    }
  const [ca, cb] = [middle(a.pts), middle(b.pts)];
  if ((ca[0] - cb[0]) * best.nx + (ca[1] - cb[1]) * best.ny < 0) {
    best.nx = -best.nx;
    best.ny = -best.ny;
  }
  return best;
}
/** Where a ray enters and leaves a shape, as distances, or null. The ray runs at one height. */
export function pierce(s, x, y, dx, dy) {
  if (s.round) {
    const [ox, oy] = [x - s.round.x, y - s.round.y];
    const b = ox * dx + oy * dy;
    const c = ox * ox + oy * oy - s.round.r * s.round.r;
    const k = b * b - c;
    if (k <= 0) return null;
    const q = Math.sqrt(k);
    return -b + q > 0 ? [Math.max(0, -b - q), -b + q] : null;
  }
  let [t0, t1] = [0, Infinity];
  const p = s.pts;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i];
    const [bx, by] = p[(i + 1) % p.length];
    const [nx, ny] = [by - ay, -(bx - ax)]; // points outwards: the outline runs against the clock
    const speed = nx * dx + ny * dy;
    const gap = nx * (ax - x) + ny * (ay - y);
    if (Math.abs(speed) < 1e-12) {
      if (gap < 0) return null;
    } else if (speed > 0) t1 = Math.min(t1, gap / speed);
    else t0 = Math.max(t0, gap / speed);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}
/** The outline at one height: only a ball changes its size. */
export const sliceAt = (s, z) => {
  if (z <= s.z0 || z >= s.z1) return null;
  if (!s.ball) return s;
  const up = z - (s.z0 + s.z1) / 2;
  return { ...s, round: { ...s.round, r: Math.sqrt(Math.max(0, s.ball ** 2 - up * up)) } };
};
