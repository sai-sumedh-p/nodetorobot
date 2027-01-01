// Kit, the robot: a differential-drive base with a lidar, an IMU, wheel
// encoders and a battery. Odometry drifts a little, as it does in life.
import { rosContext, friendly } from '../engine/machine.js';
import { clamp, normAngle, rng, tf2d, yawQuat } from '../engine/util.js';
import { tfStamped } from '../engine/tf.js';
import { makeLifecycle } from '../engine/packages.js';
import { WORLDS, boxDist, raycast } from './world.js';

export const RADIUS = 0.18;
const BASE = 0.26; // wheel separation
const WHEEL = 0.05; // wheel radius

export class Robot {
  constructor(sys, { world = 'depot', x = 0, y = 0, yaw = 0, drift = 0.012 } = {}) {
    const w = WORLDS[world];
    this.sys = sys;
    this.world = { ...w, boxes: w.boxes.map((b) => [...b]) };
    this.x = x;
    this.y = y;
    this.yaw = yaw;
    this.v = 0;
    this.w = 0;
    this.cv = 0;
    this.cw = 0;
    this.last = -1e9;
    this.odom = { x: 0, y: 0, yaw: 0 };
    this.start = { x, y, yaw };
    this.wheels = [0, 0];
    this.bumps = 0;
    this.touching = false;
    this.dist = 0;
    this.volts = 12.4;
    this.drift = drift;
    this.rand = rng(11);
    this.ranges = [];
    this.trail = [[x, y]];
    this.arm = null;
    this.estop = false;
    sys.robot = this;
    sys.emit('world');
  }

  drive(v, w) {
    this.cv = clamp(Number.isFinite(v) ? v : 0, -0.6, 0.6);
    this.cw = clamp(Number.isFinite(w) ? w : 0, -2.5, 2.5);
    this.last = this.sys.sched.now;
  }

  free(x, y) {
    return this.world.boxes.every((b) => boxDist(b, x, y) >= RADIUS);
  }

  step(dt) {
    if (this.sys.sched.now - this.last > 600 || this.estop) {
      this.cv = 0;
      this.cw = 0;
    }
    this.v += clamp(this.cv - this.v, -1.6 * dt, 1.6 * dt);
    this.w += clamp(this.cw - this.w, -7 * dt, 7 * dt);
    const yaw = normAngle(this.yaw + this.w * dt);
    const mid = this.yaw + (this.w * dt) / 2;
    const nx = this.x + Math.cos(mid) * this.v * dt;
    const ny = this.y + Math.sin(mid) * this.v * dt;
    let moved = this.v * dt;
    if (this.free(nx, ny)) {
      this.x = nx;
      this.y = ny;
      this.touching = false;
    } else {
      if (!this.touching) {
        this.bumps++;
        this.sys.emit('bump', this);
      }
      this.touching = true;
      if (this.free(nx, this.y)) this.x = nx;
      else if (this.free(this.x, ny)) this.y = ny;
      this.v *= 0.4;
      moved *= 0.9; // wheels keep turning against the wall
    }
    this.yaw = yaw;
    this.dist += Math.abs(moved);
    const n = this.drift;
    // Odometry counts turns of the wheels. How far a turn goes, it only believes.
    const k = (this.wheelRadius ?? WHEEL) / WHEEL;
    const om = (this.w * dt * (1 + n * 0.9) + moved * n * 0.35) * k;
    const od = moved * (1 + n) * k;
    this.odom.x += Math.cos(this.odom.yaw + om / 2) * od;
    this.odom.y += Math.sin(this.odom.yaw + om / 2) * od;
    this.odom.yaw = normAngle(this.odom.yaw + om);
    this.wheels[0] += (moved - (this.w * dt * BASE) / 2) / WHEEL;
    this.wheels[1] += (moved + (this.w * dt * BASE) / 2) / WHEEL;
    this.volts = Math.max(9.6, this.volts - dt * (0.00004 + Math.abs(this.v) * 0.0004));
    const t = this.trail.at(-1);
    if (Math.hypot(t[0] - this.x, t[1] - this.y) > 0.05) {
      this.trail.push([this.x, this.y]);
      if (this.trail.length > 4000) this.trail.shift();
    }
  }

  // Ranges as the sensor sees them. mount is the lidar's true yaw on the robot.
  scan(n = 180, max = 6, mount = 0) {
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const d = raycast(this.world.boxes, this.x, this.y, this.yaw + mount + (i * 2 * Math.PI) / n, max);
      out[i] = d > max ? Infinity : Math.max(0.12, d + this.rand.gauss() * 0.006);
    }
    this.ranges = out;
    return out;
  }

  remove() {
    if (this.sys.robot === this) this.sys.robot = null;
    this.sys.emit('world');
  }
}

const cov = (a, b) => {
  const c = new Array(36).fill(0);
  c[0] = a;
  c[7] = a;
  c[35] = b;
  return c;
};

// Publishes the base's topics. Used by the simulator and by the "real" driver.
export function baseTopics(n, robot, o = {}) {
  const { sys } = n;
  const odomFrame = o.odomFrame || 'odom';
  const base = o.baseFrame || 'base_footprint';
  const odom = n.pub('odom', 'nav_msgs/msg/Odometry', 10);
  const tf = o.tf === false ? null : n.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
  const js = n.pub('joint_states', 'sensor_msgs/msg/JointState', 10);
  const stamp = () => sys.sched.stamp(o.clock ? o.clock() : undefined);
  n.sub(o.cmd || 'cmd_vel', 'geometry_msgs/msg/Twist', (m) => robot.drive(m.linear.x, m.angular.z), 10);
  n.timer(20, () => robot.step(0.02));
  n.timer(40, () => {
    const p = robot.odom;
    const s = stamp();
    odom.publish({
      header: { stamp: s, frame_id: odomFrame },
      child_frame_id: base,
      pose: {
        pose: { position: { x: p.x, y: p.y, z: 0 }, orientation: yawQuat(p.yaw) },
        covariance: cov(1e-3, 3e-2),
      },
      twist: {
        twist: { linear: { x: robot.v, y: 0, z: 0 }, angular: { x: 0, y: 0, z: robot.w } },
        covariance: cov(1e-3, 3e-2),
      },
    });
    tf?.publish({ transforms: [tfStamped(sys, odomFrame, base, tf2d(p.x, p.y, p.yaw), s)] });
    js.publish({
      header: { stamp: s, frame_id: '' },
      name: ['wheel_left_joint', 'wheel_right_joint'],
      position: [...robot.wheels],
      velocity: [(robot.v - (robot.w * BASE) / 2) / WHEEL, (robot.v + (robot.w * BASE) / 2) / WHEEL],
      effort: [],
    });
  });
}

export function lidarTopic(
  n,
  robot,
  {
    topic = 'scan',
    frame = 'base_scan',
    qos = 'sensor',
    hz = 10,
    mount = 0,
    beams = 180,
    clock,
    active = () => true,
  } = {},
) {
  const pub = n.pub(topic, 'sensor_msgs/msg/LaserScan', qos);
  const step = (2 * Math.PI) / beams;
  n.timer(1000 / hz, () => {
    if (!active()) return;
    const r = robot.scan(beams, 6, mount);
    pub.publish({
      header: { stamp: n.sys.sched.stamp(clock ? clock() : undefined), frame_id: frame },
      angle_min: 0,
      angle_max: Math.fround(2 * Math.PI - step),
      angle_increment: Math.fround(step),
      time_increment: 0,
      scan_time: Math.fround(1 / hz),
      range_min: Math.fround(0.12),
      range_max: 6,
      ranges: r.map(Math.fround),
      intensities: [],
    });
  });
  return pub;
}

// The simulator node. Simulated time starts at zero, like Gazebo's.
export async function simNode(p) {
  const { sys } = p;
  const c = rosContext(p);
  const n = c.node('kit_sim');
  const world = n.declare('world', { t: 'string', v: 'depot' });
  const x = n.declare('x', { t: 'double', v: 0 });
  const y = n.declare('y', { t: 'double', v: 0 });
  const yaw = n.declare('yaw', { t: 'double', v: 0 });
  const frame = n.declare('laser_frame', { t: 'string', v: 'base_scan' });
  if (!WORLDS[world])
    throw friendly(
      `[ERROR] [kit_sim]: Unable to find world '${world}'. Available: ${Object.keys(WORLDS).join(', ')}`,
    );
  if (sys.robot) throw friendly('[ERROR] [kit_sim]: Another simulation is already running.');
  const robot = new Robot(sys, { world, x, y, yaw });
  p.defer(() => robot.remove());
  const t0 = sys.sched.now;
  const clock = () => sys.sched.now - t0;
  const ck = n.pub('/clock', 'rosgraph_msgs/msg/Clock', { reliability: 'best_effort', depth: 1 });
  n.timer(20, () => ck.publish({ clock: sys.sched.stamp(clock()) }));
  baseTopics(n, robot, { clock });
  lidarTopic(n, robot, { clock, frame });
  const imu = n.pub('imu', 'sensor_msgs/msg/Imu', 'sensor');
  const bat = n.pub('battery_state', 'sensor_msgs/msg/BatteryState', 10);
  n.timer(50, () =>
    imu.publish({
      header: { stamp: sys.sched.stamp(clock()), frame_id: 'imu_link' },
      orientation: yawQuat(robot.yaw),
      orientation_covariance: new Array(9).fill(0),
      angular_velocity: { x: 0, y: 0, z: robot.w },
      angular_velocity_covariance: new Array(9).fill(0),
      linear_acceleration: { x: 0, y: 0, z: 9.81 },
      linear_acceleration_covariance: new Array(9).fill(0),
    }),
  );
  n.timer(1000, () =>
    bat.publish({
      header: { stamp: sys.sched.stamp(clock()), frame_id: 'base_link' },
      voltage: Math.fround(robot.volts),
      percentage: Math.fround((robot.volts - 9.6) / 3),
      current: Math.fround(-0.8 - Math.abs(robot.v) * 2),
      present: true,
    }),
  );
  n.serve('~/reset', 'std_srvs/srv/Empty', (r, done) => {
    Object.assign(robot, { x, y, yaw, v: 0, w: 0, odom: { x: 0, y: 0, yaw: 0 }, trail: [[x, y]] });
    done({});
  });
  n.log('info', `Loaded world '${world}'. Robot 'kit' spawned at x=${x.toFixed(2)} y=${y.toFixed(2)}`);
  return p.forever();
}

// Drivers for the real robot, one process per device.
export const ensureRobot = (sys, o) => sys.robot || new Robot(sys, o);
export async function baseDriver(p) {
  const n = rosContext(p).node('base_driver');
  const port = n.declare('port', { t: 'string', v: '/dev/ttyACM0' });
  const cmd = n.declare('cmd_topic', { t: 'string', v: 'cmd_vel' });
  n.declare(
    'wheel_radius',
    { t: 'double', v: WHEEL },
    { description: 'Radius of the wheels in metres. Odometry is calculated with it' },
  );
  const robot = ensureRobot(p.sys);
  n.log('info', `Connected to motor controller on ${port}`);
  n.timer(20, () => {
    robot.wheelRadius = n.get('wheel_radius');
  });
  baseTopics(n, robot, { cmd });
  return p.forever();
}
export async function lidarDriver(p) {
  const n = rosContext(p).node('lidar_driver');
  const robot = ensureRobot(p.sys);
  const frame = n.declare('frame_id', { t: 'string', v: 'base_scan' });
  const rel = n.declare('reliability', { t: 'string', v: 'best_effort' });
  const hz = n.declare('scan_frequency', { t: 'double', v: 10 });
  const mount = n.declare('mount_yaw', { t: 'double', v: 0 });
  n.log('info', `LDS-02 lidar started, ${hz.toFixed(1)} Hz, frame '${frame}'`);
  lidarTopic(n, robot, { frame, hz, mount, qos: { reliability: rel, durability: 'volatile', depth: 5 } });
  return p.forever();
}

// Caps the commands from a joystick before they reach the motors.
export async function speedLimiter(p) {
  const n = rosContext(p).node('speed_limiter');
  n.declare(
    'max_speed',
    { t: 'double', v: 0.4 },
    { description: 'Highest forward speed that is passed on, in m/s' },
  );
  n.declare('max_turn', { t: 'double', v: 1.5 });
  const pub = n.pub('cmd_vel', 'geometry_msgs/msg/Twist', 10);
  const lim = (v, m) => clamp(v, -m, m);
  n.sub(
    'cmd_vel_raw',
    'geometry_msgs/msg/Twist',
    (m) =>
      pub.publish({
        linear: { x: lim(m.linear.x, n.get('max_speed')), y: 0, z: 0 },
        angular: { x: 0, y: 0, z: lim(m.angular.z, n.get('max_turn')) },
      }),
    10,
  );
  n.log('info', `Limiting to ${n.get('max_speed').toFixed(2)} m/s and ${n.get('max_turn').toFixed(2)} rad/s`);
  return p.forever();
}

// Watches the scan and reports the nearest obstacle. A managed node.
export async function obstacleMonitor(p) {
  const n = rosContext(p).node('obstacle_monitor');
  const rel = n.declare(
    'reliability',
    { t: 'string', v: 'reliable' },
    { description: "Reliability asked of /scan: 'reliable' or 'best_effort'" },
  );
  let pub = null;
  let last = 0;
  makeLifecycle(n, {
    configure() {
      pub = n.pub('nearest', 'std_msgs/msg/Float32', 10);
      n.sub(
        'scan',
        'sensor_msgs/msg/LaserScan',
        (m) => {
          if (n.state !== 'active') return;
          const d = Math.min(...m.ranges);
          pub.publish({ data: Math.fround(d) });
          if (n.sys.sched.now - last > 2000) {
            last = n.sys.sched.now;
            n.log(
              'info',
              `Nearest obstacle: ${Number.isFinite(d) ? d.toFixed(2) : d < 0 ? '-inf' : 'inf'} m`,
            );
          }
        },
        { reliability: rel, durability: 'volatile', depth: 5 },
      );
      n.log('info', 'Configured. Waiting to be activated.');
    },
    activate() {
      n.log('info', 'Active');
    },
  });
  n.log('info', 'Obstacle monitor started');
  return p.forever();
}
