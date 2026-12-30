// The tools: small programs for your own files and devices. Nothing is sent
// anywhere; everything happens in this browser.
import { fill, h, icon, md } from './dom.js';
import { HEADS, TOOLS, TOOL_GROUPS, WIDE } from '../content/tools.js';
import { CONFIG } from '../../config.js';
import { dropped } from '../data/gather.js';
import { picture } from './pics.js';

const PICTURES = {
  model: ['arm', 'orange'],
  physics: ['box', 'lime'],
  recording: ['disk', 'yellow'],
  serial: ['chip', 'sky'],
  qos: ['gear', 'red'],
  angles: ['robot', 'teal'],
  container: ['folder', 'pink'],
  blocks: ['laptop', 'lime'],
  route: ['lidar', 'yellow'],
  grip: ['wheel', 'orange'],
};

export async function tools(root, rest, setTitle) {
  const [id, ...more] = rest.split('/');
  const tool = TOOLS.find((t) => t[0] === id);
  if (!tool) {
    list(root);
    return null;
  }
  const [, name, line] = tool;
  setTitle(name);
  const wide = WIDE.has(id);
  const box = h('div', { class: 'tool' });
  const actions = h('div', { class: 'app-actions' });
  const below = h('section', { class: 'wrap tool-about prose' });
  root.append(
    h(
      'div',
      { class: wide ? 'tool-app' : 'wrap tool-page' },
      h(
        'header',
        { class: 'app-head' },
        h('a', { class: 'app-back', href: '#tools', 'aria-label': 'All tools' }, icon('left', 20)),
        h('h1', {}, HEADS[id] || name),
        h('p', {}, line),
        actions,
      ),
      box,
    ),
    below,
  );
  import('../content/toolpages.js').then(({ TOOL_TEXT }) => {
    below.innerHTML = md(TOOL_TEXT[id]);
  });
  const { default: open } = await import(`./tools/${id}.js`);
  return open(box, more.join('/'), actions);
}

function list(root) {
  root.append(
    h(
      'div',
      { class: 'wrap tool-page' },
      h(
        'header',
        { class: 'tool-head' },
        h('h1', {}, 'Labs and tools'),
        h(
          'p',
          { class: 'lede' },
          'They run in this browser. Nothing to install, and your files are not sent anywhere.',
        ),
      ),
      TOOL_GROUPS.map(([name, line, ids]) =>
        h(
          'section',
          { class: 'tool-group' },
          h('h2', {}, name),
          h('p', {}, line),
          h(
            'div',
            { class: 'tool-list' },
            ids.map((id) => card(TOOLS.find((t) => t[0] === id))),
          ),
        ),
      ),
    ),
  );
}
const card = ([id, name, line, words]) =>
  h(
    'a',
    { class: 'tool-card', href: `#tools/${id}` },
    picture(`size 100x100\nicon ${PICTURES[id][0]} 6,6 88 ${PICTURES[id][1]}`, ''),
    h('div', {}, h('b', {}, name), h('span', {}, line), h('small', {}, words)),
  );

// ---- parts that several tools use ----

/** Files and folders that somebody drops on an element. */
export function drop(el, take, use) {
  const on = (e) => {
    e.preventDefault();
    el.classList.toggle('over', e.type === 'dragover');
    if (e.type === 'drop') dropped(e.dataTransfer, use).then(take);
  };
  for (const name of ['dragover', 'dragleave', 'drop']) el.addEventListener(name, on);
}

function picker(label, take, props, small) {
  const input = h('input', {
    type: 'file',
    hidden: true,
    ...props,
    onchange: () => {
      take([...input.files]);
      input.value = '';
    },
  });
  if (props.folder) input.webkitdirectory = true;
  return h(
    'span',
    { class: 'pick' },
    input,
    h('button', { type: 'button', class: small ? 'mini' : 'btn', onclick: () => input.click() }, label),
  );
}
export const pickFiles = (label, take, { accept = '', many = true } = {}) =>
  picker(label, take, { accept, multiple: many });

/**
 * A whole folder with everything in it. Browsers call this an upload, although
 * nothing leaves the computer.
 */
export const pickFolder = (label, take, { mini = false } = {}) =>
  picker(label, take, { multiple: true, folder: true }, mini);

/** A field for the address of a project on GitHub. */
export function hubField(label, open) {
  const input = h('input', {
    type: 'text',
    inputmode: 'url',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: 'https://github.com/owner/project',
    'aria-label': label,
  });
  const el = h(
    'form',
    {
      class: 'hub',
      onsubmit: (e) => {
        e.preventDefault();
        if (input.value.trim()) open(input.value);
      },
    },
    h('label', { class: 'field' }, h('span', {}, label), input),
    h('button', { type: 'submit', class: 'btn' }, 'Open'),
  );
  if (CONFIG.offline) el.replaceChildren(h('p', {}, 'GitHub needs internet. Open a local folder instead.'));
  el.input = input;
  return el;
}

export const bytesOf = async (f) => new Uint8Array(await f.arrayBuffer());

/** A row of buttons of which one is chosen. options: values, or [value, label]. */
export function seg(label, options, value, on) {
  const pairs = options.map((o) => (Array.isArray(o) ? o : [o, o]));
  const buttons = pairs.map(([v, text]) =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          el.set(v);
          on(v);
        },
      },
      text,
    ),
  );
  const el = h(
    'div',
    { class: 'play-pick', role: 'group', 'aria-label': label },
    label && h('span', {}, label),
    h('div', { class: 'play-opts' }, buttons),
  );
  el.set = (now) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(pairs[i][0] === now)));
  el.set(value);
  return el;
}

/**
 * A strip of things to open, with pictures.
 * items: [{ id, name, note, pic }]. Returns the element with set(id).
 */
export function gallery(label, items, on, first = null) {
  const buttons = items.map((x) =>
    h(
      'button',
      { type: 'button', class: 'gal-item', onclick: () => on(x.id) },
      h(
        'span',
        { class: 'gal-pic' },
        x.pic && h('img', { src: x.pic, alt: '', loading: 'lazy', width: 132, height: 88 }),
      ),
      h('b', {}, x.name),
      x.note && h('small', {}, x.note),
    ),
  );
  const el = h('div', { class: 'gallery', role: 'group', 'aria-label': label }, first, buttons);
  el.set = (id) =>
    buttons.forEach((b, i) => {
      const now = items[i].id === id;
      b.setAttribute('aria-pressed', String(now));
      if (now && el.scrollWidth > el.clientWidth)
        el.scrollTo({ left: b.offsetLeft - el.clientWidth / 2 + b.clientWidth / 2, behavior: 'smooth' });
    });
  return el;
}

/**
 * Tabs with one panel each: tabs('Robot', [['joints', 'Joints', element], ...]).
 * Returns the element with show(id) and mark(id, text) for a small number.
 */
export function tabs(label, list) {
  const buttons = new Map();
  const panels = new Map();
  for (const [id, text, panel] of list) {
    const count = h('i', { hidden: true });
    const b = h(
      'button',
      {
        type: 'button',
        role: 'tab',
        id: `tab-${id}`,
        'aria-controls': `panel-${id}`,
        onclick: () => el.show(id),
        onkeydown: (e) => {
          const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
          if (!step) return;
          const ids = [...buttons.keys()].filter((k) => !buttons.get(k).hidden);
          const next = ids[(ids.indexOf(id) + step + ids.length) % ids.length];
          el.show(next);
          buttons.get(next).focus();
        },
      },
      text,
      count,
    );
    buttons.set(id, b);
    panels.set(
      id,
      h(
        'div',
        { class: 'side-panel', role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}` },
        panel,
      ),
    );
  }
  const el = h(
    'aside',
    { class: 'app-side' },
    h('div', { class: 'side-tabs', role: 'tablist', 'aria-label': label }, [...buttons.values()]),
    [...panels.values()],
  );
  el.show = (id) => {
    for (const [k, b] of buttons) {
      b.setAttribute('aria-selected', String(k === id));
      b.tabIndex = k === id ? 0 : -1;
      panels.get(k).hidden = k !== id;
    }
    el.now = id;
    el.onShow?.(id);
  };
  /** A tab that makes no sense at the moment goes away. */
  el.offer = (id, on) => {
    buttons.get(id).hidden = !on;
    if (!on && el.now === id) el.show(list[0][0]);
  };
  el.mark = (id, text, kind = '') => {
    const i = buttons.get(id).querySelector('i');
    i.hidden = !text;
    i.textContent = text;
    i.className = kind;
  };
  el.show(list[0][0]);
  return el;
}

/** The dialog behind "Open your own": three ways to bring files. */
export function openDialog({ title, text, accept, take, hub, more = null }) {
  const d = h('dialog', { class: 'sheet open-own', 'aria-labelledby': 'own-title' });
  const and = (f) => (x) => {
    d.close();
    f(x);
  };
  fill(
    d,
    h(
      'button',
      { type: 'button', class: 'icon-btn si-close', 'aria-label': 'Close', onclick: () => d.close() },
      icon('x', 20),
    ),
    h('h2', { id: 'own-title' }, title),
    h('p', {}, text),
    h(
      'div',
      { class: 'row' },
      pickFolder('Choose a folder', and(take)),
      pickFiles('Choose files', and(take), { accept }),
    ),
    hubField('Or the address of a project on GitHub', and(hub)),
    more,
    h(
      'p',
      { class: 'fine' },
      'You can also drop files on the page. Your browser may call this an upload, but nothing leaves your computer.',
    ),
  );
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => e.target === d && d.close());
  document.body.append(d);
  d.showModal();
}
