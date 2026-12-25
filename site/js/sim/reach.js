// "Reach", an arm with six joints and a gripper: its geometry, forward and
// inverse kinematics, and the check whether it touches something.
import { clamp, qinv, qmul, qrot, qslerp, tfApply, tfInv, tfMul } from '../engine/util.js';

export const BASE = 0.16;
export const L1 = 0.3;
export const L2 = 0.25;
export const L3 = 0.14; // shoulder height, upper arm, lower arm, wrist to tool
export const ARM = [
  'pan_joint',
  'shoulder_joint',
  'elbow_joint',
  'forearm_joint',
  'wrist_joint',
  'hand_joint',
];
export const LIM = {
  pan_joint: [-2.9, 2.9],
  shoulder_joint: [-1.9, 1.9],
  elbow_joint: [-2.5, 2.5],
  forearm_joint: [-2.9, 2.9],
  wrist_joint: [-2, 2],
  hand_joint: [-2.9, 2.9],
  left_finger_joint: [0, 0.04],
  right_finger_joint: [0, 0.04],
};
export const VMAX = 2;
export const AMAX = 4;
export const STATES = {
  arm: {
    home: [0, -1.1, 2.2, 0, 0.9, 0],
    up: [0, 0, 0, 0, 0, 0],
    ready: [0, -0.35, 1.55, 0, 0.37, 0],
    down: [0, 0.1, 1.5, 0, 1.54, 0],
  },
  hand: { open: [0.04], closed: [0] },
};

const T = (x, y, z) => ({ t: { x, y, z }, q: { x: 0, y: 0, z: 0, w: 1 } });
const RZ = (a) => ({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) });
const RY = (a) => ({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) });
const at = (z, q) => ({ t: { x: 0, y: 0, z }, q });
// Where each link is, seen from base_link.
export function links(q) {
  const o = { base_link: T(0, 0, 0) };
  let f = tfMul(o.base_link, at(0.08, RZ(q[0])));
  o.shoulder_link = f;
  f = tfMul(f, at(0.08, RY(q[1])));
  o.upper_arm_link = f;
  f = tfMul(f, at(L1, RY(q[2])));
  o.forearm_link = f;
  f = tfMul(f, at(0.16, RZ(q[3])));
  o.wrist_roll_link = f;
  f = tfMul(f, at(0.09, RY(q[4])));
  o.wrist_link = f;
  f = tfMul(f, at(0.06, RZ(q[5])));
  o.hand_link = f;
  o.tool_link = tfMul(f, T(0, 0, 0.08));
  const g = q[6] ?? 0.04;
  o.left_finger_link = tfMul(f, T(0, 0.008 + g, 0.03));
  o.right_finger_link = tfMul(f, T(0, -0.008 - g, 0.03));
  return o;
}
export const fk = (q) => links(q).tool_link;
const col = (q) => {
  const { x, y, z, w } = q;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
    [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
    [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)],
  ];
};
const wrap = (a) => {
  let v = (a + Math.PI) % (2 * Math.PI);
  if (v < 0) v += 2 * Math.PI;
  return v - Math.PI;
};
export const inside = (q) => ARM.every((j, i) => q[i] >= LIM[j][0] - 1e-9 && q[i] <= LIM[j][1] + 1e-9);

// All joint angles that bring the tool to a pose (up to eight).
export function ik(pose) {
  const n = Math.hypot(pose.q.x, pose.q.y, pose.q.z, pose.q.w) || 1;
  const Q = { x: pose.q.x / n, y: pose.q.y / n, z: pose.q.z / n, w: pose.q.w / n };
  const back = qrot(Q, { x: 0, y: 0, z: -L3 });
  const w = { x: pose.t.x + back.x, y: pose.t.y + back.y, z: pose.t.z + back.z - BASE };
  const out = [];
  const flat = Math.hypot(w.x, w.y);
  const face = flat < 1e-7 ? 0 : Math.atan2(w.y, w.x);
  for (const [pan, r] of [
    [face, flat],
    [wrap(face + Math.PI), -flat],
  ]) {
    const c = (r * r + w.z * w.z - L1 * L1 - L2 * L2) / (2 * L1 * L2);
    if (Math.abs(c) > 1 + 1e-9) continue;
    const e0 = Math.acos(clamp(c, -1, 1));
    for (const e of e0 < 1e-7 ? [0] : [e0, -e0]) {
      const s = Math.atan2(r, w.z) - Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e));
      const m = col(qmul(qinv(qmul(RZ(pan), RY(s + e))), Q));
      const c5 = clamp(m[2][2], -1, 1);
      const b = Math.acos(c5);
      const wrists =
        b < 1e-6
          ? [[0, 0, Math.atan2(m[1][0], m[0][0])]]
          : Math.PI - b < 1e-6
            ? [[0, Math.PI, Math.atan2(-m[1][0], -m[0][0])]]
            : [
                [Math.atan2(m[1][2], m[0][2]), b, Math.atan2(m[2][1], -m[2][0])],
                [Math.atan2(-m[1][2], -m[0][2]), -b, Math.atan2(-m[2][1], m[2][0])],
              ];
      for (const [f, t, h] of wrists) {
        const q = [pan, wrap(s), e, wrap(f), t, wrap(h)];
        if (inside(q)) out.push(q);
      }
    }
  }
  return out;
}
export const apart = (a, b) => Math.max(...ARM.map((_, i) => Math.abs(a[i] - b[i])));
export const nearest = (list, seed) =>
  list
    .map((q) => [q.reduce((s, v, i) => s + (v - seed[i]) ** 2, 0), q])
    .sort((a, b) => a[0] - b[0])[0]?.[1] ?? null;

// ---- shapes ----
// A body: { id, kind: 'box' | 'cylinder' | 'sphere', d: sizes, tf }. d is
// [x, y, z] of a box, [height, radius] of a cylinder, [radius] of a sphere.
export function depth(b, p) {
  const l = tfApply((b.inv ??= tfInv(b.tf)), p);
  if (b.kind === 'sphere') return Math.hypot(l.x, l.y, l.z) - b.d[0];
  const box = b.kind === 'box';
  const q = box
    ? [Math.abs(l.x) - b.d[0] / 2, Math.abs(l.y) - b.d[1] / 2, Math.abs(l.z) - b.d[2] / 2]
    : [Math.hypot(l.x, l.y) - b.d[1], Math.abs(l.z) - b.d[0] / 2];
  return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0);
}
// Points on the surface of a body, to test it against others.
export function skin(b) {
  if (b.pts) return b.pts;
  const P = [];
  const span = (d, step = 0.02) => {
    const n = Math.max(1, Math.ceil(d / step));
    return Array.from({ length: n + 1 }, (_, i) => -d / 2 + (d * i) / n);
  };
  if (b.kind === 'box') {
    const [X, Y, Z] = b.d.map((d) => span(d));
    for (const x of X)
      for (const y of Y)
        for (const z of Z)
          if (
            Math.abs(Math.abs(x) - b.d[0] / 2) < 1e-9 ||
            Math.abs(Math.abs(y) - b.d[1] / 2) < 1e-9 ||
            Math.abs(Math.abs(z) - b.d[2] / 2) < 1e-9
          )
            P.push({ x, y, z });
  } else if (b.kind === 'cylinder') {
    for (const z of span(b.d[0]))
      for (let i = 0; i < 12; i++)
        P.push({ x: b.d[1] * Math.cos((i * Math.PI) / 6), y: b.d[1] * Math.sin((i * Math.PI) / 6), z });
    P.push({ x: 0, y: 0, z: b.d[0] / 2 }, { x: 0, y: 0, z: -b.d[0] / 2 });
  } else
    for (let i = 0; i < 26; i++) {
      const z = 1 - (2 * (i + 0.5)) / 26;
      const r = Math.sqrt(1 - z * z);
      const a = i * 2.39996;
      P.push({ x: b.d[0] * r * Math.cos(a), y: b.d[0] * r * Math.sin(a), z: b.d[0] * z });
    }
  return (b.pts = P);
}
// The arm as rounded rods: link, two ends in its frame, radius.
const RODS = [
  ['base_link', [0, 0, 0.01], [0, 0, 0.08], 0.06],
  ['shoulder_link', [0, 0, 0.02], [0, 0, 0.08], 0.045],
  ['upper_arm_link', [0, 0, 0], [0, 0, L1], 0.034],
  ['forearm_link', [0, 0, 0], [0, 0, 0.16], 0.03],
  ['wrist_roll_link', [0, 0, 0], [0, 0, 0.09], 0.022],
  ['wrist_link', [0, 0, 0], [0, 0, 0.06], 0.024],
  ['hand_link', [0, -0.034, 0.013], [0, 0.034, 0.013], 0.018],
  ['left_finger_link', [0, 0, 0.006], [0, 0, 0.054], 0.0075],
  ['right_finger_link', [0, 0, 0.006], [0, 0, 0.054], 0.0075],
].map(([n, a, b, r]) => ({ n, a: { x: a[0], y: a[1], z: a[2] }, b: { x: b[0], y: b[1], z: b[2] }, r }));
export const LINKS = RODS.map((r) => r.n);
const PAIRS = [];
for (let i = 0; i < RODS.length; i++)
  for (let k = i + 2; k < RODS.length; k++) {
    const [a, b] = [RODS[i].n, RODS[k].n];
    if (
      (a === 'wrist_link' && /finger/.test(b)) ||
      a === 'left_finger_link' ||
      a === 'hand_link' ||
      (a === 'forearm_link' && b === 'wrist_link') ||
      (a === 'base_link' && b === 'upper_arm_link') ||
      (a === 'shoulder_link' && b === 'forearm_link')
    )
      continue;
    PAIRS.push([i, k]);
  }
const mix = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u });
function gap(a, b, c, d) {
  // shortest distance between two line segments
  const u = sub(b, a);
  const v = sub(d, c);
  const w = sub(a, c);
  const A = dot(u, u);
  const B = dot(u, v);
  const C = dot(v, v);
  const D = dot(u, w);
  const E = dot(v, w);
  const den = A * C - B * B;
  let s = den < 1e-12 ? 0 : clamp((B * E - C * D) / den, 0, 1);
  const t = clamp(C < 1e-12 ? 0 : (B * s + E) / C, 0, 1);
  s = clamp(A < 1e-12 ? 0 : (B * t - D) / A, 0, 1);
  const p = sub(mix(a, b, s), mix(c, d, t));
  return Math.hypot(p.x, p.y, p.z);
}
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

// What touches what? bodies: things in the way. held: bodies in the hand, with
// tf relative to tool_link. ok(a, b): pairs that may touch. Returns the first
// pair, or null. `slack` lets a real arm lean on something by a millimetre.
export function touching(
  q,
  bodies,
  { held = [], ok = () => false, slack = 0, table = true, all = null } = {},
) {
  const L = links(q);
  const rods = RODS.map((r) => ({ n: r.n, r: r.r, a: tfApply(L[r.n], r.a), b: tfApply(L[r.n], r.b) }));
  const hit = (a, b) => {
    if (all) {
      all.push([a, b]);
      return false;
    }
    return true;
  };
  if (table)
    for (const r of rods)
      if (
        r.n !== 'base_link' &&
        r.n !== 'shoulder_link' &&
        Math.min(r.a.z, r.b.z) - r.r < -slack &&
        !ok(r.n, 'table') &&
        hit(r.n, 'table')
      )
        return [r.n, 'table'];
  for (const [i, k] of PAIRS) {
    const a = rods[i];
    const b = rods[k];
    if (gap(a.a, a.b, b.a, b.b) < a.r + b.r - 0.002 && hit(a.n, b.n)) return [a.n, b.n];
  }
  for (const b of bodies) {
    const c = b.tf.t;
    const R = (b.reach ??=
      b.kind === 'box'
        ? Math.hypot(...b.d) / 2
        : b.kind === 'cylinder'
          ? Math.hypot(b.d[0] / 2, b.d[1])
          : b.d[0]);
    for (const r of rods) {
      if (gap(r.a, r.b, c, c) > R + r.r || ok(r.n, b.id)) continue;
      const len = Math.hypot(r.a.x - r.b.x, r.a.y - r.b.y, r.a.z - r.b.z);
      const n = Math.max(1, Math.ceil(len / (r.r * 0.7)));
      let near = false;
      for (let i = 0; i <= n && !near; i++) near = depth(b, mix(r.a, r.b, i / n)) < r.r - slack;
      if (near && hit(r.n, b.id)) return [r.n, b.id];
    }
  }
  if (held.length) {
    const tool = L.tool_link;
    for (const h of held) {
      const tf = tfMul(tool, h.tf);
      const pts = skin(h).map((p) => tfApply(tf, p));
      if (table && pts.some((p) => p.z < -slack - 1e-4) && hit(h.id, 'table')) return [h.id, 'table'];
      for (const b of bodies) {
        if (b.id === h.id || ok(h.id, b.id)) continue;
        if (Math.hypot(tf.t.x - b.tf.t.x, tf.t.y - b.tf.t.y, tf.t.z - b.tf.t.z) > 0.4 + (b.reach || 0))
          continue;
        if (pts.some((p) => depth(b, p) < -slack - 1e-4) && hit(h.id, b.id)) return [h.id, b.id];
      }
      for (const r of rods) {
        if (/finger|hand_link/.test(r.n) || ok(r.n, h.id)) continue;
        if (pts.some((p) => gap(p, p, r.a, r.b) < r.r - 0.002) && hit(h.id, r.n)) return [h.id, r.n];
      }
    }
  }
  return null;
}

// ---- moving along a path ----
// Gives a list of joint positions a time for each point: as fast as the limits
// allow, slower around corners. Returns [{ t, q, v }], a point every `dt`.
export function timed(path, { v = 1, a = 1, dt = 0.05, vmax = VMAX, amax = AMAX } = {}) {
  const V = vmax * clamp(v || 1, 0.01, 1);
  const A = amax * clamp(a || 1, 0.01, 1);
  const P = [path[0]];
  for (const q of path.slice(1))
    if (Math.max(...q.map((x, i) => Math.abs(x - P.at(-1)[i]))) > 1e-9) P.push(q);
  if (P.length < 2)
    return [
      { t: 0, q: P[0], v: P[0].map(() => 0) },
      { t: dt, q: P[0], v: P[0].map(() => 0) },
    ];
  const S = P.slice(1).map((q, i) => {
    const d = q.map((x, k) => x - P[i][k]);
    const len = Math.max(...d.map(Math.abs));
    return { len, u: d.map((x) => x / len) };
  }); // u: joint speeds at path speed 1
  const top = [
    0,
    ...S.slice(1).map((s, i) => {
      const turn = Math.max(...s.u.map((x, k) => Math.abs(x - S[i].u[k])));
      return turn < 1e-6 ? V : Math.min(V, (A * dt * 1.5) / turn);
    }),
    0,
  ];
  for (let i = 1; i < top.length; i++)
    top[i] = Math.min(top[i], Math.sqrt(top[i - 1] ** 2 + 2 * A * S[i - 1].len));
  for (let i = top.length - 2; i >= 0; i--)
    top[i] = Math.min(top[i], Math.sqrt(top[i + 1] ** 2 + 2 * A * S[i].len));
  const seg = S.map((s, i) => {
    const v0 = top[i];
    const v1 = top[i + 1];
    const vm = Math.min(V, Math.sqrt((2 * A * s.len + v0 * v0 + v1 * v1) / 2));
    const d0 = (vm * vm - v0 * v0) / (2 * A);
    const d1 = (vm * vm - v1 * v1) / (2 * A);
    const t0 = (vm - v0) / A;
    const t1 = (vm - v1) / A;
    const tm = Math.max(0, (s.len - d0 - d1) / vm);
    return { ...s, v0, vm, v1, t0, tm, t1, d0, T: t0 + tm + t1 };
  });
  const total = seg.reduce((x, s) => x + s.T, 0);
  const n = Math.max(1, Math.ceil(total / dt));
  const out = [];
  let k = 0;
  let from = 0;
  for (let i = 0; i <= n; i++) {
    const t = Math.min(total, (i * total) / n);
    while (k < seg.length - 1 && t > from + seg[k].T + 1e-12) from += seg[k++].T;
    const s = seg[k];
    const x = clamp(t - from, 0, s.T);
    let d;
    let sp;
    if (x < s.t0) {
      sp = s.v0 + A * x;
      d = s.v0 * x + (A * x * x) / 2;
    } else if (x < s.t0 + s.tm) {
      sp = s.vm;
      d = s.d0 + s.vm * (x - s.t0);
    } else {
      const y = x - s.t0 - s.tm;
      sp = s.vm - A * y;
      d = s.d0 + s.vm * s.tm + s.vm * y - (A * y * y) / 2;
    }
    d = clamp(d, 0, s.len);
    if (i === n) {
      d = s.len;
      sp = 0;
    }
    out.push({ t, q: P[k].map((p, j) => p + s.u[j] * d), v: s.u.map((u) => u * sp) });
  }
  return out;
}
export const between = (a, b, u) => ({ t: mix(a.t, b.t, u), q: qslerp(a.q, b.q, u) });
