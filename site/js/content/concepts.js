// The concept library: every idea in ROS 2 on its own page.
// [id, name, what it is in one sentence, levels to practise it, words people search for]
import { asset } from '../core/where.js';

export const GROUPS = [
  {
    id: 'talk',
    name: 'How the programs on a robot talk',
    color: '#ffc21a',
    ink: '#1a1712',
    line: 'Read these first. They explain most of what you meet in any ROS 2 project.',
    items: [
      [
        'ros2',
        'What ROS 2 is',
        'Free software that lets many small programs work together as one robot.',
        ['a1'],
        'robot operating system, framework, distro, start, introduction, ros 1, ros1, noetic, roscore, catkin, migrate',
      ],
      [
        'nodes',
        'Nodes',
        'A node is one program, or one part of a program, with one job on the robot.',
        ['a1', 'a2', 'c2'],
        'process, graph, ros2 run, ros2 node, first package, colcon build',
      ],
      [
        'topics',
        'Topics',
        'A topic is a named channel. Some nodes send messages to it, others listen.',
        ['a3', 'a4', 'c2', 'c3'],
        'publish, subscribe, publisher, subscriber, pub, sub, echo, talker, listener',
      ],
      [
        'messages',
        'Messages and types',
        'A message is a form with named fields. Its type says which fields there are.',
        ['a4', 'c5'],
        'msg, srv, interface, custom message, Twist, std_msgs, geometry_msgs, header, stamp',
      ],
      [
        'services',
        'Services',
        'A service is a question with one answer: a request goes out, a response comes back.',
        ['b1', 'c5'],
        'client, server, request, response, call, srv, add_two_ints, custom service, CMakeLists.txt',
      ],
      [
        'actions',
        'Actions',
        'An action is a job that takes time. You give a goal, watch the progress, and can cancel.',
        ['b3', 'f4'],
        'goal, feedback, result, cancel, send_goal, fibonacci, custom action',
      ],
      [
        'parameters',
        'Parameters',
        'A parameter is a setting of a node that you can read and change while it runs.',
        ['b2'],
        'config, yaml, settings, ros2 param, params file, declare',
      ],
      [
        'choosing',
        'Topic, service or action?',
        'How to decide which way two nodes should talk.',
        ['b1', 'b3'],
        'difference, when to use, compare',
      ],
      [
        'names',
        'Names, namespaces and remapping',
        'How nodes and topics get their names, and how to rename them without touching the code.',
        ['a5'],
        'remap, namespace, relative, private, --ros-args, __ns, __node',
      ],
    ],
  },
  {
    id: 'work',
    name: 'From a file to a running robot',
    color: '#a9d62f',
    ink: '#1a1712',
    line: 'How you organise, build, start and check your own code.',
    items: [
      [
        'languages',
        'Python or C++?',
        'ROS 2 speaks both. Start with Python, and use C++ where speed counts.',
        ['p1', 'x1'],
        'rclpy, rclcpp, rust, language, programming, smart pointer',
      ],
      [
        'workspaces',
        'Workspaces and colcon',
        'A workspace is the folder that holds your code. colcon builds what is in it.',
        ['c1'],
        'build, install, src, overlay, underlay, symlink-install',
      ],
      [
        'packages',
        'Packages',
        'A package is a folder of code with a label: its name, and what it needs.',
        ['c1', 'x2'],
        'package.xml, setup.py, CMakeLists.txt, ament, pkg create',
      ],
      [
        'sourcing',
        'Sourcing and the environment',
        'Why a new terminal does not know ros2, and what `source` does about it.',
        ['l6', 'c1'],
        'setup.bash, .bashrc, ROS_DISTRO, command not found, environment variable',
      ],
      [
        'dependencies',
        'Installing what a package needs',
        'apt, rosdep and pip: how other people’s code gets onto your computer.',
        ['l4', 'c1'],
        'apt, rosdep, pip, install, venv, dependency, vcs, clone',
      ],
      [
        'callbacks',
        'Callbacks, timers and spin',
        'You hand your functions to ROS, and it calls them when something happens.',
        ['p6', 'c2', 'c3', 'e3'],
        'spin, timer, event, callback, main loop',
      ],
      [
        'launch',
        'Launch files',
        'One file that starts all the nodes of your robot with the right settings.',
        ['c6'],
        'ros2 launch, launch.py, xml, yaml, arguments, include, substitution',
      ],
      [
        'logging',
        'Logging',
        'How nodes tell you what they do, and how you turn the detail up and down.',
        ['b4'],
        'get_logger, RCLCPP_INFO, rosout, debug, warn, error, log level',
      ],
      [
        'bags',
        'Recordings (rosbag2)',
        'Record what the nodes say to each other, and play it back as often as you like.',
        ['b4', 'b5'],
        'rosbag, ros2 bag, mcap, db3, record, play',
      ],
      [
        'testing',
        'Tests',
        'Small programs that check your code before a robot does.',
        ['h1', 'p7'],
        'pytest, gtest, launch_testing, colcon test, unit test',
      ],
      [
        'howto',
        'Short answers: how do I ...?',
        'Pictures out of a recording, two topics together, a service inside a callback, and more.',
        ['p6', 'c6', 'x4'],
        'how to, recipe, cookbook, snippet, message_filters, ApproximateTimeSynchronizer, synchronize two topics, extract images, export video from bag, rosbag2_py, include launch file with arguments, launch_arguments, custom message in another c++ package, shared library, add_library, set_pose, move model gazebo, unsubscribe, destroy_subscription, import own module, cv_bridge c++, toCvShare, tf2_geometry_msgs',
      ],
      [
        'debugging',
        'Finding a fault',
        'An order of questions that finds almost every fault in a ROS 2 system.',
        ['a6', 'b5', 'e6', 'h4'],
        'debug, ros2 doctor, rqt_graph, not working, silent, backtrace, gdb, robot does not move, robot not moving, nothing happens, nothing arrives, help',
      ],
    ],
  },
  {
    id: 'body',
    name: 'The robot’s body and how it moves',
    color: '#45b0ee',
    ink: '#1a1712',
    line: 'Where every part is, how wheels and joints are driven, and how the robot measures its own movement.',
    items: [
      [
        'frames',
        'Frames and tf2',
        'A frame is a point to measure from. tf2 knows where all frames are and converts between them.',
        ['d1', 'd2', 'd3', 'd5'],
        'transform, tf, coordinate, base_link, map, odom, broadcaster, listener, earth, rep 105',
      ],
      [
        'rotations',
        'Angles and quaternions',
        'How ROS writes down which way something is turned.',
        ['d1', 'd2'],
        'quaternion, roll, pitch, yaw, euler, radians, orientation',
      ],
      [
        'urdf',
        'Robot models (URDF)',
        'A text file that describes the robot’s parts and how they are joined.',
        ['d4'],
        'link, joint, robot_state_publisher, collision, inertial, mesh, stl',
      ],
      [
        'xacro',
        'Xacro',
        'URDF with variables and building blocks, so that nothing is written twice.',
        ['m1'],
        'macro, property, include, model',
      ],
      [
        'rviz',
        'RViz, rqt and Foxglove',
        'Windows that show what the robot sees and thinks.',
        ['a2', 'f1'],
        'visualization, viewer, marker, plot, rqt_graph, foxglove, display',
      ],
      [
        'drives',
        'Wheels and cmd_vel',
        'How one message with two numbers makes a robot drive and turn.',
        ['a4', 'f1'],
        'twist, differential drive, diff drive, mecanum, ackermann, linear, angular, velocity',
      ],
      [
        'odometry',
        'Odometry',
        'The robot counts its wheel turns to guess how far it has moved.',
        ['f1', 'd2'],
        'encoder, odom, drift, nav_msgs, wheel, dead reckoning',
      ],
      [
        'fusion',
        'IMU and sensor fusion',
        'Several imperfect sensors together give one better answer.',
        ['d2', 'f1'],
        'imu, gyro, accelerometer, kalman, ekf, robot_localization, gps, covariance',
      ],
      [
        'pid',
        'Feedback control and PID',
        'Measure, compare with what you want, correct, and repeat.',
        ['c4'],
        'controller, proportional, integral, derivative, tuning, setpoint, error',
      ],
      [
        'control',
        'ros2_control',
        'The layer between your motors and everything that wants to move them.',
        ['g1', 'g2', 'g3'],
        'controller_manager, hardware interface, joint_trajectory_controller, diff_drive_controller, spawner',
      ],
      [
        'microcontrollers',
        'Arduino, ESP32 and micro-ROS',
        'The small computers that sit next to the motors, and how ROS 2 talks to them.',
        ['l5'],
        'arduino, esp32, pico, stm32, serial, uart, usb, firmware, micro-ros',
      ],
    ],
  },
  {
    id: 'auto',
    name: 'Seeing, mapping and moving alone',
    color: '#12a594',
    ink: '#1a1712',
    line: 'From raw sensor numbers to a robot that finds its own way.',
    items: [
      [
        'lidar',
        'Laser scanners (lidar)',
        'A lidar turns a laser around and measures the distance in every direction.',
        ['f1', 'f2'],
        'LaserScan, /scan, ranges, lidar, laser',
      ],
      [
        'cameras',
        'Cameras and images',
        'How pictures travel through ROS 2, and why they need care.',
        ['e1'],
        'image, cv_bridge, opencv, image_transport, compressed, camera_info, calibration',
      ],
      [
        'pointclouds',
        'Depth cameras and point clouds',
        'Thousands of points in space, each with a position.',
        ['d1'],
        'PointCloud2, realsense, depth, 3d, pcl, voxel, point cloud',
      ],
      [
        'perception',
        'Recognising things',
        'From a picture to "there is a cup, 60 cm away".',
        ['p4'],
        'opencv, yolo, pytorch, neural network, detection, apriltag, aruco, machine learning, ai',
      ],
      [
        'slam',
        'Maps and SLAM',
        'The robot draws a map and finds its place in it, both at once.',
        ['f3'],
        'slam_toolbox, mapping, occupancy grid, loop closure, map_server',
      ],
      [
        'localization',
        'Finding its place (AMCL)',
        'With a finished map, the robot compares what it sees to work out where it is.',
        ['f4'],
        'amcl, particle filter, initial pose, localisation',
      ],
      [
        'navigation',
        'Driving to a goal (Nav2)',
        'Nav2 plans a way through the map, follows it, and drives around surprises.',
        ['f4', 'f5', 'f6'],
        'nav2, planner, controller, costmap, inflation, waypoint, path',
      ],
      [
        'behavior-trees',
        'Behavior trees',
        'A way to write down what a robot does next, and what it does when that fails.',
        ['f4'],
        'behaviour tree, state machine, groot, bt_navigator, py_trees, smach',
      ],
      [
        'moveit',
        'Robot arms and MoveIt 2',
        'MoveIt finds a way for an arm to reach a pose without hitting anything.',
        ['m2', 'm3', 'm4', 'm5', 'm6'],
        'manipulator, inverse kinematics, ik, motion planning, ompl, grasp, arm, gripper',
      ],
      [
        'simulation',
        'Simulators',
        'A robot in the computer costs nothing and never breaks. Which simulator suits you?',
        ['f1'],
        'gazebo, webots, mujoco, isaac sim, isaac lab, simulator, digital twin, reinforcement learning',
      ],
      [
        'gazebo',
        'Gazebo with ROS 2',
        'The simulator most ROS 2 projects use, and the bridge that connects them.',
        ['f1'],
        'gz, sdf, ros_gz_bridge, ignition, world, plugin',
      ],
    ],
  },
  {
    id: 'inside',
    name: 'Under the hood: reliable and fast',
    color: '#e03018',
    ink: '#ffffff',
    line: 'For the day when it works, but not always. And for people who want to know exactly.',
    items: [
      [
        'qos',
        'QoS: quality of service',
        'The agreement between sender and listener about what happens when messages get lost.',
        ['e1', 'e2', 'e6'],
        'reliable, best effort, transient local, durability, depth, incompatible, sensor data',
      ],
      [
        'discovery',
        'Discovery, domains and networks',
        'How nodes find each other without a central server, and how to keep strangers out.',
        ['h2'],
        'ROS_DOMAIN_ID, multicast, wifi, discovery server, static peers, network, ROS_AUTOMATIC_DISCOVERY_RANGE',
      ],
      [
        'middleware',
        'DDS, Zenoh and RMW',
        'The part under ROS 2 that really carries the messages, and why you can swap it.',
        ['h2'],
        'fast dds, cyclone, zenoh, rmw_implementation, middleware',
      ],
      [
        'executors',
        'Executors and callback groups',
        'Who calls your callbacks, in what order, and how many at the same time.',
        ['e3', 'x5'],
        'multithreaded, deadlock, reentrant, mutually exclusive, thread, spin',
      ],
      [
        'time',
        'Time and simulated time',
        'Which clock a node uses, and why a wrong one breaks everything.',
        ['f1', 'd5'],
        'use_sim_time, /clock, stamp, now, timer, rate, ntp, chrony',
      ],
      [
        'lifecycle',
        'Lifecycle nodes',
        'Nodes that start in steps, so that nobody drives off before the camera is ready.',
        ['e4'],
        'managed node, configure, activate, transition, states',
      ],
      [
        'composition',
        'Components',
        'Several nodes in one process, which can hand over messages without copying them.',
        ['e5'],
        'component_container, intra-process, zero copy, nodelet, plugin',
      ],
      [
        'big-data',
        'Big messages and special topics',
        'Filters, keys and shared memory: how to move a lot of data without drowning.',
        ['e5', 'x3'],
        'loaned messages, content filter, topic keys, shared memory, bandwidth, buffer, gpu, throttle',
      ],
      [
        'realtime',
        'Real-time',
        'Not "fast", but "never late". What that means for motors and code.',
        ['x6'],
        'jitter, latency, preempt_rt, sched_fifo, deadline, control loop',
      ],
      [
        'measuring',
        'Measuring a running system',
        'Find out what is slow with numbers instead of guesses.',
        ['x6', 'e5'],
        'ros2 topic hz, bw, delay, tracing, ros2_tracing, statistics, introspection, latency',
      ],
      [
        'security',
        'Security',
        'Keys and rights for nodes, so that nobody else drives your robot.',
        ['h2'],
        'sros2, enclave, keystore, encryption, permissions',
      ],
    ],
  },
  {
    id: 'own',
    name: 'Your own computer and robot',
    color: '#ff6a0f',
    ink: '#1a1712',
    line: 'From this browser to real hardware: installing, buying, building, planning and asking for help.',
    items: [
      [
        'versions',
        'Which version of ROS 2?',
        'Lyrical, Jazzy, Kilted, Rolling: what the names mean and which one to take.',
        [],
        'distro, distribution, lts, humble, jazzy, lyrical, rolling, kilted, iron, foxy, noetic, ubuntu',
      ],
      [
        'install',
        'Install ROS 2 on Ubuntu',
        'Six commands, and what each of them does.',
        ['l4'],
        'installation, apt, ubuntu 24.04, ubuntu 26.04, desktop, ros-base',
      ],
      [
        'windows',
        'ROS 2 on Windows',
        'WSL gives you a real Ubuntu inside Windows. What works in it and what does not.',
        [],
        'wsl, wsl2, windows 11, pixi, usb, native',
      ],
      [
        'mac',
        'ROS 2 on a Mac',
        'A virtual machine or a container: the two ways that work.',
        [],
        'macos, apple silicon, m1, utm, virtual machine, docker, robostack',
      ],
      [
        'raspberry-pi',
        'ROS 2 on a Raspberry Pi',
        'Ubuntu on the card, ROS 2 without windows, and a few hints on heat and power.',
        ['l8', 'h3'],
        'raspberry, pi 5, pi 4, sd card, arm64, jetson, gpio, single board',
      ],
      [
        'editor',
        'Set up your editor',
        'VS Code with completion, search and debugging for ROS 2.',
        [],
        'vscode, vs code, intellisense, extension, clangd, debug, ide',
      ],
      [
        'ideas',
        'Project ideas',
        'Seventeen robots to build, sorted by what you have: a laptop, a small robot, an arm, or a team.',
        ['f2', 'f6'],
        'project, idea, thesis, final year, capstone, bachelor, master, drone, px4, autoware, car, vacuum, follow me, reinforcement learning, imitation learning, lerobot, llm, portfolio, competition',
      ],
      [
        'parts',
        'Choose parts for a first robot',
        'What you need, what you do not need yet, and what it costs.',
        [],
        'buy, hardware, shopping list, motor, encoder, battery, kit, cost, price',
      ],
      [
        'first-robot',
        'Build your first robot',
        'Eight stages from a blinking light to a robot that navigates. Each one works on its own.',
        ['f1', 'f3', 'f4'],
        'diy, beginner project, differential drive, own robot, steps',
      ],
      [
        'project',
        'Plan a big project',
        'How to cut a big robot project into nodes, packages and people.',
        ['c7'],
        'architecture, design, team, thesis, capstone, large project, folder structure',
      ],
      [
        'robot-network',
        'Connect laptop and robot',
        'Wi-Fi, ssh and ROS 2 between two computers, and what to do when nothing arrives.',
        ['l8', 'h2'],
        'ssh, wifi, network, remote, two computers, static ip, access point',
      ],
      [
        'docker',
        'Containers (Docker)',
        'A box with your whole software in it that runs the same everywhere.',
        [],
        'docker, dockerfile, devcontainer, image, compose, container',
      ],
      [
        'ci',
        'Automatic checks (CI)',
        'Every time you save to GitHub, a computer builds and tests your code.',
        ['h1', 'l7'],
        'github actions, continuous integration, industrial_ci, lint, workflow',
      ],
      [
        'deploy',
        'Running without you',
        'Start on boot, restart after a crash, and update a robot safely.',
        ['h3'],
        'systemd, service, autostart, boot, update, deployment, field',
      ],
      [
        'fleets',
        'Several robots',
        'Two robots or two hundred: names, networks and traffic.',
        ['a5'],
        'multi robot, multiple robots, many robots, swarm, open-rmf, fleet, namespace, domain bridge',
      ],
      [
        'help',
        'Where to get help',
        'How to ask so that somebody answers, and how to give something back.',
        [],
        'forum, community, stack exchange, discourse, github issue, contribute, question',
      ],
    ],
  },
];
export const CONCEPTS = new Map(
  GROUPS.flatMap((g) =>
    g.items.map(([id, name, one, levels, words]) => [id, { id, name, one, levels, words, group: g }]),
  ),
);
export const CONCEPT_IDS = [...CONCEPTS.keys()];
// Which pages belong to a level: the other direction of the list above.
export const conceptsOf = (level) => CONCEPT_IDS.filter((id) => CONCEPTS.get(id).levels.includes(level));

const DOCS = 'https://docs.ros.org/en/lyrical/';
// A page is Markdown plus lines that start with @:
//   # id                          a page
//   @pic label ... @end           a picture (see ui/pics.js)
//   @lab view view ... @end       a live demo; inside it:
//     @bg command                 runs in the background from the start
//     @try 1 command              something to try in terminal 1, then its text
//     @see pattern                what the output must contain (for the tests);
//                                 a ! in front says that an error is intended
//     @stage json                 camera and layers of the robot view
//   @code [1 command] ... @end    one program, in Python and C++; the command runs it
//   @work name                    the whole way from an empty folder (see workflows.js)
//   @play name                    a picture to play with (see ui/plays.js)
//   @ask question, - wrong / + right lines, @why text   one question at the end
//   @deep title ... @end          the exact part, folded away
//   @next id id                   what to read next
//   @doc path | name              the official page (or a full address)
export function parseConcepts(src) {
  const out = {};
  let P = null;
  let box = null;
  let fence = null;
  let text = [];
  const flush = () => {
    const t = text.join('\n').replace(/^\n+|\s+$/g, '');
    if (t.trim() && P) P.blocks.push({ md: t });
    text = [];
  };
  for (const line of src.replace(/\r/g, '').split('\n')) {
    let m;
    if (box?.pic !== undefined) {
      if (line === '@end') {
        P.blocks.push({ pic: box.lines.join('\n'), label: box.pic });
        box = null;
      } else box.lines.push(line);
      continue;
    }
    const mark = /^(```+)(\S*)\s*(.*)$/.exec(line);
    if (box?.ask) {
      if ((m = /^([-+]) (.*)$/.exec(line))) {
        if (m[1] === '+') box.ask.ok = box.ask.a.length;
        box.ask.a.push(m[2]);
      } else if ((m = /^@why (.*)$/.exec(line))) {
        box.ask.why = m[1];
        P.blocks.push(box);
        box = null;
      } else if (line.trim()) throw new Error(`Unknown line in a question: ${line}`);
      continue;
    }
    if (box?.code) {
      if (fence) {
        if (line === '```') fence = null;
        else fence.text += `${line}\n`;
      } else if (mark) box.code.push((fence = { lang: mark[2], file: mark[3], text: '' }));
      else if ((m = /^@see (.*)$/.exec(line))) box.see = m[1];
      else if (line === '@end') {
        P.blocks.push(box);
        box = null;
      } else if (line.trim()) throw new Error(`Text inside @code: ${line}`);
      continue;
    }
    if (box?.lab) {
      const T = box.tries.at(-1);
      if (line === '@end') {
        for (const t of box.tries) t.md = t.lines.join('\n').trim();
        P.blocks.push(box);
        box = null;
      } else if ((m = /^@try (\d) (.*)$/.exec(line)))
        box.tries.push({ t: Number(m[1]), c: m[2], lines: [], see: [] });
      else if ((m = /^@see (.*)$/.exec(line))) T.see.push(m[1]);
      else if ((m = /^@bg (.*)$/.exec(line))) box.bg.push(m[1]);
      else if ((m = /^@stage (.*)$/.exec(line))) box.stage = JSON.parse(m[1]);
      else if (line.startsWith('@')) throw new Error(`Unknown line in a demo: ${line}`);
      else if (T) T.lines.push(line);
      else if (line.trim()) box.intro = `${box.intro || ''} ${line}`.trim();
      continue;
    }
    if (mark) fence = fence ? null : true;
    if (!fence && !box?.deep && (m = /^# ([a-z][\w-]*)$/.exec(line))) {
      flush();
      P = out[m[1]] = { id: m[1], blocks: [], next: [], docs: [] };
      continue;
    }
    if (!P) continue;
    if (!fence && (m = /^@(\w+)\s*(.*)$/.exec(line))) {
      const [, k, v] = m;
      if (k === 'end') {
        if (!box?.deep) throw new Error(`@end without a start in ${P.id}`);
        P.blocks.push({ deep: box.deep, md: text.join('\n').replace(/^\n+|\s+$/g, '') });
        text = [];
        box = null;
        continue;
      }
      if (box?.deep) throw new Error(`@${k} inside @deep in ${P.id}`);
      flush();
      if (k === 'pic') box = { pic: v, lines: [] };
      else if (k === 'lab') box = { lab: v.split(/\s+/).filter(Boolean), bg: [], tries: [] };
      else if (k === 'code') {
        const c = /^(\d) (.*)$/.exec(v);
        box = { code: [], run: c ? { t: Number(c[1]), c: c[2] } : null };
      } else if (k === 'deep') box = { deep: v };
      else if (k === 'play') P.blocks.push({ play: v });
      else if (k === 'work') P.blocks.push({ work: v });
      else if (k === 'ask') box = { ask: { q: v, a: [], ok: -1 } };
      else if (k === 'next') P.next = v.split(/\s+/);
      else if (k === 'doc') {
        const [u, t] = v.split(' | ');
        P.docs.push([u.startsWith('http') ? u : `${DOCS}${u}.html`, t]);
      } else throw new Error(`Unknown line @${k} in ${P.id}`);
      continue;
    }
    text.push(line);
  }
  flush();
  return out;
}
// Groups whose pages are written. The others show their sentence and levels.
export const WRITTEN = new Set(['talk', 'work', 'body', 'auto', 'inside', 'own']);
const got = new Map();
export async function concept(id) {
  const g = CONCEPTS.get(id)?.group.id;
  if (!g) return null;
  if (!WRITTEN.has(g))
    return {
      id,
      blocks: [
        {
          md: `The full page about this is still being written.${CONCEPTS.get(id).levels.length ? ' You can already learn it by doing: the levels below explain it step by step.' : ''}`,
        },
      ],
      next: ['ros2', 'nodes', 'topics'],
      docs: [['https://docs.ros.org/en/lyrical/', 'ROS 2 documentation']],
    };
  if (!got.has(g))
    got.set(
      g,
      fetch(asset(`js/content/concepts/${g}.md`))
        .then((r) => {
          if (!r.ok) throw new Error(`concept file ${g}.md: ${r.status}`);
          return r.text();
        })
        .then(parseConcepts),
    );
  try {
    return (await got.get(g))[id] || null;
  } catch (e) {
    got.delete(g);
    throw e;
  }
}
