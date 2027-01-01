// node tests/gazebo.mjs [WORD]   Gazebo in the browser: the commands, the bridge, the robot and its sensors.
// What it must print was written down from the real Gazebo Jetty, see tests/real/gazebo.py.
import { Lab } from './lab.mjs';
import { KIT_WORLDS } from '../site/js/sim/gz/files.js';
import { readSdf } from '../site/js/sim/gz/sdf.js';

const word = process.argv[2];
const plain = (s) => s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').replace(/\r/g, '');
let bad = 0;
let n = 0;
const check = (ok, what, got = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${what}${got ? `\n${String(got).slice(0, 1500)}` : ''}`);
};
const T = {};
/** A computer with some terminals. say() runs a command and gives back what it printed. */
async function desk() {
  const l = await Lab.withPython();
  const terms = [];
  const term = async (i) => {
    while (terms.length < i) terms.push(await l.term({ cols: 200 }));
    return terms[i - 1];
  };
  return {
    l,
    sys: l.sys,
    run: (ms) => l.sys.sched.run(ms),
    /** Starts something that stays. */
    async start(i, line, ms = 3000) {
      const t = await term(i);
      if (t.busy) await l.stop(t);
      t.submit(line);
      await l.sys.sched.run(ms);
      return () => plain(t.log.at(-1).out);
    },
    async say(line, ms = 20000) {
      const t = await term(9);
      t.submit(line);
      const e = t.log.at(-1);
      for (let k = 0; k < ms && t.busy; k += 50) await l.sys.sched.run(50);
      if (t.busy) await l.stop(t);
      return plain(e.out);
    },
    stop: async (i) => l.stop(await term(i)),
  };
}
const KIT = 'ros2 launch kit_gazebo sim.launch.py';

T.commands = async () => {
  const d = await desk();
  const has = async (line, ...want) => {
    const out = await d.say(line);
    for (const w of want) check(out.includes(w), `'${line}' should print '${w}'`, out);
    return out;
  };
  await has('gz', "The 'gz' command provides a command line interface to the Gazebo Tools.");
  check((await d.say('gz topic -l')) === '', 'no Gazebo, no topics');
  await has(
    'gz topic -i -t /nothing',
    'No publishers on topic [/nothing]\nNo subscribers on topic [/nothing]',
  );
  await has(
    'gz model --list',
    'Service call to [/gazebo/worlds] timed out',
    'Command failed when trying to get the world name',
  );
  await has(
    'gz topic -t /cmd_vel -m gz.msgs.Foo -p "x: 1"',
    'Unable to create message of type[gz.msgs.Foo] with data[x: 1].',
  );
  await has(
    'gz topic -t /cmd_vel -m gz.msgs.Twist -p "linear: {y: abc}"',
    'gz.msgs.Twist: 1:13: Expected double, got: abc',
  );
  await has(
    'gz topic -t /cmd_vel -m gz.msgs.Twist -p "lin: {x: 1}"',
    '1:4: Message type "gz.msgs.Twist" has no field named "lin".',
  );
  await has(
    'gz topic -p "x: 1" -t /cmd_vel',
    '--pub requires --msgtype\nRun with --help for more information.',
  );
  await has(
    'gz msg -i gz.msgs.Twist',
    'message Twist {\n  .gz.msgs.Header header = 1;\n  .gz.msgs.Vector3d linear = 2;',
  );
  await has('gz sim -s nothing.sdf', 'Unable to find or download file nothing.sdf');
  const W = '/opt/ros/lyrical/share/kit_gazebo/worlds';
  for (const f of Object.keys(KIT_WORLDS)) await has(`gz sdf -k ${W}/${f}`, 'Valid.');
  await has(
    `sed "s#</world>##" ${W}/maze.sdf > b.sdf; gz sdf -k b.sdf`,
    'Error Code 1: Msg: Error parsing XML in file',
  );
  await has('ros2 pkg executables ros_gz_bridge', 'ros_gz_bridge parameter_bridge');
  await has(
    'ros2 run ros_gz_bridge parameter_bridge',
    'The ROS message type is followed by an @, [, or ] symbol where',
  );
  await has(
    'ros2 run ros_gz_bridge parameter_bridge /scan',
    'parameter_bridge [<topic@ROS2_type@Ign_type> ..]',
  );
  await has(
    'ros2 launch ros_gz_sim gz_sim.launch.py --show-args',
    "'gz_args':",
    'Arguments to be passed to Gazebo Sim',
  );
  await has(
    'ros2 interface show ros_gz_interfaces/srv/ControlWorld',
    'WorldControl world_control',
    'bool success',
  );
};

T.paused = async () => {
  const d = await desk();
  const log = await d.start(1, 'gz sim -v 3 empty.sdf');
  check(log().includes('[info] [gz.cc:407] Gazebo Sim Server v10.7.0'), 'the server says its version', log());
  check(
    (await d.say('gz topic -l')) ===
      '/clock\n/gazebo/resource_paths\n/stats\n/world/empty/clock\n/world/empty/dynamic_pose/info\n/world/empty/pose/info\n/world/empty/scene/deletion\n/world/empty/scene/info\n/world/empty/state\n/world/empty/stats\n/world/empty/light_config\n/world/empty/material_color\n',
    'gz topic -l prints the same list as the real one',
    await d.say('gz topic -l'),
  );
  check((await d.say('gz service -l')).split('\n').length === 46, 'the same 45 services as the real one');
  check(/paused: true/.test(await d.say('gz topic -e -t /stats -n 1')), 'it starts paused');
  const t0 = d.sys.gz.now;
  await d.run(2000);
  check(t0 === 0 && d.sys.gz.now === 0, 'paused time stands still');
  const ctl = (x) =>
    d.say(
      `gz service -s /world/empty/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 3000 --req '${x}'`,
    );
  check((await ctl('multi_step: 100')) === 'data: true\n\n', 'steps are accepted');
  check(
    Math.abs(d.sys.gz.now - 100) < 1e-6 && d.sys.gz.paused,
    'a hundred steps are 0.1 seconds',
    d.sys.gz.now,
  );
  await ctl('pause: false');
  check(!d.sys.gz.paused && d.sys.gz.now > 100, 'then it runs');
  check(
    (
      await d.say(
        "gz service -s /world/nope/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 2000 --req 'pause: false'",
      )
    ).includes('Service call timed out'),
    'a wrong world name times out',
  );
  // spawning
  const box =
    "<?xml version='1.0'?><sdf version='1.10'><model name='box_1'><link name='link'><collision name='c'><geometry><box><size>0.5 0.5 0.5</size></box></geometry></collision></link></model></sdf>";
  d.sys.fs.put('/tmp/box.sdf', box);
  const ok = 'Requesting list of world names.';
  let out = await d.say('ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 2 -z 0.5');
  check(out.includes(ok) && out.includes('Entity creation successful.'), 'create says it worked', out);
  out = await d.say('ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 2');
  check(out.includes('Entity creation successful.'), 'the second one claims the same, as in real life', out);
  check(
    log().includes(
      '[warning] [UserCommands.cc:1004] Entity named [crate] already exists and [allow_renaming] is false. Entity not spawned.',
    ),
    'and Gazebo knows better',
    log(),
  );
  await d.say('ros2 run ros_gz_sim create -file /tmp/box.sdf -name crate -x 3 -allow_renaming');
  await d.say('ros2 run ros_gz_sim create -file /tmp/nothing.sdf -name a');
  check(
    log().includes('Error Code 1: Msg: Error finding file [/tmp/nothing.sdf].'),
    'a file that is not there',
    log(),
  );
  await d.say("ros2 run ros_gz_sim create -string 'hello' -name c");
  check(log().includes('Unable to read SDF string: hello'), 'a text that is no model', log());
  check(
    (await d.say('gz model --list')) ===
      '\nRequesting state for world [empty]...\n\nAvailable models:\n    - ground_plane\n    - crate\n    - crate_0\n',
    'gz model --list',
  );
  out = await d.say('gz model -m crate -p');
  check(
    /\[2\.000000 0\.000000 0\.250000\]\n {4}\[0\.000000 0\.000000 0\.000000\]/.test(out),
    'the crate has fallen on the floor',
    out,
  );
  check(
    (await d.say('gz model -m nobody')).includes('No model named <nobody> was found'),
    'a model that is not there',
  );
  out = await d.say('timeout 8 ros2 run ros_gz_sim create -world nope -file /tmp/box.sdf -name b');
  check(
    out.includes('Waiting for service [/world/nope/create] to become available ...'),
    'a world that is not there',
    out,
  );
  out = await d.say('ros2 run ros_gz_sim remove --ros-args -p entity_name:=crate');
  check(out.includes('Entity removal successful.') && !d.sys.gz.bodies.has('crate'), 'remove', out);
  check(
    (
      await d.say(
        'gz service -s /world/empty/remove --reqtype gz.msgs.Entity --reptype gz.msgs.Boolean --timeout 3000 --req \'name: "crate_0" type: MODEL\'',
      )
    ).includes('data: true'),
    'remove by gz service',
  );
  check(d.sys.gz.bodies.size === 1, 'only the floor is left');
  // the same by a bridge for services
  const b = await d.start(
    2,
    'ros2 run ros_gz_bridge parameter_bridge /world/empty/control@ros_gz_interfaces/srv/ControlWorld /world/empty/create@ros_gz_interfaces/srv/SpawnEntity',
  );
  check(
    b().includes(
      'Creating ROS->GZ service bridge [/world/empty/control (ros_gz_interfaces/srv/ControlWorld -> /)]',
    ),
    'a service bridge',
    b(),
  );
  out = await d.say(
    'ros2 service call /world/empty/control ros_gz_interfaces/srv/ControlWorld "{world_control: {pause: true}}"',
  );
  check(out.includes('ControlWorld_Response(success=True)') && d.sys.gz.paused, 'pause from ROS 2', out);
  out = await d.say(
    'ros2 service call /world/empty/create ros_gz_interfaces/srv/SpawnEntity "{entity_factory: {name: z1, sdf_filename: /tmp/box.sdf, pose: {position: {x: 4.0}}}}"',
  );
  check(out.includes('success=True') && d.sys.gz.bodies.get('z1')?.at.x === 4, 'spawn from ROS 2', out);
  await d.stop(1);
  check(
    !d.sys.gz && (await d.say('gz topic -l')) === '',
    'after Ctrl+C everything is gone',
    await d.say('gz topic -l'),
  );
};

T.robot = async () => {
  const d = await desk();
  const log = await d.start(1, KIT, 6000);
  const out = log();
  for (const w of [
    '[gazebo-1]: process started with pid',
    '[create-3] [INFO]',
    'Entity creation successful.',
    'Creating GZ->ROS Bridge: [/scan (gz.msgs.LaserScan) -> /scan (sensor_msgs/msg/LaserScan)] (Lazy 0)',
    'Creating ROS->GZ Bridge: [/cmd_vel (geometry_msgs/msg/Twist) -> /cmd_vel (gz.msgs.Twist)] (Lazy 0)',
    'gz_frame_id], child of element[sensor], not defined in SDF',
  ])
    check(out.includes(w), `the launch file prints '${w}'`, out);
  check(
    (await d.say('ros2 topic list')) ===
      '/camera/image_raw\n/clock\n/cmd_vel\n/imu\n/joint_states\n/odom\n/parameter_events\n/robot_description\n/rosout\n/scan\n/tf\n/tf_static\n',
    'the topics in ROS 2',
    await d.say('ros2 topic list'),
  );
  const s = await d.say('ros2 topic echo /scan --once --no-arr');
  for (const w of [
    'frame_id: base_scan',
    'angle_max: 6.265699863433838',
    'angle_increment: 0.0174532',
    'range_min: 0.11999999731779099',
    'range_max: 8.0',
    "ranges: '<sequence type: float, length: 360>'",
  ])
    check(s.includes(w), `the scan has '${w}'`, s);
  check(
    /average rate: (9|10)\.\d/.test(await d.say('timeout 5 ros2 topic hz /scan')),
    'ten scans per second',
  );
  check(
    /Translation: \[-?0\.000, -?0\.000, 0\.180\]/.test(
      await d.say('timeout 4 ros2 run tf2_ros tf2_echo odom base_scan'),
    ),
    'the frames fit together',
  );
  // As measured in the real one: the crate goes to the wall, Kit stops behind it, and the wheels turn on.
  await d.say('ros2 topic pub -r 10 -t 90 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}" > /dev/null');
  const w = d.sys.gz;
  const near = (a, b, e = 0.03) => Math.abs(a - b) < e;
  check(
    near(w.bodies.get('crate_1').at.x, 2.75),
    'the crate stands at the wall',
    w.bodies.get('crate_1').at.x,
  );
  check(near(w.bodies.get('kit').at.x, 2.33), 'Kit stands behind it', w.bodies.get('kit').at.x);
  const odom = d.sys.gz.bodies.get('kit').systems[0].odom;
  check(odom.x > 2.55, 'odometry went on', odom.x);
  check((await d.say('gz model -m kit -p')).includes('- Name: kit'), 'gz model -m kit -p');
  await d.say('ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: -0.2}}"');
  await d.run(3000);
  check(
    w.bodies.get('kit').v.x < -0.15,
    'without a new command it drives on',
    JSON.stringify(w.bodies.get('kit').v),
  );
  await d.say('gz topic -t /cmd_vel -m gz.msgs.Twist -p "angular: {z: 1.0}"');
  await d.run(1000);
  check(near(w.bodies.get('kit').turn, 1, 0.05), 'gz topic drives it, too', w.bodies.get('kit').turn);
  const im = await d.say('ros2 topic echo /imu --once');
  check(
    /z: 1\.0|z: 0\.99/.test(im) && im.includes('z: 9.8') && im.includes('frame_id: imu_link'),
    'the IMU feels the turn',
    im,
  );
  const cam = await d.say('ros2 topic echo /camera/image_raw --once --no-arr');
  for (const x of ['height: 240', 'width: 320', 'encoding: rgb8', 'step: 960', 'length: 230400'])
    check(cam.includes(x), `the picture has '${x}'`, cam);
  const js = await d.say('ros2 topic echo /joint_states --once');
  check(js.includes('- wheel_left_joint') && js.includes('- wheel_right_joint'), 'the wheels turn', js);
  check(
    (await d.say('ros2 param get /robot_state_publisher use_sim_time')).includes('True'),
    'simulated time',
  );
};

T.bridge = async () => {
  const d = await desk();
  await d.start(1, 'gz sim -r /opt/ros/lyrical/share/kit_gazebo/worlds/arena.sdf');
  await d.say(
    'xacro /opt/ros/lyrical/share/kit_gazebo/urdf/kit.urdf.xacro > kit.urdf; ros2 run ros_gz_sim create -name kit -file kit.urdf',
  );
  check(!(await d.say('ros2 topic list')).includes('/scan'), 'without a bridge ROS 2 knows nothing');
  check((await d.say('gz topic -l')).includes('/scan/points'), 'but Gazebo does');
  const B = 'ros2 run ros_gz_bridge parameter_bridge';
  const scan = async () =>
    (await d.say('timeout 3 ros2 topic echo /scan --once --no-arr')).includes('range_max: 8.0');
  await d.start(2, `${B} /scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan`);
  check(await scan(), 'one way, from Gazebo to ROS 2');
  await d.start(2, `${B} /scan@sensor_msgs/msg/LaserScan]gz.msgs.LaserScan`);
  check(!(await scan()), 'the wrong way round nothing comes');
  check(
    /Publisher count: 0\nSubscription count: 1/.test(await d.say('ros2 topic info /scan')),
    'and ros2 topic info shows why',
  );
  await d.start(2, `${B} /scan@sensor_msgs/msg/LaserScan@gz.msgs.LaserScan`);
  check(await scan(), 'both ways');
  check(
    /Publisher count: 1\nSubscription count: 1/.test(await d.say('ros2 topic info /scan')),
    'both ways has both ends',
  );
  for (const [a, b] of [
    ['sensor_msgs/msg/LaserScan', 'gz.msgs.Laserscan'],
    ['sensor_msgs/msg/Laserscan', 'gz.msgs.LaserScan'],
    ['sensor_msgs/LaserScan', 'gz.msgs.LaserScan'],
    ['sensor_msgs/msg/LaserScan', 'gz.msgs.Image'],
  ]) {
    const o = await d.start(2, `${B} /scan@${a}[${b}`);
    check(
      o().includes(
        `Failed to create a bridge for topic [/scan] with ROS2 type [${a}] to topic [/scan] with Gazebo Transport type [${b}]: No template specialization for the pair`,
      ),
      `${a} and ${b} do not fit`,
      o(),
    );
  }
  await d.start(
    2,
    `${B} /scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan --ros-args -r /scan:=/lidar -p override_frame_id:=laser`,
  );
  check(
    (await d.say('timeout 3 ros2 topic echo /lidar --once --no-arr')).includes('frame_id: laser'),
    'another name and another frame',
  );
  const conf = async (name, text, ...want) => {
    if (text) d.sys.fs.put('/tmp/b.yaml', text);
    const o = await d.start(2, `${B} --ros-args -p config_file:=/tmp/${text ? 'b' : 'nothing'}.yaml`, 3500);
    for (const w of want) check(o().includes(w), `${name}: '${w}'`, o());
  };
  const one =
    '- ros_topic_name: /scan\n  gz_topic_name: /scan\n  ros_type_name: sensor_msgs/msg/LaserScan\n  gz_type_name: gz.msgs.LaserScan\n  direction: GZ_TO_ROS\n';
  await conf('a file', one, 'Creating GZ->ROS Bridge: [/scan');
  check(await scan(), 'a bridge from a file');
  await conf('no file', '', 'Could not parse config: failed to open file [/tmp/nothing.yaml]');
  await conf(
    'a wrong direction',
    one.replace('GZ_TO_ROS', 'GZ2ROS'),
    'Could not parse entry: invalid direction [GZ2ROS]',
  );
  await conf(
    'a missing type',
    one.replace(/ {2}gz_type_name.*\n/, ''),
    'both ros_type_name and gz_type_name must be set',
  );
  await conf('no list', one.replace('- ', '  '), 'Could not parse config: top level must be a YAML sequence');
};

T.traps = async () => {
  const d = await desk();
  const X = '/opt/ros/lyrical/share/kit_gazebo/urdf/kit.urdf.xacro';
  // a model without names of its own
  await d.start(1, 'gz sim -r /opt/ros/lyrical/share/kit_gazebo/worlds/arena.sdf');
  await d.say(
    `sed -E '/gz_frame_id|<topic>|odom_topic|tf_topic|<frame_id>|child_frame_id/d' ${X} > bare.xacro; xacro bare.xacro > bare.urdf; ros2 run ros_gz_sim create -name kit -file bare.urdf`,
  );
  const l = await d.say('gz topic -l');
  for (const t of [
    '/model/kit/cmd_vel',
    '/model/kit/odometry',
    '/model/kit/tf',
    '/world/arena/model/kit/joint_state',
    '/world/arena/model/kit/link/base_footprint/sensor/lidar/scan',
    '/world/arena/model/kit/link/base_footprint/sensor/camera/image',
    '/world/arena/model/kit/link/base_footprint/sensor/imu/imu',
  ])
    check(l.includes(`${t}\n`), `the long name ${t}`, l);
  const o = await d.say('gz topic -e -t /model/kit/odometry -n 1');
  check(o.includes('value: "kit/odom"') && o.includes('value: "kit/base_footprint"'), 'the long frames', o);
  await d.start(
    2,
    'ros2 run ros_gz_bridge parameter_bridge /world/arena/model/kit/link/base_footprint/sensor/lidar/scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan',
  );
  check(
    (
      await d.say(
        'ros2 topic echo /world/arena/model/kit/link/base_footprint/sensor/lidar/scan --once --no-arr',
      )
    ).includes('frame_id: kit/base_footprint/lidar'),
    'the frame of the scan is the famous wrong one',
  );
  await d.stop(2);
  await d.stop(1);
  // a world without the sensors system
  await d.start(1, 'gz sim -r empty.sdf');
  await d.say(`xacro ${X} > kit.urdf; ros2 run ros_gz_sim create -name kit -file kit.urdf`);
  const e = await d.say('gz topic -l');
  check(
    e.includes('/odom\n') && !e.includes('/scan') && !e.includes('/imu'),
    'no sensors system, no scan',
    e,
  );
  await d.stop(1);
  // wheels the wrong way round, a wrong radius, and a lidar that is blind near by
  const spin = async (from, to, twist) => {
    await d.start(1, 'gz sim -r empty.sdf');
    await d.say(
      `sed -E 's#${from}#${to}#' ${X} > v.xacro; xacro v.xacro > v.urdf; ros2 run ros_gz_sim create -name kit -file v.urdf`,
    );
    await d.say(`gz topic -t /cmd_vel -m gz.msgs.Twist -p "${twist}"`);
    await d.run(2000);
    const b = d.sys.gz.bodies.get('kit');
    const r = { turn: b.turn, x: b.at.x, v: Math.hypot(b.v.x, b.v.y), said: b.systems[0].odom };
    await d.stop(1);
    return r;
  };
  check((await spin('<topic>cmd_vel', '<topic>cmd_vel', 'angular: {z: 1}')).turn > 0.9, 'left is left');
  check(
    (
      await spin(
        '<left_joint>wheel_left_joint',
        '<left_joint>wheel_right_joint',
        'linear: {x: 0.2}, angular: {z: 1}',
      )
    ).turn === 0,
    'twice the same wheel cannot turn',
  );
  const r = await spin('<wheel_radius>..wheel_radius.', '<wheel_radius>0.1', 'linear: {x: 0.2}');
  check(
    Math.abs(r.v - 0.1) < 0.01 && Math.abs(r.said.v - 0.2) < 0.01,
    'a radius twice too large: half as fast, and the odometry does not know',
    JSON.stringify(r),
  );
  const back = await spin('<axis xyz=\"0 0 1\"', '<axis xyz=\"0 0 -1\"', 'linear: {x: 0.2}');
  check(
    back.x < -0.2 && back.said.v > 0.15,
    'an axis the other way round: backwards, and the odometry says forwards',
    JSON.stringify(back),
  );
  const air = await spin(
    '<collision><geometry><cylinder radius=\"..wheel_radius.\".*',
    '',
    'linear: {x: 0.2}',
  );
  check(air.v === 0 && air.said.v > 0.15, 'wheels that touch nothing turn in the air', JSON.stringify(air));
  // a box that is lower than the lidar
  d.sys.fs.put(
    '/tmp/low.sdf',
    "<sdf version='1.10'><model name='low'><static>true</static><link name='l'><collision name='c'><geometry><box><size>0.5 0.5 0.1</size></box></geometry></collision><visual name='v'><geometry><box><size>0.5 0.5 0.1</size></box></geometry></visual></link></model></sdf>",
  );
  await d.start(1, 'gz sim -r /opt/ros/lyrical/share/kit_gazebo/worlds/room.sdf');
  await d.say(
    `xacro ${X} > k.urdf; ros2 run ros_gz_sim create -name kit -file k.urdf; ros2 run ros_gz_sim create -file /tmp/low.sdf -x 0.8 -z 0.05`,
  );
  await d.run(500);
  const kit = d.sys.gz.robot;
  check(
    kit.sensors.find((x) => x.kind === 'gpu_lidar').last.ranges[0] > 1.2,
    'the lidar looks over a low box',
  );
  await d.say('gz topic -t /cmd_vel -m gz.msgs.Twist -p "linear: {x: 0.3}"');
  await d.run(4000);
  check(Math.abs(kit.at.x - 0.38) < 0.02, 'and Kit runs into it', kit.at.x);
  await d.stop(1);
  // plugins with a wrong name, each with the words of the real one
  const plugin = async (from, to) => {
    const log = await d.start(1, 'gz sim -r -v 2 empty.sdf');
    await d.say(
      `sed 's#${from}#${to}#' ${X} > v.xacro; xacro v.xacro > v.urdf; ros2 run ros_gz_sim create -name kit -file v.urdf`,
    );
    const out = log();
    const drives = !!d.sys.gz.robot;
    await d.stop(1);
    return { out, drives };
  };
  for (const [from, to, want] of [
    [
      'gz-sim-diff-drive-system',
      'gz-sim-diffdrive-system',
      '[error] [SystemLoader.cc:150] Failed to load system plugin [gz-sim-diffdrive-system] : Could not find shared library.',
    ],
    [
      'gz-sim-diff-drive-system',
      'libignition-gazebo-diff-drive-system.so',
      'Failed to load system plugin [libignition-gazebo-diff-drive-system.so] : Could not find shared library.',
    ],
    [
      'gz::sim::systems::DiffDrive',
      'gz::sim::systems::Diffdrive',
      '(Reason: library does not contain requested plugin)',
    ],
    [
      'gz-sim-diff-drive-system',
      'gz-sim-mecanum-drive-system',
      'The Gazebo of this page does not have the plugin [gz-sim-mecanum-drive-system]. The real one does.',
    ],
  ]) {
    const { out, drives } = await plugin(from, to);
    check(out.includes(want) && !drives, `a plugin called ${to}`, out);
  }
  const j = await plugin('<left_joint>wheel_left_joint', '<left_joint>left_wheel_joint');
  check(
    j.out.includes(
      '[warning] [DiffDrive.cc:421] Failed to find left joint [left_wheel_joint] for model [kit]',
    ),
    'a joint with a wrong name',
    j.out,
  );
};

T.server = async () => {
  const d = await desk();
  await d.start(1, 'ros2 launch ros_gz_sim gz_server.launch.py world_sdf_file:=empty.sdf', 4000);
  const S = (name, type, req) =>
    d.say(`ros2 service call /gzserver/${name} simulation_interfaces/srv/${type} "${req}"`);
  let out = await S('get_simulation_state', 'GetSimulationState', '{}');
  check(
    out.includes(
      "GetSimulationState_Response(state=simulation_interfaces.msg.SimulationState(state=1), result=simulation_interfaces.msg.Result(result=1, error_message=''))",
    ),
    'the state, word for word',
    out,
  );
  out = await S('get_entities', 'GetEntities', '{}');
  check(out.includes("entities=['ground_plane']"), 'the entities', out);
  d.sys.fs.put(
    '/tmp/box.sdf',
    "<sdf version='1.10'><model name='b'><link name='l'><collision name='c'><geometry><box><size>1 1 1</size></box></geometry></collision></link></model></sdf>",
  );
  out = await S(
    'spawn_entity',
    'SpawnEntity',
    "{name: 'my_box', entity_resource: {uri: '/tmp/box.sdf'}, initial_pose: {pose: {position: {x: 2.0}}}}",
  );
  check(out.includes('result=1') && d.sys.gz.bodies.get('my_box')?.at.x === 2, 'spawn_entity', out);
  out = await S('spawn_entity', 'SpawnEntity', "{name: 'my_box', entity_resource: {uri: '/tmp/box.sdf'}}");
  check(out.includes('result=101'), 'the same name again', out);
  await S('set_simulation_state', 'SetSimulationState', '{state: {state: 2}}');
  check(d.sys.gz.paused, 'paused');
  const t = d.sys.gz.now;
  await S('step_simulation', 'StepSimulation', '{steps: 50}');
  check(Math.abs(d.sys.gz.now - t - 50) < 1e-6, 'fifty steps', d.sys.gz.now - t);
  out = await S('delete_entity', 'DeleteEntity', "{entity: 'my_box'}");
  check(out.includes('result=1') && !d.sys.gz.bodies.has('my_box'), 'delete_entity', out);
};

T.maze = async () => {
  // There is a way out of the maze for a robot with a radius of 17 cm.
  const { world } = readSdf(KIT_WORLDS['maze.sdf']);
  const boxes = world.models[1].links.map((l) => {
    const [a, b] = l.collisions[0].shape.size;
    return [l.at.t.x - a / 2, l.at.t.y - b / 2, l.at.t.x + a / 2, l.at.t.y + b / 2];
  });
  const free = (x, y) =>
    boxes.every((b) => Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3])) > 0.25);
  const seen = new Set(['0,0']);
  let todo = [[0, 0, 0]];
  let out = null;
  while (todo.length && !out) {
    const next = [];
    for (const [x, y, k] of todo) {
      if (x > 33) out = k / 10;
      for (const [a, b] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const key = `${x + a},${y + b}`;
        if (seen.has(key) || !free((x + a) / 10, (y + b) / 10)) continue;
        seen.add(key);
        next.push([x + a, y + b, k + 1]);
      }
    }
    todo = next;
  }
  check(out > 8, 'the maze has a way out, and a long one', out);
  console.log(`     the way out of the maze is ${out} m long`);
};

for (const [k, f] of Object.entries(T)) {
  if (word && word !== k) continue;
  const t0 = performance.now();
  const before = bad;
  try {
    await f();
  } catch (e) {
    check(false, `${k} broke`, e.stack);
  }
  console.log(`${bad > before ? 'FAIL' : 'ok  '} ${k} (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
}
console.log(`\n${n - bad} of ${n} checks pass`);
process.exit(bad ? 1 : 0);
