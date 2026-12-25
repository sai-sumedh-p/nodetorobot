// Looks at a robot model the way an experienced colleague would, and says
// what will cause trouble in RViz, in a simulator or in MoveIt. One problem is
// one line, also if thirty parts have it.
import { findFile, nameOf } from '../data/gather.js';
import { parseUrdf } from './urdf.js';
import { kids, parseXml } from '../engine/xml.js';

const boxI = (m, [a, b, c]) => [
  (m / 12) * (b * b + c * c),
  (m / 12) * (a * a + c * c),
  (m / 12) * (a * a + b * b),
];
const list = (l, n = 4) => `${l.slice(0, n).join(', ')}${l.length > n ? ` and ${l.length - n} more` : ''}`;
const q = (l) => l.map((x) => `'${x}'`);
const sizeOf = (s, meshes) => {
  if (s.type === 'mesh') {
    const k = findFile(meshes.keys(), s.file);
    const z = k && meshes.get(k);
    return z?.map((x, i) => x * Math.abs(s.scale[i]));
  }
  return s.type === 'box'
    ? s.size
    : s.type === 'cylinder'
      ? [2 * s.r, 2 * s.r, s.h]
      : s.type === 'sphere'
        ? [2 * s.r, 2 * s.r, 2 * s.r]
        : s.type === 'capsule'
          ? [2 * s.r, 2 * s.r, s.h + 2 * s.r]
          : undefined;
};

// meshes: Map from the path of a file to its [x, y, z] size in its own unit.
// The answer has the notes, the mass, and the shape files that are not here.
export function checkModel(text, { meshes = new Map() } = {}) {
  const out = [];
  const say = (level, what, why) => out.push({ level, what, why });
  let m;
  try {
    m = parseUrdf(text);
  } catch (e) {
    return {
      model: null,
      notes: [
        {
          level: 'error',
          what: e.message.replace(/^Error:?\s*/, ''),
          why: 'As long as this is not repaired, no tool can load the model.',
        },
      ],
      absent: [],
    };
  }
  const el = parseXml(text);
  const names = new Set();
  for (const j of kids(el, 'joint')) {
    const n = j.attrs.name;
    if (!n) say('error', 'A joint has no name.', 'Give every joint its own name.');
    else if (names.has(n))
      say(
        'error',
        `The joint name '${n}' is used twice.`,
        'Joint states are matched by name, so names must be different.',
      );
    names.add(n);
  }
  const odd = [...m.links.keys(), ...names].filter((n) => n && !/^[A-Za-z][\w/-]*$/.test(n));
  const holes = odd.filter((n) => /\$[({]/.test(n));
  if (holes.length)
    say(
      'warn',
      `${holes.length === 1 ? `The name '${holes[0]}' has` : `${holes.length} names have`} an open placeholder${holes.length > 1 ? `, for example '${holes[0]}'` : ''}.`,
      'A launch file of this robot fills it in before it uses the model. Here it stays as it is.',
    );
  const plain = odd.filter((n) => !holes.includes(n));
  if (plain.length)
    say(
      'warn',
      plain.length === 1
        ? `The name '${plain[0]}' contains unusual characters.`
        : `${plain.length} names contain unusual characters: ${list(q(plain))}.`,
      'Use letters, digits and underscores. Spaces break command lines and topic names.',
    );
  let mass = 0;
  const without = [];
  const noCol = [];
  const root = m.links.get(m.root);
  const hung = new Set(m.joints.filter((j) => j.type === 'fixed').map((j) => j.child));
  const near = new Set();
  const absent = new Set();
  const cased = new Map();
  const huge = new Map();
  const tiny = new Set();
  const empty = [];
  const still = [];
  const flat = [];
  const heavy = [];
  for (const l of m.links.values()) {
    for (const [kind, shapes] of [
      ['visual', l.visuals],
      ['collision', l.collisions],
    ])
      for (const v of shapes) {
        const s = v.shape;
        if (s.type === 'mesh') {
          if (!s.file) {
            say(
              'error',
              `A ${kind} mesh of '${l.name}' names no file.`,
              'Add filename="package://my_robot_description/meshes/part.stl".',
            );
            continue;
          }
          if (!/^(package|file|https?|model):\/\//.test(s.file)) near.add(s.file);
          const k = findFile(meshes.keys(), s.file);
          if (!k) {
            absent.add(s.file);
            continue;
          }
          if (nameOf(k) !== nameOf(s.file)) cased.set(nameOf(s.file), nameOf(k));
          const big = Math.max(...sizeOf(s, meshes));
          if (big > 10) huge.set(nameOf(s.file), big);
          else if (big < 0.001) tiny.add(nameOf(s.file));
          continue;
        }
        const z = sizeOf(s, meshes);
        if (z && z.some((x) => !(x > 0)))
          say(
            'error',
            `A ${s.type} of '${l.name}' has the size ${z.map((x) => (Number.isFinite(x) ? Number(x.toFixed(4)) : '?')).join(' × ')}.`,
            'All sizes must be larger than zero.',
          );
      }
    if (l.visuals.length && !l.collisions.length) noCol.push(l.name);
    const I = l.inertial;
    if (!I) {
      if (l.visuals.length || l.collisions.length) without.push(l.name);
      continue;
    }
    const t = I.I;
    // Simulators add a part on a fixed joint to its parent, so nothing explodes there.
    if (hung.has(l.name) && (!(I.mass > 0.00001) || (t && !(t.ixx > 0 && t.iyy > 0 && t.izz > 0)))) {
      empty.push(l.name);
      if (I.mass > 0) mass += I.mass;
      continue;
    }
    if (!(I.mass > 0)) {
      still.push(l.name);
      continue;
    }
    mass += I.mass;
    if (!t) {
      say('error', `'${l.name}' has a mass but no inertia.`, 'Add <inertia ixx=... iyy=... izz=.../>.');
      continue;
    }
    if (!(t.ixx > 0 && t.iyy > 0 && t.izz > 0)) flat.push(l.name);
    else if (t.ixx + t.iyy < t.izz * 0.999 || t.iyy + t.izz < t.ixx * 0.999 || t.izz + t.ixx < t.iyy * 0.999)
      say(
        'error',
        `The inertia of '${l.name}' belongs to no real body.`,
        'Each of ixx, iyy and izz must be at most the sum of the other two.',
      );
    else {
      const z = [...l.collisions, ...l.visuals]
        .map((v) => sizeOf(v.shape, meshes))
        .filter((x) => x?.every((y) => y > 0))
        .sort((a, b) => Math.hypot(...b) - Math.hypot(...a))[0];
      if (z) {
        const e = boxI(I.mass, z);
        const f = Math.max(t.ixx / e[0], t.iyy / e[1], t.izz / e[2]);
        if (f > 30) heavy.push({ name: l.name, f, z, e, mass: I.mass });
      }
    }
  }
  if (still.length)
    say(
      'error',
      still.length === 1
        ? `The mass of '${still[0]}' is ${m.links.get(still[0]).inertial.mass}.`
        : `${still.length} parts have no mass above zero: ${list(q(still))}.`,
      'A simulator needs a mass above zero, in kilograms.',
    );
  if (flat.length)
    say(
      'error',
      `The inertia of ${flat.length === 1 ? `'${flat[0]}'` : `${flat.length} parts`} is not positive${flat.length > 1 ? `: ${list(q(flat))}` : ''}.`,
      'ixx, iyy and izz must be larger than zero, or the simulation explodes.',
    );
  if (huge.size) {
    const [n, big] = [...huge][0];
    say(
      'error',
      huge.size === 1
        ? `The mesh ${n} is ${big.toFixed(0)} m large.`
        : `${huge.size} shapes are far too large, for example ${n} with ${big.toFixed(0)} m.`,
      'They were probably exported in millimetres. Add scale="0.001 0.001 0.001".',
    );
  }
  if (tiny.size)
    say(
      'warn',
      tiny.size === 1
        ? `The mesh ${[...tiny][0]} is smaller than a millimetre.`
        : `${tiny.size} shapes are smaller than a millimetre, for example ${[...tiny][0]}.`,
      'The scale is probably applied twice.',
    );
  if (cased.size) {
    const [a, b] = [...cased][0];
    say(
      'warn',
      `The model says '${a}', but the file is called '${b}'${cased.size > 1 ? `. ${cased.size} files have this problem` : ''}.`,
      'Windows and macOS do not mind capital letters. Ubuntu does, and will not find the shape there.',
    );
  }
  if (near.size)
    say(
      'warn',
      near.size === 1
        ? `The path of the shape '${[...near][0]}' only works next to this file.`
        : `The paths of ${near.size} shapes only work next to this file, for example '${[...near][0]}'.`,
      'MuJoCo and LeRobot are happy with that. For RViz and Gazebo, put the shapes into a ROS package and write package://your_package/meshes/... in front of the name.',
    );
  for (const h of heavy.slice(0, 1)) {
    const z = `For ${h.mass} kg and ${h.z.map((x) => `${Math.round(x * 1000) / 10}`).join(' × ')} cm it should be near ixx=${h.e[0].toPrecision(2)} iyy=${h.e[1].toPrecision(2)} izz=${h.e[2].toPrecision(2)}.`;
    say(
      'warn',
      `The inertia of '${h.name}' is about ${h.f > 1000 ? 'a thousand times or more' : `${Math.round(h.f)} times`} too large for its size.`,
      `${z}${heavy.length > 1 ? ` The same is true for ${list(q(heavy.slice(1).map((x) => x.name)))}.` : ''}`,
    );
  }
  if (empty.length)
    say(
      'info',
      empty.length === 1
        ? `'${empty[0]}' has a mass or an inertia of zero.`
        : `${empty.length} parts have a mass or an inertia of zero: ${list(q(empty))}.`,
      'They hang on fixed joints, so simulators add them to their parents. It is cleaner to leave their <inertial> out.',
    );
  if (root?.inertial)
    say(
      'info',
      `The first link '${m.root}' has a mass.`,
      'MoveIt and robot_state_publisher warn about this. Add an empty link such as base_footprint above it, joined by a fixed joint.',
    );
  if (without.length && without.length < m.links.size)
    say(
      'warn',
      `${without.length === 1 ? `'${without[0]}' has` : `${without.length} links have`} no inertial part${without.length > 1 ? `: ${list(without)}` : ''}.`,
      'RViz does not care. Gazebo ignores such a link or glues it to its parent.',
    );
  else if (without.length)
    say(
      'info',
      'No link has a mass.',
      'That is fine for RViz and MoveIt. For a simulator, every solid part needs <inertial>.',
    );
  if (noCol.length)
    say(
      'info',
      `${noCol.length === 1 ? `'${noCol[0]}' has` : `${noCol.length} links have`} no collision shape.`,
      'Planners and simulators then drive straight through this part. Simple boxes and cylinders are enough.',
    );
  const slow = [];
  const weak = [];
  const long = [];
  for (const j of m.joints) {
    const a = Math.hypot(...j.axis);
    if (j.type !== 'fixed' && !(a > 0))
      say('error', `The axis of '${j.name}' is 0 0 0.`, 'It must point somewhere, for example xyz="0 0 1".');
    else if (j.type !== 'fixed' && Math.abs(a - 1) > 0.01) long.push([j.name, a]);
    if (['revolute', 'prismatic'].includes(j.type)) {
      if (!(j.upper > j.lower))
        say(
          'error',
          `The limits of '${j.name}' leave no room: ${j.lower} to ${j.upper}.`,
          'upper must be larger than lower. Angles are in radians.',
        );
      else if (j.type === 'revolute' && j.upper - j.lower > 12.7)
        say(
          'warn',
          `'${j.name}' may turn ${Math.round(((j.upper - j.lower) * 180) / Math.PI)} degrees.`,
          'Were the limits written in degrees? They must be in radians.',
        );
      if (!(Number(j.limit?.velocity) > 0)) slow.push(j.name);
      if (!(Number(j.limit?.effort) > 0)) weak.push(j.name);
    }
    if (j.mimic && !m.joints.some((k) => k.name === j.mimic.joint))
      say(
        'error',
        `'${j.name}' follows the joint '${j.mimic.joint}', which does not exist.`,
        'Check the name in <mimic joint="...">.',
      );
  }
  if (long.length)
    say(
      'warn',
      long.length === 1
        ? `The axis of '${long[0][0]}' has the length ${long[0][1].toFixed(2)}.`
        : `The axes of ${long.length} joints are not 1 long, for example '${long[0][0]}' with ${long[0][1].toFixed(2)}.`,
      'Make them 1, some tools do not correct it.',
    );
  if (slow.length)
    say(
      'warn',
      slow.length === 1
        ? `'${slow[0]}' has no speed limit.`
        : `${slow.length} joints have no speed limit: ${list(q(slow))}.`,
      'MoveIt cannot plan times without velocity="..." in <limit>.',
    );
  if (weak.length)
    say(
      'info',
      weak.length === 1
        ? `'${weak[0]}' has no effort limit.`
        : `${weak.length} joints have no effort limit: ${list(q(weak))}.`,
      'Gazebo then lets the joint hang without strength.',
    );
  if (!/^base_|^world$/.test(m.root))
    say(
      'info',
      `The first link is called '${m.root}'.`,
      'Most tools expect base_link or base_footprint at the top.',
    );
  const rank = { error: 0, warn: 1, info: 2 };
  out.sort((a, b) => rank[a.level] - rank[b.level]);
  return { model: m, notes: out, mass, absent: [...absent] };
}
