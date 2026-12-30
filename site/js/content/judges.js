// The referees of the challenges. Each one sets a scene, watches a run and
// gives a score. The scene changes a little with every run.
import { separation } from './geometry-checks.js';
import { clamp, normAngle, yawQuat } from '../engine/util.js';
import { RADIUS, Robot } from '../sim/robot.js';
import { lean } from '../sim/physics.js';
import { rasterMap } from '../sim/mapping.js';
import { DEPOT } from '../sim/world.js';
import { shelf } from '../sim/bench.js';
import { NAV2_PARAMS } from '../sim/nav2.js';
import { CANTABLE } from './m.js';

const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const TOP = { camera: { overview: true, pitch: 1.15 } };

// ---- Driving ----
const DOOR = [4.05, 2.45];
const GATES = [
  [3.1, 2],
  DOOR,
  [4.75, 1.75],
  [5.4, 0.9],
  [8.5, 0.9],
  [8.5, 2.8],
  [5.2, 2.8],
  DOOR,
  [0.6, 3.4],
  [0, 0],
];
const race = {
  every: 20,
  limit: 150,
  stage: TOP,
  wait: 'The clock starts with your first drive command.',
  quiet: 'No drive command came for a minute.',
  async scene(c, k, T) {
    await T.world('depot');
    c.robot.drift = 0.0035;
    k.gates = GATES.map(([x, y], i) =>
      [1, 2, 3, 7, 9].includes(i) ? [x, y] : [x + (k.rand() - 0.5) * 0.3, y + (k.rand() - 0.5) * 0.3],
    );
    k.at = 0;
    k.hits = 0;
    k.draw = () => {
      c.sys.marks = k.gates
        .map(([x, y], i) => ({
          x,
          y,
          r: 0.25,
          color: i < k.at ? '#7b8088' : i === k.at ? '#ff3b2f' : '#ffc21a',
        }))
        .filter(
          (m, i) =>
            i >= k.at || !k.gates.some((g, j) => j >= k.at && Math.hypot(g[0] - m.x, g[1] - m.y) < 0.05),
        );
    };
    k.draw();
    T.node('race_control')
      .pub('/gates', 'geometry_msgs/msg/PoseArray', 'latched')
      .publish({
        header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'odom' },
        poses: k.gates.map(([x, y]) => ({
          position: { x, y, z: 0 },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
        })),
      });
  },
  go: (c) => c.robot.cv !== 0 || c.robot.cw !== 0,
  tick(c, k) {
    const r = c.robot;
    const g = k.gates[k.at];
    if (r.touching) {
      if (c.now - (k.touch ?? -1e9) > 1000) k.hits++;
      k.touch = c.now;
    }
    if (separation(r, g[0], g[1]) < 0.25) {
      k.at++;
      k.draw();
    }
    return k.at === k.gates.length
      ? {
          score: k.t + 5 * k.hits,
          lines: [
            ['Driving time', `${k.t.toFixed(1)} s`],
            ['Bumps', k.hits ? `${k.hits}, 5 s each` : 'none'],
          ],
        }
      : null;
  },
  live: (c, k) =>
    `${k.t.toFixed(1)} s, gate ${Math.min(k.at + 1, k.gates.length)} of ${k.gates.length}${k.hits ? `, ${k.hits} ${k.hits === 1 ? 'bump' : 'bumps'}` : ''}`,
};

const WALL = 3;
const stop = {
  every: 20,
  limit: 12,
  stage: TOP,
  wait: 'The clock starts with your first drive command.',
  quiet: 'No drive command came for a minute.',
  late: 'Kit has to stand still within 12 seconds.',
  async scene(c, k, T) {
    k.x = -2.4 + (k.rand() - 0.5) * 0.6;
    await T.world('room', k.x, -1);
    c.sys.marks = [{ x: WALL - RADIUS, y: -1, r: 0.12, color: '#ffc21a' }];
  },
  go: (c) => c.robot.cv !== 0 || c.robot.cw !== 0,
  tick(c, k) {
    const r = c.robot;
    const gap = (WALL - RADIUS - r.x) * 1000;
    if (r.bumps)
      return {
        fail: `Kit touched the wall ${k.fast > 0.02 ? `with ${k.fast.toFixed(2)} m/s` : 'gently, but it counts'}.`,
      };
    k.fast = r.v;
    if (r.dist > 1 && Math.abs(r.v) < 0.002 && Math.abs(r.cv) < 0.002) {
      k.still = (k.still || 0) + 1;
      if (k.still > 35)
        return {
          score: Math.max(0, gap),
          lines: [
            ['Time', `${k.t.toFixed(1)} s`],
            ['Start', `${(WALL - RADIUS - k.x).toFixed(2)} m away`],
          ],
        };
    } else k.still = 0;
    return null;
  },
  live: (c, k) => `${k.t.toFixed(1)} s, ${((WALL - RADIUS - c.robot.x) * 1000).toFixed(0)} mm to the wall`,
};

// ---- Data and estimation ----
const estimate = {
  every: 100,
  limit: 60,
  stage: TOP,
  wait: 'Waiting for messages on /estimate.',
  quiet: 'Nobody published on /estimate for a minute.',
  async scene(c, k, T) {
    const old = c.sys.robot;
    if (old) old.remove();
    const { rand } = k;
    const r = new Robot(c.sys, { world: 'room', x: 0, y: 0, yaw: rand() * 6.28 - 3.14 });
    r.world.boxes = r.world.boxes.filter((b) => b[5] === 'wall');
    c.sys.emit('world');
    const n = T.node('field_robot');
    k.a = [rand() * 6, rand() * 6, rand() * 6];
    k.moving = false;
    k.first = { x: r.x, y: r.y, yaw: r.yaw };
    const wheels = n.pub('/wheels', 'geometry_msgs/msg/TwistStamped', 10);
    const imu = n.pub('/imu', 'sensor_msgs/msg/Imu', 'sensor');
    const beacon = n.pub('/beacon', 'geometry_msgs/msg/PointStamped', 10);
    n.pub('/start_pose', 'geometry_msgs/msg/PoseStamped', 'latched').publish({
      header: { stamp: c.sys.sched.stamp(), frame_id: 'map' },
      pose: { position: { x: r.x, y: r.y, z: 0 }, orientation: yawQuat(r.yaw) },
    });
    const bias = (rand() < 0.5 ? -1 : 1) * (0.03 + rand() * 0.03);
    const scale = 1.04 + rand() * 0.06;
    const slips = [12 + rand() * 6, 28 + rand() * 6, 45 + rand() * 6];
    k.v = 0;
    k.w = 0;
    const head = (f) => ({ stamp: c.sys.sched.stamp(), frame_id: f });
    n.timer(20, () => {
      if (!k.moving) return;
      const t = (c.now - k.go) / 1000;
      const [a, b, d] = k.a;
      const far = Math.hypot(r.x, r.y);
      const home = normAngle(Math.atan2(-r.y, -r.x) - r.yaw);
      k.v += clamp(0.42 + 0.14 * Math.sin(0.5 * t + a) - k.v, -0.02, 0.02);
      const w = 0.8 * Math.sin(0.31 * t + b) + 0.5 * Math.sin(0.83 * t + d);
      k.w += clamp((far > 1.7 ? clamp(2 * home, -1.4, 1.4) : w) - k.w, -0.1, 0.1);
      r.yaw = normAngle(r.yaw + k.w * 0.02);
      r.x += Math.cos(r.yaw) * k.v * 0.02;
      r.y += Math.sin(r.yaw) * k.v * 0.02;
      r.v = k.v;
      r.w = k.w;
      r.wheels[0] += (k.v - k.w * 0.13) * 0.4;
      r.wheels[1] += (k.v + k.w * 0.13) * 0.4;
    });
    n.timer(40, () => {
      const t = k.moving ? (c.now - k.go) / 1000 : 0;
      const slip = slips.some((s) => t > s && t < s + 2.5) ? 1.8 : 1;
      wheels.publish({
        header: head('base_link'),
        twist: {
          linear: { x: k.v * scale * slip + rand.gauss() * 0.01, y: 0, z: 0 },
          angular: { x: 0, y: 0, z: 0 },
        },
      });
    });
    n.timer(20, () =>
      imu.publish({
        header: head('base_link'),
        orientation: { x: 0, y: 0, z: 0, w: 1 },
        orientation_covariance: [-1, 0, 0, 0, 0, 0, 0, 0, 0],
        angular_velocity: {
          x: rand.gauss() * 0.01,
          y: rand.gauss() * 0.01,
          z: k.w + bias + rand.gauss() * 0.02,
        },
        linear_acceleration: { x: rand.gauss() * 0.1, y: rand.gauss() * 0.1, z: 9.81 },
      }),
    );
    n.timer(1000, () => {
      const bad = rand() < 0.08;
      const s = bad ? 1.4 : 0.12;
      beacon.publish({
        header: head('map'),
        point: { x: r.x + rand.gauss() * s, y: r.y + rand.gauss() * s, z: 0 },
      });
    });
    k.e = [];
    k.off = c.g.tap('/estimate', (m) => {
      k.at = c.now;
      k.p = m.pose?.position;
      if (!k.p) return;
      c.sys.marks = [{ x: k.p.x, y: k.p.y, r: 0.2, color: '#ff3b2f' }];
    });
  },
  go: (c, k) => !!k.p && c.pubs('/estimate').length > 0,
  begin(c, k) {
    k.moving = true;
  },
  tick(c, k) {
    if (k.t < 5) return null;
    const e = k.p && c.now - k.at < 1000 ? Math.hypot(k.p.x - c.robot.x, k.p.y - c.robot.y) : 3;
    k.e.push(Number.isFinite(e) ? e : 3);
    return null;
  },
  end: (c, k) =>
    k.t < 59.9
      ? null
      : {
          score: Math.sqrt(mean(k.e.map((x) => x * x))) * 100,
          lines: [
            ['Largest error', `${(Math.max(...k.e) * 100).toFixed(0)} cm`],
            ['Typical error', `${([...k.e].sort((a, b) => a - b)[k.e.length >> 1] * 100).toFixed(1)} cm`],
          ],
        },
  live: (c, k) =>
    `${k.t.toFixed(0)} of 60 s, now ${k.e.length ? `${(k.e.at(-1) * 100).toFixed(0)} cm off` : 'warming up'}`,
  close(c, k) {
    k.off?.();
    k.moving = false;
  },
};

const LOOP = GATES;
const radio = {
  every: 100,
  limit: 30,
  stage: TOP,
  wait: 'Waiting for scans on /scan_far.',
  quiet: 'No scan arrived on /scan_far for a minute.',
  views: ['files', 'plot'],
  async scene(c, k, T) {
    const r = await T.world('depot');
    k.at = Math.floor(k.rand() * 7);
    [r.x, r.y] = LOOP[k.at];
    k.at = (k.at + 1) % LOOP.length;
    Object.assign(k, { bytes: 0, sent: 0, good: 0, wrong: 0, worst: 0 });
    const count = (m, p) => {
      if (k.go !== null) {
        k.bytes += c.sys.types.size(p?.type || 'std_msgs/msg/UInt8MultiArray', m);
      }
    };
    const offs = [
      c.g.tap('/scan', (m) => {
        k.scan = m;
        k.fresh = true;
        if (k.go !== null) k.sent++;
      }),
      c.g.tap('/radio', count),
      c.g.tap('/scan_far', (m) => {
        if (!k.scan) return;
        k.heard = true;
        if (k.go === null || !k.fresh) return;
        k.fresh = false;
        const a = k.scan.ranges;
        const b = m.ranges || [];
        let worst = a.length === b.length ? 0 : 9;
        for (let i = 0; i < a.length && worst < 9; i++) {
          const x = Number.isFinite(a[i]);
          const y = Number.isFinite(b[i]);
          if (x !== y) worst = 9;
          else if (x) worst = Math.max(worst, Math.abs(a[i] - b[i]));
        }
        k.worst = Math.max(k.worst, worst);
        if (worst <= 0.0201) k.good++;
        else {
          k.wrong++;
          k.why ??=
            worst >= 9
              ? 'a ray without an echo became a number, or the other way round'
              : `one ray was ${(worst * 100).toFixed(1)} cm off`;
        }
      }),
    ];
    k.off = () => offs.forEach((f) => f());
  },
  go: (c, k) => {
    const p = c.pubs('/scan_far')[0];
    return !!k.heard && !!p;
  },
  all: true,
  tick(c, k) {
    const r = c.robot;
    const g = LOOP[k.at];
    const d = normAngle(Math.atan2(g[1] - r.y, g[0] - r.x) - r.yaw);
    if (separation(r, g[0], g[1]) < 0.2) k.at = (k.at + 1) % LOOP.length;
    r.drive(Math.abs(d) < 0.5 ? 0.45 : 0.05, clamp(2.5 * d, -1.8, 1.8));
    const far = c.pubs('/scan_far');
    if (
      far.some((p) =>
        [...(p.node.proc?.nodes || [p.node])].some((n) => [...n.subs].some((s) => s.topic === '/scan')),
      )
    )
      return { fail: 'The program that publishes /scan_far also listens to /scan. It may only hear /radio.' };
    return null;
  },
  end(c, k) {
    if (k.t < 29.9) return null;
    const lost = k.sent - k.good - k.wrong;
    if (k.wrong > k.sent * 0.02)
      return { fail: `${k.wrong} of ${k.sent} scans were wrong: ${k.why}. The limit is 2 cm for every ray.` };
    if (lost > k.sent * 0.05) return { fail: `Only ${k.good} of ${k.sent} scans arrived in time.` };
    return {
      score: k.bytes / k.sent,
      lines: [
        ['Scans', `${k.good} of ${k.sent} arrived`],
        ['Largest error', `${(k.worst * 100).toFixed(1)} cm`],
        ['On the radio', `${(k.bytes / k.t / 1000).toFixed(2)} kB/s`],
      ],
    };
  },
  live: (c, k) =>
    `${k.t.toFixed(0)} of 30 s, ${k.sent ? (k.bytes / k.sent).toFixed(0) : 0} bytes per scan${k.wrong ? `, ${k.wrong} wrong` : ''}`,
  close(c, k) {
    k.off?.();
  },
};

// ---- Operations ----
const chaos = {
  every: 100,
  limit: 60,
  stay: true,
  stage: TOP,
  views: ['files', 'graph'],
  wait: 'Waiting for the first message on /nearest.',
  quiet: 'No message came on /nearest for a minute.',
  extra: 1,
  async scene(c, k) {
    k.killed = [];
    k.alive = 0;
    k.n = 0;
    k.off = c.g.tap('/nearest', () => {
      k.last = c.now;
    });
  },
  go: (c, k) => k.last !== undefined,
  begin(c, k) {
    let t = 2 + k.rand() * 3;
    k.plan = [];
    while (t < 58) {
      k.plan.push(t);
      t += 3 + k.rand() * 4;
    }
  },
  tick(c, k) {
    while (k.plan.length && k.t >= k.plan[0]) {
      k.plan.shift();
      const v = [...c.sys.procs.values()].filter((p) => p.fromLaunch && p.alive);
      if (v.length) {
        const p = k.rand.pick(v);
        k.killed.push(p.fromLaunch);
        p.signal('SIGKILL');
      }
    }
    k.n++;
    if (c.now - k.last <= 500) k.alive++;
    return null;
  },
  end: (c, k) =>
    k.t < 59.9
      ? null
      : {
          score: (100 * k.alive) / k.n,
          lines: [
            ['Programs killed', String(k.killed.length)],
            ['Silent for', `${((k.n - k.alive) / 10).toFixed(1)} s`],
          ],
        },
  live: (c, k) =>
    `${k.t.toFixed(0)} of 60 s, alive ${k.n ? ((100 * k.alive) / k.n).toFixed(0) : 100}%${k.killed.length ? `, last victim ${k.killed.at(-1)}` : ''}`,
  close(c, k) {
    k.off?.();
  },
};

// ---- Many robots ----
const tooFast = (t, v, w) =>
  Math.abs(t.lin) > v + 0.01 || Math.abs(t.liny) > 0.01
    ? `${t.name} drives ${Math.hypot(t.lin, t.liny).toFixed(1)} units per second. The limit is ${v}.`
    : Math.abs(t.ang) > w + 0.01
      ? `${t.name} turns with ${Math.abs(t.ang).toFixed(1)} rad/s. The limit is ${w}.`
      : null;
const gone = (c, t) => {
  t.remove();
  c.win.turtles.delete(t.name);
  c.sys.emit('world');
};
async function pond(c, T) {
  await T.quiet('ros2 run turtlesim turtlesim_node');
  await T.until(() => c.win && c.turtle());
  return c.win;
}
const PREY = 15;
const hunt = {
  every: 40,
  limit: 90,
  wait: 'The clock starts when turtle1 moves.',
  quiet: 'turtle1 did not move for a minute.',
  async scene(c, k, T) {
    const w = await pond(c, T);
    c.turtle().pen.on = false;
    for (let i = 1; i <= PREY; i++) {
      let x;
      let y;
      do {
        x = 1 + k.rand() * 9;
        y = 1 + k.rand() * 9;
      } while (Math.hypot(x - 5.5, y - 5.5) < 1.5);
      w.spawn(x, y, k.rand() * 6.28, `prey${i}`);
      const t = c.turtle(`prey${i}`);
      t.pen.on = false;
      t.turn = 0;
    }
    k.got = 0;
    k.walk = () => {
      for (const t of w.turtles.values())
        if (/^prey/.test(t.name)) {
          t.lastCmd = c.now;
          t.lin = 0.5;
          t.turn = clamp(t.turn + (k.rand() - 0.5) * 0.5, -1.2, 1.2);
          const edge = t.x < 0.8 || t.x > 10.2 || t.y < 0.8 || t.y > 10.2;
          t.ang = edge ? clamp(3 * normAngle(Math.atan2(5.5 - t.y, 5.5 - t.x) - t.theta), -2.5, 2.5) : t.turn;
        }
    };
  },
  go: (c) => {
    const t = c.turtle();
    return !!t && (t.lin !== 0 || t.ang !== 0);
  },
  tick(c, k) {
    const me = c.turtle();
    if (!me) return { fail: 'turtle1 is gone.' };
    const f = tooFast(me, 2, 3);
    if (f) return { fail: f };
    k.walk();
    for (const t of [...c.win.turtles.values()])
      if (t !== me && Math.hypot(t.x - me.x, t.y - me.y) < 0.5) {
        gone(c, t);
        k.got++;
      }
    return k.got >= PREY
      ? {
          score: k.t,
          lines: [
            ['Caught', `${PREY} turtles`],
            ['On average', `${(k.t / PREY).toFixed(2)} s each`],
          ],
        }
      : null;
  },
  live: (c, k) => `${k.t.toFixed(1)} s, ${k.got} of ${PREY} caught`,
};
export const OFFSETS = { f1: [-1, 0.9], f2: [-1, -0.9], f3: [-2, 1.8], f4: [-2, -1.8] };
const formation = {
  every: 40,
  limit: 45,
  wait: 'The leader waits for your first command.',
  quiet: 'No follower got a command for a minute.',
  async scene(c, k, T) {
    const w = await pond(c, T);
    gone(c, c.turtle());
    w.spawn(5.5, 5.5, 0, 'leader');
    for (const [n, [x, y]] of Object.entries(OFFSETS)) w.spawn(5.5 + x, 5.5 + y, 0, n);
    for (const t of w.turtles.values()) {
      t.pen.w = 2;
      t.pen.on = t.name === 'leader';
    }
    k.e = [];
    k.f = k.rand() * 6;
    k.s = k.rand() < 0.5 ? -1 : 1;
  },
  go: (c, k) => Object.keys(OFFSETS).some((n) => c.turtle(n)?.lastCmd > k.t0),
  tick(c, k) {
    const l = c.turtle('leader');
    const fs = Object.keys(OFFSETS).map((n) => c.turtle(n));
    if (!l || fs.some((t) => !t)) return { fail: 'A turtle is gone.' };
    for (const t of fs) {
      const f = tooFast(t, 3, 4);
      if (f) return { fail: f };
    }
    l.lastCmd = c.now;
    l.lin = clamp(k.t, 0, 1);
    const far = Math.hypot(l.x - 5.5, l.y - 5.5);
    const home = normAngle(Math.atan2(5.5 - l.y, 5.5 - l.x) - l.theta);
    const w = far > 1.9 ? clamp(1.2 * home, -0.7, 0.7) : 0.6 * k.s * Math.sin(0.35 * k.t + k.f);
    l.ang += clamp(w - l.ang, -0.05, 0.05);
    const cs = Math.cos(l.theta);
    const sn = Math.sin(l.theta);
    c.win.spots = fs.map((t) => {
      const [x, y] = OFFSETS[t.name];
      return { x: l.x + cs * x - sn * y, y: l.y + sn * x + cs * y, r: 0.42, color: '#ffc21a' };
    });
    if (k.t > 5) k.e.push(mean(fs.map((t, i) => Math.hypot(c.win.spots[i].x - t.x, c.win.spots[i].y - t.y))));
    return null;
  },
  end: (c, k) =>
    k.t < 44.9
      ? null
      : { score: mean(k.e) * 100, lines: [['Worst moment', `${(Math.max(...k.e) * 100).toFixed(0)} cm`]] },
  live: (c, k) =>
    `${k.t.toFixed(0)} of 45 s, ${k.e.length ? `${(k.e.at(-1) * 100).toFixed(0)} cm off now` : 'taking off'}`,
};

// ---- Physics ----
const robotFor = (kind) => async (c, k, T) => {
  await T.quiet(`ros2 launch kit_physics ${kind}.launch.py`);
  await T.until(() => c.sys.physics && c.pubs('/imu').length, 60000);
};
const FOLLOW = { layers: {}, camera: { yaw: -0.75, pitch: 0.32, dist: 1.5 } };
const balance = {
  every: 50,
  limit: 60,
  stage: FOLLOW,
  wait: 'A hand holds the robot until your first command.',
  quiet: 'No command came for a minute.',
  scene: robotFor('balance'),
  go: (c) => c.sys.physics && !c.sys.physics.held,
  begin(c, k) {
    k.n = 0;
    k.ok = 0;
    k.side = k.rand() < 0.5 ? -1 : 1;
  },
  tick(c, k) {
    const p = c.sys.physics;
    const a = Math.abs(lean(p.pose.q));
    const down = a > 1;
    const away = Math.hypot(p.pose.x, p.pose.y) > 2.5;
    if (down || away) {
      const lines = [
        [
          `${down ? 'Fell' : 'Rolled away'} after`,
          k.n ? `a push of ${k.n * 5} N` : `${k.t.toFixed(1)} s, before the first push`,
        ],
        ['Stood for', `${k.t.toFixed(1)} s`],
      ];
      return k.ok
        ? { score: k.ok, lines }
        : {
            fail: `The robot ${down ? 'fell over' : 'rolled more than 2.5 metres away'} ${k.n ? 'after the first push' : 'before the first push'}.`,
          };
    }
    if (k.t >= 3 * (k.n + 1)) {
      k.ok = k.n * 5;
      k.n++;
      k.side = -k.side;
      p.push('body', [k.side * 5 * k.n, 0, 0], 0.1);
    }
    return null;
  },
  end: (c, k) => ({ score: k.ok, lines: [['Stood for', `${k.t.toFixed(1)} s`]] }),
  live: (c, k) =>
    k.n ? `Push ${k.n}: ${k.n * 5} newtons` : 'Standing. The first push comes after 3 seconds',
};
const walk = {
  every: 50,
  limit: 10,
  stage: FOLLOW,
  wait: 'The clock starts with your first command.',
  quiet: 'No command came for a minute.',
  scene: robotFor('walker'),
  go: (c, k) => {
    if (!k.off)
      k.off = c.g.tap('/position_controller/commands', () => {
        k.moved = true;
      });
    return !!k.moved;
  },
  begin(c, k) {
    k.x = c.sys.physics.pose.x;
    k.y = c.sys.physics.pose.y;
  },
  tick(c, k) {
    const { q } = c.sys.physics.pose;
    return 1 - 2 * (q.x * q.x + q.y * q.y) < 0.4
      ? { fail: `The robot fell over after ${k.t.toFixed(1)} s. It has to stand at the end.` }
      : null;
  },
  end: (c, k) =>
    k.t < 9.9
      ? null
      : {
          score: Math.max(0, c.sys.physics.pose.x - k.x),
          lines: [
            ['Drift to the side', `${Math.abs(c.sys.physics.pose.y - k.y).toFixed(2)} m`],
            ['Average speed', `${((c.sys.physics.pose.x - k.x) / k.t).toFixed(2)} m/s`],
          ],
        },
  live: (c, k) => `${k.t.toFixed(1)} of 10 s, ${(c.sys.physics.pose.x - k.x).toFixed(2)} m`,
  close(c, k) {
    k.off?.();
  },
};

// ---- Autonomy ----
const STOPS = { bench: [1.3, 4.3], shelf_a: [6.8, 0.9], shelf_b: [6.8, 2.8], shelf_c: [6.8, 4.9] };
const bumped = (c, k) => {
  if (c.robot.touching) {
    if (c.now - (k.touch ?? -1e9) > 1000) k.hits = (k.hits || 0) + 1;
    k.touch = c.now;
  }
};
const courier = {
  every: 50,
  limit: 300,
  all: false,
  stage: { ...TOP, layers: { path: true, map: true } },
  wait: 'The clock starts when Kit moves.',
  quiet: 'Kit did not move for a minute.',
  setup(c) {
    c.write('~/courier/nav2_params.yaml', NAV2_PARAMS, { sys: false });
  },
  async scene(c, k, T) {
    await T.world('depot');
    c.robot.drift = 0.006;
    k.left = new Set(Object.keys(STOPS));
    k.draw = () => {
      c.sys.marks = k.left.size
        ? [...k.left].map((n) => ({ x: STOPS[n][0], y: STOPS[n][1], r: 0.3, color: '#ffc21a' }))
        : [{ x: 0, y: 0, r: 0.3, color: '#ff3b2f' }];
    };
    k.draw();
  },
  go: (c) => Math.abs(c.robot.v) > 0.02 || Math.abs(c.robot.w) > 0.05,
  tick(c, k) {
    const r = c.robot;
    bumped(c, k);
    if (Math.abs(r.v) > 0.02) {
      k.since = null;
      return null;
    }
    k.since ??= c.now;
    const wait = c.now - k.since;
    for (const n of k.left)
      if (Math.hypot(STOPS[n][0] - r.x, STOPS[n][1] - r.y) < 0.3 && wait >= 1000) {
        k.left.delete(n);
        k.draw();
      }
    return !k.left.size && Math.hypot(r.x, r.y) < 0.3 && wait >= 300
      ? {
          score: k.t + 5 * (k.hits || 0),
          lines: [
            ['Driven', `${r.dist.toFixed(1)} m`],
            ['Average speed', `${(r.dist / k.t).toFixed(2)} m/s`],
            ['Bumps', k.hits ? `${k.hits}, 5 s each` : 'none'],
          ],
        }
      : null;
  },
  live: (c, k) =>
    `${k.t.toFixed(0)} s, ${k.left.size ? `still to do: ${[...k.left].join(', ')}` : 'back to the dock'}`,
};
let need = null;
const area = () => {
  if (need) return need;
  const g = rasterMap(DEPOT);
  const [i0, j0] = g.cell(0, 0);
  const seen = new Uint8Array(g.d.length);
  const q = [j0 * g.w + i0];
  seen[q[0]] = 1;
  for (let h = 0; h < q.length; h++) {
    const n = q[h];
    const i = n % g.w;
    for (const m of [i > 0 ? n - 1 : -1, i < g.w - 1 ? n + 1 : -1, n - g.w, n + g.w])
      if (m >= 0 && m < g.d.length && !seen[m] && g.d[m] === 0) {
        seen[m] = 1;
        q.push(m);
      }
  }
  need = q;
  return need;
};
const explore = {
  every: 100,
  limit: 300,
  stage: { ...TOP, layers: { map: true, path: true, scan: true } },
  wait: 'The clock starts when Kit moves.',
  quiet: 'Kit did not move for a minute.',
  async scene(c, k, T) {
    await T.world('depot');
    c.robot.drift = 0.006;
    k.part = 0;
    const cells = area();
    k.off = c.g.tap('/map', (m) => {
      let n = 0;
      for (const i of cells) if (m.data[i] !== -1) n++;
      k.part = n / cells.length;
    });
    await T.quiet('ros2 launch slam_toolbox online_async_launch.py', { wait: 300 });
    await T.quiet('ros2 launch nav2_bringup navigation_launch.py', { wait: 2500 });
  },
  go: (c) => Math.abs(c.robot.v) > 0.02 || Math.abs(c.robot.w) > 0.05,
  tick(c, k) {
    bumped(c, k);
    return k.part >= 0.95
      ? {
          score: k.t + 5 * (k.hits || 0),
          lines: [
            ['Driven', `${c.robot.dist.toFixed(1)} m`],
            ['Bumps', k.hits ? `${k.hits}, 5 s each` : 'none'],
          ],
        }
      : null;
  },
  end: (c, k) => ({
    fail: `The time is over. The map shows ${Math.floor(k.part * 100)}% of the building, but 95% are needed.`,
  }),
  live: (c, k) => `${k.t.toFixed(0)} s, ${Math.floor(k.part * 100)}% of the building is on the map`,
  close(c, k) {
    k.off?.();
  },
};
const pick = {
  every: 20,
  limit: 180,
  stage: { layers: {}, camera: { yaw: -0.5, pitch: 0.62, dist: 2.35 } },
  tabs: ['files', 'robot', 'log'],
  wait: 'The clock starts when the arm moves.',
  quiet: 'The arm did not move for a minute.',
  setup(c) {
    c.write('~/reach/arm_tools.py', CANTABLE.TOOLS, { sys: false });
    c.write('~/reach/shelf.py', CANTABLE.cansPy(shelf()), { sys: false });
    CANTABLE.cansOn(c.sys, shelf());
  },
  async scene(c, k, T) {
    CANTABLE.cansOn(c.sys, shelf());
    await T.quiet('ros2 launch kit_reach_moveit arm.launch.py', { wait: 2300 });
    await T.until(() => c.arm?.reach);
  },
  go: (c) => !!c.arm?.vel.slice(0, 6).some((v) => Math.abs(v) > 0.02),
  tick(c, k) {
    const b = c.sys.bench;
    if (b.bumps) return { fail: `The arm hit something after ${k.t.toFixed(1)} s and stopped.` };
    if (b.knocked.length)
      return { fail: `${b.knocked[0].replace('_', ' ')} was knocked over after ${k.t.toFixed(1)} s.` };
    if (b.drops) return { fail: 'A can was dropped.' };
    k.n = CANTABLE.onRings(b);
    return k.n === 3 && !b.held ? { score: k.t, lines: [['Per can', `${(k.t / 3).toFixed(1)} s`]] } : null;
  },
  live: (c, k) => `${k.t.toFixed(1)} s, ${k.n || 0} of 3 cans on a ring`,
};

export const JUDGES = {
  race,
  stop,
  estimate,
  radio,
  chaos,
  hunt,
  formation,
  courier,
  explore,
  pick,
  balance,
  walk,
};
