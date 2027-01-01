// Search over the whole site: names first, and then the full text of all
// explanations and levels, which is fetched when somebody searches. People also
// type whole questions and paste error messages. Then the pages are ranked by
// how many of the rare words they have, and known messages come first.
import { clearSearch, h, icon } from './dom.js';
import { ALL_IDS, TRACKS } from '../content/tracks.js';
import { LEVELS, code } from '../content/levels.js';
import { CONCEPTS, GROUPS } from '../content/concepts.js';
import { TOOLS } from '../content/tools.js';
import { FAULTS, WORKSPACES } from '../content/drills.js';
import { COMMANDS, GLOSSARY } from '../content/commands.js';
import { ERRORS, decodeAll } from '../content/errors.js';
import { MAN } from '../content/man.js';
import { TASKS } from '../content/examlist.js';
import { EXERCISES } from '../content/exerciselist.js';
import { challenges } from '../content/challenges.js';
import { go as visit } from '../core/go.js';
import { asset } from '../core/where.js';

const PAGES = [
  ['Cheat sheets', 'Commands and programs for ten labs', 'cheatsheet', 'cheat sheet commands A4 PDF print'],
  [
    'Start here',
    'Which way through the site is right for you',
    'start',
    'begin beginner new help first learn learning roadmap path order scratch zero',
  ],
  [
    'For teachers and clubs',
    'Make a course and give your students a link',
    'teach',
    'class school lesson course workshop classroom',
  ],
  [
    'Your progress',
    'Levels, medals, certificate, report',
    'progress',
    'certificate xp save load file account sign in report',
  ],
  ['Check a report', 'See what somebody has done, and run their programs again', 'verify', 'proof portfolio'],
  [
    'Write your own nodes',
    'Say what a node should do, and get a package that works, every line explained',
    'write',
    'node maker generator template create new package publisher subscriber service action parameter python cpp boilerplate',
  ],
  [
    'Exercises',
    'Whole systems to write from an empty folder, checked for you',
    'exercises',
    'exercise question practice problem lab assignment homework three nodes custom message solution mock exam test clock timer',
  ],
  ['Simulator', 'A whole ROS 2 computer without a task', 'sandbox', 'sandbox terminal playground try free'],
  [
    'Practise for a lab exam',
    'A plan for every day, programs to write from an empty file, and the questions of the viva',
    'exam',
    'exam practical viva oral questions answers college university plan preparation cheat sheet interview',
  ],
  [
    'Cheat sheet',
    'The commands for every day on one sheet, to read or as a PDF',
    'cheatsheet',
    'cheat sheet cheatsheet commands list pdf print download handout paper summary',
  ],
  ['Find your level', 'Twelve questions that show where to begin', 'check', 'test quiz placement'],
  ['Privacy', 'What is stored about you', 'privacy', 'data cookies'],
  [
    'About this site',
    'How it is made, where the facts come from, what is simulated',
    'about',
    'sources real simulation licence',
  ],
];
// Words that people search for when they need such an exercise.
const EXERCISE = {
  report: 'publisher custom message msg nested geometry_msgs rclpy lab question',
  decide: 'subscriber publisher threshold limit parameter guard monitor lab question',
  repair: 'debug fix broken program error traceback exception mistakes bug find lab question',
  inspect: 'ros2 node topic param doctor cli commands qos duplicate name lab question',
  three: 'publisher subscriber logger custom message msg parameter guard three node system lab question',
  stop: 'emergency stop obstacle range twist pose bool interlock safety monitor lab question',
  ask: 'service client server custom srv lab question',
  job: 'action server custom action feedback cancel lab question',
  hard: 'watchdog timeout latched stop reset trigger qos transient local yaml launch safety lab question',
};
// What lab lists call these programs.
const EXAM = {
  commands: 'lab turtlesim spawn bag command line tools',
  talker: 'lab publisher subscriber publish subscribe python chatter string node package simple',
  circle: 'lab turtlesim twist cmd_vel motion move velocity parameter',
  adder: 'lab service client server add two ints numbers',
  launch: 'lab launch file multiple nodes mimic namespace remap',
  square: 'lab turtlesim sequence of moves trajectory shape square',
  base: 'lab urdf mobile robot model differential drive wheels chassis rviz description',
  interface: 'lab custom message srv msg interface square of a number service',
  fibonacci: 'lab action server client feedback goal result fibonacci',
};
const clean = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bros ([12])\b/g, 'ros$1');

let names = null;
let texts = null;
export async function index() {
  if (names) return names;
  const list = [];
  const add = (kind, title, text, href, words = '', weight = 0) =>
    list.push({ kind, title, text, href, t: clean(title), all: clean(`${title} ${text} ${words}`), weight });
  for (const [t, x, id, w] of PAGES) add('Page', t, x, `#${id}`, w, 1);
  for (const g of GROUPS)
    for (const [id, name, one, , words] of g.items)
      add('Explanation', name, one, `#concepts/${id}`, `${words} ${id}`, 3);
  for (const id of ALL_IDS) {
    const [t, x, , , nick] = LEVELS[id];
    add(`Level ${code(id)}`, t, x, `#${id}`, `${nick} ${TRACKS.find((r) => r.id === id[0]).name}`, 2);
  }
  for (const [id, t, x, w] of TOOLS) add('Tool', t, x, `#tools/${id}`, w, 2);
  for (const c of (await challenges()).values())
    add('Challenge', c.title, c.goal, `#challenge-${c.id}`, c.what, 1);
  for (const [k, [t, x]] of Object.entries(TASKS)) add('Exam program', t, x, `#exam-${k}`, EXAM[k], 2);
  for (const [k, [t, x]] of Object.entries(EXERCISES))
    add('Exercise', t, x, `#exercise-${k}`, EXERCISE[k], 2);
  for (const [k, v] of Object.entries(FAULTS))
    add(
      WORKSPACES[k] ? 'Broken workspace' : 'Broken robot',
      v.title,
      v.line?.replaceAll('`', '') || v.area,
      `#drill-${k}-7`,
      WORKSPACES[k] ? 'drill fault colcon build package workspace' : 'drill fault',
      0,
    );
  for (const [t, , cmds] of COMMANDS)
    for (const [c, w, ex] of cmds)
      add(
        'Command',
        c,
        w,
        `#reference/${encodeURIComponent(
          c
            .replace(/\s*[<"\\[(].*$/, '')
            .replace(/\s*\.\.\.$/, '')
            .trim(),
        )}`,
        `${t} ${ex}`,
        1,
      );
  for (const [n, m] of Object.entries(MAN))
    add('Linux command', n, m[0], `#reference/${encodeURIComponent(n)}`, m[1], 1);
  for (const e of ERRORS)
    add(
      'Message',
      e.say,
      e.why,
      `#reference/${encodeURIComponent(e.say.slice(0, 60))}`,
      `${e.fix} ${e.words || ''}`,
      0,
    );
  for (const [t, d, lv] of GLOSSARY) add('Term', t, d, `#reference/${encodeURIComponent(t)}`, lv, 0);
  return (names = list);
}
// The words of the pages, without code marks and settings.
const plain = (s) =>
  s
    .replace(/^@(code|try|lab|stage|bg|see|run|key|put|solve|pic|play|next|doc|views|file)\b.*$/gm, ' ')
    .replace(/```\S*/g, ' ')
    .replace(/^@\w+\s?/gm, '')
    .replace(/[`*#|>]/g, ' ')
    .replace(/\]\([^)]*\)/g, ' ')
    .replace(/[[\]]/g, ' ')
    .replace(/\s+/g, ' ');
async function load() {
  return (texts ??= (async () => {
    const get = async (u) => {
      const r = await fetch(asset(`js/content/${u}`));
      return r.ok ? r.text() : '';
    };
    const cut = (t) =>
      t
        .replace(/\r/g, '')
        .split(/^# (?=[\w-]+$)/m)
        .slice(1)
        .map((x) => {
          const i = x.indexOf('\n');
          return [x.slice(0, i).trim(), plain(x.slice(i))];
        });
    const out = [];
    const [con, lev] = await Promise.all([
      Promise.all(GROUPS.map((g) => get(`concepts/${g.id}.md`))),
      Promise.all(TRACKS.map((t) => get(`${t.id}.md`))),
    ]);
    for (const t of con)
      for (const [id, x] of cut(t))
        if (CONCEPTS.has(id))
          out.push({
            kind: 'Explanation',
            title: CONCEPTS.get(id).name,
            href: `#concepts/${id}`,
            x,
            c: clean(x),
          });
    for (const t of lev)
      for (const [id, x] of cut(t))
        if (LEVELS[id])
          out.push({ kind: `Level ${code(id)}`, title: LEVELS[id][0], href: `#${id}`, x, c: clean(x) });
    return out;
  })().catch(() => {
    texts = null;
    return [];
  }));
}
// ---- whole questions ----
// Words that say nothing about the subject. The names of ROS versions are among
// them, because nearly every question has one.
const EMPTY = new Set(
  'a an the i im we you my our your it its this that these those is are was be been am do does did done dont doesnt isnt cant cannot can could should would will not no to of in on at by for from with without and or but if as so than then there here how what why when where which who whose vs versus between about into onto over under up out off use used using uses want need get getting got have has having had make makes making way ways thing things something anything someone any some all more most other another one two while after before again just only also very really still even please help solved fixed problem problems issue issues question error errors fail fails failed failing work works working correctly properly through via during inside within same different know find seem seems like let try tried trying able possible me ros ros2 ros-foxy humble jazzy foxy galactic iron kilted rolling lyrical dashing eloquent crystal ubuntu 20.04 22.04 24.04 26.04 18.04 tutorial tutorials example examples following follow'.split(
    ' ',
  ),
);
const VERSION = new Set([
  'humble',
  'jazzy',
  'foxy',
  'galactic',
  'iron',
  'kilted',
  'rolling',
  'lyrical',
  'dashing',
  'eloquent',
  'noetic',
  'ros1',
]);
const stem = (w) => {
  if (w.length < 5 || /[_\d/.-]/.test(w)) return w;
  let x = w
    .replace(/ies$/, 'y')
    .replace(/(ch|sh|ss|x)es$/, '$1')
    .replace(/([^su])s$/, '$1');
  const y = x.replace(/(?:ations?|ing|ed|ers?|ors?)$/, '');
  if (y.length > 3 && y !== x) x = y.replace(/([bdfgmnprt])\1$/, '$1');
  return x.length > 4 ? x.replace(/e$/, '') : x;
};
// What people call a thing, and what the pages call it.
const ALSO = new Map(
  Object.entries({
    webcam: 'camera image usb_cam',
    gmapping: 'slam map',
    learn: 'start beginner',
    mov: 'cmd_vel drive debugging',
    pubkey: 'key signature',
    gpg: 'key signature',
    link: 'cmake target_link_libraries',
    cmakelist: 'package cmake',
    cpplint: 'testing style',
    ament_cpplint: 'testing style',
    flake8: 'testing style',
    lint: 'testing style',
    format: 'style',
    int8multiarray: 'message array publisher',
    float64multiarray: 'message array publisher',
    float32multiarray: 'message array publisher',
    debug: 'debugging',
    crash: 'debugging',
    websocket: 'foxglove bridge',
    browser: 'foxglove bridge',
    data: 'message',
    receiv: 'subscriber message qos',
    eigen3: 'rotation c++ package',
    eigen: 'rotation',
    leg: 'drives',
    quadrup: 'drives',
    gripper: 'moveit',
    arm: 'moveit',
    so101: 'moveit control',
    so100: 'moveit control',
    lerobot: 'moveit control',
    restart: 'lifecycle deploy',
    autostart: 'deploy',
    ros1: 'versions',
    rosbag1: 'bag recording versions',
    ros2bag: 'bag recording',
    rviz2: 'rviz',
    coexistenc: 'versions',
    kill: 'stop shutdown',
    terminat: 'kill stop shutdown nodes',
    exit: 'stop shutdown',
    gracefully: 'shutdown',
    catkin: 'versions',
    rospy: 'versions',
    roscpp: 'versions',
    noetic: 'versions',
    distro: 'versions',
    upgrad: 'versions',
    migrat: 'versions',
    rosbag: 'bag recording',
    rosbag2: 'bag recording',
    bag: 'recording',
    opencv: 'camera image',
    cv_bridge: 'camera image',
    imag: 'camera',
    pictur: 'camera image',
    video: 'camera image',
    param: 'parameter',
    yaml: 'parameter',
    remapp: 'remap names',
    namespac: 'names',
    msg: 'message interface',
    custom: 'interface own',
    win11: 'windows',
    win10: 'windows',
    wsl: 'windows',
    wsl2: 'windows',
    macos: 'mac',
    anaconda: 'python dependencies pip',
    conda: 'python dependencies pip',
    virtualenv: 'python dependencies pip',
    venv: 'python dependencies pip',
    pip: 'dependencies',
    thread: 'executor callback',
    concurrent: 'executor callback',
    parallel: 'executor callback',
    spin: 'executor callback',
    spin_onc: 'executor callback',
    rat: 'timer',
    sleep: 'timer',
    multicast: 'discovery network',
    unicast: 'discovery network',
    machin: 'network discovery',
    multipl: '',
    wifi: 'network',
    dds: 'middleware discovery',
    rmw: 'middleware',
    pointcloud2: 'point cloud',
    pointcloud: 'point cloud',
    pcl: 'point cloud',
    lidar: 'laser scan',
    laserscan: 'laser scan',
    transform: 'frame tf2',
    tf: 'frame tf2',
    quaternion: 'rotation',
    orientat: 'rotation',
    arduino: 'microcontroller serial',
    esp32: 'microcontroller',
    'micro-ros': 'microcontroller',
    alive: 'lifecycle diagnostics',
    heartbeat: 'liveliness',
    vscod: 'editor',
    ide: 'editor',
    intellisense: 'editor',
    cmak: 'package cmakelists',
    cmakelists: 'package cmake',
    symlink: 'symlink-install',
    '--symlink-install': 'symlink-install',
    workspac: 'workspace',
    clean: 'build install',
    'setup.bash': 'sourcing',
    'local_setup.bash': 'sourcing',
    sourc: 'sourcing',
    simulat: 'gazebo',
    gz: 'gazebo',
    ignit: 'gazebo',
    amcl: 'localization',
    ekf: 'fusion',
    robot_localizat: 'fusion',
    kalman: 'fusion',
    imu: 'fusion',
    odometry: 'odometry',
    nav2: 'navigation',
    teb: 'navigation controller',
    costmap: 'navigation',
    moveit2: 'moveit',
    controller_manager: 'ros2_control',
    ros2_control: 'control',
    loan: 'zero copy',
    'zero-copy': 'zero copy',
    latency: 'realtime measuring',
    slow: 'speed',
    fast: 'speed',
    faster: 'speed',
    test: 'testing',
    gtest: 'testing',
    pytest: 'testing',
    deb: 'deploy',
    boot: 'deploy systemd',
    systemd: 'deploy',
    startup: 'deploy systemd',
    secur: 'security',
    sros2: 'security',
    rosdep: 'dependencies',
  }),
);
const cut = (t) =>
  clean(t)
    .replace(/['"“”‘’`()[\]{}<>,;:!?|=*#\\]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[./]+|[./-]+$/g, '').replace(/^(\w{3,})\.(h|hpp|cpp|py|xml|yaml|so)$/, '$1'))
    .filter((w) => w.length > 1);
let bank = null;
// Every page as three sets of word stems: its name, its keywords, its text.
async function shelf() {
  return (bank ??= (async () => {
    const docs = new Map();
    const count = (t) => {
      const m = new Map();
      for (const w of cut(t)) {
        const k = stem(w);
        m.set(k, (m.get(k) || 0) + 1);
        if (/[_/-]/.test(w))
          for (const p of w.split(/[_/-]+/))
            if (p.length > 2) {
              const q = stem(p);
              m.set(q, (m.get(q) || 0) + 0.5);
            }
      }
      return m;
    };
    for (const x of await index())
      if (!docs.has(x.href))
        docs.set(x.href, { ...x, name: count(x.title), keys: count(x.all), body: new Map() });
    for (const p of await load()) {
      const d = docs.get(p.href);
      if (d) {
        d.body = count(p.c);
        d.x = p.x;
        d.c = p.c;
      }
    }
    const all = [...docs.values()];
    const df = new Map();
    for (const d of all)
      for (const w of new Set([...d.keys.keys(), ...d.body.keys()])) df.set(w, (df.get(w) || 0) + 1);
    return { all, idf: (w) => Math.log(1 + all.length / (1 + (df.get(w) || 0))), df };
  })());
}
const KINDS2 = {
  'Exam program': 1.15,
  Explanation: 1.25,
  Tool: 1.1,
  Page: 1,
  Challenge: 0.7,
  'Broken robot': 0.5,
  Term: 0.6,
  Command: 0.85,
  'Linux command': 0.5,
  Message: 0.42,
};
const QUESTION = /^(how|what|whats|why|when|where|which|who|can|could|should|does|do|is|are|my|i)$/;
async function ask(q) {
  const { all, idf, df } = await shelf();
  const raw = cut(q);
  let words = raw.filter((w) => !EMPTY.has(w));
  const old = raw.filter((w) => VERSION.has(w));
  if (
    new Set(old).size > 1 ||
    (old.length && raw.some((w) => /^(choos|which|differen|better|recommend|upgrad|switch|latest)/.test(w)))
  )
    words.push('versions');
  if (!words.length) words = raw;
  const want = new Map();
  for (const w of words) {
    const k = stem(w);
    want.set(k, Math.max(want.get(k) || 0, 1));
    for (const a of (ALSO.get(k) ?? ALSO.get(w) ?? '').split(' ').filter(Boolean)) {
      const b = stem(a);
      if (!want.has(b)) want.set(b, 0.6);
    }
    if (/[_/-]/.test(w) && !df.has(k))
      for (const p of w.split(/[_/-]+/))
        if (p.length > 2 && !EMPTY.has(p)) want.set(stem(p), Math.max(want.get(stem(p)) || 0, 0.7));
  }
  const terms = [...want].map(([w, k]) => [w, k * idf(w), k]).filter(([w]) => df.has(w));
  if (!terms.length) return [];
  const sum = terms.reduce((n, [, g, k]) => n + (k < 0.65 ? 0 : g), 0) || 1;
  const pairs = words.slice(1).map((w, i) => `${words[i]} ${w}`);
  const plainQ = clean(q)
    .replace(/[^\w ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const runs = plainQ.slice(2).map((_, i) => plainQ.slice(i, i + 3).join(' '));
  const out = [];
  for (const d of all) {
    let s = 0;
    let met = 0;
    for (const [w, g, k] of terms) {
      const v =
        (d.name.has(w) ? 2.6 : 0) +
        (d.keys.has(w) ? 1.3 : 0) +
        (d.body.has(w) ? (1.5 * d.body.get(w)) / (d.body.get(w) + 4) : 0);
      if (v) {
        s += g * v;
        if (k >= 0.65) met += g;
      }
    }
    if (!s || (d.kind === 'Message' && met / sum < 0.6)) continue;
    for (const p of pairs)
      if (d.all.includes(p)) s += 2;
      else if (d.c?.includes(p)) s += 1;
    for (const r of runs) if (d.all.includes(r)) s += 7;
    out.push({ ...d, s: s * (0.35 + 0.65 * (met / sum)) * (KINDS2[d.kind] ?? 0.85) });
  }
  out.sort((a, b) => b.s - a.s);
  const best = out[0]?.s || 0;
  return out.filter((x) => x.s > best * 0.38 && x.s > 1.5).slice(0, 12);
}

export async function search(q, { text = true } = {}) {
  const words = clean(q).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const whole = words.join(' ');
  const hits = [];
  // A pasted message is explained first. A single word is not a message.
  const known =
    whole.length > 11 && words.length > 1
      ? decodeAll(q)
          .slice(0, 2)
          .map((e) => e.say)
      : [];
  // Short words must stand at the start of a word: "ik" is not in "like".
  const has = words.map((w) => {
    if (w.length > 4 || !/^\w+$/.test(w)) return (t) => t.includes(w);
    const re = new RegExp(`\\b${w}`);
    return (t) => re.test(t);
  });
  for (const x of await index()) {
    if (known.includes(x.title) && x.kind === 'Message') {
      hits.push({ ...x, s: 90 - known.indexOf(x.title) });
      continue;
    }
    if (!has.every((f) => f(x.all))) continue;
    let s = x.weight;
    if (x.t === whole || x.href === `#concepts/${whole.replace(/ /g, '-')}`) s += 40;
    else if (x.t.startsWith(whole)) s += 24;
    else if (new RegExp(`\\b${whole.replace(/[^\w ]/g, '\\$&')}`).test(x.t)) s += 16;
    else if (x.t.includes(whole)) s += 9;
    s += words.filter((w) => new RegExp(`\\b${w.replace(/\W/g, '\\$&')}`).test(x.t)).length * 3;
    hits.push({ ...x, s });
  }
  hits.sort((a, b) => b.s - a.s);
  const out = hits.slice(0, 24);
  if (!text || whole.length < 3) return out;
  const seen = new Set(out.map((x) => x.href));
  const deep = [];
  for (const p of await load()) {
    if (seen.has(p.href) || !has.every((f) => f(p.c))) continue;
    const i = Math.max(0, p.c.indexOf(whole) >= 0 ? p.c.indexOf(whole) : p.c.indexOf(words[0]));
    const n = p.c.split(words[0]).length - 1;
    const a = Math.max(0, p.x.lastIndexOf(' ', Math.max(0, i - 50)) + 1);
    deep.push({
      ...p,
      text: `${a ? '… ' : ''}${p.x.slice(a, a + 150).replace(/\s\S*$/, '')} …`,
      s: n + (p.c.includes(whole) ? 5 : 0),
    });
  }
  const exact = [...out, ...deep.sort((a, b) => b.s - a.s).slice(0, 14)];
  const asks = words.length > 4 || words.some((w) => QUESTION.test(w));
  if (!asks && (exact.length - known.length > 5 || words.length < 2)) return exact;
  // In a question, the subject counts. Pages that only happen to have all the words come later.
  const top = asks ? exact.slice(0, known.length) : exact;
  const rest = asks ? exact.slice(known.length) : [];
  const got = new Set(top.map((x) => x.href));
  const near = (await ask(q)).filter((x) => !got.has(x.href)).map((x) => ({ ...x, near: !exact.length }));
  for (const x of near) got.add(x.href);
  return [...top, ...near, ...rest.filter((x) => !got.has(x.href))].slice(0, 30);
}

let dlg = null;
export function openSearch(first = '') {
  if (dlg) {
    dlg.querySelector('input').focus();
    return;
  }
  let hits = [];
  let at = 0;
  let my = 0;
  const back = document.activeElement;
  const input = h('input', {
    type: 'text',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-controls': 'sr-list',
    'aria-autocomplete': 'list',
    'aria-label': 'Search the whole site',
    placeholder: 'Ask a question, or paste an error message',
    autocomplete: 'off',
    spellcheck: 'false',
    value: first,
  });
  const list = h('ul', { id: 'sr-list', role: 'listbox', 'aria-label': 'Results' });
  const note = h('p', { class: 'sr-note', role: 'status' });
  const mark = () => {
    list.querySelectorAll('li').forEach((l, i) => {
      l.setAttribute('aria-selected', String(i === at));
      if (i === at) {
        input.setAttribute('aria-activedescendant', l.id);
        l.scrollIntoView({ block: 'nearest' });
      }
    });
  };
  const go = (x) => {
    if (!x) return;
    dlg.close();
    visit(x.href);
  };
  const run = async () => {
    const n = ++my;
    const q = input.value.trim();
    input.removeAttribute('aria-activedescendant');
    if (!q) {
      hits = [];
      list.replaceChildren();
      note.textContent = 'For example: launch, tf2, cmd_vel, "no message arrives", colcon build';
      return;
    }
    note.textContent = 'Searching…';
    const put = (l, finished = false) => {
      if (n !== my) return;
      hits = l;
      at = 0;
      list.replaceChildren(
        ...l.map((x, i) =>
          h(
            'li',
            {
              id: `sr-${i}`,
              role: 'option',
              onclick: () => go(x),
              onpointermove: () => {
                if (at !== i) {
                  at = i;
                  mark();
                }
              },
            },
            h('span', { class: 'sr-kind' }, x.kind),
            h('b', {}, x.title),
            h('span', {}, x.text),
          ),
        ),
      );
      mark();
      note.textContent = l.length
        ? l[0].near
          ? 'No page has all of these words. These fit best:'
          : ''
        : finished
          ? 'No page matches. Try a shorter word.'
          : 'Searching…';
      if (finished && !l.length) note.append(' ', clearSearch(input));
    };
    try {
      put(await search(q, { text: false }));
      if (n === my) put(await search(q), true);
    } catch {
      if (n !== my) return;
      note.replaceChildren(
        'Search could not load all the pages. Check the connection to the site. ',
        h('button', { type: 'button', class: 'mini', onclick: run }, 'Try again'),
      );
    }
  };
  dlg = h(
    'dialog',
    { class: 'search', 'aria-label': 'Search' },
    h(
      'div',
      { class: 'sr-in' },
      icon('search', 22),
      input,
      h(
        'button',
        { type: 'button', class: 'icon-btn', 'aria-label': 'Close the search', onclick: () => dlg.close() },
        icon('x', 20),
      ),
    ),
    note,
    list,
  );
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = (at + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % Math.max(1, hits.length);
      mark();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(hits[at]);
    }
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    dlg = null;
    back?.focus?.();
  });
  document.body.append(dlg);
  dlg.showModal();
  input.focus();
  input.select();
  run();
}
