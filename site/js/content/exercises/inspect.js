// A system that somebody else has written, and that is running already. With commands only, find out
// how it is built, and what is wrong with it.
import { ifaceInstall, ifaceSource, pyInstall, pySource, rc } from '../ws.js';
import { F, program } from './code.js';
import { names } from './common.js';
import { guardCode, sensorCode, table } from './system.js';

const TEXT = 'std_msgs/msg/String';
const number = (v) =>
  Number(
    String(v)
      .trim()
      .replace(',', '.')
      .replace(/[^\d.+-].*$/, ''),
  );
/** Compares names without minding the slash in front, quotes, or blanks. */
const same = (v, want) =>
  String(v)
    .trim()
    .replace(/^["'`]|["'`]$/g, '')
    .replace(/^\//, '')
    .replace(/\/$/, '') === want.replace(/^\//, '');

export function inspect(o) {
  const x = names(o.scene, o);
  const { c, pkg, faces, sensor, guard, logger, topic, out, param, limit, hz, who } = x;
  const { pick, r } = o;
  const fault = pick(['deaf', 'twice', 'typo']);
  const extra = 'black_box';
  const wrongOut = `${out.slice(0, -1)}s${out.at(-1)}`; // one letter too many
  const next = Math.round(limit * (c.over ? 0.8 : 1.2) * 100) / 100;
  const quality = 'from rclpy.qos import qos_profile_sensor_data';
  const best = (text) =>
    fault === 'deaf'
      ? text
          .replace('from rclpy.node import Node\n', `from rclpy.node import Node\n${quality}\n`)
          .replace(`'${topic}', 10)`, `'${topic}', qos_profile_sensor_data)`)
          .replace(
            `'${topic}', self.on_message, 10)`,
            `'${topic}', self.on_message, qos_profile_sensor_data)`,
          )
      : text;
  const listener = (name, from, what) =>
    program({
      name,
      imports: ['from std_msgs.msg import String'],
      init: ["self.status = ''", `self.create_subscription(String, '${from}', self.on_status, 10)`],
      methods: [['on_status(self, msg)', [`self.status = msg.data  # ${what}`]]],
    });
  const files = {
    [`${sensor}.py`]: best(sensorCode(x)),
    [`${guard}.py`]: best(guardCode(x)).replace('        self.get_logger().info(status.data)\n', ''),
    [`${logger}.py`]: listener(logger, fault === 'typo' ? wrongOut : out, 'for the display'),
    ...(fault === 'deaf'
      ? {
          [`${extra}.py`]: program({
            name: extra,
            imports: [`from ${faces}.msg import ${c.msg}`],
            init: ['self.values = []', `self.create_subscription(${c.msg}, '${topic}', self.on_message, 10)`],
            methods: [['on_message(self, msg)', ['self.values.append(msg)']]],
          }),
        }
      : {}),
  };
  const exes = Object.keys(files).map((f) => f.replace('.py', ''));
  const running = fault === 'twice' ? [...exes, guard] : exes;
  const nodes = [...new Set(running)];

  const FAULT = {
    deaf: [
      {
        q: `One node wants the messages of \`${topic}\`, and gets none of them. Which node is it?`,
        ok: (v) => same(v, extra),
        a: `/${extra}`,
        how: `ros2 topic info ${topic} --verbose`,
        seen: new RegExp(`Node name: ${extra}[^]*Reliability: RELIABLE`),
        hint: `Compare the QoS of the publisher with the QoS of every subscription: \`ros2 topic info ${topic} --verbose\`. \`ros2 doctor\` sees such things, too.`,
      },
      {
        q: 'Which setting does not fit there?',
        choice: ['Reliability', 'Durability', 'History', 'Liveliness'],
        ok: (v) => v === 'Reliability',
        a: 'Reliability',
        how: 'ros2 doctor --report',
        seen: /Best effort publisher and reliable subscription/,
        hint: 'The publisher promises less than the subscription asks for. Look for the line that is different.',
      },
    ],
    twice: [
      {
        q: 'Somebody has started a program twice. What is the name that two nodes have now?',
        ok: (v) => same(v, guard),
        a: `/${guard}`,
        how: 'ros2 node list',
        seen: new RegExp(`/${guard}\n(/\\w+\n)*/${guard}\n`),
        hint: '`ros2 node list` shows such a name twice, and warns about it.',
      },
      {
        q: `How many publishers does \`${out}\` have because of that?`,
        ok: (v) => number(v) === 2,
        a: '2',
        how: `ros2 topic info ${out}`,
        seen: /Publisher count: 2/,
        hint: `\`ros2 topic info ${out}\` counts both sides.`,
      },
    ],
    typo: [
      {
        q: 'One topic has a listener, but nobody publishes on it. Which topic is it?',
        ok: (v) => same(v, wrongOut),
        a: wrongOut,
        how: 'ros2 topic list -v',
        seen: new RegExp(`Subscribed topics:[^]*${wrongOut} `),
        hint: '`ros2 topic list -v` has two lists: published topics and subscribed topics. A topic that is only in the second one gets nothing. Look at every letter.',
      },
      {
        q: 'Which node listens there?',
        ok: (v) => same(v, logger),
        a: `/${logger}`,
        how: `ros2 topic info ${wrongOut} --verbose`,
        seen: `Node name: ${logger}`,
        hint: `\`ros2 topic info ${wrongOut} --verbose\` names it.`,
      },
    ],
  }[fault];

  const sheet = [
    {
      q: 'How many nodes are running?',
      ok: (v) => number(v) === running.length,
      a: String(running.length),
      how: 'ros2 node list',
      seen: `/${sensor}`,
      hint: '`ros2 node list` shows one on each line. A name that is there twice counts twice.',
    },
    {
      q: `Which node publishes on \`${topic}\`?`,
      ok: (v) => same(v, sensor),
      a: `/${sensor}`,
      how: `ros2 topic info ${topic} --verbose`,
      seen: `Node name: ${sensor}`,
      hint: `\`ros2 topic info ${topic} --verbose\` names every node at both ends.`,
    },
    r.pick([
      {
        q: `What type do the messages on \`${topic}\` have?`,
        ok: (v) => same(String(v).replace(/^(\w+)\/(\w+)$/, '$1/msg/$2'), x.type),
        a: x.type,
        how: `ros2 topic type ${topic}`,
        seen: x.type,
        hint: `\`ros2 topic type ${topic}\`, or \`ros2 topic list -t\` for all of them.`,
      },
      {
        q: `What type do the messages on \`${out}\` have?`,
        ok: (v) => same(String(v).replace(/^(\w+)\/(\w+)$/, '$1/msg/$2'), TEXT),
        a: TEXT,
        how: 'ros2 topic list -t',
        seen: `${out} [${TEXT}]`,
        hint: `\`ros2 topic type ${out}\`, or \`ros2 topic list -t\` for all of them.`,
      },
    ]),
    {
      q: `What does the field \`${x.name[0]}\` say in the messages on \`${topic}\`?`,
      ok: (v) => same(v, who),
      a: who,
      how: `ros2 topic echo --once ${topic}`,
      seen: `${x.name[0]}: ${who}`,
      hint: `\`ros2 topic echo --once ${topic}\` shows one message.`,
    },
    {
      q: `How many messages arrive on \`${topic}\` each second?`,
      ok: (v) => Math.abs(number(v) - hz) <= hz * 0.12,
      a: String(hz),
      how: `timeout 4 ros2 topic hz ${topic}`,
      seen: /average rate: \d/,
      hint: `\`ros2 topic hz ${topic}\` measures it. Stop it with Ctrl+C.`,
    },
    {
      q: `What is the value of the parameter \`${param}\` of \`/${guard}\`?`,
      ok: (v) => Math.abs(number(v) - limit) < 1e-6,
      a: F(limit),
      how: `ros2 param get /${guard} ${param}`,
      seen: `Double value is: ${F(limit)}`,
      hint: `\`ros2 param get /${guard} ${param}\`. \`ros2 param list\` shows all names.`,
    },
    {
      q: `In which folder is the package \`${pkg}\` installed?`,
      ok: (v) => same(String(v).trim().replace(/^~/, '/home/kit'), `/home/kit/ros2_ws/install/${pkg}`),
      a: `/home/kit/ros2_ws/install/${pkg}`,
      how: `ros2 pkg prefix ${pkg}`,
      seen: `/home/kit/ros2_ws/install/${pkg}`,
      hint: `\`ros2 pkg prefix ${pkg}\` prints it.`,
    },
    {
      q: `How many programs can be started from the package \`${pkg}\`?`,
      ok: (v) => number(v) === exes.length,
      a: String(exes.length),
      how: `ros2 pkg executables ${pkg}`,
      seen: `${pkg} ${sensor}`,
      hint: `\`ros2 pkg executables ${pkg}\` lists them.`,
    },
    ...FAULT,
    {
      q: `Set \`${param}\` to \`${F(next)}\` while everything runs.`,
      check: (s) => [...s.g.nodes].some((n) => n.fq === `/${guard}` && Math.abs(n.get(param) - next) < 1e-9),
      how: `ros2 param set /${guard} ${param} ${F(next)}`,
      seen: /Set parameter successful/,
      hint: `\`ros2 param set /${guard} ${param} ${F(next)}\``,
    },
  ];
  const listens = (n) => (fault === 'typo' && n === logger ? [] : [n]);
  return {
    title: c.title,
    terms: 2,
    py: true,
    views: ['log'],
    tabs: ['log', 'plot'],
    report: `${c.story}

The software for it is running already. A colleague wrote it, and is on holiday now. You have only a terminal: no source code, and no picture. Find out how the system is built, and what is wrong with it, before the robot may start. Every command that you need begins with \`ros2\`.`,
    async setup(s) {
      const defs = { [x.file]: `${x.lines.join('\n')}\n` };
      const how = { files, entries: exes.map((e) => [e, e]), deps: ['rclpy', 'std_msgs', faces] };
      ifaceSource(s, faces, defs, { deps: x.deps });
      ifaceInstall(s, faces, defs);
      pySource(s, pkg, how);
      pyInstall(s, pkg, how);
      s.fs.rm('/home/kit/ros2_ws/src', { recursive: true });
      s.fs.mkdir('/home/kit/ros2_ws/src', { parents: true });
      rc(s, { cd: false });
    },
    async ready(s) {
      for (const e of running) await s.background(`ros2 run ${pkg} ${e}`, { wait: 300 });
    },
    steps: [
      {
        t: 'Your report',
        md: 'Answer the questions in any order. An answer is checked when you press Enter or leave the field.',
        sheet,
        goals: [],
        hints: [],
        seq: [],
      },
      table(
        nodes,
        [
          [topic, x.type, [sensor], [guard, ...(fault === 'deaf' ? [extra] : [])]],
          [out, TEXT, [guard], listens(logger)],
          ...(fault === 'typo' ? [[wrongOut, TEXT, [], [logger]]] : []),
        ],
        fault === 'deaf' ? 'A node that is connected with a wrong QoS still counts as a receiver here.' : '',
      ),
    ],
    debrief: {
      deaf: `**Why did \`${extra}\` get nothing?** It asked for \`RELIABLE\`, and the sensor offers only \`BEST_EFFORT\`. A subscription may ask for less than the publisher offers, never for more.

**What would you see in the terminal of that node?** A warning about an "incompatible QoS" when it starts. Many people overlook it, because the program goes on.`,
      twice: `**Why is the same name twice a problem?** Commands such as \`ros2 param set\` cannot say which of the two they mean. Both guards answer on the same topic, and with different limits they would contradict each other.

**How does it happen?** Somebody starts a launch file twice, or an old terminal is still open. Look with \`ros2 node list\` before you start something.`,
      typo: `**Why did nobody notice the wrong name?** For ROS, a topic with another name is simply another topic. Nothing is wrong with it, it is only empty.

**How do you find it quickly?** \`ros2 topic list -v\` shows topics that have a listener and no sender. A remapping, \`--ros-args -r old:=new\`, repairs it without changing the program.`,
    }[fault].concat(`

**Which three commands tell the most?** \`ros2 node info\` for one node, \`ros2 topic info --verbose\` for one connection, and \`ros2 doctor --report\` for everything at once.`),
  };
}
