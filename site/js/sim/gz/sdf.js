// SDF and URDF files, as Gazebo reads them: worlds, models, links, joints, plugins and sensors.
import { XmlError, kid, kids, parseXml } from '../../engine/xml.js';
import { TF_ID, rpyQuat, tfInv, tfMul } from '../../engine/util.js';
import { parseUrdf } from '../urdf.js';

export class SdfError extends Error {
  constructor(list) {
    super(list.map((x) => x.text).join('\n'));
    this.list = list;
  }
}
const nums = (s, d) => (s?.trim() ? s.trim().split(/\s+/).map(Number) : d);
export const textOf = (el, tag, d) => {
  const t = el && kid(el, tag)?.text.trim();
  return t === undefined || t === '' ? d : t;
};
export const numOf = (el, tag, d) => {
  const t = textOf(el, tag);
  return t === undefined || Number.isNaN(Number(t)) ? d : Number(t);
};
const poseOf = (el) => {
  const p = kid(el, 'pose');
  const [x, y, z, r, pi, yaw] = [...nums(p?.text, []), 0, 0, 0, 0, 0, 0].slice(0, 6);
  const k = p?.attrs.degrees === 'true' ? Math.PI / 180 : 1;
  return { t: { x, y, z }, q: rpyQuat(r * k, pi * k, yaw * k), to: p?.attrs.relative_to };
};
function shapeOf(el) {
  const g = kid(el, 'geometry')?.children[0];
  if (!g) return null;
  const n = (t, d) => numOf(g, t, d);
  switch (g.tag) {
    case 'box':
      return { type: 'box', size: nums(textOf(g, 'size'), [1, 1, 1]) };
    case 'cylinder':
      return { type: 'cylinder', r: n('radius', 1), h: n('length', 1) };
    case 'capsule':
      return { type: 'cylinder', r: n('radius', 0.5), h: n('length', 1) + 2 * n('radius', 0.5) };
    case 'cone':
      return { type: 'cylinder', r: n('radius', 0.5), h: n('length', 1) };
    case 'sphere':
      return { type: 'sphere', r: n('radius', 1) };
    case 'plane':
      return { type: 'plane', size: nums(textOf(g, 'size'), [1, 1]) };
    default:
      return { type: g.tag, file: textOf(g, 'uri') };
  }
}
const colorOf = (el) => {
  const m = kid(el, 'material');
  return nums(textOf(m, 'diffuse') || textOf(m, 'ambient'), [0.7, 0.7, 0.7, 1]);
};
const pluginOf = (el) => ({ filename: el.attrs.filename || '', name: el.attrs.name || '', el });
const sensorOf = (el, at = TF_ID) => ({
  name: el.attrs.name,
  type: el.attrs.type,
  pose: tfMul(at, poseOf(el)),
  el,
});

/** The mass of a part: how much, where its middle is, and the inertia around it, row by row. */
function inertialOf(el) {
  const I = el && kid(el, 'inertia');
  const n = (k, d) => numOf(I, k, d);
  const [xy, xz, yz] = [n('ixy', 0), n('ixz', 0), n('iyz', 0)];
  return {
    mass: numOf(el, 'mass', 1),
    at: el ? poseOf(el) : TF_ID,
    I: [n('ixx', 1), xy, xz, xy, n('iyy', 1), yz, xz, yz, n('izz', 1)],
  };
}
/** Several parts on fixed joints count as one: their masses add up around the common middle. */
function together(parts) {
  const list = parts.filter((p) => p.mass > 0);
  const mass = list.reduce((s, p) => s + p.mass, 0);
  if (!mass) return inertialOf(null);
  const mid = ['x', 'y', 'z'].map((k) => list.reduce((s, p) => s + p.mass * p.at.t[k], 0) / mass);
  const I = new Array(9).fill(0);
  for (const p of list) {
    const d = ['x', 'y', 'z'].map((k, i) => p.at.t[k] - mid[i]);
    const r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        I[3 * i + j] += p.I[3 * i + j] + p.mass * ((i === j ? r2 : 0) - d[i] * d[j]);
  }
  return { mass, at: { t: { x: mid[0], y: mid[1], z: mid[2] }, q: TF_ID.q }, I };
}

/** One <model> of an SDF file. All poses in it are relative to the model. */
function modelOf(el, bad) {
  const name = el.attrs.name;
  if (!name) bad.push({ code: 5, text: 'A model name is required, but the name is not set.' });
  const links = kids(el, 'link').map((l) => {
    const inertial = inertialOf(kid(l, 'inertial'));
    return {
      name: l.attrs.name,
      pose: poseOf(l),
      mass: inertial.mass,
      inertial,
      collisions: kids(l, 'collision').map((c) => ({ shape: shapeOf(c), pose: poseOf(c) })),
      visuals: kids(l, 'visual').map((v) => ({ shape: shapeOf(v), pose: poseOf(v), color: colorOf(v) })),
      sensors: kids(l, 'sensor').map((s) => sensorOf(s)),
    };
  });
  for (const [i, l] of links.entries())
    if (links.findIndex((k) => k.name === l.name) !== i)
      bad.push({ code: 2, text: `link with name[${l.name}] already exists.` });
  const joints = kids(el, 'joint').map((j) => ({
    name: j.attrs.name,
    type: j.attrs.type,
    parent: textOf(j, 'parent'),
    child: textOf(j, 'child'),
    axis: nums(textOf(kid(j, 'axis'), 'xyz'), [0, 0, 1]),
    pose: poseOf(j),
  }));
  const fixed = textOf(el, 'static') === 'true' || textOf(el, 'static') === '1';
  if (!links.length && !kid(el, 'include') && !kid(el, 'model') && !fixed)
    bad.push({ code: 14, text: `A model must have at least one link.` });
  for (const j of joints)
    for (const [k, what] of [
      [j.parent, 'Parent'],
      [j.child, 'Child'],
    ])
      if (k !== 'world' && !links.some((l) => l.name === k))
        bad.push({
          code: what === 'Parent' ? 20 : 21,
          text: `${what} frame with name[${k}] specified by joint with name[${j.name}] not found in model with name[${name}].`,
        });
  // A pose may be relative to another link or joint of the same model.
  const where = new Map();
  const find = (k, deep = 0) => {
    if (!k || k === '__model__' || deep > 20) return TF_ID;
    if (where.has(k)) return where.get(k);
    const l = links.find((x) => x.name === k);
    const j = joints.find((x) => x.name === k);
    const o = l || j;
    if (!o) return TF_ID;
    const at = tfMul(find(o.pose.to || (j ? j.child : null), deep + 1), o.pose);
    where.set(k, at);
    return at;
  };
  for (const l of links) l.at = find(l.name);
  for (const j of joints) j.at = find(j.name);
  return {
    name,
    fixed,
    pose: poseOf(el),
    links,
    joints,
    root: links[0]?.name,
    plugins: kids(el, 'plugin').map(pluginOf),
  };
}

/**
 * A URDF file becomes a model. As in the real one, links on a fixed joint melt into the link that carries
 * them, and that is why a sensor is called robot/base_footprint/lidar and not robot/laser/lidar.
 */
export function modelFromUrdf(text, bad = []) {
  const u = parseUrdf(text);
  const doc = parseXml(text);
  const into = new Map();
  const at = new Map();
  const notes = [];
  const walk = (name, root, tf) => {
    into.set(name, root);
    at.set(name, tf);
    for (const j of u.joints.filter((x) => x.parent === name)) {
      const here = tfMul(tf, j.origin);
      walk(j.child, j.type === 'fixed' ? root : j.child, here);
    }
  };
  walk(u.root, u.root, TF_ID);
  const heavy = (n) => u.links.get(n).inertial;
  const joined = (n) => [...u.links.keys()].filter((k) => into.get(k) === n);
  const roots = [...new Set(into.values())].filter((n) => {
    // A part that moves, but has no mass, is not taken over.
    const ok = n === u.root || joined(n).some(heavy);
    if (!ok)
      notes.push(
        `Warning [parser_urdf.cc]: Error Code 19: Msg: urdf2sdf: link[${n}] has no <inertial> block defined. This link will be ignored.`,
      );
    return ok;
  });
  const weight = (n) =>
    together(
      joined(n)
        .filter(heavy)
        .map((k) => {
          const { mass, origin, I } = heavy(k);
          const v = I || { ixx: 1, ixy: 0, ixz: 0, iyy: 1, iyz: 0, izz: 1 };
          return {
            mass,
            at: tfMul(relative(at.get(n), at.get(k)), origin),
            I: [v.ixx, v.ixy, v.ixz, v.ixy, v.iyy, v.iyz, v.ixz, v.iyz, v.izz],
          };
        }),
    );
  const links = roots.map((n) => ({
    name: n,
    at: at.get(n),
    inertial: weight(n),
    mass: weight(n).mass,
    ...Object.fromEntries(
      ['collisions', 'visuals'].map((what) => [
        what,
        joined(n).flatMap((k) =>
          u.links.get(k)[what].map((v) => ({
            shape: v.shape,
            color: v.color,
            pose: tfMul(relative(at.get(n), at.get(k)), v.origin),
          })),
        ),
      ]),
    ),
    sensors: [],
  }));
  const plugins = [];
  for (const g of kids(doc, 'gazebo')) {
    const ref = g.attrs.reference;
    plugins.push(...kids(g, 'plugin').map(pluginOf));
    for (const s of kids(g, 'sensor')) {
      const l = links.find((x) => x.name === into.get(ref));
      if (!l) notes.push(`Warning: the link [${ref}] of the sensor [${s.attrs.name}] is not in the model.`);
      else l.sensors.push(sensorOf(s, relative(at.get(l.name), at.get(ref))));
    }
  }
  const joints = u.joints
    .filter((j) => j.type !== 'fixed' && roots.includes(into.get(j.child)))
    .map((j) => ({
      name: j.name,
      type: j.type === 'continuous' ? 'revolute' : j.type,
      parent: into.get(j.parent),
      child: j.child,
      axis: j.axis,
      at: at.get(j.child),
    }));
  void bad;
  return { name: u.name, fixed: false, pose: TF_ID, links, joints, root: u.root, plugins, notes };
}
const relative = (a, b) => tfMul(tfInv(a), b);

/** Reads a file: { world } or { model }. Mistakes come out as an SdfError with all of them. */
export function readSdf(text, file = 'data-string', find = () => null) {
  let el;
  try {
    el = parseXml(text);
  } catch (e) {
    if (!(e instanceof XmlError)) throw e;
    throw new SdfError([{ code: 1, text: `Error parsing XML in file [${file}]: ${e.message}` }]);
  }
  const bad = [];
  if (el.tag === 'robot') {
    try {
      return { model: modelFromUrdf(text, bad) };
    } catch (e) {
      throw new SdfError([{ code: 1, text: e.message }]);
    }
  }
  if (el.tag !== 'sdf')
    throw new SdfError([{ code: 1, text: `XML does not seem to be an SDFormat or an URDF file.` }]);
  const w = kid(el, 'world');
  if (!w) {
    const m = kid(el, 'model');
    if (!m) throw new SdfError([{ code: 1, text: "SDF file doesn't have a world or a model." }]);
    const model = modelOf(m, bad);
    if (bad.length) throw new SdfError(bad);
    return { model };
  }
  const models = kids(w, 'model').map((m) => modelOf(m, bad));
  for (const inc of kids(w, 'include')) {
    const uri = textOf(inc, 'uri', '');
    const got = find(uri);
    if (!got) {
      bad.push({ code: 14, text: `Unable to find uri[${uri}]` });
      continue;
    }
    const { model } = readSdf(got, uri, find);
    models.push({
      ...model,
      name: textOf(inc, 'name', model.name),
      fixed: textOf(inc, 'static', String(model.fixed)) === 'true',
      pose: kid(inc, 'pose') ? poseOf(inc) : model.pose,
    });
  }
  for (const [i, m] of models.entries())
    if (models.findIndex((k) => k.name === m.name) !== i)
      bad.push({ code: 2, text: `model with name[${m.name}] already exists.` });
  if (bad.length) throw new SdfError(bad);
  const ph = kid(w, 'physics');
  return {
    world: {
      name: w.attrs.name || 'default',
      step: numOf(ph, 'max_step_size', 0.001),
      speed: numOf(ph, 'real_time_factor', 1),
      gravity: nums(textOf(w, 'gravity'), [0, 0, -9.8]),
      plugins: kids(w, 'plugin').map(pluginOf),
      lights: kids(w, 'light').map((l) => l.attrs.name),
      models,
    },
  };
}
