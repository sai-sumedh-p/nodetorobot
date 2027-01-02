// Title and description of every page: for the browser tab, for search engines,
// and for links that people send to each other.
import { pages as commandPages } from '../content/command-pages.js';
import { CONCEPTS } from '../content/concepts.js';
import { LEVELS, code, minutesOf } from '../content/levels.js';
import { TOOL_META } from '../content/toolpages.js';
import { trackOf } from '../content/tracks.js';
import { EXERCISES } from '../content/exerciselist.js';

const FIXED = {
  start: [
    'Learn ROS 2: where to begin',
    'New to ROS 2, Linux or Python? Answer one question and get the right first step. Free, in the browser, nothing to install.',
  ],
  check: [
    'ROS 2 test: find your level',
    'A short test that finds out how much ROS 2 you know already, and which level of the course fits you.',
  ],
  levels: [
    'ROS 2 course: 70 hands-on levels',
    'A free ROS 2 course in the browser: 12 tracks with 70 levels, from the first Linux command to Nav2, MoveIt 2 and real robots. You type real commands, and a robot answers.',
  ],
  concepts: [
    'ROS 2 tutorials: interactive, and explained simply',
    'All ideas of ROS 2 in plain English, from nodes and topics to navigation and robot arms, with pictures, commands and code that you can try on the page.',
  ],
  practice: [
    'ROS 2 practice: broken robots, challenges and projects',
    'Practise ROS 2 on robots that do not work. Find the fault with ros2 commands, or write code that is measured: fast, exact, economical.',
  ],
  drills: [
    'ROS 2 debugging practice: find the fault',
    'Broken robots, and broken workspaces: find the fault with ros2 topic, node, param and tf2 commands, or repair what colcon, package.xml, CMake and rosdep complain about.',
  ],
  sandbox: [
    'Free ROS 2 simulator online: run it in your browser',
    'A browser-based ROS 2 simulator: ros2 commands, turtlesim, your own Python and C++ nodes, SLAM and Nav2. Free, no Ubuntu or Docker to install, and no account.',
  ],
  tools: [
    'Free online tools for ROS 2',
    'URDF viewer, rosbag2 viewer, MuJoCo physics lab, QoS checker, quaternion converter and more. They run in your browser, and your files stay on your computer.',
  ],
  reference: [
    'ROS 2 commands: a reference with errors and words',
    'All important ros2 and colcon commands with examples, message types, error messages with what helps, and a glossary in plain English.',
  ],
  cheatsheet: [
    'ROS 2 cheat sheet: commands on one page, with a PDF',
    'The ros2, colcon and Linux commands that you need every day, each with an example to copy. Read it here or download the PDF: one sheet of A4, two sides, free.',
  ],
  write: [
    'ROS 2 node generator: write your own nodes',
    'Make a ROS 2 node in Python or C++ in the browser: publisher, subscriber, service, action or parameter. A complete package, every line explained, built and run on the page.',
  ],
  exercises: [
    'ROS 2 exercises with solutions, checked for you',
    'Write whole ROS 2 systems in Python or C++: three nodes, custom messages, services, actions, parameters. Nine kinds, 999 questions each, with a tutor and complete solutions. Free, in the browser.',
  ],
  exam: [
    'ROS 2 lab exam: programs, viva questions and a plan',
    'Prepare for a practical exam in ROS 2: nine programs that colleges ask for, 78 viva questions with answers, and a plan for every day until the exam.',
  ],
  teach: [
    'Teach ROS 2 without installing it',
    'Free material for a ROS 2 course: lessons in the browser, ready-made course plans, proof of work from students, and a table for the whole class.',
  ],
  about: [
    'About NodeToRobot',
    'Who built NodeToRobot, what is real and what is simulated, where the facts come from, and how it is checked against the real ROS 2.',
  ],
  film: [
    'The film: learn ROS 2 in a browser',
    'NodeToRobot in 54 seconds: real commands, Python and C++, robots with real physics, and 126 broken robots to repair. Free, in the browser.',
  ],
  privacy: ['Privacy', 'What NodeToRobot keeps about you, where, and how to delete it.'],
  offline: ['Use it without internet', 'Prepare a ZIP, start the site on a lab computer and save a report.'],
  progress: ['Your progress', 'Your levels, medals and records.'],
  course: ['A course', 'A course that a teacher has put together.'],
  verify: ['Check a report', 'Teachers check here what students hand in.'],
  survey: ['How was it?', 'A few questions about NodeToRobot.'],
  reports: ['Reports', 'What visitors have reported, for the owner of the site.'],
};

/** Pages that are only about the person who looks at them. Nobody should find them with a search. */
export const PERSONAL = new Set(['progress', 'course', 'verify', 'survey', 'reports']);

/** Returns { title, about } for the name of a page (see routes.js), or null. */
export function metaOf(name) {
  const [page, sub] = (name || '').split('/');
  if (page in LEVELS) {
    const [title, goal] = LEVELS[page];
    return {
      title: `${title} | ROS 2 course, level ${code(page)}`,
      about: `${goal} Level ${code(page)} of a free ROS 2 course in the browser, track “${trackOf(page).name}”. About ${minutesOf(page)} minutes, nothing to install.`,
    };
  }
  if (page === 'commands' && commandPages.has(sub)) {
    const { name, one } = commandPages.get(sub);
    return {
      title: name + ' example, options and output',
      about: one + ' Run the example in a simulated ROS 2 terminal.',
    };
  }
  if (page === 'concepts' && CONCEPTS.has(sub)) {
    const c = CONCEPTS.get(sub);
    return {
      title: `${/ROS ?2/.test(c.name) ? c.name : `${c.name} in ROS 2`}, explained simply`,
      about: `${c.one.replace(/`/g, '')} With pictures, commands and code that you can try in the browser.`,
    };
  }
  const x = /^exercise-([a-z]+)/.exec(page || '')?.[1];
  if (EXERCISES[x])
    return {
      title: `${EXERCISES[x][0]} | ROS 2 exercise with solution`,
      about: `${EXERCISES[x][1]} ${x === 'inspect' ? 'A ROS 2 exercise' : x === 'repair' ? 'A ROS 2 exercise in Python' : 'A ROS 2 exercise in Python or C++'} that is checked in the browser, with hints and a complete solution.`,
    };
  if (page === 'tools' && TOOL_META[sub]) return TOOL_META[sub];
  const [title, about] = FIXED[page] || [];
  return title ? { title, about } : null;
}
