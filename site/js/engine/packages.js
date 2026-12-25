// Packages that come with the installation, other than the robot itself.
import { friendly, rosContext, parseRosArgs } from './machine.js';
import { turtlesimPkg } from '../sim/turtlesim.js';
import { listen, tfStamped, tfText, TfBuffer, TfError } from './tf.js';
import { normAngle, quatYaw, rpyQuat, yawQuat } from './util.js';
import { Node } from './graph.js';

const TF_USAGE = `usage: static_transform_publisher [--x X] [--y Y] [--z Z] [--qx QX] [--qy QY] [--qz QZ] [--qw QW] [--roll ROLL] [--pitch PITCH] [--yaw YAW] --frame-id FRAME_ID --child-frame-id CHILD_FRAME_ID

A command line utility for manually sending a static transform.

If no translation or orientation is provided, the identity transform will be published.

The translation offsets are in meters.

The rotation may be provided with roll, pitch, yaw euler angles in radians, or as a quaternion.

required arguments:
  --frame-id FRAME_ID parent frame
  --child-frame-id CHILD_FRAME_ID child frame id

optional arguments:
  --x X                 x component of translation
  --y Y                 y component of translation
  --z Z                 z component of translation
  --qx QX               x component of quaternion rotation
  --qy QY               y component of quaternion rotation
  --qz QZ               z component of quaternion rotation
  --qw QW               w component of quaternion rotation
  --roll ROLL           roll component Euler rotation
  --pitch PITCH         pitch component Euler rotation
  --yaw YAW             yaw component Euler rotation`;

// Lyrical's demos use example_interfaces. Jazzy's and Kilted's use std_msgs.
const STR = 'example_interfaces/msg/String';

// ---- demo nodes ----
const talker = (py) => async (p) => {
  const n = rosContext(p).node('talker', { lang: py ? 'py' : 'cpp' });
  const pub = n.pub('chatter', STR, py ? 10 : 7);
  let i = py ? 0 : 1;
  n.timer(1000, () => {
    const data = `Hello World: ${i++}`;
    n.log('info', `Publishing: ${py ? `"${data}"` : `'${data}'`}`);
    pub.publish({ data });
  });
  return p.forever();
};
const listener = (py) => async (p) => {
  const n = rosContext(p).node('listener', { lang: py ? 'py' : 'cpp' });
  n.sub('chatter', STR, (m) => n.log('info', `I heard: [${m.data}]`), 10);
  return p.forever();
};
const addServer = (py) => async (p) => {
  const n = rosContext(p).node('add_two_ints_server', { lang: py ? 'py' : 'cpp' });
  n.serve('add_two_ints', 'example_interfaces/srv/AddTwoInts', (r, done) => {
    n.log('info', `Incoming request\na: ${r.a} b: ${r.b}`);
    done({ sum: r.a + r.b });
  });
  return p.forever();
};
const addClient = async (p) => {
  const c = rosContext(p);
  const n = c.node('add_two_ints_client');
  const cl = n.client('add_two_ints', 'example_interfaces/srv/AddTwoInts');
  while (!cl.ready()) {
    n.log('info', 'service not available, waiting again...');
    await p.sleep(1000);
  }
  const r = await p.wait(cl.call({ a: Number(c.args[0] ?? 2), b: Number(c.args[1] ?? 3) }));
  n.log('info', `Result of add_two_ints: ${r.sum}`);
  return 0;
};
const blackboard = async (p) => {
  const c = rosContext(p);
  const n = c.node('parameter_blackboard');
  n.loose = true; // It takes parameters that nobody has declared.
  for (const o of c.overrides)
    if (!n.params.has(o.name)) n.params.set(o.name, { ...o.value, desc: { dynamic: true } });
  const set = n.setParamCb.bind(n);
  n.setParamCb = (k, v, cb) => {
    if (!n.params.has(k)) n.params.set(k, { t: 'not set', v: null, desc: { dynamic: true } });
    set(k, v, cb);
  };
  n.log(
    'info',
    `Parameter blackboard node named '${n.fq}' ready, and serving '${n.params.size}' parameters already!`,
  );
  return p.forever();
};

// ---- tf2 ----
async function staticTf(p) {
  const { sys } = p;
  const ra = parseRosArgs(p.argv.slice(1));
  const a = ra.args;
  const v = { x: 0, y: 0, z: 0, roll: 0, pitch: 0, yaw: 0 };
  let q = null;
  let frame;
  let child;
  let old = false;
  const num = (s, k) => {
    const n = Number(s);
    if (s === undefined || Number.isNaN(n))
      throw friendly(`error parsing value for ${k}: '${s ?? ''}' is not a number`);
    return n;
  };
  if (a.length && !a[0].startsWith('--')) {
    if (a.length !== 8 && a.length !== 9)
      throw friendly(
        'usage: static_transform_publisher [--x X] [--y Y] [--z Z] [--qx QX] [--qy QY] [--qz QZ] [--qw QW] [--roll ROLL] [--pitch PITCH] [--yaw YAW] --frame-id FRAME_ID --child-frame-id CHILD_FRAME_ID',
      );
    old = true;
    const n = a.slice(0, -2).map(num);
    [frame, child] = a.slice(-2);
    [v.x, v.y, v.z] = n;
    if (n.length === 6) [v.yaw, v.pitch, v.roll] = n.slice(3);
    else q = { x: n[3], y: n[4], z: n[5], w: n[6] };
  } else {
    for (let i = 0; i < a.length; i += 2) {
      const k = a[i].slice(2);
      if (k === 'frame-id') frame = a[i + 1];
      else if (k === 'child-frame-id') child = a[i + 1];
      else if (['qx', 'qy', 'qz', 'qw'].includes(k)) {
        q ??= { x: 0, y: 0, z: 0, w: 1 };
        q[k[1]] = num(a[i + 1], k);
      } else if (k in v) v[k] = num(a[i + 1], k);
      else throw friendly(`Failed to parse unknown argument: ${a[i]}`);
    }
  }
  if (!frame || !child)
    throw friendly(
      `[ERROR] [${p.sys.tstamp()}] []: error parsing command line arguments: ${frame ? 'Child frame id' : 'Frame id'} must not be empty\n${TF_USAGE}\n[ros2run]: Process exited with failure 1`,
    );
  if (frame === child) {
    p.err(
      `[FATAL] [${p.sys.tstamp()}] [static_transform_publisher]: cannot publish static transform from '${frame}' to '${child}', exiting\n`,
    );
    return 1;
  }
  q ??= rpyQuat(v.roll, v.pitch, v.yaw);
  const n = rosContext(p).node(
    `static_transform_publisher_${Math.floor(sys.graph.rand() * 1e9).toString(36)}`,
  );
  if (old) n.log('warn', 'Old-style arguments are deprecated; see --help for new-style arguments');
  const pub = n.pub('/tf_static', 'tf2_msgs/msg/TFMessage', { durability: 'transient_local', depth: 1 });
  pub.publish({ transforms: [tfStamped(sys, frame, child, { t: { x: v.x, y: v.y, z: v.z }, q })] });
  const f = (...x) => x.map((y) => `'${y.toFixed(6)}'`).join(', ');
  n.log(
    'info',
    `Spinning until stopped - publishing transform\ntranslation: (${f(v.x, v.y, v.z)})\nrotation: (${f(q.x, q.y, q.z, q.w)})\nfrom '${frame}' to '${child}'`,
  );
  return p.forever();
}

async function tf2Echo(p) {
  const c = rosContext(p);
  const [src, dst, rate = '1'] = c.args;
  if (!dst) {
    p.err(
      'Usage: tf2_echo source_frame target_frame [echo_rate]\n\nThis will echo the transform from the coordinate frame of the source_frame\nto the coordinate frame of the target_frame.\nNote: This is the transform to get data from target_frame into the source_frame.\n',
    );
    return 1;
  }
  const n = c.node('tf2_echo');
  // The first look nearly always comes too early: nothing has arrived yet.
  n.log(
    'info',
    `Waiting for transform ${src} ->  ${dst}: Invalid frame ID "${src}" passed to canTransform argument target_frame - frame does not exist`,
  );
  const buf = listen(n);
  await p.sleep(1000);
  for (;;) {
    try {
      const r = buf.lookup(src, dst);
      p.line(`At time ${(r.t / 1000).toFixed(9).replace(/0+$/, '').replace(/\.$/, '.0')}\n${tfText(r.tf)}`);
    } catch (e) {
      if (!(e instanceof TfError)) throw e;
      const miss = [
        [src, 'target_frame'],
        [dst, 'source_frame'],
      ].find(([f]) => !buf.has(f));
      n.log(
        'info',
        `Waiting for transform ${src} ->  ${dst}: ${miss ? `Invalid frame ID "${miss[0]}" passed to canTransform argument ${miss[1]} - frame does not exist` : e.message}`,
      );
    }
    await p.sleep(1000 / Number(rate));
  }
}

async function viewFrames(p) {
  const n = rosContext(p).node('view_frames', { lang: 'py' });
  const buf = listen(n);
  n.log('info', 'Listening to tf data for 5.0 seconds...');
  await p.sleep(5000);
  n.log('info', 'Generating graph in frames.pdf file...');
  const y = buf.yaml();
  const d = new Date(p.sys.sched.wallMs);
  const z = (v) => String(v).padStart(2, '0');
  const base = `frames_${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`;
  p.fs.write(
    p.fs.abs(`${base}.gv`, p.cwd),
    `digraph G {\n${[...buf.frames.values()].map((f) => `"${f.parent}" -> "${f.child}"[label=" Broadcaster: ${f.by}"];`).join('\n')}\n}\n`,
  );
  p.fs.write(p.fs.abs(`${base}.pdf`, p.cwd), 'The frame tree is drawn in the Frames view.\n');
  n.log('info', `Result:tf2_msgs.srv.FrameGraph_Response(frame_yaml="${y.replace(/\n/g, '\\n')}")`);
  p.sys.emit('window', { kind: 'frames', p });
  return 0;
}

const turtleBroadcaster = async (p) => {
  const n = rosContext(p).node('turtle_tf2_frame_publisher', { lang: 'py' });
  const name = n.declare('turtlename', { t: 'string', v: 'turtle' });
  const pub = n.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
  n.sub(
    `/${name}/pose`,
    'turtlesim_msgs/msg/Pose',
    (m) =>
      pub.publish({
        transforms: [tfStamped(p.sys, 'world', name, { t: { x: m.x, y: m.y, z: 0 }, q: yawQuat(m.theta) })],
      }),
    1,
  );
  return p.forever();
};
const turtleFollower = async (p) => {
  const n = rosContext(p).node('turtle_tf2_frame_listener', { lang: 'py' });
  const target = n.declare('target_frame', { t: 'string', v: 'turtle1' });
  const buf = listen(n);
  const spawn = n.client('spawn', 'turtlesim_msgs/srv/Spawn');
  let ready = false;
  let asked = false;
  const pub = n.pub('turtle2/cmd_vel', 'geometry_msgs/msg/Twist', 1);
  n.timer(100, () => {
    if (!ready) {
      if (!asked && spawn.ready()) {
        asked = true;
        spawn.callCb({ x: 4, y: 2, theta: 0, name: 'turtle2' }, (r) => {
          n.log('info', `Successfully spawned ${r.name}`);
          ready = true;
        });
      }
      return;
    }
    const r = buf.try('turtle2', target);
    if (!r) {
      n.log('info', `Could not transform turtle2 to ${target}`);
      return;
    }
    pub.publish({
      linear: { x: 0.5 * Math.hypot(r.tf.t.x, r.tf.t.y), y: 0, z: 0 },
      angular: { x: 0, y: 0, z: 1.0 * Math.atan2(r.tf.t.y, r.tf.t.x) },
    });
  });
  return p.forever();
};

// ---- lifecycle ----
const ST = { unconfigured: 1, inactive: 2, active: 3, finalized: 4 };
export const TRANSITIONS = {
  configure: ['unconfigured', 'inactive', 1],
  cleanup: ['inactive', 'unconfigured', 2],
  activate: ['inactive', 'active', 3],
  deactivate: ['active', 'inactive', 4],
  shutdown: [null, 'finalized', 5],
};
// Makes a node managed. hooks may return false to refuse a transition.
export function makeLifecycle(n, hooks = {}) {
  n.state = 'unconfigured';
  const ev = n.pub('~/transition_event', 'lifecycle_msgs/msg/TransitionEvent', 1);
  n.available = () =>
    Object.entries(TRANSITIONS)
      .filter(([, t]) => (t[0] === null ? n.state !== 'finalized' : t[0] === n.state))
      .map(([name, t]) => ({ name, id: t[2], from: n.state, to: t[1] }));
  n.transition = (name, cb = () => {}) => {
    const t = TRANSITIONS[name];
    if (!t || (t[0] !== null && t[0] !== n.state) || n.state === 'finalized') {
      cb(false);
      return;
    }
    const from = n.state;
    n.sys.sched.after(hooks.delay ?? 40, () => {
      const go = (ok) => {
        if (ok !== false) {
          n.state = t[1];
          ev.publish({
            timestamp: 0,
            transition: { id: t[2], label: name },
            start_state: { id: ST[from], label: from },
            goal_state: { id: ST[t[1]], label: t[1] },
          });
          n.g.emit('lifecycle', n);
          n.g.changed();
        }
        cb(ok !== false);
      };
      const r = hooks[name]?.();
      if (typeof r === 'function') r(go);
      else go(r);
    });
  };
  n.serve('~/change_state', 'lifecycle_msgs/srv/ChangeState', (r, done) => {
    const name = Object.keys(TRANSITIONS).find(
      (k) => TRANSITIONS[k][2] === r.transition.id || k === r.transition.label,
    );
    n.transition(name, (ok) => done({ success: ok }));
  });
  n.serve('~/get_state', 'lifecycle_msgs/srv/GetState', (r, done) =>
    done({ current_state: { id: ST[n.state], label: n.state } }),
  );
  return n;
}
const lcTalker = async (p) => {
  const n = rosContext(p).node('lc_talker');
  let pub = null;
  let i = 0;
  makeLifecycle(n, {
    configure() {
      pub = n.pub('lifecycle_chatter', STR, 10);
      n.log('info', 'on_configure() is called.');
    },
    activate() {
      n.log('info', 'on_activate() is called.');
    },
    deactivate() {
      n.log('info', 'on_deactivate() is called.');
    },
    cleanup() {
      n.drop(pub);
      pub = null;
      n.log('info', 'on cleanup is called.');
    },
    shutdown() {
      n.log('info', 'on shutdown is called.');
    },
  });
  n.timer(1000, () => {
    if (!pub) return;
    const data = `Lifecycle HelloWorld #${++i}`;
    if (n.state === 'active') {
      n.log('info', `Lifecycle publisher is active. Publishing: [${data}]`);
      pub.publish({ data });
    } else n.log('info', 'Lifecycle publisher is currently inactive. Messages are not published.');
  });
  return p.forever();
};
const lcListener = async (p) => {
  const n = rosContext(p).node('lc_listener');
  n.sub('lifecycle_chatter', STR, (m) => n.log('info', `data_callback: ${m.data}`), 10);
  n.sub(
    '/lc_talker/transition_event',
    'lifecycle_msgs/msg/TransitionEvent',
    (m) =>
      n.log('info', `notify callback: Transition from state ${m.start_state.label} to ${m.goal_state.label}`),
    10,
  );
  return p.forever();
};

// ---- composition ----
const COMPS = {
  'composition::Talker': (n) => {
    const pub = n.pub('chatter', STR, 10);
    let i = 1;
    n.timer(1000, () => {
      const data = `Hello World: ${i++}`;
      n.log('info', `Publishing: '${data}'`);
      pub.publish({ data });
    });
  },
  'composition::Listener': (n) => {
    n.sub('chatter', STR, (m) => n.log('info', `I heard: [${m.data}]`), 10);
  },
  'composition::Server': (n) => {
    n.serve('add_two_ints', 'example_interfaces/srv/AddTwoInts', (r, d) => {
      n.log('info', `Incoming request: [a: ${r.a}, b: ${r.b}]`);
      d({ sum: r.a + r.b });
    });
  },
  'composition::Client': (n) => {
    const c = n.client('add_two_ints', 'example_interfaces/srv/AddTwoInts');
    n.timer(
      2000,
      () => c.ready() && c.callCb({ a: 2, b: 3 }, (r) => n.log('info', `Got result: [${r.sum}]`)),
    );
  },
};
const COMP_NAME = {
  'composition::Talker': 'talker',
  'composition::Listener': 'listener',
  'composition::Server': 'server',
  'composition::Client': 'client',
};
export const container = (kind) => async (p) => {
  const c = rosContext(p);
  const n = c.node('ComponentManager');
  n.comps = new Map();
  let id = 0;
  n.executor = kind;
  n.loadComp = (o) => {
    const pk = p.sys.pkgs.get(o.pkg);
    if (!pk) return { error: `Could not find requested resource in ament index` };
    const make = pk.comps[o.plugin];
    if (!make)
      return {
        error: 'Failed to find class with the requested plugin name.',
      };
    n.log(
      'info',
      `Load Library: /opt/ros/lyrical/lib/lib${o.plugin.split('::').pop().toLowerCase()}_component.so`,
    );
    n.log('info', `Found class: rclcpp_components::NodeFactoryTemplate<${o.plugin}>`);
    n.log('info', `Instantiate class: rclcpp_components::NodeFactoryTemplate<${o.plugin}>`);
    const node = new Node(p.sys, {
      name: o.name || pk.compNames?.[o.plugin] || o.plugin.split('::').pop().toLowerCase(),
      ns: o.ns || '/',
      proc: p,
      net: c.net,
      remaps: o.remaps || [],
      overrides: o.params || [],
    });
    p.nodes.add(node);
    node.intra = !!o.intra;
    make(node, p);
    n.comps.set(++id, node);
    n.g.changed();
    return { id, node };
  };
  n.serve('~/_container/load_node', 'composition_interfaces/srv/LoadNode', (r, done) => {
    const x = n.loadComp({
      pkg: r.package_name,
      plugin: r.plugin_name,
      name: r.node_name,
      ns: r.node_namespace,
    });
    done(
      x.error
        ? { success: false, error_message: x.error, full_node_name: '', unique_id: 0 }
        : { success: true, error_message: '', full_node_name: x.node.fq, unique_id: x.id },
    );
  });
  return p.forever();
};

const keyboardTwist = async (p) => {
  const c = rosContext(p);
  const n = c.node('teleop_twist_keyboard', { lang: 'py' });
  const stamped = n.declare('stamped', { t: 'bool', v: false });
  const frame = n.declare('frame_id', { t: 'string', v: '' });
  let speed = n.declare('speed', { t: 'double', v: 0.5 });
  let turn = n.declare('turn', { t: 'double', v: 1 });
  const pub = n.pub('cmd_vel', stamped ? 'geometry_msgs/msg/TwistStamped' : 'geometry_msgs/msg/Twist', 10);
  const say = () => p.line(`currently:\tspeed ${speed.toFixed(2)}\tturn ${turn.toFixed(2)} `);
  p.out(
    '\nThis node takes keypresses from the keyboard and publishes them\nas Twist/TwistStamped messages. It works best with a US keyboard layout.\n---------------------------\nMoving around:\n   u    i    o\n   j    k    l\n   m    ,    .\n\nanything else : stop\n\nq/z : increase/decrease max speeds by 10%\nw/x : increase/decrease only linear speed by 10%\ne/c : increase/decrease only angular speed by 10%\n\nCTRL-C to quit\n\n',
  );
  say();
  if (!p.tty || p.fromLaunch) return p.forever();
  const mv = {
    i: [1, 0],
    o: [1, -1],
    j: [0, 1],
    l: [0, -1],
    u: [1, 1],
    ',': [-1, 0],
    '.': [-1, 1],
    m: [-1, -1],
    '\x1b[A': [1, 0],
    '\x1b[B': [-1, 0],
    '\x1b[C': [0, -1],
    '\x1b[D': [0, 1],
  };
  const send = (x, z) => {
    const t = { linear: { x: x * speed, y: 0, z: 0 }, angular: { x: 0, y: 0, z: z * turn } };
    pub.publish(stamped ? { header: { stamp: p.sys.sched.stamp(), frame_id: frame }, twist: t } : t);
    p.sys.emit('drive', p);
  };
  p.tty.onKey = (k) => {
    if (!p.alive) return;
    const sp = { q: [1.1, 1.1], z: [0.9, 0.9], w: [1.1, 1], x: [0.9, 1], e: [1, 1.1], c: [1, 0.9] }[k];
    if (sp) {
      speed *= sp[0];
      turn *= sp[1];
      say();
    } else send(...(mv[k] || [0, 0]));
  };
  p.defer(() => {
    if (p.tty) p.tty.onKey = null;
    send(0, 0);
  });
  return p.forever();
};

// Graphical tools open the matching view on the page.
/** What the real RViz prints when it starts. It is not a mistake. */
const RVIZ_SAYS = ['Stereo is NOT SUPPORTED', 'OpenGl version: 4.6 (GLSL 4.6)', 'Stereo is NOT SUPPORTED'];

export const windowTool = (kind, node, msg) => async (p) => {
  const n = rosContext(p).node(node);
  for (const line of [msg].flat()) if (line) n.log('info', line);
  p.sys.windows.add(kind);
  p.sys.emit('window', { kind, p, args: p.argv });
  p.defer(() => {
    p.sys.windows.delete(kind);
    p.sys.emit('windowclose', { kind });
  });
  if (kind === 'rviz') listen(n);
  return p.forever();
};

const IFACE = [
  'builtin_interfaces',
  'std_msgs',
  'geometry_msgs',
  'sensor_msgs',
  'nav_msgs',
  'std_srvs',
  'example_interfaces',
  'rcl_interfaces',
  'tf2_msgs',
  'visualization_msgs',
  'diagnostic_msgs',
  'trajectory_msgs',
  'rosgraph_msgs',
  'lifecycle_msgs',
  'composition_interfaces',
  'action_msgs',
  'service_msgs',
  'unique_identifier_msgs',
  'shape_msgs',
  'turtlesim_msgs',
  'control_msgs',
  'controller_manager_msgs',
  'nav2_msgs',
  'moveit_msgs',
  'octomap_msgs',
  'object_recognition_msgs',
];
const LIBS = {
  rclpy: 'Package containing the Python client.',
  rclcpp: 'The ROS client library in C++.',
  rclcpp_action: 'Adds action APIs for C++.',
  ament_cmake: 'The entry point package for the ament buildsystem in CMake.',
  ament_python: 'Build tool for Python packages.',
  launch: 'The ROS launch tool.',
  launch_ros: 'ROS specific extensions to the launch tool.',
  rosidl_default_generators: 'A configuration package defining the default ROS interface generators.',
  rosidl_default_runtime: 'A configuration package defining the runtime for the ROS interfaces.',
  tf2: 'The second generation of the transform library.',
  tf2_geometry_msgs: 'tf2 and geometry_msgs conversions.',
  ament_index_python: 'Python API to access the ament resource index.',
  sros2: 'Command line tools for managing SROS2 keys.',
  xacro: 'XML macro language for robot descriptions.',
  launch_testing: 'A package to create tests which involve launch files.',
  launch_xml: 'XML frontend for the launch package.',
  rosbag2: 'Meta package for rosbag2 related packages.',
};

export function installPackages(sys) {
  for (const name of IFACE)
    sys.addPackage({ name, desc: `Interface definitions: ${name}.`, version: '5.6.1' });
  for (const [name, desc] of Object.entries(LIBS)) sys.addPackage({ name, desc });
  sys.addPackage(turtlesimPkg);
  const chat = (pkg) => [
    { type: 'node', pkg, exec: 'talker', output: 'screen' },
    { type: 'node', pkg, exec: 'listener', output: 'screen' },
  ];
  sys.addPackage({
    name: 'demo_nodes_cpp',
    desc: 'C++ nodes which were previously in the ros2/examples repository.',
    execs: {
      talker: talker(false),
      listener: listener(false),
      add_two_ints_server: addServer(false),
      add_two_ints_client: addClient,
      parameter_blackboard: blackboard,
    },
    launch: { 'talker_listener_launch.py': { ir: chat('demo_nodes_cpp') } },
  });
  sys.addPackage({
    name: 'demo_nodes_py',
    type: 'ament_python',
    desc: 'Python nodes which were previously in the ros2/examples repository.',
    execs: { talker: talker(true), listener: listener(true), add_two_ints_server: addServer(true) },
  });
  sys.addPackage({
    name: 'tf2_ros',
    desc: 'This package contains the C++ ROS bindings for the tf2 library.',
    execs: { static_transform_publisher: staticTf, tf2_echo: tf2Echo },
  });
  sys.addPackage({
    name: 'tf2_tools',
    type: 'ament_python',
    desc: 'tf2_tools',
    execs: { view_frames: viewFrames, 'view_frames.py': viewFrames },
  });
  sys.addPackage({
    name: 'turtle_tf2_py',
    type: 'ament_python',
    desc: 'turtle_tf2_py demonstrates how to write a ROS 2 tf2 broadcaster and listener.',
    execs: { turtle_tf2_broadcaster: turtleBroadcaster, turtle_tf2_listener: turtleFollower },
    launch: {
      'turtle_tf2_demo.launch.py': {
        ir: [
          { type: 'arg', name: 'target_frame', default: 'turtle1', desc: 'Target frame name.' },
          { type: 'node', pkg: 'turtlesim', exec: 'turtlesim_node', name: 'sim' },
          {
            type: 'node',
            pkg: 'turtle_tf2_py',
            exec: 'turtle_tf2_broadcaster',
            name: 'broadcaster1',
            params: [{ turtlename: 'turtle1' }],
          },
          {
            type: 'node',
            pkg: 'turtle_tf2_py',
            exec: 'turtle_tf2_broadcaster',
            name: 'broadcaster2',
            params: [{ turtlename: 'turtle2' }],
          },
          {
            type: 'node',
            pkg: 'turtle_tf2_py',
            exec: 'turtle_tf2_listener',
            name: 'listener',
            params: [{ target_frame: { s: 'config', name: 'target_frame' } }],
          },
        ],
      },
    },
  });
  sys.addPackage({
    name: 'lifecycle',
    desc: 'Package containing demos for lifecycle implementation.',
    execs: { lifecycle_talker: lcTalker, lifecycle_listener: lcListener },
  });
  sys.addPackage({
    name: 'rclcpp_components',
    desc: 'Package containing tools for dynamically loadable components.',
    execs: {
      component_container: container('single'),
      component_container_mt: container('multi'),
      component_container_isolated: container('isolated'),
    },
  });
  sys.addPackage({
    name: 'composition',
    desc: 'Examples for composing multiple nodes in a single process.',
    comps: COMPS,
    compNames: COMP_NAME,
  });
  sys.addPackage({
    name: 'teleop_twist_keyboard',
    type: 'ament_python',
    desc: 'A robot-agnostic teleoperation node to convert keyboard commands to Twist messages.',
    execs: { teleop_twist_keyboard: keyboardTwist },
  });
  sys.addPackage({
    name: 'rviz2',
    desc: '3D visualization tool for ROS.',
    execs: { rviz2: windowTool('rviz', 'rviz2', RVIZ_SAYS) },
  });
  sys.addPackage({
    name: 'rqt_graph',
    type: 'ament_python',
    desc: 'rqt_graph provides a GUI plugin for visualizing the ROS computation graph.',
    execs: { rqt_graph: windowTool('graph', 'rqt_gui_py_node') },
  });
  sys.addPackage({
    name: 'rqt_plot',
    type: 'ament_python',
    desc: 'rqt_plot provides a GUI plugin visualizing numeric values in a 2D plot.',
    execs: { rqt_plot: windowTool('plot', 'rqt_plot') },
  });
  sys.addPackage({
    name: 'rqt_console',
    type: 'ament_python',
    desc: 'rqt_console provides a GUI plugin for displaying and filtering ROS messages.',
    execs: { rqt_console: windowTool('log', 'rqt_console') },
  });
  sys.addPackage({
    name: 'rmw_fastrtps_cpp',
    desc: 'Implement the ROS middleware interface using eProsima FastRTPS.',
  });
  sys.addPackage({
    name: 'rmw_cyclonedds_cpp',
    desc: 'Implement the ROS middleware interface using Eclipse CycloneDDS.',
  });
  sys.addPackage({
    name: 'rmw_zenoh_cpp',
    desc: 'A ROS 2 middleware implementation using zenoh-cpp',
    execs: {
      rmw_zenohd: async (p) => {
        p.err(`[INFO] [${p.sys.tstamp()}] [rmw_zenohd]: Started Zenoh router with id ${'b2ce3b8d5f0'}.\n`);
        return p.forever();
      },
    },
  });
  sys.bin.rviz2 = { ros: true, run: windowTool('rviz', 'rviz2', RVIZ_SAYS) };
  sys.bin.rqt_graph = { ros: true, run: windowTool('graph', 'rqt_gui_py_node') };
  sys.bin.rqt_console = { ros: true, run: windowTool('log', 'rqt_console') };
  sys.bin.rqt_plot = { ros: true, run: windowTool('plot', 'rqt_plot') };
  sys.bin.rqt = { ros: true, run: windowTool('graph', 'rqt_gui_py_node') };
}

export { TfBuffer, normAngle, quatYaw };
