// Shapes of a robot in one small file. An STL file repeats every corner for
// every triangle that touches it. Here each corner is stored once, with 16 bits
// for each direction, and only the difference to the one before. For the arm
// SO-101 that makes 16 MB into less than 2 MB. No triangle is left out.
import { writeStl } from './meshes.js';
import { nameOf } from './gather.js';
import { meter, sturdy } from '../core/download.js';
import { asset } from '../core/where.js';

const MAGIC = 'N2RP1';
const zig = (x) => ((x << 1) ^ (x >> 31)) >>> 0;
const zag = (x) => (x >>> 1) ^ -(x & 1);
// Numbers of the same kind compress better when their bytes lie together.
const planes = (a, n) => {
  const out = new Uint8Array(a.length * n);
  for (let b = 0; b < n; b++)
    for (let i = 0; i < a.length; i++) out[b * a.length + i] = (a[i] >>> (8 * b)) & 255;
  return out;
};
const unplane = (u, at, len, n) => {
  const out = new Uint32Array(len);
  for (let b = 0; b < n; b++) for (let i = 0; i < len; i++) out[i] |= u[at + b * len + i] << (8 * b);
  return out;
};

// meshes: Map from file name to triangles (nine numbers each). texts: the
// files of the project that describe the robot. raw: Map from file name to
// bytes, for everything that stays as it is.
export function packShapes(meshes, texts = {}, raw = new Map()) {
  const head = [];
  const parts = [];
  for (const [name, tri] of meshes) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tri.length; i++) {
      const k = i % 3;
      if (tri[i] < lo[k]) lo[k] = tri[i];
      if (tri[i] > hi[k]) hi[k] = tri[i];
    }
    const size = lo.map((v, k) => hi[k] - v || 1);
    const seen = new Map();
    const pos = [[], [], []];
    const idx = new Uint32Array(tri.length / 3);
    let high = 0;
    for (let i = 0; i < idx.length; i++) {
      const q = [0, 1, 2].map((k) => Math.round(((tri[i * 3 + k] - lo[k]) / size[k]) * 65535));
      const key = q[0] * 4294967296 + q[1] * 65536 + q[2];
      let v = seen.get(key);
      if (v === undefined) {
        v = seen.size;
        seen.set(key, v);
        q.forEach((x, k) => pos[k].push(x));
      }
      idx[i] = high - v;
      if (v === high) high++;
    }
    const n = seen.size;
    for (const p of pos) {
      let was = 0;
      parts.push(
        planes(
          Uint32Array.from(p, (x) => {
            const d = zig(x - was);
            was = x;
            return d;
          }),
          3,
        ),
      );
    }
    parts.push(planes(idx, 4));
    head.push([name, n, idx.length, lo, size]);
  }
  parts.push(...raw.values());
  const more = [...raw].map(([name, bytes]) => [name, bytes.length]);
  const h = new TextEncoder().encode(MAGIC + JSON.stringify([head, texts, more]));
  const out = new Uint8Array(4 + h.length + parts.reduce((s, p) => s + p.length, 0));
  new DataView(out.buffer).setUint32(0, h.length, true);
  out.set(h, 4);
  let at = 4 + h.length;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
// Map from file name to a function that gives the bytes of the file.
export function openPack(u) {
  const len = new DataView(u.buffer, u.byteOffset).getUint32(0, true);
  const text = new TextDecoder().decode(u.subarray(4, 4 + len));
  if (!text.startsWith(MAGIC)) throw new Error('This is not a pack of shapes.');
  let at = 4 + len;
  const out = new Map();
  const [head, texts, raw = []] = JSON.parse(text.slice(MAGIC.length));
  for (const [name, t] of Object.entries(texts)) out.set(name, () => new TextEncoder().encode(t));
  for (const [name, n, m, lo, size] of head) {
    const from = at;
    at += n * 9 + m * 4;
    out.set(name, () => {
      const v = new Float32Array(n * 3);
      for (let k = 0; k < 3; k++) {
        const d = unplane(u, from + k * n * 3, n, 3);
        let x = 0;
        for (let i = 0; i < n; i++) {
          x += zag(d[i]);
          v[i * 3 + k] = lo[k] + (x / 65535) * size[k];
        }
      }
      const idx = unplane(u, from + n * 9, m, 4);
      const tri = new Float32Array(m * 3);
      let high = 0;
      for (let i = 0; i < m; i++) {
        const j = high - idx[i];
        if (idx[i] === 0) high++;
        tri[i * 3] = v[j * 3];
        tri[i * 3 + 1] = v[j * 3 + 1];
        tri[i * 3 + 2] = v[j * 3 + 2];
      }
      return writeStl(tri);
    });
  }
  for (const [name, n] of raw) {
    const from = at;
    at += n;
    out.set(name, () => u.slice(from, from + n));
  }
  return out;
}
const unzip = async (r) => {
  if (!r.ok) throw new Error(`answer ${r.status}`);
  return new Uint8Array(
    await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
};
/**
 * Robots whose files lie on our own server, for each tool. The others come from
 * GitHub, and so does everything if our server does not answer.
 */
const HERE = {
  model: {
    so101: 'so101',
    burger: 'model-burger',
    turtlebot4: 'model-turtlebot4',
    fr3: 'model-fr3',
    gen3: 'model-gen3',
    go2: 'model-go2',
  },
  physics: {
    so101: 'so101',
    panda: 'physics-panda',
    go2: 'physics-go2',
    shadow: 'physics-shadow',
    wx250s: 'physics-wx250s',
    crazyflie: 'physics-crazyflie',
  },
};
export function fromPack(src, tool, id, update) {
  const name = HERE[tool][id];
  if (!name) return src;
  let once = null;
  const load = () =>
    (once ??= sturdy((...a) => fetch(...a), { tries: 3, tell: meter(update) })(
      asset(`vendor/robots/${name}.bin.gz`),
    )
      .then(unzip)
      .then(openPack));
  for (const p of src.paths) {
    const far = src.files.get(p);
    src.files.set(p, async () => {
      try {
        const pack = await load();
        const f = pack.get(p) || pack.get(nameOf(p));
        if (f) return f();
      } catch (e) {
        console.warn(e);
      }
      return far();
    });
  }
  return src;
}
