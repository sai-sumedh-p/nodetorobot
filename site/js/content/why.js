// Why is this step there? A few sentences for every step of a solution, so that reading it teaches
// something. They are made from the step itself: the kind of file, and what a program calls. So they
// name the functions and packages that the learner sees, and fit every question.

const all = (re, t) => [...t.matchAll(re)].map((m) => m[1]);
const count = (n, one, many) =>
  `${['no', 'one', 'two', 'three', 'four', 'five'][n] ?? n} ${n === 1 ? one : many}`;
const code = (s) => `\`${s}\``;
/** "a, b, and c": with the last comma, because the parts are long. */
const list = (l) => (l.length < 3 ? l.join(' and ') : `${l.slice(0, -1).join(', ')}, and ${l.at(-1)}`);

/** A program with a timer: it sends by itself. */
function sender(t) {
  const [, secs, tick] = /create_timer\(([\d.]+), self\.(\w+)\)/.exec(t) || [];
  const pubs = all(/(create_publisher)\(/g, t).length;
  const hz = Math.round(100 / secs) / 100;
  return [
    `**The node that sends.** It has a timer and no loop: ${code(`create_timer(${secs}, self.${tick})`)} calls ${code(tick)} every ${secs} seconds, which is ${{ 1: 'once', 2: 'twice' }[hz] ?? `${hz} times`} a second. In between, the node is free.`,
    pubs > 1
      ? `There, ${count(pubs, 'message is', 'messages are')} made, filled field by field, and published.`
      : 'There, a message is made, filled field by field, and published.',
    /math\.sin/.test(t)
      ? 'The sine only makes the values go up and down, because there is no real sensor.'
      : '',
    /\.header\.stamp/.test(t)
      ? 'The header says when something was measured, and in which frame. Take the time from the clock of the node.'
      : '',
    /get_parameter/.test(t) ? 'The parameter is read in the timer, so a change takes effect at once.' : '',
  ];
}
/** A program that hears something, compares it with a limit, and publishes what it thinks. */
function judge(t) {
  const [on] = all(/create_subscription\([^)]*?self\.(\w+)/g, t);
  const [limit] = all(/declare_parameter\('(\w+)'/g, t);
  return [
    `**The node that decides.** It needs no timer: ROS calls ${code(on)} whenever a message arrives.`,
    limit
      ? `The limit is a parameter, and ${code(on)} reads it each time. If it were read once in ${code('__init__')}, ${code('ros2 param set')} would change nothing.`
      : '',
    /Bool/.test(t)
      ? 'It answers with two messages: a flag for programs, true or false, and a status in words for people.'
      : 'It publishes the result, and also writes it to the terminal.',
  ];
}
/** A program that only listens. */
function listener(t) {
  const on = all(/create_subscription\([^)]*?self\.(\w+)/g, t);
  if (/TRANSIENT_LOCAL/.test(t))
    return [
      `**The node that writes down what changed.** It asks for ${code('TRANSIENT_LOCAL')}, as the publisher offers it. Then it hears the last status even if it starts late. Both sides have to ask for that.`,
    ];
  if (on.length < 2)
    return [
      `**The node that listens.** It needs no timer and no loop: ROS calls ${code(on[0])} for every message that arrives.`,
    ];
  // The callback that writes the line, among those that only keep a value.
  const main = on.find(
    (f) =>
      new RegExp(`def ${f}\\(self, msg\\):[^]*?get_logger[^]*?(?=\\n    def |\\ndef )`).test(t) &&
      !new RegExp(`def ${f}\\(self, msg\\):\\n        self\\.\\w+ = `).test(t),
  );
  return [
    `**The node that writes everything down.** The topics arrive at different times. So the small functions only keep the newest value in ${code('self')}, and ${code(main || on[0])} writes the line with all of them.`,
  ];
}
function server(t) {
  const [on] = all(/create_service\([^)]*?self\.(\w+)/g, t);
  return [
    `**The server.** ${code('create_service')} wants the type, the name, and a function. ROS calls ${code(on)} with the question and an empty answer. Fill in the answer and return it. Without ${code('return response')}, the node stops with an error, and whoever asked waits forever.`,
  ];
}
const client = (t) => [
  `**The client.** What is typed after the name of the program is in ${code('sys.argv')}, always as text.`,
  /(float|int)\(sys\.argv/.test(t)
    ? `So numbers have to be made from it: ${code(/(float|int)\(sys\.argv\[\d\]\)/.exec(t)[0])}.`
    : '',
  `${code('wait_for_service')} waits until the server is there. ${code('call_async')} sends the question, and ${code('spin_until_future_complete')} lets ROS work until the answer has arrived.`,
];
const longJob = (t) => [
  '**The server for the long job.** The work is done step by step, with news after each step.',
  /is_cancel_requested/.test(t)
    ? `Before each step it looks at ${code('is_cancel_requested')}. That request can only arrive because there is a second thread, from the ${code('MultiThreadedExecutor')}. With one thread, ${code('time.sleep')} would keep everybody out.`
    : '',
  /GoalResponse/.test(t) ? `${code('goal_callback')} refuses bad goals before the work begins.` : '',
  `At the end comes ${code('goal.succeed()')}, and then the result is returned.`,
];
const guardian = () => [
  `**The guard.** Three things can happen, and each has a function of its own: a message arrives, nothing arrives, or a person resets the stop. A silent sensor calls nobody, so a timer has to look at the clock. The stop is kept in ${code('self')}, and only the reset can clear it.`,
  `The sensor is heard with ${code('qos_profile_sensor_data')}, because drivers send with best effort. The status is sent with ${code('TRANSIENT_LOCAL')}, so that whoever comes late still gets the last one.`,
];

/** What is said about a program in Python. */
function program(t) {
  if (/ActionServer\(/.test(t)) return longJob(t);
  if (/create_service\(/.test(t)) return /create_timer\(/.test(t) ? guardian() : server(t);
  if (/create_client\(/.test(t)) return client(t);
  if (/create_subscription\(/.test(t))
    return /create_publisher\(/.test(t) ? (/create_timer\(/.test(t) ? null : judge(t)) : listener(t);
  return /create_timer\(/.test(t) ? sender(t) : null;
}

/** What is said about any other file. */
function file(path, t) {
  const name = path.split('/').pop();
  if (name.endsWith('.msg'))
    return [
      '**The type.** One line for each field: first the type, then the name.',
      /\w+\/\w+ /.test(t)
        ? `A type of another package has two words here: ${code(/\w+\/\w+/.exec(t)[0])}, without ${code('msg')} in the middle.`
        : '',
    ];
  if (name.endsWith('.srv'))
    return '**The type.** Above the three dashes is the question, below them is the answer. In every line, the type comes first and then the name.';
  if (name.endsWith('.action'))
    return '**The type.** It has three parts with three dashes between them, always in this order: the goal, the result, and the news on the way.';
  if (name === 'CMakeLists.txt' && /rosidl_generate_interfaces/.test(t))
    return [
      `**Tell the build about it.** ${code('rosidl_generate_interfaces')} turns the file into code for Python and C++.`,
      /DEPENDENCIES/.test(t)
        ? `After ${code('DEPENDENCIES')} comes every package whose types are used in it, and each one also needs a ${code('find_package')}.`
        : '',
      `${code('ament_package()')} is always the last command.`,
    ];
  if (name === 'package.xml' && /rosidl_interface_packages/.test(t))
    return '**The label of the package.** The generator is needed to build it, the runtime to use it. The line with the group says that this package contains types.';
  if (name.endsWith('.yaml'))
    return `**The settings, in a file.** The first line is the name of the node. If that is wrong, the settings are ignored without a word. The second line is always ${code('ros__parameters')}, with two underscores.`;
  if (name.endsWith('.launch.py'))
    return [
      `**One command for everything.** The function has to be called ${code('generate_launch_description')}. It returns a list of nodes.`,
      /get_package_share_directory/.test(t)
        ? `${code('get_package_share_directory')} finds the settings where they are installed, so that it works on every computer.`
        : '',
      /remappings/.test(t)
        ? 'A remapping gives a topic another name. So programs fit together that were written with different names.'
        : '',
    ];
  return null;
}
/** What is said about lines that are added to setup.py. */
function added(t) {
  const programs = all(/(:main')/g, t).length;
  if (programs)
    return `**Tell ROS about the ${programs > 1 ? 'programs' : 'program'}.** In every line: the name for ${code('ros2 run')}, the package and the file, and the function that starts it. If the line is missing, you read "No executable found".`;
  return /import glob/.test(t)
    ? `**Install what is not a program.** ${code('ros2 launch')} looks for the package where it is installed, not in ${code('src')}. So the launch files${/yaml/.test(t) ? ' and the settings' : ''} have to be named in ${code('setup.py')}, too.`
    : null;
}

const LOOKS = [
  [/ros2 node list/, 'which nodes are running'],
  [/ros2 node info/, 'what a node sends and hears'],
  [/ros2 topic list/, 'all topics with their types'],
  [/ros2 topic info/, 'who sends and who hears a topic'],
  [/ros2 topic echo/, 'a real message'],
  [/ros2 topic hz/, 'how often the messages come'],
];
const some = (l, re) => l.some((c) => re.test(c));

/** The commands, in groups: [which ones, what is said about the whole group]. The first that fits wins. */
const GROUPS = [
  [
    /^(mkdir -p .*\/src$|cd \S*\/src$|ros2 pkg create)/,
    (l) => {
      const types = some(l, /ament_cmake$/);
      return [
        some(l, /^mkdir/)
          ? `**The workspace and its ${types ? 'two packages' : 'package'}.** A workspace is a folder with a folder ${code('src')} in it.`
          : `**A new package,** in the folder ${code('src')} of the workspace.`,
        types
          ? 'The type needs a package of its own, built with CMake, because it becomes code for Python and for C++.'
          : '',
        some(l, /--dependencies/)
          ? `After ${code('--dependencies')} comes every package that the programs import. It is written into ${code('package.xml')} for you.`
          : '',
      ];
    },
  ],
  [
    /^(cd ~\/\w+|cd \.\.|colcon build.*|source install\/setup\.bash)$/,
    (l) =>
      some(l, /colcon build/)
        ? `**Build.** Always in the top folder of the workspace, never in ${code('src')}. Afterwards, this terminal has to learn what is new: ${code('source install/setup.bash')}.`
        : null,
  ],
  [
    /^ros2 pkg executables/,
    () =>
      `**Are all programs there?** This is the quickest way to notice a forgotten line in ${code('setup.py')}.`,
  ],
  [
    /^ros2 interface show/,
    () =>
      '**Does ROS know the type?** If this prints the fields, the package with the type is finished, and you can forget about it.',
  ],
  [/^ros2 launch/, () => '**Start everything with one command.** Ctrl+C stops everything, too.'],
  [
    /^ros2 param set \S+ mode |^ros2 service call \S+ std_srvs\/srv\/Trigger/,
    () =>
      '**Play through every case.** First a dangerous value: the guard has to stop. A reset now has to be refused, because the danger is still there. Then a good value: the stop has to stay until the reset. At the end the sensor falls silent, and that has to be noticed, too.',
  ],
  [
    /^ros2 action send_goal/,
    (l) =>
      l.length > 2
        ? `**Try good and bad goals.** With ${code('--feedback')} you see the news on the way. A goal that is too small or too large has to be refused. While the last one runs, press Ctrl+C: it has to end as cancelled.`
        : `**Send a goal.** With ${code('--feedback')} you see the news on the way, and at the end the result.`,
  ],
  [
    /^ros2 service call/,
    () =>
      '**Ask the server by hand first.** If this answer is right, the server is finished, and any mistake left can only be in the client.',
  ],
  [
    /^ros2 topic pub (--once|-1)/,
    (l) =>
      l.length > 1
        ? '**Test the decision by hand.** One value has to raise the alarm, and the other must not. Fields that you leave out are zero.'
        : '**Send a message by hand.** Fields that you leave out are zero.',
  ],
  [
    /^ros2 param set/,
    () =>
      '**Change the limit while it runs.** You do not have to start anything again: the next message is already judged with the new value.',
  ],
  [
    /^(timeout \d+ )?ros2 (node (list|info)|topic (list|info|echo|hz))/,
    (l) =>
      `**Look at what is really there.** You see ${list(LOOKS.filter(([re]) => some(l, re)).map(([, w]) => w))}.`,
  ],
  [
    /^(source ~\/\S+\/install\/setup\.bash|ros2 run)/,
    (l, given) => {
      if (l.length === 1 && /^source/.test(l[0]))
        return '**One more terminal.** It has to learn the workspace first, like every new one.';
      if (given)
        return '**Start what is already there.** Look at it before you write anything: the names and the type have to fit exactly.';
      const many = l.filter((c) => /^ros2 run/.test(c)).length > 1;
      return [
        `**Start ${many ? 'the programs' : 'the program'}.**`,
        many
          ? 'Every node gets a terminal of its own, so that you see what each of them says.'
          : `After ${code('ros2 run')} comes first the package and then the program.`,
        some(l, /^source/) ? 'Every new terminal has to learn the workspace once.' : '',
      ];
    },
  ],
];

/**
 * Writes a reason to the first step of every group. seq: the steps of a solution, see parse.js for their
 * form. Steps without a reason of their own belong to the one before them.
 */
export function explain(seq) {
  const kind = (x) => (x.c && !x.silent ? GROUPS.findIndex(([re]) => re.test(x.c)) : -1);
  let last = null; // the kind of the commands just before
  seq.forEach((x, i) => {
    const before = seq[i - 1];
    let why = null;
    if (x.c) {
      const k = kind(x);
      if (k < 0 || k === last) return;
      last = k;
      // The whole group: these commands up to the next step of another kind.
      const rest = seq.slice(i);
      const end = rest.findIndex((y) => y.put || y.add || (y.c && !y.silent && kind(y) !== k));
      const group = rest.slice(0, end < 0 ? undefined : end).filter((y) => y.c && !y.silent);
      why = GROUPS[k][1](
        group.map((y) => y.c),
        // Nothing was written yet: these programs were given.
        !seq.slice(0, i).some((y) => y.put),
      );
    } else if (x.put) {
      last = null;
      if (x.why) return; // it brings its own reason
      why = /(?<!\.launch)\.py$/.test(x.put) ? program(x.text) : file(x.put, x.text);
    } else if (x.add) {
      last = null;
      if (before?.add && before.edit === x.edit && !/:main'/.test(before.add)) return;
      // Several changes in the same file belong together, apart from the programs.
      const programs = /:main'/.test(x.add);
      const rest = seq.slice(i);
      const end = rest.findIndex((y) => y.edit !== x.edit);
      why = added(
        programs
          ? x.add
          : rest
              .slice(0, end < 0 ? undefined : end)
              .map((y) => y.add)
              .join('\n'),
      );
    }
    if (Array.isArray(why)) why = why.filter(Boolean).join(' ');
    if (why) x.why = why;
  });
  return seq;
}
