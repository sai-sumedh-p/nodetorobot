export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const normAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const clone = (v) =>
  typeof v !== 'object' || v === null
    ? v
    : Array.isArray(v)
      ? v.map(clone)
      : ArrayBuffer.isView(v)
        ? v.slice()
        : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clone(x)]));

// Small seeded generator, so faults and noise are repeatable.
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.gauss = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(TAU * next());
  next.pick = (a) => a[Math.floor(next() * a.length)];
  next.int = (a, b) => a + Math.floor(next() * (b - a + 1));
  return next;
}

export function hex(n, r = Math.random) {
  let s = '';
  for (let i = 0; i < n; i++) s += Math.floor(r() * 16).toString(16);
  return s;
}

// Python's repr() of a float.
export function pyFloat(x) {
  if (Number.isNaN(x)) return 'nan';
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : '-inf';
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0';
  const a = Math.abs(x);
  if (a >= 1e16 || a < 1e-4) {
    let [m, e] = x.toExponential().split('e');
    const sign = e[0] === '-' ? '-' : '+';
    e = e.replace(/^[+-]/, '').padStart(2, '0');
    return `${m}e${sign}${e}`;
  }
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

export const pyStr = (s) =>
  s.includes("'") && !s.includes('"')
    ? `"${s}"`
    : `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export class Emitter {
  constructor() {
    this.map = new Map();
  }
  on(ev, fn) {
    if (!this.map.has(ev)) this.map.set(ev, new Set());
    this.map.get(ev).add(fn);
    return () => this.map.get(ev)?.delete(fn);
  }
  emit(ev, arg) {
    const s = this.map.get(ev);
    if (s) for (const fn of [...s]) fn(arg);
    const all = this.map.get('*');
    if (all) for (const fn of [...all]) fn(ev, arg);
  }
}

// Edit distance, for "did you mean" help.
export function nearest(word, list, max = 3) {
  let best = null;
  let bd = max + 1;
  for (const w of list) {
    const d = lev(word, w, bd);
    if (d < bd) {
      bd = d;
      best = w;
    }
  }
  return best;
}
function lev(a, b, cap) {
  if (Math.abs(a.length - b.length) >= cap) return cap;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length];
}

// ---- planar geometry and quaternions ----
export const yawQuat = (yaw) => ({ x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) });
export const quatYaw = (q) => Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
export function rpyQuat(r, p, y) {
  const [cr, sr, cp, sp, cy, sy] = [
    Math.cos(r / 2),
    Math.sin(r / 2),
    Math.cos(p / 2),
    Math.sin(p / 2),
    Math.cos(y / 2),
    Math.sin(y / 2),
  ];
  return {
    x: sr * cp * cy - cr * sp * sy,
    y: cr * sp * cy + sr * cp * sy,
    z: cr * cp * sy - sr * sp * cy,
    w: cr * cp * cy + sr * sp * sy,
  };
}
export function quatRpy(q) {
  const roll = Math.atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x * q.x + q.y * q.y));
  const s = clamp(2 * (q.w * q.y - q.z * q.x), -1, 1);
  return [roll, Math.asin(s), quatYaw(q)];
}
export const qmul = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
export const qinv = (q) => ({ x: -q.x, y: -q.y, z: -q.z, w: q.w });
export function qrot(q, v) {
  const r = qmul(qmul(q, { x: v.x, y: v.y, z: v.z, w: 0 }), qinv(q));
  return { x: r.x, y: r.y, z: r.z };
}
export function qslerp(a, b, t) {
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  let s = 1;
  if (d < 0) {
    d = -d;
    s = -1;
  }
  let k0 = 1 - t;
  let k1 = t * s;
  if (d < 0.9995) {
    const th = Math.acos(d);
    k0 = Math.sin((1 - t) * th) / Math.sin(th);
    k1 = (Math.sin(t * th) / Math.sin(th)) * s;
  }
  const q = {
    x: a.x * k0 + b.x * k1,
    y: a.y * k0 + b.y * k1,
    z: a.z * k0 + b.z * k1,
    w: a.w * k0 + b.w * k1,
  };
  const n = Math.hypot(q.x, q.y, q.z, q.w);
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}
// Transforms are { t: {x,y,z}, q: {x,y,z,w} }.
export const tfMul = (a, b) => {
  const r = qrot(a.q, b.t);
  return { t: { x: a.t.x + r.x, y: a.t.y + r.y, z: a.t.z + r.z }, q: qmul(a.q, b.q) };
};
export const tfInv = (a) => {
  const q = qinv(a.q);
  const r = qrot(q, a.t);
  return { t: { x: -r.x, y: -r.y, z: -r.z }, q };
};
export const tfApply = (a, v) => {
  const r = qrot(a.q, v);
  return { x: r.x + a.t.x, y: r.y + a.t.y, z: r.z + a.t.z };
};
export const tf2d = (x, y, yaw) => ({ t: { x, y, z: 0 }, q: yawQuat(yaw) });
export const TF_ID = { t: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
