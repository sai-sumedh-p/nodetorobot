// Interface type system: parses definitions, builds default messages, fills
// them from YAML, checks field types and prints them the way ROS 2 does.
import { DEFS } from './msgdefs.js';
import { rihs01 } from './typehash.js';
import { isObj, pyFloat, pyStr } from './util.js';
import { YFloat, plain, yamlFloat, yamlScalar } from './yaml.js';

const INTS = {
  byte: [0, 255],
  char: [0, 255],
  int8: [-128, 127],
  uint8: [0, 255],
  int16: [-32768, 32767],
  uint16: [0, 65535],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  int64: [-(2 ** 63), 2 ** 63],
  uint64: [0, 2 ** 64],
};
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
const FLOATS = new Set(['float32', 'float64', 'double', 'float']);
// The names of the simple types in the interface language, which the real echo uses for a shortened list.
const IDL = { bool: 'boolean', byte: 'octet', char: 'uint8', float32: 'float', float64: 'double' };
const shortList = (f, v) => {
  const t = IDL[f.type] || f.type;
  if (f.arr.fixed) return `<array type: ${t}[${f.arr.n}]>`;
  return `<sequence type: ${t}${f.arr.bound ? `[${f.arr.n}]` : ''}, length: ${v.length}>`;
};
export const isPrim = (t) => t in SIZE || t === 'string' || t === 'wstring';

export class TypeError2 extends Error {}

export class Types {
  constructor() {
    this.map = new Map();
    this.builtin = new Set();
    let cur = null;
    let buf = [];
    const flush = () => {
      if (cur) {
        this.register(cur, buf.join('\n'));
        this.builtin.add(cur);
      }
    };
    for (const line of DEFS.split('\n').slice(1)) {
      if (line.startsWith('== ')) {
        flush();
        cur = line.slice(3).trim();
        buf = [];
      } else buf.push(line);
    }
    flush();
  }

  register(full, text) {
    const [pkg, kind, name] = full.split('/');
    const body = text.replace(/\s+$/, '');
    const def = { full, pkg, kind, name, text: body };
    if (kind === 'msg') Object.assign(def, parseMsg(body, pkg, full));
    else {
      const parts = splitSections(body);
      const need = kind === 'srv' ? 2 : 3;
      if (parts.length !== need)
        throw new TypeError2(
          `Could not find separator '---' between ${kind === 'srv' ? 'request and response' : 'goal, result and feedback'}`,
        );
      const names = kind === 'srv' ? ['Request', 'Response'] : ['Goal', 'Result', 'Feedback'];
      def.parts = {};
      names.forEach((n, i) => {
        const sub = `${full}_${n}`;
        def.parts[n] = {
          full: sub,
          pkg,
          kind,
          name: `${name}_${n}`,
          text: parts[i],
          ...parseMsg(parts[i], pkg, sub),
        };
        this.map.set(sub, def.parts[n]);
      });
    }
    this.map.set(full, def);
    return def;
  }

  unregister(full) {
    for (const k of [...this.map.keys()]) if (k === full || k.startsWith(`${full}_`)) this.map.delete(k);
  }

  has(full) {
    return this.map.has(full);
  }
  get(full) {
    const d = this.map.get(full);
    if (!d) throw new TypeError2(`Unknown type '${full}'`);
    return d;
  }

  // Accepts pkg/Name and pkg/kind/Name, like rosidl_runtime_py.
  resolve(id, kind = 'msg') {
    const p = String(id).split('/');
    if (p.length === 2) p.splice(1, 0, kind);
    const full = p.join('/');
    return p.length === 3 && p[1] === kind && this.map.has(full) ? full : null;
  }

  list(kind) {
    return [...this.map.values()]
      .filter((d) => d.kind === kind && !/_(Request|Response|Goal|Result|Feedback)$/.test(d.full))
      .map((d) => d.full)
      .sort();
  }

  create(full) {
    const d = this.get(full);
    const out = {};
    for (const f of d.fields) out[f.name] = this.defaultOf(f);
    return out;
  }

  defaultOf(f) {
    if (f.arr) {
      if (f.def !== undefined && f.def !== null) return plain(f.def);
      return f.arr.fixed ? Array.from({ length: f.arr.n }, () => this.zero(f.type)) : [];
    }
    return f.def !== undefined && f.def !== null ? f.def : this.zero(f.type);
  }

  zero(t) {
    return t === 'bool' ? false : t === 'string' || t === 'wstring' ? '' : t in SIZE ? 0 : this.create(t);
  }

  // Fills a message from parsed YAML. Errors read like the ones from ros2cli.
  fill(full, values, { now } = {}) {
    const msg = this.create(full);
    this.assign(msg, full, values, now);
    return msg;
  }

  assign(msg, full, values, now) {
    const d = this.get(full);
    if (!isObj(values))
      throw new TypeError2(
        `Value '${plain(values)}' is expected to be a dictionary but is a ${pyType(values)}`,
      );
    for (const [k, v] of Object.entries(values)) {
      const f = d.fields.find((x) => x.name === k);
      if (k[0] === '\u0001') throw new TypeError2("attribute name must be string, not 'bool'");
      if (!f) throw new TypeError2(`'${d.name}' object has no attribute '${k}'`);
      if (f.type === 'std_msgs/msg/Header' && v === 'auto' && now) {
        msg[k] = { stamp: now(), frame_id: '' };
        continue;
      }
      if (f.type === 'builtin_interfaces/msg/Time' && v === 'now' && now) {
        msg[k] = now();
        continue;
      }
      msg[k] = f.arr ? this.array(f, v, now) : this.single(f, f.type, v, msg[k], now);
    }
  }

  array(f, v, now) {
    if (!Array.isArray(v))
      throw new TypeError2(
        `The '${f.name}' field must be a set or sequence and each value of type '${pyFieldType(f.type)}'`,
      );
    if (f.arr.fixed && v.length !== f.arr.n)
      throw new TypeError2(`The '${f.name}' numpy.ndarray() must have a size of ${f.arr.n}`);
    return v.map((x) => this.single(f, f.type, x, null, now));
  }

  single(f, t, v, cur, now) {
    if (!isPrim(t)) {
      const m = cur || this.create(t);
      this.assign(m, t, v ?? {}, now);
      return m;
    }
    const bad = () => new TypeError2(`The '${f.name}' field must be of type '${pyFieldType(t)}'`);
    const raw = v instanceof YFloat ? v.v : v;
    if (t === 'bool') {
      if (typeof raw === 'boolean') return raw;
      if (typeof raw === 'number') return !!raw;
      throw bad();
    }
    if (t === 'string' || t === 'wstring')
      return raw === null
        ? ''
        : typeof raw === 'boolean'
          ? raw
            ? 'True'
            : 'False'
          : v instanceof YFloat
            ? pyFloat(v.v)
            : String(raw);
    const n = typeof raw === 'boolean' ? Number(raw) : raw;
    if (typeof n !== 'number')
      throw typeof raw === 'string' && FLOATS.has(t)
        ? new TypeError2(`could not convert string to float: ${pyStr(raw)}`)
        : typeof raw === 'string'
          ? new TypeError2(`invalid literal for int() with base 10: ${pyStr(raw)}`)
          : bad();
    if (FLOATS.has(t)) return t === 'float32' ? Math.fround(n) : n;
    const [lo, hi] = INTS[t];
    const i = Math.trunc(n);
    if (i < lo || i > hi)
      throw new TypeError2(
        `The '${f.name}' field must be ${lo === 0 ? 'an unsigned' : 'an'} integer in [${lo}, ${hi}]`,
      );
    return i;
  }

  // Fills fields that a message built in JavaScript has left out, in place.
  // Long lists of numbers are not touched, so this is cheap.
  complete(full, m) {
    for (const f of this.get(full).fields) {
      const v = m[f.name];
      if (v === undefined || v === null) m[f.name] = this.defaultOf(f);
      else if (!isPrim(f.type)) {
        if (f.arr) {
          for (const x of v) this.complete(f.type, x);
        } else this.complete(f.type, v);
      }
    }
    return m;
  }
  // Rounds float32 fields and drops unknown keys, for messages built in JS.
  conform(full, m) {
    const d = this.get(full);
    const out = {};
    for (const f of d.fields) {
      const v = m?.[f.name];
      if (v === undefined || v === null) out[f.name] = this.defaultOf(f);
      else if (f.arr)
        out[f.name] = isPrim(f.type)
          ? f.type === 'float32'
            ? Array.from(v, Math.fround)
            : v
          : v.map((x) => this.conform(f.type, x));
      else
        out[f.name] = isPrim(f.type) ? (f.type === 'float32' ? Math.fround(v) : v) : this.conform(f.type, v);
    }
    return out;
  }

  // YAML output used by `ros2 topic echo`.
  toYaml(full, m, { ind = 0, noArr = false, noStr = false, maxArr = 128, flow = false } = {}) {
    const d = this.get(full);
    const pad = ' '.repeat(ind);
    let s = '';
    for (const f of d.fields) {
      const v = m[f.name];
      if (f.arr) {
        if (noArr) {
          s += `${pad}${f.name}: '${shortList(f, v)}'\n`;
          continue;
        }
        if (!v.length) {
          s += `${pad}${f.name}: []\n`;
          continue;
        }
        if (flow && isPrim(f.type)) {
          s += `${pad}${f.name}: [${v.map((x) => this.prim(f.type, x)).join(', ')}]\n`;
          continue;
        }
        s += `${pad}${f.name}:\n`;
        const items = v.slice(0, maxArr);
        for (const x of items) {
          if (isPrim(f.type)) s += `${pad}- ${this.prim(f.type, x)}\n`;
          else
            s += `${pad}- ${this.toYaml(f.type, x, { ind: ind + 2, noArr, noStr, maxArr, flow }).slice(ind + 2)}`;
        }
        if (v.length > maxArr) s += `${pad}- '...'\n`;
      } else if (noStr && f.type === 'string') s += `${pad}${f.name}: '<string length: <${v.length}>>'\n`;
      else if (isPrim(f.type)) s += `${pad}${f.name}: ${this.prim(f.type, v)}\n`;
      else {
        const inner = this.toYaml(f.type, v, { ind: ind + 2, noArr, noStr, maxArr, flow });
        s += inner ? `${pad}${f.name}:\n${inner}` : `${pad}${f.name}: {}\n`;
      }
    }
    return s;
  }

  prim(t, v) {
    return FLOATS.has(t) ? yamlFloat(v) : t === 'string' ? yamlScalar(v) : String(v);
  }

  // Python repr, used by `ros2 topic pub` and `ros2 service call`.
  repr(full, m) {
    const d = this.get(full);
    const cls = `${d.pkg}.${d.kind}.${d.name}`;
    return `${cls}(${d.fields.map((f) => `${f.name}=${this.reprVal(f, m[f.name])}`).join(', ')})`;
  }

  reprVal(f, v) {
    const one = (x) =>
      !isPrim(f.type)
        ? this.repr(f.type, x)
        : FLOATS.has(f.type)
          ? pyFloat(x)
          : typeof x === 'string'
            ? pyStr(x)
            : typeof x === 'boolean'
              ? x
                ? 'True'
                : 'False'
              : String(x);
    return f.arr ? `[${v.map(one).join(', ')}]` : one(v);
  }

  // Serialized size in bytes, with CDR alignment.
  size(full, m) {
    return this.cdr(full, m, 4);
  }
  cdr(full, m, off) {
    const align = (o, n) => o + ((n - ((o - 4) % n)) % n);
    const one = (t, v, o) => {
      if (t === 'string' || t === 'wstring') return align(o, 4) + 4 + String(v).length + 1;
      if (t in SIZE) return align(o, SIZE[t]) + SIZE[t];
      return this.cdr(t, v, o);
    };
    const d = this.get(full);
    if (!d.fields.length) return off + 1;
    for (const f of d.fields) {
      const v = m[f.name];
      if (f.arr) {
        if (!f.arr.fixed) off = align(off, 4) + 4;
        if (v.length && f.type in SIZE) off = align(off, SIZE[f.type]) + SIZE[f.type] * v.length;
        else for (const x of v) off = one(f.type, x, off);
      } else off = one(f.type, v, off);
    }
    return off;
  }

  // The fingerprint that ROS 2 shows as RIHS01_... (REP 2011).
  hash(full) {
    this.prints ??= new Map();
    const text = this.map.get(full);
    if (this.prints.get(full)?.[0] !== text) this.prints.set(full, [text, rihs01(this, full)]);
    return this.prints.get(full)[1];
  }

  // `ros2 interface show`, with nested types expanded.
  show(full, { comments = true } = {}) {
    const d = this.get(full);
    const secs = d.parts
      ? Object.values(d.parts).map((p) => this.showText(p, 0, comments))
      : [this.showText(d, 0, comments)];
    return secs.join('---\n');
  }

  showText(d, depth, comments) {
    const pad = '\t'.repeat(depth);
    let s = '';
    for (const l of d.lines) {
      if (l.kind === 'comment') {
        if (depth === 0 && comments) s += `${l.text}\n`;
        continue;
      }
      if (l.kind === 'blank') {
        if (depth === 0) s += '\n';
        continue;
      }
      // Inside of other types, ros2cli cuts comments off behind the #.
      s += `${pad}${depth === 0 && comments ? l.text : comments ? l.text.replace(/#.*$/, '#') : l.text.replace(/\s+#.*$/, '')}\n`;
      if (l.kind === 'field' && !isPrim(l.field.type))
        s += this.showText(this.get(l.field.type), depth + 1, comments);
    }
    return s;
  }
}

function splitSections(text) {
  const out = [[]];
  for (const l of text.split('\n'))
    if (l.trim() === '---') out.push([]);
    else out[out.length - 1].push(l);
  return out.map((a) => a.join('\n').replace(/^\n+|\s+$/g, ''));
}

const TYPE_RE = /^([A-Za-z][\w/]*)(?:<=(\d+))?(\[(<=)?(\d*)\])?\s+([A-Za-z]\w*)\s*(.*)$/;

function parseMsg(text, pkg, full) {
  const fields = [];
  const consts = [];
  const lines = [];
  if (text.trim() === '') return { fields, consts, lines };
  text.split('\n').forEach((raw, i) => {
    const line = raw.trimEnd();
    const t = line.trim();
    if (!t) {
      lines.push({ kind: 'blank', text: '' });
      return;
    }
    if (t.startsWith('#')) {
      lines.push({ kind: 'comment', text: line });
      return;
    }
    const m = TYPE_RE.exec(t);
    if (!m) throw new TypeError2(`Error processing line ${i + 1} of '${full}': '${t}'`);
    let [, type, max, arrTxt, bound, n, name, rest] = m;
    const c = /^=\s*(.*?)(\s+#.*)?$/.exec(rest);
    if (!isPrim(type)) {
      if (!type.includes('/')) {
        if (/^[a-z]/.test(type))
          throw new TypeError2(`Error processing line ${i + 1} of '${full}': '${type}' is not a valid type`);
        type = `${pkg}/msg/${type}`;
      } else if (type.split('/').length === 2) type = type.replace('/', '/msg/');
    }
    if (c) {
      const v = c[1].replace(/^(["'])(.*)\1$/, '$2');
      consts.push({
        type,
        name,
        value: type === 'string' ? v : type === 'bool' ? /^(true|1)$/i.test(v) : Number(v),
      });
      lines.push({ kind: 'const', text: line });
      return;
    }
    if (!/^[a-z](?:[a-z0-9]|_(?!_))*$/.test(name) || name.endsWith('_'))
      throw new TypeError2(
        `'${name}' is an invalid field name. It should have the pattern '^(?!.*__)(?!.*_$)[a-z][a-z0-9_]*$'`,
      );
    const defTxt = rest.replace(/(^|\s)#.*$/, '').trim();
    const f = {
      name,
      type,
      arr: arrTxt ? { fixed: !bound && n !== '', bound: !!bound, n: n === '' ? 0 : Number(n) } : null,
    };
    if (max) f.max = Number(max);
    if (defTxt)
      f.def = f.arr
        ? defTxt
            .replace(/[[\]]/g, '')
            .split(',')
            .map((x) => Number(x))
        : type === 'string'
          ? defTxt.replace(/^(["'])(.*)\1$/, '$2')
          : type === 'bool'
            ? /^(true|1)$/i.test(defTxt)
            : Number(defTxt);
    fields.push(f);
    lines.push({ kind: 'field', text: line, field: f });
  });
  return { fields, consts, lines };
}

const pyFieldType = (t) =>
  t === 'bool'
    ? 'bool'
    : FLOATS.has(t)
      ? 'float'
      : t === 'string'
        ? 'str'
        : t in SIZE
          ? 'int'
          : t.split('/').pop();
const pyType = (v) =>
  v === null
    ? 'NoneType'
    : Array.isArray(v)
      ? 'list'
      : v instanceof YFloat
        ? 'float'
        : typeof v === 'string'
          ? 'str'
          : typeof v === 'boolean'
            ? 'bool'
            : 'int';
