// Practice for a lab exam: the programs that universities ask for, to write
// from an empty file. The texts and the solutions are in exam.md. Here is how
// the work is checked, and a tutor that names the first thing that is missing.
import { WS } from './ws.js';
import { near } from './kit.js';
import { decode } from './errors.js';
import { combine, parseLessons } from './parse.js';
import { CODES, TASKS, TASK_IDS } from './examlist.js';
import { qrot } from '../engine/util.js';
import { asset } from '../core/where.js';

export { CODES, TASKS, TASK_IDS };

const TW = 'geometry_msgs/msg/Twist';
const PY = 'lib/python3.14/site-packages';
const FROM_ROS = '# ~/.bashrc runs every time a new terminal opens.\nsource /opt/ros/lyrical/setup.bash\n';
// A workspace that is there and empty, or none at all.
const empty = (s) => {
  s.fs.mkdir(`${WS}/src`, { parents: true });
  s.write('~/.bashrc', `${FROM_ROS}cd ~/ros2_ws\n`);
};
const bare = (s) => s.write('~/.bashrc', FROM_ROS);

// ---- what is there ----
const base = (p) => p.split('/').pop();
const up = (p) => p.split('/').slice(0, -1).join('/');
const packageOf = (s, pkg) => {
  const f = s.fs
    .files(s.fs.home)
    .find((p) => p.endsWith(`/${pkg}/package.xml`) && !/\/(install|build)\//.test(p));
  if (!f) return null;
  const dir = up(f);
  return { dir, ws: dir.includes('/src/') ? dir.split('/src/')[0] : up(dir), xml: s.fs.read(f) };
};
const built = (s, pkg, exe) => {
  const k = packageOf(s, pkg);
  return !!k && s.fs.isFile(`${k.ws}/install/${pkg}/lib/${pkg}/${exe}`);
};
const running = (s, pkg, exe) =>
  [...s.sys.procs.values()].find((p) => p.pkg === pkg && p.exe === exe && p.alive);
const nodeOf = (s, pkg, exe) => {
  const p = running(s, pkg, exe);
  return p ? [...p.nodes].find((n) => !n.hidden) || null : null;
};
const py = (s, fq) => s.python(fq);
const T = (p, s) => p.replace(s.fs.home, '~');

// The tutor. It goes the way that the work goes, and stops at the first gap.
function gap(s, pkg, exes, { cpp = false } = {}) {
  const { fs } = s;
  const k = packageOf(s, pkg);
  if (!k) {
    if (!fs.files(fs.home).some((p) => /\/package\.xml$/.test(p)) && !fs.isDir(`${WS}/src`))
      return 'There is no workspace yet. Make one with `mkdir -p ~/ros2_ws/src`, and go into it with `cd ~/ros2_ws/src`.';
    return `There is no package called \`${pkg}\` yet. Go to \`~/ros2_ws/src\` and run \`ros2 pkg create ${pkg} --build-type ${cpp ? 'ament_cmake' : 'ament_python'}\`.`;
  }
  const { dir, ws } = k;
  const show = T(dir, s);
  if (!cpp && /<build_type>ament_cmake/.test(k.xml))
    return `\`${pkg}\` is a package for C++, because \`--build-type ament_python\` was missing. Delete it with \`rm -r ${show}\` and make it again.`;
  if (cpp) return buildGap(s, k, pkg, null);
  const setup = fs.isFile(`${dir}/setup.py`) ? fs.read(`${dir}/setup.py`).replace(/#.*$/gm, '') : '';
  const mine = fs.files(`${dir}/${pkg}`).filter((p) => p.endsWith('.py') && base(p) !== '__init__.py');
  for (const exe of exes) {
    const m = new RegExp(`['"]\\s*${exe}\\s*=\\s*([\\w.]+)\\s*:\\s*(\\w+)\\s*['"]`).exec(setup);
    const lost =
      !mine.some((p) => base(p) === `${exe}.py`) &&
      fs.files(`${ws}`).find((p) => base(p) === `${exe}.py` && !/\/(install|build|log|test)\//.test(p));
    if (lost)
      return `\`${T(lost, s)}\` lies in the wrong folder. Programs belong into the inner one: \`${show}/${pkg}/\`.`;
    if (!m) {
      return mine.some((p) => base(p) === `${exe}.py`)
        ? `\`setup.py\` does not know \`${exe}\` yet. Add the line \`'${exe} = ${pkg}.${exe}:main',\` to the list \`console_scripts\`.`
        : `The program \`${exe}\` is not written yet. Make the file \`${show}/${pkg}/${exe}.py\`.`;
    }
    if (/['"][ \t]*\n\s*['"][\w-]+\s*=/.test(setup.slice(setup.indexOf('console_scripts'))))
      return 'In `console_scripts` a comma is missing at the end of a line. Python then joins two lines into one.';
    const file = `${dir}/${m[1].replaceAll('.', '/')}.py`;
    if (!fs.isFile(file))
      return `\`setup.py\` says that \`${exe}\` is in \`${m[1].replaceAll('.', '/')}.py\`, but there is no such file.${mine.length ? ` There is: ${mine.map((p) => `\`${base(p)}\``).join(', ')}.` : ''}`;
    if (!new RegExp(`^def ${m[2]}\\(`, 'm').test(fs.read(file)))
      return `\`${base(file)}\` has no function \`${m[2]}()\`, but \`setup.py\` wants to start it.`;
    const b = buildGap(s, k, pkg, exe, file);
    if (b) return b;
  }
  return null;
}
function buildGap(s, { dir, ws }, pkg, exe, file) {
  const { fs } = s;
  const log = [...s.log].sort((a, b) => a.t - b.t);
  const last = log.filter((e) => /^\s*colcon build/.test(e.line)).at(-1);
  if (last && last.code > 0) {
    const d = decode(last.out.slice(-3000));
    return `The last \`colcon build\` stopped with an error. Read it from the top.${d ? ` ${d.why}` : ''}`;
  }
  if (exe ? !fs.isFile(`${ws}/install/${pkg}/lib/${pkg}/${exe}`) : !fs.isDir(`${ws}/install/${pkg}`))
    return fs.isDir(`${ws}/src/install`)
      ? `You have built inside \`src\`. Delete the three folders there with \`cd ${T(ws, s)}/src && rm -r build install log\`. Then go up with \`cd ${T(ws, s)}\` and build again.`
      : `The package is not built, or not since your last change. Go to \`${T(ws, s)}\` and run \`colcon build\`.`;
  if (!file) return null;
  const copy = `${ws}/install/${pkg}/${PY}/${file.slice(dir.length + 1)}`;
  return fs.isFile(copy) && fs.read(copy) !== fs.read(file)
    ? `You have changed \`${base(file)}\` since the last build. Build again, and start the program again.`
    : null;
}
// Is the program running, and does the node have the right name?
function alive(s, pkg, exe, name = exe) {
  const p = running(s, pkg, exe);
  const k = packageOf(s, pkg);
  if (!p) {
    const r = [...s.log]
      .filter((e) => new RegExp(`ros2 run ${pkg} ${exe}\\b`).test(e.line))
      .sort((a, b) => a.t - b.t)
      .at(-1);
    if (!r)
      return `\`${exe}\` does not run yet. In a terminal: \`source ${T(k?.ws || WS, s)}/install/setup.bash\`, then \`ros2 run ${pkg} ${exe}\`.`;
    if (r.code > 0 && r.code !== 130) {
      const d = decode(r.out.slice(-3000));
      const l =
        r.out
          .replace(/\x1b\[[0-9;]*m/g, '')
          .trim()
          .split('\n')
          .filter((x) => !/^\[ros2run\]/.test(x))
          .at(-1) || '';
      return `\`${exe}\` has stopped with an error: \`${l.slice(0, 140).replaceAll('`', "'")}\`.${d ? ` ${d.why}` : ''}`;
    }
    return r.code === 0
      ? `\`${exe}\` ended at once. Does \`main()\` call \`rclpy.spin(...)\`? Without it, a node has nothing to wait for.`
      : `\`${exe}\` is not running any more. Start it again with \`ros2 run ${pkg} ${exe}\`.`;
  }
  // Files carry the time of the day, programs the time since the start.
  const began = p.started + s.sys.sched.wallMs - s.now;
  const site = `${k.ws}/install/${pkg}/${PY}/${pkg}`;
  if (s.fs.isDir(site) && s.fs.files(site).some((f) => s.fs.node(f).t > began + 50))
    return `\`${exe}\` still runs as it was before the last build. Stop it with Ctrl+C and start it again.`;
  const n = nodeOf(s, pkg, exe);
  return !n
    ? `\`${exe}\` runs, but it has made no node. A node is made by \`super().__init__('${name}')\`, or by \`rclpy.create_node('${name}')\`.`
    : n.fq !== `/${name}`
      ? `Your node is called \`${n.fq}\`. The task asks for \`/${name}\`. The name stands in \`super().__init__(...)\`.`
      : null;
}
// Which topics a node really uses, for a name that is spelled wrong.
const wrongTopic = (s, fq, topic, kind) => {
  const n = s.node(fq);
  if (!n) return null;
  const l = [...n[kind]].filter((e) => !/^\/(rosout|parameter_events)$/.test(e.topic));
  if (l.some((e) => e.topic === topic)) return null;
  const word =
    kind === 'pubs'
      ? ['sends to', 'publisher', 'create_publisher']
      : ['listens to', 'subscription', 'create_subscription'];
  return l.length
    ? `\`${fq}\` ${word[0]} \`${l[0].topic}\`. The task asks for \`${topic}\`.`
    : `\`${fq}\` has no ${word[1]} yet: \`self.${word[2]}(...)\` belongs into \`__init__\`.`;
};
const sim = (s) =>
  s.win
    ? null
    : 'Turtlesim is not running. Start it in a terminal of its own: `ros2 run turtlesim turtlesim_node`.';
const first = (...l) => {
  for (const f of l) {
    const x = typeof f === 'function' ? f() : f;
    if (x) return x;
  }
  return null;
};

// Straight sides and turns, as the turtle has driven them.
function sides(s) {
  const L = (s.mem.sides = []);
  let on = null;
  let was = null;
  s.g.tap('/turtle1/pose', (m) => {
    if (was && Math.hypot(m.x - was.x, m.y - was.y) > 0.5) {
      L.length = 0;
      on = null;
    }
    const go = Math.abs(m.linear_velocity) > 0.05 && Math.abs(m.angular_velocity) < 0.03;
    if (go && !on) on = { x: m.x, y: m.y, th: m.theta };
    if (!go && on) {
      const d = Math.hypot(m.x - on.x, m.y - on.y);
      if (d > 0.05) L.push({ d, th: on.th, from: on, to: { x: m.x, y: m.y } });
      on = null;
    }
    was = m;
    s.mem.still =
      Math.abs(m.linear_velocity) + Math.abs(m.angular_velocity) < 0.01 ? (s.mem.still ?? s.now) : null;
  });
}
const isSquare = (L) => {
  const q = L.slice(-4);
  if (q.length < 4 || q.some((x) => Math.abs(x.d - 2) > 0.3)) return false;
  const turns = q.slice(1).map((x, i) => Math.atan2(Math.sin(x.th - q[i].th), Math.cos(x.th - q[i].th)));
  return (
    turns.every((t) => Math.abs(Math.abs(t) - Math.PI / 2) < 0.16 && Math.sign(t) === Math.sign(turns[0])) &&
    Math.hypot(q[3].to.x - q[0].from.x, q[3].to.y - q[0].from.y) < 0.55
  );
};
// Does a cylinder lie so that it rolls around this axis?
const rolls = (link, axis) =>
  (link?.visuals || []).some((v) => {
    if (v.shape.type !== 'cylinder') return false;
    const z = qrot(v.origin.q, { x: 0, y: 0, z: 1 });
    return Math.abs(z.x * axis[0] + z.y * axis[1] + z.z * axis[2]) > 0.97;
  });
const model = (s) => s.node('/robot_state_publisher')?.model || null;
const wheel = (s, side) => model(s)?.joints.find((j) => j.child === `${side}_wheel`);
const asked = (s, re) => s.progs({ all: true }).find((r) => re.test(r.line));

const LOGIC = {
  commands: {
    terms: 2,
    tabs: ['robot', 'graph', 'plot', 'log'],
    views: ['robot'],
    setup: bare,
    steps: [
      {
        checks: [
          {
            ok: (s) => {
              const t = s.turtle('lab');
              return !!t && near(t.x, 2, 0.1) && near(t.y, 2, 0.1);
            },
          },
          {
            ok: (s) =>
              ['r', 'g', 'b'].map((c) => s.param('/turtlesim', `background_${c}`)).join() === '0,0,255',
          },
          {
            ok: (s) => {
              const b = [...s.sys.bags.values()].findLast((x) => /^0_lab_bag/.test(x.file));
              const l = (b?.msgs || []).filter((m) => m.topic === '/turtle1/pose');
              return (
                s.fs.files(s.fs.home).some((p) => /\/lab_bag\/metadata\.yaml$/.test(p)) &&
                l.length >= 50 &&
                Math.hypot(l.at(-1).msg.x - l[0].msg.x, l.at(-1).msg.y - l[0].msg.y) +
                  Math.max(...l.map((m) => Math.abs(m.msg.linear_velocity))) >
                  0.3
              );
            },
          },
          { ok: (s) => s.ran(/ros2 bag info .*lab_bag/) && s.saw(/Topic information/) },
        ],
        look: (s) =>
          first(
            sim(s),
            () =>
              s.turtle('lab')
                ? null
                : 'There is no turtle called `lab` yet. Call the service `/spawn`. If it was refused, read the answer in the terminal.',
            () =>
              ['r', 'g', 'b'].map((c) => s.param('/turtlesim', `background_${c}`)).join() === '0,0,255'
                ? null
                : `The background is ${['r', 'g', 'b'].map((c) => s.param('/turtlesim', `background_${c}`)).join(', ')}. It should be 0, 0, 255.`,
            () =>
              s.fs.files(s.fs.home).some((p) => /\/lab_bag\//.test(p))
                ? null
                : 'There is no bag called `lab_bag` in your home folder. The name comes after `-o`.',
            'The bag is there. If its goal is still open, the turtle did not move while you recorded, or the recorder still runs. If you have not looked inside yet: `ros2 bag info lab_bag`.',
          ),
      },
    ],
  },

  talker: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'graph'],
    setup: bare,
    steps: [
      {
        begin(s) {
          s.mem.said = [];
          s.g.tap('/chatter', (m, p) => {
            if (p.node.fq === '/talker' && p.node.lang === 'py') {
              s.mem.said.push([s.now, m.data]);
              if (s.mem.said.length > 8) s.mem.said.shift();
            }
          });
          s.g.tap('/rosout', (m) => {
            if (m.name === 'listener') s.mem.heard = m.msg;
          });
        },
        checks: [
          { ok: (s) => built(s, 'lab1', 'talker') && built(s, 'lab1', 'listener') },
          {
            ok: (s) => {
              const l = s.mem.said.slice(-5);
              return (
                l.length === 5 &&
                l.every(
                  ([, x], i) =>
                    /^Hello \d+$/.test(x) && (!i || Number(x.slice(6)) === Number(l[i - 1][1].slice(6)) + 1),
                ) &&
                near((l[4][0] - l[0][0]) / 4, 500, 60)
              );
            },
          },
          {
            ok: (s) =>
              !!py(s, '/listener') && s.flows('/chatter', '/listener') && /Hello \d+/.test(s.mem.heard || ''),
          },
        ],
        look: (s) =>
          first(
            gap(s, 'lab1', ['talker', 'listener']),
            () => alive(s, 'lab1', 'talker'),
            () => wrongTopic(s, '/talker', '/chatter', 'pubs'),
            () => {
              const l = s.mem.said;
              const x = l.at(-1)?.[1];
              return !l.length
                ? '`/talker` has a publisher, but nothing comes out. Is there a timer, and does it call `publish()`?'
                : !/^Hello \d+$/.test(x)
                  ? `The talker says \`${x}\`. The task asks for \`Hello 0\`, \`Hello 1\` and so on.`
                  : l.length > 2 && l.at(-1)[1] === l.at(-2)[1]
                    ? 'The number in the text does not change. Count up after every message.'
                    : l.length > 2 && !near(l.at(-1)[0] - l.at(-2)[0], 500, 60)
                      ? `A message comes every ${((l.at(-1)[0] - l.at(-2)[0]) / 1000).toFixed(2)} seconds. Twice a second means \`create_timer(0.5, ...)\`.`
                      : null;
            },
            () => alive(s, 'lab1', 'listener'),
            () => wrongTopic(s, '/listener', '/chatter', 'subs'),
            () =>
              s.mem.heard
                ? null
                : 'The listener is connected. Now it should log each text with `self.get_logger().info(...)`.',
          ),
      },
    ],
  },

  adder: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'log'],
    setup: empty,
    steps: [
      {
        checks: [
          {
            ok: (s) =>
              [...(s.g.services.get('/add_two_ints')?.servers || [])].some(
                (e) => e.node === py(s, '/add_server') && e.type === 'example_interfaces/srv/AddTwoInts',
              ),
          },
          {
            ok: (s) =>
              !!py(s, '/add_server') &&
              /sum=42\b/.test(
                s.probe(
                  `add${py(s, '/add_server')?.proc.pid}`,
                  'ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 41, b: 1}"',
                ) || '',
              ),
          },
          {
            ok: (s) =>
              s.progs({ all: true }).some((r) => {
                const m = /ros2 run lab2 add_client (-?\d+) (-?\d+)/.exec(r.line);
                return m && r.out.includes(`${m[1]} + ${m[2]} = ${Number(m[1]) + Number(m[2])}`);
              }),
          },
        ],
        look: (s) =>
          first(
            gap(s, 'lab2', ['add_server']),
            () => alive(s, 'lab2', 'add_server'),
            () =>
              [...(s.g.services.get('/add_two_ints')?.servers || [])].length
                ? null
                : "The node runs, but it does not offer `/add_two_ints`. That is `self.create_service(AddTwoInts, 'add_two_ints', self.on_add)`.",
            gap(s, 'lab2', ['add_client']),
            () => {
              const r = [...s.log].filter((e) => /ros2 run lab2 add_client/.test(e.line)).at(-1);
              if (!r)
                return 'The server is ready. Now ask it from a second terminal: `source ~/ros2_ws/install/setup.bash`, then `ros2 run lab2 add_client 4 5`.';
              if (r.code > 0) return alive(s, 'lab2', 'add_client');
              return 'The client ran, but it did not log a line like `4 + 5 = 9`. Compare your text letter by letter.';
            },
          ),
      },
    ],
  },

  circle: {
    terms: 3,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    setup: empty,
    steps: [
      {
        begin(s) {
          const M = (s.mem.c = { turned: 0, by: new Map(), at: null });
          s.g.tap('/turtle1/pose', (m) => {
            const t = s.now;
            const dt = M.at === null ? 0 : (t - M.at) / 1000;
            M.at = t;
            const n = py(s, '/circle');
            const w = m.angular_velocity;
            const r = Math.abs(w) > 0.02 ? Math.abs(m.linear_velocity / w) : 0;
            M.r = r;
            if (!n || !near(r, 2, 0.1)) {
              M.turned = 0;
              return;
            }
            M.turned += Math.abs(w) * dt;
            M.full = Math.max(M.full || 0, M.turned);
            const v = n.get('speed');
            if (
              typeof v === 'number' &&
              near(Math.abs(m.linear_velocity), Math.abs(v), 0.05 * Math.abs(v) + 0.01)
            )
              M.by.set(v, (M.by.get(v) || 0) + dt);
          });
        },
        checks: [
          {
            ok: (s) => {
              const n = py(s, '/circle');
              return (
                !!n &&
                s.pubs('/turtle1/cmd_vel').some((p) => p.node === n && p.type === TW) &&
                near(s.rate('/turtle1/cmd_vel'), 10, 1.2)
              );
            },
          },
          { ok: (s) => (s.mem.c.full || 0) > 6.2 },
          { ok: (s) => [...s.mem.c.by.values()].filter((t) => t > 1).length >= 2 },
        ],
        look: (s) =>
          first(
            gap(s, 'lab3', ['circle']),
            sim(s),
            () => alive(s, 'lab3', 'circle'),
            () => wrongTopic(s, '/circle', '/turtle1/cmd_vel', 'pubs'),
            () => {
              const hz = s.rate('/turtle1/cmd_vel');
              const { c } = s.mem;
              return !hz
                ? 'The publisher is there, but nothing comes out. Is there a timer, and does it call `publish()`?'
                : !near(hz, 10, 1.2)
                  ? `Commands come ${hz.toFixed(1)} times a second. Ten times means \`create_timer(0.1, ...)\`.`
                  : !c.r
                    ? 'The turtle does not turn. Set `msg.angular.z`.'
                    : !near(c.r, 2, 0.1)
                      ? `The circle has a radius of ${c.r.toFixed(2)}. The radius is \`linear.x\` divided by \`angular.z\`.`
                      : !s.node('/circle').params.has('speed')
                        ? "The node has no parameter `speed` yet. Use `self.declare_parameter('speed', 1.0)`."
                        : (c.full || 0) < 6.2
                          ? 'It looks right. Let it drive one full round.'
                          : 'The circle is right. Now change the speed while it runs, with `ros2 param set /circle speed 2.0`. The value has to be read inside the timer.';
            },
          ),
      },
    ],
  },

  square: {
    terms: 3,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    setup: empty,
    steps: [
      {
        patience: 90,
        begin: sides,
        checks: [
          {
            ok: (s) => {
              const n = py(s, '/square');
              return !!n && s.pubs('/turtle1/cmd_vel').some((p) => p.node === n && p.count > 5);
            },
          },
          {
            ok: (s) => !!s.s.squared || (!!py(s, '/square') && isSquare(s.mem.sides) && (s.s.squared = true)),
          },
          {
            ok: (s) =>
              !!s.s.squared &&
              s.mem.still !== null &&
              s.mem.still !== undefined &&
              s.now - s.mem.still > 1500,
          },
        ],
        look: (s) =>
          first(
            gap(s, 'lab4', ['square']),
            sim(s),
            () => alive(s, 'lab4', 'square'),
            () => wrongTopic(s, '/square', '/turtle1/cmd_vel', 'pubs'),
            () => {
              const L = s.mem.sides;
              if (!L.length)
                return 'I have not seen a finished side yet: a straight line, and then a turn on the spot. If the turtle drives a curve, `linear.x` and `angular.z` are set at the same time.';
              const q = L.slice(-4);
              const bad = q.find((x) => Math.abs(x.d - 2) > 0.3);
              if (bad)
                return `A side was ${bad.d.toFixed(2)} long instead of 2. If the turtle hit the wall, bring it back to the middle with \`ros2 service call /reset std_srvs/srv/Empty\`.`;
              if (q.length > 1) {
                const t =
                  (Math.abs(
                    Math.atan2(Math.sin(q.at(-1).th - q.at(-2).th), Math.cos(q.at(-1).th - q.at(-2).th)),
                  ) *
                    180) /
                  Math.PI;
                if (Math.abs(t - 90) > 9) return `A corner had ${t.toFixed(0)} degrees instead of 90.`;
              }
              return q.length < 4
                ? `${q.length} of 4 sides so far. Let it go on.`
                : 'The square is there. Now the turtle has to stand still.';
            },
          ),
      },
    ],
  },

  interface: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files'],
    setup: empty,
    steps: [
      {
        checks: [
          {
            ok: (s) =>
              s.sys.types.has('lab5_interfaces/srv/Square') &&
              s.fs
                .files(s.fs.home)
                .some((p) => /install\/lab5_interfaces\/share\/lab5_interfaces\/srv\/Square\.srv$/.test(p)) &&
              /float64\s+number[\s\S]*---[\s\S]*float64\s+result/.test(
                s.fs
                  .files(s.fs.home)
                  .filter((p) => /src\/lab5_interfaces\/srv\/Square\.srv$/.test(p))
                  .map((p) => s.fs.read(p).replace(/#.*/g, ''))
                  .join(),
              ),
          },
          {
            ok: (s) =>
              [...(s.g.services.get('/square')?.servers || [])].some(
                (e) => e.node === py(s, '/square_server') && e.type === 'lab5_interfaces/srv/Square',
              ),
          },
          {
            ok: (s) =>
              s
                .progs({ all: true })
                .some(
                  (r) =>
                    /ros2 service call \/square .*number:\s*7/.test(r.line) && /result=49\.0/.test(r.out),
                ),
          },
        ],
        look: (s) =>
          first(
            () => {
              const k = packageOf(s, 'lab5_interfaces');
              if (!k) return gap(s, 'lab5_interfaces', [], { cpp: true });
              if (/ament_python/.test(k.xml))
                return '`lab5_interfaces` is a package for Python. Types can only be built in a package with `--build-type ament_cmake`.';
              const f = s.fs.files(k.dir).find((p) => /\.srv$/i.test(p));
              if (!f) return `The definition is missing. Make the file \`${T(k.dir, s)}/srv/Square.srv\`.`;
              if (!f.endsWith('/srv/Square.srv'))
                return `The file is \`${f.slice(k.dir.length + 1)}\`. It has to be \`srv/Square.srv\`, with a capital S.`;
              if (!/float64\s+number[\s\S]*---[\s\S]*float64\s+result/.test(s.fs.read(f)))
                return '`Square.srv` needs `float64 number`, then a line with `---`, then `float64 result`.';
              const c = s.fs.isFile(`${k.dir}/CMakeLists.txt`) ? s.fs.read(`${k.dir}/CMakeLists.txt`) : '';
              if (!/rosidl_generate_interfaces/.test(c))
                return '`CMakeLists.txt` does not build the type yet. It needs `find_package(rosidl_default_generators REQUIRED)` and `rosidl_generate_interfaces(...)`.';
              if (!/rosidl_interface_packages/.test(k.xml))
                return '`package.xml` needs the line `<member_of_group>rosidl_interface_packages</member_of_group>`.';
              return buildGap(s, k, 'lab5_interfaces', null);
            },
            () => gap(s, 'lab5', ['square_server']),
            () => alive(s, 'lab5', 'square_server'),
            () =>
              [...(s.g.services.get('/square')?.servers || [])].length
                ? null
                : 'The node runs, but it does not offer `/square`.',
            'The server is ready. Ask it for the square of 7 with `ros2 service call`. The terminal has to know the new type: `source ~/ros2_ws/install/setup.bash`.',
          ),
      },
    ],
  },

  launch: {
    terms: 2,
    keep: true,
    py: true,
    views: ['files', 'robot'],
    setup: empty,
    steps: [
      {
        checks: [
          {
            ok: (s) =>
              ['/left/turtlesim', '/right/turtlesim'].every((n) => s.node(n)?.proc?.fromLaunch) &&
              s
                .nodes(/./)
                .some((n) => n.proc?.exe === 'mimic' || (n.proc?.fromLaunch && /mimic/.test(n.name))),
          },
          {
            ok: (s) =>
              s.subs('/left/turtle1/pose').some((e) => /mimic/.test(e.node.name) && e.matched.size) &&
              s.pubs('/right/turtle1/cmd_vel').some((e) => /mimic/.test(e.node.name) && e.matched.size),
          },
          {
            ok: (s) => {
              const w = [...s.sys.turtles];
              const [a, b] = ['/left', '/right'].map((ns) =>
                w.find((x) => x.node.fq === `${ns}/turtlesim`)?.turtles.get('turtle1'),
              );
              return (
                !!a &&
                !!b &&
                Math.hypot(a.x - 5.544, a.y - 5.544) > 0.8 &&
                Math.hypot(a.x - b.x, a.y - b.y) < 0.6
              );
            },
          },
        ],
        look: (s) =>
          first(
            () => {
              const k = packageOf(s, 'lab6');
              if (!k) return gap(s, 'lab6', []);
              const f = s.fs.files(k.dir).find((p) => base(p) === 'twins.launch.py');
              if (!f) return `The launch file is missing. Make \`${T(k.dir, s)}/launch/twins.launch.py\`.`;
              if (!/def generate_launch_description\(/.test(s.fs.read(f)))
                return 'The launch file needs a function that is called exactly `generate_launch_description`.';
              if (
                !/launch/.test(
                  (s.fs.read(`${k.dir}/setup.py`).match(/data_files[\s\S]*?\n {4}\]/) || [''])[0],
                )
              )
                return "`setup.py` does not install the launch file yet. Add `('share/' + package_name + '/launch', glob('launch/*.launch.py')),` to `data_files`, and `from glob import glob` at the top.";
              if (!s.fs.files(`${k.ws}/install/lab6`).some((p) => base(p) === 'twins.launch.py'))
                return buildGap(s, k, 'lab6', null) || 'The launch file is not installed yet. Build again.';
              return s.fs.read(
                s.fs.files(`${k.ws}/install/lab6`).find((p) => base(p) === 'twins.launch.py'),
              ) === s.fs.read(f)
                ? null
                : 'You have changed the launch file since the last build. Build again.';
            },
            () => {
              const r = [...s.log].filter((e) => /ros2 launch lab6/.test(e.line)).at(-1);
              if (!r)
                return 'Now start it: `source install/setup.bash`, then `ros2 launch lab6 twins.launch.py`.';
              if (r.code !== null) {
                const d = decode(r.out.slice(-3000));
                return `The launch has ended.${d ? ` ${d.why}` : ' Read its last lines, then start it again.'}`;
              }
              return null;
            },
            () =>
              s.node('/left/turtlesim') && s.node('/right/turtlesim')
                ? null
                : `The turtlesims are called ${
                    s
                      .nodes(/turtlesim/)
                      .map((n) => `\`${n.fq}\``)
                      .join(' and ') || 'nothing yet'
                  }. They should be \`/left/turtlesim\` and \`/right/turtlesim\`.`,
            () => {
              const n = s.nodes(/mimic/)[0];
              if (!n) return 'The program `mimic` is not started by your launch file yet.';
              const a = [...n.subs].find((e) => /pose/.test(e.topic))?.topic;
              const b = [...n.pubs].find((e) => /cmd_vel/.test(e.topic))?.topic;
              return a !== '/left/turtle1/pose'
                ? `\`mimic\` reads \`${a}\`. It should be \`/left/turtle1/pose\`.`
                : b !== '/right/turtle1/cmd_vel'
                  ? `\`mimic\` sends to \`${b}\`. It should be \`/right/turtle1/cmd_vel\`.`
                  : null;
            },
            'Everything is connected. Now drive the left turtle: send a `Twist` to `/left/turtle1/cmd_vel`, or use `turtle_teleop_key` in the namespace `left`.',
          ),
      },
    ],
  },

  base: {
    terms: 2,
    keep: true,
    tabs: ['files', 'robot', 'frames', 'log'],
    views: ['files', 'robot'],
    stage: { layers: { tf: true }, camera: { dist: 1.3, pitch: 0.42, yaw: 0.8 } },
    setup: bare,
    steps: [
      {
        acts: {
          turn(s) {
            for (const n of s.g.nodes) for (const [k, j] of n.joints || []) if (/wheel/.test(k)) j.pos = 1.2;
          },
        },
        checks: [
          {
            ok: (s) => {
              const m = model(s);
              return (
                !!m &&
                ['base_link', 'left_wheel', 'right_wheel'].every((l) => m.links.has(l)) &&
                m.links
                  .get('base_link')
                  .visuals.some(
                    (v) =>
                      v.shape.type === 'box' &&
                      [0.4, 0.3, 0.1].every((x, i) => near(v.shape.size[i], x, 0.001)),
                  )
              );
            },
          },
          {
            ok: (s) => {
              const [l, r] = ['left', 'right'].map((x) => wheel(s, x));
              return (
                [l, r].every(
                  (j) =>
                    j?.type === 'continuous' &&
                    j.parent === 'base_link' &&
                    Math.abs(j.axis[1]) / (Math.hypot(...j.axis) || 1) > 0.99,
                ) &&
                l.origin.t.y > 0.1 &&
                r.origin.t.y < -0.1
              );
            },
          },
          {
            ok: (s) =>
              ['left', 'right'].every((x) => {
                const j = wheel(s, x);
                return j && rolls(model(s).links.get(`${x}_wheel`), j.axis);
              }),
          },
          {
            ok: (s) =>
              ['left', 'right'].every((x) => {
                const j = wheel(s, x);
                const f = j && s.look('base_link', `${x}_wheel`);
                if (!f) return false;
                const k = `q${x}`;
                const q = s.s.tf.try('base_link', `${x}_wheel`)?.tf.q;
                if (!q) return false;
                s.mem[k] ??= q;
                return (
                  Math.abs(q.x * s.mem[k].x + q.y * s.mem[k].y + q.z * s.mem[k].z + q.w * s.mem[k].w) <
                    0.99 || Math.abs(q.w) < 0.99
                );
              }),
          },
        ],
        look: (s) => {
          const f = s.file('~/base.urdf');
          const m = model(s);
          return first(
            () =>
              f === null
                ? 'There is no file `~/base.urdf` yet. `nano base.urdf` makes it and opens the editor.'
                : null,
            () =>
              m
                ? null
                : 'Nobody shows the model yet: `ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/base.urdf)"`. If it stops with an error, `check_urdf base.urdf` says where the mistake is.',
            () => {
              for (const l of ['base_link', 'left_wheel', 'right_wheel'])
                if (!m.links.has(l))
                  return `The model that is shown has no link \`${l}\`. If it is in your file, start \`robot_state_publisher\` again: it reads the file only once.`;
              return null;
            },
            () => {
              for (const x of ['left', 'right']) {
                const j = wheel(s, x);
                if (!j) return `\`${x}_wheel\` is not connected with a joint.`;
                if (j.type !== 'continuous')
                  return `The joint of \`${x}_wheel\` has the type \`${j.type}\`. A wheel turns without an end: \`continuous\`.`;
                if (Math.abs(j.axis[1]) < 0.99)
                  return `The joint of \`${x}_wheel\` turns around ${j.axis.join(' ')}. The axis that points to the side is \`0 1 0\`.`;
                if ((x === 'left') !== j.origin.t.y > 0)
                  return `\`${x}_wheel\` is on the wrong side. Left is where y is positive.`;
                if (!rolls(m.links.get(`${x}_wheel`), j.axis))
                  return `\`${x}_wheel\` does not lie like a wheel. A cylinder stands upright. Turn the picture with \`rpy="1.5708 0 0"\`.`;
              }
              return null;
            },
            'The model is right. Now turn both wheels: start `joint_state_publisher_gui` and move the sliders.',
          );
        },
      },
    ],
  },

  fibonacci: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'log'],
    setup: empty,
    steps: [
      {
        checks: [
          {
            ok: (s) =>
              [...(s.g.actions.get('/fibonacci')?.servers || [])].some(
                (e) =>
                  e.node === py(s, '/fibonacci_server') && e.type === 'example_interfaces/action/Fibonacci',
              ),
          },
          {
            ok: (s) =>
              s
                .progs({ all: true })
                .some(
                  (r) =>
                    /ros2 action send_goal .*\/fibonacci .*(--feedback|-f)\b/.test(r.line) &&
                    (r.out.match(/Feedback:/g) || []).length >= 2,
                ),
          },
          {
            ok: (s) =>
              s
                .progs({ all: true })
                .some(
                  (r) =>
                    /ros2 action send_goal .*\/fibonacci .*order:\s*6\b/.test(r.line) &&
                    /Result:\s+sequence:\s+- 0\s+- 1\s+- 1\s+- 2\s+- 3\s+- 5\s+- 8\s+(?!- )/.test(r.out) &&
                    /SUCCEEDED/.test(r.out),
                ),
          },
        ],
        look: (s) =>
          first(
            gap(s, 'lab7', ['fibonacci_server']),
            () => alive(s, 'lab7', 'fibonacci_server'),
            () => {
              const l = [...s.g.actions.values()].flatMap((a) =>
                [...a.servers]
                  .filter((e) => e.node === py(s, '/fibonacci_server'))
                  .map((e) => [a.name, e.type]),
              );
              return !l.length
                ? "The node runs, but it offers no action. That is `ActionServer(self, Fibonacci, 'fibonacci', self.work)`."
                : l[0][0] !== '/fibonacci'
                  ? `The action is called \`${l[0][0]}\`. The task asks for \`/fibonacci\`.`
                  : null;
            },
            () => {
              const r = asked(s, /ros2 action send_goal .*\/fibonacci/);
              if (!r)
                return 'The server is ready. Send it a goal: `ros2 action send_goal /fibonacci example_interfaces/action/Fibonacci "{order: 6}" --feedback`.';
              if (!/Feedback:/.test(r.out))
                return 'No feedback has arrived. Did you send the goal with `--feedback`, and does the server call `goal.publish_feedback(...)`?';
              if (/ABORTED/.test(r.out))
                return 'The goal ended with ABORTED. The server has to call `goal.succeed()` before it returns the result.';
              return 'The result for the order 6 has seven numbers: 0, 1, 1, 2, 3, 5, 8. Count how often your loop runs.';
            },
          ),
      },
    ],
  },
};

export const parseExam = (text) => {
  const all = parseLessons(text);
  for (const id of TASK_IDS) if (!all[id]) throw new Error(`exam.md has no task '${id}'`);
  return all;
};
export const asTask = (all, id) => {
  if (!TASKS[id]) throw new Error(`There is no exam task '${id}'`);
  const [title, goal, minutes] = TASKS[id];
  return { ...combine(all[id], LOGIC[id]), title, goal, minutes, boss: true };
};
let got = null;
export const examTexts = () =>
  (got ??= fetch(asset('js/content/exam.md'))
    .then((r) => {
      if (!r.ok) throw new Error(`exam.md: ${r.status}`);
      return r.text();
    })
    .then(parseExam)
    .catch((e) => {
      got = null;
      throw e;
    }));
export const examTask = async (id) => asTask(await examTexts(), id);

// ---- the code by heart ----
// The code in pieces: { text } or { gap }. Round 1 or 2.
export function gapped(text, code, round) {
  const holes = [...code.one, ...(round > 1 ? code.two : [])]
    .map((g) => {
      const [a, b, c] = g.split('|');
      const i = text.indexOf(a + b + c);
      if (i < 0 || text.indexOf(a + b + c, i + 1) >= 0)
        throw new Error(`the gap '${g}' is ${i < 0 ? 'not' : 'more than once'} in the code`);
      return [i + a.length, b];
    })
    .sort((x, y) => x[0] - y[0]);
  const out = [];
  let at = 0;
  for (const [i, g] of holes) {
    if (i < at) throw new Error(`the gap '${g}' overlaps another one`);
    out.push({ text: text.slice(at, i) }, { gap: g });
    at = i + g.length;
  }
  out.push({ text: text.slice(at) });
  return out;
}
export const codeText = (all, id) => {
  const c = CODES[id];
  const f = all[c.task].steps[0].seq.find((x) => x.put && x.put.endsWith(`/${c.file || `${id}.py`}`));
  if (!f) throw new Error(`exam.md has no file for '${id}'`);
  return f.text;
};
// Quotes, spaces and a closing bracket more or less do not decide.
export const sameCode = (a, b) => {
  const n = (s) =>
    s
      .trim()
      .replace(/"/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/\s*([(),=[\]])\s*/g, '$1');
  return n(a) === n(b);
};
