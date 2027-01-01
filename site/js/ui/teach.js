// For teachers and clubs: ready-made courses, a place to put together your
// own, and answers to what a school asks.
import { CODES, TASK_IDS } from '../content/examlist.js';
import { EXERCISE_IDS } from '../content/exerciselist.js';
import { toClipboard, h, icon, md, toast } from './dom.js';
import { ALL_IDS } from '../content/tracks.js';
import { CONCEPT_IDS, CONCEPTS } from '../content/concepts.js';
import { TOOLS } from '../content/tools.js';
import { FAULT_IDS } from '../content/drills.js';
import { CHALLENGE_IDS } from '../content/challenges.js';
import { COURSES } from '../content/courses.js';
import { go } from '../core/go.js';
import { CONFIG } from '../../config.js';
import { cleanCourse, pack, toCourseFile } from '../core/course.js';
import { pathOf } from '../core/routes.js';
import { available } from '../core/account.js';
import { describe, look, span } from './course.js';
import { pickFiles, bytesOf } from './tools.js';

const DRAFT = 'nodetorobot.draft';
/** The courses that most teachers look for. The others are one click away. */
const MAIN = ['One lesson', 'A semester', 'Before a lab exam', 'Before you touch the robot'];
/** Something to show in a lecture: what it is about, what to ask, what to do, and where. */
const LECTURE = [
  [
    'Right alone, wrong together',
    'Every robot has a correct way. Why do they crash?',
    'Switch the right of way off and press Drive. Then switch it on.',
    '#tools/route/crossing',
  ],
  [
    'Nobody listens',
    'Both programs run without an error. Why does the robot stand still?',
    'Let the class say which command to type next. The terminal answers.',
    '#drill-names-1',
  ],
  [
    'Same name, no message',
    'The topic is the same on both sides. Why does nothing arrive?',
    'Change one QoS setting after the other until the two sides fit.',
    '#tools/qos',
  ],
  [
    'Too late to brake',
    'The program is right. Why does the robot hit the wall?',
    'Make the floor slippery, or the load heavy, and compare.',
    '#tools/grip',
  ],
  [
    'A program without typing',
    'Which line can we take away before the robot hits the wall?',
    'Take lines away and run it. Then show the ROS 2 program behind the blocks.',
    '#tools/blocks',
  ],
];
const ASKED = [
  [
    'What does it cost?',
    'Nothing, for students and for colleges. There is no paid version, and no advertising.',
  ],
  [
    'What do we have to install?',
    'Nothing, and nobody needs administrator rights. An up-to-date Chrome, Edge, Firefox or Safari is enough. Laptops are much better than phones. The levels with C++ need at least Chrome or Edge 137, Firefox 153 or Safari 27.',
  ],
  [
    'Is our Wi-Fi good enough?',
    'Allow about 14 MB for the first Python run and 40 MB for the first C++ build. The Simulator shows progress in MB. For a lab with slow Wi-Fi, [use it without internet](#offline).',
  ],
  [
    'What happens to the data of our students?',
    CONFIG.classes
      ? 'Classes need sign-in. Teachers see class work, including programs for Solve tasks. Read [Privacy](#privacy).'
      : available
        ? 'Progress stays in the browser of the student. An account is optional, and only takes the progress to a second computer. For a class it is easier to do without. More on the page [Privacy](#privacy).'
        : 'There are no accounts, and no data of your students leaves their browser.',
  ],
  [
    'Can somebody cheat?',
    'A report shows which commands were typed and how long it took, and you can let the programs in it run again. It cannot show who sat at the keyboard. For marks, use it in the room, or ask one question about the program. [What a report proves](#verify)',
  ],
  [
    'Is it the real ROS 2?',
    'It is a simulation that is compared with the real ROS 2, command by command, and [the differences are listed](#about/checked). Python and C++ programs can be taken home as packages for a real computer. It prepares for the robot in your lab and does not replace it.',
  ],
  [
    'May we print it and put it into our course?',
    'Yes. Use it in every class, link to it, and print its pages for your students. What is not allowed is to copy the site and make another one from it. [What is allowed](#about/copy)',
  ],
];
const blank = () => ({ title: '', by: '', text: '', parts: [{ title: 'Part 1', text: '', items: [] }] });
const fileName = (title) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'course';
const load = () => {
  try {
    return cleanCourse(JSON.parse(localStorage.getItem(DRAFT)));
  } catch {
    return null;
  }
};
export async function teachingItems() {
  const all = [
    ...ALL_IDS.map((i) => ['level', i]),
    ...CONCEPT_IDS.map((i) => ['concept', `concepts/${i}`]),
    ...FAULT_IDS.map((i) => ['drill', `drill-${i}`]),
    ...CHALLENGE_IDS.map((i) => ['challenge', `challenge-${i}`]),
    ...EXERCISE_IDS.map((i) => ['exercise', `exercise-${i}`]),
    ...TASK_IDS.map((i) => ['exam', `exam-${i}`]),
    ...Object.keys(CODES).map((i) => ['exam', `exam/code/${i}`]),
    ...['before', 'viva', 'sheet', 'after'].map((i) => ['exam', `exam/${i}`]),
    ...TOOLS.map((t) => ['tool', `tools/${t[0]}`]),
    ['tool', 'sandbox'],
    ['tool', 'write'],
  ];
  const stock = [];
  for (const [k, id] of all) {
    const d = await describe(id);
    stock.push({
      k,
      id,
      ...d,
      words:
        `${d.title} ${d.kind} ${id} ${k === 'concept' ? CONCEPTS.get(id.slice(9)).words : ''}`.toLowerCase(),
    });
  }
  return stock;
}
const resources = [
  ['ready', 'Ready-made courses', 'Choose a lesson, workshop or semester.'],
  ['builder', 'Make a course', 'Put activities and your own links in order.'],
  ['lecture', 'Lecture demos', 'Show one idea on the projector.'],
  ['test', 'Make a test', 'Give students three faults to find.'],
  ['reports', 'Student reports', 'Read work handed in as files.'],
  ['scorm', 'Export to SCORM', 'Use a course in Moodle or Canvas.'],
  ['how', 'How courses work', 'Share a course without accounts.'],
  ['college', 'College questions', 'Check costs, privacy and lab requirements.'],
];

function resourceHome() {
  const links = resources.map(([key, label, hint]) =>
    h(
      'li',
      {},
      h(
        'a',
        { href: '#teach/' + key },
        h('span', {}, h('strong', {}, label), h('small', {}, hint)),
        icon('right', 20),
      ),
    ),
  );
  return h(
    'section',
    { class: 'wrap teach-index' },
    CONFIG.classes && h('a', { href: '#teach', class: 'teach-back' }, '‹ My classes'),
    h('h1', {}, 'Teaching resources'),
    h('ul', {}, links),
    h('a', { href: '#cheatsheet', class: 'mini' }, icon('file', 17), 'Cheat sheets'),
    CONFIG.classes &&
      h(
        'nav',
        { class: 'row', 'aria-label': 'Classes' },
        h('a', { href: '#teach/example' }, 'Look at an example'),
        h('a', { href: '#teach/restore' }, 'Restore a class'),
        h('a', { href: '#teach/join' }, 'Join a class'),
        h('a', { href: '#progress/class' }, 'Today'),
      ),
  );
}

// Carry the chosen plan to the editor even when the browser blocks local storage.
let picked;
function editPlan(course, message) {
  const draft = load();
  if (
    draft?.parts.some((p) => p.items.length) &&
    !confirm('Replace your saved course draft? Save it as a file first if you want to keep it.')
  )
    return;
  picked = { course: cleanCourse(course), message };
  go('#teach/builder');
}
const courseLink = async (x) => new URL(pathOf(`#course/${await pack(x)}`), location.origin).href;
export async function teach(root, part) {
  const page = resources.find(([key]) => key === part);
  if (!page) {
    if (CONFIG.classes && part !== 'resources') return (await import('./classes.js')).classes(root, part);
    root.append(resourceHome());
    return null;
  }
  const header = h(
    'header',
    { class: 'wrap teach-head' },
    h(
      'a',
      { class: 'teach-back', href: CONFIG.classes ? '#teach/resources' : '#teach' },
      '‹ Teaching resources',
    ),
    h('h1', {}, page[1]),
    part === 'builder' && h('p', {}, 'Choose activities, put them in order and copy the course link.'),
    part === 'scorm' &&
      h('p', {}, 'Choose a course for Moodle or Canvas. Students need internet to open it.'),
    part === 'ready' && h('a', { href: '#teach/builder' }, 'Make a course from scratch'),
  );
  const body = h('div', { class: 'teach' }, header);
  root.append(body);
  if (part === 'builder') return courseEditor(body);
  if (part === 'scorm') body.append(exportPage());
  if (part === 'ready') body.append(readyCourses());
  if (part === 'lecture') body.append(lectures());
  if (part === 'how') body.append(how());
  if (part === 'reports')
    body.append(
      h(
        'section',
        { class: 'wrap teach-ask prose' },
        h(
          'p',
          {},
          'Ask each student to open ',
          h('a', { href: '#progress/report' }, 'Your progress'),
          ', enter their name and save a report. Open one or several files to compare times, hints and scores. You can run recorded challenge programs again.',
        ),
        h(
          'p',
          {},
          'A report cannot show who was at the keyboard. For important marks, watch students work in the room.',
        ),
        h('a', { class: 'btn run', href: '#verify' }, 'Check a report'),
      ),
    );
  if (part === 'test') body.append(testCourse());
  if (part === 'college') body.append(college());
  return null;
}

function readyCourses() {
  const card = (x) =>
    h(
      'li',
      {},
      h('div', {}, h('h3', {}, x.name), h('p', { class: 'teach-time' }, x.time)),
      h('p', {}, x.who),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            onclick: async () => {
              location.href = await courseLink(x.course);
            },
          },
          'Look at it',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            onclick: () => editPlan(x.course, `"${x.course.title}" is here now. Change whatever you like.`),
          },
          'Change it',
        ),
      ),
    );
  const main = MAIN.map((n) => COURSES.find((x) => x.name === n));
  const more = COURSES.filter((x) => !MAIN.includes(x.name));
  return h(
    'section',
    { class: 'wrap teach-ready', id: 'ready' },

    h('ul', {}, main.map(card)),
    h(
      'details',
      { class: 'fold' },
      h('summary', {}, `${more.length} more courses`),
      h('ul', {}, more.map(card)),
    ),
  );
}
function lectures() {
  return h(
    'section',
    { class: 'teach-lecture', id: 'lecture', 'aria-labelledby': 'tl-t' },
    h(
      'div',
      { class: 'wrap' },
      h('h2', { id: 'tl-t' }, 'Five minutes for your next lecture'),
      h(
        'p',
        { class: 'lede' },
        'Open one of these on the projector, ask the question, and let the robot answer.',
      ),
      h(
        'ul',
        {},
        LECTURE.map(([title, ask, act, href]) =>
          h(
            'li',
            {},
            h('h3', {}, title),
            h('p', { class: 'ask' }, `“${ask}”`),
            h('p', {}, act),
            h('a', { class: 'btn ghost', href }, 'Open it'),
          ),
        ),
      ),
    ),
  );
}
function how() {
  return h(
    'section',
    { class: 'wrap teach-how', 'aria-label': 'How it works' },
    h(
      'ol',
      {},
      h(
        'li',
        {},
        h('h2', {}, 'Choose'),
        h(
          'p',
          {},
          'Choose a ',
          h('a', { href: '#teach/ready' }, 'ready-made course'),
          ' or ',
          h('a', { href: '#teach/builder' }, 'make your own'),
          '.',
        ),
      ),
      h(
        'li',
        {},
        h('h2', {}, 'Send one link'),
        h('p', {}, 'It opens on any laptop, without accounts. It also goes into Moodle or Canvas.'),
      ),
      h(
        'li',
        {},
        h('h2', {}, 'See the results'),
        h('p', {}, 'Every student hands in one file. Open all of them together, to compare their work.'),
      ),
    ),
    h(
      'figure',
      { class: 'teach-table' },
      h(
        'table',
        {},
        h(
          'tr',
          {},
          ['Student', 'Levels', 'Broken robots', 'Without hints'].map((t) => h('th', {}, t)),
        ),
        [
          ['Orbit Finch', '12', '3', '10'],
          ['Rivet Blue', '12', '3', '7'],
          ['Comet Moss', '9', '1', '4'],
        ].map((l) =>
          h(
            'tr',
            {},
            l.map((t) => h('td', {}, t)),
          ),
        ),
      ),
      h(
        'figcaption',
        {},
        'An example with made-up names. The real one also has times and scores, and can be saved for a spreadsheet. ',
        h('a', { href: '#verify' }, 'Open reports'),
      ),
    ),
  );
}
function testCourse() {
  return h(
    'section',
    { class: 'wrap teach-ask prose' },
    h(
      'p',
      {},
      'Every broken robot has a number. The same number gives the same fault, another number gives another one. Make a course with three randomly chosen faults. The report of each student says how long it took, and which commands were typed.',
    ),
    h(
      'p',
      {},
      h(
        'button',
        {
          type: 'button',
          class: 'btn run',
          onclick: async () => {
            const { KIND_IDS: ks } = await import('../content/drills.js');
            const pick = [...ks].sort(() => Math.random() - 0.5).slice(0, 3);
            const now = new Date();
            editPlan(
              {
                title: `Test, ${now.toLocaleDateString('en', { day: 'numeric', month: 'long' })}`,
                text: 'Three robots are broken. Find out why, and repair them. When you are done, make a report on the page "Your progress" and hand it in.',
                parts: [
                  {
                    title: 'Repair these three',
                    items: pick.map((k) => `drill-${k}-${100 + Math.floor(Math.random() * 899)}`),
                  },
                ],
              },
              'A new test is ready. Copy the link and give it to your students.',
            );
          },
        },
        'Make a new test',
      ),
    ),
  );
}
function college() {
  return h(
    'section',
    { class: 'wrap teach-ask prose' },
    h('p', {}, h('a', { href: '#offline' }, 'Use it without internet')),
    ASKED.map(([q, a]) => h('details', { class: 'fold' }, h('summary', {}, q), h('div', { html: md(a) }))),
    h(
      'p',
      {},
      'Something else? ',
      h('a', { href: '#about', 'data-feedback': '' }, 'Ask us'),
      '. We also like to hear what is missing for your course.',
    ),
  );
}
async function downloadScorm(x, say) {
  say.textContent = 'Preparing the course…';
  try {
    const [{ scorm }, { save: put }] = await Promise.all([
      import('../core/scorm.js'),
      import('../data/zip.js'),
    ]);
    const home = new URL(await courseLink(x));
    if (CONFIG.home && /^(localhost|127\.)/.test(home.hostname)) {
      const own = new URL(CONFIG.home);
      home.protocol = own.protocol;
      home.host = own.host;
    }
    put(`${fileName(x.title)}-scorm.zip`, scorm(x, home.href), 'application/zip');
    say.textContent =
      'Upload this ZIP as a SCORM activity in Moodle or Canvas. Completion scores come from the browser. Check important work in person.';
  } catch {
    say.textContent = 'The ZIP could not be made. Check that the course opens in this browser and try again.';
  }
}
function exportPage() {
  const draft = load();
  const choices = COURSES.map((x) => ({ label: x.name, course: x.course }));
  const hasDraft = draft?.parts.some((p) => p.items.length);
  if (hasDraft)
    choices.unshift({ label: 'Your draft · ' + (draft.title || 'Untitled course'), course: draft });
  const say = h('p', { role: 'status' });
  const info = h('p', { 'aria-live': 'polite' });
  const choose = h(
    'select',
    { 'aria-label': 'Course to export' },
    choices.map(({ label }, i) => h('option', { value: String(i) }, label)),
  );
  const current = () => choices[choose.selectedIndex].course;
  choose.onchange = () => {
    const x = current();
    info.textContent = x.title + ' · ' + x.parts.reduce((n, p) => n + p.items.length, 0) + ' activities';
    say.textContent = '';
  };
  choose.onchange();
  return h(
    'section',
    { class: 'wrap teach-ask prose teach-export' },
    h('label', { class: 'field' }, 'Course to export', choose),
    info,
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        { type: 'button', class: 'btn run', onclick: () => downloadScorm(current(), say) },
        'Download SCORM ZIP',
      ),
      h('a', { href: '#teach/builder' }, hasDraft ? 'Edit your draft' : 'Make a course'),
    ),
    say,
  );
}

async function courseEditor(root) {
  const selection = picked;
  picked = null;
  let c = selection?.course || load() || blank();
  let at = 0;
  let kind = 'all';
  let query = '';
  const link = courseLink;
  const KINDS = {
    all: 'All',
    level: 'Levels',
    concept: 'Explanations',
    drill: 'Broken robots and workspaces',
    challenge: 'Challenges',
    exercise: 'Exercises',
    exam: 'Lab exam',
    tool: 'Tools',
  };
  const stock = await teachingItems();
  const name = new Map(stock.map((s) => [s.id, s]));

  // ---- the builder ----
  const plan = h('div', { class: 'tb-parts' });
  const found = h('ul', { class: 'tb-found' });
  const sum = h('p', { class: 'tb-sum', role: 'status' });
  const say = h('p', { class: 'keep-say', role: 'status' });
  const save = () => {
    try {
      localStorage.setItem(DRAFT, JSON.stringify(c));
    } catch {
      /* it still works until the page is closed */
    }
    look(cleanCourse(c)).then((x) => {
      sum.textContent = x.all.length
        ? `${x.all.length} things to do, ${span(x.min)}`
        : 'Add an activity from the list to start your course.';
    });
  };
  const field = (label, get, set, { long, max = 90, ph = '' } = {}) => {
    const id = `tb-${label.replace(/\W+/g, '-').toLowerCase()}`;
    const i = h(long ? 'textarea' : 'input', {
      id,
      ...(long ? { rows: 2 } : { type: 'text' }),
      maxlength: max,
      placeholder: ph,
      oninput: () => {
        set(i.value);
        save();
      },
    });
    i.value = get();
    return h('div', { class: 'field' }, h('label', { for: id }, label), i);
  };
  const move = (list, i, by) => {
    const j = i + by;
    if (j < 0 || j >= list.length) return false;
    [list[i], list[j]] = [list[j], list[i]];
    return true;
  };
  const small = (label, ic, on, off = false) =>
    h(
      'button',
      { type: 'button', class: 'icon-btn', 'aria-label': label, title: label, disabled: off, onclick: on },
      icon(ic, 16),
    );
  const drawPlan = () => {
    at = Math.min(at, c.parts.length - 1);
    plan.replaceChildren(
      ...c.parts.map((p, i) =>
        h(
          'section',
          { class: `tb-part${i === at ? ' on' : ''}`, 'aria-label': p.title || `Part ${i + 1}` },
          h(
            'div',
            { class: 'tb-top' },
            h('input', {
              type: 'text',
              value: p.title,
              maxlength: 90,
              'aria-label': `Title of part ${i + 1}`,
              oninput: (e) => {
                p.title = e.target.value;
                save();
              },
            }),
            small(
              'Move this part up',
              'up',
              () => {
                if (move(c.parts, i, -1)) {
                  at = i - 1;
                  drawPlan();
                  save();
                }
              },
              i === 0,
            ),
            small(
              'Move this part down',
              'down',
              () => {
                if (move(c.parts, i, 1)) {
                  at = i + 1;
                  drawPlan();
                  save();
                }
              },
              i === c.parts.length - 1,
            ),
            small(
              'Delete this part',
              'x',
              () => {
                c.parts.splice(i, 1);
                drawPlan();
                save();
              },
              c.parts.length < 2,
            ),
          ),
          h(
            'textarea',
            {
              rows: 2,
              maxlength: 1200,
              placeholder: 'What you want to say about this part (optional)',
              'aria-label': `Text of part ${i + 1}`,
              oninput: (e) => {
                p.text = e.target.value;
                save();
              },
            },
            p.text,
          ),
          h(
            'ol',
            {},
            p.items.map((it, k) => {
              const d =
                typeof it === 'string'
                  ? name.get(it) || { title: it, kind: 'Broken robot' }
                  : { title: it.title, kind: 'Link' };
              return h(
                'li',
                {},
                h('span', {}, h('b', {}, d.title), h('small', {}, d.kind)),
                small(
                  `Move ${d.title} up`,
                  'up',
                  () => {
                    move(p.items, k, -1);
                    drawPlan();
                    save();
                  },
                  k === 0,
                ),
                small(
                  `Move ${d.title} down`,
                  'down',
                  () => {
                    move(p.items, k, 1);
                    drawPlan();
                    save();
                  },
                  k === p.items.length - 1,
                ),
                small(`Remove ${d.title}`, 'x', () => {
                  p.items.splice(k, 1);
                  drawPlan();
                  save();
                }),
              );
            }),
          ),
          i === at
            ? h(
                'p',
                { class: 'fine' },
                p.items.length
                  ? 'New things from the list go here.'
                  : 'Choose something from the list. It goes here.',
              )
            : h(
                'button',
                {
                  type: 'button',
                  class: 'mini',
                  onclick: () => {
                    at = i;
                    drawPlan();
                  },
                },
                'Add things here',
              ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'btn ghost',
          onclick: () => {
            c.parts.push({ title: `Part ${c.parts.length + 1}`, text: '', items: [] });
            at = c.parts.length - 1;
            drawPlan();
            save();
          },
        },
        icon('plus', 17),
        'Add a part',
      ),
    );
  };
  const drawFound = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const l = stock.filter(
      (s) => (kind === 'all' || s.k === kind) && words.every((w) => s.words.includes(w)),
    );
    found.replaceChildren(
      ...(l.length
        ? l.map((s) =>
            h(
              'li',
              {},
              h(
                'button',
                {
                  type: 'button',
                  onclick: () => {
                    c.parts[at].items.push(s.id);
                    drawPlan();
                    save();
                    toast(`Added to "${c.parts[at].title}"`);
                  },
                },
                icon('plus', 16),
                h(
                  'span',
                  {},
                  h('b', {}, s.title),
                  h('small', {}, `${s.kind}${s.min ? `, about ${s.min} minutes` : ''}`),
                ),
              ),
            ),
          )
        : [
            h(
              'li',
              { class: 'fine' },
              'No activities match these filters. ',
              h(
                'button',
                {
                  type: 'button',
                  onclick: () => {
                    const input = root.querySelector('.tb-pick input[type=search]');
                    input.value = query = '';
                    chips.firstChild.click();
                    input.focus();
                  },
                },
                'Clear search',
              ),
            ),
          ]),
    );
  };
  const chips = h(
    'div',
    { class: 'tb-chips', role: 'group', 'aria-label': 'What to show' },
    Object.entries(KINDS).map(([k, t]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(k === kind),
          onclick: (e) => {
            kind = k;
            chips
              .querySelectorAll('button')
              .forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
            drawFound();
          },
        },
        t,
      ),
    ),
  );
  const url = h('input', { type: 'url', placeholder: 'https://…', 'aria-label': 'Address of the page' });
  const label = h('input', {
    type: 'text',
    placeholder: 'What is it?',
    maxlength: 90,
    'aria-label': 'Name of the page',
  });
  const own = h(
    'form',
    {
      class: 'tb-own',
      onsubmit: (e) => {
        e.preventDefault();
        const notes = [];
        const t = cleanCourse(
          { parts: [{ title: 'x', items: [{ link: url.value.trim(), title: label.value }] }] },
          notes,
        ).parts[0].items[0];
        if (!t) {
          toast('The address must begin with https://');
          return;
        }
        c.parts[at].items.push(t);
        url.value = label.value = '';
        drawPlan();
        save();
      },
    },
    h('b', {}, 'Or a page of your own'),
    h('div', {}, label, url, h('button', { type: 'submit', class: 'btn ghost' }, 'Add')),
  );
  const top = h('div', { class: 'tb-meta' });
  const drawTop = () =>
    top.replaceChildren(
      field(
        'Name of the course',
        () => c.title,
        (v) => {
          c.title = v;
        },
        { ph: 'Robotics club, spring' },
      ),
      field(
        'Your name (optional)',
        () => c.by,
        (v) => {
          c.by = v;
        },
        { max: 60 },
      ),
      field(
        'What you want to say first (optional)',
        () => c.text,
        (v) => {
          c.text = v;
        },
        { long: true, max: 1200 },
      ),
    );
  const redraw = () => {
    drawTop();
    drawPlan();
    save();
  };
  const take = (x, note = '') => {
    c = cleanCourse(x);
    at = 0;
    redraw();
    say.textContent = note;
    document.getElementById('builder').scrollIntoView();
  };
  const file = pickFiles(
    'Load a file',
    async (l) => {
      if (!l[0]) return;
      try {
        say.textContent = 'Reading your course…';
        const t = new TextDecoder().decode(await bytesOf(l[0]));
        let x;
        try {
          x = JSON.parse(t);
        } catch {
          const { parseYaml } = await import('../engine/yaml.js');
          try {
            x = parseYaml(t);
          } catch {
            throw new Error('This file is neither JSON nor YAML.');
          }
        }
        const notes = [];
        const y = cleanCourse(x, notes);
        take(y, notes.length ? `Loaded. ${notes.slice(0, 4).join(' ')}` : 'Loaded.');
      } catch (e) {
        say.textContent = e.message + ' Choose a JSON or YAML course file and try again.';
      }
    },
    { accept: '.json,.yaml,.yml', many: false },
  );
  const ready = (f) => async () => {
    if (!c.parts.some((p) => p.items.length)) {
      toast('Put something into the course first');
      return;
    }
    await f(cleanCourse(c));
  };

  root.append(
    h(
      'section',
      { class: 'teach-build', id: 'builder' },
      h(
        'div',
        { class: 'wrap' },
        h(
          'div',
          { class: 'tb-bar' },
          sum,
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn run',
                onclick: ready(async (x) => {
                  const url = await link(x);
                  if (await toClipboard(url))
                    say.textContent = 'Link copied. If you change the course, give students the new link.';
                  else {
                    const box = h('input', { value: url, readOnly: true, 'aria-label': 'Course link' });
                    say.replaceChildren('Copying is blocked. Copy the selected course link. ', box);
                    box.select();
                  }
                }),
              },
              icon('link', 18),
              'Copy the link',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn ghost',
                onclick: ready(async (x) => {
                  location.href = await link(x);
                }),
              },
              'See it as a student',
            ),
          ),
          h(
            'details',
            { class: 'fold tb-options' },
            h('summary', {}, 'Files and SCORM'),
            h(
              'div',
              { class: 'row' },
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn ghost',
                  onclick: ready(async (x) => {
                    const { save: put } = await import('../data/zip.js');
                    put(`${fileName(x.title)}.json`, toCourseFile(x), 'application/json');
                  }),
                },
                'Save as a file',
              ),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn ghost',
                  onclick: ready((x) => downloadScorm(x, say)),
                },
                CONFIG.offline ? 'SCORM playback needs internet' : 'For Moodle or Canvas (SCORM)',
              ),
              file,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn ghost',
                  onclick: () => {
                    if (!confirm('Empty this course draft? Save it as a file first if you need a copy.'))
                      return;
                    c = blank();
                    at = 0;
                    say.textContent = '';
                    redraw();
                  },
                },
                'Empty',
              ),
            ),
          ),
        ),
        say,
        top,
        h(
          'div',
          { class: 'tb' },
          h('div', { class: 'tb-plan' }, h('h3', {}, 'Your course'), plan),
          h(
            'div',
            { class: 'tb-pick' },
            h('h3', {}, 'What you can add'),
            h('input', {
              type: 'search',
              placeholder: 'Search: lidar, launch, python…',
              'aria-label': 'Search for something to add',
              oninput: (e) => {
                query = e.target.value;
                drawFound();
              },
            }),
            chips,
            found,
            own,
          ),
        ),
      ),
    ),
  );
  redraw();
  drawFound();
  if (selection) say.textContent = selection.message;
  return null;
}
