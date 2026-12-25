// The dialog for signing in, for a new account, and for a forgotten password.
import { $, copy, fill, h, icon, toast } from './dom.js';
import { account, ways, words } from '../core/account.js';
import { save } from '../data/zip.js';
import { store } from '../core/store.js';

const NAME = '[A-Za-z][A-Za-z0-9_\\-]{2,19}';
const PROVIDERS = {
  google: [
    'Google',
    'M17.6 8.3H10v3.3h4.3c-.4 2-2 3.1-4.3 3.1a4.7 4.7 0 010-9.4c1.2 0 2.2.4 3 1.1l2.5-2.4A8.2 8.2 0 0010 1.8a8.2 8.2 0 100 16.4c4.7 0 8-3.3 8-8 0-.6-.1-1.3-.4-1.9z',
  ],
  github: [
    'GitHub',
    'M10 1.6a8.4 8.4 0 00-2.7 16.4c.4.1.6-.2.6-.4v-1.5c-2.3.5-2.8-1-2.8-1-.4-1-.9-1.2-.9-1.2-.8-.5 0-.5 0-.5.8.1 1.3.9 1.3.9.7 1.3 2 .9 2.4.7.1-.5.3-.9.5-1.1-1.9-.2-3.8-.9-3.8-4.2 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.2 0 0 .7-.2 2.3.9a8 8 0 014.2 0c1.6-1.1 2.3-.9 2.3-.9.5 1.1.2 2 .1 2.2.5.6.9 1.4.9 2.3 0 3.3-2 4-3.9 4.2.3.3.6.8.6 1.6v2.3c0 .2.2.5.6.4A8.4 8.4 0 0010 1.6z',
  ],
};

/** Buttons such as "Continue with GitHub", for the ones that are switched on. */
export const providerButtons = (fail) =>
  ways.providers.map((p) =>
    h(
      'button',
      { type: 'button', class: 'btn with-logo', onclick: () => account.signIn(p).catch(fail) },
      h(
        'svg',
        { viewBox: '0 0 20 20', width: 20, height: 20, 'aria-hidden': 'true', fill: 'currentColor' },
        h('path', { d: PROVIDERS[p][1] }),
      ),
      `Continue with ${PROVIDERS[p][0]}`,
    ),
  );

/**
 * Opens the dialog. view: 'in' (sign in), 'join' (new account) or 'rescue'
 * (forgotten password).
 */
export function signIn(view = 'in') {
  if ($('dialog.signin')) return;
  const dialog = h('dialog', { class: 'sheet signin', 'aria-labelledby': 'si-title' });
  const close = h(
    'button',
    { type: 'button', class: 'icon-btn si-close', 'aria-label': 'Close', onclick: () => dialog.close() },
    icon('x', 20),
  );
  let keep = false; // while the rescue key is shown, only the button closes the dialog
  const error = h('p', { class: 'si-error', role: 'alert', hidden: true });
  const fail = (e) => {
    error.textContent = words(e);
    error.hidden = false;
  };

  const field = (label, props, hint) => {
    const id = `si-${props.name}`;
    return h(
      'div',
      { class: 'si-field' },
      h('label', { for: id }, label),
      h('input', { id, required: true, autocapitalize: 'none', spellcheck: 'false', ...props }),
      hint && h('small', {}, hint),
    );
  };
  const nameField = (hint) =>
    field(
      'User name',
      {
        name: 'username',
        autocomplete: 'username',
        maxlength: 20,
        pattern: NAME,
        title: '3 to 20 letters, digits, - or _, beginning with a letter',
      },
      hint,
    );
  function passwordField(label, isNew) {
    const box = field(
      label,
      {
        name: 'password',
        type: 'password',
        autocomplete: isNew ? 'new-password' : 'current-password',
        minlength: isNew ? 8 : 1,
        maxlength: 72,
      },
      isNew && 'At least 8 characters',
    );
    const input = box.querySelector('input');
    const eye = h(
      'button',
      {
        type: 'button',
        class: 'si-eye',
        'aria-label': 'Show the password',
        'aria-pressed': 'false',
        onclick: () => {
          const shown = input.type === 'text';
          input.type = shown ? 'password' : 'text';
          eye.setAttribute('aria-pressed', String(!shown));
        },
      },
      icon('eye', 18),
    );
    input.after(eye);
    return box;
  }

  /** A form with one button, which cannot be pressed twice. */
  function form(fields, label, send) {
    const button = h('button', { type: 'submit', class: 'btn big run' }, label);
    return h(
      'form',
      {
        class: 'si-form',
        onsubmit: async (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const get = (k) => String(f.get(k) ?? '');
          error.hidden = true;
          button.disabled = true;
          button.textContent = 'One moment…';
          try {
            await send(get);
          } catch (x) {
            fail(x);
          } finally {
            button.disabled = false;
            button.textContent = label;
          }
        },
      },
      fields,
      error,
      button,
    );
  }

  const link = (label, to) => h('button', { type: 'button', class: 'link', onclick: () => draw(to) }, label);
  const done = (text) => {
    dialog.close();
    toast(text, 'good');
  };

  const VIEWS = {
    in: () => [
      h('h2', { id: 'si-title' }, 'Sign in'),
      h('p', {}, 'Your levels, medals and records on every computer.'),
      providers(),
      ways.names &&
        form([nameField(), passwordField('Password')], 'Sign in', async (get) => {
          await account.enter(get('username'), get('password'));
          done(`Welcome back, ${account.user?.name || get('username')}`);
        }),
      ways.names && h('p', { class: 'si-foot' }, 'New here? ', link('Create an account', 'join')),
      ways.names && h('p', { class: 'si-foot' }, link('I forgot my password', 'rescue')),
    ],
    join: () => [
      h('h2', { id: 'si-title' }, 'Create an account'),
      h(
        'p',
        {},
        'Free, and without an email address. Everything on this site also works without an account.',
      ),
      providers(),
      form(
        [nameField('3 to 20 letters, digits, - or _'), passwordField('Password', true)],
        'Create my account',
        async (get) => {
          const name = get('username').trim();
          showKey(name, await account.join(name, get('password')), true);
        },
      ),
      h('p', { class: 'si-foot' }, 'You have one already? ', link('Sign in', 'in')),
      h(
        'p',
        { class: 'fine' },
        'What we keep, and how to delete it: ',
        h('a', { href: '#privacy', onclick: () => dialog.close() }, 'Privacy'),
      ),
    ],
    rescue: () => [
      h('h2', { id: 'si-title' }, 'Set a new password'),
      h('p', {}, 'You got a rescue key when you made your account. It looks like K7QM-2XPA-94TR-WHB6.'),
      form(
        [
          nameField(),
          field('Rescue key', { name: 'key', autocomplete: 'off', maxlength: 30 }),
          passwordField('New password', true),
        ],
        'Set the new password',
        async (get) => {
          const name = get('username').trim();
          showKey(name, await account.rescue(name, get('key'), get('password')), false);
        },
      ),
      h('p', { class: 'si-foot' }, link('Back', 'in')),
    ],
  };
  const providers = () => {
    const list = providerButtons(fail);
    return (
      list.length > 0 &&
      h('div', { class: 'si-providers' }, list, ways.names && h('span', { class: 'si-or' }, 'or'))
    );
  };

  function draw(to) {
    error.hidden = true;
    fill(dialog, close, VIEWS[to]());
    dialog.querySelector('input, .with-logo')?.focus();
  }

  /** The only moment in which somebody can see the rescue key. */
  function showKey(name, key, isNew) {
    const text = `NodeToRobot\nUser name: ${name}\nRescue key: ${key}\n\nWith this key you can set a new password. It works once.\n`;
    keep = true;
    const finish = () => {
      dialog.close();
      toast(isNew ? `Welcome, ${name}` : 'Your new password works', 'good');
    };
    fill(
      dialog,
      h('h2', { id: 'si-title' }, isNew ? `Welcome, ${name}` : 'Your new password works'),
      h(
        'p',
        {},
        isNew
          ? 'We do not know your email address, so we cannot send you a new password. Keep this rescue key instead:'
          : 'The old rescue key is used up. This is the new one:',
      ),
      h('output', { class: 'si-key' }, key),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'btn', onclick: () => copy(text) }, icon('copy', 18), 'Copy it'),
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () => save(`nodetorobot-rescue-key-${name}.txt`, text, 'text/plain'),
          },
          icon('save', 18),
          'Save it as a file',
        ),
      ),
      h('button', { type: 'button', class: 'btn big run', onclick: finish }, 'I have kept it'),
      store.fitted().size > 0 &&
        h('p', { class: 'fine' }, 'The progress that was in this browser is now in your account.'),
    );
  }

  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('cancel', (e) => keep && e.preventDefault());
  dialog.addEventListener('click', (e) => e.target === dialog && !keep && dialog.close());
  draw(view);
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('input, .with-logo')?.focus();
}
