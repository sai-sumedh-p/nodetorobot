// The four tries of the dynamics lab, and the same try with 24 slightly different robots.
import { FLOORS, FloorRobot, fix } from './floor.js';
import { tuning } from './dynamics.js';

/** What the program asks for at step i (20 ms each): [speed, turn]. */
const SCRIPTS = {
  brake: (i) => [i < 100 ? 1.2 : 0, 0],
  circle: (i) => (i < 250 ? [0.92, 1.3] : [0, 0]),
  swerve: (i) => (i < 220 ? [1.05, 1.25 * Math.sin(i * 0.045)] : [0, 0]),
  impact: (i) => [i < 290 ? 1.4 : 0, 0],
};
export const TRIALS = {
  brake: ['Brake', 'It drives 1.2 m/s for two seconds. Then the program says: stop.'],
  circle: ['Circle', 'A tight circle for five seconds.'],
  swerve: ['Swerve', 'Left, right, left, as around cones.'],
  impact: ['Bump', 'Straight into a box, at the highest speed.'],
};

/** Seven seconds with these settings. */
export function trial(options, kind = 'brake') {
  const s = new FloorRobot(FLOORS.runway, { ...tuning({ ...options, dynamic: true }), cap: 1.6 });
  let [speed, slip, braked, stopped] = [0, 0, 0, null];
  for (let i = 0; i < 350; i++) {
    if (i === 100) braked = s.distance;
    if (i % 5 === 0) s.command(...SCRIPTS[kind](i));
    s.tick();
    speed = Math.max(speed, Math.abs(s.v));
    slip = Math.max(slip, s.slip);
    if (i >= 100 && stopped === null && Math.abs(s.v) < 0.01) stopped = s.time;
  }
  return {
    s,
    stats: {
      speed: fix(speed, 3),
      brake: fix(s.distance - braked, 3),
      delay: stopped === null ? null : fix(stopped - 2),
      drift: fix(Math.hypot(s.x - s.odomX, s.y - s.odomY), 3),
      slip: fix(slip, 3),
      energy: fix(s.joules),
      hits: s.hits,
      impact: fix(s.peak, 3),
    },
  };
}

/** What counts in each try. */
export const MEASURE = {
  brake: ['brake', 'Braking distance', 'm'],
  circle: ['drift', 'Error of the odometry', 'm'],
  swerve: ['drift', 'Error of the odometry', 'm'],
  impact: ['impact', 'Speed of the bump', 'm/s'],
};

/** The same try with robots that are not quite the same, as in real life. The same seed gives the same ones. */
export function manyTrials(options, kind = 'brake', seed = 71, many = 24) {
  let rand = seed >>> 0;
  const about = () => {
    rand = (Math.imul(rand, 1664525) + 1013904223) >>> 0;
    return rand / 2147483648 - 1;
  };
  const o = tuning(options);
  const runs = Array.from({ length: many }, () => {
    const setup = tuning({
      ...o,
      grip: o.grip * (1 + 0.25 * about()),
      torque: o.torque * (1 + 0.15 * about()),
      cargo: o.cargo + 2 * about(),
      skew: o.skew + about(),
      response: o.response * (1 + 0.15 * about()),
    });
    const { s, stats } = trial(setup, kind);
    return { setup, stats, points: s.frames.map((f) => [f.x, f.y]) };
  });
  const [key] = MEASURE[kind];
  const sorted = runs.map((r) => r.stats[key]).sort((a, b) => a - b);
  const at = (p) => sorted[Math.ceil(many * p) - 1];
  return { runs, key, middle: at(0.5), nearly: at(0.95), worst: sorted.at(-1) };
}
