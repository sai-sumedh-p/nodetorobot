import { TWIST, near } from './kit.js';
import { normAngle } from '../engine/util.js';

const moved = (t, d) => t && Math.hypot(t.x - 5.544, t.y - 5.544) > d;
// Adds up how far the turtle has turned while driving forward.
const turning = (s) => {
  const t = s.turtle();
  const m = s.mem;
  if (!t) return 0;
  if (m.th !== undefined && t.lin > 0.05) m.turn = (m.turn || 0) + Math.abs(normAngle(t.theta - m.th));
  m.th = t.theta;
  return m.turn || 0;
};

export default {
  a1: {
    terms: 2,
    views: ['robot'],
    steps: [
      { check: (s) => !!s.win },
      { check: (s) => !!s.node('/teleop_turtle') },
      { check: (s) => moved(s.turtle(), 3) },
      { views: ['robot', 'graph'] },
      { check: (s) => !s.node('/teleop_turtle') && !!s.node('/turtlesim') },
    ],
  },
  a2: {
    terms: 1,
    views: ['robot'],
    async setup(s) {
      await s.background('ros2 run turtlesim turtlesim_node');
      await s.background('ros2 run turtlesim draw_square');
    },
    steps: [
      { check: (s) => s.ran(/ros2 node list/) },
      { check: (s) => s.ran(/ros2 node info \/?turtlesim/) },
      {},
      { check: (s) => s.ran(/ros2 topic list.*(-t|--show-types)/) },
      {
        check: (s) =>
          s.saw(/Node name: draw_square[\s\S]*?Endpoint type: PUBLISHER/) ||
          s.saw(/\/draw_square\n[\s\S]*Publishers:[\s\S]*cmd_vel/),
      },
      {},
      { check: (s) => !s.node('/draw_square') && !!s.node('/turtlesim') },
    ],
  },
  a3: {
    terms: 2,
    views: ['robot'],
    async setup(s) {
      await s.background('ros2 run turtlesim turtlesim_node');
      await s.background('ros2 run turtlesim draw_square');
    },
    steps: [
      { check: (s) => s.ran(/ros2 topic echo \/?turtle1\/pose/) && s.saw(/theta:/) },
      { check: (s) => s.ran(/ros2 topic echo .*pose.*(--once|-1)|ros2 topic echo (--once|-1).*pose/) },
      { check: (s) => s.ran(/ros2 interface show turtlesim_msgs\/(msg\/)?Pose/) },
      { check: (s) => s.ran(/ros2 topic echo.*--field[ =]x/) && s.saw(/^\d+\.\d+\n---/m) },
      { check: (s) => s.saw(/average rate: 6[12]/) },
      {},
    ],
  },
  a4: {
    terms: 2,
    views: ['robot'],
    async setup(s) {
      await s.background('ros2 run turtlesim turtlesim_node');
    },
    steps: [
      { check: (s) => s.ran(/ros2 interface show geometry_msgs\/(msg\/)?Twist\b/) },
      { check: (s) => moved(s.turtle(), 0.6) && s.ran(/topic pub/) },
      { check: (s) => s.saw(/has no attribute '\w+:[-\d.]+'/) },
      { check: (s) => turning(s) > 6.1 },
      {
        check: (s) => {
          const t = s.turtle();
          if (t?.ang && !near(Math.abs(t.lin / t.ang), 2, 0.06)) {
            s.mem.turn = 0;
          }
          return turning(s) > 5.8 && t.ang && near(Math.abs(t.lin / t.ang), 2, 0.06);
        },
      },
    ],
  },
  a5: {
    terms: 3,
    views: ['robot'],
    async ready(s) {
      s.sys.ttys[0].submit('ros2 run turtlesim turtlesim_node');
      await s.sys.sched.run(400);
    },
    steps: [
      { check: (s) => s.sys.turtles.size >= 2 && s.ran(/ros2 node list/) && s.saw(/share an exact name/) },
      {
        begin(s) {
          s.mem.x = [...s.sys.turtles].map((w) => w.turtles.get('turtle1')?.x);
        },
        check: (s) => {
          const w = [...s.sys.turtles];
          return (
            w.length >= 2 &&
            w.every((q, i) => Math.abs((q.turtles.get('turtle1')?.x ?? 0) - (s.mem.x[i] ?? 5.54)) > 0.8)
          );
        },
      },
      { check: (s) => !!s.node('/blue/turtlesim') && !!s.node('/turtlesim') },
      { check: (s) => s.ran(/ros2 topic list/) },
      {
        views: ['robot', 'graph'],
        begin(s) {
          s.mem.home = {};
          for (const w of s.sys.turtles) s.mem.home[w.node.fq] = w.turtles.get('turtle1')?.x;
        },
        check: (s) => {
          const w = [...s.sys.turtles];
          const b = w.find((q) => q.node.fq.startsWith('/blue'));
          const o = w.find((q) => q.node.fq === '/turtlesim');
          const T = (q) => q?.turtles.get('turtle1');
          if (o && s.mem.home[o.node.fq] !== undefined && Math.abs(T(o).x - s.mem.home[o.node.fq]) > 0.3) {
            s.mem.home[o.node.fq] = T(o).x;
            s.mem.home[b?.node.fq] = T(b)?.x;
            return false;
          }
          return !!T(b) && Math.hypot(T(b).x - (s.mem.home[b.node.fq] ?? 5.54), 0) > 1.2 && !!o;
        },
      },
      {},
    ],
  },
  a6: {
    terms: 3,
    views: ['robot', 'graph'],
    boss: true,
    async setup(s) {
      await s.background('ros2 run kit_bringup base_driver --ros-args -r cmd_vel:=/base/cmd_vel');
      await s.background(`ros2 topic pub -r 20 -p 0 -n parking_brake /base/cmd_vel ${TWIST} "{}"`);
    },
    async ready(s) {
      s.sys.ttys[0].submit('ros2 run teleop_twist_keyboard teleop_twist_keyboard');
      await s.sys.sched.run(400);
    },
    steps: [
      {
        checks: [
          {
            ok: (s) => {
              const d = s.node('/base_driver');
              return (
                !!d &&
                [...d.subs].some(
                  (e) => /cmd_vel/.test(e.topic) && [...e.matched].some((p) => /teleop/.test(p.node.name)),
                )
              );
            },
          },
          {
            ok: (s) => {
              const d = s.node('/base_driver');
              const e = d && [...d.subs].find((x) => /cmd_vel/.test(x.topic));
              return !!e && !s.node('/parking_brake');
            },
          },
          { ok: (s) => (s.robot?.dist || 0) >= 1 },
        ],
      },
    ],
  },
};
