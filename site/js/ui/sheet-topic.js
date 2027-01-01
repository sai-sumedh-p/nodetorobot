import { h, icon } from './dom.js';
import { copier, download } from './cheatsheet.js';
import { question } from './read-question.js';
import { getSheets } from '../content/lab-sheets.js';
import { matrix } from '../core/class-qr.js';
import { pathOf } from '../core/routes.js';
import { code, titleOf } from '../content/levels.js';
import { CONFIG } from '../../config.js';

function diagram(s) {
  const symbols = {
    linux: ['file', 'copy', 'file'],
    workspace: ['folder', 'wrench', 'folder'],
    daily: ['term', 'graph', 'robot'],
    services: ['term', 'code', 'log'],
    tf: ['frames', 'robot', 'frames'],
    errors: ['flag', 'wrench', 'play'],
    launch: ['robot', 'graph', 'robot'],
    all: ['code', 'wrench', 'play'],
  };
  return h(
    'figure',
    {
      class: 'cs-diagram ' + s.id,
      'aria-label': s.id === 'tf' ? 'Two wheels attached to one base' : s.flow.join(' to '),
    },
    s.flow.map((word, i) =>
      h(
        'div',
        {},
        h('span', {}, icon((symbols[s.id] || ['term', 'graph', 'log'])[i], 26)),
        h('code', {}, word),
      ),
    ),
  );
}
function qr(level) {
  const url = new URL(pathOf(level), CONFIG.home).href;
  const dots = matrix(url)
    .map((row, y) => row.map((v, x) => (v ? 'M' + x + ' ' + y + 'h1v1h-1Z' : '')).join(''))
    .join('');
  return h(
    'a',
    { class: 'cs-qr', href: '#' + level },
    h(
      'svg',
      {
        width: 98,
        height: 98,
        viewBox: '-4 -4 49 49',
        'aria-hidden': 'true',
        'shape-rendering': 'crispEdges',
      },
      h('path', { d: dots, fill: 'black' }),
    ),
    h('span', {}, 'Level ' + code(level), h('b', {}, titleOf(level))),
  );
}
function commands([title, rows, note]) {
  return h(
    'section',
    { class: 'cs-part' },
    h('h2', {}, title),
    h(
      'ul',
      {},
      rows.map(([c, what]) => h('li', {}, h('div', {}, h('code', {}, c), h('span', {}, what)), copier(c, c))),
    ),
    note && h('p', { class: 'cs-note' }, note),
  );
}
export async function topic(root, id, setTitle) {
  const data = await getSheets(),
    s = data.find((it) => it.id === id);
  const next = data[data.indexOf(s) + 1];
  const { ask, answer, other } = s.question,
    odd = Number(s.number) % 2;
  setTitle?.(s.title + ' · Cheat sheets');
  root.append(
    h(
      'article',
      { class: 'wrap cs-topic' },
      h('a', { class: 'cs-back', href: '#cheatsheet' }, icon('left', 17), 'Cheat sheets'),
      h(
        'header',
        {},
        h('p', { class: 'cs-label' }, 'ROS 2 Lyrical · ' + s.number + ' / 11'),
        h('h1', {}, s.title),
        h('p', { class: 'lede' }, s.purpose),
        h(
          'div',
          { class: 'row' },
          download(id, id === 'all' ? 'Download both sides' : 'Download this sheet', 'btn run'),
          h('a', { class: 'btn ghost', href: '#sandbox' }, icon('term', 18), 'Open the simulator'),
          download('lab-sheets', 'All sheets', 'mini', 'Download all sheets as one PDF'),
        ),
      ),
      h('p', { class: 'cs-version' }, s.note),
      h(
        'div',
        { class: 'cs-layout' },
        h(
          'div',
          { class: 'cs-work' },
          s.groups.map(commands),
          s.table &&
            h(
              'table',
              { class: 'cs-compat' },
              h('caption', {}, s.table.title),
              h(
                'tbody',
                {},
                s.table.rows.map((r, i) =>
                  h(
                    'tr',
                    {},
                    r.map((cell, j) =>
                      i && j ? h('td', {}, cell) : h('th', { scope: i ? 'row' : 'col' }, cell),
                    ),
                  ),
                ),
              ),
            ),

          s.files.map(([file, body]) =>
            h(
              'section',
              { class: 'cs-source' },
              h('h2', {}, file, copier(body, file)),
              h('pre', { tabindex: 0 }, h('code', {}, body)),
            ),
          ),
          s.faults &&
            h(
              'section',
              { class: 'cs-faults' },
              h('h2', {}, 'Ten messages and what to try'),
              h(
                'dl',
                {},
                s.faults.map(([msg, fix]) => h('div', {}, h('dt', {}, h('code', {}, msg)), h('dd', {}, fix))),
              ),
            ),
        ),
        h(
          'aside',
          { class: 'cs-side' },
          diagram(s),
          h('h2', {}, 'Three mistakes to avoid'),
          h(
            'ul',
            {},
            s.mistakes.map((m) => h('li', {}, m)),
          ),
          qr(s.level),
        ),
      ),
      question({
        q: ask,
        ok: odd,
        a: odd ? [other, answer] : [answer, other],
        why: 'Correct. You can try it in the simulator.',
      }),
      h(
        'nav',
        { class: 'row', 'aria-label': 'More sheets' },
        h('a', { href: '#cheatsheet' }, 'All cheat sheets'),
        next && h('a', { href: '#cheatsheet/' + next.id }, 'Next · ' + next.title),
      ),
    ),
  );
}
