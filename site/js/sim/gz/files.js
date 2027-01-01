// The files of the package kit_gazebo: worlds, the model of Kit for Gazebo, the bridge and the launch file.
// They are ordinary files for the real Gazebo too. tests/real/gazebo.py starts them there.
import { WORLDS } from '../world.js';

const n = (x) => String(Math.round(x * 1000) / 1000);
const PLUGINS = `    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
`;
const SENSORS = `    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors">
      <render_engine>ogre2</render_engine>
    </plugin>
    <plugin filename="gz-sim-imu-system" name="gz::sim::systems::Imu"/>
`;
const SUN = `    <light type="directional" name="sun">
      <pose>0 0 10 0 0 0</pose>
      <direction>-0.5 0.1 -0.9</direction>
      <cast_shadows>true</cast_shadows>
    </light>
`;
const PLANE = '<geometry><plane><normal>0 0 1</normal><size>100 100</size></plane></geometry>';
const GROUND = `    <model name="ground_plane">
      <static>true</static>
      <link name="link">
        <collision name="collision">${PLANE}</collision>
        <visual name="visual">${PLANE}</visual>
      </link>
    </model>
`;
/** A world file around some models. */
export const world = (name, models = '', { sensors = true, plugins = PLUGINS } = {}) => `<?xml version="1.0"?>
<sdf version="1.10">
  <world name="${name}">
    <physics name="1ms" type="ignored">
      <max_step_size>0.001</max_step_size>
      <real_time_factor>1.0</real_time_factor>
    </physics>
${plugins}${sensors ? SENSORS : ''}${SUN}${GROUND}${models}  </world>
</sdf>
`;
const both = (
  geometry,
  color,
  pad,
) => `${pad}<collision name="collision"><geometry>${geometry}</geometry></collision>
${pad}<visual name="visual">
${pad}  <geometry>${geometry}</geometry>
${pad}  <material><ambient>${color}</ambient><diffuse>${color}</diffuse></material>
${pad}</visual>
`;
const boxShape = (s) => `<box><size>${s.map(n).join(' ')}</size></box>`;
const roundShape = (r, h) => `<cylinder><radius>${n(r)}</radius><length>${n(h)}</length></cylinder>`;
const ballShape = (r) => `<sphere><radius>${n(r)}</radius></sphere>`;
/** One thing in a world: a box, a cylinder or a sphere. */
export function thing(
  name,
  kind,
  at,
  size,
  { fixed = false, color = '0.85 0.55 0.2 1', mass = 1, yaw = 0 } = {},
) {
  const shape =
    kind === 'box' ? boxShape(size) : kind === 'cylinder' ? roundShape(...size) : ballShape(size[0]);
  const z = kind === 'box' ? size[2] / 2 : kind === 'cylinder' ? size[1] / 2 : size[0];
  const [a, b, c] = size;
  const [i, j, k] = (
    kind === 'box'
      ? [(b * b + c * c) / 12, (a * a + c * c) / 12, (a * a + b * b) / 12]
      : kind === 'cylinder'
        ? [(a * a) / 4 + (b * b) / 12, (a * a) / 4 + (b * b) / 12, (a * a) / 2]
        : [0.4 * a * a, 0.4 * a * a, 0.4 * a * a]
  ).map((x) => String(Number((x * mass).toPrecision(3))));
  return `    <model name="${name}">
${fixed ? '      <static>true</static>\n' : ''}      <pose>${n(at[0])} ${n(at[1])} ${n(at[2] ?? z)} 0 0 ${n(yaw)}</pose>
      <link name="link">
${
  fixed
    ? ''
    : `        <inertial>
          <mass>${n(mass)}</mass>
          <inertia><ixx>${i}</ixx><iyy>${j}</iyy><izz>${k}</izz></inertia>
        </inertial>\n`
}${both(shape, color, '        ')}      </link>
    </model>
`;
}
/** Walls: one fixed model with a link for each piece. [x0, y0, x1, y1, height] */
const walls = (name, list, color = '0.9 0.88 0.82 1') => `    <model name="${name}">
      <static>true</static>
${list
  .map(
    ([x0, y0, x1, y1, h], i) => `      <link name="wall_${i + 1}">
        <pose>${n((x0 + x1) / 2)} ${n((y0 + y1) / 2)} ${n(h / 2)} 0 0 0</pose>
${both(boxShape([x1 - x0, y1 - y0, h]), color, '        ')}      </link>
`,
  )
  .join('')}    </model>
`;
const around = (x, y, h = 0.5, w = 0.1) => [
  [-x - w, -y - w, x + w, -y, h],
  [-x - w, y, x + w, y + w, h],
  [-x - w, -y, -x, y, h],
  [x, -y, x + w, y, h],
];

const ARENA = world(
  'arena',
  walls('walls', around(3, 3)) +
    thing('crate_1', 'box', [1.6, 0], [0.5, 0.5, 0.5]) +
    thing('crate_2', 'box', [-1.5, 1.5], [0.6, 0.4, 0.4], { yaw: 0.6 }) +
    thing('barrel', 'cylinder', [0.2, 1.9], [0.25, 0.6], { color: '0.15 0.45 0.75 1' }) +
    thing('post_1', 'cylinder', [-1.2, -1.4], [0.08, 0.8], { fixed: true, color: '0.7 0.7 0.7 1' }) +
    thing('post_2', 'cylinder', [1.2, -1.8], [0.08, 0.8], { fixed: true, color: '0.7 0.7 0.7 1' }) +
    thing('ball', 'sphere', [0.6, -1.2], [0.2], { color: '0.85 0.2 0.25 1' }),
);
// Six by six metres, one way from the middle to the exit at the right side.
const MAZE = world(
  'maze',
  walls('maze', [
    [-3.1, -3.1, 3.1, -3.0, 0.5],
    [-3.1, 3.0, 3.1, 3.1, 0.5],
    [-3.1, -3.0, -3.0, 3.0, 0.5],
    [3.0, -3.0, 3.1, 1.8, 0.5],
    [-1.05, -1.05, -0.95, 1.8, 0.5],
    [-0.95, -1.05, 1.05, -0.95, 0.5],
    [0.95, -0.95, 1.05, 0.6, 0.5],
    [-0.95, 1.7, 2.05, 1.8, 0.5],
    [1.95, -2.1, 2.05, 1.7, 0.5],
    [-2.05, -2.1, 1.95, -2.0, 0.5],
    [-2.05, -2.0, -1.95, 2.1, 0.5],
  ]),
);
const SHAPES = world(
  'shapes',
  thing('box', 'box', [0, 0], [1, 1, 1], { color: '1 0 0 1' }) +
    thing('cylinder', 'cylinder', [0, -1.5], [0.5, 1], { color: '0 1 0 1' }) +
    thing('sphere', 'sphere', [0, 1.5], [0.5], { color: '0 0 1 1' }),
  { sensors: false },
);
const COLORS = {
  wall: '0.9 0.88 0.82 1',
  bench: '0.79 0.6 0.39 1',
  crate: '0.85 0.64 0.29 1',
  post: '0.79 0.77 0.71 1',
  shelf: '0.55 0.6 0.65 1',
  cone: '0.93 0.42 0.17 1',
};
/** The worlds of kit_sim as files for Gazebo, so that the maps of Kit fit them. */
const known = (w) =>
  world(
    w.name,
    walls(
      'walls',
      w.boxes.filter((b) => b[5] === 'wall'),
    ) +
      w.boxes
        .filter((b) => b[5] !== 'wall')
        .map(([x0, y0, x1, y1, h, kind], i) =>
          thing(`${kind}_${i + 1}`, 'box', [(x0 + x1) / 2, (y0 + y1) / 2], [x1 - x0, y1 - y0, h], {
            fixed: true,
            color: COLORS[kind],
          }),
        )
        .join(''),
  );

// What comes with Gazebo itself. As in the real one, these two have no sensors system.
export const GZ_WORLDS = {
  'empty.sdf': world('empty', '', { sensors: false }),
  'shapes.sdf': SHAPES,
};
export const KIT_WORLDS = {
  'arena.sdf': ARENA,
  'maze.sdf': MAZE,
  ...Object.fromEntries(Object.entries(WORLDS).map(([name, w]) => [`${name}.sdf`, known(w)])),
};

const wheel = (side, y) => `  <link name="wheel_${side}_link">
    <inertial><mass value="0.1"/><inertia ixx="0.00007" ixy="0" ixz="0" iyy="0.00007" iyz="0" izz="0.000125"/></inertial>
    <visual><geometry><cylinder radius="\${wheel_radius}" length="0.03"/></geometry><material name="dark"/></visual>
    <collision><geometry><cylinder radius="\${wheel_radius}" length="0.03"/></geometry></collision>
  </link>
  <joint name="wheel_${side}_joint" type="continuous">
    <parent link="base_link"/><child link="wheel_${side}_link"/>
    <origin xyz="0 ${y} 0" rpy="-1.5708 0 0"/><axis xyz="0 0 1"/>
  </joint>
`;
const caster = (side, x) =>
  `    <collision name="caster_${side}"><origin xyz="${x} 0 -0.025"/><geometry><sphere radius="0.025"/></geometry></collision>\n`;
export const KIT_XACRO = `<?xml version="1.0"?>
<robot name="kit" xmlns:xacro="http://www.ros.org/wiki/xacro">
  <xacro:property name="wheel_radius" value="0.05"/>
  <xacro:property name="wheel_separation" value="0.26"/>

  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>

  <!-- the robot itself: every part that moves or bumps has a mass and a collision shape -->
  <link name="base_footprint"/>
  <joint name="base_joint" type="fixed">
    <parent link="base_footprint"/><child link="base_link"/><origin xyz="0 0 \${wheel_radius}"/>
  </joint>
  <link name="base_link">
    <inertial><origin xyz="0 0 0.03"/><mass value="1.6"/><inertia ixx="0.0127" ixy="0" ixz="0" iyy="0.0127" iyz="0" izz="0.0231"/></inertial>
    <visual><origin xyz="0 0 0.05"/><geometry><cylinder radius="0.17" length="0.09"/></geometry><material name="yellow"/></visual>
    <collision><origin xyz="0 0 0.05"/><geometry><cylinder radius="0.17" length="0.09"/></geometry></collision>
${caster('front', '0.13')}${caster('back', '-0.13')}  </link>

${wheel('left', '${wheel_separation / 2}')}
${wheel('right', '${-wheel_separation / 2}')}
  <link name="base_scan">
    <inertial><mass value="0.1"/><inertia ixx="0.0001" ixy="0" ixz="0" iyy="0.0001" iyz="0" izz="0.0001"/></inertial>
    <visual><geometry><cylinder radius="0.045" length="0.05"/></geometry><material name="dark"/></visual>
  </link>
  <joint name="scan_joint" type="fixed">
    <parent link="base_link"/><child link="base_scan"/><origin xyz="0 0 0.13"/>
  </joint>
  <link name="imu_link"/>
  <joint name="imu_joint" type="fixed">
    <parent link="base_link"/><child link="imu_link"/><origin xyz="0.04 0 0.02"/>
  </joint>
  <link name="camera_link">
    <visual><geometry><box size="0.03 0.09 0.03"/></geometry><material name="ivory"/></visual>
  </link>
  <joint name="camera_joint" type="fixed">
    <parent link="base_link"/><child link="camera_link"/><origin xyz="0.15 0 0.08"/>
  </joint>

  <!-- what only the simulator needs: the motors -->
  <gazebo>
    <plugin filename="gz-sim-diff-drive-system" name="gz::sim::systems::DiffDrive">
      <left_joint>wheel_left_joint</left_joint>
      <right_joint>wheel_right_joint</right_joint>
      <wheel_separation>\${wheel_separation}</wheel_separation>
      <wheel_radius>\${wheel_radius}</wheel_radius>
      <topic>cmd_vel</topic>
      <odom_topic>odom</odom_topic>
      <tf_topic>tf</tf_topic>
      <frame_id>odom</frame_id>
      <child_frame_id>base_footprint</child_frame_id>
      <odom_publish_frequency>30</odom_publish_frequency>
      <max_linear_velocity>0.6</max_linear_velocity>
      <max_angular_velocity>2.5</max_angular_velocity>
    </plugin>
    <plugin filename="gz-sim-joint-state-publisher-system" name="gz::sim::systems::JointStatePublisher">
      <topic>joint_states</topic>
      <joint_name>wheel_left_joint</joint_name>
      <joint_name>wheel_right_joint</joint_name>
    </plugin>
  </gazebo>

  <!-- and the sensors -->
  <gazebo reference="base_scan">
    <sensor name="lidar" type="gpu_lidar">
      <topic>scan</topic>
      <gz_frame_id>base_scan</gz_frame_id>
      <update_rate>10</update_rate>
      <visualize>true</visualize>
      <lidar>
        <scan>
          <horizontal>
            <samples>360</samples>
            <min_angle>0</min_angle>
            <max_angle>6.2657</max_angle>
          </horizontal>
        </scan>
        <range><min>0.12</min><max>8.0</max></range>
        <noise><type>gaussian</type><mean>0.0</mean><stddev>0.01</stddev></noise>
      </lidar>
    </sensor>
  </gazebo>
  <gazebo reference="imu_link">
    <sensor name="imu" type="imu">
      <topic>imu</topic>
      <gz_frame_id>imu_link</gz_frame_id>
      <update_rate>50</update_rate>
    </sensor>
  </gazebo>
  <gazebo reference="camera_link">
    <sensor name="camera" type="camera">
      <topic>camera/image_raw</topic>
      <gz_frame_id>camera_link</gz_frame_id>
      <update_rate>10</update_rate>
      <camera>
        <horizontal_fov>1.2</horizontal_fov>
        <image><width>320</width><height>240</height></image>
        <clip><near>0.05</near><far>20</far></clip>
      </camera>
    </sensor>
  </gazebo>
</robot>
`;

const line = (ros, gz, rosType, gzType, dir) => `- ros_topic_name: ${ros}
  gz_topic_name: ${gz}
  ros_type_name: ${rosType}
  gz_type_name: ${gzType}
  direction: ${dir}
`;
export const BRIDGE = `# What crosses between Gazebo and ROS 2, and in which direction
${line('/clock', '/clock', 'rosgraph_msgs/msg/Clock', 'gz.msgs.Clock', 'GZ_TO_ROS')}${line('/cmd_vel', '/cmd_vel', 'geometry_msgs/msg/Twist', 'gz.msgs.Twist', 'ROS_TO_GZ')}${line('/odom', '/odom', 'nav_msgs/msg/Odometry', 'gz.msgs.Odometry', 'GZ_TO_ROS')}${line('/tf', '/tf', 'tf2_msgs/msg/TFMessage', 'gz.msgs.Pose_V', 'GZ_TO_ROS')}${line('/joint_states', '/joint_states', 'sensor_msgs/msg/JointState', 'gz.msgs.Model', 'GZ_TO_ROS')}${line('/scan', '/scan', 'sensor_msgs/msg/LaserScan', 'gz.msgs.LaserScan', 'GZ_TO_ROS')}${line('/imu', '/imu', 'sensor_msgs/msg/Imu', 'gz.msgs.IMU', 'GZ_TO_ROS')}${line('/camera/image_raw', '/camera/image_raw', 'sensor_msgs/msg/Image', 'gz.msgs.Image', 'GZ_TO_ROS')}`;

export const SIM_LAUNCH = `from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument, IncludeLaunchDescription
from launch.substitutions import Command, LaunchConfiguration, PathJoinSubstitution
from launch_ros.actions import Node
from launch_ros.parameter_descriptions import ParameterValue
from launch_ros.substitutions import FindPackageShare


def generate_launch_description():
    here = FindPackageShare('kit_gazebo')
    model = PathJoinSubstitution([here, 'urdf', 'kit.urdf.xacro'])
    return LaunchDescription([
        DeclareLaunchArgument('world', default_value='arena', description='World to load: arena, maze, room, depot, yard ...'),
        DeclareLaunchArgument('options', default_value='-r', description='More words for gz sim. -r starts at once'),
        DeclareLaunchArgument('x', default_value='0.0', description='Start x'),
        DeclareLaunchArgument('y', default_value='0.0', description='Start y'),

        # 1. Gazebo with the world
        IncludeLaunchDescription(
            PathJoinSubstitution([FindPackageShare('ros_gz_sim'), 'launch', 'gz_sim.launch.py']),
            launch_arguments={'gz_args': [
                PathJoinSubstitution([here, 'worlds', LaunchConfiguration('world')]), '.sdf ',
                LaunchConfiguration('options')]}.items()),

        # 2. the model of the robot, for everybody
        Node(package='robot_state_publisher', executable='robot_state_publisher', output='screen',
             parameters=[{'robot_description': ParameterValue(Command(['xacro ', model]), value_type=str),
                          'use_sim_time': True}]),

        # 3. the robot itself, placed in the world
        Node(package='ros_gz_sim', executable='create', output='screen',
             arguments=['-name', 'kit', '-topic', 'robot_description', '-z', '0.01',
                        '-x', LaunchConfiguration('x'), '-y', LaunchConfiguration('y')]),

        # 4. the bridge between Gazebo and ROS 2
        Node(package='ros_gz_bridge', executable='parameter_bridge', output='screen',
             parameters=[{'config_file': PathJoinSubstitution([here, 'config', 'bridge.yaml'])}]),
    ])
`;
