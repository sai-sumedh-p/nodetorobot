// Everything to do besides the levels: today's fault, challenges with a
// measured score, all fault drills, and the sandbox.
import { h, md } from './dom.js';
import { FAULT_IDS, KIND_IDS, WORKSPACE_IDS, drill, todays } from '../content/drills.js';
import { AREAS, challenges } from '../content/challenges.js';
import { EXERCISE_IDS, QUESTIONS } from '../content/exerciselist.js';
import { store } from '../core/store.js';
import { show } from '../core/trial.js';
import { medal } from './medal.js';

const HARD = ['', 'To warm up', 'Hard', 'Very hard'];
export async function practice(root) {
  const id = todays();
  const [all, d] = await Promise.all([challenges(), drill(id)]);
  const { best, drills } = store.data;
  const list = [...all.values()];
  const won = list.filter((c) => best[c.id]?.medal).length;
  const kinds = Object.keys(drills).length;
  const areas = Object.keys(AREAS).filter((a) => list.some((c) => c.area === a));
  root.append(
    h(
      'div',
      { class: 'practice' },
      h(
        'header',
        { class: 'wrap pr-head' },
        h('h1', {}, 'Practice'),
        h(
          'p',
          { class: 'lede' },
          'The levels teach you. Here you find out what you can do: repair broken robots against the clock, or solve open tasks as well as you can.',
        ),
      ),
      h(
        'section',
        { class: 'pr-today' },
        h(
          'div',
          { class: 'wrap' },
          h(
            'div',
            { class: 'drill-copy' },
            h('h2', {}, "Today's broken robot"),
            h(
              'p',
              {},
              'Every day there is a new fault, the same for everybody. Find it, fix it, and prove that it works.',
            ),
            h(
              'div',
              { class: 'row' },
              h('a', { class: 'btn big', href: `#drill-${id}` }, 'Repair it'),
              h('a', { class: 'btn big ghost', href: '#drills' }, `All ${KIND_IDS.length} kinds of faults`),
            ),
            kinds
              ? h('p', { class: 'fine' }, `You have repaired ${kinds} of ${FAULT_IDS.length} kinds.`)
              : null,
          ),
          h(
            'article',
            { class: 'ticket big-ticket' },
            h(
              'p',
              { class: 'ticket-day' },
              new Date().toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }),
            ),
            h('div', { html: md(d.report) }),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap pr-exam' },
        h(
          'div',
          {},
          h('h2', {}, 'Write a whole system'),
          h(
            'p',
            { class: 'lede' },
            `Three nodes, a message type of your own, a limit that can be changed: from a page of text to programs that run, in Python or in C++. ${EXERCISE_IDS.length} kinds of exercises, ${QUESTIONS} questions of each, and a tutor who tells you what is missing.`,
          ),
        ),
        h(
          'div',
          { class: 'row' },
          h('a', { class: 'btn big', href: '#exercises' }, 'See the exercises'),
          h('a', { class: 'btn big ghost', href: '#write' }, 'Make a node'),
        ),
      ),
      h(
        'section',
        { class: 'wrap pr-exam' },
        h(
          'div',
          {},
          h('h2', {}, 'It does not even build?'),
          h('p', {
            class: 'lede',
            html: `${WORKSPACE_IDS.length === 12 ? 'Twelve' : WORKSPACE_IDS.length} kinds of broken workspaces: a package that is not found, a program that is out of date, a build that fails on one computer only. With <code>colcon</code>, <code>package.xml</code>, CMake and <code>rosdep</code>.`,
          }),
        ),
        h('a', { class: 'btn big', href: '#drills/workspaces' }, 'Repair one'),
      ),
      h(
        'section',
        { class: 'wrap pr-exam' },
        h(
          'div',
          {},
          h('h2', {}, 'A lab exam soon?'),
          h(
            'p',
            { class: 'lede' },
            'Nine programs that colleges ask for, to write from an empty file. 78 questions of the viva. And a plan for every day until the exam.',
          ),
        ),
        h('a', { class: 'btn big', href: '#exam' }, 'Practise for it'),
      ),
      h(
        'section',
        { class: 'wrap pr-ch', 'aria-labelledby': 'ch-t' },
        h(
          'div',
          { class: 'pr-ch-head' },
          h('h2', { id: 'ch-t' }, 'Challenges'),
          h(
            'p',
            { class: 'lede' },
            'An open task, a referee who measures, and three medals. In each one, a program is waiting that works, but not well. Make it better, or write your own.',
          ),
          h(
            'p',
            { class: 'fine' },
            won
              ? `You have a medal in ${won} of ${list.length}.`
              : `${list.length} challenges. Each has at least one solution that wins gold.`,
          ),
        ),
        areas.map((a, i) =>
          h(
            'details',
            { class: 'fold ch-fold', open: i === 0 },
            h(
              'summary',
              {},
              h('h3', {}, AREAS[a]),
              h('span', {}, String(list.filter((c) => c.area === a).length)),
            ),
            h(
              'ul',
              {},
              list
                .filter((c) => c.area === a)
                .map((c) => {
                  const b = best[c.id];
                  return h(
                    'li',
                    {},
                    h(
                      'a',
                      { class: 'ch-row', href: `#challenge-${c.id}` },
                      medal(b?.medal, 34),
                      h(
                        'span',
                        { class: 'ch-what' },
                        h('b', {}, c.title),
                        h('span', {}, c.goal),
                        h('small', {}, c.what),
                      ),
                      h(
                        'span',
                        { class: 'ch-hard' },
                        `${HARD[c.hard]} `,
                        h('small', {}, `about ${c.minutes} minutes`),
                      ),
                      h(
                        'span',
                        { class: 'ch-best' },
                        b ? h('b', {}, show(c, b.score)) : `Gold: ${show(c, c.gold)}`,
                        ' ',
                        b
                          ? h('small', {}, b.medal ? `your best` : 'no medal yet')
                          : h('small', {}, c.less ? 'or less' : 'or more'),
                      ),
                    ),
                  );
                }),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap pr-free' },
        h(
          'div',
          {},
          h('h2', {}, 'Simulator'),
          h(
            'p',
            {},
            'A whole ROS 2 computer without a task. Start any robot, write packages, break things. Your files stay in this browser, and you can take your packages home as a project.',
          ),
          h('a', { class: 'btn big', href: '#sandbox' }, 'Open the simulator'),
        ),
        h(
          'div',
          {},
          h('h2', {}, 'Physics lab'),
          h(
            'p',
            {},
            'Robots in a real physics engine that you can pull with the mouse, and a place to load models of your own.',
          ),
          h('a', { class: 'btn big ghost', href: '#tools/physics' }, 'Open the physics lab'),
        ),
        h(
          'div',
          {},
          h('h2', {}, 'Block editor'),
          h(
            'p',
            {},
            'Connect a lidar, a decision and wheels with lines, and watch the robot do it. Your blocks are a real ROS 2 program.',
          ),
          h('a', { class: 'btn big ghost', href: '#tools/blocks' }, 'Open the block editor'),
        ),
      ),
    ),
  );
}
