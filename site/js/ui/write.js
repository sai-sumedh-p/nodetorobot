// "Write your own nodes": a maker that writes the program and explains every part of it, the way to
// learn it, and the exercises.
import { copy, fill, h, icon, inline, paint, toast } from './dom.js';
import { COMMON, HZ, KINDS, allTypes, define, make } from '../content/nodemaker.js';
import { FIRST, packSpec, unpackSpec } from '../core/nodespec.js';
import { code, titleOf } from '../content/levels.js';
import { EXERCISES, EXERCISE_IDS, QUESTIONS } from '../content/exerciselist.js';
import { go } from '../core/go.js';
import { pathOf } from '../core/routes.js';

/** The pieces that every node is made of, and where they are taught. Also in the static copy of the page. */
export const PIECES = [
  [
    'A package',
    'The folder in which your programs live, and what the build needs to know.',
    'c1',
    'workspaces',
  ],
  ['A publisher', 'Sends messages on a topic, again and again.', 'c2', 'topics'],
  ['A subscriber', 'Listens to a topic, and does something with every message.', 'c3', 'topics'],
  ['A parameter', 'A setting that can be changed while the node runs.', 'b2', 'parameters'],
  ['A service', 'One question, one answer.', 'c5', 'services'],
  ['An action', 'A long job, with news on the way.', 'b3', 'actions'],
  ['A message type of your own', 'When no standard type fits.', 'c5', 'messages'],
  ['A launch file', 'Starts all nodes with one command.', 'c6', 'launch'],
];
const OF = { msg: 'Message', srv: 'Service', action: 'Action' };
const EMPTY = {
  msg: 'string name\ngeometry_msgs/Point position\nfloat64 speed',
  srv: 'float64 x\nfloat64 y\n---\nbool accepted\nstring reason',
  action: 'int32 count\n---\nint32 done\n---\nint32 now',
};

/** The program in pieces, each with a word about it. */
export const explained = (made) =>
  h(
    'div',
    { class: 'made-code' },
    made.program.map((c) =>
      h(
        'div',
        { class: 'made-piece' },
        h(
          'pre',
          { tabindex: 0 },
          h('code', { html: paint(made.lang === 'cpp' ? 'cpp' : 'py', c.code.replace(/^\n+/, '')) }),
        ),
        h('p', { html: inline(c.note) }),
      ),
    ),
  );

/** Saves the package as a workspace for a real computer. */
export async function saveMade(made) {
  const [{ around }, { zip, save }, { setupPy, packageXmlPy }] = await Promise.all([
    import('../data/project.js'),
    import('../data/zip.js'),
    import('../content/ws.js'),
  ]);
  const name = `${made.pkg}_ws`;
  const { pkg, node } = made;
  const files = { ...made.files };
  if (made.lang === 'py')
    Object.assign(files, {
      [`${pkg}/setup.py`]: setupPy(pkg, [[node, node]]).replace(
        "description='Nodes for Kit'",
        "description='My nodes'",
      ),
      [`${pkg}/setup.cfg`]: `[develop]\nscript_dir=$base/lib/${pkg}\n[install]\ninstall_scripts=$base/lib/${pkg}\n`,
      [`${pkg}/package.xml`]: packageXmlPy(pkg, made.uses).replace('Nodes for Kit', 'My nodes'),
      [`${pkg}/resource/${pkg}`]: '',
      [`${pkg}/${pkg}/__init__.py`]: '',
    });
  const all = [
    ...around({
      name,
      launch: null,
      ci: false,
      about: `The node \`${node}\`, made on NodeToRobot. Start it with \`ros2 run ${pkg} ${node}\`.`,
    }),
    ...Object.entries(files).map(([f, data]) => ({ name: `${name}/src/${f}`, data })),
  ];
  save(`${name}.zip`, zip(all), 'application/zip');
}

export function write(root, rest) {
  const spec = unpackSpec(rest) || structuredClone(FIRST);
  for (const o of spec.own) define(o.type, o.text);
  const out = h('div', { class: 'mk-out', 'aria-live': 'polite' });
  const parts = h('ol', { class: 'mk-parts' });
  const kept = {};
  for (const of of ['msg', 'srv', 'action']) kept[of] = h('datalist', { id: `types-${of}` });
  const lists = () => {
    for (const [of, el] of Object.entries(kept)) {
      const mine = spec.own.map((o) => o.type).filter((t) => t.split('/')[1] === of);
      fill(
        el,
        [...new Set([...mine, ...COMMON[of], ...allTypes(of)])].map((t) => h('option', { value: t })),
      );
    }
  };
  const field = (label, value, on, more = {}) => {
    const el = h('input', {
      type: 'text',
      value,
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: false,
      ...more,
      oninput: (e) => {
        on(e.target.value.trim());
        draw();
      },
    });
    return h('label', {}, h('span', {}, label), el);
  };
  const row = (p, i) => {
    const k = KINDS[p.kind];
    const err = h('p', { class: 'mk-err', hidden: true });
    const li = h(
      'li',
      { 'data-i': i },
      h(
        'div',
        { class: 'mk-top' },
        h('b', {}, k.t),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            'aria-label': `Remove: ${k.t} ${p.name}`,
            title: 'Remove',
            onclick: () => {
              spec.parts.splice(i, 1);
              rows();
              draw();
            },
          },
          icon('x', 17),
        ),
      ),
      h(
        'div',
        { class: 'mk-fields' },
        field('Name', p.name, (v) => {
          p.name = v;
        }),
        p.kind === 'param'
          ? field('Value at the start', p.value, (v) => {
              p.value = v;
            })
          : field(
              'Type',
              p.type,
              (v) => {
                p.type = v;
              },
              { list: `types-${k.of}` },
            ),
        p.kind === 'pub' &&
          h(
            'label',
            {},
            h('span', {}, 'Times a second'),
            h(
              'select',
              {
                onchange: (e) => {
                  p.hz = Number(e.target.value);
                  draw();
                },
              },
              HZ.map((n) => h('option', { value: n, selected: n === p.hz }, n)),
            ),
          ),
      ),
      err,
    );
    return li;
  };
  const rows = () => fill(parts, spec.parts.map(row));
  const top = h('p', { class: 'mk-err', hidden: true });
  let made = null;
  const address = () => `${pathOf('#write')}#${packSpec(spec)}`;
  /** first: nothing was changed yet, so the address stays as it is. */
  function draw(first = false) {
    made = make(spec);
    if (first !== true) history.replaceState(history.state, '', address());
    const bad = made.problems;
    for (const li of parts.children) {
      const e = li.querySelector('.mk-err');
      const x = bad.find((b) => b.field === Number(li.dataset.i));
      e.hidden = !x;
      if (x) e.innerHTML = inline(x.text);
    }
    const x = bad.find((b) => typeof b.field === 'string');
    top.hidden = !x;
    if (x) top.innerHTML = inline(x.text);
    out.classList.toggle('old', bad.length > 0);
    if (bad.length) return;
    fill(
      out,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'btn big run', onclick: () => go(`#sandbox/make/${packSpec(spec)}`) },
          icon('play', 18),
          'Build and run it here',
        ),
        h(
          'button',
          { type: 'button', class: 'btn big ghost', onclick: () => saveMade(made) },
          icon('save', 18),
          'Save the package',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn big ghost',
            onclick: () => {
              copy(made.text);
              toast('The program is copied');
            },
          },
          icon('copy', 18),
          'Copy the program',
        ),
      ),
      h('p', { class: 'mk-path' }, h('code', {}, `src/${made.path}`)),
      explained(made),
    );
  }
  const lang = h(
    'div',
    { class: 'mk-lang', role: 'group', 'aria-label': 'Language' },
    [
      ['py', 'Python'],
      ['cpp', 'C++'],
    ].map(([id, t]) =>
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': String(spec.lang === id),
          onclick: (e) => {
            spec.lang = id;
            for (const b of lang.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
            draw();
          },
        },
        t,
      ),
    ),
  );
  // ---- a type of somebody's own ----
  const ownOf = h(
    'select',
    {
      'aria-label': 'Kind of type',
      onchange: () => {
        if (Object.values(EMPTY).includes(ownText.value.trim())) ownText.value = EMPTY[ownOf.value];
      },
    },
    Object.entries(OF).map(([v, t]) => h('option', { value: v }, t)),
  );
  const ownName = h('input', {
    type: 'text',
    value: 'RobotState',
    'aria-label': 'Name of the type',
    spellcheck: false,
    autocomplete: 'off',
  });
  const ownText = h(
    'textarea',
    { rows: 6, spellcheck: false, 'aria-label': 'Fields of the type' },
    EMPTY.msg,
  );
  ownText.value = EMPTY.msg;
  const ownErr = h('p', { class: 'mk-err', role: 'status' });
  const add = () => {
    const name = ownName.value.trim();
    if (!/^[A-Z][A-Za-z0-9]*$/.test(name)) {
      ownErr.textContent =
        'The name of a type begins with a capital letter, and has only letters and digits.';
      return;
    }
    const type = `${spec.pkg}_interfaces/${ownOf.value}/${name}`;
    const e = define(type, ownText.value);
    ownErr.innerHTML = e ? inline(e) : '';
    if (e) return;
    spec.own = [...spec.own.filter((o) => o.type !== type), { type, text: ownText.value.trim() }];
    lists();
    const kind = { msg: 'pub', srv: 'srv', action: 'act' }[ownOf.value];
    if (!spec.parts.some((p) => p.type === type))
      spec.parts.push({
        ...KINDS[kind],
        kind,
        type,
        name: `/${name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()}`,
      });
    rows();
    draw();
    toast(`${name} is ready to use`);
  };
  root.append(
    ...Object.values(kept),
    h(
      'div',
      { class: 'mk' },
      h(
        'header',
        { class: 'wrap pr-head' },
        h('h1', {}, 'Write your own nodes'),
        h(
          'p',
          { class: 'lede' },
          'Say what your node should do. You get a complete package that works, and every part of the program is explained. Change it, build it and run it here, or take it home.',
        ),
      ),
      h(
        'section',
        { class: 'wrap mk-both' },
        h(
          'form',
          { class: 'mk-form', onsubmit: (e) => e.preventDefault() },
          lang,
          h(
            'div',
            { class: 'mk-fields two' },
            field('Package', spec.pkg, (v) => {
              spec.pkg = v;
            }),
            field('Node', spec.node, (v) => {
              spec.node = v;
            }),
          ),
          top,
          h('h2', {}, 'What should it do?'),
          parts,
          h(
            'div',
            { class: 'mk-add' },
            Object.entries(KINDS).map(([kind, k]) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'mini',
                  onclick: () => {
                    const { t, of, ...p } = k;
                    // A second one of the same kind gets another name.
                    let name = p.name;
                    for (let n = 2; spec.parts.some((q) => q.kind === kind && q.name === name); n++)
                      name = `${p.name}_${n}`;
                    spec.parts.push({ ...p, kind, name });
                    rows();
                    draw();
                    parts.lastElementChild?.querySelector('input')?.focus();
                  },
                },
                icon('plus', 15),
                k.t,
              ),
            ),
          ),
          h(
            'details',
            { class: 'mk-own' },
            h('summary', {}, 'I need a type of my own'),
            h(
              'p',
              { class: 'fine' },
              'One field on each line: first the type, then the name. It gets a package of its own, because that is how ROS wants it.',
            ),
            h(
              'div',
              { class: 'mk-fields two' },
              h('label', {}, h('span', {}, 'Kind'), ownOf),
              h('label', {}, h('span', {}, 'Name'), ownName),
            ),
            ownText,
            h('button', { type: 'button', class: 'btn', onclick: add }, 'Use this type'),
            ownErr,
          ),
        ),
        out,
      ),
      h(
        'section',
        { class: 'wrap mk-learn' },
        h('h2', {}, 'Learn every piece'),
        h(
          'p',
          { class: 'lede' },
          'A maker saves you typing. To invent something new, you have to know the pieces. Each one has a level in which you write it yourself.',
        ),
        h(
          'ul',
          {},
          PIECES.map(([t, p, level, concept]) =>
            h(
              'li',
              {},
              h('h3', {}, t),
              h('p', {}, p),
              h(
                'p',
                { class: 'fine' },
                h('a', { href: `#${level}` }, `Level ${code(level)}: ${titleOf(level)}`),
                ', or ',
                h('a', { href: `#concepts/${concept}` }, 'read about it'),
              ),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap mk-learn' },
        h('h2', {}, 'Then write a whole system'),
        h(
          'p',
          { class: 'lede' },
          `Exercises as in a lab exam: a page of text, an empty folder, and a tutor who tells you what is missing. Write in Python or in C++. There are ${EXERCISE_IDS.length} kinds, from one node to a safety system that is harder than any exam, and ${QUESTIONS} questions of each kind.`,
        ),
        h(
          'ul',
          { class: 'mk-ex' },
          EXERCISE_IDS.map((id) => h('li', {}, h('a', { href: `#exercise-${id}` }, EXERCISES[id][0]))),
        ),
        h('div', { class: 'row' }, h('a', { class: 'btn big', href: '#exercises' }, 'See all exercises')),
      ),
    ),
  );
  lists();
  rows();
  draw(true);
}
