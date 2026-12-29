// An in-memory Unix-like file system with owners and permissions.
import { cmp } from './graph.js';

export class FsError extends Error {
  constructor(code, path) {
    super(
      {
        ENOENT: 'No such file or directory',
        ENOTDIR: 'Not a directory',
        EISDIR: 'Is a directory',
        EACCES: 'Permission denied',
        EPERM: 'Operation not permitted',
        EEXIST: 'File exists',
        ENOTEMPTY: 'Directory not empty',
        ENOSPC: 'No space left on device',
      }[code],
    );
    this.code = code;
    this.path = path;
  }
}

// m holds the nine permission bits, o the owner. A file may pretend to be
// large with `big`, so that a full disk does not need gigabytes of memory.
class File {
  constructor(o, m) {
    this.data = '';
    this.o = o;
    this.m = m;
    this.t = 0;
  }
  get x() {
    return !!(this.m & 0o111);
  }
  set x(v) {
    this.m = v ? this.m | 0o111 : this.m & ~0o111;
  }
  get size() {
    return this.big ?? this.data.length;
  }
}
class Dir {
  constructor(o, m, t = 0) {
    this.c = new Map();
    this.o = o;
    this.m = m;
    this.t = t;
  }
  get size() {
    return 4096;
  }
}

export class Vfs {
  constructor(sched, home = '/home/kit') {
    this.sched = sched;
    this.home = home;
    this.user = 'kit';
    this.root = new Dir('root', 0o755);
    this.listeners = new Set();
    this.disk = { size: 62e9, base: 21e9 };
    for (const p of [
      home,
      '/tmp',
      '/opt',
      '/etc',
      '/usr/bin',
      '/usr/local/bin',
      '/dev',
      '/var/log',
      '/root',
      '/media',
      '/bin',
      '/etc/systemd/system',
    ])
      this.mkdir(p, { parents: true, sys: true });
    this.node('/tmp').m = 0o777;
    this.node('/root').m = 0o700;
    this.write('/dev/null', '', { sys: true });
    this.node('/dev/null').m = 0o666;
  }

  // The same files as seen by another user, for example by sudo.
  as(user) {
    if (user === this.user) return this;
    const v = Object.create(this);
    v.user = user;
    return v;
  }
  can(n, how) {
    if (this.user === 'root') return how !== 'x' || !!n.c || !!(n.m & 0o111);
    return !!((n.m >> (n.o === this.user ? 6 : 0)) & { r: 4, w: 2, x: 1 }[how]);
  }
  ownerOf(p) {
    return this.user === 'root'
      ? 'root'
      : p === this.home || p.startsWith(`${this.home}/`) || p.startsWith('/tmp/')
        ? 'kit'
        : 'root';
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  touch(p, change) {
    for (const fn of this.listeners) fn(p, change);
  }

  abs(path, cwd = this.home) {
    let p = path;
    if (p === '~' || p.startsWith('~/')) p = this.home + p.slice(1);
    if (!p.startsWith('/')) p = `${cwd}/${p}`;
    const out = [];
    for (const s of p.split('/')) {
      if (!s || s === '.') continue;
      if (s === '..') out.pop();
      else out.push(s);
    }
    return `/${out.join('/')}`;
  }

  node(p) {
    let n = this.root;
    for (const s of p.split('/')) {
      if (!s) continue;
      if (!n.c) return null;
      n = n.c.get(s);
      if (n?.l) n = this.node(n.l);
      if (!n) return null;
    }
    return n;
  }

  writable(p) {
    const n = this.node(p);
    if (n) return this.can(n, 'w');
    let d = dirname(p);
    while (d !== '/' && !this.node(d)) d = dirname(d);
    return this.can(this.node(d), 'w');
  }
  exists(p) {
    return !!this.node(p);
  }
  isDir(p) {
    return !!this.node(p)?.c;
  }
  isFile(p) {
    const n = this.node(p);
    return !!n && !n.c;
  }

  read(p) {
    const n = this.node(p);
    if (!n) throw new FsError('ENOENT', p);
    if (n.c) throw new FsError('EISDIR', p);
    if (!this.can(n, 'r')) throw new FsError('EACCES', p);
    return n.data;
  }

  // Bytes used below p, and on the whole disk.
  usage(p = '/') {
    let n = 0;
    this.walk(p, (_, k) => {
      n += k.c ? 4096 : Math.max(k.size, 1);
    });
    return n;
  }
  get used() {
    return this.disk.base + this.usage();
  }

  write(p, data, { append = false, sys = false, exec } = {}) {
    if (p === '/dev/null' && this.exists(p)) return;
    const parent = this.node(dirname(p));
    if (!parent) throw new FsError('ENOENT', p);
    if (!parent.c) throw new FsError('ENOTDIR', p);
    const name = basename(p);
    let n = parent.c.get(name);
    if (n?.l) n = this.node(n.l);
    if (n?.c) throw new FsError('EISDIR', p);
    if (!sys && !this.can(n || parent, 'w')) throw new FsError('EACCES', p);
    if (!sys && data && this.disk.full && this.used + data.length > this.disk.size)
      throw new FsError('ENOSPC', p);
    const f = n || new File(sys ? this.ownerOf(p) : this.user, 0o644);
    f.data = append ? f.data + data : data;
    if (!append) delete f.big;
    f.t = this.sched.wallMs;
    if (exec !== undefined) f.x = exec;
    if (!n) parent.c.set(name, f);
    this.touch(p, { kind: n ? 'write' : 'create' });
  }

  link(target, p) {
    this.mkdir(dirname(p), { parents: true });
    this.node(dirname(p)).c.set(basename(p), { l: target });
    this.touch(p);
  }

  put(p, data, opt = {}) {
    this.mkdir(dirname(p), { parents: true, sys: true });
    this.write(p, data, { sys: true, ...opt });
  }

  mkdir(p, { parents = false, sys = false } = {}) {
    let n = this.root;
    const parts = p.split('/').filter(Boolean);
    let at = '';
    parts.forEach((s, i) => {
      if (!n.c) throw new FsError('ENOTDIR', p);
      at += `/${s}`;
      let k = n.c.get(s);
      if (k?.l) k = this.node(k.l);
      if (!k) {
        if (i < parts.length - 1 && !parents) throw new FsError('ENOENT', p);
        if (!sys && !this.can(n, 'w')) throw new FsError('EACCES', p);
        k = new Dir(sys ? this.ownerOf(at) : this.user, 0o755, this.sched.wallMs);
        n.c.set(s, k);
      } else if (i === parts.length - 1 && !parents) throw new FsError('EEXIST', p);
      n = k;
    });
    this.touch(p);
  }

  ls(p) {
    const n = this.node(p);
    if (!n) throw new FsError('ENOENT', p);
    if (!n.c) throw new FsError('ENOTDIR', p);
    if (!this.can(n, 'r')) throw new FsError('EACCES', p);
    return [...n.c.keys()].sort(cmp);
  }

  rm(p, { recursive = false } = {}) {
    const n = this.node(p);
    if (!n) throw new FsError('ENOENT', p);
    const parent = this.node(dirname(p));
    if (p === '/' || p === this.home || !this.can(parent, 'w')) throw new FsError('EACCES', p);
    if (n.c && !recursive) throw new FsError('EISDIR', p);
    parent.c.delete(basename(p));
    this.touch(p, { kind: 'remove' });
  }

  restore(path, node) {
    const parent = this.node(dirname(path));
    if (!parent?.c) throw new FsError('ENOENT', path);
    if (!this.can(parent, 'w')) throw new FsError('EACCES', path);
    if (parent.c.has(basename(path))) throw new FsError('EEXIST', path);
    parent.c.set(basename(path), node);
    this.touch(path);
  }

  move(from, to) {
    const n = this.node(from);
    if (!n) throw new FsError('ENOENT', from);
    const a = this.node(dirname(from));
    const b = this.node(dirname(to));
    if (!b?.c) throw new FsError('ENOENT', to);
    if (!this.can(a, 'w') || !this.can(b, 'w')) throw new FsError('EACCES', to);
    a.c.delete(basename(from));
    b.c.set(basename(to), n);
    this.touch(from, { kind: 'move', from, to });
    this.touch(to, { kind: 'moved', from, to });
  }

  copy(from, to) {
    const n = this.node(from);
    if (!n) throw new FsError('ENOENT', from);
    if (n.c) {
      if (!this.isDir(to)) this.mkdir(to);
      for (const k of n.c.keys()) this.copy(`${from}/${k}`, `${to}/${k}`);
    } else {
      this.write(to, this.read(from), { exec: n.x });
      if (n.big) this.node(to).big = n.big;
    }
  }

  // Calls fn(path, node) for everything below p, parents first.
  walk(p, fn, depth = 0) {
    const n = this.node(p);
    if (!n) return;
    if (fn(p, n, depth) === false || !n.c) return;
    for (const k of [...n.c.keys()].sort(cmp)) this.walk(p === '/' ? `/${k}` : `${p}/${k}`, fn, depth + 1);
  }

  files(p) {
    const out = [];
    this.walk(p, (q, n) => {
      if (!n.c) out.push(q);
    });
    return out;
  }

  // Paths that match a pattern. A backslash makes the next character plain.
  glob(pat, cwd) {
    const absPat = pat.startsWith('/');
    let bases = [absPat ? '/' : cwd];
    let shown = [absPat ? '/' : ''];
    for (const seg of pat.split('/').filter(Boolean)) {
      const nb = [];
      const ns = [];
      const live = /(^|[^\\])(\\\\)*[*?[]/.test(seg);
      const plainSeg = seg.replace(/\\(.)/g, '$1');
      bases.forEach((b, i) => {
        const add = (k) => {
          nb.push(b === '/' ? `/${k}` : `${b}/${k}`);
          ns.push(shown[i] === '' || shown[i] === '/' ? `${shown[i]}${k}` : `${shown[i]}/${k}`);
        };
        if (live) {
          const n = this.node(b);
          if (!n?.c || !this.can(n, 'r')) return;
          const re = globRe(seg);
          for (const k of this.ls(b)) if (re.test(k) && (seg.startsWith('.') || !k.startsWith('.'))) add(k);
        } else if (
          plainSeg === '..' ||
          plainSeg === '.' ||
          this.exists(b === '/' ? `/${plainSeg}` : `${b}/${plainSeg}`)
        )
          add(plainSeg);
      });
      bases = nb;
      shown = ns;
    }
    return shown.filter(Boolean);
  }

  // Everything the learner owns, for saving and restoring a workspace.
  export(p = this.home) {
    const out = {};
    this.walk(p, (q, n) => {
      if (!n.c) out[q] = n.m === 0o644 ? n.data : { d: n.data, m: n.m };
      else if (!n.c.size) out[`${q}/`] = 0;
    });
    return out;
  }

  import(o) {
    for (const [p, v] of Object.entries(o)) {
      if (p.endsWith('/')) {
        this.mkdir(p.slice(0, -1), { parents: true, sys: true });
        continue;
      }
      this.put(p, typeof v === 'string' ? v : v.d, { exec: !!v.x });
      if (v.m) this.node(p).m = v.m;
    }
  }
}

export const dirname = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
export const basename = (p) => p.slice(p.lastIndexOf('/') + 1);

// A shell pattern as a regular expression: * ? [abc] [!abc] and \x.
export function globRe(pat, part = false) {
  let r = '';
  for (let i = 0; i < pat.length; i++) {
    const c = pat[i];
    if (c === '\\' && i + 1 < pat.length) r += pat[++i].replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
    else if (c === '*') r += '.*';
    else if (c === '?') r += '.';
    else if (c === '[') {
      const j = pat.indexOf(']', i + 2);
      if (j < 0) {
        r += '\\[';
        continue;
      }
      r += `[${pat
        .slice(i + 1, j)
        .replace(/^!/, '^')
        .replace(
          /\[:(\w+):\]/g,
          (_, k) =>
            ({ digit: '0-9', alpha: 'A-Za-z', alnum: 'A-Za-z0-9', space: '\\s', upper: 'A-Z', lower: 'a-z' })[
              k
            ] || '',
        )
        .replace(/\\/g, '\\\\')}]`;
      i = j;
    } else r += c.replace(/[\\^$.+(){}|/]/g, '\\$&');
  }
  return new RegExp(part ? r : `^(?:${r})$`, 's');
}
