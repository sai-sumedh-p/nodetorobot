// Reads STL, OBJ, Collada (.dae) and GLB files into plain lists of triangles:
// nine numbers each. The list can carry .normals and .colors of the same length.
import { kid, kids, parseXml } from '../engine/xml.js';

const dec = new TextDecoder();
const floats = (s) => {
  const w = String(s || '').trim();
  return w ? w.split(/\s+/).map(Number) : [];
};
export function readStl(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = b.length >= 84 ? v.getUint32(80, true) : -1;
  if (
    n >= 0 &&
    b.length >= 84 + n * 50 &&
    (b.length === 84 + n * 50 || dec.decode(b.subarray(0, 5)) !== 'solid')
  ) {
    const p = new Float32Array(n * 9);
    for (let i = 0; i < n; i++)
      for (let k = 0; k < 9; k++) p[i * 9 + k] = v.getFloat32(84 + i * 50 + 12 + k * 4, true);
    return p;
  }
  const p = [];
  for (const m of dec.decode(b).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g))
    p.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!p.length) throw new Error('no triangles found in this STL file');
  return Float32Array.from(p);
}

// The other way, for programs that read only STL.
export function writeStl(p) {
  const n = p.length / 9;
  const b = new Uint8Array(84 + n * 50);
  const v = new DataView(b.buffer);
  v.setUint32(80, n, true);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 9; k++) v.setFloat32(84 + i * 50 + 12 + k * 4, p[i * 9 + k], true);
  return b;
}

// mtl: the text of the material file that the OBJ file names, if it is here.
export function readObj(text, mtl = '') {
  const V = [];
  const N = [];
  const p = [];
  const n = [];
  const c = [];
  let smooth = true;
  const mats = new Map();
  let cur = null;
  for (const l of mtl.split('\n')) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'newmtl') mats.set((cur = w.slice(1).join(' ')), null);
    else if (w[0] === 'Kd' && cur !== null) mats.set(cur, w.slice(1, 4).map(Number));
  }
  let col = null;
  for (const l of text.split('\n')) {
    const w = l.trim().split(/\s+/);
    if (w[0] === 'v') V.push(w.slice(1, 4).map(Number));
    else if (w[0] === 'vn') N.push(w.slice(1, 4).map(Number));
    else if (w[0] === 'usemtl') col = mats.get(w.slice(1).join(' ')) || null;
    else if (w[0] === 'f') {
      const f = w.slice(1).map((x) => {
        const [i, , k] = x.split('/').map((y) => parseInt(y, 10));
        return [V[i < 0 ? V.length + i : i - 1], N[k < 0 ? N.length + k : k - 1]];
      });
      for (let i = 2; i < f.length; i++)
        for (const q of [f[0], f[i - 1], f[i]]) {
          p.push(...q[0]);
          if (q[1]) n.push(...q[1]);
          else smooth = false;
          c.push(...(col || [0.72, 0.72, 0.7]));
        }
    }
  }
  if (!p.length) throw new Error('no faces found in this OBJ file');
  const out = Float32Array.from(p);
  if (smooth && n.length === p.length) out.normals = Float32Array.from(n);
  if ([...mats.values()].some(Boolean)) out.colors = Float32Array.from(c);
  return out;
}

// ---- matrices, 16 numbers, row by row ----
const ONE = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a, b) => {
  const r = new Array(16);
  for (let i = 0; i < 4; i++)
    for (let k = 0; k < 4; k++)
      r[4 * i + k] =
        a[4 * i] * b[k] + a[4 * i + 1] * b[4 + k] + a[4 * i + 2] * b[8 + k] + a[4 * i + 3] * b[12 + k];
  return r;
};
const move = ([x, y, z]) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z, 0, 0, 0, 1];
const size = ([x, y, z]) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1];
const turn = ([x, y, z], a) => {
  const l = Math.hypot(x, y, z) || 1;
  x /= l;
  y /= l;
  z /= l;
  const s = Math.sin(a);
  const c = Math.cos(a);
  const t = 1 - c;
  return [
    t * x * x + c,
    t * x * y - s * z,
    t * x * z + s * y,
    0,
    t * x * y + s * z,
    t * y * y + c,
    t * y * z - s * x,
    0,
    t * x * z - s * y,
    t * y * z + s * x,
    t * z * z + c,
    0,
    0,
    0,
    0,
    1,
  ];
};
const quat = ([x, y, z, w]) => [
  1 - 2 * (y * y + z * z),
  2 * (x * y - z * w),
  2 * (x * z + y * w),
  0,
  2 * (x * y + z * w),
  1 - 2 * (x * x + z * z),
  2 * (y * z - x * w),
  0,
  2 * (x * z - y * w),
  2 * (y * z + x * w),
  1 - 2 * (x * x + y * y),
  0,
  0,
  0,
  0,
  1,
];

// Collects pieces, each with its own place and colour, into one list.
class Pile {
  constructor() {
    this.parts = [];
    this.n = 0;
    this.tinted = false;
    this.smooth = true;
  }
  // at(i) gives the place of corner i, dir(i) its normal or null.
  add(count, at, dir, M, color) {
    const p = new Float32Array(count * 3);
    const q = dir ? new Float32Array(count * 3) : null;
    for (let i = 0; i < count; i++) {
      const [x, y, z] = at(i);
      p[3 * i] = M[0] * x + M[1] * y + M[2] * z + M[3];
      p[3 * i + 1] = M[4] * x + M[5] * y + M[6] * z + M[7];
      p[3 * i + 2] = M[8] * x + M[9] * y + M[10] * z + M[11];
      if (q) {
        const [a, b, c] = dir(i);
        const u = M[0] * a + M[1] * b + M[2] * c;
        const v = M[4] * a + M[5] * b + M[6] * c;
        const w = M[8] * a + M[9] * b + M[10] * c;
        const l = Math.hypot(u, v, w) || 1;
        q[3 * i] = u / l;
        q[3 * i + 1] = v / l;
        q[3 * i + 2] = w / l;
      }
    }
    if (color) this.tinted = true;
    if (!q) this.smooth = false;
    this.parts.push([p, q, color]);
    this.n += count * 3;
  }
  done(what) {
    if (!this.n) throw new Error(`no triangles found in this ${what} file`);
    const p = new Float32Array(this.n);
    const q = this.smooth ? new Float32Array(this.n) : null;
    const c = this.tinted ? new Float32Array(this.n) : null;
    let o = 0;
    for (const [a, b, col] of this.parts) {
      p.set(a, o);
      if (q) q.set(b, o);
      if (c) {
        const [x, y, z] = col || [0.72, 0.72, 0.7];
        for (let i = 0; i < a.length; i += 3) {
          c[o + i] = x;
          c[o + i + 1] = y;
          c[o + i + 2] = z;
        }
      }
      o += a.length;
    }
    if (q) p.normals = q;
    if (c) p.colors = c;
    return p;
  }
}

// Like RViz, this follows the unit of the file and ignores its "up" direction.
export function readDae(text) {
  const doc = parseXml(text);
  if (doc.tag !== 'COLLADA') throw new Error('this is not a Collada file');
  const ids = new Map();
  const walk = (e) => {
    if (e.attrs.id) ids.set(e.attrs.id, e);
    e.children.forEach(walk);
  };
  walk(doc);
  const ref = (u) => ids.get(String(u || '').replace(/^#/, ''));
  const below = (e, tag) => {
    for (const x of e?.children || []) {
      if (x.tag === tag) return x;
      const y = below(x, tag);
      if (y) return y;
    }
    return null;
  };
  const every = (e, tag, out = []) => {
    for (const x of e?.children || []) {
      if (x.tag === tag) out.push(x);
      every(x, tag, out);
    }
    return out;
  };
  const nums = new Map();
  const source = (el) => {
    if (!nums.has(el)) {
      const a = below(below(el, 'technique_common'), 'accessor')?.attrs || {};
      const arr = ref(a.source) || kid(el, 'float_array');
      nums.set(el, { v: floats(arr?.text), step: Number(a.stride) || 3, from: Number(a.offset) || 0 });
    }
    const s = nums.get(el);
    return (i) => {
      const o = s.from + i * s.step;
      return [s.v[o], s.v[o + 1], s.v[o + 2]];
    };
  };
  const colour = (mat) => {
    const fx = mat && ref(kid(mat, 'instance_effect')?.attrs.url);
    const c = kid(below(fx, 'diffuse') || { children: [] }, 'color');
    return c ? floats(c.text).slice(0, 3) : null;
  };
  const pile = new Pile();
  const geometry = (g, M, bound) => {
    const mesh = g && kid(g, 'mesh');
    if (!mesh) return;
    for (const pr of mesh.children) {
      if (!['triangles', 'polylist', 'polygons', 'tristrips', 'trifans'].includes(pr.tag)) continue;
      const inp = kids(pr, 'input').map((x) => ({
        what: x.attrs.semantic,
        off: Number(x.attrs.offset) || 0,
        src: ref(x.attrs.source),
      }));
      const wide = Math.max(0, ...inp.map((x) => x.off)) + 1;
      const V = inp.find((x) => x.what === 'VERTEX');
      if (!V?.src) continue;
      const own = kids(V.src, 'input');
      const P = ref((own.find((x) => x.attrs.semantic === 'POSITION') || {}).attrs?.source);
      if (!P) continue;
      const N = inp.find((x) => x.what === 'NORMAL' && x.src);
      const vn = !N && ref(own.find((x) => x.attrs.semantic === 'NORMAL')?.attrs.source);
      const lists = [...kids(pr, 'p'), ...kids(pr, 'ph').flatMap((x) => kids(x, 'p'))].map((x) =>
        floats(x.text),
      );
      const tri = [];
      const fan = (L, a, n) => {
        for (let i = 2; i < n; i++) tri.push([L, a], [L, a + i - 1], [L, a + i]);
      };
      if (pr.tag === 'triangles')
        for (const L of lists) for (let i = 0; i < L.length / wide; i++) tri.push([L, i]);
      else if (pr.tag === 'polylist') {
        let a = 0;
        for (const n of floats(kid(pr, 'vcount')?.text)) {
          fan(lists[0], a, n);
          a += n;
        }
      } else if (pr.tag === 'tristrips')
        for (const L of lists)
          for (let i = 2; i < L.length / wide; i++)
            tri.push([L, i - 2], [L, i % 2 ? i : i - 1], [L, i % 2 ? i - 1 : i]);
      else for (const L of lists) fan(L, 0, L.length / wide);
      const at = source(P);
      const dir = N ? source(N.src) : vn ? source(vn) : null;
      const off = N ? N.off : V.off;
      pile.add(
        tri.length,
        (i) => at(tri[i][0][tri[i][1] * wide + V.off]),
        dir && ((i) => dir(tri[i][0][tri[i][1] * wide + off])),
        M,
        colour(ref(bound.get(pr.attrs.material) || pr.attrs.material)),
      );
    }
  };
  const place = (e) => {
    let M = ONE;
    for (const x of e.children) {
      const f = floats(x.text);
      if (x.tag === 'matrix') M = mul(M, f);
      else if (x.tag === 'translate') M = mul(M, move(f));
      else if (x.tag === 'scale') M = mul(M, size(f));
      else if (x.tag === 'rotate') M = mul(M, turn(f, (f[3] * Math.PI) / 180));
    }
    return M;
  };
  const node = (e, M, deep = 0) => {
    if (deep > 60) return;
    const here = mul(M, place(e));
    for (const x of e.children) {
      if (x.tag === 'node') node(x, here, deep + 1);
      else if (x.tag === 'instance_node') {
        const t = ref(x.attrs.url);
        if (t) node(t, here, deep + 1);
      } else if (x.tag === 'instance_geometry' || x.tag === 'instance_controller') {
        const bound = new Map(every(x, 'instance_material').map((i) => [i.attrs.symbol, i.attrs.target]));
        let g = ref(x.attrs.url);
        let B = here;
        if (g?.tag === 'controller') {
          const skin = kid(g, 'skin');
          const b = skin && kid(skin, 'bind_shape_matrix');
          if (b) B = mul(here, floats(b.text));
          g = ref(skin?.attrs.source);
        }
        geometry(g, B, bound);
      }
    }
  };
  const unit = Number(kid(kid(doc, 'asset') || { children: [] }, 'unit')?.attrs.meter) || 1;
  const start = size([unit, unit, unit]);
  const scene =
    ref(below(kid(doc, 'scene'), 'instance_visual_scene')?.attrs.url) || below(doc, 'visual_scene');
  if (scene) for (const n of kids(scene, 'node')) node(n, start);
  if (!pile.n) for (const g of every(doc, 'geometry')) geometry(g, start, new Map());
  return pile.done('Collada');
}

export function readGlb(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 20 || v.getUint32(0, true) !== 0x46546c67) throw new Error('this is not a GLB file');
  let js = null;
  let bin = null;
  for (let at = 12; at + 8 <= b.length;) {
    const n = v.getUint32(at, true);
    const kind = v.getUint32(at + 4, true);
    const part = b.subarray(at + 8, at + 8 + n);
    if (kind === 0x4e4f534a) js = JSON.parse(dec.decode(part));
    else if (kind === 0x004e4942) bin = part;
    at += 8 + n;
  }
  if (!js || !bin) throw new Error('this GLB file has no triangles of its own');
  if (js.extensionsRequired?.some((x) => /draco|meshopt|quantization/i.test(x)))
    throw new Error('the triangles in this GLB file are compressed, which this page cannot read');
  const KIND = {
    5120: ['getInt8', 1],
    5121: ['getUint8', 1],
    5122: ['getInt16', 2],
    5123: ['getUint16', 2],
    5125: ['getUint32', 4],
    5126: ['getFloat32', 4],
  };
  const W = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const d = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const acc = (i) => {
    const a = js.accessors[i];
    const bv = js.bufferViews[a.bufferView];
    const [f, z] = KIND[a.componentType];
    const w = W[a.type];
    const step = bv.byteStride || w * z;
    const o = (bv.byteOffset || 0) + (a.byteOffset || 0);
    return {
      n: a.count,
      at: (k) => {
        const r = [];
        for (let j = 0; j < w; j++) r.push(d[f](o + k * step + j * z, true));
        return r;
      },
    };
  };
  const pile = new Pile();
  const node = (i, M) => {
    const n = js.nodes[i];
    let H = M;
    if (n.matrix) {
      const m = n.matrix;
      H = mul(
        M,
        [0, 1, 2, 3].flatMap((r) => [m[r], m[4 + r], m[8 + r], m[12 + r]]),
      );
    } else {
      if (n.translation) H = mul(H, move(n.translation));
      if (n.rotation) H = mul(H, quat(n.rotation));
      if (n.scale) H = mul(H, size(n.scale));
    }
    if (n.mesh !== undefined)
      for (const pr of js.meshes[n.mesh].primitives) {
        if ((pr.mode ?? 4) !== 4) continue;
        const P = acc(pr.attributes.POSITION);
        const N = pr.attributes.NORMAL !== undefined ? acc(pr.attributes.NORMAL) : null;
        const I = pr.indices !== undefined ? acc(pr.indices) : null;
        const at = I ? (k) => I.at(k)[0] : (k) => k;
        pile.add(
          I ? I.n : P.n,
          (k) => P.at(at(k)),
          N && ((k) => N.at(at(k))),
          H,
          js.materials?.[pr.material]?.pbrMetallicRoughness?.baseColorFactor?.slice(0, 3) || null,
        );
      }
    for (const k of n.children || []) node(k, H);
  };
  for (const i of js.scenes?.[js.scene || 0]?.nodes || js.nodes.map((_, k) => k)) node(i, ONE);
  return pile.done('GLB');
}

export const MESH = /\.(stl|obj|dae|glb)$/i;
export function readMesh(name, bytes, mtl = '') {
  if (/\.stl$/i.test(name)) return readStl(bytes);
  if (/\.obj$/i.test(name)) return readObj(dec.decode(bytes), mtl);
  if (/\.dae$/i.test(name)) return readDae(dec.decode(bytes));
  if (/\.glb$/i.test(name)) return readGlb(bytes);
  throw new Error(`${name}: this kind of shape cannot be drawn here, only .stl, .dae, .obj and .glb.`);
}
export function sizeOf(p) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    const k = i % 3;
    if (p[i] < lo[k]) lo[k] = p[i];
    if (p[i] > hi[k]) hi[k] = p[i];
  }
  return hi.map((x, i) => x - lo[i]);
}
