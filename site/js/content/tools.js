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
};
