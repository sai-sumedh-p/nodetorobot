// node tests/routes.mjs   Every page has one address, and every address leads
// back to the same page. Links that people have shared must never break.
import { CHALLENGE_IDS } from '../site/js/content/challenges.js';
import { pages as commandPages } from '../site/js/content/command-pages.js';
import { CONCEPTS } from '../site/js/content/concepts.js';
import { FAULT_IDS } from '../site/js/content/drills.js';
import { TASK_IDS } from '../site/js/content/examlist.js';
import { TOOLS } from '../site/js/content/tools.js';
import { ALL_IDS } from '../site/js/content/tracks.js';
import { metaOf, PERSONAL } from '../site/js/core/meta.js';
import { EXERCISE_IDS } from '../site/js/content/exerciselist.js';
import { TOOL_PATHS, linkTo, nameAt, pathOf } from '../site/js/core/routes.js';

let bad = 0;
const check = (what, is, want) => {
  if (is === want) return;
  bad++;
  console.log(`FAIL ${what}: ${is} instead of ${want}`);
};
const back = (path) => {
  const [p, hash = ''] = path.split('#');
  return nameAt(p, hash);
};

const fixed =
  'start check levels concepts practice drills sandbox write exercises tools reference cheatsheet exam progress course teach verify survey reports about privacy film'.split(
    ' ',
  );
const names = [
  ...fixed,
  ...ALL_IDS,
  ...[...commandPages.keys()].map((id) => 'commands/' + id),
  ...[...CONCEPTS.keys()].map((c) => `concepts/${c}`),
  ...TOOLS.map(([t]) => `tools/${t}`),
  ...FAULT_IDS.flatMap((k) => [`drill-${k}`, `drill-${k}-17`, `drill-${k}-17p`]),
  ...CHALLENGE_IDS.map((c) => `challenge-${c}`),
  ...TASK_IDS.map((t) => `exam-${t}`),
  ...EXERCISE_IDS.flatMap((t) => [`exercise-${t}`, `exercise-${t}-17`, `exercise-${t}-17-exam`]),
  'tools/model/so101',
  'tools/model/https://github.com/owner/robot/blob/main/robot.urdf',
  'exam/2026-12-30',
  'progress/keep',
  'about/who',
  'drills/workspaces',
  'c1/2',
];
const seen = new Map();
for (const name of names) {
  const path = pathOf(`#${name}`);
  if (!path) {
    check(name, 'no address', 'an address');
    continue;
  }
  check(`${name} at ${path}`, back(path), name);
  if (seen.has(path)) check(path, `used by ${seen.get(path)} and ${name}`, 'one page');
  seen.set(path, name);
  if (!/^\/[a-z0-9/-]*(#.*)?$/.test(path)) check(name, path, 'a plain address');
}

// Addresses from older versions, and ones that people type by hand.
check('a level whose title has changed', nameAt('/levels/3-1-an-older-title'), 'a1');
check('an old link', back('/#concepts/topics'), 'concepts/topics');
check('with .html', nameAt('/learn/topics.html'), 'concepts/topics');
check('with a slash at the end', nameAt('/levels/'), 'levels');
check('the front page', nameAt('/'), 'home');
check('a level that does not exist', nameAt('/levels/99-1-x'), null);
check('a guide is not a page of the app', nameAt('/guides/ros2-roadmap'), null);
check('a place on this page', linkTo('#main'), '#main');
check('another website', linkTo('https://docs.ros.org/'), 'https://docs.ros.org/');
check('all tools have a name for the address', Object.keys(TOOL_PATHS).length, TOOLS.length);

// Every page has a title and a description that fit into the results of a search.
for (const name of names.filter(
  (n) => !/^(drill|challenge|exam)-|\/(so101|https)|\/keep|\/who|2026|c1\/2/.test(n),
)) {
  const meta = metaOf(name);
  if (!meta?.title || !meta.about) {
    check(`title of ${name}`, 'missing', 'there');
    continue;
  }
  if (meta.title.length > 78) check(`title of ${name}`, `${meta.title.length} letters`, 'at most 78');
  if (!PERSONAL.has(name) && (meta.about.length < 50 || meta.about.length > 330))
    check(`description of ${name}`, `${meta.about.length} letters`, '50 to 330');
}
console.log(bad ? `${bad} problems` : `${seen.size} addresses, there and back`);
process.exit(bad ? 1 : 0);
