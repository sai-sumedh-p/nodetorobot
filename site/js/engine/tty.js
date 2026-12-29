// A terminal: line editing, history, completion, job control keys, and the
// screen output of whatever runs in the foreground.
import { Shell, SyntaxErr, parse, strip } from './shell.js';
import { Interrupt } from './proc.js';

let nextId = 1;

export class Tty {
  constructor(sys, { cols = 100, rows = 30, onData = null, host = 'laptop', fs } = {}) {
    this.sys = sys;
    this.id = nextId++;
    this.cols = cols;
    this.rows = rows;
    this.onData = onData;
    this.shell = new Shell(sys, { tty: this, host, fs });
    this.stack = []; // outer shells, while inside ssh
    this.buf = '';
    this.cur = 0;
    this.row = 0;
    this.pending = '';
    this.mode = 'run';
    this.col = 0;
    this.hist = 0;
    this.stash = '';
    this.kill = '';
    this.tabs = 0;
    this.onKey = null;
    this.readers = [];
    this.typed = '';
    this.ahead = []; // lines typed while a program runs that does not read
    this.log = [];
    this.search = null;
    this.current = null;
    this.title = 'bash';
    this.transcript = '';
    sys.ttys.push(this);
  }

  async boot({ banner = '' } = {}) {
    if (banner) this.write(banner);
    await this.runRc();
    this.showPrompt();
  }

  async runRc() {
    const rc = `${this.shell.fs.home}/.bashrc`;
    if (this.shell.fs.isFile(rc)) await this.shell.run(this.shell.fs.read(rc));
  }

  raw(s) {
    this.transcript = (this.transcript + s).slice(-60000);
    this.onData?.(s);
  }

  // Program output. At the prompt the half-typed line is kept intact.
  write(text) {
    if (!text) return;
    if (this.current) this.current.out = (this.current.out + strip(text)).slice(-20000);
    if (this.mode === 'prompt') {
      const at = this.pos(this.cur);
      this.raw(`${at.row ? `\x1b[${at.row}A` : ''}\r\x1b[J${crlf(text)}${text.endsWith('\n') ? '' : '\r\n'}`);
      this.row = 0;
      this.render();
      return;
    }
    this.raw(crlf(text));
    const last = strip(text);
    const i = Math.max(last.lastIndexOf('\n'), last.lastIndexOf('\r'));
    this.col = i >= 0 ? last.length - i - 1 : this.col + last.length;
  }

  showPrompt() {
    if (this.col) this.raw('\r\n');
    this.col = 0;
    this.mode = 'prompt';
    this.current = null;
    this.title = 'bash';
    this.shell.fg = null;
    for (const j of this.shell.jobs.filter((x) => x.over))
      this.raw(`[${j.id}]+  ${j.state.padEnd(24)}${j.text}\r\n`);
    this.shell.jobs = this.shell.jobs.filter((x) => !x.over);
    this.buf = this.typed;
    this.typed = '';
    this.cur = this.buf.length;
    this.row = 0;
    this.hist = this.shell.history.length;
    this.render();
    this.sys.emit('prompt', this);
  }

  get ps() {
    if (this.search)
      return {
        text: `(reverse-i-search)\`${this.search.q}': `,
        ansi: `(reverse-i-search)\`${this.search.q}': `,
      };
    return this.pending ? { text: '> ', ansi: '> ' } : this.shell.prompt;
  }

  pos(i) {
    let row = 0;
    let col = this.ps.text.length;
    row += Math.floor(col / this.cols);
    col %= this.cols;
    for (let k = 0; k < i; k++) {
      if (this.buf[k] === '\n') {
        row++;
        col = 0;
      } else if (++col === this.cols) {
        row++;
        col = 0;
      }
    }
    return { row, col };
  }

  render() {
    const end = this.pos(this.buf.length);
    const at = this.pos(this.cur);
    let s = `${this.row ? `\x1b[${this.row}A` : ''}\r\x1b[J${this.ps.ansi}${crlf(this.buf)}`;
    if (end.col === 0 && this.buf && !this.buf.endsWith('\n')) s += '\r\n';
    if (end.row > at.row) s += `\x1b[${end.row - at.row}A`;
    s += `\r${at.col ? `\x1b[${at.col}C` : ''}`;
    this.row = at.row;
    this.raw(s);
  }

  // The terminal on screen re-wraps a half-typed line itself, so only the
  // row the cursor is in has to be worked out again.
  resize(cols, rows) {
    this.cols = cols;
    this.rows = rows;
    if (this.mode === 'prompt') this.row = this.pos(this.cur).row;
  }

  // ---- keyboard ----
  input(data) {
    let i = 0;
    while (i < data.length) {
      const m =
        /^(\x1b\[200~[\s\S]*?\x1b\[201~|\x1b\[[0-9;]*[A-Za-z~]|\x1bO[A-Z]|\x1b[\s\S]|\r\n|[\s\S])/.exec(
          data.slice(i),
        );
      i += m[0].length;
      this.key(m[0]);
    }
  }

  key(k) {
    if (k.startsWith('\x1b[200~')) {
      this.paste(k.slice(6, -6));
      return;
    }
    if (this.mode !== 'prompt') {
      this.runKey(k);
      return;
    }
    if (this.search) {
      this.searchKey(k);
      return;
    }
    if (k !== '\t') this.tabs = 0;
    const L = this.buf.length;
    switch (k) {
      case '\r':
      case '\n':
      case '\r\n':
        this.enter();
        return;
      case '\t':
        this.complete();
        return;
      case '\x7f':
      case '\b':
        if (this.cur) this.edit(this.cur - 1, this.cur, '');
        return;
      case '\x1b[3~':
        if (this.cur < L) this.edit(this.cur, this.cur + 1, '');
        return;
      case '\x1b[D':
      case '\x1bOD':
      case '\x02':
        this.move(this.cur - 1);
        return;
      case '\x1b[C':
      case '\x1bOC':
      case '\x06':
        this.move(this.cur + 1);
        return;
      case '\x1b[H':
      case '\x1bOH':
      case '\x1b[1~':
      case '\x01':
        this.move(0);
        return;
      case '\x1b[F':
      case '\x1bOF':
      case '\x1b[4~':
      case '\x05':
        this.move(L);
        return;
      case '\x1b[1;5D':
      case '\x1b[1;3D':
      case '\x1bb':
        this.move(this.wordLeft());
        return;
      case '\x1b[1;5C':
      case '\x1b[1;3C':
      case '\x1bf':
        this.move(this.wordRight());
        return;
      case '\x1b[A':
      case '\x1bOA':
      case '\x10':
        this.histMove(-1);
        return;
      case '\x1b[B':
      case '\x1bOB':
      case '\x0e':
        this.histMove(1);
        return;
      case '\x0b':
        this.kill = this.buf.slice(this.cur);
        this.edit(this.cur, L, '');
        return;
      case '\x15':
        this.kill = this.buf.slice(0, this.cur);
        this.edit(0, this.cur, '');
        return;
      case '\x17':
      case '\x1b\x7f': {
        const w = this.wordLeft();
        this.kill = this.buf.slice(w, this.cur);
        this.edit(w, this.cur, '');
        return;
      }
      case '\x19':
        this.edit(this.cur, this.cur, this.kill);
        return;
      case '\x0c':
        this.raw('\x1b[2J\x1b[H');
        this.row = 0;
        this.render();
        return;
      case '\x12':
        this.search = { q: '', at: this.shell.history.length, keep: this.buf };
        this.render();
        return;
      case '\x03':
        this.move(L);
        this.raw('^C\r\n');
        this.pending = '';
        this.buf = '';
        this.cur = 0;
        this.row = 0;
        this.shell.status = 130;
        this.hist = this.shell.history.length;
        this.render();
        return;
      case '\x04':
        if (!L) {
          this.raw('exit\r\n');
          this.leave();
        } else if (this.cur < L) this.edit(this.cur, this.cur + 1, '');
        return;
      default:
        if (k.startsWith('\x1b') || k < ' ') return;
        this.edit(this.cur, this.cur, k);
    }
  }

  edit(a, b, s) {
    this.buf = this.buf.slice(0, a) + s + this.buf.slice(b);
    this.cur = a + s.length;
    this.render();
  }
  move(i) {
    this.cur = Math.max(0, Math.min(this.buf.length, i));
    this.render();
  }
  wordLeft() {
    let i = this.cur;
    while (i && /[\s/]/.test(this.buf[i - 1])) i--;
    while (i && !/[\s/]/.test(this.buf[i - 1])) i--;
    return i;
  }
  wordRight() {
    let i = this.cur;
    const b = this.buf;
    while (i < b.length && /[\s/]/.test(b[i])) i++;
    while (i < b.length && !/[\s/]/.test(b[i])) i++;
    return i;
  }

  histMove(d) {
    const h = this.shell.history;
    const n = this.hist + d;
    if (n < 0 || n > h.length) return;
    if (this.hist === h.length) this.stash = this.buf;
    this.hist = n;
    this.buf = n === h.length ? this.stash : h[n];
    this.cur = this.buf.length;
    this.render();
  }

  searchKey(k) {
    const s = this.search;
    const h = this.shell.history;
    const find = (from) => {
      for (let i = Math.min(from, h.length - 1); i >= 0; i--)
        if (h[i].includes(s.q)) {
          s.at = i;
          this.buf = h[i];
          this.cur = this.buf.length;
          return;
        }
    };
    if (k === '\x12') find(s.at - 1);
    else if (k === '\x7f') {
      s.q = s.q.slice(0, -1);
      find(h.length - 1);
    } else if (k === '\x03' || k === '\x07') {
      this.search = null;
      this.buf = s.keep;
      this.cur = this.buf.length;
    } else if (k >= ' ' && k.length === 1) {
      s.q += k;
      find(h.length - 1);
    } else {
      this.search = null;
      this.render();
      if (k === '\r') this.enter();
      return;
    }
    this.render();
  }

  paste(text) {
    const t = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
    if (this.mode !== 'prompt') {
      this.typed += t;
      this.raw(crlf(t));
      return;
    }
    const lines = t.split('\n');
    this.edit(this.cur, this.cur, lines[0]);
    if (lines.length > 1) this.queue = lines.slice(1);
    if (lines.length > 1) this.enter();
  }

  // Keys while something runs in the foreground.
  runKey(k) {
    if (k === '\x03') {
      this.raw('^C');
      this.col += 2;
      const fg = this.shell.fg;
      this.typed = '';
      this.ahead = [];
      if (fg?.procs.length) for (const p of [...fg.procs]) p.signal('SIGINT');
      return;
    }
    if (k === '\x1c') {
      for (const p of [...(this.shell.fg?.procs || [])]) p.signal('SIGKILL');
      return;
    }
    if (k === '\x1a') {
      const { fg } = this.shell;
      this.raw('^Z');
      this.col += 2;
      if (!fg?.procs.length || !fg.pause || (this.stack.length && fg.login)) return;
      this.onKey = null;
      for (const p of [...fg.procs]) p.signal('SIGTSTP');
      this.sys.sched.woke = true;
      fg.pause('held');
      return;
    }
    if (this.onKey) {
      this.onKey(k);
      return;
    }
    if (k === '\r') {
      this.raw('\r\n');
      this.col = 0;
      const line = this.typed;
      this.typed = '';
      const r = this.readers.shift();
      if (r) {
        this.sys.sched.woke = true;
        r(line);
      } else this.ahead.push(line);
      return;
    }
    if (k === '\x04') {
      const r = this.readers.shift();
      if (r) {
        this.sys.sched.woke = true;
        r(null);
      }
      return;
    }
    if (k === '\x7f') {
      if (this.typed) {
        this.typed = this.typed.slice(0, -1);
        this.raw('\b \b');
      }
      return;
    }
    if (k.startsWith('\x1b') || k < ' ') return;
    this.typed += k;
    this.raw(k);
    this.col++;
  }

  // What was typed before anybody asked waits: for the next program that reads, or for the shell.
  readLine() {
    if (this.ahead.length) return Promise.resolve(this.ahead.shift());
    return new Promise((r) => this.readers.push(r));
  }

  // ---- running a line ----
  submit(line) {
    if (this.mode !== 'prompt') return false;
    this.search = null;
    this.buf = line;
    this.cur = line.length;
    this.render();
    this.enter();
    return true;
  }

  insert(text) {
    if (this.mode !== 'prompt') return false;
    this.edit(this.cur, this.cur, text);
    return true;
  }

  async enter() {
    if (this.cur !== this.buf.length) this.move(this.buf.length);
    this.raw('\r\n');
    this.row = 0;
    this.col = 0;
    let line = this.pending ? `${this.pending}\n${this.buf}` : this.buf;
    this.buf = '';
    this.cur = 0;
    // !! is the last command, !12 is number 12 and !ls the last one that began with ls.
    if (/(^|\s)!(!|\d+|[a-z]\w*)/.test(line) && !line.includes("'")) {
      let miss = null;
      const hh = this.shell.history;
      const full = line.replace(/(^|\s)!(!|\d+|[a-z]\w*)/g, (m, sp, w) => {
        const hit = w === '!' ? hh.at(-1) : /^\d/.test(w) ? hh[w - 1] : hh.findLast((x) => x.startsWith(w));
        if (hit === undefined) miss = w;
        return sp + (hit ?? '');
      });
      if (miss) {
        this.raw(`bash: !${miss}: event not found\r\n`);
        this.render();
        return;
      }
      line = full;
      this.raw(`${crlf(line)}\r\n`);
    }
    try {
      parse(line);
    } catch (e) {
      if (e instanceof SyntaxErr && e.more) {
        this.pending = line;
        this.next();
        if (this.mode === 'prompt') this.render();
        return;
      }
    }
    this.pending = '';
    const text = line.trim();
    if (!text) {
      this.hist = this.shell.history.length;
      this.render();
      this.next();
      return;
    }
    this.mode = 'run';
    this.title = text.split('\n')[0];
    // Typed lines, Run buttons and pasted commands all enter here.
    if (this.sys.beforeCommand) {
      const ready = this.sys.beforeCommand();
      if (!(ready === true || (await ready))) {
        this.raw('Command paused. Check your edits in Files, then try again.\r\n');
        this.queue = [];
        this.ahead = [];
        this.typed = '';
        this.showPrompt();
        this.insert(line);
        return;
      }
    }
    const h = this.shell.history;
    if (h.at(-1) !== text) h.push(text);
    const entry = { line: text, out: '', code: null, t: this.sys.sched.now, tty: this };
    this.log.push(entry);
    this.current = entry;
    this.sys.sched.woke = true;
    this.sys.emit('command', entry);
    const sh = this.shell;
    const code = await sh.run(line);
    entry.code = code;
    entry.end = this.sys.sched.now;
    this.sys.sched.woke = true;
    this.onKey = null;
    this.readers = [];
    if (this.ahead.length || this.typed) this.queue = [...(this.queue || []), ...this.ahead, this.typed];
    this.ahead = [];
    this.typed = '';
    if (sh.stop) {
      sh.stop = false;
      this.leave(true);
    } else this.showPrompt();
    this.sys.emit('done', entry);
    this.next();
  }

  next() {
    if (this.queue?.length && this.mode === 'prompt') {
      const l = this.queue.shift();
      this.edit(this.cur, this.cur, l);
      if (this.queue.length) this.enter();
    }
  }

  async login(shell) {
    this.stack.push(this.shell);
    this.shell = shell;
    await this.runRc();
  }

  leave(printed = false) {
    if (!printed) this.mode = 'run';
    if (this.stack.length) {
      const { host, quietExit } = this.shell;
      this.shell = this.stack.pop();
      this.write(quietExit ? 'exit\n' : `logout\nConnection to ${host} closed.\n`);
      this.showPrompt();
    } else {
      this.closed = true;
      this.sys.emit('ttyclose', this);
      if (!this.onClose?.()) {
        this.write('The last terminal stays open.\n');
        this.closed = false;
        this.showPrompt();
      }
    }
  }

  // The computer at the other end of ssh went away.
  drop() {
    const { host } = this.shell;
    while (this.stack.length && this.shell.host === host) this.shell = this.stack.pop();
    this.write(`Connection to ${host} closed by remote host.\nConnection to ${host} closed.\n`);
    if (this.mode === 'prompt') {
      this.buf = '';
      this.cur = 0;
      this.row = 0;
      this.render();
    }
  }

  // Stops everything running in this terminal, as closing its window would.
  hangup() {
    for (const p of [...this.sys.procs.values()]) if (p.tty === this) p.signal('SIGKILL');
    this.sys.ttys = this.sys.ttys.filter((t) => t !== this);
  }

  interrupt() {
    this.input('\x03');
  }
  get busy() {
    return this.mode !== 'prompt';
  }

  // ---- completion ----
  complete() {
    this.tabs++;
    let r;
    try {
      r = this.sys.complete(this.shell, this.buf.slice(0, this.cur));
    } catch (e) {
      if (e instanceof Interrupt) return;
      r = null;
    }
    if (!r || !r.items.length) return;
    const word = this.buf.slice(r.from, this.cur);
    const vals = r.items;
    let pre = vals[0].v;
    for (const it of vals) {
      let k = 0;
      while (k < pre.length && pre[k] === it.v[k]) k++;
      pre = pre.slice(0, k);
    }
    if (vals.length === 1) {
      this.edit(r.from, this.cur, vals[0].v + (vals[0].end ?? ' '));
      this.tabs = 0;
      return;
    }
    if (pre.length > word.length) {
      this.edit(r.from, this.cur, pre);
      this.tabs = 0;
      return;
    }
    if (this.tabs < 2) return;
    this.move(this.buf.length);
    this.raw(
      `\r\n${crlf(
        columns(
          vals.map((x) => x.show || x.v),
          this.cols,
        ),
      )}`,
    );
    this.row = 0;
    this.render();
  }
}

export const crlf = (s) => s.replace(/\r?\n/g, '\r\n');

/** Names in columns, as `ls` prints them: as many columns as fit, and each one only as wide as it must be. */
export function columns(items, width, paint = (s) => s) {
  if (!items.length) return '';
  let rows = items.length;
  let widths = [0];
  for (let nc = Math.min(items.length, Math.max(1, Math.floor(width / 3))); nc > 1; nc--) {
    const nr = Math.ceil(items.length / nc);
    const w = Array.from({ length: Math.ceil(items.length / nr) }, (_, c) =>
      Math.max(3, ...items.slice(c * nr, (c + 1) * nr).map((s) => s.length + 2)),
    );
    w[w.length - 1] -= 2; // nothing stands behind the last column
    if (w.length === nc && w.reduce((a, b) => a + b, 0) < width) {
      [rows, widths] = [nr, w];
      break;
    }
  }
  let s = '';
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < widths.length; c++) {
      const it = items[c * rows + r];
      if (it !== undefined)
        line += paint(it) + ((c + 1) * rows + r < items.length ? ' '.repeat(widths[c] - it.length) : '');
    }
    s += `${line}\n`;
  }
  return s;
}
