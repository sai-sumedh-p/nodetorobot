// Which address belongs to which page.
//
// In the code and in the texts, a page has a short name with a hash sign:
//
//   #c1                    a level
//   #concepts/topics       an explanation
//   #tools/model/so101     a tool, and what to open in it
//
// People, search engines and other sites see a readable address instead:
//
//   /levels/5-1-workspaces-packages-and-colcon
//   /learn/topics
//   /tools/urdf-viewer#so101
//
// What comes after the page name (a robot, a date, a place on the page) stays
// behind the hash sign, because it does not make another page.
import { ALL_IDS, TRACKS } from '../content/tracks.js';
import { LEVELS, code, titleOf } from '../content/levels.js';

/** Pages with one fixed address. */
const FIXED = {
  start: '/start',
  check: '/find-your-level',
  levels: '/levels',
  concepts: '/learn',
  practice: '/practice',
  drills: '/drills',
  sandbox: '/simulator',
  write: '/write',
  tools: '/tools',
  reference: '/reference',
  cheatsheet: '/cheat-sheet',
  exam: '/lab-exam',
  exercises: '/exercises',
  progress: '/progress',
  course: '/course',
  teach: '/teachers',
  verify: '/check-a-report',
  survey: '/survey',
  reports: '/reports',
  about: '/about',
  offline: '/offline',
  privacy: '/privacy',
  film: '/film',
};

/** The tools under the names that people search for. */
export const TOOL_PATHS = {
  model: 'urdf-viewer',
  recording: 'rosbag-viewer',
  physics: 'mujoco-online',
  qos: 'qos-checker',
  angles: 'quaternion-converter',
  serial: 'serial-plotter',
  container: 'project-generator',
  blocks: 'ros2-block-editor',
  route: 'path-planning-simulator',
  grip: 'robot-dynamics-simulator',
};

/** Parts of the front page that can be linked to. */
export const HOME_PARTS = new Set([
  'home',
  'what',
  'begin',
  'road',
  'proof',
  'build',
  'broken',
  'home-tools',
  'inside',
  'own',
  'measured',
  'open-source',
  'faq',
  ...TRACKS.map((t) => `track-${t.id}`),
]);

/** Families of pages: the address in front, the name in front. */
const FAMILIES = [
  ['/drills/', 'drill-'],
  ['/challenges/', 'challenge-'],
  ['/lab-exam/', 'exam-'],
  ['/exercises/', 'exercise-'],
];

const flip = (o) => Object.fromEntries(Object.entries(o).map(([a, b]) => [b, a]));
const PAGE_AT = flip(FIXED);
const TOOL_AT = flip(TOOL_PATHS);
const LEVEL_BY_CODE = new Map(ALL_IDS.map((id) => [code(id).replace('.', '-'), id]));

/** "Boss: the robot ignores you" becomes "boss-the-robot-ignores-you". */
const slug = (text) =>
  text
    .toLowerCase()
    .replace(/c\+\+/g, 'cpp')
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const withRest = (path, rest) => (rest ? `${path}#${rest}` : path);

/**
 * The address of a page: pathOf('#tools/model/so101') is '/tools/urdf-viewer#so101'.
 * Returns null for a name that is not a page, such as a place on this one.
 */
export function pathOf(name) {
  const [page, ...more] = name.replace(/^#/, '').split('/');
  const rest = more.join('/');
  if (page === 'home') return '/';
  if (HOME_PARTS.has(page)) return `/#${page}`;
  if (page in LEVELS) return withRest(`/levels/${code(page).replace('.', '-')}-${slug(titleOf(page))}`, rest);
  if (page === 'tools' && TOOL_PATHS[more[0]])
    return withRest(`/tools/${TOOL_PATHS[more[0]]}`, more.slice(1).join('/'));
  if (page === 'commands' && /^[a-z][a-z0-9-]+$/.test(more[0] || ''))
    return withRest('/commands/' + more[0], more.slice(1).join('/'));
  if (page === 'concepts' && /^[a-z][a-z0-9-]*$/.test(more[0] || ''))
    return withRest(`/learn/${more[0]}`, more.slice(1).join('/'));
  if (page in FIXED) return withRest(FIXED[page], rest);
  for (const [path, before] of FAMILIES) {
    if (!page.startsWith(before)) continue;
    const [, id, number] = /^(.+?)(?:-(\d+p?(?:-exam)?))?$/.exec(page.slice(before.length));
    return withRest(`${path}${id}`, number || rest);
  }
  return null;
}

/**
 * The name of the page at an address, the other way round. The hash belongs to
 * it: nameAt('/tools/urdf-viewer', '#so101') is 'tools/model/so101'.
 * Returns null for an address that no page of the app has.
 */
export function nameAt(pathname, hash = '') {
  const path = pathname.replace(/\/(index\.html)?$/, '').replace(/\.html$/, '') || '/';
  const rest = decodeURIComponent(hash.replace(/^#/, ''));
  const plus = (name) => (rest ? `${name}/${rest}` : name);
  if (path === '/') return rest || 'home'; // old links looked like /#concepts/topics
  if (PAGE_AT[path]) return plus(PAGE_AT[path]);
  const [, area, last] = /^\/([a-z-]+)\/([^/]+)$/.exec(path) || [];
  if (area === 'levels') {
    const id = LEVEL_BY_CODE.get(/^\d+-\d+/.exec(last)?.[0]);
    return id ? plus(id) : null;
  }
  if (area === 'tools') return TOOL_AT[last] ? plus(`tools/${TOOL_AT[last]}`) : null;
  if (area === 'commands' && /^[a-z][a-z0-9-]+$/.test(last)) return plus('commands/' + last);
  if (area === 'learn') return plus(`concepts/${last}`);
  for (const [at, before] of FAMILIES)
    if (at === `/${area}/`)
      return /^\d+p?(-exam)?$/.test(rest) ? `${before}${last}-${rest}` : `${before}${last}`;
  return null;
}

/** For links in templates and texts: names become addresses, the rest stays. */
export const linkTo = (href) => (href.startsWith('#') && pathOf(href)) || href;
