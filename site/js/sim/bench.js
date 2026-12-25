// The real things around the arm "Reach": a shelf, cans, a crate. The arm can
// bump into them, knock them over, and pick them up. MoveIt knows nothing of
// all this until somebody tells it.
import { clamp, qrot, tfApply, tfInv, tfMul } from '../engine/util.js';
import { ARM, LIM, VMAX, depth, links, touching } from './reach.js';

const UP = { x: 0, y: 0, z: 0, w: 1 };
const at = (x, y, z, q = UP) => ({ t: { x, y, z }, q });
export const box = (id, [x, y, z], d, color = '#c99a63') => ({ id, kind: 'box', d, tf: at(x, y, z), color });
export const can = (id, [x, y, z], color, { r = 0.03, h = 0.1 } = {}) => ({
  id,
  kind: 'cylinder',
  d: [h, r],
  tf: at(x, y, z + h / 2),
  color,
});
// A shelf that opens towards the arm: front edge at x, floors at the heights z.
export function shelf({
  x = 0.42,
  y = 0,
  w = 0.56,
  d = 0.24,
  z = [0.2, 0.44],
  t = 0.018,
  color = '#c99a63',
} = {}) {
  const top = z.at(-1) + t;
  const c = x + d / 2;
  return [
    box('left_side', [c, y + w / 2, top / 2], [d, t, top], color),
    box('right_side', [c, y - w / 2, top / 2], [d, t, top], color),
    ...z.map((h, i) => box(`board_${i + 1}`, [c, y, h + t / 2], [d, w - t, t], color)),
    box('back', [x + d, y, top / 2], [0.01, w, top], '#8c9aa6'),
  ];
}

export class Bench {
  constructor(sys, { solids = [], things = [], marks = [], look = [0.22, 0.26, 0] } = {}) {
    this.sys = sys;
    this.look = look;
    this.solids = solids;
    this.things = things;
    this.marks = marks;
    this.held = null;
    this.bumps = 0;
    this.knocked = [];
    this.drops = 0;
    this.count = 0;
    sys.bench = this;
    sys.emit('world');
  }
  thing(id) {
    return this.things.find((t) => t.id === id);
  }
  set(list) {
    this.solids = list;
    sysWorld(this.sys);
  }
  // The height on which something at (x, y) comes to rest.
  floor(x, y, below, skip) {
    let z = 0;
    for (const b of [...this.solids, ...this.things.filter((t) => t !== skip && !t.held && !t.down)]) {
      const l = tfApply(tfInv(b.tf), { x, y, z: b.tf.t.z });
      const inside =
        b.kind === 'box'
          ? Math.abs(l.x) <= b.d[0] / 2 && Math.abs(l.y) <= b.d[1] / 2
          : Math.hypot(l.x, l.y) <= b.d[1];
      const top = b.tf.t.z + (b.kind === 'box' ? b.d[2] : b.d[0]) / 2;
      if (inside && top <= below + 0.004 && top > z) z = top;
    }
    return z;
  }
  topple(t, away) {
    if (t.down) return;
    t.down = true;
    this.knocked.push(t.id);
    const a = Math.atan2(away.y, away.x);
    const s = Math.SQRT1_2;
    t.to = at(
      t.tf.t.x + Math.cos(a) * 0.05,
      t.tf.t.y + Math.sin(a) * 0.05,
      this.floor(t.tf.t.x, t.tf.t.y, t.tf.t.z, t) + t.d[1],
      { x: -Math.sin(a) * s, y: Math.cos(a) * s, z: 0, w: s },
    );
    this.sys.emit('knock', t);
  }
  let(t, tool) {
    t.held = false;
    this.held = null;
    const axis = qrot(t.tf.q, { x: 0, y: 0, z: 1 });
    const h = t.d[0];
    const low = t.tf.t.z - h / 2;
    const rest = this.floor(t.tf.t.x, t.tf.t.y, low + 0.01, t);
    if (Math.abs(axis.z) < 0.9) {
      this.topple(t, axis);
      this.drops++;
    } else {
      if (low - rest > 0.06) {
        this.drops++;
        t.fell = true;
      }
      t.to = at(t.tf.t.x, t.tf.t.y, rest + h / 2);
    }
    void tool;
    this.sys.emit('grip', this);
  }
  move(dt) {
    for (const t of this.things)
      if (t.to) {
        const k = Math.min(1, dt * 9);
        const a = t.tf;
        const b = t.to;
        const z = b.t.z - a.t.z;
        t.tf = {
          t: {
            x: a.t.x + (b.t.x - a.t.x) * k,
            y: a.t.y + (b.t.y - a.t.y) * k,
            z: Math.abs(z) < 0.002 ? b.t.z : a.t.z + Math.sign(z) * Math.min(Math.abs(z), dt * 1.2),
          },
          q: k > 0.99 || Math.abs(z) < 0.002 ? b.q : a.q,
        };
        t.inv = t.pts = null;
        if (Math.abs(b.t.z - t.tf.t.z) < 1e-4 && Math.hypot(b.t.x - t.tf.t.x, b.t.y - t.tf.t.y) < 1e-3) {
          t.tf = b;
          t.to = null;
          t.inv = null;
        }
      }
  }
}
const sysWorld = (sys) => sys.emit('world');

// The arm itself, as ros2_control's hardware. Positions follow the commands
// until the arm leans on something solid: there it stops.
export class ReachArm {
  constructor(sys, pos = [0, -1.1, 2.2, 0, 0.9, 0, 0.04]) {
    this.sys = sys;
    this.reach = true;
    this.joints = [...ARM, 'left_finger_joint'];
    this.lim = LIM;
    this.grip = 6;
    this.pos = [...pos];
    this.cmd = [...pos];
    this.vel = pos.map(() => 0);
    this.blocked = null;
    sys.arm = this;
    if (!sys.bench) new Bench(sys);
    else sys.emit('world');
  }
  get bench() {
    return this.sys.bench;
  }
  // Somebody takes the arm out of the shelf by hand and puts it back to rest.
  rescue(ms = 900) {
    this.sys.sched.after(ms, () => {
      this.loose = true;
      this.cmd = [0, -1.1, 2.2, 0, 0.9, 0, this.pos[6]];
    });
  }
  get held() {
    return !!this.bench?.held;
  }
  tool() {
    return links(this.pos).tool_link;
  }
  step(dt) {
    const w = this.bench;
    const next = this.pos.map((q, i) => {
      const top = i === 6 ? 0.1 : VMAX * 1.3;
      return q + clamp((this.cmd[i] - q) / dt, -top, top) * dt;
    });
    if (this.stall !== undefined && next[6] < this.stall) next[6] = this.stall;
    const heldBody = w?.held && { ...w.held, tf: w.heldTf, pts: (w.held.pts0 ??= null) };
    // Contact is checked at every second step; that is every 20 ms.
    if (this.loose && Math.max(...next.map((q, i) => Math.abs(q - this.cmd[i]))) < 1e-3) this.loose = false;
    if (
      w &&
      !this.loose &&
      (this.k = (this.k || 0) + 1) % 2 === 0 &&
      next.some((q, i) => Math.abs(q - this.pos[i]) > 1e-6)
    ) {
      const hit = touching(next, w.solids, { slack: 0.003, held: heldBody ? [heldBody] : [] });
      if (hit) {
        if (!this.blocked) {
          this.blocked = hit;
          w.bumps++;
          this.sys.emit('bump', { a: hit[0], b: hit[1] });
        }
        this.cmd = [...this.pos];
        this.vel = this.vel.map(() => 0);
        return;
      }
      this.blocked = null;
      const L = links(next);
      for (const t of w.things)
        if (!t.held && !t.down) {
          const near =
            Math.hypot(t.tf.t.x - L.hand_link.t.x, t.tf.t.y - L.hand_link.t.y, t.tf.t.z - L.hand_link.t.z) <
              0.6 || true;
          if (!near) continue;
          const all = [];
          touching(next, [t], {
            slack: 0.004,
            table: false,
            all,
            held: heldBody && heldBody.id !== t.id ? [heldBody] : [],
          });
          const who = all.filter((x) => x[1] === t.id).map((x) => x[0]);
          if (!who.length) continue;
          const closing = next[6] < this.pos[6] - 1e-6 && who.every((n) => /finger/.test(n));
          if (closing) continue;
          const p = L[who[0]]?.t || L.tool_link.t;
          w.topple(t, { x: t.tf.t.x - p.x, y: t.tf.t.y - p.y });
        }
    }
    this.vel = next.map((q, i) => (q - this.pos[i]) / dt);
    this.pos = next;
    if (!w) return;
    w.move(dt);
    const tool = links(next).tool_link;
    if (w.held) {
      w.held.tf = tfMul(tool, w.heldTf);
      w.held.inv = null;
      if (next[6] > w.held.d[1] + 0.003) {
        this.stall = undefined;
        w.let(w.held, tool);
      }
    } else if (next[6] < 0.0395)
      for (const t of w.things)
        if (!t.down && !t.to && t.kind === 'cylinder') {
          // Between the fingers? The axis of the can must run between them.
          const l = tfMul(tfInv(tool), t.tf);
          const ax = qrot(l.q, { x: 0, y: 0, z: 1 });
          if (Math.abs(ax.y) > 0.35) continue;
          const along = -(l.t.x * ax.x + l.t.y * ax.y + l.t.z * ax.z);
          const p = { x: l.t.x + ax.x * along, y: l.t.y + ax.y * along, z: l.t.z + ax.z * along };
          if (
            Math.abs(along) > t.d[0] / 2 - 0.006 ||
            Math.abs(p.z) > 0.022 ||
            Math.abs(p.x) > 0.022 ||
            Math.abs(p.y) > 0.012
          )
            continue;
          if (next[6] <= t.d[1] + 0.0008) {
            this.stall = t.d[1];
            this.pos[6] = t.d[1];
            w.held = t;
            t.held = true;
            t.to = null;
            w.heldTf = { t: { x: l.t.x - p.x * 0, y: l.t.y - p.y, z: l.t.z }, q: l.q };
            w.count++;
            this.sys.emit('grip', w);
            break;
          }
        }
  }
  near(p, d = 0.02) {
    const t = this.tool().t;
    return Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) < d;
  }
}
void depth;
