// Messages as bytes, the way DDS sends them and rosbag2 stores them (XCDR1).
import { isPrim } from './types.js';

const SIZE = {
  bool: 1,
  byte: 1,
  char: 1,
  int8: 1,
  uint8: 1,
  int16: 2,
  uint16: 2,
  int32: 4,
  uint32: 4,
  float32: 4,
  int64: 8,
  uint64: 8,
  float64: 8,
};
const SET = {
  bool: 'setUint8',
  byte: 'setUint8',
  char: 'setUint8',
  int8: 'setInt8',
  uint8: 'setUint8',
  int16: 'setInt16',
  uint16: 'setUint16',
  int32: 'setInt32',
  uint32: 'setUint32',
  float32: 'setFloat32',
  float64: 'setFloat64',
};
const GET = Object.fromEntries(Object.entries(SET).map(([k, v]) => [k, v.replace('set', 'get')]));
const VIEW = {
  uint8: Uint8Array,
  byte: Uint8Array,
  char: Uint8Array,
  int8: Int8Array,
  uint16: Uint16Array,
  int16: Int16Array,
  uint32: Uint32Array,
  int32: Int32Array,
  float32: Float32Array,
  float64: Float64Array,
};
const enc = new TextEncoder();
const dec = new TextDecoder();

class Writer {
  constructor() {
    this.b = new Uint8Array(256);
    this.v = new DataView(this.b.buffer);
    this.n = 4;
    this.b[1] = 1;
  }
  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    b.set(this.b);
    this.b = b;
    this.v = new DataView(b.buffer);
  }
  align(k) {
    while ((this.n - 4) % k) this.n++;
  }
  prim(t, x) {
    if (t === 'string') {
      const s = enc.encode(x ?? '');
      this.align(4);
      this.room(5 + s.length);
      this.v.setUint32(this.n, s.length + 1, true);
      this.b.set(s, this.n + 4);
      this.n += 5 + s.length;
      return;
    }
    if (t === 'wstring') {
      const s = String(x ?? '');
      this.align(4);
      this.room(4 + s.length * 2);
      this.v.setUint32(this.n, s.length, true);
      this.n += 4;
      for (const c of s) {
        this.v.setUint16(this.n, c.charCodeAt(0), true);
        this.n += 2;
      }
      return;
    }
    const k = SIZE[t];
    this.align(k);
    this.room(k);
    if (k === 8 && t !== 'float64')
      this.v[t === 'int64' ? 'setBigInt64' : 'setBigUint64'](
        this.n,
        BigInt(Math.trunc(Number(x) || 0)),
        true,
      );
    else this.v[SET[t]](this.n, t === 'bool' ? (x ? 1 : 0) : (x ?? 0), true);
    this.n += k;
  }
  msg(T, full, m) {
    const d = T.get(full);
    if (!d.fields.length) {
      this.room(1);
      this.b[this.n++] = 0;
      return;
    }
    for (const f of d.fields) {
      const x = m?.[f.name];
      if (!f.arr) {
        this.one(T, f.type, x);
        continue;
      }
      const a = x ?? [];
      if (!f.arr.fixed) this.prim('uint32', a.length);
      const len = f.arr.fixed ? f.arr.n : a.length;
      const C = len > 16 && VIEW[f.type];
      if (C) {
        const k = SIZE[f.type];
        const t = a instanceof C ? a : C.from({ length: len }, (_, i) => a[i] ?? 0);
        this.align(k);
        this.room(len * k);
        this.b.set(new Uint8Array(t.buffer, t.byteOffset, len * k), this.n);
        this.n += len * k;
        continue;
      }
      for (let i = 0; i < len; i++) this.one(T, f.type, a[i]);
    }
  }
  one(T, t, x) {
    if (isPrim(t)) this.prim(t, x);
    else this.msg(T, t, x);
  }
}
export function encode(T, full, m) {
  const w = new Writer();
  w.msg(T, full, m);
  return w.b.slice(0, w.n);
}

export class CdrError extends Error {}
class Reader {
  constructor(bytes) {
    this.b = bytes;
    this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.le = (bytes[1] & 1) === 1;
    this.x2 = bytes[1] >= 6;
    this.n = 4;
  }
  align(k) {
    const a = this.x2 ? Math.min(4, k) : k;
    this.n += (a - ((this.n - 4) % a)) % a;
  }
  need(k) {
    if (this.n + k > this.b.length) throw new CdrError('the message ends too early');
  }
  prim(t) {
    if (t === 'string') {
      this.align(4);
      this.need(4);
      const l = this.v.getUint32(this.n, this.le);
      this.n += 4;
      this.need(l);
      const s = dec.decode(this.b.subarray(this.n, this.n + Math.max(0, l - 1)));
      this.n += l;
      return s;
    }
    if (t === 'wstring') {
      this.align(4);
      this.need(4);
      const l = this.v.getUint32(this.n, this.le);
      this.n += 4;
      this.need(l * 2);
      let s = '';
      for (let i = 0; i < l; i++, this.n += 2) s += String.fromCharCode(this.v.getUint16(this.n, this.le));
      return s;
    }
    const k = SIZE[t];
    this.align(k);
    this.need(k);
    let x;
    if (k === 8 && t !== 'float64')
      x = Number(this.v[t === 'int64' ? 'getBigInt64' : 'getBigUint64'](this.n, this.le));
    else x = this.v[GET[t]](this.n, this.le);
    this.n += k;
    return t === 'bool' ? x !== 0 : x;
  }
  msg(T, full) {
    const d = T.get(full);
    const m = {};
    if (!d.fields.length) {
      this.n++;
      return m;
    }
    for (const f of d.fields) {
      if (!f.arr) {
        m[f.name] = this.one(T, f.type);
        continue;
      }
      const len = f.arr.fixed ? f.arr.n : this.prim('uint32');
      if (!isPrim(f.type) || !SIZE[f.type]) {
        if (len > this.b.length)
          throw new CdrError(`a list with ${len} entries does not fit into this message`);
        const a = [];
        for (let i = 0; i < len; i++) a.push(this.one(T, f.type));
        m[f.name] = a;
        continue;
      }
      const k = SIZE[f.type];
      if (!len) {
        m[f.name] = [];
        continue;
      }
      this.align(k);
      this.need(len * k);
      const at = this.b.byteOffset + this.n;
      const C = VIEW[f.type];
      // Pictures and point clouds stay packed: a list of a million numbers is slow.
      if (C && this.le) {
        const t = new C(this.b.buffer.slice(at, at + len * k));
        m[f.name] = len > 20000 ? t : Array.from(t);
        this.n += len * k;
      } else {
        const a = [];
        for (let i = 0; i < len; i++) a.push(this.prim(f.type));
        m[f.name] = a;
      }
    }
    return m;
  }
  one(T, t) {
    return isPrim(t) ? this.prim(t) : this.msg(T, t);
  }
}
export function decode(T, full, bytes) {
  return new Reader(bytes).msg(T, full);
}
