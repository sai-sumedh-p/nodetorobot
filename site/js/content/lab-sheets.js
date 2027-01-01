// One catalogue feeds the browser, the print build and the execution checks.
import { sheets } from './sheets.js';
import { PAGES } from './cheatsheet.js';
import { COMMANDS } from './commands.js';
import { ERRORS } from './errors.js';
import { parseExam, codeText } from './exam.js';
import { asset } from '../core/where.js';

const parts = PAGES.flatMap((p) => p.parts);
const [linux, ws, start, node, topic, type, service, action, param, , , frames, doctor] = parts.map(
  (p) => p[1],
);
const reference = COMMANDS.flatMap((g) => g[2]);
const ref = (example) => {
  const [, why, c] = reference.find((r) => r[2] === example) || [];
  if (!c) throw Error('Missing Reference example ' + example);
  return [c, why];
};
const block = (name, ...rows) => [name, rows];
const file = (name, body) => [name, body.trim()];
const change = (row, what) => [row[0], what];
const turtle = change(start[0], 'T1 · Leave the turtle running. Use T2 for the next commands.');
const source = ws[0],
  build = ref(ws[6][0]),
  overlay = ws[9];
const begin = [linux[2], ws[1]];
const version = 'On Jazzy or Humble replace lyrical in /opt/ros/lyrical with jazzy or humble.';
const moved = 'On Jazzy and Humble use turtlesim/ in place of turtlesim_msgs/.';
const quiz = (ask, answer, other) => ({ ask, answer, other });
let saved;
export const getSheets = () =>
  (saved ??= makeSheets(async (p) => {
    const r = await fetch(asset('js/content/' + p));
    if (!r.ok) throw Error('Missing ' + p);
    return r.text();
  }).catch((e) => {
    saved = null;
    throw e;
  }));

export async function makeSheets(read) {
  const [raw, talk, inside] = await Promise.all(
    ['exam.md', 'concepts/talk.md', 'concepts/inside.md'].map(async (p) =>
      (await read(p)).replaceAll('\r', ''),
    ),
  );
  const exam = parseExam(raw);
  const seq = (id) => exam[id].steps[0].seq;
  const src = (id, suffix) =>
    seq(id)
      .find((x) => x.put?.endsWith(suffix))
      .text.trim();
  const command = (id, re, why) => [seq(id).find((x) => re.test(x.c || '')).c, why];
  // Keep source lines whole on paper. Break only inside parentheses.
  const python = (name) =>
    codeText(exam, name)
      .replace(/(self\.create_(?:publisher|subscription)\()/, '$1\n            ')
      .replace('self.get_logger().info(', 'self.get_logger().info(\n            ');
  const cpp = (name) =>
    talk
      .split('```cpp ' + name + '.cpp\n')[1]
      .split('```')[0]
      .replace('create_timer(', 'create_wall_timer(\n      ')
      .replace('create_publisher<String>(', 'create_publisher<String>(\n      ')
      .replace(' { RCLCPP_INFO(', ' {\n        RCLCPP_INFO(')
      .replace('get_logger(), "', 'get_logger(),\n          "')
      .replace('c_str()); });', 'c_str());\n      });')
      .replace('SharedPtr sub_;', 'SharedPtr\n    sub_;');
  const pkg = (name) => [
    ws[3][0].replace('driver my_cpp', name + ' ' + name + '_pkg --dependencies rclcpp example_interfaces'),
    'Create ' + name + '_pkg with a source file.',
  ];
  const run = (name) => [
    ws[10][0].replace('my_pkg talker', name + '_pkg ' + name),
    'Start ' + name + ' in its own terminal.',
  ];
  const example = (pattern, why) => [
    inside
      .split('\n')
      .find((x) => pattern.test(x))
      .replace(/^@(?:bg|try \d) /, ''),
    why,
  ];
  const setup = command('talker', /^source ~/, 'T2 · Load the workspace in this new terminal.');
  const err = (match, help) => [ERRORS.find((e) => match.test(e.say)).say, help];
  const list = [];
  function add(purpose, groups, files, flow, mistakes, question, note = version) {
    list.push({ ...sheets[list.length], purpose, groups, files, flow, mistakes, question, note });
  }
  add(
    'Make a scratch file, check its contents and practise copying it safely.',
    [
      block('Find your way', ...linux.slice(0, 4)),
      block(
        'Write and read',
        linux[4],
        change(linux[5], 'Type a note. Save in Files here. In nano use Ctrl+O, Enter, Ctrl+X.'),
        linux[6],
      ),
      block('Work on a copy', ...linux.slice(7, 10)),
    ],
    [],
    ['notes.txt', 'copy.txt', 'old.txt'],
    [
      'Wrong folder? Check the current path before editing.',
      'Names are case sensitive. Match every letter.',
      'Delete only the practice copy. The shell has no recycle bin.',
    ],
    quiz('Which command shows your current folder?', linux[0][0], linux[1][0]),
    'The same Bash commands work with Lyrical, Jazzy and Humble.',
  );
  add(
    'Start a turtle and follow its motion from a command to a pose.',
    [
      block('Start and inspect', turtle, ...node, topic[0], topic[6], type[0]),
      block(
        'Watch and drive',
        topic[2],
        topic[4],
        topic[7],
        topic[2],
        change(topic[5], 'Measure updates per second. Stop with Ctrl+C.'),
      ),
      block('Ask for a change', service[0], service[4], param[1], param[2]),
    ],
    [],
    ['T2 · Twist', '/turtle1/cmd_vel', 'turtle moves'],
    [
      'A busy terminal needs a second tab for commands.',
      'A pose reports position. Send speed on cmd_vel.',
      'Keep a space after each colon in the message.',
    ],
    quiz('Which topic accepts a speed command?', '/turtle1/cmd_vel', '/turtle1/pose'),
    moved,
  );
  add(
    'Create a runnable Python package. Build from the workspace root.',
    [
      block('Prepare the source folder', source, ...begin),
      block('Create the package', ws[2], ws[4]),
      block('Build and run', build, overlay, ws[10]),
      block('After editing the source', ws[7], overlay, ws[10], doctor[4], doctor[5]),
    ],
    [],
    ['src/my_pkg', 'colcon build', 'install/setup.bash'],
    [
      'Start with a fresh workspace if the package already exists.',
      'Run the build one folder above src.',
      'Source the overlay in each terminal after a build.',
    ],
    quiz('Where do you build the workspace?', '~/ros2_ws', '~/ros2_ws/src'),
  );
  add(
    'Save the two files below in your home folder. Run one in each terminal.',
    [
      block(
        'Send and listen',
        ['python3 ~/talker.py', 'T1 · Send a numbered greeting twice a second.'],
        ['python3 ~/listener.py', 'T2 · Check the matching number in the log.'],
        change(topic[0], 'T3 · Look for /chatter and its type.'),
      ),
    ],
    [file('talker.py', python('talker')), file('listener.py', python('listener'))],
    ['talker', '/chatter', 'listener'],
    [
      'Both ends must use std_msgs/msg/String.',
      'Pass the callback itself, without parentheses.',
      'Keep spin running so callbacks can fire.',
    ],
    quiz('What keeps the node processing callbacks?', 'rclpy.spin', 'rclpy.init'),
  );
  add(
    'Create two packages. Replace their generated src files, then build and run.',
    [
      block('From a fresh workspace', ...begin, pkg('sender'), pkg('hears')),
      block('After saving both files', ws[4], build, overlay, run('sender'), setup, run('hears')),
    ],
    ['sender', 'hears'].map((n) => file(n + '_pkg/src/' + n + '.cpp', cpp(n))),
    ['sender', '/chatter', 'hears'],
    [
      'Use example_interfaces on both sides.',
      'Keep the subscription alive as a class member.',
      'Rebuild after editing a .cpp file.',
    ],
    quiz('Which object needs to stay alive to receive messages?', 'The subscription', 'The last message'),
  );
  const cmake = src('interface', 'CMakeLists.txt'),
    xml = src('interface', 'package.xml');
  add(
    'Ask once with a service, follow an action, then build your own request and reply type.',
    [
      block('Try both with a turtle', turtle, service[1], service[3], action[0], action[2]),
      block(
        'T2 · Create the interface package',
        ...begin,
        command('interface', /create lab5_interfaces/, 'Add the three items below in this package.'),
      ),
      block('After editing', ws[4], build, overlay, [
        type[0][0].replace('geometry_msgs/msg/Twist', 'lab5_interfaces/srv/Square'),
        'Check the request and reply. A server still needs to offer the service.',
      ]),
    ],
    [
      file('srv/Square.srv', src('interface', 'Square.srv')),
      file(
        'CMakeLists.txt · before ament_package()',
        cmake.slice(cmake.indexOf('find_package(rosidl'), cmake.indexOf('ament_package()')),
      ),
      file(
        'package.xml · inside <package>',
        xml
          .split('\n')
          .filter((l) => l.includes('rosidl'))
          .join('\n'),
      ),
    ],
    ['number', 'Square.srv', 'result'],
    [
      'Keep the capital S in Square.srv.',
      'Separate request and reply with three dashes.',
      'Use an action if you need progress or cancellation.',
    ],
    quiz('Which kind of job can report progress?', 'An action', 'A service'),
    moved,
  );
  add(
    'Change a live setting, then launch two turtles with a file from the lab exam.',
    [
      block(
        'Try a setting',
        turtle,
        ...param.slice(0, 4),
        change(param[1], 'Check the new value. Stop T1 with Ctrl+C.'),
      ),
      block(
        'T2 · Save the file below in your home folder',
        [
          start[4][0].replace('turtlesim multisim.launch.py', '~/twins.launch.py'),
          'Start both turtles and their mimic node.',
        ],
        change(node[0], 'Use T3 to find the two namespaces.'),
        command('launch', /topic pub/, 'T3 · Move the left turtle and watch the right one follow.'),
      ),
    ],
    [file('twins.launch.py', src('launch', 'twins.launch.py'))],
    ['left turtle', 'mimic', 'right turtle'],
    [
      'Keep the function name generate_launch_description.',
      'Use the full node name when it has a namespace.',
      'A saved YAML dump does not change a running node.',
    ],
    quiz('Does a parameter belong to a node or to a topic?', 'A node', 'A topic'),
  );
  add(
    'Find out why matching names and types can still give silence.',
    [
      block(
        'Make a sensor',
        example(/^@bg .*\/reading .*best_effort/, 'T1 · Keep sending two readings per second.'),
        [
          topic[4][0].replace('/turtle1/cmd_vel', '/reading'),
          'T2 · Check the reliability offered by the publisher.',
        ],
      ),
      block(
        'Compare two subscriptions',
        example(
          /^@try .*echo \/reading .* reliable$/,
          'T2 · Expect silence or a QoS warning. Stop with Ctrl+C.',
        ),
        example(/^@try .*echo \/reading .* best_effort$/, 'T2 · A compatible request receives 21.5.'),
      ),
    ],
    [],
    ['best effort writer', 'best effort reader', 'data arrives'],
    [
      'A reliable reader cannot demand delivery from a best effort writer.',
      'A best effort reader can use either kind of writer.',
      'For old data, check durability on both ends as well.',
    ],
    quiz('Can a reliable reader use a best effort writer?', 'No', 'Yes'),
  );
  list.at(-1).table = {
    title: 'Will the reader receive data?',
    rows: [
      ['Writer offers', 'Reliable reader', 'Best effort reader'],
      ['Reliable', 'Yes', 'Yes'],
      ['Best effort', 'No', 'Yes'],
    ],
  };
  add(
    'Save base.urdf in your home folder. Check the links, then turn the wheels.',
    [
      block(
        'Inspect the model',
        command('base', /^check_urdf/, 'T1 · Check that every link belongs to one tree.'),
        command('base', /ros2 run robot_state/, 'T1 · Publish the model transforms. Leave it running.'),
      ),
      block(
        'Move a joint',
        command('base', /joint_state_publisher_gui/, 'T2 · Move a slider to change a joint angle.'),
        change(frames[1], 'T3 · Inspect the frame tree.'),
      ),
    ],
    [file('base.urdf', src('base', 'base.urdf'))],
    ['left_wheel', 'base_link', 'right_wheel'],
    [
      'Use exactly one root link.',
      'Give each moving joint an axis.',
      'A moving transform needs joint states as well as the model.',
    ],
    quiz('How many root links can the model have?', 'One', 'Two'),
    'Jazzy and Humble also accept a file path. The parameter form here works across versions.',
  );
  add(
    'Ten common errors. Start with the first error in the terminal and change one thing at a time.',
    [block('Check the environment', source, doctor[2], node[0], topic[0], doctor[0])],
    [],
    ['first error', 'one change', 'try again'],
    [
      'Read the first failure before later warnings.',
      'Use the same ROS domain in every terminal.',
      'Restart old processes after you rebuild.',
    ],
    quiz('Where should you look first?', 'The first error', 'The last warning'),
  );
  list.at(-1).faults = [
    err(/^ros2: command not/, 'Load the setup file for the installed distribution.'),
    err(/^Package 'my_pkg'/, 'Build the workspace and source its install folder.'),
    err(/^No executable/, 'Check the Python entry point or CMake install target.'),
    err(/^Node not found/, 'Start the node and check its full name.'),
    err(/^The passed message/, 'Check the package, msg folder and capital letters.'),
    err(/^The passed value/, 'Use a mapping with a space after each colon.'),
    err(/^offering incompatible/, 'Match the reliability and durability settings.'),
    err(/^Failed to find root/, 'Connect both branches to one parent link.'),
    err(/^IndentationError/, 'Use spaces consistently inside the Python block.'),
    err(/^NameError: name 'String'/, 'Import String from the message package used by the publisher.'),
  ];
  // Preserve every published example and include the extra commands from the labs.
  const seen = new Set(parts.flatMap((p) => p[1].map((r) => r[0])));
  const extra = list.flatMap((s) =>
    s.groups.flatMap((g) => g[1].filter(([c]) => !seen.has(c) && seen.add(c))),
  );
  add(
    'A two-sided index. Pick the group you need. Set up its files and nodes using the matching lab.',
    [...parts, block('More lab examples', ...extra)],
    [],
    ['write', 'build', 'run'],
    [
      'Use a new terminal for a second running node.',
      'Source each new terminal.',
      'Stop a continuous command with Ctrl+C.',
    ],
    quiz('What stops a running terminal command?', 'Ctrl+C', 'Ctrl+S'),
    moved + ' On Humble omit --topics when recording. ' + version,
  );
  return list;
}
