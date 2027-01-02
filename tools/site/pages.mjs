// All pages of the site, as { path, title, about, body, ... } (see shell.mjs).
// The pages of the app are drawn by the app itself, so both say the same.
import { readFile } from 'node:fs/promises';

import { ERROR_PAGES } from './errorpages.mjs';
import { SITE, PERSON, urlOf } from './shell.mjs';
import { ERROR_GROUPS, GUIDES, PROGRAMS, SYSTEMS } from './texts.mjs';

const { md, inline, paint, esc, h } = await import('../../site/js/ui/dom.js');
const { metaOf, PERSONAL } = await import('../../site/js/core/meta.js');
const { pathOf } = await import('../../site/js/core/routes.js');
const { LEVELS, code, hoursOf, minutesOf, titleOf } = await import('../../site/js/content/levels.js');
const { ALL_IDS, TRACKS } = await import('../../site/js/content/tracks.js');
const { pages: commandPages } = await import('../../site/js/content/command-pages.js');
const { CONCEPTS } = await import('../../site/js/content/concepts.js');
const { ERRORS } = await import('../../site/js/content/errors.js');
const { SIM_FAQ } = await import('../../site/js/content/simfaq.js');
const { FAULTS, WORKSPACES } = await import('../../site/js/content/drills.js');
const { explain } = await import('../../site/js/content/why.js');
const { HEADS, TOOLS, WIDE } = await import('../../site/js/content/tools.js');
const { TOOL_TEXT } = await import('../../site/js/content/toolpages.js');
const { TASKS, TASK_IDS, parseExam } = await import('../../site/js/content/exam.js');
const { parseLessons } = await import('../../site/js/content/parse.js');
const { parseChallenges, CHALLENGE_IDS } = await import('../../site/js/content/challenges.js');
const { parseViva } = await import('../../site/js/core/exam.js');
const { COURSES } = await import('../../site/js/content/courses.js');
const { EXERCISES, EXERCISE_IDS } = await import('../../site/js/content/exerciselist.js');
const { exercise } = await import('../../site/js/content/exercises/index.js');
const { describe } = await import('../../site/js/ui/course.js');
const { FAQ } = await import('../../site/js/ui/home.js');

/** What the simulator answers to the examples of the error pages. Made by tools/error-sessions.mjs. */
const SESSIONS = JSON.parse(await readFile(new URL('error-sessions.json', import.meta.url), 'utf8'));
const text = (path) => readFile(new URL(`../../site/js/content/${path}`, import.meta.url), 'utf8');
const plain = (t) =>
  t
    .replace(/`/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\*+/g, '');
/** A big letter at the beginning, but not for the command ros2. */
const upper = (t) => (t.startsWith('ros2 ') ? t : t[0].toUpperCase() + t.slice(1));
const pre = (lang, t) => `<pre><code>${paint(lang, t)}</code></pre>`;
const box = (title, inner) =>
  `<div class="code">${title ? `<div class="code-title">${esc(title)}</div>` : ''}${inner}</div>`;
const button = (name, label) => `<a class="btn big" href="${pathOf(name)}">${esc(label)}</a>`;
const links = (list) => `<ul class="learn-list">${list.map((x) => `<li>${x}</li>`).join('')}</ul>`;
const wrap = (inner) => `<div class="wrap learn">${inner}</div>`;
/** The text of a guide. Its sections come right below the title of the page, so they are of the second order. */
const sections = (t) => md(t).replace(/<(\/?)h3\b/g, '<$1h2');
/** Commands and files of a solution, one box for each. The reasons, if there are any, come before them. */
function solution(seq) {
  const LANG = { py: 'py', xml: 'xml', urdf: 'xml', yaml: 'yaml', cpp: 'cpp', txt: 'cmake', srv: '' };
  const parts = [];
  for (const x of seq) {
    if (x.why) parts.push(`<p>${inline(x.why)}</p>`);
    if (x.add) parts.push(`<p>Add below <code>${esc(x.from)}</code>:</p>${box(x.edit, pre('py', x.add))}`);
    else if (x.put) parts.push(box(x.put, pre(LANG[x.put.split('.').pop()] ?? '', x.text)));
    else if (x.c && !x.silent) {
      const last = parts.at(-1);
      if (last?.t === x.t) last.c.push(x.c);
      else parts.push({ t: x.t, c: [x.c] });
    }
  }
  return parts.map((x) => (typeof x === 'string' ? x : box(`Terminal ${x.t}`, pre('sh', x.c.join('\n')))));
}

// ---- pages that the app draws ----

const VIEWS = {
  start: 'start',
  check: 'check',
  levels: 'levels',
  concepts: 'concepts',
  practice: 'practice',
  exercises: 'exercises',
  write: 'write',
  drills: 'drills',
  tools: 'tools',
  commands: 'commands',
  reference: 'reference',
  cheatsheet: 'cheatsheet',
  exam: 'exam',
  teach: 'teach',
  about: 'about',
  offline: 'offline',
  privacy: 'privacy',
  film: 'film',
};
async function drawn(name) {
  const [page, ...rest] = name.split('/');
  const root = h('div', {});
  const m = await import(`../../site/js/ui/${VIEWS[page]}.js`);
  await m[page](root, rest.join('/'), () => {});
  return root.innerHTML.replace(/ tabindex="0"/g, '');
}
async function appPage(name, more = {}) {
  const { title, about } = metaOf(name);
  return { path: pathOf(`#${name}`), name, title, about, body: await drawn(name), kind: 'list', ...more };
}

async function levels() {
  const out = [];
  for (const t of TRACKS) {
    const all = parseLessons(await text(`${t.id}.md`));
    for (const [i] of t.parts.entries()) {
      const id = `${t.id}${i + 1}`;
      const level = all[id];
      const steps = level.steps.map(
        (s) =>
          `<section><h2>${inline(s.t)}</h2><div class="prose">${md(s.md)}</div>${s.do ? `<p><strong>Do this:</strong> ${inline(s.do)}</p>` : ''}${solution(s.seq.filter((x) => x.shown)).join('')}${s.deep ? `<div class="prose"><h3>Under the hood</h3>${md(s.deep)}</div>` : ''}</section>`,
      );
      const next = ALL_IDS[ALL_IDS.indexOf(id) + 1];
      out.push({
        path: pathOf(`#${id}`),
        name: id,
        ...metaOf(id),
        kind: 'lesson',
        minutes: minutesOf(id),
        teaches: LEVELS[id][1],
        up: [['Levels', '/levels']],
        bench: true,
        body: wrap(
          `<article><p class="con-where"><a href="/levels">All levels</a> / ${esc(t.name)}</p><h1>${esc(titleOf(id))}</h1><p class="lede">${esc(LEVELS[id][1])}</p><p class="fine">Level ${code(id)}, about ${minutesOf(id)} minutes. The terminal starts here in a moment. It needs JavaScript.</p>${level.report ? `<div class="ticket report prose">${md(level.report)}</div>` : ''}<div class="prose">${md(level.md)}</div>${steps.join('')}${level.recap ? `<section><h2>What you know now</h2><div class="prose">${md(level.recap)}</div></section>` : ''}${next ? `<p>Next: <a href="${pathOf(`#${next}`)}">${code(next)} ${esc(titleOf(next))}</a></p>` : ''}</article>`,
        ),
      });
    }
  }
  return out;
}

const concepts = () =>
  Promise.all(
    [...CONCEPTS.keys()].map((id) =>
      appPage(`concepts/${id}`, { kind: 'article', up: [['Tutorials', '/learn']] }),
    ),
  );

const tools = () =>
  TOOLS.map(([id, name, line]) => ({
    path: pathOf(`#tools/${id}`),
    name: `tools/${id}`,
    ...metaOf(`tools/${id}`),
    kind: 'tool',
    up: [['Tools', '/tools']],
    // The same parts as in the living tool, so that nothing jumps when it starts.
    body: `<div class="${WIDE.has(id) ? 'tool-app' : 'wrap tool-page'}"><header class="app-head"><a class="app-back" href="/tools" aria-label="All tools">‹</a><h1>${esc(HEADS[id] || name)}</h1><p>${esc(line)}</p>${WIDE.has(id) ? '<div class="app-actions"><span class="mini">…</span></div>' : ''}</header><div class="tool">${WIDE.has(id) ? '<div class="gallery"><span class="gal-item"></span></div><div class="app-body"><div class="app-view"><p class="lab-wait">The tool starts here in a moment. It needs JavaScript.</p></div><div class="app-side"></div></div>' : '<p class="loading">The tool starts here in a moment. It needs JavaScript.</p>'}</div></div><section class="wrap tool-about prose">${md(TOOL_TEXT[id])}</section>`,
  }));

async function challenges() {
  const all = parseChallenges(await text('challenges.md'));
  return CHALLENGE_IDS.map((id) => {
    const c = all.get(id);
    return {
      path: pathOf(`#challenge-${id}`),
      name: `challenge-${id}`,
      title: `${c.title} | ROS 2 programming challenge`,
      about: `${plain(c.goal)} A ROS 2 programming challenge in the browser with measured results. About ${c.minutes} minutes.`,
      kind: 'lesson',
      minutes: c.minutes,
      teaches: plain(c.goal),
      up: [['Practice', '/practice']],
      bench: true,
      body: wrap(
        `<article><p class="con-where"><a href="/practice">All challenges</a></p><h1>${esc(c.title)}</h1><p class="lede">${inline(c.goal)}</p><div class="prose">${md(c.rules || '')}</div></article>`,
      ),
    };
  });
}

const drills = () =>
  Object.entries(FAULTS).map(([id, k]) => {
    const ws = WORKSPACES[id];
    return {
      path: `/drills/${id}`,
      name: `drill-${id}`,
      title: `${k.title}: a broken ${ws ? 'workspace' : 'robot'} to repair | ROS 2 ${ws ? 'colcon' : 'debugging'} practice`,
      about: ws
        ? `${plain(k.line)} Repair a ROS 2 workspace in the browser, with colcon, package.xml and all that belongs to it. A new variant every time.`
        : `${plain(k.title)} Find the fault with ros2 commands, in the browser. A new variant every time.`,
      kind: 'lesson',
      minutes: 10,
      teaches: ws ? 'building ROS 2 packages with colcon' : 'finding faults in ROS 2',
      up: [['Fault drills', '/drills']],
      bench: true,
      body: wrap(
        `<article><p class="con-where"><a href="/drills">All fault drills</a></p><h1>${esc(k.title)}</h1><p class="lede">${inline(k.line || '')}</p><p>${ws ? 'The workspace is on the disk, the first command has been typed, and nobody tells you what is wrong.' : 'The robot is started, something is wrong with it, and nobody tells you what.'} The terminal starts here in a moment. It needs JavaScript.</p></article>`,
      ),
    };
  });

function simulator() {
  const g = GUIDES.simulator;
  return {
    path: pathOf('#sandbox'),
    name: 'sandbox',
    ...metaOf('sandbox'),
    kind: 'tool',
    bench: true,
    body: wrap(
      `<article><h1>${esc(g.h1)}</h1><p class="lede">${esc(g.lede)}</p><div class="prose">${sections(g.md)}</div><section class="learn-end"><h2>Questions about this simulator</h2>${SIM_FAQ.map(([q, a]) => `<h3>${esc(q)}</h3><div class="prose">${md(a)}</div>`).join('')}</section></article>`,
    ),
  };
}

// ---- pages of their own: one question, one page ----

function errors() {
  const byId = new Map(ERRORS.map((e) => [e.id, e]));
  const listed = Object.values(ERROR_GROUPS).flatMap((g) => g[2]);
  const lost = [...byId.keys()].filter((x) => !listed.includes(x));
  const twice = listed.filter((x, i) => listed.indexOf(x) !== i || !byId.has(x));
  if (lost.length || twice.length)
    throw new Error(`tools/site/texts.mjs: messages without a group: ${lost}; twice or unknown: ${twice}`);
  const pathTo = (group) => `/errors/${group.replace('errors-', '')}`;
  const groups = Object.entries(ERROR_GROUPS);
  // Messages that people search for have a page of their own.
  const groupOf = (e) => e.group || groups.find(([, g]) => g[2].includes(e.id))[0];
  const own = ERROR_PAGES.map((e) => ({ ...(byId.get(e.id) || {}), ...e, group: groupOf(e) }));
  for (const e of own)
    if (!e.say || !e.why || !e.fix || (e.id && e.page !== e.path))
      throw new Error(
        `tools/site/errorpages.mjs: ${e.path} has no text, or errors.js does not know its page`,
      );
  const ownOf = new Map(own.filter((e) => e.id).map((e) => [e.id, `/errors/${e.path}`]));
  const linkTo = (group, id) => ownOf.get(id) || `${pathTo(group)}#${id}`;
  const one = ({ id, say, why, fix, note }) =>
    `<section class="learn-err" id="${id}"><h2><code>${esc(say)}</code></h2><p>${esc(why)}</p><p><strong>What helps:</strong></p>${box('', pre('sh', fix))}${note ? `<p>${esc(note)}</p>` : ''}${ownOf.has(id) ? `<p><a href="${ownOf.get(id)}">All steps, with an example from the terminal</a></p>` : ''}</section>`;
  const shown = (l) =>
    l
      .map((x) => `$ ${x.c}${x.out.trim() ? `\n${x.out}` : ''}`)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
  const page = (e) => {
    const [what] = ERROR_GROUPS[e.group];
    const near = own.filter((x) => x.group === e.group && x.path !== e.path).slice(0, 6);
    const [to, text] = e.go;
    return {
      path: `/errors/${e.path}`,
      title: `${e.name}: what to do`,
      about: `${e.why.replace(/`/g, '').split('. ')[0].replace(/\.$/, '')}. How to find the reason in ROS 2 and what helps, step by step.`,
      kind: 'article',
      up: [
        ['Error messages', '/errors'],
        [upper(what), pathTo(e.group)],
      ],
      body: wrap(
        `<div class="err-page"><p class="con-where"><a href="/errors">All error messages</a> / <a href="${pathTo(e.group)}">${esc(upper(what))}</a></p><h1 class="err-h"><code>${esc(e.say)}</code></h1><p class="lede">${inline(e.why)}</p><p class="err-help"><strong>This helps most often:</strong></p>${box('', pre('sh', e.fix))}${e.note ? `<p>${inline(e.note)}</p>` : ''}<h2>Step by step</h2><ol class="err-steps">${e.steps.map(([t, c]) => `<li><div class="prose">${md(t)}</div>${c ? box('', pre('sh', c)) : ''}</li>`).join('')}</ol>${SESSIONS[e.path] ? `<h2>What it looks like</h2>${box('Terminal', pre('sh', shown(SESSIONS[e.path])))}` : ''}${/^#concepts|^\//.test(to) ? `<h2>What is behind it</h2><p>${inline(`[${text}](${to})`)}.</p>` : `<h2>Try it without risk</h2><p>${inline(`[${text}](${to})`)}. It runs in your browser, and nothing can break.</p>`}${e.also ? `<h2>The same problem in other words</h2><ul class="err-also">${e.also.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul>` : ''}<section class="learn-end"><h2>Read on</h2>${links([`<a href="${pathOf(`#concepts/${e.more}`)}">${esc(CONCEPTS.get(e.more).name)}, explained simply</a>`, ...near.map((x) => `<a href="/errors/${x.path}"><code>${esc(x.say)}</code></a>`)])}</section></div>`,
      ),
    };
  };
  return [
    {
      path: '/errors',
      title: 'ROS 2 error messages and what to do',
      about: `${ERRORS.length} messages that stop people most often in ROS 2, Nav2, MoveIt, colcon, C++, Python, Linux and Git: what they mean, and how to fix them.`,
      kind: 'list',
      body: wrap(
        `<h1>Error messages, and what to do</h1><p class="lede">${ERRORS.length} messages in ten groups. In the <a href="/reference">error helper</a> you can paste your own message.</p>${groups.map(([n, [what, , ids]]) => `<section><h2><a href="${pathTo(n)}">${esc(upper(what))}</a></h2>${links([...ids.map((id) => `<a href="${linkTo(n, id)}"><code>${esc(byId.get(id).say)}</code></a>`), ...own.filter((e) => !e.id && e.group === n).map((e) => `<a href="/errors/${e.path}"><code>${esc(e.say)}</code></a>`)])}</section>`).join('')}`,
      ),
    },
    ...groups.map(([n, [what, about, ids]]) => ({
      path: pathTo(n),
      title: `ROS 2 errors: ${what}`,
      about: `${about}. ${ids.length} messages, what they mean and what helps.`,
      kind: 'article',
      up: [['Error messages', '/errors']],
      body: wrap(
        `<p class="con-where"><a href="/errors">All error messages</a></p><h1>ROS 2 errors: ${esc(what)}</h1><p class="lede">${ids.length} messages, what each one means, and what helps. Read the <b>first</b> error in your terminal, not the last one. The others often follow from it.</p>${ids.map((id) => one(byId.get(id))).join('')}<section class="learn-end"><h2>Your message is not here?</h2><p>Paste it into the <a href="/reference">error helper</a>. It knows many forms of the same message.</p>${links(groups.filter(([x]) => x !== n).map(([x, [w]]) => `<a href="${pathTo(x)}">Errors: ${esc(w)}</a>`))}</section>`,
      ),
    })),
    ...own.map(page),
  ];
}

/** All example programs but one: first whole systems, then small programs. */
const list = (skip) =>
  `<h3>Whole systems</h3>${links(
    EXERCISE_IDS.filter((x) => x !== skip).map(
      (x) => `<a href="/programs/${SYSTEMS[x].path}">${esc(EXERCISES[x][0])}</a> ${esc(EXERCISES[x][1])}`,
    ),
  )}<h3>Single programs</h3>${links(
    TASK_IDS.filter((x) => x !== skip).map(
      (x) => `<a href="/programs/${x}">${esc(TASKS[x][0])}</a> ${esc(TASKS[x][1])}`,
    ),
  )}`;
/** One question of every kind of exercise, with its complete solution. */
function systems() {
  return EXERCISE_IDS.map((id) => {
    const s = SYSTEMS[id];
    let no = 1;
    while (exercise(`${id}-${no}`).title !== s.robot)
      if (++no > 60) throw new Error(`no ${id} about ${s.robot}`);
    const d = exercise(`${id}-${no}`);
    const step = d.steps[0];
    const table = d.steps.find((x) => x.table)?.table;
    const doIt = { repair: 'Repair it yourself in the browser', inspect: 'Do it yourself in the browser' }[
      id
    ];
    const broken = d.broken
      ? `<h2>The program, as it is</h2><p>Find the three mistakes before you read on.</p>${box(d.open, pre('py', d.broken))}`
      : '';
    const work = step.sheet
      ? `<h2>The answers, and how to find them</h2>${step.sheet
          .map(
            (q) =>
              `<h3>${inline(q.q)}</h3>${box('Terminal 1', pre('sh', q.how))}${q.a ? `<p>The answer: <code>${esc(q.a)}</code></p>` : ''}`,
          )
          .join('\n')}`
      : `<h2>The solution, step by step</h2>${solution(explain(step.seq)).join('\n')}`;
    const wires = table
      ? `<h2>The table of the messages</h2><div class="prose">${md(
          [
            '| Topic | Type | Sent by | Received by |',
            '|---|---|---|---|',
            ...table.topics.map(
              (x) =>
                `| \`${x.topic}\` | \`${x.type}\` | ${x.sends.map((n) => `\`${n}\``).join(', ') || 'nobody'} | ${x.gets.map((n) => `\`${n}\``).join(', ') || 'nobody'} |`,
            ),
          ].join('\n'),
        )}</div>`
      : '';
    return {
      path: `/programs/${s.path}`,
      title: s.title,
      about: s.about,
      kind: 'article',
      up: [['Example programs', '/programs']],
      body: wrap(
        `<article><p class="con-where"><a href="/programs">All example programs</a></p><h1>${esc(EXERCISES[id][0])}</h1><p class="lede">${esc(EXERCISES[id][1])}</p><div class="ticket report prose">${md(d.report)}</div><p>${button(`#exercise-${id}-${no}`, doIt || 'Write it yourself in the browser')} <span class="fine">Nothing to install. The page checks your work, and tells you what is missing. About ${d.minutes} minutes. There are 999 questions of this kind.</span></p>${broken}${work}${wires}<h2>Questions about it</h2><div class="prose">${md(d.debrief)}</div><section class="learn-end"><h2>The other programs</h2>${list(id)}</section></article>`,
      ),
    };
  });
}

async function programs() {
  const exam = parseExam(await text('exam.md'));
  return [
    {
      path: '/programs',
      title: 'ROS 2 example programs in Python, complete and explained',
      about:
        'Complete ROS 2 programs with rclpy, from publisher and subscriber to whole systems with three nodes, custom messages, services, actions, QoS and launch files. With every command.',
      kind: 'list',
      body: wrap(
        `<h1>ROS 2 example programs</h1><p class="lede">Complete programs that work, with every command to build and run them. All of them were run on the real ROS 2, too.</p>${list().replace(/h3>/g, 'h2>')}`,
      ),
    },
    ...TASK_IDS.map((id) => {
      const [title, , minutes] = TASKS[id];
      const t = exam[id];
      return {
        path: `/programs/${id}`,
        title: PROGRAMS[id][0],
        about: PROGRAMS[id][1],
        kind: 'article',
        up: [['Example programs', '/programs']],
        body: wrap(
          `<article><p class="con-where"><a href="/programs">All example programs</a></p><h1>${esc(title)}</h1><div class="ticket report prose">${md(t.report)}</div><p>${button(`#exam-${id}`, 'Write it yourself in the browser')} <span class="fine">Nothing to install. The page checks your work, and tells you what is missing. About ${minutes} minutes.</span></p><h2>The solution, step by step</h2>${solution(t.steps[0].seq).join('\n')}<h2>Questions about it</h2><div class="prose">${md(t.debrief)}</div><section class="learn-end"><h2>The other programs</h2>${list(id)}</section></article>`,
        ),
      };
    }),
  ];
}

/** Where people write these programs themselves. The pages above say more, so search engines skip these. */
async function benches() {
  const exam = parseExam(await text('exam.md'));
  const own = EXERCISE_IDS.map((id) => ({
    path: pathOf(`#exercise-${id}`),
    name: `exercise-${id}`,
    ...metaOf(`exercise-${id}`),
    hidden: true,
    bench: true,
    body: wrap(
      `<article><h1>${esc(EXERCISES[id][0])}</h1><p class="lede">${esc(EXERCISES[id][1])}</p><p>The terminal starts here in a moment. It needs JavaScript. <a href="/programs/${SYSTEMS[id].path}">An example with its solution, as text</a></p></article>`,
    ),
  }));
  return own.concat(
    TASK_IDS.map((id) => ({
      path: pathOf(`#exam-${id}`),
      name: `exam-${id}`,
      title: `${TASKS[id][0]}, from an empty file`,
      about: TASKS[id][1],
      hidden: true,
      bench: true,
      body: wrap(
        `<article><h1>${esc(TASKS[id][0])}</h1><div class="ticket report prose">${md(exam[id].report)}</div><p>The terminal starts here in a moment. It needs JavaScript. <a href="/programs/${id}">The solution as text</a></p></article>`,
      ),
    })),
  );
}

async function guides() {
  const viva = parseViva(await text('viva.md'));
  const asked = viva.flatMap((g) => g.items);
  const { roadmap, 'course-plan': plan, ubuntu, still, versions } = GUIDES;
  const steps = TRACKS.map(
    (t) =>
      `<li><h2>${esc(t.name)}</h2><p>${esc(t.line)}</p><p><b>After this:</b> ${esc(t.can)} About ${Math.max(0.5, Math.round(hoursOf(t) * 2) / 2)} hours, twice as long if everything is new. You need: ${esc(t.needs)}.</p><p><a href="${pathOf(`#${t.id}1`)}">Begin with ${code(`${t.id}1`)} ${esc(titleOf(`${t.id}1`))}</a></p></li>`,
  );
  const weeks = [];
  for (const part of COURSES.find((c) => c.id === plan.course).course.parts) {
    const items = await Promise.all(part.items.map(describe));
    weeks.push(
      `<section><h3>${esc(part.title)}</h3>${part.text ? `<p>${esc(part.text)}</p>` : ''}<ul>${items.map((i) => `<li><a href="${pathOf(i.href) || i.href}">${esc(i.title)}</a> <span class="fine">${esc(i.kind)}</span></li>`).join('')}</ul></section>`,
    );
  }
  const guide = (path, g, kind, middle) => ({
    path,
    title: g.title,
    about: g.about,
    kind,
    body: wrap(
      `<article><h1>${esc(g.h1)}</h1><p class="lede">${esc(g.lede)}</p><p>${button(`#${g.app}`, g.button)}</p>${middle}<div class="prose">${sections(g.md)}</div></article>`,
    ),
  });
  return [
    guide('/guides/ros2-roadmap', roadmap, 'course', `<ol class="learn-steps">${steps.join('')}</ol>`),
    guide('/guides/ros2-without-ubuntu', ubuntu, 'article', ''),
    guide('/guides/cmd-vel-robot-does-not-move', still, 'article', ''),
    guide('/guides/humble-jazzy-or-lyrical', versions, 'article', ''),
    guide('/guides/ros2-course-plan', plan, 'course', `<h2>The twelve weeks</h2>${weeks.join('')}`),
    {
      path: '/guides/ros2-interview-questions',
      title: `ROS 2 interview and viva questions with answers (${asked.length})`,
      about: `${asked.length} questions that are asked in ROS 2 interviews and lab exams, with short answers in plain English: nodes, topics, services, actions, QoS, packages, launch, URDF, tf2, SLAM and Nav2.`,
      kind: 'questions',
      questions: asked.map((q) => ({
        '@type': 'Question',
        name: q.q,
        acceptedAnswer: { '@type': 'Answer', text: plain(q.a) },
      })),
      body: wrap(
        `<h1>ROS 2 interview and viva questions, with answers</h1><p class="lede">${asked.length} questions from interviews and lab exams. Each answer is about as long as what you would say aloud.</p><p>${button('#exam/viva', 'Let the page ask you, ten at a time')}</p>${links(viva.map((g) => `<a href="#viva-${g.id}">${esc(g.name)}</a> ${g.items.length} questions`))}${viva.map((g) => `<section id="viva-${g.id}"><h2>${esc(g.name)}</h2>${g.items.map((q) => `<h3>${esc(q.q)}</h3><div class="prose">${md(q.a)}</div>`).join('')}</section>`).join('')}<section class="learn-end"><h2>The practical part</h2><p><a href="/programs">Nine complete example programs</a> that are asked for again and again.</p></section>`,
      ),
    },
  ];
}

// ---- the front page, and pages that nobody should find with a search ----

const front = {
  path: '/',
  title: 'NodeToRobot: learn ROS 2 free in the browser',
  about:
    'Node to Robot: learn ROS 2 by doing it, free and without installing Ubuntu. Type real ros2 commands, write Python and C++ nodes, and repair broken robots in the browser.',
  body: '',
  // The name in the results of Google. It belongs on the front page only, in a block of its own, and
  // the address in small letters is the last choice: developers.google.com/search/docs/appearance/site-names
  site: {
    ...SITE,
    alternateName: ['nodetorobot', 'Node to Robot', new URL(SITE.url).host],
    sameAs: ['https://www.youtube.com/@NodeToRobot', 'https://www.linkedin.com/company/nodetorobot'],
    inLanguage: 'en',
    publisher: PERSON,
  },
  facts: [
    PERSON,
    {
      '@type': 'Course',
      name: 'ROS 2, from the first command to a working robot',
      description: `${TRACKS.length} tracks with ${ALL_IDS.length} levels in the browser: ${TRACKS.map((t) => t.name).join(', ')}. Free, without installation.`,
      provider: PERSON,
      url: urlOf('/levels'),
      inLanguage: 'en',
      isAccessibleForFree: true,
      educationalLevel: 'Beginner to advanced',
      teaches: TRACKS.map((t) => t.can),
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', category: 'Free' },
      hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'online', courseWorkload: 'PT15H' },
    },
    {
      '@type': 'FAQPage',
      mainEntity: FAQ.map(([q, a]) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: plain(a) },
      })),
    },
  ],
};
const personal = [...PERSONAL].map((name) => ({
  path: pathOf(`#${name}`),
  name,
  ...metaOf(name),
  hidden: true,
  body: '<p class="loading">Loading…</p>',
}));
const missing = {
  path: '/404',
  title: 'This page does not exist',
  about: 'The address leads nowhere.',
  hidden: true,
  body: '<div class="wrap lost"><h1>That part is not in this kit</h1><p class="lede">The link points to a page that does not exist.</p><div class="row"><a class="btn big" href="/levels">See all levels</a><a class="btn big ghost" href="/learn">See all explanations</a></div></div>',
  // The app tries once more: it knows, for example, levels whose title has changed.
  retry: true,
};

/** Every page, in the order of the sitemap. */
export async function allPages() {
  const own = [];
  for (const name of [
    'start',
    'levels',
    'concepts',
    'practice',
    'exercises',
    'write',
    'tools',
    'reference',
    'cheatsheet',
    'drills',
    'check',
    'exam',
    'teach',
    'about',
    'offline',
    'privacy',
  ])
    own.push(await appPage(name));
  for (const id of commandPages.keys())
    own.push(await appPage('commands/' + id, { kind: 'article', up: [['Reference', '/reference']] }));
  own.push(await appPage('film', { kind: 'film', picture: '/pics/film/poster.jpg' }));
  return [
    front,
    ...own,
    simulator(),
    ...tools(),
    ...(await concepts()),
    ...(await levels()),
    ...drills(),
    ...(await challenges()),
    ...errors(),
    ...(await programs()),
    ...systems(),
    ...(await benches()),
    ...(await guides()),
    ...personal,
    missing,
  ];
}
