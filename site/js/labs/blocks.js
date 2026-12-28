// The block editor: a robot program made of blocks. Every block is a small ROS 2 node, and every line between
// two blocks is a topic. The blocks run here at once, and they become a real program in Python or C++.
import { FLOORS, FloorRobot, fix } from './floor.js';

/** name, what it does, what goes in, what comes out. */
export const KINDS = {
  laser: ['Lidar', 'Measures distances', null, 'scan'],
  timer: ['Timer', 'Always the same speed', null, 'twist'],
  approach: ['Stop in front', 'Drives up to a wall and stops', 'scan', 'twist'],
  avoid: ['Go around', 'Turns when something is near', 'scan', 'twist'],
  limit: ['Speed limit', 'Never faster than this', 'twist', 'twist'],
  steer: ['Steer', 'Adds a turn', 'twist', 'twist'],
  base: ['Wheels', 'Drives the robot', 'twist', null],
};
export const TYPES = { scan: 'sensor_msgs/msg/LaserScan', twist: 'geometry_msgs/msg/Twist' };
/** The numbers of each block: name, words, smallest, largest, normal value. */
export const PARAMS = {
  laser: [],
  timer: [
    ['speed', 'Speed (m/s)', -0.9, 1.2, 0.45],
    ['yaw', 'Turn (rad/s)', -2, 2, 0.45],
  ],
  approach: [
    ['distance', 'Stop at (m)', 0.45, 2, 0.8],
    ['gain', 'How eager (1/s)', 0.1, 3, 1.2],
  ],
  avoid: [
    ['distance', 'Turn when nearer than (m)', 0.5, 2, 1.15],
    ['speed', 'Speed (m/s)', 0.1, 1, 0.6],
    ['yaw', 'Turn (rad/s)', -2, 2, 1.25],
  ],
  limit: [['speed', 'Never faster than (m/s)', 0.1, 1.2, 0.65]],
  steer: [['yaw', 'Add (rad/s)', -2, 2, 0.35]],
  base: [],
};
const NAMES = {
  laser: 'lidar',
  timer: 'pacemaker',
  approach: 'stop_in_front',
  avoid: 'go_around',
  limit: 'speed_limit',
  steer: 'steering',
  base: 'wheels',
};
export const MOST = 8;

/** A new block. x and y: its place on the board, in percent. */
export const block = (type, id, x, y) => ({
  type,
  id,
  x,
  y,
  name: `${NAMES[type]}_${id}`,
  topic: { laser: '/scan', base: '/cmd_vel' }[type] || `/step_${id}`,
  ...Object.fromEntries(PARAMS[type].map(([k, , , , v]) => [k, v])),
});
/** Places for n blocks, two in a row, like the lines of a text. */
export const place = (i, n) => ({
  x: i % 2 ? 58 : 8,
  y: n <= 4 ? (i < 2 ? 12 : 58) : 3 + 25 * Math.floor(i / 2),
});
export const EXAMPLES = {
  wall: ['Stop at a wall', ['laser', 'approach', 'limit', 'base'], 'runway'],
  around: ['Go around things', ['laser', 'avoid', 'limit', 'base'], 'yard'],
  circle: ['Drive a circle', ['timer', 'steer', 'base'], 'empty'],
};
export function example(id) {
  const types = EXAMPLES[id][1];
  const nodes = types.map((t, i) => block(t, i + 1, place(i, types.length).x, place(i, types.length).y));
  nodes.at(-2).topic = '/cmd_vel';
  return { nodes, edges: nodes.slice(1).map((n) => [n.id - 1, n.id]) };
}

const TOPIC = /^\/[a-zA-Z_]\w*(\/[a-zA-Z_]\w*)*$/;
/** Is this a program that can run? Returns { chain } in the order of the messages, or { error, at }. */
export function check({ nodes, edges }) {
  const no = (error, at = null) => ({ error, at });
  if (!nodes.length) return no('Put a Lidar or a Timer on the board first.');
  const first = nodes.filter((n) => !KINDS[n.type][2]);
  if (!first.length) return no('Something has to begin: add a Lidar or a Timer.');
  if (first.length > 1) return no('Only one block can begin. Remove a Lidar or a Timer.', first[1].id);
  const wheels = nodes.filter((n) => n.type === 'base');
  if (!wheels.length) return no('Nothing moves the robot yet: add the Wheels.');
  if (wheels.length > 1) return no('The robot has its wheels already. Remove one block.', wheels[1].id);
  for (const n of nodes) {
    if (!/^[a-zA-Z_]\w*$/.test(n.name)) return no('A name has only letters, digits and _.', n.id);
    if (nodes.some((m) => m !== n && m.name === n.name)) return no('Two blocks have the same name.', n.id);
    if (!TOPIC.test(n.topic)) return no('A topic begins with /, as in /cmd_vel.', n.id);
    if (['/odom', '/rosout', '/parameter_events', '/tf'].includes(n.topic))
      return no(`${n.topic} is used by ROS 2 itself. Take another name.`, n.id);
  }
  const chain = [];
  let now = first[0];
  while (now) {
    if (chain.includes(now)) return no('The messages go round in a circle. Remove a line.', now.id);
    chain.push(now);
    if (now.type === 'base') break;
    const next = nodes.find((n) => n.id === edges.find((e) => e[0] === now.id)?.[1]);
    if (!next) return no(`${KINDS[now.type][0]} sends messages, and nobody gets them. Draw a line.`, now.id);
    if (KINDS[now.type][3] !== KINDS[next.type][2])
      return no('Distances are not a speed. Put "Stop in front" or "Go around" between them.', next.id);
    if (next.type === 'base' && next.topic !== now.topic)
      return no(`The wheels listen to ${next.topic}, but the messages are on ${now.topic}.`, next.id);
    now = next;
  }
  const lost = nodes.find((n) => !chain.includes(n));
  if (lost) return no(`${KINDS[lost.type][0]} is not connected.`, lost.id);
  const topics = chain.slice(0, -1).map((n) => n.topic);
  const twice = topics.findIndex((t, i) => topics.indexOf(t) !== i);
  if (twice >= 0)
    return no(`Two blocks send on ${topics[twice]}. Each needs its own topic.`, chain[twice].id);
  return { chain };
}

/** Takes over only what makes sense: an address or a file may contain anything. Returns null for nonsense. */
export function clean(f) {
  if (!Array.isArray(f?.nodes) || !Array.isArray(f.edges)) return null;
  const ids = new Set();
  const nodes = f.nodes
    .slice(0, MOST)
    .filter((n) => Object.hasOwn(KINDS, n?.type) && Number.isSafeInteger(n.id) && n.id > 0 && n.id < 1e6)
    .filter((n) => !ids.has(n.id) && ids.add(n.id))
    .map((n) => {
      const within = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
      const b = block(n.type, n.id, within(n.x, 0, 66, 8), within(n.y, 0, 80, 8));
      for (const [k, , lo, hi, v] of PARAMS[n.type]) b[k] = within(n[k], lo, hi, v);
      if (typeof n.name === 'string') b.name = n.name.slice(0, 48);
      if (typeof n.topic === 'string') b.topic = n.topic.slice(0, 80);
      return b;
    });
  const [out, into] = [new Set(), new Set()];
  const edges = f.edges
    .filter((e) => Array.isArray(e) && ids.has(e[0]) && ids.has(e[1]) && e[0] !== e[1])
    .filter(([a, b]) => !out.has(a) && !into.has(b) && out.add(a) && into.add(b))
    .map(([a, b]) => [a, b]);
  return { nodes, edges };
}

// ---- running the blocks here ----

/** How far to both sides "Go around" looks, in radians: 40 degrees. The others look straight ahead. */
const SIDE = 0.7;
const sideOf = (chain) => (chain.some((n) => n.type === 'avoid') ? SIDE : 0);
/** The nearest thing in front. scan: 36 distances, and the first one is straight ahead. */
export function ahead(scan, side = 0) {
  const wide = Math.round((side * scan.length) / (2 * Math.PI));
  let near = Infinity;
  for (let i = -wide; i <= wide; i++) near = Math.min(near, scan.at(i));
  return near;
}
/** What one block makes of a speed v, a turn w, and the distance ahead. The programs below do the same. */
export function act(n, v, w, front) {
  switch (n.type) {
    case 'timer':
      return [n.speed, n.yaw];
    case 'approach':
      return [Math.max(0, Math.min(1.2, (front - n.distance) * n.gain)), 0];
    case 'avoid':
      return front > n.distance ? [n.speed, 0] : [0, n.yaw];
    case 'limit':
      return [Math.max(-n.speed, Math.min(n.speed, v)), w];
    case 'steer':
      return [v, Math.min(3.14, Math.max(-3.14, w + n.yaw))];
    default:
      return [v, w];
  }
}
/** Sends one message through all blocks. Returns what the wheels get, and what was on every line. */
export function pass(chain, scan) {
  const front = ahead(scan, sideOf(chain));
  let [v, w] = [0, 0];
  const lines = chain.slice(0, -1).map((n) => {
    [v, w] = act(n, v, w, front);
    return n.type === 'laser' ? { front } : { v, w };
  });
  return { v, w, lines };
}

/** Drives 16 seconds on three floors. */
export function tryOut(chain) {
  const dock = chain.find((n) => n.type === 'approach');
  return ['runway', 'depot', 'yard'].map((id) => {
    const s = new FloorRobot(FLOORS[id]);
    let nearest = s.front;
    let still = 0;
    for (let i = 0; i < 160; i++) {
      const { v, w } = pass(chain, s.scan);
      s.command(v, w);
      for (let k = 0; k < 5; k++) s.tick();
      nearest = Math.min(nearest, s.front);
      still = Math.abs(v) < 0.025 && Math.abs(w) < 0.025 && !s.hit ? still + 1 : 0;
    }
    const off = dock ? Math.abs(s.front - dock.distance) : 0;
    const says = s.hits
      ? 'It bumped into something'
      : s.distance < 0.1
        ? 'It did not move'
        : !dock
          ? 'No bump'
          : still > 5 && off < 0.06
            ? 'It stopped at the right place'
            : 'It is not there yet';
    return {
      id,
      says,
      good: !s.hits && s.distance >= 0.1 && (!dock || (still > 5 && off < 0.06)),
      travel: fix(s.distance),
      nearest: fix(nearest),
      hits: s.hits,
      trace: s.trace,
    };
  });
}

// ---- the program ----

const num = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(fix(x, 3)));
/** The lines of a block, for Python or C++. */
function lines(n, cpp) {
  const [min, max] = cpp ? ['std::min', 'std::max'] : ['min', 'max'];
  const end = cpp ? ';' : '';
  const k = (name) => num(n[name]);
  const go = `front > ${n.type === 'avoid' ? k('distance') : ''}`;
  const code = {
    timer: () => [`v = ${k('speed')}`, `w = ${k('yaw')}`],
    approach: () => [`v = ${max}(0.0, ${min}(1.2, (front - ${k('distance')}) * ${k('gain')}))`, 'w = 0.0'],
    avoid: () =>
      cpp
        ? [`v = ${go} ? ${k('speed')} : 0.0`, `w = ${go} ? 0.0 : ${k('yaw')}`]
        : [`v = ${k('speed')} if ${go} else 0.0`, `w = 0.0 if ${go} else ${k('yaw')}`],
    limit: () => [`v = ${max}(-${k('speed')}, ${min}(${k('speed')}, v))`],
    steer: () => [`w = ${max}(-3.14, ${min}(3.14, w + ${n.yaw < 0 ? `(${k('yaw')})` : k('yaw')}))`],
  };
  return code[n.type]().map((l) => l + end);
}
const WHY = {
  timer: () => 'Ten times a second, always the same speed.',
  approach: (n) =>
    `The further away the wall is, the faster it drives. At ${num(n.distance)} m the speed is 0. People call this a **P controller**.`,
  avoid: (n) =>
    `It looks ahead, and 40 degrees to both sides. The way is free: go straight on. Something is nearer than ${num(n.distance)} m: stop, and turn until the way is free again.`,
  limit: (n) => `Whatever comes in, no more than ${num(n.speed)} m/s goes out. Backwards, too.`,
  steer: () => 'The speed stays the same, and the turn gets something added.',
};
const FRONT_PY = `def ahead(scan, side=0.0):
    """The nearest thing in front, up to this angle (in radians) to both sides."""
    step = scan.angle_increment
    middle = round(-scan.angle_min / step)
    wide = round(side / step)
    beams = [scan.ranges[(middle + i) % len(scan.ranges)] for i in range(-wide, wide + 1)]
    good = [d for d in beams if d >= scan.range_min]
    return min(good, default=0.0)  # no good value: better stop
`;
const AHEAD =
  'A scan is a list of distances, all the way round. `angle_min` says where the list begins, and `angle_increment` how far it is to the next beam, so this works with every lidar. If no value makes sense, it says 0, and the robot stops.';
const angle = (chain) => (sideOf(chain) ? `, ${SIDE}` : '');
const indent = (list, n) => list.map((l) => ' '.repeat(n) + l).join('\n');

function python(chain, pkg, node) {
  const [begin] = chain;
  const laser = begin.type === 'laser';
  const scan = begin.topic;
  const cmd = chain.at(-1).topic;
  const steps = chain.filter((n) => WHY[n.type]);
  return [
    {
      code: `import rclpy\nfrom rclpy.node import Node\nfrom geometry_msgs.msg import Twist\n${laser ? 'from rclpy.qos import qos_profile_sensor_data\nfrom sensor_msgs.msg import LaserScan\n' : ''}\n`,
      note: `What the program needs: \`rclpy\` is ROS 2 for Python, and \`Twist\` is the message for a speed.${laser ? ' `LaserScan` is what a lidar sends.' : ''}`,
    },
    laser && { code: `${FRONT_PY}\n`, note: AHEAD },
    {
      code: `class Pilot(Node):
    def __init__(self):
        super().__init__('${node}')
        self.pub = self.create_publisher(Twist, '${cmd}', 10)
        ${laser ? `self.create_subscription(LaserScan, '${scan}', self.drive, qos_profile_sensor_data)` : 'self.create_timer(0.1, self.drive)'}

    def drive(self${laser ? ', scan' : ''}):
${laser ? `        front = ahead(scan${angle(chain)})` : '        """Called by the timer."""'}`,
      note: laser
        ? `The node sends on \`${cmd}\` and listens to \`${scan}\`. \`qos_profile_sensor_data\` are the settings for sensors. Without them, nothing arrives from most lidars.`
        : `The node sends on \`${cmd}\`. The timer calls \`drive\` ten times a second.`,
    },
    ...steps.map((n) => ({
      code: `        # ${KINDS[n.type][0]}\n${indent(lines(n, false), 8)}`,
      note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)}`,
    })),
    {
      code: `        msg = Twist()
        msg.linear.x = v
        msg.angular.z = w
        self.pub.publish(msg)

`,
      note: 'Forward is `linear.x`, in metres per second. Turning is `angular.z`, in radians per second. Positive means left.',
    },
    {
      code: `def main():
    rclpy.init()
    try:
        rclpy.spin(Pilot())
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()`,
      note: '`spin` waits for messages and calls the function above for each of them, until you press Ctrl+C.',
    },
  ].filter(Boolean);
}

/** One class for each block, as on the board. They run together in one program. */
function pythonNodes(chain) {
  const laser = chain[0].type === 'laser';
  const steps = chain.filter((n) => WHY[n.type]);
  const cls = (n) => n.name.replace(/(^|_)([a-z0-9])/g, (_, a, c) => c.toUpperCase()).replace(/^\d/, 'N$&');
  return [
    {
      code: `import rclpy\nfrom rclpy.executors import SingleThreadedExecutor\nfrom rclpy.node import Node\nfrom geometry_msgs.msg import Twist\n${laser ? 'from rclpy.qos import qos_profile_sensor_data\nfrom sensor_msgs.msg import LaserScan\n' : ''}\n`,
      note: 'The same as for one node, and an *executor*, which takes care of several nodes at once.',
    },
    laser && { code: `${FRONT_PY}\n`, note: AHEAD },
    ...steps.map((n) => {
      const before = chain[chain.indexOf(n) - 1];
      const from = !before ? 'timer' : before.type === 'laser' ? 'scan' : 'twist';
      return {
        code: `class ${cls(n)}(Node):
    def __init__(self):
        super().__init__('${n.name}')
        self.pub = self.create_publisher(Twist, '${n.topic}', 10)
        ${
          {
            timer: 'self.create_timer(0.1, self.step)',
            scan: `self.create_subscription(LaserScan, '${before?.topic}', self.step, qos_profile_sensor_data)`,
            twist: `self.create_subscription(Twist, '${before?.topic}', self.step, 10)`,
          }[from]
        }

    def step(self${from === 'timer' ? '' : ', msg'}):
        ${{ timer: '"""Called by the timer."""', scan: `front = ahead(msg${angle(chain)})`, twist: 'v, w = msg.linear.x, msg.angular.z' }[from]}
${indent(lines(n, false), 8)}
        out = Twist()
        out.linear.x = v
        out.angular.z = w
        self.pub.publish(out)

`,
        note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)} ${before ? `It listens to \`${before.topic}\` and` : 'It'} sends on \`${n.topic}\`, so you can look at this step alone: \`ros2 topic echo ${n.topic}\`.`,
      };
    }),
    {
      code: `def main():
    rclpy.init()
    executor = SingleThreadedExecutor()
    for node in (${steps.map((n) => `${cls(n)}()`).join(', ')}${steps.length === 1 ? ',' : ''}):
        executor.add_node(node)
    try:
        executor.spin()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()`,
      note: 'All nodes run in one program. On a real robot, they could also be programs of their own, or run on different computers. The topics would stay the same.',
    },
  ].filter(Boolean);
}

function cpp(chain, pkg, node) {
  const [begin] = chain;
  const laser = begin.type === 'laser';
  const cmd = chain.at(-1).topic;
  const steps = chain.filter((n) => WHY[n.type]);
  return [
    {
      code: `#include <algorithm>\n#include <chrono>\n#include <cmath>\n#include <limits>\n#include <memory>\n\n#include "geometry_msgs/msg/twist.hpp"\n#include "rclcpp/rclcpp.hpp"\n${laser ? '#include "sensor_msgs/msg/laser_scan.hpp"\n' : ''}\nusing geometry_msgs::msg::Twist;\n${laser ? 'using sensor_msgs::msg::LaserScan;\n' : ''}`,
      note: 'What the program needs. `using` makes the long names shorter.',
    },
    laser && {
      code: `// The nearest thing in front, up to this angle (in radians) to both sides.
double ahead(const LaserScan & scan, double side = 0.0)
{
  const int n = static_cast<int>(scan.ranges.size());
  const int middle = static_cast<int>(std::lround(-scan.angle_min / scan.angle_increment));
  const int wide = static_cast<int>(std::lround(side / scan.angle_increment));
  double near = std::numeric_limits<double>::infinity();
  bool good = false;
  for (int i = middle - wide; i <= middle + wide; ++i) {
    const double d = scan.ranges[((i % n) + n) % n];
    if (d >= scan.range_min) {
      near = std::min(near, d);
      good = true;
    }
  }
  return good ? near : 0.0;  // no good value: better stop
}
`,
      note: AHEAD,
    },
    {
      code: `class Pilot : public rclcpp::Node
{
public:
  Pilot()
  : Node("${node}")
  {
    pub_ = create_publisher<Twist>("${cmd}", 10);
    ${laser ? `sub_ = create_subscription<LaserScan>(\n      "${begin.topic}", rclcpp::SensorDataQoS(),\n      [this](const LaserScan::ConstSharedPtr scan) { drive(ahead(*scan${angle(chain)})); });` : 'timer_ = create_wall_timer(std::chrono::milliseconds(100), [this]() { drive(); });'}
  }

private:
  void drive(${laser ? 'double front' : ''})
  {
    double v = 0.0;
    double w = 0.0;`,
      note: laser
        ? `The node sends on \`${cmd}\` and listens to \`${begin.topic}\`. \`SensorDataQoS\` are the settings for sensors. Without them, nothing arrives from most lidars.`
        : `The node sends on \`${cmd}\`. The timer calls \`drive\` ten times a second.`,
    },
    ...steps.map((n) => ({
      code: `    // ${KINDS[n.type][0]}\n${indent(lines(n, true), 4)}`,
      note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)}`,
    })),
    {
      code: `    Twist msg;
    msg.linear.x = v;
    msg.angular.z = w;
    pub_->publish(msg);
  }

  rclcpp::Publisher<Twist>::SharedPtr pub_;
  ${laser ? 'rclcpp::Subscription<LaserScan>::SharedPtr sub_;' : 'rclcpp::TimerBase::SharedPtr timer_;'}
};
`,
      note: 'Forward is `linear.x`, in metres per second. Turning is `angular.z`, in radians per second. Positive means left.',
    },
    {
      code: `int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Pilot>());
  rclcpp::shutdown();
  return 0;
}`,
      note: '`spin` waits for messages and calls the function above for each of them, until you press Ctrl+C.',
    },
  ].filter(Boolean);
}

export const WAYS = { py: 'Python', cpp: 'C++', nodes: 'Python, a node for each block' };
export const [PKG, NODE] = ['my_blocks', 'pilot'];
/** The program in pieces, each with a word about it. way: a key of WAYS. */
export const programOf = (chain, way = 'py') =>
  ({ py: python, cpp, nodes: pythonNodes })[way](chain, PKG, NODE);
export const textOf = (pieces) => `${pieces.map((c) => c.code).join('\n')}\n`;
