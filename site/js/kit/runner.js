// Draws a moulded runner behind page content: a plastic frame around an
// element, cross bars, and parts hanging in the cells by their gates.
import * as T from '../../vendor/three.js';
import { trackOf } from '../content/tracks.js';
import { PARTS, partGeometry } from './parts.js';
import { light, painting, plastic, ratio, shoot, studio, warmUp } from './studio.js';

const U = 100; // pixels per unit
const BAR = 0.062;
const PAD = 26; // the canvas is larger than its element, so shadows are not cut off
const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');

function roundedRect(x0, y0, x1, y1, r) {
  const p = new T.CurvePath();
  const v = (x, y) => new T.Vector3(x, y, 0);
  const seg = (a, b) => p.add(new T.LineCurve3(a, b));
  const arc = (a, c, b) => p.add(new T.QuadraticBezierCurve3(a, c, b));
  seg(v(x0 + r, y0), v(x1 - r, y0));
  arc(v(x1 - r, y0), v(x1, y0), v(x1, y0 + r));
  seg(v(x1, y0 + r), v(x1, y1 - r));
  arc(v(x1, y1 - r), v(x1, y1), v(x1 - r, y1));
  seg(v(x1 - r, y1), v(x0 + r, y1));
  arc(v(x0 + r, y1), v(x0, y1), v(x0, y1 - r));
  seg(v(x0, y1 - r), v(x0, y0 + r));
  arc(v(x0, y0 + r), v(x0, y0), v(x0 + r, y0));
  return p;
}
const rod = (a, b, r, r2 = r) => {
  const d = new T.Vector3().subVectors(b, a);
  const g = new T.CylinderGeometry(r2, r, d.length(), 16, 1);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
};

/** The first picture waits for the graphics card, all others come at once. */
let warm = null;
export class Runner {
  // el: positioned element that holds the canvas. Cells are its descendants
  // with data-part; bars come from descendants with data-bar="top|bottom|left|right".
  constructor(el, { color, fitted = new Set(), ghosts = true, shade = 0.26, inset = 7, tints = false } = {}) {
    this.el = el;
    this.fitted = fitted;
    this.ghosts = ghosts;
    this.shade = shade;
    this.inset = inset;
    this.lifts = new Map();
    this.color = color;
    this.tints = tints;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'runner-canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    el.prepend(this.canvas);
    this.ro = new ResizeObserver(() => this.queue());
    this.ro.observe(el);
    // Far away frames give their picture back, so that a long page stays light.
    this.io = new IntersectionObserver(
      (es) => {
        this.seen = es.at(-1).isIntersecting;
        if (this.seen) {
          if (this.stale) this.queue();
        } else if (this.scene) {
          this.stale = true;
          this.canvas.width = this.canvas.height = 0;
          this.scene = null;
        }
      },
      { rootMargin: '700px' },
    );
    this.io.observe(el);
    el.addEventListener('pointerover', (e) => this.lift(e.target.closest?.('[data-part]')?.dataset.part));
    el.addEventListener('pointerleave', () => this.lift(null));
    el.addEventListener('focusin', (e) => this.lift(e.target.closest?.('[data-part]')?.dataset.part));
    el.addEventListener('focusout', () => this.lift(null));
    this.stale = true;
    this.queue();
  }

  queue() {
    this.stale = true;
    if (this.raf || !this.seen) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.build();
      if (this.scene) (warm ??= warmUp(this.scene, this.camera)).then(() => this.draw());
    });
  }
  setFitted(s) {
    this.fitted = s;
    this.queue();
  }
  destroy() {
    this.ro.disconnect();
    this.io.disconnect();
    cancelAnimationFrame(this.raf);
    this.canvas.remove();
  }

  build() {
    if (!studio()) return;
    this.stale = false;
    const own = this.el.getBoundingClientRect();
    if (!own.width || !own.height) return;
    const box = { left: own.left - PAD, top: own.top - PAD };
    const W = own.width + PAD * 2;
    const H = own.height + PAD * 2;
    this.W = W;
    this.H = H;
    const X = (px) => (px - W / 2) / U;
    const Y = (px) => (H / 2 - px) / U;
    const color = this.color || '#ffc21a';
    const s = (this.scene = new T.Scene());
    light(s, { size: Math.max(W, H) / U / 1.7, dir: [-3.2, 4.6, 9], power: 2.55, fill: 0.3, env: 0.26 });
    const mat = plastic(color);
    const add = (g, m = mat) => {
      const k = new T.Mesh(g, m);
      k.castShadow = k.receiveShadow = true;
      s.add(k);
      return k;
    };
    const ground = new T.Mesh(
      new T.PlaneGeometry(W / U + 2, H / U + 2),
      new T.ShadowMaterial({ opacity: this.shade, color: '#1a1408' }),
    );
    ground.position.z = -0.3;
    ground.receiveShadow = true;
    s.add(ground);
    const i = this.inset + PAD;
    const f = { x0: X(i), x1: X(W - i), y0: Y(H - i), y1: Y(i) };
    const r = Math.min(0.42, (f.x1 - f.x0) / 5);
    add(new T.TubeGeometry(roundedRect(f.x0, f.y0, f.x1, f.y1, r), Math.round((W + H) / 5), BAR, 12, true));
    const pin = (x, y) =>
      add(new T.CylinderGeometry(0.1, 0.1, 0.17, 20).rotateX(Math.PI / 2).translate(x, y, 0));
    const bars = { h: [f.y0, f.y1], v: [f.x0, f.x1] };
    for (const e of this.el.querySelectorAll('[data-bar]')) {
      const b = e.getBoundingClientRect();
      const L = b.left - box.left;
      const R = b.right - box.left;
      const t = b.top - box.top;
      const m = b.bottom - box.top;
      for (const side of e.dataset.bar.split(' ')) {
        if (side === 'top' || side === 'bottom') {
          const y = Y(side === 'top' ? t : m);
          const a = X(Math.max(i, L));
          const c = X(Math.min(W - i, R - 0));
          add(rod(new T.Vector3(a, y, 0), new T.Vector3(c, y, 0), BAR * 0.92));
          pin(a, y);
          pin(c, y);
          bars.h.push(y);
        } else {
          if (side === 'left' ? L < i + 60 : R > W - i - 60) continue;
          const x = X(side === 'left' ? L : R);
          const a = Y(Math.max(i, t));
          const c = Y(Math.min(H - i, m));
          add(rod(new T.Vector3(x, a, 0), new T.Vector3(x, c, 0), BAR * 0.92));
          pin(x, a);
          pin(x, c);
          bars.v.push(x);
        }
      }
    }
    // Each further row of parts hangs from a cross bar of its own.
    const cells = [...this.el.querySelectorAll('[data-part]')].map((c) => c.getBoundingClientRect());
    const tops = [...new Set(cells.map((b) => Math.round(b.top)))].sort((a, b) => a - b);
    for (const t of tops.slice(1)) {
      const y = Y(t - box.top - 1);
      add(rod(new T.Vector3(f.x0, y, 0), new T.Vector3(f.x1, y, 0), BAR * 0.92));
      pin(f.x0, y);
      pin(f.x1, y);
      bars.h.push(y);
    }
    [
      [f.x0 + r * 0.3, f.y0 + r * 0.3],
      [f.x1 - r * 0.3, f.y0 + r * 0.3],
      [f.x0 + r * 0.3, f.y1 - r * 0.3],
      [f.x1 - r * 0.3, f.y1 - r * 0.3],
    ].forEach((q) => pin(...q));
    this.parts = new Map();
    for (const c of this.el.querySelectorAll('[data-part]')) {
      const id = c.dataset.part;
      const spot = c.querySelector('[data-spot]') || c;
      const b = spot.getBoundingClientRect();
      const cx = X(b.left - box.left + b.width / 2);
      const cy = Y(b.top - box.top + b.height / 2);
      const g = partGeometry(id);
      const q = new T.Quaternion().setFromEuler(new T.Euler(...PARTS[id].lay));
      const bb = boxOf(g, q);
      const k = Math.min(((b.width / U) * 0.8) / bb.w, ((b.height / U) * 0.8) / bb.h, 1.15);
      const on = !this.fitted.has(id);
      const near = (list, v) => list.reduce((m, z) => (Math.abs(z - v) < Math.abs(m - v) ? z : m));
      const up = bars.h.filter((y) => y > cy);
      for (const [list, sgn] of [[up, 1]]) {
        if (!list.length) continue;
        const y = near(list, cy);
        const reach = on ? cy + sgn * bb.h * k * 0.2 : y - sgn * 0.16;
        add(rod(new T.Vector3(cx, y, 0), new T.Vector3(cx, reach, 0), 0.042, 0.03));
      }
      const m = new T.Mesh(
        g,
        on ? (this.tints ? plastic(trackOf(id).color) : mat) : plastic('#1a1408', { ghost: true }),
      );
      if (!on && !this.ghosts) continue;
      m.quaternion.copy(q);
      m.scale.setScalar(k);
      m.position.set(cx - bb.cx * k, cy - bb.cy * k, 0.1);
      m.castShadow = m.receiveShadow = on;
      m.userData = { base: m.position.clone(), q: q.clone(), on };
      s.add(m);
      this.parts.set(id, m);
    }
    this.camera = new T.OrthographicCamera(-W / U / 2, W / U / 2, H / U / 2, -H / U / 2, 0.1, 60);
    this.camera.position.z = 20;
  }

  draw() {
    if (!this.scene || !this.W) return;
    for (const [id, m] of this.parts) {
      const t = this.lifts.get(id) || 0;
      const { base, q } = m.userData;
      m.position.copy(base);
      m.position.z += t * 0.55;
      m.position.y += t * 0.05;
      m.quaternion.copy(
        new T.Quaternion().setFromEuler(new T.Euler(-0.18 * t, 0.42 * t, 0.05 * t)).multiply(q),
      );
    }
    shoot(this.scene, this.camera, this.canvas, this.W, this.H, Math.min(ratio(), 3200 / this.W));
  }

  lift(id) {
    if (id === this.hot || !this.parts) return;
    this.hot = id && this.parts.get(id)?.userData.on ? id : null;
    if (id) this.lifts.set(id, this.lifts.get(id) || 0);
    if (reduce?.matches || this.moving) return;
    this.moving = true;
    let last = performance.now();
    const go = (t) => {
      if (painting()) {
        requestAnimationFrame(go);
        return;
      }
      const dt = Math.min(0.25, (t - last) / 1000);
      last = t;
      let busy = false;
      for (const [k, v] of this.lifts) {
        const to = k === this.hot ? 1 : 0;
        const n = v + (to - v) * Math.min(1, dt * 13);
        if (Math.abs(n - to) < 0.004) {
          if (to) this.lifts.set(k, 1);
          else this.lifts.delete(k);
        } else {
          this.lifts.set(k, n);
          busy = true;
        }
      }
      this.draw();
      if (busy) requestAnimationFrame(go);
      else this.moving = false;
    };
    requestAnimationFrame(go);
  }
}

const sizes = new Map();
function boxOf(g, q) {
  const key = g.uuid;
  if (sizes.has(key)) return sizes.get(key);
  const p = g.attributes.position;
  const v = new T.Vector3();
  const b = new T.Box3();
  for (let i = 0; i < p.count; i += 3) b.expandByPoint(v.fromBufferAttribute(p, i).applyQuaternion(q));
  const r = {
    w: b.max.x - b.min.x,
    h: b.max.y - b.min.y,
    cx: (b.max.x + b.min.x) / 2,
    cy: (b.max.y + b.min.y) / 2,
  };
  sizes.set(key, r);
  return r;
}
