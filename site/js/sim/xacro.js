// Xacro: XML with variables, arithmetic, conditions and macros. Follows the
// original program (ros/xacro) in what it accepts, prints and complains about.
import { BUILTINS, MATH, PyError, evaluate, repr, show } from '../engine/pyexpr.js';
import { parseYaml, plain } from '../engine/yaml.js';

const dirname = (f) => (f.includes('/') ? f.slice(0, f.lastIndexOf('/')) || '/' : '.');
export class XacroError extends Error {
  constructor(m, stack) {
    super(m);
    this.at = stack;
  }
}

// ---- a small document tree that keeps the order, comments and spaces ----
const unesc = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, x, d, n) =>
    x
      ? String.fromCodePoint(parseInt(x, 16))
      : d
        ? String.fromCodePoint(Number(d))
        : ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n] ?? m),
  );
const el = (tag, attrs = {}, kids = []) => ({ tag, attrs, kids });
class ParseError extends Error {}
function parse(src) {
  let i = 0;
  const at = (k = i) => {
    const b = src.slice(0, k);
    return `line ${b.split('\n').length}, column ${k - b.lastIndexOf('\n') - 1}`;
  };
  const bad = (m, k) => new ParseError(`${m}: ${at(k)}`);
  const doc = el('#doc');
  const stack = [doc];
  while (i < src.length) {
    const top = stack.at(-1);
    if (src[i] !== '<') {
      let j = src.indexOf('<', i);
      if (j < 0) j = src.length;
      const t = src.slice(i, j);
      if (stack.length > 1) top.kids.push({ text: unesc(t) });
      else if (t.trim())
        throw bad(
          doc.kids.some((k) => k.tag) ? 'junk after document element' : 'syntax error',
          i + t.search(/\S/),
        );
      i = j;
      continue;
    }
    if (src.startsWith('<!--', i)) {
      const j = src.indexOf('-->', i);
      if (j < 0) throw bad('unclosed token');
      if (stack.length > 1 || !doc.kids.length) top.kids.push({ comment: src.slice(i + 4, j) });
      i = j + 3;
      continue;
    }
    if (src.startsWith('<![CDATA[', i)) {
      const j = src.indexOf(']]>', i);
      if (j < 0) throw bad('unclosed CDATA section');
      top.kids.push({ text: src.slice(i + 9, j) });
      i = j + 3;
      continue;
    }
    if (src.startsWith('<?', i)) {
      const j = src.indexOf('?>', i);
      if (j < 0) throw bad('unclosed token');
      i = j + 2;
      continue;
    }
    if (src.startsWith('<!', i)) {
      i = src.indexOf('>', i) + 1;
      continue;
    }
    if (src[i + 1] === '/') {
      const m = /^<\/([\w.:-]+)\s*>/.exec(src.slice(i, i + 300));
      if (!m) throw bad('not well-formed (invalid token)');
      if (stack.length < 2 || top.tag !== m[1]) throw bad('mismatched tag', i + 2);
      stack.pop();
      i += m[0].length;
      continue;
    }
    const from = i;
    const m = /^<([A-Za-z_][\w.:-]*)/.exec(src.slice(i, i + 300));
    if (!m) throw bad('not well-formed (invalid token)', i + 1);
    if (stack.length === 1 && doc.kids.some((k) => k.tag)) throw bad('junk after document element');
    i += m[0].length;
    const e = el(m[1]);
    const pre = m[1].includes(':') && m[1].split(':')[0];
    for (;;) {
      const ws = /^\s*/.exec(src.slice(i))[0];
      i += ws.length;
      if (src.startsWith('/>', i)) {
        i += 2;
        top.kids.push(e);
        break;
      }
      if (src[i] === '>') {
        i++;
        top.kids.push(e);
        stack.push(e);
        break;
      }
      if (i >= src.length) throw bad('unclosed token', from);
      const a = /^([A-Za-z_][\w.:-]*)\s*=\s*("([^"<]*)"|'([^'<]*)')/.exec(src.slice(i));
      if (!a) {
        const q = /^[A-Za-z_][\w.:-]*\s*=\s*(["'])/.exec(src.slice(i));
        const lt = q && src.indexOf('<', i);
        const end = q && src.indexOf(q[1], i + q[0].length);
        throw bad('not well-formed (invalid token)', q && lt > 0 && lt < end ? lt : i);
      }
      if (a[1] in e.attrs) throw bad('duplicate attribute');
      e.attrs[a[1]] = unesc(a[3] ?? a[4]).replace(/[\n\t\r]/g, ' ');
      i += a[0].length;
    }
    if (pre && pre !== 'xml' && ![e, ...stack].some((s) => `xmlns:${pre}` in s.attrs))
      throw bad('unbound prefix', from);
  }
  if (stack.length > 1 || !doc.kids.some((k) => k.tag)) throw bad('no element found');
  return doc;
}
const esc = (s, attr) => {
  let t = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (attr)
    t = t.replace(/"/g, '&quot;').replace(/\r/g, '&#13;').replace(/\n/g, '&#10;').replace(/\t/g, '&#9;');
  return t;
};
function write(n, pad = '') {
  if (n.comment !== undefined) return `${pad}<!--${n.comment}-->\n`;
  if (n.text !== undefined) return n.text.trim() ? `${pad}${esc(n.text)}\n` : '';
  const head = `${pad}<${n.tag}${Object.keys(n.attrs)
    .sort()
    .map((k) => ` ${k}="${esc(n.attrs[k], true)}"`)
    .join('')}`;
  if (!n.kids.length) return `${head}/>\n`;
  if (n.kids.length === 1 && n.kids[0].text !== undefined)
    return `${head}>${esc(n.kids[0].text)}</${n.tag}>\n`;
  return `${head}>\n${n.kids.map((k) => write(k, `${pad}  `)).join('')}${pad}</${n.tag}>\n`;
}
const copy = (n) => (n.tag === undefined ? { ...n } : el(n.tag, { ...n.attrs }, n.kids.map(copy)));

// ---- names and values ----
const literal = (v) => {
  if (typeof v !== 'string') return v;
  if (v.length >= 2 && v[0] === "'" && v.at(-1) === "'") return v.slice(1, -1);
  if (v.includes('_')) return v;
  const t = v.trim();
  if (/^[-+]?\d+$/.test(t)) return BigInt(t.replace(/^\+/, ''));
  if (/^[-+]?(\d+\.?\d*([eE][-+]?\d+)?|\.\d+([eE][-+]?\d+)?|inf|nan)$/i.test(t))
    return /inf/i.test(t) ? (t[0] === '-' ? -Infinity : Infinity) : /nan/i.test(t) ? NaN : Number(t);
  if (v === 'true' || v === 'True') return true;
  if (v === 'false' || v === 'False') return false;
  return v;
};
class Table {
  constructor(parent = null, ns = false) {
    this.m = new Map();
    this.parent = parent;
    this.lazy = new Set();
    this.busy = [];
    this.ns = ns;
  }
  find(k) {
    for (let t = this; t; t = t.parent) if (t.m.has(k)) return t;
    return null;
  }
  has(k) {
    return !!this.find(k);
  }
  top() {
    let p = this;
    while (p.parent) p = p.parent;
    return p;
  }
}

export function xacro(
  path,
  { read, find = () => null, env = {}, cwd = '/', args = {}, warn: tell = () => {}, list = () => [] },
) {
  const warn = (m, place) => tell(place ? `${m}\n${where({}).where}` : m);
  const files = [path];
  const macros = [];
  const included = [];
  const arg = { ...args };
  const fail = (m, extra) => {
    const e = new XacroError(m);
    Object.assign(e, extra);
    return e;
  };
  const near = (f) => (f.startsWith('/') ? f : `${dirname(files.at(-1))}/${f}`);
  const load = (f) => {
    const t = read(f);
    if (t === null)
      throw fail(`No such file or directory: ${f} [Errno 2] No such file or directory: '${f}'`, { io: true });
    return t;
  };
  const wrap = (v) =>
    Array.isArray(v)
      ? v.map(wrap)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrap(x)]))
        : v;
  const fromYaml = (v) => {
    const units = {
      radians: 1,
      degrees: Math.PI / 180,
      meters: 1,
      millimeters: 0.001,
      foot: 0.3048,
      inches: 0.0254,
    };
    const go = (x) =>
      Array.isArray(x)
        ? x.map(go)
        : x && typeof x === 'object' && x.constructor === Object
          ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, go(y)]))
          : x && typeof x === 'object' && 'v' in x
            ? Number(x.v)
            : typeof x === 'number'
              ? Number.isInteger(x)
                ? BigInt(x)
                : x
              : typeof x === 'string' && /^!(\w+)\s+/.test(x) && units[/^!(\w+)/.exec(x)[1]]
                ? Number(evaluate(x.replace(/^!\w+\s+/, ''), global)) * units[/^!(\w+)/.exec(x)[1]]
                : x;
    return go(v);
  };
  const python = { ...BUILTINS, True: true, False: false };
  const xa = {
    load_yaml: (f) => {
      const p = near(show(f));
      return wrap(fromYaml(parseYaml(load(p), { typed: true })));
    },
    abs_filename: (f) => near(show(f)),
    dotify: (d) => d,
    arg: (n) => {
      if (!(n in arg)) throw new PyError('KeyError', `'${n}'`);
      return arg[n];
    },
    fatal: (...a) => {
      throw fail(a.map(show).join(' '));
    },
    warning: (...a) => {
      warn(`warning: ${a.map(show).join(' ')}`);
      return '';
    },
    message: (...a) => {
      warn(a.map(show).join(' '));
      return '';
    },
    error: (...a) => {
      warn(`error: ${a.map(show).join(' ')}`);
      return '';
    },
    tokenize: (s, sep = ',; ') => s.split(new RegExp(`[${sep}]`)).filter(Boolean),
  };
  const global = {
    ...MATH,
    math: MATH,
    python,
    xacro: xa,
    load_yaml: xa.load_yaml,
    dotify: xa.dotify,
    ...Object.fromEntries(
      [
        'list',
        'dict',
        'len',
        'str',
        'float',
        'int',
        'bool',
        'min',
        'max',
        'round',
        'sorted',
        'range',
        'abs',
      ].map((k) => [k, BUILTINS[k]]),
    ),
  };
  delete global.abs;

  function get(t, k) {
    const home = t.find(k);
    if (!home) return undefined;
    if (home.lazy.has(k)) {
      if (home.busy.includes(k))
        throw fail(
          `circular variable definition: ${[...home.busy, k].join(' -> ')}\nConsider disabling lazy evaluation via lazy_eval="false"`,
        );
      home.busy.push(k);
      home.m.set(k, literal(text(home.m.get(k), home)));
      home.lazy.delete(k);
      home.busy.pop();
    }
    const v = home.m.get(k);
    return v instanceof Table ? space(v) : v;
  }
  const space = (t) => new Proxy({}, { get: (_, k) => get(t, k), has: (_, k) => t.has(k) });
  function set(t, k, v, lazy = true) {
    if (k in global) warn(`warning: redefining global symbol: ${k}`, true);
    const x = typeof v === 'object' ? v : literal(v);
    t.m.set(k, x);
    if (lazy && typeof x === 'string') t.lazy.add(k);
    else t.lazy.delete(k);
  }
  const lookup = (t) => (n) => {
    const v = get(t, n);
    return v !== undefined ? v : global[n];
  };
  function expr(s, t) {
    try {
      return evaluate(text(s, t), lookup(t), { builtins: false });
    } catch (e) {
      if (!(e instanceof PyError) && !(e instanceof XacroError)) throw e;
      const m =
        e instanceof PyError
          ? e.type === 'SyntaxError'
            ? `${e.message} (<expression>, line 1)`
            : e.message
          : e.message;
      throw fail(`${m} \nwhen evaluating expression '${s}'`);
    }
  }
  function extension(s) {
    const [k, ...a] = s.trim().split(/\s+/);
    const sub = (m) => fail(`Invalid substitution argument: ${m}`);
    if (k === 'cwd') return cwd;
    if (k === 'arg') {
      if (a.length !== 1)
        throw sub(
          `$(arg var) ${a.length ? 'may only specify one arg' : 'must specify a variable name'} [${s}]`,
        );
      if (!(a[0] in arg)) throw fail(`Undefined substitution argument ${a[0]}`);
      return arg[a[0]];
    }
    if (k === 'find') {
      if (a.length !== 1) throw sub(`$(find pkg) accepts exactly one argument [${s}]`);
      const p = find(a[0]);
      if (!p) throw fail(`package '${a[0]}' not found, searching: ['/opt/ros/lyrical']`);
      return p;
    }
    if (k === 'env') {
      if (!(a[0] in env)) throw sub(`environment variable '${a[0]}' is not set`);
      return env[a[0]];
    }
    if (k === 'optenv') return env[a[0]] ?? a.slice(1).join(' ');
    if (k === 'dirname') return dirname(files.at(-1));
    if (k === 'eval')
      return show(
        evaluate(s.trim().slice(4), (n) =>
          n === 'arg' ? (x) => literal(arg[x]) : n in arg ? literal(arg[n]) : MATH[n],
        ),
      );
    throw sub(
      `Unknown substitution command [${s}]. Valid commands are ['find', 'env', 'optenv', 'dirname', 'arg']`,
    );
  }
  // Text with ${...} and $(...) in it. A single expression keeps its type.
  function text(s, t) {
    if (typeof s !== 'string' || !s.includes('$')) return s;
    const out = [];
    let r = s;
    while (r) {
      let m;
      if ((m = /^\$\$+(\{|\()/.exec(r))) out.push(m[0].slice(1));
      else if ((m = /^\$\{[^}]*\}/.exec(r))) out.push(expr(m[0].slice(2, -1), t));
      else if ((m = /^\$\([^)]*\)/.exec(r))) out.push(extension(show(text(m[0].slice(2, -1), t))));
      else if ((m = /^([^$]+|\$+[^{($]+|\$+$)/.exec(r))) out.push(m[0]);
      else throw fail(`invalid expression: ${r}`);
      r = r.slice(m[0].length);
    }
    return out.length === 1 ? out[0] : out.map(show).join('');
  }
  const bool = (v, cond) => {
    if (typeof v === 'string') {
      if (/^[Tt]rue$/.test(v)) return true;
      if (/^[Ff]alse$/.test(v)) return false;
      const n = Number(v);
      if (v.trim() && !Number.isNaN(n)) return n !== 0;
      throw fail(`Xacro conditional "${cond}" evaluated to "${v}", which is not a boolean expression.`);
    }
    return !!v && v !== 0n && !(Array.isArray(v) && !v.length);
  };
  const attrs = (n, need, may = []) => {
    for (const k of need) if (!(k in n.attrs)) throw fail(`${n.tag}: missing attribute '${k}'`);
    const odd = Object.keys(n.attrs).filter((k) => ![...need, ...may].includes(k) && !k.startsWith('xmlns:'));
    if (odd.length) warn(`warning: ${n.tag}: unknown attribute(s): ${odd.join(', ')}`, true);
    return [...need, ...may].map((k) => n.attrs[k]);
  };
  const NAME = /^[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*$/;
  const WORDS = new Set(
    'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield'.split(
      ' ',
    ),
  );
  // Comments right above a macro, a property and so on belong to it and go with it.
  const quiet = (list, i) => {
    let k = i - 1;
    while (k >= 0) {
      if (
        list[k].text !== undefined &&
        !list[k].stop &&
        !list[k].text.trim() &&
        list[k].text.split('\n').length <= 2
      )
        k--;
      if (k >= 0 && list[k].comment !== undefined) {
        list.splice(k, 1);
        i--;
        k--;
      } else break;
    }
    if (i + 1 < list.length && !list[i + 1].stop) list.splice(i + 1, 0, { text: '\n\n', stop: true });
    return i;
  };
  const lift = (to, from) => {
    for (const [k, v] of Object.entries(from))
      if (k.startsWith('xmlns:')) {
        if (to.attrs[k] && to.attrs[k] !== v)
          warn(
            `warning: inconsistent namespace redefinitions for ${k}:\n old: ${to.attrs[k]}\n new: ${v} (${files.at(-1)})`,
          );
        else to.attrs[k] = v;
      }
  };

  function params(s) {
    const out = [];
    let r = s;
    while (r && r.trim()) {
      const m =
        /^\s*([^\s:=]+?)\s*:?=\s*(\^\|?)?(\$\{.*?\}|\$\(.*?\)|(?:'.*?'|".*?"|[^\s'"]+)+|)(?:\s+|$)([^]*)$/.exec(
          r,
        );
      if (m) {
        out.push([m[1], { forward: m[2] ? m[1] : null, def: m[3] || null }]);
        r = m[4];
      } else {
        const q = /^\s*(\S+)\s*([^]*)$/.exec(r);
        out.push([q[1], null]);
        r = q[2];
      }
    }
    return out;
  }
  function call(n, list, i, parent, mac, sym) {
    if (n.tag === 'xacro:call') {
      if (!n.attrs.macro) throw fail("xacro:call is missing the 'macro' attribute");
      n.tag = `xacro:${show(text(n.attrs.macro, sym))}`;
      delete n.attrs.macro;
    }
    const full = n.tag.slice(6);
    let m = mac.has(full) ? mac.find(full).m.get(full) : null;
    let ms = mac;
    let ss = sym;
    if (!m && full.includes('.')) {
      const ns = full.split('.');
      const last = ns.pop();
      for (const k of ns) {
        ms = ms?.find(k)?.m.get(k);
        ss = ss?.find(k)?.m.get(k);
      }
      m = ms?.find?.(last)?.m.get(last);
    }
    if (!m || m instanceof Table) throw fail(`unknown macro name: ${n.tag}`);
    macros.push(m);
    const inner = new Table(ss);
    const im = new Table(ms);
    let todo = m.params.map((x) => x[0]);
    const defs = new Map(m.params);
    for (const [k, v] of Object.entries(n.attrs)) {
      if (k.startsWith('xmlns:')) continue;
      if (!todo.includes(k)) throw fail(`Invalid parameter "${k}"`, { macro: m });
      todo = todo.filter((x) => x !== k);
      set(inner, k, text(v, sym), false);
      n.attrs[k] = '';
    }
    all(n, mac, sym);
    const blocks = n.kids.filter((x) => x.tag);
    for (const p of [...todo])
      if (p[0] === '*') {
        if (!blocks.length) throw fail('Not enough blocks', { macro: m });
        todo = todo.filter((x) => x !== p);
        inner.m.set(p, blocks.shift());
      }
    if (blocks.length) throw fail(`Unused block "${blocks[0].tag}"`, { macro: m });
    for (const p of [...todo]) {
      const d = defs.get(p);
      if (!d || (d.forward === null && d.def === null)) continue;
      let v;
      if (d.forward && sym.has(p)) v = get(sym, p);
      else if (d.def !== null) v = text(d.def, sym);
      else throw fail(`Undefined property to forward: ${p}`, { macro: m });
      set(inner, p, v, false);
      todo = todo.filter((x) => x !== p);
    }
    if (todo.length) throw fail(`Undefined parameters [${todo.join(',')}]`, { macro: m });
    const body = copy(m.body);
    all(body, im, inner);
    i = quiet(list, i);
    lift(parent, body.attrs);
    list.splice(i, 1, ...body.kids);
    macros.pop();
    return i + body.kids.length;
  }
  function all(node, mac, sym) {
    for (const [k, v] of Object.entries(node.attrs)) {
      if (k.startsWith('xacro:')) delete node.attrs[k];
      else node.attrs[k] = show(text(v, sym));
    }
    delete node.attrs['xmlns:xacro'];
    const L = node.kids;
    let i = 0;
    let evalc = false;
    while (i < L.length) {
      const n = L[i];
      if (n.text !== undefined) {
        if (!n.stop) n.text = show(text(n.text, sym));
        if (n.text.trim()) evalc = false;
        i++;
        continue;
      }
      if (n.comment !== undefined) {
        if (n.comment.includes('xacro:eval-comments')) {
          evalc = !n.comment.includes('xacro:eval-comments:off');
          L.splice(i, 1);
        } else {
          if (evalc) n.comment = show(text(n.comment, sym));
          i++;
        }
        continue;
      }
      evalc = false;
      if (n.tag === 'xacro:insert_block') {
        const [name] = attrs(n, ['name']);
        const many = get(sym, `**${name}`);
        const one = many === undefined ? get(sym, `*${name}`) : undefined;
        if (many === undefined && one === undefined) throw fail(`Undefined block "${name}"`);
        const b = copy(many ?? one);
        if (many) {
          delete b.attrs.name;
        }
        all(b, mac, sym);
        const put = many ? b.kids : [b];
        L.splice(i, 1, ...put);
        i += put.length;
      } else if (n.tag === 'xacro:include') {
        const [fn, nsName, opt] = attrs(n, ['filename'], ['ns', 'optional']);
        let m2 = mac;
        let s2 = sym;
        if (nsName) {
          const k = show(text(nsName, sym));
          m2 = new Table(null, true);
          s2 = new Table(sym, true);
          mac.m.set(k, m2);
          sym.m.set(k, s2);
        }
        if (n.kids.some((x) => x.tag))
          warn('warning: Child elements of a <xacro:include> tag are ignored', true);
        const spec = near(show(text(fn, sym)));
        const names = /[*?[]/.test(spec) ? list(spec) : [spec];
        if (!names.length) warn(`warning: Include tag's filename spec "${spec}" matched no files.`);
        const got = [];
        for (const f of names) {
          let src;
          try {
            src = load(f);
          } catch (e) {
            if (e.io && opt !== undefined && bool(opt)) continue;
            throw e;
          }
          included.push(f);
          files.push(f);
          const d = parse(src).kids.find((x) => x.tag);
          all(d, m2, s2);
          got.push(d);
          lift(node, d.attrs);
          files.pop();
        }
        i = quiet(L, i);
        const put = got.flatMap((d) => d.kids);
        L.splice(i, 1, ...put);
        i += put.length;
      } else if (n.tag === 'xacro:property') {
        i = quiet(L, i);
        property(n, sym);
        L.splice(i, 1);
      } else if (n.tag === 'xacro:macro') {
        i = quiet(L, i);
        let [name] = attrs(n, ['name'], ['params']);
        if (name === 'call') throw fail("Invalid use of macro name 'call'");
        if (name.includes('.'))
          throw fail(`macro names must not contain '.' (reserved for namespaces): ${name}`);
        if (name.startsWith('xacro:')) {
          warn(`warning: macro names must not contain prefix 'xacro:': ${name}`);
          name = name.slice(6);
        }
        const ps = params(n.attrs.params || '');
        const body = el(
          n.tag,
          Object.fromEntries(Object.entries(n.attrs).filter(([k]) => k.startsWith('xmlns:'))),
          n.kids,
        );
        mac.m.set(name, { name, body, params: ps, file: files.at(-1) });
        L.splice(i, 1);
      } else if (n.tag === 'xacro:arg') {
        const [name, def] = attrs(n, ['name', 'default']);
        const k = show(text(name, sym));
        if (!(k in arg)) arg[k] = show(text(def, sym));
        i = quiet(L, i);
        L.splice(i, 1);
      } else if (n.tag === 'xacro:element') {
        const name = show(
          text(
            n.attrs['xacro:name'] ??
              (() => {
                throw fail("xacro:element: missing attribute 'xacro:name'");
              })(),
            sym,
          ),
        );
        if (!name) throw fail('xacro:element: empty name');
        if (!/^[A-Za-z_:][\w.:-]*$/.test(name)) throw fail(`xacro:element: invalid element name: ${name}`);
        delete n.attrs['xacro:name'];
        n.tag = name;
      } else if (n.tag === 'xacro:attribute') {
        const [name, v] = attrs(n, ['name', 'value']).map((x) => show(text(x, sym)));
        if (!name) throw fail('xacro:attribute: empty name');
        if (!/^[A-Za-z_:][\w.:-]*$/.test(name))
          throw fail(`xacro:attribute: invalid attribute name: ${name}`);
        node.attrs[name] = v;
        L.splice(i, 1);
      } else if (n.tag === 'xacro:if' || n.tag === 'xacro:unless') {
        i = quiet(L, i);
        const [c] = attrs(n, ['value']);
        let keep = bool(text(c, sym), c);
        if (n.tag === 'xacro:unless') keep = !keep;
        if (keep) {
          all(n, mac, sym);
          L.splice(i, 1, ...n.kids);
          i += n.kids.length;
        } else L.splice(i, 1);
      } else if (n.tag.startsWith('xacro:')) i = call(n, L, i, node, mac, sym);
      else {
        all(n, mac, sym);
        i++;
      }
    }
  }
  function property(n, t) {
    let [name, value, def, remove, scope, lazy] = attrs(
      n,
      ['name'],
      ['value', 'default', 'remove', 'scope', 'lazy_eval'],
    );
    name = show(text(name, t));
    if (!NAME.test(name) || WORDS.has(name))
      throw fail(`Property names must be valid python identifiers: ${name}`);
    if (name.startsWith('__')) throw fail(`Property names must not start with double underscore:${name}`);
    const rm = remove !== undefined && bool(text(remove, t), remove);
    if ((value !== undefined) + (def !== undefined) + rm > 1)
      throw fail(`Property attributes default, value, and remove are mutually exclusive: ${name}`);
    if (rm && t.has(name)) {
      for (let p = t; p; p = p.parent) {
        p.m.delete(name);
        p.lazy.delete(name);
      }
      return;
    }
    if (def !== undefined) {
      if (scope !== undefined)
        warn(`warning: ${name}: default property value can only be defined on local scope`);
      if (t.has(name)) return;
      value = def;
    }
    if (value === undefined) {
      name = `**${name}`;
      value = n;
    }
    let late = lazy === undefined || bool(text(lazy, t), lazy);
    let to = t;
    if (scope === 'global') {
      to = t.top();
      late = false;
    } else if (scope === 'parent') {
      if (!t.parent) {
        warn(`warning: ${name}: no parent scope at global scope `);
        return;
      }
      to = t.parent;
      late = false;
      while (to.ns && to.parent) to = to.parent;
    }
    if (!late && typeof value === 'string') value = text(value, t);
    if (typeof value === 'object') to.m.set(name, value);
    else set(to, name, value, late);
  }
  const where = (e) => {
    const L = [];
    let msg = 'when instantiating macro:';
    for (const m of [...macros].reverse()) {
      L.push(`${msg} ${m.name} (${m.file})`);
      msg = 'instantiated from:';
    }
    msg = macros.length ? 'in file:' : 'when processing file:';
    for (const f of [...files].reverse()) {
      L.push(`${msg} ${f}`);
      msg = 'included from:';
    }
    return Object.assign(e, { where: L.join('\n') });
  };
  try {
    const doc = parse(load(path));
    const rootEl = doc.kids.find((x) => x.tag);
    all(rootEl, new Table(), new Table());
    const eq = '='.repeat(83);
    const head = [
      ` ${eq} `,
      ` |    This document was autogenerated by xacro from ${path.replace(/-+/g, '-').padEnd(30)} | `,
      ` |    EDITING THIS FILE BY HAND IS NOT RECOMMENDED  ${''.padEnd(30)} | `,
      ` ${eq} `,
    ];
    return {
      xml: `<?xml version="1.0" ?>\n${head.map((c) => `<!--${c}-->\n`).join('')}${doc.kids.map((k) => write(k)).join('')}`,
      included,
    };
  } catch (e) {
    if (e instanceof ParseError) throw where(new XacroError(`XML parsing error: ${e.message}`));
    if (e instanceof XacroError) throw where(e);
    throw e;
  }
}

// ---- the command ----
export async function xacroCommand(p) {
  const a = p.argv.slice(1);
  const args = {};
  const pos = [];
  let out = null;
  let deps = false;
  let quiet = false;
  if (a.includes('-h') || a.includes('--help')) {
    p.line(
      'Usage: xacro [options] <input>\n\nOptions:\n  -h, --help         show this help message and exit\n  -o FILE            write output to FILE instead of stdout\n  --deps             print file dependencies\n  -q                 quiet operation, suppressing warnings\n  -v                 increase verbosity\n\nValues for <xacro:arg> are given as name:=value.',
    );
    return 0;
  }
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    if (x.includes(':=')) {
      const k = x.indexOf(':=');
      args[x.slice(0, k).trim()] = x.slice(k + 2).trim();
    } else if (x === '-o') out = a[++i];
    else if (x === '--deps') deps = true;
    else if (x === '-q') quiet = true;
    else if (/^(-i|--inorder|-v+)$/.test(x)) continue;
    else if (x.startsWith('-')) {
      p.err(`Usage: xacro [options] <input>\n\nxacro: error: no such option: ${x}\n`);
      return 2;
    } else pos.push(x);
  }
  if (pos.length !== 1) {
    p.err('Usage: xacro [options] <input>\n\nxacro: error: expected exactly one input file as argument\n');
    return 2;
  }
  const read = (f) => {
    const q = p.fs.abs(f, p.cwd);
    return p.fs.isFile(q) ? p.fs.read(q) : null;
  };
  const find = (n) => p.sys.findPackage(p.env, n, p.fs)?.share || null;
  const list = (g) => {
    const d = p.fs.abs(dirname(g), p.cwd);
    const re = new RegExp(
      `^${g
        .split('/')
        .at(-1)
        .replace(/[.+^$()|{}\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')}$`,
    );
    return p.fs.isDir(d)
      ? p.fs
          .ls(d)
          .filter((f) => re.test(f))
          .map((f) => `${dirname(g)}/${f}`)
      : [];
  };
  try {
    const r = xacro(pos[0], {
      read,
      find,
      list,
      env: p.env,
      cwd: p.cwd,
      args,
      warn: (m) => {
        if (!quiet) p.err(`${m}\n`);
      },
    });
    const text = deps ? r.included.filter((x, i, l) => l.indexOf(x) === i).join(' ') : r.xml;
    if (out) p.fs.write(p.fs.abs(out, p.cwd), text);
    else p.out(text);
    return 0;
  } catch (e) {
    if (!(e instanceof XacroError)) throw e;
    p.err(
      `\x1b[31m${/^XML parsing/.test(e.message) ? '' : 'error: '}${e.message}\x1b[0m\n${e.where}\n${/XML parsing/.test(e.message) ? '\nCheck that:\n - Your XML is well-formed\n - You have the xacro xmlns declaration: xmlns:xacro="http://www.ros.org/wiki/xacro"\n' : ''}`,
    );
    return 2;
  }
}
void repr;
void plain;
