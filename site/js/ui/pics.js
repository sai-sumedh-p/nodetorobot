// Pictures for explanations, in the style of a kit's instruction sheet: thick
// outlines, flat plastic colours, and dots that travel like messages do.
// A picture is written as text, one shape per line:
//   size 560x240
//   node cam 20,80 150x64 "Camera" yellow "reads pictures"
//   topic img 230,96 130 "/image"
//   line cam img "label" dots=2 time=1.6 dash both back color=red bend=20
//   text 20,40 "Words" size=17 anchor=middle bold mute color=red
//   icon robot 40,40 60 yellow
//   axes 100,100 50 0.3 "laser"
//   box 10,10 100x60 blue          (a plain shape: box, disc)
//   path "M0 0 L10 10" color=red width=3 dash arrow fill=blue
//   curve 20,20 300x120 color=blue "0,0 0.2,0.9 0.5,1.1 1,1"
import { h } from './dom.js';

const INK = 'var(--pic-ink)';
export const COLORS = {
  yellow: '#ffc21a',
  red: '#e03018',
  blue: '#3f6bf0',
  ivory: '#efe9dc',
  teal: '#12a594',
  dark: '#33363c',
  orange: '#ff6a0f',
  pink: '#ee5f97',
  lime: '#a9d62f',
  violet: '#7a4fe0',
  steel: '#8aa0b4',
  sky: '#45b0ee',
  white: '#ffffff',
  none: 'none',
};
const ON = { red: '#ffffff', blue: '#ffffff', dark: '#ffffff', violet: '#ffffff' };
const col = (c) => COLORS[c] || c || COLORS.white;
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const words = (s) => {
  const out = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
  let m;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? { q: m[1].replace(/\\"/g, '"') } : { w: m[2] });
  return out;
};
const pair = (s, by) => s.split(by).map(Number);

const ICONS = {
  robot: (c) => [
    h('rect', { x: 10, y: 34, width: 80, height: 52, rx: 16, fill: c }),
    h('rect', { x: 20, y: 44, width: 60, height: 30, rx: 12, fill: '#ffffff' }),
    h('circle', { cx: 37, cy: 59, r: 8, fill: '#1a1712', stroke: 'none' }),
    h('circle', { cx: 63, cy: 59, r: 8, fill: '#1a1712', stroke: 'none' }),
    h('path', { d: 'M50 34V16', fill: 'none' }),
    h('circle', { cx: 50, cy: 12, r: 6, fill: c }),
  ],
  laptop: (c) => [
    h('rect', { x: 18, y: 20, width: 64, height: 44, rx: 6, fill: c }),
    h('path', { d: 'M8 78h84l-8-14H16z', fill: '#ffffff' }),
    h('path', { d: 'M30 34l8 7-8 7M44 50h14', fill: 'none' }),
  ],
  lidar: (c) => [
    h('rect', { x: 24, y: 56, width: 52, height: 24, rx: 8, fill: c }),
    h('rect', { x: 32, y: 30, width: 36, height: 28, rx: 9, fill: '#33363c' }),
    h('path', { d: 'M8 44h14M78 44h14M14 22l10 8M86 22l-10 8', fill: 'none' }),
  ],
  camera: (c) => [
    h('rect', { x: 10, y: 32, width: 80, height: 48, rx: 10, fill: c }),
    h('circle', { cx: 50, cy: 56, r: 15, fill: '#ffffff' }),
    h('circle', { cx: 50, cy: 56, r: 6, fill: '#1a1712', stroke: 'none' }),
    h('path', { d: 'M34 32l6-11h20l6 11', fill: c }),
  ],
  wheel: (c) => [
    h('circle', { cx: 50, cy: 50, r: 36, fill: c }),
    h('circle', { cx: 50, cy: 50, r: 15, fill: '#ffffff' }),
    h('path', { d: 'M50 14v14M50 72v14M14 50h14M72 50h14', fill: 'none' }),
  ],
  person: (c) => [
    h('circle', { cx: 50, cy: 28, r: 15, fill: c }),
    h('path', { d: 'M20 86c0-26 12-36 30-36s30 10 30 36z', fill: c }),
  ],
  disk: (c) => [
    h('path', { d: 'M18 24v52c0 8 14 14 32 14s32-6 32-14V24', fill: c }),
    h('ellipse', { cx: 50, cy: 24, rx: 32, ry: 13, fill: '#ffffff' }),
  ],
  clock: (c) => [
    h('circle', { cx: 50, cy: 50, r: 36, fill: c }),
    h('path', { d: 'M50 28v24l15 10', fill: 'none' }),
  ],
  lock: (c) => [
    h('rect', { x: 20, y: 44, width: 60, height: 42, rx: 9, fill: c }),
    h('path', { d: 'M32 44V32a18 18 0 0136 0v12', fill: 'none' }),
    h('circle', { cx: 50, cy: 64, r: 5, fill: '#1a1712', stroke: 'none' }),
  ],
  arm: (c) => [
    h('rect', { x: 14, y: 74, width: 44, height: 14, rx: 5, fill: c }),
    h('path', { d: 'M36 74L30 42l34-20', fill: 'none', 'stroke-width': 13 }),
    h('path', { d: 'M36 74L30 42l34-20', fill: 'none', stroke: c, 'stroke-width': 7 }),
    h('circle', { cx: 30, cy: 42, r: 8, fill: '#ffffff' }),
    h('path', { d: 'M64 22l16-8M64 22l14 10', fill: 'none' }),
  ],
  file: (c) => [
    h('path', { d: 'M24 12h34l20 20v56H24z', fill: c }),
    h('path', { d: 'M58 12v20h20', fill: '#ffffff' }),
    h('path', { d: 'M36 50h28M36 64h28', fill: 'none' }),
  ],
  folder: (c) => [h('path', { d: 'M10 28h28l8 10h44v44H10z', fill: c })],
  box: (c) => [
    h('path', { d: 'M50 12l36 18v40L50 88 14 70V30z', fill: c }),
    h('path', { d: 'M14 30l36 18 36-18M50 48v40', fill: 'none' }),
  ],
  gear: (c) => [
    h('path', {
      d: 'M50 12l6 13 14-5 1 15 14 5-7 12 9 12-14 5 0 15-15-3-8 13-8-13-15 3 0-15-14-5 9-12-7-12 14-5 1-15 14 5z',
      fill: c,
    }),
    h('circle', { cx: 50, cy: 50, r: 12, fill: '#ffffff' }),
  ],
  chip: (c) => [
    h('rect', { x: 24, y: 24, width: 52, height: 52, rx: 7, fill: c }),
    h('path', {
      d: 'M36 24V12M50 24V12M64 24V12M36 88V76M50 88V76M64 88V76M24 36H12M24 50H12M24 64H12M88 36H76M88 50H76M88 64H76',
      fill: 'none',
    }),
  ],
  cloud: (c) => [h('path', { d: 'M28 76a18 18 0 01-2-36 24 24 0 0146-6 21 21 0 012 42z', fill: c })],
  phone: (c) => [
    h('rect', { x: 28, y: 10, width: 44, height: 80, rx: 10, fill: c }),
    h('path', { d: 'M44 80h12', fill: 'none' }),
  ],
};

// Dots that travel cost something in every frame, so they stop while nobody can see them.
let watcher = null;
function onlyWhenSeen(pic) {
  if (!globalThis.IntersectionObserver || !pic.pauseAnimations) return;
  watcher ??= new IntersectionObserver(
    (list) => {
      for (const { target, isIntersecting } of list)
        if (isIntersecting) target.unpauseAnimations();
        else target.pauseAnimations();
    },
    { rootMargin: '120px' },
  );
  watcher.observe(pic);
}
export function picture(src, label = '') {
  const lines = src
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let W = 560;
  let H = 240;
  const at = new Map();
  const under = [];
  const body = [];
  const over = [];
  let n = 0;
  const quiet = still();
  const uid = `p${(picture.n = (picture.n || 0) + 1)}`;
  for (const l of lines) {
    const w = words(l);
    const k = w.shift().w;
    const q = w.filter((x) => x.q !== undefined).map((x) => x.q);
    const o = {};
    const a = [];
    for (const x of w)
      if (x.w) {
        const m = /^([a-z]+)=(.*)$/.exec(x.w);
        if (m) o[m[1]] = m[2];
        else a.push(x.w);
      }
    if (k === 'size') {
      [W, H] = pair(a[0], 'x');
      continue;
    }
    if (k === 'node') {
      const [id, p, s, c = 'white'] = a;
      const [x, y] = pair(p, ',');
      const [bw, bh] = pair(s, 'x');
      at.set(id, { x, y, w: bw, h: bh });
      const ink = ON[c] || '#1a1712';
      body.push(
        h(
          'g',
          {},
          h('rect', { x, y, width: bw, height: bh, rx: 12, fill: col(c) }),
          label2(q[0] || '', q[1], x + bw / 2, y + bh / 2, ink, o.size),
        ),
      );
    } else if (k === 'topic') {
      const [id, p, wd, c = 'dark'] = a;
      const [x, y] = pair(p, ',');
      const bw = Number(wd);
      at.set(id, { x, y, w: bw, h: 34 });
      body.push(
        h(
          'g',
          {},
          h('rect', { x, y, width: bw, height: 34, rx: 17, fill: col(c) }),
          h(
            'text',
            {
              x: x + bw / 2,
              y: y + 22.5,
              'text-anchor': 'middle',
              class: 'mono',
              fill: ON[c] || '#1a1712',
              stroke: 'none',
              'font-size': o.size || 15.5,
            },
            q[0] || '',
          ),
        ),
      );
    } else if (k === 'line') {
      const [A, B] = [a[0], a[1]].map(
        (id) =>
          at.get(id) ||
          (() => {
            const [x, y] = pair(id, ',');
            return { x, y, w: 0, h: 0 };
          })(),
      );
      const c1 = mid(A);
      const c2 = mid(B);
      const bend = Number(o.bend || 0);
      const m = {
        x: (c1.x + c2.x) / 2 + (bend * (c2.y - c1.y)) / (Math.hypot(c2.x - c1.x, c2.y - c1.y) || 1),
        y: (c1.y + c2.y) / 2 - (bend * (c2.x - c1.x)) / (Math.hypot(c2.x - c1.x, c2.y - c1.y) || 1),
      };
      const s = edge(A, bend ? m : c2, a.includes('both') ? 13 : 5);
      const e = edge(B, bend ? m : c1, 13);
      const d = bend
        ? `M${f(s.x)} ${f(s.y)}Q${f(m.x)} ${f(m.y)} ${f(e.x)} ${f(e.y)}`
        : `M${f(s.x)} ${f(s.y)}L${f(e.x)} ${f(e.y)}`;
      const id = `${uid}l${n++}`;
      const c = o.color ? col(o.color) : INK;
      under.push(
        h('path', {
          id,
          d,
          fill: 'none',
          stroke: c,
          'stroke-width': o.width || 3,
          'stroke-dasharray': a.includes('dash') ? '3 9' : null,
          'marker-end': `url(#${uid}a)`,
          'marker-start': a.includes('both') ? `url(#${uid}a)` : null,
        }),
      );
      const dots = Number(o.dots || 0);
      const time = Number(o.time || 1.8);
      const ball = (extra) =>
        h('circle', { r: 6.5, fill: col(o.dot || 'yellow'), stroke: INK, 'stroke-width': 2.5, ...extra });
      // With reduced motion the messages stand still, but they stay in the picture.
      if (quiet)
        for (let i = 0; i < dots; i++) {
          const t = (i + 0.6) / (dots + 0.25);
          const u = 1 - t;
          const P = bend
            ? [u * u * s.x + 2 * u * t * m.x + t * t * e.x, u * u * s.y + 2 * u * t * m.y + t * t * e.y]
            : [s.x + (e.x - s.x) * t, s.y + (e.y - s.y) * t];
          under.push(ball({ cx: f(P[0]), cy: f(P[1]) }));
        }
      else
        for (let i = 0; i < dots; i++)
          for (const back of a.includes('both') ? [0, 1] : [a.includes('back') ? 1 : 0]) {
            const dot = ball({});
            dot.append(
              anim('animateMotion', {
                dur: `${time}s`,
                begin: `${-(i / dots) * time - back * 0.4}s`,
                repeatCount: 'indefinite',
                path: d,
                keyPoints: back ? '1;0' : '0;1',
                keyTimes: '0;1',
                calcMode: 'linear',
              }),
            );
            under.push(dot);
          }
      if (q[0]) {
        const lx = bend ? (s.x + 2 * m.x + e.x) / 4 : (s.x + e.x) / 2;
        const ly =
          (bend ? (s.y + 2 * m.y + e.y) / 4 : (s.y + e.y) / 2) +
          Number(o.dy || (Math.abs(e.y - s.y) > Math.abs(e.x - s.x) ? 5 : -13));
        over.push(
          tx(lx + Number(o.dx || 0), ly, q[0], {
            size: o.size || 15,
            anchor: o.anchor || 'middle',
            bold: true,
          }),
        );
      }
    } else if (k === 'text') {
      const [x, y] = pair(a[0], ',');
      over.push(
        tx(x, y, q[0], {
          size: o.size || 16,
          anchor: o.anchor || 'start',
          bold: a.includes('bold'),
          mute: a.includes('mute'),
          mono: a.includes('mono'),
          color: o.color,
        }),
      );
    } else if (k === 'icon') {
      const [name, p, s, c = 'yellow'] = a;
      const [x, y] = pair(p, ',');
      const z = Number(s) / 100;
      if (o.id) at.set(o.id, { x, y, w: Number(s), h: Number(s) });
      body.push(
        h(
          'g',
          { transform: `translate(${x} ${y}) scale(${z})`, 'stroke-width': 3 / z },
          ICONS[name]?.(col(c)) || [],
        ),
      );
    } else if (k === 'axes') {
      const [p, s, r = '0'] = a;
      const [x, y] = pair(p, ',');
      const t = Number(r);
      const L = Number(s);
      const X = [x + Math.cos(t) * L, y - Math.sin(t) * L];
      const Y = [x - Math.sin(t) * L, y - Math.cos(t) * L];
      at.set(o.id || `ax${n++}`, { x: x - 6, y: y - 6, w: 12, h: 12 });
      body.push(
        h(
          'g',
          { 'stroke-width': 5 },
          h('path', { d: `M${x} ${y}L${f(X[0])} ${f(X[1])}`, stroke: '#e03018' }),
          h('path', { d: `M${x} ${y}L${f(Y[0])} ${f(Y[1])}`, stroke: '#12a05a' }),
          h('circle', { cx: x, cy: y, r: 6, fill: '#3f6bf0', stroke: INK, 'stroke-width': 2.5 }),
        ),
      );
      if (q[0])
        over.push(
          tx(x + Number(o.dx || 0), y + Number(o.dy || 26), q[0], { size: 15, anchor: 'middle', mono: true }),
        );
    } else if (k === 'box') {
      const [p, s, c = 'white'] = a;
      const [x, y] = pair(p, ',');
      const [bw, bh] = pair(s, 'x');
      if (o.id) at.set(o.id, { x, y, w: bw, h: bh });
      under.push(
        h('rect', {
          x,
          y,
          width: bw,
          height: bh,
          rx: o.r || 10,
          fill: col(c),
          'stroke-dasharray': a.includes('dash') ? '3 9' : null,
          'stroke-width': o.width || 3,
          opacity: o.alpha,
        }),
      );
    } else if (k === 'disc') {
      const [p, r, c = 'white'] = a;
      const [x, y] = pair(p, ',');
      if (o.id) at.set(o.id, { x: x - r, y: y - r, w: r * 2, h: r * 2 });
      body.push(h('circle', { cx: x, cy: y, r, fill: col(c), 'stroke-width': o.width || 3 }));
    } else if (k === 'path')
      body.push(
        h('path', {
          d: q[0],
          fill: o.fill ? col(o.fill) : 'none',
          stroke: o.color ? col(o.color) : INK,
          'stroke-width': o.width || 3,
          'stroke-dasharray': a.includes('dash') ? '3 9' : null,
          'marker-end': a.includes('arrow') ? `url(#${uid}a)` : null,
          opacity: o.alpha,
        }),
      );
    else if (k === 'curve') {
      const [p, s] = a;
      const [x, y] = pair(p, ',');
      const [cw, ch] = pair(s, 'x');
      const pts = q[0].split(' ').map((z) => pair(z, ','));
      const P = pts.map(([u, v]) => [x + u * cw, y + ch - v * ch]);
      let d = `M${f(P[0][0])} ${f(P[0][1])}`;
      for (let i = 0; i < P.length - 1; i++) {
        const p0 = P[i - 1] || P[i];
        const p1 = P[i];
        const p2 = P[i + 1];
        const p3 = P[i + 2] || p2;
        d += a.includes('sharp')
          ? `L${f(p2[0])} ${f(p2[1])}`
          : `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
      }
      body.push(
        h('path', {
          d,
          fill: 'none',
          stroke: col(o.color || 'blue'),
          'stroke-width': o.width || 4,
          'stroke-dasharray': a.includes('dash') ? '3 9' : null,
        }),
      );
    } else throw new Error(`Unknown picture line: ${l}`);
  }
  const pic = h(
    'svg',
    {
      viewBox: `0 0 ${W} ${H}`,
      class: 'pic',
      role: label ? 'img' : null,
      'aria-label': label || null,
      'aria-hidden': label ? null : 'true',
      style: { maxWidth: `${Math.round(W * 1.45)}px` },
      stroke: INK,
      'stroke-width': 3,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    },
    h(
      'defs',
      {},
      h(
        'marker',
        {
          id: `${uid}a`,
          viewBox: '0 0 12 12',
          refX: 5,
          refY: 6,
          markerWidth: 4.6,
          markerHeight: 4.6,
          orient: 'auto-start-reverse',
          markerUnits: 'strokeWidth',
        },
        h('path', {
          d: 'M1.5 1.5L10.5 6 1.5 10.5z',
          fill: 'context-stroke',
          stroke: 'context-stroke',
          'stroke-width': 1.5,
        }),
      ),
    ),
    under,
    body,
    over,
  );
  if (under.length && !quiet) onlyWhenSeen(pic);
  return pic;
}
const f = (x) => Math.round(x * 10) / 10;
const mid = (b) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
// Where a line towards `to` leaves box b, with a gap for the arrow head.
function edge(b, to, gap) {
  const c = mid(b);
  const dx = to.x - c.x;
  const dy = to.y - c.y;
  const l = Math.hypot(dx, dy) || 1;
  const k = b.w
    ? Math.min(b.w / 2 / Math.max(1e-6, Math.abs(dx)), b.h / 2 / Math.max(1e-6, Math.abs(dy)))
    : 0;
  return { x: c.x + dx * k + (dx / l) * gap, y: c.y + dy * k + (dy / l) * gap };
}
const anim = (tag, props) => {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(props)) e.setAttribute(k, v);
  return e;
};
const tx = (x, y, s, { size = 16, anchor = 'start', bold, mute, mono, color } = {}) =>
  h(
    'text',
    {
      x,
      y,
      'text-anchor': anchor,
      'font-size': size,
      class: `${mono ? 'mono' : ''}${bold ? ' bold' : ''}${mute ? ' mute' : ''}`,
      stroke: 'none',
      fill: color ? col(color) : null,
    },
    s.split('|').map((t, i) => h('tspan', { x, dy: i ? size * 1.28 : null }, t)),
  );
function label2(t, sub, x, y, fill, size = 17) {
  const L = t.split('|');
  const z = Number(size);
  const all = L.length * z * 1.18 + (sub ? 17 : 0);
  let v = y - all / 2 + z * 0.92;
  const out = L.map((s) => {
    const e = h(
      'text',
      { x, y: f(v), 'text-anchor': 'middle', 'font-size': z, class: 'bold', fill, stroke: 'none' },
      s,
    );
    v += z * 1.18;
    return e;
  });
  if (sub)
    out.push(
      h('text', { x, y: f(v + 0.5), 'text-anchor': 'middle', 'font-size': 14, fill, stroke: 'none' }, sub),
    );
  return out;
}
