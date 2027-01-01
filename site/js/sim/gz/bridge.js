// ros_gz_bridge: one node with a foot on each side. Without it, nothing crosses between Gazebo and ROS 2.
import { rosContext } from '../../engine/machine.js';
import { YamlError, parseYaml } from '../../engine/yaml.js';
import { transportOf, typeOf } from './transport.js';

const V3 = (v) => ({ x: v?.x || 0, y: v?.y || 0, z: v?.z || 0 });
const Q4 = (q) => ({ x: q?.x || 0, y: q?.y || 0, z: q?.z || 0, w: q ? (q.w ?? 0) : 1 });
const poseTo = (p) => ({ position: V3(p?.position), orientation: Q4(p?.orientation) });
const twistTo = (t) => ({ linear: V3(t?.linear), angular: V3(t?.angular) });
const key = (h, k) => (h?.data?.find((d) => d.key === k)?.value?.[0] || '').replace(/::/g, '/');
const stampTo = (t) => ({ sec: Number(t?.sec || 0), nanosec: Number(t?.nsec || 0) });
const stampFrom = (t) => ({ sec: t?.sec || 0, nsec: t?.nanosec || 0 });
const headTo = (h, frame) => ({ stamp: stampTo(h?.stamp), frame_id: frame ?? key(h, 'frame_id') });
const headFrom = (h, more = {}) => ({
  stamp: stampFrom(h?.stamp),
  data: Object.entries({ frame_id: h?.frame_id || '', ...more }).map(([k, v]) => ({ key: k, value: [v] })),
});
const tfTo = (p) => ({
  header: headTo(p.header),
  child_frame_id: key(p.header, 'child_frame_id') || (p.name || '').replace(/::/g, '/'),
  transform: { translation: V3(p.position), rotation: Q4(p.orientation) },
});
const plain = [(m) => ({ data: m.data ?? false }), (m) => ({ data: m.data })];
const value = (d) => [(m) => ({ data: m.data ?? d }), (m) => ({ data: m.data })];

// ROS 2 type, Gazebo type, and how one becomes the other.
const PAIRS = [
  [
    'rosgraph_msgs/msg/Clock',
    'Clock',
    (m) => ({ clock: stampTo(m.sim) }),
    (m) => ({ sim: stampFrom(m.clock) }),
  ],
  ['geometry_msgs/msg/Twist', 'Twist', twistTo, twistTo],
  [
    'geometry_msgs/msg/TwistStamped',
    'Twist',
    (m) => ({ header: headTo(m.header), twist: twistTo(m) }),
    (m) => ({ header: headFrom(m.header), ...twistTo(m.twist) }),
  ],
  [
    'nav_msgs/msg/Odometry',
    'Odometry',
    (m) => ({
      header: headTo(m.header),
      child_frame_id: key(m.header, 'child_frame_id'),
      pose: { pose: poseTo(m.pose), covariance: new Array(36).fill(0) },
      twist: { twist: twistTo(m.twist), covariance: new Array(36).fill(0) },
    }),
    (m) => ({
      header: headFrom(m.header, { child_frame_id: m.child_frame_id }),
      pose: poseTo(m.pose.pose),
      twist: twistTo(m.twist.twist),
    }),
  ],
  [
    'tf2_msgs/msg/TFMessage',
    'Pose_V',
    (m) => ({ transforms: (m.pose || []).map(tfTo) }),
    (m) => ({
      pose: m.transforms.map((t) => ({
        header: headFrom(t.header, { child_frame_id: t.child_frame_id }),
        name: t.child_frame_id,
        position: V3(t.transform.translation),
        orientation: Q4(t.transform.rotation),
      })),
    }),
  ],
  [
    'sensor_msgs/msg/JointState',
    'Model',
    (m) => ({
      header: headTo(m.header),
      name: (m.joint || []).map((j) => j.name),
      position: (m.joint || []).map((j) => j.axis1?.position || 0),
      velocity: (m.joint || []).map((j) => j.axis1?.velocity || 0),
      effort: (m.joint || []).map((j) => j.axis1?.force || 0),
    }),
    (m) => ({
      header: headFrom(m.header),
      joint: m.name.map((name, i) => ({
        name,
        axis1: { position: m.position[i] || 0, velocity: m.velocity[i] || 0 },
      })),
    }),
  ],
  [
    'sensor_msgs/msg/LaserScan',
    'LaserScan',
    (m) => ({
      header: headTo(m.header, (m.frame || '').replace(/::/g, '/')),
      angle_min: Math.fround(m.angle_min || 0),
      angle_max: Math.fround(m.angle_max || 0),
      angle_increment: Math.fround(m.angle_step || 0),
      time_increment: 0,
      scan_time: 0,
      range_min: Math.fround(m.range_min || 0),
      range_max: Math.fround(m.range_max || 0),
      ranges: (m.ranges || []).map(Math.fround),
      intensities: (m.intensities || []).map(Math.fround),
    }),
    (m) => ({
      header: headFrom(m.header),
      frame: m.header.frame_id,
      angle_min: m.angle_min,
      angle_max: m.angle_max,
      angle_step: m.angle_increment,
      range_min: m.range_min,
      range_max: m.range_max,
      count: m.ranges.length,
      vertical_count: 1,
      ranges: [...m.ranges],
      intensities: [...m.intensities],
    }),
  ],
  [
    'sensor_msgs/msg/Imu',
    'IMU',
    (m) => ({
      header: headTo(m.header),
      orientation: Q4(m.orientation),
      orientation_covariance: new Array(9).fill(0),
      angular_velocity: V3(m.angular_velocity),
      angular_velocity_covariance: new Array(9).fill(0),
      linear_acceleration: V3(m.linear_acceleration),
      linear_acceleration_covariance: new Array(9).fill(0),
    }),
    (m) => ({
      header: headFrom(m.header),
      orientation: Q4(m.orientation),
      angular_velocity: V3(m.angular_velocity),
      linear_acceleration: V3(m.linear_acceleration),
    }),
  ],
  [
    'sensor_msgs/msg/Image',
    'Image',
    (m) => ({
      header: headTo(m.header),
      height: m.height || 0,
      width: m.width || 0,
      encoding: 'rgb8',
      is_bigendian: 0,
      step: m.step || 0,
      data: m.data || new Uint8Array(0),
    }),
    (m) => ({
      header: headFrom(m.header),
      width: m.width,
      height: m.height,
      step: m.step,
      data: Uint8Array.from(m.data),
      pixel_format_type: 3,
    }),
  ],
  [
    'geometry_msgs/msg/PoseArray',
    'Pose_V',
    (m) => ({ header: headTo(m.header), poses: (m.pose || []).map(poseTo) }),
    (m) => ({ header: headFrom(m.header), pose: m.poses.map(poseTo) }),
  ],
  [
    'geometry_msgs/msg/PoseStamped',
    'Pose',
    (m) => ({ header: headTo(m.header), pose: poseTo(m) }),
    (m) => ({ header: headFrom(m.header), ...poseTo(m.pose) }),
  ],
  ['geometry_msgs/msg/Pose', 'Pose', poseTo, poseTo],
  ['geometry_msgs/msg/Vector3', 'Vector3d', V3, V3],
  ['geometry_msgs/msg/Point', 'Vector3d', V3, V3],
  ['geometry_msgs/msg/Quaternion', 'Quaternion', Q4, Q4],
  ['std_msgs/msg/String', 'StringMsg', ...value('')],
  ['std_msgs/msg/Bool', 'Boolean', ...plain],
  ['std_msgs/msg/Float64', 'Double', ...value(0)],
  ['std_msgs/msg/Float32', 'Float', ...value(0)],
  ['std_msgs/msg/Int32', 'Int32', ...value(0)],
  ['std_msgs/msg/Empty', 'Empty', () => ({}), () => ({})],
];
// Everything else that the real bridge knows. Here it says honestly that it does not.
const REST =
  'actuator_msgs/msg/Actuators builtin_interfaces/msg/Time geometry_msgs/msg/PoseWithCovariance geometry_msgs/msg/PoseWithCovarianceStamped geometry_msgs/msg/Transform geometry_msgs/msg/TransformStamped geometry_msgs/msg/TwistWithCovariance geometry_msgs/msg/TwistWithCovarianceStamped geometry_msgs/msg/Wrench geometry_msgs/msg/WrenchStamped gps_msgs/msg/GPSFix rcl_interfaces/msg/ParameterValue sensor_msgs/msg/BatteryState sensor_msgs/msg/CameraInfo sensor_msgs/msg/FluidPressure sensor_msgs/msg/Joy sensor_msgs/msg/MagneticField sensor_msgs/msg/NavSatFix sensor_msgs/msg/PointCloud2 sensor_msgs/msg/Range std_msgs/msg/ColorRGBA std_msgs/msg/Header std_msgs/msg/UInt32 trajectory_msgs/msg/JointTrajectory'.split(
    ' ',
  );
const SERVICES = {
  'ros_gz_interfaces/srv/ControlWorld': [
    'WorldControl',
    (r) => ({
      ...r.world_control,
      reset: r.world_control.reset,
      run_to_sim_time: stampFrom(r.world_control.run_to_sim_time),
    }),
  ],
  'ros_gz_interfaces/srv/SpawnEntity': [
    'EntityFactory',
    (r) => ({ ...r.entity_factory, pose: poseTo(r.entity_factory.pose) }),
  ],
  'ros_gz_interfaces/srv/DeleteEntity': ['Entity', (r) => ({ ...r.entity })],
  'ros_gz_interfaces/srv/SetEntityPose': [
    'Pose',
    (r) => ({ name: r.entity.name, id: r.entity.id, ...poseTo(r.pose) }),
  ],
};

const USAGE = `Bridge a collection of ROS2 and Gazebo Transport topics and services.

  parameter_bridge [<topic@ROS2_type@Ign_type> ..]  [<service@ROS2_srv_type[@Ign_req_type@Ign_rep_type]> ..]

Topics: The first @ symbol delimits the topic name from the message types.
Following the first @ symbol is the ROS message type.
The ROS message type is followed by an @, [, or ] symbol where
    @  == a bidirectional bridge, 
    [  == a bridge from Gazebo to ROS,
    ]  == a bridge from ROS to Gazebo.
Following the direction symbol is the Gazebo Transport message type.

Services: The first @ symbol delimits the service name from the types.
Following the first @ symbol is the ROS service type.
Optionally, you can include the Gazebo request and response type
separated by the @ symbol.
It is only supported to expose Gazebo services as ROS services, i.e.
the ROS service will forward request to the Gazebo service and then forward
the response back to the ROS client.

A bidirectional bridge example:
    parameter_bridge /chatter@std_msgs/String@gz.msgs.StringMsg

A bridge from Gazebo to ROS example:
    parameter_bridge /chatter@std_msgs/String[gz.msgs.StringMsg

A bridge from ROS to Gazebo example:
    parameter_bridge /chatter@std_msgs/String]gz.msgs.StringMsg
A service bridge:
    parameter_bridge /world/default/control@ros_gz_interfaces/srv/ControlWorld
Or equivalently:
    parameter_bridge /world/default/control@ros_gz_interfaces/srv/ControlWorld@gz.msgs.WorldControl@gz.msgs.Boolean
`;
const WAYS = { '@': 'BIDIRECTIONAL', '[': 'GZ_TO_ROS', ']': 'ROS_TO_GZ' };
/** One word of the command line. Returns nothing when it cannot be read. */
export function readWord(word) {
  let i = word.indexOf('@');
  if (i <= 0) return null;
  const name = word.slice(0, i);
  const rest = word.slice(i + 1);
  // As in the real one: first it looks for @, then for [, and for ] at last.
  let way = null;
  for (const c of ['@', '[', ']']) {
    i = rest.indexOf(c);
    if (i > 0) {
      way = c;
      break;
    }
  }
  const ros = way ? rest.slice(0, i) : rest;
  const gz = way ? rest.slice(i + 1) : '';
  if (ros.includes('/srv/')) {
    if (way && way !== '@') return null;
    const [req, rep] = gz.split('@');
    return way && (!req || !rep) ? null : { service: name, ros_type: ros, req: req || '', rep: rep || '' };
  }
  if (!gz || gz.includes('@')) return null;
  return { ros: name, gz: name, ros_type: ros, gz_type: gz, way: WAYS[way] };
}
const QOS = {
  CLOCK: { reliability: 'best_effort', depth: 1 },
  SENSOR_DATA: 'sensor',
  PARAMETERS: 'params',
  SERVICES: 10,
  SYSTEM_DEFAULT: 10,
  BEST_AVAILABLE: 10,
};

export const parameterBridge = (p) => bridge(p, true);
export const bridgeNode = (p) => bridge(p, false);
async function bridge(p, tell) {
  const c = rosContext(p);
  const { sys } = p;
  const { args } = c;
  if (p.argv.length < 2 && tell) {
    p.line(USAGE);
    return 255;
  }
  const words = args.map(readWord);
  if (words.includes(null)) {
    p.line(USAGE);
    return 255;
  }
  const n = c.node('ros_gz_bridge');
  const beat = n.declare('subscription_heartbeat', { t: 'integer', v: 1000 });
  const file = n.declare('config_file', { t: 'string', v: '' });
  const lazy = n.declare('lazy', { t: 'bool', v: false });
  const expand = n.declare('expand_gz_topic_names', { t: 'bool', v: false });
  const wall = n.declare('override_timestamps_with_wall_time', { t: 'bool', v: false });
  const frame = n.declare('override_frame_id', { t: 'string', v: '' });
  const names = n.declare('bridge_names', { t: 'string_array', v: [] }) || [];
  const net = transportOf(p);
  const told = new Set();
  const once = (from, to) => {
    if (told.has(from + to)) return;
    told.add(from + to);
    n.log('info', `Passing message from ${from} to ${to} (showing msg only once per type)`);
  };
  const say = (who, text) => {
    p.err(`[ERROR] [${sys.tstamp()}] [${who}]: ${text}\n`);
  };

  let open = 0;
  const join = (b) => {
    const pair = PAIRS.find(([r, g]) => r === b.ros_type && `gz.msgs.${g}` === b.gz_type);
    const gzName = expand ? n.resolve(b.gz) : b.gz.startsWith('/') ? b.gz : `/${b.gz}`;
    const idle = b.lazy ?? lazy;
    const text = {
      GZ_TO_ROS: `Creating GZ->ROS Bridge: [${b.gz} (${b.gz_type}) -> ${b.ros} (${b.ros_type})] (Lazy ${Number(idle)})`,
      ROS_TO_GZ: `Creating ROS->GZ Bridge: [${b.ros} (${b.ros_type}) -> ${b.gz} (${b.gz_type})] (Lazy ${Number(idle)})`,
    };
    const ways = b.way === 'BIDIRECTIONAL' ? ['GZ_TO_ROS', 'ROS_TO_GZ'] : [b.way];
    for (const way of ways) {
      n.log('info', text[way]);
      if (!pair) {
        const real = REST.includes(b.ros_type) && /^gz\.msgs\.\w+$/.test(b.gz_type);
        n.log(
          'warn',
          `Failed to create a bridge for topic [${b.ros}] with ROS2 type [${b.ros_type}] to topic [${b.gz}] with Gazebo Transport type [${b.gz_type}]: ${real ? 'The bridge of this page does not know this pair. The real one may.' : 'No template specialization for the pair'}`,
        );
        return;
      }
      open++;
      const [, gz, toRos, toGz] = pair;
      if (way === 'GZ_TO_ROS') {
        const pub = n.pub(b.ros, b.ros_type, b.qos ?? 10);
        p.defer(
          net.subscribe(
            gzName,
            gz,
            (m) => {
              if (!p.alive || p.held || (idle && !pub.matched.size)) return;
              const r = toRos(m);
              if (r.header) {
                if (b.frame || frame) r.header.frame_id = b.frame || frame;
                if (wall) r.header.stamp = sys.sched.stamp();
              }
              pub.publish(r);
            },
            n,
          ),
        );
      } else {
        const out = net.advertise(gzName, gz, n);
        p.defer(() => out.stop());
        n.sub(
          b.ros,
          b.ros_type,
          (m, info) => {
            if (info?.pub?.node === n) return;
            once(`ROS ${b.ros_type}`, `Gazebo ${b.gz_type}`);
            out.publish(toGz(m));
          },
          b.qos ?? 10,
        );
      }
    }
  };
  const serve = (b) => {
    n.log('info', `Creating ROS->GZ service bridge [${b.service} (${b.ros_type} -> ${b.req}/${b.rep})]`);
    const s = SERVICES[b.ros_type];
    if (!s || (b.req && b.req !== `gz.msgs.${s[0]}`)) {
      n.log(
        'warn',
        `Failed to create a bridge for service [${b.service}] with ROS2 type [${b.ros_type}]  and Gazebo types [${b.req}/${b.rep}]: No template specialization for the specified service type`,
      );
      return;
    }
    open++;
    n.serve(b.service, b.ros_type, (r, done) => {
      const gz = net.services.get(b.service);
      if (!gz) return; // nobody answers, and the caller waits
      gz.run(s[1](r), (ok) => done({ success: !!ok.data }));
    });
  };

  // ---- the file ----
  const list = [];
  const entry = (e) => {
    const bad = (t) => say('BridgeConfig', `Could not parse entry: ${t}`);
    if (!e || typeof e !== 'object' || Array.isArray(e)) return bad('entry must be a YAML map');
    const s = (k) => (e[k] === undefined || e[k] === null ? '' : String(e[k]));
    for (const k of ['ros_topic_name', 'gz_topic_name'])
      if (s('topic_name') && s(k)) return bad(`topic_name and ${k} are mutually exclusive`);
    if (s('service_name')) {
      if (!s('gz_req_type_name') || !s('gz_rep_type_name'))
        return bad('both gz_req_type_name and gz_rep_type_name must be set');
      return list.push({
        service: s('service_name'),
        ros_type: s('ros_type_name'),
        req: s('gz_req_type_name'),
        rep: s('gz_rep_type_name'),
      });
    }
    if (!s('ros_type_name') || !s('gz_type_name'))
      return bad('both ros_type_name and gz_type_name must be set');
    const way = s('direction') || 'BIDIRECTIONAL';
    if (!Object.values(WAYS).includes(way)) return bad(`invalid direction [${way}]`);
    if (s('qos_profile') && !(s('qos_profile') in QOS))
      return bad(`Invalid QoS profile '${s('qos_profile')}'`);
    const one = s('topic_name') || s('ros_topic_name') || s('gz_topic_name');
    return list.push({
      ros: s('ros_topic_name') || one,
      gz: s('gz_topic_name') || one,
      ros_type: s('ros_type_name'),
      gz_type: s('gz_type_name'),
      way,
      frame: s('frame_id'),
      lazy: e.lazy === undefined ? undefined : !!e.lazy,
      qos: s('qos_profile') ? QOS[s('qos_profile')] : Number(e.publisher_queue) || undefined,
    });
  };
  const read = () => {
    list.length = 0;
    const path = p.fs.abs(file, p.cwd);
    const text = p.fs.isFile(path) ? p.fs.read(path) : null;
    if (text === null) say('readFromYamlFile', `Could not parse config: failed to open file [${file}]`);
    else if (!text) say('readFromYamlFile', `Could not parse config: file empty [${file}]`);
    else {
      let doc;
      try {
        doc = parseYaml(text);
      } catch (e) {
        if (!(e instanceof YamlError)) throw e;
        p.err(
          `terminate called after throwing an instance of 'YAML::ParserException'\n  what():  yaml-cpp: error at ${/line \d+(, column \d+)?/.exec(e.message)?.[0] || 'line 1'}: ${e.message}\n[ros2run]: Aborted\n`,
        );
        return 250;
      }
      if (!Array.isArray(doc))
        say('readFromYaml', 'Could not parse config: top level must be a YAML sequence');
      else doc.forEach(entry);
    }
    return 0;
  };
  for (const k of names) {
    const get = (x) => n.declare(`bridges.${k}.${x}`, { t: 'string', v: '' });
    const e = Object.fromEntries(
      [
        'ros_topic_name',
        'gz_topic_name',
        'ros_type_name',
        'gz_type_name',
        'direction',
        'qos_profile',
        'frame_id',
        'service_name',
        'gz_req_type_name',
        'gz_rep_type_name',
      ].map((x) => [x, get(x)]),
    );
    entry(Object.fromEntries(Object.entries(e).filter(([, v]) => v !== '')));
  }
  const own = list.splice(0);
  for (const b of words) (b.service ? serve : join)(b);
  // The file comes with the first heartbeat, and only when the command line has opened nothing. If nothing
  // comes of it, the node reads it again with every beat. So a repaired file works without a new start.
  let end = null;
  const beats = () => {
    if (open || end !== null) return;
    if (file) {
      const code = read();
      if (code) {
        end = code;
        p.die(code);
        return;
      }
    }
    for (const b of [...list, ...own]) (b.service ? serve : join)(b);
  };
  p.every(beat, beats);
  return p.forever();
}
/** For the page: which bridges are open right now, from the nodes that run. */
export const KNOWN = PAIRS.map(([r, g]) => [r, `gz.msgs.${g}`]);
export const isPair = (ros, gz) => !!typeOf(gz) && KNOWN.some(([a, b]) => a === ros && b === gz);
