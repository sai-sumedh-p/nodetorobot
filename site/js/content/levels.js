// All levels: [title, what you do, minutes, boss?, name in the kit].
// The title says plainly what the level teaches. The lessons load on demand.
import { ALL_IDS, TRACKS, trackNo, trackOf } from './tracks.js';

export const LEVELS = {
  l1: ['Look around in a terminal', 'Find out where you are and move: pwd, ls, cd.', 8, 0, 'Lights on'],
  l2: ['Make, copy and delete files', 'mkdir, cp, mv and rm, without accidents.', 9, 0, 'Tidy up'],
  l3: [
    'Read and search files',
    'Find one line in a thousand with less, grep, find and pipes.',
    11,
    0,
    'The needle',
  ],
  l4: [
    'Edit files, permissions, sudo and apt',
    'Change a file, make it a program, install another one.',
    12,
    0,
    'Keys to the house',
  ],
  l5: [
    'Start, watch and stop programs',
    'Ctrl+C, background jobs, ps, kill and top.',
    10,
    0,
    'Who is eating my battery?',
  ],
  l6: ['Variables and shell scripts', 'PATH, .bashrc and your first script.', 14, 0, 'Do it for me'],
  l7: ['Git: save your work and share it', 'Commits, branches, and how to undo.', 14, 0, 'The time machine'],
  l8: [
    'Boss: repair a robot over ssh',
    'Log in from far away and bring its program back.',
    15,
    1,
    'The robot in the basement',
  ],

  p1: ['Numbers, text and variables', 'Let Python do a robot’s sums and print them.', 9, 0, 'First coat'],
  p2: ['Decisions and loops', 'if, while and for: decide, and do it again.', 11, 0, 'Again, again'],
  p3: ['Functions', 'Give a piece of code a name and use it anywhere.', 11, 0, 'Name it once'],
  p4: ['Lists and dictionaries', 'Work through a laser scan of 360 distances.', 13, 0, 'A row of numbers'],
  p5: ['Classes', 'Build the shape that every ROS 2 node has.', 14, 0, 'Blueprints'],
  p6: [
    'Callbacks, errors and modules',
    'Let others call your code, and survive bad data.',
    13,
    0,
    'Do not call us',
  ],
  p7: ['Boss: repair the distance filter', 'Seven tests fail. Make them pass.', 18, 1, 'The jumpy sensor'],

  a1: ['Start your first nodes', 'Start a robot and drive it with the keyboard.', 6, 0, 'First contact'],
  a2: [
    'Nodes: see what is running',
    'List the programs on a robot and see how they connect.',
    7,
    0,
    'Who is running?',
  ],
  a3: ['Topics: watch messages', 'Read what the programs send each other, live.', 8, 0, 'Read the wire'],
  a4: ['Topics: send a message yourself', 'Drive the robot with commands you type.', 9, 0, 'Drive by hand'],
  a5: ['Namespaces and remapping', 'Run two robots without mixing them up.', 9, 0, 'Same code, new name'],
  a6: [
    'Boss: the robot ignores you',
    'The keyboard sends. The robot does not listen. Why?',
    10,
    1,
    'The deaf robot',
  ],

  b1: ['Services: ask and get an answer', 'Ask a node to do something, once.', 8, 0, 'Ask once'],
  b2: [
    'Parameters: change settings',
    'Tune a node while it runs, and keep the settings.',
    9,
    0,
    'Turn the knobs',
  ],
  b3: ['Actions: jobs that take time', 'Send a goal, watch its progress, cancel it.', 9, 0, 'Long jobs'],
  b4: [
    'Logs and recordings',
    'Read logs, record topics with rosbag2 and play them back.',
    10,
    0,
    'What just happened?',
  ],
  b5: [
    'Boss: find the fault in a recording',
    'All that is left of the crash is a bag file.',
    12,
    1,
    'Replay the crash',
  ],

  c1: [
    'Workspaces, packages and colcon',
    'Create a package, build it and run it.',
    10,
    0,
    'A place to build',
  ],
  c2: [
    'Write a publisher',
    'Your first node: it sends a message again and again, and ends quietly.',
    14,
    0,
    'Your first publisher',
  ],
  c3: ['Write a subscriber', 'Receive messages and react to them.', 12, 0, 'Listen and react'],
  c4: ['Control with feedback', 'Steer to a goal and correct on the way.', 15, 0, 'Close the loop'],
  c5: [
    'Your own messages and services',
    'Define a new type, offer a service, and ask it from a program.',
    22,
    0,
    'Your own words',
  ],
  c6: [
    'Launch files',
    'Start many nodes with their settings, all with one command.',
    18,
    0,
    'One command to start it all',
  ],
  c7: [
    'Boss: build a patrol robot',
    'A complete package from a short description.',
    25,
    1,
    'The night patrol',
  ],

  x1: [
    'C++ for people who know Python',
    'Types, headers, compile, run, and read an error.',
    14,
    0,
    'Turn the key',
  ],
  x2: [
    'A publisher in rclcpp, with CMake',
    'Write a node, tell CMake about it, build it.',
    15,
    0,
    'First gear',
  ],
  x3: [
    'Subscribers, pointers and copies',
    'Receive big messages without copying them.',
    15,
    0,
    'Lose some weight',
  ],
  x4: [
    'Parameters, services and a class',
    'A complete node, the way packages write them.',
    16,
    0,
    'Fine tuning',
  ],
  x5: [
    'Threads, callback groups and mutexes',
    'Cause a data race, see it, and lock it out.',
    17,
    0,
    'Two pistons',
  ],
  x6: [
    'Real-time loops',
    'Keep a 200 Hz loop on time: no waiting, no allocation.',
    17,
    0,
    'Every lap counts',
  ],
  x7: [
    'Boss: the driver that crashes',
    'It compiles. It runs. Then it is gone.',
    22,
    1,
    'Smoke on the track',
  ],

  d1: ['Fixed frames with tf2', 'Tell ROS where the lidar is mounted.', 10, 0, 'Where is the lidar?'],
  d2: ['Moving frames', 'Publish where the robot is, again and again.', 13, 0, 'Frames that move'],
  d3: [
    'Use transforms in your code',
    'Follow another robot by looking up its position.',
    15,
    0,
    'Look it up',
  ],
  d4: ['Robot models with URDF', 'Describe links and joints and see them move.', 15, 0, 'Describe the robot'],
  d5: [
    'Boss: the walls are in the wrong place',
    'A frame is wrong. Find out which one.',
    12,
    1,
    'The sideways scan',
  ],

  e1: [
    'QoS: why no message arrives',
    'Two nodes, one topic, silence. Find out why.',
    12,
    0,
    'Promises on the wire',
  ],
  e2: [
    'QoS: keep the last message',
    'Let a node that starts late still get the map.',
    10,
    0,
    'Late to the party',
  ],
  e3: [
    'Executors and deadlocks',
    'Freeze a node on purpose, cure it, and write a job that can be cancelled.',
    22,
    0,
    'One callback at a time',
  ],
  e4: ['Lifecycle nodes', 'Configure, activate and pause nodes in order.', 10, 0, 'Start in order'],
  e5: [
    'Components: several nodes, one process',
    'Load nodes into a container and save time.',
    9,
    0,
    'Share a process',
  ],
  e6: ['Boss: the silent lidar', 'Three faults keep one topic quiet.', 15, 1, 'The silent lidar'],

  f1: [
    'Simulation, odometry and lidar',
    'Drive a simulated robot and read its senses.',
    12,
    0,
    'A robot with a body',
  ],
  f2: ['Avoid obstacles', 'Turn a laser scan into a driving decision.', 15, 0, 'Do not hit the wall'],
  f3: ['SLAM: make a map', 'Drive around while slam_toolbox draws the building.', 12, 0, 'Draw the map'],
  f4: ['Nav2: drive to a goal', 'Tell the robot where it is, then where to go.', 14, 0, 'Go there'],
  f5: [
    'Nav2: tune the costmap',
    'The robot refuses a door it fits through. Teach it.',
    13,
    0,
    'Through the door',
  ],
  f6: ['Boss: three deliveries', 'Three shelves, one night, no help.', 20, 1, 'Night shift'],

  g1: [
    'ros2_control: hardware and controllers',
    'Load, start and switch the programs that move joints.',
    10,
    0,
    'Meet the controllers',
  ],
  g2: ['Joint trajectories', 'Move an arm smoothly through several points.', 12, 0, 'Move with a trajectory'],
  g3: ['Boss: pick and place', 'Take the cube to the bin.', 20, 1, 'Pick it up'],

  m1: [
    'Xacro: models without copy and paste',
    'Build a robot model from reusable pieces.',
    14,
    0,
    'Measure once',
  ],
  m2: [
    'Forward and inverse kinematics',
    'From joint angles to a hand position, and back.',
    16,
    0,
    'Where is my hand?',
  ],
  m3: ['MoveIt 2: plan a movement', 'Ask for a pose and get a safe path to it.', 14, 0, 'Mind the way'],
  m4: [
    'MoveIt 2: obstacles and collisions',
    'Put a shelf in the scene and plan around it.',
    14,
    0,
    'Elbows in',
  ],
  m5: [
    'MoveIt 2: straight lines and grasps',
    'Approach, grip, lift and place, from Python.',
    17,
    0,
    'Steady hand',
  ],
  m6: ['Boss: clear the shelf', 'Three objects, one narrow shelf, no collisions.', 25, 1, 'The china shop'],

  h1: ['Test your nodes', 'Catch a bug with pytest before a robot does.', 13, 0, 'Trust, then test'],
  h2: ['Networks and security', 'Keep neighbours off your robot: domains and keys.', 13, 0, 'Lock the doors'],
  h3: [
    'Start on boot',
    'Make the robot start its programs by itself, with systemd.',
    13,
    0,
    'Good morning, Kit',
  ],
  h4: ['Boss: the final robot', 'Several faults, no hints. Make it work.', 30, 1, 'Commissioning day'],
};
export const titleOf = (id) => LEVELS[id]?.[0] ?? id;
export const goalOf = (id) => LEVELS[id]?.[1] ?? '';
export const minutesOf = (id) => LEVELS[id]?.[2] ?? 10;
export const isBoss = (id) => !!LEVELS[id]?.[3];
export const nickOf = (id) => LEVELS[id]?.[4] ?? '';
export const BOSSES = ALL_IDS.filter(isBoss);
// The number people see: track 4, level 2 is "4.2".
export const code = (id) => `${trackNo(trackOf(id))}.${id.slice(1)}`;
export const hoursOf = (r) => r.parts.reduce((n, _, i) => n + minutesOf(`${r.id}${i + 1}`), 0) / 60;
export const TOTAL_HOURS = Math.round(TRACKS.reduce((n, r) => n + hoursOf(r), 0));
