// Small helpers for building the page.
import { code, titleOf } from '../content/levels.js';
import { linkTo } from '../core/routes.js';

// Builds an element: h('a', { class: 'btn', href: '#levels' }, 'All levels').
// Links can use the short names of pages (see core/routes.js).
export function h(tag, props, ...kids) {
  const el =
    tag === 'svg' || SVG.has(tag)
      ? document.createElementNS('http://www.w3.org/2000/svg', tag)
      : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [a, b] of Object.entries(v))
        if (a.startsWith('--')) el.style.setProperty(a, b);
        else el.style[a] = b;
    } else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'href' && tag === 'a') el.setAttribute(k, linkTo(v));
    else if (k in el && typeof v !== 'string' && !(el instanceof SVGElement)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
const SVG = new Set([
  'path',
  'circle',
  'rect',
  'line',
  'g',
  'text',
  'ellipse',
  'polyline',
  'polygon',
  'defs',
  'marker',
  'tspan',
]);
function add(el, kids) {
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k.nodeType ? k : document.createTextNode(k));
  }
}
// New content for an element. Kids that are false, null or undefined are left
// out, which replaceChildren() would print as words.
export const fill = (el, ...kids) => {
  el.replaceChildren();
  add(el, kids);
  return el;
};
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

// One icon set: 20 px grid, 1.7 px strokes, round ends.
const I = {
  flag: 'M5 17V3.5h9.5l-2.2 3.2 2.2 3.3H5',
  play: 'M6.5 4.2v11.6L16 10z',
  stop: 'M5.5 5.5h9v9h-9z',
  check: 'M4 10.5l4 4 8-9',
  x: 'M5 5l10 10M15 5L5 15',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
  left: 'M12.5 4.5L7 10l5.5 5.5',
  right: 'M7.5 4.5L13 10l-5.5 5.5',
  down: 'M4.5 7.5L10 13l5.5-5.5',
  up: 'M4.5 12.5L10 7l5.5 5.5',
  copy: 'M7 7V4.5h8.5V13H13M4.5 7H13v8.5H4.5z',
  bulb: 'M7.5 13.5a4.7 4.7 0 115 0V15h-5zM8 17.5h4',
  eye: 'M2.5 10S5.3 5 10 5s7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5zM10 12.2a2.2 2.2 0 100-4.4 2.2 2.2 0 000 4.4z',
  reset: 'M4.5 10a5.5 5.5 0 105.5-5.5H6.5M9 2L6.3 4.5 9 7',
  pause: 'M7 4.5v11M13 4.5v11',
  step: 'M5 4.5v11l7-5.5zM15 4.5v11',
  trash: 'M4 6h12M8 6V4h4v2M5.5 6l.8 10h7.4l.8-10',
  cube: 'M10 2.8l6.5 3.6v7.2L10 17.2l-6.5-3.6V6.4zM3.5 6.4L10 10l6.5-3.6M10 10v7.2',
  term: 'M4 6l4 4-4 4M10.5 14.5H16',
  robot: 'M5 8h10v7.5H5zM10 8V4.8M10 3.4v.1M7.8 11.5v.1M12.2 11.5v.1M3 11v2M17 11v2',
  graph:
    'M5 6.8a2 2 0 100-4 2 2 0 000 4zM15 12a2 2 0 100-4 2 2 0 000 4zM5 17.2a2 2 0 100-4 2 2 0 000 4zM6.9 5.6l6.2 3.5M6.9 14.4l6.2-3.5',
  frames: 'M4 16h11M4 16V5M4 16l6.5-6.5M15 16l-2-1.6M15 16l-2 1.6M4 5L2.5 7M4 5l1.5 2',
  plot: 'M3.5 3.5v13h13M6 12l3-4 2.5 2.5L16 5',
  code: 'M7 6L3 10l4 4M13 6l4 4-4 4',
  file: 'M5 3h6.5L15 6.5V17H5zM11.5 3v3.5H15',
  log: 'M4 5h12M4 10h12M4 15h8',
  sound: 'M4 8v4h3l4 3.5v-11L7 8zM13.5 7.5a3.6 3.6 0 010 5',
  mute: 'M4 8v4h3l4 3.5v-11L7 8zM14 8l3.5 4M17.5 8L14 12',
  theme: 'M10 3.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM10 3.5v13M10 7h5.2M10 10h6.3M10 13h5.2',
  search: 'M9 15A6 6 0 109 3a6 6 0 000 12zM13.5 13.5L17 17',
  target:
    'M10 16.5a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM10 12a2 2 0 100-4 2 2 0 000 4zM10 1.5v3M10 15.5v3M1.5 10h3M15.5 10h3',
  wrench: 'M12.6 3.4a4 4 0 00-4.9 5.2L3 13.3 6.7 17l4.7-4.7a4 4 0 005.2-4.9L14 10l-2.6-.9L10.5 6z',
  menu: 'M3.5 6h13M3.5 10h13M3.5 14h13',
  link: 'M11 4.5h4.5V9M15.5 4.5L9 11M13 11.5v4H4.5V7h4',
  clock: 'M10 16.5a6.5 6.5 0 100-13 6.5 6.5 0 000 13zM10 6.5V10l2.5 1.8',
  save: 'M4 4h9.5L16 6.5V16H4zM7 4v4h5V4M7 16v-4.5h6V16',
  split: 'M3.5 4h13v12h-13zM10 4v12',
  lock: 'M5 9h10v7.5H5zM7 9V6.5a3 3 0 016 0V9',
  folder: 'M3 5.5h5l1.5 2H17v8.5H3z',
  branch:
    'M6 6.5v7M6 6.5a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM6 16.9a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM14 8.3a1.7 1.7 0 100-3.4 1.7 1.7 0 000 3.4zM14 8.3c0 3-4 2.7-7.3 5.6',
  bars: 'M4 16.5V10M8 16.5V5M12 16.5V8M16 16.5v-4',
  layers: 'M10 3l7 3.7-7 3.8-7-3.8zM3 10.3l7 3.7 7-3.7M3 13.8l7 3.7 7-3.7',
};
export const icon = (n, size = 20) => {
  const s = h(
    'svg',
    {
      viewBox: '0 0 20 20',
      width: size,
      height: size,
      'aria-hidden': 'true',
      class: 'ico',
      fill: n === 'play' || n === 'stop' ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': n === 'play' ? 0 : 1.7,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    h('path', { d: I[n] }),
  );
  return s;
};

export function toast(text, kind = '') {
  let box = $('#toasts');
  if (!box) {
    box = h('div', { id: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(box);
  }
  const t = h('div', { class: `toast ${kind}` }, text);
  box.append(t);
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, 2600);
}
// Browsers hide the clipboard on pages without https, for example in a
// classroom network. The older way still works there.
export async function toClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* try the older way */
  }
  const back = document.activeElement;
  const t = h('textarea', {
    readonly: true,
    'aria-hidden': 'true',
    style: { position: 'fixed', top: '0', left: '0', opacity: '0' },
  });
  t.value = text;
  document.body.append(t);
  t.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    t.remove();
    back?.focus?.();
  }
}
export async function copy(text) {
  toast((await toClipboard(text)) ? 'Copied' : 'Copying is blocked here. Select the text instead.');
}

// ---- lesson text ----
// For a page of its own, where the title above is an <h1>.
export const pageMd = (src) => md(src).replace(/(<\/?)h([3-5])>/g, (_, a, n) => `${a}h${n - 1}>`);
// Light Markdown: paragraphs, headings, lists, tables, quotes, fences,
// **bold**, *emphasis*, `code` and [links](#a1).
export function md(src) {
  const lines = src.replace(/^\n+|\s+$/g, '').split('\n');
  const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => /^ */.exec(l)[0].length));
  const L = lines.map((l) => l.slice(pad));
  let i = 0;
  let out = '';
  const para = [];
  const flush = () => {
    if (para.length) {
      out += `<p>${inline(para.join(' '))}</p>`;
      para.length = 0;
    }
  };
  while (i < L.length) {
    const l = L[i];
    let m;
    if ((m = /^```(\S*)\s*(.*)$/.exec(l))) {
      flush();
      const body = [];
      i++;
      while (i < L.length && !/^```/.test(L[i])) body.push(L[i++]);
      i++;
      out += fence(m[1], body.join('\n'), m[2]);
      continue;
    }
    if (!l.trim()) {
      flush();
      i++;
      continue;
    }
    if ((m = /^(#{2,4}) (.*)$/.exec(l))) {
      flush();
      out += `<h${m[1].length + 1}>${inline(m[2])}</h${m[1].length + 1}>`;
      i++;
      continue;
    }
    if (/^> /.test(l)) {
      flush();
      const b = [];
      while (i < L.length && /^> ?/.test(L[i])) b.push(L[i++].replace(/^> ?/, ''));
      out += `<div class="note">${md(b.join('\n'))}</div>`;
      continue;
    }
    if (/^\|/.test(l)) {
      flush();
      const rows = [];
      while (i < L.length && /^\|/.test(L[i]))
        rows.push(
          L[i++]
            .slice(1, -1)
            .split('|')
            .map((c) => inline(c.trim())),
        );
      const [hd, , ...bd] = rows;
      out += `<div class="scroll"><table><thead><tr>${hd.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${bd.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      continue;
    }
    if (/^(- |\d+\. )/.test(l)) {
      flush();
      const ol = /^\d/.test(l);
      const from = ol ? parseInt(l, 10) : 1;
      const it = [];
      while (i < L.length && (/^(- |\d+\. )/.test(L[i]) || (/^ {2,}\S/.test(L[i]) && it.length))) {
        if (/^(- |\d+\. )/.test(L[i])) it.push(L[i].replace(/^(- |\d+\. )/, ''));
        else it[it.length - 1] += ` ${L[i].trim()}`;
        i++;
      }
      out += `<${ol ? `ol${from > 1 ? ` start="${from}"` : ''}` : 'ul'}>${it.map((x) => `<li>${inline(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`;
      continue;
    }
    para.push(l.trim());
    i++;
  }
  flush();
  return out;
}
// Options such as --once must not break after the dashes.
const nb = (t) => t.replace(/(^|[\s>])(--?[\w][\w-]*)/g, '$1<span class="nb">$2</span>');
// {{a2}} becomes a link to that level, with the number people see.
export const inline = (s) =>
  esc(s)
    .replace(
      /\{\{([a-z]\d)\}\}/g,
      (_, id) => `<a href="${linkTo(`#${id}`)}" title="${esc(titleOf(id))}">level ${code(id)}</a>`,
    )
    .replace(/`([^`]+)`/g, (_, c) => `<code>${nb(c)}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>')
    .replace(
      /\[([^\]]+)\]\(([^)\s]+)\)/g,
      (_, t, u) =>
        `<a href="${linkTo(u)}"${u.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${t}</a>`,
    );

function fence(lang, body, title) {
  return `<div class="code"${title ? ` data-title="${esc(title)}"` : ''}>${title ? `<div class="code-title">${esc(title)}</div>` : ''}<pre tabindex="0"><code>${paint(lang, body)}</code></pre></div>`;
}

const PY =
  /(#.*$)|("""[\s\S]*?"""|f?"(?:[^"\\\n]|\\.)*"|f?'(?:[^'\\\n]|\\.)*')|\b(def|class|return|if|elif|else|for|while|in|not|and|or|import|from|as|with|try|except|finally|raise|pass|None|True|False|lambda|yield|await|async|is|break|continue|assert)\b|\b(self|super|print|range|len|float|int|str|min|max|abs)\b|(@\w[\w.]*)|\b(\d[\d.]*)\b/gm;
const CPP =
  /(\/\/.*$)|("(?:[^"\\\n]|\\.)*")|\b(class|public|private|return|if|else|for|while|auto|const|void|int|using|namespace|new|true|false|include|std|this|template|struct|override)\b|\b(rclcpp|geometry_msgs|std_msgs|sensor_msgs|make_shared|bind)\b|(#\w+)|\b(\d[\d.]*\w*)\b/gm;
const SH =
  /(#.*$)|("(?:[^"\\]|\\.)*"|'[^']*')|(^\$ )|\b(ros2|colcon|source|cd|mkdir|export|cat|python3|rviz2)\b/gm;
const YML = /(#.*$)|("(?:[^"\\\n]|\\.)*")|(^[ \t-]*[\w./]+(?=:))|\b(true|false)\b|\b(\d[\d.]*)\b/gm;
const XML = /(<!--[\s\S]*?-->)|("(?:[^"]*)")|(<\/?[\w:-]+|\/?>)/gm;
export function paint(lang, src) {
  const T = {
    py: [PY, ['c', 's', 'k', 'b', 'd', 'n']],
    python: [PY, ['c', 's', 'k', 'b', 'd', 'n']],
    cpp: [CPP, ['c', 's', 'k', 'b', 'd', 'n']],
    sh: [SH, ['c', 's', 'm', 'k']],
    yaml: [YML, ['c', 's', 'k', 'b', 'n']],
    xml: [XML, ['c', 's', 'k']],
  }[lang];
  if (!T) return esc(src);
  let out = '';
  let at = 0;
  for (const m of src.matchAll(T[0])) {
    out += esc(src.slice(at, m.index));
    const g = m.slice(1).findIndex((x) => x !== undefined);
    out += `<i class="t-${T[1][g]}">${esc(m[0])}</i>`;
    at = m.index + m[0].length;
  }
  out += esc(src.slice(at));
  return lang === 'sh' ? nb(out) : out;
}

// Short sounds made on the spot: a click when a task passes, a snap for a part.
let ac = null;
export function sound(kind, on = true) {
  if (!on) return;
  try {
    ac ??= new AudioContext();
    const t = ac.currentTime;
    const g = ac.createGain();
    g.connect(ac.destination);
    const hit = (f, at, len, vol, type = 'triangle') => {
      const o = ac.createOscillator();
      const e = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t + at);
      o.frequency.exponentialRampToValueAtTime(f * 0.55, t + at + len);
      e.gain.setValueAtTime(vol, t + at);
      e.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(e);
      e.connect(g);
      o.start(t + at);
      o.stop(t + at + len);
    };
    if (kind === 'tick') {
      hit(1500, 0, 0.05, 0.07);
      hit(2300, 0.012, 0.03, 0.04, 'square');
    } else if (kind === 'snap') {
      hit(420, 0, 0.07, 0.16, 'square');
      hit(1900, 0.02, 0.05, 0.1);
      hit(240, 0.05, 0.16, 0.13);
      hit(880, 0.16, 0.22, 0.05, 'sine');
      hit(1320, 0.24, 0.3, 0.05, 'sine');
    } else if (kind === 'no') hit(190, 0, 0.12, 0.05, 'sawtooth');
  } catch {
    /* sound is optional */
  }
}

/** Reuse the input handler, including filtered groups and keyboard selection. */
export function clearSearch(input) {
  return h(
    'button',
    {
      class: 'mini',
      type: 'button',
      onclick: () => {
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.focus();
      },
    },
    'Clear search',
  );
}
