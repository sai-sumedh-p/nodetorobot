// One node with two topics: a standard message, and a message of a type of our own.
import { alive, first, gap, wrongTopic } from '../tutor.js';
import { program } from './code.js';
import { bare, build, code, key, makePackages, names, start, writePrograms, writeTypes } from './common.js';
import {
  allOf,
  commandsGap,
  commandsOk,
  dependsGap,
  dependsOk,
  loggerGap,
  loggerOk,
  sensorGap,
  sensorOk,
  typeGap,
  typeOk,
  watch,
} from './watch.js';

/** Is the time in the header the time of now, and the frame the right one? */
export const headerGap = (s, m, frame) => {
  const t = m.header.stamp.sec * 1000 + m.header.stamp.nanosec / 1e6;
  if (!t)
    return 'The time in the header is 0. Set it with `msg.header.stamp = self.get_clock().now().to_msg()`.';
  if (Math.abs(s.sys.sched.wallMs - t) > 3000) return 'The time in the header is not the time of now.';
  return m.header.frame_id === frame
    ? null
    : `The header names the frame \`${m.header.frame_id || 'nothing'}\`. The question asks for \`${frame}\`.`;
};
/** The standard messages: what the robot tells about itself, whatever robot it is. */
const STANDARD = [
  {
    type: 'geometry_msgs/msg/Twist',
    path: 'cmd_vel',
    what: 'a `geometry_msgs/msg/Twist` with the velocity that it is told to drive. `linear.x` and `angular.z` are not zero',
    goal: 'with a velocity',
    code: ['speed = Twist()', 'speed.linear.x = 0.5 + 0.1 * wave', 'speed.angular.z = 0.2'],
    send: 'speed',
    log: 'speed {speed.linear.x:.2f} m/s, turn {speed.angular.z:.2f} rad/s',
    pick: (m) => ({ 'linear.x': m.linear.x, 'angular.z': m.angular.z }),
    gap: (s, m) =>
      m.linear.x && m.angular.z
        ? null
        : `\`${m.linear.x ? 'angular.z' : 'linear.x'}\` is zero. The robot should drive forward and turn a little.`,
  },
  {
    type: 'geometry_msgs/msg/PoseStamped',
    path: 'pose',
    what: 'a `geometry_msgs/msg/PoseStamped` with its position and orientation. The header has the current time and the frame `map`, and the orientation is a quaternion of length 1',
    goal: 'with the time, the frame and a pose',
    code: [
      'place = PoseStamped()',
      'place.header.stamp = self.get_clock().now().to_msg()',
      "place.header.frame_id = 'map'",
      'place.pose.position.x = 2.0 + wave',
      'place.pose.position.y = 1.5',
      'place.pose.orientation.w = 1.0',
    ],
    send: 'place',
    log: 'position ({place.pose.position.x:.2f}, {place.pose.position.y:.2f})',
    pick: (m) => ({ 'position.x': m.pose.position.x, 'position.y': m.pose.position.y }),
    gap(s, m) {
      const q = m.pose.orientation;
      const l = Math.hypot(q.x, q.y, q.z, q.w);
      return (
        headerGap(s, m, 'map') ||
        (Math.abs(l - 1) > 0.01
          ? `The orientation has the length ${l.toFixed(2)}. A quaternion that means "not turned" has \`w = 1.0\`, and zero everywhere else.`
          : null)
      );
    },
  },
  {
    type: 'sensor_msgs/msg/Temperature',
    path: 'temperature',
    what: 'a `sensor_msgs/msg/Temperature` with the temperature of its computer. The header has the current time and the frame `base_link`',
    goal: 'with the time, the frame and a temperature',
    code: [
      'heat = Temperature()',
      'heat.header.stamp = self.get_clock().now().to_msg()',
      "heat.header.frame_id = 'base_link'",
      'heat.temperature = 45.0 + 5.0 * wave',
    ],
    send: 'heat',
    log: 'computer {heat.temperature:.1f} °C',
    pick: (m) => ({ temperature: m.temperature }),
    gap: (s, m) =>
      headerGap(s, m, 'base_link') || (m.temperature ? null : 'The temperature is 0. Give it a value.'),
  },
];

export function report(o) {
  const x = names(o.scene, o);
  const { c, ws, pkg, faces, topic } = x;
  const std = o.pick(STANDARD);
  const [stdPkg, , stdMsg] = std.type.split('/');
  const node = `${c.id}_reporter`;
  const second = `/${c.id}/${std.path}`;
  Object.assign(x, {
    sensor: node,
    logger: node,
    outs: [],
    uses: ['rclpy', stdPkg, faces],
    facts: [
      { topic: second, pick: std.pick },
      { topic, pick: allOf },
    ],
  });
  const has = { ws };
  const look = [
    ['show', /^ros2 interface show\b/, `string ${c.fields[0][1]}`, `ros2 interface show ${x.type}`],
    ['list', /^ros2 topic list\b.*(-t|--show-types)\b/, [topic, second], 'ros2 topic list -t'],
    ['echo', /^ros2 topic echo\b/, `${c.fields[0][1]}: ${x.who}`, `ros2 topic echo --once ${topic}`],
    ['rate', /^(timeout \S+ )?ros2 topic hz\b/, /average rate/, `timeout 5 ros2 topic hz ${second}`],
  ];
  /** What is still wrong with the standard message, or null. */
  const stdGap = (s) => {
    const l = s.s.std || [];
    const e = l.at(-1);
    if (!e || s.now - e.t > 2500)
      return `Nothing comes out on \`${second}\` yet. The node needs a second publisher, and the timer sends both messages.`;
    if (l.length < 4) return 'The first messages have arrived. Wait a moment.';
    const ms = (e.t - l[0].t) / (l.length - 1);
    if (Math.abs(ms - 1000 / x.hz) > 120 / x.hz)
      return `On \`${second}\`, a message comes every ${(ms / 1000).toFixed(2)} seconds. The question asks for ${x.hz} each second.`;
    return std.gap(s, e.m);
  };
  return {
    title: c.title,
    terms: 2,
    report: `${c.story} Somebody has to keep watch. For that, the robot has to report what it measures. Write the program that does so, in the workspace \`${ws}\`.

The package \`${faces}\` defines the message type \`${c.msg}\`:

${code('', x.lines.join('\n'))}

The package \`${pkg}\` has one node in Python, \`${node}\`. It has a timer, and sends two messages ${x.often}:

1. On \`${second}\`, ${std.what}.
2. On \`${topic}\`, a \`${c.msg}\` with ${c.sensor[2]}. The values change, as they do on a real robot. The field \`${x.name[0]}\` always says \`${x.who}\`.

Each time, it also writes the values of both messages to the terminal.`,
    setup: bare,
    steps: [
      {
        t: 'Write the program',
        md: 'You begin with an empty home folder. The type comes first: a program cannot be started before its types are built.',
        begin(s) {
          watch(s, x);
          s.s.std = [];
          s.g.tap(second, (m, p) => {
            if (p.node.fq !== `/${node}` || p.type !== std.type) return;
            s.s.std.push({ t: s.now, m });
            if (s.s.std.length > 6) s.s.std.shift();
          });
        },
        goals: [
          `ROS knows the type \`${x.type}\``,
          `\`${node}\` sends a \`${stdMsg}\` on \`${second}\` ${x.often}, ${std.goal}`,
          `\`${node}\` sends a \`${c.msg}\` on \`${topic}\` ${x.often}, with values that change`,
          'The terminal shows the values of both messages',
          `\`package.xml\` of \`${pkg}\` names every package that your program imports`,
          'You have checked it with `ros2 interface show`, `ros2 topic list -t`, `ros2 topic echo` and `ros2 topic hz`',
        ],
        checks: [
          { ok: (s) => typeOk(s, x) },
          { ok: (s) => !!s.node(`/${node}`) && stdGap(s) === null },
          { ok: (s) => sensorOk(s, x) },
          { ok: (s) => loggerOk(s) },
          { ok: (s) => dependsOk(s, pkg) && !!s.node(`/${node}`) },
          { ok: (s) => commandsOk(s, look) },
        ],
        look: (s) =>
          first(
            () => typeGap(s, x),
            () => gap(s, pkg, [node], has),
            () => alive(s, pkg, node),
            () =>
              s.pubs(topic).some((p) => p.node.fq === `/${node}`)
                ? null
                : wrongTopic(s, `/${node}`, topic, 'pubs') ||
                  `\`${node}\` does not publish on \`${topic}\` yet.`,
            () => sensorGap(s, x),
            () => stdGap(s),
            () => loggerGap(s, { ...x, facts: x.facts }),
            () => dependsGap(s, pkg),
            () => commandsGap(s, look),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `Two packages, made in \`${ws}/src\`: \`ros2 pkg create ${faces} --build-type ament_cmake\`, and \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          `A new type needs work in three places: the file \`${x.file}\`, \`rosidl_generate_interfaces(...)\` in \`CMakeLists.txt\`, and three lines in \`package.xml\`.${x.deps.length ? ' It uses a type of `geometry_msgs`, so both files have to name that, too.' : ''}`,
          `Two publishers and one timer in \`__init__\`. The function of the timer fills both messages, publishes both, and logs them.`,
          `The fields of the standard message: \`ros2 interface show ${std.type}\`. In Python, it is \`from ${stdPkg}.msg import ${stdMsg}\`.`,
        ],
        seq: [
          ...makePackages(x),
          ...writeTypes(x, { [x.file]: `${x.lines.join('\n')}\n` }),
          ...writePrograms(x, {
            [node]: program({
              name: node,
              imports: [
                'import math',
                `from ${faces}.msg import ${c.msg}`,
                `from ${stdPkg}.msg import ${stdMsg}`,
              ],
              init: [
                `self.${std.send}_pub = self.create_publisher(${stdMsg}, '${second}', 10)`,
                `self.state_pub = self.create_publisher(${c.msg}, '${topic}', 10)`,
                `self.create_timer(${1 / x.hz}, self.tick)`,
                'self.n = 0',
              ],
              methods: [
                [
                  'tick(self)',
                  [
                    'self.n += 1',
                    `wave = math.sin(self.n / ${x.hz * 2})  # up and down between -1 and 1`,
                    '',
                    ...std.code,
                    '',
                    `msg = ${c.msg}()`,
                    `msg.${x.name[0]} = '${x.who}'`,
                    ...c.fill,
                    '',
                    `self.${std.send}_pub.publish(${std.send})`,
                    'self.state_pub.publish(msg)',
                    'self.get_logger().info(',
                    `    f'${std.log}, '`,
                    `    f'{msg.${x.name[0]}}: ${c.log}'`,
                    ')',
                  ],
                ],
              ],
            }),
          }),
          ...build(x),
          ...start(x, [node]),
          key(2, `source ${ws}/install/setup.bash`),
          ...look.map((l) => key(2, l[3])),
        ],
      },
    ],
    debrief: `**Can one node have several publishers?** As many as you like, and subscriptions, services and timers, too. One node is one job, not one topic.

**Why is \`${stdMsg}\` not enough for everything?** Use a standard type whenever one fits, because all tools know it. Only what no standard type has needs a type of your own.

**Why \`self.create_timer\` and not a loop with \`sleep\`?** While a program sleeps, it cannot answer anybody. A timer leaves the node free between two calls.

**Who receives these messages?** At the moment nobody, apart from your \`ros2 topic echo\`. A publisher does not care.

**How do you prove the rate?** \`ros2 topic hz\` measures it. It should be close to ${x.hz}.`,
  };
}
