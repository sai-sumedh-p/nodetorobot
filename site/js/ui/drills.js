// Fault drills: today's fault, a random one, broken robots and broken workspaces, and your record for
// each kind.
import { h, icon, inline, md } from './dom.js';
import {
  FAULT_IDS,
  KINDS,
  KIND_IDS,
  WORKSPACES,
  WORKSPACE_IDS,
  anyFault,
  drill,
  todays,
} from '../content/drills.js';
import { store } from '../core/store.js';
import { go } from '../core/go.js';

const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
/** A link to one kind. The number is another one each time, so the details change. */
const link = (k, attrs, ...inner) =>
  h(
    'a',
    {
      ...attrs,
      href: `#drill-${k}-1`,
      onclick: (e) => {
        e.preventDefault();
        go(`#drill-${k}-${1 + (Math.floor(performance.now()) % 998)}`);
      },
    },
    ...inner,
  );
const record = (r) => [
  icon('clock', 16),
  `Best ${clock(r.best)}, fixed ${r.n} ${r.n === 1 ? 'time' : 'times'}`,
];
export async function drills(root, part) {
  const id = todays();
  const kind = id.split('-')[0];
  const d = await drill(id);
  const rec = store.data.drills;
  const total = Object.values(rec).reduce((n, r) => n + r.n, 0);
  const seen = Object.keys(rec).length;
  const areas = [...new Set(KIND_IDS.map((k) => KINDS[k].area))];
  root.append(
    h(
      'div',
      { class: 'drills' },
      h(
        'section',
        { class: 'drill-hero' },
        h(
          'div',
          { class: 'wrap' },
          h(
            'div',
            { class: 'drill-copy' },
            h('h1', {}, 'Something is broken: ROS 2 debugging practice'),
            h(
              'p',
              { class: 'lede' },
              'Each drill hands you a robot with a fault. Find it, fix it, and prove that it works. The clock runs, but a clean fix is worth more than a quick one.',
            ),
            h(
              'div',
              { class: 'row' },
              h('a', { class: 'btn big', href: `#drill-${id}` }, "Take today's fault"),
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn big ghost',
                  onclick: () => {
                    go(`#drill-${anyFault(kind)}`);
                  },
                },
                'Give me any other',
              ),
            ),
            total
              ? h(
                  'p',
                  { class: 'fine' },
                  `You have fixed ${total} ${total === 1 ? 'fault' : 'faults'} of ${seen} of ${FAULT_IDS.length} kinds.`,
                )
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
        { class: 'wrap kinds' },
        h('h2', {}, 'Broken robots'),
        h(
          'p',
          { class: 'lede' },
          'The details change every time. The way to find them does not. Your best times show up here.',
        ),
        h(
          'div',
          { class: 'kind-grid' },
          areas.map((a) =>
            h(
              'section',
              {},
              h('h3', {}, a),
              KIND_IDS.filter((k) => KINDS[k].area === a).map((k) =>
                link(
                  k,
                  { class: 'kind' },
                  h('b', {}, KINDS[k].title),
                  rec[k] && h('span', {}, record(rec[k])),
                ),
              ),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap ws-kinds kinds', id: 'workspaces' },
        h('h2', {}, 'Broken workspaces'),
        h(
          'p',
          { class: 'lede' },
          'Here the robot is fine. What you wrote does not get to it. This is what stops people on their own computer, so meet it first where nothing can go wrong.',
        ),
        [...new Set(WORKSPACE_IDS.map((k) => WORKSPACES[k].area))].map((a) =>
          h(
            'section',
            { class: 'ws-area' },
            h('h3', {}, a),
            h(
              'ul',
              {},
              WORKSPACE_IDS.filter((k) => WORKSPACES[k].area === a).map((k) =>
                h(
                  'li',
                  {},
                  link(
                    k,
                    {},
                    h('b', {}, WORKSPACES[k].title),
                    h('span', { html: inline(WORKSPACES[k].line) }),
                    rec[k] && h('small', {}, record(rec[k])),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  if (part) requestAnimationFrame(() => document.getElementById(part)?.scrollIntoView());
}
