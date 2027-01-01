# gazebo-any
## Get Gazebo
Each ROS 2 version has one matching Gazebo, and this package brings it along. It is large, so do it with a good connection.
@run 1 sudo apt install -y ros-$ROS_DISTRO-ros-gz
@run 1 source /opt/ros/$ROS_DISTRO/setup.bash
The second line is easy to forget: the command `gz` is new, and a terminal that was open before does not know it yet.
@run 1 gz sim --versions
## A package for the simulation
Most projects have one package that holds the world, the robot for the simulator, the bridge and a launch file. Its name often ends with `_gazebo`.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 my_robot_gazebo
@run 1 mkdir my_robot_gazebo/worlds my_robot_gazebo/urdf my_robot_gazebo/config my_robot_gazebo/launch
## The world
A floor, the sun and one crate. The **plugins** do the work: physics, commands from outside, pictures for the window, and sensors. Without the last one, no lidar measures anything.
@file ~/ros2_ws/src/my_robot_gazebo/worlds/my_world.sdf
```xml
<?xml version="1.0"?>
<sdf version="1.10">
  <world name="my_world">
    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors">
      <render_engine>ogre2</render_engine>
    </plugin>

    <light type="directional" name="sun">
      <pose>0 0 10 0 0 0</pose>
      <direction>-0.5 0.1 -0.9</direction>
    </light>

    <model name="ground_plane">
      <static>true</static>
      <link name="link">
        <collision name="collision"><geometry><plane><normal>0 0 1</normal></plane></geometry></collision>
        <visual name="visual">
          <geometry><plane><normal>0 0 1</normal><size>20 20</size></plane></geometry>
        </visual>
      </link>
    </model>

    <model name="crate">
      <static>true</static>
      <pose>2 0 0.25 0 0 0</pose>
      <link name="link">
        <collision name="collision"><geometry><box><size>0.5 0.5 0.5</size></box></geometry></collision>
        <visual name="visual"><geometry><box><size>0.5 0.5 0.5</size></box></geometry></visual>
      </link>
    </model>
  </world>
</sdf>
```
Check it before you go on:
@run 1 gz sdf -k my_robot_gazebo/worlds/my_world.sdf
@see Valid.
## The robot
For a picture, a `visual` is enough. For a simulator, every part also needs a `collision`, to touch things, and an `inertial`, to have a mass. A third point on the floor keeps the robot from tipping over.
At the end comes what only Gazebo reads, inside `<gazebo>`: the motors and the lidar.
@file ~/ros2_ws/src/my_robot_gazebo/urdf/my_robot.urdf
```xml
<?xml version="1.0"?>
<robot name="my_robot">
  <link name="base_link">
    <inertial>
      <origin xyz="0 0 0.1"/>
      <mass value="2.0"/>
      <inertia ixx="0.017" ixy="0" ixz="0" iyy="0.028" iyz="0" izz="0.042"/>
    </inertial>
    <visual><origin xyz="0 0 0.1"/><geometry><box size="0.4 0.3 0.1"/></geometry></visual>
    <collision><origin xyz="0 0 0.1"/><geometry><box size="0.4 0.3 0.1"/></geometry></collision>
    <collision name="caster"><origin xyz="-0.15 0 0.03"/><geometry><sphere radius="0.03"/></geometry></collision>
  </link>

  <link name="left_wheel">
    <inertial>
      <mass value="0.3"/>
      <inertia ixx="0.0005" ixy="0" ixz="0" iyy="0.001" iyz="0" izz="0.0005"/>
    </inertial>
    <visual><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.08" length="0.04"/></geometry></visual>
    <collision><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.08" length="0.04"/></geometry></collision>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="base_link"/><child link="left_wheel"/>
    <origin xyz="0.1 0.18 0.08"/><axis xyz="0 1 0"/>
  </joint>

  <link name="right_wheel">
    <inertial>
      <mass value="0.3"/>
      <inertia ixx="0.0005" ixy="0" ixz="0" iyy="0.001" iyz="0" izz="0.0005"/>
    </inertial>
    <visual><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.08" length="0.04"/></geometry></visual>
    <collision><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.08" length="0.04"/></geometry></collision>
  </link>
  <joint name="right_wheel_joint" type="continuous">
    <parent link="base_link"/><child link="right_wheel"/>
    <origin xyz="0.1 -0.18 0.08"/><axis xyz="0 1 0"/>
  </joint>

  <link name="laser">
    <visual><geometry><cylinder radius="0.04" length="0.05"/></geometry></visual>
  </link>
  <joint name="laser_joint" type="fixed">
    <parent link="base_link"/><child link="laser"/><origin xyz="0 0 0.18"/>
  </joint>

  <gazebo>
    <plugin filename="gz-sim-diff-drive-system" name="gz::sim::systems::DiffDrive">
      <left_joint>left_wheel_joint</left_joint>
      <right_joint>right_wheel_joint</right_joint>
      <wheel_separation>0.36</wheel_separation>
      <wheel_radius>0.08</wheel_radius>
      <topic>cmd_vel</topic>
      <odom_topic>odom</odom_topic>
      <tf_topic>tf</tf_topic>
      <frame_id>odom</frame_id>
      <child_frame_id>base_link</child_frame_id>
    </plugin>
    <plugin filename="gz-sim-joint-state-publisher-system" name="gz::sim::systems::JointStatePublisher">
      <topic>joint_states</topic>
    </plugin>
  </gazebo>

  <gazebo reference="laser">
    <sensor name="lidar" type="gpu_lidar">
      <topic>scan</topic>
      <gz_frame_id>laser</gz_frame_id>
      <update_rate>10</update_rate>
      <lidar>
        <scan>
          <horizontal><samples>360</samples><min_angle>-3.14159</min_angle><max_angle>3.14159</max_angle></horizontal>
        </scan>
        <range><min>0.1</min><max>10.0</max></range>
      </lidar>
    </sensor>
  </gazebo>
</robot>
```
`wheel_separation` and `wheel_radius` have to fit the model above. If they do not, the robot drives one way and its odometry tells another.
@run 1 check_urdf my_robot_gazebo/urdf/my_robot.urdf
@see root Link: base_link
## The bridge
Gazebo and ROS 2 do not hear each other. This file says what crosses, and in which direction.
@file ~/ros2_ws/src/my_robot_gazebo/config/bridge.yaml
```yaml
- ros_topic_name: /clock
  gz_topic_name: /clock
  ros_type_name: rosgraph_msgs/msg/Clock
  gz_type_name: gz.msgs.Clock
  direction: GZ_TO_ROS
- ros_topic_name: /cmd_vel
  gz_topic_name: /cmd_vel
  ros_type_name: geometry_msgs/msg/Twist
  gz_type_name: gz.msgs.Twist
  direction: ROS_TO_GZ
- ros_topic_name: /odom
  gz_topic_name: /odom
  ros_type_name: nav_msgs/msg/Odometry
  gz_type_name: gz.msgs.Odometry
  direction: GZ_TO_ROS
- ros_topic_name: /tf
  gz_topic_name: /tf
  ros_type_name: tf2_msgs/msg/TFMessage
  gz_type_name: gz.msgs.Pose_V
  direction: GZ_TO_ROS
- ros_topic_name: /joint_states
  gz_topic_name: /joint_states
  ros_type_name: sensor_msgs/msg/JointState
  gz_type_name: gz.msgs.Model
  direction: GZ_TO_ROS
- ros_topic_name: /scan
  gz_topic_name: /scan
  ros_type_name: sensor_msgs/msg/LaserScan
  gz_type_name: gz.msgs.LaserScan
  direction: GZ_TO_ROS
```
## The launch file
Four things in one: Gazebo with the world, the model for ROS 2, the robot put into the world, and the bridge. The `-r` lets time run at once. Without it, Gazebo starts paused.
@file ~/ros2_ws/src/my_robot_gazebo/launch/sim.launch.py
```py
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch.actions import IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch_ros.actions import Node


def generate_launch_description():
    here = get_package_share_directory('my_robot_gazebo')
    gazebo = os.path.join(
        get_package_share_directory('ros_gz_sim'), 'launch', 'gz_sim.launch.py')
    world = os.path.join(here, 'worlds', 'my_world.sdf')
    with open(os.path.join(here, 'urdf', 'my_robot.urdf')) as f:
        robot_description = f.read()
    return LaunchDescription([
        IncludeLaunchDescription(
            PythonLaunchDescriptionSource(gazebo),
            launch_arguments={'gz_args': f'-r {world}'}.items()),
        Node(package='robot_state_publisher', executable='robot_state_publisher',
             parameters=[{'robot_description': robot_description, 'use_sim_time': True}]),
        Node(package='ros_gz_sim', executable='create', output='screen',
             arguments=['-name', 'my_robot', '-topic', 'robot_description', '-z', '0.05']),
        Node(package='ros_gz_bridge', executable='parameter_bridge', output='screen',
             parameters=[{'config_file': os.path.join(here, 'config', 'bridge.yaml')}]),
    ])
```
## Install the folders, and say what they need
@add ~/ros2_ws/src/my_robot_gazebo/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake

install(DIRECTORY worlds urdf config launch
  DESTINATION share/${PROJECT_NAME})
```
@add ~/ros2_ws/src/my_robot_gazebo/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <exec_depend>robot_state_publisher</exec_depend>
  <exec_depend>ros_gz_bridge</exec_depend>
  <exec_depend>ros_gz_sim</exec_depend>
  <exec_depend>ros2launch</exec_depend>
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select my_robot_gazebo
@see 1 package finished
@run 1 source install/setup.bash
## Start it
@run 1 ros2 launch my_robot_gazebo sim.launch.py
@see Entity creation successful.
@see Creating GZ->ROS Bridge: [/scan
The line "XML Element[gz_frame_id] … not defined in SDF" is only a warning. Everybody gets it.
## Look at both sides
First Gazebo, then ROS 2. What is only in the first list has no bridge.
@run 2 gz topic -l
@see /scan/points
@run 2 ros2 topic list
@see /scan
@run 2 ros2 topic echo /scan --once --field header.frame_id
@see laser
## Drive
One message is enough. The drive in Gazebo keeps the last command until the next one comes.
@run 2 ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.2}, angular: {z: 0.3}}"
@see publishing #1
@run 2 ros2 topic echo /odom --once --field pose.pose.position
@see x:
Ask again, and the numbers have changed.
@run 2 ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{}"
@see publishing #1
To drive with the keyboard, take `ros2 run teleop_twist_keyboard teleop_twist_keyboard`. Ctrl+C in the first terminal stops everything.
