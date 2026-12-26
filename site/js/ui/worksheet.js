// Two things to fill in during an exercise: a sheet with questions about a running system, and the
// table of the messages, which says who sends what to whom.
import { copy, h, icon, inline, toast } from './dom.js';

/** A list of questions. Every answer is checked by itself. S: the session. */
export function sheet(S, step, done) {
  const box = h('ol', { class: 'qa' });
  const rows = step.sheet.map((x, i) => {
    const mark = h('span', { class: 'box' });
    const note = h('p', { class: 'fine', role: 'status', hidden: true });
    const old = S.sheet.get(i);
    const field = x.check
      ? null
      : x.choice
        ? h(
            'select',
            { 'aria-label': `Answer ${i + 1}` },
            h('option', { value: '' }, 'Choose'),
            x.choice.map((c) => h('option', { value: c }, c)),
          )
        : h('input', {
            type: 'text',
            'aria-label': `Answer ${i + 1}`,
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: false,
          });
    if (field && old) field.value = old.value;
    let asked = old?.value ?? '';
    const answer = () => {
      const v = field.value.trim();
      if (!v || v === asked || S.sheet.get(i)?.right) return;
      asked = v;
      const right = S.write(i, v);
      note.hidden = !!right;
      if (!right)
        note.textContent = right === null ? 'Noted. You can still change it.' : 'That is not it yet.';
    };
    field?.addEventListener('change', answer);
    const hint = h(
      'button',
      {
        type: 'button',
        class: 'mini',
        onclick: () => {
          S.hints++;
          note.hidden = false;
          note.innerHTML = inline(x.hint);
          hint.remove();
        },
      },
      icon('bulb', 16),
      h('span', {}, 'Hint'),
    );
    const li = h(
      'li',
      {},
      mark,
      h(
        'div',
        { class: 'qa-body' },
        h('p', { html: inline(x.q) }),
        h('div', { class: 'qa-in' }, field, S.hold ? null : hint),
        note,
      ),
    );
    return { i, li, mark, field, hint };
  });
  box.append(...rows.map((r) => r.li));
  const update = () => {
    for (const { i, li, mark, field, hint } of rows) {
      const ok = !S.hold && (done || S.sheet.get(i)?.right);
      if (!ok || li.classList.contains('ok')) continue;
      li.classList.add('ok');
      mark.replaceChildren(icon('check', 16));
      if (field) field.disabled = true;
      hint.remove();
    }
  };
  update();
  return { el: box, update };
}

const WORDS = ['', 'sends', 'receives'];
/** Types that can be chosen: the right ones, and some that look alike. */
const typesOf = (t) =>
  [
    ...new Set([
      ...t.topics.map((x) => x.type),
      'std_msgs/msg/String',
      'std_msgs/msg/Bool',
      'geometry_msgs/msg/Twist',
      'sensor_msgs/msg/Range',
    ]),
  ].sort();
/** The table as Markdown, for a report. */
const asText = (t) =>
  [
    '| Topic | Type | Sent by | Received by |',
    '|:--|:--|:--|:--|',
    ...t.topics.map(
      (x) =>
        `| ${x.topic} | ${x.type} | ${x.sends.join(', ') || 'nobody'} | ${x.gets.join(', ') || 'nobody'} |`,
    ),
  ].join('\n');

/** The table of the messages: to fill in, and when it is right, as a table to copy. */
export function table(S, step, done) {
  const t = step.table;
  if (done)
    return h(
      'div',
      { class: 'wires-done' },
      h(
        'div',
        { class: 'scroll' },
        h(
          'table',
          {},
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              ['Topic', 'Type', 'Sent by', 'Received by'].map((x) => h('th', {}, x)),
            ),
          ),
          h(
            'tbody',
            {},
            t.topics.map((x) =>
              h(
                'tr',
                {},
                h('td', {}, h('code', {}, x.topic)),
                h('td', {}, h('code', {}, x.type)),
                h('td', {}, x.sends.join(', ') || 'nobody'),
                h('td', {}, x.gets.join(', ') || 'nobody'),
              ),
            ),
          ),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mini',
          onclick: () => {
            copy(asText(t));
            toast('The table is copied, for your report');
          },
        },
        icon('copy', 16),
        'Copy the table',
      ),
    );
  const types = typesOf(t);
  const cells = Object.fromEntries(t.topics.map((x) => [x.topic, { type: '' }]));
  const fields = new Map();
  const pick = (topic, col, label, options) => {
    const el = h(
      'select',
      {
        onchange: (e) => {
          cells[topic][col] = e.target.value;
          el.classList.remove('no');
        },
      },
      options.map(([v, words]) => h('option', { value: v }, words)),
    );
    fields.set(`${topic} ${col}`, el);
    return h('label', {}, h('span', {}, label), el);
  };
  const note = h('p', { class: 'fine', role: 'status' });
  return h(
    'div',
    { class: 'wires' },
    t.topics.map(({ topic }) =>
      h(
        'fieldset',
        {},
        h('legend', {}, h('code', {}, topic)),
        pick(topic, 'type', 'Type', [['', 'Choose'], ...types.map((x) => [x, x])]),
        h(
          'div',
          { class: 'wires-nodes' },
          t.nodes.map((n) =>
            pick(
              topic,
              n,
              n,
              WORDS.map((w) => [w, w || 'neither']),
            ),
          ),
        ),
      ),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: () => {
          const wrong = S.fill(cells);
          fields.forEach((el) => el.classList.remove('no'));
          for (const [topic, col] of wrong) fields.get(`${topic} ${col}`).classList.add('no');
          if (wrong.length)
            note.textContent = `${wrong.length} ${wrong.length === 1 ? 'field is' : 'fields are'} not right yet.`;
        },
      },
      'Check the table',
    ),
    note,
  );
}
