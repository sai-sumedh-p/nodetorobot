import { TWIST, near } from './kit.js';
import { saveBag } from '../engine/cli2.js';

const sim = async (s) => {
  await s.background('ros2 run turtlesim turtlesim_node');
};
const inFirst = async (s) => {
  s.sys.ttys[0].submit('ros2 run turtlesim turtlesim_node');
  await s.sys.sched.run(400);
};

// The recording of the night Kit hit the shelf, made up message by message.
function crash(s) {
  const { sys } = s;
  const msgs = [];
  const t0 = sys.sched.wallMs - 9 * 3600e3;
  const tw = (x, z) => ({ linear: { x, y: 0, z: 0 }, angular: { x: 0, y: 0, z } });
  let x = 0;
  let v = 0;
  for (let i = 0; i < 124; i++) {
    const t = i * 100;
    const want = t < 4200 ? 0.3 : t < 9000 ? 1.5 : 0;
    if (t < 9000) {
      msgs.push({ topic: '/cmd_vel_raw', t: t0 + t, msg: tw(want, t < 2500 ? 0.1 : 0), size: 52 });
      msgs.push({ topic: '/cmd_vel', t: t0 + t + 1, msg: tw(want, t < 2500 ? 0.1 : 0), size: 52 });
    }
    const hit = x > 5.1;
    v = hit ? 0 : v + Math.max(-0.12, Math.min(0.12, want - v));
    x += v * 0.1;
    for (let k = 0; k < 2; k++) {
      const m = sys.types.create('nav_msgs/msg/Odometry');
      m.header = { stamp: sys.sched.stamp(t0 + t + k * 50), frame_id: 'odom' };
      m.child_frame_id = 'base_footprint';
      m.pose.pose.position.x = x;
      m.twist.twist.linear.x = v;
      msgs.push({ topic: '/odom', t: t0 + t + 2 + k * 50, msg: m, size: 720 });
    }
    if (hit && !crash.said) {
      crash.said = true;
      msgs.push({
        topic: '/rosout',
        t: t0 + t + 5,
        msg: {
          stamp: sys.sched.stamp(t0 + t),
          level: 40,
          name: 'bumper',
          msg: 'Contact at the front',
          file: '',
          function: '',
          line: 0,
        },
        size: 90,
      });
    }
  }
  crash.said = false;
  msgs.sort((a, b) => a.t - b.t);
  const q = { reliability: 'reliable', durability: 'volatile' };
  saveBag(sys, sys.fs, '/home/kit/crash', {
    at: t0,
    msgs,
    topics: new Map([
      ['/cmd_vel_raw', { type: TWIST, qos: q }],
      ['/cmd_vel', { type: TWIST, qos: q }],
      ['/odom', { type: 'nav_msgs/msg/Odometry', qos: q }],
      ['/rosout', { type: 'rcl_interfaces/msg/Log', qos: q }],
    ]),
  });
}

export default {
  b1: {
    terms: 2,
    setup: sim,
    steps: [
      { check: (s) => s.ran(/ros2 service list.*(-t|--show-types)/) },
      { check: (s) => s.ran(/ros2 interface show turtlesim_msgs\/(srv\/)?Spawn/) },
      { check: (s) => !!s.turtle('leo') },
      {
        check: (s) => {
          const p = s.turtle()?.pen;
          return p && p.r > 200 && p.g < 80 && p.b < 80 && p.w >= 5 && p.on;
        },
      },
      {
        check: (s) => {
          const t = s.turtle();
          return (
            t &&
            near(t.x, 9, 0.3) &&
            near(t.y, 9, 0.3) &&
            !s.win.lines.some((l) => l.x1 > 8.7 && l.y1 > 8.7 && Math.hypot(l.x1 - l.x0, l.y1 - l.y0) > 1)
          );
        },
      },
      {},
    ],
  },
  b2: {
    terms: 2,
    ready: inFirst,
    steps: [
      { check: (s) => s.ran(/ros2 param list/) },
      { check: (s) => s.ran(/ros2 param get \/?turtlesim background_r/) },
      { check: (s) => (s.param('/turtlesim', 'background_r') || 0) >= 180 },
      { check: (s) => s.saw(/Wrong parameter type/) },
      { check: (s) => /turtlesim:\s*\n\s+ros__parameters:/.test(s.file('~/sim.yaml') || '') },
      {
        begin(s) {
          s.mem.pid = s.node('/turtlesim')?.proc.pid;
        },
        check: (s) => {
          const n = s.node('/turtlesim');
          return (
            !!n &&
            n.proc.pid !== s.mem.pid &&
            n.proc.argv.includes('--params-file') &&
            n.get('background_r') >= 180
          );
        },
      },
      {},
    ],
  },
  b3: {
    terms: 2,
    setup: sim,
    steps: [
      { check: (s) => s.ran(/ros2 action list.*(-t|--show-types)/) },
      { check: (s) => s.ran(/ros2 interface show turtlesim_msgs\/(action\/)?RotateAbsolute/) },
      { check: (s) => s.saw(/remaining:/) && s.saw(/SUCCEEDED/) },
      { check: (s) => s.saw(/Goal canceled/) },
      {},
      {},
      {},
    ],
  },
  b4: {
    terms: 3,
    setup: sim,
    views: ['robot', 'log'],
    steps: [
      { check: (s) => (s.turtle()?.hits || 0) > 0 },
      { check: (s) => !!s.node('/rosbag2_recorder') },
      {
        check: (s) =>
          [...s.sys.bags.values()].some(
            (b) => b.msgs.filter((m) => m.topic === '/turtle1/cmd_vel').length >= 3,
          ),
      },
      { check: (s) => s.ran(/ros2 bag info/) && s.saw(/Topic information/) },
      {},
      {
        check: (s) =>
          s.ran(/ros2 bag play/) &&
          Math.hypot((s.turtle()?.x ?? 5.54) - 5.544, (s.turtle()?.y ?? 5.54) - 5.544) > 0.5 &&
          s.cmds().some((e) => /reset/.test(e.line)),
      },
    ],
  },
  b5: {
    terms: 3,
    boss: true,
    views: ['robot', 'plot'],
    async setup(s) {
      crash(s);
      s.write('~/limits.yaml', 'speed_limiter:\n  ros__parameters:\n    max_speed: 4.0\n    max_turn: 1.5\n');
      await s.background('ros2 run kit_bringup base_driver');
    },
    async ready(s) {
      s.sys.ttys[0].submit('ros2 run kit_bringup speed_limiter --ros-args --params-file limits.yaml');
      await s.sys.sched.run(400);
    },
    steps: [
      {
        checks: [
          { ok: (s) => s.ran(/ros2 bag (info|play)/) },
          {
            ok: (s) => {
              const v = s.param('/speed_limiter', 'max_speed');
              return v !== undefined && v <= 0.4 && v > 0.1;
            },
          },
          {
            ok: (s) => {
              const p = s.param('/speed_limiter', 'max_speed');
              const r = s.robot;
              if (!r) return false;
              const fast = s
                .pubs('/cmd_vel_raw')
                .some((e) => e.kept.length && e.kept.at(-1).msg.linear.x >= 1);
              if (fast && p <= 0.4 && r.v > 0.2 && r.v <= 0.41) s.mem.ok = (s.mem.ok || 0) + 1;
              return (s.mem.ok || 0) >= 3;
            },
          },
          { ok: (s) => /max_speed:\s*0\.[1-4]\b/.test(s.file('~/limits.yaml') || '') },
        ],
      },
    ],
  },
};
