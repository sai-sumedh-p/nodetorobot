// node tests/workbench.mjs assignments. The only writes are through the browser UI.
// The VFS, terminal log and graph taps below are read-only test probes.
import assert from 'node:assert/strict';

const python = (service) => `import rclpy
from rclpy.node import Node
from geometry_msgs.msg import Twist
${service ? 'from motion_interfaces.srv import SetSpeed' : ''}

class Driver(Node):
    def __init__(self):
        super().__init__('driver')
        self.speed = 0.5
        self.turn = 1.0
        self.sender = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.drive)
${
  service
    ? `        self.create_service(SetSpeed, '/set_speed', self.change)

    def change(self, req, res):
        self.speed = req.speed
        self.turn = req.turn
        res.applied = self.speed
        return res
`
    : ''
}
    def drive(self):
        msg = Twist()
        msg.linear.x = self.speed
        msg.angular.z = self.turn
        self.sender.publish(msg)

def main():
    rclpy.init()
    rclpy.spin(Driver())
`;
const listener = `import rclpy
from rclpy.node import Node
from turtlesim_msgs.msg import Pose

def main():
    rclpy.init()
    node = Node('reader')
    def show(msg):
        print(f'speed {msg.linear_velocity:.2f}', flush=True)
    node.create_subscription(Pose, '/turtle1/pose', show, 10)
    rclpy.spin(node)
`;
const cpp = (publisher) => `#include <chrono>
#include <memory>
#include "rclcpp/rclcpp.hpp"
#include "${publisher ? 'geometry_msgs/msg/twist.hpp' : 'turtlesim_msgs/msg/pose.hpp'}"

int main(int argc, char **argv) {
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("${publisher ? 'driver' : 'reader'}");
${
  publisher
    ? `  using geometry_msgs::msg::Twist;
  auto pub = node->create_publisher<Twist>("/turtle1/cmd_vel", 10);
  auto timer = node->create_wall_timer(std::chrono::milliseconds(100), [pub]() {
    Twist msg;
    msg.linear.x = 0.5;
    msg.angular.z = 1.0;
    pub->publish(msg);
  });`
    : `  using turtlesim_msgs::msg::Pose;
  auto sub = node->create_subscription<Pose>("/turtle1/pose", 10,
    [node](Pose::ConstSharedPtr msg) {
      RCLCPP_INFO(node->get_logger(), "speed %.2f", msg->linear_velocity);
    });`
}
  rclcpp::spin(node);
  rclcpp::shutdown();
  return 0;
}
`;
const cmake = `cmake_minimum_required(VERSION 3.20)
project(motion)
find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)
find_package(geometry_msgs REQUIRED)
find_package(turtlesim_msgs REQUIRED)
add_executable(driver src/publisher.cpp)
target_link_libraries(driver PUBLIC rclcpp::rclcpp geometry_msgs::geometry_msgs)
add_executable(reader src/subscriber.cpp)
target_link_libraries(reader PUBLIC rclcpp::rclcpp turtlesim_msgs::turtlesim_msgs)
install(TARGETS driver reader DESTINATION lib/\${PROJECT_NAME})
ament_package()
`;
const iface = `cmake_minimum_required(VERSION 3.20)
project(motion_interfaces)
find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)
rosidl_generate_interfaces(\${PROJECT_NAME} "srv/SetSpeed.srv")
ament_package()
`;

export async function check({ fresh, work, assigned, tasks }) {
  for (const task of tasks || process.env.ASSIGNMENT?.split(',') || ['python', 'cpp', 'service']) {
    const p = await (assigned ? fresh(task) : fresh());
    p.setDefaultTimeout(35000);
    const isCpp = task === 'cpp',
      service = task === 'service';
    console.log('Starting', task);
    try {
      const { $, btn, term, edit, enterName, read } = await work(p);
      if (!assigned) await btn('Dismiss tip').click();
      assert(!/\bfalse\b/.test(await $('.term-zone .strip').innerText()));
      const log = async (i) =>
        p.evaluate((i) => {
          const { out, code } = document.querySelector('.bench').bench.S.ttys[i].log.at(-1);
          return { out, code };
        }, i);
      const send = async (i, command, wait = false) => {
        while ((await $('.term-tab').count()) <= i) await btn('Open another terminal').click();
        await $('.term-tab .tab').nth(i).click();
        const t = $('.term-grid > .term').nth(i);
        await t.locator('.xterm-screen').click();
        await p.keyboard.insertText(command);
        await p.keyboard.press('Enter');
        await p.waitForFunction(
          ({ i, command, wait }) => {
            const t = document.querySelector('.bench').bench.S.ttys[i];
            return t.log.at(-1)?.line === command && (!wait || !t.busy);
          },
          { i, command, wait },
          { timeout: 150000 },
        );
        const e = await log(i);
        if (wait) assert.equal(e.code, 0, e.out.slice(-1500));
        console.log('terminal', i + 1, command, wait ? 'exit 0' : 'started');
        return e.out;
      };
      const path = (part) => 'ws/src/' + part;
      const create = async (part, source) => {
        if (!(await $('.files-tree').isVisible())) await btn('Show or hide the file list').click();
        await $('.file-tools').getByText('New file').click();
        await enterName('~/' + path(part));
        await edit(source);
        assert.equal(await read(path(part)), source);
      };
      const change = async (part, source) => {
        if (!(await $('.files-tree').isVisible())) await btn('Show or hide the file list').click();
        await $('.file-row[data-path="/home/kit/' + path(part) + '"]').click();
        await edit(source);
        assert.equal(await read(path(part)), source);
      };
      await send(0, 'mkdir -p ~/ws/src && cd ~/ws/src', true);
      if (service)
        await send(
          0,
          'ros2 pkg create --build-type ament_cmake --license Apache-2.0 motion_interfaces',
          true,
        );
      await send(
        0,
        'ros2 pkg create --build-type ' +
          (isCpp ? 'ament_cmake' : 'ament_python') +
          ' --license Apache-2.0 motion --dependencies ' +
          (isCpp ? 'rclcpp' : 'rclpy') +
          ' geometry_msgs turtlesim_msgs' +
          (service ? ' motion_interfaces' : ''),
        true,
      );
      if (!(await $('.workspace-files').isVisible())) await btn('Files').click();
      if (service) {
        await create(
          'motion_interfaces/srv/SetSpeed.srv',
          'float64 speed\nfloat64 turn\n---\nfloat64 applied\n',
        );
        await change('motion_interfaces/CMakeLists.txt', iface);
        const file = 'motion_interfaces/package.xml';
        await change(
          file,
          (await read(path(file))).replace(
            '<export>',
            `<buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>
  <export>`,
          ),
        );
      }
      const code = isCpp ? cpp(true) : python(service);
      const file = isCpp ? 'motion/src/publisher.cpp' : 'motion/motion/publisher.py';
      await create(file, code);
      await create(
        isCpp ? 'motion/src/subscriber.cpp' : 'motion/motion/subscriber.py',
        isCpp ? cpp(false) : listener,
      );
      if (isCpp) await change('motion/CMakeLists.txt', cmake);
      else {
        const setup = await read(path('motion/setup.py'));
        const updated = setup.replace(
          "'console_scripts': [",
          `'console_scripts': [
            'driver = motion.publisher:main',
            'reader = motion.subscriber:main',`,
        );
        assert.notEqual(updated, setup);
        await change('motion/setup.py', updated);
      }
      console.log('Files saved publisher, subscriber and package registration', task);
      const build = 'cd ~/ws && colcon build && source install/setup.bash';
      const launch = 'cd ~/ws && source install/setup.bash && ros2 run motion ';
      await send(0, build, true);
      await send(0, 'ros2 run turtlesim turtlesim_node');
      await $('.turtle-win canvas:visible').waitFor();
      await p.evaluate(() => {
        const sys = document.querySelector('.bench').bench.sys;
        window.probe = { poses: [], twists: [] };
        sys.graph.tap('/turtle1/cmd_vel', (m, pub) =>
          window.probe.twists.push([m.linear.x, m.angular.z, pub.type]),
        );
        sys.graph.tap('/turtle1/pose', (m) =>
          window.probe.poses.push([sys.sched.now, m.x, m.y, m.theta, m.linear_velocity, m.angular_velocity]),
        );
      });
      await send(1, launch + 'reader');
      await send(2, launch + 'driver');
      const measure = async (speed, turn) => {
        await p.waitForFunction(
          ({ speed, turn }) => {
            const terms = document.querySelector('.bench').bench.S.ttys;
            const ok = window.probe.poses.filter((r) => r[4] === speed && r[5] === turn);
            return (
              !terms[1].busy ||
              !terms[2].busy ||
              (ok.length > 15 &&
                ok.at(-1)[0] - ok[0][0] >= 600 &&
                terms[1].log.at(-1).out.includes('speed ' + speed.toFixed(2)))
            );
          },
          { speed, turn },
          { timeout: 80000 },
        );
        const { poses, twists } = await p.evaluate(() => window.probe);
        assert((await log(1)).out.includes('speed ' + speed.toFixed(2)), 'subscriber output');
        assert(
          twists.some(([v, w, t]) => v === speed && w === turn && t === 'geometry_msgs/msg/Twist'),
          'Twist received',
        );
        const points = poses.filter((r) => r[4] === speed && r[5] === turn);
        const dt = (points.at(-1)[0] - points[0][0]) / 1000;
        let travel = 0,
          angle = 0;
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i];
          travel += Math.hypot(b[1] - a[1], b[2] - a[2]);
          angle += Math.atan2(Math.sin(b[3] - a[3]), Math.cos(b[3] - a[3]));
        }
        console.log(
          task,
          'observed',
          points.length,
          'poses over',
          dt,
          's, travel/s',
          travel / dt,
          'turn/s',
          angle / dt,
          'subscriber speed',
          speed.toFixed(2),
        );
        assert(dt >= 0.6 && Math.abs(travel / dt - speed) < 0.04 && Math.abs(angle / dt - turn) < 0.04);
      };
      await measure(0.5, 1);
      if (service) {
        const response = await send(
          3,
          'cd ~/ws && source install/setup.bash && ros2 service call /set_speed motion_interfaces/srv/SetSpeed "{speed: 1.0, turn: 0.5}"',
          true,
        );
        console.log('service response', response.slice(-240));
        assert.match(response, /applied[:=] ?1/);
      } else {
        await $('.term-tab .tab').nth(2).click();
        await p.keyboard.press('Control+c');
        await p.waitForFunction(() => !document.querySelector('.bench').bench.S.ttys[2].busy);
        if (!(await $('.workspace-files').isVisible())) await btn('Files').click();
        await change(
          file,
          code
            .replace('= 0.5', '= 1.0')
            .replace(
              isCpp ? 'angular.z = 1.0' : 'self.turn = 1.0',
              isCpp ? 'angular.z = 0.5' : 'self.turn = 0.5',
            ),
        );
        await send(2, build, true);
        await send(2, launch + 'driver');
      }
      await measure(1, 0.5);
      await $('.term-tab .tab').nth(1).click();
      if (assigned) await assigned(p, task);
      else await p.screenshot({ path: 'pictures/assignment-' + task + '-1366-light.png' });
      console.log('PASS', task);
    } catch (e) {
      console.log(
        await p.evaluate(() =>
          document.querySelector('.bench')?.bench.S.ttys.map((t) => [t.title, t.log.at(-1)?.out.slice(-750)]),
        ),
      );
      await p.screenshot({
        path: 'evidence/' + (assigned ? 'd-example-' : 'assignment-') + task + '-failure.png',
      });
      throw e;
    } finally {
      await p.context().close();
    }
  }
}
