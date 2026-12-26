// The sandbox: a computer without a task, and recipes to begin with. The test
// tests/sandbox.mjs runs all of them.
const R = (t, c) => ({ t, c });
export default {
  title: 'ROS 2 simulator',
  goal: 'A whole ROS 2 computer in your browser, to try things on. No Ubuntu and no Docker needed. Your files stay here.',
  terms: 2,
  views: ['robot', 'graph'],
  tabs: ['robot', 'graph', 'frames', 'plot', 'log', 'files', 'tree', 'procs', 'git'],
  keep: true,
  steps: [],
  groups: [
    {
      t: 'Drive something',
      recipes: [
        {
          t: 'Turtles',
          open: true,
          md: 'The smallest robot there is. Click into terminal 2 and use the arrow keys.',
          cmds: [R(1, 'ros2 run turtlesim turtlesim_node'), R(2, 'ros2 run turtlesim turtle_teleop_key')],
        },
        {
          t: 'Kit in the depot',
          md: 'A simulated robot with a lidar. In terminal 2, press i to drive, j and l to turn, k to stop.',
          cmds: [
            R(1, 'ros2 launch kit_sim world.launch.py'),
            R(2, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'),
          ],
        },
        {
          t: 'Draw a map',
          md: 'Start Kit in the depot first. Drive around with the keyboard, switch on the Map layer, then save.',
          cmds: [
            R(3, 'ros2 launch slam_toolbox online_async_launch.py'),
            R(4, 'ros2 run nav2_map_server map_saver_cli -f ~/my_map'),
          ],
        },
        {
          t: 'Navigate',
          md: 'Start Kit in the depot, without the mapping. Use *Set pose* where Kit stands, then *Set goal* anywhere.',
          cmds: [R(3, 'ros2 launch kit_navigation navigation.launch.py')],
        },
      ],
    },
    {
      t: 'Arms and balance',
      recipes: [
        {
          t: 'An arm with MoveIt 2',
          md: 'The arm Reach has six joints and a gripper. When everything has started, choose a goal in the panel on the right side of the robot view, press *Plan* and then *Execute*.',
          cmds: [R(1, 'ros2 launch kit_reach_moveit demo.launch.py')],
        },
        {
          t: "Kit's small arm",
          md: 'Controllers, trajectories and a cube to pick up.',
          cmds: [
            R(1, 'ros2 launch kit_arm arm.launch.py'),
            R(
              2,
              'ros2 run controller_manager spawner joint_state_broadcaster arm_controller gripper_controller',
            ),
            R(
              2,
              'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.6, 0.9, 1.0], time_from_start: {sec: 2}}]}}"',
            ),
          ],
        },
        {
          t: 'A robot on two wheels',
          md: 'It runs in MuJoCo, a real physics engine. A hand holds it until the first command for its motors comes. Here is one that is not very clever. The [physics lab](#tools/physics) has a better one.',
          cmds: [
            R(1, 'ros2 launch kit_physics balance.launch.py'),
            R(2, 'ros2 topic echo /imu --field orientation'),
            R(
              3,
              'ros2 topic pub --rate 50 /effort_controller/commands std_msgs/msg/Float64MultiArray "{data: [0.05, 0.05]}"',
            ),
          ],
        },
      ],
    },
    {
      t: 'Write code',
      recipes: [
        {
          t: 'A package in Python',
          md: 'Make a workspace and a package, then open the Code view and write.',
          cmds: [
            R(2, 'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src'),
            R(
              2,
              'ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name my_node my_package',
            ),
            R(2, 'cd ~/ros2_ws && colcon build --symlink-install && source install/setup.bash'),
            R(2, 'ros2 run my_package my_node'),
          ],
        },
        {
          t: 'A package in C++',
          md: 'The same with CMake and a real compiler. The first build loads the compiler, about 40 MB. It needs a browser from 2026.',
          cmds: [
            R(2, 'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src'),
            R(
              2,
              'ros2 pkg create --build-type ament_cmake --license Apache-2.0 --dependencies rclcpp std_msgs --node-name fast_node my_cpp_package',
            ),
            R(2, 'cd ~/ros2_ws && colcon build && source install/setup.bash'),
            R(2, 'ros2 run my_cpp_package fast_node'),
          ],
        },
        {
          t: 'A project from GitHub',
          md: 'This fetches the official examples from the real github.com, builds one and runs it. Any public project works, as long as it is not too large and needs only packages that are installed here.',
          cmds: [
            R(
              2,
              'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src && git clone https://github.com/ros2/examples.git',
            ),
            R(
              2,
              'cd ~/ros2_ws && colcon build --packages-select examples_rclpy_minimal_publisher && source install/setup.bash',
            ),
            R(2, 'ros2 run examples_rclpy_minimal_publisher publisher_member_function'),
          ],
        },
        {
          t: 'NumPy',
          md: 'Python has NumPy here. Type `python3` for a Python that answers line by line.',
          cmds: [
            R(2, `python3 -c "import numpy as np; print(np.linalg.inv(np.array([[2.0, 1.0], [1.0, 3.0]])))"`),
          ],
        },
      ],
    },
    {
      t: 'Look inside',
      recipes: [
        {
          t: 'Record and look at it later',
          md: 'Start Kit or the turtles first. Stop the recording with Ctrl+C. Then you can open it in the [recording viewer](#tools/recording).',
          cmds: [R(2, 'ros2 bag record --all -o my_drive'), R(2, 'ros2 bag info my_drive')],
        },
        {
          t: 'Two robots that do not hear each other',
          md: 'Every domain is a network of its own. The listener stays silent until both have the same number.',
          cmds: [
            R(1, 'ROS_DOMAIN_ID=5 ros2 run demo_nodes_cpp talker'),
            R(2, 'ROS_DOMAIN_ID=6 ros2 run demo_nodes_py listener'),
          ],
        },
        {
          t: 'Show me the frames of an arm',
          md: 'A robot model, its joints with sliders, and all frames.',
          cmds: [
            R(1, 'ros2 launch kit_reach view.launch.py'),
            R(2, 'ros2 run tf2_ros tf2_echo world tool_link'),
          ],
        },
      ],
    },
  ],
};
