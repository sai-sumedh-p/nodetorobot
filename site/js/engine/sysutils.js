// Programs that look after the computer: processes, users, packages, services
// and the network.
import { FsError, basename, dirname } from './vfs.js';
import { Shell, strip } from './shell.js';
import { P, all, bin, builtins, each, fail, flags, human, linesOf, pager, sub } from './coreutils.js';
import { Interrupt, Proc, runProgram } from './proc.js';
import { MAN, manPage, usage } from '../content/man.js';

const IPS = { laptop: '192.168.1.10', robot: '192.168.1.42' };
const hostOf = (p, t) => {
  const n = (t || '').replace(/^.*@/, '');
  const h = Object.keys(IPS).find((k) => IPS[k] === n || `${k}.local` === n) || n;
  if (h === 'localhost' || h === '127.0.0.1') return p.host;
  return p.sys.hosts[h] ? h : null;
};
const reachable = (p, h) => p.sys.linked(p.host, h) && !p.sys.hosts[h]?.down;
const who = (p) => p.fs.user;
const root = (p) => who(p) === 'root';
const hms = (ms) => {
  const d = new Date(ms);
  const z = (n) => String(n).padStart(2, '0');
  return `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
};
export const stamp = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getDate()).padStart(2, '0')} ${hms(ms)}`;
};

// ---- processes ----
const SYSTEM = [
  [1, 'root', '/sbin/init', 0.0, 0.2],
  [412, 'root', '/usr/lib/systemd/systemd-journald', 0.0, 0.3],
  [688, 'root', '/usr/sbin/NetworkManager --no-daemon', 0.0, 0.3],
  [731, 'root', '/usr/sbin/sshd -D', 0.0, 0.1],
  [1204, 'kit', '/usr/lib/systemd/systemd --user', 0.0, 0.2],
];
const cpuOf = (sys, q) => {
  const now = sys.sched.now;
  const s = (q.meter ??= { t: q.started, b: 0, v: 0 });
  if (now - s.t >= 400) {
    s.v = Math.min(100, ((q.busy - s.b) / (now - s.t)) * 100);
    s.t = now;
    s.b = q.busy;
  }
  return s.v;
};
const memOf = (q) => (q.python ? 1.4 : q.nodes.size ? 0.7 : 0.1);
const lineOf = (q) =>
  q.cmdline
    ? q.cmdline
    : q.label && !q.loop
      ? [q.label, ...q.argv.slice(q.argv[0] === 'ros2' ? 4 : 1)].join(' ')
      : q.argv.join(' ');
function table(p, everyone) {
  const { sys } = p;
  const rows = [];
  const tty = (t) => {
    const i = sys.ttys.indexOf(t);
    return i < 0 ? '?' : `pts/${i}`;
  };
  if (everyone)
    for (const [pid, user, cmd, c, m] of SYSTEM)
      rows.push({
        pid,
        user,
        cpu: c,
        mem: m,
        tty: '?',
        stat: 'Ss',
        start: '08:00',
        time: '0:01',
        cmd,
        name: basename(cmd.split(' ')[0]),
      });
  for (const t of sys.ttys)
    if ((everyone || t === p.tty) && t.shell.host === p.host && !t.quiet)
      rows.push({
        pid: 3000 + t.id,
        user: t.shell.user,
        cpu: [...sys.procs.values()]
          .filter((q) => q.loop && q.tty === t)
          .reduce((n, q) => n + cpuOf(sys, q), 0),
        mem: 0.1,
        tty: tty(t),
        stat: t.busy ? 'Ss' : 'Ss+',
        start: '08:01',
        time: '0:00',
        cmd: 'bash',
        name: 'bash',
      });
  for (const q of sys.procs.values())
    if (!q.loop && q.host === p.host && (everyone || q.tty === p.tty))
      rows.push({
        pid: q.pid,
        user: q.user,
        cpu: cpuOf(sys, q),
        mem: memOf(q),
        tty: tty(q.tty),
        stat: q.held ? 'T' : cpuOf(sys, q) > 50 ? 'R+' : 'S+',
        start: hms(sys.sched.epoch + q.started).slice(0, 5),
        time: `${Math.floor(q.busy / 60000)}:${String(Math.floor(q.busy / 1000) % 60).padStart(2, '0')}`,
        cmd: lineOf(q),
        name: q.name,
        q,
      });
  return rows.sort((a, b) => a.pid - b.pid);
}

Object.assign(bin, {
  async sleep(p) {
    const v = p.argv.slice(1);
    if (!v.length) return fail(p, 'missing operand');
    let ms = 0;
    for (const x of v) {
      const m = /^(\d*\.?\d+)([smhd]?)$/.exec(x);
      if (!m) return fail(p, `invalid time interval '${x}'`);
      ms += Number(m[1]) * { '': 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]] * 1000;
    }
    await p.sleep(ms);
    return 0;
  },
  async whoami(p) {
    p.line(who(p));
  },
  async id(p) {
    p.line(
      root(p)
        ? 'uid=0(root) gid=0(root) groups=0(root)'
        : `uid=1000(kit) gid=1000(kit) groups=1000(kit),27(sudo)${p.sys.groups?.has('dialout') ? ',20(dialout)' : ''}`,
    );
  },
  async groups(p) {
    p.line(root(p) ? 'root' : `kit sudo${p.sys.groups?.has('dialout') ? ' dialout' : ''}`);
  },
  async usermod(p) {
    if (!root(p)) {
      p.err('usermod: Permission denied.\nusermod: cannot lock /etc/passwd; try again later.\n');
      return 1;
    }
    if (p.argv.includes('dialout')) (p.sys.groups ??= new Set()).add('dialout');
    return 0;
  },
  async hostname(p) {
    p.line(p.argv[1] === '-I' ? IPS[p.host] || '127.0.0.1' : p.host);
  },
  async uname(p) {
    p.line(
      p.argv[1] === '-a'
        ? `Linux ${p.host} 7.0.0-15-generic #15-Ubuntu SMP x86_64 GNU/Linux`
        : p.argv[1] === '-m'
          ? 'x86_64'
          : p.argv[1] === '-r'
            ? '7.0.0-15-generic'
            : 'Linux',
    );
  },
  async lsb_release(p) {
    p.out('Distributor ID:\tUbuntu\nDescription:\tUbuntu 26.04 LTS\nRelease:\t26.04\nCodename:\tresolute\n');
  },
  async env(p) {
    const a = p.argv.slice(1);
    let e = { ...p.env };
    while (/^-./.test(a[0] || '')) {
      const o = a.shift();
      if (o === '-i' || o === '--ignore-environment') e = {};
      else if (o === '-u') delete e[a.shift()];
      else if (o.startsWith('--unset=')) delete e[o.slice(8)];
      else if (o === '--') break;
      else
        return fail(
          p,
          `invalid option -- '${o.replace(/^-+/, '')}'\nTry 'env --help' for more information.`,
          125,
        );
    }
    while (/^\w+=/.test(a[0] || '')) {
      const x = a.shift();
      e[x.slice(0, x.indexOf('='))] = x.slice(x.indexOf('=') + 1);
    }
    p.env = e;
    if (a.length) {
      const sh = p.shell.fork();
      sh.env = { ...e };
      sh.vars = {};
      return sub(p, a, {}, sh);
    }
    for (const [k, v] of Object.entries(e)) p.line(`${k}=${v}`);
    return 0;
  },
  async printenv(p) {
    if (p.argv[1]) {
      if (!(p.argv[1] in p.env)) return 1;
      p.line(p.env[p.argv[1]]);
      return 0;
    }
    p.argv = ['env'];
    return bin.env(p);
  },
  async uptime(p) {
    const s = Math.floor(p.sys.sched.now / 1000) + 7260;
    const load = table(p, true).reduce((n, r) => n + r.cpu, 0) / 100;
    p.line(
      ` ${hms(p.sys.sched.wallMs)} up ${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')},  1 user,  load average: ${(load + 0.12).toFixed(2)}, ${(load * 0.6 + 0.1).toFixed(2)}, ${(load * 0.3 + 0.08).toFixed(2)}`,
    );
  },
  async free(p) {
    const [f] = flags(p.argv);
    const m = 8.1e9;
    const used = 1.4e9 + table(p, true).reduce((n, r) => n + r.mem, 0) * 8e7;
    const s = (b) =>
      (f.h ? `${human(b)}i` : f.m ? String(Math.round(b / 1048576)) : String(Math.round(b / 1024))).padStart(
        12,
      );
    p.line(
      `${' '.repeat(15)}total        used        free      shared  buff/cache   available\nMem:   ${s(m)}${s(used)}${s(m - used - 2.1e9)}${s(5.2e7)}${s(2.1e9)}${s(m - used)}\nSwap:  ${s(2.1e9)}${s(0)}${s(2.1e9)}`,
    );
  },
  async ps(p) {
    const a = p.argv.slice(1).join('').replace(/-/g, '');
    const everyone = /[eaA]/.test(a);
    const rows = table(p, everyone);
    rows.push({
      pid: p.pid,
      user: who(p),
      cpu: 0,
      mem: 0,
      tty: `pts/${Math.max(0, p.sys.ttys.indexOf(p.tty))}`,
      stat: 'R+',
      start: hms(p.sys.sched.wallMs).slice(0, 5),
      time: '0:00',
      cmd: p.argv.join(' '),
      name: 'ps',
    });
    const seen = new Map(rows.map((r) => [r.pid, r]));
    const R = [...seen.values()];
    if (/u/.test(a)) {
      p.line('USER         PID %CPU %MEM TTY      STAT START   TIME COMMAND');
      for (const r of R)
        p.line(
          `${r.user.padEnd(8)} ${String(r.pid).padStart(7)} ${r.cpu.toFixed(1).padStart(4)} ${r.mem.toFixed(1).padStart(4)} ${r.tty.padEnd(8)} ${r.stat.padEnd(4)} ${r.start.padStart(5)} ${r.time.padStart(6)} ${r.cmd}`,
        );
      return 0;
    }
    if (/f/.test(a) && everyone) {
      p.line('UID          PID    PPID  C STIME TTY          TIME CMD');
      for (const r of R)
        p.line(
          `${r.user.padEnd(8)} ${String(r.pid).padStart(7)} ${String(r.pid === 1 ? 0 : 1).padStart(7)} ${String(Math.round(r.cpu)).padStart(2)} ${r.start.padStart(5)} ${r.tty.padEnd(8)} ${`0${r.time}`.padStart(8, '0:')} ${r.cmd}`,
        );
      return 0;
    }
    p.line('    PID TTY          TIME CMD');
    for (const r of R)
      p.line(
        `${String(r.pid).padStart(7)} ${r.tty.padEnd(8)} ${`00:0${r.time}`} ${/x/.test(a) ? r.cmd : r.name}`,
      );
    return 0;
  },
  async top(p) {
    const once = p.argv.includes('-b') || p.piped || !p.tty;
    const show = () => {
      const R = table(p, true).sort((a, b) => b.cpu - a.cpu || b.mem - a.mem);
      const busy = R.reduce((n, r) => n + r.cpu, 0) / 4;
      const L = [
        `top - ${hms(p.sys.sched.wallMs)} up 2:01,  1 user,  load average: ${(busy / 25 + 0.1).toFixed(2)}`,
        `Tasks: ${String(R.length).padStart(3)} total,   ${R.filter((r) => r.cpu > 50).length || 1} running, ${R.length - 1} sleeping`,
        `%Cpu(s): ${busy.toFixed(1).padStart(4)} us,  0.8 sy, ${Math.max(0, 99.2 - busy).toFixed(1)} id`,
        'MiB Mem :   7724.0 total,   4310.5 free,   1391.2 used,   2022.3 buff/cache',
        '',
        '    PID USER      %CPU  %MEM     TIME+ COMMAND',
        ...R.slice(0, Math.max(5, (p.tty?.rows || 24) - 9)).map(
          (r) =>
            `${String(r.pid).padStart(7)} ${r.user.padEnd(8)} ${r.cpu.toFixed(1).padStart(5)} ${r.mem.toFixed(1).padStart(5)} ${r.time.padStart(9)} ${r.name === 'bash' ? r.cmd.slice(0, 40) : r.name}`,
        ),
      ];
      return L;
    };
    table(p, true);
    await p.sleep(450);
    if (once) {
      show().forEach((l) => p.line(l));
      return 0;
    }
    let stop;
    const end = new Promise((r) => {
      stop = r;
    });
    p.tty.raw('\x1b[?1049h');
    p.defer(() => {
      p.tty.raw('\x1b[?1049l');
      p.tty.onKey = null;
    });
    const rec = p.tty.current?.progs?.findLast((x) => x.argv === p.argv);
    const draw = () => {
      const L = show();
      p.tty.raw(
        `\x1b[H\x1b[2J${L.map((l, i) => (i === 5 ? `\x1b[7m${l.padEnd(p.tty.cols - 1)}\x1b[27m` : l)).join('\r\n')}\r\n\r\n\x1b[2mpress q to leave\x1b[0m`,
      );
      if (rec) rec.out = L.join('\n');
    };
    p.tty.onKey = (k) => {
      if (k === 'q' || k === 'Q') {
        p.sys.sched.woke = true;
        stop();
      }
    };
    draw();
    p.every(1000, draw);
    await p.wait(end);
    return 0;
  },
  async pgrep(p) {
    const [f, r] = flags(p.argv);
    if (!r[0]) return fail(p, 'no matching criteria specified', 2);
    const re = new RegExp(r[0]);
    const hit = table(p, true).filter(
      (q) => q.pid !== p.pid && q.name !== 'pgrep' && re.test(f.f ? q.cmd : q.name),
    );
    hit.forEach((q) => p.line(f.a || f.l ? `${q.pid} ${f.a ? q.cmd : q.name}` : String(q.pid)));
    return hit.length ? 0 : 1;
  },
  async pkill(p) {
    const [f, r] = flags(
      p.argv.map((x) =>
        x.replace(/^-(SIG)?(INT|KILL|TERM)$/, (_, _a, s) => ({ INT: '-2', KILL: '-9', TERM: '-15' })[s]),
      ),
    );
    let n = 0;
    let no = 0;
    if (!r[0]) return fail(p, 'no matching criteria specified', 2);
    for (const q of [...p.sys.procs.values()])
      if (
        q !== p &&
        q.host === p.host &&
        q !== p.parent &&
        (f.f ? lineOf(q) : `${q.label || ''} ${q.name}`).includes(r[0])
      ) {
        if (q.user === 'root' && !root(p)) {
          no++;
          p.err(`pkill: killing pid ${q.pid} failed: Operation not permitted\n`);
          continue;
        }
        q.signal({ 9: 'SIGKILL', 2: 'SIGINT' }[f.n] || 'SIGTERM');
        n++;
      }
    return n && !no ? 0 : 1;
  },
  async killall(p) {
    const r = p.argv.slice(1).filter((x) => !x.startsWith('-'));
    p.argv = ['pkill', ...p.argv.slice(1)];
    if (await bin.pkill(p)) {
      p.err(`${r[0]}: no process found\n`);
      return 1;
    }
    return 0;
  },
  async nohup(p) {
    const a = p.argv.slice(1);
    if (!a.length) return fail(p, 'missing operand', 125);
    p.err("nohup: ignoring input and appending output to 'nohup.out'\n");
    const out = P(p, 'nohup.out');
    if (!p.fs.exists(out)) p.fs.write(out, '');
    const put = (s) => p.fs.write(out, strip(s), { append: true });
    return sub(p, a, { out: put, err: put });
  },
  async time(p) {
    const t = p.sys.sched.now;
    const b = p.busy;
    const code = await sub(p, p.argv.slice(1));
    const f = (ms) => `${Math.floor(ms / 60000)}m${((ms / 1000) % 60).toFixed(3)}s`;
    p.err(`\nreal\t${f(p.sys.sched.now - t)}\nuser\t${f(p.busy - b + 3)}\nsys\t${f(2)}\n`);
    return code;
  },
  async timeout(p) {
    const a = p.argv.slice(1);
    let how = 'SIGTERM';
    while (/^-/.test(a[0] || '')) {
      const [o, v] = a.shift().split('=');
      if (o === '-s' || o === '--signal') how = `SIG${(v || a.shift() || '').replace(/^SIG/, '')}`;
      else if (/^-s./.test(o)) how = `SIG${o.slice(2).replace(/^SIG/, '')}`;
      else if (o === '-k' || o === '--kill-after') v ?? a.shift();
    }
    const s = parseFloat(a[0]) * ({ m: 60, h: 3600 }[a[0]?.slice(-1)] || 1);
    if (!a[1] || !(s >= 0)) {
      p.err(
        a[1]
          ? `timeout: invalid time interval ‘${a[0]}’\n`
          : "timeout: missing operand\nTry 'timeout --help' for more information.\n",
      );
      return 125;
    }
    let over = false;
    const sh = p.shell.fork();
    const run = sub(p, a.slice(1), {}, sh);
    p.onSignal = (sig) => {
      for (const q of sh.fg?.procs || []) q.signal(sig);
      return !!sh.fg?.procs.length;
    };
    const kill = p.sys.sched.after(s * 1000, () => {
      over = true;
      for (const q of sh.fg?.procs || []) q.signal(how);
    });
    const c = await p.wait(run);
    p.sys.sched.cancel(kill);
    return over ? 124 : c;
  },
  async watch(p) {
    const a = p.argv.slice(1);
    let s = 2;
    if (a[0] === '-n') {
      s = Number(a[1]);
      a.splice(0, 2);
    } else if (/^-n/.test(a[0] || '')) s = Number(a.shift().slice(2));
    if (!a.length) {
      p.err('Usage: watch [options] command\n');
      return 1;
    }
    const cmd = a.join(' ');
    for (;;) {
      let out = '';
      await p.shell.fork().run(cmd, {
        out: (x) => {
          out += x;
        },
      });
      if (p.piped) p.out(out);
      else {
        p.tty.raw('\x1b[H\x1b[2J');
        p.out(
          `Every ${s.toFixed(1)}s: ${cmd}    ${p.host}: ${hms(p.sys.sched.wallMs)}\n\n${out
            .split('\n')
            .slice(0, (p.tty?.rows || 24) - 3)
            .join('\n')}`,
        );
      }
      await p.sleep(s * 1000);
    }
  },

  // ---- users and packages ----
  async sudo(p) {
    const a = p.argv.slice(1);
    let keep = false;
    let login = false;
    while (/^-/.test(a[0] || '')) {
      const o = a.shift();
      if (o === '-E') keep = true;
      else if (o === '-i' || o === '-s') login = true;
      else if (o === '-u') a.shift();
    }
    const sh = new Shell(p.sys, {
      tty: p.tty,
      fs: p.fs.as('root'),
      host: p.host,
      user: 'root',
      env: {
        ...(keep ? p.env : {}),
        HOME: '/root',
        USER: 'root',
        LOGNAME: 'root',
        SHELL: '/bin/bash',
        TERM: 'xterm-256color',
        SUDO_USER: 'kit',
        PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      },
    });
    sh.cwd = p.cwd;
    sh.aliases = {};
    if (login || (!a.length && login)) {
      sh.cwd = '/root';
      sh.quietExit = true;
      await p.tty.login(sh);
      return 0;
    }
    if (!a.length) {
      p.err('usage: sudo -h | -K | -k | -V\nusage: sudo [-u user] [command [arg ...]]\n');
      return 1;
    }
    while (/^\w+=/.test(a[0] || '')) {
      const x = a.shift();
      sh.env[x.slice(0, x.indexOf('='))] = x.slice(x.indexOf('=') + 1);
    }
    if (
      !a[0].includes('/') &&
      p.sys.builtins[a[0]] &&
      !['kill', 'test', '[', 'echo', 'printf', 'true', 'false', 'pwd'].includes(a[0])
    ) {
      p.err(`sudo: ${a[0]}: command not found\n`);
      return 1;
    }
    if (!p.sys.builtins[a[0]] && !sh.lookup(a[0], sh.env)) {
      p.err(`sudo: ${a[0]}: command not found\n`);
      return 1;
    }
    p.onSignal = (sig) => {
      for (const q of sh.fg?.procs || []) q.signal(sig);
      return !!sh.fg?.procs.length;
    };
    return p.wait(sub(p, a, { piped: p.piped }, sh));
  },
  async su(p) {
    p.err('su: Authentication failure\n');
    return 1;
  },
  async apt(p) {
    const [, v, ...r] = p.argv;
    const names = r.filter((x) => !x.startsWith('-'));
    const { sys } = p;
    const tool = p.argv[0];
    const miss = (n) => sys.missing?.has(`${p.host}:${binOf(n)}`) || !!APT[n]?.off?.(sys, p.host);
    if (!v) {
      p.line(
        'apt 3.0.3 (amd64)\nUsage: apt [options] command\n\nMost used commands:\n  list, search, show, install, remove, update, upgrade',
      );
      return 0;
    }
    if (['update', 'install', 'remove', 'upgrade', 'purge', 'autoremove'].includes(v) && !root(p)) {
      p.err(
        v === 'update'
          ? `Reading package lists... Done\nE: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)\nE: Unable to lock directory /var/lib/apt/lists/\n`
          : 'E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?\n',
      );
      return 100;
    }
    if (v === 'update') {
      p.line(
        'Hit:1 http://archive.ubuntu.com/ubuntu resolute InRelease\nHit:2 http://packages.ros.org/ros2/ubuntu resolute InRelease',
      );
      await p.sleep(400);
      p.line('Reading package lists... Done\nBuilding dependency tree... Done\nAll packages are up to date.');
      sys.aptFresh = true;
      return 0;
    }
    if (v === 'upgrade') {
      p.line(
        'Reading package lists... Done\nBuilding dependency tree... Done\n0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.',
      );
      return 0;
    }
    if (v === 'search') {
      const re = new RegExp(names[0] || '.', 'i');
      for (const [n, k] of Object.entries(APT))
        if (re.test(n) || re.test(k.d))
          p.line(`${n}/resolute ${k.v} amd64${miss(n) ? '' : ' [installed]'}\n  ${k.d}\n`);
      for (const n of sys.pkgs.keys())
        if (names[0] && `ros-lyrical-${n.replace(/_/g, '-')}`.includes(names[0]))
          p.line(
            `ros-lyrical-${n.replace(/_/g, '-')}/resolute amd64 [installed]\n  ${sys.pkgs.get(n).desc || 'ROS 2 package'}\n`,
          );
      return 0;
    }
    if (v === 'show') {
      const k = APT[names[0]];
      if (!k) {
        p.err(`N: Unable to locate package ${names[0]}\nE: No packages found\n`);
        return 100;
      }
      p.line(`Package: ${names[0]}\nVersion: ${k.v}\nDescription: ${k.d}`);
      return 0;
    }
    if (v === 'list') {
      p.line('Listing... Done');
      for (const [n, k] of Object.entries(APT))
        if (!miss(n)) p.line(`${n}/resolute,now ${k.v} amd64 [installed]`);
      return 0;
    }
    if (!['install', 'remove', 'purge', 'autoremove'].includes(v)) {
      p.err(`E: Invalid operation ${v}\n`);
      return 100;
    }
    p.line(
      'Reading package lists... Done\nBuilding dependency tree... Done\nReading state information... Done\nSolving dependencies... Done',
    );
    await p.sleep(300);
    const fresh = [];
    for (const n of names) {
      const m = /^ros-(lyrical|jazzy)-(.+)$/.exec(n);
      if (
        !APT[n] &&
        (m ? m[1] !== 'lyrical' || !sys.pkgs.get(m[2].replace(/-/g, '_')) : !/^python3-/.test(n))
      ) {
        p.err(`E: Unable to locate package ${n}\n`);
        return 100;
      }
      if (v === 'install' ? miss(n) : !miss(n) && APT[n]) fresh.push(n);
      else
        p.line(
          v === 'install'
            ? `${n} is already the newest version (${APT[n]?.v || '1.0.0-1resolute'}).`
            : `Package '${n}' is not installed, so not removed`,
        );
    }
    if (v !== 'install') {
      if (fresh.length) p.line(`The following packages will be REMOVED:\n  ${fresh.join(' ')}`);
      for (const n of fresh) (sys.missing ??= new Set()).add(`${p.host}:${binOf(n)}`);
      p.line(`0 upgraded, 0 newly installed, ${fresh.length} to remove and 0 not upgraded.`);
      return 0;
    }
    if (!fresh.length) {
      p.line('0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.');
      return 0;
    }
    const also = fresh.flatMap((n) => APT[n].also || []).filter((n) => !fresh.includes(n) && miss(n));
    const all = [...also, ...fresh];
    const suggests = all.map((n) => APT[n].suggests).filter(Boolean);
    const bytes = all.reduce((sum, n) => sum + (APT[n].s || 0), 0);
    const disk = all.reduce((sum, n) => sum + (APT[n].i || 0), 0);
    p.line(
      `${also.length ? `The following additional packages will be installed:\n  ${also.join(' ')}\n` : ''}${suggests.length ? `Suggested packages:\n  ${suggests.join(' ')}\n` : ''}The following NEW packages will be installed:\n  ${[...all].sort().join(' ')}\n0 upgraded, ${all.length} newly installed, 0 to remove and 0 not upgraded.${bytes ? `\nNeed to get ${kB(bytes)} of archives.\nAfter this operation, ${kB(disk * 1024)} of additional disk space will be used.` : ''}`,
    );
    if (!r.some((x) => /^-y|--yes/.test(x)) && p.tty && !p.stdin) {
      p.out('Continue? [Y/n] ');
      const l = await p.wait(p.tty.readLine());
      if (/^n/i.test(l || '')) {
        p.line('Abort.');
        return 1;
      }
    }
    let nr = 0;
    for (const n of all) {
      const k = APT[n];
      const from = n.startsWith('ros-')
        ? 'http://packages.ros.org/ros2/ubuntu resolute/main'
        : `http://archive.ubuntu.com/ubuntu resolute/${k.main ? 'main' : 'universe'}`;
      p.line(`Get:${++nr} ${from} amd64 ${n} ${k.all ? 'all' : 'amd64'} ${k.v}${k.s ? ` [${kB(k.s)}]` : ''}`);
      await p.sleep(250);
    }
    if (bytes) p.line(`Fetched ${kB(bytes)} in 1s (${kB(bytes)}/s)`);
    for (const n of all) {
      const k = APT[n];
      p.line(
        `Selecting previously unselected package ${n}.\n${n === all[0] ? '(Reading database ... 120616 files and directories currently installed.)\n' : ''}Preparing to unpack .../${n}_${k.v.replace(/^\d+:/, '')}_${k.all ? 'all' : 'amd64'}.deb ...\nUnpacking ${n} (${k.v}) ...`,
      );
      await p.sleep(200);
    }
    for (const n of all) {
      p.line(`Setting up ${n} (${APT[n].v}) ...`);
      sys.missing?.delete(`${p.host}:${binOf(n)}`);
      APT[n].on?.(sys, p.host);
      await p.sleep(200);
    }
    return 0;
  },
  async dpkg(p) {
    if (p.argv[1] === '-l') {
      p.line('Desired=Unknown/Install/Remove\n||/ Name           Version        Description');
      for (const [n, k] of Object.entries(APT))
        if (!p.sys.missing?.has(`${p.host}:${binOf(n)}`))
          p.line(`ii  ${n.padEnd(14)} ${k.v.padEnd(14)} ${k.d}`);
      return 0;
    }
    p.err('dpkg: this lab supports: dpkg -l\n');
    return 2;
  },
  async rosdep(p) {
    const { rosdep } = await import('./rosdep.js');
    return rosdep(p, {
      root: root(p),
      miss: (n) => (APT[n] ? !!p.sys.missing?.has(`${p.host}:${binOf(n)}`) : null),
      run: (argv) => p.wait(sub(p, argv, {}, p.shell.fork())),
    });
  },
  async pip(p) {
    if (p.argv[1] !== 'install') {
      p.line('Usage: pip install <package>');
      return 1;
    }
    if (p.argv.includes('--break-system-packages') || p.env.VIRTUAL_ENV) {
      p.line('This lab cannot download Python packages.');
      return 1;
    }
    p.err(
      'error: externally-managed-environment\n\n× This environment is externally managed\n╰─> To install Python packages system-wide, try apt install\n    python3-xyz, where xyz is the package you are trying to\n    install.\n',
    );
    return 1;
  },
  async cowsay(p) {
    const s = p.argv.slice(1).join(' ') || (await all(p, [])).trim();
    const n = s.length;
    p.line(
      ` ${'_'.repeat(n + 2)}\n< ${s} >\n ${'-'.repeat(n + 2)}\n        \\   ^__^\n         \\  (oo)\\_______\n            (__)\\       )\\/\\\n                ||----w |\n                ||     ||`,
    );
  },

  // ---- network ----
  async ip(p) {
    const a = p.argv[1] || 'a';
    const m = IPS[p.host] || '192.168.1.99';
    if (/^r/.test(a)) {
      p.line(
        `default via 192.168.1.1 dev wlan0 proto dhcp src ${m} metric 600\n192.168.1.0/24 dev wlan0 proto kernel scope link src ${m} metric 600`,
      );
      return 0;
    }
    p.line(
      `1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN\n    inet 127.0.0.1/8 scope host lo\n2: wlan0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP\n    link/ether 9c:b6:d0:1e:4${p.host === 'robot' ? 2 : 1}:a7 brd ff:ff:ff:ff:ff:ff\n    inet ${m}/24 brd 192.168.1.255 scope global dynamic wlan0`,
    );
    return 0;
  },
  async ping(p) {
    const [f, r] = flags(p.argv, 'cWi');
    if (!r[0]) {
      p.err('ping: usage error: Destination address required\n');
      return 1;
    }
    const h = hostOf(p, r[0]);
    const gate = r[0] === '192.168.1.1';
    if (!h && !gate && !/^192\.168\.1\.\d+$/.test(r[0])) {
      p.err(`ping: ${r[0]}: Name or service not known\n`);
      return 2;
    }
    const ip = gate ? r[0] : IPS[h] || r[0];
    const up = gate || (h && reachable(p, h));
    let sent = 0;
    let got = 0;
    const sum = () =>
      p.line(
        `\n--- ${r[0]} ping statistics ---\n${sent} packets transmitted, ${got} received, ${sent ? Math.round(((sent - got) / sent) * 100) : 0}% packet loss`,
      );
    p.line(`PING ${r[0]} (${ip}) 56(84) bytes of data.`);
    p.onSignal = () => {
      sum();
      return false;
    };
    for (let i = 1; i <= Number(f.c || 1e9); i++) {
      await p.sleep(i === 1 ? 20 : 1000);
      sent++;
      if (up && (gate || reachable(p, h))) {
        got++;
        p.line(
          `64 bytes from ${ip}: icmp_seq=${i} ttl=64 time=${(2 + p.sys.graph.rand() * 3).toFixed(1)} ms`,
        );
      } else p.line(`From ${IPS[p.host]} icmp_seq=${i} Destination Host Unreachable`);
    }
    sum();
    return got ? 0 : 1;
  },
  async ss(p) {
    p.line(
      'Netid State  Local Address:Port  Peer Address:Port Process\ntcp   LISTEN 0.0.0.0:22          0.0.0.0:*',
    );
    for (const n of p.sys.graph.nodes)
      if (n.net.host === p.host && n.net.rmw === 'dds') {
        p.line(`udp   UNCONN 0.0.0.0:${7400 + 250 * n.net.domain}        0.0.0.0:*`);
        break;
      }
    return 0;
  },
  async curl(p) {
    const [f, r] = flags(p.argv, 'oHXd');
    const u = (r[0] || '').replace(/^https?:\/\//, '');
    if (!u) {
      p.err("curl: try 'curl --help' for more information\n");
      return 2;
    }
    await p.sleep(200);
    const t = p.sys.web?.get(u) ?? p.sys.web?.get(u.replace(/\/$/, ''));
    if (t === undefined) {
      p.err(`curl: (6) Could not resolve host: ${u.split('/')[0]}\n`);
      return 6;
    }
    if (f.O || f.o) {
      const name = f.o || basename(u);
      p.fs.write(P(p, name), t);
      if (!f.s) p.err(`  % Total    % Received\n100  ${t.length}  100  ${t.length}\n`);
    } else p.out(t);
    return 0;
  },
  async wget(p) {
    const u = (p.argv.filter((x) => !x.startsWith('-'))[1] || '').replace(/^https?:\/\//, '');
    await p.sleep(200);
    const t = p.sys.web?.get(u);
    if (t === undefined) {
      p.err(`wget: unable to resolve host address '${u.split('/')[0]}'\n`);
      return 4;
    }
    p.fs.write(P(p, basename(u)), t);
    p.err(`Saving to: '${basename(u)}'\n\n'${basename(u)}' saved [${t.length}/${t.length}]\n`);
    return 0;
  },
  async 'ssh-keygen'(p) {
    const d = `${p.env.HOME}/.ssh`;
    p.fs.mkdir(d, { parents: true });
    if (p.tty && !p.stdin && !p.argv.includes('-N')) {
      p.out(
        `Generating public/private ed25519 key pair.\nEnter file in which to save the key (${d}/id_ed25519): `,
      );
      await p.wait(p.tty.readLine());
    }
    p.fs.write(
      `${d}/id_ed25519`,
      '-----BEGIN OPENSSH PRIVATE KEY-----\n(kept secret by this lab)\n-----END OPENSSH PRIVATE KEY-----\n',
    );
    p.fs.node(`${d}/id_ed25519`).m = 0o600;
    p.fs.write(
      `${d}/id_ed25519.pub`,
      `ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK1tN0deT0R0b0tLabKeyOnlyF0rPract1ce ${who(p)}@${p.host}\n`,
    );
    p.line(
      `Your identification has been saved in ${d}/id_ed25519\nYour public key has been saved in ${d}/id_ed25519.pub`,
    );
    return 0;
  },
  async 'ssh-copy-id'(p) {
    const h = hostOf(p, p.argv.at(-1));
    if (!h)
      return fail(p, `ERROR: ssh: Could not resolve hostname ${p.argv.at(-1)}: Name or service not known`);
    const k = `${p.env.HOME}/.ssh/id_ed25519.pub`;
    if (!p.fs.isFile(k)) return fail(p, 'ERROR: No identities found');
    const fs = p.sys.hosts[h].fs;
    fs.put('/home/kit/.ssh/authorized_keys', p.fs.read(k));
    p.line(`Number of key(s) added: 1\n\nNow try logging into the machine, with: "ssh '${p.argv.at(-1)}'"`);
    return 0;
  },
  async scp(p) {
    const [f, r] = flags(p.argv, 'P');
    if (r.length < 2) {
      p.err('usage: scp [-r] source ... target\n');
      return 1;
    }
    const at = (x) => {
      const m = /^(?:[\w-]+@)?([\w.-]+):(.*)$/.exec(x);
      if (!m) return { fs: p.fs, path: P(p, x), shown: x };
      const h = hostOf(p, m[1]);
      if (!h || !reachable(p, h)) {
        p.err(
          `ssh: ${h ? `connect to host ${m[1]} port 22: No route to host` : `Could not resolve hostname ${m[1]}: Name or service not known`}\n`,
        );
        return null;
      }
      const fs = p.sys.hosts[h].fs;
      return { fs, path: fs.abs(m[2] || '~', fs.home), shown: m[2] || '.' };
    };
    const to = at(r.pop());
    if (!to) return 255;
    let code = 0;
    for (const x of r) {
      const a = at(x);
      if (!a) return 255;
      const n = a.fs.node(a.path);
      if (!n) {
        p.err(`scp: ${a.shown}: No such file or directory\n`);
        code = 1;
        continue;
      }
      if (n.c && !f.r) {
        p.err(`scp: ${a.shown}: not a regular file\n`);
        code = 1;
        continue;
      }
      const base = to.fs.isDir(to.path) ? `${to.path}/${basename(a.path)}` : to.path;
      if (!to.fs.isDir(dirname(base))) {
        p.err(`scp: dest open "${to.shown}": No such file or directory\n`);
        code = 1;
        continue;
      }
      try {
        const put = (q, d) => {
          const k = a.fs.node(q);
          if (k.c) {
            if (!to.fs.isDir(d)) to.fs.mkdir(d);
            for (const c of k.c.keys()) put(`${q}/${c}`, `${d}/${c}`);
          } else {
            to.fs.write(d, a.fs.read(q), { exec: k.x });
            p.line(`${basename(q).padEnd(40)} 100% ${String(k.size).padStart(6)}     1.2MB/s   00:00`);
          }
        };
        put(a.path, base);
      } catch (e) {
        if (!(e instanceof FsError)) throw e;
        p.err(`scp: ${to.shown}: ${e.message}\n`);
        code = 1;
      }
      await p.sleep(200);
    }
    return code;
  },
  async rsync(p) {
    const [f, r] = flags(
      p.argv.map((x) => (/^-\w*[az]/.test(x) ? `-r${/v/.test(x) ? 'v' : ''}` : x)),
      'e',
    );
    p.argv = [
      'scp',
      ...(f.r ? ['-r'] : []),
      ...r.map((x, i) => (i < r.length - 1 ? x.replace(/\/$/, '') : x)),
    ];
    return bin.scp(p);
  },

  // ---- services ----
  async systemctl(p) {
    const a = p.argv.slice(1).filter((x) => !/^--?(no-pager|user|now|l|q|quiet)$/.test(x));
    const now = p.argv.includes('--now');
    const S = units(p.sys, p.host);
    const v = a.shift() || 'list-units';
    const name = (a[0] || '').replace(/\.service$/, '');
    const need = () => {
      if (root(p)) return false;
      p.err(
        `Failed to ${v} ${name ? `${name}.service` : ''}: Interactive authentication required.\nSee system logs and 'systemctl status ${name}.service' for details.\n`,
      );
      return true;
    };
    if (v === 'list-units' || v === 'list-unit-files') {
      S.scan();
      p.line(
        v === 'list-units'
          ? '  UNIT                    LOAD   ACTIVE   SUB     DESCRIPTION'
          : 'UNIT FILE               STATE',
      );
      for (const u of S.map.values())
        if (v !== 'list-units' || u.state !== 'inactive')
          p.line(
            v === 'list-units'
              ? `${u.state === 'failed' ? '●' : ' '} ${`${u.name}.service`.padEnd(23)} loaded ${u.state.padEnd(8)} ${u.state === 'active' ? 'running' : u.state} ${u.desc}`
              : `${`${u.name}.service`.padEnd(23)} ${u.enabled ? 'enabled' : 'disabled'}`,
          );
      return 0;
    }
    if (v === 'daemon-reload') {
      if (need()) return 1;
      S.scan(true);
      return 0;
    }
    if (v === 'reboot' || v === 'poweroff') return bin.reboot(p);
    if (!name) {
      p.err('Too few arguments.\n');
      return 1;
    }
    const u = S.get(name);
    if (!u) {
      if (v === 'status' || v === 'cat') p.err(`Unit ${name}.service could not be found.\n`);
      else p.err(`Failed to ${v} ${name}.service: Unit ${name}.service not found.\n`);
      return v === 'status' ? 4 : 5;
    }
    const stale = p.fs.isFile(u.path) && p.sys.hosts[p.host].fs.node(u.path).data !== u.text;
    if (stale && ['start', 'restart', 'status', 'stop'].includes(v))
      p.err(
        `Warning: The unit file, source configuration file or drop-ins of ${name}.service changed on disk. Run 'systemctl daemon-reload' to reload units.\n`,
      );
    if (v === 'status') {
      const run = u.state === 'active';
      const dot = run ? '\x1b[32m●\x1b[0m' : u.state === 'failed' ? '\x1b[31m×\x1b[0m' : '○';
      p.line(
        `${dot} ${name}.service - ${u.desc}\n     Loaded: loaded (${u.path}; ${u.enabled ? 'enabled' : 'disabled'}; preset: enabled)\n     Active: ${u.state === 'active' ? '\x1b[32mactive (running)\x1b[0m' : u.state === 'failed' ? `\x1b[31mfailed\x1b[0m (Result: exit-code)` : u.state === 'activating' ? 'activating (auto-restart) (Result: exit-code)' : 'inactive (dead)'}${u.since ? ` since ${stamp(u.since)}; ${Math.round((p.sys.sched.wallMs - u.since) / 1000)}s ago` : ''}${run ? `\n   Main PID: ${u.pid} (${basename((u.exec || '').split(' ')[0])})` : u.code ? `\n    Process: ExecStart=${u.exec} (code=exited, status=${u.code}${u.why ? `/${u.why}` : ''})` : ''}\n`,
      );
      u.log.slice(-8).forEach((l) => p.line(l));
      return run ? 0 : 3;
    }
    if (v === 'cat') {
      p.line(`# ${u.path}`);
      p.out(u.text);
      return 0;
    }
    if (v === 'is-active') {
      p.line(u.state);
      return u.state === 'active' ? 0 : 3;
    }
    if (v === 'is-enabled') {
      p.line(u.enabled ? 'enabled' : 'disabled');
      return u.enabled ? 0 : 1;
    }
    if (need()) return 1;
    if (v === 'enable') {
      if (!/WantedBy=/.test(u.text)) {
        p.err(
          'The unit files have no installation config (WantedBy=, RequiredBy=, UpheldBy=, Also=, or Alias= settings in the [Install] section). This means they are not meant to be enabled or disabled using systemctl.\n',
        );
        return 1;
      }
      if (!u.enabled)
        p.err(
          `Created symlink '/etc/systemd/system/multi-user.target.wants/${name}.service' → '${u.path}'.\n`,
        );
      u.enabled = true;
      if (now) await S.start(u);
      return 0;
    }
    if (v === 'disable') {
      if (u.enabled) p.err(`Removed '/etc/systemd/system/multi-user.target.wants/${name}.service'.\n`);
      u.enabled = false;
      if (now) S.stop(u);
      return 0;
    }
    if (v === 'stop') {
      S.stop(u);
      await p.sleep(100);
      return 0;
    }
    if (v === 'start' || v === 'restart') {
      if (v === 'restart') {
        S.stop(u);
        await p.sleep(150);
      }
      u.tries = [];
      await S.start(u);
      await p.sleep(200);
      return 0;
    }
    p.err(`Unknown command verb '${v}'.\n`);
    return 1;
  },
  async journalctl(p) {
    const [f, r] = flags(p.argv, 'un');
    const S = units(p.sys, p.host);
    const name = String(f.u || f.unit || r[0] || '').replace(/\.service$/, '');
    const list = () => (name ? S.get(name)?.log || [] : [...S.map.values()].flatMap((u) => u.log));
    let L = list();
    const n = f.n ? Number(f.n) : f.f ? 10 : 0;
    if (n) L = L.slice(-n);
    if (!L.length) p.line('-- No entries --');
    if (L.length > (p.tty?.rows || 24) && !p.piped && !f['no-pager'] && !f.f)
      return pager(p, L.join('\n'), 'journal');
    L.forEach((l) => p.line(l));
    if (f.f) {
      let k = list().length;
      for (;;) {
        await p.sleep(200);
        const now = list();
        for (; k < now.length; k++) p.line(now[k]);
      }
    }
    return 0;
  },
  async reboot(p) {
    if (!root(p)) {
      p.err(`Call to Reboot failed: Interactive authentication required.\n`);
      return 1;
    }
    if (p.host === 'laptop') {
      p.err('This would restart your own computer and end the lesson. Try it on the robot.\n');
      return 1;
    }
    const { sys, host } = p;
    const h = sys.hosts[host];
    const S = units(sys, host);
    h.down = true;
    h.boots = (h.boots || 0) + 1;
    p.line('\nBroadcast message from root@robot:\n\nThe system will reboot now!\n');
    for (const u of S.map.values()) S.stop(u, true);
    sys.sched.after(300, () => {
      for (const q of [...sys.procs.values()]) if (q.host === host) q.signal('SIGKILL');
      for (const t of [...sys.ttys]) if (t.shell.host === host && t.stack.length) t.drop();
    });
    sys.sched.after(6000, () => {
      h.down = false;
      h.up = sys.sched.now;
      sys.emit('boot', host);
      S.scan(true);
      for (const u of S.map.values()) if (u.enabled) S.start(u);
    });
    await p.sleep(400);
    return 0;
  },
  async lsusb(p) {
    p.line('Bus 001 Device 001: ID 1d6b:0002 Linux Foundation 2.0 root hub');
    for (const d of p.sys.usb || []) p.line(d);
  },
  async man(p) {
    const n = p.argv.filter((x) => !/^(\d|-.*)$/.test(x))[1];
    if (!n) {
      p.err("What manual page do you want?\nFor example, try 'man ls'.\n");
      return 1;
    }
    if (!MAN[n]) {
      p.err(
        p.sys.bin[n]?.ros
          ? `No manual entry for ${n}. ROS programs explain themselves with: ${n} --help\n`
          : `No manual entry for ${n}\n`,
      );
      return 16;
    }
    return pager(p, manPage(n, p.tty?.cols || 80), `Manual page ${n}(1)`);
  },
  async python3(p) {
    const a = p.argv.slice(1);
    if (a[0] === '--version' || a[0] === '-V') {
      p.line('Python 3.14.2');
      return 0;
    }
    if (a[0] === '-m' && a[1] === 'pytest')
      return p.sys.runPython(
        p,
        null,
        a.slice(2),
        `import pytest\nawait pytest._main(${JSON.stringify(a.slice(2))})\n`,
      );
    if (a[0] === '-m' && a[1]) {
      p.err(`/usr/bin/python3: No module named ${a[1]}\n`);
      return 1;
    }
    if (a[0] === '-c') return p.sys.runPython(p, null, a.slice(2), a[1]);
    if (!a.length) return p.stdin ? p.sys.runPython(p, null, [], await all(p, [])) : repl(p);
    const path = P(p, a[0]);
    if (!p.fs.isFile(path)) {
      p.err(`python3: can't open file '${path}': [Errno 2] No such file or directory\n`);
      return 2;
    }
    return p.sys.runPython(p, path, a.slice(1));
  },
  async pytest(p) {
    p.argv = ['python3', '-m', 'pytest', ...p.argv.slice(1)];
    return bin.python3(p);
  },
});
const gpp = async (p) => (await import('../cpp/client.js')).gpp(p);
Object.assign(bin, {
  'g++': gpp,
  'clang++': gpp,
  'c++': gpp,
  'apt-get': bin.apt,
  htop: bin.top,
  ifconfig: bin.ip,
  pip3: bin.pip,
  python: { apt: 'python-is-python3' },
  sl: { apt: 'sl' },
});

// Python, one line at a time, with a memory between the lines.
async function repl(p) {
  p.line('Python 3.14.2 on linux\nType a line and press Enter. Leave with exit() or Ctrl+D.');
  return p.sys.runPython(p, null, [], 'import n2r_rt\nawait n2r_rt.repl()\n');
}

// ---- bash as a program: scripts, -c, and a shell inside the shell ----
bin.bash = bin.sh = async (p) => {
  const a = p.argv.slice(1);
  const opts = {};
  while (/^-[a-z]+$/.test(a[0] || '') && a[0] !== '-c') for (const c of a.shift().slice(1)) opts[c] = true;
  let src;
  let args;
  const sh = new Shell(p.sys, { tty: p.tty, fs: p.fs, host: p.host, user: p.fs.user, env: { ...p.env } });
  sh.cwd = p.cwd;
  sh.opts = opts;
  sh.history = p.shell?.history || [];
  if (a[0] === '-c') {
    src = a[1] || '';
    args = [a[2] || 'bash', ...a.slice(3)];
  } else if (!a.length) {
    if (p.stdin) {
      src = await all(p, []);
      args = ['bash'];
    } else {
      sh.quietExit = true;
      await p.tty.login(sh);
      return 0;
    }
  } else {
    const path = P(p, a[0]);
    if (!p.fs.exists(path)) {
      p.err(`bash: ${a[0]}: No such file or directory\n`);
      return 127;
    }
    if (p.fs.isDir(path)) {
      p.err(`bash: ${a[0]}: Is a directory\n`);
      return 126;
    }
    src = p.fs.read(path);
    args = a;
    p.script = a[0];
  }
  sh.args = args;
  sh.depth = 1;
  sh.shellProc = p;
  p.onSignal = (sig) => {
    const l = (sh.fg?.procs || []).filter((q) => q !== p);
    const trap = sh.traps?.[sig.slice(3)];
    if (sig !== 'SIGKILL' && trap !== undefined) {
      if (trap)
        sh.fork()
          .run(trap, { out: (s) => p.out(s), err: (s) => p.err(s) })
          .then(() => {
            if (/(^|\W)exit\b/.test(trap)) p.die(0);
          });
      return true;
    }
    for (const q of l) {
      if (sig === 'SIGKILL') q.signal('SIGKILL');
      else q.signal(sig);
    }
    return sig === 'SIGKILL' ? false : l.length > 0;
  };
  p.defer(() => {
    for (const j of sh.jobs) for (const q of j.procs) q.signal('SIGTERM');
  });
  const name = a[0] === '-c' ? 'bash' : a[0];
  const err = (s) => p.err(s.replace(/^bash: /, `${name}: `));
  const code = await p.wait(sh.run(src, { out: (s) => p.out(s), err, stdin: p.stdin }));
  if (sh.traps?.EXIT) {
    sh.stop = false;
    await p.wait(sh.run(sh.traps.EXIT, { out: (s) => p.out(s), err }));
  }
  if (code === 130) throw new Interrupt(130);
  return code;
};

// v: version. s: size of the file in bytes, i: size on the disk in kB, all: for every kind of
// processor, main: from the part of Ubuntu that Canonical looks after, also: what comes with it.
// The numbers are those of Ubuntu 26.04 and packages.ros.org.
const APT = {
  tree: { v: '2.3.1-1', d: 'displays an indented directory tree, in color', s: 53550, i: 122 },
  htop: {
    v: '3.4.1-5build2',
    d: 'interactive processes viewer',
    s: 176702,
    i: 440,
    main: true,
    suggests: 'lm-sensors lsof strace',
  },
  git: {
    v: '1:2.53.0-1ubuntu1',
    d: 'fast, scalable, distributed revision control system',
    s: 4227374,
    i: 25264,
    main: true,
  },
  nano: {
    v: '8.7.1-1',
    d: 'small, friendly text editor inspired by Pico',
    s: 296444,
    i: 884,
    main: true,
    suggests: 'hunspell',
  },
  vim: {
    v: '2:9.1.2141-1ubuntu4',
    d: 'Vi IMproved - enhanced vi editor',
    s: 2066960,
    i: 4566,
    main: true,
    suggests: 'ctags vim-doc vim-scripts',
  },
  curl: {
    v: '8.18.0-1ubuntu2',
    d: 'command line tool for transferring data with URL syntax',
    s: 271898,
    i: 509,
    main: true,
  },
  cowsay: {
    v: '3.03+dfsg2-8build1',
    d: 'configurable talking cow',
    s: 18100,
    i: 87,
    all: true,
    suggests: 'filters cowsay-off',
  },
  'build-essential': {
    v: '12.12ubuntu2',
    d: 'Informational list of build-essential packages',
    bin: 'g++',
    s: 5256,
    i: 18,
    main: true,
  },
  'python3-colcon-common-extensions': {
    v: '0.3.0-100',
    d: 'colcon with its usual extensions',
    bin: 'colcon',
    all: true,
  },
  'python3-rosdep': {
    v: '0.27.0-1',
    d: 'installs the system packages a ROS package needs',
    bin: 'rosdep',
    all: true,
  },
  'openssh-server': {
    v: '1:10.2p1-2ubuntu3',
    d: 'secure shell (SSH) server, for secure access from remote machines',
    bin: 'sshd',
    s: 621858,
    i: 2827,
    main: true,
    suggests: 'molly-guard monkeysphere ssh-askpass ufw',
  },
  usbutils: {
    v: '1:019-1',
    d: 'Linux USB utilities',
    bin: 'lsusb',
    s: 83944,
    i: 306,
    main: true,
    suggests: 'usbutils-py',
  },
  'python3-serial': {
    v: '3.5-2build1',
    d: 'pyserial - module encapsulating access for the serial port',
    bin: 'py:serial',
    s: 78850,
    i: 458,
    all: true,
    main: true,
    suggests: 'python3-wxgtk3.0 | python3-wxgtk',
  },
  'python3-transforms3d': {
    v: '0.4.2+ds-1build1',
    d: 'code to convert between various geometric transformations',
    bin: 'py:transforms3d',
    s: 1359264,
    i: 1521,
    all: true,
  },
  'ros-lyrical-tf-transformations': {
    v: '1.1.1-3resolute.20261210.182521',
    d: 'turns quaternions into angles and back, in Python',
    bin: 'py:tf_transformations',
    s: 25200,
    i: 120,
    also: ['python3-transforms3d'],
  },
};
const binOf = (n) => APT[n]?.bin || n;
/** Sizes as apt writes them: 78.8 kB, 1384 kB, 4227 kB. */
const kB = (n) =>
  n >= 1e6 ? `${(n / 1e3).toFixed(0)} kB` : n >= 1e3 ? `${(n / 1e3).toPrecision(3)} kB` : `${n} B`;
export const aptOf = (cmd) => Object.keys(APT).find((n) => binOf(n) === cmd) || cmd;

// ---- systemd ----
export function units(sys, host) {
  const h = sys.hosts[host];
  return (h.units ??= new Units(sys, host));
}
class Units {
  constructor(sys, host) {
    this.sys = sys;
    this.host = host;
    this.map = new Map();
    this.map.set('ssh', {
      name: 'ssh',
      path: '/usr/lib/systemd/system/ssh.service',
      desc: 'OpenBSD Secure Shell server',
      text: '[Unit]\nDescription=OpenBSD Secure Shell server\n[Service]\nExecStart=/usr/sbin/sshd -D\n[Install]\nWantedBy=multi-user.target\n',
      state: 'active',
      enabled: true,
      pid: 731,
      exec: '/usr/sbin/sshd -D',
      log: [],
      tries: [],
      stock: true,
    });
  }
  scan(force) {
    const { fs } = this.sys.hosts[this.host];
    const d = '/etc/systemd/system';
    if (fs.isDir(d))
      for (const f of fs.ls(d)) {
        const m = /^([\w@.-]+)\.service$/.exec(f);
        if (!m) continue;
        const text = fs.node(`${d}/${f}`).data;
        let u = this.map.get(m[1]);
        if (!u)
          this.map.set(
            m[1],
            (u = { name: m[1], path: `${d}/${f}`, state: 'inactive', enabled: false, log: [], tries: [] }),
          );
        else if (!force) continue;
        u.text = text;
        u.desc = this.key(u, 'Description') || `${m[1]}.service`;
        u.exec = this.key(u, 'ExecStart') || '';
      }
  }
  get(n) {
    this.scan();
    return this.map.get(n);
  }
  key(u, k) {
    return new RegExp(`^${k}=(.*)$`, 'm').exec(u.text)?.[1].trim();
  }
  say(u, s, by = 'systemd[1]') {
    for (const l of strip(s).replace(/\n$/, '').split('\n'))
      u.log.push(`${stamp(this.sys.sched.wallMs)} ${this.host} ${by}: ${l}`);
    if (u.log.length > 600) u.log.splice(0, 200);
  }
  async start(u) {
    if (u.state === 'active' || u.stock) return;
    const { sys } = this;
    const fail2 = (code, why, msg) => {
      u.code = code;
      u.why = why;
      if (msg) this.say(u, msg, `(${basename(u.exec.split(' ')[0] || u.name)})[${4000 + u.log.length}]`);
      this.say(
        u,
        `${u.name}.service: Main process exited, code=exited, status=${code}${why ? `/${why}` : ''}`,
      );
      this.ended(u, code);
    };
    const { fs } = sys.hosts[this.host];
    const user = this.key(u, 'User') || 'root';
    const [prog, ...args] = (u.exec || '').split(/\s+/);
    u.since = sys.sched.wallMs;
    if (!prog) {
      this.say(u, `${u.name}.service: Service has no ExecStart=, ExecStop=, or SuccessAction=. Refusing.`);
      u.state = 'failed';
      return;
    }
    if (!prog.startsWith('/')) {
      this.say(u, `${u.path}: Neither a valid executable name nor an absolute path: ${prog}`);
      u.state = 'failed';
      u.code = 'bad-setting';
      return;
    }
    this.say(u, `Started ${u.name}.service - ${u.desc}.`);
    const cwd = this.key(u, 'WorkingDirectory') || '/';
    const tty = sys.newTty({ cols: 120, host: this.host, fs: user === 'root' ? fs.as('root') : fs });
    tty.quiet = true;
    sys.ttys = sys.ttys.filter((t) => t !== tty);
    tty.boot = null;
    const sh = tty.shell;
    sh.user = user;
    sh.cwd = fs.isDir(cwd) ? cwd : '/';
    sh.env = {
      HOME: user === 'root' ? '/root' : '/home/kit',
      USER: user,
      PATH: '/usr/local/bin:/usr/bin:/bin',
      LANG: 'en_US.UTF-8',
    };
    for (const m of u.text.matchAll(/^Environment=(.*)$/gm))
      for (const e of m[1].match(/"[^"]*"|\S+/g) || []) {
        const s = e.replace(/^"|"$/g, '');
        sh.env[s.slice(0, s.indexOf('='))] = s.slice(s.indexOf('=') + 1);
      }
    const n = fs.node(prog);
    const real = sh.lookup(prog, sh.env);
    if (!n && !real) {
      fail2(203, 'EXEC', `${u.name}.service: Failed to execute ${prog}: No such file or directory`);
      return;
    }
    if (!real) {
      fail2(203, 'EXEC', `${u.name}.service: Failed to execute ${prog}: Permission denied`);
      return;
    }
    if (n && !n.data.startsWith('#!') && !n.data.startsWith('\x7fELF')) {
      fail2(203, 'EXEC', `${u.name}.service: Failed to execute ${prog}: Exec format error`);
      return;
    }
    const by = () => `${basename(prog)}[${u.pid}]`;
    const put = (s) => this.say(u, s, by());
    const p = new Proc(sys, {
      argv: [prog, ...args.map((x) => x.replace(/^["']|["']$/g, ''))],
      env: sh.env,
      cwd: sh.cwd,
      tty,
      fs: sh.fs,
      host: this.host,
      out: put,
      err: put,
    });
    p.shell = sh;
    p.user = user;
    p.piped = true;
    u.proc = p;
    u.pid = p.pid;
    u.state = 'active';
    sys.emit('unit', u);
    runProgram(sys, real, p).then((code) => {
      if (u.proc !== p) return;
      u.proc = null;
      u.code = code;
      if (u.stopping) {
        this.say(u, `${u.name}.service: Deactivated successfully.\nStopped ${u.name}.service - ${u.desc}.`);
        u.stopping = false;
        u.state = 'inactive';
        u.since = sys.sched.wallMs;
        return;
      }
      this.say(
        u,
        `${u.name}.service: ${code ? `Main process exited, code=exited, status=${code}` : 'Deactivated successfully.'}`,
      );
      this.ended(u, code);
    });
  }
  ended(u, code) {
    const { sched } = this.sys;
    u.since = sched.wallMs;
    const r = this.key(u, 'Restart') || 'no';
    const again = r === 'always' || (r === 'on-failure' && code);
    u.state = code ? 'failed' : 'inactive';
    if (code) this.say(u, `${u.name}.service: Failed with result 'exit-code'.`);
    if (!again) return;
    u.tries = u.tries.filter((t) => sched.now - t < 10000);
    u.tries.push(sched.now);
    const wait = parseFloat(this.key(u, 'RestartSec') || '0.1') * 1000;
    if (u.tries.length > 5) {
      this.say(
        u,
        `${u.name}.service: Start request repeated too quickly.\nFailed to start ${u.name}.service - ${u.desc}.`,
      );
      u.state = 'failed';
      return;
    }
    u.state = 'activating';
    const n = (u.count = (u.count || 0) + 1);
    sched.after(wait, () => {
      if (u.state !== 'activating' || u.count !== n) return;
      this.say(u, `${u.name}.service: Scheduled restart job, restart counter is at ${n}.`);
      this.start(u);
    });
  }
  stop(u, quiet) {
    if (u.stock) return;
    u.count = (u.count || 0) + 1;
    if (u.proc) {
      u.stopping = true;
      if (!quiet) this.say(u, `Stopping ${u.name}.service - ${u.desc}...`);
      u.proc.signal('SIGTERM');
      const { proc } = u;
      this.sys.sched.after(900, () => {
        if (proc.alive) proc.signal('SIGKILL');
      });
    } else u.state = 'inactive';
    u.since = this.sys.sched.wallMs;
  }
}

// ---- logging in to other computers ----
builtins.ssh = async (p, sh) => {
  const a = p.argv.slice(1);
  while (/^-/.test(a[0] || '')) {
    const o = a.shift();
    if (/^-[pilo]$/.test(o)) a.shift();
  }
  const t = a.shift();
  if (!t) {
    p.err('usage: ssh [user@]hostname [command]\n');
    return 255;
  }
  const user = t.includes('@') ? t.split('@')[0] : 'kit';
  const h = hostOf(p, t);
  const shown = t.replace(/^.*@/, '');
  if (!h) {
    p.err(`ssh: Could not resolve hostname ${shown}: Name or service not known\n`);
    return 255;
  }
  if (h !== sh.host && !reachable(p, h)) {
    await p.sleep(1500);
    p.err(`ssh: connect to host ${shown} port 22: No route to host\n`);
    return 255;
  }
  if (h === sh.host) {
    p.err(`ssh: connect to host ${shown} port 22: Connection refused\n`);
    return 255;
  }
  await p.sleep(250);
  const known = `${sh.env.HOME}/.ssh/known_hosts`;
  if (p.sys.askHosts && !(p.fs.isFile(known) && p.fs.read(known).includes(h))) {
    p.out(
      `The authenticity of host '${shown} (${IPS[h]})' can't be established.\nED25519 key fingerprint is SHA256:q7Zt0kWn3mVx1bR0b0tK3yF1ng3rPr1nt5xU2dLs8Yc.\nThis key is not known by any other names.\nAre you sure you want to continue connecting (yes/no/[fingerprint])? `,
    );
    const l = await p.wait(p.tty.readLine());
    if ((l || '').trim() !== 'yes') {
      p.err('Host key verification failed.\n');
      return 255;
    }
    p.fs.mkdir(dirname(known), { parents: true });
    p.fs.write(known, `${h},${IPS[h]} ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIB\n`, { append: true });
    p.err(`Warning: Permanently added '${shown}' (ED25519) to the list of known hosts.\n`);
  }
  if (user !== 'kit') {
    p.err(`${user}@${shown}: Permission denied (publickey).\n`);
    return 255;
  }
  const far = new Shell(p.sys, { tty: p.tty, fs: p.sys.hosts[h].fs, host: h });
  if (a.length) {
    if (far.fs.isFile('/home/kit/.bashrc')) await far.run(far.fs.read('/home/kit/.bashrc'));
    p.onSignal = (sig) => {
      for (const q of far.fg?.procs || []) q.signal(sig);
      return !!far.fg?.procs.length;
    };
    return p.wait(far.run(a.join(' '), { out: (s) => p.out(s), err: (s) => p.err(s) }));
  }
  p.line(
    `Welcome to Ubuntu 26.04 LTS (GNU/Linux 7.0.0-15-generic ${h === 'robot' ? 'aarch64' : 'x86_64'})\n\nThis is the computer on the robot.`,
  );
  await p.tty.login(far);
  return 0;
};

// Every command with a manual page also answers to --help.
for (const n of Object.keys(MAN)) {
  const f = bin[n];
  if (typeof f === 'function') bin[n] = async (p) => (p.argv[1] === '--help' ? (p.out(usage(n)), 0) : f(p));
}
export { linesOf, each };
