// What visitors have sent with "Report a problem". The database shows it to the owner of the site and
// to nobody else, so this page needs no rule of its own: for everybody else the list is empty.
import { fill, h, icon, copy } from './dom.js';
import { account, available } from '../core/account.js';
import { linkTo } from '../core/routes.js';

const day = (s) =>
  new Date(s).toLocaleString('en', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const placeOf = (page) => /\((\/[^)\s]*)\)/.exec(page || '')?.[1];
const wordsFor = (r) =>
  `Report ${r.id} from a visitor of NodeToRobot, ${day(r.at)}:\n\n${r.text}\n\n${r.facts || ''}`;

export function reports(root) {
  const list = h('div', { class: 'reports', 'aria-live': 'polite' });
  root.append(
    h(
      'div',
      { class: 'wrap prose' },
      h('h1', {}, 'Reports'),
      h(
        'p',
        { class: 'lede' },
        'What visitors have sent with “Report a problem”. Only the owner of the site can see it.',
      ),
      list,
    ),
  );
  let shown = null;
  const one = (r) => {
    const at = placeOf(r.page);
    const box = h(
      'article',
      { class: `sent${r.state === 'done' ? ' done' : ''}` },
      h('h2', {}, `Report ${r.id}`),
      h(
        'p',
        { class: 'fine' },
        day(r.at),
        at && ' · ',
        at && h('a', { href: at }, r.page.replace(/\s*\(.*?\)/, '')),
      ),
      h('p', { class: 'sent-text' }, r.text),
      r.answer && h('p', {}, 'Would like an answer: ', h('b', {}, r.answer)),
      r.facts && h('details', {}, h('summary', {}, 'What came with it'), h('pre', { tabindex: 0 }, r.facts)),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'btn', onclick: () => copy(wordsFor(r)) },
          icon('copy', 18),
          'Copy it for Claude',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn ghost',
            onclick: async (e) => {
              e.currentTarget.disabled = true;
              r.state = r.state === 'done' ? 'new' : 'done';
              await account.tick(r.id, r.state);
              draw();
            },
          },
          r.state === 'done' ? 'It is not done' : 'Done',
        ),
      ),
    );
    return box;
  };
  const draw = () => {
    if (!shown) return;
    const open = shown.filter((r) => r.state !== 'done');
    const done = shown.filter((r) => r.state === 'done');
    fill(
      list,
      h(
        'p',
        { class: 'keep-say' },
        shown.length
          ? open.length
            ? `${open.length} ${open.length === 1 ? 'report waits' : 'reports wait'} for you.`
            : 'Everything is done.'
          : 'There is nothing to show. Either nobody has sent a report yet, or this is not the account of the owner.',
      ),
      open.map(one),
      done.length > 0 && h('details', {}, h('summary', {}, `Done (${done.length})`), done.map(one)),
    );
  };
  let asked = null;
  const load = async () => {
    if (!available) {
      fill(list, h('p', {}, 'This copy of the site has no server for reports.'));
      return;
    }
    if (!account.user) {
      shown = null;
      asked = null;
      fill(
        list,
        h('p', {}, 'Please sign in first.'),
        h('div', { class: 'row' }, h('a', { class: 'btn', href: linkTo('#progress/keep') }, 'Sign in')),
      );
      return;
    }
    if (asked === account.user.id) return;
    asked = account.user.id;
    fill(list, h('p', { class: 'loading', role: 'status' }, 'Loading…'));
    try {
      shown = await account.reports();
      draw();
    } catch {
      asked = null;
      fill(list, h('p', { role: 'alert' }, 'The server does not answer. Please try it again later.'));
    }
  };
  const off = account.on(load);
  if (available) account.start().then(load);
  load();
  return off;
}
