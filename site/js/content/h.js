import { WS, finishWs, pyPackage, rc } from './ws.js';
import { units } from '../engine/sysutils.js';
import { NAV2_PARAMS } from '../sim/nav2.js';
import { scanError } from './d.js';

const LIMITS =
  'def limit_speed(speed, max_speed):\n    """Keep a speed between -max_speed and +max_speed."""\n    return min(speed, max_speed)\n';
const LIMITER = `import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node

from kit_py.limits import limit_speed


class Limiter(Node):
    def __init__(self):
        super().__init__('limiter')
        self.declare_parameter('max_speed', 0.4)
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(Twist, 'cmd_vel_raw', self.on_cmd, 10)

    def on_cmd(self, msg):
        msg.linear.x = limit_speed(msg.linear.x, self.get_parameter('max_speed').value)
        self.pub.publish(msg)


def main():
    rclpy.init()
    rclpy.spin(Limiter())
`;
const T_LIMITS =
  'from kit_py.limits import limit_speed\n\n\ndef test_slow_speed_is_unchanged():\n    assert limit_speed(0.2, 0.4) == 0.2\n\n\ndef test_fast_speed_is_limited():\n    assert limit_speed(2.0, 0.4) == 0.4\n';
const T_NODE = `import pytest
import rclpy
from geometry_msgs.msg import Twist

from kit_py.limiter import Limiter


@pytest.fixture
def limiter():
    rclpy.init()
    node = Limiter()
    yield node
    node.destroy_node()
    rclpy.shutdown()


def test_fast_command_comes_out_limited(limiter):
    received = []
    limiter.create_subscription(Twist, 'cmd_vel', received.append, 10)
    sender = limiter.create_publisher(Twist, 'cmd_vel_raw', 10)

    command = Twist()
    command.linear.x = 2.0
    sender.publish(command)

    for _ in range(20):
        rclpy.spin_once(limiter, timeout_sec=0.1)
        if received:
            break
    assert received, 'the limiter did not answer'
    assert received[0].linear.x == pytest.approx(0.4)
`;
const START = '#!/bin/bash\n# Starts everything that Kit needs.\n';
const UNIT =
  '[Unit]\nDescription=Everything that Kit needs\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nUser=kit\nRestartSec=2\n\n[Install]\nWantedBy=multi-user.target\n';
const BRINGUP =
  '<launch>\n  <!-- Tells everybody that Kit is awake. -->\n  <node pkg="kit_status" exec="status" output="screen"/>\n</launch>\n';
// Says once per second how Kit is doing.
const statusNode = async (p) => {
  const { rosContext } = await import('../engine/machine.js');
  const n = rosContext(p).node('status');
  const pub = n.pub('/kit_status', 'std_msgs/msg/String', 10);
  const t0 = p.sys.sched.now;
  n.log('info', 'Kit is awake');
  n.timer(1000, () => {
    const s = Math.round((p.sys.sched.now - t0) / 1000);
    pub.publish({ data: `awake for ${s} s, battery ${96 - Math.floor(s / 30)} %` });
    if (s % 2 === 0) n.log('info', `awake for ${s} s`);
  });
  return p.forever();
};
const far = (s) => s.sys.hosts.robot;
const onRobot = (s, f) => {
  const n = far(s).fs.node(f);
  return n ? n.data : null;
};
const unit = (s) => units(s.sys, 'robot').map.get('robot');
const starts = (t) =>
  /^\s*(source|\.)\s+\/opt\/ros\/lyrical\/setup\.bash/m.test(t || '') &&
  /^\s*(exec\s+)?ros2 launch \S*robot\.launch\.xml/m.test(t || '');
const ROBOT = `<launch>
  <!-- Drivers -->
  <node pkg="kit_bringup" exec="base_driver">
    <remap from="cmd_vel" to="cmd_vel_save"/>
  </node>
  <node pkg="kit_bringup" exec="lidar_driver"/>

  <!-- Every command passes the limiter first -->
  <node pkg="kit_bringup" exec="speed_limiter">
    <param from="$(env HOME)/robot/limits.yaml"/>
    <remap from="cmd_vel_raw" to="cmd_vel"/>
    <remap from="cmd_vel" to="cmd_vel_safe"/>
  </node>

  <node pkg="kit_bringup" exec="obstacle_monitor">
    <param name="reliability" value="reliable"/>
  </node>

  <!-- Where things are mounted -->
  <node pkg="tf2_ros" exec="static_transform_publisher" args="--z 0.05 --frame-id base_footprint --child-frame-id base_link"/>
  <node pkg="tf2_ros" exec="static_transform_publisher" args="--z 0.18 --yaw 3.1416 --frame-id base_footprint --child-frame-id base_scan"/>
</launch>
`;
const results = (s) => s.sys.testResults?.kit_py || [];
const failed = (s) => results(s).filter((t) => t.outcome === 'failed' || t.outcome === 'error');
const nav2 = () => {
  const i = NAV2_PARAMS.indexOf('global_costmap:\n');
  return NAV2_PARAMS.slice(0, i) + NAV2_PARAMS.slice(i).replace('robot_radius: 0.18', 'robot_radius: 0.5');
};
const at = (s, x, y, d = 0.5) =>
  !!s.robot && Math.hypot(s.robot.x - x, s.robot.y - y) < d && Math.abs(s.robot.v) < 0.1;

export default {
  h1: {
    terms: 1,
    py: true,
    keep: true,
    views: ['files'],
    open: '~/ros2_ws/src/kit_py/test/test_limits.py',
    setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'limits.py': LIMITS, 'limiter.py': LIMITER },
        entries: [['limiter', 'limiter']],
        deps: ['rclpy', 'geometry_msgs'],
        tests: { 'test_limits.py': T_LIMITS, 'test_node.py': T_NODE },
      });
      rc(s);
    },
    steps: [
      { check: (s) => results(s).length >= 3 && s.ran(/colcon test-result/) },
      {},
      {
        check: (s) =>
          failed(s).length > 0 &&
          /limit_speed\(\s*-/.test(s.file('~/ros2_ws/src/kit_py/test/test_limits.py') || ''),
      },
      {
        check: (s) =>
          results(s).length >= 4 &&
          !failed(s).length &&
          /limit_speed\(\s*-/.test(s.file('~/ros2_ws/src/kit_py/test/test_limits.py') || '') &&
          s.ran(/colcon test\b/),
      },
      { check: (s) => s.ran(/pytest.*test_node/) && s.saw(/1 passed/) },
      {},
    ],
  },
  h2: {
    terms: 3,
    robot: true,
    views: ['graph', 'log'],
    async setup(s) {
      await s.background('ros2 run demo_nodes_cpp talker --ros-args -r __node:=neighbour_robot', {
        host: 'robot',
      });
    },
    steps: [
      {
        check: (s) => {
          const t = s.node('/talker');
          return (
            !!t &&
            t.net.host === 'robot' &&
            s
              .nodes(/listener/)
              .some(
                (n) =>
                  n.net.host === 'laptop' &&
                  [...n.subs].some((e) => [...e.matched].some((p) => p.node === t) && e.count > 1),
              )
          );
        },
      },
      {},
      {
        check: (s) => {
          const t = s.nodes(/^\/talker$/).find((n) => n.net.host === 'robot' && n.net.domain === 42);
          return (
            !!t &&
            s
              .nodes(/listener/)
              .some(
                (n) =>
                  n.net.domain === 42 &&
                  n.net.host === 'laptop' &&
                  [...n.subs].some((e) => /chatter/.test(e.topic) && e.matched.size === 1 && e.count > 1),
              )
          );
        },
      },
      {
        check: (s) =>
          s
            .nodes(/listener/)
            .some(
              (n) =>
                n.net.range === 'LOCALHOST' &&
                n.net.host === 'laptop' &&
                s.now - n.born > 1500 &&
                [...n.subs].every((e) => !/chatter/.test(e.topic) || e.count === 0),
            ),
      },
      {},
      {
        check: (s) =>
          s.fs.isFile('/home/kit/keys/enclaves/talker/key.pem') &&
          s.fs.isFile('/home/kit/keys/enclaves/listener/key.pem'),
      },
      { check: (s) => s.nodes(/^\/talker$/).some((n) => !!n.net.secure) },
    ],
  },
  h3: {
    terms: 2,
    robot: true,
    keep: true,
    tabs: ['files', 'procs', 'graph', 'log'],
    views: ['files', 'procs'],
    open: '~/robot/start.sh',
    setup(s) {
      s.write('~/robot/start.sh', START);
      s.write('~/robot/robot.service', UNIT);
      s.write('~/robot/robot.launch.xml', BRINGUP);
      s.sys.addPackage({ name: 'kit_status', desc: 'Says how Kit is doing.', execs: { status: statusNode } });
      rc(s, { overlay: false, cd: false });
    },
    steps: [
      {},
      {
        check: (s) => {
          const n = far(s).fs.node('/home/kit/robot/start.sh');
          return !!n && starts(n.data) && n.x && far(s).fs.isFile('/home/kit/robot/robot.launch.xml');
        },
      },
      {
        check: (s) => {
          const m = s.mem;
          if (s.progs().some((r) => r.host === 'robot' && /start\.sh$/.test(r.argv[0]))) m.ran = true;
          if (
            m.ran &&
            s.progs().some((r) => r.host === 'laptop' && /topic echo/.test(r.line) && /awake for/.test(r.out))
          )
            m.heard = true;
          return !!m.heard && !s.node('/status');
        },
      },
      {
        begin(s) {
          s.sys.emit('edit', { fs: s.fs, path: '/home/kit/robot/robot.service' });
        },
        check: (s) => {
          const t = onRobot(s, '/home/kit/robot/robot.service') || '';
          return (
            /^ExecStart=\/home\/kit\/robot\/start\.sh\s*$/m.test(t) &&
            /^Restart=(on-failure|always)\s*$/m.test(t)
          );
        },
      },
      {
        views: ['procs', 'graph'],
        check: (s) => {
          const u = unit(s);
          return (
            !!u &&
            u.state === 'active' &&
            !!s.node('/status') &&
            s.node('/status').net.host === 'robot' &&
            s.progs().some((r) => r.host === 'robot' && /systemctl .*status/.test(r.line))
          );
        },
      },
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                r.host === 'robot' &&
                /journalctl/.test(r.line) &&
                /robot/.test(r.line) &&
                /awake for/.test(r.out) &&
                r.code !== null,
            ),
      },
      {
        begin(s) {
          s.s.boots = far(s).boots || 0;
        },
        check: (s) =>
          (far(s).boots || 0) > (s.s.boots || 0) &&
          !far(s).down &&
          !!unit(s)?.enabled &&
          unit(s).state === 'active' &&
          s.pubs('/kit_status').some((p) => p.node.net.host === 'robot' && p.count > 1),
      },
      {},
    ],
  },
  h4: {
    terms: 4,
    boss: true,
    views: ['robot', 'log'],
    stage: { layers: { map: true, scan: true, path: true }, camera: { overview: true, pitch: 1.25 } },
    async setup(s) {
      const { Robot } = await import('../sim/robot.js');
      new Robot(s.sys, { world: 'depot' });
      s.write('~/robot/robot.launch.xml', ROBOT);
      s.write(
        '~/robot/limits.yaml',
        'speed_limiter:\n  ros__parameters:\n    max_speed: 0.04\n    max_turn: 1.5\n',
      );
      s.write('~/robot/nav2.yaml', nav2());
      s.g.tap('/scan', (m) => {
        s.s.scan = m;
      });
    },
    async ready(s) {
      s.sys.ttys[0].submit('ros2 launch ~/robot/robot.launch.xml');
      await s.sys.sched.run(900);
    },
    steps: [
      {
        patience: 260,
        acts: {
          fixall(s) {
            const e = (f, a, b) => s.write(f, s.file(f).replace(a, b));
            e('~/robot/robot.launch.xml', 'cmd_vel_save', 'cmd_vel_safe');
            e('~/robot/robot.launch.xml', '--yaw 3.1416', '--yaw 0.0');
            e('~/robot/robot.launch.xml', 'value="reliable"', 'value="best_effort"');
            e('~/robot/limits.yaml', '0.04', '0.4');
            e('~/robot/nav2.yaml', 'robot_radius: 0.5', 'robot_radius: 0.18');
          },
        },
        checks: [
          {
            ok: (s) => {
              const l = s.node('/speed_limiter');
              const b = s.node('/base_driver');
              return (
                !!l &&
                !!b &&
                [...l.pubs].some(
                  (p) => /\/Twist(Stamped)?$/.test(p.type) && [...p.matched].some((e) => e.node === b),
                ) &&
                [...l.subs].some((e) => e.topic === '/cmd_vel')
              );
            },
          },
          {
            ok: (s) => {
              const v = s.param('/speed_limiter', 'max_speed');
              return (
                v >= 0.3 && v <= 0.4 && /max_speed:\s*0\.[34]\d*\b/.test(s.file('~/robot/limits.yaml') || '')
              );
            },
          },
          { ok: (s) => scanError(s) < 0.06 },
          { ok: (s) => s.rate('/nearest') > 2 },
          { ok: (s) => at(s, 6.8, 2.8) },
          { ok: (s) => s.s.passed?.has(4) && at(s, 0, 0) && s.robot.bumps === 0 },
        ],
      },
    ],
  },
};
