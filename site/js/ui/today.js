// What to do today, for somebody who comes back: at most three small things. And what was learned today,
// which repairs come back, and the last weeks as squares.
import { fill, h, icon, inline } from './dom.js';
import { LEVELS, code, titleOf } from '../content/levels.js';
import { skin, trackNo, trackOf } from '../content/tracks.js';
import { store } from '../core/store.js';
import { dayOf, dueOn, weeks } from '../core/again.js';

const drills = () => import('../content/drills.js');
/** Has this person begun? Then the front page is a place to go on, not an advertisement. */
export const began = () => !!(store.fitted().size || Object.keys(store.data.drills).length);

/** A repair that comes back: its title, and where it is. A fault comes with other details than last time. */
async function repair(id) {
  if (id in LEVELS) return { title: titleOf(id), href: `#${id}` };
  const { FAULTS } = await drills();
  const kind = id.replace(/^drill-/, '');
  if (!FAULTS[kind]) return null;
  const n = 1 + ((store.data.miss[id].n * 131 + Number(dayOf().replace(/-/g, ''))) % 997);
  return { title: FAULTS[kind].title, href: `#drill-${kind}-${n}` };
}
const isToday = (iso) => dayOf(new Date(iso)) === dayOf();

async function rows() {
  const d = store.data;
  const today = dayOf();
  const out = [];
  for (const id of dueOn(d.miss, today)) {
    const r = await repair(id);
    if (!r) continue;
    out.push({ ...r, say: 'Once more', why: 'It needed help last time. Now without?' });
    break; // one is enough for a day
  }
  const next = store.next();
  const did = Object.entries(d.done).filter(([, x]) => x.at === today).length;
  if (next)
    out.push({
      say: did ? 'One more level' : 'Your next level',
      title: `${code(next)} ${titleOf(next)}`,
      why: did
        ? `You finished ${did === 1 ? 'one' : did} today.`
        : `About ${LEVELS[next][2]} minutes. ${LEVELS[next][1]}`,
      href: `#${next}`,
      done: did > 0,
    });
  // The robot of the day is for people who have repaired one before.
  if (d.done.a6 || Object.keys(d.drills).length) {
    const { todays, FAULTS } = await drills();
    const t = todays();
    const mine = d.solved.find(
      (x) => /^drill-(today$|)/.test(x.id) && isToday(x.at) && [`drill-${t}`, 'drill-today'].includes(x.id),
    );
    out.push({
      say: 'Today’s broken robot',
      title: FAULTS[t.split('-')[0]].title,
      why: mine ? 'Repaired. The next one comes tomorrow.' : 'The same one for everybody in the world.',
      href: `#drill-${t}`,
      done: !!mine,
    });
  }
  return out;
}

/** The list for today. It fills itself. */
export function todayList() {
  const el = h('div', { class: 'day' });
  rows().then((list) => {
    fill(
      el,
      h(
        'ul',
        { class: 'day-list' },
        list.map((r) =>
          h(
            'li',
            {},
            h(
              'a',
              { href: r.href, class: r.done ? 'done' : '' },
              h(
                'span',
                { class: 'day-tick', role: 'img', 'aria-label': r.done ? 'done' : 'open' },
                r.done ? icon('check', 17) : '',
              ),
              h('span', {}, h('small', {}, r.say), h('b', {}, r.title), h('span', {}, r.why)),
              icon('right', 18),
            ),
          ),
        ),
      ),
      list.length && list.every((r) => r.done)
        ? h('p', { class: 'day-over' }, 'That is enough for today. See you tomorrow.')
        : '',
    );
  });
  return el;
}

/** The track that somebody is in, level by level. */
function track() {
  const next = store.next();
  if (!next) return '';
  const r = trackOf(next);
  const ids = r.parts.map((_, i) => `${r.id}${i + 1}`);
  const done = ids.filter((id) => store.isDone(id)).length;
  return h(
    'div',
    { class: 'day-track', style: skin(r) },
    h('p', {}, h('b', {}, `Track ${trackNo(r)}: ${r.name}`), ` ${done} of ${ids.length} levels done`),
    h(
      'div',
      { class: 'pips' },
      ids.map((id) =>
        h(
          'a',
          {
            href: `#${id}`,
            class: store.isDone(id) ? 'ok' : id === next ? 'next' : '',
            title: titleOf(id),
            'aria-label': `${code(id)} ${titleOf(id)}${store.isDone(id) ? ', done' : ', open'}`,
          },
          code(id),
        ),
      ),
    ),
  );
}

/** The front page for somebody who has begun: what to do now, in place of what this site is. */
export function welcome(copy, member = false) {
  const n = store.streak();
  copy.classList.add('again');
  fill(
    copy,
    h('h1', {}, 'Welcome back'),
    member &&
      h(
        'div',
        { class: 'row' },
        h('a', { class: 'btn', href: '#progress/class' }, 'My class', icon('right', 18)),
      ),
    n > 1 ? h('p', { class: 'lede' }, `${n} days in a row.`) : '',
    todayList(),
    track(),
    h('div', { class: 'day-weeks' }, calendar()),
    h(
      'div',
      { class: 'row' },
      h('a', { class: 'btn', href: '#sandbox' }, 'Open the simulator'),
      h('a', { class: 'btn ghost', href: '#progress' }, 'Your progress'),
    ),
  );
}

const first = (text) => (/^[\s\S]*?[.!?](?=\s|$)/.exec(text.trim().replace(/^[-*]\s+/, '')) || [text])[0];
/** What was finished today, each with the idea behind it. */
async function learned() {
  const d = store.data;
  const { level } = await import('../content/index.js');
  const out = [];
  for (const [id, x] of Object.entries(d.done)
    .filter(([, v]) => v.at === dayOf())
    .slice(-6)) {
    const def = await level(id).catch(() => null);
    const text = def?.debrief || def?.recap;
    if (text) out.push([`${code(id)} ${titleOf(id)}`, first(text.trim().split('\n')[0]), `#${id}`, x]);
  }
  const { drill } = await drills();
  for (const x of d.solved.filter((y) => isToday(y.at)).slice(-6)) {
    const def = await drill(x.id.replace(/^drill-/, '')).catch(() => null);
    if (def) out.push([def.title, first(def.debrief), `#${x.id}`, x]);
  }
  return out;
}

const NAMES = ['nothing', '1 thing done', '2 things done', '3 or more things done'];
function calendar() {
  const list = weeks(store.data, dayOf());
  const days = list.filter((x) => x.n).length;
  const long = (day) =>
    new Date(`${day}T12:00`).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
  return h(
    'div',
    {},
    h(
      'div',
      { class: 'cal', role: 'img', 'aria-label': `${days} days of learning in the last 16 weeks` },
      list.map((x) =>
        h('i', { 'data-n': Math.min(3, x.n), title: `${long(x.day)}: ${NAMES[Math.min(3, x.n)]}` }),
      ),
    ),
    h(
      'p',
      { class: 'fine' },
      `The last 16 weeks: ${days} ${days === 1 ? 'day' : 'days'} of learning. A day off breaks nothing.`,
    ),
  );
}

/** On the page "Your progress": today, what was learned, what comes back, and the last weeks. */
export function dayPart() {
  const know = h('div');
  const again = h('div');
  learned().then((list) => {
    if (!list.length) return;
    fill(
      know,
      h('h2', {}, 'What you learned today'),
      h(
        'ul',
        { class: 'day-know' },
        list.map(([t, why, href]) => h('li', {}, h('a', { href }, t), h('span', { html: inline(why) }))),
      ),
    );
  });
  const waiting = Object.entries(store.data.miss).filter(([, e]) => e.due);
  waiting.sort(([, a], [, b]) => (a.due < b.due ? -1 : 1));
  Promise.all(waiting.slice(0, 5).map(async ([id, e]) => [await repair(id), e])).then((list) => {
    const good = list.filter(([r]) => r);
    if (!good.length) return;
    const when = (due) =>
      due <= dayOf()
        ? 'today'
        : new Date(`${due}T12:00`).toLocaleDateString('en', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
          });
    fill(
      again,
      h('h2', {}, 'These come back'),
      h('p', { class: 'fine' }, 'Repairs that needed help. Two looks without help, and they are gone.'),
      h(
        'ul',
        { class: 'day-know' },
        good.map(([r, e]) =>
          h('li', {}, h('a', { href: r.href }, r.title), h('span', {}, `Comes back ${when(e.due)}`)),
        ),
      ),
      waiting.length > 5
        ? h('p', { class: 'fine' }, `And ${waiting.length - 5} more, one after the other.`)
        : '',
    );
  });
  return h(
    'section',
    { class: 'prog-day' },
    h('div', {}, h('h2', {}, 'Today'), todayList(), again),
    h('div', {}, h('h2', {}, 'Your days'), calendar(), know),
  );
}

/** One sentence about a repair, with the address of the very same broken robot. */
export function dare(id, ms, clean, home) {
  const time = `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
  return `This robot is broken. I repaired it in ${time}${clean ? ' without a hint' : ''}. How long do you need? ${home}`;
}
