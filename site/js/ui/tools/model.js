// Robot model viewer: open a URDF or Xacro file, move its joints with the mouse
// or with sliders, look at every part, find mistakes, and edit the text.
import { mb as megabytes } from '../../core/download.js';
import { fromPack } from '../../data/pack.js';
import { copy, fill, h, icon, inline } from '../dom.js';
import { createMachine } from '../../engine/index.js';
import '../../sim/index.js';
import { Node } from '../../engine/graph.js';
import { tfStamped } from '../../engine/tf.js';
import { drive, watch } from '../../core/drive.js';
import { handoff } from '../../core/notes.js';
import { ROBOTS } from '../../content/robots.js';
import { checkModel } from '../../sim/modelcheck.js';
import { jointTf, movable } from '../../sim/urdf.js';
import { extent, lowest, poses } from '../../sim/ground.js';
import { Source, dirOf, findFile, fromFiles, fromHub, fromTexts, models, nameOf } from '../../data/gather.js';
import { sizeOf } from '../../data/meshes.js';
import { openText, readShape, shapesOf } from '../../sim/openmodel.js';
import { save } from '../../data/zip.js';
import { Files } from '../editor.js';
import { RobotView } from '../views.js';
import { drop, gallery, openDialog, pickFolder, tabs } from '../tools.js';
import { JointHand } from '../../kit/jointhand.js';
import { asset } from '../../core/where.js';
import { CONFIG } from '../../../config.js';
import { pathOf } from '../../core/routes.js';

const HOME = '/home/kit';
const at = (p) => `${HOME}/${p}`;
const EXAMPLES = {
  lamp: ['Desk lamp', 'a first URDF'],
  table: ['Table', 'a first Xacro'],
  reach: ['Reach', 'an arm in Xacro'],
  faulty: ['Broken cart', 'with seven mistakes'],
};
/** From where the camera looks at first, as angles. The wheel of the cart is on its other side. */
const EYE = { yaw: -0.7, pitch: 0.4 };
const EYES = { faulty: { yaw: 2.4, pitch: 0.4 }, go2: { yaw: 0.8, pitch: 0.34 } };
const KINDS = '.urdf,.xacro,.xml,.stl,.dae,.obj,.mtl,.glb,.yaml,.yml,.srdf';
const LEVEL = { error: 'Mistake', warn: 'Risk', info: 'Remark' };
const FAULTY = `<?xml version="1.0"?>
<robot name="cart">
  <!-- This model loads, but it has seven mistakes. The list below finds them. -->
  <link name="chassis">
    <visual><origin xyz="0 0 0.08"/><geometry><box size="0.4 0.25 0.1"/></geometry></visual>
    <collision><origin xyz="0 0 0.08"/><geometry><box size="0.4 0.25 0.1"/></geometry></collision>
    <inertial><mass value="4.0"/><inertia ixx="1.0" ixy="0" ixz="0" iyy="1.0" iyz="0" izz="1.0"/></inertial>
  </link>
  <link name="left wheel">
    <visual><origin rpy="1.5708 0 0"/><geometry><cylinder radius="0.05" length="0.03"/></geometry></visual>
    <inertial><mass value="0.2"/><inertia ixx="0.0001" ixy="0" ixz="0" iyy="0.0001" iyz="0" izz="0.001"/></inertial>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="chassis"/><child link="left wheel"/><origin xyz="0 0.14 0.05"/><axis xyz="0 2 0"/>
  </joint>
  <link name="mast">
    <visual><origin xyz="0 0 0.15"/><geometry><cylinder radius="0.015" length="0.3"/></geometry></visual>
  </link>
  <joint name="mast_joint" type="revolute">
    <parent link="chassis"/><child link="mast"/><origin xyz="-0.1 0 0.13"/><axis xyz="0 1 0"/><limit lower="-45" upper="45" effort="5" velocity="0"/>
  </joint>
</robot>
`;
export default async function model(root, given, actions) {
  const sys = createMachine();
  sys.recording = true;
  sys.meshes = new Map();
  const sizes = new Map();
  const { fs } = sys;
  const node = new Node(sys, { name: 'viewer' });
  const desc = node.pub('/robot_description', 'std_msgs/msg/String', 'latched');
  const tf = node.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
  // src: all files that could be asked for. main: the model in it. keep: the texts that were read.
  let src = new Source();
  let main = '';
  let keep = new Map();
  const asked = new Map();
  const trouble = new Map();
  let lost = null;
  let absent = [];
  let turn = 0;
  let wish = 0; // counts what was asked for: GitHub may answer late, and then something else is wanted
  let eye = EYE;
  let stance = {}; // parts of the names of joints, and where these are at first
  let cur = null;
  let urdf = '';
  let swing = 0;
  const code = h('div', { class: 'view' });
  const see = h('div', { class: 'view' });
  const state = h('p', { class: 'tool-state', role: 'status' });
  const load = h('p', { class: 'tool-load', role: 'status', hidden: true });
  const lack = h('div', { class: 'lack', hidden: true });
  const notes = h('div', { class: 'notes', 'aria-live': 'polite' });
  const joints = h('div', { class: 'joint-list' });
  const tree = h('div', { class: 'tree-box light' });
  const args = h('input', {
    type: 'text',
    id: 'x-args',
    placeholder: '',
    oninput: () => soon(),
  });
  const which = h('select', {
    id: 'x-which',
    onchange: () => {
      main = which.value;
      pos.clear();
      cur = null;
      build(true);
    },
  });
  const whichBox = h('label', { class: 'field', hidden: true }, h('span', {}, 'Model'), which);
  const argsBox = h('label', { class: 'field', hidden: true }, h('span', {}, 'Xacro arguments'), args);
  const wrong = h('p', { class: 'code-wrong', role: 'alert', hidden: true });
  const blank = h('div', { class: 'lab-wait', role: 'status', hidden: true });
  const own = h(
    'button',
    { type: 'button', class: 'gal-item own', onclick: () => openOwn() },
    h('span', { class: 'gal-pic' }, icon('plus', 30)),
    h('b', {}, 'Your robot'),
    h('small', {}, CONFIG.offline ? 'folder or files' : 'folder, files or GitHub'),
  );
  const strip = gallery(
    'Robots to open',
    [
      ...ROBOTS.map((r) => ({ id: r.id, name: r.short, note: r.note })),
      ...Object.entries(EXAMPLES).map(([id, [name, note]]) => ({ id, name, note })),
    ].map((x) => ({ ...x, pic: asset(`pics/robots/${x.id}.webp`).href })),
    (id) => example(id),
    own,
  );
  const openOwn = () =>
    openDialog({
      title: 'Open your robot',
      text: 'A URDF or Xacro file together with its shapes: STL, DAE, OBJ or GLB. It is best to choose the whole folder of the robot, because the URDF only names the shapes.',
      accept: KINDS,
      take,
      hub: (t) => hub(t),
    });
  const partInfo = h('div', { class: 'part-info' });
  const side = tabs('The robot', [
    ['joints', 'Joints', joints],
    ['parts', 'Parts', [partInfo, tree]],
    ['check', 'Check', [state, notes]],
    [
      'code',
      'Code',
      [h('div', { class: 'code-top' }, h('div', { class: 'side-bar' }, whichBox, argsBox), wrong), code],
    ],
  ]);
  root.append(
    strip,
    load,
    lack,
    h('div', { class: 'app-body' }, h('div', { class: 'app-view' }, see, blank), side),
  );
  const mini = (name, label, onclick) =>
    h('button', { type: 'button', class: 'mini', onclick }, icon(name, 16), h('span', {}, label));
  /** There is nothing to see. This says why, where the robot would be. */
  function empty(text, why = '') {
    fill(
      blank,
      h('p', { html: inline(text) }),
      why && h('p', { class: 'fine', html: inline(why) }),
      h(
        'div',
        { class: 'side-bar' },
        mini('plus', 'Open other files', () => openOwn()),
        main && mini('code', 'Look at the text', () => side.show('code')),
        mini('robot', 'Show me the SO-101', () => example('so101')),
      ),
    );
    blank.hidden = false;
  }
  actions.append(
    mini('link', 'Share', () => share()),
    mini('eye', 'Picture', () => takePicture()),
    mini('copy', 'Copy the URDF', () => copy(urdf)),
    mini('save', 'Save it', () => save(`${cur?.name || 'robot'}.urdf`, urdf, 'application/xml')),
  );
  // A click on another URDF in the file list shows that robot. A Xacro file may be only a part.
  const files = new Files(code, sys, {
    onSave: () => soon(),
    onPick: (f) => {
      const p = f.slice(HOME.length + 1);
      if (/\.urdf$/i.test(p) && p !== main) {
        main = p;
        which.value = p;
        cur = null;
        build();
      }
    },
  });
  const view = new RobotView(see, sys, {
    layers: { tf: false },
    camera: { ...EYE, dist: 1.6 },
  });
  view.onStage = (s) => {
    s.rebuild();
    s.urdf = urdf;
    s.urdfDirty = true;
    s.lowPitch = -0.35; // a robot can be looked at from below
    s.hand = new JointHand(s, {
      model: () => cur,
      get: (j) => pos.get(j.name) || 0,
      set: (j, x) => {
        swing = 0;
        sliders.get(j.name)?.move(x);
      },
      onPick: (link) => pick(link),
    });
    const collisions = h(
      'button',
      {
        type: 'button',
        'aria-pressed': 'false',
        title: 'The simple shapes that a simulator uses',
        onclick: () => {
          s.collisions = !s.collisions;
          s.urdfDirty = true;
          collisions.setAttribute('aria-pressed', String(s.collisions));
        },
      },
      'Collision shapes',
    );
    view.layerBar.append(h('div', { class: 'seg' }, collisions));
    view.fitButton(() => {
      Object.assign(s.want, eye);
      fit();
    });
    Object.assign(s.want, eye);
    fit();
  };
  drop(root, take);
  let t = 0;
  const soon = () => {
    clearTimeout(t);
    t = setTimeout(() => build(), 250);
  };
  const tell = (x) => {
    load.textContent = x;
    load.hidden = !x;
  };

  // New files are either what the open model was missing, or a new model.
  const wants = (s) => {
    const names = new Set(
      [...absent, lost].filter(Boolean).map((x) => nameOf(x.replace(/\/$/, '')).toLowerCase()),
    );
    return s.paths.some(
      (p) => names.has(nameOf(p).toLowerCase()) || (lost?.endsWith('/') && `/${p}`.includes(`/${lost}`)),
    );
  };
  async function join(s, path = '', a = '') {
    if (wants(s) || (lost?.endsWith('/') && (await s.packages()).has(lost.slice(0, -1)))) {
      src.add(s);
      src.pack = null;
      trouble.clear();
      asked.clear();
      tell('');
      await build();
      return;
    }
    await use(s, path, a);
  }
  /** A robot of somebody else: nothing that belongs to an example may stay. */
  const stranger = () => {
    strip.set(null);
    eye = EYE;
    stance = {};
  };
  async function take(list) {
    const s = fromFiles(list);
    if (!s.files.size) return;
    wish++;
    if (!wants(s)) {
      stranger();
      shared = '';
    }
    if (!models(s).length && !wants(s)) {
      const x = s.paths.find((p) => /\.(xml|mjcf)$/i.test(p));
      if (x && /<mujoco/.test(await s.text(x))) {
        mujoco(() => {
          handoff.physics = { src: s, main: x };
        });
        return;
      }
      tell(
        main && s.paths.some((p) => /\.(stl|dae|obj|glb)$/i.test(p))
          ? 'The open model does not name any of these files.'
          : 'There is no robot in these files. A model ends in .urdf or .xacro.',
      );
      return;
    }
    await join(s);
  }
  function mujoco(give) {
    load.hidden = false;
    fill(
      load,
      'This is a model for MuJoCo, not a URDF. ',
      h('a', { href: '#tools/physics/own', onclick: give }, 'Open it in the physics lab'),
    );
  }
  async function hub(text, { a = '', more = [], lists = null, id = '' } = {}) {
    const mine = ++wish;
    if (!id) {
      stranger();
      remember(text.trim());
    }
    if (/\.(xml|mjcf)([?#].*)?$/i.test(text.trim())) {
      mujoco(() => {
        handoff.physics = { link: text };
      });
      return;
    }
    tell(id ? 'Loading the robot…' : 'Asking GitHub…');
    try {
      const s = await fromHub(text, { list: lists?.[0] });
      for (const [i, x] of more.entries()) s.add(await fromHub(x, { list: lists?.[i + 1] }));
      if (mine !== wish) return;
      if (id)
        fromPack(s, 'model', id, (bytes) => {
          if (mine === wish) tell('Loading the robot · ' + megabytes(bytes));
        });
      await join(s, s.path, a);
      if (mine !== wish) return;
      if (lists && (lost || absent.length || trouble.size)) {
        lost = null;
        absent = [];
        await hub(text, { a, more });
      }
    } catch (e) {
      if (mine !== wish) return;
      tell('');
      const help =
        e.message + ' Check the project link and your connection or open files from this computer.';
      if (cur) tell(help);
      else empty(help);
    }
  }
  async function use(s, path = '', a = '') {
    src = s;
    keep = new Map();
    asked.clear();
    trouble.clear();
    absent = [];
    lost = null;
    sys.meshes.clear();
    sizes.clear();
    pos.clear();
    swing = 0;
    cur = null;
    args.value = a;
    // Nothing of the robot before may stay, or its sliders would stand beside the new one.
    sliders.clear();
    fill(joints);
    tree.replaceChildren();
    partInfo.replaceChildren();
    state.textContent = '';
    notes.replaceChildren();
    side.mark('check', '');
    wrong.hidden = true;
    lack.hidden = true;
    if (view.stage) Object.assign(view.stage.want, eye);
    for (const f of fs.files(HOME)) fs.rm(f);
    const all = models(s, { under: path });
    const guess = !s.has(path);
    main = guess ? all[0] || '' : path;
    tell('');
    if (!main) {
      which.replaceChildren();
      whichBox.hidden = argsBox.hidden = true;
      empty(
        'There is no .urdf and no .xacro file in this place.',
        'A robot model for ROS ends in one of these two. If the project is new, its folder for the model may still be empty.',
      );
      return;
    }
    const cut =
      all.length && all.every((p) => p.startsWith(`${all[0].split('/')[0]}/`))
        ? all[0].split('/')[0].length + 1
        : 0;
    which.replaceChildren(
      ...[...new Set([main, ...all])].slice(0, 400).map((p) => h('option', { value: p }, p.slice(cut))),
    );
    which.value = main;
    whichBox.hidden = all.length < 2;
    await build(true);
    if (!guess || cur || all.length < 2) return;
    // The first file was only a part of a robot, or it needs another project. Perhaps the next one works.
    const now = src;
    for (const p of all.slice(1, 7)) {
      main = p;
      await build(true);
      if (src !== now || main !== p) return;
      if (cur) break;
    }
    if (!cur) {
      [main] = all;
      await build(true);
    }
    which.value = main;
  }
  async function example(k) {
    const mine = ++wish;
    eye = EYES[k] || EYE;
    const r = ROBOTS.find((x) => x.id === k);
    stance = r?.stance || {};
    strip.set(k);
    remember(k);
    if (r) {
      lost = null;
      absent = [];
      const { listOf } = await import('../../content/robotfiles.js');
      if (mine !== wish) return;
      await hub(r.link, { a: r.args || '', more: r.more, lists: listOf('model', r.id), id: r.id });
      return;
    }
    const kit = '/opt/ros/lyrical/share/kit_reach/urdf/';
    if (k === 'faulty') {
      await use(fromTexts({ 'cart.urdf': FAULTY }));
      return;
    }
    if (k === 'reach') {
      await use(
        fromTexts({
          'reach.urdf.xacro': fs.read(`${kit}reach.urdf.xacro`),
          'parts.xacro': fs.read(`${kit}parts.xacro`),
        }),
        'reach.urdf.xacro',
      );
      return;
    }
    const { concept } = await import('../../content/concepts.js');
    const page = await concept(k === 'table' ? 'xacro' : 'urdf');
    if (mine !== wish) return;
    await use(
      fromTexts({
        [k === 'table' ? 'table.urdf.xacro' : 'lamp.urdf']: page.blocks.find((b) => b.code).code[0].text,
      }),
    );
  }

  const chosen = () =>
    Object.fromEntries(
      args.value
        .split(/\s+/)
        .filter((x) => x.includes(':='))
        .map((x) => [
          x.slice(0, x.indexOf(':=')),
          x.slice(x.indexOf(':=') + 2).replace(/^(["'])(.*)\1$/, '$2'),
        ]),
    );
  const put = () => {
    for (const [p, x] of keep)
      if (!fs.isFile(at(p)) || fs.read(at(p)) !== x) fs.put(at(p), x, { sys: false });
  };
  const shape = (p) => {
    if (!asked.has(p))
      asked.set(
        p,
        readShape(src, p).then(
          (g) => {
            sys.meshes.set(p, g);
            sizes.set(p, sizeOf(g));
          },
          (e) => {
            trouble.set(p, e.message);
          },
        ),
      );
    return asked.get(p);
  };
  async function build(first = false) {
    const my = ++turn;
    if (!main) return;
    for (const p of keep.keys()) if (fs.isFile(at(p))) keep.set(p, fs.read(at(p)));
    if (first && src.link) tell('Reading the model…');
    let r;
    try {
      r = await openText(src, main, { args: chosen(), keep, lab: fs });
    } catch (e) {
      if (my !== turn) return;
      put();
      if (first) await files.show(at(main));
      tell('');
      lost = e.lost || null;
      absent = [];
      const pack = lost?.endsWith('/') ? lost.slice(0, -1) : null;
      const part = !pack && lost ? nameOf(lost) : null;
      show(null, [
        {
          level: 'error',
          what: pack
            ? `The model needs the package '${pack}', which is not here.`
            : part
              ? `The model includes '${part}', which is not here.`
              : e.message.split('\n')[0],
          why: pack
            ? 'It belongs to another project. Open its folder, or give its link to GitHub, and it is added to this model.'
            : part
              ? 'Open that file, too, or the whole folder. It is added to this model.'
              : 'Xacro stops here, so there is no model yet.',
        },
      ]);
      return;
    }
    if (my !== turn) return;
    lost = null;
    urdf = r.text;
    put();
    // Arguments make sense only for Xacro, and only if the file asks for some.
    const asks = [...keep.values()].flatMap((x) => [
      ...x.matchAll(/<xacro:arg\s+name="([\w-]+)"\s+default="([^"]*)"/g),
    ]);
    argsBox.hidden = !asks.length;
    args.placeholder = asks
      .slice(0, 3)
      .map(([, n, v]) => `${n}:=${/\s/.test(v) || !v ? `"${v}"` : v}`)
      .join(' ');
    if (first) await files.show(at(main));
    if (my !== turn) return;
    const paint = () => {
      const c = checkModel(urdf, { meshes: sizes });
      const list = [
        ...r.warns.map((w) => ({ level: 'warn', what: String(w), why: 'A remark from xacro.' })),
        ...[...trouble].map(([p, m]) => ({
          level: 'warn',
          what: `The shape ${nameOf(p)} cannot be shown.`,
          why: m,
        })),
        ...c.notes,
      ];
      absent = c.model
        ? shapesOf(c.model, src, main)
            .filter((x) => !x.path)
            .map((x) => x.file)
        : [];
      show(c.model, list, c.mass);
      return c.model;
    };
    const m = paint();
    if (!m) {
      tell('');
      return;
    }
    const want = shapesOf(m, src, main)
      .map((x) => x.path)
      .filter((p) => p && !sizes.has(p) && !trouble.has(p));
    if (!want.length) {
      tell('');
      if (view.stage) view.stage.urdfDirty = true;
      return;
    }
    const mb = want.reduce((n, p) => n + (src.sizes?.get(p) || 0), 0) / 1e6;
    let n = 0;
    const say = () => {
      if (my === turn)
        tell(
          `Loading ${want.length} ${want.length === 1 ? 'shape' : 'shapes'}${mb >= 1 ? ` (${mb.toFixed(0)} MB)` : ''}: ${n} done`,
        );
    };
    say(); // Every part appears as soon as it is there.
    await Promise.all(
      want.map((p) =>
        shape(p).then(() => {
          n++;
          say();
          if (my !== turn || !view.stage) return;
          view.stage.urdfDirty = true;
          fit();
        }),
      ),
    );
    if (my !== turn) return;
    tell('');
    paint();
    if (view.stage) view.stage.urdfDirty = true;
    fit();
  }

  const pos = new Map();
  /** The slider of every joint, by its name. */
  const sliders = new Map();
  let picked = null;

  // ---- one part of the robot ----

  const mm = (x) => (Math.abs(x) < 0.0005 ? '0' : (x * 1000).toFixed(Math.abs(x) < 0.1 ? 1 : 0));
  const degrees = (x) => `${Math.round((x * 180) / Math.PI)}°`;
  function pick(link) {
    picked = link;
    for (const b of tree.querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.link === link));
    const l = link && cur?.links.get(link);
    if (!l) {
      partInfo.replaceChildren(
        h('p', { class: 'fine' }, 'Click on a part of the robot, or on a name in this list.'),
      );
      return;
    }
    side.show('parts');
    view.stage?.highlight(link);
    const j = cur.joints.find((x) => x.child === link);
    const row = (a, b) => b && [h('dt', {}, a), h('dd', {}, b)];
    const limits =
      j && Number.isFinite(j.lower) && j.type !== 'continuous' && j.type !== 'fixed'
        ? j.type === 'prismatic'
          ? `${mm(j.lower)} to ${mm(j.upper)} mm`
          : `${degrees(j.lower)} to ${degrees(j.upper)}`
        : '';
    const shapes = l.visuals.map((v) =>
      v.shape.type === 'mesh' ? nameOf(v.shape.file) : `a ${v.shape.type}`,
    );
    fill(
      partInfo,
      h('h3', {}, link),
      h(
        'dl',
        {},
        row('Hangs on', j ? j.parent : 'nothing: it is the first link'),
        row('Joint', j && `${j.name} (${j.type}${j.mimic ? `, follows ${j.mimic.joint}` : ''})`),
        row('Range', limits),
        row('Offset', j && `x ${mm(j.origin.t.x)}, y ${mm(j.origin.t.y)}, z ${mm(j.origin.t.z)} mm`),
        row('Mass', l.inertial?.mass ? `${l.inertial.mass.toFixed(3)} kg` : ''),
        row(
          'Shapes',
          shapes.slice(0, 6).join(', ') + (shapes.length > 6 ? ` and ${shapes.length - 6} more` : ''),
        ),
      ),
    );
    tree.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  }

  // ---- links and pictures for other people ----

  /** What stands behind the hash of a link to this robot: a name of ours, or a place on GitHub. */
  let shared = '';
  function remember(what) {
    shared = what;
    history.replaceState(history.state, '', pathOf(`#tools/model/${what}`));
  }
  function share() {
    if (!shared) {
      openNote(
        CONFIG.offline ? 'Sharing a GitHub link needs internet' : 'Only robots from GitHub have a link',
        'This robot is on your computer, and nobody else can see it. Put it on GitHub, open it here with its address, and you can send a link to it.',
      );
      return;
    }
    const url = new URL(pathOf(`#tools/model/${shared}`), CONFIG.home).href;
    const badge = `[![Open in the URDF viewer](${new URL('/badges/urdf.svg', CONFIG.home).href})](${url})`;
    openNote(
      'Share this robot',
      'Whoever opens this link sees the robot and can move it.',
      h(
        'div',
        { class: 'share-row' },
        h('code', {}, url),
        h('button', { type: 'button', class: 'mini', onclick: () => copy(url) }, icon('copy', 16), 'Copy'),
      ),
      h('p', {}, 'For the README of your robot:'),
      h(
        'div',
        { class: 'share-row' },
        h('code', {}, badge),
        h('button', { type: 'button', class: 'mini', onclick: () => copy(badge) }, icon('copy', 16), 'Copy'),
      ),
    );
  }
  function openNote(title, text, ...more) {
    const dlg = h(
      'dialog',
      { class: 'sheet share' },
      h(
        'button',
        { type: 'button', class: 'icon-btn si-close', 'aria-label': 'Close', onclick: () => dlg.close() },
        icon('x', 20),
      ),
      h('h2', {}, title),
      h('p', {}, text),
      more,
    );
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }
  function takePicture() {
    const s = view.stage;
    if (!s) return;
    s.render(0);
    s.canvas.toBlob((b) => save(`${cur?.name || 'robot'}.png`, b, 'image/png'));
  }

  // The shapes that nobody has opened yet, and three ways to get them.
  function lacking(m) {
    lack.hidden = !absent.length || !m;
    if (lack.hidden) return;
    const n = absent.length;
    const dirs = [...new Set(absent.map((f) => dirOf(f.replace(/^\w+:\/\//, ''))).filter(Boolean))];
    const known = ROBOTS.find((r) => r.names?.test(m.name));
    fill(
      lack,
      h('b', {}, n === 1 ? 'One shape file is missing' : `${n} shape files are missing`),
      h(
        'p',
        {},
        `A URDF does not contain its shapes, it only names them. ${dirs.length ? `These should be in the folder “${dirs[0]}”${dirs.length > 1 ? ` and ${dirs.length - 1} more` : ''}. ` : ''}This page sees only what you open, so please open the whole folder of the robot, or drop it here. Your browser may call that an upload, but the files stay on your computer.`,
      ),
      h(
        'div',
        { class: 'row' },
        pickFolder('Open the folder', take, { mini: true }),
        known &&
          h(
            'button',
            {
              type: 'button',
              class: 'mini go',
              onclick: async () => {
                tell('Asking GitHub…');
                try {
                  const { listOf } = await import('../../content/robotfiles.js');
                  src.add(
                    fromPack(
                      await fromHub(known.link, { list: listOf('model', known.id)?.[0] }),
                      'model',
                      known.id,
                      (bytes) => tell('Loading the robot · ' + megabytes(bytes)),
                    ),
                  );
                  trouble.clear();
                  asked.clear();
                  await build();
                } catch (e) {
                  tell(e.message);
                }
              },
            },
            icon('branch', 16),
            `Get them from GitHub (${known.name})`,
          ),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'Which files?'),
        h(
          'ul',
          {},
          absent.map((f) => h('li', {}, h('code', {}, f))),
        ),
      ),
    );
  }
  function show(m, list, mass = 0) {
    const n = { error: 0, warn: 0, info: 0 };
    for (const x of list) n[x.level]++;
    const row = (x) =>
      h(
        'article',
        { class: `note-row ${x.level}` },
        h('i', { 'aria-label': LEVEL[x.level] }, LEVEL[x.level]),
        h('div', {}, h('b', { html: inline(x.what) }), h('p', { html: inline(x.why) })),
      );
    notes.replaceChildren(...list.slice(0, 8).map(row));
    if (list.length > 8) {
      const all = h(
        'button',
        { type: 'button', class: 'mini', onclick: () => notes.replaceChildren(...list.map(row)) },
        `Show all ${list.length}`,
      );
      notes.append(all);
    }
    lacking(m);
    const first = list.find((x) => x.level === 'error');
    wrong.hidden = !!m || !first;
    if (!m) {
      state.textContent = 'This cannot be loaded yet.';
      side.mark('check', n.error || 1, 'error');
      fill(wrong, h('span', { html: inline(first?.what || 'This cannot be loaded yet.') }));
      if (cur)
        wrong.append(
          /[.!?]$/.test(wrong.textContent) ? ' ' : '. ',
          'The picture shows the last text that worked.',
        );
      else empty(first?.what || 'This cannot be loaded yet.', first?.why);
      return;
    }
    blank.hidden = true;
    const mv = movable(m);
    state.textContent = `${m.links.size} links, ${m.joints.length} joints, ${mv.length} of them can move${mass ? `, ${mass.toFixed(2)} kg` : ''}. ${n.error + n.warn ? `${n.error} ${n.error === 1 ? 'mistake' : 'mistakes'}, ${n.warn} ${n.warn === 1 ? 'risk' : 'risks'}.` : 'No mistakes found.'}`;
    const fresh = !cur || cur.name !== m.name;
    cur = m;
    desc.publish({ data: urdf });
    sliders.clear();
    fill(
      joints,
      mv.length
        ? h(
            'div',
            { class: 'side-bar' },
            h(
              'button',
              { type: 'button', class: 'mini', onclick: () => wave() },
              icon('play', 14),
              'Move all',
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mini',
                onclick: () => {
                  swing = 0;
                  for (const x of sliders.values()) x.move(0);
                  fit();
                },
              },
              icon('reset', 16),
              'All to zero',
            ),
          )
        : h('p', { class: 'fine' }, 'Nothing can move in this model.'),
      mv.map((j) => slider(j)),
      mv.length > 0 &&
        h('p', { class: 'fine' }, 'You can also pull at the parts of the robot in the picture.'),
    );
    const kidsOf = (l) => m.joints.filter((j) => j.parent === l);
    const li = (l, j) =>
      h(
        'li',
        {},
        h(
          'button',
          { type: 'button', 'data-link': l, 'aria-pressed': String(l === picked), onclick: () => pick(l) },
          h('b', {}, l),
          j && h('small', {}, `${j.name}, ${j.type}`),
        ),
        kidsOf(l).length
          ? h(
              'ul',
              {},
              kidsOf(l).map((k) => li(k.child, k)),
            )
          : null,
      );
    tree.replaceChildren(h('ul', { class: 'tree' }, li(m.root)));
    side.mark('check', n.error + n.warn || '', n.error ? 'error' : 'warn');
    if (fresh) pick(null);
    if (fresh) fit();
  }
  /** One joint: its name, its value, and a slider. */
  function slider(j) {
    const line = j.type === 'prismatic';
    const [lo, hi] = j.type === 'continuous' ? [-Math.PI, Math.PI] : [j.lower, j.upper];
    const out = h('output', {});
    const input = h('input', {
      type: 'range',
      min: String(lo),
      max: String(hi),
      step: String((hi - lo) / 1000 || 0.01),
      'aria-label': j.name,
      oninput: () => {
        swing = 0;
        el.move(Number(input.value));
      },
    });
    const el = h('label', { class: 'play-slide' }, h('span', {}, j.name), out, input);
    el.range = [lo, hi];
    el.move = (x) => {
      const v = Math.min(hi, Math.max(lo, x));
      pos.set(j.name, v);
      input.value = String(v);
      out.textContent = line ? `${(v * 1000).toFixed(1)} mm` : `${((v * 180) / Math.PI).toFixed(1)}°`;
    };
    el.move(pos.get(j.name) ?? Object.entries(stance).find(([k]) => j.name.includes(k))?.[1] ?? 0);
    sliders.set(j.name, el);
    return el;
  }

  // ---- all joints at once ----

  /** Where every joint is t seconds after the start of the wave. It begins gently, from where it is. */
  let reach = 1;
  let from = new Map();
  function waveAt(t) {
    let i = 0;
    const at = new Map();
    for (const [name, el] of sliders) {
      const [lo, hi] = el.range;
      const home = Math.min(hi, Math.max(lo, from.get(name) ?? 0));
      const middle = home + (((lo + hi) / 2 - home) * reach) / 2;
      // At most 50 degrees to each side: an arm that swings all around would be a dot in a wide picture.
      const far = Math.min(hi - middle, middle - lo, 1.03) * 0.85 * reach;
      const grow = Math.min(1, t / 1.5);
      at.set(name, home + grow * (middle - home + far * Math.sin(t * 0.8 + i * 0.9)));
      i++;
    }
    return at;
  }
  /** Starts or stops it. Moves so far that no part goes through the floor. */
  function wave() {
    if (swing) {
      swing = 0;
      return;
    }
    from = new Map(pos);
    // Legs stay on the floor, because the floor goes with them. All others must not reach through it.
    for (reach of view.stage?.stands ? [0.45] : [1, 0.7, 0.45, 0.25]) {
      let low = 0;
      for (let k = 0; k <= 60 && low > -0.01; k++) low = depth(waveAt(1.5 + k * 0.26));
      if (low > -0.01) break;
    }
    // The whole movement has to fit into the picture.
    const s = view.stage;
    if (s) {
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k <= 60; k++) {
        const box = extent(
          cur,
          poses(cur, (j) => valueOf(j, waveAt(k * 0.26))),
          s.pointsOf,
        );
        for (let c = 0; box && c < 3; c++) {
          lo[c] = Math.min(lo[c], box[0][c]);
          hi[c] = Math.max(hi[c], box[1][c]);
        }
      }
      if (lo[0] < hi[0]) s.frameBox(s.boxOf([lo, hi]), { pad: 0.06, bar: view.barHeight() });
    }
    swing = performance.now();
  }
  /** How deep the robot reaches when its joints stand like this: 0, or a height below the floor. */
  function depth(at) {
    const s = view.stage;
    if (!s) return 0;
    const all = poses(cur, (j) => valueOf(j, at));
    const floor = Math.min(0, lowest(cur, all, s.pointsOf, { links: [cur.root] }));
    return Math.min(0, lowest(cur, all, s.pointsOf, { enough: floor - 0.01 }) - floor);
  }
  const valueOf = (j, at) =>
    j.mimic
      ? (at.get(j.mimic.joint) || 0) * Number(j.mimic.multiplier ?? 1) + Number(j.mimic.offset ?? 0)
      : at.get(j.name) || 0;

  /** Shows the whole robot, as soon as it is drawn. */
  let aimAt = 0;
  function fit() {
    aimAt = performance.now() + 60;
  }
  let last = 0;
  let sentMark = '';
  let sentAt = 0;
  let sentFor = null;
  const d = drive(sys, {
    onFrame: (dt) => {
      // On a slow computer the robot before may still be in the picture. Then the camera waits.
      const s = view.stage;
      if (aimAt && performance.now() > aimAt && s?.urdf === urdf && !s.urdfDirty) {
        aimAt = 0;
        s.frameModel({ bar: view.barHeight() });
      }
      if (cur && performance.now() - last > 15) {
        last = performance.now();
        if (swing) for (const [name, x] of waveAt((last - swing) / 1000)) sliders.get(name).move(x);
        const mark = [...pos.values()].join();
        // Only when something has moved, and once a second for whoever begins to listen.
        const news = mark !== sentMark || last - sentAt > 1000 || cur !== sentFor;
        if (cur.joints.length && news) {
          sentMark = mark;
          sentAt = last;
          sentFor = cur;
          tf.publish({
            transforms: cur.joints.map((j) => tfStamped(sys, j.parent, j.child, jointTf(j, valueOf(j, pos)))),
          });
        }
      }
      view.frame(dt);
    },
  });
  const unwatch = watch(root, d);
  if (/^https?:\/\/|^github\.com\//.test(given)) await hub(given);
  else await example(ROBOTS.some((r) => r.id === given) || EXAMPLES[given] ? given : 'so101');
  return () => {
    unwatch();
    clearTimeout(t);
    files.destroy();
    view.destroy();
  };
}
