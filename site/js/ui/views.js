import { emptyView } from './view-help.js';
// The live views beside the terminals: robot, graph, frames, plot and log.
import { h, icon } from './dom.js';
import { GraphView } from './graphview.js';
import { TfBuffer } from '../engine/tf.js';
import { quatRpy, quatYaw, yawQuat } from '../engine/util.js';
import { isPrim } from '../engine/types.js';
import { cmp } from '../engine/graph.js';
import { PlanPanel } from './planpanel.js';
import { GzPanel } from './gzpanel.js';

// ---- turtlesim ----
const SHELL = [
  ['#2f8f5b', '#1f6b42', '#8fd6a5'],
  ['#c9772b', '#8f4f16', '#f2bd84'],
  ['#7b56c9', '#533595', '#c3aef2'],
  ['#c43b52', '#8c2235', '#f2a3b0'],
  ['#2f7fb0', '#1d5678', '#9ad0ee'],
  ['#8a8f33', '#5f631d', '#d3d78d'],
  ['#b04a9a', '#7a2c69', '#eaa9dc'],
  ['#4d5a66', '#323c45', '#aebac5'],
];
function turtle(c, s, look, step) {
  const [body, dark, lite] = SHELL[look % 8];
  c.save();
  c.scale(s, s);
  const w = Math.sin(step) * 0.05;
  c.lineWidth = 0.035;
  c.strokeStyle = '#0d1a2e';
  c.lineJoin = 'round';
  c.fillStyle = lite;
  for (const [x, y, r] of [
    [0.27, 0.3 + w, 0.5],
    [0.27, -0.3 + w, -0.5],
    [-0.28, 0.29 - w, 2.6],
    [-0.28, -0.29 - w, -2.6],
  ]) {
    c.save();
    c.translate(x, y);
    c.rotate(r);
    c.beginPath();
    c.ellipse(0.04, 0, 0.17, 0.09, 0, 0, 7);
    c.fill();
    c.stroke();
    c.restore();
  }
  c.beginPath();
  c.moveTo(-0.4, 0.05);
  c.lineTo(-0.56, 0);
  c.lineTo(-0.4, -0.05);
  c.fill();
  c.stroke();
  c.beginPath();
  c.ellipse(0.5, 0, 0.16, 0.125, 0, 0, 7);
  c.fill();
  c.stroke();
  c.fillStyle = '#0d1a2e';
  for (const y of [0.06, -0.06]) {
    c.beginPath();
    c.arc(0.57, y, 0.024, 0, 7);
    c.fill();
  }
  c.fillStyle = body;
  c.beginPath();
  c.ellipse(0, 0, 0.42, 0.34, 0, 0, 7);
  c.fill();
  c.stroke();
  c.fillStyle = dark;
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    c.lineTo(Math.cos(a) * 0.17, Math.sin(a) * 0.15);
  }
  c.closePath();
  c.fill();
  c.strokeStyle = lite;
  c.lineWidth = 0.022;
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    c.moveTo(Math.cos(a) * 0.17, Math.sin(a) * 0.15);
    c.lineTo(Math.cos(a) * 0.36, Math.sin(a) * 0.285);
  }
  c.stroke();
  c.restore();
}
class TurtlePane {
  constructor(win) {
    this.win = win;
    this.canvas = h('canvas', { role: 'img', 'aria-label': `turtlesim window ${win.node.fq}` });
    this.label = h('span', { class: 'win-name' }, win.node.fq);
    this.el = h('div', { class: 'turtle-win' }, this.canvas, this.label);
    this.ink = document.createElement('canvas');
    this.n = 0;
    this.clears = -1;
  }
  draw() {
    const { win } = this;
    const b = this.canvas.getBoundingClientRect();
    if (!b.width) return;
    const d = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(b.width * d);
    if (this.canvas.width !== W) {
      this.canvas.width = this.canvas.height = W;
      this.ink.width = this.ink.height = W;
      this.n = 0;
      this.clears = win.clears;
    }
    const k = W / win.size;
    const X = (x) => x * k;
    const Y = (y) => W - y * k;
    const bg = win.bg();
    const c = this.canvas.getContext('2d');
    const i = this.ink.getContext('2d');
    if (this.clears !== win.clears || this.n > win.lines.length) {
      i.clearRect(0, 0, W, W);
      this.n = 0;
      this.clears = win.clears;
    }
    i.lineCap = 'round';
    const from = Math.max(0, this.n - 1);
    for (let q = from; q < win.lines.length; q++) {
      const l = win.lines[q];
      i.strokeStyle = `rgb(${l.pen.r},${l.pen.g},${l.pen.b})`;
      i.lineWidth = (l.pen.w / 45) * k;
      i.beginPath();
      i.moveTo(X(l.x0), Y(l.y0));
      i.lineTo(X(l.x1), Y(l.y1));
      i.stroke();
    }
    this.n = win.lines.length;
    c.fillStyle = `rgb(${bg.r},${bg.g},${bg.b})`;
    c.fillRect(0, 0, W, W);
    c.drawImage(this.ink, 0, 0);
    for (const s of win.spots || []) {
      c.strokeStyle = s.color;
      c.lineWidth = 2.5 * d;
      c.setLineDash([7 * d, 5 * d]);
      c.beginPath();
      c.arc(X(s.x), Y(s.y), s.r * k, 0, 7);
      c.stroke();
      c.setLineDash([]);
    }
    for (const t of win.turtles.values()) {
      t.stride = (t.stride || 0) + Math.abs(t.lin) * 0.12 + Math.abs(t.ang) * 0.06;
      c.save();
      c.translate(X(t.x), Y(t.y));
      c.rotate(-t.theta);
      turtle(c, k * 0.92, t.look, t.stride);
      c.restore();
      if (win.turtles.size > 1) {
        c.fillStyle = '#ffffff';
        c.font = `650 ${13 * d}px "M PLUS 1", system-ui`;
        c.textAlign = 'center';
        c.fillText(t.name, X(t.x), Y(t.y) - k * 0.62);
      }
    }
  }
}

export class RobotView {
  constructor(el, sys, { layers = {}, camera, theme = 'green' } = {}) {
    this.el = el;
    this.sys = sys;
    this.opt = { layers, camera, theme };
    el.classList.add('robot-view');
    this.panes = new Map();
    this.grid = h('div', { class: 'turtles' });
    this.stageBox = h('div', { class: 'stage-box' });
    this.empty = h(
      'div',
      { class: 'view-empty' },
      emptyView(el, 'No robot is running. Start a robot or turtlesim in a terminal.'),
    );
    el.append(this.grid, this.stageBox, this.empty);
    this.off = [
      sys.on('world', () => {
        this.dirty = true;
      }),
      sys.graph.tap('/robot_description', () => {
        this.dirty = true;
      }),
      sys.on('window', (w) => {
        if (w.kind === 'joints') this.joints(w.node);
        if (w.kind === 'rviz') this.rviz(true);
      }),
      sys.on('windowclose', (w) => {
        if (w.kind === 'joints') this.sliders?.remove();
        if (w.kind === 'rviz') this.rviz(false);
      }),
    ];
    // A view may have been mounted by the very event it needs to show.
    if (sys.windows.has('rviz')) this.rviz(true);
    if (sys.jointWindow) this.joints(sys.jointWindow);
    this.dirty = true;
  }
  async sync() {
    this.dirty = false;
    const { sys } = this;
    const wins = sys.turtles;
    for (const [w, p] of this.panes)
      if (!wins.has(w)) {
        p.el.remove();
        this.panes.delete(w);
      }
    for (const w of wins)
      if (!this.panes.has(w)) {
        const p = new TurtlePane(w);
        this.panes.set(w, p);
        this.grid.append(p.el);
      }
    this.grid.dataset.n = this.panes.size;
    const need = !!(
      this.asRviz ||
      sys.physics ||
      sys.recording ||
      sys.robot ||
      sys.gz?.gui ||
      sys.arm ||
      sys.bench ||
      sys.graph.topics.get('/robot_description')?.pubs.size
    );
    this.grid.hidden = !this.panes.size;
    this.stageBox.hidden = !need;
    this.empty.hidden = need || this.panes.size > 0;
    if (need && !this.stage && !this.making) {
      this.making = true;
      const { Stage } = await import('../kit/stage.js');
      if (sys.robot) await (await import('../kit/studio.js')).makeParts();
      if (this.gone) return;
      const c = h('canvas', {
        class: 'stage-canvas',
        'aria-label': 'Three-dimensional view of the robot. Drag to turn, scroll to zoom.',
      });
      this.stageBox.append(c);
      this.stage = new Stage(c, sys, this.opt);
      if (this.stage.dead) {
        this.stageBox.replaceChildren(
          h(
            'div',
            { class: 'view-empty' },
            h(
              'p',
              {},
              'This browser has no 3D graphics, so the robot cannot be drawn. The simulation still runs: use the Graph and Log views.',
            ),
          ),
        );
        return;
      }
      this.bar();
      this.tags = h('div', { class: 'tags', 'aria-hidden': 'true' });
      this.stageBox.append(this.tags);
      for (const t of ['/robot_description', '/map', '/tf_static'])
        for (const p of sys.graph.topics.get(t)?.pubs || [])
          for (const m of p.kept) sys.graph.taps.get(t)?.forEach((f) => f(m.msg, p));
      this.onStage?.(this.stage);
    }
  }
  bar() {
    const L = this.stage.layers;
    const b = (k, label) =>
      h(
        'button',
        {
          type: 'button',
          'data-layer': k,
          'aria-pressed': String(L[k]),
          onclick: (e) => {
            L[k] = !L[k];
            e.currentTarget.setAttribute('aria-pressed', String(L[k]));
            if (k === 'map') this.stage.mapDirty = true;
            if (k === 'costmap') this.stage.costDirty = true;
          },
        },
        label,
      );
    const tool = (k, label) =>
      h(
        'button',
        {
          type: 'button',
          class: 'tool',
          'data-tool': k,
          'aria-pressed': 'false',
          onclick: () => {
            const on = this.stage.tool === k ? null : k;
            this.stage.setTool(on, (kind, x, y, yaw) => {
              this.mark(null);
              this.place(kind, x, y, yaw);
            });
            this.mark(on);
          },
        },
        icon('target', 16),
        label,
      );
    this.layerBar = h(
      'div',
      { class: 'layer-bar' },
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'Layers' },
        b('world', 'Robot'),
        b('scan', 'Scan'),
        b('tf', 'Frames'),
        b('map', 'Map'),
        b('costmap', 'Costmap'),
        b('path', 'Path'),
        b('trail', 'Trail'),
      ),
      h(
        'div',
        { class: 'seg', 'data-tools': '', hidden: true },
        tool('pose', 'Set pose'),
        tool('goal', 'Set goal'),
      ),
      h(
        'div',
        { class: 'seg' },
        h(
          'button',
          { type: 'button', 'aria-label': 'Zoom in', onclick: () => this.stage.zoom(0.8) },
          icon('plus', 16),
        ),
        h(
          'button',
          { type: 'button', 'aria-label': 'Zoom out', onclick: () => this.stage.zoom(1.25) },
          icon('minus', 16),
        ),
        h('button', { type: 'button', onclick: () => this.stage.top({ bar: this.barHeight() }) }, 'Top'),
        h(
          'button',
          {
            type: 'button',
            'data-view': 'follow',
            onclick: () => this.stage.usual(),
          },
          this.stage.driver ? 'Follow' : 'Fit',
        ),
      ),
    );
    this.stageBox.append(this.layerBar);
  }
  /** Panels at the right side must not hide the robot, so the stage hears how wide they are. */
  keepFree() {
    if (this.looked && performance.now() - this.looked < 300) return;
    this.looked = performance.now();
    const box = this.stageBox.getBoundingClientRect();
    const wide = [this.sliders, this.planner?.el]
      .filter((x) => x?.isConnected)
      .map((x) => box.right - x.getBoundingClientRect().left);
    this.stage.cover?.(Math.max(0, ...wide));
    this.stage.bar = this.barHeight();
    const above = this.gz ? this.bars.offsetHeight : 0;
    if (above === (this.stage.above || 0)) return;
    this.stage.above = above;
    if (this.stage.wide) this.stage.overview(this.stage.wide);
  }
  /** How much of the picture the buttons at the lower edge cover, in pixels. */
  barHeight() {
    const { layerBar: bar } = this;
    return bar ? bar.parentElement.clientHeight - bar.offsetTop : 0;
  }
  /** The last button brings back the usual view. What that is, the tool knows best. */
  fitButton(fit) {
    this.layerBar
      ?.querySelector('[data-view="follow"]')
      ?.replaceWith(h('button', { type: 'button', 'data-view': 'fit', onclick: fit }, 'Fit'));
  }
  /**
   * While rviz2 runs, this view plays its part: it says so, and draws the
   * frames. The real RViz prints a line that worries many beginners.
   */
  rviz(on) {
    this.dirty = true;
    this.asRviz = on;
    this.rvizBar?.remove();
    this.layer('tf', on);
    if (!on) return;
    const note = h(
      'p',
      {},
      '“Stereo is NOT SUPPORTED” in the terminal is no mistake. RViz says it on almost every computer: it only means that there are no 3D glasses.',
    );
    this.frameName = h('span', {}, '');
    this.rvizBar = h(
      'div',
      { class: 'rviz-bar' },
      h('b', {}, icon('eye', 16), 'RViz'),
      this.frameName,
      note,
      h(
        'button',
        { type: 'button', class: 'icon-btn', 'aria-label': 'Close this note', onclick: () => note.remove() },
        icon('x', 15),
      ),
    );
    this.top(this.rvizBar);
  }
  /** A bar at the upper edge. There can be one for Gazebo and one for RViz, one below the other. */
  top(bar, first = false) {
    this.bars ??= h('div', { class: 'top-bars' });
    this.stageBox.append(this.bars);
    if (first) this.bars.prepend(bar);
    else this.bars.append(bar);
  }
  /** While Gazebo runs with a window, its buttons are here. */
  gazebo() {
    const w = this.stage.gazebo;
    if (w === (this.gz?.w || null)) return;
    this.gz?.destroy();
    this.gz = w ? new GzPanel(this) : null;
    if (this.gz) this.top(this.gz.el, true);
  }
  /** Switches a layer of the 3D view, and its button. */
  layer(name, on) {
    if (!this.stage?.layers) {
      this.opt.layers = { ...this.opt.layers, [name]: on };
      return;
    }
    this.stage.layers[name] = on;
    this.layerBar?.querySelector(`[data-layer="${name}"]`)?.setAttribute('aria-pressed', String(on));
  }

  // Buttons for things that do not exist yet would only raise questions.
  offer() {
    const st = this.stage;
    const g = this.sys.graph.topics;
    const has = {
      world: !!this.sys.robot,
      scan: !!(st.scan || st.pointCloud),
      tf: st.tf.names().length > 1,
      map: !!st.mapMsg,
      costmap: !!st.costMsg,
      path: !!st.path,
      trail: !!st.driver,
    };
    const nav = (!!this.sys.robot || !!st.gazebo) && (has.map || !!g.get('/initialpose')?.subs.size);
    const key = JSON.stringify(has) + nav + !!st.driver;
    if (key === this.offered) return;
    this.offered = key;
    this.layerBar.querySelectorAll('[data-layer]').forEach((b) => {
      b.hidden = !has[b.dataset.layer];
    });
    this.layerBar.firstElementChild.hidden = !Object.values(has).some(Boolean);
    const home = this.layerBar.querySelector('[data-view="follow"]');
    if (home) home.textContent = st.driver ? 'Follow' : 'Fit';
    const t = this.layerBar.querySelector('[data-tools]');
    if (t) t.hidden = !nav;
  }
  mark(k) {
    this.layerBar
      .querySelectorAll('[data-tool]')
      .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === k)));
    this.aim ??= h('p', { class: 'aim', role: 'status' });
    this.aim.textContent =
      k === 'pose'
        ? 'Press where Kit stands and drag the way it faces'
        : k === 'goal'
          ? 'Press where Kit should go and drag the way it should face'
          : '';
    if (k) this.stageBox.append(this.aim);
    else this.aim.remove();
  }
  // The pose and goal tools publish the same messages as the buttons in RViz.
  place(kind, x, y, yaw) {
    const { sys } = this;
    import('../engine/graph.js').then(({ Node }) => {
      this.node ??= new Node(sys, { name: 'rviz2', net: { host: 'laptop', domain: this.domain || 0 } });
      const header = { stamp: sys.sched.stamp(), frame_id: 'map' };
      const pose = { position: { x, y, z: 0 }, orientation: yawQuat(yaw) };
      if (kind === 'pose') {
        this.pp ??= this.node.pub('/initialpose', 'geometry_msgs/msg/PoseWithCovarianceStamped', 1);
        sys.sched.after(60, () =>
          this.pp.publish({ header, pose: { pose, covariance: new Array(36).fill(0) } }),
        );
      } else {
        this.gp ??= this.node.pub('/goal_pose', 'geometry_msgs/msg/PoseStamped', 1);
        sys.sched.after(60, () => this.gp.publish({ header, pose }));
      }
    });
  }
  joints(n) {
    if (this.jointNode === n && this.sliders?.isConnected) return;
    this.jointNode = n;
    this.sliders?.remove();
    this.sliders = h('div', { class: 'joints' });
    const fill = () =>
      this.sliders.replaceChildren(
        h('strong', {}, 'Joints'),
        ...[...n.joints].map(([k, j]) =>
          h(
            'label',
            {},
            h('span', {}, k),
            h('input', {
              type: 'range',
              min: String(j.lower),
              max: String(j.upper),
              step: '0.01',
              value: String(j.pos),
              oninput: (e) => {
                j.pos = Number(e.target.value);
              },
            }),
          ),
        ),
      );
    fill();
    this.off.push(this.sys.on('joints', (m) => m === n && fill()));
    this.el.append(this.sliders);
  }
  frame(dt) {
    if (this.dirty) this.sync();
    const plan = !!this.sys.moveGroup && this.sys.windows.has('rviz') && !!this.stage?.reach;
    if (plan !== !!this.planner) {
      if (plan) {
        this.planner = new PlanPanel(this);
        this.el.append(this.planner.el);
      } else {
        this.planner.el.remove();
        this.planner = null;
        if (this.stage?.reach) this.stage.reach.goal = null;
      }
    }
    for (const p of this.panes.values()) p.draw();
    if (this.stage && !this.stageBox.hidden) {
      this.keepFree();
      this.gazebo();
      this.stage.render(dt);
      this.gz?.frame();
      if (this.asRviz) {
        const text = `Fixed Frame: ${this.stage.root() || 'none yet'}`;
        if (this.frameName.textContent !== text) this.frameName.textContent = text;
      }
      this.offer();
      if (this.stage.layers.tf) {
        const l = this.stage.labels();
        while (this.tags.children.length < l.length) this.tags.append(h('span'));
        [...this.tags.children].forEach((s, i) => {
          s.hidden = !l[i];
          if (l[i]) {
            s.textContent = l[i].n;
            s.style.transform = `translate(${l[i].x + 8}px,${l[i].y - 20}px)`;
          }
        });
      } else if (this.tags?.children.length) this.tags.replaceChildren();
    }
  }
  destroy() {
    this.gone = true;
    this.off.forEach((f) => f());
    this.stage?.destroy();
    this.node?.destroy();
  }
}

export class Graph {
  constructor(el, sys, opt) {
    this.view = new GraphView(el, sys, opt);
    el.append(
      h(
        'label',
        { class: 'graph-all' },
        h('input', {
          type: 'checkbox',
          onchange: (e) => {
            this.view.all = e.target.checked;
            this.view.dirty = true;
          },
        }),
        'Show /rosout and other system topics',
      ),
    );
  }
  frame() {
    this.view.frame();
  }
  destroy() {
    this.view.destroy();
  }
}

// ---- frames: the tf2 tree ----
export class FramesView {
  constructor(el, sys) {
    this.el = el;
    this.sys = sys;
    el.classList.add('frames-view');
    this.buf = new TfBuffer();
    const g = sys.graph;
    this.off = [
      g.tap('/tf', (m, p) => m.transforms.forEach((x) => this.buf.set(x, false, p.node.fq))),
      g.tap('/tf_static', (m, p) => m.transforms.forEach((x) => this.buf.set(x, true, p.node.fq))),
      sys.on('change', () => {
        this.prune = true;
      }),
    ];
    for (const p of g.topics.get('/tf_static')?.pubs || [])
      for (const m of p.kept) m.msg.transforms.forEach((x) => this.buf.set(x, true, p.node.fq));
    this.box = h('div', { class: 'tree-box' });
    this.info = h('div', { class: 'tree-info' });
    el.append(this.box, this.info);
  }
  frame() {
    const now = performance.now();
    if (now - (this.at || 0) < 250) return;
    this.at = now;
    if (this.prune) {
      this.prune = false;
      for (const [k, f] of this.buf.frames)
        if (f.static && !this.sys.graph.nodes.size) this.buf.frames.delete(k);
    }
    const F = this.buf.frames;
    const names = this.buf.names();
    if (!names.length) {
      if (this.key === 'empty') return;
      this.box.replaceChildren(
        h(
          'div',
          { class: 'view-empty' },
          emptyView(this.el, 'No frames yet. Start a node that publishes on /tf or /tf_static.'),
        ),
      );
      this.info.textContent = '';
      this.key = 'empty';
      return;
    }
    const kids = new Map();
    for (const f of F.values()) (kids.get(f.parent) || kids.set(f.parent, []).get(f.parent)).push(f.child);
    const roots = names.filter((n) => !F.has(n));
    const key = JSON.stringify([...F.values()].map((f) => [f.child, f.parent, f.static]));
    if (key !== this.key) {
      this.key = key;
      const li = (n) => {
        const f = F.get(n);
        const k = (kids.get(n) || []).sort(cmp);
        return h(
          'li',
          {},
          h(
            'button',
            {
              type: 'button',
              class: `frame${this.sel === n ? ' on' : ''}`,
              onclick: () => {
                this.sel = n;
                this.key = '';
                this.at = 0;
                this.sys.emit('framepick', n);
              },
            },
            h('b', {}, n),
            f && h('small', { 'data-f': n }, f.static ? 'static' : ''),
          ),
          k.length ? h('ul', {}, k.map(li)) : null,
        );
      };
      this.box.replaceChildren(
        ...(roots.length > 1
          ? [
              h(
                'p',
                { class: 'tree-warn' },
                `${roots.length} separate trees. Frames in different trees cannot be compared.`,
              ),
            ]
          : []),
        h('ul', { class: 'tree' }, roots.map(li)),
      );
    }
    for (const s of this.box.querySelectorAll('small[data-f]')) {
      const f = F.get(s.dataset.f);
      if (f && !f.static) {
        const n = f.list.length;
        const age = this.lastSeen(f);
        s.textContent = age
          ? 'stopped'
          : n > 1
            ? `${(((n - 1) * 1000) / Math.max(1, f.list[n - 1].t - f.list[0].t)).toFixed(0)} Hz`
            : '';
      }
    }
    const f = F.get(this.sel);
    if (!f) {
      this.info.textContent = this.sel
        ? `${this.sel} is a root frame.`
        : 'Select a frame to see where it sits in its parent.';
      return;
    }
    const e = f.list.at(-1).tf;
    const [r, p, y] = quatRpy(e.q).map((v) => (v * 180) / Math.PI);
    this.info.replaceChildren(
      h('b', {}, `${f.parent} → ${f.child}`),
      h('span', {}, `x ${e.t.x.toFixed(3)}  y ${e.t.y.toFixed(3)}  z ${e.t.z.toFixed(3)} m`),
      h('span', {}, `roll ${r.toFixed(1)}°  pitch ${p.toFixed(1)}°  yaw ${y.toFixed(1)}°`),
      h('span', {}, `from ${f.by}`),
    );
  }
  lastSeen(f) {
    const k = f.list.at(-1).t;
    const n = this.sys.sched.now;
    if (f.seenT !== k) {
      f.seenT = k;
      f.seenAt = n;
    }
    return n - f.seenAt > 1500;
  }
  destroy() {
    this.off.forEach((x) => x());
  }
}

// ---- plot: any number on any topic over time ----
const COLORS = ['#ffcf4a', '#5fd0c4', '#f58db5', '#9db6ff'];
export class PlotView {
  constructor(el, sys) {
    this.el = el;
    this.sys = sys;
    this.lines = [];
    el.classList.add('plot-view');
    this.pick = h('select', {
      'aria-label': 'Add a value to plot',
      id: 'plot-pick',
      onfocus: () => this.fill(),
      onpointerdown: () => this.fill(),
      onchange: (e) => {
        if (e.target.value) this.add(e.target.value);
        e.target.value = '';
      },
    });
    this.empty = emptyView(el, 'Start a publisher, then choose a number from Add a value.');
    this.legend = h('div', { class: 'plot-legend' });
    this.cv = h('canvas', { role: 'img', 'aria-label': 'Values over the last 20 seconds' });
    el.append(
      h('div', { class: 'plot-bar' }, this.pick, this.legend),
      h('div', { class: 'plot-box' }, this.empty, this.cv),
    );
    this.fill();
  }
  fields(type, pre = '', d = 0) {
    const out = [];
    const T = this.sys.types;
    if (!T.has(type) || d > 4) return out;
    for (const f of T.get(type).fields) {
      if (f.arr) continue;
      if (isPrim(f.type)) {
        if (!['string', 'bool'].includes(f.type) && !/stamp|sec$/.test(pre + f.name)) out.push(pre + f.name);
      } else if (!/Header|Time/.test(f.type)) out.push(...this.fields(f.type, `${pre}${f.name}.`, d + 1));
    }
    return out;
  }
  fill() {
    const g = this.sys.graph;
    const o = [h('option', { value: '' }, 'Add a value…')];
    for (const t of [...g.topics.values()].sort((a, b) => cmp(a.name, b.name))) {
      if (!t.pubs.size || /rosout|parameter_events|\/tf|clock|color_sensor|_action|transition/.test(t.name))
        continue;
      const p = [...t.pubs][0];
      const f = this.fields(p.type).slice(0, 14);
      if (f.length)
        o.push(
          h(
            'optgroup',
            { label: t.name },
            f.map((x) => h('option', { value: `${t.name}|${x}` }, x)),
          ),
        );
    }
    this.pick.replaceChildren(...o);
  }
  add(key) {
    if (this.lines.some((l) => l.key === key)) return;
    if (this.lines.length === 4) this.drop(this.lines[0]);
    const [topic, path] = key.split('|');
    const l = { key, color: COLORS.find((c) => !this.lines.some((q) => q.color === c)), d: [] };
    const parts = path.split('.');
    l.off = this.sys.graph.tap(topic, (m) => {
      let v = m;
      for (const k of parts) v = v?.[k];
      if (typeof v === 'number') {
        l.d.push([this.sys.sched.now, v]);
        if (l.d.length > 2400) l.d.shift();
      }
    });
    this.lines.push(l);
    this.names();
  }
  drop(l) {
    l.off();
    this.lines = this.lines.filter((x) => x !== l);
    this.names();
  }
  names() {
    this.empty.hidden = this.lines.length > 0;
    this.legend.replaceChildren(
      ...this.lines.map((l) => {
        l.val = h('b');
        return h(
          'button',
          { type: 'button', title: 'Remove', style: { '--c': l.color }, onclick: () => this.drop(l) },
          `${l.key.replace('|', '.')} `,
          l.val,
          icon('x', 14),
        );
      }),
    );
  }
  frame() {
    const b = this.cv.parentElement.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const d = Math.min(2, devicePixelRatio || 1);
    const W = b.width;
    const H = b.height;
    if (this.cv.width !== Math.round(W * d) || this.cv.height !== Math.round(H * d)) {
      this.cv.width = W * d;
      this.cv.height = H * d;
    }
    const c = this.cv.getContext('2d');
    c.setTransform(d, 0, 0, d, 0, 0);
    c.clearRect(0, 0, W, H);
    const now = this.sys.sched.now;
    const span = 20000;
    const L = 52;
    const R = 14;
    const T = 12;
    const B = 28;
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of this.lines)
      for (const [t, v] of l.d)
        if (t > now - span && Number.isFinite(v)) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
    c.font = '500 13px "M PLUS 1", system-ui';
    c.fillStyle = '#b1b3b8';
    if (!this.lines.length) return;
    if (lo === Infinity) {
      c.textAlign = 'center';
      c.fillText('Waiting for messages…', W / 2, H / 2);
      return;
    }
    if (hi - lo < 1e-3) {
      lo -= 0.5;
      hi += 0.5;
    }
    const m = (hi - lo) * 0.08;
    lo -= m;
    hi += m;
    const X = (t) => L + ((t - now + span) / span) * (W - L - R);
    const Y = (v) => T + ((hi - v) / (hi - lo)) * (H - T - B);
    const raw = (hi - lo) / Math.max(2, Math.floor((H - T - B) / 46));
    const mag = 10 ** Math.floor(Math.log10(raw));
    const st = [1, 2, 5, 10].map((q) => q * mag).find((q) => q >= raw);
    c.textAlign = 'right';
    c.lineWidth = 1;
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) {
      c.strokeStyle = Math.abs(v) < st / 1e3 ? '#6a6e75' : '#34373c';
      c.beginPath();
      c.moveTo(L, Y(v));
      c.lineTo(W - R, Y(v));
      c.stroke();
      c.fillText(Number(v.toPrecision(4)).toString(), L - 8, Y(v) + 4);
    }
    c.textAlign = 'center';
    for (let s = 20; s >= 0; s -= 5)
      c.fillText(s ? `-${s} s` : 'now', Math.min(W - 26, X(now - s * 1000)), H - 8);
    c.lineWidth = 2;
    c.lineJoin = 'round';
    for (const l of this.lines) {
      c.strokeStyle = l.color;
      c.beginPath();
      let on = false;
      for (const [t, v] of l.d) {
        if (t < now - span || !Number.isFinite(v)) {
          on = false;
          continue;
        }
        if (on) c.lineTo(X(t), Y(v));
        else c.moveTo(X(t), Y(v));
        on = true;
      }
      c.stroke();
      const z = l.d.at(-1);
      if (z) l.val.textContent = Number(z[1].toPrecision(4));
    }
  }
  destroy() {
    this.lines.forEach((l) => l.off());
  }
}

// ---- log: everything on /rosout ----
export class LogView {
  constructor(el, sys) {
    this.el = el;
    el.classList.add('log-view');
    this.min = 20;
    this.empty = emptyView(el, 'No messages yet. Start a node that writes to the ROS log.');
    this.filtered = h(
      'div',
      { class: 'view-guide' },
      h('p', {}, 'The filter hides all the logged messages.'),
      h(
        'button',
        {
          type: 'button',
          class: 'mini',
          onclick: () => {
            const pick = el.querySelector('#log-min');
            pick.value = '10';
            pick.dispatchEvent(new Event('change'));
            pick.focus();
          },
        },
        'Show everything',
      ),
    );
    this.filtered.hidden = true;
    this.body = h('div', { class: 'log-body', role: 'log', 'aria-label': 'Log messages', tabindex: 0 });
    el.append(
      h(
        'div',
        { class: 'plot-bar' },
        h('label', { for: 'log-min' }, 'Show'),
        h(
          'select',
          {
            id: 'log-min',
            onchange: (e) => {
              this.min = Number(e.target.value);
              for (const r of this.body.children) r.hidden = Number(r.dataset.l) < this.min;
              this.filtered.hidden =
                !this.body.childElementCount || !!this.body.querySelector('.log-row:not([hidden])');
            },
          },
          [
            ['10', 'everything'],
            ['20', 'info and up'],
            ['30', 'warnings and errors'],
            ['40', 'errors only'],
          ].map(([v, t]) => h('option', { value: v, selected: v === '20' }, t)),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              this.body.replaceChildren();
              this.filtered.hidden = true;
              this.empty.hidden = false;
            },
          },
          'Clear',
        ),
      ),
      this.empty,
      this.filtered,
      this.body,
    );
    const names = { 10: 'debug', 20: 'info', 30: 'warn', 40: 'error', 50: 'fatal' };
    this.off = [
      sys.graph.tap('/rosout', (m) => {
        const r = h(
          'div',
          { class: `log-row ${names[m.level]}`, 'data-l': m.level },
          h('span', {}, names[m.level]),
          h('b', {}, m.name),
          h('p', {}, m.msg),
        );
        r.hidden = m.level < this.min;
        const end = this.body.scrollTop + this.body.clientHeight > this.body.scrollHeight - 30;
        this.empty.hidden = true;
        this.body.append(r);
        if (this.body.children.length > 400) this.body.firstChild.remove();
        this.filtered.hidden = !r.hidden || !!this.body.querySelector('.log-row:not([hidden])');
        if (end) this.body.scrollTop = 1e9;
      }),
    ];
    for (const p of sys.graph.topics.get('/rosout')?.pubs || [])
      for (const m of p.kept.slice(-20)) sys.graph.taps.get('/rosout')?.forEach((f) => f(m.msg, p));
  }
  frame() {}
  destroy() {
    this.off.forEach((f) => f());
  }
}
export { quatYaw };
