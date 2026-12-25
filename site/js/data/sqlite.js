// Reads tables from an SQLite file, enough for recordings in .db3 format.
// See https://www.sqlite.org/fileformat2.html
const dec = new TextDecoder();
export const isSqlite = (b) => dec.decode(b.subarray(0, 15)) === 'SQLite format 3';
export function openSqlite(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const P = v.getUint16(16) === 1 ? 65536 : v.getUint16(16);
  const U = P - b[20];
  // Seven bits per byte, the ninth byte counts in full.
  const varint = (i) => {
    let x = 0;
    for (let k = 0; k < 8; k++) {
      const c = b[i + k];
      x = x * 128 + (c & 127);
      if (c < 128) return [x, i + k + 1];
    }
    return [x * 256 + b[i + 8], i + 9];
  };
  const int = (i, k) =>
    k === 8
      ? Number(v.getBigInt64(i))
      : k === 6
        ? v.getInt16(i) * 4294967296 + v.getUint32(i + 2)
        : k === 4
          ? v.getInt32(i)
          : k === 3
            ? ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8)) >> 8
            : k === 2
              ? v.getInt16(i)
              : v.getInt8(i);
  const cell = (i, size) => {
    const max = U - 35;
    if (size <= max) return b.subarray(i, i + size);
    const min = Math.floor(((U - 12) * 32) / 255) - 23;
    const k = min + ((size - min) % (U - 4));
    const local = k <= max ? k : min;
    const out = new Uint8Array(size);
    out.set(b.subarray(i, i + local));
    let n = local;
    let page = v.getUint32(i + local);
    while (page && n < size) {
      const at = (page - 1) * P;
      const part = Math.min(U - 4, size - n);
      out.set(b.subarray(at + 4, at + 4 + part), n);
      n += part;
      page = v.getUint32(at);
    }
    return out;
  };
  const row = (id, data) => {
    const w = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const vi = (i) => {
      let x = 0;
      for (let k = 0; k < 9; k++) {
        const c = data[i + k];
        x = x * 128 + (c & 127);
        if (c < 128) return [x, i + k + 1];
      }
      return [x, i + 9];
    };
    let [head, i] = vi(0);
    let at = head;
    const out = [id];
    void w;
    while (i < head) {
      let t;
      [t, i] = vi(i);
      if (t === 0) out.push(null);
      else if (t === 8 || t === 9) out.push(t - 8);
      else if (t < 7) {
        const k = [0, 1, 2, 3, 4, 6, 8][t];
        const base = data.byteOffset - b.byteOffset;
        out.push(data.buffer === b.buffer ? int(base + at, k) : intOf(w, data, at, k));
        at += k;
      } else if (t === 7) {
        out.push(w.getFloat64(at));
        at += 8;
      } else {
        const len = (t - (t % 2 ? 13 : 12)) / 2;
        const x = data.subarray(at, at + len);
        out.push(t % 2 ? dec.decode(x) : x);
        at += len;
      }
    }
    return out;
  };
  const intOf = (w, d, i, k) =>
    k === 8
      ? Number(w.getBigInt64(i))
      : k === 6
        ? w.getInt16(i) * 4294967296 + w.getUint32(i + 2)
        : k === 4
          ? w.getInt32(i)
          : k === 3
            ? ((d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8)) >> 8
            : k === 2
              ? w.getInt16(i)
              : w.getInt8(i);
  function* rows(page) {
    const at = (page - 1) * P;
    const h = page === 1 ? at + 100 : at;
    const kind = b[h];
    const n = v.getUint16(h + 3);
    const from = h + (kind === 5 ? 12 : 8);
    for (let k = 0; k < n; k++) {
      let i = at + v.getUint16(from + 2 * k);
      if (kind === 5) {
        yield* rows(v.getUint32(i));
        continue;
      }
      if (kind !== 13) throw new Error('this table has an unknown form');
      let size;
      let id;
      [size, i] = varint(i);
      [id, i] = varint(i);
      yield row(id, cell(i, size));
    }
    if (kind === 5) yield* rows(v.getUint32(h + 8));
  }
  const tables = new Map();
  for (const [, type, name, , root, sql] of rows(1))
    if (type === 'table') tables.set(name, { root, cols: columns(sql) });
  return {
    tables,
    *all(name) {
      const t = tables.get(name);
      if (!t) return;
      for (const r of rows(t.root)) {
        const [id, ...x] = r;
        const o = {};
        t.cols.forEach((c, i) => {
          o[c.name] = c.key && x[i] === null ? id : x[i];
        });
        yield o;
      }
    },
  };
}
function columns(sql) {
  return sql
    .slice(sql.indexOf('(') + 1, sql.lastIndexOf(')'))
    .split(',')
    .map((s) => s.trim())
    .filter((s) => !/^(PRIMARY|UNIQUE|FOREIGN|CHECK|CONSTRAINT)\b/i.test(s))
    .map((s) => ({
      name: s.split(/\s+/)[0].replace(/["'`[\]]/g, ''),
      key: /INTEGER\s+PRIMARY\s+KEY/i.test(s),
    }));
}
