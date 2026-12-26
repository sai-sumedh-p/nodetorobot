// Every plastic part of Kit, built from simple solids. Units are decimetres,
// Y is up and the robot faces +Z. `lay` turns a part flat for the runner.
import * as T from '../../vendor/three.js';

const V = (x, y, z) => new T.Vector3(x, y, z);
const place = (g, { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = {}) => {
  const m = new T.Matrix4().compose(
    V(...p),
    new T.Quaternion().setFromEuler(new T.Euler(...r)),
    typeof s === 'number' ? V(s, s, s) : V(...s),
  );
  g.applyMatrix4(m);
  return g;
};
const flat = (g) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes))
    if (!['position', 'normal', 'uv'].includes(k)) n.deleteAttribute(k);
  if (!n.attributes.uv)
    n.setAttribute('uv', new T.BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
  return n;
};
export const join = (...gs) => T.mergeGeometries(gs.flat().filter(Boolean).map(flat), false);

/**
 * How many steps a rounding needs. Most are only a few pixels wide on the screen, and the light looks round
 * anyway. With four steps everywhere, the robot had 1.4 million corners, and a phone needed ten seconds.
 */
const steps = (r) => (r <= 0.026 ? 1 : r <= 0.07 ? 2 : r <= 0.16 ? 3 : 4);
const box = (w, h, d, r = 0.06, at) => {
  const edge = Math.min(r, w / 2.01, h / 2.01, d / 2.01);
  return place(new T.RoundedBoxGeometry(w, h, d, steps(edge), edge), at);
};
// A turned solid with softened edges; axis along Y.
const cyl = (r, h, at, { b = 0.05, r2 = r, seg = 48 } = {}) => {
  const pts = [];
  const y0 = -h / 2;
  const y1 = h / 2;
  const k = steps(b) + 1;
  pts.push(new T.Vector2(0, y0));
  for (let i = 0; i <= k; i++) {
    const a = (i / k) * (Math.PI / 2);
    pts.push(new T.Vector2(r - b + Math.sin(a) * b, y0 + b - Math.cos(a) * b));
  }
  for (let i = 0; i <= k; i++) {
    const a = (i / k) * (Math.PI / 2);
    pts.push(new T.Vector2(r2 - b + Math.cos(a) * b, y1 - b + Math.sin(a) * b));
  }
  pts.push(new T.Vector2(0, y1));
  const g = new T.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return place(g, at);
};
const ring = (r, t, at, seg = 56) => place(new T.TorusGeometry(r, t, t <= 0.06 ? 9 : 14, seg), at);
const ball = (r, at) =>
  place(r <= 0.12 ? new T.SphereGeometry(r, 20, 12) : new T.SphereGeometry(r, 32, 20), at);
const tube = (pts, r, at, closed = false) =>
  place(
    new T.TubeGeometry(
      new T.CatmullRomCurve3(
        pts.map((q) => V(...q)),
        closed,
        'catmullrom',
        0.5,
      ),
      Math.max(24, pts.length * 12),
      r,
      12,
      closed,
    ),
    at,
  );
// A flat plate from an outline, thickness along Z, with holes.
const plate = (pts, d, { holes = [], b = 0.035, at } = {}) => {
  const s = outline(pts);
  s.holes = holes.map((h) => outline(h, T.Path));
  const g = new T.ExtrudeGeometry(s, {
    depth: d - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: -b,
    bevelSegments: steps(b),
    // A whole circle is one curve, a rounded corner only a quarter of one.
    curveSegments: [pts, ...holes].some((x) => x.c) ? 24 : 10,
  });
  g.translate(0, 0, -(d - 2 * b) / 2);
  return place(g, at);
};
const outline = (spec, C = T.Shape) => {
  const s = new C();
  if (spec.c) {
    s.absarc(spec.c[0], spec.c[1], spec.r, 0, Math.PI * 2, false);
    return s;
  }
  const { x = 0, y = 0, w, h, r = 0.1 } = spec;
  const [a, b, c, d] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
  const k = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3);
  s.moveTo(a + k, b);
  s.lineTo(c - k, b);
  s.absarc(c - k, b + k, k, -Math.PI / 2, 0, false);
  s.lineTo(c, d - k);
  s.absarc(c - k, d - k, k, 0, Math.PI / 2, false);
  s.lineTo(a + k, d);
  s.absarc(a + k, d - k, k, Math.PI / 2, Math.PI, false);
  s.lineTo(a, b + k);
  s.absarc(a + k, b + k, k, Math.PI, Math.PI * 1.5, false);
  return s;
};
const H = Math.PI / 2;
const around = (n, fn) => Array.from({ length: n }, (_, i) => fn((i / n) * Math.PI * 2, i));

const wheel = () =>
  join(
    cyl(0.72, 0.36, {}, { b: 0.09 }),
    ring(0.5, 0.05, { p: [0, 0.18, 0], r: [H, 0, 0] }),
    cyl(0.2, 0.46, {}, { b: 0.05 }),
    around(5, (a) =>
      cyl(0.085, 0.06, { p: [Math.cos(a) * 0.34, 0.185, Math.sin(a) * 0.34] }, { b: 0.02, seg: 20 }),
    ),
    around(22, (a) =>
      box(0.07, 0.3, 0.1, 0.02, { p: [Math.cos(a) * 0.715, 0, Math.sin(a) * 0.715], r: [0, -a, 0] }),
    ),
  );
const motor = () =>
  join(
    cyl(0.36, 0.62, {}, { b: 0.04 }),
    cyl(0.4, 0.14, { p: [0, -0.32, 0] }, { b: 0.03 }),
    cyl(0.09, 0.34, { p: [0, 0.42, 0] }, { b: 0.03, seg: 20 }),
    around(4, (a) =>
      box(0.07, 0.5, 0.05, 0.02, { p: [Math.cos(a) * 0.355, 0.02, Math.sin(a) * 0.355], r: [0, -a, 0] }),
    ),
    box(0.26, 0.12, 0.16, 0.03, { p: [0.3, -0.3, 0.24] }),
  );
const sidePanel = () =>
  join(
    plate({ w: 1.74, h: 1.26, r: 0.3 }, 0.14, { holes: [{ w: 0.92, h: 0.5, y: 0.08, r: 0.24 }] }),
    box(0.56, 0.08, 0.1, 0.03, { p: [0, -0.42, 0.06] }),
    around(4, (a) =>
      cyl(
        0.05,
        0.05,
        {
          p: [Math.sign(Math.cos(a + 0.8)) * 0.68, Math.sign(Math.sin(a + 0.8)) * 0.44, 0.075],
          r: [H, 0, 0],
        },
        { b: 0.015, seg: 16 },
      ),
    ),
  );
const antenna = () =>
  join(
    cyl(0.13, 0.2, {}, { b: 0.04, seg: 28 }),
    cyl(0.045, 0.92, { p: [0, 0.5, 0] }, { b: 0.02, r2: 0.03, seg: 18 }),
    ball(0.11, { p: [0, 1.0, 0] }),
  );
const eye = () =>
  join(
    cyl(0.25, 0.24, {}, { b: 0.05 }),
    ring(0.2, 0.035, { p: [0, 0.12, 0], r: [H, 0, 0] }),
    ball(0.155, { p: [0, 0.07, 0], s: [1, 0.55, 1] }),
  );

// id: { make, at: where it sits on the robot, lay: rotation on the runner, z: draw size }
const HX = 1.32;
export const PARTS = {
  a1: { make: wheel, at: { p: [HX + 0.14, 0.72, -0.1], r: [0, 0, -H] }, lay: [H, 0, 0] },
  a2: { make: wheel, at: { p: [-HX - 0.14, 0.72, -0.1], r: [0, 0, H] }, lay: [H, 0, 0] },
  a3: {
    make: () =>
      join(
        ball(0.21, { p: [0, -0.16, 0] }),
        cyl(0.26, 0.16, { p: [0, 0.1, 0] }, { b: 0.05 }),
        plate({ w: 0.86, h: 0.5, r: 0.16 }, 0.1, { at: { p: [0, 0.2, 0], r: [H, 0, 0] } }),
        [-0.3, 0.3].map((x) => cyl(0.05, 0.06, { p: [x, 0.27, 0] }, { b: 0.015, seg: 16 })),
      ),
    at: { p: [0, 0.38, 1.0] },
    lay: [0.95, 0.35, 0],
  },
  a4: { make: motor, at: { p: [0.72, 0.72, -0.1], r: [0, 0, -H] }, lay: [0.25, 0.2, 0.2] },
  a5: { make: motor, at: { p: [-0.72, 0.72, -0.1], r: [0, 0, H] }, lay: [0.25, -0.2, -0.2] },
  a6: {
    make: () =>
      join(
        plate({ w: 2.3, h: 2.9, r: 0.72 }, 0.26, {
          b: 0.07,
          at: { r: [H, 0, 0] },
          holes: [{ w: 0.5, h: 0.26, y: 1.02, r: 0.12 }],
        }),
        [-1, 1].map((s) => box(0.16, 0.18, 1.5, 0.05, { p: [s * 0.86, 0.16, -0.1] })),
        around(6, (a) =>
          cyl(
            0.08,
            0.1,
            { p: [Math.cos(a + 0.52) * 0.66, 0.15, Math.sin(a + 0.52) * 0.94] },
            { b: 0.02, seg: 20 },
          ),
        ),
      ),
    at: { p: [0, 1.02, 0] },
    lay: [H, 0, 0],
  },
  b1: {
    make: () =>
      join(
        tube(
          [
            [-1.16, 0, -0.42],
            [-1.08, 0, 0.12],
            [-0.72, 0, 0.42],
            [0, 0, 0.52],
            [0.72, 0, 0.42],
            [1.08, 0, 0.12],
            [1.16, 0, -0.42],
          ],
          0.155,
        ),
        [-0.62, 0.62].map((x) => box(0.16, 0.12, 0.4, 0.04, { p: [x, 0, 0.22] })),
      ),
    at: { p: [0, 1.0, 1.15] },
    lay: [H, 0, 0],
  },
  b2: { make: sidePanel, at: { p: [1.02, 1.86, -0.12], r: [0, H, 0] }, lay: [0, 0, 0] },
  b3: { make: sidePanel, at: { p: [-1.02, 1.86, -0.12], r: [0, -H, 0] }, lay: [0, 0, 0] },
  b4: {
    make: () =>
      join(
        plate({ w: 1.86, h: 1.26, r: 0.3 }, 0.14),
        Array.from({ length: 5 }, (_, i) => box(1.0, 0.07, 0.08, 0.03, { p: [0, 0.3 - i * 0.15, 0.08] })),
      ),
    at: { p: [0, 1.86, -1.04], r: [0, Math.PI, 0] },
    lay: [0, 0, 0],
  },
  b5: {
    make: () =>
      join(
        plate({ w: 2.24, h: 2.36, r: 0.56 }, 0.2, { b: 0.07, at: { r: [H, 0, 0] } }),
        box(1.0, 0.07, 0.1, 0.03, { p: [0, 0.12, -0.92] }),
      ),
    at: { p: [0, 2.58, -0.06] },
    lay: [H, 0, 0],
  },
  c1: {
    make: () =>
      join(
        box(1.3, 0.56, 0.72, 0.1),
        [-0.36, 0.36].map((x) => cyl(0.09, 0.14, { p: [x, 0.32, 0.16] }, { b: 0.03, seg: 20 })),
        box(1.34, 0.1, 0.24, 0.03, { p: [0, -0.02, 0] }),
      ),
    at: { p: [0, 1.46, -0.52] },
    lay: [0.75, 0.25, 0],
  },
  c2: {
    make: () =>
      join(
        plate({ w: 1.42, h: 1.0, r: 0.08 }, 0.08, { b: 0.02 }),
        box(0.42, 0.42, 0.12, 0.03, { p: [-0.18, 0.1, 0.08] }),
        Array.from({ length: 4 }, (_, i) =>
          box(0.05, 0.34, 0.1, 0.015, { p: [0.24 + i * 0.09, 0.14, 0.08] }),
        ),
        box(0.9, 0.09, 0.1, 0.02, { p: [-0.08, -0.4, 0.08] }),
        [
          [0.5, -0.32],
          [0.34, -0.32],
          [-0.58, 0.34],
        ].map(([x, y]) => cyl(0.055, 0.13, { p: [x, y, 0.09], r: [H, 0, 0] }, { b: 0.015, seg: 16 })),
      ),
    at: { p: [0, 1.95, -0.3], r: [-H, 0, 0] },
    lay: [0, 0, 0],
  },
  c3: {
    make: () =>
      join(
        ring(0.37, 0.06, {}),
        cyl(0.12, 0.13, { r: [H, 0, 0] }, { b: 0.03, seg: 24 }),
        around(7, (a) =>
          box(0.25, 0.13, 0.03, 0.012, { p: [Math.cos(a) * 0.23, Math.sin(a) * 0.23, 0], r: [0.55, 0, a] }),
        ),
        around(4, (a) =>
          box(0.13, 0.13, 0.1, 0.03, { p: [Math.cos(a + 0.785) * 0.47, Math.sin(a + 0.785) * 0.47, 0] }),
        ),
      ),
    at: { p: [0, 1.96, 1.0] },
    lay: [0, 0, 0],
  },
  c4: {
    make: () =>
      join(
        plate({ w: 0.86, h: 0.62, r: 0.07 }, 0.08, { b: 0.02 }),
        Array.from({ length: 6 }, (_, i) => box(0.05, 0.4, 0.2, 0.015, { p: [-0.28 + i * 0.09, 0.02, 0.1] })),
        box(0.13, 0.5, 0.14, 0.03, { p: [0.33, 0, 0.08] }),
      ),
    at: { p: [0.42, 1.42, 0.34], r: [-H, 0, 0] },
    lay: [0, 0, 0],
  },
  c5: {
    make: () =>
      join(
        box(0.96, 0.32, 0.36, 0.06),
        Array.from({ length: 4 }, (_, i) =>
          box(0.15, 0.13, 0.08, 0.02, { p: [-0.33 + i * 0.22, 0.02, 0.18] }),
        ),
      ),
    at: { p: [-0.42, 1.4, 0.38] },
    lay: [0.35, 0.15, 0],
  },
  c6: {
    make: () =>
      join(
        tube(
          [
            [-0.8, 0, 0],
            [-0.35, 0.35, 0.02],
            [0.1, -0.24, 0.08],
            [0.52, 0.24, 0.02],
            [0.84, 0, 0],
          ],
          0.055,
        ),
        tube(
          [
            [-0.8, -0.13, 0],
            [-0.3, 0.2, 0.1],
            [0.12, -0.38, 0.0],
            [0.5, 0.1, 0.08],
            [0.84, -0.13, 0],
          ],
          0.055,
        ),
        [-0.86, 0.9].map((x) => box(0.22, 0.34, 0.16, 0.04, { p: [x, -0.06, 0] })),
      ),
    at: { p: [0, 1.72, 0.52], r: [0.3, 0, 0], s: 0.82 },
    lay: [0, 0, 0],
  },
  c7: {
    make: () =>
      join(
        plate({ w: 1.94, h: 1.3, r: 0.34 }, 0.2, { b: 0.06, holes: [{ c: [0, 0.1], r: 0.36 }] }),
        [-0.68, 0.68].map((x) => box(0.24, 0.1, 0.1, 0.03, { p: [x, -0.42, 0.08] })),
        Array.from({ length: 3 }, (_, i) => box(0.05, 0.2, 0.08, 0.02, { p: [-0.1 + i * 0.1, -0.44, 0.08] })),
      ),
    at: { p: [0, 1.86, 0.98] },
    lay: [0, 0, 0],
  },
  d1: {
    make: () =>
      join(
        cyl(0.44, 0.16, {}, { b: 0.05 }),
        cyl(0.28, 0.3, { p: [0, 0.18, 0] }, { b: 0.05, r2: 0.22 }),
        around(5, (a) =>
          cyl(0.05, 0.05, { p: [Math.cos(a) * 0.35, 0.09, Math.sin(a) * 0.35] }, { b: 0.015, seg: 16 }),
        ),
      ),
    at: { p: [0, 2.74, -0.5] },
    lay: [0.95, 0, 0],
  },
  d2: {
    make: () =>
      join(
        cyl(0.16, 1.16, {}, { b: 0.04, seg: 32 }),
        [-0.42, 0.42].map((y) => cyl(0.2, 0.12, { p: [0, y, 0] }, { b: 0.03, seg: 32 })),
      ),
    at: { p: [0, 3.48, -0.5] },
    lay: [0, 0, 0],
  },
  d3: {
    make: () =>
      join(
        ball(0.25),
        cyl(0.3, 0.14, { p: [0, -0.2, 0] }, { b: 0.04, seg: 36 }),
        cyl(0.26, 0.12, { p: [0, 0.22, 0] }, { b: 0.04, seg: 36 }),
      ),
    at: { p: [0, 4.14, -0.5] },
    lay: [0.7, 0, 0],
  },
  d4: {
    make: () =>
      join(
        box(2.04, 1.22, 1.06, 0.34),
        box(0.8, 0.1, 0.5, 0.04, { p: [0, 0.62, -0.08] }),
        [-1.02, 1.02].map((x) => cyl(0.26, 0.12, { p: [x, 0, 0], r: [0, 0, H] }, { b: 0.03, seg: 36 })),
      ),
    at: { p: [0, 4.94, -0.42] },
    lay: [0.18, -0.22, 0],
  },
  d5: {
    make: () =>
      join(
        plate({ w: 1.74, h: 0.94, r: 0.36 }, 0.12, {
          b: 0.04,
          holes: [
            { c: [-0.4, 0.06], r: 0.27 },
            { c: [0.4, 0.06], r: 0.27 },
          ],
        }),
        box(0.36, 0.06, 0.06, 0.025, { p: [0, -0.3, 0.05] }),
      ),
    at: { p: [0, 4.96, 0.15] },
    lay: [0, 0, 0],
  },
  e1: { make: antenna, at: { p: [0.72, 5.58, -0.52], r: [0, 0, -0.16] }, lay: [0, 0, 0] },
  e2: { make: antenna, at: { p: [-0.72, 5.58, -0.52], r: [0, 0, 0.16] }, lay: [0, 0, 0] },
  e3: {
    make: () =>
      join(
        box(0.74, 0.5, 0.26, 0.06),
        around(3, (a, i) => box(0.1, 0.06, 0.06, 0.02, { p: [-0.2 + i * 0.2, 0.1, 0.14] })),
        cyl(0.06, 0.22, { p: [0.26, 0.32, 0] }, { b: 0.02, seg: 18 }),
        box(0.5, 0.08, 0.05, 0.02, { p: [0, -0.1, 0.13] }),
      ),
    at: { p: [0, 4.94, -1.06], r: [0, Math.PI, 0] },
    lay: [0.2, 0.2, 0],
  },
  e4: {
    make: () =>
      join(
        ring(0.4, 0.085, { r: [H, 0, 0] }),
        around(8, (a) =>
          cyl(0.05, 0.08, { p: [Math.cos(a) * 0.4, 0.07, Math.sin(a) * 0.4] }, { b: 0.015, seg: 16 }),
        ),
      ),
    at: { p: [0, 2.96, -0.5] },
    lay: [0.95, 0, 0],
  },
  e5: {
    make: () =>
      join(
        cyl(0.3, 0.16, {}, { b: 0.05, seg: 40 }),
        ring(0.2, 0.025, { p: [0, 0.085, 0], r: [H, 0, 0] }),
        ring(0.11, 0.025, { p: [0, 0.085, 0], r: [H, 0, 0] }),
        cyl(0.045, 0.06, { p: [0, 0.08, 0] }, { b: 0.015, seg: 16 }),
      ),
    at: { p: [1.13, 4.94, -0.42], r: [0, 0, -H] },
    lay: [1.1, 0, 0],
  },
  e6: {
    make: () =>
      join(
        cyl(0.32, 0.16, {}, { b: 0.04, seg: 40 }),
        cyl(0.15, 0.2, { p: [0, 0.14, 0] }, { b: 0.03, seg: 28 }),
        cyl(0.27, 0.18, { p: [0, 0.29, 0] }, { b: 0.08, seg: 40 }),
      ),
    at: { p: [0.62, 2.76, -0.86] },
    lay: [0.8, 0, 0.1],
  },
  f1: {
    make: () =>
      join(
        cyl(0.5, 0.2, {}, { b: 0.05 }),
        cyl(0.36, 0.12, { p: [0, 0.14, 0] }, { b: 0.03 }),
        box(0.3, 0.12, 0.2, 0.04, { p: [0, -0.02, -0.5] }),
      ),
    at: { p: [0, 2.78, 0.56] },
    lay: [0.95, 0, 0],
  },
  f2: {
    make: () =>
      join(
        cyl(0.42, 0.34, {}, { b: 0.07 }),
        ring(0.42, 0.03, { p: [0, 0.02, 0], r: [H, 0, 0] }),
        cyl(0.2, 0.05, { p: [0, 0.18, 0] }, { b: 0.02 }),
      ),
    at: { p: [0, 3.14, 0.56] },
    lay: [0.95, 0, 0],
  },
  f3: { make: eye, at: { p: [0.4, 5.02, 0.2], r: [H, 0, 0] }, lay: [1.15, 0, 0] },
  f4: { make: eye, at: { p: [-0.4, 5.02, 0.2], r: [H, 0, 0] }, lay: [1.15, 0, 0] },
  f5: {
    make: () =>
      join(
        box(1.1, 0.2, 0.14, 0.05),
        [-0.36, -0.12, 0.12, 0.36].map((x) =>
          cyl(0.08, 0.1, { p: [x, 0, 0.09], r: [H, 0, 0] }, { b: 0.02, seg: 24 }),
        ),
      ),
    at: { p: [0, 1.3, 1.16] },
    lay: [0, 0, 0],
  },
  f6: {
    make: () =>
      join(
        box(1.0, 0.24, 0.22, 0.1),
        [-0.32, 0.06, 0.32].map((x, i) =>
          cyl(i === 1 ? 0.05 : 0.08, 0.08, { p: [x, 0, 0.11], r: [H, 0, 0] }, { b: 0.02, seg: 24 }),
        ),
      ),
    at: { p: [0, 4.44, 0.14] },
    lay: [0, 0, 0],
  },
  g1: {
    make: () =>
      join(
        cyl(0.32, 0.26, {}, { b: 0.06 }),
        box(0.34, 0.5, 0.42, 0.1, { p: [0, 0.32, 0] }),
        cyl(0.24, 0.5, { p: [0, 0.52, 0], r: [0, 0, H] }, { b: 0.05, seg: 36 }),
        box(0.24, 1.0, 0.3, 0.1, { p: [0, 1.0, 0] }),
        cyl(0.22, 0.44, { p: [0, 1.48, 0], r: [0, 0, H] }, { b: 0.05, seg: 36 }),
      ),
    at: { p: [-1.42, 2.3, 0.1], r: [0.62, 0, 0] },
    lay: [0, 0.5, 0],
  },
  g2: {
    make: () =>
      join(
        cyl(0.2, 0.36, { r: [0, 0, H] }, { b: 0.04, seg: 36 }),
        box(0.22, 1.12, 0.26, 0.1, { p: [0, 0.6, 0] }),
        cyl(0.16, 0.2, { p: [0, 1.2, 0] }, { b: 0.04, seg: 28 }),
      ),
    at: { p: [-1.42, 3.52, 0.96], r: [1.9, 0, 0] },
    lay: [0, 0.4, 0],
  },
  g3: {
    make: () =>
      join(
        box(0.5, 0.2, 0.26, 0.06),
        cyl(0.1, 0.12, { p: [0, -0.14, 0] }, { b: 0.03, seg: 24 }),
        [-1, 1].map((s) =>
          join(
            box(0.1, 0.4, 0.2, 0.04, { p: [s * 0.21, 0.24, 0], r: [0, 0, s * -0.2] }),
            box(0.09, 0.26, 0.18, 0.035, { p: [s * 0.2, 0.5, 0], r: [0, 0, s * 0.3] }),
          ),
        ),
      ),
    at: { p: [-1.42, 3.08, 2.22], r: [1.9, 0, 0] },
    lay: [0, 0, 0],
  },
  h1: {
    make: () =>
      join(
        [-0.34, 0.34].map((x) =>
          join(
            cyl(0.18, 0.2, { p: [x, 0, 0], r: [H, 0, 0] }, { b: 0.05, seg: 32 }),
            ring(0.13, 0.025, { p: [x, 0, 0.1] }),
          ),
        ),
        box(0.5, 0.08, 0.1, 0.03),
      ),
    at: { p: [0, 1.0, 1.72], s: [1.5, 1, 1] },
    lay: [0, 0, 0],
  },
  h2: {
    make: () =>
      join(
        plate({ w: 1.5, h: 0.72, r: 0.14 }, 0.08, { b: 0.025, at: { r: [H, 0, 0] } }),
        [
          [0, 0.16, 0.34, 1.5, 0.3, 0.07],
          [0, 0.16, -0.34, 1.5, 0.3, 0.07],
          [0.72, 0.16, 0, 0.07, 0.3, 0.72],
          [-0.72, 0.16, 0, 0.07, 0.3, 0.72],
        ].map(([x, y, z, w, h, d]) => box(w, h, d, 0.03, { p: [x, y, z] })),
      ),
    at: { p: [0, 1.36, -1.5] },
    lay: [0.95, 0, 0],
  },
  h3: {
    make: () =>
      join(
        plate({ w: 0.94, h: 0.46, r: 0.1 }, 0.09, { b: 0.025 }),
        box(0.07, 0.24, 0.05, 0.02, { p: [-0.22, 0, 0.05] }),
        box(0.2, 0.06, 0.05, 0.02, { p: [0.06, 0.09, 0.05] }),
        box(0.2, 0.06, 0.05, 0.02, { p: [0.06, -0.09, 0.05] }),
        box(0.2, 0.06, 0.05, 0.02, { p: [0.06, 0, 0.05] }),
        [-0.38, 0.38].map((x) =>
          cyl(0.035, 0.04, { p: [x, 0.13, 0.05], r: [H, 0, 0] }, { b: 0.01, seg: 14 }),
        ),
      ),
    at: { p: [1.13, 2.24, -0.12], r: [0, H, 0], s: 0.8 },
    lay: [0, 0, 0],
  },
  h4: {
    make: () => {
      const s = new T.Shape();
      s.moveTo(0, 0.95);
      s.quadraticCurveTo(0.45, 1.0, 0.98, 0.72);
      s.quadraticCurveTo(0.5, 0.58, 0, 0.45);
      const f = new T.ExtrudeGeometry(s, {
        depth: 0.05,
        bevelEnabled: true,
        bevelSize: 0.02,
        bevelThickness: 0.02,
        bevelSegments: 3,
      });
      f.translate(0, 0, -0.025);
      return join(
        cyl(0.035, 1.5, { p: [0, 0.25, 0] }, { b: 0.015, seg: 16 }),
        f,
        ball(0.07, { p: [0, 1.02, 0] }),
      );
    },
    at: { p: [-0.72, 3.2, -0.92], r: [0, -0.3, 0] },
    lay: [0, 0, 0],
  },
};

// Track 1: the workbench. Everything else stands on it.
const BASE = -0.19; // middle of the base plates; their top is at 0
const basePlate = (s) =>
  join(
    plate({ w: 3.18, h: 4.7, r: 0.42 }, 0.36, { b: 0.07, at: { r: [H, 0, 0] } }),
    [-1, 1].map((k) => cyl(0.1, 0.12, { p: [s * 1.28, 0.2, k * 2.02] }, { b: 0.03, seg: 24 })),
    [-0.9, 0, 0.9].map((z) => box(0.16, 0.05, 0.5, 0.02, { p: [-s * 1.44, 0.185, z] })),
  );
const pot = (r, y, lid = r * 1.04) =>
  join(
    cyl(r, y, {}, { b: 0.05, seg: 40 }),
    cyl(lid, 0.13, { p: [0, y / 2 + 0.05, 0] }, { b: 0.03, seg: 40 }),
    around(18, (a) =>
      box(0.035, 0.09, 0.05, 0.012, {
        p: [Math.cos(a) * lid, y / 2 + 0.05, Math.sin(a) * lid],
        r: [0, -a, 0],
      }),
    ),
  );
Object.assign(PARTS, {
  l1: { make: () => basePlate(-1), at: { p: [-1.6, BASE, 0] }, lay: [1.05, 0.2, 0] },
  l2: { make: () => basePlate(1), at: { p: [1.6, BASE, 0] }, lay: [1.05, -0.2, 0] },
  l3: {
    make: () =>
      join(
        cyl(0.09, 5.5, { r: [0, 0, H] }, { b: 0.03, seg: 24 }),
        [-2.6, 0, 2.6].map((x) =>
          join(
            cyl(0.1, 0.95, { p: [x, -0.47, 0] }, { b: 0.03, seg: 24 }),
            cyl(0.22, 0.1, { p: [x, -0.92, 0] }, { b: 0.03, seg: 28 }),
          ),
        ),
        [-1.7, -0.85, 0.85, 1.7].map((x) =>
          join(
            cyl(0.05, 0.3, { p: [x, 0, 0.18], r: [H, 0, 0] }, { b: 0.015, seg: 16 }),
            ball(0.075, { p: [x, 0, 0.34] }),
          ),
        ),
      ),
    at: { p: [0, 0.98, -2.08] },
    lay: [0.25, 0.3, 0],
  },
  l4: {
    make: () =>
      join(
        [-1, 1].map((s) =>
          join(
            tube(
              [
                [s * 0.05, 0.1, 0],
                [s * 0.3, -0.35, 0],
                [s * 0.34, -0.8, 0],
                [s * 0.2, -1.2, 0],
              ],
              0.1,
            ),
            box(0.2, 0.42, 0.16, 0.06, { p: [s * 0.1, 0.36, 0], r: [0, 0, s * -0.12] }),
          ),
        ),
        cyl(0.16, 0.26, { p: [0, 0.1, 0], r: [H, 0, 0] }, { b: 0.04, seg: 28 }),
      ),
    at: { p: [-2.25, 0.12, 1.4], r: [-H, 0, 0.5] },
    lay: [0, 0, 0],
  },
  l5: {
    make: () =>
      join(
        [-1, 1].map((s) =>
          tube(
            [
              [0, -0.78, 0],
              [s * 0.13, -0.3, 0],
              [s * 0.15, 0.2, 0],
              [s * 0.02, 0.86, 0],
            ],
            0.055,
          ),
        ),
        box(0.2, 0.22, 0.13, 0.05, { p: [0, -0.74, 0] }),
      ),
    at: { p: [2.7, 0.1, -0.6], r: [-H, 0, -0.35] },
    lay: [0, 0, 0.12],
  },
  l6: {
    make: () =>
      join(
        cyl(0.36, 0.14, { p: [0, 0.06, 0] }, { b: 0.04, seg: 40 }),
        tube(
          [
            [0, 0.1, 0],
            [0.12, 1.2, 0],
            [-0.05, 2.3, 0.05],
            [-0.62, 2.95, 0.35],
          ],
          0.065,
        ),
        ball(0.12, { p: [0.05, 1.35, 0] }),
        cyl(0.2, 0.5, { p: [-0.72, 2.9, 0.42], r: [-0.55, 0, 0.62] }, { b: 0.05, r2: 0.12, seg: 40 }),
        cyl(0.4, 0.2, { p: [-0.86, 2.68, 0.56], r: [-0.55, 0, 0.62] }, { b: 0.05, r2: 0.22, seg: 44 }),
      ),
    at: { p: [2.62, 0, -1.6] },
    lay: [0, 0.5, 0],
  },
  l7: {
    make: () =>
      join(
        box(1.0, 0.46, 0.56, 0.08),
        box(1.06, 0.12, 0.62, 0.05, { p: [0, 0.2, 0] }),
        tube(
          [
            [-0.26, 0.26, 0],
            [-0.22, 0.46, 0],
            [0.22, 0.46, 0],
            [0.26, 0.26, 0],
          ],
          0.05,
        ),
        [-0.3, 0.3].map((x) => box(0.14, 0.2, 0.06, 0.02, { p: [x, 0.12, 0.31] })),
      ),
    at: { p: [-2.6, 0.24, -0.5], r: [0, 1.25, 0] },
    lay: [0.3, 0.45, 0],
  },
  l8: {
    make: () =>
      join(
        cyl(1.92, 0.1, {}, { b: 0.04, seg: 72 }),
        ring(1.92, 0.05, { r: [H, 0, 0] }, 90),
        around(12, (a) =>
          box(0.26, 0.05, 0.07, 0.02, { p: [Math.cos(a) * 1.68, 0.05, Math.sin(a) * 1.68], r: [0, -a, 0] }),
        ),
      ),
    at: { p: [0, 0.02, 0.1], s: [1, 0.6, 1] },
    lay: [1.0, 0, 0],
  },

  // Track 2: the paint set, at the right front corner of the bench.
  p1: { make: () => pot(0.27, 0.42), at: { p: [2.05, 0.21, 1.85] }, lay: [0.4, 0, 0] },
  p2: { make: () => pot(0.27, 0.42), at: { p: [2.7, 0.21, 1.62] }, lay: [0.4, 0, 0] },
  p3: {
    make: () =>
      join(
        cyl(0.26, 0.62, {}, { b: 0.08, r2: 0.22, seg: 40 }),
        cyl(0.1, 0.2, { p: [0, 0.4, 0] }, { b: 0.03, seg: 28 }),
        cyl(0.13, 0.13, { p: [0, 0.52, 0] }, { b: 0.03, seg: 28 }),
      ),
    at: { p: [2.76, 0.31, 0.95] },
    lay: [0.25, 0, 0],
  },
  p4: {
    make: () => {
      const g = new T.LatheGeometry(
        [
          [0, -0.2],
          [0.2, -0.2],
          [0.27, 0.2],
          [0.23, 0.2],
          [0.17, -0.12],
          [0, -0.12],
        ].map((q) => new T.Vector2(...q)),
        40,
      );
      g.computeVertexNormals();
      return join(g, ring(0.25, 0.03, { p: [0, 0.2, 0], r: [H, 0, 0] }));
    },
    at: { p: [2.12, 0.2, 1.22] },
    lay: [0.75, 0, 0],
  },
  p5: {
    make: () =>
      join(
        plate({ w: 1.15, h: 0.82, r: 0.36 }, 0.09, { b: 0.03, holes: [{ c: [0.36, -0.16], r: 0.09 }] }),
        [
          [-0.34, 0.14],
          [-0.08, 0.22],
          [0.2, 0.2],
          [-0.3, -0.16],
        ].map(([x, y]) => ring(0.1, 0.03, { p: [x, y, 0.05] }, 28)),
      ),
    at: { p: [1.05, 0.06, 2.0], r: [-H, 0, 0.15] },
    lay: [0.1, 0, 0],
  },
  p6: {
    make: () =>
      join(
        cyl(0.05, 0.9, { p: [0, -0.2, 0] }, { b: 0.02, r2: 0.035, seg: 20 }),
        cyl(0.06, 0.18, { p: [0, 0.32, 0] }, { b: 0.015, seg: 20 }),
        cyl(0.065, 0.24, { p: [0, 0.5, 0] }, { b: 0.02, r2: 0.022, seg: 20 }),
      ),
    at: { p: [2.12, 0.62, 1.2], r: [-0.28, 0, -0.35] },
    lay: [0, 0, -0.35],
  },
  p7: {
    make: () =>
      join(
        cyl(0.29, 1.0, {}, { b: 0.05, seg: 44 }),
        cyl(0.27, 0.16, { p: [0, 0.55, 0] }, { b: 0.07, r2: 0.16, seg: 44 }),
        cyl(0.09, 0.16, { p: [0, 0.7, 0] }, { b: 0.03, seg: 28 }),
        box(0.07, 0.06, 0.12, 0.02, { p: [0, 0.73, 0.08] }),
      ),
    at: { p: [2.74, 0.5, 0.25] },
    lay: [0.12, 0, 0],
  },

  // Track 6: racing parts.
  ...Object.fromEntries(
    [
      ['x1', 1],
      ['x2', -1],
    ].map(([id, s]) => [
      id,
      {
        make: () => {
          const o = new T.Shape();
          o.absarc(0, 0, 0.94, 0.12, Math.PI - 0.12, false);
          o.absarc(0, 0, 0.82, Math.PI - 0.12, 0.12, true);
          const g = new T.ExtrudeGeometry(o, {
            depth: 0.36,
            bevelEnabled: true,
            bevelSize: 0.03,
            bevelThickness: 0.03,
            bevelSegments: 3,
            curveSegments: 40,
          });
          g.translate(0, 0, -0.18);
          return join(
            g,
            [-0.5, 0, 0.5].map((a) =>
              box(0.05, 0.07, 0.34, 0.02, { p: [Math.sin(a) * 0.96, Math.cos(a) * 0.96, 0], r: [0, 0, -a] }),
            ),
          );
        },
        at: { p: [s * 1.5, 0.74, -0.1], r: [0, H, 0] },
        lay: [0.3, 0.45, 0],
      },
    ]),
  ),
  x3: {
    make: () =>
      join(
        box(2.5, 0.09, 0.6, 0.04, { p: [0, 0.36, 0], r: [-0.16, 0, 0] }),
        [-1, 1].map((s) =>
          join(
            plate({ w: 0.74, h: 0.44, r: 0.1 }, 0.07, {
              b: 0.02,
              at: { p: [s * 1.26, 0.36, 0], r: [0, H, 0] },
            }),
            box(0.09, 0.62, 0.22, 0.03, { p: [s * 0.62, 0, 0.12], r: [0.34, 0, 0] }),
          ),
        ),
      ),
    at: { p: [0, 2.98, -1.5] },
    lay: [0.35, 0.3, 0],
  },
  ...Object.fromEntries(
    [
      ['x4', 1],
      ['x5', -1],
    ].map(([id, s]) => [
      id,
      {
        make: () =>
          join(
            cyl(0.13, 0.9, { r: [H, 0, 0] }, { b: 0.03, seg: 32 }),
            cyl(0.18, 0.34, { p: [0, 0, -0.44], r: [H, 0, 0] }, { b: 0.04, seg: 36 }),
            ring(0.13, 0.035, { p: [0, 0, -0.61] }, 36),
            ring(0.135, 0.03, { p: [0, 0, 0.1] }, 32),
          ),
        at: { p: [s * 0.62, 0.98, -1.52], r: [0.1, 0, 0] },
        lay: [0.3, 0.85, 0],
      },
    ]),
  ),
  x6: {
    make: () =>
      join(
        ring(0.36, 0.07, {}),
        cyl(0.12, 0.26, { r: [H, 0, 0] }, { b: 0.05, r2: 0.06, seg: 28 }),
        around(11, (a) =>
          box(0.24, 0.09, 0.03, 0.012, { p: [Math.cos(a) * 0.23, Math.sin(a) * 0.23, 0], r: [0.7, 0, a] }),
        ),
        ring(0.36, 0.03, { p: [0, 0, 0.12] }),
      ),
    at: { p: [0, 2.12, -1.24], r: [0, Math.PI, 0] },
    lay: [0, 0, 0],
  },
  x7: {
    make: () => {
      const o = new T.Shape();
      o.moveTo(-0.5, 0);
      o.lineTo(0.5, 0);
      o.quadraticCurveTo(0.42, 0.42, 0.34, 0.86);
      o.lineTo(0.06, 0.86);
      o.quadraticCurveTo(-0.16, 0.3, -0.5, 0);
      const g = new T.ExtrudeGeometry(o, {
        depth: 0.06,
        bevelEnabled: true,
        bevelSize: 0.025,
        bevelThickness: 0.025,
        bevelSegments: 3,
        curveSegments: 20,
      });
      g.translate(0, 0, -0.03);
      return join(g, box(1.06, 0.07, 0.2, 0.03, { p: [0, 0, 0] }));
    },
    at: { p: [0.34, 2.72, -0.86], r: [0, H, 0] },
    lay: [0, 0, 0],
  },

  // Track 11: the second arm, held up high.
  m1: {
    make: () =>
      join(
        cyl(0.32, 0.26, {}, { b: 0.06 }),
        box(0.34, 0.46, 0.42, 0.1, { p: [0, 0.3, 0] }),
        cyl(0.25, 0.52, { p: [0, 0.52, 0], r: [H, 0, 0] }, { b: 0.05, seg: 36 }),
      ),
    at: { p: [1.42, 2.3, 0.1], r: [0, 0, -0.7] },
    lay: [0.1, 0.5, 0],
  },
  m2: {
    make: () =>
      join(
        box(0.24, 1.0, 0.3, 0.1),
        [-0.4, 0.4].map((y) => box(0.28, 0.08, 0.34, 0.03, { p: [0, y, 0] })),
      ),
    at: { p: [2.06, 3.17, 0.1], r: [0, 0, -0.5] },
    lay: [0.1, 0.5, 0.1],
  },
  m3: {
    make: () =>
      join(
        cyl(0.23, 0.5, { r: [H, 0, 0] }, { b: 0.05, seg: 36 }),
        ring(0.17, 0.035, { p: [0, 0, 0.25] }, 32),
        cyl(0.08, 0.54, { r: [H, 0, 0] }, { b: 0.02, seg: 24 }),
      ),
    at: { p: [2.36, 3.76, 0.1] },
    lay: [0.3, 0.7, 0],
  },
  m4: {
    make: () => join(box(0.22, 0.94, 0.26, 0.1), box(0.26, 0.3, 0.3, 0.06, { p: [0, -0.14, 0] })),
    at: { p: [2.27, 4.36, 0.1], r: [0, 0, 0.16] },
    lay: [0.1, 0.5, 0.1],
  },
  m5: {
    make: () =>
      join(
        ball(0.2),
        cyl(0.21, 0.13, { p: [0, 0.14, 0] }, { b: 0.04, seg: 36 }),
        cyl(0.17, 0.12, { p: [0, -0.15, 0] }, { b: 0.04, seg: 36 }),
      ),
    at: { p: [2.16, 4.98, 0.1], r: [0, 0, 0.16] },
    lay: [0.45, 0, 0],
  },
  m6: {
    make: () =>
      join(
        box(0.56, 0.2, 0.28, 0.06),
        cyl(0.1, 0.12, { p: [0, -0.14, 0] }, { b: 0.03, seg: 24 }),
        [-1, 1].map((s) =>
          join(
            box(0.1, 0.44, 0.2, 0.04, { p: [s * 0.27, 0.26, 0], r: [0, 0, s * -0.3] }),
            box(0.09, 0.28, 0.18, 0.035, { p: [s * 0.27, 0.56, 0], r: [0, 0, s * 0.34] }),
          ),
        ),
      ),
    at: { p: [2.1, 5.3, 0.1], r: [0, 0, 0.1] },
    lay: [0, 0, 0],
  },
});

const cache = new Map();
export function partGeometry(id) {
  if (!cache.has(id)) {
    const g = PARTS[id].make();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    cache.set(id, g);
  }
  return cache.get(id);
}
/**
 * Makes the shapes of many parts, a few at a time. All at once they would block a slow phone for more
 * than a second, and nobody could scroll.
 */
export async function makeParts(ids = Object.keys(PARTS)) {
  let since = performance.now();
  for (const id of ids) {
    if (cache.has(id)) continue;
    partGeometry(id);
    if (performance.now() - since < 8) continue;
    await new Promise((r) => {
      setTimeout(r, 0);
    });
    since = performance.now();
  }
}
export const partMatrix = (id) => {
  const { p = [0, 0, 0], r = [0, 0, 0], s = 1 } = PARTS[id].at;
  return {
    p: V(...p),
    q: new T.Quaternion().setFromEuler(new T.Euler(...r)),
    s: typeof s === 'number' ? V(s, s, s) : V(...s),
  };
};
