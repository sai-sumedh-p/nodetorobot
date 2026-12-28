// How a robot with two driven wheels really moves: motors that need time, tyres that slip, a load that pushes.
// The numbers of the motors and tyres are examples for learning, not those of a certain robot. The floor is
// flat, the robot is round, and it cannot tip over.

/** What can be changed: name, words, unit, smallest, largest, step, normal value. */
export const SETTINGS = [
  ['mass', 'Mass of the robot', 'kg', 3, 18, 1, 8],
  ['cargo', 'Load', 'kg', 0, 20, 0.5, 0],
  ['grip', 'Grip of the tyres', 'μ', 0.05, 1.25, 0.05, 0.75],
  ['torque', 'Strongest torque of a motor', 'N·m', 0.25, 6, 0.25, 2.5],
  ['response', 'Reaction time of the motors', 's', 0.02, 0.4, 0.01, 0.08],
  ['charge', 'Battery', '%', 10, 100, 5, 100],
  ['noise', 'Noise of the lidar', 'mm', 0, 80, 5, 0],
  ['skew', 'Right wheel larger or smaller', '%', -5, 5, 0.25, 0],
];
export const NORMAL = Object.fromEntries(SETTINGS.map(([k, , , , , , v]) => [k, v]));

const clamp = (a, l, h) => Math.max(l, Math.min(h, a));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Settings within their limits. What is missing gets its normal value. */
export function tuning(c) {
  const out = { dynamic: c.dynamic === true };
  for (const [k, , , lo, hi, , v] of SETTINGS) out[k] = Number.isFinite(c[k]) ? clamp(c[k], lo, hi) : v;
  return out;
}

const KEYS = 'wl wr ax ay side joules slip odomX odomY odomT watts peak commandV commandW'.split(' ');
export const state = (s) => Object.fromEntries(KEYS.map((k) => [k, Number.isFinite(s[k]) ? s[k] : 0]));
export function resetMotion(s) {
  for (const k of KEYS) s[k] = 0;
  [s.odomX, s.odomY, s.odomT] = [s.x, s.y, s.t];
}

/** The same noise for the same moment and beam, so that a try can be repeated exactly. */
export function noisy(range, tick, index, mm) {
  if (!mm) return range;
  let seed = Math.imul(1 + tick * 71 + index, 0x9e3779b1) >>> 0;
  const u = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) + 0.5) / 4294967296;
  };
  return Math.max(0.02, range + mm * 0.001 * Math.sqrt(-2 * Math.log(u())) * Math.cos(Math.PI * 2 * u()));
}

// Moves the robot out of a wall, and takes away the speed towards it. The speed along the wall stays.
function contact(s) {
  const { m } = s;
  const r = s.size;
  let hit = false;
  const push = (nx, ny, depth) => {
    if (depth <= 0) return;
    hit = true;
    s.x += nx * depth;
    s.y += ny * depth;
    const c = Math.cos(s.t);
    const p = Math.sin(s.t);
    const f = nx * c + ny * p;
    const l = -nx * p + ny * c;
    const vel = s.v * f + s.side * l;
    if (vel < 0) {
      s.v -= vel * f;
      s.side -= vel * l;
      s.peak = Math.max(s.peak, -vel);
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    push(1, 0, r - m.w / 2 - s.x);
    push(-1, 0, r - m.w / 2 + s.x);
    push(0, 1, r - m.h / 2 - s.y);
    push(0, -1, r - m.h / 2 + s.y);
    for (const [x, y, w, h] of m.boxes) {
      const dx = s.x - clamp(s.x, x - w / 2, x + w / 2);
      const dy = s.y - clamp(s.y, y - h / 2, y + h / 2);
      const d = Math.hypot(dx, dy);
      if (d > 0 && d < r) push(dx / d, dy / d, r - d);
    }
  }
  return hit;
}

/** Moves the robot on by dt seconds, in steps of 2 ms. askV, askW: the speeds that the program asks for. */
export function integrate(s, dt, askV, askW) {
  const { mass, cargo, grip, torque, response, charge, skew } = tuning(s.c);
  const M = mass + cargo;
  const B = s.c.base;
  const R = s.c.radius;
  const right = R * (1 + skew / 100); // the program does not know that this wheel has another size
  const turning = (M * (B * B + 0.57 * 0.57)) / 12 + 0.02; // how hard it is to turn the robot
  const J = 0.5 * 0.55 * R * R; // and one wheel
  const most = (grip * M * 9.81) / 2; // each tyre carries half of the weight
  const voltage = 0.62 + 0.0038 * charge;
  const n = Math.ceil(dt / 0.002);
  const h = dt / n;
  let impact = false;
  let slip = 0;
  let watts = 0;
  const v0 = s.v;
  const side0 = s.side;
  s.commandV = askV;
  s.commandW = askW;
  for (let i = 0; i < n; i++) {
    const u = s.v;
    const w = s.w;
    const tyre = (sign, omega, rad) => {
      const want = clamp((askV + (sign * askW * B) / 2) / R, -22 * voltage, 22 * voltage);
      const limit =
        torque * voltage * (want * omega > 0 ? Math.max(0.12, 1 - Math.abs(omega) / (27 * voltage)) : 1);
      const motor = clamp(((want - omega) * (J + (M / 2) * R * R)) / response, -limit, limit);
      const slide = omega * rad - (u + (sign * w * B) / 2);
      const along = slide * 95;
      const across = -s.side * M * 14;
      const share = Math.min(1, most / Math.max(0.000001, Math.hypot(along, across)));
      const fx = along * share;
      const fy = across * share;
      slip = Math.max(slip, Math.abs(slide));
      watts += (Math.max(0, motor * omega) / 0.78 + 0.55 * motor * motor + 1.5) / n;
      return { fx, fy, spin: omega + ((motor - fx * rad - 0.001 * omega) / J) * h };
    };
    const a = tyre(-1, s.wl, R);
    const b = tyre(1, s.wr, right);
    s.wl = a.spin;
    s.wr = b.spin;
    const roll = 0.012 * M * 9.81 * Math.tanh(u * 12) + 0.16 * u * Math.abs(u);
    s.v += ((a.fx + b.fx - roll) / M + w * s.side) * h;
    s.side += ((a.fy + b.fy) / M - w * u) * h;
    s.w += ((((b.fx - a.fx) * B) / 2 - 0.045 * w) / turning) * h;
    const yaw = s.t + 0.5 * s.w * h;
    const [x, y] = [s.x, s.y];
    s.x += (s.v * Math.cos(yaw) - s.side * Math.sin(yaw)) * h;
    s.y += (s.v * Math.sin(yaw) + s.side * Math.cos(yaw)) * h;
    s.t = wrap(s.t + s.w * h);
    if (contact(s)) impact = true;
    s.distance += Math.hypot(s.x - x, s.y - y);
    s.left += s.wl * h;
    s.right += s.wr * h;
    // Odometry: where the robot thinks that it is, because it only counts the turns of its wheels.
    const travel = ((s.wl + s.wr) * R * h) / 2;
    const turn = ((s.wr - s.wl) * R * h) / B;
    s.odomX += Math.cos(s.odomT + turn / 2) * travel;
    s.odomY += Math.sin(s.odomT + turn / 2) * travel;
    s.odomT = wrap(s.odomT + turn);
  }
  s.watts = watts;
  s.joules += watts * dt;
  s.slip = slip;
  s.ax = (s.v - v0) / dt - s.w * s.side;
  s.ay = (s.side - side0) / dt + s.w * s.v;
  const still = Math.abs(s.v) + Math.abs(s.side) + Math.abs(s.w) + Math.abs(s.wl) + Math.abs(s.wr);
  if (!askV && !askW && still < 0.002) for (const k of ['v', 'w', 'wl', 'wr', 'side']) s[k] = 0;
  if (impact && !s.hit) s.hits++;
  s.hit = impact;
}
