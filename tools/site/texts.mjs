// Texts that only search engines and people without JavaScript need: guides, the
// names of the example programs, and the groups of error messages.

// name: { title, about, h1, lede, app: what the button opens, button, md }
export const GUIDES = {
  simulator: {
    title: 'ROS 2 simulator online: try ROS 2 in the browser',
    about:
      'Run ros2 commands, turtlesim, your own Python and C++ nodes, SLAM and Nav2 in the browser. Free, without installing Ubuntu, Docker or ROS 2, and without an account.',
    h1: 'ROS 2 simulator online',
    lede: 'Open a terminal in your browser and type real ros2 commands. A simulated robot answers. Free, and there is nothing to install.',
    app: 'sandbox',
    button: 'Open the ROS 2 sandbox',
    tool: 'DeveloperApplication',
    md: `## What you can do in it

- **Commands:** \`ros2 run\`, \`topic\`, \`node\`, \`service\`, \`action\`, \`param\`, \`bag\`, \`launch\`, \`doctor\` and the others, with their options and their real error messages.
- **turtlesim**, with \`turtle_teleop_key\`, \`rqt_graph\` and everything that beginners use.
- **Your own nodes** in Python and in C++. You make a package with \`ros2 pkg create\`, build it with \`colcon build\` and start it. Python is real CPython, and C++ goes through the real Clang compiler.
- **A robot with a lidar** in a room: make a map with SLAM, then let Nav2 drive through it.
- **A robot arm** with ros2_control and MoveIt 2.
- **Linux:** a shell with files, permissions, processes, scripts and Git.

## Try this first

Type these lines into two terminals of the sandbox:

\`\`\`sh
ros2 run turtlesim turtlesim_node
\`\`\`

\`\`\`sh
ros2 topic pub -r 1 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.8}}"
\`\`\`

The turtle drives in a circle. Open the *Graph* view, and you see who sends messages to whom.

## Is that the real ROS 2?

No, and you should know that. ROS 2 is made for Linux, Windows and robots, not for browsers. The terminal is a simulation that follows ROS 2 Lyrical Luth: commands, message types, QoS rules, error messages and the programming interfaces. What you type here is what you type on a robot. It cannot install packages from the internet, and it does not reach your hardware.

When you are ready for the real thing, you can download your packages as a project with a container for the real ROS 2.

## When another simulator is better

- You need realistic physics with sensors, on your own computer: take [Gazebo](#concepts/gazebo).
- You want to try a robot in a physics engine right here: the [physics lab](#tools/physics) runs MuJoCo in the browser.
- All of them in one table: [simulators for robots](#concepts/simulation).`,
  },

  roadmap: {
    title: 'ROS 2 roadmap: what to learn, and in which order',
    about:
      'A guide through ROS 2 for beginners: twelve steps from the first Linux command to navigation, robot arms and real robots, with the time each step takes and what you can do after it.',
    h1: 'ROS 2: what to learn, and in which order',
    lede: 'The official documentation has thousands of pages, and none of them says where to begin. This is the way, in twelve steps.',
    app: 'start',
    button: 'Begin with the first step',
    roadmap: true,
    md: `## Three mistakes that cost the most time

- **Beginning with the installation.** Many people lose their first weekend with Ubuntu, a second partition and drivers. Learn the ideas first, in the browser. Install later, when you know what you install it for.
- **Beginning with old tutorials.** If a page tells you to type \`roscore\` or \`catkin_make\`, it is about ROS 1, which ended in May 2025. Look for commands that begin with \`ros2\` and \`colcon\`.
- **Skipping the terminal.** Most problems of beginners are not ROS problems. They come from a wrong folder, a missing \`source\`, or a file that is not executable.

## How do I know that I am ready for the next step?

If you can explain it to somebody else, and if you can repair it when it is broken. That is why every part here ends with a broken robot, and nobody tells you what is wrong with it.

## And after that?

A real computer with Ubuntu, then a small robot. The pages [install ROS 2](#concepts/install), [choose parts for a first robot](#concepts/parts) and [seventeen project ideas](#concepts/ideas) take you there.`,
  },

  'course-plan': {
    title: 'ROS 2 course plan for teachers: 12 weeks, ready to use',
    about:
      'A free plan for a ROS 2 course at a university or technical school: twelve weeks of 90 minutes, with texts to read, exercises in the browser, a test, and reports from your students. Nothing to install.',
    h1: 'A ROS 2 course in twelve weeks',
    lede: 'For a university or a technical school. Students need a laptop with a browser, and a little programming in any language. Nothing has to be installed, and nobody needs an account.',
    app: 'teach',
    button: 'Change the plan and get a link for your class',
    course: 'semester',
    md: `## The first three weeks, before anybody touches a robot

Many lab courses lose their first weeks to installations. Weeks 1 to 3 of this plan need only a browser. After them, your students can use the terminal, know nodes, topics, services and actions, and have repaired their first broken robots. Then the lab hardware makes sense.

## How you see what your students have done

Every student saves a report, one file, and hands it in. You open all of them together and get a table: levels, times, hints, repaired robots, and the result of a short test before and after. The programs in a report can run again in front of your eyes.

## Other lengths

There are also plans for one lesson of 40 minutes, a weekend, a fast way of six hours, and a plan before a lab exam. You can change all of them, and share your version as a link.`,
  },
};

// The messages of the error helper, sorted for reading. Every message has to
// be in exactly one group; the maker of the pages checks it.
export const ERROR_GROUPS = {
  'errors-terminal': [
    'ros2 commands and the terminal',
    'ros2: command not found, Package not found, No executable found, and other messages from the first days',
    [
      'not-found',
      'pkg-missing',
      'no-exec',
      'fzf',
      'verb',
      'args',
      'args-extra',
      'node-none',
      'bag-topics',
      'not-executable',
      'is-dir',
      'port-denied',
      'port-none',
      'disk-full',
      'daemon',
      'ros-one',
      'prefix-gone',
      'overlay',
      'localhost',
      'display',
      'killed',
      'cpu-old',
      'elf',
    ],
  ],
  'errors-messages': [
    'topics, services and actions on the command line',
    'Failed to populate field, incompatible QoS, topic does not appear to be published yet, and what to do',
    [
      'yaml-space',
      'yaml-bool',
      'bad-field',
      'bad-yaml',
      'type-invalid',
      'no-pub',
      'dup-node',
      'qos',
      'old-turtlesim',
      'msg-differs',
      'action-none',
      'conflict',
      'bag-meta',
      'rmw-load',
      'dds-index',
      'security',
    ],
  ],
  'errors-python': [
    'nodes in Python (rclpy)',
    'ModuleNotFoundError: No module named rclpy, IndentationError, rclpy.init() has not been called, and other errors in Python nodes',
    [
      'no-module',
      'no-pip',
      'rclpy-ext',
      'pip-managed',
      'numpy-two',
      'numpy-float',
      'indent',
      'syntax',
      'attr-self',
      'entry',
      'not-init',
      'no-return',
      'float-field',
      'c-assert',
      'publish-type',
      'sub-message',
      'two-spins',
      'await-other',
      'shutdown-twice',
      'shutdown-ext',
      'destroyed',
      'busy-loop',
      'editor-import',
      'flat-layout',
      'style',
    ],
  ],
  'errors-build': [
    'colcon build and packages',
    'Could not find a package configuration file, setup.py install is deprecated, rosidl, and other messages of colcon build',
    [
      'cmake-ament',
      'cmake-find',
      'cmake-notfound',
      'cmake-order',
      'zero-packages',
      'install-perm',
      'iface-group',
      'msg-name',
      'package-xml',
      'easy-install',
      'py-tools',
      'empy',
      'rosdep-none',
      'rosdep-key',
      'rosdep-net',
      'symbol',
    ],
  ],
  'errors-cpp': [
    'nodes in C++ (rclcpp)',
    'undefined reference, segmentation fault, no matching function, and other errors in C++ nodes',
    [
      'cpp-header',
      'cpp-link',
      'cpp-scope',
      'cpp-semicolon',
      'cpp-asan',
      'cpp-tsan',
      'segfault',
      'cpp-throw',
      'cpp-unused',
      'cpp-const',
      'cpp-match',
      'cpp-lib',
      'plugin-class',
    ],
  ],
  'errors-launch': [
    'launch files and parameters',
    'Caught exception in launch, process has died, parameter was not declared, and what stands behind them',
    [
      'launch-file',
      'launch-one-word',
      'launch-formats',
      'launch-import',
      'launch-word',
      'launch-function',
      'launch-none',
      'launch-exec',
      'launch-command',
      'launch-arg',
      'launch-caught',
      'died',
      'sigterm',
      'param-type',
      'param-undeclared',
      'param-list',
      'param-rule',
      'param-init',
    ],
  ],
  'errors-tf': [
    'frames, URDF and RViz',
    'Lookup would require extrapolation into the past, frame does not exist, Error retrieving file, and other messages of tf2, URDF and RViz',
    [
      'rviz-stereo',
      'tf-missing',
      'tf-trees',
      'tf-future',
      'tf-past',
      'tf-old',
      'tf-nan',
      'time-back',
      'dropped-scan',
      'two-roots',
      'xacro-name',
      'xacro-param',
      'xacro-macro',
      'xacro-none',
      'rviz-shape',
      'joint-none',
      'rsp-empty',
    ],
  ],
  'errors-nav2': [
    'maps and Nav2',
    'No map received, Failed to create plan, Failed to make progress, and other messages of SLAM and Nav2',
    [
      'initial-pose',
      'no-plan',
      'inactive',
      'no-map',
      'map-yaml',
      'map-save',
      'critics',
      'off-map',
      'no-progress',
      'bt-rate',
      'node-left',
      'lidar-silent',
    ],
  ],
  'errors-arms': [
    'MoveIt, ros2_control and Gazebo',
    'Could not contact service /controller_manager/list_controllers, Unable to sample any valid states, Failed to load system plugin, and more',
    [
      'moveit-goal',
      'moveit-start',
      'moveit-moved',
      'octomap',
      'joints-late',
      'cm-none',
      'cm-model',
      'ctrl-params',
      'realtime',
      'gz-classic',
      'gz-names',
      'gz-bridge',
      'gz-plugin',
      'sdf-word',
    ],
  ],
  'errors-linux': [
    'Linux, apt, Git, ssh and Windows',
    'Unable to locate package, externally-managed-environment, Permission denied (publickey), and what helps',
    [
      'apt-lock',
      'apt-find',
      'apt-key',
      'apt-404',
      'apt-held',
      'ssh-key',
      'ssh-refused',
      'ssh-denied',
      'git-none',
      'git-who',
      'git-conflict',
      'git-rejected',
      'git-overwrite',
      'git-list',
      'win-link',
      'win-process',
      'win-note',
    ],
  ],
};

// The example programs: title and description for search engines.
export const PROGRAMS = {
  commands: [
    'ROS 2 command line exercise with turtlesim',
    'Spawn a turtle, change the background, record a bag and look inside: an exercise with ros2 commands only, with the solution.',
  ],
  talker: [
    'ROS 2 publisher and subscriber in Python, complete and explained',
    'Talker and listener with rclpy from an empty folder: the package, both programs, setup.py, building and running, and what an examiner asks about them.',
  ],
  circle: [
    'Move the turtle in a circle with a ROS 2 node in Python',
    'A complete rclpy node that publishes Twist messages to turtlesim, with the radius and the speed as a parameter.',
  ],
  adder: [
    'ROS 2 service and client in Python, complete and explained',
    'A service server and a client for AddTwoInts with rclpy: call_async, spin_until_future_complete, setup.py and how to run both.',
  ],
  launch: [
    'ROS 2 launch file with two turtlesims, namespaces and remapping',
    'A Python launch file that starts two turtlesims and the mimic node with one command, with namespaces and remappings explained.',
  ],
  square: [
    'Draw a square with turtlesim and a ROS 2 node in Python',
    'A complete rclpy node that drives the turtle in a square with a timer and without sleep(), and why open loop is not enough.',
  ],
  base: [
    'URDF of a two-wheeled robot base, complete and explained',
    'A URDF with a box and two wheels on continuous joints: axes, origins, the direction of the cylinders, and how to show it.',
  ],
  interface: [
    'Custom ROS 2 service type (.srv) with a Python node',
    'Define your own .srv file, build it with rosidl_generate_interfaces, and use it in a Python node: all files, complete.',
  ],
  fibonacci: [
    'ROS 2 action server in Python: Fibonacci, complete and explained',
    'An action server with rclpy: goal, feedback and result, how to send a goal from the terminal, and why it needs a second thread for cancel.',
  ],
};
