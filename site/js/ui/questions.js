import { h, fill } from './dom.js';
import { go } from '../core/go.js';
import { account } from '../core/account.js';
import { kinds, numeric, validate } from '../content/exercises/assignment.js';
import { examples } from '../content/exercises/assignment-examples.js';

const labels = {
  node: 'Node',
  topic: 'Topic',
  type: 'Type',
  hz: 'Rate in Hz',
  service: 'Service',
  field: 'Field',
  expected: 'Expected value',
  value: 'Set to',
  parameter: 'Parameter',
  pkg: 'Package',
  target: 'What moves?',
  x: 'X',
  y: 'Y',
  radius: 'Within',
  min: 'Minimum',
  max: 'Maximum',
  prompt: 'Question to answer',
};
const sample = {
  node: '/driver',
  topic: '/turtle1/cmd_vel',
  type: 'geometry_msgs/msg/Twist',
  hz: '10',
  service: '/set_speed',
  field: 'linear.x',
  expected: '1',
  value: '1',
  parameter: 'speed',
  pkg: 'motion',
  x: '2',
  y: '3',
  radius: '0.2',
  min: '0',
  max: '1',
  prompt: 'Explain your choice.',
};
const textarea = ({ value, ...props }) => h('textarea', props, value);
const option = (v, t) => h('option', { value: v }, t);
const label = (name, control) => {
  control.setAttribute('aria-label', name);
  return h('label', { class: 'cl-field' }, name, control);
};
const blank = () => ({ title: '', task: '', files: [], checks: [] });

export function builder(ctx, d, sessionKey) {
  const { display, back, button, sid } = ctx;
  const suffix = d.id + (sid ? '/' + sid : '');
  const route = '#teach/session/' + suffix;
  const key = sessionKey + '.question';
  let q = JSON.parse(sessionStorage.getItem(key) || 'null') || blank();
  const save = () => {
    sessionStorage.setItem(key, JSON.stringify(q));
    sessionStorage.removeItem(key + '.warning');
    document.querySelector('.own-builder .cl-status')?.remove();
  };
  function render() {
    const name = h('input', {
      value: q.title,
      maxLength: 100,
      placeholder: 'Drive a turtle',
      oninput: (e) => {
        q.title = e.target.value;
        save();
      },
    });
    const body = textarea({
      rows: 4,
      maxLength: 4000,
      placeholder: 'What should students do?',
      value: q.task,
      oninput: (e) => {
        q.task = e.target.value;
        save();
      },
    });
    const presets = h(
      'select',
      {},
      option('', 'Choose an example…'),
      examples.map((x, i) => option(String(i), x.title)),
    );
    presets.onchange = () => {
      if (!presets.value) return;
      if (
        (q.task || q.title || q.files.length || q.checks.length) &&
        !confirm('Replace this draft with the example?')
      ) {
        presets.value = '';
        return;
      }
      q = structuredClone(examples[Number(presets.value)]);
      save();
      render();
      document.querySelector('.own-builder input')?.focus();
    };
    const checks = h('ol', { class: 'own-list' }),
      files = h('div', { class: 'own-list' });
    const picker = h(
      'select',
      { 'aria-label': 'Choose a check' },
      ...Object.entries(kinds).map(([k, [t]]) => option(k, t)),
    );
    const drawChecks = () => {
      fill(
        checks,
        q.checks.map((c, i) =>
          h(
            'li',
            {},
            h(
              'div',
              { class: 'row' },
              h('strong', {}, kinds[c.kind][0]),
              button(
                'Remove check ' + (i + 1),
                () => {
                  q.checks.splice(i, 1);
                  save();
                  drawChecks();
                  picker.focus();
                },
                'link',
              ),
            ),
            h(
              'div',
              { class: 'own-fields' },
              kinds[c.kind].slice(1).map((k) => {
                const number = numeric.includes(k),
                  service = c.kind === 'service';
                const field =
                  k === 'target'
                    ? h('select', {}, option('turtle', 'Turtle'), option('robot', 'Robot'))
                    : h('input', {
                        type: number ? 'number' : 'text',
                        step: number ? 'any' : null,
                        maxLength: k === 'prompt' ? 500 : 160,
                        placeholder:
                          service && k === 'type'
                            ? 'motion_interfaces/srv/SetSpeed'
                            : service && k === 'field'
                              ? 'applied'
                              : sample[k],
                      });
                field.value = c[k] ?? '';
                field.oninput = () => {
                  c[k] = number && field.value !== '' ? Number(field.value) : field.value;
                  save();
                };
                return label(
                  k === 'amount' ? (c.kind === 'turn' ? 'Degrees' : 'Distance') : labels[k],
                  field,
                );
              }),
            ),
          ),
        ),
      );
    };
    const drawFiles = () => {
      fill(
        files,
        q.files.map((f, i) =>
          h(
            'div',
            {},
            label(
              'File name ' + (i + 1),
              h('input', {
                value: f.path,
                maxLength: 160,
                placeholder: 'src/driver.py',
                oninput: (e) => {
                  f.path = e.target.value;
                  save();
                },
              }),
            ),
            label(
              'Starting text ' + (i + 1),
              textarea({
                class: 'own-source',
                rows: 4,
                value: f.text,
                spellcheck: false,
                oninput: (e) => {
                  f.text = e.target.value;
                  save();
                },
              }),
            ),
            button(
              'Remove file ' + (i + 1),
              () => {
                q.files.splice(i, 1);
                save();
                drawFiles();
              },
              'link',
            ),
          ),
        ),
      );
    };
    drawChecks();
    drawFiles();
    const upload = h('input', { type: 'file', multiple: true, 'aria-label': 'Choose starter files' });
    const draftWarning = sessionStorage.getItem(key + '.warning');
    const details = h(
      'details',
      { class: 'cl-fold', open: !!q.files.length },
      h('summary', {}, 'Starting files (optional)'),
      h('p', {}, 'Use paths relative to the home folder. Files open as text. Nothing starts automatically.'),
      files,
      button('Add a file', () => {
        if (q.files.length >= 12) throw Error('Use at most 12 files.');
        q.files.push({ path: '', text: '' });
        save();
        drawFiles();
        files.lastChild.querySelector('input').focus();
      }),
      upload,
      button('Import selected files', async () => {
        const list = Array.from(upload.files);
        if (!list.length || list.length + q.files.length > 12 || list.reduce((n, f) => n + f.size, 0) > 30000)
          throw Error('Choose up to 12 small text files.');
        const entries = await Promise.all(list.map(async (f) => ({ path: f.name, text: await f.text() })));
        if (entries.some((f) => f.text.includes('\0'))) throw Error('Choose text files only.');
        q.files.push(...entries);
        upload.value = '';
        save();
        drawFiles();
      }),
    );
    const trial = button('Try it', () => {
      validate(q);
      save();
      sessionStorage.removeItem(key + '.warning');
      sessionStorage.setItem(
        'nodetorobot.preview',
        JSON.stringify({ owner: account.user.id, key, route: '#teach/question/' + suffix }),
      );
      go('#sandbox/own/try');
    });
    const add = button(
      'Add to Solve',
      async () => {
        validate(q);
        const draft = JSON.parse(sessionStorage.getItem(sessionKey) || '{"items":[]}');
        if (draft.items.length >= 16)
          throw Error('Remove a task from this session first. Each session holds 16.');
        const item = await account.classroom('save_question', { cid: d.id, question: q });
        draft.items.push(item);
        sessionStorage.setItem(sessionKey, JSON.stringify(draft));
        sessionStorage.removeItem(key);
        sessionStorage.removeItem(key + '.warning');
        go(route);
      },
      'btn run',
    );
    display(
      back('Session', 'session/' + suffix),
      h('h1', { tabIndex: -1 }, 'Write an assignment'),
      h(
        'div',
        { class: 'own-builder' },
        label('Start with an example', presets),
        label('Assignment title', name),
        label('Task in plain text', body),
        details,
        h('h2', {}, 'Checks'),
        h('p', {}, 'Choose what students must show. You mark short answers yourself.'),
        checks,
        h(
          'div',
          { class: 'row' },
          picker,
          button('Add check', () => {
            if (q.checks.length >= 12) throw Error('Use at most 12 checks.');
            const kind = picker.value;
            if (kind === 'answer' && q.checks.some((c) => c.kind === 'answer'))
              throw Error('One short answer can be marked per task.');
            q.checks.push({
              kind,
              ...Object.fromEntries(kinds[kind].slice(1).map((k) => [k, k === 'target' ? 'turtle' : ''])),
            });
            save();
            drawChecks();
            checks.lastChild.querySelector('input,select').focus();
          }),
        ),
        draftWarning && h('p', { role: 'alert', class: 'cl-status' }, draftWarning),
        h(
          'p',
          { class: 'fine' },
          'Try the draft in a separate simulator. Adding it saves a fixed copy for this class. Students see it when the session opens.',
        ),
        h('div', { class: 'row' }, trial, add),
      ),
    );
  }
  render();
}
