// The concept library: a list of everything, and one short page for each idea.
import { $$, copy, h, icon, inline, pageMd, paint } from './dom.js';
import { CONCEPTS, CONCEPT_IDS, GROUPS, concept } from '../content/concepts.js';
import { code, minutesOf, titleOf } from '../content/levels.js';
import { store } from '../core/store.js';
import { picture } from './pics.js';
import { play } from './plays.js';
import { go } from '../core/go.js';
import { WORKFLOWS, workflow } from '../content/workflows.js';

const LANGS = {
  py: 'Python',
  cpp: 'C++',
  xml: 'XML',
  yaml: 'YAML',
  sh: 'Shell',
  cmake: 'CMake',
  ini: 'Settings',
  arduino: 'Arduino',
  docker: 'Dockerfile',
};
export const concepts = (root, rest, setTitle) => {
  const [id, given] = rest.split('/');
  return CONCEPTS.has(id) ? page(root, id, setTitle, given) : list(root);
};

// How a whole robot is put together, from what it should do down to the wires.
export const MAP = [
  ['What it should do', 'The job, step by step', ['behavior-trees', 'navigation', 'moveit', 'fleets']],
  [
    'What it knows',
    'Its picture of the world and of itself',
    ['slam', 'localization', 'perception', 'frames', 'urdf'],
  ],
  [
    'How its programs talk',
    'Every program is a node, and these are their languages',
    ['nodes', 'topics', 'services', 'actions', 'parameters', 'messages', 'qos'],
  ],
  [
    'Sensors and motors',
    'The programs next to the hardware',
    ['lidar', 'cameras', 'pointclouds', 'fusion', 'odometry', 'control', 'microcontrollers'],
  ],
  [
    'The computer under it',
    'Linux, ROS 2 and the network',
    ['install', 'raspberry-pi', 'discovery', 'docker', 'deploy'],
  ],
];
const HAND = ['launch', 'bags', 'rviz', 'debugging', 'testing', 'simulation'];
export function robotMap() {
  const brick = (id) => {
    const c = CONCEPTS.get(id);
    return h(
      'a',
      {
        class: 'brick',
        href: `#concepts/${id}`,
        style: { '--run': c.group.color, '--run-ink': c.group.ink },
        title: c.one,
      },
      c.name
        .replace(/ \(.*\)$/, '')
        .replace('Finding its place', 'Where it is')
        .replace('Driving to a goal', 'Navigation')
        .replace('Install ROS 2 on ', 'ROS 2 on ')
        .replace(/^ROS 2 on a /, ''),
    );
  };
  return h(
    'div',
    { class: 'rmap' },
    h(
      'div',
      { class: 'rmap-floors' },
      MAP.map(([t, s, ids]) =>
        h(
          'section',
          { class: 'floor' },
          h('div', {}, h('h3', {}, t), h('p', {}, s)),
          h('div', { class: 'bricks' }, ids.map(brick)),
        ),
      ),
    ),
    h(
      'section',
      { class: 'floor hand' },
      h('div', {}, h('h3', {}, 'In your hand'), h('p', {}, 'The tools you use on all of it')),
      h('div', { class: 'bricks' }, HAND.map(brick)),
    ),
  );
}

function list(root) {
  const seen = store.data.read || {};
  const n = CONCEPT_IDS.filter((id) => seen[id]).length;
  const none = h('p', { class: 'none', hidden: true }, 'Nothing matches. Try a shorter word.');
  const find = h('input', {
    id: 'con-find',
    type: 'search',
    placeholder: 'Search, for example: costmap, spin, yaml',
    'aria-label': 'Search the concepts',
    autocomplete: 'off',
    oninput: () => {
      const q = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      let k = 0;
      for (const x of $$('.con-row', root)) {
        x.hidden = !q.every((w) => x.dataset.q.includes(w));
        if (!x.hidden) k++;
      }
      for (const s of $$('.con-group', root)) s.hidden = !$$('.con-row:not([hidden])', s).length;
      map.hidden = q.length > 0;
      none.hidden = k > 0;
    },
  });
  const map = h(
    'section',
    { class: 'con-map' },
    h('h2', {}, 'One robot, all its parts'),
    h(
      'p',
      { class: 'lede' },
      'Every robot with ROS 2 is built in these layers. Press any brick to read about it.',
    ),
    robotMap(),
  );
  root.append(
    h(
      'div',
      { class: 'wrap con' },
      h(
        'header',
        { class: 'con-top' },
        h('h1', {}, 'Every concept, explained simply'),
        h(
          'p',
          { class: 'lede' },
          `${CONCEPT_IDS.length} short pages. Each one says what the thing is in one sentence, shows it in a picture, lets you try it, and ends with the exact details for those who want them.${n ? ` You have read ${n}.` : ''}`,
        ),
        h('div', { class: 'find' }, icon('search'), find),
      ),
      map,
      none,
      GROUPS.map((g) =>
        h(
          'section',
          { class: 'con-group', id: `con-${g.id}`, style: { '--run': g.color, '--run-ink': g.ink } },
          h('header', {}, h('h2', {}, g.name), h('p', {}, g.line)),
          h(
            'div',
            { class: 'con-rows' },
            g.items.map(([id, name, one, , words]) =>
              h(
                'a',
                {
                  class: `con-row${seen[id] ? ' seen' : ''}`,
                  href: `#concepts/${id}`,
                  'data-q': `${id} ${name} ${one} ${words} ${g.name}`.toLowerCase(),
                },
                h('b', {}, name, seen[id] && h('span', { class: 'sr' }, ' (read)')),
                h('span', {}, inlineText(one)),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}
const inlineText = (s) => h('span', { html: inline(s) });

async function page(root, id, setTitle, given) {
  const c = CONCEPTS.get(id);
  const doc = await concept(id);
  if (!doc) throw new Error(`the page '${id}' is missing`);
  setTitle?.(`${c.name} in ROS 2`);
  const g = c.group;
  let lab = null;
  const art = h(
    'article',
    { class: 'con-art' },
    h(
      'header',
      { class: 'con-head' },
      h('p', { class: 'con-where' }, h('a', { href: '#concepts' }, icon('left', 17), 'All concepts')),
      h('h1', {}, c.name),
      h('p', { class: 'con-one', html: inline(c.one) }),
    ),
  );
  const files = doc.blocks.filter((b) => b.code);
  const spec = doc.blocks.find((b) => b.lab);
  if (spec) {
    const { LiveLab } = await import('./lab.js');
    lab = new LiveLab(spec, files);
  }
  for (const b of doc.blocks) {
    if (b.pic)
      art.append(
        h(
          'figure',
          { class: 'con-pic' },
          picture(b.pic, b.label),
          h('figcaption', { html: inline(b.label) }),
        ),
      );
    else if (b.lab) art.append(lab.el);
    else if (b.play) art.append(play(b.play, given || '', `concepts/${id}`));
    else if (b.work) art.append(way(b.work, await workflow(b.work)));
    else if (b.ask) art.append(question(b.ask));
    else if (b.code) art.append(codes(b, lab));
    else if (b.deep)
      art.append(
        h(
          'details',
          { class: 'deep con-deep' },
          h(
            'summary',
            {},
            icon('layers', 20),
            h('span', {}, 'Going deeper: ', h('span', { html: inline(b.deep) })),
          ),
          h('div', { class: 'prose', html: pageMd(b.md) }),
        ),
      );
    else art.append(h('div', { class: 'prose', html: pageMd(b.md) }));
  }
  art.append(ends(c, doc));
  const side = sidebar(id);
  root.append(h('div', { class: 'con-page', style: { '--run': g.color, '--run-ink': g.ink } }, side, art));
  const on = side.querySelector('[aria-current]');
  if (on) {
    const box = side.querySelector('nav');
    box.scrollTop = Math.max(0, on.offsetTop - box.clientHeight / 2);
  }
  lab?.mount();
  const t = setTimeout(() => store.read(id), 8000);
  return () => {
    clearTimeout(t);
    lab?.stop();
  };
}

// One question at the end: did it land?
function question(q) {
  const why = h('p', { class: 'why', hidden: true, 'aria-live': 'polite' });
  const bs = q.a.map((a, i) =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          globalThis.dispatchEvent?.(
            new CustomEvent('class-task', { detail: { kind: i === q.ok ? 'answer' : 'retry' } }),
          );
          why.hidden = false;
          if (i === q.ok) {
            bs.forEach((b) => {
              b.disabled = true;
            });
            bs[i].classList.add('right');
            why.innerHTML = inline(q.why);
          } else {
            bs[i].classList.add('wrong');
            bs[i].disabled = true;
            why.textContent = 'Not that one. Look again.';
          }
        },
      },
      h('span', { html: inline(a) }),
    ),
  );
  return h(
    'fieldset',
    { class: 'ask con-ask' },
    h('legend', {}, h('strong', {}, 'One question to check. '), h('span', { html: inline(q.q) })),
    bs,
    why,
  );
}

// The whole way from an empty folder to a running program: steps to open one after the other.
function way(id, all) {
  const langs = Object.keys(all);
  let on = langs.includes(store.data.set.lang) ? store.data.set.lang : langs[0];
  const box = h('section', { class: 'whole', id: `way-${id}` });
  const copyBtn = (text) =>
    h('button', { type: 'button', class: 'mini', onclick: () => copy(text) }, icon('copy', 16), 'Copy');
  const file = (x) =>
    h(
      'div',
      { class: 'con-code whole-file' },
      h(
        'div',
        { class: 'code-bar' },
        h('span', { class: 'code-title' }, x.path),
        h('span', { class: 'gap' }),
        copyBtn(x.code.replace(/^\n/, '')),
      ),
      x.after !== undefined && h('p', { class: 'whole-after' }, 'Add this below ', h('code', {}, x.after)),
      h('pre', { tabindex: 0 }, h('code', { html: paint(x.lang, x.code.replace(/^\n/, '')) })),
    );
  // Commands for the same terminal stand together, each with what it shows.
  const commands = (items) =>
    h(
      'div',
      { class: 'whole-term' },
      h('b', {}, `Terminal ${items[0].t}`),
      items.map((x) =>
        x.see
          ? h('p', { class: 'whole-see' }, 'You should see ', h('code', {}, x.see))
          : h('div', { class: 'whole-cmd' }, h('code', { html: paint('sh', x.run) }), copyBtn(x.run)),
      ),
    );
  const body = (items) => {
    const out = [];
    let run = null;
    for (const x of items) {
      if (x.run && run && run[0].t === x.t) run.push(x);
      else if (x.run) out.push((run = [x]));
      else if (x.see) run.push(x);
      else {
        run = null;
        out.push(x);
      }
    }
    return out.map((x) =>
      Array.isArray(x) ? commands(x) : x.code ? file(x) : h('div', { class: 'prose', html: pageMd(x.md) }),
    );
  };
  const draw = () => {
    const steps = all[on];
    const list = steps.map((s, i) =>
      h(
        'details',
        { open: i === 0 },
        h('summary', {}, h('span', { class: 'whole-n' }, i + 1), h('span', {}, s.title)),
        h('div', { class: 'whole-body' }, body(s.items)),
      ),
    );
    box.replaceChildren(
      h('h2', {}, WORKFLOWS[id]),
      h(
        'p',
        {},
        `The whole way, from an empty folder to a running program, in ${steps.length} steps. Type them on your own ROS 2, or in the `,
        h('a', { href: '#sandbox' }, 'simulator'),
        ' here.',
      ),
      h(
        'div',
        { class: 'whole-bar' },
        langs.length > 1 &&
          langs.map((l) =>
            h(
              'button',
              {
                type: 'button',
                class: 'tab',
                'aria-pressed': String(l === on),
                onclick: () => {
                  on = l;
                  store.set('lang', l);
                  draw();
                },
              },
              LANGS[l],
            ),
          ),
        h('span', { class: 'gap' }),
        h(
          'button',
          {
            type: 'button',
            class: 'link',
            onclick: (e) => {
              const open = list.some((d) => !d.open);
              for (const d of list) d.open = open;
              e.currentTarget.textContent = open ? 'Close all steps' : 'Open all steps';
            },
          },
          'Open all steps',
        ),
      ),
      h('div', { class: 'whole-steps' }, list),
    );
  };
  draw();
  return box;
}

// The same program in both languages. The choice is remembered on every page.
function codes(b, lab) {
  const box = h('div', { class: 'con-code' });
  const langs = b.code.map((c) => c.lang);
  let on = Math.max(0, langs.indexOf(store.data.set.lang || 'py'));
  const same = new Set(langs).size < langs.length;
  const draw = () => {
    const c = b.code[on];
    const canRun = b.run && lab && (c.lang === 'py' || b.code.length === 1);
    box.replaceChildren(
      h(
        'div',
        { class: 'code-bar' },
        b.code.length > 1
          ? b.code.map((x, i) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'tab',
                  'aria-pressed': String(i === on),
                  onclick: () => {
                    on = i;
                    if (!same) store.set('lang', x.lang);
                    draw();
                  },
                },
                same ? x.file : LANGS[x.lang] || x.lang,
              ),
            )
          : h('span', { class: 'code-title' }, c.file),
        b.code.length > 1 && !same && h('span', { class: 'code-title' }, c.file),
        h('span', { class: 'gap' }),
        h('button', { type: 'button', class: 'mini', onclick: () => copy(c.text) }, icon('copy', 16), 'Copy'),
        canRun &&
          h(
            'button',
            { type: 'button', class: 'mini go', onclick: () => lab.run(b.run.t, b.run.c) },
            icon('play', 14),
            'Run it in the demo',
          ),
      ),
      h('pre', { tabindex: 0 }, h('code', { html: paint(c.lang, c.text) })),
    );
  };
  draw();
  return box;
}

function ends(c, doc) {
  const go = (id) => {
    const x = CONCEPTS.get(id);
    return h(
      'li',
      {},
      h('a', { href: `#concepts/${id}` }, h('b', {}, x.name), h('span', { html: inline(x.one) })),
    );
  };
  return h(
    'footer',
    { class: 'con-end' },
    c.levels.length
      ? h(
          'section',
          {},
          h('h2', {}, 'Practise it'),
          h(
            'ul',
            {},
            c.levels.map((l) =>
              h(
                'li',
                {},
                h(
                  'a',
                  { href: `#${l}` },
                  h('b', {}, `${code(l)} ${titleOf(l)}`),
                  h('span', {}, `Level, about ${minutesOf(l)} minutes`),
                ),
              ),
            ),
          ),
        )
      : null,
    h('section', {}, h('h2', {}, 'Read next'), h('ul', {}, doc.next.map(go))),
    h(
      'section',
      { class: 'con-docs' },
      h('h2', {}, doc.docs.length > 1 ? 'The official pages' : 'The official page'),
      h(
        'ul',
        {},
        doc.docs.map(([u, t]) =>
          h(
            'li',
            {},
            h(
              'a',
              { href: u, target: '_blank', rel: 'noopener' },
              h('b', {}, t),
              h('span', {}, new URL(u).host),
            ),
          ),
        ),
      ),
    ),
  );
}

function sidebar(id) {
  const seen = store.data.read || {};
  const links = GROUPS.map((g) =>
    h(
      'section',
      {},
      h('h3', {}, g.name),
      g.items.map(([i, name, one, , words]) =>
        h(
          'a',
          {
            href: `#concepts/${i}`,
            'aria-current': i === id ? 'page' : null,
            class: seen[i] ? 'seen' : '',
            'data-q': `${i} ${name} ${one} ${words}`.toLowerCase(),
          },
          name,
        ),
      ),
    ),
  );
  const find = h('input', {
    type: 'search',
    placeholder: 'Find a concept',
    'aria-label': 'Find a concept',
    autocomplete: 'off',
    oninput: () => {
      const q = find.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      for (const s of links) {
        for (const a of s.querySelectorAll('a')) a.hidden = !q.every((w) => a.dataset.q.includes(w));
        s.hidden = ![...s.querySelectorAll('a')].some((a) => !a.hidden);
      }
    },
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        const a = links
          .flatMap((s) => [...s.querySelectorAll('a')])
          .find((x) => !x.hidden && !x.closest('section').hidden);
        if (a && find.value) go(a.pathname + a.hash);
      }
    },
  });
  return h(
    'aside',
    { class: 'con-side' },
    h('div', { class: 'find' }, icon('search', 18), find),
    h('nav', { 'aria-label': 'Concepts' }, links),
  );
}
