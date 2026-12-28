// The browser tools: [id, name, one line, more].
export const TOOLS = [
  [
    'model',
    'Robot model viewer',
    'Open your robot, move its joints with the mouse, and find mistakes.',
    'URDF, Xacro, STL, DAE',
  ],
  [
    'recording',
    'Recording viewer',
    'Open a recording of your robot and read its messages, plots, scans and logs.',
    'rosbag2, .mcap, .db3',
  ],
  [
    'serial',
    'Serial monitor and plotter',
    'Watch what an Arduino, ESP32 or Pico sends over USB, as text and as curves.',
    'WebSerial',
  ],
  [
    'qos',
    'QoS checker',
    'Choose the settings of a publisher and a subscriber and see if they connect.',
    'QoS',
  ],
  [
    'angles',
    'Angle and frame converter',
    'Turn degrees, roll, pitch, yaw and quaternions into each other, and combine transforms.',
    'tf2',
  ],
  [
    'physics',
    'Physics lab',
    'Real MuJoCo physics. Drive the robots by hand or with a ROS 2 program.',
    'MuJoCo, MJCF, URDF, SO-101',
  ],
  [
    'container',
    'Project starter',
    'Get a ready project for your computer: container, package, launch file and tests.',
    'Docker, dev containers, CI',
  ],
  [
    'blocks',
    'Block editor',
    'Connect blocks, watch the robot do it, and get the program in Python or C++.',
    'nodes and topics without typing',
  ],
  [
    'route',
    'Route planner',
    'A robot finds its own way. Put a box in front of it, and it finds another one.',
    'A*, path planning, obstacles',
  ],
  [
    'grip',
    'Dynamics lab',
    'What a slippery floor, a heavy load or a weak battery do to a robot.',
    'braking distance, slip, odometry',
  ],
];

/** The same tools in the order in which people look for them: what they want to do, and what helps with it. */
export const TOOL_GROUPS = [
  [
    'Try something with a robot',
    'No robot needed. Change something, and see at once what happens.',
    ['blocks', 'route', 'grip', 'physics'],
  ],
  ['Look into your own robot', 'Your files stay on your computer.', ['model', 'recording', 'serial']],
  ['Small helpers', 'For the questions that come up again and again.', ['qos', 'angles', 'container']],
];

/** Tools that use the whole width of the window, like an app. */
export const WIDE = new Set(['model', 'physics']);
/** The heading on the page of a tool, if it should say more than the name. */
export const HEADS = {
  model: 'Robot model viewer: URDF and Xacro',
  recording: 'Recording viewer: rosbag2 and MCAP',
  qos: 'QoS checker for ROS 2',
  angles: 'Angle converter: quaternions, roll, pitch, yaw',
  physics: 'Physics lab with MuJoCo',
  blocks: 'Block editor for ROS 2',
  route: 'Route planner',
  grip: 'Dynamics lab: why robots slip',
};
