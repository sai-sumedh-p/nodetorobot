import { CONFIG } from '../../config.js';
// The part of the progress page that says where the progress is kept: here, in
// a file, and in an account if this copy of the site has them.
import { h, icon, toast } from './dom.js';
import { account, available, words } from '../core/account.js';
import { signIn } from './signin.js';
import { store } from '../core/store.js';
import { fromFile, toFile } from '../core/merge.js';

const day = () => new Date().toISOString().slice(0, 10);

export function accountBox() {
  const box = h('div', { class: 'keep-acc' });
  let note = '';
  const act = async (f) => {
    note = '';
    try {
      await f();
    } catch (e) {
      note = words(e);
    }
    draw();
  };
  const dialog = (title, text, ...buttons) => {
    const d = h(
      'dialog',
      { class: 'sheet' },
      h('h2', {}, title),
      h('p', {}, text),
      h(
        'div',
        { class: 'row' },
        buttons.map(([t, f, ghost]) =>
          h(
            'button',
            {
              class: `btn${ghost ? ' ghost' : ''}`,
              type: 'button',
              onclick: () => {
                d.close();
                f?.();
              },
            },
            t,
          ),
        ),
      ),
    );
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  };
  function draw() {
    if (!available) {
      box.replaceChildren(
        h('h3', {}, 'No account needed'),
        h(
          'p',
          {},
          'This copy of the site has no accounts. Your progress stays in this browser until you delete it. To take it to another computer, save it to a file.',
        ),
      );
      return;
    }
    if (account.arriving) {
      box.replaceChildren(
        h('h3', {}, 'One moment'),
        h('p', { role: 'status' }, 'We are signing you in with Google…'),
      );
      return;
    }
    const u = account.user;
    const err = note || account.error;
    if (u) {
      box.replaceChildren(
        ...[
          h('h3', {}, `Signed in as ${u.name}`),
          h(
            'p',
            { role: 'status' },
            account.working
              ? 'Saving…'
              : account.synced
                ? `Your progress is safe in your account. Last saved at ${new Date(account.synced).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' })}.`
                : 'Connecting…',
          ),
          err && h('p', { class: 'keep-err', role: 'alert' }, err),
          h(
            'p',
            { class: 'fine' },
            CONFIG.classes
              ? 'Class hand-ins share Solve programs. Check Today for unsent work before clearing this browser.'
              : 'Levels, medals and records are kept in your account. The files you write stay in this browser.',
          ),
          h(
            'div',
            { class: 'row' },
            h(
              'button',
              { type: 'button', class: 'btn', onclick: () => act(() => account.sync()) },
              'Save now',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'btn ghost',
                onclick: () =>
                  dialog(
                    'Sign out',
                    'Is this your own computer? Then you can leave your progress here. On a shared computer, delete it from this browser. It stays in your account, but local files and unsent class results will be gone.',
                    ['Sign out', () => act(() => account.signOut())],
                    ['Sign out and delete it here', () => act(() => account.signOut({ forget: true })), true],
                    ['Stay signed in', null, true],
                  ),
              },
              'Sign out',
            ),
          ),
          h(
            'p',
            { class: 'fine' },
            h(
              'button',
              {
                type: 'button',
                class: 'link',
                onclick: () =>
                  dialog(
                    'Delete your account?',
                    'This permanently deletes your account and its saved progress. Your class drafts and unsent results will be removed from this browser. Your personal progress here stays.',
                    [
                      'Delete my account',
                      () =>
                        act(async () => {
                          await account.remove();
                          toast('Your account is deleted');
                        }),
                    ],
                    ['Keep it', null, true],
                  ),
              },
              'Delete my account',
            ),
          ),
        ].filter(Boolean),
      );
      return;
    }
    box.replaceChildren(
      ...[
        h('h3', {}, 'Keep your progress everywhere'),
        h(
          'p',
          {},
          'With an account, your levels, medals and records are the same on every computer. You do not need one to learn: everything works without it.',
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            { type: 'button', class: 'btn run', onclick: () => signIn('join') },
            'Create an account',
          ),
          h('button', { type: 'button', class: 'btn ghost', onclick: () => signIn('in') }, 'Sign in'),
        ),
        err && h('p', { class: 'keep-err', role: 'alert' }, err),
        h(
          'p',
          { class: 'fine' },
          'It works without an email address. What is saved, where, and how to delete it: ',
          h('a', { href: '#privacy' }, 'privacy'),
          '.',
        ),
      ].filter(Boolean),
    );
  }
  const off = account.on(draw);
  draw();
  return { el: box, stop: off };
}

export function fileBox() {
  const say = h('p', { role: 'status', class: 'keep-say' });
  const also = h('input', { type: 'checkbox', id: 'keep-files' });
  const input = h('input', {
    type: 'file',
    accept: '.json,application/json',
    class: 'sr',
    id: 'keep-load',
    onchange: async () => {
      const f = input.files[0];
      input.value = '';
      if (!f) return;
      try {
        say.classList.remove('keep-err');
        say.textContent = 'Reading your progress…';
        const x = fromFile(await f.text());
        const old = store.fitted().size;
        store.take(x.progress);
        const n = store.takeFiles(x.files, also.checked);
        const now = store.fitted().size;
        say.textContent = `Loaded. You now have ${now} ${now === 1 ? 'level' : 'levels'}${now > old ? `, ${now - old} of them new here` : ''}${n ? `, and files of ${n} ${n === 1 ? 'level' : 'levels'} or the simulator` : ''}.`;
        say.classList.remove('keep-err');
      } catch (e) {
        say.textContent =
          e.message +
          (e.message.includes('newer version')
            ? ' Open the file on the newer site.'
            : ' Choose the JSON from “Save to a file” on Your progress.');
        say.classList.add('keep-err');
      }
    },
  });
  return h(
    'div',
    { class: 'keep-file' },
    h('h3', {}, 'Your progress as a file'),
    h(
      'p',
      {},
      'Everything you have done here, with the files of the simulator and of open levels. Loading a file adds to what is here. It never takes anything away.',
    ),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          type: 'button',
          class: 'btn',
          onclick: async () => {
            say.classList.remove('keep-err');
            say.textContent = 'Preparing your progress file…';
            try {
              const { save } = await import('../data/zip.js');
              save(
                `nodetorobot-progress-${day()}.json`,
                toFile(store.data, store.data.files),
                'application/json',
              );
              say.textContent = 'Check your browser’s downloads for the progress file.';
            } catch {
              say.classList.add('keep-err');
              say.textContent =
                'The browser could not prepare your file. Check your connection or local server, then choose Save to a file again.';
            }
          },
        },
        icon('save', 18),
        'Save to a file',
      ),
      h('label', { class: 'btn ghost', for: 'keep-load' }, 'Load a file'),
      input,
    ),
    h(
      'label',
      { class: 'keep-also' },
      also,
      'If the same level has files here and in the file, take those from the file',
    ),
    say,
  );
}
