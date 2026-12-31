# testing-py
## A package with something to test
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 safe_drive_py --dependencies rclpy std_msgs
## Thinking and talking, apart
The calculation is a plain function without any ROS in it. It is easy to test.
@file ~/ros2_ws/src/safe_drive_py/safe_drive_py/safe.py
```py
def safe_speed(distance):
    """How fast may the robot drive, with an obstacle this far away?"""
    if distance < 0.3:
        return 0.0
    return min(0.5, (distance - 0.3) * 0.8)
```
The node only carries messages to it and back.
@file ~/ros2_ws/src/safe_drive_py/safe_drive_py/safe_node.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from safe_drive_py.safe import safe_speed
from std_msgs.msg import Float64


class SafeNode(Node):
    def __init__(self):
        super().__init__('safe_node')
        self.publisher = self.create_publisher(Float64, 'speed', 10)
        self.create_subscription(Float64, 'distance', self.on_distance, 10)

    def on_distance(self, msg):
        self.publisher.publish(Float64(data=safe_speed(msg.data)))


def main():
    rclpy.init()
    node = SafeNode()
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
@add ~/ros2_ws/src/safe_drive_py/setup.py after 'console_scripts': [
```py
            'safe_node = safe_drive_py.safe_node:main',
```
## Test the function
In the folder `test`. The name of the file and of every function has to begin with `test_`.
@file ~/ros2_ws/src/safe_drive_py/test/test_safe_speed.py
```py
import math

import pytest
from safe_drive_py.safe import safe_speed


def test_free_way():
    assert safe_speed(2.0) == pytest.approx(0.5)


def test_wall_in_front():
    assert safe_speed(0.2) == 0.0


def test_broken_sensor():
    assert safe_speed(math.nan) == 0.0
```
## Test the node
The test starts the node, and a helper that sends a distance and listens for the speed. It waits for the answer, but not longer than five seconds.
@file ~/ros2_ws/src/safe_drive_py/test/test_safe_node.py
```py
import time

import rclpy
from rclpy.executors import SingleThreadedExecutor
from safe_drive_py.safe_node import SafeNode
from std_msgs.msg import Float64


def test_node_answers():
    rclpy.init()
    node = SafeNode()
    helper = rclpy.create_node('helper')
    got = []
    helper.create_subscription(Float64, 'speed', lambda msg: got.append(msg.data), 10)
    publisher = helper.create_publisher(Float64, 'distance', 10)
    executor = SingleThreadedExecutor()
    executor.add_node(node)
    executor.add_node(helper)
    try:
        end = time.time() + 5.0
        while not got and time.time() < end:
            publisher.publish(Float64(data=0.1))
            executor.spin_once(timeout_sec=0.1)
        assert got and got[0] == 0.0
    finally:
        helper.destroy_node()
        node.destroy_node()
        rclpy.shutdown()
```
## Build, test, read
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select safe_drive_py
@see 1 package finished
@run 1 source install/setup.bash
`-k safe` runs only your own tests. Without it, colcon also checks the style of your code.
@run 1 colcon test --packages-select safe_drive_py --pytest-args -k safe
@run 1 colcon test-result --verbose
@see test_broken_sensor
@see 1 failure
One test fails, and it has found a real bug: a laser sends `nan` when it sees nothing, and then this robot would drive at full speed.
## Repair it, and test again
@file ~/ros2_ws/src/safe_drive_py/safe_drive_py/safe.py
```py
import math


def safe_speed(distance):
    """How fast may the robot drive, with an obstacle this far away?"""
    if math.isnan(distance) or distance < 0.3:
        return 0.0
    return min(0.5, (distance - 0.3) * 0.8)
```
@run 1 colcon build --packages-select safe_drive_py
@see 1 package finished
@run 1 colcon test --packages-select safe_drive_py --pytest-args -k safe
@run 1 colcon test-result --verbose
@see 0 failures
Run the tests before every commit. Better still, let GitHub do it: [Automatic checks](#concepts/ci).

# testing-cpp
## A package with something to test
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 safe_drive_cpp --dependencies rclcpp std_msgs
## Thinking and talking, apart
The calculation is a plain function in a header, without any ROS in it. The node and the test both use it.
@file ~/ros2_ws/src/safe_drive_cpp/include/safe_drive_cpp/safe.hpp
```cpp
#ifndef SAFE_DRIVE_CPP__SAFE_HPP_
#define SAFE_DRIVE_CPP__SAFE_HPP_

#include <algorithm>

/// How fast may the robot drive, with an obstacle this far away?
inline double safe_speed(double distance)
{
  if (distance < 0.3) {
    return 0.0;
  }
  return std::min(0.5, (distance - 0.3) * 0.8);
}

#endif  // SAFE_DRIVE_CPP__SAFE_HPP_
```
@file ~/ros2_ws/src/safe_drive_cpp/src/safe_node.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "safe_drive_cpp/safe.hpp"
#include "std_msgs/msg/float64.hpp"

using std_msgs::msg::Float64;

class SafeNode : public rclcpp::Node
{
public:
  SafeNode() : Node("safe_node")
  {
    publisher_ = create_publisher<Float64>("speed", 10);
    subscription_ = create_subscription<Float64>("distance", 10, [this](const Float64 & msg) {
      Float64 out;
      out.data = safe_speed(msg.data);
      publisher_->publish(out);
    });
  }

private:
  rclcpp::Publisher<Float64>::SharedPtr publisher_;
  rclcpp::Subscription<Float64>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<SafeNode>());
  rclcpp::shutdown();
  return 0;
}
```
## The test
C++ packages use GoogleTest. Each `TEST` has two names, and `EXPECT_...` says what must come out.
@run 1 mkdir -p safe_drive_cpp/test
@file ~/ros2_ws/src/safe_drive_cpp/test/test_safe_speed.cpp
```cpp
#include <gtest/gtest.h>

#include <cmath>

#include "safe_drive_cpp/safe.hpp"

TEST(SafeSpeed, free_way)
{
  EXPECT_DOUBLE_EQ(safe_speed(2.0), 0.5);
}

TEST(SafeSpeed, wall_in_front)
{
  EXPECT_DOUBLE_EQ(safe_speed(0.2), 0.0);
}

TEST(SafeSpeed, broken_sensor)
{
  EXPECT_DOUBLE_EQ(safe_speed(std::nan("")), 0.0);
}
```
## CMakeLists.txt and package.xml
The test is only built when somebody wants to test. That is what `if(BUILD_TESTING)` means.
@add ~/ros2_ws/src/safe_drive_cpp/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_executable(safe_node src/safe_node.cpp)
target_include_directories(safe_node PUBLIC include)
target_link_libraries(safe_node PUBLIC rclcpp::rclcpp std_msgs::std_msgs)
install(TARGETS safe_node
  DESTINATION lib/${PROJECT_NAME})

if(BUILD_TESTING)
  find_package(ament_cmake_gtest REQUIRED)
  ament_add_gtest(test_safe_speed test/test_safe_speed.cpp)
  target_include_directories(test_safe_speed PUBLIC include)
endif()
```
@add ~/ros2_ws/src/safe_drive_cpp/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <test_depend>ament_cmake_gtest</test_depend>
```
## Build, test, read
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select safe_drive_cpp
@see 1 package finished
@run 1 source install/setup.bash
The last part runs only your own test. Without it, colcon also checks the style of your code.
@run 1 colcon test --packages-select safe_drive_cpp --ctest-args -R test_safe_speed
@run 1 colcon test-result --verbose
@see broken_sensor
One test fails, and it has found a real bug: a laser sends `nan` when it sees nothing, and then this robot would drive at full speed.
## Repair it, and test again
@file ~/ros2_ws/src/safe_drive_cpp/include/safe_drive_cpp/safe.hpp
```cpp
#ifndef SAFE_DRIVE_CPP__SAFE_HPP_
#define SAFE_DRIVE_CPP__SAFE_HPP_

#include <algorithm>
#include <cmath>

/// How fast may the robot drive, with an obstacle this far away?
inline double safe_speed(double distance)
{
  if (std::isnan(distance) || distance < 0.3) {
    return 0.0;
  }
  return std::min(0.5, (distance - 0.3) * 0.8);
}

#endif  // SAFE_DRIVE_CPP__SAFE_HPP_
```
@run 1 colcon build --packages-select safe_drive_cpp
@see 1 package finished
@run 1 colcon test --packages-select safe_drive_cpp --ctest-args -R test_safe_speed
@run 1 colcon test-result --verbose
@see 0 failures
Run the tests before every commit. Better still, let GitHub do it: [Automatic checks](#concepts/ci).
