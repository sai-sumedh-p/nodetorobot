// The "MotionPlanning" panel of RViz, in small: choose a goal, plan, execute.
import { h, icon } from './dom.js';
import { STATES, fk } from '../sim/reach.js';
import { codeName, solve } from '../sim/moveit.js';

const S = Math.SQRT1_2;
const HAND = {
  forward: { x: 0, y: S, z: 0, w: S },
  down: { x: 0, y: 1, z: 0, w: 0 },
  left: { x: -0.5, y: 0.5, z: 0.5, w: 0.5 },
  right: { x: 0.5, y: 0.5, z: -0.5, w: 0.5 },
};
const WHY = {
  START_STATE_IN_COLLISION: 'The arm touches something already.',
  GOAL_IN_COLLISION: 'At the goal, the arm would touch something.',
  PLANNING_FAILED: 'The arm cannot reach this point.',
  TIMED_OUT: 'No way found around the obstacles.',
  ROBOT_STATE_STALE: 'No joint states are arriving.',
  INVALID_MOTION_PLAN: 'On the way, the arm would touch something.',
};
export class PlanPanel {
  constructor(view) {
    this.view = view;
    this.sys = view.sys;
    this.goal = { x: 0.35, y: 0.2, z: 0.35, hand: 'forward' };
    this.sel = h(
      'select',
      { onchange: () => this.changed(), 'aria-label': 'Goal' },
      h('option', { value: '' }, 'A point in space'),
      Object.keys(STATES.arm).map((n) => h('option', { value: n }, n)),
    );
    this.sel.value = 'ready';
    const slide = (k, lo, hi) => {
      const out = h('output', {}, this.goal[k].toFixed(2));
      return h(
        'label',
        {},
        h('span', {}, k),
        h('input', {
          type: 'range',
          min: String(lo),
          max: String(hi),
          step: '0.01',
          value: String(this.goal[k]),
          oninput: (e) => {
            this.goal[k] = Number(e.target.value);
            out.textContent = this.goal[k].toFixed(2);
            this.changed();
          },
        }),
        out,
      );
    };
    this.hand = h(
      'select',
      {
        onchange: () => {
          this.goal.hand = this.hand.value;
          this.changed();
        },
        'aria-label': 'Direction of the hand',
      },
      Object.keys(HAND).map((n) => h('option', { value: n }, `hand points ${n}`)),
    );
    this.point = h(
      'div',
      { class: 'plan-point' },
      slide('x', -0.7, 0.8),
      slide('y', -0.7, 0.7),
      slide('z', 0, 0.9),
      this.hand,
    );
    this.planBtn = h('button', { type: 'button', onclick: () => this.plan() }, icon('search', 16), 'Plan');
    this.goBtn = h(
      'button',
      { type: 'button', disabled: true, onclick: () => this.run() },
      icon('play', 14),
      'Execute',
    );
    this.say = h('p', { role: 'status' }, 'Choose a goal, then press Plan.');
    this.el = h(
      'div',
      { class: 'joints plan-panel' },
      h('strong', {}, 'Motion planning'),
      h('label', { class: 'wide' }, h('span', {}, 'Goal'), this.sel),
      this.point,
      h('div', { class: 'plan-row' }, this.planBtn, this.goBtn),
      this.say,
    );
    this.changed();
  }
  get m() {
    return this.sys.moveGroup;
  }
  pose() {
    const g = this.goal;
    return { position: { x: g.x, y: g.y, z: g.z }, orientation: HAND[g.hand] };
  }
  changed() {
    this.point.hidden = !!this.sel.value;
    this.made = null;
    this.goBtn.disabled = true;
    const v = this.view.stage?.reach;
    if (!v) return;
    if (this.sel.value) {
      v.goal = { q: STATES.arm[this.sel.value] };
      return;
    }
    const p = this.pose();
    const m = this.m;
    const seed = m?.q || [0, 0, 0, 0, 0, 0, 0.04];
    const tf = { t: p.position, q: p.orientation };
    const free = m && solve(m, tf, 'tool_link', seed);
    const any = free || (m && solve(m, tf, 'tool_link', seed, false));
    v.goal = { q: any, bad: !free, ...p.position };
  }
  plan() {
    const { m } = this;
    if (!m) return;
    const r = m.plan({
      goal: this.sel.value ? { name: this.sel.value } : { pose: this.pose(), link: 'tool_link' },
      v: 0.6,
      a: 0.6,
    });
    this.made = r.ok ? r : null;
    this.goBtn.disabled = !r.ok;
    if (r.ok) {
      m.display(r);
      this.say.textContent = `Found a way: ${r.points.at(-1).t.toFixed(1)} s long.`;
    } else this.say.textContent = WHY[codeName(r.code)] || codeName(r.code);
    this.sys.emit('panelplan', r);
  }
  async run() {
    const r = this.made;
    if (!r) return;
    this.goBtn.disabled = this.planBtn.disabled = true;
    this.say.textContent = 'Moving…';
    const code = await this.m.execute(r);
    this.planBtn.disabled = false;
    this.made = null;
    this.say.textContent = code === 1 ? 'Done.' : 'Stopped on the way. Read the log.';
    this.sys.emit('panelrun', { ...r, code });
  }
}
void fk;
