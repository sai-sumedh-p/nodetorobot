// The route planner: A* on a grid of 20 cm, and a robot that follows the way. It knows the whole map, and
// where it is. Nav2 has to find out both, see track 9.
import { FloorRobot, clamp, collision, fix } from './floor.js';

export const SCENES = {
  shelves: {
    name: 'Three shelves',
    w: 10,
    h: 7,
    start: [-4, -2, 0],
    boxes: [
      [-2.4, -1.2, 1, 3.3, 1.1],
      [0.2, 1.25, 1, 3.4, 1.4],
      [2.65, -0.9, 0.9, 3.5, 1.2],
    ],
    goals: [[3.95, -2.55]],
  },
  round: {
    name: 'Four stops',
    w: 10,
    h: 7,
    start: [-4, 0, 0],
    boxes: [
      [-2, 1.15, 2.6, 0.9, 1.2],
      [-2, -1.15, 2.6, 0.9, 1.2],
      [2, 1.15, 2.6, 0.9, 1.2],
      [2, -1.15, 2.6, 0.9, 1.2],
    ],
    goals: [
      [-1.5, 2.55],
      [0, 0],
      [3.95, 0],
      [0, -2.4],
    ],
  },
  corners: {
    name: 'Three corners',
    w: 10,
    h: 7,
    start: [-4, -2.6, 0],
    boxes: [
      [-2.5, 0, 0.75, 4.35, 1.4],
      [0.4, -1, 3.2, 0.65, 1],
      [0.4, 1, 0.65, 3, 1.25],
      [3, 0.1, 1.5, 1.5, 1.8],
    ],
    goals: [
      [-3.8, 2.6],
      [3.8, 2.55],
      [3.9, -2.35],
    ],
  },
  open: { name: 'Empty floor', w: 10, h: 7, start: [-4, 0, 0], boxes: [], goals: [[4, 0]] },
};
/** Half of the robot, which has to fit everywhere. */
/** Floors for several robots. mates: the others, each with a start and its stops. The first one goes first. */
export const FLEETS = {
  crossing: {
    name: 'Crossing',
    w: 10,
    h: 7,
    start: [-4, -2.2, 0],
    boxes: [],
    goals: [[4, 2.2]],
    mates: [
      { start: [-4, 0, 0], goals: [[4, 0]] },
      { start: [-4, 2.2, 0], goals: [[4, -2.2]] },
    ],
  },
  aisle: {
    name: 'One aisle',
    w: 10,
    h: 7,
    start: [-4, -1.6, 0],
    boxes: [
      [0, 2.15, 2.4, 2.5, 1.3],
      [0, -2.15, 2.4, 2.5, 1.3],
    ],
    goals: [[4, 1.6]],
    mates: [
      { start: [-4, 1.6, 0], goals: [[4, -1.6]] },
      { start: [-2.6, 0, 0], goals: [[2.8, 0]] },
    ],
  },
};
export const NAMES = ['Kit', 'Bolt', 'Pip'];
export const ROBOT = 0.335;

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function clear(m, a, b, r) {
  const n = Math.ceil(dist(a, b) / 0.045) || 1;
  for (let i = 0; i <= n; i++)
    if (collision(m, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, r)) return false;
  return true;
}

/** The way from start to end, or null. seen: the cells that the search looked at, in that order. */
export function plan(m, start, end, margin = 0.1) {
  const scale = 5;
  const r = ROBOT + margin;
  const key = ([x, y]) => `${Math.round(x * scale)},${Math.round(y * scale)}`;
  if (collision(m, ...end, r) || collision(m, ...start, r)) return null;
  const open = new Map();
  const closed = new Set();
  const seen = [];
  const add = (p, g, parent) => {
    const id = key(p);
    if (closed.has(id) || (open.has(id) && open.get(id).g <= g)) return;
    open.set(id, { id, p, g, parent, f: g + dist(p, end) });
  };
  add(start, 0, null);
  while (open.size) {
    let u = null;
    for (const e of open.values()) if (!u || e.f < u.f) u = e;
    open.delete(u.id);
    closed.add(u.id);
    seen.push(u.p);
    if (dist(u.p, end) < 0.31 && clear(m, u.p, end, r)) {
      const raw = [end];
      for (let a = u; a; a = a.parent) raw.unshift(a.p);
      // Leaves out every corner that is not needed.
      const path = [start];
      for (let i = 0; i < raw.length - 1;) {
        let j = raw.length - 1;
        while (j > i + 1 && !clear(m, raw[i], raw[j], r)) j--;
        path.push(raw[j]);
        i = j;
      }
      return { path, seen, length: path.slice(1).reduce((n, p, i) => n + dist(p, path[i]), 0) };
    }
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        const q = [(Math.round(u.p[0] * scale) + dx) / scale, (Math.round(u.p[1] * scale) + dy) / scale];
        if (!closed.has(key(q)) && clear(m, u.p, q, r)) add(q, u.g + dist(u.p, q), u);
      }
  }
  return null;
}

/** A robot on this map that drives from stop to stop. state: ready, driving, paused, blocked, bump or done. */
export class Tour {
  constructor(map, margin = 0.1) {
    this.margin = margin;
    this.robot = new FloorRobot(map);
    this.robot.gates = map.goals;
    this.leg = 0;
    this.state = 'ready';
    this.detours = 0; // how often something changed on the way
    this.replan();
  }
  get map() {
    return this.robot.m;
  }
  /** Looks for the way again, from where the robot is now. */
  replan() {
    const s = this.robot;
    s.stop();
    Object.assign(this, { i: 1, paths: [], seen: [], length: 0 });
    let from = [s.x, s.y];
    for (const goal of this.map.goals.slice(this.leg)) {
      const p = plan(this.map, from, goal, this.margin);
      if (!p) {
        this.paths = [];
        this.state = 'blocked';
        return;
      }
      if (!this.paths.length) this.seen = p.seen;
      this.length += p.length;
      this.paths.push(p.path);
      from = goal;
    }
    if (this.state === 'blocked') this.state = 'paused';
  }
  tick(speed = 1) {
    if (this.state !== 'driving' || !this.paths.length) return;
    const s = this.robot;
    const [path] = this.paths;
    const p = path[this.i];
    const d = dist([s.x, s.y], p);
    if (d < 0.043) {
      this.i++;
      if (this.i < path.length) return;
      this.leg++;
      s.target = this.leg;
      s.stop();
      if (this.leg === this.map.goals.length) {
        this.state = 'done';
        s.record();
      } else this.replan();
      return;
    }
    const off = Math.atan2(p[1] - s.y, p[0] - s.x) - s.t;
    const e = Math.atan2(Math.sin(off), Math.cos(off));
    s.command(Math.abs(e) > 0.12 ? 0 : Math.min(speed, d * 3), clamp(5 * e, -2.8, 2.8));
    s.tick();
    if (s.hit) this.state = 'bump';
  }
}

const NEAR = 0.62; // two robots this near to each other have crashed
const ROOM = 0.95; // and a way of another robot needs this much room
/** Points on a way from here on, one every 15 cm, up to a length. */
function ahead(tour, most = 99) {
  const { robot: s, paths, i } = tour;
  const out = [];
  let from = [s.x, s.y];
  let left = most;
  for (const [k, path] of paths.entries())
    for (const to of path.slice(k ? 1 : i)) {
      const d = dist(from, to);
      const n = Math.max(1, Math.ceil(d / 0.15));
      for (let j = 0; j <= n; j++) {
        if ((d * j) / n > left) return out;
        out.push([from[0] + ((to[0] - from[0]) * j) / n, from[1] + ((to[1] - from[1]) * j) / n]);
      }
      left -= d;
      from = to;
    }
  return out;
}
/**
 * One robot or several on one floor. To the page, it looks like the tour of the first one. With the rule, a
 * robot stops before the way of every robot that comes earlier in the list, until that way is free: the
 * simplest right of way. Real fleets do it with software such as Open-RMF. The idea is from ChatGPT's draft.
 */
export class Fleet {
  constructor(map, margin = 0.1, rule = true) {
    this.rule = rule;
    this.waited = 0;
    this.crash = null; // the two that hit each other
    const { mates = [], ...first } = map;
    this.mates = mates;
    this.tours = [new Tour(first, margin), ...mates.map((x) => new Tour({ ...first, ...x }, margin))];
    // All of them see the same boxes, also after a change.
    for (const t of this.tours) t.map.boxes = this.map.boxes;
    this.detours = 0;
    this.state = 'ready';
    this.settle();
  }
  get robot() {
    return this.tours[0].robot;
  }
  get map() {
    return this.tours[0].map;
  }
  get leg() {
    return this.tours[0].leg;
  }
  get paths() {
    return this.tours[0].paths;
  }
  get seen() {
    return this.tours[0].seen;
  }
  get length() {
    return this.tours[0].length;
  }
  get margin() {
    return this.tours[0].margin;
  }
  set margin(v) {
    for (const t of this.tours) t.margin = v;
  }
  get home() {
    return this.tours.filter((t) => t.state === 'done').length;
  }
  /** The time and the pictures of the robot that needed longest. */
  get time() {
    return Math.max(...this.tours.map((t) => t.robot.time));
  }
  get frames() {
    return Math.max(...this.tours.map((t) => t.robot.frames.length));
  }
  /** Everything about the floor, to save it or to send it. */
  get whole() {
    return { ...this.map, mates: this.mates };
  }
  settle() {
    if (this.tours.some((t) => t.state === 'blocked')) this.state = 'blocked';
    else if (this.state === 'blocked') this.state = this.time ? 'paused' : 'ready';
  }
  replan() {
    for (const t of this.tours) if (t.state !== 'done') t.replan();
    this.settle();
  }
  /** The robot that this one has to wait for, or null. */
  before(k) {
    if (!this.rule || !k) return null;
    const next = ahead(this.tours[k], ROOM);
    const here = [this.tours[k].robot.x, this.tours[k].robot.y];
    for (let j = 0; j < k; j++) {
      const other = this.tours[j];
      if (other.state === 'done') continue;
      const way = ahead(other);
      // Whoever stands in the way already has to get out of it, not to wait there.
      if (way.some((p) => dist(p, here) < NEAR + 0.08)) continue;
      if (next.some((q) => way.some((p) => dist(p, q) < ROOM))) return j;
    }
    return null;
  }
  tick(speed = 1) {
    if (this.state !== 'driving') return;
    const waits = this.tours.map((t, k) => (t.state === 'done' ? null : this.before(k)));
    this.tours.forEach((t, k) => {
      t.waits = waits[k];
      if (t.state === 'done') return;
      if (waits[k] !== null) {
        t.robot.stop();
        t.robot.tick();
        this.waited += 0.02;
        return;
      }
      t.state = 'driving';
      t.tick(speed);
    });
    for (let a = 0; a < this.tours.length; a++)
      for (let b = 0; b < a; b++) {
        const [p, q] = [this.tours[a].robot, this.tours[b].robot];
        if (dist([p.x, p.y], [q.x, q.y]) < NEAR) this.crash = [b, a];
      }
    if (this.crash || this.tours.some((t) => t.state === 'bump')) this.state = 'bump';
    else if (this.home === this.tours.length) this.state = 'done';
    else this.settle();
  }
}

/** Can a box of 70 cm, or a stop, go here? Says why not. */
export function fits(tour, what, x, y) {
  const m = tour.map;
  const all = tour.tours || [tour];
  if (what === 'box') {
    if (m.boxes.length > 40) return 'There are enough boxes now.';
    if (all.some(({ robot: s }) => Math.hypot(x - s.x, y - s.y) < 1)) return 'Too near to a robot.';
    if (all.flatMap((t) => [t.map.start, ...t.map.goals]).some((p) => Math.hypot(p[0] - x, p[1] - y) < 0.96))
      return 'Too near to a stop.';
    return collision(m, x, y, 0.35) ? 'Something is there already.' : '';
  }
  if (m.goals.length >= 12) return 'Twelve stops are enough.';
  return collision(m, x, y, ROBOT + tour.margin + 0.01) ? 'The robot does not fit there.' : '';
}

/** A map from a file. Throws, if it is none. */
export function readMap(data) {
  const check = (ok) => {
    if (!ok) throw new Error('This is not a map of the route planner.');
  };
  const nums = (p, n) =>
    Array.isArray(p) && p.length === n && p.every((v) => Number.isFinite(v) && Math.abs(v) < 11);
  check(data?.w === 10 && data.h === 7 && nums(data.start, 3));
  check(Array.isArray(data.boxes) && data.boxes.length <= 41);
  check(Array.isArray(data.goals) && data.goals.length >= 1 && data.goals.length <= 12);
  const m = { name: 'Your map', w: 10, h: 7, start: [...data.start], boxes: [], goals: [] };
  for (const b of data.boxes) {
    check(nums(b, 5) && b.slice(2).every((x) => x > 0.03 && x <= 8));
    m.boxes.push([...b]);
  }
  check(!collision(m, m.start[0], m.start[1], ROBOT));
  for (const p of data.goals) {
    check(nums(p, 2) && !collision(m, ...p, ROBOT));
    m.goals.push([...p]);
  }
  if (data.mates !== undefined) {
    check(Array.isArray(data.mates) && data.mates.length <= 2);
    m.mates = data.mates.map((x) => {
      check(nums(x?.start, 3) && Array.isArray(x.goals) && x.goals.length === 1 && nums(x.goals[0], 2));
      check(!collision(m, x.start[0], x.start[1], ROBOT) && !collision(m, ...x.goals[0], ROBOT));
      return { start: [...x.start], goals: [[...x.goals[0]]] };
    });
  }
  return m;
}
export const mapOf = ({ w, h, start, boxes, goals, mates }) => ({
  w,
  h,
  start,
  boxes: boxes.map((b) => b.slice(0, 5).map((v) => fix(v))),
  goals,
  ...(mates?.length ? { mates } : {}),
});
