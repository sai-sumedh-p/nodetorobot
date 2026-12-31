# frames-py
## What you will build
The demo that everybody in ROS knows: you drive one turtle, and a second one follows it. A **broadcaster** tells tf2 where each turtle is. A **listener** asks tf2 where the first one is, seen from the second, and drives there.
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 learning_tf2_py --dependencies rclpy geometry_msgs tf2_ros turtlesim_msgs
@run 1 mkdir learning_tf2_py/launch
> In Humble and Jazzy, the types of turtlesim are in the package `turtlesim` itself. Write `turtlesim` in place of `turtlesim_msgs`, here and in the code.
## The broadcaster
It listens to the position of one turtle and sends it on as a frame. The parameter says which turtle, so the same program works for both.
@file ~/ros2_ws/src/learning_tf2_py/learning_tf2_py/turtle_tf2_broadcaster.py
```py
import math

import rclpy
from geometry_msgs.msg import TransformStamped
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from tf2_ros import TransformBroadcaster
from turtlesim_msgs.msg import Pose


class FramePublisher(Node):
    def __init__(self):
        super().__init__('turtle_tf2_frame_publisher')
        self.turtlename = self.declare_parameter('turtlename', 'turtle1').value
        self.broadcaster = TransformBroadcaster(self)
        self.create_subscription(Pose, f'/{self.turtlename}/pose', self.on_pose, 10)

    def on_pose(self, msg):
        t = TransformStamped()
        t.header.stamp = self.get_clock().now().to_msg()
        t.header.frame_id = 'world'
        t.child_frame_id = self.turtlename
        t.transform.translation.x = msg.x
        t.transform.translation.y = msg.y
        # An angle on the floor, written as a quaternion.
        t.transform.rotation.z = math.sin(msg.theta / 2)
        t.transform.rotation.w = math.cos(msg.theta / 2)
        self.broadcaster.sendTransform(t)


def main():
    rclpy.init()
    node = FramePublisher()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
## The listener
@file ~/ros2_ws/src/learning_tf2_py/learning_tf2_py/turtle_tf2_listener.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.time import Time
from tf2_ros import Buffer, TransformException, TransformListener
from turtlesim_msgs.srv import Spawn


class FrameListener(Node):
    def __init__(self):
        super().__init__('turtle_tf2_frame_listener')
        self.target = self.declare_parameter('target_frame', 'turtle1').value
        self.buffer = Buffer()
        self.listener = TransformListener(self.buffer, self)
        self.publisher = self.create_publisher(Twist, 'turtle2/cmd_vel', 1)

        # Ask turtlesim for the second turtle.
        spawner = self.create_client(Spawn, 'spawn')
        spawner.wait_for_service()
        spawner.call_async(Spawn.Request(name='turtle2', x=4.0, y=2.0, theta=0.0))
        self.create_timer(0.1, self.on_timer)

    def on_timer(self):
        try:
            # Where is the target, seen from turtle2? Time() means: the newest you know.
            t = self.buffer.lookup_transform('turtle2', self.target, Time())
        except TransformException as e:
            self.get_logger().info(f'Not yet: {e}', throttle_duration_sec=1.0)
            return
        x, y = t.transform.translation.x, t.transform.translation.y
        msg = Twist()
        msg.angular.z = 1.0 * math.atan2(y, x)
        msg.linear.x = 0.5 * math.hypot(x, y)
        self.publisher.publish(msg)


def main():
    rclpy.init()
    node = FrameListener()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
## One launch file for all four programs
@file ~/ros2_ws/src/learning_tf2_py/launch/turtle_tf2_demo.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node', name='sim'),
        Node(package='learning_tf2_py', executable='turtle_tf2_broadcaster',
             name='broadcaster1', parameters=[{'turtlename': 'turtle1'}]),
        Node(package='learning_tf2_py', executable='turtle_tf2_broadcaster',
             name='broadcaster2', parameters=[{'turtlename': 'turtle2'}]),
        Node(package='learning_tf2_py', executable='turtle_tf2_listener',
             name='listener', parameters=[{'target_frame': 'turtle1'}]),
    ])
```
## setup.py: two programs and the launch folder
@add ~/ros2_ws/src/learning_tf2_py/setup.py after from setuptools import find_packages, setup
```py
import os
from glob import glob
```
@add ~/ros2_ws/src/learning_tf2_py/setup.py after ('share/' + package_name, ['package.xml']),
```py
        (os.path.join('share', package_name, 'launch'), glob('launch/*')),
```
@add ~/ros2_ws/src/learning_tf2_py/setup.py after 'console_scripts': [
```py
            'turtle_tf2_broadcaster = learning_tf2_py.turtle_tf2_broadcaster:main',
            'turtle_tf2_listener = learning_tf2_py.turtle_tf2_listener:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select learning_tf2_py
@see 1 package finished
@run 1 source install/setup.bash
## Run it, and drive
@run 1 ros2 launch learning_tf2_py turtle_tf2_demo.launch.py
@see process started with pid
@run 2 ros2 run tf2_ros tf2_echo turtle2 turtle1
@see Translation
@run 3 ros2 run turtlesim turtle_teleop_key
Click into the third terminal and drive with the arrow keys. The second turtle comes after you.

# frames-cpp
## What you will build
The demo that everybody in ROS knows: you drive one turtle, and a second one follows it. A **broadcaster** tells tf2 where each turtle is. A **listener** asks tf2 where the first one is, seen from the second, and drives there.
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 learning_tf2_cpp --dependencies rclcpp geometry_msgs tf2 tf2_ros turtlesim_msgs
@run 1 mkdir learning_tf2_cpp/launch
> In Humble and Jazzy, the types of turtlesim are in the package `turtlesim` itself. Write `turtlesim` in place of `turtlesim_msgs`, here and in the code. In Humble, the headers of tf2_ros end with `.h` and not with `.hpp`.
## The broadcaster
It listens to the position of one turtle and sends it on as a frame. The parameter says which turtle, so the same program works for both.
@file ~/ros2_ws/src/learning_tf2_cpp/src/turtle_tf2_broadcaster.cpp
```cpp
#include <cmath>
#include <memory>
#include <string>

#include "geometry_msgs/msg/transform_stamped.hpp"
#include "rclcpp/rclcpp.hpp"
#include "tf2_ros/transform_broadcaster.hpp"
#include "turtlesim_msgs/msg/pose.hpp"

class FramePublisher : public rclcpp::Node
{
public:
  FramePublisher() : Node("turtle_tf2_frame_publisher")
  {
    turtlename_ = declare_parameter("turtlename", "turtle1");
    broadcaster_ = std::make_unique<tf2_ros::TransformBroadcaster>(*this);
    subscription_ = create_subscription<turtlesim_msgs::msg::Pose>(
      "/" + turtlename_ + "/pose", 10,
      [this](const turtlesim_msgs::msg::Pose & msg) { on_pose(msg); });
  }

private:
  void on_pose(const turtlesim_msgs::msg::Pose & msg)
  {
    geometry_msgs::msg::TransformStamped t;
    t.header.stamp = get_clock()->now();
    t.header.frame_id = "world";
    t.child_frame_id = turtlename_;
    t.transform.translation.x = msg.x;
    t.transform.translation.y = msg.y;
    // An angle on the floor, written as a quaternion.
    t.transform.rotation.z = std::sin(msg.theta / 2.0);
    t.transform.rotation.w = std::cos(msg.theta / 2.0);
    broadcaster_->sendTransform(t);
  }

  std::string turtlename_;
  std::unique_ptr<tf2_ros::TransformBroadcaster> broadcaster_;
  rclcpp::Subscription<turtlesim_msgs::msg::Pose>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<FramePublisher>());
  rclcpp::shutdown();
  return 0;
}
```
## The listener
@file ~/ros2_ws/src/learning_tf2_cpp/src/turtle_tf2_listener.cpp
```cpp
#include <chrono>
#include <cmath>
#include <memory>
#include <string>

#include "geometry_msgs/msg/twist.hpp"
#include "rclcpp/rclcpp.hpp"
#include "tf2/exceptions.hpp"
#include "tf2_ros/buffer.hpp"
#include "tf2_ros/transform_listener.hpp"
#include "turtlesim_msgs/srv/spawn.hpp"

using namespace std::chrono_literals;
using turtlesim_msgs::srv::Spawn;

class FrameListener : public rclcpp::Node
{
public:
  FrameListener() : Node("turtle_tf2_frame_listener"), buffer_(get_clock()), listener_(buffer_)
  {
    target_ = declare_parameter("target_frame", "turtle1");
    publisher_ = create_publisher<geometry_msgs::msg::Twist>("turtle2/cmd_vel", 1);

    // Ask turtlesim for the second turtle.
    spawner_ = create_client<Spawn>("spawn");
    spawner_->wait_for_service();
    auto request = std::make_shared<Spawn::Request>();
    request->name = "turtle2";
    request->x = 4.0;
    request->y = 2.0;
    spawner_->async_send_request(request);
    timer_ = create_wall_timer(100ms, [this]() { on_timer(); });
  }

private:
  void on_timer()
  {
    geometry_msgs::msg::TransformStamped t;
    try {
      // Where is the target, seen from turtle2? TimePointZero means: the newest you know.
      t = buffer_.lookupTransform("turtle2", target_, tf2::TimePointZero);
    } catch (const tf2::TransformException & e) {
      RCLCPP_INFO_THROTTLE(get_logger(), *get_clock(), 1000, "Not yet: %s", e.what());
      return;
    }
    const auto & p = t.transform.translation;
    geometry_msgs::msg::Twist msg;
    msg.angular.z = 1.0 * std::atan2(p.y, p.x);
    msg.linear.x = 0.5 * std::hypot(p.x, p.y);
    publisher_->publish(msg);
  }

  std::string target_;
  tf2_ros::Buffer buffer_;
  tf2_ros::TransformListener listener_;
  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr publisher_;
  rclcpp::Client<Spawn>::SharedPtr spawner_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<FrameListener>());
  rclcpp::shutdown();
  return 0;
}
```
## One launch file for all four programs
@file ~/ros2_ws/src/learning_tf2_cpp/launch/turtle_tf2_demo.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node', name='sim'),
        Node(package='learning_tf2_cpp', executable='turtle_tf2_broadcaster',
             name='broadcaster1', parameters=[{'turtlename': 'turtle1'}]),
        Node(package='learning_tf2_cpp', executable='turtle_tf2_broadcaster',
             name='broadcaster2', parameters=[{'turtlename': 'turtle2'}]),
        Node(package='learning_tf2_cpp', executable='turtle_tf2_listener',
             name='listener', parameters=[{'target_frame': 'turtle1'}]),
    ])
```
## CMakeLists.txt: two programs and the launch folder
@add ~/ros2_ws/src/learning_tf2_cpp/CMakeLists.txt after find_package(turtlesim_msgs REQUIRED)
```cmake

add_executable(turtle_tf2_broadcaster src/turtle_tf2_broadcaster.cpp)
target_link_libraries(turtle_tf2_broadcaster PUBLIC
  rclcpp::rclcpp geometry_msgs::geometry_msgs tf2_ros::tf2_ros turtlesim_msgs::turtlesim_msgs)

add_executable(turtle_tf2_listener src/turtle_tf2_listener.cpp)
target_link_libraries(turtle_tf2_listener PUBLIC
  rclcpp::rclcpp geometry_msgs::geometry_msgs tf2::tf2 tf2_ros::tf2_ros turtlesim_msgs::turtlesim_msgs)

install(TARGETS turtle_tf2_broadcaster turtle_tf2_listener
  DESTINATION lib/${PROJECT_NAME})

install(DIRECTORY launch
  DESTINATION share/${PROJECT_NAME})
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select learning_tf2_cpp
@see 1 package finished
@run 1 source install/setup.bash
## Run it, and drive
@run 1 ros2 launch learning_tf2_cpp turtle_tf2_demo.launch.py
@see process started with pid
@run 2 ros2 run tf2_ros tf2_echo turtle2 turtle1
@see Translation
@run 3 ros2 run turtlesim turtle_teleop_key
Click into the third terminal and drive with the arrow keys. The second turtle comes after you.
