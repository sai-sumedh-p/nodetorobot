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
