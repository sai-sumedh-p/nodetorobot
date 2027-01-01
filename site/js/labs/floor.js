// A robot on a flat floor with boxes, seen from above. The labs "Block editor", "Route planner" and "Dynamics
// lab" use it. It is much simpler than the simulator with ROS 2, so it can run hundreds of tries in a moment.
// The labs began as code that ChatGPT (Codex) wrote for this site.
import { integrate, noisy, resetMotion, state } from './dynamics.js';

export const TAU = 2 * Math.PI;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const fix = (x, n = 2) => Number(x.toFixed(n));

/** Floors: size, boxes [x, y, width, depth, height, 'cone'], where the robot starts, and a flag, in metres. */
export const FLOORS = {
  runway: {
    name: 'Runway',
    w: 10,
    h: 5,
    boxes: [
      [3.85, 0, 0.8, 2, 1.1],
      [-1, 1.6, 0.5, 0.5, 0.65, 'cone'],
      [-1, -1.6, 0.5, 0.5, 0.65, 'cone'],
    ],
    start: [-3, 0, 0],
    flag: [2.6, 1.9],
  },
  depot: {
    name: 'Depot',
    w: 9,
    h: 6,
    boxes: [
      [-3, 1.9, 1, 1, 1],
      [1.55, 1.85, 1.2, 1.1, 1.5],
      [-0.6, -1.9, 0.9, 0.9, 0.9],
      [3, -1.65, 0.55, 0.55, 0.7, 'cone'],
      [-2, 1.15, 0.55, 0.55, 0.7, 'cone'],
    ],
    start: [-2.8, 0, 0],
    flag: [3.7, 2.2],
  },
  yard: {
    name: 'Yard',
    w: 10,
    h: 7,
    boxes: [
      [-2.4, 1.4, 1, 2, 1.3],
      [0.1, 0, 1, 2, 1],
      [2.6, -1.4, 1, 2, 1.4],
      [-3, -2.55, 0.6, 0.6, 0.7, 'cone'],
      [3.4, 2.6, 0.6, 0.6, 0.7, 'cone'],
    ],
    start: [-3.9, -1.5, 0],
    flag: [3.9, 1.3],
  },
  empty: { name: 'Empty floor', w: 8, h: 6, boxes: [], start: [0, 0, 0], flag: [3, 2] },
};

/** Does a round robot touch a wall or a box? */
export const collision = (m, x, y, r) =>
  Math.abs(x) > m.w / 2 - r ||
  Math.abs(y) > m.h / 2 - r ||
  m.boxes.some(
    ([cx, cy, w, h]) =>
      Math.hypot(Math.max(0, Math.abs(x - cx) - w / 2), Math.max(0, Math.abs(y - cy) - h / 2)) < r,
  );

/** How far a beam goes until it meets something. */
export function ray(m, x, y, t) {
  const dx = Math.cos(t) || 1e-10;
  const dy = Math.sin(t) || 1e-10;
  let best = Math.min(((Math.sign(dx) * m.w) / 2 - x) / dx, ((Math.sign(dy) * m.h) / 2 - y) / dy);
  for (const [cx, cy, w, h] of m.boxes) {
    const a = (cx - w / 2 - x) / dx;
    const b = (cx + w / 2 - x) / dx;
    const c = (cy - h / 2 - y) / dy;
    const d = (cy + h / 2 - y) / dy;
    const near = Math.max(Math.min(a, b), Math.min(c, d));
    const far = Math.min(Math.max(a, b), Math.max(c, d));
    if (near >= 0 && far >= near) best = Math.min(best, near);
  }
  return best;
}

const SHAPE = { base: 0.5, radius: 0.16, cap: 1.2, dynamic: false };

export class FloorRobot {
  /** floor: one of FLOORS, or a map of the same form. setup: see SHAPE, and the settings in dynamics.js. */
  constructor(floor, setup = {}) {
    this.c = { ...SHAPE, ...setup };
    this.m = floor;
    this.reset();
  }
  reset() {
    [this.x, this.y, this.t] = this.m.start;
    Object.assign(this, { v: 0, w: 0, left: 0, right: 0, distance: 0, time: 0, hits: 0, steps: 0 });
    Object.assign(this, { hit: false, run: null, frames: [], trace: [], target: 0, gates: [] });
    resetMotion(this);
    this.record();
  }
  get size() {
    return this.c.base / 2 + 0.085;
  }
  /** The distance straight ahead. */
  get front() {
    return ray(this.m, this.x, this.y, this.t);
  }
  /** A lidar with 36 beams. The first one points forward, the next ones go round to the left. */
  get scan() {
    const deviation = this.c.dynamic ? this.c.noise : 0;
    return Array.from({ length: 36 }, (_, i) =>
      fix(
        noisy(ray(this.m, this.x, this.y, this.t + (i * TAU) / 36), Math.floor(this.steps / 5), i, deviation),
        3,
      ),
    );
  }
  /** What odometry says: where it is now, seen from where it started. */
  get pose() {
    const [x0, y0, t0] = this.m.start;
    const [dx, dy] = [this.x - x0, this.y - y0];
    const [c, s] = [Math.cos(t0), Math.sin(t0)];
    return { x: dx * c + dy * s, y: dy * c - dx * s, yaw: this.t - t0 };
  }
  record() {
    const { x, y, t, v, w, time, hits, left, right, distance, front, target } = this;
    this.frames.push({
      ...(this.c.dynamic
        ? { ...state(this), scan: noisy(front, Math.floor(this.steps / 5), 0, this.c.noise) }
        : {}),
      ...{ x, y, t, v, w, time, hits, left, right, distance, front, target },
    });
    if (this.frames.length > 1200) this.frames.shift();
    const last = this.trace.at(-1);
    if (!last || Math.hypot(x - last.x, y - last.y) > 0.045) this.trace.push({ x, y, time });
    if (this.trace.length > 650) this.trace.shift();
  }
  stop() {
    this.run = null;
    for (const k of ['v', 'w', 'wl', 'wr', 'side', 'commandV', 'commandW']) this[k] = 0;
  }
  /** A command like a Twist message. As in a real driver, it counts for a short while only. */
  command(v, w, seconds = 0.6) {
    const { cap } = this.c;
    this.run = { v: clamp(v, -cap, cap), w: clamp(w, -3.14, 3.14), left: seconds };
  }
  /** One step of 20 ms. */
  tick(dt = 0.02) {
    this.time += dt;
    this.steps++;
    const r = this.run;
    if (r && (r.left -= dt) < 1e-7) this.run = null;
    if (this.c.dynamic) integrate(this, dt, r ? r.v : 0, r ? r.w : 0);
    else {
      this.v = r ? r.v : 0;
      this.w = r ? r.w : 0;
      const half = this.t + (this.w * dt) / 2;
      const dx = this.v * dt * Math.cos(half);
      const dy = this.v * dt * Math.sin(half);
      this.t = Math.atan2(Math.sin(this.t + this.w * dt), Math.cos(this.t + this.w * dt));
      const hit = !!this.v && collision(this.m, this.x + dx, this.y + dy, this.size);
      if (hit && !this.hit) this.hits++;
      this.hit = hit;
      if (hit) this.v = 0;
      else {
        this.x += dx;
        this.y += dy;
        this.distance += Math.abs(this.v) * dt;
      }
      this.left += ((this.v - (this.w * this.c.base) / 2) * dt) / this.c.radius;
      this.right += ((this.v + (this.w * this.c.base) / 2) * dt) / this.c.radius;
    }
    if (this.steps % 5 === 0) this.record();
  }
}
