// What there is to practise for a lab exam. This list is small, because every
// page loads it. The tasks themselves are in exam.md and exam.js.

// id: [title, what it is about, minutes, 1 easy to 3 hard, levels to do before]
export const TASKS = {
  commands: [
    'Commands only',
    'A second turtle, a blue background and a recording, without writing a program.',
    15,
    1,
    ['a2', 'a3', 'a4', 'b1', 'b2', 'b4'],
  ],
  talker: [
    'Talker and listener',
    'A publisher and a subscriber in a package of your own. The most common question of all.',
    25,
    1,
    ['c1', 'c2', 'c3'],
  ],
  circle: [
    'Drive the turtle in a circle',
    'A node that sends movement commands and has a parameter.',
    20,
    1,
    ['a4', 'b2', 'c2'],
  ],
  adder: ['Service and client', 'One program adds two numbers, the other one asks it.', 30, 2, ['b1', 'c5']],
  launch: [
    'One command starts everything',
    'A launch file with namespaces and remappings: one turtle copies the other.',
    20,
    2,
    ['a5', 'c6'],
  ],
  square: ['Drive a square', 'Four sides, four corners, and stop in the right place.', 35, 2, ['c2', 'c4']],
  base: ['A robot base as a URDF', 'A box with two wheels: links, joints and axes.', 25, 2, ['d4']],
  interface: [
    'A service type of your own',
    'Define a type, build it, and write the node that answers.',
    35,
    3,
    ['c5'],
  ],
  fibonacci: [
    'An action server',
    'A long job with a goal, news on the way, and a result.',
    35,
    3,
    ['b3', 'c5', 'e3'],
  ],
};
export const TASK_IDS = Object.keys(TASKS);

// ---- the code by heart ----
// The solutions with gaps. A gap is written as before|gap|after. Round one
// has the words that carry the meaning, round two adds the rest.
export const CODES = {
  talker: {
    t: 'Publisher',
    task: 'talker',
    one: [
      'class Talker(|Node|):',
      'self.|create_publisher|(String',
      'self.|create_timer|(0.5',
      'self.pub.|publish|(msg)',
      'rclpy.|init|()',
      'rclpy.|spin|(Talker())',
    ],
    two: [
      'from std_msgs.msg import |String|',
      "|super()|.__init__('talker')",
      "(String, |'chatter'|, 10)",
      "'chatter', |10|)",
      'create_timer(|0.5|, ',
      '0.5, |self.tick|)',
      'msg = |String()|',
      'msg.|data| = f',
    ],
  },
  listener: {
    t: 'Subscriber',
    task: 'talker',
    one: [
      'class Listener(|Node|):',
      'self.|create_subscription|(String',
      "'chatter', |self.on_text|, 10)",
      'def on_text(self, |msg|):',
      'rclpy.|spin|(Listener())',
    ],
    two: [
      'from rclpy.|node| import Node',
      "super().__init__(|'listener'|)",
      'create_subscription(|String|, ',
      "(String, |'chatter'|, self",
      'self.|get_logger()|.info',
      'I heard: {|msg.data|}',
      'rclpy.|init|()',
    ],
  },
  circle: {
    t: 'Movement commands and a parameter',
    task: 'circle',
    one: [
      "self.|declare_parameter|('speed', 1.0)",
      "self.|get_parameter|('speed')",
      'msg = |Twist()|',
      'msg.|linear.x| = speed',
      'msg.|angular.z| = speed',
    ],
    two: [
      'from geometry_msgs.msg import |Twist|',
      "(Twist, |'/turtle1/cmd_vel'|, 10)",
      'create_timer(|0.1|, ',
      "get_parameter('speed').|value|",
      'self.pub.|publish|(msg)',
      'rclpy.|spin|(Circle())',
    ],
  },
  add_server: {
    t: 'Service',
    task: 'adder',
    one: [
      'self.|create_service|(AddTwoInts',
      "'add_two_ints', |self.on_add|)",
      'def on_add(self, |request, response|):',
      'response.|sum| = request.a',
      '|return response|',
    ],
    two: [
      'from example_interfaces.|srv| import',
      "(AddTwoInts, |'add_two_ints'|, self",
      'sum = |request.a| + request.b',
      "super().__init__(|'add_server'|)",
      'rclpy.|spin|(AddServer())',
    ],
  },
  add_client: {
    t: 'Client of a service',
    task: 'adder',
    one: [
      'node.|create_client|(AddTwoInts',
      'client.|wait_for_service|(timeout',
      'client.|call_async|(request)',
      'rclpy.|spin_until_future_complete|(node, future)',
      'future.|result()|',
    ],
    two: [
      "rclpy.|create_node|('add_client')",
      'request = AddTwoInts.|Request()|',
      'request.a = |int|(sys',
      'int(sys.|argv|[1])',
      'complete(node, |future|)',
      '= {|answer.sum|}',
    ],
  },
  twins: {
    t: 'Launch file',
    task: 'launch',
    file: 'twins.launch.py',
    one: [
      'def |generate_launch_description|():',
      'return |LaunchDescription|([',
      "|executable|='turtlesim_node', namespace='left'",
      '|remappings|=[',
    ],
    two: [
      'from launch_ros.actions import |Node|',
      "|package|='turtlesim', executable='mimic'",
      "|namespace|='left'",
      "'/input/pose', |'/left/turtle1/pose'|)",
    ],
  },
  fibonacci_server: {
    t: 'Action server',
    task: 'fibonacci',
    one: [
      'self.server = |ActionServer|(self',
      'goal.|request|.order',
      'goal.|publish_feedback|(',
      'goal.|succeed()|',
      'return Fibonacci.|Result|(',
    ],
    two: [
      'from example_interfaces.|action| import',
      'from rclpy.|action| import ActionServer',
      "'fibonacci', |self.work|)",
      'publish_feedback(Fibonacci.|Feedback|(',
      '|sequence|=numbers))',
    ],
  },
};
// How many questions the test before and after has.
export const TEST_SIZE = 15;
