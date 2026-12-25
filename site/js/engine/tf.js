// tf2: a time-indexed tree of coordinate frames.
import { TF_ID, qslerp, quatRpy, tfInv, tfMul } from './util.js';
import { stampMs } from './sched.js';

export class TfError extends Error {
  constructor(kind, m) {
    super(m);
    this.kind = kind;
  }
}
const KEEP = 10000;

export class TfBuffer {
  constructor() {
    this.frames = new Map();
    this.version = 0;
  }

  set(ts, isStatic, by = '') {
    const child = ts.child_frame_id;
    const parent = ts.header.frame_id;
    if (!child || !parent || child === parent) return;
    let f = this.frames.get(child);
    if (!f || f.parent !== parent || f.static !== isStatic) {
      f = { child, parent, static: isStatic, list: [], by };
      this.frames.set(child, f);
      this.version++;
    }
    f.by = by;
    const e = { t: stampMs(ts.header.stamp), tf: { t: ts.transform.translation, q: ts.transform.rotation } };
    if (isStatic) {
      f.list = [e];
      return;
    }
    const last = f.list.at(-1);
    if (last && e.t < last.t) {
      if (last.t - e.t > KEEP) f.list = [e];
      return;
    }
    f.list.push(e);
    while (f.list.length > 2 && f.list[0].t < e.t - KEEP) f.list.shift();
  }

  has(name) {
    if (this.frames.has(name)) return true;
    for (const f of this.frames.values()) if (f.parent === name) return true;
    return false;
  }

  names() {
    const s = new Set();
    for (const f of this.frames.values()) {
      s.add(f.child);
      s.add(f.parent);
    }
    return [...s].sort();
  }

  chain(name) {
    const out = [name];
    const seen = new Set(out);
    let f = this.frames.get(name);
    while (f && !seen.has(f.parent)) {
      out.push(f.parent);
      seen.add(f.parent);
      f = this.frames.get(f.parent);
    }
    return out;
  }

  // The transform that takes points in `source` to `target`. t in ms, 0 = latest.
  lookup(target, source, t = 0) {
    if (target === source) return { tf: TF_ID, t };
    for (const [n, role] of [
      [target, 'target_frame'],
      [source, 'source_frame'],
    ])
      if (!this.has(n))
        throw new TfError('lookup', `"${n}" passed to lookupTransform argument ${role} does not exist. `);
    const a = this.chain(target);
    const b = this.chain(source);
    const common = a.find((n) => b.includes(n));
    if (!common)
      throw new TfError(
        'connectivity',
        `Could not find a connection between '${target}' and '${source}' because they are not part of the same tree.Tf has two or more unconnected trees.`,
      );
    const upA = a.slice(0, a.indexOf(common));
    const upB = b.slice(0, b.indexOf(common));
    let when = t;
    if (!t) {
      when = Infinity;
      for (const n of [...upA, ...upB]) {
        const f = this.frames.get(n);
        if (!f.static) when = Math.min(when, f.list.at(-1).t);
      }
      if (when === Infinity) when = 0;
    }
    const up = (list) =>
      list.reduce((acc, n) => tfMul(this.at(this.frames.get(n), when, target, source), acc), TF_ID);
    return { tf: tfMul(tfInv(up(upA)), up(upB)), t: when };
  }

  at(f, t, target, source) {
    if (f.static || !t) return f.list.at(-1).tf;
    const l = f.list;
    const s = (x) => (x / 1000).toFixed(6);
    const tail = `when looking up transform from frame [${source}] to frame [${target}]`;
    if (l.length === 1 && l[0].t !== t)
      throw new TfError(
        'extrapolation',
        `Lookup would require extrapolation at time ${s(t)}, but only time ${s(l[0].t)} is in the buffer, ${tail}`,
      );
    if (t > l.at(-1).t)
      throw new TfError(
        'extrapolation',
        `Lookup would require extrapolation into the future.  Requested time ${s(t)} but the latest data is at time ${s(l.at(-1).t)}, ${tail}`,
      );
    if (t < l[0].t)
      throw new TfError(
        'extrapolation',
        `Lookup would require extrapolation into the past.  Requested time ${s(t)} but the earliest data is at time ${s(l[0].t)}, ${tail}`,
      );
    let i = l.length - 1;
    while (i > 0 && l[i - 1].t >= t) i--;
    if (l[i].t === t || i === 0) return l[i].tf;
    const [p, q] = [l[i - 1], l[i]];
    const k = (t - p.t) / (q.t - p.t);
    const m = (u, v) => u + (v - u) * k;
    return {
      t: { x: m(p.tf.t.x, q.tf.t.x), y: m(p.tf.t.y, q.tf.t.y), z: m(p.tf.t.z, q.tf.t.z) },
      q: qslerp(p.tf.q, q.tf.q, k),
    };
  }

  try(target, source, t = 0) {
    try {
      return this.lookup(target, source, t);
    } catch (e) {
      if (e instanceof TfError) return null;
      throw e;
    }
  }

  yaml(now) {
    let s = '';
    for (const f of [...this.frames.values()].sort((x, y) => (x.child < y.child ? -1 : 1))) {
      const n = f.list.length;
      const span = n > 1 ? (f.list[n - 1].t - f.list[0].t) / 1000 : 0;
      s += `${f.child}: \n  parent: '${f.parent}'\n  broadcaster: 'default_authority'\n  rate: ${f.static ? '10000.000' : span ? ((n - 1) / span).toFixed(3) : '0.000'}\n  most_recent_transform: ${(f.static ? 0 : f.list[n - 1].t / 1000).toFixed(6)}\n  oldest_transform: ${(f.static ? 0 : f.list[0].t / 1000).toFixed(6)}\n  buffer_length: ${span.toFixed(3)}\n`;
    }
    return s || '[]';
  }
}

export function tfText({ t, q }) {
  // Like printf: a number a little below zero keeps its minus.
  const f = (x) => (Object.is(x, -0) ? '-0.000' : x.toFixed(3));
  const r = quatRpy(q);
  const { x, y, z, w } = q;
  const M = [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), t.x],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), t.y],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), t.z],
    [0, 0, 0, 1],
  ];
  return `- Translation: [${[t.x, t.y, t.z].map(f).join(', ')}]\n- Rotation: in Quaternion (xyzw) [${[x, y, z, w].map(f).join(', ')}]\n- Rotation: in RPY (radian) [${r.map(f).join(', ')}]\n- Rotation: in RPY (degree) [${r.map((v) => f((v * 180) / Math.PI)).join(', ')}]\n- Matrix:\n${M.map((row) => ` ${row.map((v) => f(v).padStart(6)).join(' ')}`).join('\n')}`;
}

// Subscribes a node to /tf and /tf_static and fills a buffer.
export function listen(node, buf = new TfBuffer()) {
  node.sub(
    '/tf',
    'tf2_msgs/msg/TFMessage',
    (m, i) => m.transforms.forEach((x) => buf.set(x, false, i.pub.node.fq)),
    'tf',
  );
  node.sub(
    '/tf_static',
    'tf2_msgs/msg/TFMessage',
    (m, i) => m.transforms.forEach((x) => buf.set(x, true, i.pub.node.fq)),
    { reliability: 'reliable', durability: 'transient_local', depth: 100 },
  );
  return buf;
}

export const tfStamped = (sys, parent, child, tf, stamp = sys.sched.stamp()) => ({
  header: { stamp, frame_id: parent },
  child_frame_id: child,
  transform: { translation: tf.t, rotation: tf.q },
});
