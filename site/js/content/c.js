import { WS, pyPackage, rc } from './ws.js';
import { near } from './kit.js';

const HELLO = "def main():\n    print('Hi from kit_py.')\n\n\nif __name__ == '__main__':\n    main()\n";
const sim = async (s) => {
  await s.background('ros2 run turtlesim turtlesim_node');
};
const P = (f) => `~/ros2_ws/src/kit_py/kit_py/${f}`;
const at = (s, x, y, d = 0.35) => {
  const t = s.turtle();
  return !!t && near(t.x, x, d) && near(t.y, y, d);
};
const stay = (s, ok, ms = 700) => {
  const m = s.mem;
  if (!ok) {
    m.since = null;
    return false;
  }
  m.since ??= s.now;
  return s.now - m.since >= ms;
};

const SEND_TURTLE = `import sys

import rclpy
from kit_interfaces.srv import DriveTo


def main():
    rclpy.init()
    node = rclpy.create_node('send_turtle')
    # 1. Create the client, and wait for the service

    # 2. Make the request. Its x and y are in sys.argv

    # 3. Send it, and let ROS work until the answer is there

    # 4. Log the message of the answer


if __name__ == '__main__':
    main()
`;
const BEACON = `import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Beacon(Node):
    def __init__(self):
        super().__init__('beacon')
        # 1. Create the publisher here
        self.timer = self.create_timer(0.5, self.tick)
        self.count = 0

    def tick(self):
        msg = String()
        msg.data = f'Kit is here {self.count}'
        # 2. Publish the message here
        self.get_logger().info(msg.data)
        self.count += 1


def main():
    rclpy.init()
    node = Beacon()
    rclpy.spin(node)


if __name__ == '__main__':
    main()
`;
const GUARD = `import rclpy
from rclpy.node import Node
from std_msgs.msg import Bool
from turtlesim_msgs.msg import Pose

SIZE = 11.09


class Guard(Node):
    def __init__(self):
        super().__init__('guard')
        self.pub = self.create_publisher(Bool, '/near_wall', 10)
        # 1. Subscribe to /turtle1/pose here
        self.was_near = False

    def on_pose(self, msg):
        near = False  # 2. True when the turtle is less than 1.0 from a wall
        # 3. Publish near here
        if near and not self.was_near:
            self.get_logger().warning(f'Close to a wall at {msg.x:.1f}, {msg.y:.1f}')
        self.was_near = near


def main():
    rclpy.init()
    rclpy.spin(Guard())


if __name__ == '__main__':
    main()
`;
const GOTO = (body) => `import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose


class GoTo(Node):
    def __init__(self):
        super().__init__('go_to')
        self.declare_parameter('goal_x', 9.0)
        self.declare_parameter('goal_y', 9.0)
        self.declare_parameter('kp', 1.0)
        self.pose = None
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.step)

    def on_pose(self, msg):
        self.pose = msg

    def step(self):
        if self.pose is None:
            return
        gx = self.get_parameter('goal_x').value
        gy = self.get_parameter('goal_y').value
        kp = self.get_parameter('kp').value
        dx = gx - self.pose.x
        dy = gy - self.pose.y

${body}
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(GoTo())


if __name__ == '__main__':
    main()
`;
export const GOTO_DONE = GOTO(`        distance = math.hypot(dx, dy)
        e = math.atan2(dy, dx) - self.pose.theta
        error = math.atan2(math.sin(e), math.cos(e))

        cmd = Twist()
        if distance > 0.1:
            cmd.linear.x = min(3.0, kp * distance) * max(0.0, math.cos(error))
            cmd.angular.z = 4.0 * error`);
const DRIVER = `import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose

# 1. Import your service here


class Driver(Node):
    def __init__(self):
        super().__init__('driver')
        self.pose = None
        self.goal = None
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        # 2. Offer the service here
        self.create_timer(0.1, self.step)

    # 3. Write on_drive_to(self, request, response) here

    def on_pose(self, msg):
        self.pose = msg

    def step(self):
        if self.pose is None or self.goal is None:
            return
        dx, dy = self.goal[0] - self.pose.x, self.goal[1] - self.pose.y
        distance = math.hypot(dx, dy)
        e = math.atan2(dy, dx) - self.pose.theta
        error = math.atan2(math.sin(e), math.cos(e))
        cmd = Twist()
        if distance > 0.1:
            cmd.linear.x = min(3.0, 1.5 * distance) * max(0.0, math.cos(error))
            cmd.angular.z = 4.0 * error
        else:
            self.goal = None
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Driver())


if __name__ == '__main__':
    main()
`;
const LAUNCH = `from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node'),
        # Add your node here
    ])
`;

export default {
  c1: {
    terms: 1,
    sourced: false,
    py: true,
    keep: true,
    views: ['files'],
    steps: [
      { check: (s) => s.sys.ttys.some((t) => t.shell.env.ROS_DISTRO) && s.ran(/^ros2 /) },
      {
        check: (s) =>
          /^\s*(source|\.) \/opt\/ros\/lyrical\/setup\.bash/m.test(s.file('~/.bashrc') || '') &&
          s.sys.ttys.length > 1 &&
          s.sys.ttys.slice(1).some((t) => t.log.some((e) => /^ros2/.test(e.line) && e.code === 0)),
      },
      { check: (s) => s.fs.isDir(`${WS}/src`) && s.sys.ttys.some((t) => t.shell.cwd === `${WS}/src`) },
      {
        check: (s) =>
          /ament_python/.test(s.file('~/ros2_ws/src/kit_py/package.xml') || '') && !!s.file(P('hello.py')),
      },
      {},
      { check: (s) => s.fs.isFile(`${WS}/install/kit_py/lib/kit_py/hello`) },
      { check: (s) => s.ran(/ros2 run kit_py hello/) && s.saw(/Hi from kit_py/) },
    ],
  },
  c2: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'graph'],
    open: P('beacon.py'),
    setup(s) {
      pyPackage(s, 'kit_py', {
        linked: false, // the lesson builds with links for the first time
        files: { 'hello.py': HELLO, 'beacon.py': BEACON },
        entries: [['hello', 'hello']],
        deps: ['rclpy', 'std_msgs'],
      });
      rc(s);
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('beacon.py')) || '';
          return (
            /^\s+self\.\w+\s*=\s*self\.create_publisher\(\s*String\s*,\s*['"]\/?beacon['"]\s*,/m.test(f) &&
            /^\s+self\.\w+\.publish\(\s*msg\s*\)/m.test(f)
          );
        },
      },
      {
        check: (s) =>
          /^\s*['"]beacon\s*=\s*kit_py\.beacon:main['"]/m.test(s.file('~/ros2_ws/src/kit_py/setup.py') || ''),
      },
      {
        check: (s) =>
          !!s.python('/beacon') && s.pubs('/beacon').some((p) => p.node.lang === 'py' && p.count >= 2),
      },
      { check: (s) => s.ran(/ros2 topic hz \/?beacon/) && s.saw(/average rate: [12]\.\d+/) },
      { check: (s) => s.rate('/beacon') > 4.4 && s.rate('/beacon') < 5.6 && !!s.python('/beacon') },
      {
        check: (s) =>
          /^\s+except\b.*KeyboardInterrupt/m.test(s.file(P('beacon.py')) || '') &&
          s
            .progs()
            .some(
              (r) => /\bbeacon(\.py)?$/.test(r.line) && r.code !== null && r.out && !/Traceback/.test(r.out),
            ),
      },
    ],
  },
  c3: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: P('guard.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'hello.py': HELLO, 'guard.py': GUARD },
        entries: [
          ['hello', 'hello'],
          ['guard', 'guard'],
        ],
        deps: ['rclpy', 'std_msgs', 'turtlesim'],
      });
      rc(s);
      await sim(s);
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('guard.py')) || '';
          return (
            /^\s+(self\.\w+\s*=\s*)?self\.create_subscription\(\s*Pose\s*,/m.test(f) &&
            /^\s+self\.pub\.publish\(/m.test(f) &&
            !/near = False\s+#/.test(f)
          );
        },
      },
      {
        check: (s) => {
          const n = s.python('/guard');
          return !!n && s.flows('/turtle1/pose', '/guard') && s.pubs('/near_wall').some((p) => p.count > 5);
        },
      },
      {
        begin(s) {
          s.mem.off?.();
          s.mem.off = s.g.tap('/near_wall', (m) => {
            const t = s.turtle();
            if (!t) return;
            const near = Math.min(t.x, t.y) < 1 || Math.max(t.x, t.y) > 10.09;
            if (m.data === near) {
              if (near) s.mem.on = true;
              else if (s.mem.on) s.mem.back = true;
            }
          });
        },
        check: (s) => s.mem.on && s.mem.back,
      },
      {},
    ],
  },
  c4: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: P('go_to.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: {
          'hello.py': HELLO,
          'go_to.py': GOTO('        cmd = Twist()\n        # Finish the controller here'),
        },
        entries: [
          ['hello', 'hello'],
          ['go_to', 'go_to'],
        ],
        deps: ['rclpy', 'geometry_msgs', 'turtlesim'],
      });
      rc(s);
      await sim(s);
    },
    steps: [
      {},
      {
        check: (s) => {
          const f = s.file(P('go_to.py')) || '';
          return /cmd\.linear\.x\s*=/.test(f) && /cmd\.angular\.z\s*=/.test(f);
        },
      },
      { check: (s) => !!s.python('/go_to') && stay(s, at(s, 9, 9)) },
      { check: (s) => !!s.python('/go_to') && stay(s, at(s, 2, 8)) },
      { check: (s) => (s.param('/go_to', 'kp') || 0) >= 3 && stay(s, at(s, 9, 2)) },
      {},
    ],
  },
  c5: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: P('driver.py'),
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'hello.py': HELLO, 'driver.py': DRIVER, 'send_turtle.py': SEND_TURTLE },
        entries: [
          ['hello', 'hello'],
          ['driver', 'driver'],
        ],
        deps: ['rclpy', 'geometry_msgs', 'turtlesim_msgs', 'kit_interfaces'],
      });
      s.write(
        '~/ros2_ws/src/kit_interfaces/package.xml',
        '<?xml version="1.0"?>\n<package format="3">\n  <name>kit_interfaces</name>\n  <version>0.0.0</version>\n  <description>Interfaces for Kit</description>\n  <maintainer email="kit@todo.todo">kit</maintainer>\n  <license>Apache-2.0</license>\n\n  <buildtool_depend>ament_cmake</buildtool_depend>\n\n  <buildtool_depend>rosidl_default_generators</buildtool_depend>\n  <exec_depend>rosidl_default_runtime</exec_depend>\n  <member_of_group>rosidl_interface_packages</member_of_group>\n\n  <export>\n    <build_type>ament_cmake</build_type>\n  </export>\n</package>\n',
      );
      s.write(
        '~/ros2_ws/src/kit_interfaces/CMakeLists.txt',
        'cmake_minimum_required(VERSION 3.20)\nproject(kit_interfaces)\n\nfind_package(ament_cmake REQUIRED)\n\nament_package()\n',
      );
      rc(s);
      await sim(s);
    },
    steps: [
      {
        check: (s) => {
          const f = (s.file('~/ros2_ws/src/kit_interfaces/srv/DriveTo.srv') || '').replace(/#.*/g, '');
          return /float64\s+x[\s\S]*float64\s+y[\s\S]*---[\s\S]*bool\s+accepted[\s\S]*string\s+message/.test(
            f,
          );
        },
      },
      {
        check: (s) =>
          s.sys.types.has('kit_interfaces/srv/DriveTo') && s.fs.isDir(`${WS}/install/kit_interfaces`),
      },
      {
        check: (s) => s.ran(/ros2 interface show kit_interfaces\/(srv\/)?DriveTo/) && s.saw(/bool accepted/),
      },
      {
        check: (s) => {
          const f = s.file(P('driver.py')) || '';
          return /import DriveTo/.test(f) && /create_service\(/.test(f) && /return response/.test(f);
        },
      },
      { check: (s) => !!s.python('/driver') && s.saw(/accepted=True/) && at(s, 2, 2, 0.4) },
      { check: (s) => s.saw(/accepted=False/) },
      {
        check: (s) => {
          const f = (s.file(P('send_turtle.py')) || '').replace(/#.*/g, '');
          return [/create_client\(/, /call_async\(/, /\bspin_\w+\(/, /sys\.argv/, /\.result\(\)/].every(
            (re) => re.test(f),
          );
        },
      },
      {
        check: (s) =>
          s.ran(/\bsend_turtle(\.py)? +8(\.0*)? +3(\.0*)?$/) && !!s.python('/driver') && at(s, 8, 3, 0.4),
      },
    ],
  },
  c6: {
    terms: 2,
    py: true,
    keep: true,
    views: ['files', 'robot'],
    open: '~/ros2_ws/src/kit_py/launch/patrol.launch.py',
    setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'hello.py': HELLO, 'go_to.py': GOTO_DONE },
        entries: [
          ['hello', 'hello'],
          ['go_to', 'go_to'],
        ],
        launch: { 'patrol.launch.py': LAUNCH },
        deps: ['rclpy', 'geometry_msgs', 'turtlesim'],
      });
      rc(s);
    },
    steps: [
      {
        check: (s) =>
          /Node\([^#]*executable=['"]go_to['"]/.test(
            s.file('~/ros2_ws/src/kit_py/launch/patrol.launch.py') || '',
          ),
      },
      { check: (s) => s.fs.isFile(`${WS}/install/kit_py/share/kit_py/launch/patrol.launch.py`) },
      { check: (s) => !!s.python('/go_to') && !!s.node('/turtlesim') && s.ran(/ros2 launch/) },
      { check: (s) => !s.node('/go_to') && !s.node('/turtlesim') },
      { check: (s) => !!s.python('/go_to') && s.param('/turtlesim', 'background_r') === 120 && at(s, 3, 3) },
      {
        check: (s) =>
          !!s.python('/go_to') &&
          s.cmds(true).some((e) => /goal_x:=8/.test(e.line)) &&
          near(s.turtle()?.x ?? 0, 8, 0.4),
      },
      {
        check: (s) =>
          !!s.python('/go_to') &&
          s.fs.isFile(`${WS}/install/kit_py/share/kit_py/config/patrol.yaml`) &&
          /get_package_share_directory/.test(s.file('~/ros2_ws/src/kit_py/launch/patrol.launch.py') || '') &&
          s.param('/go_to', 'goal_y') === 9 &&
          at(s, 5, 9),
      },
    ],
  },
  c7: {
    terms: 3,
    py: true,
    keep: true,
    boss: true,
    views: ['files', 'robot'],
    open: P('go_to.py'),
    setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'hello.py': HELLO, 'go_to.py': GOTO_DONE },
        entries: [
          ['hello', 'hello'],
          ['go_to', 'go_to'],
        ],
        deps: ['rclpy', 'geometry_msgs', 'turtlesim'],
      });
      rc(s);
      s.s.laps = 0;
      s.g.tap('/laps', (m, p) => {
        if (p.node.lang === 'py' && !p.node.hidden) {
          if (m.data === (s.s.laps || 0) + 1 || m.data === 1) s.s.laps = m.data;
        }
      });
    },
    steps: [
      {
        patience: 120,
        checks: [
          {
            ok: (s) =>
              !!s.node('/turtlesim') &&
              s.nodes(/./).some((n) => n.lang === 'py' && n.proc?.pkg === 'patrol' && n.proc.fromLaunch),
          },
          {
            ok: (s) => {
              const m = (s.s.seen ??= []);
              const C = [
                [2, 2],
                [9, 2],
                [9, 9],
                [2, 9],
              ];
              const k = C.findIndex(([x, y]) => at(s, x, y, 0.55));
              if (k >= 0 && m.at(-1) !== k) m.push(k);
              return /0123/.test(m.join(''));
            },
          },
          {
            ok: (s) =>
              s.s.laps >= 1 &&
              s.g.topics.get('/laps') &&
              [...s.g.topics.get('/laps').pubs].some((p) => p.type === 'std_msgs/msg/Int32'),
          },
          {
            ok: (s) => {
              const n = s.nodes(/./).find((q) => q.lang === 'py' && q.params.has('speed'));
              const t = s.turtle();
              if (!n || !t) return false;
              const v = n.get('speed');
              const S = (s.s.pace ??= { by: {} });
              if (S.pid !== n.proc.pid) {
                S.pid = n.proc.pid;
                S.by = {};
              }
              S.by[v] = Math.max(S.by[v] || 0, t.lin);
              const e = Object.entries(S.by)
                .map(([a, b]) => [Number(a), b])
                .sort((a, b) => a[0] - b[0]);
              return e.length >= 2 && e.at(-1)[1] > e[0][1] * 1.25 && e[0][1] > 0.2;
            },
          },
        ],
      },
    ],
  },
};
