// Makes a complete ROS 2 project: packages, container, editor settings, tests.
const D = {
  lyrical: { name: 'Lyrical', ubuntu: '26.04', std: 20, until: 'May 2031' },
  jazzy: { name: 'Jazzy', ubuntu: '24.04', std: 17, until: 'May 2029' },
};
export const goodName = (n) => /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/.test(n) && n.length < 40;

// Everything around the packages. Also used for the workspace of a level.
export function around({
  name,
  distro = 'lyrical',
  pc = 'linux',
  launch = null,
  docker = true,
  ci = true,
  about = '',
}) {
  const d = D[distro];
  const mac = pc === 'mac';
  const out = [];
  const add = (n, data, exec) => out.push({ name: `${name}/${n}`, data: data.replace(/^\n/, ''), exec });
  add('.gitignore', 'build/\ninstall/\nlog/\n__pycache__/\n*.pyc\n.pytest_cache/\n');
  add(
    'README.md',
    `# ${name}\n\n${about || 'A robot with ROS 2.'}\n\nMade for ROS 2 ${d.name} on Ubuntu ${d.ubuntu}.\n\n## Start it\n\n### With VS Code and a container (nothing else to install)\n\n1. Install [Docker](https://docs.docker.com/engine/install/) and [VS Code](https://code.visualstudio.com/) with the extension "Dev Containers".${mac ? '' : '\n   On Windows: work inside WSL. Keep this folder in your Ubuntu home and open it with `code .` from there.'}\n2. Open this folder in VS Code. Choose "Reopen in Container". The first time takes some minutes.\n3. Open a terminal in VS Code:\n\n   \`\`\`sh\n   colcon build --symlink-install\n   source install/setup.bash\n   ${launch || 'ros2 pkg list'}\n   \`\`\`\n${mac ? '\n4. Windows, such as the one of turtlesim or RViz, appear in your browser: <http://localhost:6080/vnc_auto.html>\n' : ''}\n### Directly on Ubuntu ${d.ubuntu}\n\nInstall [ROS 2 ${d.name}](https://docs.ros.org/en/${distro}/Installation.html), then in this folder:\n\n\`\`\`sh\nrosdep install --from-paths src --ignore-src -y\ncolcon build --symlink-install\nsource install/setup.bash\n${launch || 'ros2 pkg list'}\n\`\`\`\n${docker && launch ? `\n### On the robot, as a container\n\n\`\`\`sh\ndocker compose -f docker/compose.yaml up --build -d     # start, also after every boot\ndocker compose -f docker/compose.yaml logs -f           # what does it say?\ndocker compose -f docker/compose.yaml down              # stop\n\`\`\`\n` : ''}\n## Tests\n\n\`\`\`sh\ncolcon test && colcon test-result --verbose\n\`\`\`\n\n(Made with the project starter of NodeToRobot. The files are yours, do what you like with them.)\n`,
  );
  if (docker) {
    add(
      '.devcontainer/Dockerfile',
      `# The computer in which you work. VS Code builds and starts it for you.\n# This image exists for Intel, AMD and ARM processors, also for Apple chips.\nFROM ros:${distro}\n\nRUN apt-get update && apt-get install -y --no-install-recommends \\\n      ros-${distro}-desktop sudo git bash-completion python3-pytest \\\n${mac ? '      xvfb fluxbox x11vnc novnc websockify procps \\\n' : ''} && rm -rf /var/lib/apt/lists/*\n\n# A normal user with the number 1000, so that new files belong to you.\nRUN if id -un 1000 > /dev/null 2>&1; then userdel "$(id -un 1000)" || true; fi \\\n && useradd --uid 1000 --create-home --shell /bin/bash ros \\\n && echo "ros ALL=(root) NOPASSWD:ALL" > /etc/sudoers.d/ros \\\n && chmod 0440 /etc/sudoers.d/ros \\\n && echo "source /opt/ros/${distro}/setup.bash" >> /home/ros/.bashrc \\\n && echo "[ -f /ws/install/setup.bash ] && source /ws/install/setup.bash" >> /home/ros/.bashrc\n\nUSER ros\nWORKDIR /ws\n`,
    );
    // Containers on a Mac have no windows, so they get a small desktop of their own.
    if (mac)
      add(
        '.devcontainer/desktop.sh',
        `#!/bin/bash\n# A small desktop for turtlesim and RViz. Open http://localhost:6080/vnc_auto.html\npgrep -x Xvfb > /dev/null && exit 0\nrm -f /tmp/.X1-lock\nnohup Xvfb :1 -screen 0 1440x900x24 +extension GLX > /tmp/xvfb.log 2>&1 &\nsleep 2\nDISPLAY=:1 nohup fluxbox > /tmp/fluxbox.log 2>&1 &\nnohup x11vnc -display :1 -forever -shared -nopw -localhost > /tmp/x11vnc.log 2>&1 &\nnohup websockify --web /usr/share/novnc 6080 127.0.0.1:5900 > /tmp/novnc.log 2>&1 &\nsleep 1\n`,
        true,
      );
    add(
      '.devcontainer/devcontainer.json',
      `${JSON.stringify({ name: `${name} (ROS 2 ${d.name})`, build: { dockerfile: 'Dockerfile' }, remoteUser: 'ros', workspaceFolder: '/ws', workspaceMount: 'source=${localWorkspaceFolder},target=/ws,type=bind', ...(mac ? { forwardPorts: [6080, 8765] } : { runArgs: ['--network=host', '--ipc=host'], mounts: ['source=/tmp/.X11-unix,target=/tmp/.X11-unix,type=bind'] }), containerEnv: { ...(mac ? { DISPLAY: ':1', LIBGL_ALWAYS_SOFTWARE: '1' } : { DISPLAY: '${localEnv:DISPLAY}' }), ROS_AUTOMATIC_DISCOVERY_RANGE: 'LOCALHOST', ROS_PYTHON_CHECK_FIELDS: '1' }, postCreateCommand: 'sudo apt-get update && rosdep update && rosdep install --from-paths src --ignore-src -y', ...(mac ? { postStartCommand: 'bash .devcontainer/desktop.sh' } : {}), customizations: { vscode: { extensions: ['ms-python.python', 'ms-vscode.cpptools', 'ms-vscode.cmake-tools', 'redhat.vscode-xml', 'redhat.vscode-yaml', 'ranch-hand-robotics.rde-pack'] } } }, null, 2)}\n`,
    );
    if (launch) {
      add(
        'docker/Dockerfile',
        `# The image for the robot: it builds your packages and starts them.\nFROM ros:${distro}\n\nWORKDIR /ws\nCOPY src src\nRUN apt-get update && rosdep update \\\n && rosdep install --from-paths src --ignore-src -y \\\n && rm -rf /var/lib/apt/lists/*\nRUN . /opt/ros/${distro}/setup.sh && colcon build --cmake-args -DCMAKE_BUILD_TYPE=Release\n\nCOPY docker/entrypoint.sh /entrypoint.sh\nENTRYPOINT ["/entrypoint.sh"]\nCMD ${JSON.stringify(launch.split(' '))}\n`,
      );
      add(
        'docker/entrypoint.sh',
        '#!/bin/bash\n# Prepares the environment, then starts whatever was asked for.\nset -e\nsource /ws/install/setup.bash\nexec "$@"\n',
        true,
      );
      add(
        'docker/compose.yaml',
        `services:\n  robot:\n    build:\n      context: ..\n      dockerfile: docker/Dockerfile\n    network_mode: host\n    ipc: host                  # needed by Fast DDS between containers\n    restart: unless-stopped    # comes back after a crash and after a reboot\n    environment:\n      ROS_DOMAIN_ID: "0"       # the same number on your laptop\n    # devices:\n    #   - /dev/ttyUSB0:/dev/ttyUSB0\n`,
      );
      add('.dockerignore', 'build\ninstall\nlog\n.git\n');
    }
  }
  if (ci)
    add(
      '.github/workflows/ci.yml',
      `# GitHub builds and tests the project after every push.\nname: CI\non: [push, pull_request]\n\njobs:\n  build-and-test:\n    runs-on: ubuntu-latest\n    container: ros:${distro}\n    defaults:\n      run:\n        shell: bash\n    steps:\n      - uses: actions/checkout@v4\n      - name: Install what the packages need\n        run: |\n          apt-get update\n          rosdep update\n          rosdep install --from-paths src --ignore-src -y\n      - name: Build\n        run: |\n          source /opt/ros/${distro}/setup.bash\n          colcon build\n      - name: Test\n        run: |\n          source install/setup.bash\n          colcon test\n          colcon test-result --verbose\n`,
    );
  add(
    '.vscode/tasks.json',
    `${JSON.stringify(
      {
        version: '2.0.0',
        tasks: [
          {
            label: 'Build',
            type: 'shell',
            command: `source /opt/ros/${distro}/setup.bash && colcon build --symlink-install --cmake-args -DCMAKE_EXPORT_COMPILE_COMMANDS=ON`,
            options: { shell: { executable: '/bin/bash', args: ['-c'] } },
            group: { kind: 'build', isDefault: true },
            problemMatcher: '$gcc',
          },
          {
            label: 'Test',
            type: 'shell',
            command: 'source install/setup.bash && colcon test && colcon test-result --verbose',
            options: { shell: { executable: '/bin/bash', args: ['-c'] } },
            group: 'test',
            problemMatcher: [],
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  return out;
}

const pkgXml = ({ name, desc, who, mail, type, deps = [], exec = [], test = [], tool = '' }) =>
  `<?xml version="1.0"?>\n<?xml-model href="http://download.ros.org/schema/package_format3.xsd" schematypens="http://www.w3.org/2001/XMLSchema"?>\n<package format="3">\n  <name>${name}</name>\n  <version>0.1.0</version>\n  <description>${desc}</description>\n  <maintainer email="${mail}">${who}</maintainer>\n  <license>Apache-2.0</license>\n\n${tool ? `  <buildtool_depend>${tool}</buildtool_depend>\n\n` : ''}${deps.map((d) => `  <depend>${d}</depend>\n`).join('')}${exec.map((d) => `  <exec_depend>${d}</exec_depend>\n`).join('')}${test.map((d) => `  <test_depend>${d}</test_depend>\n`).join('')}\n  <export>\n    <build_type>${type}</build_type>\n  </export>\n</package>\n`;
const share = (name, dirs) =>
  `cmake_minimum_required(VERSION 3.20)\nproject(${name})\n\nfind_package(ament_cmake REQUIRED)\n\ninstall(DIRECTORY ${dirs.join(' ')} DESTINATION share/\${PROJECT_NAME})\n\nament_package()\n`;

export function makeProject(o) {
  const { name, distro = 'lyrical', lang = 'py', who = 'Your Name', mail = 'you@example.com' } = o;
  const d = D[distro];
  const out = [];
  const add = (n, data) => out.push({ name: `${name}/src/${n}`, data: data.replace(/^\n/, '') });
  const launch = `ros2 launch ${name}_bringup robot.launch.py`;
  const base = lang === 'cpp' ? `${name}_base` : name;
  if (lang === 'py') {
    add(
      `${name}/package.xml`,
      pkgXml({
        name,
        desc: 'The base driver: takes /cmd_vel and tells where the robot is.',
        who,
        mail,
        type: 'ament_python',
        exec: ['rclpy', 'geometry_msgs', 'nav_msgs', 'sensor_msgs', 'tf2_ros'],
        test: ['python3-pytest'],
      }),
    );
    add(
      `${name}/setup.py`,
      `from setuptools import find_packages, setup\n\npackage_name = '${name}'\n\nsetup(\n    name=package_name,\n    version='0.1.0',\n    packages=find_packages(exclude=['test']),\n    data_files=[\n        ('share/ament_index/resource_index/packages', ['resource/' + package_name]),\n        ('share/' + package_name, ['package.xml']),\n    ],\n    install_requires=['setuptools'],\n    zip_safe=True,\n    maintainer='${who}',\n    maintainer_email='${mail}',\n    description='The base driver',\n    license='Apache-2.0',\n    extras_require={\n        'test': [\n            'pytest',\n        ],\n    },\n    entry_points={\n        'console_scripts': [\n            'base = ${name}.base:main',\n        ],\n    },\n)\n`,
    );
    add(
      `${name}/setup.cfg`,
      `[develop]\nscript_dir=$base/lib/${name}\n[install]\ninstall_scripts=$base/lib/${name}\n`,
    );
    add(`${name}/resource/${name}`, '');
    add(`${name}/${name}/__init__.py`, '');
    add(
      `${name}/${name}/wheels.py`,
      `
"""The arithmetic of two driven wheels. No ROS in here, so it is easy to test."""
from math import cos, sin


def to_wheels(v, w, track):
    """Speed (m/s) and turn rate (rad/s) of the robot -> speed of both wheels."""
    return v - w * track / 2, v + w * track / 2


def to_robot(left, right, track):
    """Speed of both wheels -> speed and turn rate of the robot."""
    return (left + right) / 2, (right - left) / track


def limit(left, right, top):
    """Slows both wheels by the same factor, so that the curve stays the same."""
    fastest = max(abs(left), abs(right))
    if fastest <= top:
        return left, right
    return left * top / fastest, right * top / fastest


def move(x, y, a, v, w, dt):
    """Where is the robot after dt seconds?"""
    middle = a + w * dt / 2
    return x + v * cos(middle) * dt, y + v * sin(middle) * dt, a + w * dt
`,
    );
    add(
      `${name}/${name}/base.py`,
      `
"""Base driver. Without hardware it pretends that the wheels do what they are told."""
from math import cos, sin

import rclpy
from geometry_msgs.msg import TransformStamped, Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from sensor_msgs.msg import JointState
from tf2_ros import TransformBroadcaster

from ${name}.wheels import limit, move, to_robot, to_wheels


class Base(Node):
    def __init__(self):
        super().__init__('base')
        self.track = self.declare_parameter('track', 0.30).value          # distance of the wheels, m
        self.radius = self.declare_parameter('wheel_radius', 0.05).value  # m
        self.top = self.declare_parameter('max_wheel_speed', 0.6).value   # m/s
        self.timeout = self.declare_parameter('timeout', 0.5).value       # s without a command

        self.wish = (0.0, 0.0)
        self.heard = self.get_clock().now()
        self.x = self.y = self.a = 0.0
        self.angles = [0.0, 0.0]
        self.last = self.get_clock().now()

        self.create_subscription(Twist, 'cmd_vel', self.on_cmd, 1)
        self.odom = self.create_publisher(Odometry, 'odom', 10)
        self.joints = self.create_publisher(JointState, 'joint_states', 10)
        self.tf = TransformBroadcaster(self)
        self.create_timer(0.02, self.step)
        self.get_logger().info('base is ready, send me /cmd_vel')

    def on_cmd(self, msg):
        self.wish = (msg.linear.x, msg.angular.z)
        self.heard = self.get_clock().now()

    def drive_wheels(self, left, right):
        """Send the speeds to your motors here, and return what the encoders measure."""
        return left, right

    def step(self):
        now = self.get_clock().now()
        dt = (now - self.last).nanoseconds / 1e9
        self.last = now
        v, w = self.wish
        if (now - self.heard).nanoseconds / 1e9 > self.timeout:
            v, w = 0.0, 0.0     # nobody is there: stop
        left, right = limit(*to_wheels(v, w, self.track), self.top)
        left, right = self.drive_wheels(left, right)

        v, w = to_robot(left, right, self.track)
        self.x, self.y, self.a = move(self.x, self.y, self.a, v, w, dt)
        self.angles[0] += left / self.radius * dt
        self.angles[1] += right / self.radius * dt
        self.publish(now.to_msg(), v, w)

    def publish(self, stamp, v, w):
        z, qw = sin(self.a / 2), cos(self.a / 2)

        odom = Odometry()
        odom.header.stamp = stamp
        odom.header.frame_id = 'odom'
        odom.child_frame_id = 'base_link'
        odom.pose.pose.position.x = self.x
        odom.pose.pose.position.y = self.y
        odom.pose.pose.orientation.z = z
        odom.pose.pose.orientation.w = qw
        odom.twist.twist.linear.x = v
        odom.twist.twist.angular.z = w
        self.odom.publish(odom)

        t = TransformStamped()
        t.header = odom.header
        t.child_frame_id = 'base_link'
        t.transform.translation.x = self.x
        t.transform.translation.y = self.y
        t.transform.rotation.z = z
        t.transform.rotation.w = qw
        self.tf.sendTransform(t)

        joints = JointState()
        joints.header.stamp = stamp
        joints.name = ['wheel_left_joint', 'wheel_right_joint']
        joints.position = list(self.angles)
        self.joints.publish(joints)


def main():
    rclpy.init()
    try:
        rclpy.spin(Base())
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
`,
    );
    add(
      `${name}/test/test_wheels.py`,
      `
from math import pi

import pytest

from ${name}.wheels import limit, move, to_robot, to_wheels


def test_straight():
    assert to_wheels(0.4, 0.0, 0.3) == (0.4, 0.4)


def test_there_and_back():
    left, right = to_wheels(0.3, 0.8, 0.3)
    assert to_robot(left, right, 0.3) == pytest.approx((0.3, 0.8))


def test_limit_keeps_the_curve():
    left, right = limit(0.5, 1.0, 0.6)
    assert right == pytest.approx(0.6)
    assert left / right == pytest.approx(0.5)


def test_full_circle_comes_back():
    x = y = a = 0.0
    for _ in range(1000):
        x, y, a = move(x, y, a, 0.5, 2 * pi / 10, 0.01)
    assert (x, y) == pytest.approx((0.0, 0.0), abs=1e-3)
`,
    );
  } else {
    const cmake = `cmake_minimum_required(VERSION 3.20)\nproject(${base})\n\nset(CMAKE_CXX_STANDARD ${d.std})\nset(CMAKE_CXX_STANDARD_REQUIRED ON)\nadd_compile_options(-Wall -Wextra -Wpedantic)\n\nfind_package(ament_cmake REQUIRED)\nfind_package(rclcpp REQUIRED)\nfind_package(geometry_msgs REQUIRED)\nfind_package(nav_msgs REQUIRED)\nfind_package(sensor_msgs REQUIRED)\nfind_package(tf2_ros REQUIRED)\n\nadd_executable(base src/base.cpp)\ntarget_include_directories(base PRIVATE include)\ntarget_link_libraries(base PUBLIC\n  rclcpp::rclcpp\n  tf2_ros::tf2_ros\n  \${geometry_msgs_TARGETS}\n  \${nav_msgs_TARGETS}\n  \${sensor_msgs_TARGETS})\ninstall(TARGETS base DESTINATION lib/\${PROJECT_NAME})\n\nif(BUILD_TESTING)\n  find_package(ament_cmake_gtest REQUIRED)\n  ament_add_gtest(test_wheels test/test_wheels.cpp)\n  target_include_directories(test_wheels PRIVATE include)\nendif()\n\nament_package()\n`;
    add(
      `${base}/package.xml`,
      pkgXml({
        name: base,
        desc: 'The base driver: takes /cmd_vel and tells where the robot is.',
        who,
        mail,
        type: 'ament_cmake',
        tool: 'ament_cmake',
        deps: ['rclcpp', 'geometry_msgs', 'nav_msgs', 'sensor_msgs', 'tf2_ros'],
        test: ['ament_cmake_gtest'],
      }),
    );
    add(`${base}/CMakeLists.txt`, cmake);
    add(
      `${base}/include/${base}/wheels.hpp`,
      `
// The arithmetic of two driven wheels. No ROS in here, so it is easy to test.
#pragma once

#include <algorithm>
#include <cmath>

namespace ${name}
{
struct Wheels { double left, right; };         // m/s
struct Motion { double v, w; };                // m/s, rad/s
struct Pose { double x = 0, y = 0, a = 0; };   // m, m, rad

inline Wheels to_wheels(Motion m, double track)
{
  return {m.v - m.w * track / 2, m.v + m.w * track / 2};
}

inline Motion to_robot(Wheels s, double track)
{
  return {(s.left + s.right) / 2, (s.right - s.left) / track};
}

// Slows both wheels by the same factor, so that the curve stays the same.
inline Wheels limit(Wheels s, double top)
{
  const double fastest = std::max(std::abs(s.left), std::abs(s.right));
  if (fastest <= top) return s;
  return {s.left * top / fastest, s.right * top / fastest};
}

inline Pose move(Pose p, Motion m, double dt)
{
  const double middle = p.a + m.w * dt / 2;
  return {p.x + m.v * std::cos(middle) * dt, p.y + m.v * std::sin(middle) * dt, p.a + m.w * dt};
}
}  // namespace ${name}
`,
    );
    add(
      `${base}/src/base.cpp`,
      `
// Base driver. Without hardware it pretends that the wheels do what they are told.
#include <chrono>
#include <cmath>
#include <memory>

#include "${base}/wheels.hpp"
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "geometry_msgs/msg/twist.hpp"
#include "nav_msgs/msg/odometry.hpp"
#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/joint_state.hpp"
#include "tf2_ros/transform_broadcaster.hpp"

using namespace ${name};
using std::chrono_literals::operator""ms;

class Base : public rclcpp::Node
{
public:
  Base() : Node("base"), tf_(*this)
  {
    track_ = declare_parameter("track", 0.30);          // distance of the wheels, m
    radius_ = declare_parameter("wheel_radius", 0.05);  // m
    top_ = declare_parameter("max_wheel_speed", 0.6);   // m/s
    timeout_ = declare_parameter("timeout", 0.5);       // s without a command
    heard_ = last_ = now();

    cmd_ = create_subscription<geometry_msgs::msg::Twist>(
      "cmd_vel", 1, [this](const geometry_msgs::msg::Twist & msg) {
        wish_ = {msg.linear.x, msg.angular.z};
        heard_ = now();
      });
    odom_ = create_publisher<nav_msgs::msg::Odometry>("odom", 10);
    joints_ = create_publisher<sensor_msgs::msg::JointState>("joint_states", 10);
    timer_ = create_timer(20ms, [this]() { step(); });
    RCLCPP_INFO(get_logger(), "base is ready, send me /cmd_vel");
  }

private:
  // Send the speeds to your motors here, and return what the encoders measure.
  Wheels drive_wheels(Wheels wish) { return wish; }

  void step()
  {
    const auto t = now();
    const double dt = (t - last_).seconds();
    last_ = t;
    const bool alone = (t - heard_).seconds() > timeout_;  // nobody is there: stop
    const Wheels wish = limit(to_wheels(alone ? Motion{0, 0} : wish_, track_), top_);
    const Wheels real = drive_wheels(wish);
    const Motion m = to_robot(real, track_);
    pose_ = move(pose_, m, dt);
    left_ += real.left / radius_ * dt;
    right_ += real.right / radius_ * dt;
    publish(t, m);
  }

  void publish(const rclcpp::Time & t, Motion m)
  {
    nav_msgs::msg::Odometry odom;
    odom.header.stamp = t;
    odom.header.frame_id = "odom";
    odom.child_frame_id = "base_link";
    odom.pose.pose.position.x = pose_.x;
    odom.pose.pose.position.y = pose_.y;
    odom.pose.pose.orientation.z = std::sin(pose_.a / 2);
    odom.pose.pose.orientation.w = std::cos(pose_.a / 2);
    odom.twist.twist.linear.x = m.v;
    odom.twist.twist.angular.z = m.w;
    odom_->publish(odom);

    geometry_msgs::msg::TransformStamped tf;
    tf.header = odom.header;
    tf.child_frame_id = "base_link";
    tf.transform.translation.x = pose_.x;
    tf.transform.translation.y = pose_.y;
    tf.transform.rotation = odom.pose.pose.orientation;
    tf_.sendTransform(tf);

    sensor_msgs::msg::JointState joints;
    joints.header.stamp = t;
    joints.name = {"wheel_left_joint", "wheel_right_joint"};
    joints.position = {left_, right_};
    joints_->publish(joints);
  }

  double track_, radius_, top_, timeout_;
  double left_ = 0, right_ = 0;
  Motion wish_{0, 0};
  Pose pose_;
  rclcpp::Time heard_, last_;
  rclcpp::Subscription<geometry_msgs::msg::Twist>::SharedPtr cmd_;
  rclcpp::Publisher<nav_msgs::msg::Odometry>::SharedPtr odom_;
  rclcpp::Publisher<sensor_msgs::msg::JointState>::SharedPtr joints_;
  rclcpp::TimerBase::SharedPtr timer_;
  tf2_ros::TransformBroadcaster tf_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Base>());
  rclcpp::shutdown();
}
`,
    );
    add(
      `${base}/test/test_wheels.cpp`,
      `
#include <gtest/gtest.h>

#include "${base}/wheels.hpp"

using namespace ${name};

TEST(Wheels, Straight)
{
  const auto s = to_wheels({0.4, 0.0}, 0.3);
  EXPECT_DOUBLE_EQ(s.left, 0.4);
  EXPECT_DOUBLE_EQ(s.right, 0.4);
}

TEST(Wheels, ThereAndBack)
{
  const auto m = to_robot(to_wheels({0.3, 0.8}, 0.3), 0.3);
  EXPECT_NEAR(m.v, 0.3, 1e-9);
  EXPECT_NEAR(m.w, 0.8, 1e-9);
}

TEST(Wheels, LimitKeepsTheCurve)
{
  const auto s = limit({0.5, 1.0}, 0.6);
  EXPECT_NEAR(s.right, 0.6, 1e-9);
  EXPECT_NEAR(s.left / s.right, 0.5, 1e-9);
}
`,
    );
  }
  // ---- the model ----
  add(
    `${name}_description/package.xml`,
    pkgXml({
      name: `${name}_description`,
      desc: 'The model of the robot.',
      who,
      mail,
      type: 'ament_cmake',
      tool: 'ament_cmake',
      exec: ['robot_state_publisher', 'xacro'],
    }),
  );
  add(`${name}_description/CMakeLists.txt`, share(`${name}_description`, ['urdf']));
  add(
    `${name}_description/urdf/${name}.urdf.xacro`,
    `
<?xml version="1.0"?>
<robot name="${name}" xmlns:xacro="http://www.ros.org/wiki/xacro">
  <!-- Measure your robot and change these numbers. All in metres. -->
  <xacro:property name="length" value="0.32"/>
  <xacro:property name="width" value="0.24"/>
  <xacro:property name="height" value="0.08"/>
  <xacro:property name="wheel_radius" value="0.05"/>
  <xacro:property name="wheel_width" value="0.03"/>
  <xacro:property name="track" value="0.30"/>

  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="dark"><color rgba="0.20 0.21 0.23 1"/></material>
  <material name="blue"><color rgba="0.27 0.69 0.93 1"/></material>

  <!-- base_link lies on the floor, between the wheels. -->
  <link name="base_link"/>

  <link name="body">
    <visual>
      <geometry><box size="\${length} \${width} \${height}"/></geometry>
      <material name="yellow"/>
    </visual>
    <collision><geometry><box size="\${length} \${width} \${height}"/></geometry></collision>
    <inertial>
      <mass value="2.0"/>
      <inertia ixx="\${2.0/12*(width**2+height**2)}" ixy="0" ixz="0" iyy="\${2.0/12*(length**2+height**2)}" iyz="0" izz="\${2.0/12*(length**2+width**2)}"/>
    </inertial>
  </link>
  <joint name="body_joint" type="fixed">
    <parent link="base_link"/><child link="body"/>
    <origin xyz="-0.05 0 \${wheel_radius + height/2}"/>
  </joint>

  <xacro:macro name="wheel" params="side y">
    <link name="wheel_\${side}">
      <visual>
        <origin rpy="\${pi/2} 0 0"/>
        <geometry><cylinder radius="\${wheel_radius}" length="\${wheel_width}"/></geometry>
        <material name="dark"/>
      </visual>
      <collision>
        <origin rpy="\${pi/2} 0 0"/>
        <geometry><cylinder radius="\${wheel_radius}" length="\${wheel_width}"/></geometry>
      </collision>
      <inertial>
        <mass value="0.15"/>
        <inertia ixx="\${0.15/12*(3*wheel_radius**2+wheel_width**2)}" ixy="0" ixz="0" iyy="\${0.15/2*wheel_radius**2}" iyz="0" izz="\${0.15/12*(3*wheel_radius**2+wheel_width**2)}"/>
      </inertial>
    </link>
    <joint name="wheel_\${side}_joint" type="continuous">
      <parent link="base_link"/><child link="wheel_\${side}"/>
      <origin xyz="0 \${y} \${wheel_radius}"/>
      <axis xyz="0 1 0"/>
    </joint>
  </xacro:macro>
  <xacro:wheel side="left" y="\${track/2}"/>
  <xacro:wheel side="right" y="\${-track/2}"/>

  <link name="laser">
    <visual>
      <geometry><cylinder radius="0.035" length="0.04"/></geometry>
      <material name="blue"/>
    </visual>
    <collision><geometry><cylinder radius="0.035" length="0.04"/></geometry></collision>
    <inertial>
      <mass value="0.12"/>
      <inertia ixx="5.3e-5" ixy="0" ixz="0" iyy="5.3e-5" iyz="0" izz="7.4e-5"/>
    </inertial>
  </link>
  <joint name="laser_joint" type="fixed">
    <parent link="body"/><child link="laser"/>
    <origin xyz="0.08 0 \${height/2 + 0.02}"/>
  </joint>
</robot>
`.replace(/^\n/, ''),
  );
  // ---- bringup ----
  add(
    `${name}_bringup/package.xml`,
    pkgXml({
      name: `${name}_bringup`,
      desc: 'Starts the whole robot.',
      who,
      mail,
      type: 'ament_cmake',
      tool: 'ament_cmake',
      exec: [base, `${name}_description`, 'launch', 'launch_ros', 'rviz2', 'teleop_twist_keyboard'],
    }),
  );
  add(`${name}_bringup/CMakeLists.txt`, share(`${name}_bringup`, ['launch', 'config']));
  add(
    `${name}_bringup/config/robot.yaml`,
    `# All numbers of the robot in one place.\nbase:\n  ros__parameters:\n    track: 0.30             # distance of the wheels, m\n    wheel_radius: 0.05      # m\n    max_wheel_speed: 0.6    # m/s\n    timeout: 0.5            # stop after this many seconds without a command\n`,
  );
  add(
    `${name}_bringup/config/robot.rviz`,
    `Panels:\n  - Class: rviz_common/Displays\n    Name: Displays\nVisualization Manager:\n  Class: ""\n  Displays:\n    - {Class: rviz_default_plugins/Grid, Name: Grid, Enabled: true}\n    - {Class: rviz_default_plugins/TF, Name: TF, Enabled: true, Marker Scale: 0.4}\n    - Class: rviz_default_plugins/RobotModel\n      Name: RobotModel\n      Enabled: true\n      Description Topic: {Value: /robot_description, Durability Policy: Transient Local, Reliability Policy: Reliable, History Policy: Keep Last, Depth: 1}\n    - Class: rviz_default_plugins/Odometry\n      Name: Odometry\n      Enabled: true\n      Keep: 50\n      Topic: {Value: /odom, Durability Policy: Volatile, Reliability Policy: Reliable, History Policy: Keep Last, Depth: 5}\n  Global Options: {Fixed Frame: odom, Frame Rate: 30}\n  Tools:\n    - {Class: rviz_default_plugins/MoveCamera}\n  Views:\n    Current: {Class: rviz_default_plugins/Orbit, Name: Orbit, Distance: 2.5, Pitch: 0.6, Yaw: 0.8}\n`,
  );
  add(
    `${name}_bringup/launch/robot.launch.py`,
    `
"""Starts the robot: the base driver, its model, and RViz if you want."""
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.conditions import IfCondition
from launch.substitutions import Command, LaunchConfiguration
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue


def generate_launch_description():
    here = get_package_share_directory('${name}_bringup')
    model = os.path.join(get_package_share_directory('${name}_description'), 'urdf', '${name}.urdf.xacro')

    return LaunchDescription([
        DeclareLaunchArgument('rviz', default_value='true', description='Open RViz as well'),
        Node(
            package='${base}', executable='base', output='screen',
            parameters=[os.path.join(here, 'config', 'robot.yaml')],
        ),
        Node(
            package='robot_state_publisher', executable='robot_state_publisher',
            parameters=[{'robot_description': ParameterValue(Command(['xacro ', model]), value_type=str)}],
        ),
        Node(
            package='rviz2', executable='rviz2',
            arguments=['-d', os.path.join(here, 'config', 'robot.rviz')],
            condition=IfCondition(LaunchConfiguration('rviz')),
        ),
    ])
`,
  );
  return [
    ...around({
      name,
      distro,
      pc: o.pc,
      launch,
      docker: o.docker !== false,
      ci: o.ci !== false,
      about: `A robot with two driven wheels. It works from the first minute, also without hardware: the base driver pretends that the wheels turn.\n\nDrive it from a second terminal:\n\n\`\`\`sh\nros2 run teleop_twist_keyboard teleop_twist_keyboard\n\`\`\`\n\n| Folder | What is in it |\n|---|---|\n| \`src/${base}\` | the base driver. Your motors go into \`drive_wheels\` |\n| \`src/${name}_description\` | the model of the robot. Put your measurements in |\n| \`src/${name}_bringup\` | the launch file and all settings |`,
    }),
    ...out,
  ];
}

// The packages that somebody made in a level, as a project for their computer.
export function takeHome(fs, { name = 'my_ros2_ws', distro = 'lyrical', pc = 'linux' } = {}) {
  const out = [];
  const skip = /\/(build|install|log|\.git|__pycache__)\//;
  // A workspace may have any name: it is a folder with packages in its folder src.
  const all = fs.files(fs.home).filter((p) => !skip.test(`${p}/`));
  const roots = new Set(all.map((p) => /^(.*?\/src)\/.*\/package\.xml$/.exec(p)?.[1]).filter(Boolean));
  for (const src of roots)
    for (const p of all)
      if (p.startsWith(`${src}/`))
        out.push({
          name: `${name}/src/${p.slice(src.length + 1)}`,
          data: String(fs.read(p)),
          exec: fs.node(p).x,
        });
  if (!out.length) return null;
  const pk = [...new Set(out.map((f) => /\/src\/([^/]+)\/package\.xml$/.exec(f.name)?.[1]).filter(Boolean))];
  return [
    ...around({
      name,
      distro,
      pc,
      launch: null,
      about: `The packages you wrote on NodeToRobot${pk.length ? `: ${pk.join(', ')}` : ''}.`,
    }),
    ...out,
  ];
}
