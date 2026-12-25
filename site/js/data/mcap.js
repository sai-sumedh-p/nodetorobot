// MCAP, the file format of ROS 2 recordings (https://mcap.dev/spec).
// Reading works for all compressions that rosbag2 can use; writing makes a
// file with one index, so that ros2 bag, Foxglove and Lichtblick can open it.
const MAGIC = [0x89, 0x4d, 0x43, 0x41, 0x50, 0x30, 0x0d, 0x0a];
const enc = new TextEncoder();
const dec = new TextDecoder();
export const isMcap = (b) => MAGIC.every((x, i) => b[i] === x);
const NS = 1e6;
const ms = (v, at) => Number(v.getBigUint64(at, true)) / NS;
const u64 = (v, at) => Number(v.getBigUint64(at, true));

class Cur {
  constructor(b) {
    this.b = b;
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    this.n = 0;
  }
  u8() {
    return this.v.getUint8(this.n++);
  }
  u16() {
    this.n += 2;
    return this.v.getUint16(this.n - 2, true);
  }
  u32() {
    this.n += 4;
    return this.v.getUint32(this.n - 4, true);
  }
  u64() {
    this.n += 8;
    return u64(this.v, this.n - 8);
  }
  bytes(k) {
    this.n += k;
    return this.b.subarray(this.n - k, this.n);
  }
  str() {
    return dec.decode(this.bytes(this.u32()));
  }
  map() {
    const end = this.u32() + this.n;
    const m = {};
    while (this.n < end) {
      const k = this.str();
      m[k] = this.str();
    }
    return m;
  }
}

// One LZ4 frame, as rosbag2 writes it with compression "lz4".
export function lz4(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint32(0, true) !== 0x184d2204) throw new Error('not an LZ4 frame');
  const flags = b[4];
  let i = 7 + (flags & 8 ? 8 : 0) + (flags & 1 ? 4 : 0);
  let out = new Uint8Array(Math.max(1024, b.length * 4));
  let n = 0;
  const room = (k) => {
    if (n + k <= out.length) return;
    const o = new Uint8Array(Math.max(out.length * 2, n + k));
    o.set(out);
    out = o;
  };
  for (;;) {
    const size = v.getUint32(i, true);
    i += 4;
    if (!size) break;
    const len = size & 0x7fffffff;
    if (size >>> 31) {
      room(len);
      out.set(b.subarray(i, i + len), n);
      n += len;
      i += len;
    } else {
      const end = i + len;
      while (i < end) {
        const t = b[i++];
        let k = t >> 4;
        if (k === 15) {
          let x;
          do {
            x = b[i++];
            k += x;
          } while (x === 255);
        }
        room(k);
        out.set(b.subarray(i, i + k), n);
        n += k;
        i += k;
        if (i >= end) break;
        const off = b[i] | (b[i + 1] << 8);
        i += 2;
        let m = (t & 15) + 4;
        if (m === 19) {
          let x;
          do {
            x = b[i++];
            m += x;
          } while (x === 255);
        }
        room(m);
        let from = n - off;
        if (off >= m) {
          out.copyWithin(n, from, from + m);
          n += m;
        } else while (m--) out[n++] = out[from++];
      }
    }
    if (flags & 16) i += 4;
  }
  return out.subarray(0, n);
}

// Gives { topics, msgs } where every message points to its bytes.
export async function readMcap(b) {
  const schemas = new Map();
  const chans = new Map();
  const msgs = [];
  let cut = false;
  let zstd = null;
  const walk = async (buf, from, top) => {
    const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    let i = from;
    while (i + 9 <= buf.length) {
      const op = buf[i];
      const len = u64(v, i + 1);
      const at = i + 9;
      if (at + len > buf.length) {
        cut = true;
        return;
      }
      i = at + len;
      if (op === 5) {
        const ch = v.getUint16(at, true);
        msgs.push({ ch, t: ms(v, at + 6), pub: ms(v, at + 14), b: buf.subarray(at + 22, at + len) });
      } else if (op === 3) {
        const c = new Cur(buf.subarray(at, at + len));
        const id = c.u16();
        schemas.set(id, { name: c.str(), encoding: c.str(), text: dec.decode(c.bytes(c.u32())) });
      } else if (op === 4) {
        const c = new Cur(buf.subarray(at, at + len));
        const id = c.u16();
        chans.set(id, { id, schema: c.u16(), topic: c.str(), encoding: c.str(), meta: c.map() });
      } else if (op === 6 && top) {
        const c = new Cur(buf.subarray(at, at + len));
        c.n += 16;
        const size = c.u64();
        c.u32();
        const how = c.str();
        const raw = c.bytes(c.u64());
        let data = raw;
        if (how === 'zstd') {
          zstd ??= await import('../../vendor/fzstd.js');
          data = zstd.decompress(raw, new Uint8Array(size));
        } else if (how === 'lz4') data = lz4(raw);
        else if (how)
          throw new Error(`the recording is compressed with '${how}', which this page cannot read`);
        await walk(data, 0, false);
      } else if (op === 15 && top) return;
    }
  };
  if (!isMcap(b)) throw new Error('this is not an MCAP file');
  await walk(b, 8, true);
  return { schemas, chans, msgs, cut };
}

class Out {
  constructor() {
    this.b = new Uint8Array(65536);
    this.v = new DataView(this.b.buffer);
    this.n = 0;
  }
  room(k) {
    if (this.n + k <= this.b.length) return;
    const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k));
    b.set(this.b.subarray(0, this.n));
    this.b = b;
    this.v = new DataView(b.buffer);
  }
  u8(x) {
    this.room(1);
    this.b[this.n++] = x;
    return this;
  }
  u16(x) {
    this.room(2);
    this.v.setUint16(this.n, x, true);
    this.n += 2;
    return this;
  }
  u32(x) {
    this.room(4);
    this.v.setUint32(this.n, x, true);
    this.n += 4;
    return this;
  }
  u64(x) {
    this.room(8);
    this.v.setBigUint64(this.n, BigInt(Math.round(x)), true);
    this.n += 8;
    return this;
  }
  t(x) {
    this.room(8);
    this.v.setBigUint64(this.n, BigInt(Math.round(x * 1e3)) * 1000n, true);
    this.n += 8;
    return this;
  }
  raw(x) {
    this.room(x.length);
    this.b.set(x, this.n);
    this.n += x.length;
    return this;
  }
  str(s) {
    const e = enc.encode(s);
    return this.u32(e.length).raw(e);
  }
  map(m) {
    const o = new Out();
    for (const [k, v] of Object.entries(m)) o.str(k).str(v);
    return this.u32(o.n).raw(o.done());
  }
  rec(op, o) {
    return this.u8(op).u64(o.n).raw(o.done());
  }
  done() {
    return this.b.subarray(0, this.n);
  }
}
const BAR = `${'='.repeat(80)}\n`;
// The full text of a type with all types inside it, as rosbag2 stores it.
export function schemaText(T, full) {
  const seen = new Set([full]);
  const parts = [];
  const add = (n) => {
    const d = T.get(n);
    for (const f of d.fields)
      if (f.type.includes('/') && !seen.has(f.type)) {
        seen.add(f.type);
        parts.push(f.type);
        add(f.type);
      }
  };
  add(full);
  return [T.get(full).text, ...parts.map((n) => `${BAR}MSG: ${n.replace('/msg/', '/')}\n${T.get(n).text}`)]
    .map((s) => (s.endsWith('\n') ? s : `${s}\n`))
    .join('');
}
const LONG = '{sec: 9223372036, nsec: 854775807}';
const qosYaml = (q) =>
  `- history: keep_last\n  depth: ${q?.depth || 10}\n  reliability: ${q?.reliability || 'reliable'}\n  durability: ${q?.durability || 'volatile'}\n  deadline: ${LONG}\n  lifespan: ${LONG}\n  liveliness: automatic\n  liveliness_lease_duration: ${LONG}\n  avoid_ros_namespace_conventions: false\n`;

// topics: [{ name, type, qos, hash }], msgs: [{ topic: index, t: ms, b: bytes }]
export function writeMcap(T, topics, msgs, library = 'nodetorobot') {
  const o = new Out();
  o.raw(Uint8Array.from(MAGIC));
  o.rec(1, new Out().str('ros2').str(library));
  const names = [...new Set(topics.map((t) => t.type))];
  const heads = new Out();
  names.forEach((n, i) => {
    const text = enc.encode(schemaText(T, n));
    heads.rec(
      3,
      new Out()
        .u16(i + 1)
        .str(n)
        .str('ros2msg')
        .u32(text.length)
        .raw(text),
    );
  });
  topics.forEach((t, i) =>
    heads.rec(
      4,
      new Out()
        .u16(i)
        .u16(names.indexOf(t.type) + 1)
        .str(t.name)
        .str('cdr')
        .map({ offered_qos_profiles: qosYaml(t.qos), topic_type_hash: t.hash || '' }),
    ),
  );
  const list = [...msgs].sort((a, b) => a.t - b.t);
  const chunks = [];
  const counts = new Array(topics.length).fill(0);
  let k = 0;
  while (k < list.length || !chunks.length) {
    const c = new Out();
    if (!chunks.length) c.raw(heads.done());
    const index = topics.map(() => []);
    const from = list[k]?.t ?? 0;
    let to = from;
    while (k < list.length && c.n < 3e6) {
      const m = list[k++];
      index[m.topic].push([m.t, c.n]);
      c.rec(5, new Out().u16(m.topic).u32(counts[m.topic]++).t(m.t).t(m.t).raw(m.b));
      to = m.t;
    }
    const start = o.n;
    o.rec(6, new Out().t(from).t(to).u64(c.n).u32(0).str('').u64(c.n).raw(c.done()));
    const len = o.n - start;
    const at = o.n;
    const offs = new Out();
    index.forEach((x, i) => {
      if (!x.length) return;
      offs.u16(i).u64(o.n);
      const e = new Out();
      for (const [t, p] of x) e.t(t).u64(p);
      o.rec(7, new Out().u16(i).u32(e.n).raw(e.done()));
    });
    chunks.push({ from, to, start, len, offs: offs.done().slice(), ilen: o.n - at, size: c.n });
    if (k >= list.length) break;
  }
  o.rec(15, new Out().u32(0));
  const sum = o.n;
  o.raw(heads.done());
  const a = o.n;
  for (const c of chunks)
    o.rec(
      8,
      new Out()
        .t(c.from)
        .t(c.to)
        .u64(c.start)
        .u64(c.len)
        .u32(c.offs.length)
        .raw(c.offs)
        .u64(c.ilen)
        .str('')
        .u64(c.size)
        .u64(c.size),
    );
  const b = o.n;
  const cc = new Out();
  counts.forEach((n, i) => cc.u16(i).u64(n));
  o.rec(
    11,
    new Out()
      .u64(list.length)
      .u16(names.length)
      .u32(topics.length)
      .u32(0)
      .u32(0)
      .u32(chunks.length)
      .t(list[0]?.t ?? 0)
      .t(list.at(-1)?.t ?? 0)
      .u32(cc.n)
      .raw(cc.done()),
  );
  const off = o.n;
  o.rec(
    14,
    new Out()
      .u8(8)
      .u64(a)
      .u64(b - a),
  );
  o.rec(
    14,
    new Out()
      .u8(11)
      .u64(b)
      .u64(off - b),
  );
  o.rec(2, new Out().u64(sum).u64(off).u32(0));
  o.raw(Uint8Array.from(MAGIC));
  return o.b.slice(0, o.n);
}
