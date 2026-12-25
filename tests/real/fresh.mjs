// Commands that nobody has looked at while correcting the simulator. They show
// how good it is with something new. The message types are drawn by chance.
import { DEFS } from '../../site/js/engine/msgdefs.js';
import { SCENES } from './scenes.mjs';

/** The same draw on every computer (mulberry32). */
let seed = 20261225;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const draw = (list, n) => {
  const l = [...list];
  return Array.from({ length: n }, () => l.splice(Math.floor(random() * l.length), 1)[0]);
};
// Only packages that are in the container osrf/ros:DISTRO-desktop.
const THERE =
  /^(std_msgs|geometry_msgs|sensor_msgs|nav_msgs|std_srvs|shape_msgs|trajectory_msgs|visualization_msgs|diagnostic_msgs|action_msgs|rcl_interfaces|lifecycle_msgs|composition_interfaces|rosgraph_msgs|example_interfaces|tf2_msgs|unique_identifier_msgs)\//;
const seen = new Set(
  SCENES.flatMap((s) => s.ask).flatMap((a) =>
    [...String(a[0] ?? a.c).matchAll(/\w+\/(msg|srv|action)\/\w+/g)].map((m) => m[0]),
  ),
);
const types = [...DEFS.matchAll(/^== (\S+)$/gm)]
  .map((m) => m[1])
  .filter((t) => THERE.test(t) && !seen.has(t));

export const FRESH = [
  {
    id: 'drawn message types',
    ask: [
      ...draw(types, 40).map((t) => [`ros2 interface show ${t}`]),
      ...draw(
        types.filter((t) => /\/msg\//.test(t)),
        10,
      ).map((t) => [`ros2 interface proto ${t}`]),
    ],
  },
  {
    id: 'settings of a stranger',
    nodes: ['ros2 run demo_nodes_cpp parameter_blackboard'],
    ask: [
      ['ros2 node list'],
      ['ros2 node info /parameter_blackboard'],
      ['ros2 param list'],
      ['ros2 param set /parameter_blackboard speed 1.5'],
      ['ros2 param set /parameter_blackboard name kit'],
      ['ros2 param set /parameter_blackboard wheels 4'],
      ['ros2 param set /parameter_blackboard lights true'],
      ['ros2 param set /parameter_blackboard gains "[1.0, 0.5]"'],
      ['ros2 param get /parameter_blackboard speed'],
      ['ros2 param get /parameter_blackboard name'],
      ['ros2 param get /parameter_blackboard wheels'],
      ['ros2 param get /parameter_blackboard lights'],
      ['ros2 param get /parameter_blackboard gains'],
      ['ros2 param set /parameter_blackboard wheels four'],
      ['ros2 param get /parameter_blackboard wheels'],
      ['ros2 param describe /parameter_blackboard gains'],
      ['ros2 param list /parameter_blackboard'],
      ['ros2 param dump /parameter_blackboard'],
      ['ros2 param delete /parameter_blackboard name'],
      ['ros2 param get /parameter_blackboard name'],
    ],
  },
  {
    id: 'two turtles',
    nodes: [
      'ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/left',
      'ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/right -p background_b:=20',
    ],
    ask: [
      ['ros2 node list'],
      ['ros2 topic list'],
      ['ros2 topic list -t'],
      ['ros2 topic find turtlesim_msgs/msg/Pose'],
      ['ros2 topic info /left/turtle1/cmd_vel'],
      ['ros2 service list'],
      ['ros2 service find std_srvs/srv/Empty'],
      ['ros2 action list'],
      ['ros2 param get /right/turtlesim background_b'],
      ['ros2 param get /left/turtlesim background_b'],
      ['ros2 param get /turtlesim background_b'],
      [
        'ros2 service call /right/spawn turtlesim_msgs/srv/Spawn "{x: 1.5, y: 8.0, theta: 3.14, name: \'\'}"',
        9,
      ],
      ['ros2 topic echo --once /right/turtle2/pose', 8],
      [
        'ros2 service call /right/turtle2/teleport_relative turtlesim_msgs/srv/TeleportRelative "{linear: 1.0, angular: 1.57}"',
        9,
      ],
      ['ros2 service call /left/kill turtlesim_msgs/srv/Kill "{name: nobody}"', 9],
      ['ros2 topic pub --once /left/turtle1/cmd_vel geometry_msgs/msg/Twist', 9],
      ['ros2 topic pub --once /left/turtle1/cmd_vel geometry_msgs/msg/Twist "[1, 2]"', 9],
      ['ros2 topic pub --once /left/turtle1/cmd_vel geometry_msgs/msg/Pose "{position: {x: 1}}"', 6],
      ['ros2 node info /right/turtlesim'],
      ['ros2 action info /left/turtle1/rotate_absolute -t'],
    ],
  },
  {
    id: 'more mistakes',
    ask: [
      ['ros2 run'],
      ['ros2 run demo_nodes_cpp'],
      ['ros2 run demo_nodes_cpp Talker'],
      ['ros2 pkg executables demo_nodes_py'],
      ['ros2 pkg executables tf2_ros'],
      ['ros2 pkg prefix rclcpp'],
      ['ros2 pkg prefix'],
      ['ros2 pkg xml turtlesim --tag name'],
      ['ros2 pkg xml nope'],
      ['ros2 interface packages --only-actions'],
      ['ros2 interface show std_msgs/String'],
      ['ros2 interface show geometry_msgs/srv/Twist'],
      ['ros2 interface show'],
      ['ros2 topic info'],
      ['ros2 topic info /nothing --verbose'],
      ['ros2 topic hz /nothing', 5],
      ['ros2 topic pub -r 0 /x std_msgs/msg/String "data: a"', 5],
      ['ros2 topic pub -r fast /x std_msgs/msg/String "data: a"', 5],
      ['ros2 topic echo --once --field data /x std_msgs/msg/String', 4],
      ['ros2 service call'],
      ['ros2 service call /nothing', 5],
      ['ros2 action send_goal /nothing example_interfaces/action/Fibonacci "{order: 3}"', 5],
      ['ros2 action send_goal /nothing example_interfaces/action/Fibonaci "{order: 3}"', 5],
      ['ros2 param get'],
      ['ros2 param get /nothing a'],
      ['ros2 param load /nothing nope.yaml'],
      ['ros2 lifecycle set /nothing configure'],
      ['ros2 lifecycle set'],
      ['ros2 component load /nothing composition composition::Talker', 6],
      ['ros2 component types'],
      ['ros2 launch'],
      ['ros2 launch demo_nodes_cpp nope.launch.py'],
      ['ros2 launch demo_nodes_cpp talker_listener_launch.py --show-args'],
      ['ros2 daemon'],
      ['ros2 multicast receive', 3],
      ['ros2 security list_enclaves nope'],
    ],
  },
  {
    id: 'launch files with mistakes',
    ask: [
      [
        'printf \'from launch import LaunchDescription\\nfrom launch_ros.actions import Node\\n\\n\\ndef generate_launch_description():\\n    return LaunchDescription([Node(package="demo_nodes_cpp", executable="talkr")])\\n\' > a.launch.py && ros2 launch a.launch.py',
        6,
      ],
      [
        'printf \'from launch import LaunchDescription\\nfrom launch_ros.actions import Node\\n\\n\\ndef generate_launch_description():\\n    return LaunchDescription([Node(package="demo_node_cpp", executable="talker")])\\n\' > b.launch.py && ros2 launch b.launch.py',
        6,
      ],
      [
        'printf \'from launch import LaunchDescription\\n\\n\\ndef generate_launch_description():\\n    return LaunchDescription([Node(package="demo_nodes_cpp", executable="talker")])\\n\' > c.launch.py && ros2 launch c.launch.py',
        6,
      ],
      ["printf 'from lunch import LaunchDescription\\n' > d.launch.py && ros2 launch d.launch.py", 6],
      ["printf 'x = 1\\n' > e.launch.py && ros2 launch e.launch.py", 6],
      [
        'printf \'<launch>\\n  <node pkg="demo_nodes_cpp" exec="talkr"/>\\n</launch>\\n\' > f.launch.xml && ros2 launch f.launch.xml',
        6,
      ],
      [
        'printf \'<launch>\\n  <node pkg="demo_nodes_cpp"/>\\n</launch>\\n\' > g.launch.xml && ros2 launch g.launch.xml',
        6,
      ],
      [
        'printf \'<launch>\\n  <node pkg="demo_nodes_cpp" exec="talker">\\n</launch>\\n\' > h.launch.xml && ros2 launch h.launch.xml',
        6,
      ],
    ],
  },
];
