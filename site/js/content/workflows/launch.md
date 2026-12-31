# launch-py
## A package that carries launch files
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 py_launch_example
@run 1 mkdir py_launch_example/launch
## The launch file
The famous one from the ROS 2 tutorials: two turtles in two windows, and the second one copies the first. The name has to end with `.launch.py` or `_launch.py`.
@file ~/ros2_ws/src/py_launch_example/launch/turtlesim_mimic.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node',
             namespace='turtlesim1', name='sim'),
        Node(package='turtlesim', executable='turtlesim_node',
             namespace='turtlesim2', name='sim'),
        Node(package='turtlesim', executable='mimic', name='mimic',
             remappings=[
                 ('/input/pose', '/turtlesim1/turtle1/pose'),
                 ('/output/cmd_vel', '/turtlesim2/turtle1/cmd_vel'),
             ]),
    ])
```
Both windows run the same program. The **namespace** keeps them apart, and the **remappings** connect `mimic` to the right topics.
## Install the launch folder
This is the step that everybody forgets.
@add ~/ros2_ws/src/py_launch_example/setup.py after from setuptools import find_packages, setup
```py
import os
from glob import glob
```
@add ~/ros2_ws/src/py_launch_example/setup.py after ('share/' + package_name, ['package.xml']),
```py
        (os.path.join('share', package_name, 'launch'), glob('launch/*')),
```
## Say what it needs
@add ~/ros2_ws/src/py_launch_example/package.xml after <license>Apache-2.0</license>
```xml
  <exec_depend>ros2launch</exec_depend>
  <exec_depend>turtlesim</exec_depend>
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select py_launch_example
@see 1 package finished
@run 1 source install/setup.bash
## Start everything with one command
@run 1 ros2 launch py_launch_example turtlesim_mimic.launch.py
@see process started with pid
Drive the first turtle, and watch the second one:
@run 2 ros2 topic pub -r 1 /turtlesim1/turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: -1.8}}"
@see publishing #1
@run 3 ros2 node list
@see /turtlesim2/sim
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
Ctrl+C in the first terminal stops all three nodes.

# launch-cpp
## A package that carries launch files
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 cpp_launch_example
@run 1 mkdir cpp_launch_example/launch
## The launch file
The famous one from the ROS 2 tutorials: two turtles in two windows, and the second one copies the first. Launch files can be written in XML, too. For most robots that is enough, and it is the easiest to read.
@file ~/ros2_ws/src/cpp_launch_example/launch/turtlesim_mimic.launch.xml
```xml
<launch>
  <node pkg="turtlesim" exec="turtlesim_node" name="sim" namespace="turtlesim1"/>
  <node pkg="turtlesim" exec="turtlesim_node" name="sim" namespace="turtlesim2"/>
  <node pkg="turtlesim" exec="mimic" name="mimic">
    <remap from="/input/pose" to="/turtlesim1/turtle1/pose"/>
    <remap from="/output/cmd_vel" to="/turtlesim2/turtle1/cmd_vel"/>
  </node>
</launch>
```
Both windows run the same program. The **namespace** keeps them apart, and the **remappings** connect `mimic` to the right topics.
## Install the launch folder
This is the step that everybody forgets.
@add ~/ros2_ws/src/cpp_launch_example/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake

install(DIRECTORY launch
  DESTINATION share/${PROJECT_NAME})
```
## Say what it needs
@add ~/ros2_ws/src/cpp_launch_example/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <exec_depend>ros2launch</exec_depend>
  <exec_depend>turtlesim</exec_depend>
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cpp_launch_example
@see 1 package finished
@run 1 source install/setup.bash
## Start everything with one command
@run 1 ros2 launch cpp_launch_example turtlesim_mimic.launch.xml
@see process started with pid
Drive the first turtle, and watch the second one:
@run 2 ros2 topic pub -r 1 /turtlesim1/turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: -1.8}}"
@see publishing #1
@run 3 ros2 node list
@see /turtlesim2/sim
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
Ctrl+C in the first terminal stops all three nodes.
