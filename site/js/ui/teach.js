// For teachers and clubs: ready-made courses, a place to put together your
// own, and answers to what a school asks.
import { CODES, TASK_IDS } from '../content/examlist.js';
import { EXERCISE_IDS } from '../content/exerciselist.js';
import { copy, h, icon, toast } from './dom.js';
import { ALL_IDS } from '../content/tracks.js';
import { CONCEPT_IDS, CONCEPTS } from '../content/concepts.js';
import { TOOLS } from '../content/tools.js';
import { FAULT_IDS } from '../content/drills.js';
import { CHALLENGE_IDS } from '../content/challenges.js';
import { COURSES } from '../content/courses.js';
import { CONFIG } from '../../config.js';
import { cleanCourse, pack, toCourseFile } from '../core/course.js';
import { pathOf } from '../core/routes.js';
import { available } from '../core/account.js';
import { describe, look, span } from './course.js';
import { pickFiles, bytesOf } from './tools.js';

const DRAFT = 'nodetorobot.draft';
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
export async function teach(root) {
  let c = load() || blank();
  let at = 0;
  let kind = 'all';
  let query = '';
  const link = async (x) => new URL(pathOf(`#course/${await pack(x)}`), location.origin).href;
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
      sum.textContent = x.all.length ? `${x.all.length} things to do, ${span(x.min)}` : 'Nothing in it yet';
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
        : [h('li', { class: 'fine' }, 'Nothing has this name.')]),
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
        say.textContent = e.message;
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
      'div',
      { class: 'teach' },
      h(
        'header',
        { class: 'wrap pr-head' },
        h('h1', {}, 'For teachers and clubs'),
        h(
          'p',
          { class: 'lede' },
          'Choose from levels, explanations, broken robots and challenges, put them in your order, and give your students one link. They need a browser, and nothing else.',
        ),
      ),
      h(
        'section',
        { class: 'wrap teach-ready', 'aria-labelledby': 'tr-t' },
        h('h2', { id: 'tr-t' }, 'Ready-made courses'),
        h(
          'ul',
          {},
          COURSES.map((x) =>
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
                    class: 'btn',
                    onclick: async () => {
                      location.href = await link(x.course);
                    },
                  },
                  'Look at it',
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'btn ghost',
                    onclick: () =>
                      take(x.course, `"${x.course.title}" is here now. Change whatever you like.`),
                  },
                  'Change it',
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'teach-build', id: 'builder', 'aria-labelledby': 'tb-t' },
        h(
          'div',
          { class: 'wrap' },
          h('h2', { id: 'tb-t' }, 'Put together your own'),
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
                  class: 'btn',
                  onclick: ready(async (x) => {
                    await copy(await link(x));
                    say.textContent =
                      'The link is copied. The whole course is in it, so nobody else can change it. If you change the course, give out the new link.';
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
                  onclick: ready(async (x) => {
                    const [{ scorm }, { save: put }] = await Promise.all([
                      import('../core/scorm.js'),
                      import('../data/zip.js'),
                    ]);
                    const home = new URL(await link(x));
                    // On a teacher's own computer, the package still has to lead to the public address.
                    if (CONFIG.home && /^(localhost|127\.)/.test(home.hostname)) {
                      const own = new URL(CONFIG.home);
                      home.protocol = own.protocol;
                      home.host = own.host;
                    }
                    put(`${fileName(x.title)}-scorm.zip`, scorm(x, home.href), 'application/zip');
                    say.textContent =
                      'Upload this file as a SCORM activity in Moodle, Canvas or another platform. It shows the course and gets the share that is done as a score, without accounts here. The score comes from the browser of the student. When it counts for a mark, ask for the report as well: it proves the work.';
                  }),
                },
                'For Moodle or Canvas (SCORM)',
              ),
              file,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn ghost',
                  onclick: () => {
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
          say,
        ),
      ),
      h(
        'section',
        { class: 'wrap teach-ask prose' },
        h('h2', {}, 'See what your students have done'),
        h(
          'p',
          {},
          'Everything stays with the student. When you want to see it, ask for a report: on the page ',
          h('a', { href: '#progress/report' }, 'Your progress'),
          ', they enter their name and save one file. You open it on the page ',
          h('a', { href: '#verify' }, 'Check a report'),
          '. It shows the levels, the times and the hints used, and the programs that were written for the challenges. You can let those programs run again and see the score for yourself.',
        ),
        h('h2', {}, 'A fair test'),
        h(
          'p',
          {},
          'Every broken robot has a number. The same number gives the same fault, another number gives another one. The button makes a course with three faults that nobody has seen before. The report of each student says how long it took, and which commands were typed.',
        ),
        h(
          'p',
          {},
          h(
            'button',
            {
              type: 'button',
              class: 'btn',
              onclick: async () => {
                const { KIND_IDS: ks } = await import('../content/drills.js');
                const pick = [...ks].sort(() => Math.random() - 0.5).slice(0, 3);
                const now = new Date();
                take(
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
        h('h2', {}, 'At school'),
        h(
          'ul',
          {},
          h(
            'li',
            {},
            'Nothing to install, and no administrator rights needed. An up-to-date Chrome, Edge, Firefox or Safari is enough. Laptops are much better than phones. The levels with C++ need at least Chrome or Edge 137, Firefox 153 or Safari 27.',
          ),
          h(
            'li',
            {},
            'The first Python level loads about 10 MB, the first C++ level about 40 MB. After that, the browser keeps them.',
          ),
          h(
            'li',
            {},
            available
              ? 'Accounts are optional. For young students it is easier to do without: progress stays in the browser, and can be saved to a file.'
              : 'There are no accounts, and no data of your students leaves their browser.',
          ),
          h(
            'li',
            {},
            'No internet in the classroom? The whole site also runs from one computer in the room. Ask us for the files.',
          ),
          h(
            'li',
            {},
            'You may use the site in every class, as often as you like, and print its pages for your students. ',
            h('a', { href: '#about/copy' }, 'What is allowed, and what is not'),
          ),
        ),
      ),
    ),
  );
  redraw();
  drawFound();
  return null;
}
