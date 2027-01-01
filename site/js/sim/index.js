// Installs Kit and the navigation and control stacks on a simulated computer.
import { extensions, PREFIX } from '../engine/index.js';
import { WORLDS } from './world.js';
import { baseDriver, lidarDriver, obstacleMonitor, simNode, speedLimiter } from './robot.js';
import { KIT_URDF, checkUrdf, jointStatePublisher, robotStatePublisher } from './urdf.js';
import { xacroCommand } from './xacro.js';
import { mappingPackages, rasterMap, writeMap } from './mapping.js';
import { NAV2_PARAMS, NAV_IR, nav2Packages } from './nav2.js';
import { ARM_URDF, CONTROLLERS, controlPackages } from './control.js';
import {
  JOINT_LIMITS,
  KINEMATICS,
  MOVEIT_CONTROLLERS,
  MOVEIT_CPP,
  PARTS,
  PILZ,
  REACH,
  ROS2_CONTROLLERS,
  SRDF,
  stateXml,
} from './reachfiles.js';
import { moveitPackages, pythonSide } from './moveit.js';
import { ARM, STATES } from './reach.js';
import { parseYaml } from '../engine/yaml.js';
import { simulate } from './physics.js';
import { installGazebo } from './gz/index.js';
import { DRAW_MAP, GO_TO_POINT, NAV2_A_TO_B } from './navprograms.js';

const cfg = (name) => ({ s: 'config', name });
const share = (pkg, ...rest) => ({ s: 'path', parts: [{ s: 'share', pkg }, ...rest] });
const rsp = (file, extra = {}) => ({
  type: 'node',
  pkg: 'robot_state_publisher',
  exec: 'robot_state_publisher',
  output: 'screen',
  params: [
    {
      robot_description: {
        s: 'value',
        v: { s: 'command', cmd: ['cat ', share('kit_description', 'urdf', file)] },
        t: 'str',
      },
      ...extra,
    },
  ],
});

// ---- the arm Reach with MoveIt 2 ----
const model = (...more) => ({
  s: 'value',
  v: { s: 'command', cmd: ['xacro ', share('kit_reach', 'urdf', 'reach.urdf.xacro'), ...more] },
  t: 'str',
});
const semantic = {
  s: 'value',
  v: { s: 'command', cmd: ['cat ', share('kit_reach_moveit', 'config', 'reach.srdf')] },
  t: 'str',
};
const spawn = (...names) => ({
  type: 'node',
  pkg: 'controller_manager',
  exec: 'spawner',
  args: names,
  output: 'screen',
});
const CONFIG = {
  'kinematics.yaml': KINEMATICS,
  'joint_limits.yaml': JOINT_LIMITS,
  'moveit_controllers.yaml': MOVEIT_CONTROLLERS,
  'pilz_cartesian_limits.yaml': PILZ,
  'moveit_cpp.yaml': MOVEIT_CPP,
};
const DEMO = `from launch import LaunchDescription
from launch_ros.actions import Node
from launch.substitutions import Command, PathJoinSubstitution
from launch_ros.parameter_descriptions import ParameterValue
from launch_ros.substitutions import FindPackageShare
from moveit_configs_utils import MoveItConfigsBuilder


def generate_launch_description():
    config = MoveItConfigsBuilder('reach', package_name='kit_reach_moveit').to_moveit_configs()
    controllers = PathJoinSubstitution([FindPackageShare('kit_reach_moveit'), 'config', 'ros2_controllers.yaml'])
    model = PathJoinSubstitution([FindPackageShare('kit_reach'), 'urdf', 'reach.urdf.xacro'])
    return LaunchDescription([
        # the model of the arm, for everybody
        Node(package='robot_state_publisher', executable='robot_state_publisher',
             parameters=[{'robot_description': ParameterValue(Command(['xacro ', model]), value_type=str)}]),
        # the motors, and the controllers that move them
        Node(package='controller_manager', executable='ros2_control_node', parameters=[controllers]),
        Node(package='controller_manager', executable='spawner',
             arguments=['joint_state_broadcaster', 'arm_controller', 'gripper_controller']),
        # MoveIt itself
        Node(package='moveit_ros_move_group', executable='move_group', parameters=[config.to_dict()], output='screen'),
        Node(package='rviz2', executable='rviz2'),
    ])
`;
const reachNodes = [
  {
    type: 'node',
    pkg: 'robot_state_publisher',
    exec: 'robot_state_publisher',
    params: [{ robot_description: model() }],
  },
  {
    type: 'node',
    pkg: 'controller_manager',
    exec: 'ros2_control_node',
    params: [share('kit_reach_moveit', 'config', 'ros2_controllers.yaml')],
  },
  spawn('joint_state_broadcaster', 'arm_controller', 'gripper_controller'),
];
function installReach(sys) {
  for (const k of moveitPackages) sys.addPackage(k);
  sys.answers = {
    ...sys.answers,
    moveit: (o, j, send) =>
      o.call === 'open' ? pythonSide.open(o, j, send) : pythonSide[o.call](o, j.moveit.get(o.m), sys),
  };
  sys.addPackage({
    name: 'kit_reach',
    desc: 'The arm Reach: six joints and a gripper.',
    share: { 'urdf/parts.xacro': PARTS, 'urdf/reach.urdf.xacro': REACH },
    launch: {
      'view.launch.py': {
        ir: [
          {
            type: 'arg',
            name: 'model',
            default: '/opt/ros/lyrical/share/kit_reach/urdf/reach.urdf.xacro',
            desc: 'Xacro file of the robot to show',
          },
          {
            type: 'node',
            pkg: 'robot_state_publisher',
            exec: 'robot_state_publisher',
            output: 'screen',
            params: [
              {
                robot_description: {
                  s: 'value',
                  v: { s: 'command', cmd: ['xacro ', cfg('model')] },
                  t: 'str',
                },
              },
            ],
          },
          { type: 'node', pkg: 'joint_state_publisher_gui', exec: 'joint_state_publisher_gui' },
          { type: 'node', pkg: 'rviz2', exec: 'rviz2' },
        ],
      },
    },
  });
  const settings = Object.fromEntries(
    Object.entries(CONFIG).map(([f, t]) => [`${PREFIX}/share/kit_reach_moveit/config/${f}`, parseYaml(t)]),
  );
  sys.addPackage({
    name: 'kit_reach_moveit',
    desc: 'MoveIt 2 configuration for the arm Reach.',
    settings,
    share: {
      'config/reach.srdf': SRDF(stateXml(STATES, { arm: ARM, hand: ['left_finger_joint'] })),
      'config/ros2_controllers.yaml': ROS2_CONTROLLERS,
      ...Object.fromEntries(Object.entries(CONFIG).map(([f, t]) => [`config/${f}`, t])),
    },
    launch: {
      'demo.launch.py': {
        text: DEMO,
        ir: [
          ...reachNodes,
          {
            type: 'node',
            pkg: 'moveit_ros_move_group',
            exec: 'move_group',
            output: 'screen',
            params: [{ robot_description_semantic: semantic }],
          },
          { type: 'node', pkg: 'rviz2', exec: 'rviz2' },
        ],
      },
      'arm.launch.py': { ir: reachNodes },
    },
  });
}

function install(sys) {
  for (const k of [...mappingPackages, ...nav2Packages, ...controlPackages]) sys.addPackage(k);
  installReach(sys);
  sys.addPackage({
    name: 'robot_state_publisher',
    desc: 'Package for publishing the state of a robot to tf2.',
    execs: { robot_state_publisher: robotStatePublisher },
  });
  sys.addPackage({
    name: 'joint_state_publisher',
    type: 'ament_python',
    desc: 'A node for publishing joint angles, either through a gui, or with default values.',
    execs: { joint_state_publisher: jointStatePublisher(false) },
  });
  sys.addPackage({
    name: 'joint_state_publisher_gui',
    type: 'ament_python',
    desc: 'A GUI for the joint_state_publisher.',
    execs: { joint_state_publisher_gui: jointStatePublisher(true) },
  });
  sys.addPackage({
    name: 'kit_description',
    desc: 'Robot model of Kit.',
    share: { 'urdf/kit.urdf': KIT_URDF, 'urdf/kit_arm.urdf': ARM_URDF },
    launch: {
      'display.launch.py': {
        ir: [rsp('kit.urdf'), { type: 'node', pkg: 'joint_state_publisher', exec: 'joint_state_publisher' }],
      },
    },
  });
  sys.addPackage({
    name: 'kit_sim',
    desc: 'Simulated worlds for Kit.',
    execs: { kit_sim: simNode },
    launch: {
      'world.launch.py': {
        ir: [
          {
            type: 'arg',
            name: 'world',
            default: 'depot',
            desc: `World to load: ${Object.keys(WORLDS).join(', ')}`,
          },
          { type: 'arg', name: 'x', default: '0.0', desc: 'Start x' },
          { type: 'arg', name: 'y', default: '0.0', desc: 'Start y' },
          {
            type: 'node',
            pkg: 'kit_sim',
            exec: 'kit_sim',
            output: 'screen',
            params: [{ world: { s: 'value', v: cfg('world'), t: 'str' }, x: cfg('x'), y: cfg('y') }],
          },
          rsp('kit.urdf', { use_sim_time: true }),
        ],
      },
    },
  });
  sys.addPackage({
    name: 'kit_bringup',
    desc: 'Drivers for the real Kit.',
    execs: {
      base_driver: baseDriver,
      lidar_driver: lidarDriver,
      speed_limiter: speedLimiter,
      obstacle_monitor: obstacleMonitor,
    },
    launch: {
      'robot.launch.py': {
        ir: [
          { type: 'node', pkg: 'kit_bringup', exec: 'base_driver', output: 'screen' },
          { type: 'node', pkg: 'kit_bringup', exec: 'lidar_driver', output: 'screen' },
          rsp('kit.urdf'),
        ],
      },
    },
  });
  sys.addPackage({
    name: 'kit_navigation',
    desc: 'Maps and Nav2 settings for Kit.',
    share: {
      'params/nav2_params.yaml': NAV2_PARAMS,
      'examples/go_to_point.py': GO_TO_POINT,
      'examples/draw_map.py': DRAW_MAP,
      'examples/nav2_a_to_b.py': NAV2_A_TO_B,
    },
    launch: { 'navigation.launch.py': { ir: NAV_IR } },
  });
  sys.addPackage({
    name: 'kit_arm',
    desc: "ros2_control setup for Kit's arm.",
    share: { 'config/controllers.yaml': CONTROLLERS },
    launch: {
      'arm.launch.py': {
        ir: [
          rsp('kit_arm.urdf'),
          {
            type: 'node',
            pkg: 'controller_manager',
            exec: 'ros2_control_node',
            output: 'screen',
            params: [share('kit_arm', 'config', 'controllers.yaml')],
          },
        ],
      },
    },
  });
  const phys = (m, text) => ({
    ir: [{ type: 'node', pkg: 'kit_physics', exec: 'simulate', output: 'screen', params: [{ model: m }] }],
    text,
  });
  sys.addPackage({
    name: 'kit_physics',
    desc: 'Robots in MuJoCo, a real physics engine.',
    execs: { simulate },
    launch: { 'balance.launch.py': phys('balance'), 'walker.launch.py': phys('walker') },
  });
  for (const h of Object.values(sys.hosts)) {
    h.fs.mkdir(`${PREFIX}/share/kit_navigation/maps`, { parents: true, sys: true });
    for (const w of Object.values(WORLDS))
      writeMap(h.fs, `${PREFIX}/share/kit_navigation/maps/${w.name}`, rasterMap(w), { sys: true });
  }
  installGazebo(sys);
  sys.bin.xacro = { ros: true, run: xacroCommand };
  sys.bin.check_urdf = { run: checkUrdf };
}
extensions.push(install);
