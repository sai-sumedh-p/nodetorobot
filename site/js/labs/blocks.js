// The block editor: a robot program made of blocks. Every block is a small ROS 2 node, and every line between
// two blocks is a topic. The blocks run here at once, and they become a real program in Python or C++.
import { FLOORS, FloorRobot, fix } from './floor.js';

/** name, what it does, what goes in, what comes out. */
export const KINDS = {
  laser: ['Lidar', 'Measures distances', null, 'scan'],
  timer: ['Timer', 'Always the same speed', null, 'twist'],
  approach: ['Stop in front', 'Drives up to a wall and stops', 'scan', 'twist'],
  goal: ['Drive to the flag', 'Finds a way around things to a place', 'scan', 'twist'],
  avoid: ['Go around', 'Turns to the side with more room when something is near', 'scan', 'twist'],
  limit: ['Speed limit', 'Never faster than this', 'twist', 'twist'],
  steer: ['Steer', 'Adds a turn', 'twist', 'twist'],
  base: ['Wheels', 'Drives the robot', 'twist', null],
};
export const TYPES = { scan: 'sensor_msgs/msg/LaserScan', twist: 'geometry_msgs/msg/Twist' };
/** The numbers of each block: name, words, smallest, largest, normal value. */
export const PARAMS = {
  laser: [],
  timer: [
    ['speed', 'Speed (m/s)', -0.9, 1.2, 0.45],
    ['yaw', 'Turn (rad/s)', -2, 2, 0.45],
  ],
  approach: [
    ['distance', 'Stop at (m)', 0.45, 2, 0.8],
    ['gain', 'How eager (1/s)', 0.1, 3, 1.2],
  ],
  goal: [
    ['ahead', 'Flag: metres ahead of the start', -9, 9, 2.5],
    ['left', 'Flag: metres to the left of it', -6, 6, 0],
    ['speed', 'Speed (m/s)', 0.1, 1, 0.6],
    ['width', 'Room to each side (m)', 0.2, 0.7, 0.4],
  ],
  avoid: [
    ['distance', 'Turn when nearer than (m)', 0.5, 2, 0.7],
    ['speed', 'Speed (m/s)', 0.1, 1, 0.6],
    ['yaw', 'Turn (rad/s)', 0.3, 2, 1.25],
  ],
  limit: [['speed', 'Never faster than (m/s)', 0.1, 1.2, 0.65]],
  steer: [['yaw', 'Add (rad/s)', -2, 2, 0.35]],
  base: [],
};
const NAMES = {
  laser: 'lidar',
  timer: 'pacemaker',
  approach: 'stop_in_front',
  goal: 'to_the_flag',
  avoid: 'go_around',
  limit: 'speed_limit',
  steer: 'steering',
  base: 'wheels',
};
export const MOST = 8;

/** A new block. x and y: its place on the board, in percent. */
export const block = (type, id, x, y) => ({
  type,
  id,
  x,
  y,
  name: `${NAMES[type]}_${id}`,
  topic: { laser: '/scan', base: '/cmd_vel' }[type] || `/step_${id}`,
  ...Object.fromEntries(PARAMS[type].map(([k, , , , v]) => [k, v])),
});
/** Places for n blocks, two in a row, like the lines of a text. */
export const place = (i, n) => ({
  x: i % 2 ? 58 : 8,
  y: n <= 4 ? (i < 2 ? 12 : 58) : 3 + 25 * Math.floor(i / 2),
});
export const EXAMPLES = {
  wall: ['Stop at a wall', ['laser', 'approach', 'limit', 'base'], 'runway'],
  flag: ['Drive to a flag, around the boxes', ['laser', 'goal', 'limit', 'base'], 'yard'],
  around: ['Wander without a bump', ['laser', 'avoid', 'limit', 'base'], 'yard'],
  circle: ['Drive a circle', ['timer', 'steer', 'base'], 'empty'],
};
/** The flag of a floor, as the blocks write it: how far ahead of the start, and how far to the left. */
export const flagOf = (floor) => {
  const { start, flag } = FLOORS[floor];
  return { ahead: fix(flag[0] - start[0]), left: fix(flag[1] - start[1]) };
};
export function example(id) {
  const [, types, floor] = EXAMPLES[id];
  const nodes = types.map((t, i) => block(t, i + 1, place(i, types.length).x, place(i, types.length).y));
  nodes.at(-2).topic = '/cmd_vel';
  for (const n of nodes) if (n.type === 'goal') Object.assign(n, flagOf(floor));
  return { nodes, edges: nodes.slice(1).map((n) => [n.id - 1, n.id]), floor };
}

const TOPIC = /^\/[a-zA-Z_]\w*(\/[a-zA-Z_]\w*)*$/;
/** Is this a program that can run? Returns { chain } in the order of the messages, or { error, at }. */
export function check({ nodes, edges }) {
  const no = (error, at = null) => ({ error, at });
  if (!nodes.length) return no('Put a Lidar or a Timer on the board first.');
  const first = nodes.filter((n) => !KINDS[n.type][2]);
  if (!first.length) return no('Something has to begin: add a Lidar or a Timer.');
  if (first.length > 1) return no('Only one block can begin. Remove a Lidar or a Timer.', first[1].id);
  const wheels = nodes.filter((n) => n.type === 'base');
  if (!wheels.length) return no('Nothing moves the robot yet: add the Wheels.');
  if (wheels.length > 1) return no('The robot has its wheels already. Remove one block.', wheels[1].id);
  for (const n of nodes) {
    if (!/^[a-zA-Z_]\w*$/.test(n.name)) return no('A name has only letters, digits and _.', n.id);
    if (nodes.some((m) => m !== n && m.name === n.name)) return no('Two blocks have the same name.', n.id);
    if (!TOPIC.test(n.topic)) return no('A topic begins with /, as in /cmd_vel.', n.id);
    if (['/odom', '/rosout', '/parameter_events', '/tf'].includes(n.topic))
      return no(`${n.topic} is used by ROS 2 itself. Take another name.`, n.id);
  }
  const chain = [];
  let now = first[0];
  while (now) {
    if (chain.includes(now)) return no('The messages go round in a circle. Remove a line.', now.id);
    chain.push(now);
    if (now.type === 'base') break;
    const next = nodes.find((n) => n.id === edges.find((e) => e[0] === now.id)?.[1]);
    if (!next) return no(`${KINDS[now.type][0]} sends messages, and nobody gets them. Draw a line.`, now.id);
    if (KINDS[now.type][3] !== KINDS[next.type][2])
      return no(
        'Distances are not a speed. Put "Drive to the flag", "Go around" or "Stop in front" between them.',
        next.id,
      );
    if (next.type === 'base' && next.topic !== now.topic)
      return no(`The wheels listen to ${next.topic}, but the messages are on ${now.topic}.`, next.id);
    now = next;
  }
  const lost = nodes.find((n) => !chain.includes(n));
  if (lost) return no(`${KINDS[lost.type][0]} is not connected.`, lost.id);
  const topics = chain.slice(0, -1).map((n) => n.topic);
  const twice = topics.findIndex((t, i) => topics.indexOf(t) !== i);
  if (twice >= 0)
    return no(`Two blocks send on ${topics[twice]}. Each needs its own topic.`, chain[twice].id);
  return { chain };
}

/** Takes over only what makes sense: an address or a file may contain anything. Returns null for nonsense. */
export function clean(f) {
  if (!Array.isArray(f?.nodes) || !Array.isArray(f.edges)) return null;
  const ids = new Set();
  const nodes = f.nodes
    .slice(0, MOST)
    .filter((n) => Object.hasOwn(KINDS, n?.type) && Number.isSafeInteger(n.id) && n.id > 0 && n.id < 1e6)
    .filter((n) => !ids.has(n.id) && ids.add(n.id))
    .map((n) => {
      const within = (v, lo, hi, or) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : or);
      const b = block(n.type, n.id, within(n.x, 0, 66, 8), within(n.y, 0, 80, 8));
      // In older links, a minus meant "turn right". Now the block chooses the side by itself.
      const given = n.type === 'avoid' ? { ...n, yaw: Math.abs(n.yaw) } : n;
      for (const [k, , lo, hi, v] of PARAMS[n.type]) b[k] = within(given[k], lo, hi, v);
      if (typeof n.name === 'string') b.name = n.name.slice(0, 48);
      if (typeof n.topic === 'string') b.topic = n.topic.slice(0, 80);
      return b;
    });
  const [out, into] = [new Set(), new Set()];
  const edges = f.edges
    .filter((e) => Array.isArray(e) && ids.has(e[0]) && ids.has(e[1]) && e[0] !== e[1])
    .filter(([a, b]) => !out.has(a) && !into.has(b) && out.add(a) && into.add(b))
    .map(([a, b]) => [a, b]);
  return { nodes, edges, ...(Object.hasOwn(FLOORS, f.floor ?? '') && { floor: f.floor }) };
}

// ---- running the blocks here ----

/** How far to both sides "Go around" looks, in radians: 40 degrees. The others look straight ahead. */
const SIDE = 0.7;
const sideOf = (chain) => (chain.some((n) => n.type === 'avoid') ? SIDE : 0);
/** The nearest thing in front. scan: 36 distances, and the first one is straight ahead. */
export function ahead(scan, side = 0) {
  const wide = Math.round((side * scan.length) / (2 * Math.PI));
  let near = Infinity;
  for (let i = -wide; i <= wide; i++) near = Math.min(near, scan.at(i));
  return near;
}
// "Drive to the flag" and "Go around" look in 72 directions, 5 degrees apart. The first one is straight ahead,
// and the next ones go round to the left.
const WAYS_ROUND = 72;
const STEP = (2 * Math.PI) / WAYS_ROUND;
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** The nearest thing in each of the 72 directions, from a scan with any number of beams. */
export function sectors(scan) {
  const near = new Array(WAYS_ROUND).fill(Infinity);
  scan.forEach((d, i) => {
    const k = Math.round((i * WAYS_ROUND) / scan.length) % WAYS_ROUND;
    near[k] = Math.min(near[k], d);
  });
  return near;
}
/** How much room is on one side: the middle of the distances from 5 to 90 degrees, 3 metres at most each. */
const room = (near, side) => {
  let sum = 0;
  for (let k = 1; k <= 18; k++) sum += Math.min(3, near.at(side * k));
  return sum / 18;
};
/** The free direction that is nearest to the wanted one, or null. A robot of this width has to fit in. */
export function freeWay(near, want, far, last, width) {
  let best = null;
  for (let i = -1; i < WAYS_ROUND; i++) {
    const a = i < 0 ? want : i * STEP;
    const blocked = near.some((d, k) => {
      const b = k * STEP - a;
      const ahead_ = d * Math.cos(b);
      return ahead_ > 0 && ahead_ < far && Math.abs(d * Math.sin(b)) < width;
    });
    if (blocked) continue;
    const cost = Math.abs(turn(a - want)) + 0.8 * Math.abs(turn(a - last));
    if (!best || cost < best.cost) best = { cost, a: turn(a) };
  }
  return best && best.a;
}
/**
 * What one block makes of a speed v and a turn w. see: what the robot knows: { front, near, pose }.
 * own: what this block remembers. The programs below do the same.
 */
export function act(n, v, w, see, own = {}) {
  switch (n.type) {
    case 'timer':
      return [n.speed, n.yaw];
    case 'approach':
      return [Math.max(0, Math.min(1.2, (see.front - n.distance) * n.gain)), 0];
    case 'avoid':
      if (see.front > n.distance) {
        own.side = 0;
        return [n.speed, 0];
      }
      own.side ||= room(see.near, 1) >= room(see.near, -1) ? 1 : -1;
      return [0, own.side * n.yaw];
    case 'goal': {
      const { x, y, yaw } = see.pose || { x: 0, y: 0, yaw: 0 };
      const far = Math.hypot(n.ahead - x, n.left - y);
      own.there = far < 0.2;
      if (own.there) return [0, 0];
      const want = Math.atan2(n.left - y, n.ahead - x) - yaw;
      const last = own.last === undefined ? want : own.last - yaw;
      const a = freeWay(see.near, want, Math.min(1, far), last, n.width);
      own.last = a === null ? undefined : a + yaw;
      if (a === null) return [0, 0.9];
      return [n.speed * Math.max(0, 1 - Math.abs(a) / 0.9), Math.max(-1.5, Math.min(1.5, 2 * a))];
    }
    case 'limit':
      return [Math.max(-n.speed, Math.min(n.speed, v)), w];
    case 'steer':
      return [v, Math.min(3.14, Math.max(-3.14, w + n.yaw))];
    default:
      return [v, w];
  }
}
/**
 * Sends one message through all blocks. pose: where the robot is, from its start. memory: a Map for what the
 * blocks remember from one message to the next. Returns what the wheels get, and what was on every line.
 */
export function pass(chain, scan, pose = null, memory = new Map()) {
  const see = { front: ahead(scan, sideOf(chain)), near: scan.length ? sectors(scan) : [], pose };
  let [v, w] = [0, 0];
  const lines = chain.slice(0, -1).map((n) => {
    if (!memory.has(n.id)) memory.set(n.id, {});
    [v, w] = act(n, v, w, see, memory.get(n.id));
    return n.type === 'laser' ? { front: see.front } : { v, w };
  });
  return { v, w, lines };
}

/** Drives on three floors: 16 seconds, or up to 40 when there is a flag to reach. */
export function tryOut(chain) {
  const dock = chain.find((n) => n.type === 'approach');
  const way = chain.find((n) => n.type === 'goal');
  return ['runway', 'depot', 'yard'].map((id) => {
    const s = new FloorRobot(FLOORS[id]);
    // Every floor has a flag of its own.
    const here = way ? chain.map((n) => (n === way ? { ...n, ...flagOf(id) } : n)) : chain;
    const memory = new Map();
    const there = () => !!way && !!memory.get(way.id)?.there;
    let nearest = s.front;
    let still = 0;
    for (let i = 0; i < (way ? 400 : 160) && !there(); i++) {
      const { v, w } = pass(here, s.scan, s.pose, memory);
      s.command(v, w);
      for (let k = 0; k < 5; k++) s.tick();
      nearest = Math.min(nearest, s.front);
      still = Math.abs(v) < 0.025 && Math.abs(w) < 0.025 && !s.hit ? still + 1 : 0;
    }
    const off = dock ? Math.abs(s.front - dock.distance) : 0;
    const says = s.hits
      ? 'It bumped into something'
      : s.distance < 0.1
        ? 'It did not move'
        : way
          ? there()
            ? `It reached the flag in ${Math.round(s.time)} seconds`
            : 'It did not reach the flag'
          : !dock
            ? 'No bump'
            : still > 5 && off < 0.06
              ? 'It stopped at the right place'
              : 'It is not there yet';
    return {
      id,
      says,
      good: !s.hits && s.distance >= 0.1 && (!way || there()) && (!dock || (still > 5 && off < 0.06)),
      travel: fix(s.distance),
      nearest: fix(nearest),
      hits: s.hits,
      trace: s.trace,
      flag: way ? FLOORS[id].flag : null,
    };
  });
}

// ---- the program ----

const num = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(fix(x, 3)));
const has = (chain, ...types) => chain.some((n) => types.includes(n.type));
/** The lines of a block, for Python or C++. */
function lines(n, cpp) {
  const k = (name) => num(n[name]);
  const plus = () => (n.yaw < 0 ? `(${k('yaw')})` : k('yaw'));
  const from = (name, v) => `${k(name)} - ${v}`;
  return (
    cpp
      ? {
          timer: () => [`v = ${k('speed')};`, `w = ${k('yaw')};`],
          approach: () => [
            `v = std::max(0.0, std::min(1.2, (front - ${k('distance')}) * ${k('gain')}));`,
            'w = 0.0;',
          ],
          avoid: () => [
            `if (front > ${k('distance')}) {`,
            '  side_ = 0;',
            `  v = ${k('speed')};`,
            '} else {',
            '  if (side_ == 0) {  // choose a side once, and keep to it',
            '    side_ = room(near, 1) >= room(near, -1) ? 1 : -1;',
            '  }',
            `  w = side_ * ${k('yaw')};`,
            '}',
          ],
          goal: () => [
            `const double away = std::hypot(${from('ahead', 'x_')}, ${from('left', 'y_')});`,
            `const double want = std::atan2(${from('left', 'y_')}, ${from('ahead', 'x_')}) - yaw_;`,
            'const double last = last_ ? *last_ - yaw_ : want;',
            `const auto a = free_way(near, want, std::min(1.0, away), last, ${k('width')});`,
            'last_ = a ? std::optional<double>(*a + yaw_) : std::nullopt;',
            'if (away < 0.2) {',
            '  RCLCPP_INFO_ONCE(get_logger(), "I am at the flag");  // and v and w stay 0',
            '} else if (!a) {',
            '  w = 0.9;  // no way is free: look around',
            '} else {',
            `  v = ${k('speed')} * std::max(0.0, 1.0 - std::abs(*a) / 0.9);`,
            '  w = std::max(-1.5, std::min(1.5, 2.0 * *a));',
            '}',
          ],
          limit: () => [`v = std::max(-${k('speed')}, std::min(${k('speed')}, v));`],
          steer: () => [`w = std::max(-3.14, std::min(3.14, w + ${plus()}));`],
        }
      : {
          timer: () => [`v = ${k('speed')}`, `w = ${k('yaw')}`],
          approach: () => [`v = max(0.0, min(1.2, (front - ${k('distance')}) * ${k('gain')}))`, 'w = 0.0'],
          avoid: () => [
            `if front > ${k('distance')}:`,
            '    self.side = 0',
            `    v, w = ${k('speed')}, 0.0`,
            'else:',
            '    if self.side == 0:  # choose a side once, and keep to it',
            '        self.side = 1 if room(near, 1) >= room(near, -1) else -1',
            `    v, w = 0.0, self.side * ${k('yaw')}`,
          ],
          goal: () => [
            'x, y, yaw = self.pose',
            `away = math.hypot(${from('ahead', 'x')}, ${from('left', 'y')})`,
            `want = math.atan2(${from('left', 'y')}, ${from('ahead', 'x')}) - yaw`,
            'last = want if self.last is None else self.last - yaw',
            `a = free_way(near, want, min(1.0, away), last, ${k('width')})`,
            'self.last = None if a is None else a + yaw',
            'if away < 0.2:',
            '    v, w = 0.0, 0.0',
            "    self.get_logger().info('I am at the flag', once=True)",
            'elif a is None:',
            '    v, w = 0.0, 0.9  # no way is free: look around',
            'else:',
            `    v = ${k('speed')} * max(0.0, 1.0 - abs(a) / 0.9)`,
            '    w = max(-1.5, min(1.5, 2.0 * a))',
          ],
          limit: () => [`v = max(-${k('speed')}, min(${k('speed')}, v))`],
          steer: () => [`w = max(-3.14, min(3.14, w + ${plus()}))`],
        }
  )[n.type]();
}
const WHY = {
  timer: () => 'Ten times a second, always the same speed.',
  approach: (n) =>
    `The further away the wall is, the faster it drives. At ${num(n.distance)} m the speed is 0. People call this a **P controller**.`,
  avoid: (n) =>
    `It looks ahead, and 40 degrees to both sides. The way is free: go straight on. Something is nearer than ${num(n.distance)} m: stop, and turn to the side with more room. It keeps that side until the way is free. Otherwise it would change its mind in every corner and never get out. It has no goal: it only wanders.`,
  goal: (n) =>
    `The flag is ${num(n.ahead)} m ahead of the start and ${num(Math.abs(n.left))} m to the ${n.left < 0 ? 'right' : 'left'}. It measures how far away the flag is, and in which direction. Then it asks for the free direction that is nearest to it. Driving straight is fast, and the more it has to turn, the slower it gets. It remembers its last direction, so it does not swing between left and right in front of a box.`,
  limit: (n) => `Whatever comes in, no more than ${num(n.speed)} m/s goes out. Backwards, too.`,
  steer: () => 'The speed stays the same, and the turn gets something added.',
};
const AHEAD =
  'A scan is a list of distances, all the way round. `angle_min` says where the list begins, and `angle_increment` how far it is to the next beam, so this works with every lidar. If no value makes sense, it says 0, and the robot stops.';
const SECTORS =
  'Every lidar has another number of beams. This makes 72 directions out of them, 5 degrees apart, and keeps the nearest thing in each.';
const ROOM = 'Which side has more room? It adds up the distances from straight ahead to the side.';
const FREE =
  'The heart of it. It tries the direction of the flag, and then all 72 others. A way is free when the whole width of the robot fits. Of all the free ways, it takes the one that is nearest to the flag and to its last direction. This sees one metre far. Out of a dead end it does not always find. For that, a robot needs a [map and a planner](#concepts/navigation).';

/** What a program for this chain needs besides the blocks: { code, note } for each part. */
const helpers = (chain) =>
  [
    has(chain, 'approach', 'avoid') && {
      py: `def ahead(scan, side=0.0):
    """The nearest thing in front, up to this angle (in radians) to both sides."""
    step = scan.angle_increment
    middle = round(-scan.angle_min / step)
    wide = round(side / step)
    beams = [scan.ranges[(middle + i) % len(scan.ranges)] for i in range(-wide, wide + 1)]
    good = [d for d in beams if d >= scan.range_min]
    return min(good, default=0.0)  # no good value: better stop
`,
      cpp: `// The nearest thing in front, up to this angle (in radians) to both sides.
double ahead(const LaserScan & scan, double side = 0.0)
{
  const int n = static_cast<int>(scan.ranges.size());
  const int middle = static_cast<int>(std::lround(-scan.angle_min / scan.angle_increment));
  const int wide = static_cast<int>(std::lround(side / scan.angle_increment));
  double near = std::numeric_limits<double>::infinity();
  bool good = false;
  for (int i = middle - wide; i <= middle + wide; ++i) {
    const double d = scan.ranges[((i % n) + n) % n];
    if (d >= scan.range_min) {
      near = std::min(near, d);
      good = true;
    }
  }
  return good ? near : 0.0;  // no good value: better stop
}
`,
      note: AHEAD,
    },
    has(chain, 'avoid', 'goal') && {
      py: `def sectors(scan):
    """The nearest thing in each of 72 directions. The first one is straight ahead, then left."""
    near = [math.inf] * 72
    for i, d in enumerate(scan.ranges):
        if d >= scan.range_min:
            k = round(math.degrees(scan.angle_min + i * scan.angle_increment) / 5) % 72
            near[k] = min(near[k], d)
    return near
`,
      cpp: `// The nearest thing in each of 72 directions. The first one is straight ahead, then left.
std::array<double, 72> sectors(const LaserScan & scan)
{
  std::array<double, 72> near;
  near.fill(std::numeric_limits<double>::infinity());
  for (std::size_t i = 0; i < scan.ranges.size(); ++i) {
    const double d = scan.ranges[i];
    if (d >= scan.range_min) {
      const double angle = scan.angle_min + i * scan.angle_increment;
      const int k = (static_cast<int>(std::lround(angle / STEP)) % 72 + 72) % 72;
      near[k] = std::min(near[k], d);
    }
  }
  return near;
}
`,
      note: SECTORS,
    },
    has(chain, 'avoid') && {
      py: `def room(near, side):
    """How much room there is on one side (1: left, -1: right), counting 3 metres at most."""
    return sum(min(near[side * k % 72], 3.0) for k in range(1, 19))
`,
      cpp: `// How much room there is on one side (1: left, -1: right), counting 3 metres at most.
double room(const std::array<double, 72> & near, int side)
{
  double sum = 0.0;
  for (int k = 1; k <= 18; ++k) {
    sum += std::min(near[(side * k + 72) % 72], 3.0);
  }
  return sum;
}
`,
      note: ROOM,
    },
    has(chain, 'goal') && {
      py: `def turn(a):
    """The same angle, between -pi and pi."""
    return math.atan2(math.sin(a), math.cos(a))


def free_way(near, want, far, last, width):
    """The free direction that is nearest to the wanted one, or None."""
    best = None
    for a in [want] + [math.radians(5 * i) for i in range(72)]:
        for k, d in enumerate(near):
            b = math.radians(5 * k) - a
            if 0.0 < d * math.cos(b) < far and abs(d * math.sin(b)) < width:
                break  # something stands in this way
        else:
            cost = abs(turn(a - want)) + 0.8 * abs(turn(a - last))
            if best is None or cost < best[0]:
                best = (cost, turn(a))
    return best and best[1]
`,
      cpp: `// The same angle, between -pi and pi.
double turn(double a) { return std::atan2(std::sin(a), std::cos(a)); }

// The free direction that is nearest to the wanted one, or nothing.
std::optional<double> free_way(
  const std::array<double, 72> & near, double want, double far, double last, double width)
{
  std::optional<double> best;
  double least = std::numeric_limits<double>::infinity();
  for (int i = -1; i < 72; ++i) {
    const double a = i < 0 ? want : i * STEP;
    bool free = true;
    for (int k = 0; k < 72 && free; ++k) {
      const double b = k * STEP - a;
      const double ahead = near[k] * std::cos(b);
      free = !(ahead > 0.0 && ahead < far && std::abs(near[k] * std::sin(b)) < width);
    }
    const double cost = std::abs(turn(a - want)) + 0.8 * std::abs(turn(a - last));
    if (free && cost < least) {
      least = cost;
      best = turn(a);
    }
  }
  return best;
}
`,
      note: FREE,
    },
  ].filter(Boolean);
const angle = (chain) => (sideOf(chain) ? `, ${SIDE}` : '');
const indent = (list, n) => list.map((l) => (l ? ' '.repeat(n) + l : l)).join('\n');

/** The first lines of a Python program for this chain. */
const importsPy = (chain, more = '') =>
  `${has(chain, 'avoid', 'goal') ? 'import math\n\n' : ''}import rclpy\n${more}from rclpy.node import Node\n${chain[0].type === 'laser' ? 'from rclpy.qos import qos_profile_sensor_data\n' : ''}from geometry_msgs.msg import Twist\n${has(chain, 'goal') ? 'from nav_msgs.msg import Odometry\n' : ''}${chain[0].type === 'laser' ? 'from sensor_msgs.msg import LaserScan\n' : ''}\n`;
/** What a class has to know, besides the speed: [lines in __init__, a method]. */
const memoryPy = (chain) => [
  ...(has(chain, 'avoid') ? ['self.side = 0  # 1: turning left, -1: right, 0: not turning'] : []),
  ...(has(chain, 'goal')
    ? [
        "self.create_subscription(Odometry, '/odom', self.on_odom, 10)",
        'self.pose = None  # where the robot is, seen from its start',
        'self.last = None  # the direction it took last',
      ]
    : []),
];
const ON_ODOM = `
    def on_odom(self, msg):
        p, q = msg.pose.pose.position, msg.pose.pose.orientation
        yaw = math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))
        self.pose = p.x, p.y, yaw
`;
const ODOM_NOTE =
  ' `/odom` tells how far the robot has come since its start. An angle comes as a quaternion there, and one line makes a normal angle of it.';
/** The lines that read a scan, before the blocks use it. */
const lookPy = (chain, name) => [
  ...(has(chain, 'goal') ? ['if self.pose is None:', '    return  # wait for the first /odom'] : []),
  ...(has(chain, 'approach', 'avoid') ? [`front = ahead(${name}${angle(chain)})`] : []),
  ...(has(chain, 'avoid', 'goal') ? [`near = sectors(${name})`] : []),
];

function python(chain, pkg, node) {
  const [begin] = chain;
  const laser = begin.type === 'laser';
  const scan = begin.topic;
  const cmd = chain.at(-1).topic;
  const steps = chain.filter((n) => WHY[n.type]);
  const goal = has(chain, 'goal');
  return [
    {
      code: importsPy(chain),
      note: `What the program needs: \`rclpy\` is ROS 2 for Python, and \`Twist\` is the message for a speed.${laser ? ' `LaserScan` is what a lidar sends.' : ''}${goal ? ' `Odometry` says where the robot is.' : ''}`,
    },
    ...helpers(chain).map((x) => ({ code: `${x.py}\n`, note: x.note })),
    {
      code: `class Pilot(Node):
    def __init__(self):
        super().__init__('${node}')
        self.pub = self.create_publisher(Twist, '${cmd}', 10)
${indent([...memoryPy(chain), laser ? `self.create_subscription(LaserScan, '${scan}', self.drive, qos_profile_sensor_data)` : 'self.create_timer(0.1, self.drive)'], 8)}
${goal ? ON_ODOM : ''}
    def drive(self${laser ? ', scan' : ''}):
${laser ? indent(lookPy(chain, 'scan'), 8) : '        """Called by the timer."""'}`,
      note: laser
        ? `The node sends on \`${cmd}\` and listens to \`${scan}\`. \`qos_profile_sensor_data\` are the settings for sensors. Without them, nothing arrives from most lidars.${goal ? ODOM_NOTE : ''}`
        : `The node sends on \`${cmd}\`. The timer calls \`drive\` ten times a second.`,
    },
    ...steps.map((n) => ({
      code: `        # ${KINDS[n.type][0]}\n${indent(lines(n, false), 8)}`,
      note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)}`,
    })),
    {
      code: `        msg = Twist()
        msg.linear.x = v
        msg.angular.z = w
        self.pub.publish(msg)

`,
      note: 'Forward is `linear.x`, in metres per second. Turning is `angular.z`, in radians per second. Positive means left.',
    },
    {
      code: `def main():
    rclpy.init()
    try:
        rclpy.spin(Pilot())
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()`,
      note: '`spin` waits for messages and calls the function above for each of them, until you press Ctrl+C.',
    },
  ];
}

/** One class for each block, as on the board. They run together in one program. */
function pythonNodes(chain) {
  const steps = chain.filter((n) => WHY[n.type]);
  const cls = (n) => n.name.replace(/(^|_)([a-z0-9])/g, (_, a, c) => c.toUpperCase()).replace(/^\d/, 'N$&');
  return [
    {
      code: importsPy(chain, 'from rclpy.executors import SingleThreadedExecutor\n'),
      note: 'The same as for one node, and an *executor*, which takes care of several nodes at once.',
    },
    ...helpers(chain).map((x) => ({ code: `${x.py}\n`, note: x.note })),
    ...steps.map((n) => {
      const before = chain[chain.indexOf(n) - 1];
      const from = !before ? 'timer' : before.type === 'laser' ? 'scan' : 'twist';
      const begin = {
        timer: 'self.create_timer(0.1, self.step)',
        scan: `self.create_subscription(LaserScan, '${before?.topic}', self.step, qos_profile_sensor_data)`,
        twist: `self.create_subscription(Twist, '${before?.topic}', self.step, 10)`,
      }[from];
      const look = {
        timer: ['"""Called by the timer."""'],
        scan: lookPy([n], 'msg'),
        twist: ['v, w = msg.linear.x, msg.angular.z'],
      }[from];
      return {
        code: `class ${cls(n)}(Node):
    def __init__(self):
        super().__init__('${n.name}')
        self.pub = self.create_publisher(Twist, '${n.topic}', 10)
${indent([...memoryPy([n]), begin], 8)}
${n.type === 'goal' ? ON_ODOM : ''}
    def step(self${from === 'timer' ? '' : ', msg'}):
${indent([...look, ...lines(n, false)], 8)}
        out = Twist()
        out.linear.x = v
        out.angular.z = w
        self.pub.publish(out)

`,
        note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)} ${before ? `It listens to \`${before.topic}\` and` : 'It'} sends on \`${n.topic}\`, so you can look at this step alone: \`ros2 topic echo ${n.topic}\`.${n.type === 'goal' ? ODOM_NOTE : ''}`,
      };
    }),
    {
      code: `def main():
    rclpy.init()
    executor = SingleThreadedExecutor()
    for node in (${steps.map((n) => `${cls(n)}()`).join(', ')}${steps.length === 1 ? ',' : ''}):
        executor.add_node(node)
    try:
        executor.spin()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()`,
      note: 'All nodes run in one program. On a real robot, they could also be programs of their own, or run on different computers. The topics would stay the same.',
    },
  ];
}

function cpp(chain, pkg, node) {
  const [begin] = chain;
  const laser = begin.type === 'laser';
  const cmd = chain.at(-1).topic;
  const steps = chain.filter((n) => WHY[n.type]);
  const [goal, avoid] = [has(chain, 'goal'), has(chain, 'avoid')];
  const std = [
    'algorithm',
    (goal || avoid) && 'array',
    'chrono',
    'cmath',
    'limits',
    'memory',
    goal && 'optional',
  ].filter(Boolean);
  const look = [
    ...(has(chain, 'approach', 'avoid') ? [`const double front = ahead(scan${angle(chain)});`] : []),
    ...(goal || avoid ? ['const auto near = sectors(scan);'] : []),
  ];
  const members = [
    'rclcpp::Publisher<Twist>::SharedPtr pub_;',
    laser ? 'rclcpp::Subscription<LaserScan>::SharedPtr sub_;' : 'rclcpp::TimerBase::SharedPtr timer_;',
    ...(avoid ? ['int side_ = 0;  // 1: turning left, -1: right, 0: not turning'] : []),
    ...(goal
      ? [
          'rclcpp::Subscription<Odometry>::SharedPtr odom_;',
          'bool known_ = false;  // has the first /odom come?',
          'double x_ = 0.0, y_ = 0.0, yaw_ = 0.0;  // where the robot is, seen from its start',
          'std::optional<double> last_;  // the direction it took last',
        ]
      : []),
  ];
  return [
    {
      code: `${std.map((x) => `#include <${x}>`).join('\n')}\n\n#include "geometry_msgs/msg/twist.hpp"\n${goal ? '#include "nav_msgs/msg/odometry.hpp"\n' : ''}#include "rclcpp/rclcpp.hpp"\n${laser ? '#include "sensor_msgs/msg/laser_scan.hpp"\n' : ''}\nusing geometry_msgs::msg::Twist;\n${goal ? 'using nav_msgs::msg::Odometry;\n' : ''}${laser ? 'using sensor_msgs::msg::LaserScan;\n' : ''}${goal || avoid ? '\nconstexpr double STEP = 5.0 * M_PI / 180.0;  // from one direction to the next\n' : ''}`,
      note: 'What the program needs. `using` makes the long names shorter.',
    },
    ...helpers(chain).map((x) => ({ code: x.cpp, note: x.note })),
    {
      code: `class Pilot : public rclcpp::Node
{
public:
  Pilot()
  : Node("${node}")
  {
    pub_ = create_publisher<Twist>("${cmd}", 10);
${goal ? '    odom_ = create_subscription<Odometry>(\n      "/odom", 10, [this](const Odometry::ConstSharedPtr msg) { where(*msg); });\n' : ''}    ${laser ? `sub_ = create_subscription<LaserScan>(\n      "${begin.topic}", rclcpp::SensorDataQoS(),\n      [this](const LaserScan::ConstSharedPtr scan) { drive(*scan); });` : 'timer_ = create_wall_timer(std::chrono::milliseconds(100), [this]() { drive(); });'}
  }

private:
${
  goal
    ? `  void where(const Odometry & msg)
  {
    const auto & p = msg.pose.pose.position;
    const auto & q = msg.pose.pose.orientation;
    x_ = p.x;
    y_ = p.y;
    yaw_ = std::atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
    known_ = true;
  }

`
    : ''
}  void drive(${laser ? 'const LaserScan & scan' : ''})
  {
${goal ? '    if (!known_) {\n      return;  // wait for the first /odom\n    }\n' : ''}    double v = 0.0;
    double w = 0.0;${look.length ? `\n${indent(look, 4)}` : ''}`,
      note: laser
        ? `The node sends on \`${cmd}\` and listens to \`${begin.topic}\`. \`SensorDataQoS\` are the settings for sensors. Without them, nothing arrives from most lidars.${goal ? ODOM_NOTE : ''}`
        : `The node sends on \`${cmd}\`. The timer calls \`drive\` ten times a second.`,
    },
    ...steps.map((n) => ({
      code: `    // ${KINDS[n.type][0]}\n${indent(lines(n, true), 4)}`,
      note: `**${KINDS[n.type][0]}.** ${WHY[n.type](n)}`,
    })),
    {
      code: `    Twist msg;
    msg.linear.x = v;
    msg.angular.z = w;
    pub_->publish(msg);
  }

${indent(members, 2)}
};
`,
      note: 'Forward is `linear.x`, in metres per second. Turning is `angular.z`, in radians per second. Positive means left.',
    },
    {
      code: `int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Pilot>());
  rclcpp::shutdown();
  return 0;
}`,
      note: '`spin` waits for messages and calls the function above for each of them, until you press Ctrl+C.',
    },
  ];
}

export const WAYS = { py: 'Python', cpp: 'C++', nodes: 'Python, a node for each block' };
export const [PKG, NODE] = ['my_blocks', 'pilot'];
/** The program in pieces, each with a word about it. way: a key of WAYS. */
export const programOf = (chain, way = 'py') =>
  ({ py: python, cpp, nodes: pythonNodes })[way](chain, PKG, NODE);
export const textOf = (pieces) => `${pieces.map((c) => c.code).join('\n')}\n`;
