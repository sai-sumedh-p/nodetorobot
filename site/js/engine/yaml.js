// A YAML subset that behaves like PyYAML for what ROS 2 users type:
// inline {maps: [and, lists]}, block maps and lists, comments, quotes, tags,
// anchors (&name, *name, <<: *name) and texts over several lines.
import { pyFloat } from './util.js';

export class YamlError extends Error {}

// Floats keep their type, because ROS treats 5 and 5.0 differently.
export class YFloat {
  constructor(v) {
    this.v = v;
  }
  valueOf() {
    return this.v;
  }
  toJSON() {
    return this.v;
  }
}

export function parseYaml(text, { typed = false } = {}) {
  const v = new Parser(String(text)).document();
  return typed ? v : plain(v);
}

export function plain(v) {
  if (v instanceof YFloat) return v.v;
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

export function scalar(s) {
  if (s === '' || s === '~' || /^(null|Null|NULL)$/.test(s)) return null;
  if (/^(true|True|TRUE|yes|Yes|YES|on|On|ON)$/.test(s)) return true;
  if (/^(false|False|FALSE|no|No|NO|off|Off|OFF)$/.test(s)) return false;
  if (/^[-+]?(0|[1-9][0-9_]*)$/.test(s)) return Number(s.replace(/_/g, ''));
  if (/^0x[0-9a-fA-F]+$/.test(s)) return parseInt(s, 16);
  if (
    /^[-+]?([0-9][0-9_]*)\.[0-9_]*([eE][-+][0-9]+)?$/.test(s) ||
    /^[-+]?\.[0-9][0-9_]*([eE][-+][0-9]+)?$/.test(s)
  )
    return new YFloat(Number(s.replace(/_/g, '')));
  if (/^[-+]?\.(inf|Inf|INF)$/.test(s)) return new YFloat(s[0] === '-' ? -Infinity : Infinity);
  if (/^\.(nan|NaN|NAN)$/.test(s)) return new YFloat(NaN);
  return s;
}

class Parser {
  constructor(src) {
    this.src = src;
    this.raw = src.split(/\r?\n/);
    this.anchors = new Map();
    this.lines = [];
    src
      .replace(/\t/g, '  ')
      .split(/\r?\n/)
      .forEach((raw, i) => {
        const s = stripComment(raw);
        if (s.trim() === '' || s.trim() === '---' || s.trim() === '...') return;
        // Before the first line there may be directives, such as %YAML 1.1.
        if (!this.lines.length && raw.startsWith('%')) return;
        this.lines.push({ ind: s.length - s.trimStart().length, s: s.trim(), n: i + 1 });
      });
    this.i = 0;
  }

  err(msg, line) {
    return new YamlError(line ? `${msg}, line ${line.n}` : msg);
  }

  document() {
    if (!this.lines.length) return null;
    const v = this.block(this.lines[0].ind);
    if (this.i < this.lines.length)
      throw this.err('expected <document start>, but found content', this.lines[this.i]);
    return v;
  }

  // Joins following lines while a flow collection or a quote is still open.
  flowText(s) {
    let t = s;
    while (openFlow(t) && this.i < this.lines.length) t += ` ${this.lines[this.i++].s}`;
    return t;
  }

  block(ind) {
    const first = this.lines[this.i];
    if (first.s.startsWith('- ') || first.s === '-') return this.seq(first.ind);
    if (keySplit(first.s)) return this.map(ind);
    this.i++;
    let t = this.flowText(first.s);
    if (!/^[[{"']/.test(t))
      while (this.i < this.lines.length && this.lines[this.i].ind >= ind && !keySplit(this.lines[this.i].s))
        t += ` ${this.lines[this.i++].s}`;
    return this.value(t, first);
  }

  // "&name" in front of a value gives it a name, and "*name" means it again.
  named(rest, make) {
    const a = /^&([\w.-]+)(?:\s+(.*))?$/s.exec(rest);
    if (!a) return make(rest);
    const v = make(a[2] ?? '');
    this.anchors.set(a[1], v);
    return v;
  }

  alias(name) {
    if (!this.anchors.has(name)) throw this.err(`found undefined alias '${name}'`);
    return this.anchors.get(name);
  }

  // A text after "|" keeps its lines, after ">" they are joined.
  scalarText(style, l, ind) {
    const kept = [];
    let k = l.n;
    for (; k < this.raw.length; k++) {
      const t = this.raw[k];
      if (t.trim() !== '' && t.length - t.trimStart().length <= ind) break;
      kept.push(t);
    }
    while (this.i < this.lines.length && this.lines[this.i].n <= k) this.i++;
    let ends = 0;
    while (kept.length && kept.at(-1).trim() === '') {
      kept.pop();
      ends++;
    }
    const first = kept.find((t) => t.trim() !== '') || '';
    const cut = first.length - first.trimStart().length;
    const lines = kept.map((t) => t.slice(Math.min(cut, t.length - t.trimStart().length)));
    const text =
      style[0] === '|'
        ? lines.join('\n')
        : lines
            .join('\n')
            .replace(/([^\n])\n(?=[^\n\s])/g, '$1 ')
            .replace(/\n\n/g, '\n');
    return !text ? '' : style.includes('-') ? text : text + '\n'.repeat(style.includes('+') ? ends + 1 : 1);
  }

  seq(ind) {
    const out = [];
    while (this.i < this.lines.length) {
      const l = this.lines[this.i];
      if (l.ind !== ind || !(l.s.startsWith('- ') || l.s === '-')) {
        if (l.ind > ind) throw this.err('bad indentation of a sequence entry', l);
        break;
      }
      const rest = l.s.slice(1).trimStart();
      if (!rest || /^&[\w.-]+$/.test(rest)) {
        this.i++;
        out.push(
          this.named(rest, () => {
            const nx = this.lines[this.i];
            return nx && nx.ind > ind ? this.block(nx.ind) : null;
          }),
        );
      } else if (/^[|>][-+\d]*$/.test(rest)) {
        this.i++;
        out.push(this.scalarText(rest, l, ind));
      } else if (keySplit(rest) && !/^[[{"']/.test(rest)) {
        const inner = ind + (l.s.length - rest.length);
        this.lines[this.i] = { ind: inner, s: rest, n: l.n };
        out.push(this.map(inner));
      } else {
        this.i++;
        out.push(this.value(this.flowText(rest), l));
      }
    }
    return out;
  }

  map(ind) {
    let out = {};
    let merged = null;
    while (this.i < this.lines.length) {
      const l = this.lines[this.i];
      if (l.ind < ind) break;
      if (l.ind > ind) throw this.err('mapping values are not allowed here', l);
      const ks = keySplit(l.s);
      if (!ks) throw this.err("could not find expected ':'", l);
      this.i++;
      const key = unquote(ks[0]);
      const v = this.named(ks[1], (rest) => {
        if (/^[|>][-+\d]*$/.test(rest)) return this.scalarText(rest, l, ind);
        if (rest !== '') {
          let all = this.flowText(rest);
          // Plain text may go on in the next lines, if they are further to the right.
          if (!/^[[{"'&*!]/.test(rest))
            for (let nx; (nx = this.lines[this.i]) && nx.ind > ind && !keySplit(nx.s); this.i++)
              all += ` ${nx.s}`;
          return this.value(all, l);
        }
        const nx = this.lines[this.i];
        return nx && (nx.ind > ind || (nx.ind === ind && nx.s.startsWith('- '))) ? this.block(nx.ind) : null;
      });
      // "<<" takes over all entries of other maps. Entries of this map win.
      if (key === '<<' && v && typeof v === 'object')
        merged = Object.assign({}, ...(Array.isArray(v) ? [...v].reverse() : [v]), merged);
      else out[key] = v;
    }
    if (merged) out = { ...merged, ...out };
    return out;
  }

  value(s, line) {
    const tag = /^!!(\w+)\s+(.*)$/s.exec(s);
    if (tag) {
      const v = this.value(tag[2], line);
      if (tag[1] === 'str') return String(plain(v) === true ? tag[2] : plain(v));
      if (tag[1] === 'float') return new YFloat(Number(plain(v)));
      if (tag[1] === 'int') return Math.trunc(Number(plain(v)));
      return v;
    }
    const f = new Flow(s, line, this);
    const v = f.item(false);
    f.ws();
    if (f.i < s.length) throw this.err(`expected <block end>, but found '${s[f.i]}'`, line);
    return v;
  }
}

class Flow {
  constructor(s, line, all) {
    this.s = s;
    this.i = 0;
    this.line = line;
    this.all = all;
  }
  err(m) {
    return new YamlError(`while parsing a flow node: ${m}`);
  }
  ws() {
    while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
  }
  item(inFlow = true) {
    this.ws();
    const c = this.s[this.i];
    if (c === '{') return this.map();
    if (c === '[') return this.list();
    if (c === '"' || c === "'") return this.quoted();
    const mark = /^([&*])([\w.-]+)\s*/.exec(this.s.slice(this.i));
    if (mark && this.all) {
      this.i += mark[0].length;
      if (mark[1] === '*') return this.all.alias(mark[2]);
      const v = this.item(inFlow);
      this.all.anchors.set(mark[2], v);
      return v;
    }
    const start = this.i;
    while (this.i < this.s.length) {
      const ch = this.s[this.i];
      if (inFlow && /[,\]}[{]/.test(ch)) break;
      if (ch === ':' && inFlow && (this.i + 1 >= this.s.length || /[\s,\]}]/.test(this.s[this.i + 1]))) break;
      this.i++;
    }
    return scalar(this.s.slice(start, this.i).trim());
  }
  quoted() {
    const q = this.s[this.i++];
    let out = '';
    while (this.i < this.s.length) {
      const c = this.s[this.i++];
      if (c === q) {
        if (q === "'" && this.s[this.i] === "'") {
          out += "'";
          this.i++;
          continue;
        }
        return out;
      }
      if (q === '"' && c === '\\') {
        const e = this.s[this.i++];
        out += { n: '\n', t: '\t', '"': '"', '\\': '\\' }[e] ?? e;
      } else out += c;
    }
    throw this.err('found unexpected end of stream while scanning a quoted scalar');
  }
  map() {
    const out = {};
    this.i++;
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) throw this.err("expected ',' or '}', but got '<stream end>'");
      if (this.s[this.i] === '}') {
        this.i++;
        return out;
      }
      const k = this.item();
      this.ws();
      let v = null;
      if (this.s[this.i] === ':') {
        this.i++;
        this.ws();
        v = /[,}]/.test(this.s[this.i] ?? '') ? null : this.item();
      }
      out[k instanceof YFloat ? pyFloat(k.v) : typeof k === 'boolean' ? `\u0001${k}` : String(k)] = v;
      this.ws();
      if (this.s[this.i] === ',') this.i++;
      else if (this.s[this.i] !== '}')
        throw this.err(`expected ',' or '}', but got '${this.s[this.i] ?? '<stream end>'}'`);
    }
  }
  list() {
    const out = [];
    this.i++;
    for (;;) {
      this.ws();
      if (this.i >= this.s.length) throw this.err("expected ',' or ']', but got '<stream end>'");
      if (this.s[this.i] === ']') {
        this.i++;
        return out;
      }
      out.push(this.item());
      this.ws();
      if (this.s[this.i] === ',') this.i++;
      else if (this.s[this.i] !== ']')
        throw this.err(`expected ',' or ']', but got '${this.s[this.i] ?? '<stream end>'}'`);
    }
  }
}

function stripComment(s) {
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s:[{,-]/.test(s[i - 1]))) q = c;
    else if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
  }
  return s.trimEnd();
}

function openFlow(s) {
  let d = 0;
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if ((c === '"' || c === "'") && (i === 0 || /[\s:[{,]/.test(s[i - 1]))) q = c;
    else if (c === '{' || c === '[') d++;
    else if (c === '}' || c === ']') d--;
  }
  return d > 0 || q !== null;
}

// Splits "key: value" at the first ": " outside quotes and brackets.
function keySplit(s) {
  if (/^[[{]/.test(s)) return null;
  let q = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === q) q = null;
    } else if ((c === '"' || c === "'") && i === 0) q = c;
    else if (c === ':' && (i + 1 === s.length || s[i + 1] === ' '))
      return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }
  return null;
}

const unquote = (s) => (/^(["']).*\1$/s.test(s) ? s.slice(1, -1) : s);

export function dumpYaml(v, ind = 0) {
  const pad = ' '.repeat(ind);
  if (Array.isArray(v))
    return v
      .map((x) => (isMap(x) ? `${pad}- ${dumpYaml(x, ind + 2).trimStart()}` : `${pad}- ${yamlScalar(x)}\n`))
      .join('');
  if (isMap(v)) {
    return Object.entries(v)
      .map(([k, x]) => {
        if (isMap(x) && Object.keys(x).length) return `${pad}${k}:\n${dumpYaml(x, ind + 2)}`;
        if (Array.isArray(x) && x.length) return `${pad}${k}:\n${dumpYaml(x, ind)}`;
        return `${pad}${k}: ${yamlScalar(x)}\n`;
      })
      .join('');
  }
  return `${pad}${yamlScalar(v)}\n`;
}
const isMap = (x) => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof YFloat);
export function yamlScalar(v) {
  if (v === null || v === undefined) return 'null';
  if (v instanceof YFloat) return yamlFloat(v.v);
  if (Array.isArray(v)) return `[${v.map(yamlScalar).join(', ')}]`;
  if (isMap(v)) return '{}';
  if (typeof v === 'string')
    return v === '' || typeof scalar(v) !== 'string' || /^[\s&*!|>%@`"'#{[,?-]|: |\s$|:$/.test(v)
      ? `'${v.replace(/'/g, "''")}'`
      : v;
  return String(v);
}
export const yamlFloat = (x) =>
  Number.isNaN(x) ? '.nan' : x === Infinity ? '.inf' : x === -Infinity ? '-.inf' : pyFloat(x);
