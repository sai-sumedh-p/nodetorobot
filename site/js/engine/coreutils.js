// Shell builtins and the everyday commands for files and text.
import { FsError, basename, dirname, globRe } from './vfs.js';
import { MathErr, Shell, escape, flow, strip, testOne, testTwo } from './shell.js';
import { columns } from './tty.js';

export const flags = (argv, valued = '') => {
  const f = {};
  const rest = [];
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') {
      rest.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      f[k] = v ?? true;
    } else if (/^-\d+$/.test(a)) f.n = Number(a.slice(1));
    else if (a.length > 1 && a[0] === '-') {
      for (let j = 1; j < a.length; j++) {
        if (valued.includes(a[j])) {
          f[a[j]] = a.slice(j + 1) || argv[++i];
          break;
        }
        f[a[j]] = true;
      }
    } else rest.push(a);
  }
  return [f, rest];
};
export const P = (p, s) => p.fs.abs(s, p.cwd);
export const fail = (p, s, code = 1) => {
  p.err(`${p.argv[0]}: ${s}\n`);
  return code;
};
const verb = (c, f) =>
  ({
    rm: `cannot remove '${f}': `,
    rmdir: `failed to remove '${f}': `,
    mkdir: `cannot create directory '${f}': `,
    ls: `cannot access '${f}': `,
    cp: `cannot stat '${f}': `,
    mv: `cannot stat '${f}': `,
    touch: `cannot touch '${f}': `,
    chmod: `cannot access '${f}': `,
    chown: `cannot access '${f}': `,
    du: `cannot access '${f}': `,
    tree: '',
    ln: `failed to create link '${f}': `,
    head: `cannot open '${f}' for reading: `,
    tail: `cannot open '${f}' for reading: `,
  })[c] ?? `${f}: `;
export const each = (p, list, fn) => {
  let code = 0;
  for (const f of list) {
    try {
      fn(f);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      let v = verb(p.argv[0], f);
      if (p.argv[0] === 'ls' && e.code === 'EACCES') v = `cannot open directory '${f}': `;
      if (p.argv[0] === 'chmod' && e.code === 'EPERM') v = `changing permissions of '${f}': `;
      if (p.argv[0] === 'chown' && e.code === 'EPERM') v = `changing ownership of '${f}': `;
      if (/^(cp|mv)$/.test(p.argv[0]) && e.code !== 'ENOENT')
        v = `cannot ${p.argv[0] === 'mv' ? `move '${f}'` : `create regular file '${e.path}'`}: `;
      p.err(`${p.argv[0]}: ${v}${e.message}\n`);
      code = 1;
    }
  }
  return code;
};

// A file that cannot be read stops the tool, with the words of the original.
const readable = (p, f) => {
  const t = p.argv[0].split('/').pop();
  const x = P(p, f);
  const say = (m, code) => {
    throw Object.assign(new Error(m), { friendly: true, code });
  };
  if (!p.fs.exists(x))
    say(
      t === 'sort'
        ? `sort: cannot read: ${f}: No such file or directory`
        : `${t}: ${f}: No such file or directory`,
      t === 'sort' ? 2 : 1,
    );
  if (p.fs.isDir(x))
    say(
      t === 'sort' ? `sort: read failed: ${f}: Is a directory` : `${t}: ${f}: Is a directory`,
      t === 'sort' ? 2 : 1,
    );
};
export async function* linesOf(p, files) {
  for (const f of files) if (f !== '-') readable(p, f);
  if (files.length) {
    for (const f of files) {
      const t = f === '-' ? await all(p, []) : p.fs.read(P(p, f));
      const a = t.split('\n');
      if (a.at(-1) === '') a.pop();
      for (const l of a) yield [l, f];
    }
    return;
  }
  for (;;) {
    const l = await p.wait(p.stdin ? p.stdin.readLine() : p.tty.readLine());
    if (l === null) return;
    yield [strip(l), ''];
  }
}
export const all = async (p, files) => {
  let s = '';
  for await (const [l] of linesOf(p, files)) s += `${l}\n`;
  return s;
};
// Runs another command the way a program such as sudo or xargs does.
// A child program sees the settings of its parent, also those given only for
// this one command (NAME=value in front of it).
export const sub = (p, argv, io = {}, sh = p.shell.fork()) => {
  if (sh !== p.shell && p.env)
    for (const [k, v] of Object.entries(p.env)) {
      sh.env[k] = v;
      sh.vars[k] = v;
    }
  return sh.pipeline([{ k: 'cmd', words: argv.map((s) => [{ s, q: 1 }]), assigns: [], redirs: [] }], {
    stdin: p.stdin,
    out: (s) => p.out(s),
    err: (s) => p.err(s),
    ...io,
  });
};
const tryFiles = async (p, files, fn) => {
  let code = 0;
  for (const f of files) {
    try {
      await fn(f);
    } catch (e) {
      if (!(e instanceof FsError)) throw e;
      p.err(`${p.argv[0]}: ${verb(p.argv[0], f)}${e.message}\n`);
      code = 1;
    }
  }
  return code;
};

const bits = (m) =>
  [6, 3, 0]
    .map((s) =>
      'rwx'
        .split('')
        .map((c, i) => ((m >> s) & (4 >> i) ? c : '-'))
        .join(''),
    )
    .join('');
export const modeOf = (n) => (n.c ? 'd' : '-') + bits(n.m);
const when = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getDate()).padStart(2)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
export const human = (b) => {
  if (b < 1024) return String(b);
  let i = -1;
  let x = b;
  do {
    x /= 1024;
    i++;
  } while (x >= 1024 && i < 4);
  return `${x < 10 ? (Math.ceil(x * 10) / 10).toFixed(1) : Math.ceil(x)}${'KMGTP'[i]}`;
};
const colour = (n, k) => (k.c ? `\x1b[1;34m${n}\x1b[0m` : k.x ? `\x1b[1;32m${n}\x1b[0m` : n);

export const bin = {
  async ls(p) {
    const [f, rest] = flags(p.argv.map((a) => (a === '-1' ? '--1' : a)));
    const bad = Object.keys(f).find((k) => k.length === 1 && !'laAhtrSR1dFisn'.includes(k));
    if (bad) {
      p.err(`ls: invalid option -- '${bad}'\nTry 'ls --help' for more information.\n`);
      return 2;
    }
    const list = rest.length ? rest : ['.'];
    const paint = (n, node) => (p.piped ? n : colour(n, node));
    const node = (base, n) =>
      p.fs.node(base === null ? P(p, n) : n === '..' ? dirname(P(p, base)) : P(p, `${base}/${n}`));
    const order = (names, base) => {
      const N = names.map((n) => [n, node(base, n)]);
      if (f.t) N.sort((a, b) => b[1].t - a[1].t);
      if (f.S) N.sort((a, b) => b[1].size - a[1].size);
      if (f.r) N.reverse();
      return N;
    };
    const show = (names, base) => {
      const N = order(names, base);
      if (f.l) {
        if (base !== null)
          p.line(
            `total ${f.h ? human(N.reduce((s, [, k]) => s + Math.ceil(k.size / 4096) * 4096, 0)) : N.reduce((s, [, k]) => s + Math.ceil(k.size / 4096) * 4, 0)}`,
          );
        const size = N.map(([, k]) => (f.h ? human(k.size) : String(k.size)));
        const w = Math.max(0, ...size.map((s) => s.length));
        const ow = Math.max(0, ...N.map(([, k]) => k.o.length));
        N.forEach(([n, k], i) =>
          p.line(
            `${modeOf(k)} ${k.c ? k.c.size + 2 : 1} ${k.o.padEnd(ow)} ${k.o.padEnd(ow)} ${size[i].padStart(w)} ${when(k.t || 0)} ${paint(n, k)}${f.F ? (k.c ? '/' : k.x ? '*' : '') : ''}`,
          ),
        );
      } else if (p.piped || f[1]) N.forEach(([n]) => p.line(n));
      else {
        const M = new Map(N);
        p.out(columns([...M.keys()], p.tty?.cols || 80, (n) => paint(n, M.get(n))));
      }
    };
    const files = [];
    const dirs = [];
    let code =
      each(p, list, (x) => {
        const n = p.fs.node(P(p, x));
        if (!n) throw new FsError('ENOENT', x);
        (n.c && !f.d ? dirs : files).push(x);
      }) && 2;
    if (files.length) show(files, null);
    let first = !files.length;
    const dir = (d) => {
      let names;
      const bad2 = each(p, [d], () => {
        names = p.fs.ls(P(p, d));
      });
      if (bad2) {
        code = 2;
        return;
      }
      if (!f.a && !f.A) names = names.filter((n) => !n.startsWith('.'));
      if (f.a) names = ['.', '..', ...names];
      if (list.length > 1 || f.R) p.line(`${first ? '' : '\n'}${d}:`);
      first = false;
      show(names, d);
      if (f.R)
        for (const n of names) if (!/^\.\.?$/.test(n) && p.fs.isDir(P(p, `${d}/${n}`))) dir(`${d}/${n}`);
    };
    dirs.forEach(dir);
    return code;
  },
  async cat(p) {
    const [f, rest] = flags(p.argv);
    let n = 0;
    const put = (t) => p.out(f.n ? t.replace(/^(?=.|\n)/gm, () => `${String(++n).padStart(6)}  `) : t);
    if (!rest.length) {
      for await (const [l] of linesOf(p, [])) put(`${l}\n`);
      return 0;
    }
    return each(p, rest, (x) => {
      const t = p.fs.read(P(p, x));
      put(t && !t.endsWith('\n') && !p.piped ? `${t}\n` : t);
    });
  },
  async echo(p) {
    let a = p.argv.slice(1);
    let nl = '\n';
    let esc = false;
    while (/^-[neE]+$/.test(a[0] || '')) {
      if (a[0].includes('n')) nl = '';
      if (a[0].includes('e')) esc = true;
      a = a.slice(1);
    }
    const s = a.join(' ');
    p.out((esc ? unescape(s) : s) + nl);
  },
  async printf(p) {
    const fmt = p.argv[1];
    if (fmt === undefined) {
      p.err('bash: printf: usage: printf format [arguments]\n');
      return 2;
    }
    const args = p.argv.slice(2);
    let out = '';
    let used = 0;
    do {
      used = args.length;
      out += unescape(fmt).replace(/%(%|[-+0 #]*\d*(?:\.\d+)?[sdifxXobcqeg])/g, (m, k) => {
        if (k === '%') return '%';
        const a = args.shift() ?? '';
        const q = /^([-+0 #]*)(\d*)(?:\.(\d+))?(.)$/.exec(k);
        let s = {
          s: () => (q[3] ? a.slice(0, Number(q[3])) : a),
          b: () => unescape(a),
          q: () => (/^[\w./-]+$/.test(a) ? a : `'${a}'`),
          c: () => a[0] || '',
          d: () => String(Math.trunc(Number(a) || 0)),
          i: () => String(Math.trunc(Number(a) || 0)),
          f: () => (Number(a) || 0).toFixed(q[3] ?? 6),
          e: () => (Number(a) || 0).toExponential(q[3] ?? 6),
          g: () => String(Number(a) || 0),
          x: () => Math.trunc(Number(a) || 0).toString(16),
          X: () =>
            Math.trunc(Number(a) || 0)
              .toString(16)
              .toUpperCase(),
          o: () => Math.trunc(Number(a) || 0).toString(8),
        }[q[4]]();
        if (q[1].includes('+') && Number(a) >= 0 && /[dif]/.test(q[4])) s = `+${s}`;
        const w = Number(q[2] || 0);
        return q[1].includes('-') ? s.padEnd(w) : s.padStart(w, q[1].includes('0') ? '0' : ' ');
      });
    } while (args.length && args.length < used);
    p.out(out);
  },
  async mkdir(p) {
    const [f, r] = flags(p.argv, 'm');
    if (!r.length) return fail(p, "missing operand\nTry 'mkdir --help' for more information.");
    return each(p, r, (x) => {
      p.fs.mkdir(P(p, x), { parents: !!(f.p || f.parents) });
      if (f.v) p.line(`mkdir: created directory '${x}'`);
    });
  },
  async touch(p) {
    const [, r] = flags(p.argv);
    if (!r.length) return fail(p, "missing file operand\nTry 'touch --help' for more information.");
    return each(p, r, (x) => {
      const a = P(p, x);
      const n = p.fs.node(a);
      if (!n) p.fs.write(a, '');
      else if (!p.fs.can(n, 'w')) throw new FsError('EACCES', x);
      else n.t = p.sys.sched.wallMs;
    });
  },
  async rm(p) {
    const [f, r] = flags(p.argv);
    if (!r.length) return f.f ? 0 : fail(p, "missing operand\nTry 'rm --help' for more information.");
    const deep = !!(f.r || f.R || f.recursive);
    let code = 0;
    for (const x of r) {
      const a = P(p, x);
      if (a === '/' && deep) {
        p.err(
          "rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe\n",
        );
        code = 1;
        continue;
      }
      if (/(^|\/)\.\.?$/.test(x)) {
        p.err(`rm: refusing to remove '.' or '..' directory: skipping '${x}'\n`);
        code = 1;
        continue;
      }
      if (!p.fs.exists(a) && f.f) continue;
      if (f.i && p.fs.exists(a)) {
        p.out(`rm: remove ${p.fs.isDir(a) ? 'directory' : 'regular file'} '${x}'? `);
        const l = await p.wait(p.stdin ? p.stdin.readLine() : p.tty.readLine());
        if (!/^y/i.test(l || '')) continue;
      }
      code =
        each(p, [x], () => {
          p.fs.rm(a, { recursive: deep });
          if (f.v) p.line(`removed '${x}'`);
        }) || code;
    }
    return code;
  },
  async rmdir(p) {
    return each(p, p.argv.slice(1), (x) => {
      const a = P(p, x);
      if (p.fs.ls(a).length) throw new FsError('ENOTEMPTY', x);
      p.fs.rm(a, { recursive: true });
    });
  },
  async cp(p) {
    const [f, r] = flags(p.argv);
    if (!r.length) return fail(p, "missing file operand\nTry 'cp --help' for more information.");
    if (r.length < 2)
      return fail(
        p,
        `missing destination file operand after '${r[0]}'\nTry 'cp --help' for more information.`,
      );
    const to = r.pop();
    const dst = P(p, to);
    if (r.length > 1 && !p.fs.isDir(dst)) return fail(p, `target '${to}': No such file or directory`);
    return each(p, r, (x) => {
      const a = P(p, x);
      if (p.fs.isDir(a) && !(f.r || f.R || f.a)) {
        p.err(`cp: -r not specified; omitting directory '${x}'\n`);
        return;
      }
      const t = p.fs.isDir(dst) ? `${dst === '/' ? '' : dst}/${basename(a)}` : dst;
      if (t === a) {
        p.err(`cp: '${x}' and '${to}' are the same file\n`);
        return;
      }
      if (f.n && p.fs.exists(t)) return;
      p.fs.copy(a, t);
      if (f.v) p.line(`'${x}' -> '${t}'`);
    });
  },
  async mv(p) {
    const [f, r] = flags(p.argv);
    if (!r.length) return fail(p, "missing file operand\nTry 'mv --help' for more information.");
    if (r.length < 2)
      return fail(
        p,
        `missing destination file operand after '${r[0]}'\nTry 'mv --help' for more information.`,
      );
    const to = r.pop();
    const dst = P(p, to);
    if (r.length > 1 && !p.fs.isDir(dst)) return fail(p, `target '${to}': No such file or directory`);
    return each(p, r, (x) => {
      const a = P(p, x);
      if (!p.fs.exists(a)) throw new FsError('ENOENT', x);
      const t = p.fs.isDir(dst) ? `${dst === '/' ? '' : dst}/${basename(a)}` : dst;
      if (t === a) {
        p.err(`mv: '${x}' and '${to}' are the same file\n`);
        return;
      }
      if (t.startsWith(`${a}/`)) {
        p.err(`mv: cannot move '${x}' to a subdirectory of itself, '${to}'\n`);
        return;
      }
      if (f.n && p.fs.exists(t)) return;
      p.fs.move(a, t);
      if (f.v) p.line(`renamed '${x}' -> '${t}'`);
    });
  },
  async ln(p) {
    const [f, r] = flags(p.argv);
    if (!f.s) return fail(p, 'this lab supports symbolic links: ln -s TARGET NAME');
    if (r.length < 2) return fail(p, 'missing destination file operand');
    return each(p, [r[1]], () => {
      let t = P(p, r[1]);
      if (p.fs.isDir(t)) t = `${t}/${basename(r[0])}`;
      if (p.fs.exists(t) && !f.f) throw new FsError('EEXIST', r[1]);
      p.fs.link(p.fs.abs(r[0], dirname(t)), t);
    });
  },
  async head(p) {
    const [f, r] = flags(p.argv, 'nc');
    if (f.c) {
      p.out((await all(p, r)).slice(0, Number(f.c)));
      return 0;
    }
    const n = Number(f.n ?? 10);
    const one = async (l) => {
      let k = n;
      if (k > 0)
        for await (const [x] of linesOf(p, l)) {
          p.line(x);
          if (--k <= 0) break;
        }
    };
    if (r.length < 2) return r.length ? tryFiles(p, r, () => one(r)) : one([]);
    let i = 0;
    return tryFiles(p, r, async (x) => {
      p.fs.read(P(p, x));
      p.line(`${i++ ? '\n' : ''}==> ${x} <==`);
      await one([x]);
    });
  },
  async tail(p) {
    const [f, r] = flags(p.argv, 'n');
    const from = /^\+/.test(String(f.n));
    const n = Number(String(f.n ?? 10).replace('+', ''));
    let i = 0;
    const one = async (l) => {
      const a = [];
      for await (const [x] of linesOf(p, l)) {
        a.push(x);
        if (!from && !l.length && a.length > n) a.shift();
      }
      (from ? a.slice(Math.max(0, n - 1)) : a.slice(-n || a.length)).forEach((x) => p.line(x));
    };
    const code = r.length
      ? await tryFiles(p, r, async (x) => {
          p.fs.read(P(p, x));
          if (r.length > 1) p.line(`${i++ ? '\n' : ''}==> ${x} <==`);
          await one([x]);
        })
      : await one([]);
    if ((f.f || f.F) && r.length && !code) {
      let len = p.fs.read(P(p, r[0])).length;
      for (;;) {
        await p.sleep(200);
        const t = p.fs.isFile(P(p, r[0])) ? p.fs.read(P(p, r[0])) : '';
        if (t.length > len) p.out(t.slice(len));
        len = t.length;
      }
    }
    return code;
  },
  async wc(p) {
    const [f, r] = flags(p.argv);
    const tot = [0, 0, 0];
    const pick = (a) => {
      const s =
        f.l || f.w || f.c || f.m
          ? [f.l && a[0], f.w && a[1], (f.c || f.m) && a[2]].filter((x) => x !== undefined && x !== false)
          : a;
      return s;
    };
    const put = (a, name) => {
      const s = pick(a);
      p.line(
        (s.length === 1 ? String(s[0]) : s.map((x) => String(x).padStart(r.length ? 4 : 7)).join(' ')) +
          (name ? ` ${name}` : ''),
      );
    };
    const count = (t) => {
      const a = [(t.match(/\n/g) || []).length, t.split(/\s+/).filter(Boolean).length, t.length];
      a.forEach((x, i) => {
        tot[i] += x;
      });
      return a;
    };
    if (!r.length) {
      put(count(await all(p, [])), '');
      return 0;
    }
    const code = each(p, r, (x) => put(count(p.fs.read(P(p, x))), x));
    if (r.length > 1) put(tot, 'total');
    return code;
  },
  async sort(p) {
    const [f, r] = flags(p.argv, 'kt');
    const a = [];
    for await (const [l] of linesOf(p, r)) a.push(l);
    const key = f.k
      ? (l) => (f.t ? l.split(f.t) : l.trim().split(/\s+/)).slice(parseInt(f.k, 10) - 1).join(' ')
      : (l) => l;
    const size = (s) => parseFloat(s) * ({ K: 1024, M: 1048576, G: 1073741824 }[/[KMG]/.exec(s)?.[0]] || 1);
    const num = f.n || /n/.test(f.k || '');
    a.sort((x, y) => {
      const X = key(x);
      const Y = key(y);
      return num
        ? (parseFloat(X) || 0) - (parseFloat(Y) || 0) || (X < Y ? -1 : 1)
        : f.h
          ? size(X) - size(Y)
          : X.localeCompare(Y);
    });
    if (f.r) a.reverse();
    (f.u ? [...new Set(a)] : a).forEach((l) => p.line(l));
  },
  async uniq(p) {
    const [f, r] = flags(p.argv);
    let prev = null;
    let n = 0;
    const put = () => {
      if (prev !== null && (!f.d || n > 1) && (!f.u || n === 1))
        p.line(f.c ? `${String(n).padStart(7)} ${prev}` : prev);
    };
    for await (const [l] of linesOf(p, r)) {
      if (l === prev) n++;
      else {
        put();
        prev = l;
        n = 1;
      }
    }
    put();
  },
  async cut(p) {
    const [f, r] = flags(p.argv, 'dfcb');
    const spec = f.f || f.c || f.b;
    if (!spec) return fail(p, 'you must specify a list of bytes, characters, or fields');
    const want = (i) =>
      String(spec)
        .split(',')
        .some((x) => {
          const [a, b] = x.split('-');
          return x.includes('-') ? i >= Number(a || 1) && i <= Number(b || 1e9) : i === Number(a);
        });
    for await (const [l] of linesOf(p, r)) {
      if (!f.f) {
        p.line([...l].filter((_, i) => want(i + 1)).join(''));
        continue;
      }
      const d = f.d || '\t';
      p.line(
        l.includes(d)
          ? l
              .split(d)
              .filter((_, i) => want(i + 1))
              .join(d)
          : l,
      );
    }
  },
  async tr(p) {
    const [f, r] = flags(p.argv);
    const set = (s = '') => {
      const u = unescape(s)
        .replace(/\[:lower:\]/g, 'a-z')
        .replace(/\[:upper:\]/g, 'A-Z')
        .replace(/\[:digit:\]/g, '0-9')
        .replace(/\[:space:\]/g, ' \t\n');
      let o = '';
      for (let i = 0; i < u.length; i++)
        if (u[i + 1] === '-' && u[i + 2]) {
          for (let c = u.charCodeAt(i); c <= u.charCodeAt(i + 2); c++) o += String.fromCharCode(c);
          i += 2;
        } else o += u[i];
      return o;
    };
    const a = set(r[0]);
    const b = set(r[1]);
    let t = await all(p, []);
    if (f.d) t = [...t].filter((c) => !a.includes(c)).join('');
    else if (b)
      t = [...t]
        .map((c) => {
          const i = a.indexOf(c);
          return i < 0 ? c : b[Math.min(i, b.length - 1)];
        })
        .join('');
    if (f.s) {
      const s = b || a;
      t = t.replace(/(.|\n)\1+/g, (m, c) => (s.includes(c) ? c : m));
    }
    p.out(t);
  },
  async grep(p) {
    const [f, r] = flags(p.argv, 'eABCm');
    const pat = f.e ?? r.shift();
    if (pat === undefined) {
      p.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.\n");
      return 2;
    }
    let src = f.F
      ? pat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      : f.E
        ? pat
        : pat.replace(/\\?[|()+?{}]/g, (c) => (c.length === 2 ? c[1] : `\\${c}`));
    if (f.w) src = `\\b(?:${src})\\b`;
    if (f.x) src = `^(?:${src})$`;
    let re;
    try {
      re = new RegExp(src, f.i ? 'gi' : 'g');
    } catch {
      return fail(p, 'Invalid regular expression', 2);
    }
    let files = r;
    const deep = f.r || f.R;
    if (deep)
      files = (r.length ? r : ['.'])
        .flatMap((d) => {
          const base = P(p, d);
          return p.fs.isDir(base)
            ? p.fs
                .files(base)
                .map(
                  (x) =>
                    (d === '.' ? (r.length ? './' : '') : d.endsWith('/') ? d : `${d}/`) +
                    x.slice(base === '/' ? 1 : base.length + 1),
                )
            : [d];
        })
        .filter((x) => {
          const inc = f.include;
          return !inc || globRe(inc).test(basename(x));
        });
    const names = f.H || (!f.h && (files.length > 1 || deep));
    let hits = 0;
    const A = Number(f.A ?? f.C ?? 0);
    const B = Number(f.B ?? f.C ?? 0);
    let code = 1;
    const mark = (l) => (p.piped || f.v ? l : l.replace(re, (x) => (x ? `\x1b[1;31m${x}\x1b[0m` : x)));
    const at = (name, no, c) =>
      `${names ? (p.piped ? `${name}${c}` : `\x1b[35m${name}\x1b[0m${c}`) : ''}${f.n ? `${no}${c}` : ''}`;
    for (const file of files.length ? files : [null]) {
      let no = 0;
      let here = 0;
      let after = 0;
      const buf = [];
      let gap = false;
      try {
        if (file && !deep && p.fs.isDir(P(p, file))) {
          p.err(`grep: ${file}: Is a directory\n`);
          continue;
        }
        for await (const [l] of linesOf(p, file === null ? [] : [file])) {
          no++;
          re.lastIndex = 0;
          const hit = re.test(l) !== !!f.v;
          re.lastIndex = 0;
          if (hit) {
            hits++;
            here++;
            if (f.q) return 0;
            if (f.l) {
              p.line(file ?? '(standard input)');
              break;
            }
            if (!f.c) {
              if ((A || B) && gap && buf.length < no - 1) p.line('--');
              for (const [b, k] of buf.splice(0)) p.line(`${at(file, k, '-')}${b}`);
              if (f.o) for (const m of l.matchAll(re)) p.line(`${at(file, no, ':')}${mark(m[0])}`);
              else p.line(`${at(file, no, ':')}${mark(l)}`);
              gap = false;
            }
            after = A;
            if (f.m && here >= Number(f.m)) break;
          } else if (after > 0 && !f.c && !f.l) {
            after--;
            p.line(`${at(file, no, '-')}${l}`);
          } else if (!f.c && !f.l) {
            if (B) {
              buf.push([l, no]);
              if (buf.length > B) {
                buf.shift();
                gap = here > 0;
              }
            } else gap = here > 0 && A > 0;
          }
        }
        if (f.c) p.line(`${names ? `${file}:` : ''}${here}`);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        if (!f.s) p.err(`grep: ${file}: ${e.message}\n`);
        code = 2;
      }
    }
    return hits ? 0 : code;
  },
  async tee(p) {
    const [f, r] = flags(p.argv);
    const fs = r.map((x) => P(p, x));
    const code = f.a ? 0 : each(p, r, (x) => p.fs.write(P(p, x), ''));
    for await (const [l] of linesOf(p, [])) {
      p.line(l);
      if (!code) fs.forEach((x) => p.fs.write(x, `${l}\n`, { append: true }));
    }
    return code;
  },
  async find(p) {
    const a = p.argv.slice(1);
    const roots = [];
    while (a.length && !/^[-(!]/.test(a[0])) roots.push(a.shift());
    const get = (k) => {
      const i = a.indexOf(k);
      return i >= 0 ? a[i + 1] : null;
    };
    const known = [
      '-name',
      '-iname',
      '-type',
      '-maxdepth',
      '-mindepth',
      '-size',
      '-exec',
      '-delete',
      '-print',
      '-empty',
      '-newer',
      '-path',
      '-user',
      '-perm',
    ];
    const odd = a.find(
      (x) =>
        /^-[a-z]+$/.test(x) &&
        !known.includes(x) &&
        !a.slice(a.indexOf('-exec') < 0 ? a.length : a.indexOf('-exec')).includes(x),
    );
    if (odd) return fail(p, `unknown predicate \`${odd}'`);
    const name = get('-name') ?? get('-iname');
    const re = name && (get('-iname') ? new RegExp(globRe(name).source, 'i') : globRe(name));
    const path = get('-path') && globRe(get('-path'));
    const type = get('-type');
    const max = get('-maxdepth');
    const min = Number(get('-mindepth') || 0);
    const size = /^([+-]?)(\d+)([ckMG]?)$/.exec(get('-size') || '');
    const ex = a.indexOf('-exec');
    const cmd =
      ex >= 0
        ? a.slice(
            ex + 1,
            a.findIndex((x, i) => i > ex && (x === ';' || x === '+')),
          )
        : null;
    const hits = [];
    const code = each(p, roots.length ? roots : ['.'], (r) => {
      const base = P(p, r);
      if (!p.fs.exists(base)) throw new FsError('ENOENT', r);
      p.fs.walk(base, (q, n, d) => {
        if (max !== null && d > Number(max)) return false;
        const shown = r === '/' ? q : r.replace(/\/$/, '') + q.slice(base === '/' ? 0 : base.length);
        if (n.c && !p.fs.can(n, 'r')) {
          p.err(`find: '${shown}': Permission denied\n`);
          return false;
        }
        const s = size && { c: 1, k: 1024, M: 1048576, G: 1073741824, '': 512 }[size[3]];
        const u = size && Math.ceil(n.size / s);
        if (
          d >= min &&
          (!re || re.test(basename(q))) &&
          (!path || path.test(shown)) &&
          (!type || (type === 'd') === !!n.c) &&
          (!size ||
            (size[1] === '+' ? u > size[2] : size[1] === '-' ? u < size[2] : u === Number(size[2]))) &&
          (!a.includes('-empty') || (n.c ? !n.c.size : !n.size)) &&
          (!get('-user') || n.o === get('-user'))
        )
          hits.push([shown, q]);
        return true;
      });
    });
    for (const [shown, q] of hits)
      if (cmd)
        await sub(
          p,
          cmd.map((x) => x.replaceAll('{}', shown)),
        );
      else if (a.includes('-delete')) each(p, [shown], () => p.fs.rm(q, { recursive: true }));
      else p.line(shown);
    return code;
  },
  async tree(p) {
    const [f, r] = flags(p.argv, 'LI');
    const base = r[0] || '.';
    let nd = 0;
    let nf = 0;
    const skip = f.I && f.I.split('|').map((x) => globRe(x));
    if (!p.fs.isDir(P(p, base))) {
      p.line(`${base}  [error opening dir]\n\n0 directories, 0 files`);
      return 2;
    }
    p.line(`\x1b[1;34m${base}\x1b[0m`);
    const go = (dir, pre, lvl) => {
      if (f.L && lvl > Number(f.L)) return;
      const ks = p.fs
        .ls(dir)
        .filter(
          (k) =>
            (f.a || !k.startsWith('.')) &&
            !skip?.some((s) => s.test(k)) &&
            (!f.d || p.fs.isDir(`${dir}/${k}`)),
        );
      ks.forEach((k, i) => {
        const last = i === ks.length - 1;
        const n = p.fs.node(`${dir}/${k}`);
        p.line(`${pre}${last ? '└── ' : '├── '}${p.piped ? k : colour(k, n)}`);
        if (n.c) {
          nd++;
          go(`${dir}/${k}`, pre + (last ? '    ' : '│   '), lvl + 1);
        } else nf++;
      });
    };
    go(P(p, base), '', 1);
    p.line(`\n${nd} director${nd === 1 ? 'y' : 'ies'}${f.d ? '' : `, ${nf} file${nf === 1 ? '' : 's'}`}`);
  },
  async stat(p) {
    return each(p, p.argv.slice(1), (x) => {
      const n = p.fs.node(P(p, x));
      if (!n) throw new FsError('ENOENT', x);
      p.line(
        `  File: ${x}\n  Size: ${n.size}\t\t${n.c ? 'directory' : n.size ? 'regular file' : 'regular empty file'}\nAccess: (${(n.m & 0o777).toString(8).padStart(4, '0')}/${modeOf(n)})  Uid: (${n.o === 'root' ? '    0/    root' : ' 1000/     kit'})   Gid: (${n.o === 'root' ? '    0/    root' : ' 1000/     kit'})\nModify: ${new Date(n.t).toISOString().replace('T', ' ').replace('Z', '000000 +0000')}`,
      );
    });
  },
  async file(p) {
    return each(p, p.argv.slice(1), (x) => {
      const n = p.fs.node(P(p, x));
      if (!n) {
        p.line(`${x}: cannot open \`${x}' (No such file or directory)`);
        return;
      }
      const d = n.data;
      p.line(
        `${x}: ${n.c ? 'directory' : !n.size ? 'empty' : /^\x7fELF/.test(d) ? 'ELF 64-bit LSB pie executable, x86-64' : /^\x89MCAP/.test(d) ? 'MCAP recording' : /^#!.*python/.test(d) ? 'Python script, ASCII text executable' : /^#!.*sh/.test(d) ? 'Bourne-Again shell script, ASCII text executable' : /\.py$/.test(x) ? 'Python script, ASCII text' : /^\s*<\?xml/.test(d) ? 'XML 1.0 document, ASCII text' : 'ASCII text'}`,
      );
    });
  },
  async du(p) {
    const [f, r] = flags(p.argv, 'd');
    const max = f.s
      ? 0
      : f.d !== undefined
        ? Number(f.d)
        : f['max-depth'] !== undefined
          ? Number(f['max-depth'])
          : 1e9;
    const put = (b, name) => p.line(`${f.h ? human(b) : f.b ? b : Math.ceil(b / 1024)}\t${name}`);
    let sum = 0;
    const code = each(p, r.length ? r : ['.'], (x) => {
      const base = P(p, x);
      if (!p.fs.exists(base)) throw new FsError('ENOENT', x);
      const go = (q, shown, d) => {
        const n = p.fs.node(q);
        if (!n.c) {
          const s = Math.ceil(Math.max(n.size, 1) / 4096) * 4096;
          if (d === 0 || (f.a && d <= max)) put(s, shown);
          return s;
        }
        if (!p.fs.can(n, 'r')) {
          p.err(`du: cannot read directory '${shown}': Permission denied\n`);
          return 4096;
        }
        let s = 4096;
        for (const k of p.fs.ls(q))
          s += go(q === '/' ? `/${k}` : `${q}/${k}`, shown === '/' ? `/${k}` : `${shown}/${k}`, d + 1);
        if (d <= max) put(s, shown);
        return s;
      };
      sum += go(base, x.length > 1 ? x.replace(/\/$/, '') : x, 0);
    });
    if (f.c) put(sum, 'total');
    return code;
  },
  async df(p) {
    const [f] = flags(p.argv);
    const { size } = p.fs.disk;
    const used = p.fs.used;
    const h = (b) => (f.h ? human(b) : String(Math.ceil(b / 1024)));
    const row = (a) =>
      p.line(
        `${a[0].padEnd(15)} ${a[1].padStart(5)} ${a[2].padStart(5)} ${a[3].padStart(5)} ${a[4].padStart(4)} ${a[5]}`,
      );
    row(['Filesystem', f.h ? 'Size' : '1K-blocks', 'Used', 'Avail', 'Use%', 'Mounted on']);
    row(['tmpfs', h(8.2e8), h(1.9e6), h(8.18e8), '1%', '/run']);
    row([
      '/dev/nvme0n1p2',
      h(size),
      h(Math.min(used, size)),
      h(Math.max(0, size - used)),
      `${Math.min(100, Math.ceil((used / size) * 100))}%`,
      '/',
    ]);
  },
  async chmod(p) {
    const [, m, ...r] = p.argv;
    if (!m || !r.length) return fail(p, m ? `missing operand after '${m}'` : 'missing operand');
    const deep = /^-R$/.test(m);
    const mode = deep ? r.shift() : m;
    const one = (x, path) => {
      const n = p.fs.node(path);
      if (!n) throw new FsError('ENOENT', x);
      if (p.fs.user !== 'root' && n.o !== p.fs.user) throw new FsError('EPERM', x);
      let v = n.m;
      if (/^[0-7]{3,4}$/.test(mode)) v = parseInt(mode.slice(-3), 8);
      else
        for (const part of mode.split(',')) {
          const q = /^([ugoa]*)([-+=])([rwxX]*)$/.exec(part);
          if (!q) {
            p.err(`chmod: invalid mode: '${mode}'\n`);
            return false;
          }
          let b = 0;
          for (const c of q[3]) b |= { r: 4, w: 2, x: 1, X: n.c ? 1 : 0 }[c];
          const who = !q[1] || q[1].includes('a') ? 'ugo' : q[1];
          for (const w of who) {
            const s = { u: 6, g: 3, o: 0 }[w];
            if (q[2] === '+') v |= b << s;
            else if (q[2] === '-') v &= ~(b << s);
            else v = (v & ~(7 << s)) | (b << s);
          }
        }
      n.m = v;
      p.fs.touch(path);
      return true;
    };
    return each(p, r, (x) => {
      if (one(x, P(p, x)) && deep)
        p.fs.walk(P(p, x), (q) => {
          one(q, q);
        });
    });
  },
  async chown(p) {
    const [f, r] = flags(p.argv);
    const who = (r.shift() || '').split(':')[0];
    if (!r.length) return fail(p, 'missing operand');
    if (!['kit', 'root', ''].includes(who)) return fail(p, `invalid user: '${who}'`);
    return each(p, r, (x) => {
      const n = p.fs.node(P(p, x));
      if (!n) throw new FsError('ENOENT', x);
      if (p.fs.user !== 'root') throw new FsError('EPERM', x);
      if (f.R)
        p.fs.walk(P(p, x), (_, k) => {
          k.o = who || k.o;
        });
      else n.o = who || n.o;
    });
  },
  async which(p) {
    let code = 0;
    for (const n of p.argv.slice(1)) {
      if (!p.shell?.lookup(n, p.env)) {
        code = 1;
        continue;
      }
      const b = p.sys.bin[n];
      const own = (p.env.PATH || '')
        .split(':')
        .map((d) => `${d}/${n}`)
        .find((q) => p.fs.isFile(q));
      p.line(b && !own ? (b.ros ? `/opt/ros/lyrical/bin/${n}` : `/usr/bin/${n}`) : own || `/usr/bin/${n}`);
    }
    return code;
  },
  async diff(p) {
    const [f, r] = flags(p.argv, 'U');
    if (r.length < 2) return fail(p, `missing operand after '${r[0] || 'diff'}'`, 2);
    let a;
    let b;
    try {
      [a, b] = r.map((x) => p.fs.read(P(p, x)));
    } catch (e) {
      return fail(p, `${r.find((x) => !p.fs.isFile(P(p, x)))}: ${e.message}`, 2);
    }
    if (a === b) return 0;
    if (f.q) {
      p.line(`Files ${r[0]} and ${r[1]} differ`);
      return 1;
    }
    if (f.u || f.U) {
      p.line(`--- ${r[0]}\n+++ ${r[1]}`);
      unified(a, b, (s) => p.line(paintDiff(p, s)));
      return 1;
    }
    for (const h of hunks(a, b)) {
      const A = h.a1 === h.a2 ? `${h.a1}` : `${h.a1 + 1}${h.a2 - h.a1 > 1 ? `,${h.a2}` : ''}`;
      const B = h.b1 === h.b2 ? `${h.b1}` : `${h.b1 + 1}${h.b2 - h.b1 > 1 ? `,${h.b2}` : ''}`;
      p.line(`${A}${h.a1 === h.a2 ? 'a' : h.b1 === h.b2 ? 'd' : 'c'}${B}`);
      h.del.forEach((l) => p.line(p.piped ? `< ${l}` : `\x1b[31m< ${l}\x1b[0m`));
      if (h.del.length && h.add.length) p.line('---');
      h.add.forEach((l) => p.line(p.piped ? `> ${l}` : `\x1b[32m> ${l}\x1b[0m`));
    }
    return 1;
  },
  async basename(p) {
    const b = basename((p.argv[1] || '').replace(/(.)\/+$/, '$1'));
    p.line(p.argv[2] && b !== p.argv[2] && b.endsWith(p.argv[2]) ? b.slice(0, -p.argv[2].length) : b);
  },
  async dirname(p) {
    const a = p.argv[1] || '';
    p.line(a.includes('/') ? dirname(a) : '.');
  },
  async realpath(p) {
    return each(p, p.argv.slice(1), (x) => {
      const a = P(p, x);
      if (!p.fs.exists(a)) throw new FsError('ENOENT', x);
      p.line(a);
    });
  },
  async seq(p) {
    const [, r] = [null, p.argv.slice(1).map(Number)];
    const [a, s, b] = r.length === 1 ? [1, 1, r[0]] : r.length === 2 ? [r[0], 1, r[1]] : r;
    const d = Math.max(...p.argv.slice(1).map((x) => (x.split('.')[1] || '').length));
    for (let i = 0, x = a; s > 0 ? x <= b + 1e-9 : x >= b - 1e-9; i++, x = a + i * s) p.line(x.toFixed(d));
  },
  async xargs(p) {
    const a = p.argv.slice(1);
    let n = 0;
    let rep = null;
    while (a[0]?.startsWith('-')) {
      const o = a.shift();
      if (o === '-n') n = Number(a.shift());
      else if (o === '-I') rep = a.shift();
    }
    const items = (await all(p, [])).split(rep ? '\n' : /\s+/).filter(Boolean);
    const cmd = a.length ? a : ['echo'];
    if (rep) {
      for (const x of items)
        await sub(
          p,
          cmd.map((c) => c.replaceAll(rep, x)),
          { stdin: null },
        );
      return 0;
    }
    let code = 0;
    for (let i = 0; i < Math.max(1, items.length); i += n || items.length || 1)
      code = await sub(p, [...cmd, ...items.slice(i, i + (n || items.length))], { stdin: null });
    return code;
  },
  async date(p) {
    const d = new Date(p.sys.sched.wallMs);
    const f = p.argv.find((x) => x.startsWith('+'));
    const z = (n, k = 2) => String(n).padStart(k, '0');
    if (!f) {
      p.line(d.toString().replace(/ GMT.*/, ''));
      return;
    }
    p.line(
      f.slice(1).replace(
        /%([a-zA-Z%])/g,
        (m, c) =>
          ({
            s: Math.floor(d / 1000),
            Y: d.getFullYear(),
            m: z(d.getMonth() + 1),
            d: z(d.getDate()),
            H: z(d.getHours()),
            M: z(d.getMinutes()),
            S: z(d.getSeconds()),
            N: z((p.sys.sched.wallMs % 1000) * 1e6, 9),
            F: `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`,
            T: `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`,
            a: d.toLocaleString('en', { weekday: 'short' }),
            b: d.toLocaleString('en', { month: 'short' }),
            '%': '%',
          })[c] ?? m,
      ),
    );
  },
  async clear(p) {
    p.tty?.raw('\x1b[2J\x1b[3J\x1b[H');
  },
  async yes(p) {
    for (;;) {
      p.line(p.argv.slice(1).join(' ') || 'y');
      await p.sleep(5);
    }
  },
  async tar(p) {
    const a = p.argv.slice(1);
    let o = (a.shift() || '').replace(/^-/, '');
    let dir = p.cwd;
    let file = null;
    const r = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '-C') dir = P(p, a[++i]);
      else if (/^-\w+$/.test(a[i])) o += a[i].slice(1);
      else if (o.includes('f') && file === null) file = a[i];
      else r.push(a[i]);
    }
    if (!file) return fail(p, 'Refusing to read archive contents from terminal (missing -f option?)', 2);
    const path = P(p, file);
    if (o.includes('c')) {
      if (!r.length) return fail(p, 'Cowardly refusing to create an empty archive', 2);
      const out = {};
      for (const x of r) {
        const base = p.fs.abs(x, dir);
        if (!p.fs.exists(base)) {
          p.err(`tar: ${x}: Cannot stat: No such file or directory\n`);
          return 2;
        }
        p.fs.walk(base, (q, n) => {
          const name = x.replace(/\/$/, '') + q.slice(base.length);
          if (o.includes('v')) p.line(name + (n.c ? '/' : ''));
          out[name] = n.c ? null : [n.data, n.m];
        });
      }
      p.fs.write(path, `\x1f\x8bTAR${JSON.stringify(out)}`);
      return 0;
    }
    const t = p.fs.isFile(path) ? p.fs.read(path) : null;
    if (t === null) {
      p.err(
        `tar: ${file}: Cannot open: No such file or directory\ntar: Error is not recoverable: exiting now\n`,
      );
      return 2;
    }
    if (!t.startsWith('\x1f\x8bTAR')) {
      p.err('tar: This does not look like a tar archive\n');
      return 2;
    }
    for (const [k, v] of Object.entries(JSON.parse(t.slice(5)))) {
      if (o.includes('v') || o.includes('t')) p.line(k + (v ? '' : '/'));
      if (o.includes('x')) {
        const q = p.fs.abs(k, dir);
        if (v) {
          p.fs.mkdir(dirname(q), { parents: true });
          p.fs.write(q, v[0]);
          p.fs.node(q).m = v[1];
        } else p.fs.mkdir(q, { parents: true });
      }
    }
    return 0;
  },
  async sed(p) {
    const a = p.argv.slice(1);
    let quiet = false;
    let here = false;
    let ext = false;
    const prog = [];
    const files = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '-n') quiet = true;
      else if (/^-i/.test(a[i])) here = true;
      else if (a[i] === '-E' || a[i] === '-r') ext = true;
      else if (a[i] === '-e') prog.push(a[++i]);
      else if (!prog.length) prog.push(a[i]);
      else files.push(a[i]);
    }
    if (!prog.length) {
      p.err('Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...\n');
      return 1;
    }
    const rx = (s) => (ext ? s : s.replace(/\\?[|()+?{}]/g, (c) => (c.length === 2 ? c[1] : `\\${c}`)));
    const cmds = [];
    for (const one of prog.flatMap((s) => s.split(/;(?=\s*(?:\d|\/|\$|[sdpq]))/))) {
      const m =
        /^\s*(?:(\d+|\$|\/(?:\\.|[^/])*\/)(?:,(\d+|\$|\/(?:\\.|[^/])*\/))?)?\s*(!?)([sdpqaic])([\s\S]*)$/.exec(
          one,
        );
      if (!m) {
        p.err(`sed: -e expression #1, char ${one.length}: unknown command: \`${one.trim()[0]}'\n`);
        return 1;
      }
      const c = { a: m[1], b: m[2], not: m[3], k: m[4], on: false };
      if (c.k === 's') {
        const d = m[5][0];
        const parts = [];
        let cur = '';
        for (let i = 1; i < m[5].length; i++) {
          if (m[5][i] === '\\' && m[5][i + 1] === d) {
            cur += d;
            i++;
          } else if (m[5][i] === '\\') {
            cur += m[5][i] + (m[5][++i] ?? '');
          } else if (m[5][i] === d && parts.length < 2) {
            parts.push(cur);
            cur = '';
          } else cur += m[5][i];
        }
        if (parts.length < 2) {
          p.err("sed: -e expression #1, char 0: unterminated `s' command\n");
          return 1;
        }
        c.re = new RegExp(rx(parts[0]), (cur.includes('g') ? 'g' : '') + (/i/i.test(cur) ? 'i' : ''));
        c.to = parts[1]
          .replace(/\$/g, '$$$$')
          .replace(/(\\*)&/g, (x, s) => (s.length % 2 ? '&' : `${s}$&`))
          .replace(/\\(\d)/g, '$$$1')
          .replace(/\\n/g, '\n')
          .replace(/\\(.)/g, '$1');
        c.p = cur.includes('p');
      } else c.text = m[5].replace(/^\\?\s*/, '');
      cmds.push(c);
    }
    const hit = (s, l, n, last) =>
      s === '$' ? last : /^\d/.test(s) ? n === Number(s) : new RegExp(rx(s.slice(1, -1))).test(l);
    const run = (text) => {
      const L = text.split('\n');
      if (L.at(-1) === '') L.pop();
      let out = '';
      for (let i = 0; i < L.length; i++) {
        let l = L[i];
        let del = false;
        let quit = false;
        let after = '';
        for (const c of cmds) {
          let on = true;
          if (c.b) {
            if (!c.on && hit(c.a, l, i + 1, i === L.length - 1)) {
              c.on = true;
              on = true;
              if (/^\d+$/.test(c.b) && Number(c.b) <= i + 1) c.on = false;
            } else if (c.on) {
              if (hit(c.b, l, i + 1, i === L.length - 1)) c.on = false;
            } else on = false;
          } else if (c.a) on = hit(c.a, l, i + 1, i === L.length - 1);
          if (c.not) on = !on;
          if (!on) continue;
          if (c.k === 's') {
            const n = l.replace(c.re, c.to);
            if (n !== l && c.p) out += `${n}\n`;
            l = n;
          } else if (c.k === 'd') {
            del = true;
            break;
          } else if (c.k === 'p') out += `${l}\n`;
          else if (c.k === 'q') quit = true;
          else if (c.k === 'a') after += `${c.text}\n`;
          else if (c.k === 'i') out += `${c.text}\n`;
          else if (c.k === 'c') l = c.text;
        }
        if (!del && !quiet) out += `${l}\n`;
        out += after;
        if (quit) break;
      }
      return out;
    };
    if (!files.length) {
      p.out(run(await all(p, [])));
      return 0;
    }
    return each(p, files, (f) => {
      const t = run(p.fs.read(P(p, f)));
      if (here) p.fs.write(P(p, f), t);
      else p.out(t);
    });
  },
  // A page at a time. Space goes on, b goes back, / searches, q leaves.
  async less(p) {
    const [, r] = flags(p.argv);
    let text;
    if (r.length) {
      const x = r[0];
      if (p.fs.isDir(P(p, x))) {
        p.err(`${x} is a directory\n`);
        return 1;
      }
      if (!p.fs.exists(P(p, x))) {
        p.err(`${x}: No such file or directory\n`);
        return 1;
      }
      text = p.fs.read(P(p, x));
    } else if (p.stdin) text = await all(p, []);
    else {
      p.err('Missing filename ("less --help" for help)\n');
      return 1;
    }
    return pager(p, text, r[0] || '');
  },
  async nano(p) {
    const [, r] = flags(p.argv);
    if (!r[0]) return fail(p, 'give it a file name');
    const a = P(p, r[0]);
    if (p.fs.isDir(a)) return fail(p, `${r[0]} is a directory`);
    if (!p.fs.isDir(dirname(a))) return fail(p, `${dirname(a)}: No such file or directory`);
    if (!p.fs.writable(a)) {
      p.err(
        `[ File '${r[0]}' is unwritable ]\n${p.fs.user === 'root' ? '' : `Only root may change it. Use: sudo ${p.argv[0]} ${r[0]}\n`}`,
      );
      return 1;
    }
    if (!p.fs.exists(a)) p.fs.write(a, '');
    p.sys.emit('edit', { path: a, fs: p.fs });
    p.line(`Opened ${r[0]} in the editor.`);
  },
};
bin.more = bin.less;
bin.vim = bin.vi = bin.code = bin.gedit = bin.nano;

export async function pager(p, text, name = '') {
  if (p.piped || !p.tty) {
    p.out(text);
    return 0;
  }
  const L = text
    .replace(/\n$/, '')
    .split('\n')
    .flatMap((l) => {
      const w = p.tty.cols;
      const s = strip(l);
      if (s.length <= w) return [l];
      const o = [];
      for (let i = 0; i < s.length; i += w) o.push(s.slice(i, i + w));
      return o;
    });
  const H = Math.max(3, p.tty.rows - 1);
  let top = 0;
  let find = null;
  let typed = null;
  let note = '';
  const max = Math.max(0, L.length - H);
  let done;
  const end = new Promise((r) => {
    done = r;
  });
  const { cols } = p.tty;
  p.sys.sched.woke = true;
  p.tty.raw('\x1b[?1049h');
  p.defer(() => {
    p.tty.raw('\x1b[?1049l');
    p.tty.onKey = null;
  });
  const draw = () => {
    top = Math.max(0, Math.min(max, top));
    let s = '\x1b[H\x1b[2J';
    for (let i = 0; i < H; i++) {
      const l = L[top + i];
      s += `${l === undefined ? '~' : find ? strip(l).replace(find, (x) => `\x1b[7m${x}\x1b[27m`) : l}\r\n`;
    }
    s +=
      typed !== null
        ? `/${typed}`
        : `\x1b[7m${(note || (top >= max ? '(END)  press q to leave' : `${name || 'text'}  lines ${top + 1}-${Math.min(L.length, top + H)} of ${L.length}  space: more, q: leave`)).slice(0, cols - 1)}\x1b[27m`;
    note = '';
    p.tty.raw(s);
    p.seen = Math.max(p.seen || 0, top + H);
  };
  const seek = (d) => {
    for (let i = top + d; i >= 0 && i < L.length; i += d) {
      find.lastIndex = 0;
      if (find.test(strip(L[i]))) {
        top = i;
        return;
      }
    }
    note = 'Pattern not found  (press RETURN)';
  };
  p.tty.onKey = (k) => {
    if (typed !== null) {
      if (k === '\r') {
        try {
          find = new RegExp(typed, 'g');
          seek(1);
        } catch {
          note = 'Invalid pattern';
        }
        typed = null;
      } else if (k === '\x7f') typed = typed.length ? typed.slice(0, -1) : null;
      else if (k === '\x1b') typed = null;
      else if (k >= ' ') typed += k;
      draw();
      return;
    }
    if (k === 'q' || k === 'Q') {
      p.sys.sched.woke = true;
      done();
      return;
    }
    if (k === ' ' || k === 'f' || k === '\x1b[6~') top += H;
    else if (k === 'b' || k === '\x1b[5~') top -= H;
    else if (k === '\r' || k === 'j' || k === '\x1b[B') top++;
    else if (k === 'k' || k === 'y' || k === '\x1b[A') top--;
    else if (k === 'd') top += Math.floor(H / 2);
    else if (k === 'u') top -= Math.floor(H / 2);
    else if (k === 'g' || k === '<') top = 0;
    else if (k === 'G' || k === '>') top = max;
    else if (k === '/') typed = '';
    else if (k === 'n' && find) seek(1);
    else if (k === 'N' && find) seek(-1);
    draw();
  };
  draw();
  await p.wait(end);
  if (p.tty.current?.progs?.length) {
    const r = p.tty.current.progs.findLast((x) => x.argv === p.argv);
    if (r) r.out = strip(L.slice(0, p.seen).join('\n'));
  }
  return 0;
}

const unescape = (s) => {
  let o = '';
  for (let i = 0; i < s.length;)
    if (s[i] === '\\') {
      const [t, n] = escape(s, i);
      o += t;
      i += n;
    } else o += s[i++];
  return o;
};

// ---- differences between two texts ----
const cutLines = (t) => {
  const a = t.split('\n');
  if (a.at(-1) === '') a.pop();
  return a;
};
export function hunks(a, b) {
  const A = Array.isArray(a) ? a : cutLines(a);
  const B = Array.isArray(b) ? b : cutLines(b);
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length;
  let eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) {
    ea--;
    eb--;
  }
  const n = ea - s;
  const m = eb - s;
  if (n * m > 4e6) return [{ a1: s, a2: ea, b1: s, b2: eb, del: A.slice(s, ea), add: B.slice(s, eb) }];
  const T = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      T[i][j] = A[s + i] === B[s + j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  let h = null;
  const open = () => {
    h ??= { a1: s + i, b1: s + j, del: [], add: [] };
  };
  const shut = () => {
    if (h) {
      h.a2 = s + i;
      h.b2 = s + j;
      out.push(h);
      h = null;
    }
  };
  while (i < n || j < m) {
    if (i < n && j < m && A[s + i] === B[s + j]) {
      shut();
      i++;
      j++;
    } else if (i < n && (j >= m || T[i + 1][j] >= T[i][j + 1])) {
      open();
      h.del.push(A[s + i++]);
    } else {
      open();
      h.add.push(B[s + j++]);
    }
  }
  shut();
  return out;
}
export function unified(a, b, put, ctx = 3) {
  const A = cutLines(a);
  const B = cutLines(b);
  const hs = hunks(A, B);
  for (let i = 0; i < hs.length;) {
    let j = i;
    while (j + 1 < hs.length && hs[j + 1].a1 - hs[j].a2 <= ctx * 2) j++;
    const g = hs.slice(i, j + 1);
    const a1 = Math.max(0, g[0].a1 - ctx);
    const a2 = Math.min(A.length, g.at(-1).a2 + ctx);
    const b1 = Math.max(0, g[0].b1 - ctx);
    const b2 = Math.min(B.length, g.at(-1).b2 + ctx);
    const at = (x, y) => `${y - x ? x + 1 : x}${y - x === 1 ? '' : `,${y - x}`}`;
    put(`@@ -${at(a1, a2)} +${at(b1, b2)} @@`);
    let k = a1;
    for (const h of g) {
      for (; k < h.a1; k++) put(` ${A[k]}`);
      h.del.forEach((l) => put(`-${l}`));
      h.add.forEach((l) => put(`+${l}`));
      k = h.a2;
    }
    for (; k < a2; k++) put(` ${A[k]}`);
    i = j + 1;
  }
}
export const paintDiff = (p, s) =>
  p.piped
    ? s
    : s[0] === '+'
      ? `\x1b[32m${s}\x1b[0m`
      : s[0] === '-'
        ? `\x1b[31m${s}\x1b[0m`
        : s.startsWith('@@')
          ? `\x1b[36m${s}\x1b[0m`
          : s;

// ---- commands that change the shell itself ----
const fail2 = (p, s) => {
  p.err(`bash: ${s}\n`);
  return 1;
};
const pickJob = (sh, s) => (s ? sh.jobs.find((j) => String(j.id) === s.replace('%', '')) : sh.jobs.at(-1));
export const builtins = {
  async cd(p, sh) {
    const a = p.argv.slice(1);
    if (a.length > 1) return fail2(p, 'cd: too many arguments');
    const t = a[0] === '-' ? sh.prev || sh.cwd : p.fs.abs(a[0] || sh.env.HOME || '~', sh.cwd);
    const n = p.fs.node(t);
    if (!n) return fail2(p, `cd: ${a[0]}: No such file or directory`);
    if (!n.c) return fail2(p, `cd: ${a[0]}: Not a directory`);
    if (!p.fs.can(n, 'x')) return fail2(p, `cd: ${a[0]}: Permission denied`);
    sh.prev = sh.cwd;
    sh.cwd = t;
    sh.env.PWD = t;
    if (a[0] === '-') p.line(t);
    return 0;
  },
  async pwd(p, sh) {
    p.line(sh.cwd);
  },
  async export(p, sh) {
    const a = p.argv.slice(1).filter((x) => x !== '-p');
    if (!a.length) {
      for (const [k, v] of Object.entries(sh.env).sort()) p.line(`declare -x ${k}="${v}"`);
      return 0;
    }
    for (const x of a) {
      const i = x.indexOf('=');
      const k = i < 0 ? x : x.slice(0, i);
      if (!/^[A-Za-z_]\w*$/.test(k)) return fail2(p, `export: \`${x}': not a valid identifier`);
      if (i < 0) {
        if (k in sh.vars) {
          sh.env[k] = sh.vars[k];
          delete sh.vars[k];
        }
      } else {
        sh.env[k] = x.slice(i + 1);
        delete sh.vars[k];
      }
    }
    return 0;
  },
  async unset(p, sh) {
    for (const a of p.argv.slice(1)) {
      delete sh.env[a];
      delete sh.vars[a];
      if (p.argv[1] === '-f') delete sh.funcs[a];
    }
  },
  async local(p, sh) {
    if (!sh.frames?.length) return fail2(p, 'local: can only be used in a function');
    for (const x of p.argv.slice(1)) {
      if (x.startsWith('-')) continue;
      const i = x.indexOf('=');
      const k = i < 0 ? x : x.slice(0, i);
      sh.keep(k);
      sh.vars[k] = i < 0 ? '' : x.slice(i + 1);
    }
    return 0;
  },
  async declare(p, sh) {
    for (const x of p.argv.slice(1)) {
      if (x.startsWith('-')) continue;
      const i = x.indexOf('=');
      const k = i < 0 ? x : x.slice(0, i);
      if (i >= 0) sh.set(k, x.slice(i + 1));
      if (p.argv[1].includes('x') && k in sh.vars) {
        sh.env[k] = sh.vars[k];
        delete sh.vars[k];
      }
    }
    return 0;
  },
  async read(p, sh) {
    const a = p.argv.slice(1);
    let prompt = '';
    let raw = false;
    let silent = false;
    let arr = null;
    const names = [];
    for (let i = 0; i < a.length; i++) {
      if (a[i] === '-p') prompt = a[++i];
      else if (/^-[rs]+$/.test(a[i])) {
        raw = a[i].includes('r');
        silent = a[i].includes('s');
      } else if (a[i] === '-rp') {
        raw = true;
        prompt = a[++i];
      } else if (a[i] === '-a') arr = a[++i];
      else if (/^-[tnd]$/.test(a[i])) i++;
      else names.push(a[i]);
    }
    if (prompt && !p.stdin) p.err(prompt);
    let l = await p.wait(p.stdin ? p.stdin.readLine() : p.tty.readLine());
    if (silent) p.err('\n');
    if (l === null) {
      for (const n of names) sh.set(n, '');
      return 1;
    }
    if (!raw) l = l.replace(/\\(.)/g, '$1');
    const sep = p.env.IFS !== undefined && p.env.IFS !== ' \t\n' ? p.env.IFS : null;
    if (arr) {
      sh.vars[arr] = l.trim().split(/\s+/).filter(Boolean);
      return 0;
    }
    if (!names.length) names.push('REPLY');
    if (sep === '') {
      sh.set(names[0], l);
      return 0;
    }
    const re = sep ? new RegExp(`[${sep.replace(/[\]\\^-]/g, '\\$&')}]`) : /\s+/;
    let rest = sep ? l : l.trim();
    names.forEach((n, i) => {
      if (i === names.length - 1) {
        sh.set(n, rest);
        return;
      }
      const m = re.exec(rest);
      if (!m) {
        sh.set(n, rest);
        rest = '';
      } else {
        sh.set(n, rest.slice(0, m.index));
        rest = rest.slice(m.index + m[0].length);
      }
    });
    return 0;
  },
  async source(p, sh, io) {
    const f = p.argv[1];
    if (!f) {
      p.err('bash: source: filename argument required\nsource: usage: source filename [arguments]\n');
      return 2;
    }
    const path = p.fs.abs(f, sh.cwd);
    if (!p.fs.exists(path)) return fail2(p, `${f}: No such file or directory`);
    if (p.fs.isDir(path)) return fail2(p, `source: ${f}: is a directory`);
    const native = p.sys.setupFile(sh, path, p);
    if (native !== undefined) return native;
    if ((sh.nest || 0) > 5) return 1;
    sh.nest = (sh.nest || 0) + 1;
    const keep = sh.args;
    if (p.argv.length > 2) sh.args = [keep[0], ...p.argv.slice(2)];
    const code = await sh.run(p.fs.read(path), io);
    sh.args = keep;
    sh.nest--;
    return code;
  },
  async alias(p, sh) {
    if (p.argv.length < 2) for (const [k, v] of Object.entries(sh.aliases)) p.line(`alias ${k}='${v}'`);
    for (const a of p.argv.slice(1)) {
      const i = a.indexOf('=');
      if (i > 0) sh.aliases[a.slice(0, i)] = a.slice(i + 1);
      else if (sh.aliases[a]) p.line(`alias ${a}='${sh.aliases[a]}'`);
      else return fail2(p, `alias: ${a}: not found`);
    }
    return 0;
  },
  async unalias(p, sh) {
    for (const a of p.argv.slice(1)) delete sh.aliases[a];
  },
  async history(p, sh) {
    const n = Number(p.argv[1]) || sh.history.length;
    sh.history.forEach((h, i) => {
      if (i >= sh.history.length - n) p.line(`${String(i + 1).padStart(5)}  ${h}`);
    });
  },
  async exit(p, sh) {
    return flow('exit', p.argv[1] === undefined ? sh.status : Number(p.argv[1]) & 255);
  },
  async return(p, sh) {
    return flow('return', p.argv[1] === undefined ? sh.status : Number(p.argv[1]) & 255);
  },
  async break(p) {
    return flow('break', Number(p.argv[1] || 1));
  },
  async continue(p) {
    return flow('continue', Number(p.argv[1] || 1));
  },
  async shift(p, sh) {
    const n = Number(p.argv[1] || 1);
    if (n > sh.args.length - 1) return 1;
    sh.args = [sh.args[0], ...sh.args.slice(1 + n)];
    return 0;
  },
  async set(p, sh) {
    const a = p.argv.slice(1);
    for (let i = 0; i < a.length; i++) {
      const x = a[i];
      if (x === '--') {
        sh.args = [sh.args[0], ...a.slice(i + 1)];
        break;
      }
      if (/^[-+]o$/.test(x)) {
        sh.opts[a[++i]] = x[0] === '-';
        if (a[i] === 'errexit') sh.opts.e = x[0] === '-';
      } else if (/^[-+][a-z]+$/.test(x)) {
        for (const c of x.slice(1)) {
          if (c === 'o') sh.opts[a[++i]] = x[0] === '-';
          else sh.opts[c] = x[0] === '-';
        }
      } else {
        sh.args = [sh.args[0], ...a.slice(i)];
        break;
      }
    }
    return 0;
  },
  async let(p, sh) {
    let v = 0;
    try {
      for (const x of p.argv.slice(1)) v = sh.math(x);
    } catch (e) {
      return fail2(p, `let: ${e.message}`);
    }
    return v ? 0 : 1;
  },
  async eval(p, sh, io) {
    return sh.run(p.argv.slice(1).join(' '), io);
  },
  async exec(p, sh, io) {
    if (p.argv.length < 2) return 0;
    return flow(
      'exit',
      await sh.pipeline(
        [{ k: 'cmd', words: p.argv.slice(1).map((s) => [{ s, q: 1 }]), assigns: [], redirs: [] }],
        io,
      ),
    );
  },
  async command(p, sh, io) {
    if (p.argv[1] === '-v') {
      const n = p.argv[2];
      if (sh.funcs[n] || p.sys.builtins[n]) {
        p.line(n);
        return 0;
      }
      if (!sh.lookup(n, sh.env)) return 1;
      p.line(p.sys.bin[n]?.ros ? `/opt/ros/lyrical/bin/${n}` : `/usr/bin/${n}`);
      return 0;
    }
    return sub(
      { ...p, argv: p.argv, shell: sh, stdin: p.stdin, out: (s) => p.out(s), err: (s) => p.err(s) },
      p.argv.slice(1),
      io,
      sh,
    );
  },
  async trap(p, sh) {
    const [, act, ...sigs] = p.argv;
    sh.traps ??= {};
    if (act === undefined) {
      for (const [k, v] of Object.entries(sh.traps)) p.line(`trap -- '${v}' ${k}`);
      return 0;
    }
    for (const s of sigs) {
      const k = String(s)
        .toUpperCase()
        .replace(/^SIG/, '')
        .replace(/^2$/, 'INT')
        .replace(/^15$/, 'TERM')
        .replace(/^0$/, 'EXIT')
        .replace(/^1$/, 'HUP');
      if (act === '-') delete sh.traps[k];
      else sh.traps[k] = act;
    }
    return 0;
  },
  async jobs(p, sh) {
    for (const j of sh.jobs)
      p.line(
        `[${j.id}]${j === sh.jobs.at(-1) ? '+' : '-'}  ${j.state.padEnd(24)}${j.text}${j.state === 'Running' ? ' &' : ''}`,
      );
  },
  async fg(p, sh) {
    const j = pickJob(sh, p.argv[1]);
    if (!j) return fail2(p, `fg: ${p.argv[1] || 'current'}: no such job`);
    p.line(j.text);
    const keep = sh.fg;
    sh.fg = j;
    sh.jobs = sh.jobs.filter((x) => x !== j);
    const held = new Promise((r) => {
      j.pause = r;
    });
    if (j.stopped) {
      j.stopped = false;
      for (const q of j.procs) q.signal('SIGCONT');
    }
    j.state = 'Running';
    const code = await Promise.race([j.done, held]);
    sh.fg = keep;
    if (code !== 'held') return code;
    j.state = 'Stopped';
    j.stopped = true;
    sh.jobs.push(j);
    p.out(`\n[${j.id}]+  ${'Stopped'.padEnd(24)}${j.text}\n`);
    return 148;
  },
  async bg(p, sh) {
    const j = p.argv[1] ? pickJob(sh, p.argv[1]) : sh.jobs.findLast((x) => x.stopped);
    if (!j) return fail2(p, `bg: ${p.argv[1] || 'current'}: no such job`);
    j.stopped = false;
    j.state = 'Running';
    p.line(`[${j.id}]+ ${j.text} &`);
    for (const q of j.procs) q.signal('SIGCONT');
    return 0;
  },
  async disown(p, sh) {
    const j = pickJob(sh, p.argv[1]);
    sh.jobs = sh.jobs.filter((x) => x !== j);
    return 0;
  },
  async wait(p, sh) {
    let code = 0;
    for (const j of [...sh.jobs])
      if (!p.argv[1] || p.argv[1] === `%${j.id}` || j.procs.some((q) => String(q.pid) === p.argv[1]))
        code = await p.wait(j.done);
    return code;
  },
  async kill(p, sh) {
    const a = p.argv.slice(1);
    let sig = 'SIGTERM';
    if (a[0] === '-l') {
      p.line(' 1) SIGHUP   2) SIGINT   9) SIGKILL  15) SIGTERM  18) SIGCONT  19) SIGSTOP');
      return 0;
    }
    if (/^-/.test(a[0] || '')) {
      let s = a.shift().slice(1);
      if (s === 's') s = a.shift();
      s = String(s).toUpperCase().replace(/^SIG/, '');
      sig = {
        1: 'SIGHUP',
        HUP: 'SIGHUP',
        2: 'SIGINT',
        INT: 'SIGINT',
        9: 'SIGKILL',
        KILL: 'SIGKILL',
        15: 'SIGTERM',
        TERM: 'SIGTERM',
        18: 'SIGCONT',
        CONT: 'SIGCONT',
        19: 'SIGSTOP',
        STOP: 'SIGSTOP',
        20: 'SIGTSTP',
        TSTP: 'SIGTSTP',
      }[s];
      if (!sig) return fail2(p, `kill: ${s}: invalid signal specification`);
    }
    if (!a.length) {
      p.err('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]\n');
      return 2;
    }
    let code = 0;
    for (const x of a) {
      if (!/^%?\d+$/.test(x)) {
        p.err(`bash: kill: ${x}: arguments must be process or job IDs\n`);
        code = 1;
        continue;
      }
      const procs = x.startsWith('%')
        ? pickJob(sh, x)?.procs
        : [p.sys.procs.get(Number(x))].filter((q) => q && q.host === sh.host);
      if (!procs?.length) {
        if (p.sys.systemProc?.(sh.host, Number(x))) {
          p.err(`bash: kill: (${x}) - Operation not permitted\n`);
          code = 1;
          continue;
        }
        p.err(`bash: kill: (${x}) - No such process\n`);
        code = 1;
        continue;
      }
      for (const q of procs) {
        if (q.user === 'root' && sh.user !== 'root') {
          p.err(`bash: kill: (${x}) - Operation not permitted\n`);
          code = 1;
        } else q.signal(sig);
      }
    }
    return code;
  },
  async type(p, sh) {
    let code = 0;
    for (const n of p.argv.slice(1))
      p.line(
        sh.aliases[n]
          ? `${n} is aliased to \`${sh.aliases[n]}'`
          : sh.funcs[n]
            ? `${n} is a function`
            : p.sys.builtins[n]
              ? `${n} is a shell builtin`
              : sh.lookup(n, sh.env)
                ? `${n} is ${p.sys.bin[n]?.ros ? '/opt/ros/lyrical/bin' : '/usr/bin'}/${n}`
                : ((code = 1), `bash: type: ${n}: not found`),
      );
    return code;
  },
  async help(p) {
    p.line(
      "These commands are built into the shell itself: cd, pwd, export, source, alias, history, jobs, fg, bg, kill, read, exit, type.\nFor any other command, type: man ls   (with the command's name instead of ls)",
    );
  },
  async true() {
    return 0;
  },
  async false() {
    return 1;
  },
  async test(p, sh) {
    const a = p.argv.slice(1);
    if (p.argv[0] === '[') {
      if (a.at(-1) !== ']') {
        p.err("bash: [: missing `]'\n");
        return 2;
      }
      a.pop();
    }
    const run = (t) => {
      const o = t.lastIndexOf('-o');
      if (o > 0 && o < t.length - 1) return run(t.slice(0, o)) || run(t.slice(o + 1));
      const n = t.lastIndexOf('-a');
      if (n > 0 && n < t.length - 1 && t.length > 3) return run(t.slice(0, n)) && run(t.slice(n + 1));
      if (t[0] === '!') return !run(t.slice(1));
      if (!t.length) return false;
      if (t.length === 1) return t[0] !== '';
      if (t.length === 2) return testOne(sh, t[0], t[1]);
      if (t.length === 3) return testTwo(sh, t[0], t[1], t[2]);
      throw new Error('too many arguments');
    };
    try {
      return run(a) ? 0 : 1;
    } catch (e) {
      p.err(`bash: ${p.argv[0]}: ${e.message}\n`);
      return 2;
    }
  },
  async echo(p) {
    return bin.echo(p);
  },
  async printf(p, sh) {
    if (p.argv[1] === '-v') {
      const n = p.argv[2];
      let s = '';
      await bin.printf({
        argv: ['printf', ...p.argv.slice(3)],
        out: (x) => {
          s += x;
        },
        err: (x) => p.err(x),
      });
      sh.set(n, s);
      return 0;
    }
    return bin.printf(p);
  },
};
builtins['.'] = builtins.source;
builtins['['] = builtins.test;
builtins[':'] = builtins.true;
builtins.logout = builtins.exit;
builtins.readonly = builtins.declare;
builtins.typeset = builtins.declare;
builtins.shopt = builtins.ulimit = builtins.umask = builtins.true;
export { MathErr, Shell };
