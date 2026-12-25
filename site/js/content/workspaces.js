// Broken workspaces: the robot is fine, but what somebody wrote does not get to it. Every kind
// has a past, a list of what was written, built and changed before the learner comes. The simulator
// takes a short way to the same state (live), and a real ROS 2 goes through it step by step
// (tests/real/workspaces.mjs), so both can be compared.
import {
  WS,
  cppPackage,
  finishWs,
  ifaceInstall,
  ifaceSource,
  packageXmlPy,
  pyInstall,
  pySource,
  setupPy,
} from './ws.js';

const HOME = '/home/kit';
const at = (p) => p.replace('~', HOME);

/** Small programs that say one word. The word tells which version is running. */
const THINGS = [
  {
    pkg: 'kit_lights',
    exe: 'beacon',
    topic: 'light',
    what: 'light',
    words: ['red', 'blue', 'green', 'white'],
  },
  { pkg: 'kit_horn', exe: 'horn', topic: 'horn', what: 'horn', words: ['beep', 'honk', 'toot', 'tweet'] },
  {
    pkg: 'kit_doors',
    exe: 'doorbell',
    topic: 'bell',
    what: 'doorbell',
    words: ['ding', 'dong', 'ring', 'chime'],
  },
  {
    pkg: 'kit_display',
    exe: 'greeter',
    topic: 'display',
    what: 'display',
    words: ['hello', 'welcome', 'ready', 'bye'],
  },
  { pkg: 'kit_flag', exe: 'waver', topic: 'flag', what: 'flag', words: ['left', 'right', 'up', 'down'] },
];
const Upper = (t) => t[0].toUpperCase() + t.slice(1);
const says = ({ exe, topic, what }, word) => `import rclpy
from rclpy.node import Node
from std_msgs.msg import String

WORD = '${word}'


class ${Upper(exe)}(Node):
    def __init__(self):
        super().__init__('${exe}')
        self.pub = self.create_publisher(String, '${topic}', 10)
        self.create_timer(0.5, self.tick)
        self.get_logger().info(f'The ${what} says: {WORD}')

    def tick(self):
        self.pub.publish(String(data=WORD))


def main():
    rclpy.init()
    rclpy.spin(${Upper(exe)}())


if __name__ == '__main__':
    main()
`;
const ON = 'source /opt/ros/lyrical/setup.bash\n';
/** What every new terminal does first. more: lines about workspaces. */
const bashrc = (...more) =>
  `# ~/.bashrc runs every time a new terminal opens.\n${ON}${more.map((l) => `${l}\n`).join('')}cd ~/ros2_ws\n`;
const OVERLAY = 'source ~/ros2_ws/install/setup.bash';
const DEPS = ['rclpy', 'std_msgs'];

// ---- the past ----

/**
 * Goes through a past in the simulator. Entries of the list:
 *   { py: name, ...spec }       somebody writes a Python package (see pySource)
 *   { msgs: name, defs, deps }  ... or a package with interfaces
 *   { cpp: name, ...spec }      ... or one in C++
 *   { write: path, text }       ... or changes a file. text null: it is taken away
 *   { cut: path, text }         ... or loses a piece of it
 *   { move: path, to }          ... or gives a file another name
 *   { build: folder, of }       colcon build in this folder, which finishes the packages `of`,
 *                               and `bare`, a package that installs nothing of its own
 */
export function live(s, past) {
  const known = new Map();
  for (const x of past) {
    if (x.build) {
      for (const n of x.of) {
        const k = known.get(n);
        if (k.msgs) ifaceInstall(s, n, k.defs);
        else pyInstall(s, n, { ...k, base: at(x.build) });
      }
      if (x.bare) {
        const inst = `${at(x.build)}/install/${x.bare}/share`;
        s.write(`${inst}/ament_index/resource_index/packages/${x.bare}`, '');
        s.write(`${inst}/${x.bare}/package.xml`, s.file(`~/ros2_ws/src/${x.bare}/package.xml`));
      }
      finishWs(s, at(x.build));
    } else {
      write(s, x);
      known.set(x.py || x.msgs, x);
    }
  }
}
/** The entries of a past that only touch files. The real comparison uses this part, too. */
export function write(s, x) {
  if (x.py) pySource(s, x.py, x);
  else if (x.msgs) ifaceSource(s, x.msgs, x.defs, x);
  else if (x.cpp) cppPackage(s, x.cpp, x);
  else if (x.cut) {
    const old = s.file(x.cut);
    if (!old.includes(x.text)) throw new Error(`${x.cut} does not contain ${x.text}`);
    s.write(x.cut, old.replace(x.text, ''));
  } else if (x.move) {
    s.write(x.to, s.file(x.move));
    s.fs.rm(at(x.move));
  } else if (x.text === null) s.fs.rm(at(x.write));
  else s.write(x.write, x.text);
}

// ---- what the checks ask ----

/** Remembers what the topics say, and which program said it. */
const listen = (s, topics) => {
  s.s.heard = {};
  s.g.tap('/cmd_vel', (m) => {
    s.s.speed = m.linear?.x;
  });
  for (const t of topics)
    s.g.tap(`/${t}`, (m, p) => {
      s.s.heard[t] = { data: m.data, by: p.node.proc?.label || '', at: s.now };
    });
};
/** Is a program out of this package running, and does it say this word? */
const heard = (s, topic, pkg, word, from = WS) => {
  const h = s.s.heard?.[topic];
  return (
    !!h &&
    s.now - h.at < 1500 &&
    h.by.startsWith(`${from}/install/${pkg}/`) &&
    (word === undefined || h.data === word)
  );
};
/** What a command prints in a terminal that is opened now. It is asked again when ~/.bashrc changes. */
const inNewTerminal = (s, cmd) => s.probe(`${cmd} ${s.file('~/.bashrc')} ${s.s.asked || ''}`, cmd) || '';
/** Is the installed program only a link to the file in src? */
const linked = (s, pkg) => s.fs.exists(`${WS}/install/${pkg}/share/${pkg}/hook/pythonpath_develop.sh`);
/** Does a program out of this C++ package send this speed? */
const drives = (s, pkg, x) =>
  s
    .pubs('/cmd_vel')
    .some(
      (p) =>
        p.count > 0 &&
        (p.node.proc?.label || '').startsWith(`${WS}/install/${pkg}/`) &&
        Math.abs((s.s.speed ?? 0) - x) < 1e-6,
    );
const depends = (xml, name) =>
  new RegExp(`<(depend|exec_depend|build_depend|run_depend)>\\s*${name}\\s*</`).test(
    (xml || '').replace(/<!--[^]*?-->/g, ''),
  );
/** The numbers of a drill go through all forms of a fault in turn, so every form is tested. */
const turn = (r, list) => list[r.no % list.length];
/** Two different ones. */
const two = (r, list) => {
  const a = r.pick(list);
  return [a, r.pick(list.filter((x) => x !== a))];
};
const isBuilt = (s, pkg) =>
  [`ament_index/resource_index/packages/${pkg}`, `${pkg}/package.xml`].every((f) =>
    s.fs.exists(`${WS}/install/${pkg}/share/${f}`),
  );

/** A broken workspace as a level of the workbench: its past, and the command that shows the fault. */
export const workspace = (d) => ({
  family: 'workspace',
  views: ['files'],
  tabs: ['files', 'graph', 'log'],
  py: true,
  ...d,
  setup(s) {
    for (const m of d.lacks || []) s.sys.missing.add(`laptop:py:${m}`);
    listen(s, d.heard || []);
    live(s, d.past);
  },
  async ready(s) {
    s.sys.ttys[0].submit(d.begin);
    await s.sys.sched.run(900);
  },
});
const hear = (topic, word) => ({
  c: `ros2 topic echo --once /${topic} std_msgs/msg/String`,
  say: `data: ${word}`,
});

// proof: commands in a new terminal, and what they say when the workspace is repaired. The
// comparison with the real ROS 2 uses them.
export const WORKSPACES = {
  source: {
    area: 'Not found',
    title: 'Built, and nowhere to be found',
    line: '`colcon build` ends without an error, and `ros2 run` says: package not found.',
    make(r) {
      const k = r.pick(THINGS);
      const word = r.pick(k.words);
      const typo = turn(r, [true, false]);
      const wrong = r.pick(['~/ros_ws', '~/ros2ws', '~/dev_ws']);
      return {
        report: `**ROS 2 does not know the new package.** Yesterday \`colcon build\` ended without an error. Today I opened a new terminal, and it says that there is no \`${k.pkg}\`.`,
        goals: ['The program runs', 'Every new terminal finds the package, too'],
        past: [
          { py: k.pkg, files: { [`${k.exe}.py`]: says(k, word) }, entries: [[k.exe, k.exe]], deps: DEPS },
          { build: '~/ros2_ws', of: [k.pkg] },
          { write: '~/.bashrc', text: typo ? bashrc(`source ${wrong}/install/setup.bash`) : bashrc() },
        ],
        open: `~/ros2_ws/src/${k.pkg}/${k.pkg}/${k.exe}.py`,
        proof: [hear(k.topic, word), { c: `ros2 pkg prefix ${k.pkg}`, say: `/ros2_ws/install/${k.pkg}` }],
        begin: `ros2 run ${k.pkg} ${k.exe}`,
        heard: [k.topic],
        checks: [
          { ok: (s) => heard(s, k.topic, k.pkg, word) },
          { ok: (s) => inNewTerminal(s, `ros2 pkg prefix ${k.pkg}`).includes(`${WS}/install/${k.pkg}`) },
        ],
        hints: [
          'Is it really built? `ls ~/ros2_ws/install` shows it. And does this terminal know that folder? `echo $AMENT_PREFIX_PATH`',
          typo
            ? `The last line but one of \`~/.bashrc\` names a folder that does not exist: \`${wrong}\`.`
            : '`source ~/ros2_ws/install/setup.bash` tells this terminal. The same line in `~/.bashrc` tells every new one.',
        ],
        seq: [
          typo
            ? { t: 1, c: `sed -i 's#${wrong}/#~/ros2_ws/#' ~/.bashrc` }
            : { t: 1, c: `echo '${OVERLAY}' >> ~/.bashrc` },
          { t: 1, c: 'source ~/.bashrc' },
          { t: 1, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief: `\`colcon build\` puts the result into \`install/\`, and tells nobody. A terminal knows only the folders in \`AMENT_PREFIX_PATH\`, and \`source install/setup.bash\` adds this one. ${typo ? `The line in \`~/.bashrc\` named \`${wrong}\`, and the only trace was one message at the start of the terminal.` : 'The line was missing in `~/.bashrc`, so each new terminal had forgotten it.'}`,
      };
    },
  },
  script: {
    area: 'Not found',
    title: 'No executable found',
    line: 'The file is in the package, the build is fine, and `ros2 run` cannot start it.',
    make(r) {
      const k = r.pick(THINGS);
      const [word, other] = two(r, k.words);
      const how = turn(r, ['none', 'module', 'function']);
      const second = { ...k, exe: 'tester', topic: `${k.topic}_test` };
      const line = (file, fn) => `            '${k.exe} = ${k.pkg}.${file}:${fn}',\n`;
      const good = line(k.exe, 'main');
      const beside = `            'tester = ${k.pkg}.tester:main',\n`;
      const entry = { none: null, module: [k.exe, `${k.exe}_node`], function: [k.exe, k.exe, 'start'] }[how];
      return {
        report:
          how === 'none'
            ? `**There is no such program.** \`${k.exe}.py\` lies in the package beside \`tester.py\`. \`colcon build\` had nothing to complain about. \`tester\` starts, and \`${k.exe}\` does not.`
            : `**It breaks before the first line.** \`colcon build\` had nothing to complain about, and \`ros2 pkg executables\` lists \`${k.exe}\`. But when I start it, I get a page full of text.`,
        goals: [`\`ros2 run ${k.pkg} ${k.exe}\` starts the program`],
        past: [
          {
            py: k.pkg,
            files: { [`${k.exe}.py`]: says(k, word), 'tester.py': says(second, other) },
            entries: [['tester', 'tester'], ...(entry ? [entry] : [])],
            deps: DEPS,
          },
          { build: '~/ros2_ws', of: [k.pkg] },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: `~/ros2_ws/src/${k.pkg}/${k.pkg}/${k.exe}.py`,
        proof: [hear(k.topic, word)],
        begin: `ros2 run ${k.pkg} ${k.exe}`,
        heard: [k.topic],
        checks: [{ ok: (s) => heard(s, k.topic, k.pkg, word) }],
        hints: [
          'Python programs become commands in `setup.py`, in the list `console_scripts`. Compare the line of `tester` with the other one.',
          how === 'none'
            ? `The list needs a second line: \`${good.trim()}\` Then build again.`
            : how === 'module'
              ? `The file is called \`${k.exe}.py\`. The line in \`setup.py\` says \`${k.exe}_node\`.`
              : `The function in \`${k.exe}.py\` is called \`main\`. The line in \`setup.py\` says \`start\`.`,
        ],
        seq: [
          {
            edit: `~/ros2_ws/src/${k.pkg}/setup.py`,
            from: entry ? line(entry[1], entry[2] || 'main') : beside,
            to: entry ? good : `${beside}${good}`,
          },
          { t: 1, c: 'colcon build' },
          { t: 1, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief: `\`ros2 run\` starts what lies in \`install/${k.pkg}/lib/${k.pkg}\`. For Python, \`colcon\` writes a small script there for each line in \`console_scripts\`: *command = package.file:function*. ${how === 'none' ? 'Without a line there is no script, and nobody warns you.' : 'Nobody checks while building whether the file and the function exist. You find out when the script runs.'}`,
      };
    },
  },
  launch: {
    area: 'Not found',
    title: 'The launch file is gone',
    line: 'The launch file is in the package, and `ros2 launch` says that it is not.',
    make(r) {
      const k = r.pick(THINGS);
      const word = r.pick(k.words);
      const cmake = turn(r, [true, false]);
      const pkg = cmake ? 'kit_startup' : k.pkg;
      const file = `${k.topic}.launch.py`;
      const code = says(k, 'nothing')
        .replace("WORD = 'nothing'\n\n\n", '\n')
        .replace(
          `        self.pub = `,
          `        self.word = self.declare_parameter('word', 'nothing').value\n        self.pub = `,
        )
        .replace('{WORD}', '{self.word}')
        .replace('data=WORD', 'data=self.word');
      const launch = `import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    share = get_package_share_directory('${pkg}')
    return LaunchDescription([
        Node(
            package='${k.pkg}',
            executable='${k.exe}',
            output='screen',
            parameters=[os.path.join(share, 'config', '${k.topic}.yaml')],
        ),
    ])
`;
      const yaml = `${k.exe}:\n  ros__parameters:\n    word: ${word}\n`;
      const program = { py: k.pkg, files: { [`${k.exe}.py`]: code }, entries: [[k.exe, k.exe]], deps: DEPS };
      const xml = packageXmlPy(pkg, ['ros2launch', k.pkg])
        .replace(
          '  <license>Apache-2.0</license>\n\n',
          '  <license>Apache-2.0</license>\n\n  <buildtool_depend>ament_cmake</buildtool_depend>\n\n',
        )
        .replace('ament_python', 'ament_cmake');
      const lists = `cmake_minimum_required(VERSION 3.20)\nproject(${pkg})\n\nfind_package(ament_cmake REQUIRED)\n\nament_package()\n`;
      const src = `~/ros2_ws/src/${pkg}`;
      return {
        report: `**The launch file does not exist, says ROS 2.** I can see it: \`${src}/launch/${file}\`. I built again, to be sure. It should start the ${k.what} with the word “${word}”, which stands in \`config/${k.topic}.yaml\`.`,
        goals: ['The launch file starts the program', `The ${k.what} says “${word}”, as its settings want`],
        past: [
          cmake ? program : { ...program, launch: { [file]: launch }, config: { [`${k.topic}.yaml`]: yaml } },
          ...(cmake
            ? [
                { write: `${src}/package.xml`, text: xml },
                { write: `${src}/CMakeLists.txt`, text: lists },
                { write: `${src}/launch/${file}`, text: launch },
                { write: `${src}/config/${k.topic}.yaml`, text: yaml },
              ]
            : []),
          { build: '~/ros2_ws', of: [k.pkg], bare: cmake ? pkg : null },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: `${src}/launch/${file}`,
        proof: [hear(k.topic, word)],
        begin: `ros2 launch ${pkg} ${file}`,
        heard: [k.topic],
        checks: [
          { ok: (s) => heard(s, k.topic, k.pkg) && s.nodes(/./).some((n) => n.proc?.fromLaunch) },
          { ok: (s) => heard(s, k.topic, k.pkg, word) && s.nodes(/./).some((n) => n.proc?.fromLaunch) },
        ],
        hints: [
          `ROS 2 does not look into \`src\`, only into \`install\`. What did the build put there? \`ls ~/ros2_ws/install/${pkg}/share/${pkg}\``,
          cmake
            ? '`CMakeLists.txt` has to say what is installed, above `ament_package()`: `install(DIRECTORY launch config DESTINATION share/${PROJECT_NAME})`'
            : "`setup.py` has to list them in `data_files`, one line for `launch` and one for `config`: `('share/' + package_name + '/launch', glob('launch/*')),`",
        ],
        seq: [
          cmake
            ? {
                edit: `${src}/CMakeLists.txt`,
                from: 'ament_package()\n',
                to: 'install(DIRECTORY launch config\n  DESTINATION share/${PROJECT_NAME})\n\nament_package()\n',
              }
            : {
                edit: `${src}/setup.py`,
                from: "        ('share/' + package_name, ['package.xml']),\n",
                to: "        ('share/' + package_name, ['package.xml']),\n        ('share/' + package_name + '/launch', glob('launch/*')),\n        ('share/' + package_name + '/config', glob('config/*')),\n",
              },
          { t: 1, c: 'colcon build' },
          { t: 1, c: `ros2 launch ${pkg} ${file}` },
        ],
        debrief: `\`ros2 launch\` looks into \`install/${pkg}/share/${pkg}\`. Programs get into \`install\` by themselves, all other files only if the package says so: ${cmake ? '`install(DIRECTORY …)` in `CMakeLists.txt`' : '`data_files` in `setup.py`'}. The settings file was the second trap: without it the program starts, too, only with its own default values.`,
      };
    },
  },
  message: {
    area: 'Not found',
    title: 'Nobody knows the new message',
    line: 'There is a new `.msg` file, and ROS 2 has never heard of it.',
    make(r) {
      const pkg = r.pick(['kit_msgs', 'robot_interfaces', 'depot_msgs']);
      const [name, text, value, topic] = r.pick([
        ['Battery', 'uint8 percent\nbool charging\n', '{percent: 80, charging: true}', 'battery'],
        ['Shelf', 'string label\nint32 boxes\n', "{label: 'A7', boxes: 12}", 'shelf'],
        ['Doorway', 'float32 width\nbool open\n', '{width: 0.9, open: true}', 'doorway'],
        ['Wheel', 'float32 speed\nfloat32 current\n', '{speed: 4.5, current: 0.8}', 'wheel'],
      ]);
      const how = turn(r, ['list', 'group', 'style']);
      const low = name.toLowerCase();
      const old = { 'msg/Hello.msg': 'string text\n' };
      const src = `~/ros2_ws/src/${pkg}`;
      const file = how === 'style' ? low : name;
      const lists = (names) =>
        `cmake_minimum_required(VERSION 3.20)\nproject(${pkg})\n\nfind_package(ament_cmake REQUIRED)\nfind_package(rosidl_default_generators REQUIRED)\n\nrosidl_generate_interfaces(\${PROJECT_NAME}\n${names.map((n) => `  "msg/${n}.msg"\n`).join('')})\n\nament_package()\n`;
      const group = '  <member_of_group>rosidl_interface_packages</member_of_group>\n';
      return {
        report: {
          list: `**ROS 2 says that the message does not exist.** I wrote \`msg/${name}.msg\`, right beside \`Hello.msg\`, and built the workspace. \`Hello\` works, \`${name}\` does not.`,
          group: `**The package with my first message cannot be built.** \`msg/${name}.msg\` is fine, and \`CMakeLists.txt\` lists it. The error speaks about something in \`package.xml\`.`,
          style: `**The package with my first message cannot be built.** The file \`msg/${low}.msg\` is there, and \`CMakeLists.txt\` lists it.`,
        }[how],
        goals: [`ROS 2 knows \`${pkg}/msg/${name}\``, `Such a message arrives on \`/${topic}\``],
        terms: 2,
        past: [
          { msgs: pkg, defs: old },
          ...(how === 'list'
            ? [
                { build: '~/ros2_ws', of: [pkg] },
                { write: `${src}/msg/${name}.msg`, text },
              ]
            : [
                { write: `${src}/msg/Hello.msg`, text: null },
                { write: `${src}/msg/${file}.msg`, text },
                { write: `${src}/CMakeLists.txt`, text: lists([file]) },
                ...(how === 'group' ? [{ cut: `${src}/package.xml`, text: group }] : []),
              ]),
          { write: '~/.bashrc', text: how === 'list' ? bashrc(OVERLAY) : bashrc() },
        ],
        open: `${src}/msg/${file}.msg`,
        proof: [
          {
            c: `source ~/ros2_ws/install/setup.bash && ros2 topic echo --once /${topic}`,
            say: `${text.split('\n')[0].split(' ')[1]}: `,
          },
        ],
        begin: how === 'list' ? `colcon build && ros2 interface show ${pkg}/msg/${name}` : 'colcon build',
        checks: [
          {
            ok: (s) =>
              s.sys.types.has(`${pkg}/msg/${name}`) &&
              s.fs.exists(`${WS}/install/${pkg}/share/${pkg}/msg/${name}.msg`),
          },
          { ok: (s) => s.pubs(`/${topic}`).some((p) => p.type === `${pkg}/msg/${name}` && p.count > 0) },
        ],
        hints: [
          how === 'list'
            ? `A \`.msg\` file is only text. \`CMakeLists.txt\` lists the files from which code is made. Is \`${name}.msg\` among them?`
            : 'Read the first lines of the error. They say what is missing, or which name is not allowed.',
          {
            list: `Add \`"msg/${name}.msg"\` to \`rosidl_generate_interfaces\`, build, and source \`install/setup.bash\` again.`,
            group: `\`package.xml\` needs this line: \`${group.trim()}\``,
            style: `The names of messages begin with a capital letter: \`${name}.msg\`. Rename the file, and change the line in \`CMakeLists.txt\`.`,
          }[how],
        ],
        seq: [
          ...{
            list: [
              {
                edit: `${src}/CMakeLists.txt`,
                from: '  "msg/Hello.msg"\n',
                to: `  "msg/Hello.msg"\n  "msg/${name}.msg"\n`,
              },
            ],
            group: [
              {
                edit: `${src}/package.xml`,
                from: '  <exec_depend>rosidl_default_runtime</exec_depend>\n',
                to: `  <exec_depend>rosidl_default_runtime</exec_depend>\n${group}`,
              },
            ],
            style: [
              { t: 1, c: `mv src/${pkg}/msg/${low}.msg src/${pkg}/msg/${name}.msg` },
              { edit: `${src}/CMakeLists.txt`, from: `msg/${low}.msg`, to: `msg/${name}.msg` },
            ],
          }[how],
          { t: 1, c: 'colcon build' },
          { t: 1, c: 'source install/setup.bash' },
          { t: 1, c: `ros2 interface show ${pkg}/msg/${name}` },
          { t: 1, c: `ros2 topic pub -r 2 /${topic} ${pkg}/msg/${name} "${value}"` },
        ],
        debrief: `From every \`.msg\` file, \`rosidl\` makes code for C, C++ and Python. It takes the files that \`CMakeLists.txt\` lists, it wants names like \`${name}\`, and \`package.xml\` has to say that the package belongs to the group \`rosidl_interface_packages\`. If you add one, you build again, and you source again.`,
      };
    },
  },
  ignored: {
    area: 'Not found',
    title: 'One package is left out',
    line: 'There are two packages in the workspace, and `colcon` does not build one of them.',
    make(r) {
      const [k, k2] = two(r, THINGS);
      const word = r.pick(k.words);
      const how = turn(r, ['mark', 'inside', 'name']);
      const src = '~/ros2_ws/src';
      const place = how === 'inside' ? `${src}/${k2.pkg}/${k.pkg}` : `${src}/${k.pkg}`;
      return {
        report:
          how === 'name'
            ? `**\`colcon\` complains about a file that is there.** \`${k.pkg}\` came from a colleague who works on Windows, and there it was built every day. Here, the build says \`can't copy 'package.xml'\`, and stops. I can see the file in the folder!`
            : `**The workspace has two packages, and \`colcon\` builds one.** \`${k2.pkg}\` is ready every time. \`${k.pkg}\` is not even mentioned: no error, no warning.${how === 'mark' ? ' It was finished in summer, and nobody touched it for a while.' : ' I made it yesterday with `ros2 pkg create`.'}`,
        goals: ['Both packages are built', `The program \`${k.exe}\` runs`],
        past: [
          {
            py: k2.pkg,
            files: { [`${k2.exe}.py`]: says(k2, k2.words[0]) },
            entries: [[k2.exe, k2.exe]],
            deps: DEPS,
          },
          {
            py: k.pkg,
            files: { [`${k.exe}.py`]: says(k, word) },
            entries: [[k.exe, k.exe]],
            deps: DEPS,
            ...(how === 'inside' ? { dir: `${WS}/src/${k2.pkg}` } : {}),
          },
          ...{
            mark: [{ write: `${place}/COLCON_IGNORE`, text: '' }],
            inside: [],
            name: [{ move: `${place}/package.xml`, to: `${place}/Package.xml` }],
          }[how],
          { build: '~/ros2_ws', of: [k2.pkg] },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: `${place}/${k.pkg}/${k.exe}.py`,
        proof: [hear(k.topic, word), { c: 'colcon list', say: `${k.pkg}\\s` }],
        begin: 'colcon build',
        heard: [k.topic],
        checks: [
          { ok: (s) => isBuilt(s, k.pkg) && isBuilt(s, k2.pkg) },
          { ok: (s) => heard(s, k.topic, k.pkg, word) },
        ],
        hints: [
          how === 'name'
            ? `\`colcon list\` shows what it takes each folder for. One of the two is only \`(python)\`, and not a package of ROS. Compare both folders with \`ls\`, letter by letter.`
            : `\`colcon list\` shows which packages it finds. How does it recognise one? Look into both folders with \`ls -A\`.`,
          {
            mark: 'A file with the name `COLCON_IGNORE` tells `colcon` to leave the folder out. Somebody forgot it there.',
            inside: `\`${k.pkg}\` lies inside of \`${k2.pkg}\`. When \`colcon\` has found a package, it does not look into it for another one.`,
            name: 'The program looks for `package.xml`. On Linux, `Package.xml` is another name.',
          }[how],
        ],
        seq: [
          {
            t: 1,
            c: {
              mark: `rm src/${k.pkg}/COLCON_IGNORE`,
              inside: `mv src/${k2.pkg}/${k.pkg} src/`,
              name: `mv src/${k.pkg}/Package.xml src/${k.pkg}/package.xml`,
            }[how],
          },
          { t: 1, c: 'colcon build' },
          { t: 1, c: 'source install/setup.bash' },
          { t: 1, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief: `\`colcon\` walks through the folders and takes every one with a \`package.xml\`. It does not look inside a package, and it skips a folder with the file \`COLCON_IGNORE\`. ${{ mark: 'People put it there to save time, and forget it.', inside: 'So a package inside another one is invisible. That happens when you run `ros2 pkg create` in the wrong folder.', name: 'Windows and macOS do not mind capital letters in names, Linux does. Without a \`package.xml\`, the folder was only an ordinary Python project for \`colcon\`, and \`setup.py\` then asked for the file.' }[how]} Get used to \`colcon list\` before you search for the mistake in the code.`,
      };
    },
  },
  stale: {
    area: 'Out of date',
    title: 'The old program runs on',
    line: 'The file was changed, and the robot does what it did before.',
    make(r) {
      const k = r.pick(THINGS);
      const [old, word] = two(r, k.words);
      const file = `~/ros2_ws/src/${k.pkg}/${k.pkg}/${k.exe}.py`;
      return {
        report: `**The ${k.what} should say “${word}”, and it says “${old}”.** The word was changed yesterday in \`${k.exe}.py\`. I looked twice: the file is right. I started the program again, and the whole computer, too.`,
        goals: [`The ${k.what} says “${word}”`, 'The next change in the file arrives without a build'],
        past: [
          { py: k.pkg, files: { [`${k.exe}.py`]: says(k, old) }, entries: [[k.exe, k.exe]], deps: DEPS },
          { build: '~/ros2_ws', of: [k.pkg] },
          { write: file, text: says(k, word) },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: file,
        proof: [
          hear(k.topic, word),
          {
            c: `sed -i "s/^WORD = .*/WORD = 'new'/" ${file} && timeout -s INT 5 ros2 run ${k.pkg} ${k.exe}`,
            say: `The ${k.what} says: new`,
          },
        ],
        begin: `ros2 run ${k.pkg} ${k.exe}`,
        heard: [k.topic],
        checks: [
          { ok: (s) => heard(s, k.topic, k.pkg, word) },
          { ok: (s) => heard(s, k.topic, k.pkg, word) && linked(s, k.pkg) },
        ],
        hints: [
          `Which file runs? \`ros2 pkg prefix ${k.pkg}\` shows the folder. There lies a copy, and \`colcon build\` makes a new one.`,
          'With `colcon build --symlink-install`, a link stands there instead of a copy. Then a changed Python file counts at once. After the first build with links, source `install/setup.bash` again.',
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: 'colcon build --symlink-install' },
          { t: 1, c: 'source install/setup.bash' },
          { t: 1, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief: `You write in \`src/\`, and \`ros2 run\` starts what lies in \`install/\`. Between them stands \`colcon build\`, which copies. With \`--symlink-install\` it makes links for Python files, so you save the build after every small change. The links lie in another folder, and that is why every open terminal has to source the workspace again after the first build with links. C++ has to be compiled in any case, and so do new files, messages and lines in \`setup.py\`.`,
      };
    },
  },
  inside: {
    area: 'Out of date',
    title: 'There are two of everything',
    line: 'I change the file, I build, `colcon` says finished, and nothing changes.',
    make(r) {
      const k = r.pick(THINGS);
      const [old, word] = two(r, k.words);
      const spec = {
        py: k.pkg,
        files: { [`${k.exe}.py`]: says(k, word) },
        entries: [[k.exe, k.exe]],
        deps: DEPS,
      };
      return {
        report: `**I change the file, I build, \`colcon\` says “finished”, and the ${k.what} still says “${old}”.** It should say “${word}”. I have done it three times now.`,
        goals: [`The ${k.what} says “${word}”`, 'There is one `install` folder, and it is beside `src`'],
        past: [
          { ...spec, files: { [`${k.exe}.py`]: says(k, old) } },
          { build: '~/ros2_ws', of: [k.pkg] },
          spec,
          { build: '~/ros2_ws/src', of: [k.pkg] },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: `~/ros2_ws/src/${k.pkg}/${k.pkg}/${k.exe}.py`,
        proof: [hear(k.topic, word), { c: 'ls ~/ros2_ws/src', say: `^${k.pkg}\\s*$` }],
        begin: `ros2 run ${k.pkg} ${k.exe}`,
        heard: [k.topic],
        checks: [
          { ok: (s) => heard(s, k.topic, k.pkg, word) },
          {
            ok: (s) =>
              isBuilt(s, k.pkg) && !['build', 'install', 'log'].some((d) => s.fs.exists(`${WS}/src/${d}`)),
          },
        ],
        hints: [
          'Look at the folders: `ls ~/ros2_ws` and `ls ~/ros2_ws/src`. What does not belong into the second one?',
          'Somebody ran `colcon build` in `src`. Remove `build`, `install` and `log` there, go one folder up, and build again.',
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: 'ls ~/ros2_ws/src' },
          { t: 1, c: 'cd ~/ros2_ws/src && rm -r build install log' },
          { t: 1, c: 'cd ~/ros2_ws && colcon build' },
          { t: 1, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief:
          '`colcon` puts `build`, `install` and `log` into the folder in which you start it. In `src`, that makes a second workspace, and the terminal still knows the first one. Every build was fine, only in the wrong place. Go to the root of the workspace first: `cd ~/ros2_ws`.',
      };
    },
  },
  overlay: {
    area: 'Out of date',
    title: 'An old copy is in the way',
    line: 'The build is new and in the right place, and still the old program answers.',
    make(r) {
      const k = r.pick(THINGS);
      const [old, word] = two(r, k.words);
      const past = r.pick(['~/old_ws', '~/course_ws', '~/test_ws']);
      const both = turn(r, [true, false]);
      const spec = {
        py: k.pkg,
        files: { [`${k.exe}.py`]: says(k, word) },
        entries: [[k.exe, k.exe]],
        deps: DEPS,
      };
      const other = `source ${past}/install/setup.bash`;
      return {
        report: `**The ${k.what} says “${old}”, and nobody wrote that.** In \`~/ros2_ws\` it says “${word}”, and I built it a minute ago, in the right folder.`,
        goals: [`The ${k.what} says “${word}”`, 'Every new terminal takes the new program, too'],
        past: [
          { ...spec, files: { [`${k.exe}.py`]: says(k, old) }, dir: `${at(past)}/src` },
          { build: past, of: [k.pkg] },
          spec,
          { build: '~/ros2_ws', of: [k.pkg] },
          { write: '~/.bashrc', text: both ? bashrc(OVERLAY, other) : bashrc(other) },
        ],
        open: `~/ros2_ws/src/${k.pkg}/${k.pkg}/${k.exe}.py`,
        proof: [hear(k.topic, word), { c: `ros2 pkg prefix ${k.pkg}`, say: `/ros2_ws/install/${k.pkg}` }],
        begin: `ros2 run ${k.pkg} ${k.exe}`,
        heard: [k.topic],
        checks: [
          { ok: (s) => heard(s, k.topic, k.pkg, word) },
          { ok: (s) => inNewTerminal(s, `ros2 pkg prefix ${k.pkg}`).includes(`${WS}/install/${k.pkg}`) },
        ],
        hints: [
          `Where does the program come from? \`ros2 pkg prefix ${k.pkg}\` says it.`,
          `\`~/.bashrc\` sources \`${past}\`${both ? ' after `~/ros2_ws`, and the last one wins' : ', and not `~/ros2_ws`'}. Correct the file, then open a new terminal.`,
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: `ros2 pkg prefix ${k.pkg}` },
          {
            t: 1,
            c: both ? `sed -i '/${past.slice(2)}/d' ~/.bashrc` : `sed -i 's#${past}#~/ros2_ws#' ~/.bashrc`,
          },
          { open: 2 },
          { t: 2, c: `ros2 run ${k.pkg} ${k.exe}` },
        ],
        debrief: `Workspaces lie on top of each other, like sheets of paper. ROS 2 takes the first package with the right name, and it begins with the workspace that was sourced last. That is useful: you can try a changed copy of an installed package. It is a trap if you forget it. \`ros2 pkg prefix\` always tells you which sheet lies on top. And sourcing adds, it never takes away: an old terminal keeps what it knew.`,
      };
    },
  },
  copy: {
    area: 'Does not build',
    title: 'Two packages, one name',
    line: 'I only copied a package to make a second one. Now nothing can be built.',
    make(r) {
      const k = r.pick(THINGS);
      const [old, word] = two(r, k.words);
      const name = `${k.pkg}${r.pick(['_back', '_two', '_left'])}`;
      const code = says(k, word).replace(`'${k.topic}', 10`, `'${k.topic}_two', 10`);
      const src = '~/ros2_ws/src';
      return {
        report: `**I only wanted a second ${k.what}.** So I copied the folder \`${k.pkg}\`, called the copy \`${name}\`, and changed the word and the topic in it. Now \`colcon\` builds nothing at all.`,
        goals: ['Both packages are built', `The new one says “${word}” on \`/${k.topic}_two\``],
        past: [
          { py: k.pkg, files: { [`${k.exe}.py`]: says(k, old) }, entries: [[k.exe, k.exe]], deps: DEPS },
          { build: '~/ros2_ws', of: [k.pkg] },
          ...[
            ['package.xml', packageXmlPy(k.pkg, DEPS)],
            ['setup.py', setupPy(k.pkg, [[k.exe, k.exe]])],
            [
              'setup.cfg',
              `[develop]\nscript_dir=$base/lib/${k.pkg}\n[install]\ninstall_scripts=$base/lib/${k.pkg}\n`,
            ],
            [`resource/${k.pkg}`, ''],
            [`${k.pkg}/__init__.py`, ''],
            [`${k.pkg}/${k.exe}.py`, code],
          ].map(([f, text]) => ({ write: `${src}/${name}/${f}`, text })),
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        open: `${src}/${name}/package.xml`,
        proof: [hear(`${k.topic}_two`, word), { c: 'colcon list', say: `^${name}\\s` }],
        begin: 'colcon build',
        heard: [k.topic, `${k.topic}_two`],
        checks: [
          { ok: (s) => isBuilt(s, k.pkg) && isBuilt(s, name) },
          { ok: (s) => heard(s, `${k.topic}_two`, name, word) },
        ],
        hints: [
          `The name of a package is not the name of its folder. It stands in \`package.xml\`, and in four more places. \`grep -r ${k.pkg} ~/ros2_ws/src/${name}\` finds most of them.`,
          `\`package.xml\`, \`setup.py\` and \`setup.cfg\` contain the name. The inner folder and the file in \`resource\` are called after it, too: \`mv ${k.pkg} ${name}\``,
        ],
        seq: [
          { t: 1, c: `cd ~/ros2_ws/src/${name}` },
          { t: 1, c: `sed -i 's/${k.pkg}/${name}/g' package.xml setup.py setup.cfg` },
          { t: 1, c: `mv ${k.pkg} ${name}` },
          { t: 1, c: `mv resource/${k.pkg} resource/${name}` },
          { t: 1, c: 'cd ~/ros2_ws && colcon build' },
          { t: 1, c: 'source install/setup.bash' },
          { t: 1, c: `ros2 run ${name} ${k.exe}` },
        ],
        debrief:
          'A Python package carries its name in five places: `package.xml`, `setup.py`, `setup.cfg`, the inner folder and the file in `resource`. `colcon` compares the names in `package.xml`, and two equal ones stop everything, before the first package is built. It is quicker to make a new package with `ros2 pkg create` and to copy only the program into it.',
      };
    },
  },
  header: {
    area: 'Does not build',
    title: 'The compiler does not find it',
    line: 'The C++ program is right, and the compiler says: no such file or directory.',
    make(r) {
      const [pkg, exe] = r.pick([
        ['kit_motion', 'nudge'],
        ['kit_drive', 'creep'],
        ['kit_base', 'inch'],
      ]);
      const speed = r.pick(['0.1', '0.2', '0.3']);
      const how = turn(r, ['link', 'install']);
      const src = `~/ros2_ws/src/${pkg}`;
      const code = `#include <chrono>
#include <memory>

#include "geometry_msgs/msg/twist.hpp"
#include "rclcpp/rclcpp.hpp"

class ${Upper(exe)} : public rclcpp::Node
{
public:
  ${Upper(exe)}() : Node("${exe}")
  {
    pub_ = create_publisher<geometry_msgs::msg::Twist>("cmd_vel", 10);
    timer_ = create_wall_timer(std::chrono::milliseconds(200), [this]() {
      geometry_msgs::msg::Twist msg;
      msg.linear.x = ${speed};
      pub_->publish(msg);
    });
    RCLCPP_INFO(get_logger(), "Driving with ${speed} m/s");
  }

private:
  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<${Upper(exe)}>());
  rclcpp::shutdown();
  return 0;
}
`;
      const deps = how === 'link' ? ['rclcpp'] : ['rclcpp', 'geometry_msgs'];
      const install = `\ninstall(TARGETS ${exe} DESTINATION lib/\${PROJECT_NAME})\n`;
      return {
        cpp: true,
        report:
          how === 'link'
            ? `**The compiler does not know \`Twist\`.** The program is copied from the documentation, letter by letter. \`geometry_msgs\` is installed, \`ros2 interface show geometry_msgs/msg/Twist\` proves it.`
            : `**It compiles, and then it is gone.** \`colcon build\` ends without an error, and \`ros2 run\` says that there is no such program.`,
        goals:
          how === 'link'
            ? [
                'The program is built, and drives with the right speed',
                '`package.xml` names what the program needs',
              ]
            : ['`ros2 run` finds the program', `It sends ${speed} m/s on \`/cmd_vel\``],
        past: [
          { cpp: pkg, files: { [`src/${exe}.cpp`]: code }, deps, execs: { [exe]: `src/${exe}.cpp` } },
          ...(how === 'install' ? [{ cut: `${src}/CMakeLists.txt`, text: install }] : []),
          { write: '~/.bashrc', text: bashrc() },
        ],
        open: `${src}/src/${exe}.cpp`,
        proof: [{ c: 'ros2 topic echo --once /cmd_vel geometry_msgs/msg/Twist', say: `x: ${speed}\\b` }],
        begin:
          how === 'link'
            ? 'colcon build'
            : `colcon build && source install/setup.bash && ros2 run ${pkg} ${exe}`,
        patience: 200,
        checks:
          how === 'link'
            ? [
                { ok: (s) => drives(s, pkg, Number(speed)) },
                { ok: (s) => depends(s.file(`${src}/package.xml`), 'geometry_msgs') && isBuilt(s, pkg) },
              ]
            : [
                { ok: (s) => s.fs.exists(`${WS}/install/${pkg}/lib/${pkg}/${exe}`) },
                { ok: (s) => drives(s, pkg, Number(speed)) },
              ],
        hints:
          how === 'link'
            ? [
                'That a package is installed is not enough. `CMakeLists.txt` has to say that this program uses it. How does it do that for `rclcpp`?',
                'Two lines in `CMakeLists.txt`: `find_package(geometry_msgs REQUIRED)`, and `geometry_msgs::geometry_msgs` in `target_link_libraries`. And one in `package.xml`: `<depend>geometry_msgs</depend>`',
              ]
            : [
                `The program is there, in \`~/ros2_ws/build/${pkg}\`. \`ros2 run\` looks into \`install/${pkg}/lib/${pkg}\`.`,
                `\`CMakeLists.txt\` has to say where it goes, above \`ament_package()\`: \`${install.trim()}\``,
              ],
        seq:
          how === 'link'
            ? [
                {
                  edit: `${src}/CMakeLists.txt`,
                  from: 'find_package(rclcpp REQUIRED)\n',
                  to: 'find_package(rclcpp REQUIRED)\nfind_package(geometry_msgs REQUIRED)\n',
                },
                {
                  edit: `${src}/CMakeLists.txt`,
                  from: 'PUBLIC rclcpp::rclcpp)',
                  to: 'PUBLIC rclcpp::rclcpp geometry_msgs::geometry_msgs)',
                },
                {
                  edit: `${src}/package.xml`,
                  from: '  <depend>rclcpp</depend>\n',
                  to: '  <depend>rclcpp</depend>\n  <depend>geometry_msgs</depend>\n',
                },
                { t: 1, c: 'colcon build' },
                { t: 1, c: 'source install/setup.bash' },
                { t: 1, c: `ros2 run ${pkg} ${exe}` },
              ]
            : [
                {
                  edit: `${src}/CMakeLists.txt`,
                  from: '\nament_package()\n',
                  to: `${install}\nament_package()\n`,
                },
                { t: 1, c: 'colcon build' },
                { t: 1, c: `ros2 run ${pkg} ${exe}` },
              ],
        debrief:
          how === 'link'
            ? 'A C++ program needs three things for each package it uses: `find_package` finds it, `target_link_libraries` tells the compiler where its headers are, and `<depend>` in `package.xml` tells `colcon` and `rosdep`. If one is missing, the error speaks about a file that does exist, only not where the compiler looks.'
            : '`add_executable` makes the program in `build/`. Into `install/` it goes only with `install(TARGETS … DESTINATION lib/${PROJECT_NAME})`, and `ros2 run` looks nowhere else. The build cannot know that you wanted it, so there is no warning.',
      };
    },
  },
  order: {
    area: 'Dependencies',
    title: "It builds on my friend's computer",
    line: 'The same workspace builds on one computer and fails on another.',
    make(r) {
      const base = r.pick(['kit_msgs', 'robot_msgs', 'shared_msgs']);
      const pkg = r.pick(['arm_msgs', 'door_msgs', 'dock_msgs', 'cart_msgs']);
      const [part, text] = r.pick([
        ['Battery', 'uint8 percent\nbool charging\n'],
        ['Place', 'float64 x\nfloat64 y\n'],
        ['Label', 'string text\nint32 number\n'],
      ]);
      const whole = `${Upper(pkg.split('_')[0])}State`;
      const line = `  <depend>${base}</depend>\n`;
      return {
        report: `**On my friend's computer it builds. Here it fails.** The files are the same, from the same Git repository. The package \`${base}\` lies right beside \`${pkg}\`, and still it cannot be found.`,
        goals: ['Both packages are built', `\`${pkg}\` says in \`package.xml\` what it needs`],
        past: [
          { msgs: base, defs: { [`msg/${part}.msg`]: text } },
          {
            msgs: pkg,
            defs: { [`msg/${whole}.msg`]: `${base}/${part} ${part.toLowerCase()}\nstring state\n` },
            deps: [base],
          },
          { cut: `~/ros2_ws/src/${pkg}/package.xml`, text: line },
          { write: '~/.bashrc', text: bashrc() },
        ],
        open: `~/ros2_ws/src/${pkg}/msg/${whole}.msg`,
        proof: [{ c: 'rm -r build install log && colcon build', say: '2 packages finished', secs: 150 }],
        begin: 'colcon build',
        checks: [
          { ok: (s) => isBuilt(s, base) && isBuilt(s, pkg) && s.sys.types.has(`${pkg}/msg/${whole}`) },
          { ok: (s) => isBuilt(s, pkg) && depends(s.file(`~/ros2_ws/src/${pkg}/package.xml`), base) },
        ],
        hints: [
          `In which order does \`colcon\` build? It starts \`${pkg}\` although \`${base}\` is not ready yet. Where could it read that one needs the other?`,
          `\`CMakeLists.txt\` tells CMake, \`package.xml\` tells \`colcon\`. There this line is missing: \`${line.trim()}\``,
        ],
        seq: [
          { t: 1, c: 'colcon graph' },
          {
            edit: `~/ros2_ws/src/${pkg}/package.xml`,
            from: '  <buildtool_depend>rosidl_default_generators</buildtool_depend>\n',
            to: `${line}  <buildtool_depend>rosidl_default_generators</buildtool_depend>\n`,
          },
          { t: 1, c: 'colcon build' },
        ],
        debrief: `\`colcon\` reads only \`package.xml\` to find the order. Without the line it began with both at once, and \`${pkg}\` looked for \`${base}\` before that was built. On your friend's computer \`${base}\` had been built and sourced some day before, so nobody noticed. The test for a workspace is a build from nothing: \`rm -r build install log\`, then \`colcon build\` in a new terminal.`,
      };
    },
  },
  needs: {
    area: 'Dependencies',
    title: 'It runs everywhere but here',
    line: 'The program works on the old laptop. On the new one, Python does not find a module.',
    make(r) {
      const [how, lib] = turn(r, [
        ['none', 'tf_transformations'],
        ['wrong', 'python3-serial'],
        ['none', 'python3-serial'],
        ['wrong', 'tf_transformations'],
      ]);
      const serial = lib === 'python3-serial';
      const wrong = serial
        ? r.pick(['pyserial', 'serial'])
        : r.pick(['transformations', 'tf-transformations']);
      const pkg = r.pick(
        serial ? ['kit_motors', 'kit_board', 'kit_wheels'] : ['kit_heading', 'kit_compass', 'kit_nav'],
      );
      const exe = serial ? 'ports' : 'heading';
      const topic = serial ? 'board' : 'heading';
      const code = serial
        ? `import rclpy
from rclpy.node import Node
from serial.tools import list_ports
from std_msgs.msg import String


class Ports(Node):
    """Says on which USB port the board of the motors is."""

    def __init__(self):
        super().__init__('ports')
        self.pub = self.create_publisher(String, 'board', 10)
        self.create_timer(0.5, self.tick)
        self.get_logger().info('Looking for the board of the motors')

    def tick(self):
        found = [p.device for p in list_ports.comports() if 'USB' in p.device]
        self.pub.publish(String(data=', '.join(found) or 'no board'))


def main():
    rclpy.init()
    rclpy.spin(Ports())


if __name__ == '__main__':
    main()
`
        : `import math

import rclpy
from rclpy.node import Node
from std_msgs.msg import Float64
from tf_transformations import euler_from_quaternion, quaternion_from_euler


class Heading(Node):
    """Says in which direction the robot looks, in degrees."""

    def __init__(self):
        super().__init__('heading')
        self.pub = self.create_publisher(Float64, 'heading', 10)
        self.create_timer(0.5, self.tick)
        self.turn = 0.0
        self.get_logger().info('Turning slowly')

    def tick(self):
        self.turn += 0.1
        q = quaternion_from_euler(0.0, 0.0, self.turn)
        self.pub.publish(Float64(data=math.degrees(euler_from_quaternion(q)[2])))


def main():
    rclpy.init()
    rclpy.spin(Heading())


if __name__ == '__main__':
    main()
`;
      const src = `~/ros2_ws/src/${pkg}`;
      const good = `  <exec_depend>${lib}</exec_depend>\n`;
      return {
        report: `**It ran for a year on the old laptop. On the new one it does not even start.** The code is the same, copied with Git, and \`colcon build\` is content.${how === 'none' ? ' I tried `rosdep install`, as the documentation says. It answers that everything is there.' : ' I tried `rosdep install`, as the documentation says. It complains about a name.'}`,
        goals: ['The program runs here', 'With `rosdep`, it will run on the next computer, too'],
        past: [
          {
            py: pkg,
            files: { [`${exe}.py`]: code },
            entries: [[exe, exe]],
            deps: ['rclpy', 'std_msgs', ...(how === 'wrong' ? [wrong] : [])],
          },
          { build: '~/ros2_ws', of: [pkg] },
          { write: '~/.bashrc', text: bashrc(OVERLAY) },
        ],
        lacks: serial ? ['serial'] : ['tf_transformations', 'transforms3d'],
        open: `${src}/${pkg}/${exe}.py`,
        proof: [
          { c: `ros2 topic echo --once /${topic}`, say: 'data: ' },
          {
            c: 'rosdep check --from-paths src --ignore-src',
            say: 'All system dependencies have been satisfied',
          },
        ],
        begin: `ros2 run ${pkg} ${exe}`,
        heard: [topic],
        checks: [
          { ok: (s) => heard(s, topic, pkg) },
          {
            ok: (s) => {
              const xml = s.file(`${src}/package.xml`);
              return depends(xml, lib) && !depends(xml, wrong) && heard(s, topic, pkg);
            },
          },
        ],
        hints: [
          `The last line of the error names the module. \`rosdep\` does not read your code, only \`package.xml\`. ${how === 'none' ? 'Does it stand there?' : `There stands \`${wrong}\`, and \`rosdep\` does not know this name.`}`,
          `The name for \`rosdep\` is \`${lib}\`. Write \`${good.trim()}\` into \`package.xml\`, then: \`rosdep install --from-paths src --ignore-src -r -y\``,
        ],
        seq: [
          { t: 1, c: 'rosdep check --from-paths src --ignore-src' },
          how === 'none'
            ? {
                edit: `${src}/package.xml`,
                from: '  <depend>std_msgs</depend>\n',
                to: `  <depend>std_msgs</depend>\n${good}`,
              }
            : { edit: `${src}/package.xml`, from: `  <depend>${wrong}</depend>\n`, to: good },
          { t: 1, c: 'rosdep install --from-paths src --ignore-src -r -y' },
          { t: 1, c: `ros2 run ${pkg} ${exe}` },
        ],
        debrief: `\`rosdep\` goes through every \`package.xml\` below \`src\`, translates the names into packages of the system, and installs what is missing. It cannot know what your code imports: that is your promise in \`package.xml\`. The names come from [a public list](https://github.com/ros/rosdistro/tree/master/rosdep), and they are not always the names of Python. ${serial ? 'The module is called `serial`, on PyPI it is `pyserial`, and for `rosdep` it is `python3-serial`.' : 'Packages of ROS keep their own name: `tf_transformations` becomes `ros-lyrical-tf-transformations`.'}`,
      };
    },
  },
};
export const WORKSPACE_IDS = Object.keys(WORKSPACES);
