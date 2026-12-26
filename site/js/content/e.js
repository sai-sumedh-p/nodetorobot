import { pyPackage, rc } from './ws.js';

const P = (f) => `~/ros2_ws/src/kit_py/kit_py/${f}`;
const NEAREST = `import rclpy
from rclpy.node import Node
from sensor_msgs.msg import LaserScan


class Nearest(Node):
    def __init__(self):
        super().__init__('nearest')
        self.create_subscription(LaserScan, '/scan', self.on_scan, 10)

    def on_scan(self, msg):
        self.get_logger().info(f'Nearest obstacle: {min(msg.ranges):.2f} m', throttle_duration_sec=1.0)


def main():
    rclpy.init()
    rclpy.spin(Nearest())


if __name__ == '__main__':
    main()
`;
const FIB_SERVER = `import time

import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer
from rclpy.node import Node


class FibServer(Node):
    def __init__(self):
        super().__init__('fib_server')
        self.server = ActionServer(self, Fibonacci, '/fibonacci', self.work)

    def work(self, goal):
        numbers = [0, 1]
        while len(numbers) <= goal.request.order:
            time.sleep(0.5)  # a real robot would work here
            numbers.append(numbers[-1] + numbers[-2])
            self.get_logger().info(f'The next number is {numbers[-1]}')
            goal.publish_feedback(Fibonacci.Feedback(sequence=numbers))
        goal.succeed()
        return Fibonacci.Result(sequence=numbers)


def main():
    rclpy.init()
    rclpy.spin(FibServer())


if __name__ == '__main__':
    main()
`;
const SITE = `import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Site(Node):
    def __init__(self):
        super().__init__('site')
        self.pub = self.create_publisher(String, '/site', 10)
        self.pub.publish(String(data='Depot 7, Hall B'))
        self.get_logger().info('Announced the site')


def main():
    rclpy.init()
    rclpy.spin(Site())


if __name__ == '__main__':
    main()
`;
const ROUTER = `import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


class Router(Node):
    def __init__(self):
        super().__init__('router')
        self.cli = self.create_client(AddTwoInts, 'add_two_ints')
        self.create_timer(1.0, self.ask)
        self.n = 0

    def ask(self):
        self.n += 1
        self.get_logger().info(f'Asking for route {self.n}')
        answer = self.cli.call(AddTwoInts.Request(a=self.n, b=100))
        self.get_logger().info(f'Route {self.n} has {answer.sum} steps')


def main():
    rclpy.init()
    node = Router()
    rclpy.spin(node)


if __name__ == '__main__':
    main()
`;
const lidar = async (s) => {
  const { Robot } = await import('../sim/robot.js');
  new Robot(s.sys, { world: 'room' });
};
const state = (s, n) => s.node(n)?.state;

export default {
  e1: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'graph'],
    open: P('nearest.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'nearest.py': NEAREST },
        entries: [['nearest', 'nearest']],
        deps: ['rclpy', 'sensor_msgs'],
      });
      rc(s);
      await lidar(s);
      await s.background('ros2 run kit_bringup lidar_driver');
    },
    steps: [
      { check: (s) => !!s.python('/nearest') && s.saw(/incompatible QoS/) },
      {
        check: (s) =>
          s.ran(/ros2 topic info \/?scan.*(-v|--verbose)|ros2 topic info (-v|--verbose) \/?scan/) &&
          s.saw(/BEST_EFFORT/),
      },
      {},
      { check: (s) => !!s.python('/nearest') && s.flows('/scan', '/nearest') && s.saw(/Nearest obstacle/) },
      {},
    ],
  },
  e2: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'graph'],
    open: P('site.py'),
    setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'site.py': SITE },
        entries: [['site', 'site']],
        deps: ['rclpy', 'std_msgs'],
      });
      rc(s);
    },
    steps: [
      {
        check: (s) =>
          !!s.python('/site') &&
          s.subs('/site').some((e) => e.node.hidden && e.count === 0 && s.now - e.node.born > 1800),
      },
      {},
      {
        check: (s) => {
          const p = s.pubs('/site').find((e) => e.node.lang === 'py' && !e.node.hidden);
          return !!p && p.qos.durability === 'transient_local' && p.count > 0;
        },
      },
      { check: (s) => s.ran(/ros2 topic echo.*site/) && s.saw(/^data: \S/m) },
      {},
      {},
    ],
  },
  e3: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'graph'],
    open: P('router.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'router.py': ROUTER, 'fib_server.py': FIB_SERVER },
        entries: [
          ['router', 'router'],
          ['fib_server', 'fib_server'],
        ],
        deps: ['rclpy', 'example_interfaces'],
      });
      rc(s);
      await s.background('ros2 run demo_nodes_cpp add_two_ints_server --ros-args -r __node:=route_planner');
    },
    steps: [
      {
        check: (s) => {
          const n = s.python('/router');
          return !!n && s.now - n.born > 3000 && s.saw(/Asking for route 1/) && !s.saw(/has \d+ steps/);
        },
      },
      {},
      { check: (s) => !!s.python('/router') && s.saw(/Route 3 has 103 steps/) },
      {},
      {},
      {
        check: (s) =>
          !!s.python('/fib_server') &&
          s.ran(/^ros2 action send_goal .*(-f|--feedback)\b/) &&
          s.saw(/Goal finished with status: SUCCEEDED/),
      },
      {
        check: (s) =>
          !!s.python('/fib_server') &&
          s.saw(/Goal canceled\./) &&
          /is_cancel_requested/.test(s.file(P('fib_server.py')) || ''),
      },
    ],
  },
  e4: {
    terms: 3,
    views: ['graph', 'log'],
    steps: [
      { check: (s) => !!s.node('/lc_talker') && !!s.node('/lc_listener') },
      { check: (s) => s.ran(/ros2 lifecycle get/) && s.saw(/unconfigured/) },
      { check: (s) => state(s, '/lc_talker') === 'inactive' && s.ran(/ros2 lifecycle list/) },
      { check: (s) => state(s, '/lc_talker') === 'active' && s.flows('/lifecycle_chatter', '/lc_listener') },
      {},
      {
        begin(s) {
          s.mem.seen = [];
        },
        check: (s) => {
          const v = state(s, '/lc_talker');
          if (s.mem.seen.at(-1) !== v) s.mem.seen.push(v);
          return (
            /inactive.*,active/.test(s.mem.seen.join(',')) ||
            (s.ran(/set.*deactivate/) && s.ran(/set.* activate/) && v === 'active')
          );
        },
      },
    ],
  },
  e5: {
    terms: 2,
    views: ['graph', 'log'],
    steps: [
      { check: (s) => !!s.node('/ComponentManager')?.comps },
      { check: (s) => s.ran(/ros2 component types/) },
      {
        check: (s) =>
          !!s.node('/talker') && !!s.node('/listener') && s.node('/talker').proc === s.node('/listener').proc,
      },
      { check: (s) => s.ran(/ros2 component list/) && s.ran(/ros2 node list/) },
      {},
      { check: (s) => !!s.node('/talker') && !s.node('/listener') && !!s.node('/ComponentManager') },
    ],
  },
  e6: {
    terms: 3,
    boss: true,
    views: ['robot', 'graph'],
    async setup(s) {
      await lidar(s);
      s.write(
        '~/start_lidar.sh',
        '#!/bin/bash\n# Starts the lidar driver\nexport ROS_DOMAIN_ID=7\nros2 run kit_bringup lidar_driver\n',
        { exec: true },
      );
      await s.background(
        'ros2 run tf2_ros static_transform_publisher --z 0.18 --frame-id base_footprint --child-frame-id base_scan',
      );
    },
    async ready(s) {
      s.sys.ttys[0].submit('bash ~/start_lidar.sh');
      s.sys.ttys[1].submit('ros2 run kit_bringup obstacle_monitor');
      await s.sys.sched.run(600);
    },
    steps: [
      {
        checks: [
          {
            ok: (s) => {
              const n = s.node('/lidar_driver');
              return (
                !!n &&
                s.sys.ttys.some(
                  (t) => !t.quiet && s.g.sees(s.sys.netOf({ env: t.shell.env, host: 'laptop' }), n.net),
                )
              );
            },
          },
          { ok: (s) => s.flows('/scan', '/obstacle_monitor') },
          { ok: (s) => s.pubs('/nearest').some((p) => p.count > 3) && s.rate('/nearest') > 2 },
        ],
      },
    ],
  },
};
