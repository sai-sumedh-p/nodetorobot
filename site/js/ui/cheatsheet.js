// The cheat sheet: to read here, to download as a PDF, and to print. The PDF is made by docs/sheet/make.mjs
// from the same list.
import { copy, h, icon, inline } from './dom.js';
import { PAGES, PROGRAM } from '../content/cheatsheet.js';

const PDF = '/files/ros2-cheat-sheet.pdf';
const copier = (text, what) =>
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

export function cheatsheet(root) {
  root.append(
    h(
      'div',
      { class: 'wrap cs' },
      h(
        'header',
        { class: 'cs-top' },
        h('h1', {}, 'ROS 2 cheat sheet'),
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
            { class: 'btn big', href: PDF, download: 'ROS 2 cheat sheet.pdf' },
            icon('save', 19),
            'Download the PDF',
          ),
          h('a', { class: 'btn big ghost', href: '#sandbox' }, 'Try them in the simulator'),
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
