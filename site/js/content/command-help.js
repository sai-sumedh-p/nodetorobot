// Excerpts are captured from the simulator. tests/command-pages.mjs replays each command.
// These switches are accepted for practice, but need a ROS 2 installation to take effect.
const realOnly = (text) => 'Only on a ROS 2 computer. ' + text;
const since = (version, text) => text + ` New in ${version}. Jazzy and older do not know this option.`;
export const help = {
  'ros2-bag-record': {
    output: "Starting recording to 'drive'",
    read: 'Kit sends odometry as the recorder runs. Press Ctrl+C to finish the bag, then inspect it with the bag info command. A topic that sent nothing will have no samples.',
    options: [
      ['-o drive', 'Name the new recording folder.'],
      ['--topics', 'Choose the channels to store, separated by spaces.'],
      ['--all', 'Record all available topics instead of naming just a few.'],
    ],
    mistakes: [
      'The destination must be new. Choose another folder name on the next run.',
      'A listed topic can still have zero messages. Check for a publisher before recording.',
      'Let the recorder finish after Ctrl+C so that it can write the metadata.',
    ],
  },
  'ros2-bag-info': {
    output: 'Storage id:        mcap',
    read: 'This example records Kit standing still for about two seconds. Compare the odometry count with the command count. Kit reports its pose even when nobody is driving.',
    options: [
      ['--sort count', 'Order the topics by message count.'],
      ['--sort type', 'Group the entries by message type.'],
      ['--storage mcap', 'Select the storage plugin explicitly if needed.'],
    ],
    mistakes: [
      'Use the path to the recording folder. A topic name does not identify a bag.',
      'If metadata is missing, check that the recorder has closed and all files were copied.',
      'A high count does not necessarily mean a large file. Image messages can be much bigger than poses.',
    ],
  },
  'ros2-bag-play': {
    output: '[rosbag2_player]: Set rate to 1',
    read: 'Kit has stopped publishing before playback starts. These recorded odometry messages describe a stationary robot. Playback ends when the last message is sent.',
    options: [
      ['--rate 0.5', 'Replay at half speed.'],
      ['--loop', 'Start over at the end of the recording.'],
      ['--topics /odom', 'Replay only odometry from this bag.'],
    ],
    mistakes: [
      'Start subscribers first. They can miss the first messages of a short bag.',
      'Stop a live publisher on the same channel before comparing two runs.',
      'Recorded velocity commands can move hardware. Keep playback isolated from real robot drivers.',
    ],
  },
  'ros2-control-list-controllers': {
    output: 'arm_controller joint_trajectory_controller/JointTrajectoryController  active',
    read: 'The first column names the arm controller. The middle identifies its plugin. The last column tells you whether it can currently command the joints.',
    options: [
      ['--claimed-interfaces', 'Show which hardware interfaces each active controller owns.'],
      ['--verbose', 'Request additional controller details.'],
      ['-c /controller_manager', realOnly('Choose a manager by name. Kit has just one.')],
    ],
    mistakes: [
      'If the request waits, check the manager namespace and that the launch is still running.',
      'A loaded but inactive controller cannot move the arm. Activate it before sending a goal.',
      'If activation fails, check for another controller claiming the same command interfaces.',
    ],
  },
  'ros2-lifecycle-set': {
    output: 'Transitioning successful',
    read: 'Configure moves the talker from unconfigured to inactive. It is ready but silent. Use the activate transition next to let it publish.',
    options: [
      ['--timeout 5', since('Lyrical', realOnly('Allow five seconds for the transition response.'))],
      ['--no-daemon', realOnly('Discover the managed node without the local daemon.')],
    ],
    mistakes: [
      'An ordinary node does not expose lifecycle services. Start a managed node first.',
      'Calling configure twice is invalid here. Check the current state before choosing the next transition.',
      'Do not confuse a state with a transition. Request activate to enter the active state.',
    ],
  },

  'ros2-pkg-create': {
    output: 'creating ./my_package/package.xml',
    read: 'Look for my_package inside the current folder. The second my_package inside it is the Python module. On your own workspace, create packages inside src.',
    options: [
      ['--build-type ament_python', 'Generate a Python package with setup.py.'],
      ['--node-name greet', 'Add a starter executable called greet.'],
      ['--dependencies rclpy', 'Put the Python client library in the manifest.'],
    ],
    mistakes: [
      'If the folder already exists, choose another package name. Start again resets this demo.',
      'Use lowercase letters and underscores for portable package names.',
      'Creating files does not register the package. Build and source before looking for its nodes.',
    ],
  },
  'rosdep-install': {
    output: '#All required rosdeps installed successfully',
    read: 'The example scans src from the workspace root. Package installation here affects only the simulation.',
    options: [
      ['--from-paths src', 'Look under src for package manifests.'],
      ['--ignore-src', 'Skip dependencies supplied by packages in the workspace.'],
      ['-y', 'Accept installation prompts. Omit this on a computer if you want to review them.'],
    ],
    mistakes: [
      'If src does not exist, check the working directory before installing.',
      'An unresolved key can be a misspelling in package.xml. Check the dependency name.',
      'After adding a new import, declare its dependency in the manifest. This scan does not read your source code.',
    ],
  },
  'colcon-build': {
    output: 'Finished <<< my_package',
    read: 'Wait for the summary. The build directory holds intermediate files, install holds the overlay and log holds diagnostics. The first Python build loads the runtime.',
    options: [
      ['--packages-select my_package', 'Rebuild just this package.'],
      ['--packages-up-to my_package', 'Include the packages it depends on in the workspace.'],
      ['--symlink-install', 'Use links where possible to speed up edits to installed files.'],
    ],
    mistakes: [
      'Zero packages? Check that the manifest is under src and build from the workspace root.',
      'If a dependency fails, read its first error before chasing the packages that were aborted.',
      'If an old program still runs, source install/setup.bash in the terminal that starts it.',
    ],
  },
  'colcon-test': {
    output: 'Summary: 1 package finished',
    read: 'This workspace has a small test for distance at constant speed. The summary counts packages. Read the test results to see whether individual checks passed.',
    options: [
      ['--packages-select my_package', 'Limit the run to this package.'],
      ['--pytest-args -k distance', 'Ask pytest to run tests matching distance.'],
      ['--ctest-args -R speed', 'In a CMake package, select CTest names matching speed.'],
    ],
    mistakes: [
      'Build the package before testing it. The test runner needs its build directory.',
      'If a new test is missing, use a test_ filename and a test_ function name.',
      'A finished package can contain failed tests. Review the result report before trusting the run.',
    ],
  },
  'colcon-test-result': {
    output: 'Summary: 6 tests, 0 errors, 0 failures, 5 skipped',
    read: 'One distance test ran. The five generated linter checks are skipped in this simulator. Count the skipped checks before reporting coverage.',
    options: [
      ['--verbose', 'Include the messages from failing tests.'],
      ['--all', 'List successful result files too.'],
    ],
    mistakes: [
      'Zero tests can mean no saved results. Run the tests first.',
      'This command reads files without running your edits. Repeat the tests after changing code.',
      'A skipped check did not pass or fail. Check which tools or conditions it needs.',
    ],
  },

  'ros2-interface-show': {
    output: 'Vector3  linear\n\tfloat64 x\n\tfloat64 y\n\tfloat64 z',
    read: 'Twist contains two vectors. On a wheeled robot, linear.x usually sets forward speed and angular.z sets the turning rate.',
    options: [
      ['--no-comments', 'Show only the field layout.'],
      ['--all-comments', realOnly('Include the comments inside nested definitions.')],
    ],
    mistakes: [
      'Supply a type here. A topic name belongs in topic info.',
      'The name Twist is case sensitive. Check the capital T.',
      'Keep the fields nested in YAML. A bare x value leaves out which vector you mean.',
    ],
  },
  'ros2-service-call': {
    output: 'response:\nstd_srvs.srv.Empty_Response()',
    read: 'An empty response means the call returned. If the turtle was already at home you may see no change.',
    options: [
      [
        '--timeout 3',
        since(
          'Lyrical',
          'Wait up to three seconds for a reply. Here the limit applies to finding the service.',
        ),
      ],
      ['--rate 1', 'Repeat once per second. Use only for calls that are safe to repeat.'],
    ],
    mistakes: [
      'If the client waits for a server, check that turtlesim offers /reset.',
      'Check the service type. Empty here belongs to std_srvs, not std_msgs.',
      'To erase the trail without resetting the pose, use /clear instead of /reset.',
    ],
    view: true,
  },
  'ros2-param-get': {
    output: 'Integer value is: 69',
    read: 'This is the red channel of the turtle background. Read its value before trying a new colour so you can restore it.',
    options: [
      ['--hide-type', 'Print only the value for use in a script.'],
      ['--timeout 5', realOnly('Allow five seconds for the node to appear.')],
    ],
    mistakes: [
      'Put the node before the parameter name.',
      'If the parameter is unset, list the parameters on that node and check the spelling.',
      'A YAML file may be out of date. Read the live parameter to check changes made after startup.',
    ],
  },
  'ros2-param-set': {
    output: 'Set parameter successful',
    read: 'The background takes on a stronger red tint. Start again restores the original setting before replaying this change.',
    options: [
      ['--service-timeout 3', since('Lyrical', realOnly('Limit the wait for a reply.'))],
      ['--atomic', since('Lyrical', 'Ask the node to accept all changes together or reject them together.')],
    ],
    mistakes: [
      'Use an integer for this channel. A decimal such as 200.0 has a different type.',
      'A node can reject an out-of-range value. Check param describe before retrying.',
      'Runtime changes are lost on restart. Dump the settings to YAML if you need them later.',
    ],
    view: true,
  },
  'ros2-action-send-goal': {
    output: 'Goal finished with status: SUCCEEDED',
    read: 'The turtle turns to a heading near a quarter turn. The remaining angle shrinks as it turns. Goal acceptance and successful completion are separate events.',
    options: [
      ['--feedback', 'Print updates while the goal runs.'],
      ['--timeout 5', realOnly('Wait up to five seconds for the action server.')],
    ],
    mistakes: [
      'The target is an absolute heading in radians. Repeating the same goal does not add another quarter turn.',
      'Use the type shown by action list -t. Older turtle packages may use a different package name.',
      'Send only goal fields. The remaining angle belongs to the feedback.',
    ],
    view: true,
  },

  'ros2-topic-pub': {
    output:
      'publishing #1: geometry_msgs.msg.Twist(linear=geometry_msgs.msg.Vector3(x=0.3, y=0.0, z=0.0), angular=geometry_msgs.msg.Vector3(x=0.0, y=0.0, z=0.0))',
    read: 'Once Kit appears, press Run to repeat the short drive. Only forward speed is set, in metres per second. The other five components of the Twist default to zero.',
    options: [
      ['--once', 'Send one message and exit.'],
      ['--rate 10', 'Repeat ten times per second until Ctrl+C.'],
      ['--times 3', 'Stop after three messages.'],
    ],
    mistakes: [
      'If the command waits for a matching subscription, check that Kit is listening on /cmd_vel.',
      'Quote the entire YAML mapping and leave a space after each colon.',
      'A speed of 0.3 is not a distance of 0.3 metres. A single message does not tell a robot where to stop.',
    ],
    view: true,
  },
  'ros2-topic-echo': {
    output: 'theta: 0.0\nlinear_velocity: 0.0\nangular_velocity: 0.0',
    read: 'The turtle is still, but it keeps sending its pose. Three dashes separate readings. Press Ctrl+C to finish reading.',
    options: [
      ['--once', 'Print just the next message.'],
      ['--field x', 'Read only the horizontal coordinate of this pose.'],
      ['--no-arr', 'Hide arrays when inspecting large sensor messages.'],
    ],
    mistakes: [
      'A silent echo can mean the publisher has stopped. Check its count with topic info.',
      'An incompatible reliability setting can hide sensor readings. Try --qos-reliability best_effort.',
      'Use a field name from this message type. A turtle pose has x directly, without a position wrapper.',
    ],
  },
  'ros2-topic-info': {
    output: 'Type: sensor_msgs/msg/LaserScan\n\nPublisher count: 1',
    read: 'Kit publishes its laser readings on /scan. Read the endpoint details below the count to find the node name and reliability policy.',
    options: [
      ['--verbose', 'Include individual endpoints, identifiers and QoS settings.'],
      ['--no-daemon', realOnly('Inspect the graph through direct discovery.')],
    ],
    mistakes: [
      'A publisher count of one does not guarantee fresh scans. Measure the rate as well.',
      'If two publishers share the same channel, compare their node names before changing a driver.',
      'A reliable subscriber cannot receive from a best effort publisher. Compare both policies in the verbose output.',
    ],
  },
  'ros2-topic-hz': {
    output: 'average rate: 9.999',
    read: 'Kit sends about ten scans each second. The window counts intervals. Compare the shortest and longest intervals when the average looks fine but updates feel uneven.',
    options: [
      ['--window 20', 'Use the latest twenty samples to respond faster to a change.'],
      ['--wall-time', realOnly('Measure against the computer clock when simulated time may pause.')],
    ],
    mistakes: [
      'One sample gives no interval. Wait for more scans before expecting a rate.',
      'Do not compare a long running average with a recent speed change. Reduce the window.',
      'A slow receiving computer can miss messages. Check subscriber load before blaming the sensor.',
    ],
    live: 'average rate:',
  },
  'ros2-topic-bw': {
    output: 'Message size mean: 0.78 KB min: 0.78 KB max: 0.78 KB',
    read: 'Scan packets here are nearly the same size. Compare the rate in KB/s with the size of a single packet. Press Ctrl+C to stop sampling.',
    options: [
      ['--window 50', 'Estimate bandwidth from the most recent fifty messages.'],
      [
        '--qos-reliability best_effort',
        since('Kilted', 'Allow readings from a sensor that does not guarantee delivery.'),
      ],
    ],
    mistakes: [
      'KB/s measures bytes per second. Use topic hz to count messages per second.',
      'This subscriber measures received messages. Network headers and other traffic also use bandwidth.',
      'A short burst can skew the first reading. Let the window fill before comparing topics.',
    ],
    live: 'Message size mean:',
  },

  'ros2-run': {
    output: 'Starting turtlesim with node name /turtlesim',
    read: 'Look for a turtle in the window. The first name selects the package. The second selects an executable inside it. Leave this terminal running while you talk to the turtle.',
    options: [
      ['--ros-args -r __node:=blue', 'Give this instance a different node name.'],
      ['--ros-args -p background_r:=120', 'Change the red channel of the window at startup.'],
      ['--prefix', realOnly('Put another program in front of the executable, for example a debugger.')],
    ],
    mistakes: [
      'Package missing? Source the workspace that contains it in this terminal.',
      'No executable found? Check the installed names with ros2 pkg executables turtlesim.',
      'A busy prompt is normal while the turtle is alive. Press Ctrl+C to close it.',
    ],
    view: true,
  },
  'ros2-launch': {
    output: "Loaded world 'depot'. Robot 'kit' spawned at x=0.00 y=0.00",
    read: 'Kit starts in the depot. The names in square brackets identify the processes sharing this terminal. The Kit package comes with this simulator.',
    options: [
      ['--show-args', 'Check which arguments this launch file accepts before starting it.'],
      ['world:=room', 'Choose the room instead of the depot for this Kit example.'],
      ['--debug', 'Request extra launch diagnostics.'],
    ],
    mistakes: [
      'If the file cannot be found, check the installed launch directory and the full .launch.py suffix.',
      'Use := between a launch argument and its value. A bare equals sign is not a launch assignment.',
      'If one process exits, find its first error above the shutdown messages from the other processes.',
    ],
    view: true,
  },
  'ros2-node-list': {
    output: '/turtlesim',
    read: 'The slash starts the full node name. This example has one turtle process. Copy the name exactly when asking for its connections.',
    options: [
      ['--all', 'Include hidden nodes, such as supporting nodes with underscore names.'],
      ['--count-nodes', 'Report the number of discovered nodes.'],
      ['--no-daemon', realOnly('Discover directly instead of consulting the local daemon.')],
    ],
    mistakes: [
      'An empty list right after startup can mean discovery is still running. Wait briefly and list again.',
      'Missing a node on a second computer? Compare ROS_DOMAIN_ID in the two terminals.',
      'Two identical names can belong to separate running processes. Rename one before inspecting it.',
    ],
  },
  'ros2-node-info': {
    output: '/turtle1/cmd_vel: geometry_msgs/msg/Twist',
    read: 'Read this line under Subscribers. The turtle takes velocity commands here. Look under Publishers to find where it sends its pose.',
    options: [
      ['--include-hidden', 'Show hidden connection names during inspection.'],
      ['--no-daemon', realOnly('Query the graph directly if the cached view seems old.')],
      ['--spin-time 2', realOnly('Allow two seconds for direct discovery.')],
    ],
    mistakes: [
      'Unknown node? Copy the full name from the node list, including any namespace.',
      'Use the node name here. The executable turtlesim_node is a different name.',
      'A publisher entry shows a connection, not a message rate. Echo its topic to check for data.',
    ],
  },
  'ros2-topic-list': {
    output: '/turtle1/pose [turtlesim_msgs/msg/Pose]',
    read: 'The text before the brackets is the channel to read. Inside the brackets is the message definition. Other topics carry logs and parameter changes.',
    options: [
      ['-t', 'Print the message type beside each name.'],
      ['--verbose', 'Separate publishers and subscribers and show their counts.'],
      ['--include-hidden-topics', 'Reveal internal topics such as action feedback channels.'],
    ],
    mistakes: [
      'A topic can appear because it has only a subscriber. Check the publisher count before waiting for data.',
      'If you see only logs and parameters, start the node that should supply your sensor data.',
      'When echoing a topic, copy just the name. Leave out the brackets and type.',
    ],
  },
};
