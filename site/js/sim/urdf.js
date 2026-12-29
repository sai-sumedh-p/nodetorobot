// Robot models: URDF parsing, robot_state_publisher and joint publishers.
import { friendly, rosContext } from '../engine/machine.js';
import { XmlError, kid, kids, parseXml } from '../engine/xml.js';
import { rpyQuat, TF_ID, tfMul } from '../engine/util.js';
import { tfStamped } from '../engine/tf.js';

const vec = (s, d = [0, 0, 0]) => (s ? s.trim().split(/\s+/).map(Number) : d);
const origin = (el) => {
  const o = el && kid(el, 'origin');
  const [x, y, z] = vec(o?.attrs.xyz);
  const [r, p, w] = vec(o?.attrs.rpy);
  return { t: { x, y, z }, q: rpyQuat(r, p, w) };
};

export function parseUrdf(text) {
  let el;
  try {
    el = parseXml(text);
  } catch (e) {
    if (e instanceof XmlError) throw friendly(`Error parsing URDF: ${e.message}`);
    throw e;
  }
  if (el.tag !== 'robot') throw friendly(`Error: Could not find the 'robot' element in the xml file`);
  const mats = new Map(
    kids(el, 'material').map((m) => [
      m.attrs.name,
      kid(m, 'color') ? vec(kid(m, 'color').attrs.rgba, [0.7, 0.7, 0.7, 1]) : null,
    ]),
  );
  const links = new Map();
  const joints = [];
  for (const l of kids(el, 'link')) {
    if (links.has(l.attrs.name)) throw friendly(`Error: link '${l.attrs.name}' is not unique.`);
    const inertial = kid(l, 'inertial');
    const I = inertial && kid(inertial, 'inertia')?.attrs;
    const shapes = (tag) =>
      kids(l, tag).map((v) => {
        const g = kid(v, 'geometry')?.children[0];
        const m = kid(v, 'material');
        const col = m && (kid(m, 'color') ? vec(kid(m, 'color').attrs.rgba) : mats.get(m.attrs.name));
        if (!g)
          throw friendly(
            `Error: ${tag[0].toUpperCase()}${tag.slice(1)} of link '${l.attrs.name}' has no geometry`,
          );
        const a = g.attrs;
        const shape =
          g.tag === 'box'
            ? { type: 'box', size: vec(a.size) }
            : g.tag === 'cylinder'
              ? { type: 'cylinder', r: Number(a.radius), h: Number(a.length) }
              : g.tag === 'sphere'
                ? { type: 'sphere', r: Number(a.radius) }
                : g.tag === 'capsule'
                  ? { type: 'capsule', r: Number(a.radius), h: Number(a.length) }
                  : { type: g.tag, file: a.filename, scale: vec(a.scale, [1, 1, 1]) };
        return { origin: origin(v), shape, color: col || [0.72, 0.72, 0.7, 1] };
      });
    links.set(l.attrs.name, {
      name: l.attrs.name,
      visuals: shapes('visual'),
      collisions: shapes('collision'),
      inertial: inertial && {
        origin: origin(inertial),
        mass: Number(kid(inertial, 'mass')?.attrs.value),
        I:
          I &&
          Object.fromEntries(['ixx', 'ixy', 'ixz', 'iyy', 'iyz', 'izz'].map((k) => [k, Number(I[k] ?? 0)])),
      },
    });
  }
  for (const j of kids(el, 'joint')) {
    const name = j.attrs.name;
    const type = j.attrs.type;
    const parent = kid(j, 'parent')?.attrs.link;
    const child = kid(j, 'child')?.attrs.link;
    if (!['fixed', 'continuous', 'revolute', 'prismatic', 'floating', 'planar'].includes(type))
      throw friendly(`Error: Joint '${name}' has no known type '${type}'`);
    if (!links.has(parent))
      throw friendly(
        `Error: parent link '${parent}' of joint '${name}' not found. The model has the links: ${[...links.keys()].join(', ')}`,
      );
    if (!links.has(child))
      throw friendly(
        `Error: child link '${child}' of joint '${name}' not found. The model has the links: ${[...links.keys()].join(', ')}`,
      );
    const lim = kid(j, 'limit')?.attrs;
    if ((type === 'revolute' || type === 'prismatic') && !lim)
      throw friendly(
        `Error: Joint '${name}' is of type ${type.toUpperCase()} but it does not specify limits`,
      );
    if (joints.some((k) => k.child === child))
      throw friendly(`Error: link '${child}' has two parent joints. A URDF must be a tree.`);
    joints.push({
      name,
      type,
      parent,
      child,
      origin: origin(j),
      axis: vec(kid(j, 'axis')?.attrs.xyz, [1, 0, 0]),
      lower: Number(lim?.lower ?? -3.14),
      upper: Number(lim?.upper ?? 3.14),
      limit: lim && { ...lim },
      mimic: kid(j, 'mimic')?.attrs,
    });
  }
  const roots = [...links.keys()].filter((n) => !joints.some((j) => j.child === n));
  if (!roots.length) throw friendly('Error: No root link found. The robot xml is not a valid tree.');
  if (roots.length > 1)
    throw friendly(`Error: Failed to find root link: Two root links found: [${roots[0]}] and [${roots[1]}]`);
  return { name: el.attrs.name || 'robot', links, joints, root: roots[0] };
}

export const movable = (m) => m.joints.filter((j) => j.type !== 'fixed' && !j.mimic);

export function jointTf(j, q = 0) {
  if (j.type === 'fixed' || !q) return j.origin;
  const [x, y, z] = j.axis;
  const n = Math.hypot(x, y, z) || 1;
  if (j.type === 'prismatic')
    return tfMul(j.origin, { t: { x: (x / n) * q, y: (y / n) * q, z: (z / n) * q }, q: TF_ID.q });
  const s = Math.sin(q / 2) / n;
  return tfMul(j.origin, {
    t: { x: 0, y: 0, z: 0 },
    q: { x: x * s, y: y * s, z: z * s, w: Math.cos(q / 2) },
  });
}

export async function robotStatePublisher(p) {
  const { sys } = p;
  const c = rosContext(p);
  const n = c.node('robot_state_publisher');
  const text = n.declare('robot_description', { t: 'string', v: '' });
  n.declare('publish_frequency', { t: 'double', v: 20 });
  n.declare('ignore_timestamp', { t: 'bool', v: false });
  const pre = n.declare('frame_prefix', { t: 'string', v: '' });
  if (!text)
    throw friendly(
      "terminate called after throwing an instance of 'std::runtime_error'\n  what():  robot_description parameter must not be empty\n[ros2run]: Aborted",
    );
  const m = parseUrdf(text);
  const desc = n.pub('robot_description', 'std_msgs/msg/String', 'latched');
  desc.publish({ data: text });
  const tf = n.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
  const st = n.pub('/tf_static', 'tf2_msgs/msg/TFMessage', { durability: 'transient_local', depth: 1 });
  const fixed = m.joints.filter((j) => j.type === 'fixed');
  if (fixed.length)
    st.publish({ transforms: fixed.map((j) => tfStamped(sys, pre + j.parent, pre + j.child, j.origin)) });
  n.log('info', 'Robot initialized');
  n.model = m;
  const pos = new Map();
  n.sub(
    'joint_states',
    'sensor_msgs/msg/JointState',
    (msg) => {
      msg.name.forEach((k, i) => pos.set(k, msg.position[i] ?? 0));
      const out = [];
      for (const j of m.joints)
        if (j.type !== 'fixed') {
          const key = j.mimic ? j.mimic.joint : j.name;
          if (pos.has(key))
            out.push(
              tfStamped(
                sys,
                pre + j.parent,
                pre + j.child,
                jointTf(j, pos.get(key) * Number(j.mimic?.multiplier ?? 1) + Number(j.mimic?.offset ?? 0)),
                msg.header.stamp,
              ),
            );
        }
      if (out.length) tf.publish({ transforms: out });
    },
    10,
  );
  return p.forever();
}

export const jointStatePublisher = (gui) => async (p) => {
  const c = rosContext(p);
  const n = c.node(gui ? 'joint_state_publisher_gui' : 'joint_state_publisher', { lang: 'py' });
  const pub = n.pub('joint_states', 'sensor_msgs/msg/JointState', 10);
  let m = null;
  n.joints = new Map();
  const load = (text) => {
    m = parseUrdf(text);
    for (const j of movable(m))
      if (!n.joints.has(j.name))
        n.joints.set(j.name, {
          pos: j.lower > 0 || j.upper < 0 ? (j.lower + j.upper) / 2 : 0,
          lower: j.type === 'continuous' ? -Math.PI : j.lower,
          upper: j.type === 'continuous' ? Math.PI : j.upper,
        });
    p.sys.emit('joints', n);
  };
  if (c.args[0]) load(p.fs.read(p.fs.abs(c.args[0], p.cwd)));
  else {
    n.log('info', 'Waiting for robot_description to be published on the robot_description topic...');
    n.sub('robot_description', 'std_msgs/msg/String', (msg) => load(msg.data), 'latched');
  }
  n.timer(100, () => {
    if (m)
      pub.publish({
        header: { stamp: p.sys.sched.stamp(), frame_id: '' },
        name: [...n.joints.keys()],
        position: [...n.joints.values()].map((j) => j.pos),
        velocity: [],
        effort: [],
      });
  });
  if (gui) {
    p.sys.jointWindow = n;
    p.sys.windows.add('joints');
    p.sys.emit('window', { kind: 'joints', p, node: n });
    p.defer(() => {
      if (p.sys.jointWindow === n) p.sys.jointWindow = null;
      p.sys.windows.delete('joints');
      p.sys.emit('windowclose', { kind: 'joints' });
    });
  }
  return p.forever();
};

export async function checkUrdf(p) {
  const f = p.argv[1];
  if (!f) {
    p.err('Expect URDF xml file to parse\n');
    return 1;
  }
  if (!p.fs.isFile(p.fs.abs(f, p.cwd))) {
    p.err(
      'Error:   Error=XML_ERROR_EMPTY_DOCUMENT ErrorID=13 (0xd) Line number=0\n         at line 103 in ./urdf_parser/src/model.cpp\nERROR: Model Parsing the xml failed\n',
    );
    return 255;
  }
  let m;
  try {
    m = parseUrdf(p.fs.read(p.fs.abs(f, p.cwd)));
  } catch (e) {
    const x = /^Error: (parent|child) link '(.*)' of joint '(.*)' not found/.exec(e.message);
    if (!x) throw e;
    p.err(
      `Error:   Failed to build tree: ${x[1]} link [${x[2]}] of joint [${x[3]}] not found.  This is not valid according to the URDF spec. Every link you refer to from a joint needs to be explicitly defined in the robot description. To fix this problem you can either remove this joint [${x[3]}] from your urdf file, or add "<link name="${x[2]}" />" to your urdf file.\n         at line 262 in ./urdf_parser/src/model.cpp\nERROR: Model Parsing the xml failed\n`,
    );
    return 255;
  }
  p.line(`robot name is: ${m.name}\n---------- Successfully Parsed XML ---------------`);
  const ch = (l) => m.joints.filter((j) => j.parent === l).map((j) => j.child);
  p.line(`root Link: ${m.root} has ${ch(m.root).length} child(ren)`);
  const go = (l, d) =>
    ch(l).forEach((k, i) => {
      p.line(`${'    '.repeat(d)}child(${i + 1}):  ${k}`);
      go(k, d + 1);
    });
  go(m.root, 1);
  return 0;
}

export const KIT_URDF = `<?xml version="1.0"?>
<robot name="kit">
  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>

  <link name="base_footprint"/>
  <joint name="base_joint" type="fixed">
    <parent link="base_footprint"/><child link="base_link"/><origin xyz="0 0 0.05"/>
  </joint>
  <link name="base_link">
    <visual><origin xyz="0 0 0.05"/><geometry><cylinder radius="0.17" length="0.09"/></geometry><material name="yellow"/></visual>
  </link>

  <joint name="wheel_left_joint" type="continuous">
    <parent link="base_link"/><child link="wheel_left_link"/><origin xyz="0 0.13 0" rpy="-1.5708 0 0"/><axis xyz="0 0 1"/>
  </joint>
  <link name="wheel_left_link">
    <visual><geometry><cylinder radius="0.05" length="0.03"/></geometry><material name="dark"/></visual>
  </link>
  <joint name="wheel_right_joint" type="continuous">
    <parent link="base_link"/><child link="wheel_right_link"/><origin xyz="0 -0.13 0" rpy="-1.5708 0 0"/><axis xyz="0 0 1"/>
  </joint>
  <link name="wheel_right_link">
    <visual><geometry><cylinder radius="0.05" length="0.03"/></geometry><material name="dark"/></visual>
  </link>

  <joint name="scan_joint" type="fixed">
    <parent link="base_link"/><child link="base_scan"/><origin xyz="0 0 0.13"/>
  </joint>
  <link name="base_scan">
    <visual><geometry><cylinder radius="0.045" length="0.05"/></geometry><material name="dark"/></visual>
  </link>
  <joint name="imu_joint" type="fixed">
    <parent link="base_link"/><child link="imu_link"/><origin xyz="0.04 0 0.02"/>
  </joint>
  <link name="imu_link"/>
  <joint name="camera_joint" type="fixed">
    <parent link="base_link"/><child link="camera_link"/><origin xyz="0.15 0 0.08"/>
  </joint>
  <link name="camera_link">
    <visual><geometry><box size="0.03 0.09 0.03"/></geometry><material name="ivory"/></visual>
  </link>
</robot>
`;
