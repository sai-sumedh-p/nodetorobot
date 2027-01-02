// The bar over the 3D view while Gazebo runs: play, one step, reset, things to put into the world, and what the
// sensors see.
import { h, icon } from './dom.js';
import { control } from '../sim/gz/cli.js';

const KINDS = { box: 'Box', cylinder: 'Cylinder', sphere: 'Ball' };
export class GzPanel {
  constructor(view) {
    this.view = view;
    this.w = view.sys.gz;
    const b = (label, on, extra = {}, ...inner) =>
      h('button', { type: 'button', onclick: on, ...extra }, ...(inner.length ? inner : [label]));
    const ic = (label, name, on) => b(label, on, { title: label, 'aria-label': label }, icon(name, 16));
    this.play = ic('Play', 'play', () => control(this.w, { pause: !this.w.paused }));
    this.clock = h('span', { class: 'gz-time', 'aria-live': 'off' });
    this.put = Object.entries(KINDS).map(([k, t]) =>
      b(
        t,
        () => this.place(k),
        {
          onkeydown: (event) => this.position(event, k),
          'data-put': k,
          'aria-pressed': 'false',
          title: `Put a ${t.toLowerCase()} into the world`,
        },
        icon('plus', 15),
        t,
      ),
    );
    this.rays = b('Lidar', () => this.layer(), {
      'aria-pressed': 'false',
      title: 'Show what the lidar measures in Gazebo',
    });
    this.cam = b('Camera', () => this.camera(!this.picture), {
      'aria-pressed': 'false',
      title: 'Show the picture of the camera',
    });
    this.name = h('span', {});
    this.pick = h(
      'div',
      { class: 'seg gz-pick', hidden: true },
      this.name,
      b('Delete', () => this.remove(), { title: 'Take it out of the world' }, icon('trash', 15), 'Delete'),
    );
    this.hint = h('p', { class: 'gz-hint', role: 'status', hidden: true });
    this.el = h(
      'div',
      { class: 'gz-bar', role: 'toolbar', 'aria-label': 'Gazebo' },
      h('b', {}, icon('cube', 16), 'Gazebo'),
      h('span', { class: 'gz-world' }, this.w.name),
      h(
        'div',
        { class: 'seg' },
        this.play,
        ic('One step of 20 milliseconds', 'step', () =>
          control(this.w, { multi_step: 20 / (this.w.def.step * 1000) }),
        ),
        ic('Put everything back to where it began', 'reset', () => this.w.rewind()),
      ),
      this.clock,
      h('div', { class: 'seg' }, this.put),
      h('div', { class: 'seg', 'data-senses': '' }, this.rays, this.cam),
      this.pick,
      this.hint,
    );
  }
  get gz() {
    return this.view.stage?.gz;
  }
  layer() {
    const L = this.view.stage.layers;
    L.rays = !L.rays;
    this.rays.setAttribute('aria-pressed', String(L.rays));
  }
  place(kind) {
    const { gz } = this;
    if (!gz) return;
    this.point = null;
    gz.placing = gz.placing === kind ? null : kind;
    this.marks();
  }
  position(event, kind) {
    if (this.gz?.placing !== kind) return;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    if (!move && event.key !== 'Escape' && !(this.point && event.key === 'Enter')) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') return this.place(kind);
    if (!move) {
      if (this.gz.placeAt(...this.point)) this.pick.querySelector('button').focus();
      return;
    }
    const [x0, y0, x1, y1] = this.w.bounds;
    const [x, y] = this.point || [(x0 + x1) / 2, (y0 + y1) / 2];
    this.point = [Math.min(x1, Math.max(x0, x + move[0] / 4)), Math.min(y1, Math.max(y0, y + move[1] / 4))];
  }
  marks() {
    const k = this.gz?.placing;
    for (const b of this.put) b.setAttribute('aria-pressed', String(b.dataset.put === k));
    this.view.stage.canvas.style.cursor = k ? 'crosshair' : '';
  }
  remove() {
    const b = this.gz?.chosen;
    if (b) this.w.remove(b.name);
    this.put[0].focus();
  }
  sensor(kind) {
    return [...this.w.bodies.values()].flatMap((b) => b.sensors).find((s) => s.kind === kind);
  }
  /** The picture of the robot's own camera, in the corner of the view. */
  camera(on) {
    this.cam.setAttribute('aria-pressed', String(on));
    const s = this.sensor('camera');
    if (s) s.watched = on;
    if (!on) {
      this.picture?.remove();
      this.picture = null;
      return;
    }
    this.canvas = h('canvas', { width: 320, height: 240, 'aria-label': 'Picture of the camera' });
    this.picture = h('figure', { class: 'gz-camera' }, this.canvas, h('figcaption', {}, s?.topic || ''));
    this.view.stageBox.append(this.picture);
  }
  paint() {
    const s = this.sensor('camera');
    if (!s) {
      this.camera(false);
      return;
    }
    s.watched = true;
    const p = s.picture;
    if (!p || p === this.painted) return;
    this.painted = p;
    const { width, height, data } = p;
    if (this.canvas.width !== width || this.canvas.height !== height)
      Object.assign(this.canvas, { width, height });
    const c = this.canvas.getContext('2d');
    const img = c.createImageData(width, height);
    for (let i = 0, k = 0; i < data.length; i += 3, k += 4) {
      img.data[k] = data[i];
      img.data[k + 1] = data[i + 1];
      img.data[k + 2] = data[i + 2];
      img.data[k + 3] = 255;
    }
    c.putImageData(img, 0, 0);
  }
  frame() {
    const { w, gz } = this;
    if (gz && !gz.onChoose) {
      gz.onChoose = (b) => {
        this.pick.hidden = !b;
        this.name.textContent = b?.name || '';
      };
      gz.onPlaced = () => this.marks();
    }
    const { paused } = w;
    if (paused !== this.was) {
      this.was = paused;
      this.play.replaceChildren(icon(paused ? 'play' : 'pause', 16));
      const t = paused ? 'Play' : 'Pause';
      this.play.title = t;
      this.play.setAttribute('aria-label', t);
    }
    const text = `${(w.now / 1000).toFixed(paused ? 3 : 1)} s`;
    if (this.clock.textContent !== text) this.clock.textContent = text;
    const hint = gz?.placing
      ? this.point
        ? `x ${this.point[0].toFixed(2)} m, y ${this.point[1].toFixed(2)} m. Arrows move, Enter places, Escape cancels.`
        : 'Click the floor or use the arrow keys, then Enter. Escape cancels.'
      : paused && !w.now
        ? 'Gazebo starts paused, and then its sensors say nothing. Press play, or start it with -r.'
        : '';
    if (this.hint.textContent !== hint) this.hint.textContent = hint;
    this.hint.hidden = !hint;
    this.rays.hidden = !this.sensor('gpu_lidar');
    this.cam.hidden = !this.sensor('camera');
    this.rays.parentElement.hidden = this.rays.hidden && this.cam.hidden;
    if (this.picture) this.paint();
  }
  destroy() {
    this.camera(false);
    this.el.remove();
  }
}
