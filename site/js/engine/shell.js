// A bash-like shell: quoting, variables, pipes, redirection, globs, jobs,
// command substitution, arithmetic, loops, conditions, functions and scripts.
import { Interrupt, Pipe, Proc, runProgram } from './proc.js';
import { FsError, globRe } from './vfs.js';
import { nearest } from './util.js';

export class SyntaxErr extends Error {
  constructor(m, more = false) {
    super(m);
    this.more = more;
  }
}
// break, continue, return and exit travel up as exceptions.
class Flow extends Error {
  constructor(kind, n) {
    super(kind);
    this.kind = kind;
    this.n = n;
  }
}
export const flow = (kind, n) => {
  throw new Flow(kind, n);
};

// ---- words and operators ----
// A word is a list of pieces { s, q }: q 0 is bare text, 1 is literal text
// (single quotes or a backslash), 2 is text in double quotes.
const OPS =
  /^(<<<|<<-|<<|\d?>&\d|\d?<&\d|&>>|&>|[12]>>|[12]>\||[12]>|>>|>\||;;&|;;|;&|&&|\|\||\|&|[|&;<>()])/;

function lex(src) {
  const out = [];
  let i = 0;
  let word = null;
  let from = 0;
  const here = [];
  const push = (s, q) => {
    if (!word) {
      word = [];
      from = i;
    }
    const l = word[word.length - 1];
    if (l && l.q === q) l.s += s;
    else word.push({ s, q });
  };
  const flush = () => {
    if (word) {
      out.push({ w: word, raw: src.slice(from, i) });
      word = null;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      if (i + 1 >= src.length) throw new SyntaxErr('unexpected end of file', true);
      if (src[i + 1] === '\n') {
        i += 2;
        continue;
      }
      push(src[i + 1], 1);
      i += 2;
      continue;
    }
    if (c === '$' && src[i + 1] === "'") {
      let j = i + 2;
      let s = '';
      while (j < src.length && src[j] !== "'") {
        if (src[j] === '\\') {
          const [t, n] = escape(src, j);
          s += t;
          j += n;
        } else s += src[j++];
      }
      if (j >= src.length) throw new SyntaxErr("unexpected EOF while looking for matching `''", true);
      push(s, 1);
      i = j + 1;
      continue;
    }
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      if (j < 0) throw new SyntaxErr("unexpected EOF while looking for matching `''", true);
      push(src.slice(i + 1, j), 1);
      i = j + 1;
      continue;
    }
    if (c === '"') {
      push('', 2);
      const [bits, end] = quoted(src, i + 1, '"');
      for (const b of bits) push(b.s, b.q);
      i = end + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const e = closeParen(src, i + 1);
      push(src.slice(i, e + 1), 0);
      i = e + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '{') {
      const e = closeBrace(src, i + 1);
      push(src.slice(i, e + 1), 0);
      i = e + 1;
      continue;
    }
    if (c === '`') {
      const j = src.indexOf('`', i + 1);
      if (j < 0) throw new SyntaxErr("unexpected EOF while looking for matching ``'", true);
      push(`$(${src.slice(i + 1, j)})`, 0);
      i = j + 1;
      continue;
    }
    if (c === '#' && !word) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ op: '\n' });
      i++;
      for (const h of here.splice(0)) {
        const lines = [];
        let done = false;
        while (i < src.length) {
          let j = src.indexOf('\n', i);
          if (j < 0) j = src.length;
          let l = src.slice(i, j);
          i = j + 1;
          if (h.tabs) l = l.replace(/^\t+/, '');
          if (l === h.end) {
            done = true;
            break;
          }
          lines.push(l);
        }
        if (!done) throw new SyntaxErr('here-document', true);
        const text = lines.length ? `${lines.join('\n')}\n` : '';
        h.tok.here = h.plain ? [{ s: text, q: 1 }] : quoted(text, 0, null)[0];
      }
      continue;
    }
    if (/\s/.test(c)) {
      flush();
      i++;
      continue;
    }
    // name=( a b c ) is an array
    if (c === '(' && word?.length === 1 && word[0].q === 0 && /^[A-Za-z_]\w*\+?=$/.test(word[0].s)) {
      const e = closeParen(src, i);
      const name = word[0].s;
      const items = lex(src.slice(i + 1, e))
        .filter((t) => t.w)
        .map((t) => t.w);
      i = e + 1;
      out.push({ arr: name.replace(/\+?=$/, ''), add: name.includes('+'), items, raw: src.slice(from, i) });
      word = null;
      continue;
    }
    if (c === '(' && src[i + 1] === '(' && !word && commandPlace(out)) {
      const e = closeParen(src, i);
      if (src[e - 1] === ')') {
        out.push({ op: '((', expr: src.slice(i + 2, e - 1) });
        i = e + 1;
        continue;
      }
    }
    const op = OPS.exec(src.slice(i, i + 5));
    if (op && !(/^\d/.test(op[0]) && word)) {
      flush();
      const tok = { op: op[0] };
      out.push(tok);
      i += op[0].length;
      if (/^<<-?$/.test(op[0])) {
        const m = /^\s*(['"]?)([\w.-]+)\1/.exec(src.slice(i));
        if (!m) throw new SyntaxErr("syntax error near unexpected token `newline'");
        out.push({ w: [{ s: m[2], q: 1 }], raw: m[2] });
        i += m[0].length;
        here.push({ end: m[2], tok, plain: !!m[1], tabs: op[0] === '<<-' });
      }
      continue;
    }
    push(c, 0);
    i++;
  }
  flush();
  if (here.length) throw new SyntaxErr('here-document', true);
  return out;
}
const commandPlace = (out) => {
  const l = out.at(-1);
  return !l || l.op || ['if', 'while', 'until', 'do', 'then', 'else', 'elif', '!', 'for'].includes(l.raw);
};

// Text inside double quotes, up to `end`: \$ and \" are literal, $ stays live.
function quoted(src, i, end) {
  const out = [];
  let s = '';
  const put = () => {
    out.push({ s, q: 2 });
    s = '';
  };
  while (i < src.length && src[i] !== end) {
    if (src[i] === '\\' && (end ? /["\\$`\n]/ : /[\\$`\n]/).test(src[i + 1] || '')) {
      if (src[i + 1] === '$' || src[i + 1] === '`') {
        put();
        out.push({ s: src[i + 1], q: 1 });
      } else if (src[i + 1] !== '\n') s += src[i + 1];
      i += 2;
    } else if (src.startsWith('$(', i)) {
      const e = closeParen(src, i + 1);
      s += src.slice(i, e + 1);
      i = e + 1;
    } else if (src.startsWith('${', i)) {
      const e = closeBrace(src, i + 1);
      s += src.slice(i, e + 1);
      i = e + 1;
    } else if (src[i] === '`') {
      const e = src.indexOf('`', i + 1);
      if (e < 0) throw new SyntaxErr("unexpected EOF while looking for matching ``'", true);
      s += `$(${src.slice(i + 1, e)})`;
      i = e + 1;
    } else s += src[i++];
  }
  if (end && i >= src.length) throw new SyntaxErr('unexpected EOF while looking for matching `"\'', true);
  put();
  return [out, i];
}
export function escape(src, i) {
  const c = src[i + 1];
  const simple = {
    n: '\n',
    t: '\t',
    r: '\r',
    a: '\x07',
    b: '\b',
    e: '\x1b',
    E: '\x1b',
    f: '\f',
    v: '\v',
    '\\': '\\',
    "'": "'",
    '"': '"',
  }[c];
  if (simple) return [simple, 2];
  let m = /^\\0?([0-7]{1,3})/.exec(src.slice(i, i + 5));
  if (m) return [String.fromCharCode(parseInt(m[1], 8)), m[0].length];
  m = /^\\x([0-9a-fA-F]{1,2})/.exec(src.slice(i, i + 4));
  if (m) return [String.fromCharCode(parseInt(m[1], 16)), m[0].length];
  return [`\\${c ?? ''}`, 2];
}
function skipQuote(s, i) {
  if (s[i] === '\\') return i + 1;
  if (s[i] === "'") {
    const j = s.indexOf("'", i + 1);
    return j < 0 ? s.length : j;
  }
  if (s[i] === '"') {
    let j = i + 1;
    while (j < s.length && s[j] !== '"') {
      if (s[j] === '\\') j++;
      else if (s.startsWith('$(', j)) j = closeParen(s, j + 1);
      j++;
    }
    return j;
  }
  return i;
}
function closeParen(s, i) {
  let d = 0;
  for (; i < s.length; i++) {
    const j = skipQuote(s, i);
    if (j !== i) {
      i = j;
      continue;
    }
    if (s[i] === '(') d++;
    else if (s[i] === ')' && --d === 0) return i;
  }
  throw new SyntaxErr("unexpected EOF while looking for matching `)'", true);
}
function closeBrace(s, i) {
  let d = 0;
  for (; i < s.length; i++) {
    const j = skipQuote(s, i);
    if (j !== i) {
      i = j;
      continue;
    }
    if (s[i] === '{') d++;
    else if (s[i] === '}' && --d === 0) return i;
  }
  throw new SyntaxErr("unexpected EOF while looking for matching `}'", true);
}

// ---- grammar ----
const CLOSERS = new Set(['then', 'else', 'elif', 'fi', 'do', 'done', 'esac', '}']);
class Parser {
  constructor(src) {
    this.t = lex(src);
    this.i = 0;
  }
  get tok() {
    return this.t[this.i];
  }
  is(s) {
    const t = this.tok;
    return !!t?.w && t.w.length === 1 && t.w[0].q === 0 && t.w[0].s === s;
  }
  op(...o) {
    return !!this.tok?.op && o.includes(this.tok.op);
  }
  bad() {
    const t = this.tok;
    if (!t) throw new SyntaxErr('unexpected end of file', true);
    throw new SyntaxErr(`syntax error near unexpected token \`${t.op === '\n' ? 'newline' : t.op || t.raw}'`);
  }
  need(s) {
    if (!this.is(s)) this.bad();
    this.i++;
  }
  nl() {
    while (this.op('\n')) this.i++;
  }
  skip() {
    while (this.op('\n', ';')) this.i++;
  }

  // Commands up to a closing word such as `done`, or up to `)`.
  list(stop = () => false) {
    const out = [];
    for (;;) {
      this.nl();
      if (!this.tok || stop()) return out;
      if (this.op(')', ';;', ';&', ';;&') || (this.tok.w && CLOSERS.has(this.tok.raw))) return out;
      let neg = false;
      while (this.is('!')) {
        neg = !neg;
        this.i++;
      }
      const cmds = [this.command()];
      while (this.op('|', '|&')) {
        this.i++;
        this.nl();
        if (!this.tok) throw new SyntaxErr('unexpected end of file', true);
        cmds.push(this.command());
      }
      const item = { cmds, neg, op: ';' };
      out.push(item);
      if (this.op('&&', '||')) {
        item.op = this.tok.op;
        this.i++;
        this.nl();
        if (!this.tok) throw new SyntaxErr('unexpected end of file', true);
      } else if (this.op('&')) {
        item.op = '&';
        this.i++;
      } else if (this.op(';', '\n')) this.i++;
      else if (this.tok && !this.op(')', ';;', ';&', ';;&') && !(stop() || CLOSERS.has(this.tok.raw)))
        this.bad();
    }
  }
  body(...end) {
    const l = this.list(() => end.some((e) => this.is(e)));
    if (!this.tok) throw new SyntaxErr('unexpected end of file', true);
    if (!end.some((e) => this.is(e)) || !l.length) this.bad();
    return l;
  }

  command() {
    let n;
    const t = this.tok;
    if (this.op('(')) {
      this.i++;
      const body = this.list(() => this.op(')'));
      if (!this.tok) throw new SyntaxErr('unexpected end of file', true);
      if (!this.op(')') || !body.length) this.bad();
      this.i++;
      n = { k: 'sub', body };
    } else if (this.op('((')) {
      n = { k: 'arith', src: t.expr };
      this.i++;
    } else if (this.is('{')) {
      this.i++;
      const body = this.body('}');
      this.i++;
      n = { k: 'group', body };
    } else if (this.is('if')) {
      this.i++;
      const arms = [[this.body('then'), null]];
      this.i++;
      let other = null;
      arms[0][1] = this.body('elif', 'else', 'fi');
      while (this.is('elif')) {
        this.i++;
        const c = this.body('then');
        this.i++;
        arms.push([c, this.body('elif', 'else', 'fi')]);
      }
      if (this.is('else')) {
        this.i++;
        other = this.body('fi');
      }
      this.need('fi');
      n = { k: 'if', arms, other };
    } else if (this.is('while') || this.is('until')) {
      const until = this.is('until');
      this.i++;
      const cond = this.body('do');
      this.i++;
      const body = this.body('done');
      this.i++;
      n = { k: 'while', until, cond, body };
    } else if (this.is('for')) n = this.loop();
    else if (this.is('case')) n = this.choice();
    else if (this.is('[[')) {
      this.i++;
      const expr = this.condOr();
      this.need(']]');
      n = { k: 'cond', expr };
    } else if (this.is('function')) {
      this.i++;
      const name = this.tok?.raw;
      if (!this.tok?.w) this.bad();
      this.i++;
      if (this.op('(')) {
        this.i++;
        if (!this.op(')')) this.bad();
        this.i++;
      }
      this.nl();
      return { k: 'fn', name, body: this.command() };
    } else if (
      t?.w &&
      this.t[this.i + 1]?.op === '(' &&
      this.t[this.i + 2]?.op === ')' &&
      /^[\w.-]+$/.test(t.raw)
    ) {
      this.i += 3;
      this.nl();
      if (!this.tok) throw new SyntaxErr('unexpected end of file', true);
      return { k: 'fn', name: t.raw, body: this.command() };
    } else return this.simple();
    n.redirs = [];
    while (this.redir(n.redirs));
    return n;
  }
  loop() {
    this.i++;
    if (this.op('((')) {
      const [a, b, c] = this.tok.expr.split(';');
      this.i++;
      this.skip();
      this.need('do');
      const body = this.body('done');
      this.i++;
      return { k: 'cfor', init: a, cond: b, step: c, body };
    }
    if (!this.tok) this.bad();
    if (!this.tok.w || !/^[A-Za-z_]\w*$/.test(this.tok.raw)) this.bad();
    const name = this.tok.raw;
    this.i++;
    this.nl();
    let words = null;
    if (this.is('in')) {
      this.i++;
      words = [];
      while (this.tok?.w) {
        words.push(this.tok.w);
        this.i++;
      }
      if (this.tok && !this.op(';', '\n')) this.bad();
    }
    this.skip();
    this.need('do');
    const body = this.body('done');
    this.i++;
    return { k: 'for', name, words, body };
  }
  choice() {
    this.i++;
    if (!this.tok?.w) this.bad();
    const word = this.tok.w;
    this.i++;
    this.nl();
    this.need('in');
    this.nl();
    const items = [];
    while (!this.is('esac')) {
      if (!this.tok) this.bad();
      if (this.op('(')) this.i++;
      const pats = [];
      for (;;) {
        if (!this.tok?.w) this.bad();
        pats.push(this.tok.w);
        this.i++;
        if (this.op('|')) this.i++;
        else break;
      }
      if (!this.op(')')) this.bad();
      this.i++;
      const body = this.list(() => this.is('esac'));
      items.push({ pats, body });
      if (this.op(';;', ';&', ';;&')) this.i++;
      this.nl();
    }
    this.i++;
    return { k: 'case', word, items };
  }
  // The inside of [[ ... ]].
  condOr() {
    let a = this.condAnd();
    while (this.op('||')) {
      this.i++;
      this.nl();
      a = { o: '||', a, b: this.condAnd() };
    }
    return a;
  }
  condAnd() {
    let a = this.condOne();
    while (this.op('&&')) {
      this.i++;
      this.nl();
      a = { o: '&&', a, b: this.condOne() };
    }
    return a;
  }
  condOne() {
    if (this.is('!')) {
      this.i++;
      return { o: '!', a: this.condOne() };
    }
    if (this.op('(')) {
      this.i++;
      const e = this.condOr();
      if (!this.op(')')) this.bad();
      this.i++;
      return e;
    }
    if (!this.tok?.w) this.bad();
    const a = this.tok;
    this.i++;
    if (/^-[a-zA-Z]$/.test(a.raw) && this.tok?.w && !this.is(']]')) {
      const b = this.tok.w;
      this.i++;
      return { o: a.raw, a: b };
    }
    if (this.op('<', '>') || (this.tok?.w && /^(==?|!=|=~|-(eq|ne|lt|le|gt|ge|nt|ot))$/.test(this.tok.raw))) {
      const o = this.tok.op || this.tok.raw;
      this.i++;
      if (o === '=~') {
        let raw = '';
        const w = [];
        while (this.tok && !this.is(']]') && !this.op('&&', '||')) {
          if (this.tok.w) {
            w.push(...this.tok.w);
            raw += this.tok.raw;
          } else {
            w.push({ s: this.tok.op, q: 0 });
            raw += this.tok.op;
          }
          this.i++;
        }
        return { o, a: a.w, b: w, raw };
      }
      if (!this.tok?.w) this.bad();
      const b = this.tok.w;
      this.i++;
      return { o, a: a.w, b };
    }
    return { o: '-n', a: a.w };
  }
  redir(list) {
    const o = this.tok?.op;
    if (!o || !/[<>]/.test(o)) return false;
    this.i++;
    if (/&\d$/.test(o)) {
      list.push({ op: o.replace(/^>&/, '1>&') });
      return true;
    }
    const w = this.tok;
    if (!w?.w) this.bad();
    this.i++;
    list.push({ op: o.replace(/^1>/, '>').replace(/>\|$/, '>'), word: w.w, here: this.t[this.i - 2].here });
    return true;
  }
  simple() {
    const c = { k: 'cmd', words: [], assigns: [], redirs: [] };
    for (;;) {
      const t = this.tok;
      if (!t) break;
      if (this.redir(c.redirs)) continue;
      if (t.op) {
        if (t.op === '(' && c.words.length) this.bad();
        break;
      }
      this.i++;
      if (t.arr) {
        if (c.words.length && !/^(local|declare|export|readonly)$/.test(c.words[0][0]?.s || '')) {
          this.i--;
          this.bad();
        }
        c.assigns.push([t.arr, t.items, t.add, true]);
        continue;
      }
      const a =
        !c.words.length &&
        t.w[0] &&
        t.w[0].q === 0 &&
        /^([A-Za-z_]\w*)(\[[^\]]*\])?(\+?)=([\s\S]*)$/.exec(t.w[0].s);
      if (a) c.assigns.push([a[1], [{ s: a[4], q: 0 }, ...t.w.slice(1)], !!a[3], false, a[2]?.slice(1, -1)]);
      else c.words.push(t.w);
    }
    if (!c.words.length && !c.assigns.length && !c.redirs.length) this.bad();
    return c;
  }
}
const cache = new Map();
export function parse(src) {
  const hit = cache.get(src);
  if (hit) return hit;
  const p = new Parser(src);
  const l = p.list();
  if (p.tok) p.bad();
  if (cache.size > 200) cache.clear();
  cache.set(src, l);
  return l;
}
const plain = (n) =>
  n.k === 'cmd'
    ? n.words.map((w) => w.map((p) => p.s).join('')).join(' ')
    : { sub: '( ... )', while: 'while ... done', for: 'for ... done', if: 'if ... fi' }[n.k] || n.k;

// ---- execution ----
export class Shell {
  constructor(sys, { tty = null, fs = sys.fs, host = 'laptop', user = 'kit', env } = {}) {
    this.sys = sys;
    this.tty = tty;
    this.fs = fs;
    this.host = host;
    this.user = user;
    this.cwd = user === 'root' ? '/root' : fs.home;
    this.env = env || {
      HOME: this.cwd,
      USER: user,
      SHELL: '/bin/bash',
      TERM: 'xterm-256color',
      LANG: 'en_US.UTF-8',
      PATH: '/usr/local/bin:/usr/bin:/bin',
      PWD: this.cwd,
    };
    this.vars = {}; // assigned but not exported; arrays are JavaScript arrays
    this.aliases = { ll: 'ls -alF', la: 'ls -A' };
    this.funcs = {};
    this.args = ['bash'];
    this.opts = {};
    this.history = [];
    this.status = 0;
    this.jobs = [];
    this.fg = null;
    this.depth = 0;
    this.busy = 0; // milliseconds of processor time used by loops
  }

  get prompt() {
    const home = this.env.HOME || this.fs.home;
    const p =
      this.cwd === home
        ? '~'
        : this.cwd.startsWith(`${home}/`)
          ? `~${this.cwd.slice(home.length)}`
          : this.cwd;
    const c = this.user === 'root' ? '#' : '$';
    const at = `${this.user}@${this.host}`;
    return { text: `${at}:${p}${c} `, ansi: `\x1b[1;32m${at}\x1b[0m:\x1b[1;34m${p}\x1b[0m${c} ` };
  }

  // Runs source text. io lets callers capture the output.
  async run(src, io = {}) {
    let list;
    try {
      list = parse(src);
    } catch (e) {
      if (!(e instanceof SyntaxErr)) throw e;
      this.emit(io, `bash: ${e.message}\n`, true);
      return (this.status = 2);
    }
    try {
      return await this.exec(list, io);
    } catch (e) {
      if (e instanceof Interrupt) return (this.status = e.code);
      if (!(e instanceof Flow)) throw e;
      if (e.kind === 'exit') {
        this.stop = true;
        return (this.status = e.n ?? this.status);
      }
      if (e.kind === 'return') return (this.status = e.n ?? this.status);
      this.emit(io, `bash: ${e.kind}: only meaningful in a \`for', \`while', or \`until' loop\n`, true);
      return 0;
    }
  }

  // Runs a parsed list. `cond` marks places where a failure is an answer, so
  // that `set -e` does not stop the script there.
  async exec(list, io, cond = false) {
    let skip = false;
    for (const item of list) {
      if (!skip) {
        if (item.op === '&') await this.background(item, io);
        else {
          const c = await this.pipeline(item.cmds, io, null, cond || item.neg || item.op !== ';');
          this.status = item.neg ? (c ? 0 : 1) : c;
        }
        if (this.stop) return this.status;
        if (this.opts.e && this.status && !cond && !item.neg && item.op === ';')
          throw new Flow('exit', this.status);
        if (this.status === 130) throw new Interrupt(130); // Ctrl+C ends the whole line
      }
      skip = item.op === '&&' ? this.status !== 0 : item.op === '||' ? this.status === 0 : false;
    }
    return this.status;
  }

  emit(io, s, err = false) {
    const f = (err ? io.err : io.out) || io.out;
    if (f) f(s);
    else this.tty?.write(s);
  }

  async background(item, io) {
    const job = {
      id: (this.jobs.at(-1)?.id || 0) + 1,
      text: item.cmds.map(plain).join(' | '),
      procs: [],
      state: 'Running',
    };
    this.jobs.push(job);
    const sh = item.cmds.every((c) => c.k === 'cmd') ? this : this.fork();
    if (sh !== this) sh.jobOf = job;
    const done = sh.pipeline(item.cmds, { ...io, stdin: io.stdin || textPipe(this.sys, '') }, job);
    for (let i = 0; i < 80 && !job.procs.length && !job.over; i++) await null;
    this.last = job.procs.at(-1)?.pid;
    this.emit(io, `[${job.id}] ${this.last ?? ''}\n`);
    this.watch(job, done);
    this.status = 0;
  }
  watch(job, done) {
    job.done = done.then((code) => {
      job.state =
        code === 0
          ? 'Done'
          : code === 130
            ? 'Interrupt'
            : code === 143
              ? 'Terminated'
              : code === 137
                ? 'Killed'
                : `Exit ${code}`;
      job.over = true;
      this.sys.sched.woke = true;
      return code;
    });
  }

  async pipeline(cmds, io, job = null, cond = false) {
    const n = cmds.length;
    if (n === 1 && !job && cmds[0].k !== 'cmd') return this.compound(cmds[0], io, cond);
    const pipes = Array.from({ length: n - 1 }, () => new Pipe(this.sys));
    const group = job || { procs: [], text: cmds.map(plain).join(' | ') };
    const before = this.fg;
    if (!job) this.fg = group;
    const held = new Promise((r) => {
      group.pause = r;
    });
    const runs = Promise.all(
      cmds.map((c, i) => {
        const o = {
          stdin: i ? pipes[i - 1] : io.stdin || null,
          out: i < n - 1 ? (s, p) => pipes[i].write(s, p) : io.out || ((s) => this.tty?.write(s)),
          err: io.err || io.out || ((s) => this.tty?.write(s)),
          piped: i < n - 1 || !!io.out,
        };
        const go = c.k === 'cmd' ? this.command(c, o, group, n === 1 && !job) : this.apart(c, o, group);
        return go.then((code) => {
          if (i < n - 1) pipes[i].close();
          if (i) pipes[i - 1].hangup();
          return code;
        });
      }),
    );
    const out = job ? await runs : await Promise.race([runs, held]);
    if (!job) this.fg = before;
    if (out === 'held') {
      const j = { ...group, id: (this.jobs.at(-1)?.id || 0) + 1, state: 'Stopped', stopped: true };
      this.jobs.push(j);
      this.watch(
        j,
        runs.then((x) => x.at(-1)),
      );
      this.emit(io, `\n[${j.id}]+  ${'Stopped'.padEnd(24)}${j.text}\n`);
      return 148;
    }
    return this.opts.pipefail ? out.findLast((x) => x) || 0 : out.at(-1);
  }

  // A loop, a group or a subshell with its own copy of the variables.
  async apart(c, io, group = null) {
    const sh = this.fork();
    if (group) sh.outer = group;
    try {
      return await sh.compound(c, io);
    } catch (e) {
      if (e instanceof Flow) return e.n ?? sh.status;
      if (e instanceof Interrupt) return e.code;
      throw e;
    }
  }

  async compound(c, io, cond = false) {
    if (c.k === 'fn') {
      this.funcs[c.name] = c.body;
      return 0;
    }
    const o = await this.redirect(c.redirs || [], {
      stdin: io.stdin || null,
      out: io.out || ((s) => this.tty?.write(s)),
      err: io.err || io.out || ((s) => this.tty?.write(s)),
      piped: !!io.out,
    });
    if (typeof o === 'number') return o;
    if (io.out || c.redirs?.length) io = o;
    switch (c.k) {
      case 'group':
        return this.exec(c.body, io, cond);
      case 'sub':
        return this.apart({ k: 'group', body: c.body }, io);
      case 'arith':
        try {
          return this.math(c.src) ? 0 : 1;
        } catch (e) {
          return this.oops(io, `((: ${e.message}`);
        }
      case 'cond':
        try {
          return (await this.cond(c.expr)) ? 0 : 1;
        } catch (e) {
          if (e instanceof Interrupt || e instanceof Flow) throw e;
          return this.oops(io, `[[: ${e.message}`, 2);
        }
      case 'if':
        for (const [a, b] of c.arms) if ((await this.exec(a, io, true)) === 0) return this.exec(b, io, cond);
        return c.other ? this.exec(c.other, io, cond) : 0;
      case 'case': {
        const w = (await this.expand(c.word, false)).join(' ');
        for (const it of c.items)
          for (const p of it.pats)
            if (globRe(await this.pattern(p)).test(w))
              return it.body.length ? this.exec(it.body, io, cond) : 0;
        return 0;
      }
      case 'while':
        return this.loop(io, async () => ((await this.exec(c.cond, io, true)) === 0) !== c.until, c.body);
      case 'for': {
        const list = c.words ? [] : this.args.slice(1);
        for (const w of c.words || []) list.push(...(await this.expand(w)));
        let i = 0;
        return this.loop(
          io,
          async () => {
            if (i >= list.length) return false;
            this.set(c.name, list[i++]);
            return true;
          },
          c.body,
        );
      }
      case 'cfor': {
        this.math(c.init || '0');
        let first = true;
        return this.loop(
          io,
          async () => {
            if (!first) this.math(c.step || '0');
            first = false;
            return !c.cond?.trim() || this.math(c.cond) !== 0;
          },
          c.body,
        );
      }
      default:
        throw new Error(`unknown command ${c.k}`);
    }
  }
  // Every round costs a little time, so an endless loop keeps the processor
  // busy without freezing the page, and Ctrl+C can end it.
  async loop(io, more, body) {
    const own = this.shellProc;
    const p =
      own ||
      new Proc(this.sys, {
        argv: ['bash'],
        env: this.env,
        cwd: this.cwd,
        tty: this.tty,
        fs: this.fs,
        host: this.host,
        out: () => {},
        name: 'bash',
      });
    if (!own) {
      p.label = 'bash';
      p.loop = true;
      p.user = this.user;
    }
    const group = this.outer || this.jobOf || this.fg || (this.fg = { procs: [] });
    const top = !this.outer && !this.jobOf && group === this.fg && !group.procs.length;
    if (!own) {
      group.procs.push(p);
      this.sys.procs.set(p.pid, p);
    }
    this.depth++;
    let code = 0;
    let n = 0;
    try {
      while (await more()) {
        const t = this.sys.sched.now;
        try {
          code = await this.exec(body, io);
        } catch (e) {
          if (!(e instanceof Flow) || !['break', 'continue'].includes(e.kind)) throw e;
          if ((e.n || 1) > 1) throw new Flow(e.kind, e.n - 1);
          code = 0;
          if (e.kind === 'break') break;
        }
        if (this.stop) break;
        if (this.sys.sched.now === t) {
          p.busy += 2;
          await p.sleep(2);
        } else if (++n % 50 === 0) await p.sleep(0);
      }
      return code;
    } finally {
      this.depth--;
      if (!own) {
        p.finish(code);
        group.procs = group.procs.filter((x) => x !== p);
      }
      if (top && this.fg === group && !group.pause) this.fg = null;
    }
  }
  oops(io, msg, code = 1) {
    this.emit(io, `bash: ${msg}\n`, true);
    return code;
  }

  async cond(e) {
    if (e.o === '&&') return (await this.cond(e.a)) && this.cond(e.b);
    if (e.o === '||') return (await this.cond(e.a)) || this.cond(e.b);
    if (e.o === '!') return !(await this.cond(e.a));
    const a = (await this.expand(e.a, false)).join(' ');
    if (!e.b) return testOne(this, e.o, a);
    if (e.o === '=' || e.o === '==') return globRe(await this.pattern(e.b)).test(a);
    if (e.o === '!=') return !globRe(await this.pattern(e.b)).test(a);
    const b = (await this.expand(e.b, false)).join(' ');
    if (e.o === '<') return a < b;
    if (e.o === '>') return a > b;
    if (e.o === '=~') {
      const m = new RegExp(
        b.replace(
          /\[\[:(\w+):\]\]/g,
          (_, k) => ({ digit: '[0-9]', alpha: '[A-Za-z]', alnum: '[A-Za-z0-9]', space: '\\s' })[k] || '.',
        ),
      ).exec(a);
      this.vars.BASH_REMATCH = m ? [...m].map((x) => x ?? '') : [];
      return !!m;
    }
    return testTwo(this, a, e.o, b, (x) => this.math(x));
  }

  // Applies redirections; returns the new streams, or an exit code.
  async redirect(list, io) {
    for (const r of list) {
      try {
        if (/>&1$/.test(r.op)) {
          if (r.op[0] === '2') io = { ...io, err: io.out };
          continue;
        }
        if (/>&2$/.test(r.op)) {
          io = { ...io, out: io.err };
          continue;
        }
        if (/&/.test(r.op) && /\d$/.test(r.op)) continue;
        if (r.op === '<<' || r.op === '<<-') {
          io = { ...io, stdin: textPipe(this.sys, (await this.expand(r.here || [], false)).join('')) };
          continue;
        }
        if (r.op === '<<<') {
          io = { ...io, stdin: textPipe(this.sys, `${(await this.expand(r.word, false)).join(' ')}\n`) };
          continue;
        }
        const name = (await this.expand(r.word, false)).join(' ');
        const path = this.fs.abs(name, this.cwd);
        if (!name) {
          io.err('bash: : No such file or directory\n');
          return 1;
        }
        if (r.op === '<') {
          io = { ...io, stdin: textPipe(this.sys, this.fs.read(path)) };
          continue;
        }
        const append = r.op.endsWith('>>');
        if (!append || !this.fs.exists(path)) this.fs.write(path, '');
        else this.fs.write(path, '', { append: true });
        const sink = (s) => {
          if (this.fs.exists(path)) this.fs.write(path, strip(s), { append: true });
        };
        if (r.op.startsWith('&')) io = { ...io, out: sink, err: sink, piped: true };
        else if (r.op.startsWith('2')) io = { ...io, err: sink };
        else io = { ...io, out: sink, piped: true };
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        io.err(`bash: ${r.word.map((p) => p.s).join('')}: ${e.message}\n`);
        return 1;
      }
    }
    return io;
  }

  async command(c, io, group, inShell) {
    let words = [];
    const assigns = [];
    try {
      for (const w of c.words) words.push(...(await this.expand(w)));
      for (const [k, w, add, arr, at] of c.assigns) {
        let v = arr
          ? (await Promise.all(w.map((x) => this.expand(x)))).flat()
          : (await this.expand(w, false)).join(' ');
        const old = this.vars[k] ?? this.env[k];
        if (at !== undefined) {
          const list = Array.isArray(old) ? [...old] : old === undefined ? [] : [old];
          list[this.math(at)] = v;
          v = Array.from(list, (x) => x ?? '');
        } else if (add)
          v = arr
            ? [...(Array.isArray(old) ? old : old ? [old] : []), ...v]
            : `${Array.isArray(old) ? old[0] : (old ?? '')}${v}`;
        assigns.push([k, v]);
      }
    } catch (e) {
      if (e instanceof Interrupt) return e.code;
      if (e instanceof Unset) {
        io.err(`bash: ${e.message}\n`);
        throw new Flow('exit', 1);
      }
      if (e instanceof MathErr) {
        io.err(`bash: ${e.message}\n`);
        return 1;
      }
      throw e;
    }
    if (this.opts.x && (words.length || assigns.length))
      io.err(`+ ${[...assigns.map(([k, v]) => `${k}=${v}`), ...words].join(' ')}\n`);
    const o = await this.redirect(c.redirs, io);
    if (typeof o === 'number') return o;
    io = o;
    if (!words.length) {
      for (const [k, v] of assigns) this.set(k, v);
      return this.subst ?? 0;
    }
    this.subst = null;
    if (this.aliases[words[0]] && c.words[0].every((p) => p.q === 0))
      words = [...this.aliases[words[0]].split(' '), ...words.slice(1)];
    const name = words[0];
    const arrays = assigns.filter(([, v]) => Array.isArray(v));
    if (arrays.length && /^(local|declare|export|readonly)$/.test(name)) {
      for (const [k, v] of arrays) {
        this.keep(k);
        this.vars[k] = v;
      }
      if (words.every((w, i) => !i || w.startsWith('-'))) return 0;
    }
    const env = assigns.length
      ? { ...this.env, ...Object.fromEntries(assigns.filter(([, v]) => !Array.isArray(v))) }
      : this.env;

    if (this.funcs[name]) return (inShell ? this : this.fork()).call(name, words, io);
    const rec = this.note(words, io);
    io = rec.io;
    const bi = this.sys.builtins[name];
    if (bi) {
      const p = new Proc(this.sys, {
        argv: words,
        env,
        cwd: this.cwd,
        tty: this.tty,
        fs: this.fs,
        host: this.host,
        out: io.out,
        err: io.err,
        stdin: io.stdin,
        inner: true,
      });
      p.piped = io.piped;
      p.user = this.user;
      const sh = inShell ? this : this.fork();
      if (inShell) group.procs.push(p);
      const off = () => {
        group.procs = group.procs.filter((x) => x !== p);
      };
      try {
        return rec.end((await bi(p, sh, io)) ?? 0);
      } catch (e) {
        if (e instanceof Flow) {
          rec.end(e.n ?? 0);
          if (!inShell && e.kind === 'exit') return e.n ?? 0;
          throw e;
        }
        if (e instanceof Interrupt) return rec.end(e.code);
        if (e instanceof FsError) {
          io.err(`bash: ${name}: ${e.code === 'ENOSPC' ? 'write error: ' : ''}${e.message}\n`);
          return rec.end(1);
        }
        throw e;
      } finally {
        off();
      }
    }

    const prog = this.lookup(name, env);
    if (!prog) {
      io.err(this.notFound(name, env));
      return rec.end(name.includes('/') && this.fs.exists(this.fs.abs(name, this.cwd)) ? 126 : 127);
    }
    const p = new Proc(this.sys, {
      argv: words,
      env: { ...env },
      cwd: this.cwd,
      tty: this.tty,
      fs: this.fs,
      host: this.host,
      out: io.out,
      err: io.err,
      stdin: io.stdin,
    });
    p.piped = io.piped;
    p.shell = this;
    p.user = this.user;
    if (this.outer) this.outer.procs.push(p);
    group.procs.push(p);
    const code = rec.end(await runProgram(this.sys, prog, p));
    if (this.outer) this.outer.procs = this.outer.procs.filter((x) => x !== p);
    return code;
  }

  // Calls a function: its own $1, $2 ... and local variables.
  async call(name, words, io) {
    if ((this.frames ??= []).length > 60) {
      io.err(`bash: ${name}: maximum function nesting level exceeded\n`);
      return 1;
    }
    const args = this.args;
    this.args = [args[0], ...words.slice(1)];
    const saved = new Map();
    this.frames.push(saved);
    this.depth++;
    try {
      return await this.pipeline([this.funcs[name]], io);
    } catch (e) {
      if (e instanceof Flow && e.kind === 'return') return (this.status = e.n ?? this.status);
      throw e;
    } finally {
      this.depth--;
      this.frames.pop();
      this.args = args;
      for (const [k, v] of saved)
        if (v === undefined) delete this.vars[k];
        else this.vars[k] = v;
    }
  }
  // Remembers a variable that the current function makes its own.
  keep(k) {
    const f = this.frames?.at(-1);
    if (f && !f.has(k)) f.set(k, this.vars[k]);
  }
  set(k, v) {
    if (k in this.env && !Array.isArray(v)) this.env[k] = v;
    else this.vars[k] = v;
  }

  // Notes which programs really ran and what each of them printed. Lessons
  // check these notes, so typing or echoing the right words is not enough.
  note(words, io) {
    const entry = this.tty?.current;
    const r = {
      argv: words,
      line: words.join(' '),
      host: this.host,
      user: this.user,
      cwd: this.cwd,
      out: '',
      code: null,
      t: this.sys.sched.now,
    };
    if (!entry) return { io, end: (c) => c };
    const list = (entry.progs ??= []);
    list.push(r);
    if (list.length > 300) list.shift();
    const keep = (f) =>
      f &&
      ((s, p) => {
        r.out = (r.out + strip(s)).slice(-20000);
        return f(s, p);
      });
    return {
      io: { ...io, out: keep(io.out), err: keep(io.err) },
      end: (c) => {
        r.code = c;
        r.end = this.sys.sched.now;
        return c;
      },
    };
  }

  fork() {
    const s = new Shell(this.sys, {
      tty: this.tty,
      fs: this.fs,
      host: this.host,
      user: this.user,
      env: { ...this.env },
    });
    Object.assign(s, {
      cwd: this.cwd,
      vars: { ...this.vars },
      aliases: this.aliases,
      funcs: { ...this.funcs },
      args: this.args,
      history: this.history,
      status: this.status,
      opts: { ...this.opts },
      fg: this.fg,
      outer: this.outer,
      frames: this.frames && [...this.frames, new Map()],
      depth: this.depth,
      shellProc: this.shellProc,
    });
    return s;
  }

  lookup(name, env) {
    if (name.includes('/')) {
      const path = this.fs.abs(name, this.cwd);
      const n = this.fs.node(path);
      if (!n || n.c || !this.fs.can(n, 'x')) return null;
      const own = this.sys.bin[path.replace(/^\/(usr\/)?bin\//, '')];
      if (/^\/(usr\/)?bin\/[^/]+$/.test(path) && own) return own.run || own;
      if (/^#!.*python/.test(n.data) || (path.endsWith('.py') && !/^#!/.test(n.data)))
        return (p) => this.sys.runPython(p, path, p.argv.slice(1));
      const native = this.sys.native?.(n, path);
      if (native) return native;
      return (p) =>
        this.sys.bin.bash(
          Object.assign(p, {
            cmdline: ['/bin/bash', ...p.argv].join(' '),
            name: path.split('/').pop(),
            argv: ['bash', path, ...p.argv.slice(1)],
            shell: this,
          }),
        );
    }
    const b = this.sys.bin[name];
    const away = this.sys.missing?.has(`${this.host}:${name}`);
    if (b && !away && !(b.ros && !(env.PATH || '').includes('/opt/ros/lyrical/bin')))
      return b.run || (typeof b === 'function' ? b : null);
    for (const d of (env.PATH || '').split(':'))
      if (d && !/^\/(usr\/)?(local\/)?bin$|^\/opt\/ros/.test(d)) {
        const q = this.fs.abs(`${d}/${name}`, this.cwd);
        if (this.fs.isFile(q) && this.fs.can(this.fs.node(q), 'x')) return this.lookup(q, env);
      }
    const l = `/usr/local/bin/${name}`;
    return (env.PATH || '').includes('/usr/local/bin') && this.fs.isFile(l) ? this.lookup(l, env) : null;
  }

  notFound(name, env) {
    if (name.includes('/'))
      return `bash: ${name}: ${this.fs.isDir(this.fs.abs(name, this.cwd)) ? 'Is a directory' : this.fs.exists(this.fs.abs(name, this.cwd)) ? 'Permission denied' : 'No such file or directory'}\n`;
    const b = this.sys.bin[name];
    const apt = this.sys.missing?.has(`${this.host}:${name}`) ? this.sys.aptOf(name) : b?.apt;
    if (apt) return `Command '${name}' not found, but can be installed with:\nsudo apt install ${apt}\n`;
    if (!b?.ros) {
      const hit = nearest(
        name,
        Object.keys(this.sys.bin).filter(
          (k) => !this.sys.bin[k].ros || (env.PATH || '').includes('/opt/ros'),
        ),
        name.length > 3 ? 2 : 1,
      );
      if (hit && name.length > 2) return `Command '${name}' not found, did you mean:\n  command '${hit}'\n`;
    }
    return `${name}: command not found\n`;
  }

  // ---- expansion ----
  value(k) {
    if (k === '?') return String(this.status);
    if (k === '$') return '4100';
    if (k === '!') return String(this.last ?? '');
    if (k === '#') return String(this.args.length - 1);
    if (/^\d+$/.test(k)) return this.args[k] ?? (k === '0' ? 'bash' : undefined);
    if (k === '@' || k === '*') return this.args.slice(1).join(' ');
    if (k === 'PWD') return this.cwd;
    if (k === 'RANDOM') return String(Math.floor(this.sys.graph.rand() * 32768));
    if (k === 'SECONDS') return String(Math.floor(this.sys.sched.now / 1000));
    if (k === 'HOSTNAME') return this.host;
    if (k === 'UID') return this.user === 'root' ? '0' : '1000';
    const v = this.vars[k] ?? this.env[k];
    return Array.isArray(v) ? v[0] : v;
  }
  math(src) {
    return calc(src, {
      get: (k) => {
        const v = this.value(k);
        return v;
      },
      set: (k, v) => this.set(k, String(v)),
      at: (k, i) => {
        const v = this.vars[k];
        return Array.isArray(v) ? v.at(i) : i ? '' : v;
      },
    });
  }

  // ${name}, ${name:-word}, ${#name}, ${name%pattern}, ${name/a/b}, ${list[@]} ...
  async param(body) {
    let m = /^#([A-Za-z_]\w*)(?:\[([@*])\])?$/.exec(body);
    if (m) {
      const v = this.vars[m[1]] ?? this.env[m[1]];
      return [
        String(
          m[2]
            ? Array.isArray(v)
              ? v.length
              : v === undefined
                ? 0
                : 1
            : (Array.isArray(v) ? v[0] : (v ?? '')).length,
        ),
      ];
    }
    if (body === '#') return [this.value('#')];
    m = /^([A-Za-z_]\w*|[@*#?$!]|\d+)(?:\[([^\]]*)\])?/.exec(body);
    if (!m) throw new MathErr(`\${${body}}: bad substitution`);
    const name = m[1];
    const rest = body.slice(m[0].length);
    let list = null;
    let v;
    if (m[2] !== undefined) {
      const a = this.vars[name];
      const arr = Array.isArray(a)
        ? a
        : a === undefined
          ? this.env[name] === undefined
            ? []
            : [this.env[name]]
          : [a];
      if (m[2] === '@' || m[2] === '*') list = arr;
      else v = arr.at(this.math(m[2]));
    } else if (name === '@' || name === '*') list = this.args.slice(1);
    else v = this.value(name);
    const each = (fn) => (list ? list.map(fn) : [fn(v ?? '')]);
    const word = async (s) => (await this.expand(quoted(s, 0, null)[0], false)).join(' ');
    let q;
    if (!rest) {
      if (list) return list;
      if (v === undefined) return this.none(name);
      return [v];
    }
    if ((q = /^(:?)([-=+?])([\s\S]*)$/.exec(rest))) {
      const empty = list ? !list.length : v === undefined || (q[1] && v === '');
      if (q[2] === '+') return empty ? [''] : [await word(q[3])];
      if (!empty) return list || [v];
      const w = await word(q[3]);
      if (q[2] === '=') this.set(name, w);
      if (q[2] === '?') throw new Unset(`${name}: ${w || 'parameter null or not set'}`);
      return [w];
    }
    if ((q = /^(##?|%%?)([\s\S]*)$/.exec(rest))) {
      const pat = globRe(
        await this.pattern(quoted(q[2], 0, null)[0].map((x) => ({ ...x, q: x.q === 2 ? 0 : 1 }))),
        true,
      ).source;
      const long = q[1].length === 2;
      const src = pat.replace(/\.\*/g, long ? '[\\s\\S]*' : '[\\s\\S]*?');
      return each((s) => {
        if (q[1][0] === '#') return s.replace(new RegExp(`^(?:${src})`), '');
        for (let i = long ? 0 : s.length; long ? i <= s.length : i >= 0; i += long ? 1 : -1)
          if (new RegExp(`^(?:${src})$`).test(s.slice(i))) return s.slice(0, i);
        return s;
      });
    }
    if ((q = /^\/(\/?)((?:\\.|[^/\\])*)(?:\/([\s\S]*))?$/.exec(rest))) {
      const src = globRe(await this.pattern([{ s: q[2], q: 0 }]), true).source;
      const to = await word(q[3] || '');
      return each((s) => s.replace(new RegExp(src, q[1] ? 'g' : ''), () => to));
    }
    if ((q = /^:(-?\s*\d+|\s-\d+|[A-Za-z_]\w*)(?::(-?\d+|[A-Za-z_]\w*))?$/.exec(rest))) {
      const a = this.math(q[1]);
      const n = q[2] === undefined ? undefined : this.math(q[2]);
      if (list) return list.slice(a, n === undefined ? undefined : a + n);
      return [
        (v ?? '').slice(a, n === undefined ? undefined : n < 0 ? n : (a < 0 ? (v ?? '').length + a : a) + n),
      ];
    }
    if ((q = /^(\^\^?|,,?)$/.exec(rest)))
      return each((s) =>
        q[1] === '^^'
          ? s.toUpperCase()
          : q[1] === ',,'
            ? s.toLowerCase()
            : (q[1] === '^' ? s.charAt(0).toUpperCase() : s.charAt(0).toLowerCase()) + s.slice(1),
      );
    throw new MathErr(`\${${body}}: bad substitution`);
  }
  none(name) {
    if (this.opts.u && !/^[@*#?$!]$/.test(name)) throw new Unset(`${name}: unbound variable`);
    return [''];
  }

  // Splits a word at $: gives text pieces and values, in order.
  async *pieces(text) {
    let lit = '';
    let k = 0;
    while (k < text.length) {
      if (text[k] !== '$') {
        lit += text[k++];
        continue;
      }
      const r = text.slice(k);
      let list;
      let len;
      if (r.startsWith('$((') && r[closeParen(r, 1) - 1] === ')') {
        const e = closeParen(r, 1);
        len = e + 1;
        let src = '';
        for await (const x of this.pieces(r.slice(3, e - 1))) src += x.lit ?? x.list.join(' ');
        list = [String(this.math(src))];
      } else if (r.startsWith('$(')) {
        const e = closeParen(r, 1);
        len = e + 1;
        let buf = '';
        const sh = this.fork();
        this.subst = await sh.run(r.slice(2, e), {
          out: (x) => {
            buf += x;
          },
          err: (x) => this.tty?.write(x),
        });
        list = [strip(buf).replace(/\n+$/, '')];
      } else if (r.startsWith('${')) {
        const e = closeBrace(r, 1);
        len = e + 1;
        list = await this.param(r.slice(2, e));
      } else {
        const m = /^\$([A-Za-z_]\w*|[?$!#@*]|\d)/.exec(r);
        if (!m) {
          lit += '$';
          k++;
          continue;
        }
        len = m[0].length;
        list =
          m[1] === '@' || m[1] === '*'
            ? this.args.slice(1)
            : await (async () => {
                const v = this.value(m[1]);
                return v === undefined ? this.none(m[1]) : [v];
              })();
        if (m[1] === '*') list.star = true;
      }
      if (lit) {
        yield { lit };
        lit = '';
      }
      const src = r.slice(0, len);
      yield { list, multi: /^\$(@|\{@\}|\{\w+\[@\]\}|\{@:.*\}|\{\w+\[@\][:/#%].*\})$/s.test(src) };
      k += len;
    }
    if (lit) yield { lit };
  }

  async expand(word, split = true) {
    const out = [];
    for (const w of split ? braces(word) : [word]) out.push(...(await this.expandOne(w, split)));
    return out;
  }
  async expandOne(word, split) {
    const fields = [];
    let cur = null;
    const add = (s, live) => {
      cur ??= { s: '', p: '', g: false };
      cur.s += s;
      cur.p += live ? s : s.replace(/[\\*?[\]]/g, '\\$&');
      if (live && /[*?[]/.test(s)) cur.g = true;
    };
    const end = () => {
      if (cur) {
        fields.push(cur);
        cur = null;
      }
    };
    const home = () => this.env.HOME || this.fs.home;
    for (let i = 0; i < word.length; i++) {
      const { s, q } = word[i];
      if (q === 1) {
        add(s, false);
        continue;
      }
      let text = s;
      if (q === 0 && i === 0 && /^~(\/|$)/.test(text)) {
        add(home(), false);
        text = text.slice(1);
      }
      if (q === 0 && i === 0 && /^[\w-]+=~(\/|$)/.test(text)) text = text.replace('=~', `=${home()}`);
      if (q === 0 && !split) text = text.replace(/:~(?=\/|$)/g, `:${home()}`);
      if (q === 2) {
        if (word.length === 1 && /^\$(@|\{\w+\[@\]\})$/.test(text)) {
          for await (const x of this.pieces(text))
            for (const v of x.list) {
              end();
              add(v, false);
            }
          continue;
        }
        add('', false);
      }
      for await (const x of this.pieces(text)) {
        if (x.lit !== undefined) {
          add(x.lit, q === 0);
          continue;
        }
        if (q === 2) {
          if (x.multi)
            x.list.forEach((v, j) => {
              if (j) end();
              add(v, false);
            });
          else add(x.list.join(' '), false);
          continue;
        }
        if (!split) {
          add(x.list.join(' '), false);
          continue;
        }
        x.list.forEach((v, j) => {
          if (j) end();
          const bits = v.split(/[ \t\n]+/);
          bits.forEach((b, n) => {
            if (n) end();
            if (b) add(b, true);
          });
        });
      }
    }
    end();
    if (!split) return fields.map((f) => f.s);
    const out = [];
    for (const f of fields) {
      const hits = f.g ? this.fs.glob(f.p, this.cwd) : [];
      if (hits.length) out.push(...hits);
      else out.push(f.s);
    }
    return out;
  }
  // The same word as a pattern for case, [[ ]] and ${x%...}: quoted stars are plain.
  async pattern(word) {
    let out = '';
    for (const { s, q } of word) {
      if (q === 1) {
        out += s.replace(/[\\*?[\]]/g, '\\$&');
        continue;
      }
      for await (const x of this.pieces(s)) {
        const t = x.lit ?? x.list.join(' ');
        out += q === 0 ? t : t.replace(/[\\*?[\]]/g, '\\$&');
      }
    }
    return out;
  }
}
class Unset extends Error {}
export class MathErr extends Error {}

// {a,b} and {1..5}, in bare text only.
function braces(word) {
  const chars = [];
  for (const { s, q } of word)
    if (q === 0) {
      for (let i = 0; i < s.length; i++) {
        if (s[i] === '$' && (s[i + 1] === '{' || s[i + 1] === '(')) {
          const e = s[i + 1] === '{' ? closeBrace(s, i + 1) : closeParen(s, i + 1);
          chars.push({ s: s.slice(i, e + 1), q: 0, whole: true });
          i = e;
        } else chars.push({ s: s[i], q: 0 });
      }
    } else chars.push({ s, q, whole: true });
  const bare = (c, x) => c.q === 0 && !c.whole && c.s === x;
  const join = (l) => {
    const o = [];
    for (const c of l) {
      const p = o.at(-1);
      if (p && p.q === c.q) p.s += c.s;
      else o.push({ s: c.s, q: c.q });
    }
    return o;
  };
  const go = (l) => {
    for (let i = 0; i < l.length; i++) {
      if (!bare(l[i], '{')) continue;
      let d = 0;
      let j = i;
      const cuts = [i];
      for (; j < l.length; j++) {
        if (bare(l[j], '{')) d++;
        else if (bare(l[j], '}')) {
          if (--d === 0) break;
        } else if (d === 1 && bare(l[j], ',')) cuts.push(j);
      }
      if (j >= l.length) continue;
      const pre = l.slice(0, i);
      const post = l.slice(j + 1);
      let alts = null;
      if (cuts.length > 1) alts = cuts.map((c, k) => l.slice(c + 1, cuts[k + 1] ?? j));
      else {
        const m = /^(-?\d+|[A-Za-z])\.\.(-?\d+|[A-Za-z])(?:\.\.(-?\d+))?$/.exec(
          l
            .slice(i + 1, j)
            .map((c) => c.s)
            .join(''),
        );
        if (m) {
          const num = /\d/.test(m[1]);
          const a = num ? Number(m[1]) : m[1].charCodeAt(0);
          const b = num ? Number(m[2]) : m[2].charCodeAt(0);
          const st = Math.abs(Number(m[3] || 1)) || 1;
          const w = num && /^-?0\d/.test(m[1]) ? m[1].length : 0;
          alts = [];
          for (let x = a; a <= b ? x <= b : x >= b; x += a <= b ? st : -st) {
            alts.push([{ s: num ? String(x).padStart(w, '0') : String.fromCharCode(x), q: 0 }]);
            if (alts.length > 5000) break;
          }
        }
      }
      if (!alts) continue;
      return alts.flatMap((a) => go([...pre, ...a, ...post]));
    }
    return [l];
  };
  return chars.some((c) => bare(c, '{')) ? go(chars).map(join) : [word];
}

// Integer arithmetic as in $(( )): C operators, variables without $.
export function calc(src, env) {
  const t = [];
  for (let at = 0; at < src.length;) {
    const m =
      /^\s*(0[xX][0-9a-fA-F]+|\d+(?:#\w+)?|[A-Za-z_]\w*|\*\*=?|<<=?|>>=?|&&|\|\||[-+*/%<>=!&|^]=|\+\+|--|[-+*/%<>=!&|^~?:(),[\]])/.exec(
        src.slice(at),
      );
    if (!m) {
      if (/^\s*$/.test(src.slice(at))) break;
      throw new MathErr(
        `${src.trim()}: syntax error: invalid arithmetic operator (error token is "${src.slice(at).trim()}")`,
      );
    }
    t.push(m[1]);
    at += m[0].length;
  }
  let i = 0;
  const num = (v) => {
    if (v === undefined || v === '') return 0;
    const s = String(v).trim();
    if (/^-?\d+$/.test(s)) return Number(s);
    if (/^-?0x/i.test(s)) return parseInt(s, 16);
    if (/^[A-Za-z_]\w*$/.test(s)) return num(env.get(s));
    if (/^-?\d*\.\d+$/.test(s))
      throw new MathErr(
        `${s}: syntax error: invalid arithmetic operator (error token is "${s.slice(s.indexOf('.'))}")`,
      );
    return calc(s, env);
  };
  const P = [
    ['||'],
    ['&&'],
    ['|'],
    ['^'],
    ['&'],
    ['==', '!='],
    ['<', '<=', '>', '>='],
    ['<<', '>>'],
    ['+', '-'],
    ['*', '/', '%'],
  ];
  const F = {
    '||': (a, b) => +(a !== 0 || b !== 0),
    '&&': (a, b) => +(a !== 0 && b !== 0),
    '|': (a, b) => a | b,
    '^': (a, b) => a ^ b,
    '&': (a, b) => a & b,
    '==': (a, b) => +(a === b),
    '!=': (a, b) => +(a !== b),
    '<': (a, b) => +(a < b),
    '<=': (a, b) => +(a <= b),
    '>': (a, b) => +(a > b),
    '>=': (a, b) => +(a >= b),
    '<<': (a, b) => a << b,
    '>>': (a, b) => a >> b,
    '+': (a, b) => a + b,
    '-': (a, b) => a - b,
    '*': (a, b) => a * b,
    '/': (a, b) => {
      if (!b) throw new MathErr('division by 0');
      return Math.trunc(a / b);
    },
    '%': (a, b) => {
      if (!b) throw new MathErr('division by 0');
      return a % b;
    },
  };
  const expr = () => {
    let v = assign();
    while (t[i] === ',') {
      i++;
      v = assign();
    }
    return v;
  };
  const assign = () => {
    if (/^[A-Za-z_]/.test(t[i] || '') && /^([-+*/%&|^]|<<|>>|\*\*)?=$/.test(t[i + 1] || '')) {
      const k = t[i];
      const o = t[i + 1];
      i += 2;
      const b = assign();
      const v = o === '=' ? b : o === '**=' ? num(env.get(k)) ** b : F[o.slice(0, -1)](num(env.get(k)), b);
      env.set(k, v);
      return v;
    }
    const c = bin(0);
    if (t[i] === '?') {
      i++;
      const a = assign();
      if (t[i++] !== ':') bad();
      const b = assign();
      return c ? a : b;
    }
    return c;
  };
  const bin = (l) => {
    if (l === P.length) return pow();
    let a = bin(l + 1);
    while (P[l].includes(t[i])) {
      const o = t[i++];
      a = F[o](a, bin(l + 1));
    }
    return a;
  };
  const pow = () => {
    const a = unary();
    if (t[i] === '**') {
      i++;
      return a ** pow();
    }
    return a;
  };
  const unary = () => {
    const x = t[i++];
    if (x === undefined) bad();
    if (x === '-') return -unary();
    if (x === '+') return unary();
    if (x === '!') return +!unary();
    if (x === '~') return ~unary();
    if (x === '++' || x === '--') {
      const k = t[i++];
      const v = num(env.get(k)) + (x === '++' ? 1 : -1);
      env.set(k, v);
      return v;
    }
    if (x === '(') {
      const v = expr();
      if (t[i++] !== ')') bad();
      return v;
    }
    if (/^\d/.test(x)) {
      const b = /^(\d+)#(\w+)$/.exec(x);
      return b
        ? parseInt(b[2], Number(b[1]))
        : /^0[xX]/.test(x)
          ? parseInt(x, 16)
          : /^0\d/.test(x)
            ? parseInt(x, 8)
            : Number(x);
    }
    if (/^[A-Za-z_]/.test(x)) {
      if (t[i] === '[') {
        i++;
        const k = expr();
        if (t[i++] !== ']') bad();
        return num(env.at(x, k));
      }
      const v = num(env.get(x));
      if (t[i] === '++' || t[i] === '--') {
        env.set(x, v + (t[i++] === '++' ? 1 : -1));
      }
      return v;
    }
    return bad();
  };
  const bad = () => {
    throw new MathErr(`${src.trim()}: syntax error: operand expected`);
  };
  if (!t.length) return 0;
  const v = expr();
  if (i < t.length)
    throw new MathErr(`${src.trim()}: syntax error in expression (error token is "${t.slice(i).join(' ')}")`);
  return v;
}

// The tests that [ ] and [[ ]] share.
export function testOne(sh, o, a) {
  const p = () => sh.fs.abs(a, sh.cwd);
  const n = () => (a ? sh.fs.node(p()) : null);
  switch (o) {
    case '-n':
      return a !== '';
    case '-z':
      return a === '';
    case '-e':
    case '-a':
      return !!n();
    case '-f':
      return !!n() && !n().c;
    case '-d':
      return !!n()?.c;
    case '-s':
      return !!n() && (n().c ? true : n().data.length > 0);
    case '-r':
      return !!n() && sh.fs.can(n(), 'r');
    case '-w':
      return !!n() && sh.fs.can(n(), 'w');
    case '-x':
      return !!n() && sh.fs.can(n(), 'x');
    case '-L':
    case '-h':
      return false;
    case '-v':
      return sh.value(a) !== undefined;
    default:
      throw new Error(`${o}: unary operator expected`);
  }
}
export function testTwo(
  sh,
  a,
  o,
  b,
  num = (x) => {
    if (!/^\s*-?\d+\s*$/.test(x)) throw new Error(`${x}: integer expected`);
    return Number(x);
  },
) {
  switch (o) {
    case '=':
    case '==':
      return a === b;
    case '!=':
      return a !== b;
    case '<':
      return a < b;
    case '>':
      return a > b;
    case '-eq':
      return num(a) === num(b);
    case '-ne':
      return num(a) !== num(b);
    case '-lt':
      return num(a) < num(b);
    case '-le':
      return num(a) <= num(b);
    case '-gt':
      return num(a) > num(b);
    case '-ge':
      return num(a) >= num(b);
    case '-nt':
      return (sh.fs.node(sh.fs.abs(a, sh.cwd))?.t || 0) > (sh.fs.node(sh.fs.abs(b, sh.cwd))?.t || 0);
    case '-ot':
      return (sh.fs.node(sh.fs.abs(a, sh.cwd))?.t || 0) < (sh.fs.node(sh.fs.abs(b, sh.cwd))?.t || 0);
    default:
      throw new Error(`${o}: binary operator expected`);
  }
}

export const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '');
export function textPipe(sys, text) {
  const p = new Pipe(sys);
  p.buf = text;
  p.closed = true;
  return p;
}
