// Error messages that have a page of their own: the ones that people paste into a search engine.
// Meaning and first help come from site/js/content/errors.js (id), or stand here (say, why, fix).
//
//   path   the address below /errors
//   name   the title, without "what to do"
//   steps  [what to look at, command or code], in the order that saves the most time
//   look   a short session, played in our simulator: { files, others, cmds }. See tools/error-sessions.mjs
//   go     [link, text]: a place on the site where exactly this happens
//   also   the same problem in other words
//   more   an explanation

export const ERROR_PAGES = [
  // ---- the terminal ----
  {
    id: 'not-found',
    path: 'ros2-command-not-found',
    name: 'ros2: command not found',
    steps: [
      [
        'Which versions are installed? This folder has one subfolder for each of them. If it does not exist, ROS 2 is not installed yet.',
        'ls /opt/ros',
      ],
      [
        'Tell this terminal where ROS 2 is. Use the name that you have just seen.',
        'source /opt/ros/lyrical/setup.bash',
      ],
      ['Check it. This prints the name of the version.', 'printenv ROS_DISTRO'],
      [
        'Let every new terminal do it by itself. With zsh, the files are called `setup.zsh` and `~/.zshrc`.',
        'echo "source /opt/ros/lyrical/setup.bash" >> ~/.bashrc',
      ],
      [
        'It works, but not with `sudo`? The user root has an environment of its own. ROS 2 needs no `sudo`, so leave it out.',
      ],
    ],
    look: {
      files: { '~/.bashrc': '' },
      cmds: ['ros2 topic list', 'ls /opt/ros', 'source /opt/ros/lyrical/setup.bash', 'ros2 topic list'],
    },
    go: ['#l6', 'Learn what `.bashrc` and `source` do'],
    also: ["Command 'ros2' not found", 'zsh: command not found: ros2', 'bash: ros2: command not found'],
    more: 'sourcing',
  },
  {
    id: 'pkg-missing',
    path: 'package-not-found',
    name: "Package 'my_pkg' not found",
    steps: [
      ['Does this terminal know the package?', 'ros2 pkg list | grep my_pkg'],
      ['Has it been built? There has to be a folder with its name.', 'ls ~/ros2_ws/install'],
      [
        'Build it, and source the result in the same terminal. Every terminal that was open before has to do that, too.',
        'cd ~/ros2_ws\ncolcon build --packages-select my_pkg\nsource install/setup.bash',
      ],
      [
        'Does `colcon` see it at all? If it is not in this list, `package.xml` is missing, or the folder is not below `src`.',
        'colcon list',
      ],
      [
        'Is the name right? The `<name>` in `package.xml` counts, and not the name of the folder.',
        'grep "<name>" ~/ros2_ws/src/my_pkg/package.xml',
      ],
    ],
    look: {
      cmds: [
        'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src',
        'ros2 pkg create my_pkg --build-type ament_python --node-name talker > /dev/null',
        'cd ~/ros2_ws && colcon build',
        'ros2 run my_pkg talker',
        'source install/setup.bash',
        'ros2 run my_pkg talker',
      ],
    },
    go: ['#drill-source-3', 'Repair a workspace in which exactly this happens'],
    also: [
      "PackageNotFoundError: \"package 'my_pkg' not found, searching: ['/opt/ros/lyrical']\"",
      "Package 'my_pkg' not found: \"package 'my_pkg' not found, searching: ...\"",
    ],
    more: 'workspaces',
  },
  {
    id: 'no-exec',
    path: 'no-executable-found',
    name: 'No executable found (ros2 run)',
    steps: [
      ['Which programs does the package have?', 'ros2 pkg executables my_pkg'],
      [
        'In a Python package, every program needs a line in `setup.py`, in the list `console_scripts`: name, file and function.',
        "'talker = my_pkg.talker:main',",
      ],
      [
        'In a C++ package, `CMakeLists.txt` has to install the program.',
        'install(TARGETS talker DESTINATION lib/${PROJECT_NAME})',
      ],
      [
        'A Python file in a CMake package is installed as a program, and it has to be executable (`chmod +x`).',
        'install(PROGRAMS scripts/talker.py DESTINATION lib/${PROJECT_NAME})',
      ],
      ['Then build and source again.', 'colcon build --packages-select my_pkg\nsource install/setup.bash'],
    ],
    look: { cmds: ['ros2 run demo_nodes_cpp talkr', 'ros2 pkg executables demo_nodes_cpp'] },
    go: ['#drill-script-2', 'Repair a package whose program cannot be found'],
    more: 'packages',
  },
  {
    path: 'waiting-for-service-to-become-available',
    say: 'waiting for service to become available...',
    name: 'waiting for service to become available',
    group: 'errors-messages',
    why: 'Nobody offers a service with this name. The call waits until somebody does, for hours if it has to.',
    fix: 'ros2 service list',
    steps: [
      [
        'Is the service in the list? Compare every letter, and the part before the last slash.',
        'ros2 service list',
      ],
      ['Is the node that offers it running?', 'ros2 node list'],
      [
        'What is the service of this node really called? With a namespace, `/reset` becomes `/robot1/reset`.',
        'ros2 node info /my_node',
      ],
      ['Is the type right? This is what the server says.', 'ros2 service type /reset'],
      [
        'On two computers: do both have the same number here? Nodes with different numbers do not see each other.',
        'echo $ROS_DOMAIN_ID',
      ],
      [
        'In your own program, do not wait for ever. `wait_for_service` returns False when the time is over.',
        'if not client.wait_for_service(timeout_sec=5.0):',
      ],
    ],
    look: {
      cmds: ['timeout 2 ros2 service call /cler std_srvs/srv/Empty', 'ros2 service list | grep -v parameter'],
      others: ['ros2 run turtlesim turtlesim_node'],
    },
    go: ['#b1', 'Learn how a service is asked and answered'],
    also: ['service not available, waiting again...', 'Service not available'],
    more: 'services',
  },
  {
    id: 'no-pub',
    path: 'topic-does-not-appear-to-be-published-yet',
    name: 'topic does not appear to be published yet',
    steps: [
      ['Is the topic in the list, with exactly this name?', 'ros2 topic list'],
      ['Is the node that should send running? A driver may have stopped with an error.', 'ros2 node list'],
      ['On which topics does it really send?', 'ros2 node info /my_node'],
      [
        'Has the background process of the command line old information? Then stop it. It starts again by itself.',
        'ros2 daemon stop',
      ],
      [
        'You know that the sender comes later? Say the type yourself, and `echo` waits for it.',
        'ros2 topic echo /scan sensor_msgs/msg/LaserScan',
      ],
    ],
    look: {
      cmds: ['ros2 topic echo /chattr', 'ros2 topic list'],
      others: ['ros2 run demo_nodes_cpp talker'],
    },
    go: ['#drill-asleep-3', 'Find out why a sensor sends nothing'],
    also: ['Could not determine the type for the passed topic', "Unknown topic '/scan'"],
    more: 'topics',
  },
  {
    id: 'type-invalid',
    path: 'the-passed-message-type-is-invalid',
    name: 'The passed message type is invalid',
    steps: [
      [
        'Is the form right? It is package, `msg` and name, with capital letters in the name.',
        'geometry_msgs/msg/Twist',
      ],
      ['Which type does the topic have?', 'ros2 topic type /cmd_vel'],
      ['How is the type spelled?', 'ros2 interface list | grep -i twist'],
      [
        'It is a type of your own? Then the package has to be built, and this terminal has to know it.',
        'cd ~/ros2_ws && colcon build && source install/setup.bash',
      ],
    ],
    look: {
      cmds: [
        'ros2 topic pub --once /cmd_vel geometry_msgs/Twst "{}"',
        'ros2 interface list | grep -i "msg/twist"',
        'ros2 topic pub --once -w 0 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.2}}"',
      ],
    },
    go: ['#drill-message-3', 'Repair a package whose new message nobody knows'],
    also: ['The passed service type is invalid', 'The passed action type is invalid'],
    more: 'messages',
  },
  {
    id: 'qos',
    path: 'incompatible-qos',
    name: 'offering incompatible QoS. No messages will be received',
    steps: [
      [
        'Look at both ends. Compare *Reliability* and *Durability* of the publisher and of the subscription.',
        'ros2 topic info /scan --verbose',
      ],
      [
        'The rule: the publisher has to offer at least what the subscription asks for. A sensor often sends *best effort*. Whoever asks for *reliable* gets nothing.',
      ],
      [
        'In Python, take the settings for sensors.',
        'from rclpy.qos import qos_profile_sensor_data\n\nself.create_subscription(LaserScan, "scan", self.on_scan, qos_profile_sensor_data)',
      ],
      [
        'In C++, it is this.',
        'create_subscription<sensor_msgs::msg::LaserScan>(\n  "scan", rclcpp::SensorDataQoS(), callback);',
      ],
      ['On the command line, ask for less.', 'ros2 topic echo --qos-reliability best_effort /scan'],
      ['In RViz, open the display and set *Topic, Reliability Policy* to *Best Effort*.'],
    ],
    look: {
      cmds: [
        'timeout 2 ros2 topic echo --qos-reliability reliable /scan',
        'ros2 topic info /scan --verbose | grep -i "count\\|reliability"',
      ],
      others: [
        'ros2 topic pub -r 5 --qos-reliability best_effort /scan std_msgs/msg/String "{data: hi}" > /dev/null',
      ],
    },
    go: ['#e1', 'Learn why no message arrives, step by step'],
    also: [
      'New publisher discovered on topic, offering incompatible QoS. No messages will be received from it. Last incompatible policy: RELIABILITY',
      'New subscription discovered on topic, requesting incompatible QoS. No messages will be sent to it. Last incompatible policy: DURABILITY',
    ],
    more: 'qos',
  },
  {
    id: 'dup-node',
    path: 'nodes-share-an-exact-name',
    name: 'there are nodes in the graph that share an exact name',
    steps: [
      ['Which name is there twice?', 'ros2 node list | sort | uniq -d'],
      [
        'Is an old program still running, for example in a terminal that you have closed? Stop it.',
        'ps aux | grep ros2',
      ],
      [
        'You want two of them? Give each one its own name when you start it.',
        'ros2 run demo_nodes_cpp talker --ros-args -r __node:=talker_2',
      ],
      [
        'Two robots? Then a namespace for each is better.',
        'ros2 run demo_nodes_cpp talker --ros-args -r __ns:=/robot2',
      ],
    ],
    look: {
      cmds: ['ros2 node list'],
      others: ['ros2 run demo_nodes_cpp talker', 'ros2 run demo_nodes_cpp talker'],
    },
    go: ['#a5', 'Learn how names and namespaces work'],
    more: 'names',
  },

  // ---- Python ----
  {
    path: 'no-module-named-rclpy',
    say: "ModuleNotFoundError: No module named 'rclpy'",
    name: "No module named 'rclpy'",
    group: 'errors-python',
    why: 'Python does not find ROS 2. Either this terminal has not sourced it, or another Python runs your program: from conda, from pyenv, from a virtual environment, or the one that your editor has chosen.',
    fix: 'source /opt/ros/lyrical/setup.bash',
    steps: [
      [
        'Source ROS 2, and try the import alone.',
        'source /opt/ros/lyrical/setup.bash\npython3 -c "import rclpy; print(rclpy.__file__)"',
      ],
      ['Which Python runs? It has to be the one of Ubuntu, `/usr/bin/python3`.', 'which python3'],
      ['Conda is active? `(base)` in front of the prompt shows it. Turn it off.', 'conda deactivate'],
      [
        'You need a virtual environment? Make it so that it sees the packages of the system.',
        'python3 -m venv --system-site-packages ~/venv',
      ],
      [
        'The program runs, and only the editor complains? Start the editor from a terminal in which ROS 2 is sourced.',
        'code .',
      ],
      [
        '`pip install rclpy` does not help. `rclpy` comes with ROS 2, and it is built for exactly one version of Python.',
      ],
    ],
    look: {
      files: { '~/.bashrc': '' },
      cmds: [
        'python3 -c "import rclpy"',
        'source /opt/ros/lyrical/setup.bash',
        'python3 -c "import rclpy; print(rclpy.__file__)"',
      ],
    },
    go: ['#c2', 'Write your first node, in the browser'],
    also: ["ImportError: No module named 'rclpy'", 'Import "rclpy" could not be resolved'],
    more: 'sourcing',
  },
  {
    id: 'no-module',
    path: 'no-module-named-my-package',
    name: "No module named 'my_package' or 'my_interfaces'",
    steps: [
      ['Has the package been built, and does this terminal know it?', 'ros2 pkg prefix my_interfaces'],
      ['Build it, and source the result.', 'cd ~/ros2_ws && colcon build && source install/setup.bash'],
      ['A package with messages: does ROS know them?', 'ros2 interface package my_interfaces'],
      [
        'The package is there, but Python does not find it? In a Python package, the inner folder has the same name as the package, and an empty file `__init__.py` in it.',
        'ls ~/ros2_ws/src/my_package/my_package',
      ],
      [
        'Does a file of yours have the name of a module, for example `serial.py` or `random.py`? Then Python takes your file. Give it another name.',
      ],
    ],
    look: { cmds: ['python3 -c "from my_interfaces.msg import Crate"', 'ros2 pkg prefix my_interfaces'] },
    go: ['#c5', 'Make a message of your own, and use it'],
    more: 'packages',
  },
  {
    id: 'rclpy-ext',
    path: 'no-module-named-rclpy-pybind11',
    name: "No module named 'rclpy._rclpy_pybind11'",
    steps: [
      [
        'Which Python runs? Humble needs 3.10, Jazzy and Kilted need 3.12, and Lyrical needs 3.14.',
        'python3 --version\nwhich python3',
      ],
      ['Is conda active? Then its Python comes first.', 'conda deactivate'],
      [
        'Has your terminal sourced a version of ROS for another Ubuntu, or two versions at once?',
        'printenv ROS_DISTRO AMENT_PREFIX_PATH',
      ],
      [
        'Your workspace was built with another Python? Delete the three folders, and build again in a new terminal.',
        'cd ~/ros2_ws && rm -r build install log && colcon build',
      ],
    ],
    go: ['#concepts/versions', 'See which version belongs to which Ubuntu'],
    also: [
      "The C extension '/opt/ros/lyrical/lib/python3.14/site-packages/_rclpy_pybind11...so' isn't present on the system",
    ],
    more: 'install',
  },
  {
    id: 'not-init',
    path: 'rclpy-init-has-not-been-called',
    name: 'rclpy.init() has not been called',
    steps: [
      [
        'Call `rclpy.init()` once, at the beginning of `main()`, before the first node is made.',
        'def main():\n    rclpy.init()\n    node = MyNode()\n    rclpy.spin(node)',
      ],
      [
        'Is a node made outside of `main()`, at the top of the file? Such a line runs already when the file is imported. Move it into `main()`.',
      ],
      ['Do you call `rclpy.shutdown()` before the last use of the node? Then ROS has ended too early.'],
    ],
    look: {
      files: {
        '~/early.py':
          "import rclpy\nfrom rclpy.node import Node\n\nnode = Node('early')\nrclpy.init()\nrclpy.spin(node)\n",
      },
      cmds: ['python3 early.py'],
      lines: 6,
    },
    go: ['#exercise-repair-1', 'Repair a program with mistakes like this one'],
    also: [
      'rclpy.exceptions.NotInitializedException',
      'RuntimeError: Context must be initialized a GuardCondition can be created',
    ],
    more: 'nodes',
  },
  {
    id: 'shutdown-twice',
    path: 'rcl-shutdown-already-called',
    name: 'rcl_shutdown already called on the given context',
    steps: [
      [
        'Use the form that never complains. It works in every version since Humble.',
        'try:\n    rclpy.spin(node)\nexcept KeyboardInterrupt:\n    pass\nfinally:\n    node.destroy_node()\n    rclpy.try_shutdown()',
      ],
      ['Or ask first.', 'if rclpy.ok():\n    rclpy.shutdown()'],
      [
        'Why does it happen with one version and not with the other? In Jazzy and Humble, Ctrl+C has already ended ROS when your line comes. We compared it: in Lyrical, the call after Ctrl+C is allowed, and only a second call of your own is an error.',
      ],
    ],
    go: ['#c2', 'Write a node that ends quietly'],
    also: [
      'RCLError: failed to shutdown: rcl_shutdown already called on the given context, at ./src/rcl/init.c',
    ],
    more: 'nodes',
  },
  {
    id: 'logger-warn',
    path: 'rcutilslogger-has-no-attribute-warn',
    name: "'RcutilsLogger' object has no attribute 'warn'",
    steps: [
      ['Write the long name. It works in every version.', "self.get_logger().warning('The battery is low')"],
      ['Find all places in your workspace.', 'grep -rn "\\.warn(" ~/ros2_ws/src'],
      [
        'Why does the tutorial use it? `warn()` was only a second name for `warning()`, and it was taken out. In Humble, Jazzy and Kilted it still exists. In Lyrical it does not.',
      ],
      ['In C++ nothing has changed: `RCLCPP_WARN(get_logger(), "...")`.'],
    ],
    look: {
      files: {
        '~/low.py':
          "import rclpy\n\nrclpy.init()\nnode = rclpy.create_node('low')\nnode.get_logger().warn('low')\n",
      },
      cmds: ['python3 low.py'],
      lines: 6,
    },
    go: ['#b4', 'Learn how to read and filter logs'],
    more: 'logging',
  },
  {
    id: 'old-turtlesim',
    path: 'no-module-named-turtlesim-msg',
    name: "No module named 'turtlesim.msg'",
    steps: [
      [
        'In Python, import from the new package.',
        'from turtlesim_msgs.msg import Pose\nfrom turtlesim_msgs.srv import Spawn',
      ],
      [
        'In the terminal, use the new name as well.',
        'ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 2.0, y: 2.0}"',
      ],
      ['In `package.xml`, name the new package.', '<depend>turtlesim_msgs</depend>'],
      ['Which name does your version have? This prints it.', 'ros2 interface list | grep turtlesim'],
    ],
    look: {
      cmds: ['python3 -c "from turtlesim.msg import Pose"', 'ros2 interface list | grep turtlesim | head -4'],
      lines: 7,
    },
    go: ['#b1', 'Call the services of the turtle'],
    more: 'messages',
  },
  {
    id: 'float-field',
    path: 'field-must-be-of-type-float',
    name: "The 'x' field must be of type 'float'",
    steps: [
      ['A decimal number in Python has a point: `1.0`, and not `1`.', 'msg.linear.x = 1.0'],
      ['A number that you have calculated or read is turned into one.', 'msg.linear.x = float(speed)'],
      ['Text from the command line is not a number either.', 'msg.linear.x = float(sys.argv[1])'],
      ['Which type does the field want?', 'ros2 interface show geometry_msgs/msg/Twist'],
      [
        'The same mistake looks different in each version. We tried it: Humble names the field at once, in the line where you fill it in. Jazzy and Lyrical say nothing there. They stop later, in `publish()`, with `PyFloat_Check(field)` in the message and `Aborted (core dumped)` at the end. This brings the early message back:',
        'export ROS_PYTHON_CHECK_FIELDS=1',
      ],
    ],
    look: {
      files: {
        '~/drive.py':
          "import rclpy\nfrom geometry_msgs.msg import Twist\n\nrclpy.init()\nnode = rclpy.create_node('drive')\npub = node.create_publisher(Twist, 'cmd_vel', 10)\nmsg = Twist()\nmsg.linear.x = 1\npub.publish(msg)\n",
      },
      cmds: ['tail -3 drive.py', 'python3 drive.py'],
      lines: 5,
    },
    go: ['#p1', 'Learn what an int, a float and a str are'],
    also: [
      "AssertionError: The 'data' field must be of type 'str'",
      "The 'data' field must be of type 'int'",
    ],
    more: 'messages',
  },
  {
    id: 'pip-managed',
    path: 'externally-managed-environment',
    name: 'error: externally-managed-environment (pip and ROS 2)',
    steps: [
      ['Look first whether Ubuntu has it. This version fits ROS 2.', 'apt search python3-serial'],
      ['Then install that one.', 'sudo apt install python3-serial'],
      [
        'It exists only on PyPI? Use a virtual environment that still sees ROS 2.',
        'python3 -m venv --system-site-packages ~/venv\nsource ~/venv/bin/activate\npip install the-package',
      ],
      [
        '`--break-system-packages` does what it says. A new NumPy from pip, for example, may stop RViz and OpenCV from working.',
      ],
    ],
    go: ['#concepts/dependencies', 'Read how packages get what they need'],
    more: 'dependencies',
  },

  // ---- building ----
  {
    id: 'cmake-ament',
    path: 'unknown-cmake-command-ament-target-dependencies',
    name: 'Unknown CMake command "ament_target_dependencies"',
    steps: [
      [
        'Replace the line. What stood in `ament_target_dependencies` becomes a target with two colons.',
        '# before\nament_target_dependencies(talker rclcpp std_msgs)\n\n# now\ntarget_link_libraries(talker PUBLIC rclcpp::rclcpp std_msgs::std_msgs)',
      ],
      ['`add_executable` has to stand above it, and `find_package` for every name, too.'],
      ['Find the other places in your workspace.', 'grep -rn ament_target_dependencies ~/ros2_ws/src'],
      ['The new form also works in Humble and Jazzy, so one file is enough for all versions.'],
    ],
    look: {
      files: {
        '~/ros2_ws/src/my_cpp/package.xml':
          '<?xml version="1.0"?>\n<package format="3">\n  <name>my_cpp</name>\n  <version>0.0.0</version>\n  <description>x</description>\n  <maintainer email="a@b.c">a</maintainer>\n  <license>Apache-2.0</license>\n  <buildtool_depend>ament_cmake</buildtool_depend>\n  <depend>rclcpp</depend>\n  <export><build_type>ament_cmake</build_type></export>\n</package>\n',
        '~/ros2_ws/src/my_cpp/src/talker.cpp': '#include "rclcpp/rclcpp.hpp"\nint main() {}\n',
        '~/ros2_ws/src/my_cpp/CMakeLists.txt':
          'cmake_minimum_required(VERSION 3.20)\nproject(my_cpp)\n\nfind_package(ament_cmake REQUIRED)\nfind_package(rclcpp REQUIRED)\n\nadd_executable(talker src/talker.cpp)\nament_target_dependencies(talker rclcpp)\n\nament_package()\n',
      },
      cmds: ['cd ~/ros2_ws && colcon build'],
      lines: 14,
    },
    go: ['#x2', 'Write a C++ node and its `CMakeLists.txt`'],
    more: 'packages',
  },
  {
    id: 'cmake-find',
    path: 'could-not-find-a-package-configuration-file',
    name: 'Could not find a package configuration file provided by ...',
    steps: [
      ['Is the package installed? Its name in apt has hyphens.', 'sudo apt install ros-lyrical-nav2-msgs'],
      [
        'Let `rosdep` install everything that your packages name.',
        'cd ~/ros2_ws\nrosdep install --from-paths src --ignore-src -y',
      ],
      [
        'It is a package of your own, in the same workspace? Then `package.xml` has to name it. Without this line, `colcon` does not know that it has to be built first.',
        '<depend>my_interfaces</depend>',
      ],
      ['Has this terminal sourced ROS 2?', 'printenv ROS_DISTRO'],
    ],
    go: ['#drill-order-3', 'Repair a workspace that builds only on one computer'],
    also: [
      'By not providing "Findnav2_msgs.cmake" in CMAKE_MODULE_PATH this project has asked CMake to find a package configuration file',
      'nav2_msgsConfig.cmake, nav2_msgs-config.cmake',
    ],
    more: 'dependencies',
  },
  {
    id: 'cpp-header',
    path: 'hpp-no-such-file-or-directory',
    name: 'fatal error: rclcpp/rclcpp.hpp: No such file or directory',
    steps: [
      [
        '`CMakeLists.txt` has to find the package, and link the program with it.',
        'find_package(rclcpp REQUIRED)\nfind_package(std_msgs REQUIRED)\ntarget_link_libraries(talker PUBLIC rclcpp::rclcpp std_msgs::std_msgs)',
      ],
      ['`package.xml` has to name it.', '<depend>rclcpp</depend>\n<depend>std_msgs</depend>'],
      [
        'The file of a message has small letters and underscores: `LaserScan` is in `laser_scan.hpp`.',
        '#include "sensor_msgs/msg/laser_scan.hpp"',
      ],
      [
        'The program builds, and only VS Code shows a red line? Then the editor does not know the folders. The build is what counts.',
      ],
    ],
    go: ['#drill-header-3', 'Repair a package whose header is not found'],
    also: [
      'fatal error: std_msgs/msg/string.hpp: No such file or directory',
      '#include errors detected. Please update your includePath',
    ],
    more: 'packages',
  },
  {
    id: 'cpp-link',
    path: 'undefined-reference-to-rclcpp',
    name: "undefined reference to `rclcpp::Node::Node(...)'",
    steps: [
      [
        'The compiler has understood your code, but the linker does not find the library. Name it.',
        'target_link_libraries(talker PUBLIC rclcpp::rclcpp std_msgs::std_msgs)',
      ],
      [
        'An action needs a library of its own.',
        'target_link_libraries(server PUBLIC rclcpp_action::rclcpp_action)',
      ],
      [
        'It is about a function of your own? Then its file is missing in this line.',
        'add_executable(talker src/talker.cpp src/helper.cpp)',
      ],
      ['`target_link_libraries` has to stand below `add_executable`.'],
    ],
    go: ['#x2', 'Write a C++ node, and build it in the browser'],
    also: ['collect2: error: ld returned 1 exit status'],
    more: 'packages',
  },
  {
    path: 'duplicate-package-names-not-supported',
    say: 'ERROR:colcon:colcon build: Duplicate package names not supported',
    name: 'colcon: Duplicate package names not supported',
    group: 'errors-build',
    why: 'Two folders in your workspace have a `package.xml` with the same name. Often one of them is a copy that you made to be safe.',
    fix: 'colcon list',
    steps: [
      ['The message names both folders. Look at them.', 'grep -rl "<name>my_pkg</name>" ~/ros2_ws/src'],
      [
        'It is a copy? Move it out of the workspace, or put an empty file with this name into it. Then `colcon` leaves the folder alone.',
        'touch ~/ros2_ws/src/my_pkg_old/COLCON_IGNORE',
      ],
      [
        'You want both? Then give one of them a new name: in `package.xml`, and in `CMakeLists.txt` or `setup.py`.',
      ],
      [
        'Have you built inside `src` by mistake? Then delete the three folders there.',
        'cd ~/ros2_ws/src && rm -r build install log',
      ],
      ['For copies that keep, use Git, and not a second folder.'],
    ],
    look: {
      cmds: [
        'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src',
        'ros2 pkg create my_pkg --build-type ament_python > /dev/null',
        'cp -r my_pkg my_pkg_old',
        'cd ~/ros2_ws && colcon build',
        'touch src/my_pkg_old/COLCON_IGNORE && colcon build',
      ],
      from: 2,
    },
    go: ['#drill-copy-3', 'Repair a workspace with two packages of one name'],
    more: 'workspaces',
  },
  {
    id: 'zero-packages',
    path: 'summary-0-packages-finished',
    name: 'colcon build: Summary: 0 packages finished',
    steps: [
      [
        'Are you in the right folder? You build in the workspace, and not in `src` or in a package.',
        'cd ~/ros2_ws',
      ],
      ['Which packages does `colcon` see?', 'colcon list'],
      ['Every package needs a `package.xml`. Is it there?', 'find ~/ros2_ws/src -name package.xml'],
      ['Is there a file that hides the folder?', 'find ~/ros2_ws -name COLCON_IGNORE'],
    ],
    look: {
      cmds: ['mkdir -p ~/ros2_ws/src && cd ~/ros2_ws', 'colcon build', 'colcon list'],
      from: 1,
    },
    go: ['#drill-ignored-3', 'Find out why one package is left out'],
    more: 'workspaces',
  },
  {
    id: 'iface-group',
    path: 'member-of-group-rosidl-interface-packages',
    name: "Packages installing interfaces must include 'rosidl_interface_packages'",
    steps: [
      [
        'A package with messages needs these three lines in `package.xml`.',
        '<buildtool_depend>rosidl_default_generators</buildtool_depend>\n<exec_depend>rosidl_default_runtime</exec_depend>\n<member_of_group>rosidl_interface_packages</member_of_group>',
      ],
      [
        'And these in `CMakeLists.txt`, above `ament_package()`.',
        'find_package(rosidl_default_generators REQUIRED)\nrosidl_generate_interfaces(${PROJECT_NAME}\n  "msg/Crate.msg"\n)',
      ],
      [
        'Build it, and look at the result.',
        'colcon build && source install/setup.bash\nros2 interface show my_interfaces/msg/Crate',
      ],
    ],
    go: ['#c5', 'Make a package with a message of your own'],
    more: 'messages',
  },
  {
    id: 'empy',
    path: 'module-em-has-no-attribute-buffered-opt',
    name: "module 'em' has no attribute 'BUFFERED_OPT'",
    steps: [
      [
        'Which `em` does Python take? If the path is in your home folder, pip has installed it.',
        'python3 -c "import em; print(em.__file__)"',
      ],
      ['Take the one from pip away.', 'pip uninstall empy em'],
      ['Install the one that fits ROS 2.', 'sudo apt install python3-empy'],
      ['Then build from the beginning.', 'cd ~/ros2_ws && rm -r build install && colcon build'],
    ],
    go: ['#concepts/dependencies', 'Read why pip and ROS 2 get into each other’s way'],
    also: [
      "AttributeError: module 'em' has no attribute 'Interpreter'",
      "ModuleNotFoundError: No module named 'em'",
    ],
    more: 'dependencies',
  },
  {
    id: 'rosdep-key',
    path: 'cannot-locate-rosdep-definition',
    name: 'Cannot locate rosdep definition for [...]',
    steps: [
      ['Get the newest list first.', 'rosdep update'],
      [
        'Does the name exist? It is the name in the list, and not the one of pip or apt.',
        'rosdep resolve python3-serial',
      ],
      [
        'It is a package of your own? Then its folder has to be below `src`, and you need this option.',
        'rosdep install --from-paths src --ignore-src -y',
      ],
      ['Is the name in `package.xml` spelled correctly?', 'grep -rn "depend>" src/*/package.xml'],
      [
        'Your version of ROS does not have the package? Look it up in the [ROS index](https://index.ros.org).',
      ],
    ],
    go: ['#drill-needs-3', 'Repair a package that runs everywhere but here'],
    also: [
      'ERROR: the following packages/stacks could not have their rosdep keys resolved to system dependencies',
    ],
    more: 'dependencies',
  },

  // ---- launch files and parameters ----
  {
    id: 'launch-file',
    path: 'launch-file-not-found-in-the-share-directory',
    name: "file 'robot.launch.py' was not found in the share directory",
    steps: [
      ['Has the launch file been installed?', 'ls ~/ros2_ws/install/my_robot/share/my_robot'],
      [
        'In a Python package, `setup.py` has to install it. This line belongs into `data_files`, and `from glob import glob` to the top.',
        "('share/' + package_name + '/launch', glob('launch/*.launch.py')),",
      ],
      [
        'In a CMake package, it is this line in `CMakeLists.txt`.',
        'install(DIRECTORY launch DESTINATION share/${PROJECT_NAME})',
      ],
      ['Build and source again.', 'colcon build --packages-select my_robot && source install/setup.bash'],
      ['The end of the name counts. `glob` above finds only files that end with `.launch.py`.'],
    ],
    look: {
      cmds: [
        'ros2 launch demo_nodes_cpp talker.launch.py',
        'ros2 launch turtlesim multisim.launch.py --print',
      ],
      lines: 6,
    },
    go: ['#drill-launch-3', 'Repair a package whose launch file is gone'],
    more: 'launch',
  },
  {
    id: 'launch-exec',
    path: 'executable-not-found-on-the-libexec-directory',
    name: "executable 'talker' not found on the libexec directory",
    steps: [
      ['Which programs does the package have?', 'ros2 pkg executables my_pkg'],
      [
        'In the launch file, `executable` is the name in `setup.py` or `add_executable`, and not the name of the file.',
        "Node(package='my_pkg', executable='talker')",
      ],
      [
        'A Python package puts its programs into the wrong folder if `setup.cfg` is missing.',
        '[develop]\nscript_dir=$base/lib/my_pkg\n[install]\ninstall_scripts=$base/lib/my_pkg',
      ],
      ['Build and source again.', 'colcon build --packages-select my_pkg && source install/setup.bash'],
    ],
    go: ['#c6', 'Write a launch file for two nodes'],
    also: ["package 'my_pkg' found at '...', but libexec directory '...' does not exist"],
    more: 'launch',
  },
  {
    id: 'died',
    path: 'process-has-died-exit-code',
    name: 'process has died [pid, exit code, cmd]',
    steps: [
      [
        'This line is never the reason. The reason stands above it, in the lines that begin with the same name in brackets.',
      ],
      ['Start the program alone. Then you see only its own messages.', 'ros2 run my_pkg talker'],
      [
        'What does the number say? 1 is an error in Python or in your code. -11 is a segmentation fault in C++. -6 means that the program gave up by itself. 127 means that a program was not found.',
      ],
      [
        '-9? The system had no memory left, and has stopped the program.',
        'sudo dmesg | grep -i "killed process"',
      ],
    ],
    go: ['#c6', 'Read what a launch file prints'],
    also: [
      '[ERROR] [talker-1]: process has died [pid 4711, exit code 1, cmd ...]',
      'exit code -11',
      'exit code -6',
    ],
    more: 'debugging',
  },
  {
    id: 'param-undeclared',
    path: 'parameter-was-not-declared',
    name: 'parameter cannot be set because it was not declared',
    steps: [
      ['Which parameters does the node have?', 'ros2 param list /my_node'],
      [
        'Declare it in the node, before you use it. The second value is the one at the start.',
        "self.declare_parameter('speed', 0.5)",
      ],
      ['In C++, it is this.', 'declare_parameter("speed", 0.5);'],
      [
        'Does the first line of your YAML file have the name of the node, and the second one `ros__parameters` with two underscores?',
        'patrol:\n  ros__parameters:\n    speed: 0.5',
      ],
    ],
    look: {
      cmds: ['ros2 param set /turtlesim speed 2.0', 'ros2 param list /turtlesim | head -4'],
      others: ['ros2 run turtlesim turtlesim_node'],
    },
    go: ['#b2', 'Change the settings of a running node'],
    also: [
      'rclpy.exceptions.ParameterNotDeclaredException',
      'rclcpp::exceptions::ParameterNotDeclaredException',
    ],
    more: 'parameters',
  },
  {
    id: 'param-type',
    path: 'wrong-parameter-type',
    name: 'Wrong parameter type, parameter is of type double',
    steps: [
      [
        'Give a decimal number a point. `2` is an integer, and `2.0` is a double.',
        'ros2 param set /turtlesim speed 2.0',
      ],
      ['The same in a YAML file.', 'speed: 2.0'],
      ['And in a launch file.', "parameters=[{'speed': 2.0}]"],
      ['Which type does the parameter have?', 'ros2 param describe /my_node speed'],
    ],
    look: {
      files: {
        '~/patrol.py':
          "import rclpy\n\nrclpy.init()\nnode = rclpy.create_node('patrol')\nnode.declare_parameter('speed', 0.5)\nrclpy.spin(node)\n",
      },
      others: ['python3 patrol.py'],
      cmds: ['ros2 param set /patrol speed 2', 'ros2 param set /patrol speed 2.0'],
    },
    go: ['#b2', 'Change the settings of a running node'],
    also: ['rclcpp::exceptions::InvalidParameterTypeException', "expected 'Type.DOUBLE' got 'Type.INTEGER'"],
    more: 'parameters',
  },

  // ---- frames and RViz ----
  {
    id: 'tf-future',
    path: 'extrapolation-into-the-future',
    name: 'Lookup would require extrapolation into the future',
    steps: [
      [
        'You ask for "now", but the newest transform is some milliseconds old. Ask for the newest one instead: time zero.',
        "t = self.buffer.lookup_transform('map', 'base_link', rclpy.time.Time())",
      ],
      [
        'You need the transform for exactly the time of a message? Then wait a moment for it.',
        "t = self.buffer.lookup_transform(\n    'map', msg.header.frame_id, msg.header.stamp,\n    timeout=Duration(seconds=0.2))",
      ],
      ['How late do transforms arrive?', 'ros2 run tf2_ros tf2_monitor map base_link'],
      [
        'Two computers? Their clocks may differ. Compare them, and let `chrony` keep them equal.',
        'date +%s.%N\nssh robot date +%s.%N',
      ],
      ['In a simulation, all nodes need the same clock.', 'ros2 param get /my_node use_sim_time'],
    ],
    go: ['#d3', 'Use transforms in your own code'],
    also: [
      'Lookup would require extrapolation into the future. Requested time 12.4 but the latest data is at time 12.3, when looking up transform from frame [base_link] to frame [map]',
      'tf2_ros.ExtrapolationException',
    ],
    more: 'frames',
  },
  {
    id: 'tf-past',
    path: 'extrapolation-into-the-past',
    name: 'Lookup would require extrapolation into the past',
    steps: [
      [
        'The buffer remembers ten seconds. Is the message that you work on older? Then your node is too slow, or its queue is too long.',
      ],
      ['Has the node just started? In the first moment, the buffer is empty. Wait, and try again.'],
      ['Do both computers have the same time?', 'date +%s.%N\nssh robot date +%s.%N'],
      [
        'Playing a recording? Then every node needs the clock of the recording.',
        'ros2 bag play my_bag --clock\nros2 run my_pkg my_node --ros-args -p use_sim_time:=true',
      ],
    ],
    go: ['#drill-clocks-3', 'Find out why SLAM ignores the lidar'],
    also: ['the earliest data is at time', 'tf2_ros.ExtrapolationException'],
    more: 'time',
  },
  {
    id: 'tf-missing',
    path: 'frame-does-not-exist',
    name: 'passed to lookupTransform argument source_frame does not exist',
    steps: [
      [
        'Which frames are there, and who sends them? This makes a drawing as a PDF file.',
        'ros2 run tf2_tools view_frames',
      ],
      ['Ask for the one that you need.', 'ros2 run tf2_ros tf2_echo map base_link'],
      [
        'Is the name spelled correctly? A frame in tf2 never begins with a slash: `base_link`, and not `/base_link`.',
      ],
      [
        'The frames of the robot come from its model. Is this node running?',
        'ros2 node list | grep robot_state_publisher',
      ],
      [
        'A sensor that is mounted somewhere needs a fixed transform.',
        'ros2 run tf2_ros static_transform_publisher --x 0.1 --z 0.2 --frame-id base_link --child-frame-id laser',
      ],
    ],
    look: { cmds: ['timeout 3 ros2 run tf2_ros tf2_echo map base_link'], lines: 4 },
    go: ['#drill-frame-3', 'Give a homeless laser scan its frame'],
    also: [
      'Invalid frame ID "map" passed to canTransform argument target_frame - frame does not exist',
      'tf2_ros.LookupException',
    ],
    more: 'frames',
  },
  {
    id: 'tf-trees',
    path: 'tf-has-two-or-more-unconnected-trees',
    name: 'Tf has two or more unconnected trees',
    steps: [
      ['Draw the frames. You will see two separate trees.', 'ros2 run tf2_tools view_frames'],
      ['Which link is missing? On a robot, the chain is `map`, `odom`, `base_link`, and then the sensors.'],
      [
        '`map` to `odom` comes from SLAM or AMCL. Is one of them running, and does AMCL know where the robot is?',
        'ros2 node list',
      ],
      [
        '`odom` to `base_link` comes from the driver of the wheels or from the EKF.',
        'ros2 topic echo --once /tf',
      ],
      [
        'The sensors come from the robot model, through `robot_state_publisher`, or from a `static_transform_publisher`.',
      ],
    ],
    go: ['#drill-trees-3', 'Connect two trees yourself'],
    also: [
      "Could not find a connection between 'map' and 'base_link' because they are not part of the same tree",
    ],
    more: 'frames',
  },
  {
    id: 'tf-old',
    path: 'tf-old-data-ignoring-data-from-the-past',
    name: 'TF_OLD_DATA ignoring data from the past for frame',
    steps: [
      [
        'Do two nodes send the same transform? Look for a frame with two senders.',
        'ros2 topic info /tf --verbose',
      ],
      [
        'Has a simulation or a recording started again from the beginning? Then start the other nodes again, too.',
      ],
      ['Do all nodes use the same clock?', 'ros2 param get /my_node use_sim_time'],
      ['On two computers, compare the clocks.', 'date +%s.%N'],
    ],
    go: ['#drill-double-3', 'Find the second sender of a transform'],
    also: ['Possible reasons are listed at http://wiki.ros.org/tf/Errors%20explained'],
    more: 'frames',
  },
  {
    id: 'dropped-scan',
    path: 'message-filter-dropping-message',
    name: 'Message Filter dropping message: frame, for reason',
    steps: [
      [
        'The node has the message, but it does not know where its frame is at that time. Which frame is it?',
        'ros2 topic echo --once --field header /scan',
      ],
      [
        'Is there a way from this frame to the fixed frame of RViz, or to `odom`?',
        'ros2 run tf2_ros tf2_echo odom base_scan',
      ],
      [
        'Do the time of the message and the time of the transforms fit together? In a simulation, every node needs `use_sim_time`.',
        'ros2 param get /slam_toolbox use_sim_time',
      ],
      ['Only a few lines at the start? That is normal, until the first transforms have arrived.'],
    ],
    go: ['#drill-clocks-3', 'Repair a robot whose scan is thrown away'],
    also: [
      'discarding message because the queue is full',
      'the timestamp on the message is earlier than all the data in the transform cache',
    ],
    more: 'lidar',
  },
  {
    id: 'rviz-stereo',
    path: 'rviz-stereo-is-not-supported',
    name: 'RViz: Stereo is NOT SUPPORTED',
    steps: [
      [
        'You can ignore this line. It only says that your screen is not a 3D screen for special glasses. RViz writes it on almost every computer.',
      ],
      [
        'The window stays empty? Look at *Fixed Frame* at the top left. It has to be a frame that exists.',
        'ros2 run tf2_tools view_frames',
      ],
      ['Add what you want to see: *Add, By topic*.'],
      [
        'RViz closes at once, or the window is black? In a virtual machine or in WSL, let the processor draw.',
        'export LIBGL_ALWAYS_SOFTWARE=1\nrviz2',
      ],
    ],
    go: ['#concepts/rviz', 'Read which RViz settings matter'],
    also: ['[INFO] [rviz2]: Stereo is NOT SUPPORTED', '[INFO] [rviz2]: OpenGl version: 4.6 (GLSL 4.6)'],
    more: 'rviz',
  },
  {
    id: 'rviz-shape',
    path: 'error-retrieving-file-package-meshes',
    name: 'Error retrieving file [package://.../meshes/base.stl]',
    steps: [
      [
        '`package://my_robot` is the installed folder. Is the mesh there?',
        'ls $(ros2 pkg prefix my_robot)/share/my_robot/meshes',
      ],
      [
        'In a CMake package, install the folder.',
        'install(DIRECTORY meshes urdf DESTINATION share/${PROJECT_NAME})',
      ],
      [
        'In a Python package, add it to `data_files` in `setup.py`.',
        "('share/' + package_name + '/meshes', glob('meshes/*')),",
      ],
      [
        'Then build, source, and start RViz from this same terminal. It has to know the package, too.',
        'colcon build && source install/setup.bash\nrviz2',
      ],
      ['Capital and small letters count: `Base.STL` is not `base.stl`.'],
    ],
    go: ['#tools/model', 'Open your robot in the viewer: it names every mesh that is missing'],
    also: ['Could not load resource [package://my_robot/meshes/base.stl]', 'Could not load model'],
    more: 'urdf',
  },
  {
    id: 'display',
    path: 'could-not-connect-to-display',
    name: 'qt.qpa.xcb: could not connect to display',
    steps: [
      ['A program with a window has no screen. Are you on another computer, through `ssh`?', 'echo $DISPLAY'],
      [
        'The best way with a robot: start RViz on your laptop. The messages come over the network anyway.',
        'export ROS_DOMAIN_ID=5   # the same on both\nrviz2',
      ],
      ['Only one window, for a moment? Then let `ssh` bring it to you.', 'ssh -X kit@robot'],
      [
        'In a container, it needs the screen of your computer.',
        'docker run -it -e DISPLAY=$DISPLAY -v /tmp/.X11-unix:/tmp/.X11-unix osrf/ros:lyrical-desktop',
      ],
      [
        'On Windows 11 with WSL, windows open by themselves. If not, update it in PowerShell.',
        'wsl --update',
      ],
    ],
    go: ['/guides/ros2-without-ubuntu', 'Compare the ways to use ROS 2 without Ubuntu'],
    also: [
      'This application failed to start because no Qt platform plugin could be initialized',
      'Could not load the Qt platform plugin "xcb"',
    ],
    more: 'docker',
  },
  {
    id: 'rsp-empty',
    path: 'robot-description-parameter-must-not-be-empty',
    name: 'robot_description parameter must not be empty',
    steps: [
      [
        '`robot_state_publisher` wants the text of the model, and not the name of a file.',
        'ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat my_robot.urdf)"',
      ],
      [
        'Is the model a Xacro file? Then it has to be translated first. Does this print a robot?',
        'xacro my_robot.urdf.xacro | head',
      ],
      [
        'In a launch file, this works for both.',
        "from launch.substitutions import Command\nfrom launch_ros.parameter_descriptions import ParameterValue\n\nParameterValue(Command(['xacro ', path_to_model]), value_type=str)",
      ],
    ],
    look: {
      cmds: ['ros2 run robot_state_publisher robot_state_publisher'],
      lines: 6,
    },
    go: ['#d4', 'Write a robot model, and see it'],
    more: 'urdf',
  },

  // ---- Linux ----
  {
    id: 'port-denied',
    path: 'permission-denied-dev-ttyusb0',
    name: "Permission denied: '/dev/ttyUSB0'",
    steps: [
      ['Who may open it? Usually the group `dialout`.', 'ls -l /dev/ttyUSB0'],
      ['Put yourself into this group.', 'sudo usermod -aG dialout $USER'],
      [
        'Log out and in again, or start the computer again. Then check it: `dialout` has to be in the list.',
        'groups',
      ],
      ['`sudo chmod 666 /dev/ttyUSB0` helps only until you pull the plug.'],
      [
        'The device vanishes right after you plug it in? On Ubuntu 22.04, a program for braille displays takes many USB chips.',
        'sudo apt remove brltty',
      ],
    ],
    go: ['#tools/serial', 'See in the browser what your board sends'],
    also: [
      "serial.serialutil.SerialException: [Errno 13] could not open port /dev/ttyACM0: [Errno 13] Permission denied: '/dev/ttyACM0'",
    ],
    more: 'microcontrollers',
  },
  {
    id: 'apt-find',
    path: 'unable-to-locate-package-ros',
    name: 'E: Unable to locate package ros-lyrical-...',
    steps: [
      [
        'Every version of ROS 2 belongs to one Ubuntu: Humble to 22.04, Jazzy and Kilted to 24.04, Lyrical to 26.04. Which one do you have?',
        'lsb_release -ds',
      ],
      ['Does your computer know where the packages of ROS are?', 'ls /etc/apt/sources.list.d'],
      ['Get the newest list, and search.', 'sudo apt update\napt search ros-lyrical-nav2'],
      [
        'The names have hyphens. The package `nav2_bringup` is this one.',
        'sudo apt install ros-lyrical-nav2-bringup',
      ],
      [
        'Not every package exists for every version. The [ROS index](https://index.ros.org) shows it. If it is missing, build it from its source code.',
      ],
    ],
    go: ['#concepts/install', 'Install ROS 2 on Ubuntu, step by step'],
    also: ['E: Unable to locate package ros-humble-desktop', 'E: Unable to locate package ros-jazzy-desktop'],
    more: 'install',
  },
  {
    id: 'apt-key',
    path: 'gpg-error-expkeysig-f42ed6fbab17c654',
    name: 'GPG error: packages.ros.org EXPKEYSIG F42ED6FBAB17C654',
    steps: [
      [
        'The old key of the ROS packages ended in June 2025. A small package now brings the key and the address, and keeps both up to date.',
      ],
      [
        'Take the old entries away first.',
        'sudo rm /etc/apt/sources.list.d/ros2.list /usr/share/keyrings/ros-archive-keyring.gpg',
      ],
      [
        'Install the new package.',
        'export V=$(curl -s https://api.github.com/repos/ros-infrastructure/ros-apt-source/releases/latest | grep -F tag_name | cut -d\'"\' -f4)\ncurl -L -o /tmp/ros2-apt-source.deb "https://github.com/ros-infrastructure/ros-apt-source/releases/download/$V/ros2-apt-source_$V.$(. /etc/os-release && echo $VERSION_CODENAME)_all.deb"\nsudo apt install /tmp/ros2-apt-source.deb',
      ],
      ['Then get the list again.', 'sudo apt update'],
    ],
    go: ['#concepts/install', 'Install ROS 2 on Ubuntu, step by step'],
    also: [
      'The following signatures were invalid: EXPKEYSIG F42ED6FBAB17C654 Open Robotics',
      "The repository 'http://packages.ros.org/ros2/ubuntu' is not signed",
    ],
    more: 'install',
  },

  // ---- Nav2, arms, simulators ----
  {
    id: 'initial-pose',
    path: 'amcl-please-set-the-initial-pose',
    name: 'AMCL cannot publish a pose. Please set the initial pose',
    steps: [
      [
        'AMCL knows the map, but not where the robot is in it. Tell it in RViz: *2D Pose Estimate*, click on the place, and pull into the direction in which the robot looks.',
      ],
      [
        'Without RViz, send the position yourself.',
        'ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {position: {x: 1.0, y: 2.0}, orientation: {w: 1.0}}}}"',
      ],
      [
        'The robot always starts at the same place? Write it into the settings of AMCL.',
        'amcl:\n  ros__parameters:\n    set_initial_pose: true\n    initial_pose: {x: 1.0, y: 2.0, yaw: 0.0}',
      ],
      ['Check it. When this answers, AMCL is ready.', 'ros2 run tf2_ros tf2_echo map base_link'],
    ],
    go: ['#drill-lost-3', 'Help a robot that does not know where it is'],
    more: 'localization',
  },
  {
    id: 'no-plan',
    path: 'nav2-failed-to-create-plan',
    name: 'Nav2: GridBased failed to create plan',
    steps: [
      [
        'Look at the *global costmap* in RViz. Is the goal, or the robot itself, inside a coloured zone? Then there is no way.',
      ],
      [
        'Is the robot where Nav2 thinks it is? If the laser scan does not lie on the walls, give a new *2D Pose Estimate*.',
      ],
      [
        'Is every door narrower than the robot with its safety distance? Make the distance smaller.',
        'inflation_layer:\n  inflation_radius: 0.35',
      ],
      [
        'Are there old obstacles that no longer exist? Delete them.',
        'ros2 service call /global_costmap/clear_entirely_global_costmap nav2_msgs/srv/ClearEntireCostmap',
      ],
      ['Does the goal lie outside of the known map? Grey areas are unknown.'],
    ],
    go: ['#drill-door-3', 'Get a robot through a door that it calls too narrow'],
    also: [
      'Planning algorithm GridBased failed to generate a valid path to',
      'No valid path found',
      'Starting point in lethal space',
    ],
    more: 'navigation',
  },
  {
    id: 'no-progress',
    path: 'nav2-failed-to-make-progress',
    name: 'Nav2: Failed to make progress',
    steps: [
      [
        'The robot has a path and should drive, but it has hardly moved for ten seconds. Does it get commands?',
        'ros2 topic echo --once /cmd_vel',
      ],
      [
        'Commands arrive, and the wheels stand still? Then look at the driver: emergency stop, battery, type of the message.',
        'ros2 topic info /cmd_vel --verbose',
      ],
      [
        'Does the odometry change when you push the robot by hand?',
        'ros2 topic echo --field pose.pose.position /odom',
      ],
      [
        'Is it very slow on purpose? Then give it more time.',
        'progress_checker:\n  required_movement_radius: 0.2\n  movement_time_allowance: 20.0',
      ],
    ],
    go: ['#drill-limit-3', 'Find out why a robot only crawls'],
    more: 'navigation',
  },
  {
    id: 'cm-none',
    path: 'could-not-contact-service-controller-manager',
    name: 'Could not contact service /controller_manager/list_controllers',
    steps: [
      ['Is the controller manager running?', 'ros2 node list | grep controller_manager'],
      [
        'Does it wait for the robot model? It needs `robot_description` from `robot_state_publisher`.',
        'ros2 topic info /robot_description',
      ],
      [
        'In a simulation, Gazebo starts it, through a plugin in the model. Is the robot in the world, and does the simulation run? If the clock stands still, so does the manager.',
        'ros2 topic echo --once /clock',
      ],
      [
        'Is it in a namespace? Then tell the tools.',
        'ros2 control list_controllers -c /robot1/controller_manager',
      ],
      ['In a launch file, start the spawner after the robot has appeared, with `OnProcessExit`.'],
    ],
    go: ['#g1', 'Load a controller, and watch it'],
    also: [
      'waiting for service /controller_manager/list_controllers to become available...',
      'Controller manager not available',
    ],
    more: 'control',
  },
  {
    id: 'gz-classic',
    path: 'service-spawn-entity-unavailable',
    name: 'Service /spawn_entity unavailable. Was Gazebo started with GazeboRosFactory?',
    steps: [
      [
        'This message is from Gazebo Classic, which ended in January 2025. Lyrical and Jazzy work with the new Gazebo. Its programs are in other packages.',
      ],
      ['Start the new Gazebo.', 'ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="empty.sdf"'],
      ['Put your robot into it.', 'ros2 run ros_gz_sim create -topic robot_description -name my_robot'],
      [
        'Messages cross over a bridge.',
        'ros2 run ros_gz_bridge parameter_bridge /clock@rosgraph_msgs/msg/Clock[gz.msgs.Clock',
      ],
      [
        'You have to stay with Humble and Gazebo Classic? Then start it with its own launch file.',
        'ros2 launch gazebo_ros gazebo.launch.py',
      ],
    ],
    go: ['#concepts/gazebo', 'Read how the new Gazebo works with ROS 2'],
    also: ['[spawn_entity.py]: process has died', "Package 'gazebo_ros' not found"],
    more: 'gazebo',
  },
  {
    id: 'moveit-goal',
    path: 'unable-to-sample-any-valid-states-for-goal-tree',
    name: 'MoveIt: Unable to sample any valid states for goal tree',
    steps: [
      ['Can the arm reach this point at all? Pull the goal in RViz closer to the robot, and try again.'],
      [
        'Is the hand in the right direction? An arm with five joints cannot reach every point from every side. Allow more error in the orientation.',
        'constraints.orientation_constraints[0].absolute_z_axis_tolerance = 3.14',
      ],
      [
        'Would the arm touch something at the goal, for example the table or itself? Turn on *Show Robot Collision* in RViz.',
      ],
      ['Does the group have a solver? This file has to name one for it.', 'config/kinematics.yaml'],
    ],
    go: ['#m3', 'Plan a movement with MoveIt 2 in the browser'],
    also: [
      'RRTConnect: Unable to sample any valid states for goal tree',
      'Insufficient states in sampleable goal region',
    ],
    more: 'moveit',
  },
];
