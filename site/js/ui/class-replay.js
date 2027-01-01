// Review a single submission in a disposable workbench. Never auto-run student input.
import { h, toast } from './dom.js';
import { account } from '../core/account.js';
import { handoff } from '../core/notes.js';
import { go } from '../core/go.js';
import { pathOf } from '../core/routes.js';

export function sourceFiles(program) {
  const files = new Map();
  // Older hand-ins join text files with a heading and two newlines.
  const parts = program.split(/(?:^|\n\n)# (\/[^\r\n]+)\r?\n/);
  let skipped = !!parts[0];
  for (let i = 1; i < parts.length; i += 2) {
    const path = parts[i];
    if (
      !path.startsWith('/home/kit/') ||
      path.length > 512 ||
      /[\\~\x00-\x1f]/.test(path) ||
      path
        .slice(10)
        .split('/')
        .some((x) => !x || x.startsWith('.')) ||
      files.has(path)
    ) {
      skipped = true;
      continue;
    }
    files.set(path, parts[i + 1]);
  }
  return { files, skipped };
}

export async function replayWork(root, bench) {
  const data = handoff.classReplay;
  delete handoff.classReplay;
  if (!data || !account.user || data.owner !== account.user.id) {
    root.append(
      h(
        'div',
        { class: 'wrap' },
        h('h1', {}, 'Open a result to replay it'),
        h('a', { href: '#teach', class: 'btn' }, 'My classes'),
      ),
    );
    return;
  }
  const { files, skipped } = sourceFiles(data.program);
  let incomplete = skipped;
  const def = {
    custom: true,
    keep: false,
    terms: 2,
    views: ['files', 'graph'],
    tabs: ['files', 'graph', 'robot', 'frames', 'plot', 'log', 'procs'],
    title: 'Replay submission',
    goal: 'Review the files first. Choose a terminal and run commands in order. Changes here disappear when you leave.',
    steps: [],
    open: files.keys().next().value,
    setup(s) {
      for (const [path, text] of files) {
        try {
          s.write(path, text, { sys: false });
        } catch {
          incomplete = true;
        }
      }
    },
    mount(b, L) {
      const back = b.el.querySelector('.back');
      back.href = pathOf(data.back);
      back.setAttribute('aria-label', 'Back to results');
      back.querySelector('span').textContent = 'Results';
      const terminal = h(
        'select',
        { 'aria-label': 'Replay terminal' },
        [1, 2, 3, 4].map((n) => h('option', { value: n }, 'Terminal ' + n)),
      );
      L.append(
        h(
          'section',
          { class: 'own-work' },
          h('p', {}, data.title),
          h(
            'p',
            { class: 'fine' },
            'The browser supplies this work. A replay cannot prove who wrote it. File edits, terminal numbers and timing were not recorded. Some commands may need a different folder or a fresh build.',
          ),
          incomplete &&
            h('p', { role: 'alert' }, 'Some paths could not be loaded. Check the original submission.'),
          data.commands.length
            ? [
                terminal,
                h(
                  'div',
                  { class: 'cmds' },
                  data.commands.map((cmd, i) =>
                    h(
                      'div',
                      { class: 'cmd' },
                      h('span', { class: 'cmd-t' }, 'Step ' + (i + 1)),
                      h('code', {}, cmd),
                      h(
                        'button',
                        {
                          type: 'button',
                          class: 'mini go',
                          'aria-label': 'Run command ' + (i + 1),
                          onclick: async (e) => {
                            const button = e.currentTarget;
                            button.disabled = true;
                            try {
                              await b.runIn(Number(terminal.value), cmd);
                            } catch {
                              toast('Could not start this command. Check the terminal and run it again.');
                            } finally {
                              button.disabled = false;
                            }
                          },
                        },
                        'Run',
                      ),
                    ),
                  ),
                ),
              ]
            : h('p', {}, 'No commands saved. Open a program in Files and choose Run.'),
        ),
      );
    },
  };
  const close = await bench(root, 'exercise-replay', def);
  const off = account.on(() => {
    if (account.user?.id !== data.owner) go('#teach');
  });
  return () => {
    off();
    close();
  };
}
