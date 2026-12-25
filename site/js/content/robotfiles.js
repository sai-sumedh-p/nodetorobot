// Made by tools/robot-files.mjs. The files that each robot in the menus of the
// tools needs: for every project one list of "folder|file|file".
export const FILES = {
  model: {
    so101: [
      [
        'SO-ARM100/Simulation/SO101/assets/|base_motor_holder_so101_v1.stl|base_so101_v2.stl|motor_holder_so101_base_v1.stl|motor_holder_so101_wrist_v1.stl|moving_jaw_so101_v1.stl|rotation_pitch_so101_v1.stl|sts3215_03a_no_horn_v1.stl|sts3215_03a_v1.stl|under_arm_so101_v1.stl|upper_arm_so101_v1.stl|waveshare_mounting_plate_so101_v2.stl|wrist_roll_follower_so101_v1.stl|wrist_roll_pitch_so101_v2.stl',
        'SO-ARM100/Simulation/SO101/|so101_new_calib.urdf',
      ],
    ],
    burger: [
      [
        'turtlebot3/turtlebot3_description/meshes/bases/|burger_base.stl',
        'turtlebot3/turtlebot3_description/meshes/sensors/|lds.stl',
        'turtlebot3/turtlebot3_description/meshes/wheels/|left_tire.stl|right_tire.stl',
        'turtlebot3/turtlebot3_description/|package.xml',
        'turtlebot3/turtlebot3_description/urdf/|turtlebot3_burger.urdf',
      ],
    ],
    turtlebot4: [
      [
        'turtlebot4/turtlebot4_description/meshes/|camera_bracket.dae|oakd_pro.dae|rplidar.dae|shell.dae|shell_collision.dae|tower_sensor_plate.dae|tower_standoff.dae|weight_block.dae',
        'turtlebot4/turtlebot4_description/|package.xml',
        'turtlebot4/turtlebot4_description/urdf/sensors/|camera_bracket.urdf.xacro|oakd.urdf.xacro|rplidar.urdf.xacro',
        'turtlebot4/turtlebot4_description/urdf/standard/|tower_sensor_plate.urdf.xacro|tower_standoff.urdf.xacro|turtlebot4.urdf.xacro|weight_block.urdf.xacro',
      ],
      [
        'create3_sim/irobot_create_common/irobot_create_control/|package.xml',
        'create3_sim/irobot_create_common/irobot_create_description/meshes/|body_visual.dae|bumper_collision.dae|bumper_visual.dae',
        'create3_sim/irobot_create_common/irobot_create_description/|package.xml',
        'create3_sim/irobot_create_common/irobot_create_description/urdf/|bumper.urdf.xacro|button.urdf.xacro|caster.urdf.xacro|common_properties.urdf.xacro|create3.urdf.xacro|wheel.urdf.xacro|wheel_drop.urdf.xacro|wheel_with_wheeldrop.urdf.xacro',
        'create3_sim/irobot_create_common/irobot_create_description/urdf/sensors/|cliff_sensor.urdf.xacro|imu.urdf.xacro|ir_intensity.urdf.xacro|ir_opcode_receivers.urdf.xacro|optical_mouse.urdf.xacro',
      ],
    ],
    ur5e: [
      [
        'Universal_Robots_ROS2_Description/config/ur5e/|default_kinematics.yaml|joint_limits.yaml|physical_parameters.yaml|visual_parameters.yaml',
        'Universal_Robots_ROS2_Description/meshes/ur5e/collision/|base.stl|forearm.stl|shoulder.stl|upperarm.stl|wrist1.stl|wrist2.stl|wrist3.stl',
        'Universal_Robots_ROS2_Description/meshes/ur5e/visual/|base.dae|forearm.dae|shoulder.dae|upperarm.dae|wrist1.dae|wrist2.dae|wrist3.dae',
        'Universal_Robots_ROS2_Description/|package.xml',
        'Universal_Robots_ROS2_Description/urdf/inc/|ur_common.xacro',
        'Universal_Robots_ROS2_Description/urdf/|ur.urdf.xacro|ur_macro.xacro',
      ],
    ],
    fr3: [
      [
        'franka_description/end_effectors/common/|franka_hand.xacro|utils.xacro',
        'franka_description/end_effectors/franka_hand/|inertials.yaml',
        'franka_description/meshes/robot_ee/franka_hand_white/collision/|hand.stl',
        'franka_description/meshes/robot_ee/franka_hand_white/visual/|finger.dae|hand.dae',
        'franka_description/meshes/robots/fr3/collision/|link0.stl|link1.stl|link2.stl|link3.stl|link4.stl|link5.stl|link6.stl|link7.stl',
        'franka_description/meshes/robots/fr3/visual/|link0.dae|link1.dae|link2.dae|link3.dae|link4.dae|link5.dae|link6.dae|link7.dae',
        'franka_description/|package.xml',
        'franka_description/robots/common/|franka_arm.xacro|franka_robot.xacro|utils.xacro',
        'franka_description/robots/fr3/|accelerometers.yaml|dynamics.yaml|fr3.urdf.xacro|inertials.yaml|joint_limits.yaml|kinematics.yaml',
      ],
    ],
    gen3: [
      [
        'ros2_kortex/kortex_description/arms/gen3/7dof/meshes/|base_link.dae|bracelet_no_vision_link.dae|forearm_link.dae|half_arm_1_link.dae|half_arm_2_link.dae|shoulder_link.dae|spherical_wrist_1_link.dae|spherical_wrist_2_link.dae',
        'ros2_kortex/kortex_description/arms/gen3/7dof/urdf/|gen3_macro.xacro|kortex.ros2_control.xacro',
        'ros2_kortex/kortex_description/config/|initial_positions.yaml',
        'ros2_kortex/kortex_description/|package.xml',
        'ros2_kortex/kortex_description/robots/|gen3.xacro|kortex_robot.xacro',
      ],
    ],
    go2: [
      [
        'unitree_ros/robots/go2_description/dae/|base.dae|calf.dae|calf_mirror.dae|foot.dae|hip.dae|thigh.dae|thigh_mirror.dae',
        'unitree_ros/robots/go2_description/|package.xml',
        'unitree_ros/robots/go2_description/urdf/|go2_description.urdf',
      ],
    ],
  },
  physics: {
    so101: [
      [
        'mujoco_menagerie/robotstudio_so101/assets/|base_motor_holder_so101_v1.stl|base_so101_v2.stl|motor_holder_so101_base_v1.stl|motor_holder_so101_wrist_v1.stl|moving_jaw_so101_gripper_part0_v1.stl|moving_jaw_so101_gripper_part1_v1.stl|moving_jaw_so101_gripper_v1.stl|moving_jaw_so101_v1.stl|rotation_pitch_so101_v1.stl|sts3215_03a_no_horn_v1.stl|sts3215_03a_v1.stl|under_arm_so101_v1.stl|upper_arm_so101_v1.stl|waveshare_mounting_plate_so101_v2.stl|wrist_roll_follower_so101_camera_mount.stl|wrist_roll_follower_so101_gripper_part0_v1.stl|wrist_roll_follower_so101_v1.stl|wrist_roll_pitch_so101_v2.stl',
        'mujoco_menagerie/robotstudio_so101/|scene.xml|so101.xml',
      ],
    ],
    wx250s: [
      [
        'mujoco_menagerie/trossen_wx250s/assets/|interbotix_black.png|wx250s_10_gripper_finger.stl|wx250s_1_base.stl|wx250s_2_shoulder.stl|wx250s_3_upper_arm.stl|wx250s_4_upper_forearm.stl|wx250s_5_lower_forearm.stl|wx250s_6_wrist.stl|wx250s_7_gripper.stl|wx250s_8_gripper_prop.stl|wx250s_9_gripper_bar.stl',
        'mujoco_menagerie/trossen_wx250s/|scene.xml|wx250s.xml',
      ],
    ],
    crazyflie: [
      [
        'mujoco_menagerie/bitcraze_crazyflie_2/assets/|cf2_0.obj|cf2_1.obj|cf2_2.obj|cf2_3.obj|cf2_4.obj|cf2_5.obj|cf2_6.obj|cf2_collision_0.obj|cf2_collision_1.obj|cf2_collision_10.obj|cf2_collision_11.obj|cf2_collision_12.obj|cf2_collision_13.obj|cf2_collision_14.obj|cf2_collision_15.obj|cf2_collision_16.obj|cf2_collision_17.obj|cf2_collision_18.obj|cf2_collision_19.obj|cf2_collision_2.obj|cf2_collision_20.obj|cf2_collision_21.obj|cf2_collision_22.obj|cf2_collision_23.obj|cf2_collision_24.obj|cf2_collision_25.obj|cf2_collision_26.obj|cf2_collision_27.obj|cf2_collision_28.obj|cf2_collision_29.obj|cf2_collision_3.obj|cf2_collision_30.obj|cf2_collision_31.obj|cf2_collision_4.obj|cf2_collision_5.obj|cf2_collision_6.obj|cf2_collision_7.obj|cf2_collision_8.obj|cf2_collision_9.obj',
        'mujoco_menagerie/bitcraze_crazyflie_2/|cf2.xml|scene.xml',
      ],
    ],
    panda: [
      [
        'mujoco_menagerie/franka_emika_panda/assets/|finger_0.obj|finger_1.obj|hand.stl|hand_0.obj|hand_1.obj|hand_2.obj|hand_3.obj|hand_4.obj|link0.stl|link0_0.obj|link0_1.obj|link0_10.obj|link0_11.obj|link0_2.obj|link0_3.obj|link0_4.obj|link0_5.obj|link0_7.obj|link0_8.obj|link0_9.obj|link1.obj|link1.stl|link2.obj|link2.stl|link3.stl|link3_0.obj|link3_1.obj|link3_2.obj|link3_3.obj|link4.stl|link4_0.obj|link4_1.obj|link4_2.obj|link4_3.obj|link5_0.obj|link5_1.obj|link5_2.obj|link5_collision_0.obj|link5_collision_1.obj|link5_collision_2.obj|link6.stl|link6_0.obj|link6_1.obj|link6_10.obj|link6_11.obj|link6_12.obj|link6_13.obj|link6_14.obj|link6_15.obj|link6_16.obj|link6_2.obj|link6_3.obj|link6_4.obj|link6_5.obj|link6_6.obj|link6_7.obj|link6_8.obj|link6_9.obj|link7.stl|link7_0.obj|link7_1.obj|link7_2.obj|link7_3.obj|link7_4.obj|link7_5.obj|link7_6.obj|link7_7.obj',
        'mujoco_menagerie/franka_emika_panda/|panda.xml|scene.xml',
      ],
    ],
    go2: [
      [
        'mujoco_menagerie/unitree_go2/assets/|base_0.obj|base_1.obj|base_2.obj|base_3.obj|base_4.obj|calf_0.obj|calf_1.obj|calf_mirror_0.obj|calf_mirror_1.obj|foot.obj|hip_0.obj|hip_1.obj|thigh_0.obj|thigh_1.obj|thigh_mirror_0.obj|thigh_mirror_1.obj',
        'mujoco_menagerie/unitree_go2/|go2.xml|scene.xml',
      ],
    ],
    shadow: [
      [
        'mujoco_menagerie/shadow_hand/assets/|f_distal_pst.obj|f_knuckle.obj|f_middle.obj|f_proximal.obj|forearm_0.obj|forearm_1.obj|forearm_collision.obj|lf_metacarpal.obj|palm.obj|th_distal_pst.obj|th_middle.obj|th_proximal.obj|wrist.obj',
        'mujoco_menagerie/shadow_hand/|right_hand.xml|scene_right.xml',
      ],
    ],
  },
};
export const listOf = (tool, id) =>
  FILES[tool][id]?.map((l) =>
    l.flatMap((x) => {
      const [d, ...n] = x.split('|');
      return n.map((f) => d + f);
    }),
  );
