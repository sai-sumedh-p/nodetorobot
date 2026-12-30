// Writes and reads ZIP files without a library.
const T = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export const crc32 = (b) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const enc = new TextEncoder();
const dec = new TextDecoder();
// files: [{ name, data: string or bytes, exec }]. Only the offline builder supplies deflateRaw.
export function zip(files, when = new Date(), deflateRaw) {
  const parts = [];
  const dir = [];
  let at = 0;
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const put = (b) => {
    parts.push(b);
    at += b.length;
  };
  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const smaller = deflateRaw?.(data, f.name);
    const packed = smaller?.length < data.length ? smaller : data;
    const how = packed === data ? 0 : 8;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x800, true);
    h.setUint16(8, how, true);
    h.setUint16(10, time, true);
    h.setUint16(12, date, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, packed.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    const start = at;
    put(new Uint8Array(h.buffer));
    put(name);
    put(packed);
    dir.push({
      name,
      crc,
      how,
      size: packed.length,
      len: data.length,
      start,
      mode: f.exec ? 0o100755 : 0o100644,
    });
  }
  const from = at;
  for (const d of dir) {
    const h = new DataView(new ArrayBuffer(46));
    h.setUint32(0, 0x02014b50, true);
    h.setUint16(4, 0x0314, true);
    h.setUint16(6, 20, true);
    h.setUint16(8, 0x800, true);
    h.setUint16(10, d.how, true);
    h.setUint16(12, time, true);
    h.setUint16(14, date, true);
    h.setUint32(16, d.crc, true);
    h.setUint32(20, d.size, true);
    h.setUint32(24, d.len, true);
    h.setUint16(28, d.name.length, true);
    h.setUint32(38, d.mode * 65536, true);
    h.setUint32(42, d.start, true);
    put(new Uint8Array(h.buffer));
    put(d.name);
  }
  const e = new DataView(new ArrayBuffer(22));
  const size = at - from;
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, dir.length, true);
  e.setUint16(10, dir.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, from, true);
  put(new Uint8Array(e.buffer));
  const all = new Uint8Array(at);
  let i = 0;
  for (const p of parts) {
    all.set(p, i);
    i += p.length;
  }
  return all;
}
export async function unzip(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let e = b.length - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('this is not a ZIP file');
  const n = v.getUint16(e + 10, true);
  let i = v.getUint32(e + 16, true);
  const out = [];
  for (let k = 0; k < n; k++) {
    const how = v.getUint16(i + 10, true);
    const size = v.getUint32(i + 20, true);
    const nl = v.getUint16(i + 28, true);
    const name = dec.decode(b.subarray(i + 46, i + 46 + nl));
    const at = v.getUint32(i + 42, true);
    i += 46 + nl + v.getUint16(i + 30, true) + v.getUint16(i + 32, true);
    if (name.endsWith('/')) continue;
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const raw = b.subarray(s, s + size);
    let data = raw;
    if (how === 8)
      data = new Uint8Array(
        await new Response(
          new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')),
        ).arrayBuffer(),
      );
    else if (how) throw new Error(`${name} is packed in a way this page cannot read`);
    out.push({ name, data });
  }
  return out;
}
export function save(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
