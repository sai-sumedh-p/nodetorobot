import { pyPackage, rc } from './ws.js';
import { near } from './kit.js';
import { NAV2_PARAMS } from '../sim/nav2.js';

const P = (f) => `~/ros2_ws/src/kit_py/kit_py/${f}`;
const AVOID = `import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Avoid(Node):
    def __init__(self):
        super().__init__('avoid')
        self.pub = self.create_publisher(Twist, '/cmd_vel', 10)
        self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)
        self.turn = 0.0

    def closest(self, msg, center, half):
        """The smallest distance within half radians around center."""
        best = math.inf
        for i, r in enumerate(msg.ranges):
            a = msg.angle_min + i * msg.angle_increment - center
            a = math.atan2(math.sin(a), math.cos(a))
            if abs(a) <= half and msg.range_min < r < best:
                best = r
        return best

    def on_scan(self, msg):
        cmd = Twist()
        # Decide what to do, then publish
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Avoid())


if __name__ == '__main__':
    main()
`;
const world = (s, w = 'depot') =>
  s.background(`ros2 launch kit_sim world.launch.py world:=${w}`, { wait: 1200 });
const simInFirst = async (s) => {
  s.sys.ttys[0].submit('ros2 launch kit_sim world.launch.py');
  await s.sys.sched.run(1200);
};
const at = (s, x, y, d = 0.5) => !!s.robot && Math.hypot(s.robot.x - x, s.robot.y - y) < d;
const navUp = (s) => s.node('/bt_navigator')?.state === 'active' && s.node('/amcl')?.state === 'active';
// Drives Kit past a list of points, as a person at the keyboard would.
const steer = (s, pts) => {
  const r = s.robot;
  let i = 0;
  const h = s.sys.sched.every(50, () => {
    if (i >= pts.length) {
      h.cancel();
      r.drive(0, 0);
      return;
    }
    const [x, y] = pts[i];
    const d = Math.hypot(x - r.x, y - r.y);
    if (d < 0.25) {
      i++;
      return;
    }
    const e = Math.atan2(
      Math.sin(Math.atan2(y - r.y, x - r.x) - r.yaw),
      Math.cos(Math.atan2(y - r.y, x - r.x) - r.yaw),
    );
    r.drive(Math.abs(e) > 0.5 ? 0 : 0.5, 2 * e);
  });
};
const known = (s) => {
  const p = s.pubs('/map')[0];
  const m = p?.kept.at(-1)?.msg;
  if (!m) return 0;
  if (s.s.kn?.[0] === m) return s.s.kn[1];
  let n = 0;
  for (const v of m.data) if (v >= 0) n++;
  const share = n / (m.info.width * m.info.height * 0.93);
  s.s.kn = [m, share];
  return share;
};
const badParams = (o) => {
  let t = NAV2_PARAMS;
  if (o.scan) t = t.replace('scan_topic: scan', 'scan_topic: laser');
  if (o.radius) {
    const i = t.indexOf('global_costmap:\n');
    t = t.slice(0, i) + t.slice(i).replace('robot_radius: 0.18', `robot_radius: ${o.radius}`);
  }
  return t;
};
const fixfile = (s) => {
  const f = '~/nav2.yaml';
  s.write(
    f,
    s
      .file(f)
      .replace(/robot_radius: 0\.5\d*/, 'robot_radius: 0.18')
      .replace('scan_topic: laser', 'scan_topic: scan'),
  );
};
const globalRadius = (s) =>
  Number(
    /global_costmap:[\s\S]*?robot_radius:\s*([\d.]+)/.exec(
      (s.file('~/nav2.yaml') || '').replace(/^local_costmap:[\s\S]*?(?=^\w)/m, ''),
    )?.[1],
  );
const NAVCAM = { layers: { map: true, scan: true, path: true }, camera: { overview: true, pitch: 1.25 } };

export default {
  f1: {
    terms: 3,
    views: ['robot'],
    steps: [
      { check: (s) => !!s.robot && !!s.node('/kit_sim') },
      { check: (s) => s.ran(/ros2 topic list/) },
      {},
      {
        acts: {
          drive(s) {
            steer(s, [
              [1.6, 0.6],
              [1.8, 1.8],
            ]);
          },
        },
        check: (s) => (s.robot?.dist || 0) >= 2,
      },
      {},
      { check: (s) => s.ran(/ros2 param get.*use_sim_time/) },
    ],
  },
  f2: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: P('avoid.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'avoid.py': AVOID },
        entries: [['avoid', 'avoid']],
        deps: ['rclpy', 'geometry_msgs', 'sensor_msgs'],
      });
      rc(s);
      await world(s);
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('avoid.py')) || '';
          return (
            /self\.closest\(msg/.test(f) && /cmd\.linear\.x\s*=/.test(f) && /cmd\.angular\.z\s*=/.test(f)
          );
        },
      },
      {
        check: (s) => {
          const n = s.python('/avoid');
          const r = s.robot;
          if (!n || !r) {
            s.mem.pid = null;
            return false;
          }
          if (s.mem.pid !== n.proc.pid || r.bumps !== s.mem.bumps) {
            s.mem.pid = n.proc.pid;
            s.mem.bumps = r.bumps;
            s.mem.d = r.dist;
          }
          return r.dist - s.mem.d >= 5;
        },
      },
      {},
    ],
  },
  f3: {
    terms: 4,
    views: ['robot'],
    stage: { layers: { map: false, scan: true }, camera: { overview: true, pitch: 1.25 } },
    ready: simInFirst,
    steps: [
      { check: (s) => !!s.node('/slam_toolbox') && s.pubs('/map').some((p) => p.count > 0) },
      {},
      {
        acts: {
          tour(s) {
            steer(s, [
              [1.9, 1.2],
              [3.2, 2.45],
              [4.8, 2.45],
              [4.8, 1.0],
              [6.5, 0.9],
              [8.5, 0.9],
              [8.5, 2.8],
              [8.5, 4.9],
              [6, 5.0],
            ]);
          },
        },
        check: (s) => known(s) >= 0.67 && (s.robot?.x ?? 0) > 4.3,
      },
      { check: (s) => !!s.file('~/depot.yaml') && s.fs.isFile('/home/kit/depot.pgm') },
      { check: (s) => s.ran(/^(cat|less|nano|code|head) .*depot\.yaml/, { any: true }) },
    ],
  },
  f4: {
    terms: 3,
    views: ['robot'],
    stage: NAVCAM,
    ready: simInFirst,
    steps: [
      { check: navUp },
      { check: (s) => !!s.node('/amcl')?.localized },
      {
        check: (s) =>
          !!s.robot && s.robot.x > 4.6 && s.robot.v < 0.03 && s.pubs('/plan').some((p) => p.count > 3),
      },
      { check: (s) => s.saw(/SUCCEEDED/) && at(s, 0, 0) && s.ran(/action send_goal \/?navigate_to_pose/) },
      {},
    ],
  },
  f5: {
    terms: 3,
    views: ['robot', 'log'],
    stage: { ...NAVCAM, camera: { overview: true, pitch: 1.25 } },
    async setup(s) {
      s.write('~/nav2.yaml', badParams({ radius: '0.5' }));
    },
    async ready(s) {
      await simInFirst(s);
      s.sys.ttys[1].submit('ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml');
      await s.sys.sched.run(3200);
      await s.background(
        'ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"',
        { wait: 1500 },
      );
    },
    steps: [
      {
        check: (s) =>
          s.saw(/ABORTED/) || (s.ran(/send_goal/) && s.saw(/failed to create plan/, { all: true })),
      },
      { begin() {} },
      { check: (s) => s.ran(/ros2 param get .*global_costmap.* robot_radius/) },
      {
        check: (s) => {
          const r = s.param('/global_costmap/global_costmap', 'robot_radius');
          return r >= 0.15 && r <= 0.3 && (s.robot?.x ?? 0) > 5.5;
        },
      },
      {
        acts: { fixfile },
        check: (s) => {
          const r = globalRadius(s);
          return r >= 0.15 && r <= 0.3;
        },
      },
      {},
    ],
  },
  f6: {
    terms: 4,
    boss: true,
    views: ['robot', 'log'],
    stage: NAVCAM,
    setup(s) {
      s.write('~/nav2.yaml', badParams({ scan: true, radius: '0.5' }));
    },
    ready: simInFirst,
    steps: [
      {
        patience: 260,
        acts: { fixfile },
        checks: [
          { ok: (s) => !!s.node('/amcl')?.localized },
          ...[
            [6.8, 0.9],
            [6.8, 2.8],
            [6.8, 4.9],
          ].map(([x, y]) => ({ ok: (s) => at(s, x, y) && Math.abs(s.robot.v) < 0.12 })),
          { ok: (s) => (s.s.passed?.size || 0) >= 4 && at(s, 0, 0) && Math.abs(s.robot.v) < 0.1 },
        ],
      },
    ],
  },
};
export { near };
