// Three nodes around a message type of our own: a sensor, a guard and a logger. In "Listen, decide,
// tell", the sensor is there already, and only the guard has to be written.
import { alive, first, gap, wrongTopic } from '../tutor.js';
import { ifacePackage, pyPackage, rc } from '../ws.js';
import { F, cls, program } from './code.js';
import {
  bare,
  build,
  code,
  count,
  key,
  makePackages,
  names,
  start,
  writePrograms,
  writeTypes,
} from './common.js';
import {
  allOf,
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
  typeGap,
  typeOk,
  watch,
} from './watch.js';

const TEXT = 'std_msgs/msg/String';

// ---- the programs ----
export const sensorCode = ({ c, faces, topic, sensor, hz, name }) =>
  program({
    name: sensor,
    imports: ['import math', `from ${faces}.msg import ${c.msg}`],
    init: [
      `self.pub = self.create_publisher(${c.msg}, '${topic}', 10)`,
      `self.create_timer(${1 / hz}, self.tick)`,
      'self.n = 0',
    ],
    methods: [
      [
        'tick(self)',
        [
          'self.n += 1',
          `wave = math.sin(self.n / ${hz * 2})  # up and down between -1 and 1`,
          `msg = ${c.msg}()`,
          `msg.${name[0]} = '${name[1]}'`,
          ...c.fill,
          'self.pub.publish(msg)',
        ],
      ],
    ],
  });
export const guardCode = ({ c, faces, topic, out, guard, param, limit }) =>
  program({
    name: guard,
    imports: [
      ...(c.imports || []).map((i) => `import ${i}`),
      `from ${faces}.msg import ${c.msg}`,
      'from std_msgs.msg import String',
    ],
    init: [
      `self.declare_parameter('${param}', ${F(limit)})`,
      `self.create_subscription(${c.msg}, '${topic}', self.on_message, 10)`,
      `self.pub = self.create_publisher(String, '${out}', 10)`,
    ],
    methods: [
      [
        'on_message(self, msg)',
        [
          `limit = self.get_parameter('${param}').value`,
          ...c.py,
          'status = String()',
          `if ${c.name} ${c.over ? '>' : '<'} limit:`,
          `    status.data = f'${c.words[1]}: {${c.name}:.2f} ${c.unit}, the limit is {limit}'`,
          'else:',
          `    status.data = f'${c.words[0]}: {${c.name}:.2f} ${c.unit}'`,
          'self.pub.publish(status)',
          'self.get_logger().info(status.data)',
        ],
      ],
    ],
  });
const loggerCode = ({ c, faces, topic, out, logger }) =>
  program({
    name: logger,
    imports: [`from ${faces}.msg import ${c.msg}`, 'from std_msgs.msg import String'],
    init: [
      "self.status = 'no status yet'",
      `self.create_subscription(${c.msg}, '${topic}', self.on_message, 10)`,
      `self.create_subscription(String, '${out}', self.on_status, 10)`,
    ],
    methods: [
      ['on_status(self, msg)', ['self.status = msg.data']],
      [
        'on_message(self, msg)',
        [
          'self.get_logger().info(',
          `    f'{msg.${c.fields[0][1]}}: ${c.log}, '`,
          "    f'{self.status}'",
          ')',
        ],
      ],
    ],
  });

// ---- the words of the question ----
export const sentence = (t) => t[0].toUpperCase() + t.slice(1);
export const judging = ({ c, param, limit, out }) =>
  `calculates ${c.calc}. It compares the result with its parameter \`${param}\`, which is \`${F(limit)}\` at the start. For every message, it publishes a \`${TEXT}\` on \`${out}\`. The text begins with \`${c.words[0]}\`, or with \`${c.words[1]}\` if the result is ${c.over ? 'above' : 'below'} the limit`;

export function three(o) {
  const x = names(o.scene, o);
  const { c, pkg, faces, sensor, guard, logger, topic, out, param, limit, ws } = x;
  x.uses = ['rclpy', 'std_msgs', faces];
  [, x.alarm] = c.words;
  x.facts = [
    { topic, pick: allOf },
    {
      topic: out,
      pick: (m) => ({ status: c.words.find((w) => m.data.startsWith(w)) || m.data.split(/[\s:]/)[0] }),
    },
  ];
  const look = lookAround({ nodes: [sensor, guard, logger], topic, guard });
  const has = { ws, both: true };
  return {
    title: c.title,
    report: `${c.story} Write the software that keeps watch, in the workspace \`${ws}\`.

The package \`${faces}\` defines the message type \`${c.msg}\`:

${code('', x.lines.join('\n'))}

The package \`${pkg}\` has three nodes. Every program has the same name as its node:

1. **\`${sensor}\`** publishes ${c.sensor[2]} on \`${topic}\`, ${x.often}. There is no real sensor: make up values that change, so that the guard has to warn from time to time. The field \`${x.name[0]}\` always says \`${x.who}\`.
2. **\`${guard}\`** listens to it and ${judging(x)}.
3. **\`${logger}\`** listens to both topics. For every message of the sensor, it logs one line with all fields and the latest status.`,
    setup: bare,
    steps: [
      {
        t: 'Build the system',
        md: 'You begin with an empty home folder. Work in the order of the data: first the type, then the sensor, the guard and the logger. Start each program before you write the next one.',
        begin: (s) => watch(s, x),
        goals: [
          `ROS knows the type \`${x.type}\``,
          `\`${sensor}\` publishes ${x.often}, with values that change`,
          `\`${guard}\` judges every message correctly`,
          `\`${logger}\` shows all fields and the latest status in its line`,
          `\`package.xml\` of \`${pkg}\` names every package that your programs use`,
          'You have shown the system with `ros2 node list`, `ros2 node info`, `ros2 topic info --verbose` and `ros2 topic hz`',
          `You have changed \`${param}\` while the guard was running, and it judged differently`,
          'You have sent a message by hand that is over the limit, and then one that is not'.replace(
            'over the limit',
            c.over ? 'above the limit' : 'below the limit',
          ),
        ],
        checks: [
          { ok: (s) => typeOk(s, x) },
          { ok: (s) => sensorOk(s, x) },
          { ok: (s) => guardOk(s) },
          { ok: (s) => loggerOk(s) },
          { ok: (s) => dependsOk(s, pkg) && [sensor, guard, logger].every((n) => s.node(`/${n}`)) },
          { ok: (s) => commandsOk(s, look) },
          { ok: (s) => followed(s, limit) },
          { ok: (s) => provoked(s) },
        ],
        look: (s) =>
          first(
            () => typeGap(s, x),
            () => gap(s, pkg, [sensor], has),
            () => alive(s, pkg, sensor),
            () => wrongTopic(s, `/${sensor}`, topic, 'pubs'),
            () => sensorGap(s, x),
            () => gap(s, pkg, [guard], has),
            () => alive(s, pkg, guard),
            () => wrongTopic(s, `/${guard}`, topic, 'subs'),
            () => wrongTopic(s, `/${guard}`, out, 'pubs'),
            () => guardGap(s, x),
            () => gap(s, pkg, [logger], has),
            () => alive(s, pkg, logger),
            () => loggerGap(s, x),
            () => dependsGap(s, pkg),
            () => commandsGap(s, look),
            () =>
              followed(s, limit)
                ? null
                : `Now change the limit while everything runs, so that ordinary values are judged differently: \`ros2 param set /${guard} ${param} ${F(otherLimit(s, x))}\`. The guard has to read the parameter inside the callback.`,
            () => (provoked(s) ? null : handGap(s, x)),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `Two packages, made in \`${ws}/src\`: \`ros2 pkg create ${faces} --build-type ament_cmake\`, and \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          `A new type needs work in three places: the file \`${x.file}\`, \`rosidl_generate_interfaces(...)\` in \`CMakeLists.txt\`, and three lines in \`package.xml\` (\`rosidl_default_generators\`, \`rosidl_default_runtime\` and the \`member_of_group\`).${x.deps.length ? ' It uses a type of `geometry_msgs`, so `CMakeLists.txt` and `package.xml` have to name that, too.' : ''}`,
          `The sensor needs a publisher and a timer. For values that change, count in \`self.n\`, and use \`math.sin(self.n / 10)\`.`,
          `The guard needs a parameter, a subscription and a publisher. Everything happens in the callback: read the limit, calculate, compare, publish.`,
          `The logger has two subscriptions. One callback only keeps the status in \`self.status\`. The other one writes the line.`,
        ],
        seq: [
          ...makePackages(x),
          ...writeTypes(x, { [x.file]: `${x.lines.join('\n')}\n` }),
          ...writePrograms(x, {
            [sensor]: sensorCode(x),
            [guard]: guardCode(x),
            [logger]: loggerCode(x),
          }),
          ...build(x),
          key(1, `ros2 interface show ${x.type}`),
          ...start(x, [sensor, guard, logger]),
          key(4, `source ${ws}/install/setup.bash`),
          ...look.map((l) => key(4, l[3].replace(/^ros2 topic hz/, 'timeout 5 ros2 topic hz'))),
          key(4, `ros2 topic pub --once ${topic} ${x.type} "${x.bad}"`),
          key(4, `ros2 topic pub --once ${topic} ${x.type} "${x.good}"`),
          key(4, `ros2 param set /${guard} ${param} ${F(x.other)}`),
        ],
      },
      table(
        [sensor, guard, logger],
        [
          [topic, x.type, [sensor], [guard, logger]],
          [out, TEXT, [guard], [logger]],
        ],
      ),
    ],
    debrief: `**How does the message carry all of this?** \`${c.msg}\` is one message with ${count(x.lines.length)} fields. Everything that belongs to one moment travels together, so the guard never mixes an old value with a new one.

**Why is the type in a package of its own?** CMake turns the file into code for Python and C++. Other programs can use the type without your nodes, for example \`ros2 topic echo\`.

**Why does the guard read the parameter in the callback?** \`ros2 param set\` changes the value inside the node. A copy that was made in \`__init__\` would keep the old one.

**What if the guard starts later than the sensor?** It judges what arrives from then on. With a volatile topic, earlier messages are gone.

**What do you check first if the logger is silent?** \`ros2 topic info ${topic} --verbose\`: is there a publisher, and do the type and the QoS match?`,
  };
}

/** The last step: who sends what to whom. sends and gets are lists of nodes. */
export const table = (nodes, rows, more = '') => ({
  t: 'The table of the messages',
  md: `Every report about such a system ends with this table. Fill it in: which node sends, and which one receives? If you are not sure, ask \`ros2 node info\`.${more ? ` ${more}` : ''}`,
  table: {
    nodes,
    topics: rows.map(([topic, type, sends, gets]) => ({ topic, type, sends, gets })),
  },
  goals: [],
  hints: [],
  seq: [],
});

/** The names around a robot whose sensor is there already. */
export function world(o) {
  const x = names(o.scene, o);
  x.ws = '~/ros2_ws';
  x.sim = `${x.c.id}_sim`;
  x.uses = ['rclpy', 'std_msgs', x.faces];
  return x;
}
/** The package with the sensor, and the one with its type. Both are built. */
export function sensorPackage(s, x) {
  ifacePackage(s, x.faces, { [x.file]: `${x.lines.join('\n')}\n` }, { deps: x.deps });
  pyPackage(s, x.sim, {
    files: { [`${x.sensor}.py`]: sensorCode(x) },
    entries: [[x.sensor, x.sensor]],
    deps: ['rclpy', x.faces],
  });
  rc(s);
}

export function decide(o) {
  const x = world(o);
  const { c, faces, sensor, guard, topic, out, param, limit } = x;
  const has = { ws: x.ws, both: true };
  return {
    title: c.title,
    terms: 3,
    report: `${c.story}

The sensor is there already. In the workspace \`~/ros2_ws\`, the package \`${x.sim}\` has the program \`${sensor}\`. It publishes ${c.sensor[2]} on \`${topic}\`, with the type \`${x.type}\`.

Write the package \`${x.pkg}\` with one node, \`${guard}\`. It ${judging(x)}.`,
    setup: (s) => sensorPackage(s, x),
    steps: [
      {
        t: 'Write the guard',
        md: `First look at what comes in: start the sensor with \`ros2 run ${x.sim} ${sensor}\`, and read a message in another terminal.`,
        begin: (s) => watch(s, x),
        goals: [
          `You have looked at a message of \`${topic}\` with \`ros2 topic echo\``,
          `\`${guard}\` judges every message correctly`,
          `You have changed \`${param}\` while the guard was running, and it judged differently`,
          `You have sent a message by hand that is ${c.over ? 'above' : 'below'} the limit, and then one that is not`,
        ],
        checks: [
          {
            ok: (s) =>
              s
                .progs({ all: true })
                .some(
                  (e) =>
                    /ros2 topic echo\b/.test(e.line) &&
                    e.line.includes(topic) &&
                    e.out.includes(`${x.name[0]}: `),
                ),
          },
          { ok: (s) => guardOk(s) },
          { ok: (s) => followed(s, limit) },
          { ok: (s) => provoked(s) },
        ],
        look: (s) =>
          first(
            () =>
              s.node(`/${sensor}`)
                ? null
                : `The sensor is not running. Start it in a terminal of its own: \`ros2 run ${x.sim} ${sensor}\`.`,
            () => gap(s, x.pkg, [guard], has),
            () => alive(s, x.pkg, guard),
            () => wrongTopic(s, `/${guard}`, topic, 'subs'),
            () => wrongTopic(s, `/${guard}`, out, 'pubs'),
            () => guardGap(s, x),
            () => dependsGap(s, x.pkg),
            () =>
              followed(s, limit)
                ? null
                : `Now change the limit while the guard runs, so that ordinary values are judged differently: \`ros2 param set /${guard} ${param} ${F(otherLimit(s, x))}\`.`,
            () => (provoked(s) ? null : handGap(s, x)),
            `Your guard is right. Have a look at the messages of the sensor, too: \`ros2 topic echo --once ${topic}\`.`,
          ),
        hints: [
          `The type is known: \`ros2 interface show ${x.type}\` shows its fields. In Python, it is \`from ${faces}.msg import ${c.msg}\`.`,
          `The package: \`cd ~/ros2_ws/src\`, then \`ros2 pkg create ${x.pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          `In \`__init__\`: \`self.declare_parameter('${param}', ${F(limit)})\`, a subscription and a publisher. There is no timer.`,
          `In the callback: read the limit with \`self.get_parameter('${param}').value\`, calculate, compare, and publish a \`String\`.`,
        ],
        seq: [
          key(1, `ros2 run ${x.sim} ${sensor}`),
          key(2, `ros2 topic echo --once ${topic}`),
          key(2, 'cd ~/ros2_ws/src'),
          key(2, `ros2 pkg create ${x.pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}`),
          ...writePrograms(x, { [guard]: guardCode(x) }),
          key(2, 'cd ~/ros2_ws'),
          key(2, 'colcon build'),
          key(2, 'source install/setup.bash'),
          key(2, `ros2 run ${x.pkg} ${guard}`),
          key(3, `ros2 topic pub --once ${topic} ${x.type} "${x.bad}"`),
          key(3, `ros2 topic pub --once ${topic} ${x.type} "${x.good}"`),
          key(3, `ros2 param set /${guard} ${param} ${F(x.other)}`),
        ],
      },
    ],
    debrief: `**Why does the guard have no timer?** It has something to do only when a message arrives. The callback is called for each one.

**How did you find out the fields without reading the program?** \`ros2 topic type\` names the type, \`ros2 interface show\` shows its fields, and \`ros2 topic echo\` shows real values.

**Where would the limit come from on a real robot?** From a YAML file with parameters that a launch file loads. Nobody has to change the program for another robot.

**What happens to messages while your callback is still busy?** They wait in a queue. Its length is the last number of \`create_subscription\`, here 10. If it is full, the oldest one is thrown away.`,
  };
}
export { cls };
