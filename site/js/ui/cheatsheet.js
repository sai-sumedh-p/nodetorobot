// Preserve the published page and download below the topic index.
import { copy, h, icon, inline } from './dom.js';
import { sheets, pdfName } from '../content/sheets.js';
import { PAGES, PROGRAM } from '../content/cheatsheet.js';

const PDF = '/files/ros2-cheat-sheet.pdf';
export const copier = (text, what) =>
  h(
    'button',
    {
      class: 'icon-btn',
      type: 'button',
      'aria-label': `Copy: ${what}`,
      title: 'Copy',
      onclick: () => copy(text),
    },
    icon('copy', 16),
  );
const part = ([title, list, note]) =>
  h(
    'section',
    { class: 'cs-part' },
    h('h3', {}, title),
    h(
      'ul',
      {},
      list.map(([c, what]) => h('li', {}, h('div', {}, h('code', {}, c), h('span', {}, what)), copier(c, c))),
    ),
    note && h('p', { class: 'cs-note' }, note),
  );

function original(root) {
  root.append(
    h(
      'div',
      { class: 'wrap cs' },
      h(
        'header',
        { class: 'cs-top' },
        h('h2', {}, 'ROS 2 cheat sheet'),
        h(
          'p',
          { class: 'lede' },
          'You do not have to know the commands by heart. Keep this page open while you work, or print it: one sheet of paper, two sides.',
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'a',
            { class: 'btn ghost', href: PDF, download: 'ROS 2 cheat sheet.pdf' },
            icon('save', 19),
            'Download the PDF',
          ),
          h('a', { class: 'mini', href: '#sandbox' }, 'Try them in the simulator'),
        ),
        h('p', {
          class: 'fine',
          html: inline(
            'For ROS 2 Lyrical. **Humble and Jazzy:** write `turtlesim/` instead of `turtlesim_msgs/`, and the name of your version in the first `source` line. **Humble:** leave out `--topics`.',
          ),
        }),
      ),
      PAGES.map((p) =>
        h(
          'section',
          { class: 'cs-page' },
          h(
            'h2',
            {},
            p.title.replace(/^ROS 2 commands: (.)/, (_, a) => a.toUpperCase()),
          ),
          h(
            'div',
            { class: 'cs-cols' },
            p.parts.map(part),
            p.program &&
              h(
                'section',
                { class: 'cs-part' },
                h('h3', {}, p.program[0]),
                h('p', {}, p.program[1]),
                h(
                  'div',
                  { class: 'cs-code' },
                  h('pre', { tabindex: 0 }, PROGRAM),
                  copier(PROGRAM, 'the whole program'),
                ),
              ),
            p.faults &&
              h(
                'section',
                { class: 'cs-part' },
                h('h3', {}, 'It does not work?'),
                h(
                  'dl',
                  {},
                  p.faults.map(([t, d]) => h('div', {}, h('dt', {}, t), h('dd', { html: inline(d) }))),
                ),
              ),
          ),
        ),
      ),
      h(
        'p',
        { class: 'cs-more' },
        'Looking for something else? ',
        h('a', { href: '#reference' }, 'The reference has every command, error and word'),
        '.',
      ),
    ),
  );
}
export function download(id, label, style = 'btn', title) {
  const name = pdfName(id);
  return h(
    'a',
    { class: style, href: '/files/' + name, download: name, 'aria-label': title },
    icon('save', 17),
    label,
  );
}

export async function cheatsheet(root, id, setTitle) {
  root.append(h('link', { rel: 'stylesheet', href: '/css/sheets.css' }));
  if (sheets.some((s) => s.id === id)) {
    const { topic } = await import('./sheet-topic.js');
    return topic(root, id, setTitle);
  }
  const legacy = h('details', { class: 'fold cs-legacy' }, h('summary', {}, 'Original cheat sheet and PDF'));
  original(legacy);
  root.append(
    h(
      'div',
      { class: 'wrap cs-index' },
      h(
        'header',
        {},
        h(
          'div',
          {},
          h('p', { class: 'cs-label' }, 'ROS 2 Lyrical'),
          h('h1', {}, 'Cheat sheets'),
          h('p', { class: 'lede' }, 'Open a topic to copy an example. Each lab fits on one side of A4.'),
        ),
        h(
          'div',
          { class: 'cs-bundle' },
          download('lab-sheets', 'Download all sheets', 'btn run'),
          h('small', {}, 'One PDF · 12 pages'),
        ),
      ),
      id && h('p', { role: 'status' }, 'That sheet could not be found. Choose a topic below.'),
      h(
        'ol',
        { class: 'cs-list' },
        sheets.map((s) =>
          h(
            'li',
            {},
            h(
              'a',
              { class: 'cs-open', href: '#cheatsheet/' + s.id },
              h('span', { 'aria-hidden': 'true' }, s.number),
              h('b', {}, s.title, s.id === 'all' && h('small', {}, ' · Two sides')),
              icon('right', 19),
            ),
            download(s.id, 'PDF', 'mini', 'Download ' + s.title + ' PDF'),
          ),
        ),
      ),
      h(
        'nav',
        { class: 'row', 'aria-label': 'More ways to practise' },
        h('a', { class: 'btn ghost', href: '#sandbox' }, icon('term', 19), 'Open the simulator'),
        h('a', { href: '#reference' }, 'Search Reference'),
        h('a', { href: '#exam/sheet' }, 'Lab exam sheet'),
      ),
      legacy,
    ),
  );
}
