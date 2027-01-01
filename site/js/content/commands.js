// The command reference. [command, what it does, example]
export const COMMANDS = [
  [
    'Start things',
    'a1',
    [
      ['ros2 run <package> <program>', 'Start one program', 'ros2 run turtlesim turtlesim_node'],
      [
        'ros2 launch <package> <file>',
        'Start many programs with their settings',
        'ros2 launch kit_sim world.launch.py',
      ],
      [
        'ros2 launch ... name:=value',
        'Pass a launch argument',
        'ros2 launch kit_sim world.launch.py world:=room',
      ],
      [
        'ros2 launch ... --show-args',
        'List the arguments a launch file takes',
        'ros2 launch kit_sim world.launch.py --show-args',
      ],
      [
        '--ros-args -r old:=new',
        'Rename a topic for this run',
        'ros2 run turtlesim turtle_teleop_key --ros-args -r turtle1/cmd_vel:=/cmd_vel',
      ],
      [
        '--ros-args -r __ns:=/name',
        'Put a node into a namespace',
        'ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/blue',
      ],
      [
        '--ros-args -p name:=value',
        'Set one parameter at the start',
        'ros2 run turtlesim turtlesim_node --ros-args -p background_r:=120',
      ],
      [
        '--ros-args --params-file <file>',
        'Load parameters from a file',
        'ros2 run turtlesim turtlesim_node --ros-args --params-file sim.yaml',
      ],
      [
        '--ros-args --log-level debug',
        'Show more log messages',
        'ros2 run turtlesim turtlesim_node --ros-args --log-level debug',
      ],
    ],
  ],
  [
    'Nodes',
    'a2',
    [
      [
        "ros2 run --prefix '<command>' ...",
        'Start a program inside another one, such as a debugger',
        "ros2 run --prefix 'gdb -ex run --args' my_package my_node",
      ],
      ['ros2 node list', 'Every node in reach', 'ros2 node list'],
      ['ros2 node info <node>', 'What a node sends, receives and offers', 'ros2 node info /turtlesim'],
      ['ros2 doctor', 'Check the setup and look for loose ends', 'ros2 doctor'],
    ],
  ],
  [
    'Topics',
    'a3',
    [
      ['ros2 topic list -t', 'Topics with their message types', 'ros2 topic list -t'],
      ['ros2 topic echo <topic>', 'Print messages as they arrive', 'ros2 topic echo /turtle1/pose'],
      [
        'ros2 topic echo',
        'Without a name: choose from a list. Also for info, hz, bw, type, node info, param get, run',
        'ros2 topic echo',
      ],
      ['ros2 topic echo <topic> --once', 'Print one message', 'ros2 topic echo /scan --once --no-arr'],
      [
        'ros2 topic echo <topic> --field <path>',
        'Print one part of each message',
        'ros2 topic echo /odom --field pose.pose.position',
      ],
      [
        'ros2 topic info <topic> --verbose',
        'Who sends, who listens, and with which QoS',
        'ros2 topic info /scan --verbose',
      ],
      ['ros2 topic hz <topic>', 'Messages per second', 'ros2 topic hz /scan'],
      ['ros2 topic bw <topic>', 'Data per second', 'ros2 topic bw /scan'],
      ['ros2 topic delay <topic>', 'Age of messages when they arrive', 'ros2 topic delay /odom'],
      [
        'ros2 topic pub --once <topic> <type> "<values>"',
        'Send one message',
        'ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}"',
      ],
      [
        'ros2 topic pub --rate <hz> ...',
        'Keep sending',
        'ros2 topic pub --rate 10 /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 0.5}}"',
      ],
      ['ros2 topic find <type>', 'Topics that carry a type', 'ros2 topic find geometry_msgs/msg/Twist'],
      ['ros2 topic type <topic>', 'The type of one topic', 'ros2 topic type /scan'],
      [
        'ros2 topic echo <topic> --qos-durability transient_local --qos-reliability reliable',
        'Also get messages that were sent before. It needs both options',
        'ros2 topic echo /map --qos-durability transient_local --qos-reliability reliable --once --no-arr',
      ],
    ],
  ],
  [
    'Message types',
    'a4',
    [
      [
        'ros2 interface show <type>',
        'The fields of a message, service or action',
        'ros2 interface show geometry_msgs/msg/Twist',
      ],
      ['ros2 interface list', 'Every type there is', 'ros2 interface list --only-srvs'],
      ['ros2 interface package <package>', 'Types from one package', 'ros2 interface package geometry_msgs'],
      [
        'ros2 interface proto <type>',
        'A template to fill in',
        'ros2 interface proto geometry_msgs/msg/Twist',
      ],
    ],
  ],
  [
    'Services',
    'b1',
    [
      ['ros2 service list -t', 'Services with their types', 'ros2 service list -t'],
      [
        'ros2 service call <name> <type> "<values>"',
        'Ask, and wait for the answer',
        'ros2 service call /reset std_srvs/srv/Empty',
      ],
      ['ros2 service type <name>', 'The type of a service', 'ros2 service type /spawn'],
      ['ros2 service find <type>', 'Services of a type', 'ros2 service find std_srvs/srv/Empty'],
    ],
  ],
  [
    'Parameters',
    'b2',
    [
      ['ros2 param list', 'Parameters of all nodes', 'ros2 param list'],
      ['ros2 param get <node> <name>', 'Read one', 'ros2 param get /turtlesim background_r'],
      ['ros2 param get <name>', 'Read it from every node that has it', 'ros2 param get use_sim_time'],
      [
        'ros2 param set <node> <name> <value>',
        'Change it while the node runs',
        'ros2 param set /turtlesim background_r 200',
      ],
      [
        'ros2 param describe <node> <name>',
        'Type, limits and description',
        'ros2 param describe /turtlesim background_r',
      ],
      ['ros2 param dump <node>', 'All settings as YAML', 'ros2 param dump /turtlesim > sim.yaml'],
      [
        'ros2 param load <node> <file>',
        'Load settings into a running node',
        'ros2 param load /turtlesim sim.yaml',
      ],
    ],
  ],
  [
    'Actions',
    'b3',
    [
      ['ros2 action list -t', 'Actions with their types', 'ros2 action list -t'],
      ['ros2 action info <name>', 'Who offers it, who uses it', 'ros2 action info /navigate_to_pose'],
      [
        'ros2 action send_goal <name> <type> "<goal>" --feedback',
        'Start a job and follow it. Ctrl+C cancels.',
        'ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: 1.57}" --feedback',
      ],
    ],
  ],
  [
    'Recordings',
    'b4',
    [
      [
        'ros2 bag record -o <name> --topics <topics>',
        'Record topics into a folder',
        'ros2 bag record -o drive --topics /cmd_vel /odom',
      ],
      ['ros2 bag record --all', 'Record everything', 'ros2 bag record --all'],
      ['ros2 bag info <name>', 'What is inside', 'ros2 bag info drive'],
      ['ros2 bag play <name>', 'Publish it again', 'ros2 bag play drive'],
      ['ros2 bag play <name> --rate 2', 'Faster or slower', 'ros2 bag play drive --rate 2'],
    ],
  ],
  [
    'Workspaces and packages',
    'c1',
    [
      [
        'source /opt/ros/lyrical/setup.bash',
        'Tell this terminal where ROS 2 is',
        'source /opt/ros/lyrical/setup.bash',
      ],
      [
        'ros2 pkg create --build-type ament_python <name>',
        'New Python package',
        'ros2 pkg create --build-type ament_python --license Apache-2.0 my_package',
      ],
      [
        'ros2 pkg create --build-type ament_cmake <name>',
        'New C++ or interface package',
        'ros2 pkg create --build-type ament_cmake my_interfaces',
      ],
      ['colcon build', 'Build the workspace, from its top folder', 'colcon build'],
      [
        'colcon build --symlink-install',
        'Python edits work without building again',
        'colcon build --symlink-install',
      ],
      [
        'colcon build --packages-select <name>',
        'Build one package',
        'colcon build --packages-select my_package',
      ],
      ['source install/setup.bash', 'Make your packages visible here', 'source install/setup.bash'],
      ['ros2 pkg executables <package>', 'Programs in a package', 'ros2 pkg executables turtlesim'],
      ['colcon test', 'Run the tests', 'colcon test --packages-select my_package'],
      ['colcon test-result --verbose', 'See what failed', 'colcon test-result --verbose'],
      [
        'rosdep install --from-paths src --ignore-src -y',
        'Install everything that the packages in src need',
        'rosdep install --from-paths src --ignore-src -y',
      ],
      [
        'colcon build --packages-up-to <name>',
        'Build one package and all that it needs',
        'colcon build --packages-up-to my_robot',
      ],
    ],
  ],
  [
    'C++',
    'x2',
    [
      [
        'g++ -std=c++20 -Wall <file> -o <name>',
        'Compile one file',
        'g++ -std=c++20 -Wall filter.cpp -o filter',
      ],
      [
        'colcon build --cmake-args -DCMAKE_BUILD_TYPE=Release',
        'Fast programs for the robot',
        'colcon build --cmake-args -DCMAKE_BUILD_TYPE=Release',
      ],
      [
        'colcon build --cmake-args -DCMAKE_BUILD_TYPE=Debug',
        'Programs that a debugger can read',
        'colcon build --cmake-args -DCMAKE_BUILD_TYPE=Debug',
      ],
      [
        'g++ -g -fsanitize=address ...',
        'Stop at the first misuse of memory',
        'g++ -std=c++20 -g -fsanitize=address driver.cpp -o driver',
      ],
      [
        'colcon build --event-handlers console_direct+',
        'See all output while it builds',
        'colcon build --event-handlers console_direct+',
      ],
    ],
  ],
  [
    'Git',
    'l7',
    [
      ['git status', 'What has changed, and what comes next', 'git status'],
      ['git diff', 'The changes, line by line', 'git diff'],
      [
        'git add <file> && git commit -m "<text>"',
        'Save a step',
        'git add . && git commit -m "Add the lidar driver"',
      ],
      ['git log --oneline', 'All saved steps, newest first', 'git log --oneline'],
      ['git switch -c <name>', 'A new branch to try something', 'git switch -c faster-turns'],
      ['git merge <branch>', 'Bring a branch into this one', 'git merge faster-turns'],
      ['git restore <file>', 'Throw away changes to a file', 'git restore params.yaml'],
      ['git clone <address>', 'Get a project from the web', 'git clone https://github.com/ros2/examples.git'],
      ['git pull / git push', 'Get the work of others, send yours', 'git pull --rebase && git push'],
    ],
  ],
  [
    'Frames and models',
    'd1',
    [
      [
        'ros2 run tf2_ros tf2_echo <parent> <child>',
        'Where one frame is inside another',
        'ros2 run tf2_ros tf2_echo odom base_link',
      ],
      ['ros2 run tf2_tools view_frames', 'Draw the whole tree', 'ros2 run tf2_tools view_frames'],
      [
        'ros2 run tf2_ros static_transform_publisher',
        'Fix one frame to another',
        'ros2 run tf2_ros static_transform_publisher --x 0.1 --z 0.2 --frame-id base_link --child-frame-id laser',
      ],
      [
        'ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat <file>)"',
        'Publish the frames of a robot model',
        'ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat mini.urdf)"',
      ],
      ['check_urdf <file>', 'Find mistakes in a model', 'check_urdf mini.urdf'],
      ['xacro <file>', 'Turn a Xacro file into plain URDF', 'xacro robot.urdf.xacro > robot.urdf'],
      ['xacro <file> name:=value', 'The same, with an argument', 'xacro robot.urdf.xacro gripper:=true'],
    ],
  ],
  [
    'Lifecycles and components',
    'e4',
    [
      ['ros2 lifecycle nodes', 'Managed nodes', 'ros2 lifecycle nodes'],
      ['ros2 lifecycle get <node>', 'Its state', 'ros2 lifecycle get /amcl'],
      [
        'ros2 lifecycle set <node> <transition>',
        'configure, activate, deactivate, cleanup, shutdown',
        'ros2 lifecycle set /lc_talker configure',
      ],
      ['ros2 component list', 'Containers and what they hold', 'ros2 component list'],
      [
        'ros2 component load <container> <package> <plugin>',
        'Add a node to a running process',
        'ros2 component load /ComponentManager composition composition::Talker',
      ],
    ],
  ],
  [
    'Gazebo',
    'concepts/gazebo',
    [
      ['gz sim -r <world>', 'Start a world, and let time run at once', 'gz sim -r empty.sdf'],
      ['gz topic -l', 'The topics inside Gazebo', 'gz topic -l'],
      ['gz topic -e -t <topic>', 'Listen to one of them', 'gz topic -e -t /stats -n 1'],
      ['gz topic -i -t <topic>', 'Who sends it, who listens, and its type', 'gz topic -i -t /clock'],
      ['gz model --list', 'Everything that stands in the world', 'gz model --list'],
      ['gz model -m <model> -p', 'Where a model really is', 'gz model -m ground_plane -p'],
      ['gz sdf -k <file>', 'Find mistakes in a world or a model', 'gz sdf -k my_world.sdf'],
      [
        'ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="-r <world>"',
        'The same as gz sim, from a launch file',
        'ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="-r empty.sdf"',
      ],
      [
        'ros2 run ros_gz_sim create -name <name> -topic robot_description',
        'Put a robot into the world',
        'ros2 run ros_gz_sim create -name kit -topic robot_description -z 0.01',
      ],
      [
        'ros2 run ros_gz_bridge parameter_bridge <topic>@<ROS type>[<Gazebo type>',
        'Carry a topic from Gazebo to ROS 2. With ] it goes the other way',
        'ros2 run ros_gz_bridge parameter_bridge /clock@rosgraph_msgs/msg/Clock[gz.msgs.Clock',
      ],
      [
        'ros2 run ros_gz_bridge parameter_bridge --ros-args -p config_file:=<file>',
        'The same for many topics, from a file',
        'ros2 run ros_gz_bridge parameter_bridge --ros-args -p config_file:=bridge.yaml',
      ],
    ],
  ],
  [
    'Mapping and navigation',
    'f3',
    [
      [
        'ros2 launch slam_toolbox online_async_launch.py',
        'Draw a map while driving',
        'ros2 launch slam_toolbox online_async_launch.py',
      ],
      [
        'ros2 run nav2_map_server map_saver_cli -f <name>',
        'Save the map',
        'ros2 run nav2_map_server map_saver_cli -f ~/my_map',
      ],
      [
        'ros2 launch nav2_bringup bringup_launch.py map:=<file>',
        'Start localization and navigation',
        'ros2 launch kit_navigation navigation.launch.py',
      ],
      [
        'ros2 topic pub --once /initialpose ...',
        'Tell amcl where the robot is',
        'ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"',
      ],
    ],
  ],
  [
    'Controllers',
    'g1',
    [
      [
        'ros2 control list_controllers',
        'Loaded controllers and their state',
        'ros2 control list_controllers',
      ],
      [
        'ros2 control list_hardware_interfaces',
        'What can be commanded and read',
        'ros2 control list_hardware_interfaces',
      ],
      [
        'ros2 run controller_manager spawner <name>',
        'Load, configure and activate',
        'ros2 run controller_manager spawner arm_controller',
      ],
      [
        'ros2 control switch_controllers',
        'Hand over in one step',
        'ros2 control switch_controllers --deactivate jog_controller --activate arm_controller',
      ],
    ],
  ],
  [
    'Robot arms',
    'm3',
    [
      [
        'ros2 launch <arm>_moveit_config demo.launch.py',
        'MoveIt with a pretend arm, to try things',
        'ros2 launch kit_reach_moveit demo.launch.py',
      ],
      [
        'ros2 action send_goal /arm_controller/follow_joint_trajectory ...',
        'Move the joints without MoveIt',
        'ros2 action list -t',
      ],
      [
        'ros2 topic echo /joint_states --once',
        'Where every joint is now',
        'ros2 topic echo /joint_states --once',
      ],
    ],
  ],
  [
    'Networks and security',
    'h2',
    [
      ['export ROS_DOMAIN_ID=<number>', 'Your own channel, 0 to 101', 'export ROS_DOMAIN_ID=42'],
      [
        'export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST',
        'Talk to this computer only',
        'export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST',
      ],
      [
        'ros2 multicast receive / send',
        'Test whether two computers can find each other',
        'ros2 multicast receive',
      ],
      ['ros2 security create_keystore <folder>', 'A place for keys', 'ros2 security create_keystore ~/keys'],
      [
        'ros2 security create_enclave <folder> <name>',
        'Keys for one program',
        'ros2 security create_enclave ~/keys /talker',
      ],
      ['ros2 daemon stop', 'Clear a stale view of the network', 'ros2 daemon stop'],
    ],
  ],
];
export const GLOSSARY = [
  ['Action', 'A long job with a goal, feedback on the way and a result. It can be cancelled.', 'b3'],
  [
    'Callback',
    'A function you hand to ROS. It runs when something happens, such as a message arriving.',
    'c3',
  ],
  ['Callback group', 'Decides which callbacks of a node may run at the same time.', 'e3'],
  ['cmd_vel', 'The usual topic for movement commands: speed forward and turning speed.', 'a4'],
  ['Component', 'A node that is loaded into a shared process.', 'e5'],
  ['Costmap', 'A map where every cell says how bad it would be to be there.', 'f5'],
  ['DDS', 'The standard for exchanging data that ROS 2 uses underneath by default.', 'e1'],
  ['Domain ID', 'A number that separates robots on the same network.', 'h2'],
  ['Durability', 'Whether a topic keeps its last messages for latecomers.', 'e2'],
  ['Executor', 'The part that picks the next callback and runs it.', 'e3'],
  ['Frame', 'A point and a direction to measure from.', 'd1'],
  ['Launch file', 'Starts many programs with the right names and settings.', 'c6'],
  ['Lifecycle node', 'A node that waits for permission before it starts working.', 'e4'],
  ['Message', 'One packet of data with fixed fields.', 'a3'],
  ['Namespace', 'A prefix for node and topic names, like a folder.', 'a5'],
  ['Node', 'One running program with one job.', 'a1'],
  ['Odometry', 'The position estimated from the wheels. Smooth, but it drifts.', 'f1'],
  ['Overlay', 'A workspace that lies on top of the installed packages.', 'c1'],
  ['Package', 'A folder with code, a name and a list of what it needs.', 'c1'],
  ['Parameter', 'A setting of a node that can be changed while it runs.', 'b2'],
  ['QoS', 'Quality of Service: how reliably and for how long messages are delivered.', 'e1'],
  ['Quaternion', 'Four numbers that describe an orientation without ambiguity.', 'd2'],
  ['Remapping', 'Replacing a name when a node starts.', 'a5'],
  ['Service', 'A question with one answer.', 'b1'],
  ['SLAM', 'Drawing a map and finding yourself on it at the same time.', 'f3'],
  ['Sourcing', 'Reading a setup file so that a terminal knows where the packages are.', 'c1'],
  ['tf2', 'Keeps track of all frames over time.', 'd3'],
  ['Topic', 'A named channel for messages. Any number may send, any number may listen.', 'a1'],
  ['Trajectory', 'A list of positions with times.', 'g2'],
  ['URDF', 'The description of a robot: links and joints.', 'd4'],
];
