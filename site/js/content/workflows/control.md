# control-py
## Ask for angles, then measure them
Send a position to each joint. The controller reads the numbers in joint order. The joint state broadcaster reports where the arm actually went.

**Status: the shared steps and the Jazzy ending ran on the real ROS 2 Jazzy on 2 January 2027.** Use a fresh workspace and simulated arms only. Follow the common steps, then choose one ending. On ROS 2 Jazzy, source ROS in each terminal.

The [ros2_control RRBot demo](https://control.ros.org/jazzy/doc/ros2_control_demos/example_1/doc/userdoc.html) ([example 1, Apache-2.0](https://github.com/ros-controls/ros2_control_demos/tree/jazzy/example_1)) sends two joint positions. Here you write your own Python publisher. Kit has a third joint, so the `kit` parameter adds one angle.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 arm_targets_py --dependencies rclpy
## Write the node
In Files, make `hold_pose.py` inside `arm_targets_py/arm_targets_py`.
@file ~/ros2_ws/src/arm_targets_py/arm_targets_py/hold_pose.py
```py
import rclpy
from rclpy.node import Node
from std_msgs.msg import Float64MultiArray


def main():
    rclpy.init()
    node = Node('arm_targets')
    kit = node.declare_parameter('kit', False).value
    output = node.create_publisher(Float64MultiArray, 'targets', 10)
    angles = [0.6, -0.4]
    if kit:
        angles.append(0.8)

    def send():
        output.publish(Float64MultiArray(data=angles))
        node.get_logger().info('Sent joint targets')

    node.create_timer(0.5, send)
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
```
## Register the program
Every half second the node publishes the same angles in radians. `Float64MultiArray` comes from `std_msgs`. List that package beside the client library in `package.xml`.
@add ~/ros2_ws/src/arm_targets_py/package.xml after <license>Apache-2.0</license>
```xml
  <depend>std_msgs</depend>
```
Add this entry in `setup.py` so `ros2 run` can find `main`.
@add ~/ros2_ws/src/arm_targets_py/setup.py after 'console_scripts': [
```py
            'hold_pose = arm_targets_py.hold_pose:main',
```
## Install dependencies and build
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select arm_targets_py
@see 1 package finished
@run 1 source install/setup.bash
## In the simulator only
Launch Kit's arm in terminal 2. In terminal 3, give `jog_controller` control of the joints. Leave the trajectory controller off because it would need the same joints. Wait for the second activation message. The first only tells you the broadcaster is ready.
@run 2 ros2 launch kit_arm arm.launch.py
@run 3 ros2 run controller_manager spawner joint_state_broadcaster jog_controller
@see Configured and activated jog_controller
@run 3 ros2 control list_controllers
@see jog_controller
@see active
The name `targets` belongs to our program. The remapping after `-r` connects it to the controller's input.
@run 1 ros2 run arm_targets_py hold_pose --ros-args -p kit:=true -r targets:=/jog_controller/commands
@see Sent joint targets
First check the command. Give the joints a second to move, then check the measured angles.
@run 3 ros2 topic echo /jog_controller/commands --once
@see 0.8
@run 3 sleep 1
@run 3 ros2 topic echo /joint_states --once
@see shoulder_pan_joint
@see elbow_joint
@see 0.6
@see -0.4
@see 0.8
The first three angles are pan, lift and elbow. The fourth reading belongs to the gripper. We left it alone. Press Ctrl+C in terminals 1 and 2. You can skip the last step.
## On ROS 2 Jazzy only
The site has Kit's arm in place of RRBot. On Ubuntu with Git and ROS 2 Jazzy, build the [official demo](https://control.ros.org/jazzy/doc/ros2_control_demos/doc/index.html) in terminal 2. Use a fresh workspace or skip the clone if you already have the sources.
@real 2 cd ~/ros2_ws
@real 2 git clone --depth 1 -b jazzy https://github.com/ros-controls/ros2_control_demos.git src/ros2_control_demos
@real 2 rosdep install --from-paths src --ignore-src -y
@real 2 colcon build --packages-up-to ros2_control_demo_example_1
@real 2 source install/setup.bash
@real 2 ros2 launch ros2_control_demo_example_1 rrbot.launch.py gui:=false
Check that `forward_position_controller` is active. Leave `kit` at its default so RRBot gets exactly two angles.
@real 3 ros2 control list_controllers
@see forward_position_controller
@real 1 ros2 run arm_targets_py hold_pose --ros-args -r targets:=/forward_position_controller/commands
@see Sent joint targets
@real 3 ros2 topic echo /joint_states --once
@see joint1
@see joint2
The first reading is still far from the target. This demo arm moves slowly on purpose. Wait half a minute and read again.
@real 3 sleep 30
@real 3 ros2 topic echo /joint_states --once
@see position
Now the positions are close to 0.6 and -0.4 radians. If nothing moves, check the controller name and count the numbers in `data`. Stop the publisher and the launch with Ctrl+C.

# control-cpp
## Ask for angles, then measure them
Send a position to each joint. The controller reads the numbers in joint order. The joint state broadcaster reports where the arm actually went.

**Status: the shared steps and the Jazzy ending ran on the real ROS 2 Jazzy on 2 January 2027.** Use a fresh workspace and simulated arms only. Follow the common steps, then choose one ending. On ROS 2 Jazzy, source ROS in each terminal.

The [ros2_control RRBot demo](https://control.ros.org/jazzy/doc/ros2_control_demos/example_1/doc/userdoc.html) ([example 1, Apache-2.0](https://github.com/ros-controls/ros2_control_demos/tree/jazzy/example_1)) sends two joint positions. Here you write your own C++ publisher. Kit has a third joint, so the `kit` parameter adds one angle.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 arm_targets_cpp --dependencies rclcpp
## Write the node
In Files, make `hold_pose.cpp` inside `arm_targets_cpp/src`.
@file ~/ros2_ws/src/arm_targets_cpp/src/hold_pose.cpp
```cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/float64_multi_array.hpp"

int main(int argc, char ** argv)
{
  using Angles = std_msgs::msg::Float64MultiArray;
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("arm_targets");
  auto output = node->create_publisher<Angles>("targets", 10);
  Angles target;
  target.data = {0.6, -0.4};
  if (node->declare_parameter<bool>("kit", false)) {
    target.data.push_back(0.8);
  }
  auto timer = node->create_wall_timer(std::chrono::milliseconds(500), [node, output, target]() {
    output->publish(target);
    RCLCPP_INFO(node->get_logger(), "Sent joint targets");
  });
  rclcpp::spin(node);
  rclcpp::shutdown();
  return 0;
}
```
## Register the program
Every half second the node publishes the same angles in radians. `Float64MultiArray` comes from `std_msgs`. List that package beside the client library in `package.xml`.
@add ~/ros2_ws/src/arm_targets_cpp/package.xml after <license>Apache-2.0</license>
```xml
  <depend>std_msgs</depend>
```
In `CMakeLists.txt`, tell the compiler what to link and where to install the program.
@add ~/ros2_ws/src/arm_targets_cpp/CMakeLists.txt after find_package(rclcpp REQUIRED)
```cmake
find_package(std_msgs REQUIRED)
add_executable(hold_pose src/hold_pose.cpp)
target_link_libraries(hold_pose PUBLIC rclcpp::rclcpp ${std_msgs_TARGETS})
install(TARGETS hold_pose DESTINATION lib/${PROJECT_NAME})
```
## Install dependencies and build
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select arm_targets_cpp
@see 1 package finished
@run 1 source install/setup.bash
## In the simulator only
Launch Kit's arm in terminal 2. In terminal 3, give `jog_controller` control of the joints. Leave the trajectory controller off because it would need the same joints. Wait for the second activation message. The first only tells you the broadcaster is ready.
@run 2 ros2 launch kit_arm arm.launch.py
@run 3 ros2 run controller_manager spawner joint_state_broadcaster jog_controller
@see Configured and activated jog_controller
@run 3 ros2 control list_controllers
@see jog_controller
@see active
The name `targets` belongs to our program. The remapping after `-r` connects it to the controller's input.
@run 1 ros2 run arm_targets_cpp hold_pose --ros-args -p kit:=true -r targets:=/jog_controller/commands
@see Sent joint targets
First check the command. Give the joints a second to move, then check the measured angles.
@run 3 ros2 topic echo /jog_controller/commands --once
@see 0.8
@run 3 sleep 1
@run 3 ros2 topic echo /joint_states --once
@see shoulder_pan_joint
@see elbow_joint
@see 0.6
@see -0.4
@see 0.8
The first three angles are pan, lift and elbow. The fourth reading belongs to the gripper. We left it alone. Press Ctrl+C in terminals 1 and 2. You can skip the last step.
## On ROS 2 Jazzy only
The site has Kit's arm in place of RRBot. On Ubuntu with Git and ROS 2 Jazzy, build the [official demo](https://control.ros.org/jazzy/doc/ros2_control_demos/doc/index.html) in terminal 2. Use a fresh workspace or skip the clone if you already have the sources.
@real 2 cd ~/ros2_ws
@real 2 git clone --depth 1 -b jazzy https://github.com/ros-controls/ros2_control_demos.git src/ros2_control_demos
@real 2 rosdep install --from-paths src --ignore-src -y
@real 2 colcon build --packages-up-to ros2_control_demo_example_1
@real 2 source install/setup.bash
@real 2 ros2 launch ros2_control_demo_example_1 rrbot.launch.py gui:=false
Check that `forward_position_controller` is active. Leave `kit` at its default so RRBot gets exactly two angles.
@real 3 ros2 control list_controllers
@see forward_position_controller
@real 1 ros2 run arm_targets_cpp hold_pose --ros-args -r targets:=/forward_position_controller/commands
@see Sent joint targets
@real 3 ros2 topic echo /joint_states --once
@see joint1
@see joint2
The first reading is still far from the target. This demo arm moves slowly on purpose. Wait half a minute and read again.
@real 3 sleep 30
@real 3 ros2 topic echo /joint_states --once
@see position
Now the positions are close to 0.6 and -0.4 radians. If nothing moves, check the controller name and count the numbers in `data`. Stop the publisher and the launch with Ctrl+C.
