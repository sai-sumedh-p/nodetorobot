// The picture of a camera on a robot, painted column by column: for each one, where a ray meets the things in
// the world, and how high they stand there. Small, but made of the same world that the lidar measures.
import { pierce, sliceAt } from './shapes.js';

const SKY = [178, 178, 178];
const FLOOR = [204, 204, 204];
const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
/** eye: { x, y, z, yaw }. Returns RGB bytes, row by row from the top. */
export function paint(world, eye, w, h, fov) {
  const out = new Uint8Array(w * h * 3);
  const f = w / 2 / Math.tan(fov / 2);
  const mid = h / 2;
  const things = [];
  for (const b of world.bodies.values())
    for (const s of b.placed('seen')) {
      const c = s.color || [0.7, 0.7, 0.7];
      things.push({
        s: s.ball ? { ...s, ...sliceAt(s, (s.z0 + s.z1) / 2) } : s,
        rgb: [c[0] * 255, c[1] * 255, c[2] * 255],
      });
    }
  for (let u = 0; u < w; u++) {
    const a = Math.atan((w / 2 - u - 0.5) / f);
    const [dx, dy] = [Math.cos(eye.yaw + a), Math.sin(eye.yaw + a)];
    const flat = Math.cos(a); // the depth of a picture is measured straight ahead
    const hits = [];
    for (const t of things) {
      const r = pierce(t.s, eye.x, eye.y, dx, dy);
      if (!r || r[0] <= 0.03) continue;
      const [near, far] = [r[0] * flat, r[1] * flat];
      if (!t.s.ball) hits.push({ ...t, near, far });
      else {
        // A ball is cut into a circle by each column.
        const up = (r[1] - r[0]) / 2;
        const z = (t.s.z0 + t.s.z1) / 2;
        const d = (near + far) / 2;
        hits.push({ ...t, s: { ...t.s, z0: z - up, z1: z + up }, near: d, far: d });
      }
    }
    hits.sort((p, q) => q.near - p.near);
    const put = (v0, v1, rgb, k = 1) => {
      const from = Math.max(0, Math.round(v0));
      const to = Math.min(h, Math.round(v1));
      for (let v = from; v < to; v++) {
        const i = (v * w + u) * 3;
        out[i] = clamp(rgb[0] * k);
        out[i + 1] = clamp(rgb[1] * k);
        out[i + 2] = clamp(rgb[2] * k);
      }
    };
    put(0, mid, SKY);
    put(mid, h, FLOOR);
    for (const { s, rgb, near, far } of hits) {
      const row = (z, d) => mid + (f * (eye.z - z)) / d;
      const shade = 0.95 - 0.3 * Math.min(1, near / 12) - (s.round ? 0.08 : 0);
      if (s.z1 < eye.z) put(row(s.z1, far), row(s.z1, near), rgb, 1.05); // its upper side
      put(row(s.z1, near), row(s.z0, near), rgb, shade);
    }
  }
  return out;
}
