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
