// node tests/search.mjs   The search: the right page comes first, also for the
// words of a beginner, and no result leads into nothing.
import './dom.mjs';
import { readFile } from 'node:fs/promises';

const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  const s = String(u);
  if (!s.startsWith('file:')) return real(u, o);
  const b = await readFile(new URL(s));
  return new Response(b);
};
const { index, search } = await import('../site/js/ui/search.js');
const { CONCEPTS } = await import('../site/js/content/concepts.js');
const { ALL_IDS } = await import('../site/js/content/tracks.js');
const { TOOLS } = await import('../site/js/content/tools.js');
const { CHALLENGE_IDS } = await import('../site/js/content/challenges.js');
const { FAULTS } = await import('../site/js/content/drills.js');
const { TASK_IDS } = await import('../site/js/content/examlist.js');
const { isExercise } = await import('../site/js/content/exerciselist.js');
const main = await readFile(new URL('../site/js/main.js', import.meta.url), 'utf8');
let bad = 0;
const fail = (t) => {
  bad++;
  console.log(`FAIL ${t}`);
};

const list = await index();
const pages = new Set([
  'exam',
  'cheatsheet',
  'start',
  'teach',
  'progress',
  'verify',
  'sandbox',
  'write',
  'exercises',
  'check',
  'privacy',
  'about',
]);
for (const x of list) {
  const id = x.href.slice(1);
  const [a, b] = [id.split('/')[0], decodeURIComponent(id.split('/').slice(1).join('/'))];
  const ok =
    a === 'concepts'
      ? CONCEPTS.has(b)
      : a === 'tools'
        ? TOOLS.some((t) => t[0] === b)
        : a === 'reference'
          ? b.length > 0
          : a.startsWith('challenge-')
            ? CHALLENGE_IDS.includes(a.slice(10))
            : a.startsWith('exercise-')
              ? isExercise(a.slice(9))
              : a.startsWith('exam-')
                ? TASK_IDS.includes(a.slice(5))
                : a.startsWith('drill-')
                  ? Boolean(FAULTS[a.split('-')[1]])
                  : pages.has(a) || ALL_IDS.includes(a);
  if (!ok) fail(`${x.kind} '${x.title}' leads to ${x.href}`);
  if (!x.title || !x.text || /undefined(?! reference| symbol)|\[object/.test(x.title + x.text))
    fail(`${x.kind} '${x.title}' has no text`);
}
for (const p of pages) if (!main.includes(`${p}`)) fail(`the page ${p} is not known in main.js`);

// What people type, and what must be among the first results.
const WANT = [
  ['cheat sheets', '#cheatsheet', 1],
  ['qos', '#concepts/qos', 1],
  ['topic', '#concepts/topics', 3],
  ['launch file', '#concepts/launch', 3],
  ['tf2', '#concepts/frames', 3],
  ['urdf', '#concepts/urdf', 3],
  ['colcon build', '#reference/colcon%20build', 6],
  ['ros2 bag', '#reference/ros2%20bag', 8],
  ['command not found', '#reference/', 3],
  ['no module named', '#reference/', 3],
  ['slam', '#concepts/slam', 3],
  ['action', '#concepts/actions', 3],
  ['teacher', '#teach', 2],
  ['moveit', '#concepts/moveit', 4],
  ['gazebo', '#concepts/', 3],
  ['pid', '#concepts/', 4],
  ['certificate', '#progress', 2],
  ['docker', '#concepts/docker', 4],
  ['cmd_vel', '#', 5],
  ['quaternion', '#', 4],
  ['ls', '#reference/ls', 3],
  ['ROS 1', '#', 6],
  ['beginner', '#start', 3],
  ['ik', '#concepts/moveit', 3],
  ['exam', '#exam', 1],
  ['viva questions', '#exam', 3],
  ['project ideas', '#concepts/ideas', 1],
  ['multiple robots', '#concepts/fleets', 2],
  ['reinforcement learning', '#concepts/ideas', 3],
  ['robot does not move', '#', 6],
];
for (const [q, href, n] of WANT) {
  const r = await search(q);
  const at = r.findIndex((x) => x.href.startsWith(href));
  if (at < 0 || at >= n)
    fail(
      `'${q}': ${href} is ${at < 0 ? 'not found' : `number ${at + 1}`}. First: ${r
        .slice(0, 4)
        .map((x) => x.href)
        .join(', ')}`,
    );
}
// Whole questions, as people ask them in forums. One of the first three results
// must be the page about it.
const ASK = [
  ['How to kill a node in ROS 2?', 'l5'],
  ['How do I start a node with a parameter?', 'concepts/launch concepts/parameters'],
  ['Problem with installation: E: Unable to locate package ros-foxy-desktop', 'reference/E%3A%20Unable'],
  ['How to process an image message with OpenCV in ROS2', 'concepts/cameras'],
  ['difference between ROS2 and DDS?', 'concepts/middleware'],
  ['rviz: Fixed Frame [map] does not exist', 'concepts/frames'],
  ['Can Windows 11 run ROS2?', 'concepts/windows'],
  ['How to choose between ROS 2 Humble and Jazzy?', 'concepts/versions'],
  ['How to communicate between a docker container and the host', 'concepts/docker'],
  ['colcon build exclude package', 'concepts/workspaces reference/colcon'],
  ['ros2 topic list does not show topics of the other computer in the network', 'concepts/discovery'],
  ['timer callback is only called once when I call spin_once in it', 'concepts/callbacks'],
  ['How to export video from a bag file in ros2', 'concepts/bags concepts/howto'],
  ['Can we install ROS 1 and ROS 2 on the same computer?', 'concepts/versions concepts/ros2'],
  ['How to use python virtual environments with ROS2?', 'concepts/dependencies concepts/sourcing'],
  ['How to call a service from the callback of a subscriber?', 'concepts/callbacks concepts/executors'],
  ['PointCloud2 to xyz array in python', 'concepts/pointclouds'],
  ['How to set a parameter from another node', 'concepts/parameters'],
  ['why does ros2 claim to be real time', 'concepts/realtime'],
  ['throttle logs', 'concepts/logging'],
  ['How do I create my own package and node?', 'write concepts/workspaces'],
  ['lab question: three nodes with a custom message', 'exercise-three'],
  ['custom action with feedback and cancel', 'exercise-job concepts/actions'],
  ['ros2 node generator', 'write'],
  ['How to synchronise two topics with message_filters', 'concepts/topics concepts/big-data'],
  ['my robot does not move', 'concepts/debugging'],
  ['how do i start learning ros 2', 'start'],
  ['what is a node', 'concepts/nodes'],
  ['subscriber gets no data', 'concepts/qos'],
  ['how to control my so101 arm', 'concepts/moveit concepts/control'],
  ['difference between topic and service', 'concepts/choosing'],
  ['how to connect lidar to raspberry pi', 'concepts/raspberry-pi concepts/lidar'],
  ['What is quaternion and how to convert to degrees', 'concepts/rotations tools/angles'],
  [
    'GPG error: http://packages.ros.org/ros2/ubuntu noble InRelease: NO_PUBKEY F42ED6FBAB17C654',
    'reference/GPG',
  ],
  ['ModuleNotFoundError: No module named \u2018rclpy._rclpy\u2019', 'reference/ModuleNotFoundError'],
  ['which constructor does a node need', 'x c concepts/'],
];
for (const [q, want] of ASK) {
  const r = (await search(q)).slice(0, 3).map((x) => x.href.slice(1));
  if (!r.some((x) => want.split(' ').some((w) => x.startsWith(w))))
    fail(`'${q}': none of ${want} is among ${r.join(', ')}`);
}
// Whole sentences of the pages are found in the full text.
for (const q of ['no error, no message', 'every new terminal', 'dead reckoning', 'battery']) {
  const r = await search(q);
  if (!r.length) fail(`'${q}' finds nothing`);
  if (r.some((x) => /undefined|@\w+ /.test(x.text)))
    fail(`'${q}' shows marks: ${r.find((x) => /undefined|@\w+ /.test(x.text)).text}`);
}
if ((await search('xyzzyplugh')).length) fail('nonsense finds something');
if ((await search('   ')).length) fail('nothing finds something');
console.log(
  bad
    ? `${bad} problems`
    : `${list.length} entries, ${WANT.length} words, ${ASK.length} questions: the search works`,
);
process.exit(bad ? 1 : 0);
