import { h, icon, copy } from './dom.js';
import { pages } from '../content/command-pages.js';
import { help } from '../content/command-help.js';
import { background } from '../content/command-setup.js';
import { CONCEPTS } from '../content/concepts.js';
import { code, titleOf } from '../content/levels.js';
import { LiveLab } from './lab.js';

export function commands(root, rest) {
  const id = rest.split('/')[0];
  const page = pages.get(id);
  const back = h('a', { href: '#reference' }, icon('left', 16), 'Command reference');
  if (!page) {
    root.append(
      h(
        'div',
        { class: 'wrap lost' },
        h('h1', {}, 'Command not found'),
        h('p', {}, 'Check the command name or find it in the reference.'),
        back,
      ),
    );
    return;
  }
  const { name, level, concept, one, syntax, example } = page;
  const { output, read, options, mistakes, view } = help[id];
  const bg = background(id);
  const freshRun = ['ros2-pkg-create', 'ros2-lifecycle-set', 'ros2-bag-record'].includes(id);
  const lab = new LiveLab({
    lab: view ? ['robot'] : [],
    bg,
    autoRun: true,
    freshRun,
    intro: freshRun
      ? 'The example runs once when you open the page. Start again clears this demo’s files and runs it from the beginning.'
      : 'The example starts automatically. You can edit commands in the terminal.',
    tries: [{ t: 1, c: example, md: read }],
  });
  lab.steps.firstElementChild.append(
    h(
      'button',
      { type: 'button', class: 'mini', onclick: () => copy(example) },
      icon('copy', 15),
      'Copy example',
    ),
  );
  root.append(
    h(
      'article',
      { class: 'wrap con-art command-guide' },
      h(
        'header',
        { class: 'con-head' },
        h('p', { class: 'con-where' }, back),
        h('h1', {}, name),
        h('p', { class: 'con-one' }, one),
      ),
      lab.el,
      h(
        'section',
        { class: 'command-notes' },
        h(
          'div',
          {},
          h('h2', {}, 'From a simulator run'),
          h('pre', { tabindex: 0 }, h('code', {}, output)),
          bg.length > 0 &&
            h(
              'details',
              {},
              h('summary', {}, 'What started first?'),
              h('p', {}, 'Each line runs in its own terminal.'),
              bg.map((s) =>
                h(
                  'pre',
                  {},
                  h('code', {}, s.command || s),
                  s.temporary
                    ? '\nStop this launch after recording.'
                    : s.interrupt
                      ? '\nPress Ctrl+C after two seconds.'
                      : '',
                ),
              ),
            ),
        ),
        h(
          'div',
          {},
          h('h2', {}, 'Useful options'),
          h('code', { class: 'ref-cmd' }, syntax),
          h(
            'dl',
            {},
            options.map(([flag, desc]) => h('div', {}, h('dt', {}, h('code', {}, flag)), h('dd', {}, desc))),
          ),
        ),
        h(
          'div',
          {},
          h('h2', {}, 'Three common mistakes'),
          h(
            'ol',
            {},
            mistakes.map((x) => h('li', {}, x)),
          ),
        ),
      ),
      h(
        'nav',
        { class: 'row wrap-links', 'aria-label': 'Keep learning' },
        h('a', { class: 'btn', href: '#' + level }, 'Level ' + code(level) + ' · ' + titleOf(level)),
        h(
          'a',
          { class: 'btn ghost', href: '#concepts/' + concept },
          'Read about ' + CONCEPTS.get(concept).name,
        ),
      ),
    ),
  );
  lab.mount();
  return () => lab.stop();
}
