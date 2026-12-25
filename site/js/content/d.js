import { pyPackage, rc } from './ws.js';
import { near } from './kit.js';
import { parseUrdf } from '../sim/urdf.js';
import { boxDist } from '../sim/world.js';
import { quatYaw, tf2d, tfApply, tfMul } from '../engine/util.js';

const sim = async (s) => {
  await s.background('ros2 run turtlesim turtlesim_node');
};
const P = (f) => `~/ros2_ws/src/kit_py/kit_py/${f}`;
const FRAME = `import rclpy
from geometry_msgs.msg import TransformStamped
from rclpy.node import Node
from tf2_ros import TransformBroadcaster
from tf_transformations import quaternion_from_euler
from turtlesim_msgs.msg import Pose


class FramePub(Node):
    def __init__(self):
        super().__init__('frame_pub')
        self.br = TransformBroadcaster(self)
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)

    def on_pose(self, msg):
        t = TransformStamped()
        # Fill in t, then send it


def main():
    rclpy.init()
    rclpy.spin(FramePub())


if __name__ == '__main__':
    main()
`;
const FOLLOW = `import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.time import Time
from tf2_ros import Buffer, TransformException, TransformListener


class Follower(Node):
    def __init__(self):
        super().__init__('follower')
        self.declare_parameter('target', 'turtle1')
        self.buffer = Buffer()
        self.listener = TransformListener(self.buffer, self)
        self.pub = self.create_publisher(Twist, '/turtle2/cmd_vel', 10)
        self.create_timer(0.1, self.step)

    def step(self):
        target = self.get_parameter('target').value
        try:
            t = None  # 1. Look up target, as seen from turtle2
        except TransformException as e:
            self.get_logger().warning(str(e), throttle_duration_sec=1.0)
            return
        cmd = Twist()
        # 2. Steer and drive towards it
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Follower())


if __name__ == '__main__':
    main()
`;
const MINI = `<?xml version="1.0"?>
<robot name="mini">
  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>

  <link name="base_link">
    <visual>
      <geometry><cylinder radius="0.15" length="0.04"/></geometry>
      <material name="dark"/>
    </visual>
  </link>

  <link name="body">
    <visual>
      <geometry><box size="0.2 0.16 0.12"/></geometry>
      <material name="yellow"/>
    </visual>
  </link>
  <joint name="body_joint" type="fixed">
    <parent link="base_link"/>
    <child link="body"/>
    <origin xyz="0 0 0.08"/>
  </joint>
</robot>
`;
const model = (s) => {
  const n = s.node('/robot_state_publisher');
  return n?.model || null;
};
// Mean distance between the scan, placed through tf, and the real walls.
export function scanError(s) {
  const r = s.robot;
  const m = s.s.scan;
  if (!r || !m) return Infinity;
  const f = s.s.tf.try('base_footprint', m.header.frame_id);
  if (!f) return Infinity;
  const at = tfMul(tf2d(r.x, r.y, r.yaw), f.tf);
  let sum = 0;
  let n = 0;
  m.ranges.forEach((d, i) => {
    if (!Number.isFinite(d) || i % 4) return;
    const a = m.angle_min + i * m.angle_increment;
    const p = tfApply(at, { x: Math.cos(a) * d, y: Math.sin(a) * d, z: 0 });
    sum += Math.min(0.5, ...r.world.boxes.map((b) => boxDist(b, p.x, p.y)));
    n++;
  });
  return n ? sum / n : Infinity;
}
const watchScan = (s) => {
  s.g.tap('/scan', (m) => {
    s.s.scan = m;
  });
};

export default {
  d1: {
    terms: 2,
    views: ['robot'],
    tabs: ['robot', 'frames', 'graph', 'log'],
    stage: { layers: { tf: true, scan: true }, camera: { pitch: 0.95, dist: 3.4 } },
    async setup(s) {
      const { Robot } = await import('../sim/robot.js');
      new Robot(s.sys, { world: 'room' });
      await s.background('ros2 run kit_bringup base_driver');
      await s.background('ros2 run kit_bringup lidar_driver --ros-args -p frame_id:=laser');
      await s.background(
        'ros2 run tf2_ros static_transform_publisher --z 0.05 --frame-id base_footprint --child-frame-id base_link',
      );
    },
    steps: [
      {},
      { check: (s) => s.saw(/Invalid frame ID "laser"/) },
      {
        check: (s) => {
          const t = s.static('laser');
          return (
            t &&
            t.parent === 'base_link' &&
            near(t.x, 0.05, 0.011) &&
            near(t.z, 0.13, 0.011) &&
            near(t.yaw, 0, 0.05)
          );
        },
      },
      {
        views: ['robot', 'frames'],
        acts: {
          pick(s) {
            s.s.picked = 'laser';
          },
        },
        check: (s) =>
          s.s.picked === 'laser' || (s.saw(/Translation: \[0\.050, 0\.000, 0\.130\]/) && s.elapsed > 6000),
      },
      { check: (s) => near(Math.abs(s.static('laser')?.yaw ?? 0), 1.57, 0.12) },
      {
        check: (s) => {
          const t = s.static('laser');
          return t && near(t.x, 0.05, 0.011) && near(t.yaw, 0, 0.05) && t.parent === 'base_link';
        },
      },
    ],
  },
  d2: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'frames'],
    open: P('frame_pub.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'frame_pub.py': FRAME },
        entries: [['frame_pub', 'frame_pub']],
        deps: ['rclpy', 'geometry_msgs', 'tf2_ros', 'turtlesim'],
      });
      rc(s);
      await sim(s);
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('frame_pub.py')) || '';
          return (
            /sendTransform\(\s*t\s*\)/.test(f) &&
            /child_frame_id\s*=/.test(f) &&
            /rotation\.w\s*=|t\.transform\.rotation\s*=/.test(f)
          );
        },
      },
      {
        check: (s) => {
          const t = s.turtle();
          const f = s.look('world', 'turtle1');
          return (
            !!s.python('/frame_pub') &&
            t &&
            f &&
            s.pubs('/tf').some((p) => p.node.lang === 'py' && p.count > 5) &&
            near(f.x, t.x, 0.2) &&
            near(f.y, t.y, 0.2)
          );
        },
      },
      {
        check: (s) => {
          const t = s.turtle();
          const f = s.look('world', 'turtle1');
          return (
            s.ran(/tf2_echo \/?world \/?turtle1/) &&
            t &&
            f &&
            Math.hypot(t.x - 5.544, t.y - 5.544) > 0.6 &&
            near(f.yaw, t.theta, 0.3)
          );
        },
      },
      {
        check: (s) => {
          const c = s.static('carrot');
          return c && c.parent === 'turtle1' && near(c.x, 1, 0.01) && !!s.look('world', 'carrot');
        },
      },
    ],
  },
  d3: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: P('follower.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'follower.py': FOLLOW },
        entries: [['follower', 'follower']],
        deps: ['rclpy', 'geometry_msgs', 'tf2_ros'],
      });
      rc(s);
      await sim(s);
      await s.background(
        'ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 2.0, y: 2.0, theta: 0.0, name: \'turtle2\'}"',
      );
      for (const t of ['turtle1', 'turtle2'])
        await s.background(
          `ros2 run turtle_tf2_py turtle_tf2_broadcaster --ros-args -p turtlename:=${t} -r __node:=frame_of_${t}`,
        );
      await s.background(
        'ros2 run tf2_ros static_transform_publisher --x -2.0 --frame-id turtle1 --child-frame-id carrot1',
      );
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('follower.py')) || '';
          return (
            /lookup_transform\(\s*['"]turtle2['"]\s*,/.test(f) &&
            /cmd\.linear\.x\s*=/.test(f) &&
            /cmd\.angular\.z\s*=/.test(f)
          );
        },
      },
      {
        check: (s) => {
          const a = s.turtle('turtle1');
          const b = s.turtle('turtle2');
          return (
            !!s.python('/follower') &&
            a &&
            b &&
            Math.hypot(a.x - 5.544, a.y - 5.544) > 0.5 &&
            Math.hypot(a.x - b.x, a.y - b.y) < 0.9
          );
        },
      },
      { check: (s) => s.saw(/extrapolation into the future/) },
      {
        check: (s) => {
          const n = s.python('/follower');
          return (
            !!n && n.born > s.s.since && s.pubs('/turtle2/cmd_vel').some((p) => p.node === n && p.count > 4)
          );
        },
      },
      {
        check: (s) => {
          const b = s.turtle('turtle2');
          const c = s.look('world', 'carrot1');
          return (
            s.param('/follower', 'target') === 'carrot1' && b && c && Math.hypot(b.x - c.x, b.y - c.y) < 0.4
          );
        },
      },
    ],
  },
  d4: {
    terms: 2,
    keep: true,
    views: ['files', 'robot'],
    open: '~/mini.urdf',
    stage: { layers: { tf: true }, camera: { dist: 1.15, pitch: 0.42, yaw: 0.8 } },
    setup(s) {
      s.write('~/mini.urdf', MINI);
    },
    steps: [
      {},
      { check: (s) => model(s)?.name === 'mini' },
      {
        check: (s) => {
          const m = model(s);
          return !!m && m.joints.some((j) => j.child === 'mast' && j.parent === 'body') && !!s.static('mast');
        },
      },
      {
        check: (s) => {
          const m = model(s);
          const j = m?.joints.find((k) => k.child === 'head');
          return !!j && j.type === 'revolute' && j.parent === 'mast';
        },
      },
      {
        views: ['robot'],
        acts: {
          slide(s) {
            for (const n of s.g.nodes) if (n.joints?.has('head_joint')) n.joints.get('head_joint').pos = 0.8;
          },
        },
        check: (s) => {
          const f = s.look('mast', 'head');
          return !!f && Math.abs(f.yaw) > 0.5;
        },
      },
    ],
  },
  d5: {
    terms: 3,
    boss: true,
    views: ['robot', 'frames'],
    stage: { layers: { tf: false, scan: true, map: true }, camera: { overview: true, pitch: 1.25 } },
    async setup(s) {
      const { Robot } = await import('../sim/robot.js');
      const r = new Robot(s.sys, { world: 'room' });
      r.mountYaw = true;
      await s.background('ros2 run kit_bringup base_driver');
      await s.background('ros2 run kit_bringup lidar_driver --ros-args -p mount_yaw:=1.5708');
      await s.background(
        'ros2 topic pub -r 10 -p 0 -n night_drive /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 0.35}}"',
      );
      watchScan(s);
    },
    async ready(s) {
      s.sys.ttys[0].submit(
        'ros2 run tf2_ros static_transform_publisher --z 0.18 --yaw 0.0 --frame-id base_footprint --child-frame-id base_scan',
      );
      await s.sys.sched.run(300);
      s.sys.ttys[1].submit('ros2 launch slam_toolbox online_async_launch.py use_sim_time:=false');
      await s.sys.sched.run(2500);
    },
    steps: [
      {
        checks: [
          {
            ok: (s) => {
              const t = s.static('base_scan');
              const ok = t && near(Math.atan2(Math.sin(t.yaw - 1.5708), Math.cos(t.yaw - 1.5708)), 0, 0.09);
              if (ok) s.s.fixedAt ??= s.now;
              return ok;
            },
          },
          { ok: (s) => !!s.s.fixedAt && scanError(s) < 0.06 },
          {
            ok: (s) => {
              const n = s.node('/slam_toolbox');
              return !!s.s.fixedAt && !!n && n.born > s.s.fixedAt && s.pubs('/map').some((p) => p.count > 0);
            },
          },
        ],
      },
    ],
  },
};
export { parseUrdf, quatYaw };
