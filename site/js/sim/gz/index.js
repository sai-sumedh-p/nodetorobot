// Installs the small Gazebo: the command gz, the packages ros_gz_* and kit_gazebo.
import { PREFIX } from '../../engine/machine.js';
import { GZ_DEFS } from './defs.js';
import { BRIDGE, GZ_WORLDS, KIT_WORLDS, KIT_XACRO, SIM_LAUNCH } from './files.js';
import { GZ_SHARE, gzCommand } from './cli.js';
import { bridgeNode, parameterBridge } from './bridge.js';
import { create, gzserver, remove } from './nodes.js';

const cfg = (name) => ({ s: 'config', name });
const share = (pkg, ...rest) => ({ s: 'path', parts: [{ s: 'share', pkg }, ...rest] });
const arg = (name, dflt, desc) => ({ type: 'arg', name, default: dflt, desc });
const text = (v) => ({ s: 'value', v, t: 'str' });

// ros2 launch ros_gz_sim gz_sim.launch.py gz_args:="-r empty.sdf"
const gz = (shutdown) => ({
  type: 'exec',
  cmd: ['gz sim', cfg('gz_args'), '--force-version', cfg('gz_version')],
  shell: true,
  name: 'gazebo',
  output: 'screen',
  shutdown,
  cond: shutdown
    ? { s: 'not', x: { s: 'eq', a: cfg('on_exit_shutdown'), b: 'false' } }
    : { s: 'eq', a: cfg('on_exit_shutdown'), b: 'false' },
});
const GZ_SIM = [
  arg('gz_args', '', 'Arguments to be passed to Gazebo Sim'),
  arg('gz_version', '10', "Gazebo Sim's major version"),
  arg('ign_args', '', 'Deprecated: Arguments to be passed to Gazebo Sim'),
  arg('ign_version', '', "Deprecated: Gazebo Sim's major version"),
  arg('debugger', 'false', 'Run in Debugger'),
  arg('debug_env', 'false', 'Debug environment variables'),
  arg('on_exit_shutdown', 'false', 'Shutdown on gz-sim exit'),
  gz(false),
  gz(true),
];
const SERVER = [
  arg('world_sdf_file', '', 'Path to the SDF world file'),
  arg('world_sdf_string', '', 'SDF world string'),
  arg('verbosity_level', '4', 'The verbosity level of the Gazebo server (0=FATAL, 4=DEBUG)'),
  {
    type: 'node',
    pkg: 'ros_gz_sim',
    exec: 'gzserver',
    output: 'screen',
    params: [
      {
        world_sdf_file: text(cfg('world_sdf_file')),
        world_sdf_string: text(cfg('world_sdf_string')),
        verbosity_level: cfg('verbosity_level'),
      },
    ],
  },
];
const SPAWN = [
  arg('world', '', 'World name'),
  arg('file', '', 'SDF filename'),
  arg('model_string', '', 'XML(SDF) string'),
  arg('topic', '', 'Get XML from this topic'),
  arg('entity_name', '', 'Name of the entity'),
  arg('allow_renaming', 'False', 'Whether the entity allows renaming or not'),
  ...['x', 'y', 'z', 'R', 'P', 'Y'].map((k) => arg(k, '0.0', `${k} of the start pose`)),
  {
    type: 'node',
    pkg: 'ros_gz_sim',
    exec: 'create',
    output: 'screen',
    params: [
      {
        ...Object.fromEntries(
          Object.entries({
            world: 'world',
            file: 'file',
            string: 'model_string',
            topic: 'topic',
            name: 'entity_name',
          }).map(([k, v]) => [k, text(cfg(v))]),
        ),
        allow_renaming: cfg('allow_renaming'),
        ...Object.fromEntries(['x', 'y', 'z', 'R', 'P', 'Y'].map((k) => [k, cfg(k)])),
      },
    ],
  },
];
const BRIDGING = [
  arg('bridge_name', null, 'Name of ros_gz_bridge node'),
  arg('config_file', null, 'YAML config file'),
  {
    type: 'node',
    pkg: 'ros_gz_bridge',
    exec: 'bridge_node',
    name: cfg('bridge_name'),
    output: 'screen',
    params: [{ config_file: text(cfg('config_file')) }],
  },
];
// The same as SIM_LAUNCH, already read.
const KIT = [
  arg('world', 'arena', 'World to load: arena, maze, room, depot, yard ...'),
  arg('options', '-r', 'More words for gz sim. -r starts at once'),
  arg('x', '0.0', 'Start x'),
  arg('y', '0.0', 'Start y'),
  {
    type: 'include',
    file: share('ros_gz_sim', 'launch', 'gz_sim.launch.py'),
    args: { gz_args: [share('kit_gazebo', 'worlds', cfg('world')), '.sdf ', cfg('options')] },
  },
  {
    type: 'node',
    pkg: 'robot_state_publisher',
    exec: 'robot_state_publisher',
    output: 'screen',
    params: [
      {
        robot_description: text({
          s: 'command',
          cmd: ['xacro ', share('kit_gazebo', 'urdf', 'kit.urdf.xacro')],
        }),
        use_sim_time: true,
      },
    ],
  },
  {
    type: 'node',
    pkg: 'ros_gz_sim',
    exec: 'create',
    output: 'screen',
    args: ['-name', 'kit', '-topic', 'robot_description', '-z', '0.01', '-x', cfg('x'), '-y', cfg('y')],
  },
  {
    type: 'node',
    pkg: 'ros_gz_bridge',
    exec: 'parameter_bridge',
    output: 'screen',
    params: [{ config_file: text(share('kit_gazebo', 'config', 'bridge.yaml')) }],
  },
];

export function installGazebo(sys) {
  let cur = null;
  let buf = [];
  const flush = () => {
    if (!cur) return;
    sys.types.register(cur, buf.join('\n'));
    sys.types.builtin.add(cur);
  };
  for (const l of GZ_DEFS.split('\n').slice(1)) {
    if (l.startsWith('== ')) {
      flush();
      cur = l.slice(3).trim();
      buf = [];
    } else buf.push(l);
  }
  flush();
  sys.addPackage({
    name: 'ros_gz',
    version: '4.0.0',
    desc: 'Meta-package containing interfaces for using ROS 2 with Gazebo simulation.',
  });
  sys.addPackage({
    name: 'ros_gz_interfaces',
    version: '4.0.0',
    desc: 'Message and service data structures for interacting with Gazebo from ROS2.',
  });
  sys.addPackage({
    name: 'simulation_interfaces',
    version: '2.0.0',
    desc: 'A package with simulation interfaces including messages, services and actions',
  });
  sys.addPackage({
    name: 'ros_gz_sim',
    version: '4.0.0',
    desc: 'Tools for using Gazebo Sim simulation with ROS.',
    execs: { create, gzserver, remove },
    launch: {
      'gz_sim.launch.py': { ir: GZ_SIM },
      'gz_server.launch.py': { ir: SERVER },
      'gz_spawn_model.launch.py': { ir: SPAWN },
    },
  });
  sys.addPackage({
    name: 'ros_gz_bridge',
    version: '4.0.0',
    desc: 'Bridge communication between ROS and Gazebo Transport',
    execs: { bridge_node: bridgeNode, parameter_bridge: parameterBridge },
    launch: { 'ros_gz_bridge.launch.py': { ir: BRIDGING } },
  });
  sys.addPackage({
    name: 'kit_gazebo',
    desc: 'Kit in Gazebo: worlds, the model with motors and sensors, and the bridge.',
    share: {
      'urdf/kit.urdf.xacro': KIT_XACRO,
      'config/bridge.yaml': BRIDGE,
      ...Object.fromEntries(Object.entries(KIT_WORLDS).map(([f, t]) => [`worlds/${f}`, t])),
    },
    launch: { 'sim.launch.py': { ir: KIT, text: SIM_LAUNCH } },
  });
  for (const h of Object.values(sys.hosts))
    for (const [f, t] of Object.entries(GZ_WORLDS)) h.fs.put(`${GZ_SHARE}/worlds/${f}`, t);
  // In ROS 2, gz comes from a package of its own, so it is there after the setup file.
  sys.bin.gz = { ros: true, run: gzCommand };
  void PREFIX;
}
