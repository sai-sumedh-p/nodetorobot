// Controllers for the robots of the physics lab, written like the programs that
// run on real robots: read the sensors, compare with the goal, set the motors.
// Each has go: { ahead, turn, up }, what the person wants, from -1 to 1.
import { clamp } from '../engine/util.js';

const TICK = 0.01; // seconds between two commands

/** Roll, pitch and yaw from the quaternion of a free body. */
export function attitude(ph) {
  const [w, x, y, z] = [3, 4, 5, 6].map((i) => ph.d.qpos[i]);
  return {
    roll: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
    pitch: Math.asin(clamp(2 * (w * y - z * x), -1, 1)),
    yaw: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
  };
}
/** Moves slowly towards a goal, so that nothing jerks. */
const ease = (now, goal, most) => now + clamp(goal - now, -most, most);

/** Two wheels: the motors push the wheels under the point to which the robot falls. */
export class Balance {
  constructor(ph, gains = { lean: 4, turn: 0.3, speed: 0.6, place: 0.6 }) {
    this.ph = ph;
    this.gains = { ...gains };
    this.go = { ahead: 0, turn: 0 };
    this.reset();
  }
  reset() {
    this.want = { place: 0, speed: 0, spin: 0 };
  }
  tick() {
    const { ph, gains, go, want } = this;
    const { d, joints } = ph;
    const R = 0.05; // radius of the wheels
    const [left, right] = joints;
    const place = ((d.qpos[left.q] + d.qpos[right.q]) / 2) * R;
    const speed = ((d.qvel[left.v] + d.qvel[right.v]) / 2) * R;
    const { pitch } = attitude(ph);
    want.speed = ease(want.speed, go.ahead * 0.45, 0.006);
    want.spin = ease(want.spin, go.turn * 2.6, 0.08);
    want.place += want.speed * TICK;
    if (Math.abs(place - want.place) > 0.4) want.place = place; // pushed far away: stay here
    if (Math.abs(pitch) > 0.9) {
      d.ctrl.fill(0); // it has fallen
      return;
    }
    const effort =
      gains.lean * pitch +
      gains.turn * d.qvel[4] +
      gains.speed * (speed - want.speed) +
      gains.place * (place - want.place);
    const twist = 0.06 * (want.spin - d.qvel[5]);
    d.ctrl[0] = clamp(effort - twist, -0.5, 0.5);
    d.ctrl[1] = clamp(effort + twist, -0.5, 0.5);
  }
}

/** Four legs in a trot: two diagonal legs swing while the other two push. */
export class Trot {
  constructor(ph, gait = { steps: 4, swing: 0.2, lift: 0.4, turn: 0.45 }) {
    this.ph = ph;
    this.gait = { ...gait };
    this.go = { ahead: 0, turn: 0 };
    this.reset();
  }
  reset() {
    this.t = 0;
    this.size = 0; // 0: stands, 1: full steps
    this.now = { ahead: 0, turn: 0 };
  }
  tick() {
    const { ph, gait, go, now } = this;
    const HIP = -0.65; // the pose in which it stands
    const KNEE = 1.3;
    now.ahead = ease(now.ahead, go.ahead, 0.03);
    now.turn = ease(now.turn, go.turn, 0.03);
    const moves = Math.abs(now.ahead) + Math.abs(now.turn) > 0.03;
    this.size = ease(this.size, moves ? 1 : 0, 0.025);
    if (this.size > 0) this.t += TICK;
    else this.t = 0;
    // front left, front right, rear left, rear right
    [0, Math.PI, Math.PI, 0].forEach((phase, leg) => {
      const a = 2 * Math.PI * gait.steps * this.t + phase;
      const side = leg % 2 ? 1 : -1;
      const swing = gait.swing * clamp(now.ahead + side * now.turn * gait.turn, -1.2, 1.2);
      ph.d.ctrl[2 * leg] = HIP + this.size * swing * Math.cos(a);
      ph.d.ctrl[2 * leg + 1] = KNEE + this.size * gait.lift * Math.max(0, Math.sin(a));
    });
  }
}

/** Four propellers: height and place give the lean, the lean gives the thrusts. */
export class Hover {
  constructor(ph, gains = { height: 6, lean: 2.6, brake: 0.42 }) {
    this.ph = ph;
    this.gains = { ...gains };
    this.go = { ahead: 0, turn: 0, up: 0, side: 0 };
    this.reset();
  }
  reset() {
    this.want = { x: 0, y: 0, z: 0.6, yaw: 0 };
  }
  tick() {
    const { ph, gains, go, want } = this;
    const { d, m } = ph;
    const { roll, pitch, yaw } = attitude(ph);
    const g = Math.max(0.5, -m.opt.gravity[2]);
    const mass = m.body_subtreemass[1];
    want.yaw += go.turn * 1.8 * TICK;
    want.z = clamp(want.z + go.up * 0.8 * TICK, 0.12, 3);
    const [c, s] = [Math.cos(want.yaw), Math.sin(want.yaw)];
    const v = 1.1 * TICK;
    want.x += (go.ahead * c - go.side * s) * v;
    want.y += (go.ahead * s + go.side * c) * v;
    // How fast it should move to get there, and how much it should lean for that.
    const ax = clamp(3.2 * (want.x - d.qpos[0]) - 2.4 * d.qvel[0], -4, 4);
    const ay = clamp(3.2 * (want.y - d.qpos[1]) - 2.4 * d.qvel[1], -4, 4);
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const wantPitch = clamp((ax * cy + ay * sy) / g, -0.4, 0.4);
    const wantRoll = clamp((ax * sy - ay * cy) / g, -0.4, 0.4);
    const lift =
      (mass * (g + gains.height * (want.z - d.qpos[2]) - 4 * d.qvel[2])) /
      Math.max(0.5, Math.cos(roll) * Math.cos(pitch));
    const spin = Math.atan2(Math.sin(want.yaw - yaw), Math.cos(want.yaw - yaw));
    const k = mass * 0.9;
    const tr = k * (gains.lean * (wantRoll - roll) - gains.brake * d.qvel[3]);
    const tp = k * (gains.lean * (wantPitch - pitch) - gains.brake * d.qvel[4]);
    const ty = k * (0.9 * spin - 0.35 * d.qvel[5]);
    // front left, front right, rear left, rear right
    [
      [1, -1, -1],
      [-1, -1, 1],
      [1, 1, 1],
      [-1, 1, -1],
    ].forEach(([r, p, y], i) => {
      d.ctrl[i] = clamp(lift / 4 + r * tr + p * tp + y * ty, 0, 5);
    });
  }
}

// ---- controllers for the models of other people ----

const BEND = 0.4; // this many rad away from its goal, a motor uses all its force
const BRAKE = 0.04;

/** Is the loose body of the model the right way up? 1: as at the beginning, 0: on its side, -1: on its back. */
export function upright(ph) {
  const axis = (q) => {
    const [w, x, y, z] = q;
    return [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  };
  const now = axis(ph.d.qpos.slice(3, 7));
  return ph.stood ? now.reduce((s, a, i) => s + a * ph.stood[i], 0) : ((ph.stood = now), 1);
}

/**
 * Motors that push with a force: every joint is pulled to its goal, like a spring with a brake.
 * That happens in every step of the physics. A hundred times a second is too slow for light legs,
 * they begin to tremble.
 */
export class Hold {
  /** stiff: how hard each motor pulls, in Nm for each rad. Without it, that follows from its largest force. */
  constructor(ph, { bend = BEND, brake = BRAKE, stiff = null } = {}) {
    const { m } = ph;
    Object.assign(this, { ph, brake });
    // A motor makes the force gain * command + a + b * angle + c * speed. So it can be asked for a force,
    // even if it was made to follow an angle.
    this.motors = ph.motors.map((a, i) => ({
      ...a.joint,
      lo: a.lo,
      hi: a.hi,
      stiff: stiff ? stiff[i] : (a.hi * m.actuator_gainprm[10 * i]) / bend,
      gain: m.actuator_gainprm[10 * i],
      bias: m.actuator_biastype[i] ? [0, 1, 2].map((k) => m.actuator_biasprm[10 * i + k]) : [0, 0, 0],
    }));
    this.first = ph.motors.map((a) => a.joint.first);
    this.reset();
    ph.reflex = () => this.pull();
  }
  reset() {
    this.goals = [...this.first];
  }
  tick() {}
  pull() {
    const { d } = this.ph;
    this.motors.forEach(({ q, v, lo, hi, stiff, gain, bias }, i) => {
      const [angle, speed] = [d.qpos[q], d.qvel[v]];
      const force = stiff * (this.goals[i] - angle - this.brake * speed);
      d.ctrl[i] = clamp((force - bias[0] - bias[1] * angle - bias[2] * speed) / gain, lo, hi);
    });
  }
}

/** Motors that follow an angle: they swing one after the other, as long as it is switched on. */
export class Wave {
  constructor(ph) {
    this.ph = ph;
    this.on = false;
  }
  go() {
    this.on = true;
    this.t = 0;
    this.from = Array.from(this.ph.d.ctrl);
  }
  stop() {
    this.on = false;
  }
  reset() {
    this.stop();
  }
  takeOver() {
    this.stop();
  }
  tick() {
    if (!this.on) return;
    this.t += TICK;
    const grow = Math.min(1, this.t / 2);
    this.ph.motors.forEach((a, i) => {
      const far = 0.125 * (a.hi - a.lo) * grow;
      // It begins where the motor stands and swings around its first value.
      const home = this.from[i] + (a.start - this.from[i]) * grow;
      this.ph.d.ctrl[i] = clamp(home + far * Math.sin(this.t - 0.6 * i * grow), a.lo, a.hi);
    });
  }
}

/** Does a robot stay on its feet when only its joints are held? It is tried out, and then set back. */
export function staysUp(ph, brain, seconds = 1.6) {
  upright(ph);
  const high = ph.d.qpos[2];
  for (let t = 0; t < seconds; t += TICK) {
    brain?.tick();
    ph.advance(TICK);
  }
  const ok = upright(ph) > 0.8 && ph.d.qpos[2] > 0.6 * high;
  ph.reset();
  brain?.reset();
  return ok;
}

/** One leg of a robot dog, read from its model: three joints in a row, and the point that touches the floor. */
function legOf(ph, motors) {
  const { m, d } = ph;
  const joint = (i) => m.jnt_bodyid[ph.motors[i].joint.id];
  // Everything is seen from the body, because a model may begin with its nose in any direction.
  const R = d.xmat.slice(9, 18);
  const turned = (v) => [0, 1, 2].map((c) => R[c] * v[0] + R[3 + c] * v[1] + R[6 + c] * v[2]);
  const way = (o, k) => turned([0, 1, 2].map((c) => o[3 * k + c]));
  const at = (o, k) => turned([0, 1, 2].map((c) => o[3 * k + c] - d.xpos[3 + c]));
  const [hip, thigh, calf] = motors.map((i) => ph.motors[i].joint.id);
  const axis = [hip, thigh, calf].map((k) => way(d.xaxis, k));
  if (Math.abs(axis[0][0]) < 0.8 || Math.abs(axis[1][1]) < 0.8 || Math.abs(axis[2][1]) < 0.8) return null;
  // The foot is the lowest thing below the knee.
  const below = (b) => {
    for (let x = b; x > 0; x = m.body_parentid[x]) if (x === joint(motors[2])) return true;
    return false;
  };
  let foot = null;
  for (let g = 0; g < m.ngeom; g++) {
    if (!below(m.geom_bodyid[g])) continue;
    const p = at(d.geom_xpos, g);
    const low = p[2] - (m.geom_type[g] === 2 ? m.geom_size[3 * g] : 0);
    if (!foot || low < foot.low) foot = { low, p };
  }
  if (!foot) return null;
  const [a, k] = [at(d.xanchor, thigh), at(d.xanchor, calf)];
  // Seen from the side. An angle of zero points down, and a positive one forwards.
  const side = (p, q) => [q[0] - p[0], q[2] - p[2]];
  const angle = ([x, z]) => Math.atan2(x, -z);
  const [upper, lower, whole] = [side(a, k), side(k, foot.p), side(a, foot.p)];
  return {
    motors,
    sign: [Math.sign(axis[0][0]), Math.sign(axis[1][1]), Math.sign(axis[2][1])],
    long: [Math.hypot(...upper), Math.hypot(...lower)],
    home: [angle(upper), angle(lower)],
    knee: Math.sign(angle(upper) - angle(whole)) || 1,
    foot: whole,
    front: Math.sign(a[0]) || 1,
    left: Math.sign(a[1]) || 1,
  };
}

/**
 * Lets a robot dog trot. Two diagonal feet push the floor back while the other two swing forwards,
 * and every foot lands a little further towards where the body falls.
 */
export class DogWalk {
  /** Knows a dog by its body: four legs with three motors each. Returns null for everything else. */
  static of(ph) {
    if (!ph.loose || ph.motors.length !== 12 || ph.motors.some((a) => !a.joint)) return null;
    const { m } = ph;
    const legs = new Map();
    ph.motors.forEach((a, i) => {
      let b = m.jnt_bodyid[a.joint.id];
      let deep = 0;
      while (b > 1 && m.body_parentid[b] !== 1) {
        b = m.body_parentid[b];
        deep++;
      }
      legs.set(b, [...(legs.get(b) || []), [deep, i]]);
    });
    if (legs.size !== 4 || [...legs.values()].some((l) => l.length !== 3)) return null;
    const list = [...legs.values()].map((l) =>
      legOf(
        ph,
        l.sort((x, y) => x[0] - y[0]).map((x) => x[1]),
      ),
    );
    const corners = new Set(list.map((l) => l && `${l.front} ${l.left}`));
    return list.includes(null) || corners.size < 4 ? null : new DogWalk(ph, list);
  }
  constructor(ph, legs) {
    this.ph = ph;
    this.legs = legs;
    this.high = Math.max(...legs.map((l) => -l.foot[1])); // from the hips to the floor
    this.gait = {
      steps: 3 * Math.sqrt(0.265 / this.high),
      stride: 0.2 * Math.sqrt(this.high / 0.265), // a tall dog could step further, but it would fall in curves
      lift: this.high * 0.26,
    };
    this.go = { ahead: 0, turn: 0 };
    this.first = ph.motors.map((a) => a.joint.first);
    // Heavy and tall dogs need stronger legs, and the knees carry the most.
    const load = ph.m.body_subtreemass[1] * 9.81 * this.high;
    const stiff = [];
    for (const l of legs) l.motors.forEach((i, k) => (stiff[i] = load * (k === 2 ? 7.7 : 4)));
    this.hold = new Hold(ph, { brake: 0.05, stiff });
    this.reset();
  }
  reset() {
    this.t = 0;
    this.size = 0; // 0: stands, 1: full steps
    this.now = { ahead: 0, turn: 0 };
    this.calm = 0;
    this.speed = [0, 0];
    this.spin = 0;
    for (const l of this.legs) l.land = [0, 0]; // how far its foot was set aside, to catch the body
    this.hold.reset();
  }
  /** Moves one foot by (ahead, up, aside) from where it stands at the beginning. */
  put(leg, ahead, up, aside) {
    const [a, b] = leg.long;
    const x = leg.foot[0] + ahead;
    const z = Math.min(leg.foot[1] + up, -0.2 * this.high);
    const far = clamp(Math.hypot(x, z), Math.abs(a - b) + 1e-3, 0.995 * (a + b));
    const upper =
      Math.atan2(x, -z) + leg.knee * Math.acos(clamp((a * a + far * far - b * b) / (2 * a * far), -1, 1));
    const lower = Math.atan2(x - a * Math.sin(upper), -(z + a * Math.cos(upper)));
    const turns = [
      clamp(aside / this.high, -0.35, 0.35),
      leg.home[0] - upper,
      upper - leg.home[0] - (lower - leg.home[1]),
    ];
    leg.motors.forEach((i, k) => {
      this.hold.goals[i] = this.first[i] + turns[k] * leg.sign[k];
    });
  }
  tick() {
    const { ph, go, now, gait, speed } = this;
    const { d } = ph;
    now.ahead = ease(now.ahead, go.ahead, 0.02);
    now.turn = ease(now.turn, go.turn, 0.03);
    const { yaw } = attitude(ph);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    // Every step shakes the body, so the average of the last moments counts.
    speed[0] += 0.08 * (d.qvel[0] * c + d.qvel[1] * s - speed[0]);
    speed[1] += 0.08 * (d.qvel[1] * c - d.qvel[0] * s - speed[1]);
    this.spin += 0.08 * (d.qvel[5] - this.spin);
    const wish = now.ahead * gait.stride * gait.steps * 2;
    // It steps to drive, and after a push until it stands calmly again.
    const asked = Math.abs(now.ahead) + Math.abs(now.turn) > 0.03;
    const shaken = Math.hypot(...speed) > (this.size > 0 ? 0.1 : 0.3);
    this.calm = asked || shaken ? 0 : this.calm + TICK;
    this.size = ease(this.size, asked || (this.size > 0 ? this.calm < 0.3 : shaken) ? 1 : 0, 0.04);
    if (this.size > 0) this.t += TICK;
    else this.t = 0;
    const big = this.high / 0.265;
    const turn = clamp(now.turn + 0.3 * ((now.turn * 1.1) / big - this.spin), -1.2, 1.2) / Math.sqrt(big);
    for (const leg of this.legs) {
      const phase = leg.front === leg.left ? 0 : Math.PI;
      const a = (2 * Math.PI * gait.steps * this.t + phase) % (2 * Math.PI);
      const swings = a < Math.PI;
      // Along the step: from the back to the front in the air, and evenly back on the floor.
      const u = swings ? -Math.cos(a) : 1 - (2 * (a - Math.PI)) / Math.PI;
      if (swings) {
        leg.land[0] = ease(leg.land[0], clamp(0.16 * (speed[0] - wish), -0.1, 0.1) * big, 0.012 * big);
        leg.land[1] = ease(leg.land[1], clamp(0.16 * speed[1], -0.08, 0.08) * big, 0.012 * big);
      }
      const step = (gait.stride / 2) * clamp(now.ahead - leg.left * turn * 0.4, -1.2, 1.2);
      this.put(
        leg,
        this.size * (step * u + leg.land[0]),
        this.size * (swings ? gait.lift * Math.sin(a) : -0.02 * big),
        this.size * (leg.land[1] + leg.front * turn * 0.045 * big * u),
      );
    }
  }
}

/**
 * Flies any drone whose motors act on the body itself. What each motor does is measured in the
 * model: a little of it is switched on, and the engine says how the drone would speed up.
 */
export class Flyer {
  static of(ph) {
    if (!ph.loose || ph.joints.length || ph.motors.length < 4 || ph.m.nv !== 6) return null;
    const f = new Flyer(ph);
    return f.inverse ? f : null;
  }
  constructor(ph) {
    this.ph = ph;
    this.go = { ahead: 0, turn: 0, up: 0, side: 0 };
    this.measure();
    // A drone with weak motors has to lean less and to answer more slowly, or it cannot stop leaning.
    const w = Math.min(9.5, Math.sqrt(this.strong / 0.12));
    this.gains = { height: 6, lean: w * w, brake: 1.7 * w };
    this.most = Math.min(0.4, (0.8 * this.strong) / (w * w));
    this.pace = Math.min(1.8, w / 3.2);
    this.high = Math.max(ph.d.qpos[2], 0.3 + ph.size * 0.4);
    this.reset();
  }
  measure() {
    const { ph } = this;
    const { mj, m, d } = ph;
    const keep = Array.from(d.ctrl);
    const pose = Array.from(d.qpos);
    d.qpos.set([1, 0, 0, 0], 3);
    d.qpos[2] += 2; // away from the floor
    d.qvel.fill(0);
    const read = () => {
      mj.mj_forward(m, d);
      return [2, 3, 4, 5].map((i) => d.qacc[i]);
    };
    d.ctrl.fill(0);
    const none = read();
    const columns = ph.motors.map((a, i) => {
      const bit = (a.hi || 1) * 0.1;
      d.ctrl[i] = bit;
      const r = read().map((x, k) => (x - none[k]) / bit);
      d.ctrl[i] = 0;
      return r;
    });
    d.qpos.set(pose);
    d.ctrl.set(keep);
    mj.mj_forward(m, d);
    // How fast it can begin to roll and to pitch at most, in rad/s².
    this.strong = Math.min(
      ...[1, 2].map((r) =>
        columns.reduce((s, c, i) => s + (Math.abs(c[r]) * (ph.motors[i].hi - ph.motors[i].lo)) / 2, 0),
      ),
    );
    this.inverse = invert([0, 1, 2, 3].map((r) => columns.slice(0, 4).map((c) => c[r])));
  }
  reset() {
    const q = this.ph.d.qpos;
    this.want = { x: q[0], y: q[1], z: q[2], yaw: attitude(this.ph).yaw };
    this.goal = this.high;
  }
  tick() {
    const { ph, gains, go, want } = this;
    const { d, m } = ph;
    const { roll, pitch, yaw } = attitude(ph);
    const g = Math.max(0.5, -m.opt.gravity[2]);
    want.yaw += go.turn * 1.8 * TICK;
    this.goal = clamp(this.goal + go.up * 0.8 * TICK, 0.08, 4);
    // Small drones rise slowly, or nobody could watch them.
    want.z = ease(want.z, this.goal, Math.min(0.8, ph.size) * TICK);
    const [c, s] = [Math.cos(want.yaw), Math.sin(want.yaw)];
    const v = 0.5 * this.pace * TICK;
    want.x += (go.ahead * c - go.side * s) * v;
    want.y += (go.ahead * s + go.side * c) * v;
    const { pace, most } = this;
    const push = (i, goal) =>
      clamp(pace * pace * (goal - d.qpos[i]) - 1.5 * pace * d.qvel[i], -most * g, most * g);
    const [ax, ay] = [push(0, want.x), push(1, want.y)];
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    const wantPitch = (ax * cy + ay * sy) / g;
    const wantRoll = (ax * sy - ay * cy) / g;
    const spin = Math.atan2(Math.sin(want.yaw - yaw), Math.cos(want.yaw - yaw));
    // The speeding up that it needs: upwards, and around its three axes.
    const need = [
      (g + gains.height * (want.z - d.qpos[2]) - 4 * d.qvel[2]) /
        Math.max(0.5, Math.cos(roll) * Math.cos(pitch)),
      gains.lean * (wantRoll - roll) - gains.brake * d.qvel[3],
      gains.lean * (wantPitch - pitch) - gains.brake * d.qvel[4],
      gains.lean * 0.1 * spin - gains.brake * 0.33 * d.qvel[5],
    ];
    this.inverse.forEach((row, i) => {
      const a = ph.motors[i];
      d.ctrl[i] = clamp(
        row.reduce((sum, x, k) => sum + x * need[k], 0),
        a.lo,
        a.hi,
      );
    });
  }
}
/** The inverse of a small matrix, or null if there is none. */
function invert(A) {
  const n = A.length;
  const M = A.map((r, i) => [...r, ...r.map((_, k) => (k === i ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (!(Math.abs(M[p][c]) > 1e-6)) return null;
    [M[c], M[p]] = [M[p], M[c]];
    const k = M[c][c];
    M[c] = M[c].map((x) => x / k);
    for (let r = 0; r < n; r++) {
      const f = M[r][c];
      if (r !== c) M[r] = M[r].map((x, j) => x - f * M[c][j]);
    }
  }
  return M.map((r) => r.slice(n));
}
