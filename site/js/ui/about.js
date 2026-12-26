// What is real and what is simulated, where the facts come from, and what we
// do not know. Everything here must be true: check it when something changes.
import { h } from './dom.js';
import { CONFIG } from '../../config.js';
import { MEASURED } from '../content/measured.js';
import { makerCard } from './maker.js';

const A = (href, t) => h('a', { href, rel: 'noopener' }, t);
const LI = (...k) => h('li', {}, ...k);
const B = (t) => h('b', {}, t);
const day = (iso) =>
  new Date(`${iso}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
/** How close the simulator is to the real ROS 2, as measured. */
const measured = () => [
  h(
    'p',
    {},
    `A simulation that answers wrongly teaches mistakes. So we measure it: on ${day(MEASURED.asked)}, the same ${MEASURED.commands} commands went to this site and to the real ROS 2, and a program compared the answers line by line. So many are the same, apart from times and measured values:`,
  ),
  h(
    'table',
    {},
    h(
      'thead',
      {},
      h('tr', {}, h('td', {}), ...MEASURED.distros.map((d) => h('th', { scope: 'col' }, d.name))),
    ),
    h(
      'tbody',
      {},
      [
        [`All ${MEASURED.commands} commands`, 'now'],
        [`${MEASURED.fresh} of them, asked for the first time`, 'fresh'],
      ].map(([name, k]) =>
        h(
          'tr',
          {},
          h('th', { scope: 'row' }, name),
          ...MEASURED.distros.map((d) => h('td', {}, `${d[k].toFixed(1)} %`)),
        ),
      ),
    ),
  ),
  h(
    'p',
    {},
    `The second line is the hardest test: for these commands nothing had been corrected before. The site is made after ${MEASURED.distros[0].name}, so the older versions differ more. `,
    CONFIG.source
      ? A(`${CONFIG.source}/blob/main/docs/FIDELITY.md`, 'How we measure, and what still differs')
      : '',
  ),
];
export async function about(root, part) {
  root.append(
    h(
      'article',
      { class: 'wrap prose about' },
      h('h1', {}, 'About this site'),
      h(
        'p',
        { class: 'lede' },
        'NodeToRobot teaches ROS 2 to everybody, for free, in the browser. This page says honestly how it works, where the facts come from, and where it can be wrong.',
      ),
      h('section', { id: 'who' }, makerCard()),
      h('h2', {}, 'What is real, and what is simulated'),
      h(
        'p',
        {},
        'No ROS 2 is running here. ROS 2 is made for Linux, Windows and robots, not for browsers. So the site has its own version of it, written for learning. (Researchers have brought parts of the real ROS 2 into the browser: ',
        A('https://arxiv.org/abs/2409.09941', 'ROS2WASM'),
        '. That is worth a look if you are curious.)',
      ),
      h(
        'table',
        {},
        h(
          'tbody',
          {},
          [
            [
              'The terminal, Linux commands, ros2, colcon, launch files, Nav2, MoveIt 2, SLAM',
              'Simulated. Names, output, settings and error messages follow the originals.',
            ],
            [
              'Topics, services, actions, QoS, tf2, lifecycle, executors',
              'Simulated, with the rules of the originals. Two nodes with settings that do not fit do not hear each other, as in reality.',
            ],
            [
              'Python',
              'Real. It is CPython, the normal Python, compiled for the browser by the Pyodide project. The modules for ROS are our own.',
            ],
            [
              'C++',
              'Real. It is the Clang compiler, and your programs run as machine code for the browser. The headers for ROS are our own.',
            ],
            ['Physics lab', 'Real. It is MuJoCo, the physics engine of Google DeepMind.'],
            ['The robot Kit, its lidar and its world', 'Simulated in two dimensions, with noise and drift.'],
            [
              'Recordings (.mcap, .db3), URDF and Xacro files',
              'The real formats. Files from your own robot can be opened here, and files from here on your robot.',
            ],
          ].map(([a, b]) => h('tr', {}, h('th', { scope: 'row' }, a), h('td', {}, b))),
        ),
      ),
      h(
        'p',
        {},
        'Commands and code from here work on a real robot in the same way. What can differ: timing, networks, drivers, and details of the output.',
      ),
      h('h2', {}, 'Which version'),
      h(
        'p',
        {},
        'Everything follows ',
        B('ROS 2 Lyrical Luth'),
        ' from May 2026, which gets updates until May 2031. Where ',
        B('Jazzy Jalisco'),
        ' (2024) is different, the text says so. On an older version, some commands and names are not the same.',
      ),
      h('h2', {}, 'Where the facts come from'),
      h(
        'ul',
        {},
        LI(
          'the official documentation: ',
          A('https://docs.ros.org/en/lyrical/', 'ROS 2'),
          ', ',
          A('https://docs.nav2.org/', 'Nav2'),
          ', ',
          A('https://control.ros.org/', 'ros2_control'),
          ', ',
          A('https://moveit.picknik.ai/', 'MoveIt 2'),
          ', ',
          A('https://gazebosim.org/docs', 'Gazebo'),
          ', ',
          A('https://mujoco.org/', 'MuJoCo'),
        ),
        LI(
          'the source code of the originals, for messages, defaults and formats. The message definitions are the official ones',
        ),
        LI('the releases of the packages, to know what exists for which version'),
      ),
      h(
        'p',
        {},
        'Every explanation ends with a link to the page of the original. If the two do not agree, believe the original, and please tell us.',
      ),
      h('h2', { id: 'checked' }, 'How it is checked'),
      ...measured(),
      h(
        'ul',
        {},
        LI(
          'A program plays all 70 levels, 126 broken robots, 72 broken workspaces and 12 challenges with their solutions, and exercises of every kind. It also checks that a step does not count before the work is done.',
        ),
        LI('Every program in the explanations is run, and all C++ code is compiled.'),
        LI(
          'The ',
          h('code', {}, 'ros2'),
          ' and ',
          h('code', {}, 'colcon'),
          ' commands in the lessons, more than 460 of them, were all given to the real ROS 2 Lyrical, and it understands them. The nine programs for the lab exam ran on the real Humble, Jazzy and Lyrical, with the right result each time.',
        ),
        LI(
          'All 72 broken workspaces were repaired on the real ROS 2 with the same commands as here. Of the 493 answers on the way, 98 % are the same on Lyrical.',
        ),
        LI(
          'The solutions of 26 exercises, and six packages from the node maker, ran on the real Humble, Jazzy and Lyrical: every node was connected as its table says, and the messages arrived.',
        ),
        LI(
          '189 small Python programs, most of them with a typical mistake, ran here and on the real Lyrical. 95 % of the answers are the same, with the whole traceback. The last line, which names the mistake, is the same in 99 %.',
        ),
        LI(
          'What the terminal says about mistakes in .msg, .srv and .action files is the same as what the original program says, in 162 of 162 cases.',
        ),
        LI(
          'The projects from the project generator, and the tracks to take home, were built and started on a fresh computer with the real ROS 2, in Docker.',
        ),
        LI(
          'Shell and Git are compared with the real Bash and the real Git, Xacro with the original program, and YAML with PyYAML on 334 files from twelve robot projects.',
        ),
        LI(
          'The viewer for recordings reads 19,918 messages from more than 50 recordings of three other projects (rosbag2, Rerun and PlotJuggler) exactly like an independent library.',
        ),
        LI(
          'The search and the error helper are measured with 1,500 real questions from Robotics Stack Exchange and Stack Overflow.',
        ),
        LI(
          'Recordings from here are read by the official library, and the fingerprints of the message types that we have compared are the same as the official ones.',
        ),
      ),
      h('h2', {}, 'What we do not know'),
      h(
        'ul',
        {},
        LI('Whether people learn well with this site. A study is planned, but nobody has done it yet.'),
        LI(
          'How close Nav2, MoveIt 2, SLAM and Gazebo are. Their commands and settings look like the originals. Paths, times and numbers do not, and they are not part of the comparison above.',
        ),
        LI(
          'The site is developed in Chrome. In December 2026 it also ran without faults in Edge 159, Firefox 162 and WebKit 27, the engine of Safari: pages, a level, Python, C++, physics and 3D. Nobody has tested it on a real iPhone, iPad or Android phone yet, only with their window sizes. The levels with C++ need at least Chrome or Edge 137, Firefox 153 or Safari 27.',
        ),
      ),
      h('h2', { id: 'copy' }, 'What you may do with it'),
      h(
        'p',
        {},
        'The website is free to use. The code, the lessons, the pictures and the design are not free to copy.',
      ),
      h(
        'ul',
        {},
        LI(
          B('Yes: '),
          'use it alone, in class, in a club or at work. Link to it, show it, record it, print pages for your class, and quote short parts with a link.',
        ),
        LI(
          B('Yours: '),
          'everything that you write here or download with a button. The small programs from the lessons may go into your own projects, without naming us.',
        ),
        LI(
          B('No: '),
          'copying the site, or large parts of it, to make another website, app, course or book. Selling it. Using the name NodeToRobot or its logo for something else.',
        ),
      ),
      h(
        'p',
        {},
        'You would like to do something that is not on this list? Ask first. Copyright 2026, all rights reserved. Parts by other people keep ',
        A('vendor/LICENSES.txt', 'their own licences'),
        '.',
      ),
      h('h2', {}, 'Independent'),
      h(
        'p',
        {},
        'NodeToRobot is a free project for students and everybody who works with robots. ROS is a trademark of Open Source Robotics Foundation, Inc. This site is independent and not endorsed by it, nor by the makers of the other programs that are named here. It contains programs and fonts by other people. They are named, with their licences, in ',
        A('vendor/LICENSES.txt', 'this list'),
        '.',
        CONFIG.source ? [' The source code is ', A(CONFIG.source, 'here'), '.'] : '',
      ),
      h(
        'p',
        {},
        'Found a mistake? ',
        h('a', { href: '#about', 'data-feedback': '' }, 'Report it'),
        '. The most useful report is a command, what it says here, and what it says on your computer.',
      ),
    ),
  );
  if (/^(copy|who|checked)$/.test(part || ''))
    requestAnimationFrame(() => document.getElementById(part)?.scrollIntoView());
}
