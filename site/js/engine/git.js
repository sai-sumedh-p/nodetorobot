// A small Git. Everything lives in the .git folder of the simulated file
// system, so a repository is saved with the learner's files. Text files get
// the same content hashes as in real Git.
import { CONFIG } from '../../config.js';
import { GITHUB, fromGitHub } from './github.js';
import { bin, flags, hunks, pager, paintDiff, unified } from './coreutils.js';
import { FsError, basename, dirname, globRe } from './vfs.js';

export function sha1(text) {
  const b = new TextEncoder().encode(text);
  const n = b.length;
  const w = new Uint8Array(((n + 8) >> 6) * 64 + 64);
  w.set(b);
  w[n] = 128;
  const v = new DataView(w.buffer);
  v.setUint32(w.length - 4, n * 8);
  v.setUint32(w.length - 8, Math.floor(n / 536870912));
  const H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const W = new Uint32Array(80);
  const rot = (x, k) => (x << k) | (x >>> (32 - k));
  for (let o = 0; o < w.length; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = v.getUint32(o + i * 4);
    for (let i = 16; i < 80; i++) W[i] = rot(W[i - 3] ^ W[i - 8] ^ W[i - 14] ^ W[i - 16], 1);
    let [a, c, d, e, f] = H;
    for (let i = 0; i < 80; i++) {
      const [g, k] =
        i < 20
          ? [(c & d) | (~c & e), 0x5a827999]
          : i < 40
            ? [c ^ d ^ e, 0x6ed9eba1]
            : i < 60
              ? [(c & d) | (c & e) | (d & e), 0x8f1bbcdc]
              : [c ^ d ^ e, 0xca62c1d6];
      const t = (rot(a, 5) + g + f + k + W[i]) >>> 0;
      f = e;
      e = d;
      d = rot(c, 30) >>> 0;
      c = a;
      a = t;
    }
    [a, c, d, e, f].forEach((x, i) => {
      H[i] = (H[i] + x) >>> 0;
    });
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}
const blobId = (t) => sha1(`blob ${new TextEncoder().encode(t).length}\0${t}`);
const short = (h) => h.slice(0, 7);
class GitErr extends Error {
  constructor(m, code = 1) {
    super(m);
    this.code = code;
  }
}
const die = (m) => {
  throw new GitErr(`fatal: ${m}`, 128);
};

export class Repo {
  constructor(fs, top) {
    this.fs = fs;
    this.top = top;
    this.dir = `${top}/.git`;
  }
  static find(fs, cwd) {
    for (let d = cwd; ; d = dirname(d)) {
      if (fs.isDir(`${d}/.git`.replace('//', '/'))) return new Repo(fs, d);
      if (d === '/') return null;
    }
  }
  file(n) {
    const p = `${this.dir}/${n}`;
    return this.fs.isFile(p) ? this.fs.read(p) : null;
  }
  put(n, t) {
    this.fs.mkdir(dirname(`${this.dir}/${n}`), { parents: true });
    this.fs.write(`${this.dir}/${n}`, t);
  }
  drop(n) {
    if (this.fs.exists(`${this.dir}/${n}`)) this.fs.rm(`${this.dir}/${n}`, { recursive: true });
  }
  get objs() {
    const t = this.file('objects/pack.json') || '{}';
    if (this.raw !== t) {
      this.raw = t;
      this.cache = JSON.parse(t);
    }
    return this.cache;
  }
  add(id, o) {
    const all = this.objs;
    if (all[id]) return id;
    all[id] = o;
    const t = JSON.stringify(all);
    this.put('objects/pack.json', t);
    this.raw = t;
    return id;
  }
  blob(t) {
    return this.add(blobId(t), { b: t });
  }
  get index() {
    return JSON.parse(this.file('index') || '{}');
  }
  set index(o) {
    this.put(
      'index',
      JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)))),
    );
  }
  get branch() {
    return /^ref: refs\/heads\/(.*)\n?$/.exec(this.file('HEAD') || '')?.[1] || null;
  }
  ref(n) {
    return this.file(n)?.trim() || null;
  }
  get head() {
    const b = this.branch;
    return b ? this.ref(`refs/heads/${b}`) : (this.file('HEAD') || '').trim() || null;
  }
  move(id) {
    const b = this.branch;
    if (b) this.put(`refs/heads/${b}`, `${id}\n`);
    else this.put('HEAD', `${id}\n`);
  }
  list(kind) {
    const d = `${this.dir}/refs/${kind}`;
    return this.fs.isDir(d)
      ? this.fs
          .files(d)
          .map((f) => f.slice(d.length + 1))
          .filter((x) => !x.endsWith('HEAD'))
      : [];
  }
  tree(id) {
    return id ? this.objs[id].tree : {};
  }
  text(h) {
    return this.objs[h]?.b ?? '';
  }
  resolve(s) {
    const m = /^(.*?)((?:[~^]\d*)*)$/.exec(s);
    let id =
      m[1] === 'HEAD' || m[1] === '@' || !m[1]
        ? this.head
        : this.ref(`refs/heads/${m[1]}`) || this.ref(`refs/remotes/${m[1]}`) || this.ref(`refs/tags/${m[1]}`);
    if (!id && /^[0-9a-f]{4,40}$/.test(m[1]))
      id = Object.keys(this.objs).find((k) => k.startsWith(m[1]) && this.objs[k].tree) || null;
    for (const x of m[2].match(/[~^]\d*/g) || []) {
      let n = x.length > 1 ? Number(x.slice(1)) : 1;
      if (x[0] === '^') id = id && this.objs[id].parents[n - 1];
      else while (n-- && id) id = this.objs[id].parents[0];
    }
    return id || null;
  }
  need(s) {
    return (
      this.resolve(s) || die(`ambiguous argument '${s}': unknown revision or path not in the working tree.`)
    );
  }
  config(k) {
    const [sec, name] = k.split('.');
    for (const t of [
      this.file('config') || '',
      this.fs.isFile(`${this.fs.home}/.gitconfig`) ? this.fs.read(`${this.fs.home}/.gitconfig`) : '',
    ]) {
      const v = ini(t)[sec]?.[name];
      if (v !== undefined) return v;
    }
    return undefined;
  }
  // Files in the working tree, without ignored ones.
  work() {
    const out = {};
    const rules = [];
    const walk = (d, rel) => {
      const g = `${d}/.gitignore`;
      if (this.fs.isFile(g))
        for (const l of this.fs.read(g).split('\n')) {
          const r = l.trim();
          if (r && !r.startsWith('#'))
            rules.push({ base: rel, not: r.startsWith('!'), pat: r.replace(/^!/, '') });
        }
      for (const k of this.fs.ls(d)) {
        if (k === '.git') continue;
        const q = `${d}/${k}`;
        const r = rel ? `${rel}/${k}` : k;
        const n = this.fs.node(q);
        if (this.ignored(rules, r, !!n.c)) {
          (this.skipped ??= new Set()).add(r);
          continue;
        }
        if (n.c) walk(q, r);
        else out[r] = { t: n.data, x: n.x };
      }
    };
    this.skipped = new Set();
    walk(this.top, '');
    return out;
  }
  ignored(rules, r, dir) {
    let hit = false;
    for (const { base, not, pat } of rules) {
      let p = pat;
      if (p.endsWith('/')) {
        if (!dir) continue;
        p = p.slice(0, -1);
      }
      const rel = base ? r.slice(base.length + 1) : r;
      const ok = p.includes('/')
        ? globRe(p.replace(/^\//, '').replace(/\*\*\//g, '*')).test(rel)
        : globRe(p).test(basename(rel));
      if (ok) hit = !not;
    }
    return hit;
  }
  // What changed: staged, not staged, untracked.
  status() {
    const H = this.tree(this.head);
    const I = this.index;
    const W = this.work();
    const st = [];
    const un = [];
    for (const k of new Set([...Object.keys(H), ...Object.keys(I)])) {
      if (!H[k]) st.push(['new file', k]);
      else if (!I[k]) st.push(['deleted', k]);
      else if (H[k][0] !== I[k][0] || H[k][1] !== I[k][1]) st.push(['modified', k]);
    }
    for (const k of Object.keys(I)) {
      const w =
        W[k] ||
        (this.skipped.size && this.fs.isFile(`${this.top}/${k}`)
          ? { t: this.fs.read(`${this.top}/${k}`), x: this.fs.node(`${this.top}/${k}`).x }
          : null);
      if (!w) un.push(['deleted', k]);
      else if (blobId(w.t) !== I[k][0] || +w.x !== I[k][1]) un.push(['modified', k]);
    }
    const loose = Object.keys(W).filter((k) => !I[k]);
    const conf = JSON.parse(this.file('conflicts') || '[]');
    return {
      staged: st.sort((a, b) => (a[1] < b[1] ? -1 : 1)).filter((x) => !conf.includes(x[1])),
      changed: un.sort((a, b) => (a[1] < b[1] ? -1 : 1)).filter((x) => !conf.includes(x[1])),
      loose,
      conf,
    };
  }
  commit(msg, parents, tree, who, t) {
    const c = { tree, parents, msg, who, t };
    return this.add(sha1(`commit ${JSON.stringify(c)}`), c);
  }
  // Makes the working tree equal to a commit's files.
  checkout(tree, from = this.index) {
    for (const k of Object.keys(from))
      if (!tree[k] && this.fs.isFile(`${this.top}/${k}`)) {
        this.fs.rm(`${this.top}/${k}`);
        let d = dirname(`${this.top}/${k}`);
        while (d !== this.top && this.fs.isDir(d) && !this.fs.ls(d).length) {
          this.fs.rm(d, { recursive: true });
          d = dirname(d);
        }
      }
    for (const [k, [h, x]] of Object.entries(tree)) {
      const p = `${this.top}/${k}`;
      if (this.fs.isFile(p) && blobId(this.fs.read(p)) === h && +this.fs.node(p).x === x) continue;
      this.fs.mkdir(dirname(p), { parents: true });
      this.fs.write(p, this.text(h), { exec: !!x });
    }
    this.index = tree;
  }
  past(id, seen = new Set()) {
    const q = [id];
    while (q.length) {
      const x = q.pop();
      if (!x || seen.has(x)) continue;
      seen.add(x);
      q.push(...(this.objs[x]?.parents || []));
    }
    return seen;
  }
  base(a, b) {
    const A = this.past(a);
    const q = [b];
    const seen = new Set();
    while (q.length) {
      const x = q.shift();
      if (seen.has(x)) continue;
      seen.add(x);
      if (A.has(x)) return x;
      q.push(...this.objs[x].parents);
    }
    return null;
  }
  // Commits reachable from ids, newest first, children before parents.
  log(ids) {
    const all = new Set();
    for (const i of ids) this.past(i, all);
    const kids = new Map();
    for (const x of all) for (const p of this.objs[x].parents) kids.set(p, (kids.get(p) || 0) + 1);
    const free = [...all].filter((x) => !kids.get(x));
    const out = [];
    const n = new Map(Object.keys(this.objs).map((k, i) => [k, i]));
    while (free.length) {
      free.sort((a, b) => this.objs[b].t - this.objs[a].t || n.get(b) - n.get(a));
      const x = free.shift();
      out.push(x);
      for (const p of this.objs[x].parents) {
        kids.set(p, kids.get(p) - 1);
        if (!kids.get(p)) free.push(p);
      }
    }
    return out;
  }
  names(id) {
    const b = this.branch;
    const l = [];
    if (this.head === id) l.push(b ? `\x1b[1;36mHEAD -> \x1b[1;32m${b}\x1b[0m` : '\x1b[1;36mHEAD\x1b[0m');
    for (const x of this.list('heads'))
      if (x !== b && this.ref(`refs/heads/${x}`) === id) l.push(`\x1b[1;32m${x}\x1b[0m`);
    for (const x of this.list('remotes'))
      if (this.ref(`refs/remotes/${x}`) === id) l.push(`\x1b[1;31m${x}\x1b[0m`);
    for (const x of this.list('tags'))
      if (this.ref(`refs/tags/${x}`) === id) l.push(`\x1b[1;33mtag: ${x}\x1b[0m`);
    return l;
  }
}
const ini = (t) => {
  const o = {};
  let s = null;
  for (const l of t.split('\n')) {
    let m = /^\s*\[([^\]"]+?)(?:\s+"([^"]*)")?\]/.exec(l);
    if (m) {
      s = m[2] ? `${m[1]}.${m[2]}` : m[1];
      o[s] ??= {};
      continue;
    }
    m = /^\s*([\w-]+)\s*=\s*(.*?)\s*$/.exec(l);
    if (m && s) o[s][m[1]] = m[2];
  }
  return o;
};
const unini = (o) =>
  Object.entries(o)
    .map(
      ([s, kv]) =>
        `[${s.replace(/^(\w+)\.(.*)$/, '$1 "$2"')}]\n${Object.entries(kv)
          .map(([k, v]) => `\t${k} = ${v}\n`)
          .join('')}`,
    )
    .join('');

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function changes(r, a, b) {
  const out = [];
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (a[k]?.[0] === b[k]?.[0] && a[k]?.[1] === b[k]?.[1]) continue;
    const x = a[k] ? r.text(a[k][0]) : '';
    const y = b[k] ? r.text(b[k][0]) : '';
    const hs = hunks(x, y);
    out.push({
      k,
      a: a[k],
      b: b[k],
      x,
      y,
      add: hs.reduce((n, h) => n + h.add.length, 0),
      del: hs.reduce((n, h) => n + h.del.length, 0),
    });
  }
  return out;
}
const sum = (c) => {
  const add = c.reduce((n, x) => n + x.add, 0);
  const del = c.reduce((n, x) => n + x.del, 0);
  return ` ${plural(c.length, 'file')} changed${add ? `, ${add} insertion${add === 1 ? '' : 's'}(+)` : ''}${del ? `, ${del} deletion${del === 1 ? '' : 's'}(-)` : ''}`;
};
const statLines = (c) => {
  const w = Math.max(...c.map((x) => x.k.length));
  const nw = Math.max(...c.map((x) => String(x.add + x.del).length));
  return [
    ...c.map(
      (x) =>
        ` ${x.k.padEnd(w)} | ${String(x.add + x.del).padStart(nw)} \x1b[32m${'+'.repeat(Math.min(30, x.add))}\x1b[31m${'-'.repeat(Math.min(30, x.del))}\x1b[0m`,
    ),
    sum(c),
  ];
};
const modes = (c) =>
  c.flatMap((x) =>
    !x.a
      ? [` create mode 100${x.b[1] ? '755' : '644'} ${x.k}`]
      : !x.b
        ? [` delete mode 100${x.a[1] ? '755' : '644'} ${x.k}`]
        : [],
  );
function patch(p, c, out) {
  for (const x of c) {
    const bold = (s) => out(p.piped ? s : `\x1b[1m${s}\x1b[0m`);
    bold(`diff --git a/${x.k} b/${x.k}`);
    if (!x.a) bold(`new file mode 100${x.b[1] ? '755' : '644'}`);
    if (!x.b) bold(`deleted file mode 100${x.a[1] ? '755' : '644'}`);
    if (x.a && x.b && x.a[1] !== x.b[1]) {
      bold(`old mode 100${x.a[1] ? '755' : '644'}`);
      bold(`new mode 100${x.b[1] ? '755' : '644'}`);
    }
    if (x.x === x.y) continue;
    bold(
      `index ${short(x.a?.[0] || '0000000')}..${short(x.b?.[0] || '0000000')}${x.a && x.b ? ' 100644' : ''}`,
    );
    bold(`--- ${x.a ? `a/${x.k}` : '/dev/null'}`);
    bold(`+++ ${x.b ? `b/${x.k}` : '/dev/null'}`);
    unified(x.x, x.y, (s) => out(paintDiff(p, s)));
  }
}
const day = (t) => {
  const d = new Date(t);
  return `${d.toLocaleString('en', { weekday: 'short' })} ${d.toLocaleString('en', { month: 'short' })} ${d.getDate()} ${d.toTimeString().slice(0, 8)} ${d.getFullYear()} ${d.toTimeString().slice(12, 17)}`;
};

// Three-way merge of one file. Returns the text and whether it conflicts.
export function merge3(base, ours, theirs, name) {
  const cut = (t) => {
    const a = t.split('\n');
    if (a.at(-1) === '') a.pop();
    return a;
  };
  const B = cut(base);
  const H = [
    ...hunks(base, ours).map((h) => ({ ...h, w: 0 })),
    ...hunks(base, theirs).map((h) => ({ ...h, w: 1 })),
  ].sort((x, y) => x.a1 - y.a1 || x.a2 - y.a2 || x.w - y.w);
  const out = [];
  let at = 0;
  let bad = false;
  for (let i = 0; i < H.length;) {
    let end = H[i].a2;
    let j = i + 1;
    while (
      j < H.length &&
      (H[j].a1 < end || (H[j].a1 === end && H[j].w !== H[j - 1].w && (H[j].a1 === H[i].a1 || H[j].a1 <= end)))
    ) {
      end = Math.max(end, H[j].a2);
      j++;
    }
    const g = H.slice(i, j);
    const from = g[0].a1;
    out.push(...B.slice(at, from));
    const side = (w) => {
      const mine = g.filter((h) => h.w === w);
      let k = from;
      const o = [];
      for (const h of mine) {
        o.push(...B.slice(k, h.a1), ...h.add);
        k = h.a2;
      }
      o.push(...B.slice(k, end));
      return o;
    };
    const a = side(0);
    const b = side(1);
    const one = !g.some((h) => h.w === 0)
      ? b
      : !g.some((h) => h.w === 1)
        ? a
        : a.join('\n') === b.join('\n')
          ? a
          : null;
    if (one) out.push(...one);
    else {
      bad = true;
      out.push('<<<<<<< HEAD', ...a, '=======', ...b, `>>>>>>> ${name}`);
    }
    at = end;
    i = j;
  }
  out.push(...B.slice(at));
  return { text: out.length ? `${out.join('\n')}\n` : '', bad };
}

// A project from the real GitHub, as a repository with one commit.
async function real(p, url, branch) {
  if (CONFIG.offline) die('Cloning from GitHub needs internet. Upload your files in Files instead.');
  p.err('\x1b[90m[lab] Asking the real github.com…\x1b[0m\n');
  let g;
  try {
    g = await p.wait(fromGitHub(url, { branch }));
  } catch (e) {
    if (!e.git) throw e;
    die(e.message);
  }
  const r = remoteRepo(
    p.sys,
    url,
    [[g.msg, Object.fromEntries(Object.entries(g.files).map(([k, x]) => [k, x.t]))]],
    g.who,
  );
  const id = r.heads.main;
  const c = r.objs[id];
  c.t = g.t;
  for (const [k, x] of Object.entries(g.files)) c.tree[k][1] = x.x ? 1 : 0;
  if (g.branch !== 'main') {
    delete r.heads.main;
    r.heads[g.branch] = id;
  }
  r.main = g.branch;
  for (const [k, m] of g.meshes) (p.sys.meshes ??= new Map()).set(k, m);
  if (g.meshes.size) p.sys.emit('world');
  r.note = `\x1b[90m[lab] This is the newest version of branch ${g.branch}, without the history before it.${g.left ? ` ${g.left} pictures and other binary files are only here by name.` : ''}\x1b[0m\n`;
  return r;
}
const CMDS = {
  init(p, a, f) {
    const top = a[0] ? p.fs.abs(a[0], p.cwd) : p.cwd;
    p.fs.mkdir(top, { parents: true });
    const r = new Repo(p.fs, top);
    const again = p.fs.isDir(r.dir);
    if (!again) {
      r.put('HEAD', `ref: refs/heads/${f.b || 'main'}\n`);
      r.put('config', '[core]\n\trepositoryformatversion = 0\n\tfilemode = true\n');
      p.fs.mkdir(`${r.dir}/refs/heads`, { parents: true });
    }
    p.line(`${again ? 'Reinitialized existing' : 'Initialized empty'} Git repository in ${r.dir}/`);
  },
  async clone(p, a, f) {
    const url = a[0] || die('You must specify a repository to clone.');
    const name = a[1] || basename(url).replace(/\.git$/, '');
    const top = p.fs.abs(name, p.cwd);
    if (p.fs.exists(top) && p.fs.ls(top).length)
      die(`destination path '${name}' already exists and is not an empty directory.`);
    p.err(`Cloning into '${name}'...\n`);
    await p.sleep(500);
    let far = p.sys.remotes?.get(url);
    if (!far && GITHUB.test(url)) far = await real(p, url, f.b || f.branch);
    if (!far) die(`repository '${url}' not found`);
    const main = far.main || 'main';
    const r = new Repo(p.fs, top);
    r.put('HEAD', `ref: refs/heads/${main}\n`);
    r.put('objects/pack.json', JSON.stringify(far.objs));
    r.put(
      'config',
      unini({
        core: { repositoryformatversion: 0, filemode: true },
        'remote.origin': { url, fetch: '+refs/heads/*:refs/remotes/origin/*' },
        [`branch.${main}`]: { remote: 'origin', merge: `refs/heads/${main}` },
      }),
    );
    for (const [b, id] of Object.entries(far.heads)) r.put(`refs/remotes/origin/${b}`, `${id}\n`);
    r.put(`refs/heads/${main}`, `${far.heads[main]}\n`);
    r.checkout(r.tree(far.heads[main]), {});
    const n = Object.keys(far.objs).length;
    p.err(`remote: Enumerating objects: ${n}, done.\nReceiving objects: 100% (${n}/${n}), done.\n`);
    if (far.note) p.err(far.note);
  },
  config(p, a, f) {
    const g = !!f.global;
    const r = Repo.find(p.fs, p.cwd);
    if (f.l || f.list) {
      const all = {
        ...ini(p.fs.isFile(`${p.fs.home}/.gitconfig`) ? p.fs.read(`${p.fs.home}/.gitconfig`) : ''),
        ...ini(r?.file('config') || ''),
      };
      for (const [s, kv] of Object.entries(all))
        for (const [k, v] of Object.entries(kv)) p.line(`${s}.${k}=${v}`);
      return 0;
    }
    const path = g ? `${p.fs.home}/.gitconfig` : r ? `${r.dir}/config` : die('not in a git directory');
    const o = ini(p.fs.isFile(path) ? p.fs.read(path) : '');
    const [sec, key] = a[0].split('.');
    if (a.length < 2) {
      const v = r ? r.config(a[0]) : o[sec]?.[key];
      if (v === undefined) return 1;
      p.line(v);
      return 0;
    }
    (o[sec] ??= {})[key] = a[1];
    p.fs.write(path, unini(o));
    return 0;
  },
  status(p, a, f, r) {
    const s = r.status();
    const G = (x) => (p.piped ? x : `\x1b[32m${x}\x1b[0m`);
    const R = (x) => (p.piped ? x : `\x1b[31m${x}\x1b[0m`);
    const rel = (k) => {
      const here = p.cwd === r.top ? '' : `${p.cwd.slice(r.top.length + 1)}/`;
      return here && k.startsWith(here)
        ? k.slice(here.length)
        : here
          ? '../'.repeat(here.split('/').length - 1) + k
          : k;
    };
    const tracked = Object.keys(r.index);
    const loose = [
      ...new Set(
        s.loose.map((k) => {
          const seg = k.split('/');
          for (let i = 1; i < seg.length; i++) {
            const d = `${seg.slice(0, i).join('/')}/`;
            if (!tracked.some((t) => t.startsWith(d))) return d;
          }
          return k;
        }),
      ),
    ];
    if (f.s || f.short) {
      const M = { 'new file': 'A', modified: 'M', deleted: 'D' };
      const all = new Map();
      for (const [w, k] of s.staged) all.set(k, [M[w], ' ']);
      for (const [w, k] of s.changed) all.set(k, [all.get(k)?.[0] || ' ', M[w]]);
      for (const k of s.conf) all.set(k, ['U', 'U']);
      for (const [k, [x, y]] of [...all].sort()) p.line(`${G(x)}${R(y)} ${rel(k)}`);
      for (const k of loose) p.line(`${R('??')} ${rel(k)}`);
      return 0;
    }
    p.line(r.branch ? `On branch ${r.branch}` : `HEAD detached at ${short(r.head)}`);
    const up = r.branch && r.config && ini(r.file('config') || '')[`branch.${r.branch}`]?.remote;
    if (up) {
      const o = r.ref(`refs/remotes/${up}/${r.branch}`);
      if (o && r.head) {
        const mine = r.past(r.head);
        const theirs = r.past(o);
        const ahead = [...mine].filter((x) => !theirs.has(x)).length;
        const behind = [...theirs].filter((x) => !mine.has(x)).length;
        const n = `'${up}/${r.branch}'`;
        p.line(
          !ahead && !behind
            ? `Your branch is up to date with ${n}.`
            : ahead && behind
              ? `Your branch and ${n} have diverged,\nand have ${ahead} and ${behind} different commits each, respectively.`
              : ahead
                ? `Your branch is ahead of ${n} by ${plural(ahead, 'commit')}.\n  (use "git push" to publish your local commits)`
                : `Your branch is behind ${n} by ${plural(behind, 'commit')}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)`,
        );
        p.line();
      }
    }
    if (r.file('MERGE_HEAD'))
      p.line(
        s.conf.length
          ? 'You have unmerged paths.\n  (fix conflicts and run "git commit")\n  (use "git merge --abort" to abort the merge)\n'
          : 'All conflicts fixed but you are still merging.\n  (use "git commit" to conclude merge)\n',
      );
    if (!r.head) p.line(`\n${f.first ? 'Initial commit' : 'No commits yet'}\n`);
    if (s.staged.length)
      p.line(
        `Changes to be committed:\n  (use "git ${r.head ? 'restore --staged' : 'rm --cached'} <file>..." to unstage)\n${s.staged.map(([w, k]) => `\t${G(`${`${w}:`.padEnd(12)}${rel(k)}`)}`).join('\n')}\n`,
      );
    if (s.conf.length)
      p.line(
        `Unmerged paths:\n  (use "git add <file>..." to mark resolution)\n${s.conf.map((k) => `\t${R(`both modified:   ${rel(k)}`)}`).join('\n')}\n`,
      );
    if (s.changed.length)
      p.line(
        `Changes not staged for commit:\n  (use "git add${s.changed.some(([w]) => w === 'deleted') ? '/rm' : ''} <file>..." to update what will be committed)\n  (use "git restore <file>..." to discard changes in working directory)\n${s.changed.map(([w, k]) => `\t${R(`${`${w}:`.padEnd(12)}${rel(k)}`)}`).join('\n')}\n`,
      );
    if (loose.length)
      p.line(
        `Untracked files:\n  (use "git add <file>..." to include in what will be committed)\n${loose.map((k) => `\t${R(rel(k))}`).join('\n')}\n`,
      );
    if (!s.staged.length)
      p.line(
        s.conf.length || s.changed.length
          ? 'no changes added to commit (use "git add" and/or "git commit -a")'
          : loose.length
            ? 'nothing added to commit but untracked files present (use "git add" to track)'
            : r.head
              ? 'nothing to commit, working tree clean'
              : 'nothing to commit (create/copy files and use "git add" to track)',
      );
    return 0;
  },
  add(p, a, f, r) {
    if (!a.length && !f.A && !f.all) {
      p.err("Nothing specified, nothing added.\nhint: Maybe you wanted to say 'git add .'?\n");
      return 0;
    }
    const W = r.work();
    const I = r.index;
    const conf = new Set(JSON.parse(r.file('conflicts') || '[]'));
    for (const x of f.A || f.all ? ['/'] : a) {
      const abs = x === '/' ? r.top : p.fs.abs(x, p.cwd);
      const rel = abs === r.top ? '' : abs.slice(r.top.length + 1);
      const hit = (k) => !rel || k === rel || k.startsWith(`${rel}/`);
      let n = 0;
      if (r.skipped.has(rel) || [...r.skipped].some((s) => rel.startsWith(`${s}/`))) {
        p.err(
          `The following paths are ignored by one of your .gitignore files:\n${rel}\nhint: Use -f if you really want to add them.\n`,
        );
        return 1;
      }
      for (const k of Object.keys(W))
        if (hit(k)) {
          I[k] = [r.blob(W[k].t), +W[k].x];
          conf.delete(k);
          n++;
        }
      for (const k of Object.keys(I))
        if (hit(k) && !W[k] && !p.fs.isFile(`${r.top}/${k}`)) {
          delete I[k];
          conf.delete(k);
          n++;
        }
      if (!n && rel && !p.fs.exists(abs)) die(`pathspec '${x}' did not match any files`);
    }
    r.index = I;
    if (r.file('conflicts')) {
      if (conf.size) r.put('conflicts', JSON.stringify([...conf]));
      else r.drop('conflicts');
    }
    return 0;
  },
  commit(p, a, f, r) {
    if (f.a || f.all) {
      const s = r.status();
      const I = r.index;
      for (const [w, k] of s.changed)
        if (w === 'deleted') delete I[k];
        else I[k] = [r.blob(p.fs.read(`${r.top}/${k}`)), +p.fs.node(`${r.top}/${k}`).x];
      r.index = I;
    }
    const s = r.status();
    if (s.conf.length) {
      p.err(
        "error: Committing is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.\n",
      );
      return 128;
    }
    const name = r.config('user.name');
    const mail = r.config('user.email');
    const mh = r.file('MERGE_HEAD')?.trim();
    if (!s.staged.length && !mh && !f.amend && !f['allow-empty']) {
      CMDS.status(p, [], { first: true }, r);
      return 1;
    }
    if (!name || !mail) {
      p.err(
        'Author identity unknown\n\n*** Please tell me who you are.\n\nRun\n\n  git config --global user.email "you@example.com"\n  git config --global user.name "Your Name"\n\nto set your account\'s default identity.\nOmit --global to set the identity only in this repository.\n\nfatal: unable to auto-detect email address\n',
      );
      return 128;
    }
    const old = r.head;
    const msg = f.m
      ? [f.m].flat().join('\n\n')
      : mh
        ? r.file('MERGE_MSG').trim()
        : f.amend
          ? r.objs[old].msg
          : null;
    if (!msg) {
      p.err('error: there was no message. In this lab, give it on the line: git commit -m "What changed"\n');
      return 1;
    }
    const parents = f.amend ? r.objs[old].parents : [old, mh].filter(Boolean);
    const id = r.commit(msg, parents, r.index, `${name} <${mail}>`, p.sys.sched.wallMs);
    const c = changes(r, r.tree(parents[0]), r.index);
    r.move(id);
    for (const x of ['MERGE_HEAD', 'MERGE_MSG', 'conflicts']) r.drop(x);
    p.line(
      `[${r.branch || 'detached HEAD'}${parents.length ? '' : ' (root-commit)'} ${short(id)}] ${msg.split('\n')[0]}`,
    );
    if (parents.length < 2) {
      p.line(sum(c));
      modes(c).forEach((l) => p.line(l));
    }
    return 0;
  },
  async log(p, a, f, r) {
    if (!r.head) die(`your current branch '${r.branch}' does not have any commits yet`);
    let ids;
    let path = null;
    const from = [];
    for (const x of a) {
      if (x.includes('..')) {
        const [u, v] = x.split('..');
        const no = r.past(r.need(u || 'HEAD'));
        ids = r.log([r.need(v || 'HEAD')]).filter((i) => !no.has(i));
      } else if (r.resolve(x)) from.push(r.resolve(x));
      else if (p.fs.exists(p.fs.abs(x, p.cwd))) path = p.fs.abs(x, p.cwd).slice(r.top.length + 1);
      else r.need(x);
    }
    ids ??= r.log(
      f.all
        ? [
            ...r.list('heads').map((b) => r.ref(`refs/heads/${b}`)),
            ...r.list('remotes').map((b) => r.ref(`refs/remotes/${b}`)),
            r.head,
          ].filter(Boolean)
        : from.length
          ? from
          : [r.head],
    );
    if (path)
      ids = ids.filter((i) =>
        changes(r, r.tree(r.objs[i].parents[0]), r.tree(i)).some(
          (c) => c.k === path || c.k.startsWith(`${path}/`),
        ),
      );
    const n = Number(f.n ?? f['max-count'] ?? 1e9);
    const L = [];
    const lanes = [];
    const col = (i) => `\x1b[${[31, 32, 33, 34, 35, 36][i % 6]}m`;
    const bars = (mark = -1) => lanes.map((_, i) => (i === mark ? '*' : `${col(i)}|\x1b[0m`)).join(' ');
    for (const id of ids.slice(0, n)) {
      const c = r.objs[id];
      const nm = r.names(id);
      const deco =
        nm.length && (!p.piped || f.decorate)
          ? ` \x1b[33m(\x1b[0m${nm.join('\x1b[33m, \x1b[0m')}\x1b[33m)\x1b[0m`
          : '';
      let g = '';
      let after = null;
      let pad = '';
      if (f.graph) {
        let k = lanes.indexOf(id);
        if (k < 0) {
          lanes.push(id);
          k = lanes.length - 1;
        }
        g = `${bars(k)} `;
        const dup = lanes.map((x, i) => (x === id && i !== k ? i : -1)).filter((i) => i >= 0);
        const [p1, p2] = c.parents;
        if (p1) lanes[k] = p1;
        if (p2) {
          lanes.splice(k + 1, 0, p2);
          after = `${lanes
            .slice(0, k + 1)
            .map((_, i) => `${col(i)}|\x1b[0m`)
            .join(' ')}${col(k + 1)}\\\x1b[0m`;
        } else if (!p1) lanes.splice(k, 1);
        for (const i of dup.reverse()) lanes.splice(i, 1);
        const same = lanes.findIndex((x, i) => lanes.indexOf(x) < i);
        if (same > 0 && !p2) {
          after = `${lanes
            .slice(0, same)
            .map((_, i) => `${col(i)}|\x1b[0m`)
            .join(' ')}${col(same)}/\x1b[0m`;
          lanes.splice(same, 1);
        }
        pad = `${bars()} `;
      }
      if (f.oneline) L.push(`${g}\x1b[33m${short(id)}\x1b[0m${deco} ${c.msg.split('\n')[0]}`);
      else {
        if (L.length) L.push(f.graph ? pad.trimEnd() : '');
        L.push(`${g}\x1b[33mcommit ${id}\x1b[0m${deco}`);
        if (c.parents.length > 1) L.push(`${pad}Merge: ${c.parents.map(short).join(' ')}`);
        L.push(
          `${pad}Author: ${c.who}`,
          `${pad}Date:   ${day(c.t)}`,
          pad.trimEnd(),
          ...c.msg.split('\n').map((l) => `${pad}    ${l}`),
        );
      }
      if (after) L.push(after);
      if (f.stat || f.p) {
        const ch = changes(r, r.tree(c.parents[0]), c.tree);
        if (!f.oneline) L.push('');
        if (f.p) patch(p, ch, (s) => L.push(s));
        else L.push(...statLines(ch));
      }
    }
    const text = `${L.join('\n')}\n`;
    const plain = p.piped ? text.replace(/\x1b\[[\d;]*m/g, '') : text;
    if (!p.piped && L.length > (p.tty?.rows || 24) - 1) return pager(p, plain, 'git log');
    p.out(plain);
    return 0;
  },
  diff(p, a, f, r) {
    const I = r.index;
    let A;
    let B;
    const revs = a.filter((x) => r.resolve(x) && !p.fs.exists(p.fs.abs(x, p.cwd)));
    const paths = a
      .filter((x) => !revs.includes(x) && x !== '--')
      .map((x) => p.fs.abs(x, p.cwd).slice(r.top.length + 1));
    const W = () => {
      const w = r.work();
      const o = {};
      for (const k of Object.keys(I))
        if (w[k]) {
          const h = blobId(w[k].t);
          r.objs[h] ??= { b: w[k].t };
          o[k] = [h, +w[k].x];
        }
      return o;
    };
    if (f.staged || f.cached) {
      A = r.tree(r.head);
      B = I;
    } else if (revs.length === 2) [A, B] = revs.map((x) => r.tree(r.resolve(x)));
    else if (revs.length) {
      A = r.tree(r.resolve(revs[0]));
      B = W();
    } else {
      A = I;
      B = W();
    }
    let c = changes(r, A, B);
    if (paths.length) c = c.filter((x) => paths.some((q) => !q || x.k === q || x.k.startsWith(`${q}/`)));
    if (f.stat) {
      if (c.length) statLines(c).forEach((l) => p.line(l));
    } else if (f['name-only']) c.forEach((x) => p.line(x.k));
    else patch(p, c, (s) => p.line(s));
    return 0;
  },
  show(p, a, f, r) {
    const id = r.need(a[0] || 'HEAD');
    const c = r.objs[id];
    p.line(
      `\x1b[33mcommit ${id}\x1b[0m\nAuthor: ${c.who}\nDate:   ${day(c.t)}\n\n${c.msg
        .split('\n')
        .map((l) => `    ${l}`)
        .join('\n')}\n`,
    );
    const ch = changes(r, r.tree(c.parents[0]), c.tree);
    if (f.stat) statLines(ch).forEach((l) => p.line(l));
    else patch(p, ch, (s) => p.line(s));
    return 0;
  },
  branch(p, a, f, r) {
    if (f.d || f.D) {
      const b = a[0];
      const id = r.ref(`refs/heads/${b}`);
      if (!id) {
        p.err(`error: branch '${b}' not found\n`);
        return 1;
      }
      if (b === r.branch) {
        p.err(`error: cannot delete branch '${b}' used by worktree at '${r.top}'\n`);
        return 1;
      }
      if (f.d && !r.past(r.head).has(id)) {
        p.err(
          `error: the branch '${b}' is not fully merged\nhint: If you are sure you want to delete it, run 'git branch -D ${b}'\n`,
        );
        return 1;
      }
      r.drop(`refs/heads/${b}`);
      p.line(`Deleted branch ${b} (was ${short(id)}).`);
      return 0;
    }
    if (f.m || f.M) {
      const to = a.at(-1);
      const from = a.length > 1 ? a[0] : r.branch;
      const id = r.ref(`refs/heads/${from}`);
      if (from === r.branch) r.put('HEAD', `ref: refs/heads/${to}\n`);
      if (id) {
        r.drop(`refs/heads/${from}`);
        r.put(`refs/heads/${to}`, `${id}\n`);
      }
      return 0;
    }
    if (a[0]) {
      if (r.ref(`refs/heads/${a[0]}`)) die(`a branch named '${a[0]}' already exists`);
      r.put(`refs/heads/${a[0]}`, `${r.need(a[1] || 'HEAD')}\n`);
      return 0;
    }
    for (const b of r.list('heads')) p.line(b === r.branch ? `* \x1b[32m${b}\x1b[0m` : `  ${b}`);
    if (f.a || f.r) for (const b of r.list('remotes')) p.line(`  \x1b[31mremotes/${b}\x1b[0m`);
    return 0;
  },
  switch(p, a, f, r) {
    const make = f.c || f.C || f.b;
    const b = make === true ? a.shift() : make || a[0];
    if (!b) die('missing branch or commit argument');
    if (make) {
      if (r.ref(`refs/heads/${b}`)) die(`a branch named '${b}' already exists`);
      const at = a[0] && r.resolve(a[0]) ? r.resolve(a[0]) : r.head;
      if (at) {
        if (at !== r.head) r.checkout(r.tree(at));
        r.put(`refs/heads/${b}`, `${at}\n`);
      }
      r.put('HEAD', `ref: refs/heads/${b}\n`);
      p.err(`Switched to a new branch '${b}'\n`);
      return 0;
    }
    if (b === r.branch) {
      p.err(`Already on '${b}'\n`);
      return 0;
    }
    let id = r.ref(`refs/heads/${b}`);
    const far = !id && r.ref(`refs/remotes/origin/${b}`);
    if (far) {
      r.put(`refs/heads/${b}`, `${far}\n`);
      id = far;
    }
    if (!id && !f.detach && !f.co) die(`invalid reference: ${b}`);
    id ||= r.resolve(b);
    if (!id) {
      p.err(`error: pathspec '${b}' did not match any file(s) known to git\n`);
      return 1;
    }
    if (!safe(p, r, id, f.co ? 'checkout' : 'checkout')) return 1;
    const dirty = carry(p, r, r.tree(id));
    if (r.ref(`refs/heads/${b}`)) {
      r.put('HEAD', `ref: refs/heads/${b}\n`);
      p.err(`Switched to branch '${b}'\n`);
    } else {
      r.put('HEAD', `${id}\n`);
      p.err(
        `Note: switching to '${b}'.\n\nYou are in 'detached HEAD' state. You can look around and go back with:\n\n  git switch main\n\nHEAD is now at ${short(id)} ${r.objs[id].msg.split('\n')[0]}\n`,
      );
    }
    for (const k of dirty) p.line(`M\t${k}`);
    return 0;
  },
  checkout(p, a, f, r) {
    const i = p.argv.indexOf('--');
    if (
      i > 0 ||
      (a[0] &&
        !r.resolve(a[0]) &&
        !r.ref(`refs/remotes/origin/${a[0]}`) &&
        p.fs.exists(p.fs.abs(a[0], p.cwd))) ||
      (a.length > 1 && !f.b)
    ) {
      const src = a.length > 1 && r.resolve(a[0]) ? a[0] : null;
      return CMDS.restore(p, src ? a.slice(1) : a, src ? { s: src, staged: true, worktree: true } : {}, r);
    }
    return CMDS.switch(p, a, { ...f, co: true }, r);
  },
  restore(p, a, f, r) {
    if (!a.length) die('you must specify path(s) to restore');
    const I = r.index;
    const H = f.s || f.source ? r.tree(r.need(f.s || f.source)) : f.staged || f.S ? r.tree(r.head) : I;
    let n = 0;
    for (const x of a) {
      const rel = p.fs.abs(x, p.cwd).slice(r.top.length + 1);
      const keys = [...new Set([...Object.keys(H), ...Object.keys(I)])].filter(
        (k) => !rel || k === rel || k.startsWith(`${rel}/`),
      );
      if (!keys.length) {
        p.err(`error: pathspec '${x}' did not match any file(s) known to git\n`);
        return 1;
      }
      for (const k of keys) {
        n++;
        if (f.staged || f.S) {
          if (H[k]) I[k] = H[k];
          else delete I[k];
          if (!f.worktree) continue;
        }
        if (H[k]) {
          p.fs.mkdir(dirname(`${r.top}/${k}`), { parents: true });
          p.fs.write(`${r.top}/${k}`, r.text(H[k][0]), { exec: !!H[k][1] });
        }
      }
    }
    r.index = I;
    if (p.argv[1] === 'checkout') p.err(`Updated ${plural(n, 'path')} from the index\n`);
    return 0;
  },
  merge(p, a, f, r) {
    if (f.abort) {
      if (!r.file('MERGE_HEAD')) die('There is no merge to abort (MERGE_HEAD missing).');
      for (const x of ['MERGE_HEAD', 'MERGE_MSG', 'conflicts']) r.drop(x);
      r.checkout(r.tree(r.head));
      return 0;
    }
    if (r.file('MERGE_HEAD')) die('You have not concluded your merge (MERGE_HEAD exists).');
    const name = a[0] || die('No remote for the current branch.');
    const id = r.resolve(name) || (p.err(`merge: ${name} - not something we can merge\n`), null);
    if (!id) return 1;
    const h = r.head;
    if (r.past(h).has(id)) {
      p.line('Already up to date.');
      return 0;
    }
    if (!safe(p, r, id, 'merge')) return 1;
    const base = r.base(h, id);
    if (base === h && !f['no-ff']) {
      const c = changes(r, r.tree(h), r.tree(id));
      p.line(`Updating ${short(h)}..${short(id)}\nFast-forward`);
      carry(p, r, r.tree(id));
      r.move(id);
      statLines(c).forEach((l) => p.line(l));
      modes(c).forEach((l) => p.line(l));
      return 0;
    }
    const [B, O, T] = [base, h, id].map((x) => r.tree(x));
    const out = {};
    const conf = [];
    const files = {};
    for (const k of new Set([...Object.keys(O), ...Object.keys(T)])) {
      const [b, o, t] = [B[k]?.[0], O[k]?.[0], T[k]?.[0]];
      if (o === t || t === b) {
        if (O[k]) out[k] = O[k];
        continue;
      }
      if (o === b) {
        if (T[k]) out[k] = T[k];
        continue;
      }
      p.line(`Auto-merging ${k}`);
      const m = merge3(b ? r.text(b) : '', o ? r.text(o) : '', t ? r.text(t) : '', name);
      if (m.bad) {
        conf.push(k);
        files[k] = m.text;
        out[k] = O[k] || T[k];
        p.line(`CONFLICT (${b ? 'content' : 'add/add'}): Merge conflict in ${k}`);
      } else out[k] = [r.blob(m.text), O[k]?.[1] ?? T[k]?.[1] ?? 0];
    }
    carry(p, r, out);
    const who = `${r.config('user.name') || 'Kit'} <${r.config('user.email') || 'kit@example.com'}>`;
    const msg = `Merge ${name.startsWith('origin/') ? 'remote-tracking branch' : 'branch'} '${name}'${r.branch === 'main' ? '' : ` into ${r.branch}`}`;
    if (conf.length) {
      for (const k of conf) p.fs.write(`${r.top}/${k}`, files[k]);
      r.put('MERGE_HEAD', `${id}\n`);
      r.put('MERGE_MSG', `${msg}\n`);
      r.put('conflicts', JSON.stringify(conf));
      p.line('Automatic merge failed; fix conflicts and then commit the result.');
      return 1;
    }
    const c = changes(r, O, out);
    const m = r.commit(f.m ? [f.m].flat().join('\n') : msg, [h, id], out, who, p.sys.sched.wallMs);
    r.move(m);
    p.line("Merge made by the 'ort' strategy.");
    statLines(c).forEach((l) => p.line(l));
    modes(c).forEach((l) => p.line(l));
    return 0;
  },
  stash(p, a, f, r) {
    const L = JSON.parse(r.file('stash') || '[]');
    const v = a[0] || 'push';
    if (v === 'list') {
      L.forEach((s, i) => p.line(`stash@{${i}}: ${s.msg}`));
      return 0;
    }
    if (v === 'push' || v === 'save') {
      const s = r.status();
      if (!s.staged.length && !s.changed.length) {
        p.line('No local changes to save');
        return 0;
      }
      const w = {};
      const W = r.work();
      for (const k of Object.keys(r.index)) if (W[k]) w[k] = [r.blob(W[k].t), +W[k].x];
      const msg = f.m
        ? `On ${r.branch}: ${[f.m].flat()[0]}`
        : `WIP on ${r.branch}: ${short(r.head)} ${r.objs[r.head].msg.split('\n')[0]}`;
      L.unshift({ msg, w, base: r.head });
      r.put('stash', JSON.stringify(L));
      r.checkout(r.tree(r.head));
      p.line(`Saved working directory and index state ${msg}`);
      return 0;
    }
    if (!L.length) {
      p.err('No stash entries found.\n');
      return 1;
    }
    if (v === 'drop') {
      const gone = L.shift();
      r.put('stash', JSON.stringify(L));
      p.line(`Dropped refs/stash@{0} (${sha1(JSON.stringify(gone))})`);
      return 0;
    }
    const s = L[0];
    const B = r.tree(s.base);
    const H = r.tree(r.head);
    let bad = false;
    for (const k of new Set([...Object.keys(s.w), ...Object.keys(B)])) {
      if (s.w[k]?.[0] === B[k]?.[0] && s.w[k]?.[1] === B[k]?.[1]) continue;
      if (!s.w[k]) {
        if (p.fs.isFile(`${r.top}/${k}`)) p.fs.rm(`${r.top}/${k}`);
        continue;
      }
      const m = merge3(
        r.text(B[k]?.[0]),
        r.text(H[k]?.[0] || B[k]?.[0]),
        r.text(s.w[k][0]),
        'Stashed changes',
      );
      bad ||= m.bad;
      p.fs.mkdir(dirname(`${r.top}/${k}`), { parents: true });
      p.fs.write(`${r.top}/${k}`, m.text, { exec: !!s.w[k][1] });
    }
    CMDS.status(p, [], {}, r);
    if (v === 'pop' && !bad) {
      L.shift();
      r.put('stash', JSON.stringify(L));
      p.line(`Dropped refs/stash@{0} (${sha1(JSON.stringify(s))})`);
    }
    return bad ? 1 : 0;
  },
  reset(p, a, f, r) {
    const paths = a.filter((x) => !r.resolve(x));
    if (paths.length) return CMDS.restore(p, paths, { staged: true }, r);
    const id = r.need(a[0] || 'HEAD');
    if (f.hard) {
      r.checkout(r.tree(id));
      r.move(id);
      p.line(`HEAD is now at ${short(id)} ${r.objs[id].msg.split('\n')[0]}`);
      for (const x of ['MERGE_HEAD', 'MERGE_MSG', 'conflicts']) r.drop(x);
      return 0;
    }
    r.move(id);
    if (!f.soft) {
      r.index = r.tree(id);
      const s = r.status();
      if (s.changed.length)
        p.line(
          `Unstaged changes after reset:\n${s.changed.map(([w, k]) => `${w === 'deleted' ? 'D' : 'M'}\t${k}`).join('\n')}`,
        );
    }
    return 0;
  },
  revert(p, a, f, r) {
    const id = r.need(a[0] || die('missing commit'));
    const c = r.objs[id];
    const P0 = r.tree(c.parents[0]);
    const C = c.tree;
    const H = { ...r.tree(r.head) };
    for (const k of new Set([...Object.keys(P0), ...Object.keys(C)])) {
      if (P0[k]?.[0] === C[k]?.[0]) continue;
      if (!P0[k]) {
        delete H[k];
        continue;
      }
      const m = merge3(r.text(C[k]?.[0]), r.text(H[k]?.[0]), r.text(P0[k][0]), `parent of ${short(id)}`);
      if (m.bad) {
        p.err(
          `error: could not revert ${short(id)}... ${c.msg.split('\n')[0]}\nhint: Later changes touch the same lines.\n`,
        );
        return 1;
      }
      H[k] = [r.blob(m.text), P0[k][1]];
    }
    const msg = `Revert "${c.msg.split('\n')[0]}"`;
    const n = r.commit(
      `${msg}\n\nThis reverts commit ${id}.`,
      [r.head],
      H,
      `${r.config('user.name') || 'Kit'} <${r.config('user.email') || 'kit@example.com'}>`,
      p.sys.sched.wallMs,
    );
    const ch = changes(r, r.tree(r.head), H);
    r.checkout(H);
    r.move(n);
    p.line(`[${r.branch} ${short(n)}] ${msg}\n${sum(ch)}`);
    return 0;
  },
  rm(p, a, f, r) {
    const I = r.index;
    for (const x of a) {
      const k = p.fs.abs(x, p.cwd).slice(r.top.length + 1);
      const hit = Object.keys(I).filter((q) => q === k || (f.r && q.startsWith(`${k}/`)));
      if (!hit.length) die(`pathspec '${x}' did not match any files`);
      for (const q of hit) {
        delete I[q];
        if (!f.cached && p.fs.isFile(`${r.top}/${q}`)) p.fs.rm(`${r.top}/${q}`);
        p.line(`rm '${q}'`);
      }
    }
    r.index = I;
    return 0;
  },
  mv(p, a, f, r) {
    const [x, y] = a.map((z) => p.fs.abs(z, p.cwd));
    const to = p.fs.isDir(y) ? `${y}/${basename(x)}` : y;
    p.fs.move(x, to);
    const I = r.index;
    const k = x.slice(r.top.length + 1);
    if (I[k]) {
      I[to.slice(r.top.length + 1)] = I[k];
      delete I[k];
      r.index = I;
    }
    return 0;
  },
  tag(p, a, f, r) {
    if (!a[0]) {
      r.list('tags').forEach((t) => p.line(t));
      return 0;
    }
    r.put(`refs/tags/${a[0]}`, `${r.need(a[1] || 'HEAD')}\n`);
    return 0;
  },
  remote(p, a, f, r) {
    const o = ini(r.file('config') || '');
    if (a[0] === 'add') {
      if (o[`remote.${a[1]}`]) {
        p.err(`error: remote ${a[1]} already exists.\n`);
        return 3;
      }
      o[`remote.${a[1]}`] = { url: a[2], fetch: `+refs/heads/*:refs/remotes/${a[1]}/*` };
      r.put('config', unini(o));
      return 0;
    }
    if (a[0] === 'set-url') {
      o[`remote.${a[1]}`].url = a[2];
      r.put('config', unini(o));
      return 0;
    }
    if (a[0] === 'remove' || a[0] === 'rm') {
      delete o[`remote.${a[1]}`];
      r.put('config', unini(o));
      return 0;
    }
    for (const k of Object.keys(o)) {
      const m = /^remote\.(.*)$/.exec(k);
      if (m) p.line(f.v ? `${m[1]}\t${o[k].url} (fetch)\n${m[1]}\t${o[k].url} (push)` : m[1]);
    }
    return 0;
  },
  async push(p, a, f, r) {
    const o = ini(r.file('config') || '');
    const name = a[0] || o[`branch.${r.branch}`]?.remote || 'origin';
    const url = o[`remote.${name}`]?.url;
    if (!url) {
      p.err(
        a[0]
          ? `fatal: '${name}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n`
          : 'fatal: No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>\n',
      );
      return 128;
    }
    const b = a[1] || r.branch;
    if (!a[1] && !o[`branch.${b}`] && !f.u) {
      p.err(
        `fatal: The current branch ${b} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream ${name} ${b}\n\n`,
      );
      return 128;
    }
    await p.sleep(500);
    const far = p.sys.remotes?.get(url);
    if (!far) die(`repository '${url}' not found`);
    const id = r.ref(`refs/heads/${b}`);
    if (!id) {
      p.err(`error: src refspec ${b} does not match any\nerror: failed to push some refs to '${url}'\n`);
      return 1;
    }
    const old = far.heads[b];
    if (old === id) {
      p.err('Everything up-to-date\n');
      return 0;
    }
    if (old && !f.f && !f.force && !(r.objs[old] && r.past(id).has(old))) {
      p.err(
        `To ${url}\n ! [rejected]        ${b} -> ${b} (fetch first)\nerror: failed to push some refs to '${url}'\nhint: Updates were rejected because the remote contains work that you do not\nhint: have locally. If you want to integrate the remote changes, use\nhint: 'git pull' before pushing again.\n`,
      );
      return 1;
    }
    far.objs = { ...far.objs, ...r.objs };
    far.heads[b] = id;
    r.put(`refs/remotes/${name}/${b}`, `${id}\n`);
    p.err(
      `To ${url}\n ${old ? `  ${short(old)}..${short(id)}  ${b} -> ${b}` : `* [new branch]      ${b} -> ${b}`}\n`,
    );
    if (f.u || f['set-upstream']) {
      o[`branch.${b}`] = { remote: name, merge: `refs/heads/${b}` };
      r.put('config', unini(o));
      p.line(`branch '${b}' set up to track '${name}/${b}'.`);
    }
    return 0;
  },
  async fetch(p, a, f, r) {
    const url = ini(r.file('config') || '')['remote.origin']?.url;
    if (!url) return 0;
    await p.sleep(400);
    const far = p.sys.remotes?.get(url);
    if (!far) die(`repository '${url}' not found`);
    for (const [k, v] of Object.entries(far.objs)) if (!r.objs[k]) r.add(k, v);
    let said = false;
    for (const [b, id] of Object.entries(far.heads)) {
      const old = r.ref(`refs/remotes/origin/${b}`);
      if (old === id) continue;
      if (!said) p.err(`From ${url}\n`);
      said = true;
      p.err(
        old
          ? `   ${short(old)}..${short(id)}  ${b.padEnd(10)} -> origin/${b}\n`
          : ` * [new branch]      ${b.padEnd(10)} -> origin/${b}\n`,
      );
      r.put(`refs/remotes/origin/${b}`, `${id}\n`);
    }
    return 0;
  },
  async pull(p, a, f, r) {
    const c = await CMDS.fetch(p, a, f, r);
    if (c) return c;
    const b = a[1] || r.branch;
    if (!r.ref(`refs/remotes/origin/${b}`)) {
      p.err(`There is no tracking information for the current branch.\n`);
      return 1;
    }
    return CMDS.merge(p, [`origin/${b}`], {}, r);
  },
};
// Moves the working tree to another commit's files and keeps changes that are
// not committed yet in files that the move does not touch.
function carry(p, r, T) {
  const st = r.status();
  const H = r.tree(r.head);
  const was = r.index;
  const path = (k) => `${r.top}/${k}`;
  const dirty = new Map(
    [...st.changed, ...st.staged]
      .filter(([, k]) => T[k]?.[0] === H[k]?.[0])
      .map(([, k]) => [k, p.fs.isFile(path(k)) ? [p.fs.read(path(k)), p.fs.node(path(k)).x] : null]),
  );
  r.checkout(T);
  const I = r.index;
  for (const [k, v] of dirty) {
    if (v) p.fs.write(path(k), v[0], { exec: v[1] });
    else if (p.fs.isFile(path(k))) p.fs.rm(path(k));
    if (was[k]) I[k] = was[k];
    else delete I[k];
  }
  r.index = I;
  return [...dirty.keys()];
}
// Would switching or merging overwrite work that is not committed?
function safe(p, r, id, what) {
  const s = r.status();
  const T = r.tree(id);
  const H = r.tree(r.head);
  const hit = [...new Set([...s.changed, ...s.staged].map(([, k]) => k))].filter(
    (k) => T[k]?.[0] !== H[k]?.[0],
  );
  if (hit.length) {
    p.err(
      `error: Your local changes to the following files would be overwritten by ${what}:\n${hit.map((k) => `\t${k}`).join('\n')}\nPlease commit your changes or stash them before you ${what === 'merge' ? 'merge' : 'switch branches'}.\nAborting\n`,
    );
    return false;
  }
  const loose = s.loose.filter((k) => T[k] && blobId(p.fs.read(`${r.top}/${k}`)) !== T[k][0]);
  if (loose.length) {
    p.err(
      `error: The following untracked working tree files would be overwritten by ${what}:\n${loose.map((k) => `\t${k}`).join('\n')}\nPlease move or remove them before you ${what === 'merge' ? 'merge' : 'switch branches'}.\nAborting\n`,
    );
    return false;
  }
  return true;
}

const USAGE = `usage: git <command> [<args>]\n\nThese are the commands of this lab:\n\nstart a working area\n   clone     Copy a repository from a server\n   init      Turn this folder into a repository\n\nwork on the current change\n   add       Choose what goes into the next commit\n   restore   Throw away changes in files\n   rm, mv    Delete or rename files\n\nexamine the history and state\n   status    What has changed?\n   diff      Show the changes line by line\n   log       Show the commits\n   show      Show one commit\n\ngrow and change the history\n   commit    Record the chosen changes\n   branch    List, create or delete branches\n   switch    Go to another branch\n   merge     Join another branch into this one\n   stash     Put unfinished changes aside\n   revert    Undo a commit with a new commit\n   reset     Move the branch to another commit\n   tag       Give a commit a name\n\ncollaborate\n   remote    Which servers belong to this repository?\n   fetch     Download new commits\n   pull      Download and merge\n   push      Upload your commits\n`;
bin.git = async (p) => {
  let cwd = null;
  if (p.argv[1] === '-C') {
    cwd = p.fs.abs(p.argv[2], p.cwd);
    p.argv = ['git', ...p.argv.slice(3)];
  }
  if (cwd) p.cwd = cwd;
  const v = p.argv[1];
  if (!v || v === 'help' || v === '--help') {
    p.out(USAGE);
    return v ? 0 : 1;
  }
  if (v === '--version' || v === 'version') {
    p.line('git version 2.51.0');
    return 0;
  }
  if (!CMDS[v]) {
    p.err(`git: '${v}' is not a git command. See 'git --help'.\n`);
    return 1;
  }
  const msgs = [];
  const argv = ['git'];
  const valued =
    {
      commit: 'm',
      merge: 'm',
      stash: 'm',
      log: 'n',
      restore: 's',
      switch: 'cC',
      checkout: 'b',
      init: 'b',
      clone: 'b',
      push: '',
      config: '',
    }[v] || '';
  for (let i = 2; i < p.argv.length; i++) {
    const x = p.argv[i];
    if (valued.includes('m') && /^-(\w*)m$/.test(x)) {
      if (x.length > 2) argv.push(x.slice(0, -1));
      msgs.push(p.argv[++i] ?? '');
    } else if (valued.includes('m') && /^--message=/.test(x)) msgs.push(x.slice(10));
    else argv.push(x);
  }
  const [f, a] = flags(argv, valued.replace('m', ''));
  if (msgs.length) f.m = msgs;
  try {
    let r = null;
    if (!['init', 'clone', 'config'].includes(v)) {
      r = Repo.find(p.fs, p.cwd);
      if (!r) die('not a git repository (or any of the parent directories): .git');
    }
    return (await CMDS[v](p, a, f, r)) ?? 0;
  } catch (e) {
    if (e instanceof GitErr) {
      p.err(`${e.message}\n`);
      return e.code;
    }
    if (e instanceof FsError) {
      p.err(`fatal: ${e.path}: ${e.message}\n`);
      return 128;
    }
    throw e;
  }
};

// A repository on a pretend server: commits are [message, { file: text }].
export function remoteRepo(sys, url, commits, who = 'Mira <mira@example.com>') {
  const r = { objs: {}, heads: {} };
  let tree = {};
  let last = null;
  commits.forEach(([msg, files], i) => {
    tree = { ...tree };
    for (const [k, t] of Object.entries(files))
      if (t === null) delete tree[k];
      else {
        const h = blobId(t);
        r.objs[h] = { b: t };
        tree[k] = [h, /^#!/.test(t) ? 1 : 0];
      }
    const c = {
      tree,
      parents: last ? [last] : [],
      msg,
      who,
      t: sys.sched.wallMs - (commits.length - i) * 86400000,
    };
    last = sha1(`commit ${JSON.stringify(c)}`);
    r.objs[last] = c;
  });
  r.heads.main = last;
  (sys.remotes ??= new Map()).set(url, r);
  return r;
}
export function remoteCommit(sys, url, msg, files, who = 'Mira <mira@example.com>', b = 'main') {
  const r = sys.remotes.get(url);
  const last = r.heads[b];
  const tree = { ...r.objs[last].tree };
  for (const [k, t] of Object.entries(files)) {
    const h = blobId(t);
    r.objs[h] = { b: t };
    tree[k] = [h, 0];
  }
  const c = { tree, parents: [last], msg, who, t: sys.sched.wallMs };
  const id = sha1(`commit ${JSON.stringify(c)}`);
  r.objs[id] = c;
  r.heads[b] = id;
  return id;
}
