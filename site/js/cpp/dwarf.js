// Finds the line of a source file for a position in a compiled program. Reads
// the line tables (DWARF 4 and 5) that Clang writes with -gline-tables-only.
const dec = new TextDecoder();
class Bytes {
  constructor(b, at = 0) {
    this.b = b;
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    this.at = at;
  }
  u8() {
    return this.b[this.at++];
  }
  u16() {
    const x = this.v.getUint16(this.at, true);
    this.at += 2;
    return x;
  }
  u32() {
    const x = this.v.getUint32(this.at, true);
    this.at += 4;
    return x;
  }
  uleb() {
    let r = 0;
    let s = 0;
    for (;;) {
      const c = this.u8();
      r += (c & 127) * 2 ** s;
      s += 7;
      if (c < 128) return r;
    }
  }
  sleb() {
    let r = 0;
    let s = 0;
    let c;
    do {
      c = this.u8();
      r |= (c & 127) << s;
      s += 7;
    } while (c & 128);
    return s < 32 && c & 64 ? r | (~0 << s) : r;
  }
  str() {
    const e = this.b.indexOf(0, this.at);
    const s = dec.decode(this.b.subarray(this.at, e));
    this.at = e + 1;
    return s;
  }
}
// Positions in stack traces count from the start of the file, line tables from
// the start of the code section.
function codeStart(wasm) {
  const r = new Bytes(wasm, 8);
  while (r.at < wasm.length) {
    const id = r.u8();
    const n = r.uleb();
    if (id === 10) return r.at;
    r.at += n;
  }
  return 0;
}

export function lineTable(mod, wasm) {
  const sec = (n) => {
    const s = WebAssembly.Module.customSections(mod, n)[0];
    return s ? new Uint8Array(s) : null;
  };
  const line = sec('.debug_line');
  if (!line) return { rows: [], base: 0 };
  const strs = sec('.debug_line_str');
  const str = sec('.debug_str');
  const rows = [];
  const r = new Bytes(line);
  while (r.at < line.length) {
    const len = r.u32();
    const end = r.at + len;
    const ver = r.u16();
    if (ver >= 5) r.at += 2;
    const hl = r.u32();
    const body = r.at + hl;
    const minInst = r.u8();
    if (ver >= 4) r.u8();
    const stmt0 = r.u8();
    const lineBase = r.v.getInt8(r.at++);
    const lineRange = r.u8();
    const opBase = r.u8();
    const lens = [0];
    for (let i = 1; i < opBase; i++) lens.push(r.u8());
    const files = [];
    const dirs = [];
    if (ver >= 5) {
      const table = (out) => {
        const k = r.u8();
        const f = [];
        for (let i = 0; i < k; i++) f.push([r.uleb(), r.uleb()]);
        const n = r.uleb();
        for (let i = 0; i < n; i++) {
          const e = {};
          for (const [type, form] of f) {
            let v;
            if (form === 0x08) v = r.str();
            else if (form === 0x1f || form === 0x0e) {
              const o = r.u32();
              v = new Bytes(form === 0x1f ? strs : str, o).str();
            } else if (form === 0x0b) v = r.u8();
            else if (form === 0x05) v = r.u16();
            else if (form === 0x06) v = r.u32();
            else if (form === 0x0f) v = r.uleb();
            else if (form === 0x1e) {
              r.at += 16;
            }
            if (type === 1) e.path = v;
            if (type === 2) e.dir = v;
          }
          out.push(e);
        }
      };
      table(dirs);
      table(files);
    } else {
      dirs.push({ path: '' });
      while (line[r.at]) dirs.push({ path: r.str() });
      r.at++;
      files.push({});
      while (line[r.at]) {
        const path = r.str();
        const dir = r.uleb();
        r.uleb();
        r.uleb();
        files.push({ path, dir });
      }
      r.at++;
    }
    const name = (i) => {
      const f = files[i];
      if (!f?.path) return null;
      const d = dirs[f.dir]?.path || '';
      return f.path.startsWith('/') || !d ? f.path : `${d}/${f.path}`;
    };
    r.at = body;
    let a = 0;
    let file = 1;
    let ln = 1;
    const reset = () => {
      a = 0;
      file = 1;
      ln = 1;
    };
    void stmt0;
    const put = (done) => rows.push([a, done ? -1 : ln, name(file)]); // -1: the end of a piece of code
    while (r.at < end) {
      const op = r.u8();
      if (op >= opBase) {
        const x = op - opBase;
        a += Math.floor(x / lineRange) * minInst;
        ln += lineBase + (x % lineRange);
        put();
      } else if (op === 0) {
        const n = r.uleb();
        const to = r.at + n;
        const s = r.u8();
        if (s === 1) {
          put(true);
          reset();
        } else if (s === 2) a = r.u32();
        r.at = to;
      } else if (op === 1) put();
      else if (op === 2) a += r.uleb() * minInst;
      else if (op === 3) ln += r.sleb();
      else if (op === 4) file = r.uleb();
      else if (op === 8) a += Math.floor((255 - opBase) / lineRange) * minInst;
      else if (op === 9) a += r.u16();
      else for (let i = 0; i < lens[op]; i++) r.uleb();
    }
    r.at = end;
  }
  // Where one piece of code ends and the next starts, the end comes first.
  rows.sort((x, y) => x[0] - y[0] || (y[1] < 0) - (x[1] < 0));
  return { rows, base: codeStart(wasm) };
}
export function place({ rows, base }, at) {
  const a = at - base;
  let lo = 0;
  let hi = rows.length - 1;
  if (hi < 0 || a < rows[0][0]) return null;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (rows[m][0] <= a) lo = m;
    else hi = m - 1;
  }
  if (rows[lo][1] < 0) return null;
  while (lo > 0 && !rows[lo][1]) lo--;
  const [, line, file] = rows[lo];
  return line > 0 && file ? { file, line } : null;
}
