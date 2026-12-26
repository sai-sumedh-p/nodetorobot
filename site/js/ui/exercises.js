// The page of the exercises: whole systems to write, every kind with as many questions as anybody wants.
import { h, icon } from './dom.js';
import { EXERCISES, EXERCISE_IDS, QUESTIONS, anyQuestion, examMinutes } from '../content/exerciselist.js';
import { code, titleOf } from '../content/levels.js';
import { store } from '../core/store.js';
import { go } from '../core/go.js';

const HARD = ['', 'Easy', 'Medium', 'As hard as an exam', 'Harder than an exam'];
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/** How to get from a page of text to programs that run. Also used by the static copy of this page. */
export const METHOD = [
  [
    'Read it twice, and draw',
    'Every node becomes a circle, every topic an arrow. Write the name and the type on each arrow. If you can draw it, you have understood it.',
  ],
  [
    'Types first',
    'A message type of your own goes into a package of its own, built with CMake. Build it, and look at it with `ros2 interface show`, before you write a program.',
  ],
  [
    'Follow the data',
    'Begin with the node that sends, then the one that decides, then the one that writes everything down. So you always have real messages to test with.',
  ],
  [
    'One node at a time',
    'Write it, add its line to `setup.py`, build, source, run. Look at its topic with `ros2 topic echo`. Only then begin with the next one.',
  ],
  [
    'Prove it',
    'Show the graph with `ros2 node info` and `ros2 topic info --verbose`. Measure the rate. Change a parameter. Send a bad value by hand.',
  ],
];

export function exercises(root) {
  const done = store.data.exercises || {};
  const papers = store.data.papers || {};
  const solved = Object.values(done).reduce((n, e) => n + e.n, 0);
  const row = (id) => {
    const [title, about, minutes, hard, needs] = EXERCISES[id];
    const mine = done[id];
    const open = needs.filter((l) => !store.isDone(l));
    return h(
      'li',
      {},
      h(
        'div',
        { class: 'x-what' },
        h('h3', {}, title),
        h('p', {}, about),
        h(
          'p',
          { class: 'fine' },
          open.length
            ? [
                'Levels that help: ',
                open
                  .slice(0, 4)
                  .map((l, i) => [i ? ', ' : '', h('a', { href: `#${l}` }, `${code(l)}\u00a0${titleOf(l)}`)]),
              ]
            : 'You have done all levels that help here.',
        ),
      ),
      h(
        'div',
        { class: 'x-how' },
        h('b', { class: `x-hard h${hard}` }, HARD[hard]),
        h('span', { class: 'fine' }, `about ${minutes} minutes`),
        mine
          ? h(
              'span',
              { class: 'fine' },
              icon('check', 15),
              ` solved ${mine.n === 1 ? 'once' : `${mine.n} times`}, best ${clock(mine.best)}`,
            )
          : null,
        papers[id]
          ? h(
              'span',
              { class: 'fine' },
              `as an exam: ${papers[id].got} of ${papers[id].of} in ${clock(papers[id].ms)}`,
            )
          : null,
      ),
      h(
        'div',
        { class: 'x-go' },
        h(
          'button',
          { type: 'button', class: 'btn', onclick: () => go(`#exercise-${anyQuestion(id)}`) },
          'Give me a question',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            title: `${examMinutes(id)} minutes, no help`,
            onclick: () => go(`#exercise-${anyQuestion(id)}-exam`),
          },
          'As in an exam',
        ),
      ),
    );
  };
  const input = h('input', {
    type: 'number',
    min: 1,
    max: QUESTIONS,
    placeholder: '17',
    'aria-label': 'Number of the question',
  });
  const strict = h('input', { type: 'checkbox' });
  const kind = h(
    'select',
    { 'aria-label': 'Kind of exercise' },
    EXERCISE_IDS.map((id) => h('option', { value: id }, EXERCISES[id][0])),
  );
  root.append(
    h(
      'div',
      { class: 'exs' },
      h(
        'header',
        { class: 'wrap pr-head' },
        h('h1', {}, 'Exercises'),
        h(
          'p',
          { class: 'lede' },
          'Write a whole system from an empty folder, in Python or in C++. You get a page of text, as in a lab exam or on the first day of a job. The page checks your work, and a tutor tells you what is missing. When it goes well, try one as in an exam: against the clock, and without help.',
        ),
        h(
          'p',
          { class: 'fine' },
          solved
            ? `You have solved ${solved} so far.`
            : `Each of the ${EXERCISE_IDS.length} kinds has ${QUESTIONS} different questions, with other robots, other names and other numbers. So you can practise until it is easy.`,
        ),
      ),
      h('section', { class: 'wrap' }, h('ol', { class: 'x-list' }, EXERCISE_IDS.map(row))),
      h(
        'section',
        { class: 'wrap x-way' },
        h('h2', {}, 'How to begin with a page of text'),
        h(
          'ol',
          {},
          METHOD.map(([t, p]) =>
            h('li', {}, h('b', {}, t), h('p', { html: p.replace(/`([^`]+)`/g, '<code>$1</code>') })),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap x-number' },
        h('h2', {}, 'The same question for everybody'),
        h(
          'p',
          { class: 'lede' },
          'Every question has a number. A teacher can give the same one to a whole class, or another one to each student. The address of the page is all you need to send.',
        ),
        h(
          'form',
          {
            class: 'row',
            onsubmit: (e) => {
              e.preventDefault();
              const n = Math.min(QUESTIONS, Math.max(1, Math.round(Number(input.value) || 17)));
              go(`#exercise-${kind.value}-${n}${strict.checked ? '-exam' : ''}`);
            },
          },
          kind,
          input,
          h('label', { class: 'x-strict' }, strict, 'as in an exam'),
          h('button', { type: 'submit', class: 'btn' }, 'Open this question'),
        ),
      ),
    ),
  );
}
