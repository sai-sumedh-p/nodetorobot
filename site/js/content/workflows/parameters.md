# parameters-py
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 python_parameters --dependencies rclpy
@run 1 mkdir python_parameters/launch python_parameters/config
## The node
First **declare** the parameter, with a name and a default. Then read it wherever you need it.
@file ~/ros2_ws/src/python_parameters/python_parameters/python_parameters_node.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class MinimalParam(Node):
    def __init__(self):
        super().__init__('minimal_param_node')
        self.declare_parameter('my_parameter', 'world')
        self.create_timer(1.0, self.on_timer)

    def on_timer(self):
        name = self.get_parameter('my_parameter').value
        self.get_logger().info(f'Hello {name}!')


def main():
    rclpy.init()
    node = MinimalParam()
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
## A file with the settings
The name of the node, then `ros__parameters` with **two** underscores, then the values.
@file ~/ros2_ws/src/python_parameters/config/params.yaml
```yaml
minimal_param_node:
  ros__parameters:
    my_parameter: earth
```
## A launch file that uses it
@file ~/ros2_ws/src/python_parameters/launch/python_parameters.launch.py
```py
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    config = os.path.join(
        get_package_share_directory('python_parameters'), 'config', 'params.yaml')
    return LaunchDescription([
        Node(
            package='python_parameters',
            executable='minimal_param_node',
            name='minimal_param_node',
            output='screen',
            parameters=[config],
        ),
    ])
```
## setup.py: the program and the two folders
Without the lines in `data_files`, the launch file and the settings are not installed, and ROS does not find them.
@add ~/ros2_ws/src/python_parameters/setup.py after from setuptools import find_packages, setup
```py
import os
from glob import glob
```
@add ~/ros2_ws/src/python_parameters/setup.py after ('share/' + package_name, ['package.xml']),
```py
        (os.path.join('share', package_name, 'launch'), glob('launch/*')),
        (os.path.join('share', package_name, 'config'), glob('config/*')),
```
@add ~/ros2_ws/src/python_parameters/setup.py after 'console_scripts': [
```py
            'minimal_param_node = python_parameters.python_parameters_node:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select python_parameters
@see 1 package finished
@run 1 source install/setup.bash
## Three ways to set it
With nothing said, the default counts:
@run 1 ros2 run python_parameters minimal_param_node
@see Hello world!
On the command line:
@run 1 ros2 run python_parameters minimal_param_node --ros-args -p my_parameter:=moon
@see Hello moon!
From the file, through the launch file:
@run 1 ros2 launch python_parameters python_parameters.launch.py
@see Hello earth!
## Change it while the node runs
@run 2 ros2 param list /minimal_param_node
@see my_parameter
@run 2 ros2 param set /minimal_param_node my_parameter mars
@see Set parameter successful
@run 2 ros2 param get /minimal_param_node my_parameter
@see String value is: mars

# parameters-cpp
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 cpp_parameters --dependencies rclcpp
@run 1 mkdir cpp_parameters/launch cpp_parameters/config
## The node
First **declare** the parameter, with a name and a default. Then read it wherever you need it.
@file ~/ros2_ws/src/cpp_parameters/src/cpp_parameters_node.cpp
```cpp
#include <chrono>
#include <memory>
#include <string>

#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class MinimalParam : public rclcpp::Node
{
public:
  MinimalParam() : Node("minimal_param_node")
  {
    declare_parameter("my_parameter", "world");
    timer_ = create_wall_timer(1s, [this]() {
      std::string name = get_parameter("my_parameter").as_string();
      RCLCPP_INFO(get_logger(), "Hello %s!", name.c_str());
    });
  }

private:
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<MinimalParam>());
  rclcpp::shutdown();
  return 0;
}
```
## A file with the settings
The name of the node, then `ros__parameters` with **two** underscores, then the values.
@file ~/ros2_ws/src/cpp_parameters/config/params.yaml
```yaml
minimal_param_node:
  ros__parameters:
    my_parameter: earth
```
## A launch file that uses it
Launch files are the same for C++ and Python nodes.
@file ~/ros2_ws/src/cpp_parameters/launch/cpp_parameters.launch.py
```py
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    config = os.path.join(
        get_package_share_directory('cpp_parameters'), 'config', 'params.yaml')
    return LaunchDescription([
        Node(
            package='cpp_parameters',
            executable='minimal_param_node',
            name='minimal_param_node',
            output='screen',
            parameters=[config],
        ),
    ])
```
## CMakeLists.txt: the program and the two folders
Without the second `install`, the launch file and the settings are not installed, and ROS does not find them.
@add ~/ros2_ws/src/cpp_parameters/CMakeLists.txt after find_package(rclcpp REQUIRED)
```cmake

add_executable(minimal_param_node src/cpp_parameters_node.cpp)
target_link_libraries(minimal_param_node PUBLIC rclcpp::rclcpp)

install(TARGETS minimal_param_node
  DESTINATION lib/${PROJECT_NAME})

install(DIRECTORY launch config
  DESTINATION share/${PROJECT_NAME})
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cpp_parameters
@see 1 package finished
@run 1 source install/setup.bash
## Three ways to set it
With nothing said, the default counts:
@run 1 ros2 run cpp_parameters minimal_param_node
@see Hello world!
On the command line:
@run 1 ros2 run cpp_parameters minimal_param_node --ros-args -p my_parameter:=moon
@see Hello moon!
From the file, through the launch file:
@run 1 ros2 launch cpp_parameters cpp_parameters.launch.py
@see Hello earth!
## Change it while the node runs
@run 2 ros2 param list /minimal_param_node
@see my_parameter
@run 2 ros2 param set /minimal_param_node my_parameter mars
@see Set parameter successful
@run 2 ros2 param get /minimal_param_node my_parameter
@see String value is: mars
