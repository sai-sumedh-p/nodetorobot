// The files of two packages: kit_reach describes the arm "Reach", and
// kit_reach_moveit holds its MoveIt 2 configuration, as the Setup Assistant
// would write it.
const X = 'xmlns:xacro="http://www.ros.org/wiki/xacro"';
export const PARTS = `<?xml version="1.0"?>
<!-- Building blocks for simple robot arms. -->
<robot ${X}>
  <material name="blue"><color rgba="0.27 0.69 0.93 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>

  <!-- A link with one shape. The same shape is used to draw it and to check for collisions. -->
  <xacro:macro name="part" params="name color z mass *shape">
    <link name="\${name}">
      <visual>
        <origin xyz="0 0 \${z}"/>
        <geometry><xacro:insert_block name="shape"/></geometry>
        <material name="\${color}"/>
      </visual>
      <collision>
        <origin xyz="0 0 \${z}"/>
        <geometry><xacro:insert_block name="shape"/></geometry>
      </collision>
      <inertial>
        <origin xyz="0 0 \${z}"/>
        <mass value="\${mass}"/>
        <inertia ixx="\${mass*0.001}" ixy="0" ixz="0" iyy="\${mass*0.001}" iyz="0" izz="\${mass*0.001}"/>
      </inertial>
    </link>
  </xacro:macro>

  <!-- A joint that turns: about z like a turntable, or about y like an elbow. -->
  <xacro:macro name="hinge" params="name parent child z axis:='0 1 0' limit:=2.9">
    <joint name="\${name}" type="revolute">
      <parent link="\${parent}"/>
      <child link="\${child}"/>
      <origin xyz="0 0 \${z}"/>
      <axis xyz="\${axis}"/>
      <limit lower="\${-limit}" upper="\${limit}" effort="20" velocity="2.0"/>
    </joint>
  </xacro:macro>
</robot>
`;
export const REACH = `<?xml version="1.0"?>
<!-- Reach: an arm with six joints and a gripper, 85 cm long. -->
<robot name="reach" ${X}>
  <xacro:include filename="parts.xacro"/>
  <xacro:arg name="gripper" default="true"/>
  <xacro:property name="upper" value="0.30"/>
  <xacro:property name="lower" value="0.25"/>

  <link name="world"/>
  <joint name="base_joint" type="fixed"><parent link="world"/><child link="base_link"/></joint>
  <xacro:part name="base_link" color="dark" z="0.04" mass="3"><cylinder radius="0.06" length="0.08"/></xacro:part>

  <xacro:hinge name="pan_joint" parent="base_link" child="shoulder_link" z="0.08" axis="0 0 1"/>
  <xacro:part name="shoulder_link" color="blue" z="0.045" mass="1"><cylinder radius="0.045" length="0.09"/></xacro:part>
  <xacro:hinge name="shoulder_joint" parent="shoulder_link" child="upper_arm_link" z="0.08" limit="1.9"/>
  <xacro:part name="upper_arm_link" color="blue" z="\${upper/2}" mass="1"><box size="0.055 0.05 \${upper + 0.05}"/></xacro:part>
  <xacro:hinge name="elbow_joint" parent="upper_arm_link" child="forearm_link" z="\${upper}" limit="2.5"/>
  <xacro:part name="forearm_link" color="ivory" z="0.075" mass="0.8"><box size="0.048 0.044 0.17"/></xacro:part>
  <xacro:hinge name="forearm_joint" parent="forearm_link" child="wrist_roll_link" z="0.16" axis="0 0 1"/>
  <xacro:part name="wrist_roll_link" color="dark" z="\${(lower - 0.16)/2}" mass="0.3"><cylinder radius="0.02" length="\${lower - 0.16}"/></xacro:part>
  <xacro:hinge name="wrist_joint" parent="wrist_roll_link" child="wrist_link" z="\${lower - 0.16}" limit="2.0"/>
  <xacro:part name="wrist_link" color="blue" z="0.025" mass="0.3"><box size="0.036 0.036 0.07"/></xacro:part>
  <xacro:hinge name="hand_joint" parent="wrist_link" child="hand_link" z="0.06" axis="0 0 1"/>

  <xacro:part name="hand_link" color="dark" z="0.013" mass="0.2"><box size="0.034 0.10 0.026"/></xacro:part>
  <joint name="tool_joint" type="fixed"><parent link="hand_link"/><child link="tool_link"/><origin xyz="0 0 0.08"/></joint>
  <link name="tool_link"/>

  <xacro:if value="$(arg gripper)">
    <xacro:macro name="finger" params="side sign">
      <joint name="\${side}_finger_joint" type="prismatic">
        <parent link="hand_link"/>
        <child link="\${side}_finger_link"/>
        <origin xyz="0 \${sign*0.008} 0.03"/>
        <axis xyz="0 \${sign} 0"/>
        <limit lower="0" upper="0.04" effort="10" velocity="0.1"/>
        <xacro:if value="\${side == 'right'}"><mimic joint="left_finger_joint"/></xacro:if>
      </joint>
      <xacro:part name="\${side}_finger_link" color="ivory" z="0.03" mass="0.05"><box size="0.02 0.014 0.06"/></xacro:part>
    </xacro:macro>
    <xacro:finger side="left" sign="1"/>
    <xacro:finger side="right" sign="-1"/>
  </xacro:if>

  <ros2_control name="reach" type="system">
    <hardware><plugin>kit_hardware/ReachHardware</plugin></hardware>
    <xacro:macro name="moving" params="joint">
      <joint name="\${joint}"><command_interface name="position"/><state_interface name="position"/><state_interface name="velocity"/></joint>
    </xacro:macro>
    <xacro:moving joint="pan_joint"/>
    <xacro:moving joint="shoulder_joint"/>
    <xacro:moving joint="elbow_joint"/>
    <xacro:moving joint="forearm_joint"/>
    <xacro:moving joint="wrist_joint"/>
    <xacro:moving joint="hand_joint"/>
    <xacro:if value="$(arg gripper)"><xacro:moving joint="left_finger_joint"/></xacro:if>
  </ros2_control>
</robot>
`;
export const SRDF = (states) => `<?xml version="1.0"?>
<!-- What the URDF does not say: groups, named poses, and pairs that never touch. -->
<robot name="reach">
  <group name="arm"><chain base_link="base_link" tip_link="tool_link"/></group>
  <group name="hand"><joint name="left_finger_joint"/></group>
${states}  <end_effector name="gripper" parent_link="hand_link" group="hand" parent_group="arm"/>
  <passive_joint name="right_finger_joint"/>
  <disable_collisions link1="base_link" link2="shoulder_link" reason="Adjacent"/>
  <disable_collisions link1="base_link" link2="upper_arm_link" reason="Never"/>
  <disable_collisions link1="shoulder_link" link2="upper_arm_link" reason="Adjacent"/>
  <disable_collisions link1="shoulder_link" link2="forearm_link" reason="Never"/>
  <disable_collisions link1="upper_arm_link" link2="forearm_link" reason="Adjacent"/>
  <disable_collisions link1="forearm_link" link2="wrist_roll_link" reason="Adjacent"/>
  <disable_collisions link1="forearm_link" link2="wrist_link" reason="Never"/>
  <disable_collisions link1="wrist_roll_link" link2="wrist_link" reason="Adjacent"/>
  <disable_collisions link1="wrist_link" link2="hand_link" reason="Adjacent"/>
  <disable_collisions link1="wrist_link" link2="left_finger_link" reason="Never"/>
  <disable_collisions link1="wrist_link" link2="right_finger_link" reason="Never"/>
  <disable_collisions link1="hand_link" link2="left_finger_link" reason="Adjacent"/>
  <disable_collisions link1="hand_link" link2="right_finger_link" reason="Adjacent"/>
  <disable_collisions link1="left_finger_link" link2="right_finger_link" reason="Default"/>
</robot>
`;
export const stateXml = (S, joints) =>
  Object.entries(S)
    .flatMap(([g, l]) =>
      Object.entries(l).map(
        ([n, q]) =>
          `  <group_state name="${n}" group="${g}">\n${q.map((v, i) => `    <joint name="${joints[g][i]}" value="${v}"/>\n`).join('')}  </group_state>\n`,
      ),
    )
    .join('');
const J = ['pan_joint', 'shoulder_joint', 'elbow_joint', 'forearm_joint', 'wrist_joint', 'hand_joint'];
export const ROS2_CONTROLLERS = `controller_manager:
  ros__parameters:
    update_rate: 100
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
    arm_controller:
      type: joint_trajectory_controller/JointTrajectoryController
    gripper_controller:
      type: parallel_gripper_action_controller/GripperActionController

arm_controller:
  ros__parameters:
    joints:
${J.map((j) => `      - ${j}\n`).join('')}    command_interfaces: [position]
    state_interfaces: [position, velocity]

gripper_controller:
  ros__parameters:
    joint: left_finger_joint
    allow_stalling: true
`;
export const MOVEIT_CONTROLLERS = `# Which controller moves which joints.
moveit_controller_manager: moveit_simple_controller_manager/MoveItSimpleControllerManager

moveit_simple_controller_manager:
  controller_names:
    - arm_controller
    - gripper_controller

  arm_controller:
    type: FollowJointTrajectory
    action_ns: follow_joint_trajectory
    default: true
    joints:
${J.map((j) => `      - ${j}\n`).join('')}
  gripper_controller:
    type: ParallelGripperCommand
    action_ns: gripper_cmd
    default: true
    joints:
      - left_finger_joint

trajectory_execution:
  allowed_execution_duration_scaling: 1.2
  allowed_goal_duration_margin: 0.5
  allowed_start_tolerance: 0.01
`;
export const KINEMATICS = `arm:
  kinematics_solver: kdl_kinematics_plugin/KDLKinematicsPlugin
  kinematics_solver_search_resolution: 0.005
  kinematics_solver_timeout: 0.05
`;
export const JOINT_LIMITS = `# Slower than the motors allow. The scaling factors in a request are parts of these.
default_velocity_scaling_factor: 0.5
default_acceleration_scaling_factor: 0.5
joint_limits:
${J.map((j) => `  ${j}:\n    has_velocity_limits: true\n    max_velocity: 2.0\n    has_acceleration_limits: true\n    max_acceleration: 4.0\n`).join('')}`;
export const PILZ =
  'cartesian_limits:\n  max_trans_vel: 0.5\n  max_trans_acc: 1.0\n  max_trans_dec: -1.0\n  max_rot_vel: 1.5\n';
export const MOVEIT_CPP = `planning_scene_monitor_options:
  name: planning_scene_monitor
  robot_description: robot_description
  joint_state_topic: /joint_states
  attached_collision_object_topic: /moveit_cpp/planning_scene_monitor
  publish_planning_scene_topic: /moveit_cpp/publish_planning_scene
  monitored_planning_scene_topic: /moveit_cpp/monitored_planning_scene
  wait_for_initial_state_timeout: 10.0

planning_pipelines:
  pipeline_names: [ompl, pilz_industrial_motion_planner]

# Used by plan() without parameters.
plan_request_params:
  planning_attempts: 1
  planning_pipeline: ompl
  max_velocity_scaling_factor: 0.6
  max_acceleration_scaling_factor: 0.6

# Used with PlanRequestParameters(moveit, 'ompl_rrtc')
ompl_rrtc:
  plan_request_params:
    planning_attempts: 1
    planning_pipeline: ompl
    planner_id: RRTConnectkConfigDefault
    planning_time: 1.0
    max_velocity_scaling_factor: 0.6
    max_acceleration_scaling_factor: 0.6

# A straight line of the hand
pilz_lin:
  plan_request_params:
    planning_attempts: 1
    planning_pipeline: pilz_industrial_motion_planner
    planner_id: LIN
    planning_time: 1.0
    max_velocity_scaling_factor: 0.3
    max_acceleration_scaling_factor: 0.3

# All joints start and stop together
pilz_ptp:
  plan_request_params:
    planning_attempts: 1
    planning_pipeline: pilz_industrial_motion_planner
    planner_id: PTP
    planning_time: 1.0
    max_velocity_scaling_factor: 0.6
    max_acceleration_scaling_factor: 0.6
`;
