// Small parts of the physics lab: sliders, the pad for driving, and the plot.
import { h, icon } from '../dom.js';

/** A slider with a name and a value. show(x) makes the text of the value. */
export function slider(name, { lo, hi, value, step = (hi - lo) / 200, show = (x) => x.toFixed(2) }, on) {
  const out = h('output', {}, show(value));
  const input = h('input', {
    type: 'range',
    min: String(lo),
    max: String(hi),
    step: String(step),
    value: String(value),
    'aria-label': name,
    oninput: () => {
      out.textContent = show(Number(input.value));
      on(Number(input.value));
    },
  });
  const el = h('label', { class: 'play-slide' }, h('span', {}, name), out, input);
  el.set = (x) => {
    const text = show(x);
    if (text === out.textContent) return; // nothing that anybody could see
    if (document.activeElement === input && input.matches(':active')) return; // somebody is moving it
    input.value = String(x);
    out.textContent = text;
  };
  return el;
}

export const mini = (name, label, onclick, more = {}) =>
  h(
    'button',
    { type: 'button', class: 'mini', onclick, ...more },
    name && icon(name, 16),
    h('span', {}, label),
  );

const KEYS = {
  ArrowUp: ['ahead', 1],
  KeyW: ['ahead', 1],
  ArrowDown: ['ahead', -1],
  KeyS: ['ahead', -1],
  ArrowLeft: ['turn', 1],
  KeyA: ['turn', 1],
  ArrowRight: ['turn', -1],
  KeyD: ['turn', -1],
  KeyR: ['up', 1],
  KeyF: ['up', -1],
  KeyQ: ['side', 1],
  KeyE: ['side', -1],
};
/**
 * Buttons for driving, and the same with the arrow keys or W, A, S and D.
 * go: the object of the controller that gets the wishes. up: for things that fly.
 */
export function pad(go, { up = false } = {}) {
  const down = new Map(); // what is pressed: key or button -> [axis, value]
  const apply = () => {
    for (const axis of ['ahead', 'turn', 'up', 'side'])
      if (axis in go)
        go[axis] = Math.max(
          -1,
          Math.min(
            1,
            [...down.values()].reduce((s, [a, v]) => (a === axis ? s + v : s), 0),
          ),
        );
    for (const b of el.querySelectorAll('button'))
      b.classList.toggle('on', go[b.dataset.axis] === Number(b.dataset.value));
  };
  const press = (id, wish) => {
    if (wish) down.set(id, wish);
    else down.delete(id);
    apply();
  };
  const button = (label, name, axis, value, place) => {
    const b = h(
      'button',
      {
        type: 'button',
        'aria-label': label,
        title: label,
        'data-axis': axis,
        'data-value': String(value),
        style: { gridArea: place },
      },
      icon(name, 22),
    );
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      press(b, [axis, value]);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'])
      b.addEventListener(end, () => press(b, null));
    return b;
  };
  const el = h(
    'div',
    { class: `pad${up ? ' flies' : ''}`, role: 'group', 'aria-label': 'Drive' },
    button('Forwards (W or arrow up)', 'up', 'ahead', 1, 'n'),
    button('Turn left (A or arrow left)', 'left', 'turn', 1, 'w'),
    button('Turn right (D or arrow right)', 'right', 'turn', -1, 'e'),
    button('Backwards (S or arrow down)', 'down', 'ahead', -1, 's'),
    up && [button('Higher (R)', 'plus', 'up', 1, 'u'), button('Lower (F)', 'minus', 'up', -1, 'd')],
  );
  const busy = (e) =>
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    e.target.closest?.('input, textarea, select, .xterm, .cm-editor, dialog');
  const onDown = (e) => {
    const wish = KEYS[e.code];
    if (!wish || !(wish[0] in go) || busy(e)) return;
    e.preventDefault();
    press(e.code, wish);
  };
  const onUp = (e) => press(e.code, null);
  const stop = () => {
    down.clear();
    apply();
  };
  addEventListener('keydown', onDown);
  addEventListener('keyup', onUp);
  addEventListener('blur', stop);
  el.stop = () => {
    removeEventListener('keydown', onDown);
    removeEventListener('keyup', onUp);
    removeEventListener('blur', stop);
  };
  return el;
}

const LINES = ['#ffc21a', '#5fd0ff', '#ff7a66'];
/**
 * Curves of the last ten seconds.
 * signals: { name: { unit, read(ph) } }. first: the names that are shown at the beginning.
 */
export class Curves {
  constructor(signals, first) {
    this.signals = signals;
    this.data = [];
    const names = Object.keys(signals);
    this.picks = LINES.map((color, i) =>
      h(
        'select',
        {
          'aria-label': `Curve ${i + 1}`,
          style: { '--dot': color },
          onchange: () => {
            this.data = [];
          },
        },
        h('option', { value: '' }, 'nothing'),
        names.map((n) => h('option', { value: n }, n)),
      ),
    );
    this.picks.forEach((p, i) => {
      p.value = first[i] || '';
    });
    this.canvas = h('canvas', { role: 'img', 'aria-label': 'Values of the last ten seconds' });
    this.now = h('p', { class: 'curve-now' });
    this.el = h(
      'div',
      { class: 'curves' },
      h('div', { class: 'curve-picks' }, this.picks),
      h('div', { class: 'curve-box' }, this.canvas),
      this.now,
      h('p', { class: 'fine' }, 'The line in the middle is zero. Every curve has its own scale.'),
    );
  }
  /** Takes one more value of every curve. */
  add(ph) {
    const last = this.data.at(-1);
    if (last && ph.time < last[0]) this.data = [];
    else if (last && ph.time - last[0] < 0.015) return;
    this.data.push([ph.time, ...this.picks.map((p) => (p.value ? this.signals[p.value].read(ph) : NaN))]);
    while (this.data[0] && this.data[0][0] < ph.time - 10) this.data.shift();
  }
  draw() {
    const box = this.canvas.parentElement.getBoundingClientRect();
    if (!box.width || !this.data.length) return;
    const d = Math.min(2, devicePixelRatio || 1);
    const [W, H] = [Math.round(box.width * d), Math.round(box.height * d)];
    if (this.canvas.width !== W || this.canvas.height !== H)
      Object.assign(this.canvas, { width: W, height: H });
    const c = this.canvas.getContext('2d');
    c.clearRect(0, 0, W, H);
    c.lineWidth = d;
    c.strokeStyle = '#8886';
    c.beginPath();
    c.moveTo(0, H / 2);
    c.lineTo(W, H / 2);
    c.stroke();
    const end = this.data.at(-1)[0];
    const texts = [];
    this.picks.forEach((p, i) => {
      if (!p.value) return;
      let most = 1e-3;
      for (const row of this.data) most = Math.max(most, Math.abs(row[i + 1]));
      c.strokeStyle = LINES[i];
      c.lineWidth = 2.2 * d;
      c.lineJoin = 'round';
      c.beginPath();
      for (const row of this.data)
        c.lineTo(W - ((end - row[0]) / 10) * W, H / 2 - (row[i + 1] / most) * (H / 2 - 6 * d));
      c.stroke();
      const { unit } = this.signals[p.value];
      texts.push(
        h('span', { style: { '--dot': LINES[i] } }, `${this.data.at(-1)[i + 1].toFixed(2)} ${unit}`),
      );
    });
    this.now.replaceChildren(...texts);
  }
}
