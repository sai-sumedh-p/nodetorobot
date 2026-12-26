// Three nodes that speak only standard messages: a simulated robot, a guard with a stop flag, and a
// node that writes down whether the robot is safe.
import { alive, first, gap, wrongTopic } from '../tutor.js';
import { F, program } from './code.js';
import { RATES, bare, build, key, makePackages, start, writePrograms } from './common.js';
import { headerGap } from './report.js';
import { table } from './system.js';
import {
  commandsGap,
  commandsOk,
  dependsGap,
  dependsOk,
  followed,
  guardGap,
  guardOk,
  handGap,
  loggerGap,
  loggerOk,
  otherLimit,
  lookAround,
  provoked,
  sensorGap,
  sensorOk,
  watch,
} from './watch.js';

const ROBOTS = [
  {
    id: 'mower',
    title: 'The mower on the golf course',
    story:
      'A mower drives over a golf course without a driver. A sensor at the front measures the distance to balls, birds and people. If something is too close, the mower has to stop at once.',
    type: 'sensor_msgs/msg/Range',
    field: 'range',
    topic: 'front_range',
    frame: 'front_sensor',
    what: 'the distance to what is in front of it',
    param: 'stop_distance',
    limits: [0.6, 0.8, 1],
    over: false,
    unit: 'm',
    words: ['CLEAR', 'OBSTACLE'],
    fill: ['sensor.min_range = 0.05', 'sensor.max_range = 4.0', 'sensor.range = 1.5 + 1.2 * wave'],
    bad: '{range: 0.2}',
    good: '{range: 3.0}',
  },
  {
    id: 'sweeper',
    title: 'The sweeper near the stairs',
    story:
      'A robot sweeps the floor of a railway station. A sensor in front of its wheels looks down. If the floor is suddenly far away, there are stairs, and the robot has to stop.',
    type: 'sensor_msgs/msg/Range',
    field: 'range',
    topic: 'floor_distance',
    frame: 'floor_sensor',
    what: 'the distance to the floor in front of its wheels',
    param: 'max_drop',
    limits: [0.08, 0.09, 0.1],
    over: true,
    unit: 'm',
    words: ['FLOOR', 'STAIRS'],
    fill: ['sensor.min_range = 0.01', 'sensor.max_range = 1.0', 'sensor.range = 0.07 + 0.05 * wave'],
    bad: '{range: 0.4}',
    good: '{range: 0.03}',
  },
  {
    id: 'loader',
    title: 'The loader in the quarry',
    story:
      'An electric loader carries stones in a quarry. On steep roads, its motor gets hot. Above a certain temperature, the loader has to stop and cool down.',
    type: 'sensor_msgs/msg/Temperature',
    field: 'temperature',
    topic: 'motor_temperature',
    frame: 'motor',
    what: 'the temperature of its motor',
    param: 'max_temperature',
    limits: [85, 90, 95],
    over: true,
    unit: '°C',
    words: ['COOL', 'TOO HOT'],
    fill: ['sensor.temperature = 80.0 + 25.0 * wave'],
    bad: '{temperature: 130.0}',
    good: '{temperature: 25.0}',
  },
  {
    id: 'courier',
    title: 'The courier with a small battery',
    story:
      'A small courier brings parcels to front doors. When its battery is almost empty, it has to stop at the side of the road and call for help, before it stops in the middle of it.',
    type: 'sensor_msgs/msg/BatteryState',
    field: 'percentage',
    topic: 'battery',
    frame: 'battery',
    what: 'the charge of its battery, between 0.0 and 1.0',
    param: 'min_charge',
    limits: [0.15, 0.2, 0.25],
    over: false,
    unit: 'of 1.0',
    words: ['CHARGED', 'EMPTY'],
    fill: ['sensor.voltage = 24.0', 'sensor.percentage = 0.4 + 0.35 * wave'],
    bad: '{percentage: 0.05}',
    good: '{percentage: 0.95}',
  },
  {
    id: 'tunnel',
    title: 'The inspector in the tunnel',
    story:
      'A robot looks for cracks in a railway tunnel. A sensor measures how bright its lamp makes the wall. If it is too dark for the camera, the robot has to stop, because it would miss a crack.',
    type: 'sensor_msgs/msg/Illuminance',
    field: 'illuminance',
    topic: 'light',
    frame: 'camera',
    what: 'the brightness of the wall in lux',
    param: 'min_light',
    limits: [80, 100, 120],
    over: false,
    unit: 'lx',
    words: ['BRIGHT', 'TOO DARK'],
    fill: ['sensor.illuminance = 200.0 + 150.0 * wave'],
    bad: '{illuminance: 10.0}',
    good: '{illuminance: 500.0}',
  },
];
const TWIST = 'geometry_msgs/msg/Twist';
const POSE = 'geometry_msgs/msg/Pose';

export function stop({ r, no, pick }) {
  const c = pick(ROBOTS);
  const [hz, often] = r.pick(RATES);
  const limit = r.pick(c.limits);
  const speed = r.pick([0.4, 0.5, 0.6]);
  const T = (t) => `/${c.id}/${t}`;
  const [, , Msg] = c.type.split('/');
  const x = {
    c,
    no,
    hz,
    limit,
    ws: `~/${c.id}_ws`,
    pkg: `${c.id}_safety`,
    uses: ['rclpy', 'geometry_msgs', 'sensor_msgs', 'std_msgs'],
    sensor: `${c.id}_sim`,
    topic: T(c.topic),
    type: c.type,
    guard: 'stop_guard',
    logger: 'safety_log',
    param: c.param,
    other: Math.round(limit * (c.over ? 0.7 : 1.8) * 100) / 100,
    value: (m) => m[c.field],
    unit: c.unit,
    alarm: 'STOP',
    calc: `the field \`${c.field}\``,
    bad: c.bad,
    good: c.good,
    judge: (m, lim) => (c.over ? m[c.field] > lim : m[c.field] < lim),
    outs: [
      {
        topic: T('emergency_stop'),
        says: (m, bad) => m.data === bad,
        want: (bad) => `the flag has to be \`${bad ? 'True' : 'False'}\``,
      },
      {
        topic: T('reason'),
        says: (m, bad) => m.data.startsWith(c.words[bad ? 1 : 0]),
        want: (bad) => `the text has to begin with \`${c.words[bad ? 1 : 0]}\``,
      },
    ],
    facts: [
      { topic: T('emergency_stop'), keep: 1, pick: (m) => ({ 'the word STOP': m.data ? 'STOP' : '' }) },
      {
        topic: T('reason'),
        pick: (m) => ({ 'the reason': c.words.find((w) => m.data.startsWith(w)) || m.data }),
      },
      { topic: T('cmd_vel'), pick: (m) => ({ 'linear.x': m.linear.x, 'angular.z': m.angular.z }) },
      { topic: T('pose'), pick: (m) => ({ 'position.x': m.position.x, 'position.y': m.position.y }) },
    ],
  };
  const { ws, pkg, sensor, guard, logger, topic, param } = x;
  const nodes = [sensor, guard, logger];
  const look = lookAround({ nodes, topic, guard });
  const has = { ws, both: true };
  /** The speed and the pose of the pretended robot. */
  const robotGap = (s) => {
    const { speed: v, pose } = s.s.robot;
    if (!v || s.now - v.t > 2500)
      return `\`${sensor}\` does not send a \`Twist\` on \`${T('cmd_vel')}\` yet.`;
    if (!pose || s.now - pose.t > 2500)
      return `\`${sensor}\` does not send a \`Pose\` on \`${T('pose')}\` yet.`;
    const want = s.param(`/${sensor}`, 'speed');
    if (typeof want !== 'number')
      return `\`${sensor}\` has no parameter \`speed\` yet: \`self.declare_parameter('speed', ${speed})\`.`;
    if (Math.abs(v.m.linear.x - want) > 0.001)
      return `The parameter \`speed\` is ${want}, but \`linear.x\` is ${v.m.linear.x.toFixed(2)}. Read the parameter each time, and put it into \`linear.x\`.`;
    const q = pose.m.orientation;
    if (Math.abs(Math.hypot(q.x, q.y, q.z, q.w) - 1) > 0.01)
      return 'The orientation of the pose is not a valid quaternion. For a robot that is not turned, `orientation.w` is 1.0.';
    return pose.moved
      ? null
      : 'The position never changes, although the robot drives. Let `position.x` grow.';
  };
  const first3 = (s) => {
    const e = s.s.watch.all.findLast((m) => m.by === `/${sensor}`);
    return sensorGap(s, x) || headerGap(s, e.m, c.frame) || robotGap(s);
  };
  const compare = `${c.field} ${c.over ? '>' : '<'} limit`;
  return {
    title: c.title,
    report: `${c.story} Write the software for it, and test it before the robot drives for real. The workspace is \`${ws}\`, the package \`${pkg}\`. It has three nodes, and every program has the same name as its node:

1. **\`${sensor}\`** pretends to be the robot, with values that are dangerous from time to time. ${often[0].toUpperCase()}${often.slice(1)}, it publishes three messages:
   on \`${topic}\` a \`${c.type}\` with ${c.what}, and with the current time and the frame \`${c.frame}\` in its header;
   on \`${T('cmd_vel')}\` a \`${TWIST}\`, whose \`linear.x\` is the parameter \`speed\` (${speed} at the start);
   and on \`${T('pose')}\` a \`${POSE}\` with a position that changes.
2. **\`${guard}\`** compares \`${c.field}\` with its parameter \`${param}\`, which is \`${F(limit)}\` at the start. For every message, it publishes a \`std_msgs/msg/Bool\` on \`${T('emergency_stop')}\`: true if the value is ${c.over ? 'above' : 'below'} the limit. On \`${T('reason')}\`, it publishes a \`std_msgs/msg/String\` that begins with \`${c.words[0]}\` or with \`${c.words[1]}\`.
3. **\`${logger}\`** listens to the other four topics. For every flag that arrives, it logs one line with the reason, \`linear.x\`, \`angular.z\`, and the position x and y. If the flag is true, the line contains the word \`STOP\`.`,
    setup: bare,
    steps: [
      {
        t: 'Build the system',
        md: 'You begin with an empty home folder. All types are standard types, so there is only one package. Start each program before you write the next one.',
        begin(s) {
          watch(s, x);
          s.s.robot = {};
          const from = (t, k) =>
            s.g.tap(T(t), (m, p) => {
              if (p.node.fq !== `/${sensor}`) return;
              const was = s.s.robot[k];
              s.s.robot[k] = {
                t: s.now,
                m,
                moved: was?.moved || (!!was?.m.position && Math.abs(was.m.position.x - m.position.x) > 1e-6),
              };
            });
          from('cmd_vel', 'speed');
          from('pose', 'pose');
        },
        goals: [
          `\`${sensor}\` publishes all three messages ${often}, and the speed is the parameter \`speed\``,
          `\`${guard}\` sends the right flag and the right reason for every message`,
          `\`${logger}\` shows the reason, the speed and the position, and \`STOP\` when it has to`,
          '`package.xml` names every package that your programs use',
          'You have shown the system with `ros2 node list`, `ros2 node info`, `ros2 topic info --verbose` and `ros2 topic hz`',
          `You have changed \`${param}\` while the guard was running, and it judged differently`,
          'You have sent a dangerous message by hand, and then a harmless one',
        ],
        checks: [
          { ok: (s) => sensorOk(s, x) && first3(s) === null },
          { ok: (s) => guardOk(s) },
          { ok: (s) => loggerOk(s) },
          { ok: (s) => dependsOk(s, pkg) && nodes.every((n) => s.node(`/${n}`)) },
          { ok: (s) => commandsOk(s, look) },
          { ok: (s) => followed(s, limit) },
          { ok: (s) => provoked(s) },
        ],
        look: (s) =>
          first(
            () => gap(s, pkg, [sensor], has),
            () => alive(s, pkg, sensor),
            () =>
              s.pubs(topic).some((p) => p.node.fq === `/${sensor}`)
                ? null
                : wrongTopic(s, `/${sensor}`, topic, 'pubs') ||
                  `\`${sensor}\` does not publish on \`${topic}\` yet.`,
            () => first3(s),
            () => gap(s, pkg, [guard], has),
            () => alive(s, pkg, guard),
            () => wrongTopic(s, `/${guard}`, topic, 'subs'),
            () => guardGap(s, x),
            () => gap(s, pkg, [logger], has),
            () => alive(s, pkg, logger),
            () => loggerGap(s, x),
            () => dependsGap(s, pkg),
            () => commandsGap(s, look),
            () =>
              followed(s, limit)
                ? null
                : `Now change the limit while everything runs, so that ordinary values are judged differently: \`ros2 param set /${guard} ${param} ${F(otherLimit(s, x))}\`.`,
            () => (provoked(s) ? null : handGap(s, x)),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `One package: \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`, and three programs in it.`,
          `The fields of a message that you do not know: \`ros2 interface show ${c.type}\`. The time for the header is \`self.get_clock().now().to_msg()\`.`,
          `The guard has one subscription and two publishers. Calculate \`stop = ${c.field === 'range' ? 'msg.range' : `msg.${c.field}`} ${c.over ? '>' : '<'} limit\` once, and use it for both messages.`,
          `The logger has four subscriptions. Three callbacks only keep what they get, for example \`self.pose = msg\`. The fourth one, for the flag, writes the line.`,
          "A line with a condition: `word = 'STOP' if msg.data else 'go'`.",
        ],
        seq: [
          ...makePackages(x, { own: false }),
          ...writePrograms(x, {
            [sensor]: program({
              name: sensor,
              imports: [
                'import math',
                'from geometry_msgs.msg import Pose, Twist',
                `from sensor_msgs.msg import ${Msg}`,
              ],
              init: [
                `self.declare_parameter('speed', ${speed})`,
                `self.sensor_pub = self.create_publisher(${Msg}, '${topic}', 10)`,
                `self.speed_pub = self.create_publisher(Twist, '${T('cmd_vel')}', 10)`,
                `self.pose_pub = self.create_publisher(Pose, '${T('pose')}', 10)`,
                `self.create_timer(${1 / hz}, self.tick)`,
                'self.n = 0',
                'self.x = 0.0',
              ],
              methods: [
                [
                  'tick(self)',
                  [
                    'self.n += 1',
                    `wave = math.sin(self.n / ${hz * 2})  # up and down between -1 and 1`,
                    '',
                    `sensor = ${Msg}()`,
                    'sensor.header.stamp = self.get_clock().now().to_msg()',
                    `sensor.header.frame_id = '${c.frame}'`,
                    ...c.fill,
                    '',
                    'speed = Twist()',
                    "speed.linear.x = self.get_parameter('speed').value",
                    'speed.angular.z = 0.1 * wave',
                    '',
                    `self.x += speed.linear.x * ${1 / hz}`,
                    'pose = Pose()',
                    'pose.position.x = self.x',
                    'pose.position.y = 0.5 * wave',
                    'pose.orientation.w = 1.0',
                    '',
                    'self.speed_pub.publish(speed)',
                    'self.pose_pub.publish(pose)',
                    'self.sensor_pub.publish(sensor)',
                  ],
                ],
              ],
            }),
            [guard]: program({
              name: guard,
              imports: [`from sensor_msgs.msg import ${Msg}`, 'from std_msgs.msg import Bool, String'],
              init: [
                `self.declare_parameter('${param}', ${F(limit)})`,
                `self.create_subscription(${Msg}, '${topic}', self.on_message, 10)`,
                `self.stop_pub = self.create_publisher(Bool, '${T('emergency_stop')}', 10)`,
                `self.reason_pub = self.create_publisher(String, '${T('reason')}', 10)`,
              ],
              methods: [
                [
                  'on_message(self, msg)',
                  [
                    `limit = self.get_parameter('${param}').value`,
                    `danger = msg.${compare}`,
                    `word = '${c.words[1]}' if danger else '${c.words[0]}'`,
                    'self.stop_pub.publish(Bool(data=danger))',
                    `self.reason_pub.publish(String(data=f'{word}: {msg.${c.field}:.2f} ${c.unit}'))`,
                  ],
                ],
              ],
            }),
            [logger]: program({
              name: logger,
              imports: ['from geometry_msgs.msg import Pose, Twist', 'from std_msgs.msg import Bool, String'],
              init: [
                "self.reason = 'no reason yet'",
                'self.speed = Twist()',
                'self.pose = Pose()',
                `self.create_subscription(String, '${T('reason')}', self.on_reason, 10)`,
                `self.create_subscription(Twist, '${T('cmd_vel')}', self.on_speed, 10)`,
                `self.create_subscription(Pose, '${T('pose')}', self.on_pose, 10)`,
                `self.create_subscription(Bool, '${T('emergency_stop')}', self.on_flag, 10)`,
              ],
              methods: [
                ['on_reason(self, msg)', ['self.reason = msg.data']],
                ['on_speed(self, msg)', ['self.speed = msg']],
                ['on_pose(self, msg)', ['self.pose = msg']],
                [
                  'on_flag(self, msg)',
                  [
                    "word = 'STOP' if msg.data else 'go'",
                    'at = self.pose.position',
                    'self.get_logger().info(',
                    "    f'{word} | {self.reason} | speed {self.speed.linear.x:.2f} m/s, '",
                    "    f'turn {self.speed.angular.z:.2f} rad/s | position ({at.x:.2f}, {at.y:.2f})'",
                    ')',
                  ],
                ],
              ],
            }),
          }),
          ...build(x),
          key(1, `ros2 pkg executables ${pkg}`),
          ...start(x, nodes),
          key(4, `source ${ws}/install/setup.bash`),
          ...look.map((l) => key(4, l[3].replace(/^ros2 topic hz/, 'timeout 5 ros2 topic hz'))),
          key(4, `ros2 topic pub --once ${topic} ${c.type} "${c.bad}"`),
          key(4, `ros2 topic pub --once ${topic} ${c.type} "${c.good}"`),
          key(4, `ros2 param set /${guard} ${param} ${F(x.other)}`),
        ],
      },
      table(nodes, [
        [topic, c.type, [sensor], [guard]],
        [T('cmd_vel'), TWIST, [sensor], [logger]],
        [T('pose'), POSE, [sensor], [logger]],
        [T('emergency_stop'), 'std_msgs/msg/Bool', [guard], [logger]],
        [T('reason'), 'std_msgs/msg/String', [guard], [logger]],
      ]),
    ],
    debrief: `**Does the robot really stop now?** Not yet. The flag is only a message. The node that drives the motors has to listen to it and send zero. On a real machine, there is a red button, too, that needs no software at all.

**Why a flag and a status in words?** The flag is for programs: true or false, nothing to misunderstand. The words are for people.

**What happens if the guard crashes?** No new flag arrives, and a careless motor node would drive on. That is why such nodes also stop when a message is *missing* for too long.

**What is the difference between \`Pose\` and \`PoseStamped\`?** The second one has a header with a time and a frame. Without a frame, nobody can know where the position is measured from.

**How do you test a stop without a robot?** As you did: publish the dangerous value by hand, and look at what comes out.`,
  };
}
