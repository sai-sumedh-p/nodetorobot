// Harder than an exam: a guard whose stop stays until somebody resets it, that notices a silent
// sensor, that tells its status to nodes which start later, and one launch file for everything.
import { alive, base, first, gap, inCpp, packageOf, wrongTopic } from '../tutor.js';
import { ifacePackage, pyPackage, rc } from '../ws.js';
import { F, program } from './code.js';
import { file, key, names, writePrograms } from './common.js';
import { table } from './system.js';
import { dependsGap, dependsOk } from './watch.js';

const TEXT = 'std_msgs/msg/String';
const SILENT = 'NO DATA';
const insert = (path, from, add) => ({
  edit: path,
  from,
  to: `${from}\n${add}`,
  add: `${add}\n`,
  shown: false,
});

/** The sensor that is there already. Its parameter `mode` lets it misbehave. */
const simulator = ({ c, faces, topic, sensor, name }) => {
  const calm = c.calm ?? (c.over ? -1 : 1);
  const wild = c.wild ?? (c.over ? 1 : -1);
  return program({
    name: sensor,
    imports: [
      'import math',
      `from ${faces}.msg import ${c.msg}`,
      'from rclpy.qos import qos_profile_sensor_data',
    ],
    init: [
      "self.declare_parameter('mode', 'normal')  # normal, trouble or silent",
      `self.pub = self.create_publisher(${c.msg}, '${topic}', qos_profile_sensor_data)`,
      'self.create_timer(0.1, self.tick)',
      'self.n = 0',
    ],
    methods: [
      [
        'tick(self)',
        [
          "mode = self.get_parameter('mode').value",
          "if mode == 'silent':",
          '    return',
          'self.n += 1',
          `wave = ${F(wild)} if mode == 'trouble' else ${F(calm)}`,
          'wave += 0.1 * math.sin(self.n / 5)',
          `msg = ${c.msg}()`,
          `msg.${name[0]} = '${name[1]}'`,
          ...c.fill,
          'self.pub.publish(msg)',
        ],
      ],
    ],
  });
};

export function hard(o) {
  const x = names(o.scene, o);
  const { c, faces, sensor, guard, logger, topic, out, param, limit } = x;
  const [good, bad] = c.words;
  const ws = '~/ros2_ws';
  const sim = `${c.id}_sim`;
  const reset = `/${c.id}/reset`;
  const nodes = [sensor, guard, logger];
  Object.assign(x, { ws, uses: ['rclpy', 'std_msgs', 'std_srvs', faces] });
  const { pkg } = x;
  const src = `${ws}/src/${pkg}`;
  const has = { ws, both: true };

  /** Follows what the sensor sends, what the guard says, and how it answers a reset. */
  const listen = (s) => {
    const h = (s.s.hard = {
      last: null,
      bad: false,
      fine: null,
      status: null,
      seen: new Set(),
      logged: new Set(),
    });
    s.g.tap(topic, (m, p) => {
      if (p.node.fq !== `/${sensor}`) return;
      const lim = s.param(`/${guard}`, param);
      h.bad = typeof lim === 'number' && x.judge(m, lim);
      if (h.bad) h.fine = null;
      else h.fine ??= s.now;
      h.last = s.now;
      if (h.doubt && s.now - h.doubt > 500) h.woke = true;
    });
    s.g.tap(out, (m, p) => {
      if (p.node.fq !== `/${guard}`) return;
      const pid = p.node.proc?.pid;
      // A guard that was started again gets a new chance.
      if (h.pid !== pid) Object.assign(h, { pid, status: null, woke: false, doubt: null, easy: false });
      const was = h.status;
      h.status = { t: s.now, text: m.data };
      h.seen.add([good, bad, SILENT].find((w) => m.data.startsWith(w)) || m.data);
      // Back to normal: was that a reset? The answer of the service may come a moment later.
      if (m.data.startsWith(good) && was && !was.text.startsWith(good) && !(s.now - h.yes < 400))
        h.doubt = s.now;
      if (m.data.startsWith(SILENT) && h.last !== null) h.wait = s.now - h.last;
    });
    s.g.on('reply', ({ server, res }) => {
      if (server.name !== reset) return;
      const trouble = h.bad || h.last === null || s.now - h.last > 900;
      if (res.success) {
        h.yes = s.now;
        if (s.now - h.doubt < 500) h.doubt = null;
      }
      if (trouble && res.success) h.easy = true;
      else if (trouble) h.refused = true;
      else if (res.success) h.accepted = true;
    });
    s.g.tap('/rosout', (m) => {
      if (m.name === logger) for (const w of [good, bad, SILENT]) if (m.msg.includes(w)) h.logged.add(w);
    });
  };
  const H = (s) => s.s.hard;
  /** The guard went back to normal, and nobody had asked it to. */
  const woke = (s) => !!H(s).woke;
  const says = (s, w) => !!H(s).status?.text.startsWith(w);
  const launched = (s) =>
    s
      .progs({ all: true })
      .some((e) => new RegExp(`^ros2 launch ${pkg} safety\\.launch\\.py`).test(e.line) && e.code === null) &&
    nodes.every((n) => s.node(`/${n}`));
  const kept = (s) =>
    s.pubs(out).some((p) => p.node.fq === `/${guard}` && p.qos.durability === 'transient_local');
  const keptToo = (s) =>
    s.subs(out).some((p) => p.node.fq === `/${logger}` && p.qos.durability === 'transient_local');
  /** The stop is still there, although the values have been fine again for a second. */
  const stays = (s) => {
    const h = H(s);
    if (says(s, bad) && !h.bad && h.fine !== null && s.now - h.fine > 1000 && s.now - h.last < 500)
      h.stayed = true;
    return !!h.stayed;
  };
  const silentOk = (s) => H(s).wait > 850 && H(s).wait < 1800;
  const mode = (m) => `\`ros2 param set /${sensor} mode ${m}\``;
  const callReset = `ros2 service call ${reset} std_srvs/srv/Trigger`;
  const config = `${guard}:\n  ros__parameters:\n    ${param}: ${F(limit)}\n    timeout: 1.0\n`;

  return {
    title: c.title,
    terms: 3,
    report: `${c.story}

The message type and the sensor are there already, in the workspace \`${ws}\`. The program \`${sensor}\` of the package \`${sim}\` publishes \`${x.type}\` on \`${topic}\`. Its parameter \`mode\` is \`normal\`, \`trouble\` or \`silent\`, so you can test everything that may go wrong.

Write the package \`${pkg}\`:

1. **\`${guard}\`** calculates ${c.calc}. Its status is one of three texts: \`${good}\`, or \`${bad}\` if the result is ${c.over ? 'above' : 'below'} the parameter \`${param}\`, or \`${SILENT}\` if no message has arrived for more seconds than the parameter \`timeout\`.
2. A stop stays. After \`${bad}\` or \`${SILENT}\`, the status becomes \`${good}\` again only when somebody calls the service \`${reset}\`, a \`std_srvs/srv/Trigger\`. As long as there is a problem, the guard refuses: \`success\` is false.
3. The guard publishes the status on \`${out}\` as a \`${TEXT}\`, but only when it changes. A node that starts later still gets the latest status at once.
4. **\`${logger}\`** listens to the status and logs every change.
5. \`ros2 launch ${pkg} safety.launch.py\` starts all three programs. The guard takes its parameters from the file \`config/safety.yaml\`: \`${param}\` is ${F(limit)}, and \`timeout\` is 1.0.`,
    setup(s) {
      ifacePackage(s, faces, { [x.file]: `${x.lines.join('\n')}\n` }, { deps: x.deps });
      pyPackage(s, sim, {
        files: { [`${sensor}.py`]: simulator(x) },
        entries: [[sensor, sensor]],
        deps: ['rclpy', faces],
      });
      rc(s);
    },
    steps: [
      {
        t: 'Build the safety system',
        md: `First find out how the sensor sends: \`ros2 run ${sim} ${sensor}\`, then \`ros2 topic info ${topic} --verbose\`. Then write the guard, and make it better step by step.`,
        begin: listen,
        goals: [
          `\`ros2 launch ${pkg} safety.launch.py\` starts all three nodes`,
          'The guard gets its two parameters from `config/safety.yaml`',
          `The guard hears the sensor, and says \`${good}\``,
          'A node that starts later gets the latest status at once',
          `In the mode \`trouble\`, the status becomes \`${bad}\`. It stays, although the values are fine again`,
          'The guard refuses a reset during a problem, and accepts it afterwards',
          `When the sensor is silent, the status becomes \`${SILENT}\` after about a second`,
          `\`${logger}\` has written down all three texts`,
          `\`package.xml\` of \`${pkg}\` names every package that your programs use`,
        ],
        checks: [
          { ok: launched },
          {
            ok: (s) => {
              const k = packageOf(s, pkg);
              const f = k && `${k.ws}/install/${pkg}/share/${pkg}/config/safety.yaml`;
              return (
                !!f &&
                s.fs.isFile(f) &&
                launched(s) &&
                s.param(`/${guard}`, param) === limit &&
                s.param(`/${guard}`, 'timeout') === 1
              );
            },
          },
          { ok: (s) => s.flows(topic, `/${guard}`) && says(s, good) },
          { ok: (s) => kept(s) && keptToo(s) && !!H(s).status },
          { ok: stays },
          { ok: (s) => !!H(s).refused && !!H(s).accepted && !woke(s) && !H(s).easy && !H(s).doubt },
          { ok: silentOk },
          { ok: (s) => [good, bad, SILENT].every((w) => H(s).logged.has(w)) },
          { ok: (s) => dependsOk(s, pkg) && nodes.every((n) => s.node(`/${n}`)) },
        ],
        look: (s) =>
          first(
            () => gap(s, pkg, [guard], has),
            () => gap(s, pkg, [logger], has),
            () => {
              if (nodes.every((n) => s.node(`/${n}`))) return null;
              const k = packageOf(s, pkg);
              const f = s.fs.files(k.dir).find((p) => base(p) === 'safety.launch.py');
              const cpp = inCpp(s, pkg);
              const setup = s.fs.read(`${k.dir}/${cpp ? 'CMakeLists.txt' : 'setup.py'}`);
              if (!f) {
                const e = s.node(`/${guard}`) ? null : alive(s, pkg, guard);
                return s.node(`/${guard}`) || !s.log.some((l) => l.line.includes(`ros2 run ${pkg} ${guard}`))
                  ? `Both programs can be built. Now write the launch file: \`${src}/launch/safety.launch.py\`.`
                  : e;
              }
              if (!/launch/.test(setup) || !/config/.test(setup))
                return cpp
                  ? '`CMakeLists.txt` does not install the launch file and the settings yet. It needs one more line above `ament_package()`: `install(DIRECTORY launch config DESTINATION share/${PROJECT_NAME})`.'
                  : `\`setup.py\` does not install the launch file and the settings yet. It needs two lines in \`data_files\`: \`('share/' + package_name + '/launch', glob('launch/*.launch.py')),\` and \`('share/' + package_name + '/config', glob('config/*.yaml')),\`, and \`from glob import glob\` at the top.`;
              if (!s.fs.isFile(`${k.ws}/install/${pkg}/share/${pkg}/launch/safety.launch.py`))
                return 'The launch file is not installed yet. Run `colcon build` again.';
              const r = s.log.filter((l) => l.line.includes(`ros2 launch ${pkg}`)).at(-1);
              return !r
                ? `Now start everything: \`source install/setup.bash\`, then \`ros2 launch ${pkg} safety.launch.py\`.`
                : `Not all three nodes are running. Missing: ${nodes
                    .filter((n) => !s.node(`/${n}`))
                    .map((n) => `\`${n}\``)
                    .join(', ')}. Read what the launch has printed.`;
            },
            () => wrongTopic(s, `/${guard}`, topic, 'subs'),
            () => wrongTopic(s, `/${guard}`, out, 'pubs'),
            () =>
              s.flows(topic, `/${guard}`)
                ? null
                : `\`${guard}\` does not get the messages of the sensor. Look at both ends with \`ros2 topic info ${topic} --verbose\`: the sensor sends BEST_EFFORT. Use \`qos_profile_sensor_data\` for the subscription.`,
            () =>
              [param, 'timeout'].every((p) => s.node(`/${guard}`).params.has(p))
                ? s.param(`/${guard}`, param) === limit && s.param(`/${guard}`, 'timeout') === 1
                  ? null
                  : `The guard runs with \`${param}\` ${s.param(`/${guard}`, param)} and \`timeout\` ${s.param(`/${guard}`, 'timeout')}. The file \`config/safety.yaml\` should say ${F(limit)} and 1.0, and the launch file has to hand it to the node: \`parameters=[...]\`.`
                : `The guard needs two parameters: \`${param}\` and \`timeout\`.`,
            () => {
              const h = H(s);
              if (!h.status)
                return `The guard has not published a status yet. It should say \`${good}\` at the start.`;
              if (![good, bad, SILENT].some((w) => h.status.text.startsWith(w)))
                return `The status is \`${h.status.text}\`. It has to begin with \`${good}\`, \`${bad}\` or \`${SILENT}\`.`;
              if (woke(s))
                return `The guard went back to \`${good}\` without a reset. A stop has to stay: remember it in \`self.status\`, and change it only in the service. Then begin again with a fresh launch.`;
              return null;
            },
            () =>
              !kept(s)
                ? `A node that starts later gets nothing. The publisher needs \`QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)\`.`
                : !keptToo(s)
                  ? `The guard keeps its last status, but \`${logger}\` does not ask for it. The subscription needs \`TRANSIENT_LOCAL\`, too.`
                  : null,
            () => {
              const h = H(s);
              if (stays(s)) return null;
              if (!h.seen.has(bad))
                return h.bad && s.now - (h.fine ?? 0) > 500
                  ? `Bad values arrive, and the status is still \`${h.status.text}\`.`
                  : `Now make trouble: ${mode('trouble')}.`;
              return `The status is \`${bad}\`. Let the sensor calm down with ${mode('normal')}, and wait a second: the stop has to stay.`;
            },
            () => {
              const h = H(s);
              if (![...s.g.services.keys()].includes(reset) || ![...s.g.services.get(reset).servers].length)
                return `There is no service \`${reset}\` yet: \`self.create_service(Trigger, '${reset}', self.on_reset)\`, with \`Trigger\` from \`std_srvs.srv\`.`;
              if (h.easy)
                return 'The guard has accepted a reset although there was still a problem. It should answer `success = False` then. Start the launch again when you have changed it.';
              if (!h.refused)
                return `Call the reset during a problem, and see that the guard refuses: ${mode('trouble')}, then \`${callReset}\`.`;
              if (!h.accepted)
                return `Now let the sensor calm down (${mode('normal')}), and call the reset again: \`${callReset}\`. This time it has to work.`;
              return null;
            },
            () => {
              if (silentOk(s)) return null;
              const h = H(s);
              return h.wait
                ? `\`${SILENT}\` came ${(h.wait / 1000).toFixed(1)} seconds after the last message. It should come after about one second. Look at the clock in a timer, ten times a second.`
                : h.last !== null && s.now - h.last > 2500
                  ? `The sensor has been silent for ${((s.now - h.last) / 1000).toFixed(0)} seconds, and the guard has not noticed. A callback that is never called can notice nothing: it needs a timer.`
                  : `Now let the sensor fall silent: ${mode('silent')}.`;
            },
            () =>
              [good, bad, SILENT].every((w) => H(s).logged.has(w))
                ? null
                : `\`${logger}\` has not written ${[good, bad, SILENT]
                    .filter((w) => !H(s).logged.has(w))
                    .map((w) => `\`${w}\``)
                    .join(' and ')} yet.`,
            () => dependsGap(s, pkg),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `The package: \`cd ${ws}/src\`, then \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          'Keep three things in `self`: the status, the time of the last message, and whether the last value was fine. Write one function that publishes a status only if it is a new one.',
          'Time: `self.last = self.get_clock().now()` in the callback. In a timer that runs ten times a second, compare it: `(self.get_clock().now() - self.last).nanoseconds / 1e9`.',
          'QoS: `qos_profile_sensor_data` for the sensor, and `QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)` for the status, at both ends.',
          "Launch file and settings are only found if `setup.py` installs them: two lines in `data_files`, with `glob('launch/*.launch.py')` and `glob('config/*.yaml')`.",
          `The YAML file begins with the name of the node, then \`ros__parameters:\` with two underscores, then the parameters.`,
        ],
        seq: [
          key(1, `cd ${ws}/src`),
          key(1, `ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}`),
          ...writePrograms(x, {
            [guard]: program({
              name: guard,
              imports: [
                ...(c.imports || []).map((i) => `import ${i}`),
                `from ${faces}.msg import ${c.msg}`,
                'from rclpy.qos import DurabilityPolicy, QoSProfile, qos_profile_sensor_data',
                'from std_msgs.msg import String',
                'from std_srvs.srv import Trigger',
              ],
              init: [
                `self.declare_parameter('${param}', ${F(limit)})`,
                "self.declare_parameter('timeout', 1.0)",
                'self.status = None',
                'self.fine = True',
                'self.last = self.get_clock().now()',
                'late = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)',
                `self.pub = self.create_publisher(String, '${out}', late)`,
                `self.create_subscription(${c.msg}, '${topic}', self.on_message, qos_profile_sensor_data)`,
                `self.create_service(Trigger, '${reset}', self.on_reset)`,
                'self.create_timer(0.1, self.look_at_the_clock)',
                `self.say('${good}')`,
              ],
              methods: [
                [
                  'say(self, status)',
                  [
                    'if status != self.status:',
                    '    self.status = status',
                    '    self.pub.publish(String(data=status))',
                  ],
                ],
                [
                  'on_message(self, msg)',
                  [
                    'self.last = self.get_clock().now()',
                    ...c.py,
                    `self.fine = ${c.name} ${c.over ? '<=' : '>='} self.get_parameter('${param}').value`,
                    'if not self.fine:',
                    `    self.say('${bad}')`,
                  ],
                ],
                [
                  'look_at_the_clock(self)',
                  [
                    'silence = (self.get_clock().now() - self.last).nanoseconds / 1e9',
                    "if silence > self.get_parameter('timeout').value:",
                    '    self.fine = False',
                    `    self.say('${SILENT}')`,
                  ],
                ],
                [
                  'on_reset(self, request, response)',
                  [
                    'response.success = self.fine',
                    'if self.fine:',
                    `    self.say('${good}')`,
                    "    response.message = 'The guard is ready again'",
                    'else:',
                    "    response.message = 'Not as long as there is a problem'",
                    'return response',
                  ],
                ],
              ],
            }),
            [logger]: program({
              name: logger,
              imports: [
                'from rclpy.qos import DurabilityPolicy, QoSProfile',
                'from std_msgs.msg import String',
              ],
              init: [
                'late = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)',
                `self.create_subscription(String, '${out}', self.on_status, late)`,
              ],
              methods: [
                ['on_status(self, msg)', ["self.get_logger().info(f'The status is now: {msg.data}')"]],
              ],
            }),
          }),
          file(`${src}/config/safety.yaml`, config),
          file(
            `${src}/launch/safety.launch.py`,
            `import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    share = get_package_share_directory('${pkg}')
    settings = os.path.join(share, 'config', 'safety.yaml')
    return LaunchDescription([
        Node(package='${sim}', executable='${sensor}'),
        Node(package='${pkg}', executable='${guard}', parameters=[settings]),
        Node(package='${pkg}', executable='${logger}'),
    ])
`,
          ),
          insert(`${src}/setup.py`, 'from setuptools import find_packages, setup', 'from glob import glob'),
          insert(
            `${src}/setup.py`,
            "('share/' + package_name, ['package.xml']),",
            "        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),\n        ('share/' + package_name + '/config', glob('config/*.yaml')),",
          ),
          key(1, `cd ${ws}`),
          key(1, 'colcon build'),
          key(1, 'source install/setup.bash'),
          key(1, `ros2 launch ${pkg} safety.launch.py`),
          key(2, `ros2 topic echo --once ${out}`),
          key(2, `ros2 param set /${sensor} mode trouble`),
          key(2, callReset),
          key(2, `ros2 param set /${sensor} mode normal`),
          { wait: 1600 },
          key(2, callReset),
          key(2, `ros2 param set /${sensor} mode silent`),
          { wait: 1800 },
        ],
      },
      table(nodes, [
        [topic, x.type, [sensor], [guard]],
        [out, TEXT, [guard], [logger]],
      ]),
    ],
    debrief: `**Why does a stop have to stay?** If the robot started again by itself as soon as a value looks fine, somebody could be standing next to it. A person looks first, and then resets.

**Why is silence a problem?** Without news, nobody knows whether everything is fine. A broken cable must never look like good news.

**Why does the timer look at the clock, and not the callback?** When no message arrives, the callback is not called at all.

**What does \`TRANSIENT_LOCAL\` do?** The publisher keeps its last message for those who come later. Both ends have to ask for it. If only the subscriber does, nothing arrives.

**Why \`BEST_EFFORT\` for a sensor?** If one value gets lost, the next one is there a moment later, and it is newer than a repeated old one.

**What is better about the YAML file?** The program stays the same for all robots. Only the numbers change.`,
  };
}
