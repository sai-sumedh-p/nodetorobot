// Python programs with the mistakes that people make in their first weeks, one in each. What a learner
// reads then has to be the same as with the real ROS 2. Nobody looked at them before the first
// comparison. The format is that of scenes.mjs. write: files that are there before the command.

const rep = (t, a, b) => {
  const r = t.replace(a, b);
  if (r === t) throw new Error(`nothing changed: ${a}`);
  return r;
};
const run = (name, text, secs = 3) => ({
  c: `python3 ${name}.py`,
  secs,
  write: { [`${name}.py`]: text },
});
/** Every entry: name, what is replaced, by what. */
const wrong = (good, list) =>
  list.map(([name, a, b, secs]) => run(name, typeof a === 'function' ? a(good) : rep(good, a, b), secs));

const TALK = `import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Talk(Node):
    def __init__(self):
        super().__init__('talk')
        self.n = 0
        self.pub = self.create_publisher(String, 'words', 10)
        self.create_timer(0.5, self.tick)

    def tick(self):
        msg = String()
        msg.data = f'word {self.n}'
        self.pub.publish(msg)
        self.n += 1


def main():
    rclpy.init()
    rclpy.spin(Talk())


if __name__ == '__main__':
    main()
`;
const HEAR = `import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Hear(Node):
    def __init__(self):
        super().__init__('hear')
        self.create_subscription(String, 'words', self.on_word, 10)

    def on_word(self, msg):
        self.get_logger().info(msg.data)


rclpy.init()
rclpy.spin(Hear())
`;
const SPEED = `import rclpy
from rclpy.node import Node


class Speed(Node):
    def __init__(self):
        super().__init__('speed')
        self.declare_parameter('max_speed', 1.5)
        limit = self.get_parameter('max_speed').value
        self.get_logger().info(f'The limit is {limit}')


rclpy.init()
rclpy.spin(Speed())
`;
const ADD = `import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


class Add(Node):
    def __init__(self):
        super().__init__('add')
        self.create_service(AddTwoInts, 'add', self.on_request)
        self.client = self.create_client(AddTwoInts, 'add')
        self.client.wait_for_service()
        request = AddTwoInts.Request()
        request.a = 2
        request.b = 3
        future = self.client.call_async(request)
        future.add_done_callback(self.on_answer)

    def on_request(self, request, response):
        response.sum = request.a + request.b
        return response

    def on_answer(self, future):
        self.get_logger().info(f'The answer is {future.result().sum}')


rclpy.init()
rclpy.spin(Add())
`;
const COUNT = `import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionClient, ActionServer
from rclpy.node import Node


class Count(Node):
    def __init__(self):
        super().__init__('count')
        self.server = ActionServer(self, Fibonacci, 'count', self.work)
        self.client = ActionClient(self, Fibonacci, 'count')
        self.client.wait_for_server()
        goal = Fibonacci.Goal(order=4)
        future = self.client.send_goal_async(goal, feedback_callback=self.on_news)
        future.add_done_callback(self.on_goal)

    def work(self, goal):
        numbers = [0, 1]
        for _ in range(goal.request.order):
            numbers.append(numbers[-1] + numbers[-2])
            goal.publish_feedback(Fibonacci.Feedback(sequence=numbers))
        goal.succeed()
        return Fibonacci.Result(sequence=numbers)

    def on_news(self, news):
        self.get_logger().info(f'News: {len(news.feedback.sequence)} numbers')

    def on_goal(self, future):
        self.get_logger().info(f'Accepted: {future.result().accepted}')
        future.result().get_result_async().add_done_callback(self.on_result)

    def on_result(self, future):
        self.get_logger().info(f'Status {future.result().status}: {list(future.result().result.sequence)}')


rclpy.init()
rclpy.spin(Count())
`;
/** Changes the text of a program that is already an entry. */
function rep2(x, a, b) {
  const [f] = Object.keys(x.write);
  return { ...x, write: { [f]: rep(x.write[f], a, b) } };
}
/** Sends one message. line: what is done with it before. */
const send = (name, type, line) => {
  const [pkg, cls] = type.split('/');
  return run(
    name,
    `import rclpy
from ${pkg}.msg import ${cls}

rclpy.init()
node = rclpy.create_node('one')
pub = node.create_publisher(${cls}, 'x', 10)
msg = ${cls}()
${line}
pub.publish(msg)
print('sent')
`,
  );
};

// ---- the second set: how programs end, threads, waiting, values ----
const TICK = `import rclpy
from rclpy.node import Node


class Tick(Node):
    def __init__(self):
        super().__init__('tick')
        self.n = 0
        self.timer = self.create_timer(0.5, self.tick)

    def tick(self):
        self.n += 1
        self.get_logger().info(f'tick {self.n}')


`;
/** The same node with another end of the program, or other lines in the timer. */
const main = (name, lines, tick = null, secs = 3) =>
  run(name, `${tick ? rep(TICK, "self.get_logger().info(f'tick {self.n}')", tick) : TICK}${lines}\n`, secs);
const MAIN = `def main(args=None):
    rclpy.init(args=args)
    node = Tick()
    BODY


if __name__ == '__main__':
    main()`;
const ends = (name, body, tick, secs) => main(name, rep(MAIN, 'BODY', body), tick, secs);
/** Lines in the constructor of a node, which is finished afterwards. */
const inside = (name, lines, more = '', imports = '') =>
  run(
    name,
    `import rclpy
from rclpy.node import Node
${imports}

class One(Node):
    def __init__(self):
        super().__init__('one')
        ${lines.split('\n').join('\n        ')}
${more ? `\n    ${more.split('\n').join('\n    ')}\n` : ''}

rclpy.init()
node = One()
rclpy.spin_once(node, timeout_sec=1.2)
print('done')
`,
  );
const bare = (name, lines) => run(name, `${lines}\n`);

export const SECOND = [
  {
    id: 'how a program ends',
    ask: [
      ends('spin_only', 'rclpy.spin(node)'),
      ends('classic', 'rclpy.spin(node)\n    node.destroy_node()\n    rclpy.shutdown()'),
      ends(
        'except',
        'try:\n        rclpy.spin(node)\n    except KeyboardInterrupt:\n        pass\n    node.destroy_node()\n    rclpy.shutdown()',
      ),
      ends(
        'finally',
        "try:\n        rclpy.spin(node)\n    except KeyboardInterrupt:\n        node.get_logger().info('Stopped by a person')\n    finally:\n        node.destroy_node()\n        rclpy.shutdown()",
      ),
      ends(
        'if_ok',
        "try:\n        rclpy.spin(node)\n    except KeyboardInterrupt:\n        print('bye')\n    finally:\n        if rclpy.ok():\n            rclpy.shutdown()",
      ),
      ends(
        'try_shutdown',
        'try:\n        rclpy.spin(node)\n    except KeyboardInterrupt:\n        pass\n    finally:\n        rclpy.try_shutdown()',
      ),
      ends(
        'external',
        'try:\n        rclpy.spin(node)\n    except (KeyboardInterrupt, rclpy.executors.ExternalShutdownException):\n        pass',
      ),
      ends(
        'shutdown_inside',
        'rclpy.spin(node)',
        "self.get_logger().info('enough')\n        rclpy.shutdown()",
      ),
      ends('exit_inside', 'rclpy.spin(node)', "self.get_logger().info('enough')\n        raise SystemExit"),
      ends('twice', 'rclpy.spin_once(node)\n    rclpy.shutdown()\n    rclpy.shutdown()'),
      ends('never_init', 'rclpy.spin_once(node)\n    rclpy.shutdown()\n    rclpy.spin_once(node)'),
      ends(
        'while_ok',
        "while rclpy.ok():\n        rclpy.spin_once(node)\n        if node.n == 3:\n            break\n    print('three')",
      ),
      ends(
        'timeout',
        'for _ in range(3):\n        rclpy.spin_once(node, timeout_sec=0.1)\n    print(node.n)',
      ),
      main('with', 'with rclpy.init():\n    rclpy.spin(Tick())'),
      main('init_twice', 'rclpy.init()\nrclpy.init()'),
      ends(
        'sleep_inside',
        'rclpy.spin(node)',
        "import time\n        print('asleep')\n        time.sleep(10)",
      ),
      ends(
        'loop_inside',
        'rclpy.spin(node)',
        "while rclpy.ok():\n            print('again')\n            import time\n            time.sleep(1.0)",
      ),
    ],
  },
  {
    id: 'executors and threads',
    ask: [
      ends('multi', 'rclpy.spin(node, executor=rclpy.executors.MultiThreadedExecutor())'),
      ends(
        'multi_fails',
        'rclpy.spin(node, executor=rclpy.executors.MultiThreadedExecutor())',
        'print(self.nothing)',
      ),
      ends(
        'executor',
        'executor = rclpy.executors.SingleThreadedExecutor()\n    executor.add_node(node)\n    executor.spin()',
      ),
      ends(
        'executor_fails',
        'executor = rclpy.executors.SingleThreadedExecutor()\n    executor.add_node(node)\n    executor.spin()',
        'print(self.nothing)',
      ),
      ends(
        'two_nodes',
        "other = rclpy.create_node('other')\n    other.create_timer(1.0, lambda: other.get_logger().info('me too'))\n    executor = rclpy.executors.MultiThreadedExecutor()\n    executor.add_node(node)\n    executor.add_node(other)\n    executor.spin()",
      ),
      ends('once_fails', 'rclpy.spin_once(node)', 'print(self.nothing)'),
      ends(
        'future_fails',
        'future = rclpy.task.Future()\n    rclpy.spin_until_future_complete(node, future)',
        'print(self.nothing)',
      ),
      ends(
        'future_waits',
        'future = rclpy.task.Future()\n    rclpy.spin_until_future_complete(node, future)',
      ),
      ends(
        'future_done',
        'future = rclpy.task.Future()\n    node.future = future\n    rclpy.spin_until_future_complete(node, future)\n    print(future.result())',
        "if self.n == 2:\n            self.future.set_result('two')",
      ),
      ends(
        'future_late',
        'future = rclpy.task.Future()\n    rclpy.spin_until_future_complete(node, future, timeout_sec=0.7)\n    print(future.done(), future.result())',
      ),
      ends(
        'rate',
        'import threading\n    threading.Thread(target=rclpy.spin, args=(node,), daemon=True).start()\n    rate = node.create_rate(4)\n    for i in range(3):\n        print(i)\n        rate.sleep()',
      ),
    ],
  },
  {
    id: 'waiting for services',
    ask: [
      ...wrong(ADD, [
        ['answer_fails', 'future.result().sum', 'future.result().total'],
        ['request_fails', 'request.a + request.b', 'request.a + self.offset'],
        ['wrong_request', 'call_async(request)', "call_async('2 3')"],
        ['no_server', "        self.create_service(AddTwoInts, 'add', self.on_request)\n", ''],
        ['other_server', "self.create_service(AddTwoInts, 'add'", "self.create_service(AddTwoInts, 'plus'"],
        [
          'service_name',
          "self.create_service(AddTwoInts, 'add'",
          "self.create_service(AddTwoInts, 'add two'",
        ],
        ['client_name', "self.create_client(AddTwoInts, 'add')", "self.create_client(AddTwoInts, '2add')"],
        ['client_type', "self.create_client(AddTwoInts, 'add')", "self.create_client('AddTwoInts', 'add')"],
        ['not_callable', "'add', self.on_request)", "'add', 'on_request')"],
        [
          'print_request',
          '        future = self.client',
          '        print(request)\n        future = self.client',
        ],
      ]),
      inside(
        'wait_a_moment',
        "client = self.create_client(Empty, 'nothing')\nwhile not client.wait_for_service(timeout_sec=0.5):\n    self.get_logger().info('not there yet')\n    break",
        '',
        'from std_srvs.srv import Empty\n',
      ),
    ],
  },
  {
    id: 'forgotten and misspelled',
    ask: [
      ...[
        ['no_super_timer', 'self.create_timer(1.0, print)'],
        ['no_super_sub', "self.create_subscription(String, 'x', print, 10)"],
        ['no_super_param', "self.declare_parameter('x', 1)"],
        ['no_super_get', "self.get_parameter('x')"],
        ['no_super_logger', "self.get_logger().info('x')"],
        ['no_super_service', "self.create_service(Empty, 'x', print)"],
        ['no_super_client', "self.create_client(Empty, 'x')"],
      ].map(([name, line]) =>
        rep2(
          inside(name, line, '', 'from std_msgs.msg import String\nfrom std_srvs.srv import Empty\n'),
          "super().__init__('one')",
          'pass',
        ),
      ),
      inside('warn', "self.get_logger().warn('The battery is low')"),
      inside(
        'warning',
        "self.get_logger().warning('The battery is low')\nself.get_logger().error('It is empty')\nself.get_logger().fatal('Good night')\nself.get_logger().debug('nobody sees this')",
      ),
      inside('timer_text', "self.create_timer(0.5, 'tick')"),
      inside('timer_zero', 'self.create_timer(0, print)'),
      inside('timer_text_period', "self.create_timer('fast', print)"),
      inside(
        'sub_text',
        "self.create_subscription(String, 'x', 'on_x', 10)",
        '',
        'from std_msgs.msg import String\n',
      ),
      inside(
        'sub_name',
        "self.create_subscription(String, 'my topic', print, 10)",
        '',
        'from std_msgs.msg import String\n',
      ),
      inside(
        'sub_type',
        "self.create_subscription(AddTwoInts, 'x', print, 10)",
        '',
        'from example_interfaces.srv import AddTwoInts\n',
      ),
      inside(
        'topic_slash',
        "self.create_publisher(String, 'arm/', 10)",
        '',
        'from std_msgs.msg import String\n',
      ),
      inside(
        'topic_double',
        "self.create_publisher(String, 'arm//state', 10)",
        '',
        'from std_msgs.msg import String\n',
      ),
      inside('topic_empty', "self.create_publisher(String, '', 10)", '', 'from std_msgs.msg import String\n'),
      inside(
        'qos_text',
        "self.create_publisher(String, 'x', 'reliable')",
        '',
        'from std_msgs.msg import String\n',
      ),
      bare('node_number', "import rclpy\nrclpy.init()\nrclpy.create_node('2wheels')"),
      bare('node_empty', "import rclpy\nrclpy.init()\nrclpy.create_node('')"),
      bare('node_slash', "import rclpy\nrclpy.init()\nrclpy.create_node('/arm')"),
      bare('forgot_import', 'rclpy.init()'),
      bare('import_rospy', 'import rospy'),
      bare('import_node', 'from rclpy import Node'),
      bare('import_twist', 'from std_msgs.msg import Twist'),
      bare('msg_typo', 'from geometry_msgs.msg import Twist\nt = Twist()\nt.liner.x = 1.0'),
      bare('msg_typo_set', 'from std_msgs.msg import String\nm = String()\nm.dat = "x"'),
    ],
  },
  {
    id: 'parameters and time in programs',
    ask: [
      inside(
        'param_value',
        "self.declare_parameter('speed', 0.5)\nprint(self.get_parameter('speed').get_parameter_value().double_value)\nprint(self.get_parameter('speed').value)\nprint(self.get_parameter('speed').type_)",
      ),
      inside(
        'param_kinds',
        "for name, value in (('a', 1), ('b', 'x'), ('c', True), ('d', [1.0, 2.0]), ('e', ['p', 'q'])):\n    p = self.declare_parameter(name, value)\n    print(p.name, p.type_.name, p.value)",
      ),
      inside('param_none', "self.declare_parameter('speed', None)"),
      inside(
        'param_typed',
        "from rclpy.parameter import Parameter\nself.declare_parameter('speed', Parameter.Type.DOUBLE)\nprint(self.get_parameter('speed').value)",
      ),
      inside('param_mixed', "self.declare_parameter('speeds', [1, 2.5])"),
      inside(
        'param_set',
        "self.declare_parameter('speed', 0.5)\nprint(self.set_parameters([rclpy.Parameter('speed', value=0.7)]))\nprint(self.set_parameters([rclpy.Parameter('speed', value=1)]))",
      ),
      inside('param_unknown', "self.set_parameters([rclpy.Parameter('speed', value=0.7)])"),
      inside(
        'time_print',
        't = self.get_clock().now()\nprint(type(t), type(t.nanoseconds), type(t.to_msg()))\nprint(rclpy.duration.Duration(seconds=1.5))\nprint(rclpy.duration.Duration(seconds=1.5).nanoseconds)\nprint((t - t).nanoseconds)',
      ),
      inside('time_compare', 'import time\nprint(self.get_clock().now() > time.time())'),
      inside('time_minus', 'import time\nprint(self.get_clock().now() - time.time())'),
      bare(
        'print_twist',
        'from geometry_msgs.msg import Twist, PoseStamped\nprint(Twist())\nprint(PoseStamped().header)\nt = Twist()\nt.linear.x = 0.5\nprint(t.linear, t == Twist())',
      ),
      bare(
        'print_types',
        "from sensor_msgs.msg import LaserScan\nfrom std_srvs.srv import SetBool\nprint(LaserScan, SetBool, SetBool.Request)\ns = LaserScan(ranges=[1.0, 2.0])\nprint(s.ranges, len(s.ranges), max(s.ranges))\nprint(s.get_fields_and_field_types()['ranges'])\nprint(SetBool.Request(data=True))",
      ),
    ],
  },
];

export const PROGRAMS = [
  {
    id: 'a publisher with mistakes',
    ask: wrong(TALK, [
      ['good', (t) => t],
      ['no_init', '    rclpy.init()\n', ''],
      ['no_super', "super().__init__('talk')", 'pass'],
      ['no_name', "__init__('talk')", '__init__()'],
      ['name_space', "'talk'", "'my talk'"],
      ['name_hyphen', "'talk'", "'my-talk'"],
      ['topic_space', "'words'", "'my words'"],
      ['topic_number', "'words'", "'1words'"],
      ['no_qos', "'words', 10", "'words'"],
      ['type_text', '(String, ', "('String', "],
      ['swapped', "String, 'words', 10", "'words', String, 10"],
      ['timer_swapped', '0.5, self.tick', 'self.tick, 0.5'],
      ['timer_called', '0.5, self.tick', '0.5, self.tick()'],
      ['publish_text', 'publish(msg)', "publish('hello')"],
      ['publish_field', 'publish(msg)', 'publish(msg.data)'],
      ['publish_class', 'publish(msg)', 'publish(String)'],
      ['wrong_kind', "f'word {self.n}'", 'self.n'],
      ['wrong_field', 'msg.data', 'msg.text'],
      ['wrong_word', 'msg = String()', "msg = String(text='x')"],
      ['no_word', 'msg = String()', "msg = String('x')"],
      ['no_self', 'def tick(self)', 'def tick()'],
      ['forgot_self', 'self.pub.publish', 'pub.publish'],
      ['import_module', 'std_msgs.msg ', 'std_msgs.msgs '],
      ['import_small', 'import String', 'import string'],
      ['import_missing', 'from std_msgs.msg import String\n', ''],
      ['import_package', 'from std_msgs.msg', 'from std_msg.msg'],
      ['spin_class', 'spin(Talk())', 'spin(Talk)'],
      ['spin_nothing', 'spin(Talk())', 'spin()'],
      ['no_spin', 'rclpy.spin(Talk())', 'Talk()'],
      ['no_colon', 'def tick(self):', 'def tick(self)'],
      ['indent', '        msg = String()', '      msg = String()'],
      ['bracket', "'words', 10)", "'words', 10"],
    ]),
  },
  {
    id: 'a subscriber with mistakes',
    nodes: ['ros2 topic pub -r 5 /words std_msgs/msg/String "data: hello"'],
    // The real nodes need a moment to find each other. Most of these programs end with the first message.
    ask: wrong(
      HEAR,
      [
        ['no_msg', '(self, msg)', '(self)'],
        ['swapped', 'self.on_word, 10', '10, self.on_word'],
        ['called', 'self.on_word, 10', 'self.on_word(), 10'],
        ['wrong_field', 'msg.data', 'msg.dat'],
        ['logger', 'get_logger()', 'get_logger'],
        ['log_message', 'info(msg.data)', 'info(msg)'],
        ['log_two', 'info(msg.data)', "info('I heard', msg.data)"],
        ['log_level', '.info(', '.warning_('],
        [
          'compare',
          'self.get_logger().info(msg.data)',
          "if msg.data > 5:\n            self.get_logger().info('high')",
        ],
        ['format', 'info(msg.data)', "info(f'{msg.data:.2f}')"],
        ['divide', 'info(msg.data)', "info(f'{5 / (len(msg.data) - 5)}')"],
        ['index', 'info(msg.data)', 'info(msg.data[7])'],
        ['no_qos', 'self.on_word, 10', 'self.on_word'],
        ['method', 'self.on_word, 10', 'self.on_words, 10'],
        ['print_all', 'self.get_logger().info(msg.data)', 'print(msg)'],
      ].map((x) => [...x, 7]),
    ),
  },
  {
    id: 'parameters with mistakes',
    ask: wrong(SPEED, [
      ['undeclared', "        self.declare_parameter('max_speed', 1.5)\n", ''],
      ['other_name', "get_parameter('max_speed')", "get_parameter('maxspeed')"],
      ['no_default', "'max_speed', 1.5", "'max_speed'"],
      ['twice', "('max_speed', 1.5)", "('max_speed', 1.5)\n        self.declare_parameter('max_speed', 2.0)"],
      ['no_value', "f'The limit is {limit}'", "self.get_parameter('max_speed')"],
      ['times', "').value", "') * 2"],
      ['compare', "').value", "') > 1.0"],
      ['name_space', "declare_parameter('max_speed'", "declare_parameter('max speed'"],
      [
        'set_text',
        "        self.get_logger().info(f'The limit is {limit}')",
        "        self.set_parameters([rclpy.Parameter('max_speed', value='fast')])",
      ],
      ['no_quotes', "declare_parameter('max_speed'", 'declare_parameter(max_speed'],
    ]),
  },
  {
    id: 'services with mistakes',
    ask: wrong(ADD, [
      ['good', (t) => t],
      ['no_return', '        return response\n', ''],
      ['no_response', '(self, request, response)', '(self, request)'],
      ['wrong_field', 'response.sum', 'response.total'],
      ['text', 'request.a + request.b', "f'{request.a + request.b}'"],
      ['number', 'return response', 'return response.sum'],
      ['whole_type', 'AddTwoInts.Request()', 'AddTwoInts()'],
      ['response_type', 'AddTwoInts.Request()', 'AddTwoInts.Response()'],
      ['two_numbers', 'call_async(request)', 'call_async(2, 3)'],
      ['request_text', 'request.a = 2', "request.a = '2'"],
      [
        'too_early',
        '        future.add_done_callback(self.on_answer)',
        "        self.get_logger().info(f'{future.result().sum}')",
      ],
      ['swapped', "self.create_service(AddTwoInts, 'add'", "self.create_service('add', AddTwoInts"],
      ['import_name', 'import AddTwoInts\n', 'import AddTwoInt\n'],
      [
        'waits',
        '        future.add_done_callback(self.on_answer)',
        '        rclpy.spin_until_future_complete(self, future)\n        self.on_answer(future)',
      ],
      [
        'call_inside',
        '        future = self.client.call_async(request)\n        future.add_done_callback(self.on_answer)',
        "        print('asking')\n        print(self.client.call(request))",
      ],
    ]),
  },
  {
    id: 'actions with mistakes',
    ask: wrong(COUNT, [
      ['good', (t) => t],
      ['work_fails', 'numbers[-1] + numbers[-2]', 'numbers[-1] + numbers[5]'],
      ['no_succeed', '        goal.succeed()\n', ''],
      ['no_result', '        return Fibonacci.Result(sequence=numbers)\n', ''],
      ['list_result', 'return Fibonacci.Result(sequence=numbers)', 'return numbers'],
      ['wrong_news', 'Fibonacci.Feedback(sequence=numbers)', 'Fibonacci.Result(sequence=numbers)'],
      ['list_news', 'Fibonacci.Feedback(sequence=numbers)', 'numbers'],
      ['no_request', 'goal.request.order', 'goal.order'],
      ['order_text', 'order=4', "order='4'"],
      ['whole_type', 'Fibonacci.Goal(order=4)', 'Fibonacci(order=4)'],
      ['swapped', "self, Fibonacci, 'count', self.work", "self, 'count', Fibonacci, self.work"],
      ['no_work', "'count', self.work)", "'count')"],
      ['goal_true', "'count', self.work)", "'count', self.work, goal_callback=lambda g: True)"],
      ['refused', "'count', self.work)", "'count', self.work, goal_callback=lambda g: 1)"],
      ['work_called', "'count', self.work)", "'count', self.work())"],
    ]),
  },
  {
    id: 'messages with wrong values',
    ask: [
      send('float_whole', 'std_msgs/Float64', 'msg.data = 5'),
      send('float_text', 'std_msgs/Float64', "msg.data = '5'"),
      send('int_float', 'std_msgs/Int32', 'msg.data = 2.5'),
      send('byte_large', 'std_msgs/UInt8', 'msg.data = 300'),
      send('int_negative', 'std_msgs/UInt32', 'msg.data = -1'),
      send('bool_number', 'std_msgs/Bool', 'msg.data = 1'),
      send('text_number', 'std_msgs/String', 'msg.data = 5'),
      send('text_nothing', 'std_msgs/String', 'msg.data = None'),
      send('twist_whole', 'geometry_msgs/Twist', 'msg.linear.x = 1'),
      send('twist_number', 'geometry_msgs/Twist', 'msg.linear = 1.0'),
      send('twist_field', 'geometry_msgs/Twist', 'msg.linear.speed = 1.0'),
      send('pose_tuple', 'geometry_msgs/Pose', 'msg.position = (1.0, 2.0, 0.0)'),
      send('range_text', 'sensor_msgs/Range', "msg.range = 'near'"),
      send('list_number', 'std_msgs/Float64MultiArray', 'msg.data = 5.0'),
      send('list_whole', 'std_msgs/Float64MultiArray', 'msg.data = [1, 2]'),
      send('names_text', 'sensor_msgs/JointState', "msg.name = 'elbow'"),
      send('names_numbers', 'sensor_msgs/JointState', 'msg.name = [1, 2]'),
      send('scan_whole', 'sensor_msgs/LaserScan', 'msg.ranges = [1, 2]'),
      send('stamp_time', 'geometry_msgs/PoseStamped', 'import time\nmsg.header.stamp = time.time()'),
      send('stamp_now', 'geometry_msgs/PoseStamped', 'msg.header.stamp = node.get_clock().now()'),
      send('stamp_method', 'geometry_msgs/PoseStamped', 'msg.header.stamp = node.get_clock().now().to_msg'),
      send('frame_number', 'geometry_msgs/PoseStamped', 'msg.header.frame_id = 5'),
      send('covariance', 'geometry_msgs/PoseWithCovariance', 'msg.covariance = [0.0, 0.1]'),
    ],
  },
];

// ---- the third set: modules beside rclpy that the tutorials of ROS 2 use ----
const PRINTS = (name, text, secs = 6) => run(name, text, secs);
export const THIRD = [
  {
    id: 'the module yaml',
    ask: [
      PRINTS(
        'yaml_load',
        `import yaml

TEXT = """
robot:
  name: kit
  wheels: 2
  speed: 0.5
  sensors: [lidar, camera]
  works: true
  old: no
  nothing: null
  tilde: ~
  empty:
  day: 2026-12-26
  hex: 0x1F
  octal: 010
  big: 1_000
  text: "a: b # c"
  single: 'it''s'
  plain: hello world  # a comment
  version: 1.2.3
  list:
    - {x: 1, y: 2.0}
    - 1e3
    - 1.0e+3
    - .5
    - -7
    - .inf
    - "7"
  items:
  - a
  -   b: 1
      c: 2
  literal: |
    one
      two
    three
  folded: >
    one
    two

    three
base: &base
  p: 1.0
  i: 0.1
left:
  <<: *base
  i: 0.2
"""
data = yaml.safe_load(TEXT)
for k, v in data['robot'].items():
    print(k, repr(v))
print(data['base'], data['left'])
print(yaml.safe_load(''), yaml.safe_load('42'), yaml.safe_load('- 1\\n- 2'), yaml.safe_load('{a: 1, b: [2, {c: 3}]}'))
print(list(yaml.safe_load_all('a: 1\\n---\\nb: 2\\n')))
print(yaml.load('a: 1', Loader=yaml.SafeLoader), yaml.load('a: 1', yaml.FullLoader))
`,
      ),
      PRINTS(
        'yaml_dump',
        `import yaml

data = {'robot': {'name': 'kit', 'wheels': 2, 'speed': 0.5, 'on': True, 'none': None}, 'list': [1, 2.5, 'x', [3, 4], {'a': 1, 'b': [5]}], 'empty': {}, 'nothing': [], 'words': ['yes', 'no', 'true', '1', '1.5', '', ' a', 'a: b', '# c', 'it\\'s', 'null', '-', '- x', 'a b', '@x', 'ü', 'two\\nlines', '2026-12-26', '0x1F', '~', '{a}', '[b]', '*c', 'd,e', 'f:'], 'numbers': [1e10, 1e-7, 100000.0, 1.0, -0.0, float('inf'), float('nan'), 123456789012], 'tuple': 'end'}
print(yaml.dump(data))
print('-----')
print(yaml.safe_dump(data['robot'], sort_keys=False))
print(yaml.dump([1, [2, 3], {'a': 1}]))
print(yaml.dump({'a': [1, 2], 'b': {'c': 1}}, default_flow_style=True))
print(yaml.dump({'a': [1, 2], 'b': {'c': 1}}, default_flow_style=None))
print(yaml.dump('hello'), yaml.dump(5), yaml.dump(None), yaml.dump({'a': 'ü'}, allow_unicode=True))
print(yaml.dump({'long': 'word ' * 30}))
with open('out.yaml', 'w') as f:
    yaml.dump({'max_speed': 0.5, 'names': ['a', 'b']}, f)
print(open('out.yaml').read())
print(yaml.dump({'a': (1, 2)}))
`,
      ),
      ...[
        ['yaml_flow', 'a: [1, 2'],
        ['yaml_tab', 'robot:\\n\\tname: kit\\n'],
        ['yaml_twice', 'a: b: c\\n'],
        ['yaml_indent', 'robot:\\n  name: kit\\n wheels: 2\\n'],
        ['yaml_quote', 'name: "kit\\nwheels: 2\\n'],
        ['yaml_colon', 'robot\\n  name: kit\\n'],
        ['yaml_star', 'a: *b\\n'],
        ['yaml_dash', '- a\\nb: 1\\n'],
        ['yaml_percent', 'a: %b\\n'],
      ].map(([n, text]) =>
        PRINTS(
          n,
          `import yaml\n\ntry:\n    print(yaml.safe_load('${text}'))\nexcept yaml.YAMLError as e:\n    print(type(e).__name__)\n    print(e)\n`,
        ),
      ),
      PRINTS(
        'yaml_more',
        `import yaml


class Speed:
    def __init__(self, v):
        self.v = v


def lines(dumper, text):
    return dumper.represent_scalar('tag:yaml.org,2002:str', text, style='|' if '\\n' in text else None)


yaml.add_representer(str, lines)
print(yaml.dump({'script': 'one\\n  two\\n\\nthree\\n', 'name': 'kit', 'end': 'a\\nb', 'more': 'a\\n\\n'}))
yaml.add_representer(Speed, lambda d, x: d.represent_scalar('!speed', f'{x.v} m/s'))
yaml.add_constructor('!speed', lambda loader, node: Speed(float(loader.construct_scalar(node).split()[0])), Loader=yaml.SafeLoader)
text = yaml.dump({'top': Speed(1.5)})
print(text)
print(yaml.safe_load(text)['top'].v)
same = [1, 2]
print(yaml.dump({'a': same, 'b': same, 'c': {'d': same}}))
print(yaml.dump([Speed]) if False else yaml.dump({1: 'a', 2.5: 'b', None: 'c', True: 'd'}))
print(yaml.dump_all([{'a': 1}, [2]]), yaml.safe_dump_all([1, 2]))
try:
    yaml.safe_load('a: !speeds 3')
except yaml.YAMLError as e:
    print(type(e).__name__, e)
for text in ('a: 1\\n---\\nb: 2', '[1, 2', '? [a, b]\\n: 1', '{[1]: 2}', '2026-12-26 10:20:30', '2026-12-26T10:20:30.5+05:30', '1:30', '0o17', '0b101', '-0x1F', '1_0.5', '!!str 5', '!!int "7"', '"\\\\u00fc\\\\n"', "'a\\n\\n  b'", 'a:b', 'http://x.y/z', '- - a', 'key: [a, b]: c'):
    try:
        print(repr(yaml.safe_load(text)))
    except yaml.YAMLError as e:
        print(type(e).__name__, e)
`,
      ),
      PRINTS('yaml_loader', `import yaml\n\nprint(yaml.load('a: 1'))\n`),
      PRINTS('yaml_object', `import yaml\n\n\nclass A:\n    pass\n\n\nprint(yaml.safe_dump({'a': A()}))\n`),
    ],
  },
  {
    // Hundreds of cases by chance, the same ones here and there, because both have the same random numbers.
    id: 'yaml by chance',
    ask: [
      ...[1, 2, 3].map((seed) =>
        PRINTS(
          `yaml_many_${seed}`,
          `import random

import yaml

R = random.Random(${seed})
WORDS = ['a', 'speed', 'max vel', 'yes', '12', '1.5', '', ' x', 'x ', 'a: b', 'a #b', '#c', 'it\\'s', '"q"', '- d', '-e', '?f', ':g', 'h:', '1e5', '0x1f', '~', 'null', 'a\\nb', 'a\\n\\nb\\n', '\\ttab', 'end\\n', 'two  spaces',
         '[x', 'x]', '{y}', 'a,b', '&a', '*a', '!t', '|', '>', '%p', '@m', '\`t', 'ü', '2026-01-02', '...', '---', 'long ' * 20, 'x' * 90, 'on', '=', '<<', '1_000', '010', '1:30', '.', '.5', '+1', 'a\\\\b', "''", 'word ' * 17 + 'end']


def make(deep):
    k = R.random()
    if deep <= 0 or k < 0.45:
        return R.choice([R.choice(WORDS), R.choice(WORDS), R.randint(-99, 9999), R.choice([True, False, None]), round(R.uniform(-5, 5), R.randint(0, 5)), R.choice([1e-9, 2e20, 3.0, 1e16])])
    if k < 0.72:
        return [make(deep - 1) for _ in range(R.randint(0, 4))]
    return {R.choice(WORDS): make(deep - 1) for _ in range(R.randint(0, 4))}


for i in range(230):
    v = make(4)
    how = R.choice([{}, {}, {'sort_keys': False}, {'default_flow_style': None}, {'default_flow_style': True}, {'indent': 4}, {'allow_unicode': True}, {'width': 40}, {'explicit_start': True}, {'default_style': '"'}, {'default_style': "'"}, {'default_style': '|'}, {'default_style': '>'}, {'default_style': '>', 'width': 40}])
    try:
        text = yaml.dump(v, **how)
        print(i, how)
        print(text, end='')
        back = yaml.safe_load(text)
        if back != v:
            print('NOT THE SAME', repr(back))
    except Exception as e:
        print(i, type(e).__name__, e)
`,
          12,
        ),
      ),
      ...[1, 2, 3].map((seed) =>
        PRINTS(
          `yaml_broken_${seed}`,
          `import random

import yaml

R = random.Random(${seed})
TEXTS = ["""robot:
  name: "kit # 1"
  wheels: 2
  list: [1, two, {a: b, c: [d]}]
  more:
    - x: 1
      y: 'it''s'
    - plain text here
      goes on
  # a comment
  last: ~
other: {p: 1.0, i: .inf}
""", """/**:
  ros__parameters:
    speed: 0.5
    text: |
      first
        second

      third
    fold: >-
      one
      two
    base: &b [1, 2]
    copy: *b
    ? odd
    : key
    empty:
""", """- a
- - b
  - c: d
    e: "f\\\\n\\\\x41"
- {}
- []
- - - deep
"""]
for i in range(300):
    t = list(R.choice(TEXTS))
    for _ in range(R.randint(1, 3)):
        k = R.randrange(len(t))
        what = R.random()
        if what < 0.4:
            del t[k]
        elif what < 0.8:
            t.insert(k, R.choice(list(' \\n:-[]{},#"\\'&*|>?!%@\\t') + ['  ', '- ', ': ', 'x']))
        else:
            t[k] = R.choice(list(' \\n:-[]{},"\\'x'))
    text = ''.join(t)
    try:
        print(i, yaml.safe_load(text))
    except yaml.YAMLError as e:
        print(i, type(e).__name__, str(e))
`,
          12,
        ),
      ),
    ],
  },
  {
    id: 'messages as text',
    ask: [
      PRINTS(
        'utilities',
        `from geometry_msgs.msg import Twist
from rosidl_runtime_py import message_to_csv, message_to_ordereddict, message_to_yaml, set_message_fields
from rosidl_runtime_py.utilities import get_action, get_interface, get_message, get_service
from sensor_msgs.msg import LaserScan
from std_msgs.msg import Header, String

String2 = get_message('std_msgs/msg/String')
print(String2, String2 is String)
print(get_service('std_srvs/srv/Trigger'), get_action('example_interfaces/action/Fibonacci'), get_interface('std_msgs/msg/Bool'))
t = Twist()
set_message_fields(t, {'linear': {'x': 0.5}, 'angular': {'z': 1.0}})
print(t)
print(message_to_ordereddict(t))
print(message_to_yaml(t))
print(message_to_csv(t))
s = LaserScan(header=Header(frame_id='laser'), ranges=[1.0, 2.5], angle_min=-1.0)
print(message_to_ordereddict(s))
print(message_to_yaml(s))
print(message_to_yaml(s, no_arr=True))
for bad in ('std_msgs/String', 'std_msgs', 'std_msgs/msg/Nope', 'nope_msgs/msg/String', 'std_msgs/srv/String'):
    try:
        print(get_message(bad))
    except Exception as e:
        print(type(e).__name__, e)
for values in ({'linear': {'q': 1.0}}, {'speed': 1.0}, {'linear': {'x': 'fast'}}, {'linear': {'x': 1}}):
    try:
        set_message_fields(Twist(), values)
        print('fine', values)
    except Exception as e:
        print(type(e).__name__, e)
`,
      ),
      PRINTS(
        'cloud',
        `import numpy as np
from sensor_msgs.msg import PointCloud2, PointField
from sensor_msgs_py import point_cloud2
from std_msgs.msg import Header

points = [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [float('nan'), 0.0, 1.0]]
cloud = point_cloud2.create_cloud_xyz32(Header(frame_id='map'), points)
print(cloud.height, cloud.width, cloud.point_step, cloud.row_step, cloud.is_dense, cloud.is_bigendian, len(cloud.data), type(cloud.data))
print(cloud.fields)
p = point_cloud2.read_points(cloud, field_names=('x', 'y', 'z'))
print(type(p), p.dtype, p.shape)
print(p)
print(p['x'], p[0], p[0]['y'])
q = point_cloud2.read_points(cloud, field_names=('x', 'z'), skip_nans=True)
print(q, q.dtype)
for x, z in q:
    print(x, z)
print(point_cloud2.read_points_numpy(cloud, field_names=('x', 'y'), skip_nans=True))
print(point_cloud2.read_points_list(cloud, field_names=('x', 'y', 'z'), skip_nans=True))
fields = [PointField(name=n, offset=4 * i, datatype=PointField.FLOAT32, count=1) for i, n in enumerate(('x', 'y', 'z', 'intensity'))]
c2 = point_cloud2.create_cloud(Header(), fields, np.array([[1, 2, 3, 0.5], [4, 5, 6, 0.7]], dtype=np.float32))
print(c2.width, c2.point_step, point_cloud2.read_points(c2))
print(point_cloud2.read_points(c2, uvs=[1]))
print(point_cloud2.dtype_from_fields(fields))
try:
    point_cloud2.read_points(cloud, field_names=('x', 'rgb'))
except AssertionError as e:
    print('AssertionError', e)
try:
    point_cloud2.create_cloud_xyz32(Header(), [[1.0, 2.0]])
except Exception as e:
    print(type(e).__name__, e)
`,
      ),
    ],
  },
  {
    id: 'two topics at the same time',
    ask: [
      PRINTS(
        'filters_look',
        `import inspect

import message_filters

print([n for n in dir(message_filters) if n[0].isupper()])
for n in ('SimpleFilter', 'Subscriber', 'Cache', 'TimeSynchronizer', 'ApproximateTimeSynchronizer', 'LatestTimeSynchronizer'):
    c = getattr(message_filters, n, None)
    if c:
        print(n, inspect.signature(c), [m for m in dir(c) if not m.startswith('__')])
`,
      ),
      PRINTS(
        'filters_near',
        `import message_filters
import rclpy
from builtin_interfaces.msg import Time
from rclpy.node import Node
from sensor_msgs.msg import Imu, Temperature


class Both(Node):
    def __init__(self):
        super().__init__('both')
        self.a = self.create_publisher(Temperature, 'temperature', 10)
        self.b = self.create_publisher(Imu, 'imu', 10)
        x = message_filters.Subscriber(self, Temperature, 'temperature')
        y = message_filters.Subscriber(self, Imu, 'imu')
        self.sync = message_filters.ApproximateTimeSynchronizer([x, y], 10, 0.1)
        self.sync.registerCallback(self.together)
        self.exact = message_filters.TimeSynchronizer([x, y], 10)
        self.exact.registerCallback(self.same, 'extra')
        self.n = 0
        self.create_timer(0.2, self.tick)

    def tick(self):
        if self.count_subscribers('imu') < 1:
            return
        n = self.n
        self.n += 1
        if n < 6:
            t = Temperature(temperature=float(n))
            t.header.stamp = Time(sec=n)
            self.a.publish(t)
            i = Imu()
            i.header.stamp = Time(sec=n, nanosec=[0, 50, 90, 150, 0, 99][n] * 1000000)
            i.angular_velocity.z = float(n)
            self.b.publish(i)
        elif n == 9:
            raise SystemExit

    def together(self, t, i):
        self.get_logger().info(f'near: {t.temperature} and {i.angular_velocity.z}')

    def same(self, t, i, more):
        self.get_logger().info(f'exact: {t.temperature} and {i.angular_velocity.z}, {more}')


rclpy.init()
rclpy.spin(Both())
`,
        9,
      ),
      PRINTS(
        'filters_plain',
        `import message_filters
import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Plain(Node):
    def __init__(self):
        super().__init__('plain')
        self.pub = self.create_publisher(String, 'words', 10)
        x = message_filters.Subscriber(self, String, 'words')
        y = message_filters.Subscriber(self, String, 'words')
        self.sync = message_filters.ApproximateTimeSynchronizer([x, y], 10, 0.1)
        self.sync.registerCallback(lambda a, b: print('both', a.data))
        self.create_timer(0.5, lambda: self.pub.publish(String(data='hi')))


rclpy.init()
rclpy.spin(Plain())
`,
        5,
      ),
      PRINTS(
        'filters_free',
        `import message_filters
import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Free(Node):
    def __init__(self):
        super().__init__('free')
        self.pub = self.create_publisher(String, 'words', 10)
        x = message_filters.Subscriber(self, String, 'words')
        y = message_filters.Subscriber(self, String, 'words')
        self.sync = message_filters.ApproximateTimeSynchronizer([x, y], 10, 0.1, allow_headerless=True)
        self.sync.registerCallback(self.both)
        self.cache = message_filters.Cache(x, 3, allow_headerless=True)
        self.n = 0
        self.create_timer(0.3, self.tick)

    def tick(self):
        if self.n < 4:
            self.pub.publish(String(data=f'word {self.n}'))
        elif self.n == 6:
            print(len(self.cache.cache_msgs), self.cache.getLast().data)
            raise SystemExit
        self.n += 1

    def both(self, a, b):
        print('both', a.data, b.data)


rclpy.init()
rclpy.spin(Free())
`,
        8,
      ),
      PRINTS(
        'filters_order',
        `import message_filters\nimport rclpy\nfrom rclpy.node import Node\nfrom std_msgs.msg import String\n\nrclpy.init()\nnode = Node('n')\nmessage_filters.Subscriber(node, 'words', String)\n`,
      ),
    ],
  },
  {
    id: 'settings in print',
    ask: [
      PRINTS(
        'qos_print',
        `from rclpy.duration import Duration
from rclpy.qos import DurabilityPolicy, HistoryPolicy, QoSPresetProfiles, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from rclpy.time import Time

q = QoSProfile(depth=10, reliability=ReliabilityPolicy.BEST_EFFORT)
print(q)
print(repr(q)[:32])
print(qos_profile_sensor_data)
print(q == QoSProfile(depth=10), q == QoSProfile(depth=10, reliability=ReliabilityPolicy.BEST_EFFORT))
print(ReliabilityPolicy.RELIABLE, repr(DurabilityPolicy.TRANSIENT_LOCAL), HistoryPolicy.KEEP_LAST.name)
print(Duration(seconds=1.5), repr(Duration(seconds=1.5)), Time(seconds=2), repr(Time(seconds=2)))
print(QoSPresetProfiles.SENSOR_DATA.value == qos_profile_sensor_data, QoSPresetProfiles.get_from_short_key('sensor_data') == qos_profile_sensor_data)
`,
      ),
      PRINTS(
        'fields_more',
        `from geometry_msgs.msg import PoseArray, PoseStamped
from rosidl_runtime_py import message_to_csv, message_to_ordereddict, message_to_yaml, set_message_fields
from sensor_msgs.msg import Image, JointState, LaserScan
from std_msgs.msg import ByteMultiArray, String

j = JointState()
set_message_fields(j, {'name': ['a', 'b'], 'position': [1, 2.5], 'header': {'frame_id': 'x', 'stamp': {'sec': 3}}})
print(j)
p = PoseArray()
set_message_fields(p, {'poses': [{'position': {'x': 1.0}}, {'orientation': {'w': 1.0}}]})
print(len(p.poses), p.poses[0].position.x, p.poses[1].orientation.w)
print(message_to_yaml(p))
s = LaserScan(ranges=[float(i) for i in range(20)])
print(message_to_yaml(s, truncate_length=3))
print(message_to_ordereddict(String(data='a long text for a test'), truncate_length=6))
print(message_to_yaml(String(data='a\\nb: c'), flow_style=True))
print(message_to_csv(j))
i = Image(height=1, width=2, data=[1, 2, 3])
print(message_to_yaml(i))
print(message_to_yaml(i, no_str=True, no_arr=True))
print(message_to_ordereddict(ByteMultiArray(data=[b'a', b'\\x01'])))
try:
    set_message_fields(j, [1])
except Exception as e:
    print(type(e).__name__, e)
h = PoseStamped()
later = set_message_fields(h, {'header': 'auto', 'pose': {'position': {'z': 2}}}, expand_header_auto=True)
print(type(later), len(later), h.pose.position.z)
`,
      ),
    ],
  },
  {
    id: 'recordings from Python',
    ask: [
      PRINTS(
        'bag_write',
        `import rclpy
import rosbag2_py
from rclpy.node import Node
from rclpy.serialization import serialize_message
from std_msgs.msg import Int32, String


class Recorder(Node):
    def __init__(self):
        super().__init__('simple_bag_recorder')
        self.writer = rosbag2_py.SequentialWriter()
        self.writer.open(rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
        self.writer.create_topic(rosbag2_py.TopicMetadata(id=0, name='chatter', type='std_msgs/msg/String', serialization_format='cdr'))
        self.writer.create_topic(rosbag2_py.TopicMetadata(id=1, name='/number', type='std_msgs/msg/Int32', serialization_format='cdr'))
        for i in range(5):
            self.writer.write('chatter', serialize_message(String(data=f'hello {i}')), 1000000000 + i * 100000000)
            self.writer.write('/number', serialize_message(Int32(data=i)), 1000000000 + i * 100000000 + 50)
        self.get_logger().info('written')


rclpy.init()
Recorder()
`,
      ),
      { c: 'ls my_bag', secs: 5 },
      { c: 'ros2 bag info my_bag', secs: 12 },
      PRINTS(
        'bag_read',
        `import rosbag2_py
from rclpy.serialization import deserialize_message
from rosidl_runtime_py.utilities import get_message

reader = rosbag2_py.SequentialReader()
reader.open(rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'), rosbag2_py.ConverterOptions(input_serialization_format='cdr', output_serialization_format='cdr'))
topics = reader.get_all_topics_and_types()
print(type(topics), len(topics))
types = {t.name: t.type for t in topics}
print(sorted(types.items()))
t = sorted(topics, key=lambda x: x.name)[0]
print(t.name, t.type, t.serialization_format)
while reader.has_next():
    topic, data, stamp = reader.read_next()
    print(topic, type(data), len(data), stamp, deserialize_message(data, get_message(types[topic])))
m = reader.get_metadata()
print(m.message_count, m.duration, m.starting_time, m.storage_identifier, [(x.topic_metadata.name, x.message_count) for x in m.topics_with_message_count])
reader.seek(1300000000)
reader.set_filter(rosbag2_py.StorageFilter(topics=['chatter']))
while reader.has_next():
    print(reader.read_next()[2])
info = rosbag2_py.Info().read_metadata('my_bag', 'mcap')
print(info.message_count, info.duration)
`,
      ),
      PRINTS(
        'bag_wrong',
        `import rosbag2_py
from rclpy.serialization import serialize_message
from std_msgs.msg import String

for what in ('exists', 'closed', 'topic', 'nothing', 'not open', 'end'):
    try:
        if what == 'exists':
            w = rosbag2_py.SequentialWriter()
            w.open(rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
        if what == 'closed':
            rosbag2_py.SequentialWriter().write('a', serialize_message(String()), 0)
        if what == 'topic':
            w = rosbag2_py.SequentialWriter()
            w.open(rosbag2_py.StorageOptions(uri='other', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
            w.write('chatter', serialize_message(String()), 0)
        if what == 'nothing':
            r = rosbag2_py.SequentialReader()
            r.open(rosbag2_py.StorageOptions(uri='nowhere', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
        if what == 'not open':
            print(rosbag2_py.SequentialReader().has_next())
        if what == 'end':
            r = rosbag2_py.SequentialReader()
            r.open(rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
            while r.has_next():
                r.read_next()
            r.read_next()
        print(what, 'fine')
    except Exception as e:
        print(what, type(e).__name__, e)
print(rosbag2_py.get_registered_writers())
try:
    rosbag2_py.TopicMetadata(name='a', type='std_msgs/msg/String', serialization_format='cdr')
except TypeError as e:
    print(str(e)[:900])
`,
      ),
      PRINTS(
        'bag_play',
        `import rclpy
import rosbag2_py
from rclpy.node import Node
from std_msgs.msg import String


class Player(Node):
    def __init__(self):
        super().__init__('simple_bag_reader')
        self.reader = rosbag2_py.SequentialReader()
        self.reader.open(rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
        self.publisher = self.create_publisher(String, 'chatter', 10)
        self.create_subscription(String, 'chatter', lambda m: self.get_logger().info(f'heard {m.data}'), 10)
        self.create_timer(0.2, self.tick)

    def tick(self):
        while self.reader.has_next():
            msg = self.reader.read_next()
            if msg[0] != 'chatter':
                continue
            self.publisher.publish(msg[1])
            self.get_logger().info('Publish serialized data to ' + msg[0])
            break
        else:
            raise SystemExit


rclpy.init()
rclpy.spin(Player())
`,
        9,
      ),
    ],
  },
];
