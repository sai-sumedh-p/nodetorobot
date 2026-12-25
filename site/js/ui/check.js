// "Find your level": one question at a time, and then where to begin.
import { h, icon, inline, md } from './dom.js';
import { QUESTIONS } from '../content/check.js';
import { TRACKS, skin, trackNo } from '../content/tracks.js';
import { code, titleOf } from '../content/levels.js';
import { store } from '../core/store.js';

const ORDER = ['l', 'p', 'a', 'b', 'c', 'd', 'e', 'f'];
// The first track, in the order in which they build on each other, with a
// wrong answer. Python can wait if somebody already knows about nodes.
export function advise(answers) {
  const miss = new Set(QUESTIONS.filter((q, i) => answers[i] !== q.ok).map((q) => q.track));
  const first = ORDER.find((t) => miss.has(t)) || null;
  return {
    first,
    sure: ORDER.filter((t) => !miss.has(t)),
    open: ORDER.filter((t) => miss.has(t)),
    right: answers.filter((a, i) => a === QUESTIONS[i].ok).length,
  };
}

export async function check(root) {
  const answers = [];
  const box = h('div', { class: 'wrap quiz' });
  root.append(box);
  const track = (id) => TRACKS.find((t) => t.id === id);
  const ask = () => {
    const i = answers.length;
    const q = QUESTIONS[i];
    const pick = (n) => {
      answers.push(n);
      if (answers.length < QUESTIONS.length) ask();
      else end();
    };
    const [text, ...rest] = q.q.split('\n```');
    const code2 = rest.length ? md(`\`\`\`${rest.join('\n```')}`) : '';
    box.replaceChildren(
      h('p', { class: 'quiz-no' }, `Question ${i + 1} of ${QUESTIONS.length}`),
      h(
        'div',
        { class: 'xp', 'aria-hidden': 'true' },
        h('i', { style: { width: `${(100 * i) / QUESTIONS.length}%` } }),
      ),
      h('h1', { tabindex: -1, html: inline(text) }),
      h('div', { class: 'prose', html: code2 }),
      h(
        'div',
        { class: 'quiz-a' },
        q.a.map((a, n) => h('button', { type: 'button', onclick: () => pick(n), html: inline(a) })),
        h('button', { type: 'button', class: 'dunno', onclick: () => pick(-1) }, 'I do not know'),
      ),
      h(
        'p',
        { class: 'fine' },
        i
          ? 'If you are not sure, say so. Then you get a better answer.'
          : 'This is not an exam, and nobody sees the result. It takes about three minutes.',
      ),
    );
    if (i) box.querySelector('h1').focus({ preventScroll: true });
    scrollTo(0, 0);
  };
  const end = () => {
    const r = advise(answers);
    const t = r.first && track(r.first);
    const id = t ? `${t.id}1` : null;
    const names = (l) => l.map((x) => track(x).name).join(', ');
    box.replaceChildren(
      h('h1', { tabindex: -1 }, t ? `Begin with "${t.name}"` : 'You know your way around'),
      h(
        'p',
        { class: 'lede' },
        `${r.right} of ${QUESTIONS.length} right. `,
        t
          ? `${t.line} After this track: ${t.can.charAt(0).toLowerCase()}${t.can.slice(1)}`
          : 'The basic tracks will not tell you much that is new. Repair a few broken robots, try a challenge, or take a track that is new to you: C++, robot arms, motors.',
      ),
      h(
        'div',
        { class: 'row' },
        t
          ? h(
              'a',
              { class: 'btn big run', style: skin(t), href: `#${id}`, onclick: () => store.begin(t.id) },
              `Begin: ${code(id)} ${titleOf(id)}`,
            )
          : h('a', { class: 'btn big', href: '#practice' }, 'Show me the challenges'),
        t ? null : h('a', { class: 'btn big ghost', href: '#x1' }, 'C++'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn big ghost',
            onclick: () => {
              answers.length = 0;
              ask();
            },
          },
          'Again',
        ),
      ),
      r.sure.length
        ? h(
            'p',
            {},
            h('b', {}, 'You can skip for now: '),
            `${names(r.sure)}. Do the last level of each track anyway. It is a broken robot, and tells you if you were right.`,
          )
        : null,
      r.open.length > 1 ? h('p', {}, h('b', {}, 'After that: '), `${names(r.open.slice(1))}.`) : null,
      h('h2', {}, 'The answers'),
      h(
        'ol',
        { class: 'quiz-end' },
        QUESTIONS.map((q, i) => {
          const ok = answers[i] === q.ok;
          return h(
            'li',
            { class: ok ? 'ok' : '' },
            h(
              'span',
              { class: 'tick', 'aria-label': ok ? 'Right' : 'Not right' },
              icon(ok ? 'check' : 'x', 16),
            ),
            h(
              'div',
              {},
              h('p', { html: inline(q.q.split('\n```')[0]) }),
              h('p', { html: `<b>${inline(q.a[q.ok])}</b> ${inline(q.why)}` }),
              h('p', { class: 'fine' }, `Track ${trackNo(track(q.track))}: ${track(q.track).name}`),
            ),
          );
        }),
      ),
    );
    box.querySelector('h1').focus({ preventScroll: true });
    scrollTo(0, 0);
  };
  ask();
}
