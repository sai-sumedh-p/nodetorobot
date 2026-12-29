// A course as the students see it: parts, things to do, and what is done.
import { h, icon, toast } from './dom.js';
import { minutesOf, code, titleOf, LEVELS, isBoss } from '../content/levels.js';
import { CONCEPTS } from '../content/concepts.js';
import { TOOLS } from '../content/tools.js';
import { FAULTS, WORKSPACES } from '../content/drills.js';
import { challenges } from '../content/challenges.js';
import { trackOf } from '../content/tracks.js';
import { CODES, TASKS } from '../content/examlist.js';
import { EXERCISES } from '../content/exerciselist.js';
import { cleanExam } from '../core/exam.js';
import { store } from '../core/store.js';
import { cleanCourse, unpack } from '../core/course.js';

const PART = {
  viva: ['Ten questions of the viva', 15],
  sheet: ['The page for the last evening', 15],
  before: ['The test before', 10],
  after: ['The test after', 10],
};
const PLACE = {
  exam: ['Practise for a lab exam', 0],
  sandbox: ['Simulator: try things out', 15],
  write: ['Write your own nodes', 10],
  exercises: ['Exercises: whole systems to write', 0],
  practice: ['Practice', 0],
  start: ['Start here', 5],
  reference: ['Reference', 0],
  cheatsheet: ['Cheat sheet: the commands for every day', 5],
  progress: ['Your progress', 0],
  survey: ['How was it? A few questions', 5],
};
// What an entry is called, where it leads, how long it takes, and if it is done.
export async function describe(it) {
  const d = store.data;
  if (typeof it !== 'string')
    return { kind: 'Link', title: it.title, href: it.link, out: true, min: 0, done: null };
  if (it in LEVELS)
    return {
      kind: isBoss(it) ? `Boss level ${code(it)}` : `Level ${code(it)}`,
      title: titleOf(it).replace(/^Boss: /, ''),
      href: `#${it}`,
      min: minutesOf(it),
      done: !!d.done[it],
      color: trackOf(it).color,
    };
  const e = cleanExam(d.exam);
  if (it.startsWith('exam-')) {
    const k = it.slice(5);
    return {
      kind: 'Program to write',
      title: TASKS[k][0],
      href: `#${it}`,
      min: TASKS[k][2],
      done: !!e.tasks[k],
    };
  }
  if (it.startsWith('exercise-')) {
    const [, k, n] = it.split('-');
    return {
      kind: 'Exercise',
      title: `${EXERCISES[k][0]}${n ? `, question ${n}` : ''}`,
      href: `#${it}`,
      min: EXERCISES[k][2],
      done: !!d.exercises?.[k]?.n,
    };
  }
  const [a, b, c] = it.split('/');
  if (a === 'exam' && b === 'code')
    return { kind: 'Code by heart', title: CODES[c].t, href: `#${it}`, min: 12, done: e.code[c] === 2 };
  if (a === 'exam' && b)
    return {
      kind: b === 'viva' || b === 'sheet' ? 'Repeat' : 'Test',
      title: PART[b][0],
      href: `#${it}`,
      min: PART[b][1],
      done:
        b === 'viva'
          ? Object.values(e.viva).filter((v) => v[0] >= 2).length >= 60
          : b === 'sheet'
            ? null
            : !!e.test[b],
    };
  if (a === 'concepts')
    return { kind: 'Explanation', title: CONCEPTS.get(b).name, href: `#${it}`, min: 8, done: !!d.read[b] };
  if (a === 'tools')
    return { kind: 'Tool', title: TOOLS.find((t) => t[0] === b)[1], href: `#${it}`, min: 0, done: null };
  if (it.startsWith('drill-')) {
    const [, k, n] = it.split('-');
    return {
      kind: WORKSPACES[k] ? 'Broken workspace' : 'Broken robot',
      title: `${FAULTS[k].title}${/p$/.test(n || '') ? ' (without the picture of the messages)' : ''}`,
      href: `#drill-${k}-${n || 1 + ((new Date().getDate() * 37) % 998)}`,
      min: 10,
      done: n ? !!(d.solved || []).some((s) => s.id === it) : !!d.drills[k]?.n,
    };
  }
  if (it.startsWith('challenge-')) {
    const c = (await challenges()).get(it.slice(10));
    return { kind: 'Challenge', title: c.title, href: `#${it}`, min: c.minutes, done: !!d.best[c.id]?.medal };
  }
  return { kind: 'Page', title: PLACE[it][0], href: `#${it}`, min: PLACE[it][1], done: null };
}
// How long an entry takes, without looking anything up.
export const minutesFor = (it) =>
  it in LEVELS
    ? minutesOf(it)
    : it.startsWith('exam-')
      ? TASKS[it.slice(5)][2]
      : it.startsWith('exercise-')
        ? EXERCISES[it.split('-')[1]][2]
        : it.startsWith('exam/code/')
          ? 12
          : it.startsWith('exam/')
            ? PART[it.slice(5)][1]
            : 8;
export const span = (min) => {
  const h2 = Math.round(min / 30) / 2;
  return min < 58
    ? `${Math.max(5, Math.round(min / 5) * 5)} minutes`
    : h2 === 1
      ? 'about an hour'
      : `about ${String(h2).replace('.5', '½')} hours`;
};
export async function look(c) {
  const parts = [];
  for (const p of c.parts) parts.push({ ...p, items: await Promise.all(p.items.map(describe)) });
  const all = parts.flatMap((p) => p.items);
  const count = all.filter((x) => x.done !== null);
  return {
    parts,
    all,
    count: count.length,
    done: count.filter((x) => x.done).length,
    next: count.find((x) => !x.done),
    min: all.reduce((n, x) => n + x.min, 0),
  };
}

export async function course(root, packed, title) {
  let c;
  try {
    c = cleanCourse(await unpack(packed));
  } catch (e) {
    root.append(
      h(
        'div',
        { class: 'wrap lost' },
        h('h1', {}, 'This course cannot be opened'),
        h('p', { class: 'lede' }, e.message),
        h('a', { class: 'btn big', href: '#levels' }, 'See all levels'),
      ),
    );
    return null;
  }
  title?.(c.title);
  const box = h('div', { class: 'course' });
  root.append(box);
  let n = 0;
  const draw = async () => {
    const my = ++n;
    const x = await look(c);
    if (my !== n) return;
    const mine = store.data.course === packed;
    box.replaceChildren(
      h(
        'header',
        { class: 'wrap course-head' },
        h('h1', {}, c.title),
        c.by ? h('p', { class: 'course-by' }, `By ${c.by}`) : '',
        ...c.text
          .split(/\n+/)
          .filter(Boolean)
          .map((t) => h('p', { class: 'lede' }, t)),
        h(
          'p',
          { class: 'course-sum' },
          `${x.all.length} things to do, ${span(x.min)}.${x.done ? ` You have done ${x.done} of ${x.count}.` : ''}`,
        ),
        h(
          'div',
          {
            class: 'xp',
            role: 'progressbar',
            'aria-label': 'Your progress in this course',
            'aria-valuemin': 0,
            'aria-valuemax': x.count,
            'aria-valuenow': x.done,
          },
          h('i', { style: { width: `${x.count ? (100 * x.done) / x.count : 0}%` } }),
        ),
        h(
          'div',
          { class: 'row' },
          x.next
            ? h(
                'a',
                { class: 'btn big', href: x.next.href },
                x.done ? `Go on: ${x.next.title}` : `Begin: ${x.next.title}`,
              )
            : h('a', { class: 'btn big', href: '#progress/report' }, 'All done. Make a report'),
          h(
            'button',
            {
              type: 'button',
              class: 'btn big ghost',
              'aria-pressed': String(mine),
              onclick: () => {
                store.setCourse(mine ? '' : packed);
                toast(
                  mine
                    ? 'The course is no longer on your levels page'
                    : 'You find this course on the levels page now',
                );
                draw();
              },
            },
            mine ? 'Remove it from my levels page' : 'Keep it on my levels page',
          ),
          h('button', { type: 'button', class: 'btn big ghost', onclick: () => print() }, 'Print the plan'),
        ),
      ),
      h(
        'div',
        { class: 'wrap course-parts' },
        x.parts.map((p) =>
          h(
            'section',
            { class: 'course-part' },
            h(
              'div',
              {},
              h('h2', {}, p.title),
              p.text
                .split(/\n+/)
                .filter(Boolean)
                .map((t) => h('p', {}, t)),
            ),
            h(
              'ul',
              {},
              p.items.map((i) =>
                h(
                  'li',
                  {},
                  h(
                    'a',
                    {
                      class: `course-item${i.done ? ' done' : ''}`,
                      href: i.href,
                      ...(i.out ? { rel: 'noopener', target: '_blank' } : {}),
                    },
                    h('span', { class: 'tick', 'aria-hidden': 'true' }, i.done ? icon('check', 17) : ''),
                    h(
                      'span',
                      {},
                      h('b', {}, i.title),
                      h(
                        'small',
                        {},
                        i.kind,
                        i.done
                          ? ', done'
                          : i.min
                            ? `, about ${i.min} minutes`
                            : i.out
                              ? `, ${new URL(i.href).hostname}`
                              : '',
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'wrap fine course-foot' },
        'This course was put together by the person who gave you the link. Your ticks are only in this browser',
        store.data.owner ? ' and in your account' : '',
        '. ',
        h('a', { href: '#teach' }, 'Make a course of your own'),
      ),
    );
  };
  await draw();
  return store.on(() => {
    draw();
  });
}
