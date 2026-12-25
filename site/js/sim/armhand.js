// Moves the hand of a robot arm to a place: inverse kinematics for any MuJoCo
// arm, and a small program that picks things up and stacks them.
import { clamp } from '../engine/util.js';

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const length = (a) => Math.hypot(a[0], a[1], a[2]);

/** Solves A x = b for a small symmetric matrix (Gauss, with the largest pivot). */
function solve(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

export class ArmHand {
  /**
   * ph: the physics. joints: names of the joints from the base to the wrist.
   * tip: the site between the fingers. palm: the body of the hand. ahead and
   * open: where the hand points and in which direction the fingers open, seen
   * from the palm.
   */
  constructor(ph, { joints, tip, palm, ahead = [0, 0, -1], open = [1, 0, 0] }) {
    const { mj, m } = ph;
    this.ph = ph;
    this.d = new mj.MjData(m); // a second robot, only for calculating
    this.joints = joints.map((n) => ph.joints.find((j) => j.name === n));
    this.motors = joints.map((n) => ph.motors.findIndex((a) => a.joint?.name === n));
    this.tip = mj.mj_name2id(m, 6, tip); // 6: a site
    this.palm = ph.bodies.indexOf(palm);
    this.axes = { ahead, open };
  }

  /** Where the hand is: the point between the fingers, where it points, and how the fingers open. */
  pose(d = this.ph.d) {
    const p = [0, 1, 2].map((k) => d.site_xpos[3 * this.tip + k]);
    const R = d.xmat;
    const o = 9 * this.palm;
    const turned = (v) =>
      [0, 1, 2].map((r) => R[o + 3 * r] * v[0] + R[o + 3 * r + 1] * v[1] + R[o + 3 * r + 2] * v[2]);
    const down = turned(this.axes.ahead);
    const open = turned(this.axes.open);
    return { p, down, open };
  }

  /**
   * Finds joint angles that bring the hand to a place.
   * goal: { x, y, z, tilt, yaw }. tilt: 0 points straight down, 90° forward. If
   * the arm cannot do that there, the hand leans a little more or less.
   * yaw: the direction in which the fingers open, or null if it does not matter.
   * Returns { q, miss, tilt }: the angles, how far away the hand still is in
   * metres, and how much it leans.
   */
  find(goal, start = null) {
    const wish = goal.tilt ?? 0.3;
    let best = null;
    for (const lean of [0, 0.15, -0.15, 0.3, -0.3, 0.5, 0.7, 0.9, 1.1, 1.3]) {
      const tilt = clamp(wish + lean, 0, 1.55);
      const r = { ...this.search({ ...goal, tilt }, start, 0.12), tilt };
      if (!best || r.miss < best.miss) best = r;
      if (r.miss < 1e-3) break;
    }
    // The second robot stays in this pose, so that carried() can look at it.
    this.joints.forEach((j, i) => (this.d.qpos[j.q] = best.q[i]));
    this.ph.mj.mj_kinematics(this.ph.m, this.d);
    return best;
  }

  /** A point as the hand sees it, and back: where something is that the hand carries. */
  seen(p, d = this.ph.d) {
    const o = 9 * this.palm;
    const v = [0, 1, 2].map((k) => p[k] - d.site_xpos[3 * this.tip + k]);
    return [0, 1, 2].map((c) => v[0] * d.xmat[o + c] + v[1] * d.xmat[o + 3 + c] + v[2] * d.xmat[o + 6 + c]);
  }
  carried(v, d = this.d) {
    const o = 9 * this.palm;
    return [0, 1, 2].map(
      (r) =>
        d.site_xpos[3 * this.tip + r] +
        d.xmat[o + 3 * r] * v[0] +
        d.xmat[o + 3 * r + 1] * v[1] +
        d.xmat[o + 3 * r + 2] * v[2],
    );
  }

  /** One search. firm: how much the direction of the hand counts. */
  search(goal, start, firm) {
    const { ph, d, joints } = this;
    const { mj, m } = ph;
    d.qpos.set(ph.d.qpos);
    if (start) joints.forEach((j, i) => (d.qpos[j.q] = start[i]));
    const p = [goal.x, goal.y, goal.z];
    const pan = Math.atan2(goal.y, goal.x);
    const tilt = goal.tilt || 0;
    const want = [Math.cos(pan) * Math.sin(tilt), Math.sin(pan) * Math.sin(tilt), -Math.cos(tilt)];
    let miss = 1;
    for (let turn = 0; turn < 120; turn++) {
      mj.mj_kinematics(m, d);
      const now = this.pose(d);
      const e = minus(p, now.p);
      const lean = cross(now.down, want);
      miss = length(e);
      if (miss < 2e-4 && length(lean) < 4e-3 && turn > 3) break;
      const rows = [...e.map((x) => x * 1), ...lean.map((x) => x * firm)];
      if (goal.yaw != null) {
        const o = [Math.cos(goal.yaw), Math.sin(goal.yaw), 0];
        const twist = Math.atan2(dot(cross(now.open, o), now.down), dot(now.open, o));
        rows.push(...now.down.map((x) => x * twist * 0.03));
      }
      const J = joints.map((j) => {
        const axis = [0, 1, 2].map((k) => d.xaxis[3 * j.id + k]);
        const anchor = [0, 1, 2].map((k) => d.xanchor[3 * j.id + k]);
        const line = cross(axis, minus(now.p, anchor));
        const column = [...line, ...axis.map((x) => x * firm)];
        if (goal.yaw != null) {
          const along = dot(axis, now.down);
          column.push(...now.down.map((x) => x * along * 0.03));
        }
        return column;
      });
      const A = J.map((a, i) => J.map((b, k) => a.reduce((s, x, r) => s + x * b[r], i === k ? 2e-5 : 0)));
      const step = solve(
        A,
        J.map((a) => a.reduce((s, x, r) => s + x * rows[r], 0)),
      );
      const most = Math.max(...step.map(Math.abs), 0.25);
      joints.forEach((j, i) => {
        d.qpos[j.q] = clamp(d.qpos[j.q] + (step[i] / most) * 0.25, j.lo, j.hi);
      });
    }
    return { q: joints.map((j) => d.qpos[j.q]), miss };
  }

  /** The angles that the motors hold at the moment. */
  held() {
    return this.motors.map((a) => this.ph.d.ctrl[a]);
  }
  hold(q) {
    this.motors.forEach((a, i) => {
      this.ph.d.ctrl[a] = q[i];
    });
  }

  free() {
    this.d.delete();
  }
}

const smooth = (u) => u * u * (3 - 2 * u);
const TICK = 0.01; // seconds between two commands

/**
 * Picks things up and puts them somewhere else. Every job is a generator that
 * runs until its next command, so the page can show each moment.
 *
 * things: names of the bodies that can be picked up. They are cubes with the
 * edge 2 * half. fixed: how far the finger that does not move is from the tip.
 */
export class Picker {
  constructor(
    ph,
    hand,
    { things, half, gripper = 'gripper', rest, open = 0.75, shut = -0.05, fixed = 0.0194, force = 0.8 },
  ) {
    Object.assign(this, { ph, hand, half, rest, open, shut, fixed });
    this.things = things.map((n) => ph.bodies.indexOf(n));
    this.finger = ph.joints.find((j) => j.name === gripper);
    this.motor = ph.motors.findIndex((a) => a.joint === this.finger);
    // With full force the fingers would press a small cube flat, and it would
    // jump away when they open.
    ph.m.actuator_forcerange.set([-force, force], 2 * this.motor);
    this.q = [...rest];
    this.holding = null; // which thing is in the hand
    this.offset = null; // how it sits there, seen from the hand
    this.way = []; // every goal so far: [angles..., gripper, seconds]
    this.job = null;
    hand.hold(rest);
    ph.d.ctrl[this.motor] = open;
  }

  // ---- facts ----

  where(i) {
    const b = this.things[i];
    return [0, 1, 2].map((k) => this.ph.d.xpos[3 * b + k]);
  }
  /** The direction of a thing, in the plane of the floor. */
  yaw(i) {
    const R = 9 * this.things[i];
    const { xmat } = this.ph.d;
    // Of the three edges, the one that lies flattest tells the direction.
    const edges = [0, 1, 2].map((c) => [xmat[R + c], xmat[R + 3 + c], xmat[R + 6 + c]]);
    const [x, y] = edges.sort((a, b) => Math.abs(a[2]) - Math.abs(b[2]))[0];
    return Math.atan2(y, x);
  }
  /** The thing below a point, or -1. */
  under(x, y) {
    let best = -1;
    this.things.forEach((_, i) => {
      if (i === this.holding) return;
      const p = this.where(i);
      if (Math.hypot(p[0] - x, p[1] - y) < this.half * 1.5 && (best < 0 || p[2] > this.where(best)[2]))
        best = i;
    });
    return best;
  }
  get busy() {
    return !!this.job;
  }

  // ---- movements ----

  *move(q, seconds) {
    const from = this.q;
    this.way.push([...q, this.ph.d.ctrl[this.motor], seconds]);
    const n = Math.max(1, Math.round(seconds / TICK));
    for (let i = 1; i <= n; i++) {
      this.q = from.map((a, k) => a + (q[k] - a) * smooth(i / n));
      this.hand.hold(this.q);
      yield;
    }
  }
  /**
   * Moves the finger until it is there, or until something stops it. It has to
   * stand still for a moment, because it can bounce off.
   */
  *grip(angle) {
    const { ctrl, qpos, qvel } = this.ph.d;
    const { q, v } = this.finger;
    const from = qpos[q];
    let n = 0;
    ctrl[this.motor] = angle;
    for (let still = 0; still < 12 && n < 150; n++) {
      yield;
      still = n > 8 && Math.abs(qvel[v]) < 0.04 ? still + 1 : 0;
    }
    if (Math.abs(from - angle) > 0.02) this.way.push([...this.q, angle, (n + 1) * TICK]);
  }
  *wait(seconds) {
    for (let i = 0; i < seconds / TICK; i++) yield;
  }
  /** As long as the longest way of a joint needs, but never hectic. */
  seconds(q, speed = 2.1) {
    return Math.max(0.35, (Math.max(...q.map((a, i) => Math.abs(a - this.q[i]))) * 1.5) / speed);
  }
  /**
   * The joint angles for the point between the fingers. The fingers open at a
   * right angle to the arm, or up to 45° away from that if the thing lies so.
   */
  aim(x, y, z, turn = 0) {
    const pan = Math.atan2(y, x);
    return this.hand.find({ x, y, z, yaw: pan + Math.PI / 2 + turn }, [pan, -0.6, 0.6, 1.2, 0]);
  }

  // ---- jobs ----

  /** Picks up thing number i. The generator returns whether it worked. */
  *pick(i) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const [x, y, z] = this.where(i);
      const pan = Math.atan2(y, x);
      let turn = (this.yaw(i) - pan) % (Math.PI / 2);
      if (turn > Math.PI / 4) turn -= Math.PI / 2;
      if (turn < -Math.PI / 4) turn += Math.PI / 2;
      // The fixed finger comes down 2.5 mm beside the thing.
      const side = pan + Math.PI / 2 + turn;
      const away = this.fixed - 0.0025 - this.half;
      const [px, py] = [x + Math.cos(side) * away, y + Math.sin(side) * away];
      // Not lower: the tip of the finger swings down 4 mm while it closes.
      const low = this.aim(px, py, z - 0.001, turn);
      if (low.miss > 0.004) return false;
      const high = this.aim(px, py, z + this.half + 0.045, turn);
      if (this.ph.d.ctrl[this.motor] < this.open - 0.05) yield* this.grip(this.open);
      yield* this.move(high.q, this.seconds(high.q));
      yield* this.move(low.q, 0.45);
      yield* this.grip(this.shut);
      yield* this.move(high.q, 0.45);
      const now = this.where(i);
      if (now[2] > z + 0.02) {
        this.holding = i;
        this.lean = low.tilt;
        this.turn = turn;
        this.offset = this.hand.seen(now);
        return true;
      }
      yield* this.grip(this.open);
    }
    return false;
  }
  /** Puts down what is in the hand: on the floor, or on the thing that lies there. */
  *place(x, y) {
    if (this.holding === null) return false;
    const below = this.under(x, y);
    const [gx, gy, ground] = below >= 0 ? this.where(below) : [x, y, -this.half];
    const z = ground + 2 * this.half;
    // Where the hand has to be so that the thing, not the hand, is at the goal.
    // aside: so far away from the fixed finger.
    const spot = (up, aside = 0) => {
      const want = [gx, gy, z + up];
      const goal = [...want];
      let r;
      for (let k = 0; k < 4; k++) {
        const pan = Math.atan2(goal[1], goal[0]);
        const yaw = pan + Math.PI / 2 + this.turn;
        r = this.hand.find({ x: goal[0], y: goal[1], z: goal[2], tilt: this.lean, yaw }, [
          pan,
          -0.6,
          0.6,
          1.2,
          0,
        ]);
        const there = this.hand.carried(this.offset);
        const off = [want[0] - aside * Math.cos(yaw), want[1] - aside * Math.sin(yaw), want[2]];
        for (let c = 0; c < 3; c++) goal[c] += off[c] - there[c];
        r.miss = Math.max(r.miss, Math.hypot(...off.map((x, c) => x - there[c])));
        if (r.miss < 5e-4) break;
      }
      return r;
    };
    const low = spot(0.0015);
    if (low.miss > 0.004) return false;
    const high = spot(0.04);
    yield* this.move(high.q, this.seconds(high.q));
    // Correct what the motors give way under the load, then go down.
    this.offset = this.hand.seen(this.where(this.holding));
    const exact = spot(0.0015);
    yield* this.move(exact.q, 0.55);
    yield* this.wait(0.12);
    // Open a little, take the fixed finger off, and only then go up.
    yield* this.grip(this.ph.d.qpos[this.finger.q] + 0.1);
    this.holding = null;
    const free = spot(0.0015, 0.004);
    yield* this.move(free.q, 0.2);
    yield* this.grip(this.open);
    yield* this.move(spot(0.045, 0.004).q, 0.4);
    return true;
  }
  /** Puts it down there, or somewhere else if the arm cannot reach that place. */
  *placeOr(x, y, spots) {
    if (yield* this.place(x, y)) return;
    for (const [a, b] of spots) if (this.under(a, b) < 0 && (yield* this.place(a, b))) return;
    this.holding = null;
    yield* this.grip(this.open);
  }
  *home() {
    yield* this.move(this.rest, this.seconds(this.rest));
  }

  /** Builds a tower at (x, y) out of all things, takes it apart again, and so on. */
  *show(x, y, spots) {
    for (;;) {
      const order = this.things
        .map((_, i) => i)
        .filter((i) => Math.hypot(this.where(i)[0] - x, this.where(i)[1] - y) > this.half * 2)
        .sort((a, b) => this.where(b)[2] - this.where(a)[2]);
      for (const i of order) if (yield* this.pick(i)) yield* this.placeOr(x, y, spots);
      yield* this.home();
      yield* this.wait(1.6);
      const down = this.things.map((_, i) => i).sort((a, b) => this.where(b)[2] - this.where(a)[2]);
      for (const i of down) {
        const free = spots.find(([a, b]) => this.under(a, b) < 0);
        if (free && (yield* this.pick(i))) yield* this.placeOr(...free, spots);
      }
      yield* this.home();
      yield* this.wait(0.8);
    }
  }

  // ---- the clock ----

  /** Starts a job, for example start(picker.pick(2), done). A running one is dropped. */
  start(job, done = null) {
    this.job = job;
    this.done = done;
  }
  stop() {
    this.job = null;
  }
  /** Called every hundredth of a second by the simulation. */
  tick() {
    if (!this.job) return;
    const r = this.job.next();
    if (!r.done) return;
    const { done } = this;
    this.job = null;
    done?.(r.value);
  }
}
