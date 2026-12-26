// node tests/rclpy.mjs [name ...]   Parts of rclpy that no lesson uses, but the examples of ROS 2 do:
// events of the middleware, parameters of other nodes, messages as bytes, and small helpers.
import { play } from './play.mjs';

const main = (c, more = '') =>
  `\n\nrclpy.init()\nnode = ${c}()\n${more}try:\n    rclpy.spin(node)\nexcept KeyboardInterrupt:\n    pass\n`;
const HEAD = 'import rclpy\nfrom rclpy.node import Node\nfrom std_msgs.msg import String\n';
/** name: [{ file: program }, [commands, each in a terminal of its own], what the first terminal has to say] */
const CASES = {
  matched: [
    {
      'a.py': `${HEAD}from rclpy.event_handler import PublisherEventCallbacks


class A(Node):
    def __init__(self):
        super().__init__('a')
        self.pub = self.create_publisher(String, 'x', 10, event_callbacks=PublisherEventCallbacks(matched=self.met))

    def met(self, info):
        self.get_logger().info(f'now {info.current_count}, change {info.current_count_change}, ever {info.total_count}')
${main('A')}`,
    },
    ['python3 a.py', 'timeout 1 ros2 topic echo /x std_msgs/msg/String'],
    [/now 1, change 1, ever 1/, /now 0, change -1, ever 1/],
  ],
  'settings that clash': [
    {
      'a.py': `${HEAD}from rclpy.event_handler import SubscriptionEventCallbacks


class A(Node):
    def __init__(self):
        super().__init__('a')
        self.create_subscription(String, 'x', print, 10, event_callbacks=SubscriptionEventCallbacks(incompatible_qos=self.clash))

    def clash(self, info):
        self.get_logger().error(f'clash: {info.last_policy_kind!r}, {info.total_count}')
${main('A')}`,
    },
    [
      'python3 a.py',
      'ros2 topic pub -t 1 --qos-reliability best_effort /x std_msgs/msg/String "{data: hi}" -w 0',
    ],
    [/clash: .*RELIABILITY.*, 1/],
    /offering incompatible QoS/,
  ],
  'a message that is late': [
    {
      'a.py': `${HEAD}from rclpy.duration import Duration
from rclpy.event_handler import SubscriptionEventCallbacks
from rclpy.qos import QoSProfile


class A(Node):
    def __init__(self):
        super().__init__('a')
        q = QoSProfile(depth=10, deadline=Duration(seconds=0.5))
        self.pub = self.create_publisher(String, 'x', q)
        self.create_subscription(String, 'x', print, q, event_callbacks=SubscriptionEventCallbacks(deadline=self.late))
        self.pub.publish(String(data='only once'))

    def late(self, info):
        self.get_logger().warning(f'late {info.total_count}')
${main('A')}`,
    },
    ['python3 a.py'],
    [/late 1/, /late 2/],
  ],
  'parameters of another node': [
    {
      'b.py': `${HEAD}\n\nclass B(Node):\n    def __init__(self):\n        super().__init__('b')\n        self.declare_parameter('speed', 0.5)\n${main('B')}`,
      'a.py': `import rclpy
from rclpy.parameter import Parameter, parameter_value_to_python
from rclpy.parameter_client import AsyncParameterClient
from rclpy.parameter_event_handler import ParameterEventHandler

rclpy.init()
node = rclpy.create_node('a')
handler = ParameterEventHandler(node)
handle = handler.add_parameter_callback('speed', 'b', lambda p: print('changed to', parameter_value_to_python(p.value)))
client = AsyncParameterClient(node, 'b')
print('ready', client.wait_for_services(5.0))
future = client.set_parameters([Parameter('speed', value=0.8)])
rclpy.spin_until_future_complete(node, future)
print('set', future.result().results[0].successful)
future = client.get_parameters(['speed'])
rclpy.spin_until_future_complete(node, future)
print('is', future.result().values[0].double_value)
rclpy.spin(node)
`,
    },
    ['python3 b.py', 'python3 a.py', 'ros2 param set /b speed 0.9'],
    [/ready True/, /set True/, /is 0\.8/, /changed to 0\.8/, /changed to 0\.9/],
  ],
  'before and after a parameter is set': [
    {
      'a.py': `${HEAD}from rclpy.parameter import Parameter


class A(Node):
    def __init__(self):
        super().__init__('a')
        self.declare_parameter('width', 1.0)
        self.declare_parameter('area', 1.0)
        self.add_pre_set_parameters_callback(self.before)
        self.add_post_set_parameters_callback(lambda ps: print('after', [(p.name, p.value) for p in ps]))

    def before(self, ps):
        return ps + [Parameter('area', value=p.value * p.value) for p in ps if p.name == 'width']
${main('A')}`,
    },
    [
      'python3 a.py',
      'ros2 param set /a width 3.0 && ros2 param get /a area > area.txt',
      'sleep 1; cat area.txt',
    ],
    [/after \[\('width', 3\.0\)\]/, /after \[\('area', 9\.0\)\]/],
    null,
    [2, /Double value is: 9\.0/],
  ],
  'messages as bytes': [
    {
      'a.py': `import rclpy
from geometry_msgs.msg import PoseStamped
from rclpy.serialization import deserialize_message, serialize_message
from sensor_msgs.msg import LaserScan
from std_msgs.msg import Int64MultiArray, String

print(serialize_message(String(data='hi')).hex())
p = PoseStamped()
p.header.frame_id = 'map'
p.header.stamp.sec = 7
p.pose.position.x = 1.5
print('pose', deserialize_message(serialize_message(p), PoseStamped) == p)
s = LaserScan(ranges=[1.0, 2.5], angle_max=3.0)
print('scan', deserialize_message(serialize_message(s), LaserScan) == s)
n = Int64MultiArray(data=[1, -2, 3])
print('list', list(deserialize_message(serialize_message(n), Int64MultiArray).data))
rclpy.init()
node = rclpy.create_node('a')
pub = node.create_publisher(String, 'x', 10)
node.create_subscription(String, 'x', lambda b: print('raw', b), 10, raw=True)
pub.publish(String(data='hey'))
print('acked', pub.wait_for_all_acked())
rclpy.spin(node)
`,
    },
    ['python3 a.py'],
    [
      /^0001000003000000686900/m,
      /pose True/,
      /scan True/,
      /list \[1, -2, 3\]/,
      /raw b'\\x00\\x01\\x00\\x00\\x04\\x00\\x00\\x00hey\\x00'/,
      /acked True/,
    ],
  ],
  'an action that decides when to begin': [
    {
      'a.py': `import time

import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer, CancelResponse, GoalResponse
from rclpy.executors import MultiThreadedExecutor


def accepted(goal):
    print('accepted')
    goal.execute()


async def work(goal):
    time.sleep(0.2)
    goal.succeed()
    return Fibonacci.Result(sequence=[0, 1])

rclpy.init()
node = rclpy.create_node('a')
server = ActionServer(node, Fibonacci, 'fib', work, handle_accepted_callback=accepted, goal_callback=lambda g: GoalResponse.ACCEPT, cancel_callback=lambda g: CancelResponse.ACCEPT)
rclpy.spin(node, executor=MultiThreadedExecutor())
`,
    },
    ['python3 a.py', 'ros2 action send_goal /fib example_interfaces/action/Fibonacci "{order: 2}"'],
    [/accepted/],
    null,
    [1, /SUCCEEDED/],
  ],
  'small helpers': [
    {
      'a.py': `import sys

from rclpy.expand_topic_name import expand_topic_name
from rclpy.impl.logging_severity import LoggingSeverity
from rclpy.topic_or_service_is_hidden import topic_or_service_is_hidden
from rclpy.utilities import remove_ros_args
from rclpy.validate_topic_name import validate_topic_name

print(remove_ros_args(sys.argv)[1:], LoggingSeverity.WARN.value)
print(expand_topic_name('~/scan', 'kit', '/lab'), topic_or_service_is_hidden('/a/_b'))
try:
    validate_topic_name('/a//b')
except Exception as e:
    print(type(e).__name__)
`,
    },
    ['python3 a.py one --ros-args -r x:=y -- two'],
    [/\['one', 'two'\] 30/, /\/lab\/kit\/scan True/, /InvalidTopicNameException/],
  ],
  'two sensors at the same time': [
    {
      'a.py': `import message_filters
import rclpy
from builtin_interfaces.msg import Time
from rclpy.node import Node
from sensor_msgs.msg import Imu, Temperature


class A(Node):
    def __init__(self):
        super().__init__('a')
        self.a = self.create_publisher(Temperature, 'temperature', 10)
        self.b = self.create_publisher(Imu, 'imu', 10)
        x = message_filters.Subscriber(self, Temperature, 'temperature')
        y = message_filters.Subscriber(self, Imu, 'imu')
        self.near = message_filters.ApproximateTimeSynchronizer([x, y], 10, 0.1)
        self.near.registerCallback(lambda t, i: self.get_logger().info(f'near {t.temperature}'))
        self.same = message_filters.TimeSynchronizer([x, y], 10)
        self.same.registerCallback(lambda t, i, more: self.get_logger().info(f'exact {t.temperature} {more}'), 'extra')
        self.n = 0
        self.create_timer(0.2, self.tick)

    def tick(self):
        n, self.n = self.n, self.n + 1
        if n > 5:
            raise SystemExit
        t = Temperature(temperature=float(n))
        t.header.stamp = Time(sec=n)
        self.a.publish(t)
        i = Imu()
        i.header.stamp = Time(sec=n, nanosec=[0, 50, 90, 150, 0, 99][n] * 1000000)
        self.b.publish(i)
${main('A')}`,
    },
    ['python3 a.py'],
    [/near 0\.0/, /exact 0\.0 extra/, /near 1\.0/, /near 2\.0/, /near 4\.0/, /exact 4\.0 extra/, /near 5\.0/],
    /near 3\.0|exact [1235]/,
  ],
  'a recording from a program': [
    {
      'w.py': `import rosbag2_py
from rclpy.serialization import serialize_message
from std_msgs.msg import Int32

w = rosbag2_py.SequentialWriter()
try:
    w.write('/n', serialize_message(Int32()), 0)
except RuntimeError as e:
    print(e)
w.open(rosbag2_py.StorageOptions(uri='mine', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
try:
    w.write('/n', serialize_message(Int32()), 0)
except RuntimeError as e:
    print(e)
w.create_topic(rosbag2_py.TopicMetadata(id=0, name='/n', type='std_msgs/msg/Int32', serialization_format='cdr'))
for i in range(4):
    w.write('/n', serialize_message(Int32(data=i)), 1000000000 + i * 1000)
`,
      'r.py': `import rosbag2_py
from rclpy.serialization import deserialize_message
from rosidl_runtime_py.utilities import get_message

r = rosbag2_py.SequentialReader()
r.open(rosbag2_py.StorageOptions(uri='mine', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
kinds = {t.name: get_message(t.type) for t in r.get_all_topics_and_types()}
r.seek(1000001000)
while r.has_next():
    topic, data, at, _ = r.read_next_ext()
    print(topic, at, deserialize_message(data, kinds[topic]).data)
print(r.get_metadata().message_count, rosbag2_py.Info().read_metadata('mine', 'mcap').duration)
try:
    rosbag2_py.SequentialWriter().open(rosbag2_py.StorageOptions(uri='mine', storage_id='mcap'), rosbag2_py.ConverterOptions('', ''))
except RuntimeError as e:
    print(e)
`,
    },
    ['python3 w.py; ros2 bag info mine; python3 r.py; ros2 bag play mine; ls mine'],
    [
      /Bag is not open\. Call open\(\) before writing\./,
      /Failed to write on topic '\/n'\. Call create_topic\(\) before first write\./,
      /Topic: \/n \| Type: std_msgs\/msg\/Int32 \| Count: 4/,
      /\/n 1000001000 1\n\/n 1000002000 2\n\/n 1000003000 3\n4 3000 nanoseconds/,
      /Bag directory already exists \(mine\), can't overwrite existing bag/,
      /metadata\.yaml/,
    ],
    /1000000000 0|Traceback/,
  ],
  'yaml, for one program alone': [
    {
      'a.py': `import yaml

yaml.add_representer(str, lambda d, s: d.represent_scalar('tag:yaml.org,2002:str', s, style='"'))
print(yaml.dump({'a': 'b'}))
`,
      'b.py': `import yaml

with open('p.yaml') as f:
    p = yaml.safe_load(f)
print(p['/**']['ros__parameters'])
print(yaml.dump({'words': ['yes', "it's", 'a: b', ''], 'speed': 1e-7, 'none': None}, sort_keys=False))
try:
    yaml.safe_load('a: [1, 2')
except yaml.YAMLError as e:
    print(e)
`,
      'p.yaml':
        '/**:\n  ros__parameters:\n    speed: 0.5\n    names: [a, b]\n    text: >\n      one\n      two\n',
    },
    ['python3 a.py; python3 b.py'],
    [
      /"a": "b"/,
      /\{'speed': 0\.5, 'names': \['a', 'b'\], 'text': 'one two\\n'\}/,
      /words:\n- 'yes'\n- it's\n- 'a: b'\n- ''\nspeed: 1\.0e-07\nnone: null/,
      /while parsing a flow sequence\n {2}in "<unicode string>", line 1, column 4:\n {4}a: \[1, 2\n {7}\^\nexpected ',' or '\]', but got '<stream end>'/,
    ],
  ],
};

const want = process.argv.slice(2);
let bad = 0;
for (const [name, [files, lines, says, never, other]] of Object.entries(CASES)) {
  if (want.length && !want.some((w) => name.includes(w))) continue;
  const outs = [];
  const seq = [
    ...Object.entries(files).map(([f, text]) => ({ put: `~/${f}`, text })),
    ...lines.flatMap((c, i) => [{ t: i + 1, c }, { wait: 900 }]),
    { wait: 2500 },
  ];
  const step = { t: 'x', goals: ['x'], checks: [{ ok: () => false }], patience: 0.2, seq };
  const def = { title: name, py: true, terms: lines.length, setup() {}, steps: [step] };
  await play('sandbox', def, {
    after: (S) => S.ttys.forEach((t, i) => outs.push([i, t.log.map((e) => e.out).join('\n')])),
  }).catch((e) => outs.push([0, e.stack]));
  const text = outs
    .filter(([i]) => i === (name === 'parameters of another node' ? 1 : 0))
    .map(([, o]) => o)
    .join('\n');
  const lost = says.filter((re) => !re.test(text));
  if (never?.test(text)) lost.push(`it should not say ${never}`);
  if (other && !other[1].test(outs.find(([i]) => i === other[0])?.[1] || '')) lost.push(other[1]);
  if (lost.length) bad++;
  console.log(
    lost.length
      ? `FAIL ${name}: ${lost.join(', ')}\n${outs.map(([i, o]) => `--- ${i + 1}\n${o.slice(-1200)}`).join('\n')}`
      : `ok   ${name}`,
  );
}
console.log(bad ? `\n${bad} wrong` : '\nall fine');
process.exit(bad ? 1 : 0);
