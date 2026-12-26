// node tests/robots.mjs   Opening robots of one's own: folders, GitHub, shape
// files, Xacro over many files, and MuJoCo models. Without the internet: GitHub
// is played by a small stand-in.
import { readFile } from 'node:fs/promises';
import { readDae, readGlb, readObj, readStl, sizeOf } from '../site/js/data/meshes.js';
import { Source, findFile, fromFiles, fromHub, fromTexts, isHub, models } from '../site/js/data/gather.js';
import { gatherPhysics, openText, readShapes, shapesOf } from '../site/js/sim/openmodel.js';
import { checkModel } from '../site/js/sim/modelcheck.js';
import { parseUrdf } from '../site/js/sim/urdf.js';
import { Physics, loadMujoco, modelFrom } from '../site/js/sim/physics.js';
import { moveProgram, pushes } from '../site/js/content/physics.js';
import { PHYSICAL, ROBOTS } from '../site/js/content/robots.js';
import { parseYaml } from '../site/js/engine/yaml.js';

let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (!ok) {
    bad++;
    console.log(`FAIL ${name}  ${typeof more === 'string' ? more : JSON.stringify(more)}`.slice(0, 600));
  }
};
const same = (name, a, b) =>
  check(name, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} is not ${JSON.stringify(b)}`);
const throws = async (name, f, re) => {
  try {
    await f();
    check(name, false, 'no error');
  } catch (e) {
    check(name, re.test(e.message), e.message);
  }
};
const enc = (t) => new TextEncoder().encode(t);
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 1e-6);

// ---- YAML as robots use it ----
same('yaml: anchors', parseYaml('left: &finger\n  mass: 0.5\n  origin:\n    xyz: 0 0 1\nright: *finger\n'), {
  left: { mass: 0.5, origin: { xyz: '0 0 1' } },
  right: { mass: 0.5, origin: { xyz: '0 0 1' } },
});
same('yaml: merge, own values win', parseYaml('base: &b\n  a: 1\n  c: 2\nx:\n  c: 3\n  <<: *b\n'), {
  base: { a: 1, c: 2 },
  x: { a: 1, c: 3 },
});
same(
  'yaml: several merges, the first wins',
  parseYaml('a: &a {x: 1}\nb: &b {x: 2, y: 2}\nc:\n  <<: [*a, *b]\n').c,
  { x: 1, y: 2 },
);
same('yaml: lists', parseYaml('- &one 1\n- *one\n- &m\n  k: v\n- *m\n'), [1, 1, { k: 'v' }, { k: 'v' }]);
same('yaml: text over lines', parseYaml('run: |\n  if x:\n    y  # stays\n\n  z\nnext: 1\n'), {
  run: 'if x:\n  y  # stays\n\nz\n',
  next: 1,
});
same('yaml: folded text', parseYaml('a: >-\n  one\n  two\n\n  three\n'), { a: 'one two\nthree' });
same('yaml: a file that begins with a directive', parseYaml('%YAML 1.1\n# a list\n---\na: 1\n'), { a: 1 });
same('yaml: plain text over two lines', parseYaml('a: one two\n  three\nb: 2\n'), {
  a: 'one two three',
  b: 2,
});
await throws(
  'yaml: a map below a value',
  () => parseYaml('a: 1\n  b: 2\n'),
  /mapping values are not allowed here/,
);
await throws('yaml: unknown alias', () => parseYaml('a: *b\n'), /undefined alias 'b'/);

// ---- shape files ----
const DAE = `<?xml version="1.0"?><COLLADA version="1.4.1"><asset><unit meter="0.001"/><up_axis>Y_UP</up_axis></asset><library_effects><effect id="fx"><profile_COMMON><technique sid="t"><lambert><diffuse><color>1 0.5 0 1</color></diffuse></lambert></technique></profile_COMMON></effect></library_effects><library_materials><material id="mat"><instance_effect url="#fx"/></material></library_materials><library_geometries><geometry id="g"><mesh><source id="p"><float_array id="pa" count="12">0 0 0 100 0 0 100 200 0 0 200 0</float_array><technique_common><accessor source="#pa" count="4" stride="3"/></technique_common></source><source id="n"><float_array id="na" count="3">0 0 1</float_array><technique_common><accessor source="#na" count="1" stride="3"/></technique_common></source><vertices id="v"><input semantic="POSITION" source="#p"/></vertices><polylist count="1" material="M"><input semantic="VERTEX" source="#v" offset="0"/><input semantic="NORMAL" source="#n" offset="1"/><vcount>4</vcount><p>0 0 1 0 2 0 3 0</p></polylist></mesh></geometry></library_geometries><library_visual_scenes><visual_scene id="s"><node><translate>0 0 50</translate><rotate>0 0 1 90</rotate><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="M" target="#mat"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>`;
const d = readDae(DAE);
check('dae: a square is two triangles', d.length === 18);
check('dae: unit, place and turn', near(sizeOf(d), [0.2, 0.1, 0]) && near([d[2]], [0.05]), sizeOf(d));
check(
  'dae: colour and normals',
  near([...d.colors.slice(0, 3)], [1, 0.5, 0]) && near([...d.normals.slice(0, 3)], [0, 0, 1]),
);
await throws('dae: something else', () => readDae('<robot/>'), /not a Collada/);
const js = JSON.stringify({
  asset: { version: '2.0' },
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, translation: [1, 0, 0], scale: [2, 2, 2] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
  materials: [{ pbrMetallicRoughness: { baseColorFactor: [0, 1, 0, 1] } }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
    { bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' },
  ],
  bufferViews: [
    { buffer: 0, byteOffset: 0, byteLength: 36 },
    { buffer: 0, byteOffset: 36, byteLength: 6 },
  ],
  buffers: [{ byteLength: 44 }],
});
const J = Buffer.from(js.padEnd(Math.ceil(js.length / 4) * 4));
const B = Buffer.alloc(44);
[0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((x, i) => B.writeFloatLE(x, 4 * i));
[0, 1, 2].forEach((x, i) => B.writeUInt16LE(x, 36 + 2 * i));
const H = Buffer.alloc(12);
H.writeUInt32LE(0x46546c67, 0);
H.writeUInt32LE(2, 4);
H.writeUInt32LE(12 + 8 + J.length + 8 + 44, 8);
const C = (k, b) => {
  const h = Buffer.alloc(8);
  h.writeUInt32LE(b.length, 0);
  h.writeUInt32LE(k, 4);
  return Buffer.concat([h, b]);
};
const g = readGlb(new Uint8Array(Buffer.concat([H, C(0x4e4f534a, J), C(0x004e4942, B)])));
check(
  'glb: size, place, colour',
  near(sizeOf(g), [2, 2, 0]) && g[0] === 1 && near([...g.colors.slice(0, 3)], [0, 1, 0]),
);
const o = readObj(
  'mtllib a.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nvn 0 0 1\nusemtl red\nf 1//1 2//1 3//1\nf -3//1 -2//1 -1//1\n',
  'newmtl red\nKd 1 0 0\n',
);
check('obj: colours, normals, counting back', o.length === 18 && o.colors[0] === 1 && o.normals[2] === 1);
check('obj: without a material file', !readObj('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n').colors);
const stl = (s = 1) => {
  const b = Buffer.alloc(84 + 4 * 50);
  b.writeUInt32LE(4, 80);
  const P = [
    [0, 0, 0],
    [s, 0, 0],
    [0, s, 0],
    [0, 0, s],
  ];
  [
    [0, 2, 1],
    [0, 1, 3],
    [0, 3, 2],
    [1, 2, 3],
  ].forEach((t, i) =>
    t.forEach((v, k) => P[v].forEach((x, m) => b.writeFloatLE(x, 84 + i * 50 + 12 + k * 12 + m * 4))),
  );
  return new Uint8Array(b);
};
check('stl', readStl(stl(2)).length === 36);

// ---- finding files ----
const L = ['a/meshes/visual/base.stl', 'a/meshes/collision/base.stl', 'a/meshes/Arm.STL'];
same('the longest common end wins', findFile(L, 'package://a/meshes/collision/base.stl'), L[1]);
same('a short path', findFile(L, 'visual/base.stl'), L[0]);
same('other capital letters', findFile(L, 'package://a/meshes/arm.stl'), L[2]);
same('not here', findFile(L, 'leg.stl'), null);
same('$(find) and ..', findFile(L, '$(find a)/urdf/../meshes/visual/base.stl'), L[0]);
same(
  'models, the likely one first',
  models(
    fromTexts({
      'r/urdf/inc/common.xacro': '',
      'r/urdf/robot_macro.xacro': '',
      'r/urdf/robot.urdf.xacro': '',
      'r/old.urdf': '',
    }),
  ),
  ['r/urdf/robot.urdf.xacro', 'r/old.urdf', 'r/urdf/robot_macro.xacro', 'r/urdf/inc/common.xacro'],
);
// Projects as they really are. The first guess of 26 December was wrong for all four.
for (const [project, files, want] of [
  [
    'husky',
    ['husky_description/urdf/decorations.urdf.xacro', 'husky_description/urdf/husky.urdf.xacro'],
    'husky_description/urdf/husky.urdf.xacro',
  ],
  [
    'spot_description',
    ['urdf/accessories.urdf.xacro', 'urdf/spot.urdf.xacro', 'urdf/spot_macro.xacro'],
    'urdf/spot.urdf.xacro',
  ],
  [
    'xarm_ros2',
    [
      'xarm_description/urdf/dual_xarm_device.urdf.xacro',
      'xarm_description/urdf/gripper/gripper.urdf.xacro',
      'xarm_description/urdf/xarm_device.urdf.xacro',
    ],
    'xarm_description/urdf/xarm_device.urdf.xacro',
  ],
  [
    'moveit_resources',
    [
      'dual_arm_panda_moveit_config/config/panda.urdf.xacro',
      'panda_description/urdf/panda.urdf.xacro',
      'fanuc_moveit_config/config/fanuc.urdf.xacro',
    ],
    'panda_description/urdf/panda.urdf.xacro',
  ],
])
  same(
    `the robot in the project ${project}`,
    models(fromTexts(Object.fromEntries(files.map((f) => [`${project}/${f}`, '']))))[0],
    `${project}/${want}`,
  );
{
  const xacro = (inside) =>
    `<robot name="r" xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:include filename="$(find extra_parts)/urdf/mount.xacro"/><link name="base"/>${inside}</robot>`;
  const lean = await openText(fromTexts({ 'p/r.urdf.xacro': xacro('') }), 'p/r.urdf.xacro');
  check(
    'a package that is missing is left out, and that is said',
    /<link name="base"/.test(lean.text) &&
      lean.warns.some((w) => /'extra_parts' is not in this project/.test(w)),
  );
  const needs = await openText(
    fromTexts({ 'p/r.urdf.xacro': xacro('<xacro:mount/>') }),
    'p/r.urdf.xacro',
  ).catch((e) => e);
  same('but not if the robot needs something from it', needs.lost, 'extra_parts/');
}
check(
  'build folders are left out',
  fromFiles([{ rel: 'ws/build/x/a.urdf' }, { rel: 'ws/src/x/a.urdf' }]).paths.join() === 'ws/src/x/a.urdf',
);

// ---- Xacro over many files, each read when it is needed ----
const asked = [];
const X = {
  'up/pkg_folder/package.xml': '<package format="3"><name>my_arm</name></package>',
  'up/pkg_folder/urdf/arm.urdf.xacro':
    '<robot name="$(arg name)" xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:arg name="name" default="arm"/><xacro:include filename="$(find my_arm)/urdf/parts.xacro"/><xacro:property name="c" value="${xacro.load_yaml(\'../config/sizes.yaml\')}"/><link name="base_link"/><xacro:part name="one" l="${c[\'length\']}"/></robot>',
  'up/pkg_folder/urdf/parts.xacro':
    '<robot xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:macro name="part" params="name l"><link name="${name}"><visual><geometry><mesh filename="package://my_arm/meshes/${name}.stl" scale="${l} 1 1"/></geometry></visual></link><joint name="${name}_joint" type="fixed"><parent link="base_link"/><child link="${name}"/></joint></xacro:macro></robot>',
  'up/pkg_folder/config/sizes.yaml': 'length: 0.25\n',
  'up/pkg_folder/urdf/never.xacro': 'x',
};
const src = new Source(
  new Map([
    ...Object.entries(X).map(([p, t]) => [
      p,
      async () => {
        asked.push(p);
        return enc(t);
      },
    ]),
    ['up/pkg_folder/meshes/one.stl', async () => stl()],
  ]),
);
const keep = new Map();
const r = await openText(src, 'up/pkg_folder/urdf/arm.urdf.xacro', { args: { name: 'mine' }, keep });
const m = parseUrdf(r.text);
check(
  'xacro: name, include, yaml',
  m.name === 'mine' && m.links.has('one') && m.links.get('one').visuals[0].shape.scale[0] === 0.25,
  r.text.slice(-500),
);
check(
  'xacro: only what is needed was read',
  !asked.includes('up/pkg_folder/urdf/never.xacro') && keep.size === 3,
  [...keep.keys()],
);
const sh = shapesOf(m, src, 'x');
same('the shapes of the model', sh, [
  { file: 'package://my_arm/meshes/one.stl', path: 'up/pkg_folder/meshes/one.stl' },
]);
const have = new Map();
same(
  'and they can be read',
  [
    await readShapes(
      src,
      sh.map((x) => x.path),
      { have },
    ),
    have.size,
  ],
  [[], 1],
);
keep.set('up/pkg_folder/config/sizes.yaml', 'length: 0.5\n');
check(
  'xacro: an edited file counts',
  parseUrdf(
    (await openText(src, 'up/pkg_folder/urdf/arm.urdf.xacro', { args: { name: 'mine' }, keep })).text,
  ).links.get('one').visuals[0].shape.scale[0] === 0.5,
);
let lost = null;
try {
  await openText(
    fromTexts({
      'a.urdf.xacro':
        '<robot name="x" xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:include filename="$(find other_robot)/x.xacro"/></robot>',
    }),
    'a.urdf.xacro',
  );
} catch (e) {
  lost = e.lost;
}
same('xacro: says which package is missing', lost, 'other_robot/');
lost = null;
try {
  await openText(
    fromTexts({
      'a.urdf.xacro':
        '<robot name="x" xmlns:xacro="http://www.ros.org/wiki/xacro"><xacro:include filename="arm_parts.xacro"/></robot>',
    }),
    'a.urdf.xacro',
  );
} catch (e) {
  lost = e.lost;
}
same('xacro: says which file is missing', lost, 'arm_parts.xacro');

// ---- one line for one problem ----
const part = (i, f) =>
  `<link name="l${i}"><visual><geometry><mesh filename="${f}"/></geometry></visual><collision><geometry><mesh filename="${f}"/></geometry></collision><inertial><mass value="${i === 2 ? 0 : 0.1}"/><inertia ixx="0.001" iyy="0.001" izz="0.001" ixy="0" ixz="0" iyz="0"/></inertial></link>${i ? `<joint name="j${i}" type="${i === 2 ? 'fixed' : 'continuous'}"><parent link="l${i - 1}"/><child link="l${i}"/><axis xyz="0 0 1"/></joint>` : ''}`;
const many = `<robot name="r">${Array.from({ length: 12 }, (_, i) => part(i, `assets/p${i}.stl`)).join('')}</robot>`;
const c = checkModel(many, {
  meshes: new Map([
    ['d/assets/P3.stl', [0.1, 0.1, 0.1]],
    ['d/assets/p4.stl', [120, 5, 5]],
  ]),
});
check(
  'check: many equal paths are one line',
  c.notes.filter((x) => /only work next to this file/.test(x.what)).length === 1,
  c.notes,
);
check('check: what is missing', c.absent.length === 10);
check(
  'check: capital letters',
  c.notes.some((x) => /says 'p3.stl', but the file is called 'P3.stl'/.test(x.what)),
  c.notes,
);
check(
  'check: millimetres',
  c.notes.some((x) => x.level === 'error' && /120 m/.test(x.what)),
  c.notes,
);
check(
  'check: no mass on a fixed joint is only a remark',
  c.notes.some((x) => x.level === 'info' && /'l2' has a mass or an inertia of zero/.test(x.what)),
  c.notes,
);
check(
  'check: a placeholder of a launch file',
  checkModel('<robot name="r"><link name="${ns}base"/></robot>').notes.some((x) =>
    /open placeholder/.test(x.what),
  ),
);

// ---- GitHub, played by a stand-in ----
const tree = {
  tree: [
    ['urdf/a.urdf', 9],
    ['assets/x.stl', 9],
    ['big.stl', 131],
    ['notes.txt', 3],
    ['build/b.urdf', 3],
  ].map(([path, size]) => ({ type: 'blob', path, size })),
};
const calls = [];
const hub = (mode) => async (u) => {
  calls.push(u);
  const api = /repos\/o\/r\/git\/trees\/([^?]+)/.exec(u);
  if (api) {
    if (mode === 'full') return new Response('{}', { status: 403 });
    const ref = decodeURIComponent(api[1]);
    return ref === 'HEAD' || ref === 'feature/new'
      ? Response.json(tree)
      : new Response('{}', { status: 404 });
  }
  if (u.includes('media.githubusercontent.com')) return new Response('real data');
  if (u.endsWith('big.stl'))
    return new Response('version https://git-lfs.github.com/spec/v1\noid sha256:1\nsize 9\n');
  if (u.endsWith('none.stl')) return new Response('', { status: 404 });
  return new Response(`text of ${u.split('/r/')[1]}`);
};
let s = await fromHub('https://github.com/o/r', { get: hub() });
check(
  'hub: a project',
  s.paths.join() === 'r/urdf/a.urdf,r/assets/x.stl,r/big.stl' && s.path === 'r/',
  s.paths,
);
same('hub: a file', await s.text('r/urdf/a.urdf'), 'text of HEAD/urdf/a.urdf');
same('hub: the store for large files', await s.text('r/big.stl'), 'real data');
s = await fromHub('github.com/o/r/blob/feature/new/urdf/a.urdf?raw=true#L3', { get: hub() });
same(
  'hub: a branch with a slash',
  [s.path, await s.text(s.path)],
  ['r/urdf/a.urdf', 'text of feature/new/urdf/a.urdf'],
);
s = await fromHub('https://raw.githubusercontent.com/o/r/refs/heads/feature/new/urdf/a.urdf', { get: hub() });
same('hub: a raw address', s.path, 'r/urdf/a.urdf');
s = await fromHub('https://github.com/o/r/blob/main/sim/a.urdf', { get: hub('full') });
const lone = parseUrdf(
  '<robot name="r"><link name="l"><visual><geometry><mesh filename="assets/x.stl"/></geometry></visual></link></robot>',
);
same(
  'hub: too many questions, a file still opens',
  [await s.text(s.path), shapesOf(lone, s, s.path)[0].path, await s.text('r/sim/assets/x.stl')],
  ['text of main/sim/a.urdf', 'r/sim/assets/x.stl', 'text of main/sim/assets/x.stl'],
);
await throws(
  'hub: too many questions for a project',
  () => fromHub('https://github.com/o/r', { get: hub('full') }),
  /60 requests per hour/,
);
await throws(
  'hub: unknown project',
  () => fromHub('https://github.com/o/r/tree/gone', { get: hub() }),
  /does not know o\/r, or not the part gone/,
);
await throws(
  'hub: another address',
  () => fromHub('https://gitlab.com/o/r'),
  /not the address of a project on github/,
);
check('hub: what is a link', isHub('github.com/a/b') && !isHub('my_robot.urdf'));
check(
  'the lists of real robots',
  [...ROBOTS, ...PHYSICAL].every((x) => isHub(x.link) && x.short && x.note && x.mb > 0) &&
    new Set(ROBOTS.map((x) => x.id)).size === ROBOTS.length,
);

const { listOf } = await import('../site/js/content/robotfiles.js');
for (const [t, l] of [
  ['model', ROBOTS],
  ['physics', PHYSICAL],
])
  for (const x of l) {
    const f = listOf(t, x.id);
    const repo = x.link.split('/')[4];
    const main = `${repo}/${x.link.split('/HEAD/')[1]}`;
    check(
      `${t} ${x.id}: the list of its files`,
      f?.length === 1 + (x.more?.length || 0) &&
        f[0].includes(main) &&
        f.flat().every((p) => /\.\w+$/.test(p)),
      f?.[0]?.slice(0, 3),
    );
  }
let asks = 0;
s = await fromHub(ROBOTS[0].link, {
  list: listOf('model', ROBOTS[0].id)[0],
  get: async (u) => {
    if (u.includes('api.github.com')) asks++;
    return new Response('x');
  },
});
await s.text(s.path);
check('hub: with a list, the counter of GitHub is not touched', asks === 0 && s.paths.length > 10);

// ---- MuJoCo with shapes ----
const mj = await loadMujoco();
const world = {
  'z/robot/scene.xml':
    '<mujoco><include file="arm.xml"/><worldbody><geom type="plane" size="1 1 1"/></worldbody></mujoco>',
  'z/robot/arm.xml':
    '<mujoco><compiler meshdir="assets"/><asset><mesh name="p" file="p.stl"/></asset><worldbody><body pos="0 0 1"><joint name="turn" type="hinge" axis="0 0 1" range="-90 90"/><geom type="mesh" mesh="p" mass="1"/></body></worldbody><actuator><position name="servo" joint="turn" kp="5" kv="1" ctrlrange="-1 1"/></actuator></mujoco>',
};
const ps = fromTexts(world);
ps.files.set('z/robot/assets/p.stl', async () => stl(0.1));
let q = await gatherPhysics(ps, 'z/robot/scene.xml');
same(
  'physics: include and folder of the shapes',
  [[...q.files.keys()].sort(), q.missing],
  [['z/robot/arm.xml', 'z/robot/assets/p.stl', 'z/robot/scene.xml'], []],
);
const ph = new Physics(mj, () => modelFrom(mj, q.files, 'z/robot/scene.xml'), {});
ph.d.ctrl[0] = 0.8;
ph.advance(4);
check(
  'physics: the motor turns the part',
  Math.abs(ph.d.qpos[0] - 0.8) < 0.05 && ph.motors[0].name === 'servo' && ph.motors[0].angle,
  [ph.d.qpos[0], ph.motors],
);
check(
  'physics: a first program',
  /\("servo", -1\.0, 1\.0, 0\.0\)/.test(moveProgram(ph.motors, '/x')) && !pushes(ph.motors),
);
ph.free();
q = await gatherPhysics(fromTexts(world), 'z/robot/scene.xml');
same('physics: what is missing', q.missing, ['p.stl']);
await throws(
  'physics: a mistake in the model',
  () =>
    modelFrom(
      mj,
      new Map([['a.xml', enc('<mujoco><worldbody><geom type="ball"/></worldbody></mujoco>')]]),
      'a.xml',
    ),
  /cannot read this model/,
);
const pu = fromTexts({
  'k/urdf/r.urdf':
    '<robot name="t"><link name="base_link"/><link name="a"><inertial><mass value="1"/><inertia ixx="1" iyy="1" izz="1" ixy="0" ixz="0" iyz="0"/></inertial><collision><geometry><mesh filename="package://k/meshes/p.stl"/></geometry></collision></link><joint name="j" type="continuous"><parent link="base_link"/><child link="a"/><axis xyz="0 0 1"/></joint></robot>',
});
pu.files.set('k/meshes/p.stl', async () => stl(0.1));
q = await gatherPhysics(pu, 'k/urdf/r.urdf');
const mu = modelFrom(mj, q.files, 'k/urdf/r.urdf');
check('physics: a URDF with package://', mu.nmesh === 1 && mu.njnt === 1);
mu.delete();
pu.files.set('k/meshes/p.dae', async () =>
  enc(DAE.replace('0 200 0</float_array>', '0 200 90</float_array>')),
);
pu.files.set('k/urdf/r.urdf', async () =>
  enc(
    (await new Response(await fromTexts({ a: '' }).text('a')).text()) +
      new TextDecoder()
        .decode(q.files.get('k/urdf/r.urdf'))
        .replace(/shapes\/0_p\.stl/, 'package://k/meshes/p.dae'),
  ),
);
q = await gatherPhysics(pu, 'k/urdf/r.urdf');
const md = modelFrom(mj, q.files, 'k/urdf/r.urdf');
check('physics: a Collada shape', md.nmesh === 1 && md.nmeshvert === 4, [md.nmesh, md.nmeshvert]);
md.delete();
const none = new Physics(
  mj,
  '<mujoco><worldbody><body><joint type="hinge"/><geom size=".1"/></body></worldbody><actuator><motor joint="j" gear="1"/></actuator></mujoco>'.replace(
    '<joint type',
    '<joint name="j" type',
  ),
  {},
);
same('physics: a motor without a name is called after its joint', none.motors[0].name, 'j');
none.free();
// ---- the arm in one small file ----
{
  const { gunzipSync } = await import('node:zlib');
  const { fromPack, openPack } = await import('../site/js/data/pack.js');
  const file = await readFile(new URL('../site/vendor/robots/so101.bin.gz', import.meta.url));
  const pack = openPack(new Uint8Array(gunzipSync(file)));
  const need = new Set(
    [...listOf('model', 'so101')[0], ...listOf('physics', 'so101')[0]].map((p) => p.split('/').pop()),
  );
  check(
    'the small file has everything that the SO-101 needs',
    [...need].every((n) => pack.has(n)) && file.length < 1.5e6,
    [...need].filter((n) => !pack.has(n)).join(', '),
  );
  const real = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async (u) => {
    if (/github/.test(String(u))) {
      asked++;
      throw new Error('no network');
    }
    return new Response(file);
  };
  const r = ROBOTS.find((x) => x.id === 'so101');
  const src = fromPack(await fromHub(r.link, { list: listOf('model', 'so101')[0] }), 'model', 'so101');
  const { text } = await openText(src, src.path, {});
  const m = parseUrdf(text);
  const have = new Map();
  const bad2 = await readShapes(
    src,
    shapesOf(m, src, src.path).map((x) => x.path),
    { have },
  );
  check(
    'it opens without a single question to GitHub',
    asked === 0 && !bad2.length && have.size === 13 && m.links.size === 8,
    `${asked} questions, ${have.size} shapes, ${bad2.join(' ')}`,
  );
  globalThis.fetch = real;
}
console.log(bad ? `${bad} of ${n} failed` : `${n} checks: robots of one's own open`);
process.exit(bad ? 1 : 0);
