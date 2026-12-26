// "Repair a program": somebody has written it already, with three mistakes that people really make.
// Most questions are about the guard of "Listen, decide, tell": one mistake keeps it from starting, one stops
// it when a message arrives, and one makes no noise at all. Every third question is about a server and its client.
import { alive, first, gap, wrongTopic } from '../tutor.js';
import { ifacePackage, pyPackage, rc, setupPy } from '../ws.js';
import { service } from './ask.js';
import { F, cls } from './code.js';
import { file, key } from './common.js';
import { guardCode, judging, sensorPackage, world } from './system.js';
import { followed, guardGap, guardOk, handGap, otherLimit, provoked, watch } from './watch.js';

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

/** Puts one mistake of a list into a program: { text, why }, or { setup, why } for the line in setup.py. */
function take(list, text, x, r) {
  const l = [...list];
  while (l.length) {
    const [one] = l.splice(Math.floor(r() * l.length), 1);
    if (!one)
      return {
        text,
        setup: true,
        why: `\`setup.py\` named the file \`${x.guard}s\`. It is called \`${x.guard}\`.`,
      };
    const [a, b, why, more] = one(text, x);
    if (!text.includes(a) || (more && !text.includes(more[0]))) continue;
    const bad = text.replace(a, b);
    return { text: more ? bad.replace(...more) : bad, why };
  }
  throw new Error('no mistake fits');
}
/** The guard with one mistake of each kind, and what is wrong with it. */
function spoil(good, x, r) {
  // The silent one first, because it changes the most.
  const c = take(SILENT, good, x, r);
  const b = take(RUN, c.text, x, r);
  const a = take(START, b.text, x, r);
  return { text: a.text, said: [a.why, b.why, c.why], setup: a.setup };
}
const wrong = (said) => said.map((t, i) => `**${i + 1}.** ${t}`).join(' ');
const listed = (said) => `**What was wrong?**\n\n${said.map((t, i) => `${i + 1}. ${t}`).join('\n')}`;
const READ = `**How do you read a long error?** From the bottom. The last line says what happened. Then go up to the lowest line with your own file: there it happened. The lines from \`/opt/ros\` only show the way through \`rclpy\`.

**Why fix one mistake at a time?** Every start shows only the first problem. If you change three things at once, you do not know which one has helped.`;

// ---- a server and its client ----
export const SERVER_START = [
  () => [
    'def on_request(self, request, response):',
    'def on_request(self, request, response)',
    'The line `def on_request(...)` had no colon at the end.',
  ],
  () => ['    rclpy.init()\n', '', '`main()` made a node before it called `rclpy.init()`.'],
  (t, x) => [
    `super().__init__('${x.c.server}')`,
    'super().__init__()',
    `The server had no name. It goes into \`super().__init__('${x.c.server}')\`.`,
  ],
  (t, x) => [
    `create_service(${x.c.srv}, '${x.name}'`,
    `create_service('${x.name}', ${x.c.srv}`,
    'The arguments of `create_service()` were in the wrong order. First comes the type, then the name.',
  ],
  () => [
    'self.on_request)',
    'self.on_request())',
    'The server got `self.on_request()`. With the parentheses, the function is called at once. ROS needs the function itself.',
  ],
  (t, x) => [
    `from ${x.faces}.srv import`,
    `from ${x.faces}.msg import`,
    `The type of a service is in \`${x.faces}.srv\` and not in \`.msg\`.`,
  ],
];
const answer = (x) => x.c.answer[0].split(' ')[1];
const question = (x) => x.c.ask[0].split(' ')[1];
export const SERVER_RUN = [
  () => [
    '        return response\n',
    '',
    'The callback filled in the response, but never returned it. ROS only says `TypeError` about that.',
  ],
  () => [
    'def on_request(self, request, response):',
    'def on_request(self, request):',
    'The callback had no parameter for the response. ROS calls it with the question and with an empty answer.',
  ],
  (t, x) => [
    `response.${answer(x)}`,
    `response.${nearly(answer(x))}`,
    `The response has no field \`${nearly(answer(x))}\`. It is called \`${answer(x)}\`, as \`ros2 interface show\` says.`,
  ],
  (t, x) => [
    `request.${question(x)}`,
    `request.${nearly(question(x))}`,
    `The request has no field \`${nearly(question(x))}\`. It is called \`${question(x)}\`, as \`ros2 interface show\` says.`,
  ],
];
export const CLIENT = [
  () => [
    '    rclpy.spin_until_future_complete(node, future)\n',
    '',
    'The client did not wait for the answer. Right after `call_async()`, the future is still empty.',
  ],
  () => [
    'float(sys.argv[1])',
    'sys.argv[1]',
    'What is typed in the terminal is text. `float(sys.argv[1])` makes a number of it.',
  ],
  (t, x) => [
    `'${x.name}'`,
    `'${nearly(x.name)}'`,
    `The client asked for \`${nearly(x.name)}\`. The service is called \`${x.name}\`. So it waited forever, without an error.`,
  ],
  (t, x) => [
    `${x.c.srv}.Request()`,
    `${x.c.srv}()`,
    `A service type has two parts, and the client has to send the first one: \`${x.c.srv}.Request()\`.`,
  ],
  () => [
    'rclpy.spin_until_future_complete(node, future)',
    'rclpy.spin(node)',
    '`rclpy.spin(node)` never ends. `spin_until_future_complete()` waits for one answer, and then the program goes on.',
  ],
];
function office(o) {
  const v = service(o, '~/ros2_ws');
  const { c, name, type, programs, gaps } = v;
  const x = Object.assign(v.x, { name });
  const { server, client } = c;
  const { pkg, faces } = x;
  // Two mistakes in the server, and one in the client.
  const b = take(SERVER_RUN, programs[server], x, o.r);
  const a = take(SERVER_START, b.text, x, o.r);
  const d = take(CLIENT, programs[client], x, o.r);
  const said = [a.why, b.why, d.why];
  const at = (f) => `~/ros2_ws/src/${pkg}/${pkg}/${f}.py`;
  const has = { ws: x.ws };
  return {
    title: c.title,
    terms: 3,
    open: at(server),
    broken: `${a.text}\n\n# ---- ${client}.py ----\n${d.text}`,
    report: `${c.story}

Somebody has written both programs for it, and they do not work. They are in the package \`${pkg}\`, in the workspace \`~/ros2_ws\`:

**\`${server}\`** should offer the service \`${name}\` with the type \`${type}\`. These are the rules:

${c.rules}

**\`${client}\`** should ask it, print the answer, and end. It takes ${c.args} from the command line, for example: \`ros2 run ${pkg} ${client} ${c.example}\`.

**There are three mistakes in them.** The first one keeps the server from starting. The second one stops it when somebody asks. The third one is in the client.`,
    setup(s) {
      ifacePackage(s, faces, { [x.file]: v.text }, { deps: x.deps });
      pyPackage(s, pkg, {
        built: false,
        files: { [`${server}.py`]: a.text, [`${client}.py`]: d.text },
        entries: [server, client].map((e) => [e, e]),
        deps: x.uses,
      });
      rc(s);
    },
    steps: [
      {
        t: 'Find the three mistakes',
        md: 'Build the package and start the server. When it runs, ask it with `ros2 service call`, and only then try the client. With `colcon build --symlink-install` you build only once: after each change, you just start the program again.',
        begin: v.listen,
        goals: [
          `\`${server}\` offers \`${name}\`, and it goes on when somebody asks`,
          'Its answers are right, even for difficult questions',
          `\`${client}\` prints the right answer, and ends`,
        ],
        checks: [
          { ok: (s) => !!v.offered(s) && s.s.asked.length > 0 },
          { ok: (s) => v.answersOk(s) },
          { ok: (s) => v.clientOk(s) },
        ],
        look: (s) =>
          first(
            () => gap(s, pkg, [server], has),
            () => alive(s, pkg, server),
            () => gaps.offer(s),
            () => gaps.answers(s),
            () => gaps.call(s),
            () => gap(s, pkg, [client], has),
            () => gaps.client(s),
            'Everything works. Give it a few seconds.',
          ),
        hints: [
          `Start with the server: \`colcon build --symlink-install\`, \`source install/setup.bash\`, \`ros2 run ${pkg} ${server}\`.`,
          `The fields of the question and of the answer: \`ros2 interface show ${type}\`.`,
          `Ask by hand: \`${v.question}\`. If the server dies at that moment, its terminal says why.`,
          `The client gets its values as text, and it has to wait until the answer is there. \`ros2 service list\` shows how the service is really called.`,
        ],
        seq: [
          { ...file(at(server), programs[server]), why: `**What was wrong?** ${wrong(said)}` },
          { ...file(at(client), programs[client]), why: '**And the client:**' },
          key(1, 'colcon build --symlink-install'),
          key(1, 'source install/setup.bash'),
          key(1, `ros2 run ${pkg} ${server}`),
          key(2, 'source ~/ros2_ws/install/setup.bash'),
          key(2, v.question),
          key(2, `ros2 run ${pkg} ${client} ${c.example}`),
        ],
      },
    ],
    debrief: `${listed(said)}

**Why try the server alone first?** If \`ros2 service call\` gets the right answer, the server is finished. Every mistake that is left can only be in the client.

${READ}`,
  };
}

export const repair = (o) => (o.no % 3 ? guarded(o) : office(o));

function guarded(o) {
  const x = world(o);
  const { c, sensor, guard, topic, out, param, limit } = x;
  const good = guardCode(x);
  const { text, said, setup } = spoil(good, x, o.r);
  const dir = `~/ros2_ws/src/${x.pkg}`;
  const has = { ws: x.ws };
  const change = (v = x.other) => `ros2 param set /${guard} ${param} ${F(v)}`;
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
                : `Now change the limit while the guard runs: \`${change(otherLimit(s, x))}\`. If nothing changes, where does the program read it?`,
            () => (provoked(s) ? null : handGap(s, x)),
            'Everything works. Give it a few seconds.',
          ),
        hints: [
          `Three terminals: one for \`ros2 run ${x.sim} ${sensor}\`, one for \`ros2 run ${x.pkg} ${guard}\`, and one to look around.`,
          `The fields of the message: \`ros2 interface show ${x.type}\`.`,
          `The silent mistake: compare \`ros2 node info /${guard}\` with the question, and look at \`ros2 topic echo ${out}\`. Do the answers fit the messages?`,
          `Is the limit read when it is needed? \`${change()}\` has to change the answers at once.`,
        ],
        seq: [
          {
            ...file(`${dir}/${x.pkg}/${guard}.py`, good),
            why: `**What was wrong?** ${wrong(said)}`,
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
          key(3, change()),
        ],
      },
    ],
    debrief: `${listed(said)}

**Which mistake costs the most time?** The one without a message. The program runs, and only the answers are missing or wrong. So look at what comes in and what goes out: \`ros2 node info\`, \`ros2 topic info\` and \`ros2 topic echo\`.

${READ}`,
  };
}
