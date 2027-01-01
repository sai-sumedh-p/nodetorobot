import { emptyView } from './view-help.js';
// The live computation graph: nodes, topics, and a dot for every message.
import { h, icon } from './dom.js';
import { cmp, qosClash } from '../engine/graph.js';

const HIDE = new Set(['/rosout', '/parameter_events', '/clock']);
let ruler = null;
const width = (s, font) => {
  ruler ??= document.createElement('canvas').getContext('2d');
  ruler.font = font;
  return ruler.measureText(s).width;
};
/** What stands at a connection that cannot work, by the policy that does not fit. */
const WHY = {
  RELIABILITY: 'asks for reliable, gets best effort',
  DURABILITY: 'asks for old messages, gets only new ones',
  DEADLINE: 'wants messages more often than promised',
  LIVELINESS: 'wants another sign of life',
};
const FONT = '650 15px "M PLUS 1", system-ui, sans-serif';

const WHY_FONT = '650 12.5px "M PLUS 1", system-ui, sans-serif';
/** How far along a line a message gets that nobody on the other side may take. */
const STOP = 0.62;
/** The point on a curve, t from 0 to 1. */
const at = ([p0, p1, p2, p3], t) => {
  const u = 1 - t;
  return [0, 1].map((i) => u ** 3 * p0[i] + 3 * u * u * t * p1[i] + 3 * u * t * t * p2[i] + t ** 3 * p3[i]);
};

export class GraphView {
  constructor(el, sys, { net = null, all = false, onPick = null, compact = false, explain = true } = {}) {
    this.el = el;
    this.sys = sys;
    this.net = net || { domain: 0, host: 'laptop', range: 'SUBNET', rmw: 'dds', secure: null };
    this.all = all;
    this.onPick = onPick;
    this.compact = compact;
    this.explain = explain; // false in exercises where finding the reason is the task
    this.dots = [];
    this.flashes = [];
    this.lit = new Map();
    this.svg = h('svg', {
      class: 'graph-svg',
      role: 'group',
      'aria-label': 'Live graph of nodes and topics',
    });
    this.canvas = h('canvas', { class: 'graph-dots', 'aria-hidden': 'true' });
    this.empty = h(
      'div',
      { class: 'graph-empty' },
      emptyView(el, 'No nodes are running. Start a node to see its topics here.'),
    );
    el.classList.add('graph');
    el.append(this.svg, this.canvas, this.empty);
    this.off = [
      sys.on('change', () => {
        this.dirty = true;
      }),
      sys.on('pub', (p) => this.pulse(p)),
      sys.on('call', (e) => this.flash(e.client.node, e.server.node, e.server.name, 'service')),
      sys.on('action', (e) => {
        if (e.phase !== 'feedback') this.flash(e.client.node, e.server.node, e.server.name, 'action');
      }),
    ];
    this.ro = new ResizeObserver(() => {
      this.dirty = true;
    });
    this.ro.observe(el);
    this.dirty = true;
    this.z = { k: 1, x: 0, y: 0 };
    if (!compact) this.controls();
  }

  // The whole graph fits by default. Wheel or buttons zoom in, dragging moves it.
  controls() {
    const { z, el } = this;
    const zoom = (f, cx = el.clientWidth / 2, cy = el.clientHeight / 2) => {
      const k = Math.min(6, Math.max(1, z.k * f));
      const r = k / z.k;
      z.x = cx - (cx - z.x) * r;
      z.y = cy - (cy - z.y) * r;
      z.k = k;
      if (k === 1) z.x = z.y = 0;
      this.place();
    };
    const b = (label, ic, f) =>
      h('button', { type: 'button', 'aria-label': label, title: label, onclick: f }, icon(ic, 16));
    this.tools = h(
      'div',
      { class: 'seg graph-zoom' },
      b('Zoom out', 'minus', () => zoom(1 / 1.4)),
      b('Zoom in', 'plus', () => zoom(1.4)),
    );
    el.append(this.tools);
    this.svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const r = el.getBoundingClientRect();
        zoom(Math.exp(-e.deltaY * 0.0016), e.clientX - r.left, e.clientY - r.top);
      },
      { passive: false },
    );
    let p = null;
    let far = false;
    this.svg.addEventListener('pointerdown', (e) => {
      p = [e.clientX, e.clientY];
      far = false;
    });
    this.svg.addEventListener('pointermove', (e) => {
      if (!p || z.k === 1) return;
      const dx = e.clientX - p[0];
      const dy = e.clientY - p[1];
      if (!far && Math.hypot(dx, dy) < 4) return;
      if (!far) {
        far = true;
        this.svg.setPointerCapture(e.pointerId);
      }
      z.x += dx;
      z.y += dy;
      p = [e.clientX, e.clientY];
      this.place();
    });
    const up = () => {
      p = null;
    };
    this.svg.addEventListener('pointerup', up);
    this.svg.addEventListener('pointercancel', up);
    this.svg.addEventListener(
      'click',
      (e) => {
        if (far) {
          e.stopPropagation();
          far = false;
        }
      },
      true,
    );
  }
  place() {
    if (!this.fit) return;
    const { z } = this;
    const [k, x, y] = this.fit;
    this.k = k * z.k;
    this.ox = z.x + x * z.k;
    this.oy = z.y + y * z.k;
    this.root?.setAttribute('transform', `translate(${this.ox} ${this.oy}) scale(${this.k})`);
    this.svg.style.cursor = z.k > 1 ? 'grab' : '';
  }

  build() {
    const g = this.sys.graph;
    const nodes = g.visibleNodes(this.net);
    const V = new Map();
    const E = [];
    const names = new Map();
    for (const n of nodes) {
      const k = `n${n.fq}`;
      if (names.has(k)) {
        names.get(k).push(n);
        continue;
      }
      names.set(k, [n]);
      V.set(k, { k, kind: 'node', label: n.fq, ns: [n] });
    }
    for (const t of g.visibleTopics(this.net)) {
      if (!this.all && HIDE.has(t.name)) continue;
      const { pubs, subs } = g.endpoints(t.name, this.net);
      const p = pubs.filter((e) => !e.node.hidden);
      const s = subs.filter((e) => !e.node.hidden);
      if (!p.length && !s.length) continue;
      if (!this.all && t.name.endsWith('/transition_event') && !s.length) continue;
      const k = `t${t.name}`;
      V.set(k, { k, kind: 'topic', label: t.name, type: t.types[0], np: p.length, ns: s.length });
      for (const e of p) E.push([`n${e.node.fq}`, k, 'pub']);
      for (const e of s) {
        // Both sides are there, but their quality of service does not fit.
        const no =
          this.explain &&
          !p.some((x) => x.matched.has(e)) &&
          p.map((x) => qosClash(x.qos, e.qos)).find(Boolean);
        E.push([k, `n${e.node.fq}`, 'sub', no || null]);
      }
    }
    // Longest-path layers, ignoring edges that would close a loop.
    const out = new Map();
    for (const [a, b] of E) {
      if (!out.has(a)) out.set(a, []);
      out.get(a).push(b);
    }
    const state = new Map();
    const skip = new Set();
    const dfs = (v) => {
      state.set(v, 1);
      for (const w of out.get(v) || []) {
        if (state.get(w) === 1) skip.add(`${v}>${w}`);
        else if (!state.has(w)) dfs(w);
      }
      state.set(v, 2);
    };
    const indeg = new Map([...V.keys()].map((k) => [k, 0]));
    for (const [, b] of E) indeg.set(b, indeg.get(b) + 1);
    [...V.keys()]
      .sort((a, b) => indeg.get(a) - indeg.get(b) || cmp(a, b))
      .forEach((v) => {
        if (!state.has(v)) dfs(v);
      });
    const rank = new Map([...V.keys()].map((k) => [k, 0]));
    for (let i = 0; i < V.size; i++) {
      let ch = false;
      for (const [a, b] of E)
        if (!skip.has(`${a}>${b}`) && rank.get(b) < rank.get(a) + 1) {
          rank.set(b, rank.get(a) + 1);
          ch = true;
        }
      if (!ch) break;
    }
    // Sources sit right before what they feed.
    for (const [k, v] of V) {
      const o = (out.get(k) || []).filter((w) => !skip.has(`${k}>${w}`));
      if (v.kind === 'topic' && !indeg.get(k) && o.length)
        rank.set(k, Math.max(0, Math.min(...o.map((w) => rank.get(w))) - 1));
      if (v.kind === 'topic' && !indeg.get(k) && rank.get(k) === 0 && o.some((w) => rank.get(w) === 0))
        for (const w of V.keys()) void w;
    }
    const cols = [];
    for (const [k, r] of rank) (cols[r] ??= []).push(k);
    const layers = cols.filter(Boolean);
    const pos = new Map();
    layers.forEach((l) => l.sort((a, b) => cmp(a.slice(1), b.slice(1))).forEach((k, i) => pos.set(k, i)));
    const near = new Map();
    for (const [a, b] of E) {
      (near.get(a) || near.set(a, []).get(a)).push(b);
      (near.get(b) || near.set(b, []).get(b)).push(a);
    }
    for (let it = 0; it < 6; it++)
      for (const l of it % 2 ? [...layers].reverse() : layers) {
        const w = new Map(
          l.map((k) => {
            const m = near.get(k) || [];
            return [
              k,
              m.length
                ? m.reduce(
                    (s, x) => s + pos.get(x) / Math.max(1, layers.find((q) => q.includes(x)).length),
                    0,
                  ) / m.length
                : pos.get(k) / l.length,
            ];
          }),
        );
        l.sort((a, b) => w.get(a) - w.get(b));
        l.forEach((k, i) => pos.set(k, i));
      }
    const GY = this.compact ? 52 : 62;
    let x = 0;
    let H = 0;
    for (const l of layers) H = Math.max(H, l.length * GY);
    const wide = layers.map((l) =>
      Math.max(
        ...l.map((k) => {
          const v = V.get(k);
          v.w = width(v.label, FONT) + (v.kind === 'node' ? 34 : 26);
          v.h = v.kind === 'node' ? 40 : 30;
          return v.w;
        }),
      ),
    );
    // In a narrow pane the arrows get shorter before the names get smaller.
    const free =
      (this.el.clientWidth - 52 - wide.reduce((n, w) => n + w, 0)) / Math.max(1, layers.length - 1);
    const GX = Math.max(this.compact ? 40 : 34, Math.min(this.compact ? 54 : 70, free));
    for (const l of layers) {
      const w = wide[layers.indexOf(l)];
      l.forEach((k, i) => {
        const v = V.get(k);
        v.x = x + w / 2;
        v.y = (H - l.length * GY) / 2 + (i + 0.5) * GY;
      });
      x += w + GX;
    }
    this.V = V;
    this.E = E.map(([a, b, kind, no = null]) => ({
      a,
      b,
      kind,
      no,
      back: skip.has(`${a}>${b}`),
      key: `${a}>${b}`,
    }));
    this.size = [Math.max(1, x - GX), Math.max(1, H)];
    this.empty.hidden = V.size > 0;
    if (this.tools) this.tools.hidden = V.size < 2;
    this.paint();
  }

  curve(e) {
    const a = this.V.get(e.a);
    const b = this.V.get(e.b);
    if (e.back || b.x <= a.x) {
      const s = a.y <= b.y ? 1 : -1;
      const y = Math.max(a.y, b.y) + 40;
      return [
        [a.x, a.y + a.h / 2],
        [a.x + 10, y + 22 * s],
        [b.x - 10, y + 22 * s],
        [b.x, b.y + b.h / 2],
      ];
    }
    const x0 = a.x + a.w / 2;
    const x1 = b.x - b.w / 2;
    const m = (x1 - x0) * 0.5;
    return [
      [x0, a.y],
      [x0 + m, a.y],
      [x1 - m, b.y],
      [x1, b.y],
    ];
  }

  paint() {
    const W = this.el.clientWidth;
    const H = this.el.clientHeight;
    if (!W || !H) return;
    const pad = 26;
    const [w, hh] = this.size;
    const k = Math.min(1.15, (W - pad * 2) / w, (H - pad * 2) / hh);
    this.fit = [k, (W - w * k) / 2, (H - hh * k) / 2];
    this.svg.replaceChildren();
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const root = (this.root = h('g', {}));
    this.place();
    this.edges = new Map();
    for (const e of this.E) {
      const c = this.curve(e);
      e.c = c;
      const p = h('path', {
        d: `M${c[0]}C${c[1]} ${c[2]} ${c[3]}`,
        class: `edge ${e.kind}${e.no ? ' blocked' : ''}`,
      });
      this.edges.set(e.key, p);
      root.append(p);
      const [x, y] = c[3];
      const [cx, cy] = c[2];
      const a = Math.atan2(y - cy, x - cx);
      root.append(
        h('path', {
          class: 'tip',
          d: `M${x} ${y}L${x - 9 * Math.cos(a - 0.42)} ${y - 9 * Math.sin(a - 0.42)}L${x - 9 * Math.cos(a + 0.42)} ${y - 9 * Math.sin(a + 0.42)}Z`,
        }),
      );
    }
    this.boxes = new Map();
    for (const v of this.V.values()) {
      const g = h(
        'g',
        {
          class: `v ${v.kind}`,
          transform: `translate(${v.x - v.w / 2} ${v.y - v.h / 2})`,
          tabindex: this.onPick ? 0 : null,
          role: this.onPick ? 'button' : null,
          'aria-label': `${v.kind} ${v.label}`,
        },
        h('rect', { width: v.w, height: v.h, rx: v.kind === 'node' ? 20 : 6 }),
        h('text', { x: v.w / 2, y: v.h / 2 + 5, 'text-anchor': 'middle' }, v.label),
      );
      if (this.onPick) {
        g.addEventListener('click', () => this.onPick(v));
        g.addEventListener('keydown', (e) => e.key === 'Enter' && this.onPick(v));
      }
      this.boxes.set(v.k, g);
      root.append(g);
    }
    for (const e of this.E.filter((x) => x.no)) {
      const [x, y] = at(e.c, STOP);
      const text = WHY[e.no] || e.no.toLowerCase();
      const w = width(text, WHY_FONT) + 18;
      root.append(
        h('path', { class: 'stop', d: `M${x} ${y - 11}V${y + 11}` }),
        h('rect', { class: 'why', x: x - w / 2, y: y - 51, width: w, height: 23, rx: 7 }),
        h('text', { class: 'why', x, y: y - 35, 'text-anchor': 'middle' }, text),
      );
    }
    this.svg.append(root);
    const d = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = W * d;
    this.canvas.height = H * d;
    this.d = d;
    this.W = W;
    this.H = H;
    const cs = getComputedStyle(this.el);
    this.dotColor = cs.getPropertyValue('--dot').trim() || '#ffc21a';
  }

  pulse(p) {
    if (!this.V || p.node.hidden) return;
    const now = performance.now();
    const go = (key) => {
      const last = this.lit.get(key) || 0;
      if (now - last < 70) return;
      this.lit.set(key, now);
      const e = this.E.find((x) => x.key === key);
      if (e) this.dots.push({ e, t: now });
    };
    go(`n${p.node.fq}>t${p.topic}`);
    setTimeout(() => {
      if (this.V)
        for (const s of p.matched)
          if (!s.node.hidden) {
            const k = `t${p.topic}>n${s.node.fq}`;
            const last = this.lit.get(k) || 0;
            const n = performance.now();
            if (n - last >= 70) {
              this.lit.set(k, n);
              const e = this.E.find((x) => x.key === k);
              if (e) this.dots.push({ e, t: n });
            }
          }
      for (const e of this.E || [])
        if (e.no && e.a === `t${p.topic}` && performance.now() - (this.lit.get(e.key) || 0) >= 220) {
          this.lit.set(e.key, performance.now());
          this.dots.push({ e, t: performance.now(), back: true });
        }
    }, 330);
  }
  flash(a, b, name, kind) {
    const f = this.flashes.find((x) => x.a === a.fq && x.b === b.fq && x.name === name);
    if (f) f.t = performance.now();
    else this.flashes.push({ a: a.fq, b: b.fq, hidden: a.hidden, name, kind, t: performance.now() });
  }

  frame() {
    if (this.dirty && performance.now() - (this.built || 0) > 120) {
      this.dirty = false;
      this.built = performance.now();
      this.build();
    }
    if (!this.V || !this.W) return;
    const c = this.canvas.getContext('2d');
    const now = performance.now();
    c.setTransform(this.d, 0, 0, this.d, 0, 0);
    c.clearRect(0, 0, this.W, this.H);
    c.translate(this.ox, this.oy);
    c.scale(this.k, this.k);
    this.dots = this.dots.filter((q) => now - q.t < (q.back ? 900 : 460) && q.e.c);
    c.fillStyle = this.dotColor;
    for (const q of this.dots) {
      const t = (now - q.t) / 460;
      let [x, y] = at(q.e.c, q.back ? Math.min(t * 0.9, STOP) : t);
      if (q.back) {
        // It hits the bar, bounces back and falls.
        const after = Math.max(0, t - STOP / 0.9);
        x -= after * 26 * Math.sign(q.e.c[3][0] - q.e.c[0][0] || 1);
        y += after * after * 58 - after * 16;
        c.globalAlpha = Math.max(0, 1 - after * 0.95);
        c.fillStyle = after ? '#ff6b57' : this.dotColor;
      }
      c.beginPath();
      c.arc(x, y, 5, 0, 7);
      c.fill();
      c.globalAlpha = 1;
      c.fillStyle = this.dotColor;
    }
    this.flashes = this.flashes.filter((f) => now - f.t < 2200);
    for (const f of this.flashes) {
      const b = this.V.get(`n${f.b}`);
      if (!b) continue;
      const a = this.V.get(`n${f.a}`) || { x: b.x - b.w / 2 - 70, y: b.y - 46, w: 0, h: 0, ghost: true };
      const al = Math.min(1, (2200 - (now - f.t)) / 700);
      c.globalAlpha = al;
      c.strokeStyle = f.kind === 'action' ? '#ff8a3d' : '#5fd0c4';
      c.fillStyle = c.strokeStyle;
      c.lineWidth = 2.4;
      c.setLineDash([7, 6]);
      c.lineDashOffset = -(now / 40) % 13;
      const my = Math.min(a.y, b.y) - 34;
      c.beginPath();
      c.moveTo(a.x, a.y - a.h / 2);
      c.quadraticCurveTo((a.x + b.x) / 2, my, b.x, b.y - b.h / 2);
      c.stroke();
      c.setLineDash([]);
      c.font = '650 13.5px "M PLUS 1", system-ui';
      c.textAlign = 'center';
      c.fillText(`${f.kind} ${f.name}`, (a.x + b.x) / 2, my + 12);
      if (a.ghost) c.fillText('your command', a.x, a.y - 6);
      c.globalAlpha = 1;
    }
  }
  destroy() {
    this.off.forEach((f) => f());
    this.ro.disconnect();
    this.el.replaceChildren();
  }
}
