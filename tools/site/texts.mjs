// Texts that only search engines and people without JavaScript need: guides, the
// names of the example programs, and the groups of error messages.

// name: { title, about, h1, lede, app: what the button opens, button, md }
export const GUIDES = {
  simulator: {
    h1: 'ROS 2 simulator online, in your browser',
    lede: 'A free online ROS 2 simulator that runs in your browser. Type real ros2 commands into a terminal, and a simulated robot answers. No Ubuntu, no Docker, nothing to install.',
    app: 'sandbox',
    button: 'Open the simulator',
    tool: 'DeveloperApplication',
    md: `## What you can do in it

- **Commands:** \`ros2 run\`, \`topic\`, \`node\`, \`service\`, \`action\`, \`param\`, \`bag\`, \`launch\`, \`doctor\` and the others, with their options and their real error messages.
- **turtlesim**, with \`turtle_teleop_key\`, \`rqt_graph\` and everything that beginners use.
- **Your own nodes** in Python and in C++. You make a package with \`ros2 pkg create\`, build it with \`colcon build\` and start it. Python is real CPython, and C++ goes through the real Clang compiler.
- **A robot with a lidar** in a room: make a map with SLAM, then let Nav2 drive through it.
- **A robot arm** with ros2_control and MoveIt 2.
- **Linux:** a shell with files, permissions, processes, scripts and Git.

## Try this first

Type these lines into two terminals of the simulator:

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

- **Beginning with the installation.** Many people lose their first weekend to Ubuntu, a second partition and drivers. Learn the ideas first, in the browser. Install later, when you know what you install it for.
- **Beginning with old tutorials.** If a page tells you to type \`roscore\` or \`catkin_make\`, it is about ROS 1, which ended in May 2025. Look for commands that begin with \`ros2\` and \`colcon\`.
- **Skipping the terminal.** Most problems of beginners are not ROS problems. They come from a wrong folder, a missing \`source\`, or a file that is not executable.

## How do I know that I am ready for the next step?

If you can explain it to somebody else, and if you can repair it when it is broken. That is why every part here ends with a broken robot, and nobody tells you what is wrong with it.

## And after that?

A real computer with Ubuntu, then a small robot. The pages [install ROS 2](#concepts/install), [choose parts for a first robot](#concepts/parts) and [seventeen project ideas](#concepts/ideas) take you there.`,
  },

  ubuntu: {
    title: 'ROS 2 without Ubuntu: on Windows or Mac, no dual boot',
    about:
      'Learn ROS 2 on Windows or on a Mac without dual boot: in the browser, with WSL, Docker, a virtual machine, RoboStack or a computer in the cloud. What each way can do, and what it cannot.',
    h1: 'ROS 2 without Ubuntu: seven ways, on Windows and Mac',
    lede: 'ROS 2 is at home on Ubuntu. But you do not have to begin with a second operating system and a dual boot. Which way is right depends on what you want to do this week.',
    app: 'sandbox',
    button: 'Way 1: try it now, in the browser',
    md: `| Way | Good for | What it cannot do |
|:--|:--|:--|
| **1. In the browser** | learning, on any computer | no hardware, no packages from the internet, a simulation of ROS 2 |
| **2. WSL on Windows** | everything but real-time and cameras with short delays | USB needs an extra program |
| **3. Docker** | the same tools for a whole team | windows and USB need work, mostly on a Mac |
| **4. A virtual machine** | a Mac, or if nothing may change on your computer | slow 3D |
| **5. RoboStack** | RViz directly on macOS or Windows | not every package exists |
| **6. ROS 2 directly on Windows** | software that has to run on Windows | Nav2, MoveIt and most drivers are missing |
| **7. A second computer** | a real robot, every day | costs a small PC or a Raspberry Pi |

## 1. In the browser: one minute, no installation

Open the [simulator](#sandbox), and type real \`ros2\` commands. You can write nodes in Python and C++, build them with \`colcon\`, and see every message on its way. It is an interactive tutorial, not the real ROS 2: the terminal is a simulation that was [compared with the real one](#about/checked), command by command. For the first weeks this is enough, and what you learn stays true on a robot.

## 2. Windows with WSL: about an hour

WSL is a real Ubuntu that runs beside your normal programs. In PowerShell, as administrator:

\`\`\`sh
wsl --install Ubuntu-26.04
\`\`\`

After that, everything is as on Ubuntu, and RViz opens as a normal window. [All steps, with USB and Wi-Fi](#concepts/windows)

## 3. Docker, on Linux, Windows and Mac: half an hour

\`\`\`sh
docker run -it --rm ros:lyrical
\`\`\`

You are in a small Ubuntu with ROS 2, and it is gone when you type \`exit\`. Put your code into a folder that you share with the container. [How containers work](#concepts/docker). The [project starter](#tools/container) writes the files for you.

## 4. A virtual machine: two hours

On a Mac, take the free program UTM, and Ubuntu **for ARM** if you have an Apple chip. RViz and turtlesim run well, Gazebo runs slowly. [ROS 2 on a Mac](#concepts/mac)

## 5. RoboStack: half an hour

RoboStack builds ROS 2 for conda and pixi, also for Apple chips and Windows. RViz runs without any virtual machine. Check first whether the packages that you need are there: [robostack.github.io](https://robostack.github.io).

## 6. Directly on Windows: about an hour

There is an official ROS 2 package for Windows. It has the basics, but not Nav2, MoveIt and most drivers. It is made for people whose software has to run on Windows. For learning, WSL is the better way.

## 7. A second computer: an afternoon

An old PC with Ubuntu, or a Raspberry Pi, used from your laptop over the network. It is the most pleasant way as soon as you have a real robot, and it can become the brain of the robot later. [ROS 2 on a Raspberry Pi](#concepts/raspberry-pi)

## Which one should I take?

- **You want to know what ROS 2 is:** way 1, today.
- **You have a lab course on Windows:** way 1 now, and way 2 at the weekend.
- **You have a Mac:** way 1, then 4 or 5.
- **You have a robot:** way 7, or Ubuntu itself. [Install ROS 2 on Ubuntu](#concepts/install)`,
  },

  still: {
    title: 'Robot does not move on /cmd_vel? A checklist',
    about:
      'You publish on /cmd_vel, and the robot stands still. Nine checks with commands: topic names, Twist or TwistStamped, how often you send, two senders, units, controllers, networks and Gazebo.',
    h1: 'Why does the robot not move? A checklist for /cmd_vel',
    lede: 'You send a speed, and nothing happens. Go through these questions from top to bottom. The first three take a minute, and they find most of the faults.',
    app: 'drill-names-3',
    button: 'Practise it on a broken robot',
    md: `## 1. Does anybody listen?

\`\`\`sh
ros2 topic info /cmd_vel --verbose
\`\`\`

*Subscription count: 0* means that nobody listens to this name. The driver does not run, or it listens to another topic. This is the most common case.

## 2. Is the name the same on both sides?

\`\`\`sh
ros2 topic list | grep cmd_vel
\`\`\`

\`/cmd_vel\`, \`/robot1/cmd_vel\` and \`/diff_drive_controller/cmd_vel\` are three different topics. You can connect them when you start a program:

\`\`\`sh
ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -r cmd_vel:=/robot1/cmd_vel
\`\`\`

[Practise it: commands go nowhere](#drill-names-3)

## 3. Is it Twist or TwistStamped?

\`\`\`sh
ros2 topic list -t | grep cmd_vel
\`\`\`

Newer programs send \`TwistStamped\`, a \`Twist\` with a time stamp. A publisher and a subscriber with different types never connect, and nobody reports an error. If you see both types in this list, you have found it.

- The keyboard can send both. Add \`--ros-args -p stamped:=true\`.
- Nav2 sends the new type since Kilted. \`enable_stamped_cmd_vel: false\` brings the old one back.
- \`diff_drive_controller\` of ros2_control wants the new type.

## 4. Do the messages keep coming?

\`\`\`sh
ros2 topic hz /cmd_vel
\`\`\`

Most drivers stop the motors when nothing has arrived for half a second. That is good: a robot that has lost its computer should not drive on. But it means that a single message with \`--once\` is only a twitch. For a test, send ten each second:

\`\`\`sh
ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.1}}"
\`\`\`

## 5. Does somebody else send, too?

Did the first command say *Publisher count: 2*? Then, for example, Nav2 says "stop" while your keyboard says "drive", ten times a second. Stop one of them, or put the package \`twist_mux\` between them. It decides who is more important.

[Practise it: Kit twitches, then stops](#drill-rival-3)

## 6. Are the numbers right?

\`linear.x\` is in metres per second, and \`angular.z\` in radians per second. With 0.01, many motors do not even begin to turn. And perhaps somebody has set a limit:

\`\`\`sh
ros2 param dump /motor_driver
\`\`\`

[Practise it: Kit crawls](#drill-limit-3), or [Kit spins like a top](#drill-units-3)

## 7. Is the robot ready?

With ros2_control, the controller has to be *active*, and not only loaded:

\`\`\`sh
ros2 control list_controllers
\`\`\`

Is the emergency stop pressed, the battery empty, or the power of the motors switched off? The computer runs on, and only the wheels stand still.

## 8. Are there two computers?

Does your laptop see the topics of the robot at all? This number has to be the same on both:

\`\`\`sh
echo $ROS_DOMAIN_ID
\`\`\`

[Practise it: the robot is out of reach](#drill-far-3)

## 9. Is it a simulation?

Is it running, or is it paused? With the new Gazebo, commands have to cross a bridge. The bracket \`]\` means: from ROS to Gazebo.

\`\`\`sh
ros2 run ros_gz_bridge parameter_bridge /cmd_vel@geometry_msgs/msg/Twist]gz.msgs.Twist
\`\`\`

## What you see, and where to look

| What you see | Look at |
|:--|:--|
| nothing at all, and no error | 1, 2 and 3 |
| a short twitch, then nothing | 4 and 5 |
| it drives, but it crawls | 6 |
| it spins wildly | 6: somebody has sent degrees |
| it worked yesterday | 7 and 8 |

More about speeds, wheels and drivers: [wheels and cmd_vel](#concepts/drives). More about looking for faults: [finding a fault](#concepts/debugging).`,
  },

  versions: {
    title: 'ROS 2 Humble, Jazzy or Lyrical: which one to learn?',
    about:
      'Which version of ROS 2 should you learn? Dates, Ubuntu versions, what really differs between Humble, Jazzy and Lyrical, measured with 540 commands, and an answer for five situations.',
    h1: 'Humble, Jazzy or Lyrical: which version should you learn?',
    lede: 'Learn the newest one, Lyrical, unless your robot or your course uses another. Nearly everything that you learn stays true in all three.',
    app: 'sandbox',
    button: 'Try Lyrical now, in the browser',
    md: `## The short answer

- **You begin, and you have no robot:** Lyrical. Here in the browser, or on Ubuntu 26.04.
- **Your college uses Humble:** take Humble on the computers of the lab. It is supported until May 2027. The ideas and nearly all commands are the same.
- **Your laptop has Ubuntu 24.04:** Jazzy. It is supported until May 2029.
- **You buy a robot:** take the version that its maker supports. Ask before you pay.
- **You begin a project of two years:** Lyrical, if every package that you need exists for it. The [ROS index](https://index.ros.org) shows that.

## The dates

| Version | From | Until | Ubuntu |
|:--|:--|:--|:--|
| **Lyrical** | May 2026 | May 2031 | 26.04 |
| Kilted | May 2025 | November 2026, over | 24.04 |
| **Jazzy** | May 2024 | May 2029 | 24.04 |
| **Humble** | May 2022 | May 2027 | 22.04 |

The versions of even years are supported for five years. Take one of those.

## How much do they really differ?

We have measured it. On 26 December 2026, the same 540 commands went to the official containers of all three versions, and a program compared the answers line by line:

| | the same answer | small differences in the text | another answer |
|:--|--:|--:|--:|
| Humble and Jazzy | 417 | 103 | 20 |
| Jazzy and Lyrical | 411 | 111 | 18 |
| Humble and Lyrical | 367 | 142 | 31 |

So three of four answers are the same from one version to the next, and only about one in thirty is really different. [How we measure](#about/checked)

## What you will stumble over

| | Humble and Jazzy | Lyrical |
|:--|:--|:--|
| the messages of the turtle | \`turtlesim/msg/Pose\` | \`turtlesim_msgs/msg/Pose\` |
| a warning in Python | \`warn()\` or \`warning()\` | only \`warning()\` |
| CMake for C++ | \`ament_target_dependencies\` | \`target_link_libraries\` |
| \`rclpy.shutdown()\` after Ctrl+C | an error | allowed |
| the demo nodes | \`std_msgs/msg/String\` | \`example_interfaces/msg/String\` |

You can write programs that run in all three: use \`warning()\`, \`target_link_libraries\` and \`rclpy.try_shutdown()\`.

A whole number in a decimal field shows how small such differences are. Humble names the field at once. Jazzy and Lyrical stop later, when the message is sent. [Read more about this message](/errors/field-must-be-of-type-float)

## Can I change later?

Yes. A new version costs you an afternoon, and not a second course. Try it in a [container](#concepts/docker) beside the old one, build your workspace there, and read what the build complains about. Do not mix two versions in one terminal, and use the same version on the laptop and on the robot.`,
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
      'wait-set',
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
      'no-metadata',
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
      'type-support',
      'too-many-arguments',
      'none-attribute',
      'wrong-kind',
      'param-object',
      'no-parentheses',
      'missing-argument',
      'name-error',
      'logger-warn',
      'no-self',
      'callback-args',
      'timer-none',
      'param-name-only',
      'log-text',
      'topic-args',
      'whole-type',
      'request-type',
      'no-field',
      'work-failed',
      'goal-state',
      'foreign-field',
      'negative',
      'spin-class',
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
      'cmake-source',
      'cmake-find',
      'cmake-notfound',
      'cmake-order',
      'zero-packages',
      'install-perm',
      'iface-group',
      'msg-three-parts',
      'msg-bad-type',
      'msg-bad-field',
      'msg-one-word',
      'msg-constant',
      'msg-value',
      'msg-twice',
      'msg-dashes',
      'msg-list',
      'iface-file',
      'iface-after',
      'iface-find',
      'iface-generators',
      'msg-dependency',
      'msg-unknown',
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
      'cpp-parameter',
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
    'Caught exception in launch, process has died, parameter was not declared, and what is behind them',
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
      'gz-joint',
      'gz-file',
      'gz-taken',
      'gz-wait-create',
      'gz-wait-names',
      'gz-config',
      'gz-frame-id',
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

// The whole systems among the example programs: the address, the robot in the question, and title and
// description for search engines. The questions and solutions are made in site/js/content/exercises.
export const SYSTEMS = {
  report: {
    path: 'custom-message-publisher',
    robot: 'The drone with a fence',
    title: 'ROS 2 custom message in Python: publisher with a nested type',
    about:
      'Define your own .msg file with a geometry_msgs type in it, build it, and publish it together with a standard message from one rclpy node: every file, complete.',
  },
  decide: {
    path: 'subscriber-with-parameter',
    robot: 'The hospital cart',
    title: 'ROS 2 node that subscribes, checks a limit and publishes',
    about:
      'A complete rclpy node: it subscribes to a topic, compares every message with a parameter that can be changed at runtime, and publishes the result.',
  },
  repair: {
    path: 'find-the-mistakes',
    robot: 'The robot dog',
    title: 'ROS 2 node with three mistakes: find them and repair it',
    about:
      'A small rclpy node that does not work: one mistake keeps it from starting, one stops it when a message arrives, and one is silent. With the answers and the repaired program.',
  },
  three: {
    path: 'three-nodes-custom-message',
    robot: 'The polishing arm',
    title: 'ROS 2 system with three nodes and a custom message',
    about:
      'Sensor, guard and logger: three Python nodes, a message type with a Vector3, a parameter, and all commands to verify it with ros2 node, topic and param. Complete.',
  },
  stop: {
    path: 'emergency-stop',
    robot: 'The mower on the golf course',
    title: 'ROS 2 emergency stop with Range, Twist, Pose and Bool',
    about:
      'Three Python nodes with standard messages: a simulated robot, a guard that raises an emergency stop when an obstacle is too close, and a logger. Complete and explained.',
  },
  inspect: {
    path: 'inspect-a-running-system',
    robot: 'The forklift',
    title: 'Inspect a running ROS 2 system with commands only',
    about:
      'Which node publishes what, how often, and why does one node get nothing? An exercise with ros2 node, topic, param, pkg and doctor, with every answer.',
  },
  ask: {
    path: 'custom-service',
    robot: 'The way to the charger',
    title: 'ROS 2 custom service with geometry_msgs: server and client in Python',
    about:
      'Your own .srv file with two Points, a server that calculates distance and direction, and a client that takes its values from the command line. Complete, with every command.',
  },
  job: {
    path: 'custom-action',
    robot: 'The robot that waters plants',
    title: 'ROS 2 custom action in Python with feedback and cancel',
    about:
      'Your own .action file and an rclpy action server that reports progress, refuses bad goals and can be cancelled, with a MultiThreadedExecutor. Complete and explained.',
  },
  hard: {
    path: 'safety-system',
    robot: 'The forklift',
    title: 'ROS 2 watchdog, latched stop, QoS, YAML and launch in one system',
    about:
      'A guard with a timeout for silent sensors, a stop that stays until a Trigger service resets it, transient local QoS, parameters from YAML and one launch file. Complete.',
  },
};

// The example programs: title and description for search engines.
export const PROGRAMS = {
  commands: [
    'ROS 2 command line exercise with turtlesim',
    'Spawn a turtle, change the background, record a bag and look inside: an exercise with ros2 commands only, with the solution.',
  ],
  talker: [
    'ROS 2 publisher and subscriber in Python: interactive tutorial',
    'Talker and listener with rclpy from an empty folder: the package, both programs, setup.py, building and running. Read the complete code, or write it yourself in the browser.',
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
