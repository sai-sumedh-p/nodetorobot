const topic = '/turtle1/cmd_vel',
  type = 'geometry_msgs/msg/Twist',
  node = '/driver';
const drive = { kind: 'publish', node, topic, type, hz: 10 };
const speed = { kind: 'range', topic, field: 'linear.x', min: 0.95, max: 1.05 };
export const examples = [
  {
    title: 'Drive and watch a turtle',
    task: 'Make a workspace and a package called motion in Python or C++. Write a publisher called driver and a subscriber called reader. Register both executables, build and source the workspace. Start turtlesim, publish Twist at 10 Hz and print the speed from /turtle1/pose. Try 0.5 and then 1.0 for linear.x, with angular.z at 0.5. Rebuild and compare the motion.',
    files: [
      { path: 'publisher.py', text: '# Publish Twist from driver.\n' },
      { path: 'subscriber.py', text: '# Read Pose from /turtle1/pose and print the speed.\n' },
    ],
    checks: [
      { kind: 'build', pkg: 'motion' },
      drive,
      { kind: 'subscribe', node: '/reader', topic: '/turtle1/pose' },
      speed,
      { ...speed, field: 'angular.z', min: 0.49, max: 0.51 },
      { kind: 'move', target: 'turtle', amount: 1 },
      { kind: 'turn', target: 'turtle', amount: 20 },
    ],
  },
  {
    title: 'Set speed with a custom service',
    task: 'Create the motion_interfaces package using the supplied SetSpeed.srv file. Build and source it. Write a driver node that offers /set_speed and publishes Twist at 10 Hz. Start turtlesim. Call the service with speed 1 and turn 0.5. Return the applied speed and make the turtle move.',
    files: [{ path: 'SetSpeed.srv', text: 'float64 speed\nfloat64 turn\n---\nfloat64 applied\n' }],
    checks: [
      { kind: 'build', pkg: 'motion_interfaces' },
      {
        kind: 'service',
        service: '/set_speed',
        type: 'motion_interfaces/srv/SetSpeed',
        field: 'applied',
        expected: '1',
      },
      drive,
      speed,
      { kind: 'move', target: 'turtle', amount: 1 },
    ],
  },
  {
    title: 'Find a talker',
    task: 'Run the C++ demo talker. Use ros2 node list to check its name. Keep it running.',
    files: [],
    checks: [{ kind: 'node', node: '/talker' }],
  },
  {
    title: 'Change a live parameter',
    task: 'Write a node called driver. Start with speed 0.5. Publish that speed in linear.x on /turtle1/cmd_vel. Change speed to 1.0 with ros2 param set while the node runs.',
    files: [],
    checks: [
      { kind: 'parameter', node, parameter: 'speed', value: '1', topic, field: 'linear.x', expected: '1' },
    ],
  },
  {
    title: 'Explain a delivery problem',
    task: 'A publisher uses best effort. A subscriber asks for reliable delivery. They use the same name and message type.',
    files: [],
    checks: [
      {
        kind: 'answer',
        prompt: 'Why is the subscriber silent? Give one change that would let it receive messages.',
      },
    ],
  },
];
