import { Repo } from '../engine/git.js';

const HOME = '/home/kit';
const YAML = 'max_speed: 0.5\nwheel_radius: 0.036\nlidar_port: /dev/ttyUSB0\n';
const script = (s, name, text, exec = true) => s.write(`~/${name}`, `#!/bin/bash\n${text}`, { exec });
const isDir = (s, p) => s.fs.isDir(p.replace('~', HOME));
const names = (s, dir, re) =>
  isDir(s, dir) ? s.fs.ls(dir.replace('~', HOME)).filter((x) => re.test(x)) : [];
const did = (s, name, re, code) =>
  s
    .progs({ any: true })
    .some((r) => r.argv[0] === name && (!re || re.test(r.out)) && (code === undefined || r.code === code));

// The same, but the whole line must also name a certain file or folder.
const from = (s, src, name, re) =>
  s
    .cmds()
    .some((e) => src.test(e.line) && (e.progs || []).some((r) => name.test(r.argv[0]) && re.test(r.out)));

// The log of level 3: always the same, so that its questions have one answer.
function nightLog() {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const L = [];
  let t = 22 * 3600;
  const clock = () => {
    const x = t % 86400;
    const z = (n) => String(n).padStart(2, '0');
    return `${z(Math.floor(x / 3600))}:${z(Math.floor(x / 60) % 60)}:${z(x % 60)}`;
  };
  const info = [
    'nav2 following path',
    'nav2 goal reached',
    'drive speed 0.4',
    'lidar 360 points',
    'camera 30 frames',
    'battery 78 percent',
    'slam map saved',
    'drive speed 0.0',
  ];
  const warns = [
    ...Array(19).fill('camera frame dropped'),
    ...Array(11).fill('nav2 path blocked, waiting'),
    ...Array(5).fill('battery cell 3 is warm'),
  ];
  const at = new Map();
  while (at.size < warns.length) {
    const i = 20 + Math.floor(rnd() * 1120);
    if (!at.has(i)) at.set(i, warns[at.size]);
  }
  for (let i = 0; i < 1188; i++) {
    t += 8 + Math.floor(rnd() * 11);
    L.push(`${clock()} ${at.has(i) ? `WARN ${at.get(i)}` : `INFO ${pick(info)}`}`);
  }
  for (const x of [
    'INFO drive crossing the door sill',
    'WARN lidar USB voltage 4.4 V',
    'WARN lidar read timeout',
    'ERROR lidar lost /dev/ttyUSB0',
    'ERROR safety no scan for 1.0 s',
    'ERROR drive emergency stop',
    'INFO nav2 goal cancelled',
    'INFO drive speed 0.0',
    'INFO battery 61 percent',
    'INFO camera 30 frames',
    'INFO battery 61 percent',
    'INFO camera 30 frames',
  ]) {
    t += 1;
    L.push(`${clock()} ${x}`);
  }
  return `${L.join('\n')}\n`;
}
const LOG = nightLog();
const WARN = LOG.split('\n').filter((l) => l.includes(' WARN ')).length;
const CAM = LOG.split('\n').filter((l) => / WARN camera/.test(l)).length;
const PATROL = 'https://git.example/kit/patrol.git';
const repo = (s) => Repo.find(s.fs, `${HOME}/patrol`);
const at = (s, ref, file) => {
  const r = repo(s);
  const id = r?.resolve(ref);
  const b = id && r.tree(id)[file];
  return b ? r.text(b[0]) : null;
};
const own = (s, n) => s.progs({ any: true }).some((r) => r.argv[0] === `./${n}` && r.code === 0);
const patrolOn = (s) =>
  [...s.sys.procs.values()].find(
    (p) =>
      p.host === 'robot' && /patrol\.sh/.test(p.argv.join(' ')) && p.name !== 'nohup' && p.name !== 'chmod',
  );
const rfs = (s) => s.sys.hosts.robot.fs;

export default {
  l1: {
    terms: 1,
    views: ['tree'],
    sourced: false,
    setup(s) {
      s.write(
        '~/welcome.txt',
        'Welcome! This folder is your home. You can do what you like in it.\nNothing here can break your real computer.\n',
      );
      s.write('~/robot/config/nav2.yaml', 'robot_radius: 0.18\n');
      s.write('~/robot/config/limits.yaml', YAML);
      s.write('~/robot/logs/monday.log', 'all good\n');
      s.write('~/robot/logs/tuesday.log', 'all good\n');
      s.write('~/robot/start.sh', '#!/bin/bash\necho starting\n');
      s.write('~/.robot_settings', 'colour: yellow\n');
      s.write('~/a_very_long_folder_name_that_nobody_wants_to_type/well_done.txt', 'Tab did the work.\n');
    },
    steps: [
      { check: (s) => s.ran(/^pwd\b/) },
      { check: (s) => s.ran(/^ls\b/) },
      { check: (s) => s.ran(/^ls (.* )?-\w*l/) },
      {},
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                r.argv[0] === 'ls' &&
                (r.cwd === `${HOME}/robot` ||
                  r.argv.slice(1).some((a) => s.fs.abs(a, r.cwd) === `${HOME}/robot`)),
            ) && s.was('~/robot'),
      },
      {
        begin(s) {
          s.mem.logs = false;
        },
        check: (s) => {
          if (s.was('~/robot/logs')) s.mem.logs = true;
          return s.mem.logs && s.cwds.includes(HOME);
        },
      },
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                r.argv[0] === 'cd' &&
                r.code === 0 &&
                s.fs.abs(r.argv[1] || '~', r.cwd) === `${HOME}/robot/config` &&
                r.cwd !== `${HOME}/robot`,
            ),
      },
      { check: (s) => s.progs().some((r) => r.argv[0] === 'ls' && /\.robot_settings/.test(r.out)) },
      { check: (s) => s.cwds.some((c) => c.startsWith(`${HOME}/a_very_long`)) },
    ],
  },
  l2: {
    terms: 1,
    views: ['tree'],
    sourced: false,
    setup(s) {
      s.write('~/nav2.yaml', 'robot_radius: 0.18\ninflation_radius: 0.30\n');
      s.write('~/note1.txt', 'The robot turns left when the corridor is empty.\n');
      for (const n of [1, 2, 3, 4]) s.write(`~/run${n}.mcap`, 'recording');
      s.write('~/junk_a.tmp', 'x');
      s.write('~/junk_b.tmp', 'x');
      s.write('~/old/copy/file.txt', 'x');
      s.write('~/old/list.txt', 'x');
    },
    steps: [
      { check: (s) => isDir(s, '~/bags') },
      { check: (s) => isDir(s, '~/trip/photos/raw') },
      {
        check: (s) =>
          /battery: ?82/.test(s.file('~/status.txt') || '') &&
          s.ran(/^(cat|less|head|tail|more) .*status\.txt/, { any: true }),
      },
      { check: (s) => /battery: ?82[\s\S]*wheels: ?ok/.test(s.file('~/status.txt') || '') },
      {},
      { check: (s) => s.file('~/nav2.yaml') !== null && s.file('~/nav2.yaml') === s.file('~/nav2.yaml.bak') },
      {
        check: (s) =>
          s.file('~/trip/findings.txt') !== null &&
          s.file('~/note1.txt') === null &&
          s.file('~/findings.txt') === null,
      },
      { check: (s) => names(s, '~/bags', /\.mcap$/).length === 4 && !names(s, '~', /\.mcap$/).length },
      {
        check: (s) =>
          !names(s, '~', /^junk/).length &&
          !isDir(s, '~/old') &&
          s.file('~/status.txt') !== null &&
          isDir(s, '~/bags'),
      },
    ],
  },
  l3: {
    terms: 1,
    views: ['tree'],
    sourced: false,
    setup(s) {
      s.write('~/robot.log', LOG);
      s.write('~/config/drive.yaml', 'wheel_radius: 0.036\nticks: 1440\n');
      s.write('~/config/limits/safety.yaml', 'stop_distance: 0.25\nmax_speed: 0.4\n');
      s.write('~/config/camera.yaml', 'width: 640\nheight: 480\n');
      s.write('~/models/kit/kit.urdf', '<robot name="kit"/>\n');
      s.write('~/models/arm/arm.urdf', '<robot name="arm"/>\n');
      s.write('~/models/readme.txt', 'Robot models live here.\n');
    },
    steps: [
      {
        check: (s) =>
          s
            .progs({ any: true })
            .some((r) => /^(less|more)$/.test(r.argv[0]) && /robot\.log/.test(r.line) && r.code === 0),
      },
      {
        check: (s) =>
          s
            .progs({ any: true })
            .some(
              (r) => r.argv[0] === 'tail' && r.out.trim().split('\n').length >= 5 && /61 percent/.test(r.out),
            ),
      },
      { check: (s) => from(s, /robot\.log/, /^grep$/, /^\d+:.*ERROR lidar lost/m) },
      {},
      {
        check: (s) =>
          from(
            s,
            /robot\.log/,
            /^grep$/,
            /^[^\n]*door sill[\s\S]{0,400}timeout[\s\S]{0,200}lost[\s\S]{0,600}$/,
          ),
      },
      {
        check: (s) =>
          s.progs({ any: true }).some((r) => /^(wc|grep)$/.test(r.argv[0]) && r.out.trim() === String(WARN)),
      },
      {
        check: (s) =>
          s
            .progs({ any: true })
            .some(
              (r) => /^(sort|uniq)$/.test(r.argv[0]) && new RegExp(`^\\s*${CAM} camera$`, 'm').test(r.out),
            ),
      },
      {
        check: (s) =>
          did(s, 'find', /kit\.urdf[\s\S]*|arm\.urdf[\s\S]*kit\.urdf/) && did(s, 'find', /arm\.urdf/),
      },
      { check: (s) => from(s, /max_speed/, /^grep$/, /safety\.yaml/) },
    ],
  },
  l4: {
    terms: 1,
    views: ['tree', 'files'],
    sourced: false,
    setup(s) {
      s.write('~/config.yaml', YAML);
      s.write('~/start.sh', '#!/bin/bash\necho "Kit is awake"\ngrep max_speed config.yaml\n');
      s.write('/etc/robot/wifi.conf', 'ssid=robots\npassword=never-tell-a-turtle\n');
      s.fs.node('/etc/robot/wifi.conf').m = 0o600;
      s.sys.missing.add('laptop:tree');
      s.write('~/ws/src/readme.txt', 'my packages\n');
      s.write('~/ws/build/log.txt', 'built with sudo\n');
      s.fs.walk(`${HOME}/ws`, (_, n) => {
        n.o = 'root';
      });
    },
    steps: [
      { views: ['files'], check: (s) => /max_speed: *0\.8\b/.test(s.file('~/config.yaml') || '') },
      { views: ['tree'], check: (s) => did(s, './start.sh', null, 126) },
      {},
      {
        check: (s) =>
          !!s.fs.node(`${HOME}/start.sh`)?.x &&
          s
            .progs({ any: true })
            .some((r) => r.argv[0] === './start.sh' && r.code === 0 && /awake/.test(r.out)),
      },
      { check: (s) => did(s, 'sudo', /never-tell-a-turtle/) },
      {
        check: (s) =>
          !s.sys.missing.has('laptop:tree') && s.progs().some((r) => r.argv[0] === 'tree' && r.code === 0),
      },
      {
        check: (s) => {
          let ok = isDir(s, '~/ws/src');
          s.fs.walk(`${HOME}/ws`, (_, n) => {
            if (n.o !== 'kit') ok = false;
          });
          return ok;
        },
      },
      {},
    ],
  },
  l5: {
    terms: 1,
    views: ['procs'],
    tabs: ['procs', 'tree'],
    sourced: false,
    async setup(s) {
      script(
        s,
        'blink.sh',
        'while true; do\n  echo "lamp on"\n  sleep 1\n  echo "lamp off"\n  sleep 1\ndone\n',
      );
      script(s, 'patrol.sh', 'n=0\nwhile true; do\n  n=$((n + 1))\n  echo "round $n"\n  sleep 2\ndone\n');
      script(
        s,
        'indexer.sh',
        '# Looks for new pictures, without ever taking a break\nwhile true; do\n  :\ndone\n',
      );
      script(s, 'stuck.sh', "trap '' TERM INT\nwhile true; do\n  sleep 5\ndone\n");
      await s.background('./indexer.sh', { wait: 100 });
      await s.background('./stuck.sh', { wait: 100 });
    },
    steps: [
      {
        check: (s) =>
          s.progs().some((r) => /blink\.sh/.test(r.line) && r.code === 130 && /lamp on/.test(r.out)),
      },
      {
        check: (s) => {
          const p = s.proc(/blink\.sh/);
          return (
            !!p &&
            !p.held &&
            s.file('~/blink.log') !== null &&
            s.now - p.started > 400 &&
            s.s.ttys.some((t) => !t.busy)
          );
        },
      },
      {
        check: (s) => {
          const p = s.proc(/patrol\.sh/);
          if (p?.held) s.mem.held = true;
          return !!s.mem.held && !!p && !p.held && s.s.ttys.some((t) => !t.busy);
        },
      },
      { check: (s) => s.progs().some((r) => /^(top|htop)$/.test(r.argv[0]) && r.code === 0) },
      {},
      {
        acts: {
          killindexer: (s) => {
            s.s.ttys[0].submit(`kill ${s.proc(/indexer\.sh/).pid}`);
          },
        },
        check: (s) =>
          !s.proc(/indexer\.sh/) &&
          s.progs().some((r) => /^(kill|pkill|killall)$/.test(r.argv[0]) && r.code === 0),
      },
      {
        check: (s) => {
          const soft = s
            .progs()
            .some((r) => /^(kill|pkill|killall)$/.test(r.argv[0]) && !/-(9|KILL|SIGKILL)/.test(r.line));
          return soft && !s.proc(/stuck\.sh/);
        },
      },
      {},
    ],
  },
  l6: {
    terms: 1,
    views: ['tree', 'files'],
    sourced: false,
    keep: true,
    setup(s) {
      s.write('~/config.yaml', YAML);
      s.write('~/nav2.yaml', 'robot_radius: 0.18\n');
      s.write('~/camera.yaml', 'width: 640\n');
    },
    steps: [
      {
        check: (s) =>
          s.s.ttys.some((t) => t.shell.vars.robot === 'Kit' || t.shell.env.robot === 'Kit') &&
          s.cmds().some((e) => /\$\{?robot/.test(e.line) && /Hello Kit/.test(e.out)),
      },
      {
        check: (s) =>
          s.s.ttys.some((t) => t.shell.env.ROS_DOMAIN_ID === '7') &&
          s.progs().some((r) => /^(printenv|env)$/.test(r.argv[0]) && /\b7\b/.test(r.out)),
      },
      {
        check: (s) =>
          s.cmds().some((e) => /\$\{?PATH|printenv PATH/.test(e.line) && /\/usr\/bin/.test(e.out)),
      },
      {},
      {
        check: (s) =>
          /^export ROBOT_NAME=/m.test(s.file('~/.bashrc') || '') &&
          s.s.ttys.some(
            (t) =>
              t.shell.env.ROBOT_NAME &&
              t.log.some(
                (e) =>
                  /ROBOT_NAME/.test(e.line) &&
                  !/bashrc/.test(e.line) &&
                  e.out.includes(t.shell.env.ROBOT_NAME),
              ),
          ),
      },
      {
        check: (s) =>
          own(s, 'check.sh') &&
          s
            .progs({ any: true })
            .some((r) => r.argv[0] === './check.sh' && /laptop/.test(r.out) && /nvme0n1p2/.test(r.out)),
      },
      {
        check: (s) => {
          const f = s.file('~/has.sh');
          if (
            !f ||
            !own(s, 'has.sh') ||
            !s.progs({ any: true }).some((r) => r.argv[0] === './has.sh' && /is there/.test(r.out)) ||
            !s.progs({ any: true }).some((r) => r.argv[0] === './has.sh' && /is missing/.test(r.out))
          )
            return false;
          const o = s.probe(
            `has${f}`,
            'touch /tmp/odd.txt; bash ~/has.sh /tmp/odd.txt; bash ~/has.sh /tmp/none.txt',
          );
          return !!o && /odd\.txt is there/.test(o) && /none\.txt is missing/.test(o);
        },
      },
      {
        check: (s) => {
          const f = s.file('~/backup.sh');
          if (
            !f ||
            !own(s, 'backup.sh') ||
            !names(s, '~', /\.yaml$/).every((n) => s.file(`~/${n}.bak`) === s.file(`~/${n}`))
          )
            return false;
          const o = s.probe(
            `bak${f}`,
            'mkdir -p /tmp/try; cd /tmp/try; rm -f *; echo 1 > odd.yaml; bash ~/backup.sh; cat odd.yaml.bak',
          );
          return !!o && /^1$/m.test(o);
        },
      },
    ],
  },
  l7: {
    terms: 1,
    views: ['git'],
    tabs: ['git', 'files', 'tree'],
    sourced: false,
    setup(s) {
      s.write('~/patrol/patrol.yaml', 'speed: 0.2\nrounds: 3\n');
      s.write('~/patrol/patrol.py', "print('driving')\n");
      s.write('~/patrol/README.md', '# Patrol\nDrives a round every night.\n');
      (s.sys.remotes ??= new Map()).set(PATROL, { objs: {}, heads: {} });
    },
    steps: [
      {
        check: (s) =>
          /name = \S/.test(s.file('~/.gitconfig') || '') && /email = \S/.test(s.file('~/.gitconfig') || ''),
      },
      { check: (s) => !!repo(s) && s.ran(/^git status/) },
      { check: (s) => !!repo(s)?.head && Object.keys(repo(s).tree(repo(s).head)).length >= 3 },
      {
        views: ['git', 'files'],
        check: (s) => /speed: *0\.4\b/.test(at(s, 'HEAD', 'patrol.yaml') || '') && s.ran(/^git diff/),
      },
      {
        check: (s) =>
          s.progs({ any: true }).some((r) => /oops/.test(r.line)) &&
          s.ran(/^git (restore|checkout)/) &&
          s.file('~/patrol/patrol.yaml') === at(s, 'HEAD', 'patrol.yaml'),
      },
      {
        check: (s) =>
          /speed: *0\.9\b/.test(at(s, 'fast', 'patrol.yaml') || '') &&
          repo(s).branch === 'main' &&
          /speed: *0\.4\b/.test(s.file('~/patrol/patrol.yaml') || ''),
      },
      { check: (s) => /speed: *0\.9\b/.test(at(s, 'main', 'patrol.yaml') || '') },
      {
        begin(s) {
          s.write('~/patrol/build/patrol.bin', 'compiled');
          s.write('~/patrol/build/deps/list.txt', 'x');
        },
        check: (s) => {
          const t = repo(s).tree(repo(s).resolve('HEAD'));
          return (
            /^\/?build\b/m.test(at(s, 'HEAD', '.gitignore') || '') &&
            !Object.keys(t).some((k) => k.startsWith('build/'))
          );
        },
      },
      {
        check: (s) => {
          const far = s.sys.remotes.get(PATROL);
          return !!far.heads.main && far.heads.main === repo(s).resolve('main');
        },
      },
    ],
  },
  l8: {
    terms: 2,
    boss: true,
    robot: true,
    views: ['procs', 'tree'],
    tabs: ['procs', 'tree'],
    sourced: false,
    async setup(s) {
      const fs = rfs(s);
      const put = (p, t, o) => fs.put(`${HOME}/${p}`, t, o);
      fs.disk = { size: 62e9, base: 21e9, full: true };
      const big = (p, n) => {
        put(p, '\x89MCAP');
        fs.node(`${HOME}/${p}`).big = n;
      };
      put(
        'patrol.sh',
        '#!/bin/bash\n# Drives the night patrol. The settings are in ~/patrol.conf\nsource ~/patrol.conf\nif [ -z "$SPEED" ]; then\n  echo "patrol: SPEED is not set in ~/patrol.conf. A good value is SPEED=0.3"\n  exit 1\nfi\nif ! echo "$(date +%T) patrol started, speed $SPEED" >> ~/patrol.log; then\n  echo "patrol: cannot write ~/patrol.log, giving up"\n  exit 1\nfi\nwhile true; do\n  sleep 2\n  echo "$(date +%T) round done" >> ~/patrol.log || exit 1\ndone\n',
      );
      put('patrol.conf', '# Settings of the night patrol\nROUTE=basement\n');
      put('patrol.log', '02:10:04 round done\n02:14:09 round done\n');
      put(
        'indexer.sh',
        '#!/bin/bash\n# Looks for new pictures, without ever taking a break\nwhile true; do\n  :\ndone\n',
        { exec: true },
      );
      big('bags/basement_map.mcap', 3.8e9);
      for (let i = 1; i <= 10; i++) big(`bags/test_${String(i).padStart(2, '0')}.mcap`, 4.1e9);
      await s.background('./indexer.sh', { host: 'robot', wait: 100 });
    },
    steps: [
      {
        patience: 120,
        checks: [
          { ok: (s) => rfs(s).used < rfs(s).disk.size * 0.97 },
          {
            ok: (s) =>
              rfs(s).used < rfs(s).disk.size * 0.97 &&
              rfs(s).node(`${HOME}/bags/basement_map.mcap`)?.big > 1e9,
          },
          {
            ok: (s) =>
              ![...s.sys.procs.values()].some(
                (p) =>
                  p.host === 'robot' &&
                  /indexer/.test(p.argv.join(' ')) &&
                  !/^(pkill|kill|pgrep|grep)$/.test(p.argv[0]),
              ) && s.elapsed > 500,
          },
          {
            ok: (s) => {
              const p = patrolOn(s);
              return (
                !!p && s.now - p.started > 2500 && /round done\n?$/.test(rfs(s).read(`${HOME}/patrol.log`))
              );
            },
          },
          {
            ok: (s) => {
              const p = patrolOn(s);
              if (!p || s.now - p.started < 2500 || s.s.ttys.some((t) => t.shell.host === 'robot')) {
                s.mem.gone = null;
                return false;
              }
              s.mem.gone ??= s.now;
              return s.now - s.mem.gone > 2200;
            },
          },
        ],
      },
    ],
  },
};
export { WARN, CAM };
