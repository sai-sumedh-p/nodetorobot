// Evaluates Python expressions: `ros2 topic echo --filter "m.data > 3"`,
// PythonExpression in launch files, and ${...} in Xacro. Integers are BigInt
// and floats are numbers, so 2 * 0.5 prints as 1.0 and 4 // 2 as 2.
import { pyFloat, pyStr } from './util.js';

export class PyError extends Error {
  constructor(type, message) {
    super(message);
    this.type = type;
  }
}
const err = (t, m) => {
  throw new PyError(t, m);
};
const OPS = [
  '**',
  '//',
  '<=',
  '>=',
  '==',
  '!=',
  '<<',
  '>>',
  '+',
  '-',
  '*',
  '/',
  '%',
  '<',
  '>',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  ',',
  ':',
  '.',
  '&',
  '|',
  '^',
  '~',
  '=',
];

function lex(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (/\s/.test(s[i])) {
      i++;
      continue;
    }
    let m;
    if ((m = /^(\d[\d_]*\.?\d*|\.\d+)([eE][-+]?\d+)?/.exec(s.slice(i)))) {
      const t = m[0].replace(/_/g, '');
      out.push({ k: 'num', v: /^\d+$/.test(t) ? BigInt(t) : Number(t) });
      i += m[0].length;
      continue;
    }
    if ((m = /^[A-Za-z_]\w*/.exec(s.slice(i)))) {
      if (/^[rRbBuU]$/.test(m[0]) && /['"]/.test(s[i + 1] || '')) {
        i++;
        continue;
      }
      out.push({ k: 'name', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (s[i] === "'" || s[i] === '"') {
      const q = s[i];
      let v = '';
      i++;
      while (i < s.length && s[i] !== q) {
        if (s[i] === '\\') {
          i++;
          v += { n: '\n', t: '\t' }[s[i]] ?? s[i];
        } else v += s[i];
        i++;
      }
      if (i >= s.length) err('SyntaxError', 'unterminated string literal');
      i++;
      out.push({ k: 'str', v });
      continue;
    }
    const o = OPS.find((x) => s.startsWith(x, i));
    if (!o) err('SyntaxError', 'invalid syntax');
    out.push({ k: 'op', v: o });
    i += o.length;
  }
  out.push({ k: 'end' });
  return out;
}

export const typeName = (v) =>
  v === null || v === undefined
    ? 'NoneType'
    : typeof v === 'boolean'
      ? 'bool'
      : typeof v === 'bigint'
        ? 'int'
        : typeof v === 'number'
          ? 'float'
          : typeof v === 'string'
            ? 'str'
            : typeof v === 'function'
              ? 'function'
              : Array.isArray(v)
                ? 'list'
                : v instanceof Map || Object.getPrototypeOf(v) === Object.prototype
                  ? 'dict'
                  : 'object';
export const truth = (v) =>
  v === null || v === undefined || v === false
    ? false
    : typeof v === 'bigint'
      ? v !== 0n
      : typeof v === 'number'
        ? v !== 0
        : typeof v === 'string' || Array.isArray(v)
          ? v.length > 0
          : typeOf(v) === 'dict'
            ? Object.keys(v).length > 0
            : true;
const typeOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? 'dict' : typeName(v));
// How print() shows a value, and how it looks inside a list.
export const show = (v) => (typeof v === 'string' ? v : repr(v));
export const repr = (v) =>
  v === null || v === undefined
    ? 'None'
    : typeof v === 'boolean'
      ? v
        ? 'True'
        : 'False'
      : typeof v === 'bigint'
        ? String(v)
        : typeof v === 'number'
          ? pyFloat(v)
          : typeof v === 'string'
            ? pyStr(v)
            : Array.isArray(v)
              ? `[${v.map(repr).join(', ')}]`
              : typeof v === 'function'
                ? '<function>'
                : `{${Object.entries(v)
                    .map(([k, x]) => `${pyStr(k)}: ${repr(x)}`)
                    .join(', ')}}`;
const num = (v) => typeof v === 'bigint' || typeof v === 'number' || typeof v === 'boolean';
const up = (v) => (typeof v === 'boolean' ? BigInt(v) : v);
const same = (a, b) =>
  num(a) && num(b)
    ? Number(up(a)) === Number(up(b))
    : Array.isArray(a) && Array.isArray(b)
      ? a.length === b.length && a.every((x, i) => same(x, b[i]))
      : a === b;

function bin(op, a, b) {
  if (op === '+' && typeof a === 'string' && typeof b === 'string') return a + b;
  if (op === '+' && Array.isArray(a) && Array.isArray(b)) return [...a, ...b];
  if (op === '*' && (typeof a === 'string' || Array.isArray(a)) && typeof b === 'bigint')
    return typeof a === 'string'
      ? a.repeat(Math.max(0, Number(b)))
      : Array.from({ length: Math.max(0, Number(b)) }, () => a).flat();
  if (op === '*' && (typeof a === 'string' || Array.isArray(a)) && typeof b === 'number')
    err('TypeError', "can't multiply sequence by non-int of type 'float'");
  if (op === '%' && typeof a === 'string') {
    const l = Array.isArray(b) ? [...b] : [b];
    return a.replace(/%(-?\d*(?:\.(\d+))?)([sdfg%])/g, (_, w, d, c) =>
      c === '%'
        ? '%'
        : c === 'f'
          ? Number(l.shift()).toFixed(d ?? 6)
          : c === 'd'
            ? String(Math.trunc(Number(l.shift())))
            : show(l.shift()),
    );
  }
  if (!num(a) || !num(b)) {
    if (op === '+' && typeof a === 'string')
      err('TypeError', `can only concatenate str (not "${typeName(b)}") to str`);
    err(
      'TypeError',
      `unsupported operand type(s) for ${op === '**' ? '** or pow()' : op}: '${typeName(a)}' and '${typeName(b)}'`,
    );
  }
  a = up(a);
  b = up(b);
  const int = typeof a === 'bigint' && typeof b === 'bigint';
  if ((op === '/' || op === '//' || op === '%') && Number(b) === 0)
    err('ZeroDivisionError', op === '/' && !int ? 'float division by zero' : 'division by zero');
  if (int) {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return Number(a) / Number(b);
    if (op === '**') return b < 0n ? Number(a) ** Number(b) : a ** b;
    const m = ((a % b) + b) % b;
    if (op === '%') return m;
    if (op === '//') return (a - m) / b;
    if (op === '&') return a & b;
    if (op === '|') return a | b;
    if (op === '^') return a ^ b;
    if (op === '<<') return a << b;
    if (op === '>>') return a >> b;
  }
  const x = Number(a);
  const y = Number(b);
  if (op === '+') return x + y;
  if (op === '-') return x - y;
  if (op === '*') return x * y;
  if (op === '/') return x / y;
  if (op === '**') return x ** y;
  if (op === '%') return x - y * Math.floor(x / y);
  if (op === '//') return Math.floor(x / y);
  return err('TypeError', `unsupported operand type(s) for ${op}: 'float' and 'float'`);
}
function cmp(op, a, b) {
  if (op === '==') return same(a, b);
  if (op === '!=') return !same(a, b);
  if (op === 'is') return a === b;
  if (op === 'is not') return a !== b;
  if (op === 'in' || op === 'not in') {
    const r =
      typeof b === 'string'
        ? b.includes(a)
        : Array.isArray(b)
          ? b.some((x) => same(x, a))
          : b && typeof b === 'object'
            ? a in b
            : err('TypeError', `argument of type '${typeName(b)}' is not iterable`);
    return op === 'in' ? r : !r;
  }
  if (!(num(a) && num(b)) && !(typeof a === 'string' && typeof b === 'string'))
    err('TypeError', `'${op}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`);
  if (num(a)) {
    a = Number(up(a));
    b = Number(up(b));
  }
  return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b;
}
const METHODS = {
  str: {
    lower: (s) => s.toLowerCase(),
    upper: (s) => s.toUpperCase(),
    strip: (s) => s.trim(),
    split: (s, d) => (d === undefined ? s.trim().split(/\s+/) : s.split(d)),
    startswith: (s, x) => s.startsWith(x),
    endswith: (s, x) => s.endsWith(x),
    replace: (s, a, b) => s.split(a).join(b),
    join: (s, l) => l.join(s),
    find: (s, x) => BigInt(s.indexOf(x)),
    format: (s, ...a) => {
      let i = 0;
      return s.replace(/\{(\d*)(?::[^}]*)?\}/g, (_, n) => show(a[n === '' ? i++ : Number(n)]));
    },
  },
  dict: {
    keys: (d) => Object.keys(d),
    values: (d) => Object.values(d),
    items: (d) => Object.entries(d),
    get: (d, k, x = null) => (k in d ? d[k] : x),
  },
  list: {
    index: (l, x) => BigInt(l.findIndex((y) => same(x, y))),
    count: (l, x) => BigInt(l.filter((y) => same(x, y)).length),
  },
};
const f1 = (n) => (x) => Math[n](Number(up(x)));
export const MATH = {
  pi: Math.PI,
  e: Math.E,
  tau: 2 * Math.PI,
  inf: Infinity,
  sin: f1('sin'),
  cos: f1('cos'),
  tan: f1('tan'),
  asin: f1('asin'),
  acos: f1('acos'),
  atan: f1('atan'),
  atan2: (y, x) => Math.atan2(Number(y), Number(x)),
  sqrt: (x) => (Number(x) < 0 ? err('ValueError', 'math domain error') : Math.sqrt(Number(x))),
  exp: f1('exp'),
  log: f1('log'),
  hypot: (...a) => Math.hypot(...a.map(Number)),
  radians: (x) => (Number(x) * Math.PI) / 180,
  degrees: (x) => (Number(x) * 180) / Math.PI,
  floor: (x) => BigInt(Math.floor(Number(x))),
  ceil: (x) => BigInt(Math.ceil(Number(x))),
  fabs: f1('abs'),
  pow: (x, y) => Number(x) ** Number(y),
  copysign: (x, y) => Math.abs(Number(x)) * (Number(y) < 0 || Object.is(Number(y), -0) ? -1 : 1),
};
const best = (a, ok) => {
  const l = a.length === 1 && Array.isArray(a[0]) ? a[0] : a;
  if (!l.length) err('ValueError', 'arg is an empty sequence');
  return l.reduce((x, y) => (ok(Number(y), Number(x)) ? y : x));
};
export const BUILTINS = {
  abs: (x) => (typeof x === 'bigint' ? (x < 0n ? -x : x) : Math.abs(Number(x))),
  len: (x) =>
    x === null || x === undefined || num(x)
      ? err('TypeError', `object of type '${typeName(x)}' has no len()`)
      : BigInt(typeof x === 'string' || Array.isArray(x) ? x.length : Object.keys(x).length),
  min: (...a) => best(a, (y, x) => y < x),
  max: (...a) => best(a, (y, x) => y > x),
  sum: (l) => l.reduce((a, b) => bin('+', a, b), 0n),
  str: show,
  bool: truth,
  any: (l) => l.some(truth),
  all: (l) => l.every(truth),
  sorted: (l) => [...l].sort((a, b) => (cmp('<', a, b) ? -1 : 1)),
  list: (l = []) => (Array.isArray(l) ? [...l] : typeof l === 'string' ? [...l] : Object.keys(l)),
  dict: Object.assign((kw, d = {}) => ({ ...d, ...kw }), { kw: true }),
  int: (x) => {
    if (typeof x === 'string') {
      if (!/^\s*[-+]?\d+\s*$/.test(x))
        err('ValueError', `invalid literal for int() with base 10: ${pyStr(x)}`);
      return BigInt(x.trim().replace(/^\+/, ''));
    }
    return typeof x === 'bigint' ? x : BigInt(Math.trunc(Number(x)));
  },
  float: (x) => {
    if (typeof x === 'string') {
      const n = Number(x.trim());
      if (x.trim() === '' || Number.isNaN(n))
        err('ValueError', `could not convert string to float: ${pyStr(x)}`);
      return n;
    }
    return Number(up(x));
  },
  round: (x, n) => {
    if (typeof x === 'bigint') return x;
    const p = 10 ** Number(n ?? 0);
    const y = x * p;
    const f = Math.floor(y);
    const r = Math.abs(y - f - 0.5) < 1e-12 ? (f % 2 === 0 ? f : f + 1) : Math.round(y);
    return n === undefined ? BigInt(r) : r / p;
  },
  range: (...a) => {
    const [s, e, d] = a.length === 1 ? [0, Number(a[0]), 1] : [Number(a[0]), Number(a[1]), Number(a[2] ?? 1)];
    const o = [];
    for (let i = s; d > 0 ? i < e : i > e; i += d) o.push(BigInt(i));
    return o;
  },
};

// env: an object of names, or a function that looks one up (undefined: not known).
export function evaluate(src, env = {}, { builtins = true } = {}) {
  const t = lex(String(src));
  let i = 0;
  const look = typeof env === 'function' ? env : (n) => env[n];
  let live = true; // false in the part of and, or, if that is skipped
  const is = (v, k = 'op') => t[i].k === k && t[i].v === v;
  const eat = (v, k) => is(v, k) && (i++, true);
  const need = (v) => {
    if (!eat(v))
      err(
        'SyntaxError',
        t[i].k === 'end' && /[)\]}]/.test(v)
          ? `'${{ ')': '(', ']': '[', '}': '{' }[v]}' was never closed`
          : 'invalid syntax',
      );
  };
  const quiet = (f) => {
    const w = live;
    live = false;
    try {
      return f();
    } finally {
      live = w;
    }
  };
  const L = (ops, next) => () => {
    let a = next();
    while (t[i].k === 'op' && ops.includes(t[i].v)) {
      const op = t[i++].v;
      const b = next();
      if (live) a = bin(op, a, b);
    }
    return a;
  };
  const atom = () => {
    const x = t[i++];
    if (x.k === 'num') return x.v;
    if (x.k === 'str') {
      let s = x.v;
      while (t[i].k === 'str') s += t[i++].v;
      return s;
    }
    if (x.k === 'name') {
      if (x.v === 'True') return true;
      if (x.v === 'False') return false;
      if (x.v === 'None') return null;
      const v = look(x.v);
      if (v !== undefined) return v;
      if (builtins && x.v in BUILTINS) return BUILTINS[x.v];
      if (builtins && x.v === 'math') return MATH;
      if (!live) return null;
      return err('NameError', `name '${x.v}' is not defined`);
    }
    if (x.v === '(') {
      if (eat(')')) return [];
      const v = expr();
      if (is(',')) {
        const l = [v];
        while (eat(',')) {
          if (is(')')) break;
          l.push(expr());
        }
        need(')');
        return l;
      }
      need(')');
      return v;
    }
    if (x.v === '[') {
      const l = [];
      while (!is(']')) {
        l.push(expr());
        if (!eat(',')) break;
      }
      need(']');
      return l;
    }
    if (x.v === '{') {
      const d = {};
      while (!is('}')) {
        const k = expr();
        need(':');
        d[show(k)] = expr();
        if (!eat(',')) break;
      }
      need('}');
      return d;
    }
    return err('SyntaxError', 'invalid syntax');
  };
  const post = () => {
    let v = atom();
    for (;;) {
      if (eat('.')) {
        const n = t[i++];
        if (n.k !== 'name') err('SyntaxError', 'invalid syntax');
        if (!live) continue;
        const ty = typeOf(v);
        const own = v && typeof v === 'object' && !Array.isArray(v) && n.v in v;
        if (own) v = v[n.v];
        else if (METHODS[ty]?.[n.v]) {
          const self = v;
          const f = METHODS[ty][n.v];
          v = (...a) => f(self, ...a);
        } else err('AttributeError', `'${v?.pyType || typeName(v)}' object has no attribute '${n.v}'`);
      } else if (eat('(')) {
        const a = [];
        const kw = {};
        while (!is(')')) {
          let k = null;
          if (t[i].k === 'name' && t[i + 1].k === 'op' && t[i + 1].v === '=') {
            k = t[i].v;
            i += 2;
          }
          const x = expr();
          if (k) kw[k] = x;
          else a.push(x);
          if (!eat(',')) break;
        }
        need(')');
        if (!live) continue;
        if (typeof v !== 'function') err('TypeError', `'${typeName(v)}' object is not callable`);
        v = v.kw ? v(kw, ...a) : v(...a, ...Object.values(kw));
      } else if (eat('[')) {
        let a = is(':') ? null : expr();
        if (eat(':')) {
          const b = is(']') ? null : expr();
          need(']');
          if (live) {
            v = v.slice(a === null ? 0 : Number(a), b === null ? undefined : Number(b));
          }
          continue;
        }
        need(']');
        if (!live) continue;
        if (num(a) && (Array.isArray(v) || typeof v === 'string' || ArrayBuffer.isView(v))) {
          let k = Number(a);
          if (k < 0) k += v.length;
          if (k >= v.length || k < 0) err('IndexError', 'list index out of range');
          v = v[k];
        } else {
          a = show(a);
          if (!v || typeof v !== 'object' || !(a in v)) err('KeyError', pyStr(a));
          v = v[a];
        }
      } else return v;
    }
  };
  const power = () => {
    const a = post();
    if (eat('**')) {
      const b = unary();
      return live ? bin('**', a, b) : a;
    }
    return a;
  };
  const unary = () => {
    if (eat('-')) {
      const v = unary();
      if (!live) return v;
      return num(v) ? -up(v) : err('TypeError', `bad operand type for unary -: '${typeName(v)}'`);
    }
    if (eat('+')) return unary();
    if (eat('~')) return ~up(unary());
    return power();
  };
  const arith = L(['|'], L(['^'], L(['&'], L(['<<', '>>'], L(['+', '-'], L(['*', '/', '//', '%'], unary))))));
  const compare = () => {
    let a = arith();
    let r;
    for (;;) {
      let op = null;
      if (t[i].k === 'op' && ['<', '<=', '>', '>=', '==', '!='].includes(t[i].v)) op = t[i++].v;
      else if (is('in', 'name')) {
        i++;
        op = 'in';
      } else if (is('not', 'name') && t[i + 1].v === 'in') {
        i += 2;
        op = 'not in';
      } else if (is('is', 'name')) {
        i++;
        op = eat('not', 'name') ? 'is not' : 'is';
      }
      if (!op) return r === undefined ? a : r;
      const b = r === false ? quiet(arith) : arith();
      if (live && r !== false) r = cmp(op, a, b);
      else if (!live) r = false;
      a = b;
    }
  };
  const not = () => (eat('not', 'name') ? !truth(not()) : compare());
  const and = () => {
    let a = not();
    while (eat('and', 'name')) a = truth(a) ? not() : (quiet(not), a);
    return a;
  };
  const or = () => {
    let a = and();
    while (eat('or', 'name')) a = truth(a) ? (quiet(and), a) : and();
    return a;
  };
  function expr() {
    const at = i;
    const a = quietTry(or);
    if (!eat('if', 'name')) {
      if (a.e) throw a.e;
      return a.v;
    }
    const c = or();
    if (!eat('else', 'name')) err('SyntaxError', "expected 'else' after 'if' expression");
    if (truth(c)) {
      if (a.e) throw a.e;
      const end = (quiet(expr), i);
      i = at;
      const v = or();
      i = end;
      return v;
    }
    return expr();
  }
  // `x if c else y`: an error in x only counts when x is used.
  function quietTry(f) {
    const at = i;
    try {
      return { v: f() };
    } catch (e) {
      if (!(e instanceof PyError) || e.type === 'SyntaxError') throw e;
      i = at;
      quiet(f);
      return { e };
    }
  }
  const v = expr();
  if (t[i].k !== 'end') err('SyntaxError', 'invalid syntax');
  return v;
}
// A message, seen the way Python code sees it: whole numbers are int.
export function pyMessage(T, full, m) {
  const o = {};
  Object.defineProperty(o, 'pyType', { value: full.split('/').at(-1) });
  const one = (f, x) =>
    typeof x === 'object' && x !== null
      ? pyMessage(T, f.type, x)
      : typeof x === 'number' && !/float/.test(f.type)
        ? BigInt(Math.trunc(x))
        : x;
  for (const f of T.get(full).fields)
    o[f.name] = f.arr ? Array.from(m[f.name], (x) => one(f, x)) : one(f, m[f.name]);
  return o;
}
