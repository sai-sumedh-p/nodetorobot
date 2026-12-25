// Situations in which the simulated and the real ROS 2 get the same commands.
//   nodes: run in the background, each in a terminal of its own
//   ask:   [command, seconds] one after the other; what does not end is stopped
//   cols:  how wide the terminal is, 110 if nothing is said
const show = (...types) => types.map((t) => [`ros2 interface show ${t}`]);
const T = 'turtlesim_msgs';

export const SCENES = [
  {
    id: 'nothing runs',
    ask: [
      ['ros2 node list'],
      ['ros2 topic list'],
      ['ros2 topic list -t'],
      ['ros2 topic list -v'],
      ['ros2 service list'],
      ['ros2 action list'],
      ['ros2 node info /turtlesim'],
      ['ros2 topic info /chatter'],
      ['ros2 topic type /chatter'],
      ['ros2 topic echo /chatter', 6],
      ['ros2 topic find std_msgs/msg/String'],
      ['ros2 service type /spawn'],
      ['ros2 service find std_srvs/srv/Empty'],
      ['ros2 action info /fly'],
      ['ros2 param get /turtlesim background_r'],
      ['ros2 param set /turtlesim background_r 5'],
      ['ros2 lifecycle nodes'],
      ['ros2 component list'],
      ['ros2 bag info nowhere'],
      ['ros2 bag play nowhere'],
    ],
  },
  {
    id: 'packages and mistakes',
    ask: [
      ['ros2 run turtlesim turtle_node'],
      ['ros2 run turtle turtlesim_node'],
      ['ros2 run turtlesim'],
      ['ros2 launch nope start.launch.py'],
      ['ros2 launch turtlesim nope.launch.py'],
      ['ros2 pkg prefix turtlesim'],
      ['ros2 pkg prefix nope'],
      ['ros2 pkg executables turtlesim'],
      ['ros2 pkg executables nope'],
      ['ros2 topic ech /chatter'],
      ['ros2 nodes list'],
      ['ros2 topic pub /chatter'],
      ['ros2 topic pub --once /chatter std_msgs/msg/Strin "data: hi"', 6],
      ['ros2 topic pub --once /chatter std_msg/msg/String "data: hi"', 6],
      ['ros2 topic pub --once /chatter std_msgs/msg/String "{dat: hi}"', 6],
      ['ros2 topic pub --once /chatter std_msgs/msg/Int32 "{data: hi}"', 6],
      ['ros2 topic pub --once /chatter std_msgs/String "data: hi"', 6],
      ['ros2 topic pub --times 2 --rate 5 -w 0 /chatter std_msgs/msg/String "data: hi"', 8],
      ['ros2 interface show nope/msg/Nope'],
      ['ros2 interface show geometry_msgs/msg/Twists'],
      ['ros2 interface show Twist'],
      ['ros2 interface package std_srvs'],
      [`ros2 interface package ${T}`],
      ['ros2 interface package nope'],
      ['ros2 interface proto geometry_msgs/msg/Twist'],
      ['ros2 interface proto std_msgs/msg/String'],
      [`ros2 interface proto ${T}/srv/Spawn`],
      ['ros2 node'],
      ['ros2 topic'],
      ['ros2 service'],
      ['ros2 param'],
      ['ros2 action'],
      ['ros2 interface'],
      ['ros2 lifecycle'],
    ],
  },
  {
    id: 'message types',
    ask: show(
      ...'std_msgs/msg/String std_msgs/msg/Header std_msgs/msg/Bool std_msgs/msg/Float64MultiArray std_msgs/msg/ColorRGBA geometry_msgs/msg/Twist geometry_msgs/msg/TwistStamped geometry_msgs/msg/Pose geometry_msgs/msg/PoseStamped geometry_msgs/msg/PoseWithCovarianceStamped geometry_msgs/msg/Point geometry_msgs/msg/Quaternion geometry_msgs/msg/TransformStamped geometry_msgs/msg/Vector3 geometry_msgs/msg/Wrench sensor_msgs/msg/LaserScan sensor_msgs/msg/Imu sensor_msgs/msg/JointState sensor_msgs/msg/Image sensor_msgs/msg/CameraInfo sensor_msgs/msg/PointCloud2 sensor_msgs/msg/BatteryState sensor_msgs/msg/Range sensor_msgs/msg/NavSatFix sensor_msgs/msg/Joy nav_msgs/msg/Odometry nav_msgs/msg/OccupancyGrid nav_msgs/msg/Path tf2_msgs/msg/TFMessage trajectory_msgs/msg/JointTrajectory visualization_msgs/msg/Marker diagnostic_msgs/msg/DiagnosticArray builtin_interfaces/msg/Time rcl_interfaces/msg/Log std_srvs/srv/Empty std_srvs/srv/SetBool std_srvs/srv/Trigger example_interfaces/srv/AddTwoInts example_interfaces/action/Fibonacci lifecycle_msgs/srv/ChangeState nav_msgs/srv/GetMap rcl_interfaces/srv/SetParameters action_msgs/msg/GoalStatusArray'.split(
        ' ',
      ),
      `${T}/msg/Pose`,
      `${T}/msg/Color`,
      `${T}/srv/Spawn`,
      `${T}/srv/SetPen`,
      `${T}/srv/TeleportAbsolute`,
      `${T}/action/RotateAbsolute`,
    ),
  },
  {
    id: 'turtlesim',
    nodes: ['ros2 run turtlesim turtlesim_node'],
    ask: [
      ['ros2 node list'],
      ['ros2 node info /turtlesim'],
      ['ros2 topic list'],
      ['ros2 topic list -t'],
      ['ros2 topic list -v'],
      ['ros2 topic list -c'],
      ['ros2 topic info /turtle1/cmd_vel'],
      ['ros2 topic info /turtle1/pose'],
      ['ros2 topic info /turtle1/pose --verbose'],
      ['ros2 topic info /turtle1/cmd_vel --verbose'],
      ['ros2 topic type /turtle1/cmd_vel'],
      ['ros2 topic find geometry_msgs/msg/Twist'],
      ['ros2 topic echo --once /turtle1/pose', 8],
      ['ros2 topic echo --once /turtle1/pose --field x', 8],
      ['ros2 topic echo --once /turtle1/pose --csv', 8],
      ['ros2 topic echo --once /turtle1/pose --field nope', 8],
      ['ros2 topic echo --once /turtle1/color_sensor', 8],
      ['ros2 topic echo --once /turtle1/pose geometry_msgs/msg/Twist', 6],
      ['ros2 topic hz /turtle1/pose', 5],
      ['ros2 topic bw /turtle1/pose', 5],
      [
        'ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.8}}"',
        9,
      ],
      ['ros2 topic pub --times 3 --rate 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.0}}"', 9],
      ['ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: fast}}"', 9],
      ['ros2 service list'],
      ['ros2 service list -t'],
      ['ros2 service type /spawn'],
      ['ros2 service type /nope'],
      [`ros2 service find ${T}/srv/Spawn`],
      [`ros2 service call /spawn ${T}/srv/Spawn "{x: 2, y: 2, theta: 0.2, name: 'anna'}"`, 9],
      [`ros2 service call /spawn ${T}/srv/Spawn "{x: 3, y: 3, theta: 0.2, name: 'anna'}"`, 9],
      ['ros2 topic list'],
      [`ros2 service call /anna/teleport_absolute ${T}/srv/TeleportAbsolute "{x: 5, y: 5, theta: 0}"`, 9],
      [`ros2 service call /anna/set_pen ${T}/srv/SetPen "{r: 255, width: 4}"`, 9],
      [`ros2 service call /kill ${T}/srv/Kill "{name: 'anna'}"`, 9],
      ['ros2 service call /clear std_srvs/srv/Empty', 9],
      ['ros2 service call /clear std_srvs/srv/Emty', 9],
      [`ros2 service call /spawn ${T}/srv/Spawn "{z: 2}"`, 9],
      ['ros2 param list'],
      ['ros2 param list /turtlesim'],
      ['ros2 param get /turtlesim background_r'],
      ['ros2 param get /turtlesim nope'],
      ['ros2 param get /turtlesim use_sim_time'],
      ['ros2 param set /turtlesim background_r 200'],
      ['ros2 param get /turtlesim background_r'],
      ['ros2 param set /turtlesim background_r 300'],
      ['ros2 param set /turtlesim background_r red'],
      ['ros2 param set /turtlesim nope 1'],
      ['ros2 param describe /turtlesim background_r'],
      ['ros2 param dump /turtlesim'],
      ['ros2 param dump /turtlesim > sim.yaml && ros2 param load /turtlesim sim.yaml'],
      ['ros2 action list'],
      ['ros2 action list -t'],
      ['ros2 action info /turtle1/rotate_absolute'],
      ['ros2 action info /turtle1/rotate_absolute -t'],
      ['ros2 action type /turtle1/rotate_absolute'],
      [`ros2 action send_goal /turtle1/rotate_absolute ${T}/action/RotateAbsolute "{theta: 1.57}"`, 12],
      [`ros2 action send_goal /turtle1/rotate_absolute ${T}/action/RotateAbsolute "{thet: 1.57}"`, 9],
    ],
  },
  {
    id: 'talker and listener',
    nodes: ['ros2 run demo_nodes_cpp talker', 'ros2 run demo_nodes_cpp listener'],
    ask: [
      ['ros2 node list'],
      ['ros2 node info /talker'],
      ['ros2 node info /listener'],
      ['ros2 topic list -t'],
      ['ros2 topic info /chatter'],
      ['ros2 topic info /chatter --verbose'],
      ['ros2 topic echo --once /chatter', 8],
      ['ros2 topic echo --once /chatter --field data', 8],
      ['ros2 topic hz /chatter', 6],
      ['ros2 param list /talker'],
      ['ros2 param dump /talker'],
      ['ros2 topic echo /rosout --once', 8],
    ],
  },
  {
    id: 'programs that talk',
    ask: [
      ['ros2 run demo_nodes_cpp talker', 4],
      ['ros2 run demo_nodes_py talker', 4],
      ['ros2 run demo_nodes_cpp talker --ros-args -r __node:=alice -r chatter:=news', 3],
      ['ros2 run demo_nodes_cpp talker --ros-args -r __ns:=/blue', 3],
      ['ros2 run demo_nodes_cpp talker --ros-args --log-level warn', 3],
      ['ros2 run turtlesim turtlesim_node', 3],
      ['ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/blue -p background_r:=120', 3],
      ['ros2 run demo_nodes_cpp talker --ros-args -p', 3],
      ['ros2 launch demo_nodes_cpp talker_listener_launch.py', 5],
    ],
  },
  {
    id: 'service of two numbers',
    nodes: ['ros2 run demo_nodes_cpp add_two_ints_server'],
    ask: [
      ['ros2 service list -t'],
      ['ros2 service type /add_two_ints'],
      ['ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 5, b: 3}"', 9],
      ['ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 5, c: 3}"', 9],
      ['ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: five}"', 9],
      ['ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts', 9],
    ],
  },
  {
    id: 'lifecycle',
    nodes: ['ros2 run lifecycle lifecycle_talker'],
    ask: [
      ['ros2 lifecycle nodes'],
      ['ros2 lifecycle get /lc_talker'],
      ['ros2 lifecycle list /lc_talker'],
      ['ros2 lifecycle set /lc_talker activate'],
      ['ros2 lifecycle set /lc_talker configure'],
      ['ros2 lifecycle get /lc_talker'],
      ['ros2 lifecycle set /lc_talker activate'],
      ['ros2 lifecycle get'],
      ['ros2 lifecycle set /lc_talker deactivate'],
      ['ros2 lifecycle set /lc_talker cleanup'],
      ['ros2 lifecycle set /lc_talker shutdown'],
      ['ros2 lifecycle get /lc_talker'],
      ['ros2 lifecycle get /nope'],
    ],
  },
  {
    id: 'components',
    nodes: ['ros2 run rclcpp_components component_container'],
    ask: [
      ['ros2 component list'],
      ['ros2 component load /ComponentManager composition composition::Talker', 9],
      ['ros2 component load /ComponentManager composition composition::Listener', 9],
      ['ros2 component list'],
      ['ros2 component load /ComponentManager composition composition::Nope', 9],
      ['ros2 component unload /ComponentManager 1', 9],
      ['ros2 component unload /ComponentManager 7', 9],
      ['ros2 component list'],
      ['ros2 node list'],
    ],
  },
  {
    id: 'frames',
    nodes: [
      'ros2 run tf2_ros static_transform_publisher --x 1 --y 2 --yaw 1.5708 --frame-id map --child-frame-id odom',
    ],
    ask: [
      ['ros2 run tf2_ros tf2_echo map odom', 5],
      ['ros2 run tf2_ros tf2_echo map nope', 5],
      ['ros2 topic echo --once /tf_static --qos-durability transient_local', 8],
      ['ros2 topic info /tf_static --verbose'],
      ['ros2 run tf2_ros static_transform_publisher --x 1 --frame-id map', 4],
      ['ros2 run tf2_ros static_transform_publisher --frame-id base --child-frame-id laser', 3],
    ],
  },
  {
    id: 'recordings',
    nodes: ['ros2 run demo_nodes_cpp talker'],
    ask: [
      ['ros2 bag record -o first --topics /chatter', 5],
      ['ls -1 first'],
      ['ros2 bag info first'],
      ['ros2 bag record -o first --topics /chatter', 4],
      ['ros2 bag record', 4],
      ['ros2 bag play first', 12],
      ['ros2 bag info first/first_0.mcap'],
    ],
  },
  {
    id: 'a workspace',
    ask: [
      [
        'mkdir -p ~/ws/src && cd ~/ws/src && ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name hello my_package',
        20,
      ],
      ['cd ~/ws/src && ros2 pkg create --build-type ament_cmake --license MIT my_interfaces', 20],
      ['cd ~/ws/src && ros2 pkg create --build-type ament_python my_package', 20],
      ['cd ~/ws/src && ros2 pkg create My-Robot', 20],
      [
        'cd ~/ws/src && ros2 pkg create --build-type ament_python --dependencies rclpy std_msgs -- second',
        20,
      ],
      ['ls -1 ~/ws/src/my_package'],
      ['ls -1 ~/ws/src/my_interfaces'],
      ['cat ~/ws/src/my_package/setup.py'],
      ['cat ~/ws/src/my_package/setup.cfg'],
      ['cat ~/ws/src/my_package/package.xml'],
      ['cat ~/ws/src/my_package/my_package/hello.py'],
      ['cat ~/ws/src/my_interfaces/package.xml'],
      ['cat ~/ws/src/my_interfaces/CMakeLists.txt'],
      ['cat ~/ws/src/second/package.xml'],
      ['cd ~/ws && colcon list'],
      ['cd ~/ws && colcon build', 90],
      ['cd ~/ws && ls -1'],
      ['cd ~/ws && colcon build --packages-select my_package', 60],
      ['cd ~/ws && colcon build --packages-select nope', 60],
      ['cd ~/ws && ros2 run my_package hello', 20],
      ['cd ~/ws && source install/setup.bash && ros2 run my_package hello', 20],
      ['cd ~/ws && source install/setup.bash && ros2 pkg executables my_package', 20],
      ['cd ~/ws && source install/setup.bash && ros2 pkg prefix my_package', 20],
      ['cd ~/ws && source install/setup.bash && ros2 run my_package helo', 20],
      [
        'cd ~/ws && echo "def main(:" > src/my_package/my_package/hello.py && colcon build --packages-select my_package --symlink-install',
        60,
      ],
    ],
  },
  {
    id: 'help',
    cols: 80,
    ask: [
      ['ros2'],
      ['ros2 --help'],
      ...Object.entries({
        action: 'echo find info list send_goal type',
        bag: 'burst convert info list play record reindex',
        component: 'list load standalone types unload',
        daemon: 'start status stop',
        interface: 'list package packages proto show',
        lifecycle: 'get list nodes set',
        multicast: 'receive send',
        node: 'info list',
        param: 'delete describe dump get list load set',
        pkg: 'create executables list prefix xml',
        security:
          'create_enclave create_keystore create_permission generate_artifacts generate_policy list_enclaves',
        service: 'call echo find info list type',
        topic: 'bw delay echo find hz info list pub type',
      }).flatMap(([g, l]) => [[`ros2 ${g} --help`], ...l.split(' ').map((v) => [`ros2 ${g} ${v} --help`])]),
      ['ros2 run --help'],
      ['ros2 launch --help'],
      ['ros2 doctor --help'],
      ['ros2 extension_points'],
      ['ros2 extensions'],
      ['colcon --help'],
      ['colcon build --help'],
    ],
  },
  {
    id: 'Python nodes',
    nodes: ['ros2 run demo_nodes_py talker', 'ros2 run demo_nodes_py listener'],
    ask: [
      ['ros2 node list'],
      ['ros2 node info /talker'],
      ['ros2 node info /listener'],
      ['ros2 param list'],
      ['ros2 param dump /talker'],
      ['ros2 service list'],
      ['ros2 topic info /chatter --verbose'],
      ['ros2 param get /talker use_sim_time'],
      ['ros2 param set /talker use_sim_time true'],
      ['ros2 param set /talker start_type_description_service false'],
      ['ros2 param describe /talker start_type_description_service'],
      ['ros2 param delete /talker use_sim_time'],
      ['ros2 topic delay /chatter', 4],
      ['ros2 topic bw /chatter', 5],
    ],
  },
  {
    id: 'quality of service',
    nodes: [
      'ros2 topic pub -r 5 /fast std_msgs/msg/String "data: hi" --qos-reliability best_effort --qos-durability volatile',
      'ros2 topic pub --once -w 0 --keep-alive 300 /door std_msgs/msg/String "data: open" --qos-reliability reliable --qos-durability transient_local',
      'ros2 run tf2_ros static_transform_publisher --x 1 --frame-id map --child-frame-id odom',
    ],
    ask: [
      ['ros2 topic list'],
      ['ros2 topic info /fast --verbose'],
      ['ros2 topic info /door --verbose'],
      ['ros2 topic echo --once /fast', 6],
      ['ros2 topic echo --once /fast --qos-reliability reliable', 6],
      ['ros2 topic echo --once /fast --qos-durability transient_local', 6],
      ['ros2 topic echo --once /fast --qos-profile sensor_data', 6],
      ['ros2 topic echo --once /door', 6],
      ['ros2 topic echo --once /door --qos-durability transient_local', 6],
      ['ros2 topic echo --once /door --qos-durability transient_local --qos-reliability reliable', 6],
      ['ros2 topic echo --once /door --qos-durability volatile', 5],
      ['ros2 topic echo --once /tf_static', 6],
      ['ros2 topic echo --once /tf_static --qos-durability transient_local --qos-reliability reliable', 6],
      ['ros2 topic echo --once /fast --qos-reliability best', 6],
      ['ros2 topic hz /fast', 5],
    ],
  },
  {
    id: 'launch files',
    ask: [
      [
        `cat > two.launch.py << 'END'
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        DeclareLaunchArgument('topic', default_value='chatter', description='Where the talker talks'),
        Node(package='demo_nodes_cpp', executable='talker', name='anna', remappings=[('chatter', LaunchConfiguration('topic'))]),
        Node(package='demo_nodes_py', executable='listener', name='ben', namespace='blue'),
    ])
END`,
      ],
      ['ros2 launch two.launch.py --show-args'],
      ['ros2 launch two.launch.py --print'],
      ['ros2 launch two.launch.py topic:=news', 4],
      ['ros2 launch two.launch.py nope:=1', 4],
      ['ros2 launch nope.launch.py'],
      ["printf 'def generate_launch_description(:' > bad.launch.py && ros2 launch bad.launch.py"],
      [
        `cat > one.launch.xml << 'END'
<launch>
  <arg name="who" default="carl"/>
  <node pkg="demo_nodes_cpp" exec="talker" name="$(var who)"/>
</launch>
END`,
      ],
      ['ros2 launch one.launch.xml', 3],
      ['ros2 launch one.launch.xml --show-args'],
      [
        `cat > one.launch.yaml << 'END'
launch:
  - node: {pkg: demo_nodes_cpp, exec: talker, name: dora}
END`,
      ],
      ['ros2 launch one.launch.yaml', 3],
    ],
  },
  {
    id: 'a program of my own',
    ask: [
      [
        `cat > count.py << 'END'
import rclpy
from rclpy.node import Node
from std_msgs.msg import Int32


class Count(Node):
    def __init__(self):
        super().__init__('count')
        self.declare_parameter('step', 2)
        self.pub = self.create_publisher(Int32, 'number', 10)
        self.n = 0
        self.create_timer(0.5, self.tick)

    def tick(self):
        self.n += self.get_parameter('step').value
        self.pub.publish(Int32(data=self.n))
        self.get_logger().info(f'n is {self.n}')


rclpy.init()
rclpy.spin(Count())
END`,
      ],
      ['python3 count.py', 3],
      ['python3 count.py --ros-args -p step:=5 -r number:=tally -r __node:=other', 3],
      ['python3 count.py --ros-args -p step:=five', 3],
      ['python3 count.py --ros-args --log-level error', 2],
      ["sed 's/Int32(data=self.n)/Int32(data=str(self.n))/' count.py > wrong.py && python3 wrong.py", 4],
      ["sed 's/std_msgs.msg/std_msg.msg/' count.py > wrong2.py && python3 wrong2.py", 4],
      ["sed 's/self.pub.publish(/self.pup.publish(/' count.py > wrong3.py && python3 wrong3.py", 4],
      ['python3 nope.py'],
    ],
  },
  {
    id: 'robot models',
    ask: [
      [
        `cat > mini.urdf << 'END'
<?xml version="1.0"?>
<robot name="mini">
  <link name="base_link"><visual><geometry><box size="0.3 0.2 0.1"/></geometry></visual></link>
  <link name="mast"/>
  <joint name="mast_joint" type="fixed"><parent link="base_link"/><child link="mast"/><origin xyz="0.1 0 0.2"/></joint>
</robot>
END`,
      ],
      ['check_urdf mini.urdf'],
      ['sed \'s/parent link="base_link"/parent link="base"/\' mini.urdf > bad.urdf && check_urdf bad.urdf'],
      ['check_urdf nope.urdf'],
      ['xacro mini.urdf'],
      [
        'ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat mini.urdf)"',
        3,
      ],
      ['ros2 run robot_state_publisher robot_state_publisher', 3],
    ],
  },
  {
    id: 'settings from files',
    nodes: ['ros2 run turtlesim turtlesim_node'],
    ask: [
      ['ros2 param dump /turtlesim > sim.yaml; cat sim.yaml'],
      ["sed -i 's/background_r: 69/background_r: 150/' sim.yaml && ros2 param load /turtlesim sim.yaml"],
      ['ros2 param get /turtlesim background_r'],
      ['ros2 run turtlesim turtlesim_node --ros-args -r __node:=second --params-file sim.yaml', 3],
      ['ros2 run turtlesim turtlesim_node --ros-args --params-file nope.yaml', 3],
      ['ros2 run turtlesim turtlesim_node --ros-args -p background_r:=red', 3],
      ['ros2 run turtlesim turtlesim_node --ros-args -r __node:=my-node', 3],
      ['ros2 daemon status'],
      ['ros2 daemon stop'],
      ['ros2 daemon status'],
      ['ros2 node list'],
      ['ROS_DOMAIN_ID=99 ros2 node list --no-daemon'],
      ['ros2 topic echo --once /rosout', 6],
    ],
  },
];
