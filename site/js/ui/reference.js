// Commands, the error decoder and the glossary, with one search box.
import { clearSearch, copy, h, icon, paint } from './dom.js';
import { pages } from '../content/command-pages.js';
import { COMMANDS, GLOSSARY } from '../content/commands.js';
import { ERRORS, decodeAll } from '../content/errors.js';
import { GROUPS, MAN } from '../content/man.js';
import { code, titleOf } from '../content/levels.js';

const guides = new Map([...pages].map(([id, p]) => [p.example, id]));
const go = (id) =>
  h(
    'a',
    { class: 'lv', href: `#${id}` },
    id.startsWith('concepts/') ? 'Read about it' : `${code(id)} ${titleOf(id)}`,
  );
const TRACK = {
  'Find your way': 'l1',
  'Files and folders': 'l2',
  'Read and search': 'l3',
  'Permissions and software': 'l4',
  Programs: 'l5',
  'The shell': 'l6',
  'Computer and network': 'l8',
};
export function reference(root, wanted) {
  const out = h('div', { class: 'decoded', 'aria-live': 'polite' });
  const paste = h('textarea', {
    id: 'err-in',
    rows: 3,
    placeholder: 'Paste the last lines from your terminal',
    oninput: () => {
      const t = paste.value.trim();
      if (!t) {
        out.replaceChildren();
        return;
      }
      const l = decodeAll(t).slice(0, 3);
      out.replaceChildren(
        ...(l.length
          ? l.map(card)
          : [
              h(
                'p',
                {},
                'That one is not in the list yet. Look for the first line that says error, and search for its words without the names and numbers of your own computer.',
              ),
            ]),
      );
    },
  });
  const card = (e) =>
    h(
      'article',
      { class: 'err' },
      h('code', { class: 'said' }, e.say),
      h('p', {}, e.why),
      h('p', { class: 'fix' }, h('code', {}, e.fix)),
      e.note && h('p', { class: 'fine' }, e.note),
      e.page &&
        h('p', { class: 'fine' }, h('a', { href: `/errors/${e.page}` }, 'All steps, with an example')),
    );
  const find = h('input', {
    id: 'ref-find',
    type: 'search',
    placeholder: 'Search everything below',
    'aria-label': 'Search the reference',
    autocomplete: 'off',
    oninput: () => filter(),
  });
  const none = h('p', { class: 'none', hidden: true }, 'Nothing matches. Try a shorter word.');
  none.append(' ', clearSearch(find));
  const cmds = COMMANDS.map(([t, lv, list]) =>
    h(
      'section',
      { class: 'ref-group' },
      h('header', {}, h('h3', {}, t), go(lv)),
      h(
        'div',
        { class: 'ref-list' },
        list.map(([c, w, ex]) =>
          h(
            'div',
            { class: 'ref-row', 'data-q': `${c} ${w} ${ex} ${t}`.toLowerCase() },
            h(
              'div',
              {},
              h('code', { class: 'ref-cmd' }, c),
              h('p', {}, w),
              guides.has(ex) &&
                h(
                  'a',
                  {
                    class: 'lv',
                    href: '#commands/' + guides.get(ex),
                    'aria-label': 'Try ' + pages.get(guides.get(ex)).name + ' with an example',
                  },
                  'Try an example ',
                  icon('right', 14),
                ),
            ),
            h(
              'div',
              { class: 'ref-ex' },
              h('code', { html: paint('sh', ex) }),
              h(
                'button',
                { class: 'mini', type: 'button', 'aria-label': `Copy: ${ex}`, onclick: () => copy(ex) },
                icon('copy', 16),
              ),
            ),
          ),
        ),
      ),
    ),
  );
  const linux = GROUPS.map(([t, names]) =>
    h(
      'section',
      { class: 'ref-group' },
      h('header', {}, h('h3', {}, t), go(TRACK[t])),
      h(
        'div',
        { class: 'ref-list' },
        names.map((n) => {
          const [what, how, opts, ex] = MAN[n];
          const [e, why] = ex[0] || [n, ''];
          return h(
            'div',
            {
              class: 'ref-row',
              'data-q':
                `${n} ${what} ${how} ${opts.flat().join(' ')} ${ex.flat().join(' ')} linux`.toLowerCase(),
            },
            h(
              'div',
              {},
              h('code', { class: 'ref-cmd' }, n),
              h('p', {}, what),
              opts.length
                ? h(
                    'details',
                    {},
                    h('summary', {}, 'Options'),
                    h(
                      'dl',
                      {},
                      opts.map(([o, m]) => h('div', {}, h('dt', {}, h('code', {}, o)), h('dd', {}, m))),
                    ),
                  )
                : null,
            ),
            h(
              'div',
              { class: 'ref-ex' },
              h('code', { html: paint('sh', e) }),
              h(
                'button',
                { class: 'mini', type: 'button', 'aria-label': `Copy: ${e}`, onclick: () => copy(e) },
                icon('copy', 16),
              ),
              why ? h('small', {}, why) : null,
            ),
          );
        }),
      ),
    ),
  );
  const errs = h(
    'div',
    { class: 'err-grid' },
    ERRORS.map((e) => {
      const c = card(e);
      c.dataset.q = `${e.say} ${e.why} ${e.fix}`.toLowerCase();
      return c;
    }),
  );
  const words = h(
    'dl',
    { class: 'words' },
    GLOSSARY.map(([t, d, lv]) =>
      h(
        'div',
        { 'data-q': `${t} ${d}`.toLowerCase() },
        h('dt', {}, t),
        h('dd', {}, d, ' ', h('a', { href: `#${lv}` }, code(lv))),
      ),
    ),
  );
  const secs = [
    ['ref-commands', 'ROS 2 commands', cmds],
    ['ref-linux', 'Linux commands', linux],
    ['ref-errors', 'Error messages', [errs]],
    ['ref-words', 'Terms', [words]],
  ].map(([id, t, kids]) => h('section', { id, class: 'ref-sec' }, h('h2', {}, t), kids));
  const filter = () => {
    const q = find.value.trim().toLowerCase();
    let n = 0;
    for (const x of root.querySelectorAll('[data-q]')) {
      x.hidden = !!q && !q.split(/\s+/).every((w) => x.dataset.q.includes(w));
      if (!x.hidden) n++;
    }
    for (const g of root.querySelectorAll('.ref-group'))
      g.hidden = ![...g.querySelectorAll('[data-q]')].some((x) => !x.hidden);
    for (const s of secs) s.hidden = ![...s.querySelectorAll('[data-q]')].some((x) => !x.hidden);
    none.hidden = n > 0;
  };
  root.append(
    h(
      'div',
      { class: 'wrap ref' },
      h(
        'header',
        { class: 'ref-top' },
        h(
          'div',
          {},
          h('h1', {}, 'Reference'),
          h(
            'p',
            { class: 'lede' },
            'Every command from the levels, the messages that stop people, and what the words mean.',
          ),
          h('p', {}, h('a', { class: 'btn', href: '#cheatsheet' }, 'Cheat sheet to print')),
          h('div', { class: 'find' }, icon('search'), find),
          h(
            'nav',
            { class: 'jump', 'aria-label': 'On this page' },
            h('a', { href: '#cheatsheet', class: 'chip' }, 'Cheat sheets'),
            secs.map((s) =>
              h(
                'button',
                { type: 'button', class: 'chip', onclick: () => s.scrollIntoView({ behavior: 'smooth' }) },
                s.querySelector('h2').textContent,
              ),
            ),
          ),
        ),
        h('div', { class: 'decoder' }, h('label', { for: 'err-in' }, 'Stuck on a message?'), paste, out),
      ),
      none,
      secs,
    ),
  );
  if (wanted) {
    find.value = wanted;
    filter();
  }
}
