// "Repair a program": the guard of "Listen, decide, tell" is written already, with three mistakes in it.
// The first one keeps it from starting, the second one stops it when a message arrives, and the third one
// makes no noise at all. All of them are mistakes that people really make.
import { alive, first, gap, wrongTopic } from '../tutor.js';
import { pyPackage, setupPy } from '../ws.js';
import { F, cls } from './code.js';
import { file, key } from './common.js';
import { guardCode, judging, sensorPackage, world } from './system.js';
import { followed, guardGap, guardOk, handGap, provoked, watch } from './watch.js';

/** Another word that looks nearly the same: distances becomes distance, battery becomes batterys. */
const nearly = (w) => (w.endsWith('s') ? w.slice(0, -1) : `${w}s`);
/** The first field of the message that the callback uses. */
const field = (t) => /= .*?\bmsg\.(\w+)/.exec(t.slice(t.indexOf('def on_message')))[1];

// Each mistake: what is replaced, by what, and what was wrong. A change that does not fit is left out.
export const START = [
  (t, x) => [
    'def on_message(self, msg):',
    'def on_message(self, msg)',
    'The line `def on_message(self, msg)` had no colon at the end.',
  ],
  () => [
    'from std_msgs.msg import',
    'from std_msg.msg import',
    'The package is called `std_msgs`, with an `s` at the end.',
  ],
  () => ['from std_msgs.msg import String\n', '', 'The program used `String`, but never imported it.'],
  () => ['    rclpy.init()\n', '', '`main()` made a node before it called `rclpy.init()`.'],
  (t, x) => [
    `super().__init__('${x.guard}')`,
    'super().__init__()',
    `The node had no name. It goes into \`super().__init__('${x.guard}')\`.`,
  ],
  (t, x) => [
    `create_publisher(String, '${x.out}', 10)`,
    `create_publisher('${x.out}', String, 10)`,
    'The arguments of the publisher were in the wrong order. First comes the type, then the name.',
  ],
  () => [
    'self.on_message, 10)',
    'self.on_message)',
    'The subscription did not say how many messages to keep. That is the last argument, here 10.',
  ],
  () => [
    'self.on_message, 10)',
    'self.on_message(), 10)',
    'The subscription got `self.on_message()`. With the parentheses, the function is called at once. ROS needs the function itself.',
  ],
  () => [
    'def on_message(self, msg):',
    'def on_message(self):',
    'The callback had no parameter for the message.',
  ],
  (t, x) => [
    `rclpy.spin(${cls(x.guard)}())`,
    `rclpy.spin(${cls(x.guard)})`,
    '`rclpy.spin()` got the class and not a node. The parentheses behind its name make the node.',
  ],
  null, // the line in setup.py, see below
];
export const RUN = [
  (t, x) => [
    `limit = self.get_parameter('${x.param}').value`,
    `limit = self.get_parameter('${x.param}')`,
    '`get_parameter()` gives a parameter and not its number. The number is in `.value`.',
  ],
  (t, x) => [
    // Only in the callback. In __init__ it would keep the node from starting.
    `        limit = self.get_parameter('${x.param}')`,
    `        limit = self.get_parameter('${nearly(x.param)}')`,
    `The parameter is declared as \`${x.param}\`, but the callback asked for \`${nearly(x.param)}\`.`,
  ],
  (t) => [
    `msg.${field(t)}`,
    `msg.${nearly(field(t))}`,
    `The message has no field \`${nearly(field(t))}\`. It is called \`${field(t)}\`, as \`ros2 interface show\` says.`,
  ],
  () => [
    'self.pub.publish(status)',
    'pub.publish(status)',
    'The publisher belongs to the node. So it is `self.pub`, not only `pub`.',
  ],
  () => [
    'publish(status)',
    'publish(status.data)',
    'The publisher got the text alone. It needs the whole message, and the text is only its field `data`.',
  ],
  () => [
    'self.get_logger().info',
    'self.get_logger.info',
    '`get_logger()` is a function, so it needs its parentheses.',
  ],
  () => ['info(status.data)', 'info(status)', 'The logger takes only text. It got a whole message.'],
  () => [
    'get_logger().info',
    'get_logger().warn',
    'The logger of Lyrical has no `warn()` any more. It is called `warning()`, and for this line `info()` fits.',
  ],
];
export const SILENT = [
  (t, x) => [
    `'${x.topic}', self.`,
    `'${nearly(x.topic)}', self.`,
    `The guard listened to \`${nearly(x.topic)}\`, but the sensor sends on \`${x.topic}\`. ROS does not complain about that. \`ros2 node info /${x.guard}\` shows it.`,
  ],
  (t, x) => [
    `'${x.out}'`,
    `'${nearly(x.out)}'`,
    `The guard answered on \`${nearly(x.out)}\` and not on \`${x.out}\`. \`ros2 topic list\` shows it.`,
  ],
  (t, { c }) => [
    `if ${c.name} ${c.over ? '>' : '<'} limit:`,
    `if ${c.name} ${c.over ? '<' : '>'} limit:`,
    `The comparison was the wrong way round. A value is bad if it is ${c.over ? 'above' : 'below'} the limit.`,
  ],
  (t, x) => [
    `        self.declare_parameter('${x.param}', ${F(x.limit)})\n`,
    `        self.declare_parameter('${x.param}', ${F(x.limit)})\n        self.limit = self.get_parameter('${x.param}').value\n`,
    `The limit was read only once, in \`__init__\`. So \`ros2 param set\` had no effect. It has to be read in the callback.`,
    [`        limit = self.get_parameter('${x.param}').value\n`, '        limit = self.limit\n'],
  ],
  () => [
    '        self.pub.publish(status)\n',
    '',
    'The guard wrote its answer to the terminal, but never published it.',
  ],
];

/** The program with one mistake of each kind, and what is wrong with it. */
function spoil(good, x, r) {
  let text = good;
  const said = [];
  let setup = false;
  const take = (list) => {
    const l = [...list];
    while (l.length) {
      const [one] = l.splice(Math.floor(r() * l.length), 1);
      if (!one) {
        setup = true;
        return `\`setup.py\` named the file \`${x.guard}s\`. It is called \`${x.guard}\`.`;
      }
      const [a, b, why, more] = one(text, x);
      if (!text.includes(a) || (more && !text.includes(more[0]))) continue;
      text = text.replace(a, b);
      if (more) text = text.replace(...more);
      return why;
    }
    throw new Error('no mistake fits');
  };
  // The silent one first, because it changes the most.
  const c = take(SILENT);
  const b = take(RUN);
  said.push(take(START), b, c);
  return { text, said, setup };
}

export function repair(o) {
  const x = world(o);
  const { c, sensor, guard, topic, out, param, limit } = x;
  const good = guardCode(x);
  const { text, said, setup } = spoil(good, x, o.r);
  const dir = `~/ros2_ws/src/${x.pkg}`;
  const has = { ws: x.ws };
  const change = `ros2 param set /${guard} ${param} ${F(x.other)}`;
  return {
    title: c.title,
    terms: 3,
    open: `${dir}/${x.pkg}/${guard}.py`,
    broken: text,
    report: `${c.story}

Somebody has written the program for it, and it does not work. It is \`${guard}\` in the package \`${x.pkg}\`, in the workspace \`~/ros2_ws\`. The sensor is all right: \`ros2 run ${x.sim} ${sensor}\` publishes ${c.sensor[2]} on \`${topic}\`, with the type \`${x.type}\`.

This is what \`${guard}\` should do: it ${judging(x)}.

**There are three mistakes in it.** The first one keeps it from starting. The second one stops it when a message arrives. The third one makes no noise at all.`,
    setup(s) {
      sensorPackage(s, x);
      pyPackage(s, x.pkg, {
        built: false,
        files: { [`${guard}.py`]: text },
        entries: [[guard, setup ? `${guard}s` : guard]],
        deps: x.uses,
      });
    },
    steps: [
      {
        t: 'Find the three mistakes',
        md: `Build it and start it, next to the sensor. Read the **last line** of every error, and then the lowest line with your own file. With \`colcon build --symlink-install\` you build only once: after each change, you just start the program again.`,
        begin: (s) => watch(s, x),
        goals: [
          `\`${guard}\` starts, and it goes on when messages arrive`,
          `It publishes the right answer on \`${out}\` for every message`,
          `You have changed \`${param}\` while it was running, and it judged differently`,
        ],
        checks: [
          { ok: (s) => !!s.python(`/${guard}`) && s.flows(topic, `/${guard}`) },
          { ok: (s) => guardOk(s) },
          { ok: (s) => followed(s, limit) },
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
            () =>
              followed(s, limit)
                ? null
                : `Now change the limit while the guard runs: \`${change}\`. If nothing changes, where does the program read it?`,
            () => (provoked(s) ? null : handGap(s, x)),
            'Everything works. Give it a few seconds.',
          ),
        hints: [
          `Three terminals: one for \`ros2 run ${x.sim} ${sensor}\`, one for \`ros2 run ${x.pkg} ${guard}\`, and one to look around.`,
          `The fields of the message: \`ros2 interface show ${x.type}\`.`,
          `The silent mistake: compare \`ros2 node info /${guard}\` with the question, and look at \`ros2 topic echo ${out}\`. Do the answers fit the messages?`,
          `Is the limit read when it is needed? \`${change}\` has to change the answers at once.`,
        ],
        seq: [
          {
            ...file(`${dir}/${x.pkg}/${guard}.py`, good),
            why: `**What was wrong?** ${said.map((t, i) => `**${i + 1}.** ${t}`).join(' ')}`,
          },
          ...(setup
            ? [
                {
                  ...file(`${dir}/setup.py`, setupPy(x.pkg, [[guard, guard]])),
                  why: '**And the line that names the file:**',
                },
              ]
            : []),
          key(1, `ros2 run ${x.sim} ${sensor}`),
          key(2, 'colcon build --symlink-install'),
          key(2, 'source install/setup.bash'),
          key(2, `ros2 run ${x.pkg} ${guard}`),
          key(3, change),
        ],
      },
    ],
    debrief: `**What was wrong?**

${said.map((t, i) => `${i + 1}. ${t}`).join('\n')}

**Which mistake costs the most time?** The one without a message. The program runs, and only the answers are missing or wrong. So look at what comes in and what goes out: \`ros2 node info\`, \`ros2 topic info\` and \`ros2 topic echo\`.

**How do you read a long error?** From the bottom. The last line says what happened. Then go up to the lowest line with your own file: there it happened. The lines from \`/opt/ros\` only show the way through \`rclpy\`.

**Why fix one mistake at a time?** Every start shows only the first problem. If you change three things at once, you do not know which one has helped.`,
  };
}
