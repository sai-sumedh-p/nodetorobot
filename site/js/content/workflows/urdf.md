# urdf-any
## A package for the model
A robot model is only files, no program. Almost every robot has such a package, and its name ends with `_description`.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 my_robot_description
@run 1 mkdir my_robot_description/urdf my_robot_description/launch
## The model
A body and two wheels. Each wheel is a link, and a joint of the kind `continuous` lets it turn forever.
@file ~/ros2_ws/src/my_robot_description/urdf/my_robot.urdf
```xml
<?xml version="1.0"?>
<robot name="my_robot">
  <material name="blue"><color rgba="0.1 0.3 0.9 1"/></material>
  <material name="black"><color rgba="0.1 0.1 0.1 1"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.1"/>
      <geometry><box size="0.4 0.3 0.1"/></geometry>
      <material name="blue"/>
    </visual>
  </link>

  <link name="left_wheel">
    <visual>
      <origin rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
      <material name="black"/>
    </visual>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="base_link"/>
    <child link="left_wheel"/>
    <origin xyz="0 0.17 0.08"/>
    <axis xyz="0 1 0"/>
  </joint>

  <link name="right_wheel">
    <visual>
      <origin rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
      <material name="black"/>
    </visual>
  </link>
  <joint name="right_wheel_joint" type="continuous">
    <parent link="base_link"/>
    <child link="right_wheel"/>
    <origin xyz="0 -0.17 0.08"/>
    <axis xyz="0 1 0"/>
  </joint>
</robot>
```
Check it before you go on. It finds typos in the names:
@run 1 check_urdf my_robot_description/urdf/my_robot.urdf
@see root Link: base_link
## A launch file that shows it
Three programs belong together: one publishes the frames of the model, one gives you a slider for each joint, and RViz draws it.
@file ~/ros2_ws/src/my_robot_description/launch/display.launch.py
```py
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    path = os.path.join(
        get_package_share_directory('my_robot_description'), 'urdf', 'my_robot.urdf')
    with open(path) as f:
        robot_description = f.read()
    return LaunchDescription([
        Node(package='robot_state_publisher', executable='robot_state_publisher',
             parameters=[{'robot_description': robot_description}]),
        Node(package='joint_state_publisher_gui', executable='joint_state_publisher_gui'),
        Node(package='rviz2', executable='rviz2'),
    ])
```
## Install both folders, and say what they need
@add ~/ros2_ws/src/my_robot_description/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake

install(DIRECTORY urdf launch
  DESTINATION share/${PROJECT_NAME})
```
@add ~/ros2_ws/src/my_robot_description/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <exec_depend>robot_state_publisher</exec_depend>
  <exec_depend>joint_state_publisher_gui</exec_depend>
  <exec_depend>rviz2</exec_depend>
  <exec_depend>ros2launch</exec_depend>
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select my_robot_description
@see 1 package finished
@run 1 source install/setup.bash
## Look at your robot
@run 1 ros2 launch my_robot_description display.launch.py
@see process started with pid
In RViz, set **Fixed Frame** to `base_link`, press **Add**, take **RobotModel**, and choose the topic `/robot_description`. Then move the sliders.
@run 2 ros2 run tf2_ros tf2_echo base_link left_wheel
@see Translation: [0.000, 0.170, 0.080]
