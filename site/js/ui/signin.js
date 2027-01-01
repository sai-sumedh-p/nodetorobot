// The dialog for signing in, for a new account, and for a forgotten password.
import { $, copy, fill, h, icon, toast } from './dom.js';
import { account, lastWay, ways, words } from '../core/account.js';
import { save } from '../data/zip.js';

const NAME = '[A-Za-z][A-Za-z0-9_\\-]{2,19}';
// The signs as their owners want them to be shown:
// https://developers.google.com/identity/branding-guidelines, https://github.com/logos
const PROVIDERS = {
  google: [
    'Google',
    '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>',
  ],
  github: [
    'GitHub',
    '<svg viewBox="0 0 16 16" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"/></svg>',
  ],
};

/** Buttons such as "Continue with GitHub", for the ones that are switched on. */
export const providerButtons = (fail, start = (p) => account.signIn(p)) =>
  ways.providers.map((p) => {
    const [name, sign] = PROVIDERS[p];
    const button = h(
      'button',
      {
        type: 'button',
        class: `si-way ${p}`,
        onclick: async () => {
          button.disabled = true; // it takes a moment until the other page is there
          try {
            await start(p);
          } catch (e) {
            fail(e);
            button.disabled = false;
          }
        },
      },
      h('span', { html: sign }),
      `Continue with ${name}`,
      lastWay() === name && h('small', {}, 'as last time'),
    );
    return button;
  });

/**
 * Opens the dialog. view: 'in' (sign in), 'join' (new account) or 'rescue'
 * (forgotten password).
 */
export function signIn(view = 'in', classLink, joiningClass = false) {
  if ($('dialog.signin')) return;
  const dialog = h('dialog', { class: 'sheet signin', 'aria-labelledby': 'si-title' });
  const close = h(
    'button',
    { type: 'button', class: 'icon-btn si-close', 'aria-label': 'Close', onclick: () => dialog.close() },
    icon('x', 20),
  );
  let keep = false; // while the rescue key is shown, only the button closes the dialog
  const error = h('p', { class: 'si-error', role: 'alert', hidden: true });
  const status = h('p', { role: 'status', hidden: true });
  async function waitForClass() {
    if (joiningClass) {
      status.hidden = false;
      status.textContent = 'Signing in your class a few at a time. Please wait a few seconds.';
      await new Promise((resolve) => setTimeout(resolve, 1000 + Math.random() * 2500));
    }
    status.hidden = false;
    status.textContent = 'Signing in…';
  }
  async function enter(name, password) {
    await waitForClass();
    await account.enter(name, password);
  }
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
          if (keep) return;
          const f = new FormData(e.target);
          // Do not dismiss or switch forms while a one-time key is on its way.
          keep = true;
          const controls = dialog.querySelectorAll('button,input');
          controls.forEach((control) => (control.disabled = true));
          const get = (k) => String(f.get(k) ?? '');
          error.hidden = true;
          button.disabled = true;
          button.textContent = 'One moment…';
          try {
            await send(get);
          } catch (x) {
            fail(x);
          } finally {
            if (dialog.contains(button)) {
              keep = false;
              status.hidden = true;
              controls.forEach((control) => (control.disabled = false));
              button.textContent = label;
            }
          }
        },
      },
      fields,
      status,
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
          await enter(get('username'), get('password'));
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
        ways.providers.length
          ? 'Free. Take an account that you have already, or make up a user name: then we do not even learn your email address.'
          : 'Free, and without an email address. You can learn without an account.',
      ),
      providers(),
      form(
        [nameField('3 to 20 letters, digits, - or _'), passwordField('Password', true)],
        'Create my account',
        async (get) => {
          const name = get('username').trim();
          const password = get('password');
          showKey(name, await account.join(name, password, classLink), true, password);
        },
      ),
      h('p', { class: 'si-foot' }, 'Do you have one already? ', link('Sign in', 'in')),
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
          const password = get('password');
          showKey(name, await account.rescue(name, get('key'), password), false, password);
        },
      ),
      h('p', { class: 'si-foot' }, link('Back', 'in')),
    ],
  };
  const providers = () => {
    const list = providerButtons(fail, async (provider) => {
      if (!joiningClass) return account.signIn(provider);
      if (keep) return;
      keep = true;
      const controls = dialog.querySelectorAll('button,input');
      controls.forEach((control) => (control.disabled = true));
      error.hidden = true;
      try {
        await waitForClass();
        await account.signIn(provider);
      } finally {
        keep = false;
        status.hidden = true;
        controls.forEach((control) => (control.disabled = false));
      }
    });
    return (
      list.length > 0 &&
      h('div', { class: 'si-providers' }, list, ways.names && h('span', { class: 'si-or' }, 'or'))
    );
  };

  function draw(to) {
    error.hidden = true;
    fill(dialog, close, VIEWS[to]());
    if (!dialog.contains(status)) dialog.append(status, error);
    dialog.querySelector('.si-way, input')?.focus();
  }

  /** The only moment in which somebody can see the rescue key. */
  function showKey(name, key, isNew, password) {
    const text = `NodeToRobot\nUser name: ${name}\nRescue key: ${key}\n\nWith this key you can set a new password. It works once.\n`;
    keep = true;
    const finish = async (event) => {
      event.currentTarget.disabled = true;
      try {
        await enter(name, password);
        done(isNew ? `Welcome, ${name}` : 'Your new password works');
      } catch (e) {
        // The account change succeeded. Retry only the login, never the change.
        keep = false;
        close.disabled = false;
        status.hidden = true;
        draw('in');
        dialog.querySelector('input[name=username]').value = name;
        dialog.querySelector('input[name=password]').focus();
        error.textContent =
          (isNew ? 'Your account was created.' : 'Your password was changed.') +
          ' Sign-in did not finish. ' +
          words(e) +
          ' Sign in with your new password.';
        error.hidden = false;
      }
    };
    fill(
      dialog,
      h('h2', { id: 'si-title' }, isNew ? `Account created for ${name}` : 'Your password was changed'),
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
      status,
      h('button', { type: 'button', class: 'btn big run', onclick: finish }, 'I have kept it. Sign in'),
    );
    dialog.querySelector('button').focus();
  }

  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('cancel', (e) => keep && e.preventDefault());
  dialog.addEventListener('click', (e) => e.target === dialog && !keep && dialog.close());
  draw(view);
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector('.si-way, input')?.focus();
}
