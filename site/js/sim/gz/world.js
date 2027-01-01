// A small Gazebo: one world with time of its own, things that stand, roll and get pushed, a drive and sensors.
// It moves on the floor only. Nothing tips over, and a shape from a file is only a picture.
import { TF_ID, clamp, normAngle, qmul, quatRpy, rng, rpyQuat, tfMul, yawQuat } from '../../engine/util.js';
import { numOf, textOf } from './sdf.js';
import { apart, pierce, place, sliceAt, solidsOf } from './shapes.js';
import { full } from './transport.js';
import { paint } from './camera.js';

const STEP = 0.02; // seconds of simulated time for one round
const G = 9.8;
const time = (ms) => {
  const ns = Math.round(ms * 1e6);
  return { sec: Math.floor(ns / 1e9), nsec: ns % 1e9, shown: true }; // shown, even when it is zero
};
const V = (x = 0, y = 0, z = 0) => ({ x, y, z });
const head = (ms, pairs) => ({
  stamp: time(ms),
  data: Object.entries(pairs).map(([key, v]) => ({ key, value: [String(v)] })),
});

/** One model in the world. */
export class Body {
  constructor(world, model, name, pose) {
    this.world = world;
    this.model = model;
    this.name = name;
    this.fixed = model.fixed;
    this.id = world.ids;
    world.ids += 1 + model.links.reduce((n, l) => n + 1 + l.visuals.length + l.collisions.length, 0);
    const [roll, pitch, yaw] = quatRpy(pose.q);
    this.tilt = { t: V(), q: rpyQuat(roll, pitch, 0) };
    this.at = { x: pose.t.x, y: pose.t.y, z: pose.t.z, yaw };
    this.first = { ...this.at };
    this.solids = solidsOf(model, 'collisions', this.tilt);
    this.seen = solidsOf(model, 'visuals', this.tilt);
    this.floor = model.links.some((l) => l.collisions.some((c) => c.shape?.type === 'plane'));
    this.mass = model.links.reduce((n, l) => n + l.mass, 0);
    this.low = this.solids.length ? Math.min(...this.solids.map((s) => s.z0)) : 0;
    this.ball = this.solids.length === 1 && !!this.solids[0].ball;
    this.v = V(); // along the floor and upwards, in the world
    this.turn = 0;
    this.trail = [[this.at.x, this.at.y]];
    this.dist = 0; // how far it has gone by itself
  }
  get q() {
    return qmul(yawQuat(this.at.yaw), this.tilt.q);
  }
  get pose() {
    return { t: V(this.at.x, this.at.y, this.at.z), q: this.q };
  }
  up(s) {
    return { ...s, z0: s.z0 + this.at.z, z1: s.z1 + this.at.z };
  }
  /** The shapes where they are now. */
  placed(what = 'solids') {
    const { x, y, z, yaw } = this.at;
    const key = `${x} ${y} ${z} ${yaw}`;
    this.cache ??= {};
    const c = this.cache[what];
    if (c?.key === key) return c.list;
    const list = this[what].map((s) => this.up(place(s, x, y, yaw)));
    this.cache[what] = { key, list };
    return list;
  }
  moveTo(x, y, z, yaw) {
    Object.assign(this.at, { x, y, z: z ?? this.at.z, yaw: yaw ?? this.at.yaw });
    this.v = V();
  }
}
// ---- systems of a model ----
/** Two driven wheels. What they really do follows from the model, what the odometry believes from the plugin. */
class DiffDrive {
  constructor(body, { el }) {
    const { world } = body;
    const { net } = world;
    this.body = body;
    const M = `/model/${body.name}`;
    this.sep = numOf(el, 'wheel_separation', 1);
    this.radius = numOf(el, 'wheel_radius', 0.2);
    const lim = (k, d) => numOf(el, k, numOf(el, k.replace(/_(linear|angular)/, ''), d));
    this.max = [lim('max_linear_velocity', Infinity), lim('max_angular_velocity', Infinity)];
    this.min = [lim('min_linear_velocity', -Infinity), lim('min_angular_velocity', -Infinity)];
    this.acc = [lim('max_linear_acceleration', Infinity), lim('max_angular_acceleration', Infinity)];
    this.target = [0, 0];
    this.last = [0, 0];
    this.odom = { x: 0, y: 0, yaw: 0, v: 0, w: 0 };
    this.wheels = ['left', 'right'].map((side) => this.wheel(textOf(el, `${side}_joint`), side));
    const frame = textOf(el, 'frame_id', `${body.name}/odom`);
    const child = textOf(el, 'child_frame_id', `${body.name}/${body.model.root}`);
    this.frames = { frame_id: frame, child_frame_id: child };
    this.every = 1000 / numOf(el, 'odom_publish_frequency', 50);
    this.next = 0;
    this.topic = full(textOf(el, 'topic', `${M}/cmd_vel`));
    this.pubs = {
      odom: net.advertise(full(textOf(el, 'odom_topic', `${M}/odometry`)), 'Odometry', 'DiffDrive'),
      tf: net.advertise(full(textOf(el, 'tf_topic', `${M}/tf`)), 'Pose_V', 'DiffDrive'),
    };
    this.off = [
      net.subscribe(this.topic, 'Twist', (m) => {
        this.target = [m.linear?.x || 0, m.angular?.z || 0];
      }),
      net.subscribe(`${M}/enable`, 'Boolean', (m) => {
        this.stopped = !m.data;
      }),
      () => Object.values(this.pubs).forEach((p) => p.stop()),
    ];
    world.say(3, 'DiffDrive.cc:317', `DiffDrive subscribing to twist messages on [${this.topic}]`);
  }
  wheel(name, side) {
    const { model, world, tilt } = this.body;
    const j = model.joints.find((x) => x.name === name);
    if (!j) {
      world.say(
        2,
        `DiffDrive.cc:${side === 'left' ? 421 : 434}`,
        `Failed to find ${side} joint [${name ?? ''}] for model [${model.name}]`,
      );
      return null;
    }
    const link = model.links.find((l) => l.name === j.child);
    const at = tfMul(tilt, j.at);
    const a = turnBy(at.q, V(...j.axis));
    const r = link?.collisions.map((c) => c.shape?.r).find(Boolean);
    const state = (this.body.joints ??= new Map());
    if (!state.has(name)) state.set(name, { pos: 0, vel: 0 });
    return {
      name,
      y: at.t.y,
      sign: Math.sign(Math.round(a.y * 100)) || 0,
      r: r || 0,
      state: state.get(name),
    };
  }
  /** What the wheels want to do in this round: forward speed and turn of the body, in the real world. */
  plan(dt) {
    const want = this.stopped ? [0, 0] : this.target;
    for (const i of [0, 1]) {
      const v = clamp(want[i], this.min[i], this.max[i]);
      this.last[i] += clamp(v - this.last[i], -this.acc[i] * dt, this.acc[i] * dt);
    }
    const [l, r] = this.wheels;
    if (!l || !r) return [0, 0];
    const [v, w] = this.last;
    const speeds = [(v - (w * this.sep) / 2) / this.radius, (v + (w * this.sep) / 2) / this.radius];
    [l, r].forEach((k, i) => {
      // A motor needs a moment, and the wheel must not slip: about 6 m/s².
      const most = (6 / (k.r || 0.05)) * dt;
      k.state.vel += clamp(speeds[i] - k.state.vel, -most, most);
      k.state.pos += k.state.vel * dt;
    });
    this.count(dt);
    const [a, b] = [l, r].map((k) => k.state.vel * k.r * k.sign);
    if (Math.abs(r.y - l.y) < 1e-6) return [(a + b) / 2, 0];
    const turn = (a - b) / (r.y - l.y);
    return [a + turn * l.y, turn];
  }
  /** Odometry counts turns of the wheels, and believes the numbers in the plugin. */
  count(dt) {
    const [a, b] = this.wheels.map((k) => k.state.vel * this.radius);
    const o = this.odom;
    o.v = (a + b) / 2;
    o.w = (b - a) / this.sep;
    const mid = o.yaw + (o.w * dt) / 2;
    o.x += Math.cos(mid) * o.v * dt;
    o.y += Math.sin(mid) * o.v * dt;
    o.yaw = normAngle(o.yaw + o.w * dt);
  }
  publish(now) {
    if (now < this.next) return;
    this.next = now + this.every - 0.5;
    const o = this.odom;
    const header = head(now, this.frames);
    const pose = { position: V(o.x, o.y), orientation: yawQuat(o.yaw) };
    this.pubs.odom.publish({
      header,
      pose: { ...pose },
      twist: { linear: V(o.v), angular: V(0, 0, o.w) },
    });
    this.pubs.tf.publish({ pose: [{ header, ...pose }] });
  }
  reset() {
    this.odom = { x: 0, y: 0, yaw: 0, v: 0, w: 0 };
    this.target = [0, 0];
    this.last = [0, 0];
    this.next = 0;
  }
}
const turnBy = (q, v) => tfMul({ t: V(), q }, { t: v, q: TF_ID.q }).t;

/** Moves the whole body as it is told, without wheels. */
class VelocityControl {
  constructor(body, { el }) {
    this.target = [0, 0];
    this.off = [
      body.world.net.subscribe(full(textOf(el, 'topic', `/model/${body.name}/cmd_vel`)), 'Twist', (m) => {
        this.target = [m.linear?.x || 0, m.angular?.z || 0];
      }),
    ];
  }
  plan() {
    return this.target;
  }
  publish() {}
  reset() {
    this.target = [0, 0];
  }
}
class JointStates {
  constructor(body, { el }) {
    this.body = body;
    const only = el.children.filter((c) => c.tag === 'joint_name').map((c) => c.text.trim());
    this.joints = body.model.joints.filter(
      (j) => j.type !== 'fixed' && (!only.length || only.includes(j.name)),
    );
    this.pub = body.world.net.advertise(
      full(textOf(el, 'topic', `/world/${body.world.name}/model/${body.name}/joint_state`)),
      'Model',
      'JointStatePublisher',
    );
    this.off = [() => this.pub.stop()];
  }
  publish(now) {
    if (!this.pub.heard()) return;
    const { body } = this;
    this.pub.publish({
      header: { stamp: time(now), data: [] },
      name: body.name,
      id: body.id,
      joint: this.joints.map((j, i) => {
        const s = body.joints?.get(j.name) || { pos: 0, vel: 0 };
        return {
          name: j.name,
          id: body.id + 30 + i,
          parent: j.parent,
          child: j.child,
          axis1: { xyz: V(...j.axis), position: s.pos, velocity: s.vel },
        };
      }),
    });
  }
}
/** The true place of the model, as a motion capture system would see it. */
class OdometryPublisher {
  constructor(body, { el }) {
    this.body = body;
    const M = `/model/${body.name}`;
    this.frames = {
      frame_id: textOf(el, 'odom_frame', `${body.name}/odom`),
      child_frame_id: textOf(el, 'robot_base_frame', `${body.name}/base_footprint`),
    };
    this.every = 1000 / numOf(el, 'odom_publish_frequency', 50);
    this.next = 0;
    const { net } = body.world;
    this.pubs = [
      net.advertise(full(textOf(el, 'odom_topic', `${M}/odometry`)), 'Odometry', 'OdometryPublisher'),
      net.advertise(full(textOf(el, 'tf_topic', `${M}/pose`)), 'Pose_V', 'OdometryPublisher'),
    ];
    this.off = [() => this.pubs.forEach((p) => p.stop())];
  }
  publish(now) {
    if (now < this.next) return;
    this.next = now + this.every - 0.5;
    const { body } = this;
    const { t, q } = body.pose;
    const header = head(now, this.frames);
    const c = Math.cos(body.at.yaw);
    const s = Math.sin(body.at.yaw);
    this.pubs[0].publish({
      header,
      pose: { position: t, orientation: q },
      twist: {
        linear: V(body.v.x * c + body.v.y * s, body.v.y * c - body.v.x * s),
        angular: V(0, 0, body.turn),
      },
    });
    this.pubs[1].publish({ pose: [{ header, position: t, orientation: q }] });
  }
  reset() {
    this.next = 0;
  }
}
// The systems of Gazebo Jetty. Of these, the page has four for robots. The others it only knows by name.
const MADE = {
  'diff-drive': DiffDrive,
  'velocity-control': VelocityControl,
  'joint-state-publisher': JointStates,
  'odometry-publisher': OdometryPublisher,
};
const REAL = new Set(
  'ackermann-steering acoustic-comms advanced-lift-drag air-pressure air-speed altimeter apply-joint-force apply-link-wrench battery-plugin breadcrumbs buoyancy buoyancy-engine camera-video-recorder comms-endpoint contact cpu-lidar detachable-joint drive-to-pose-controller dvl elevator environment-preload follow-actor force-torque hydrodynamics imu joint-controller joint-position-controller joint-traj-control kinetic-energy-monitor label lift-drag lighter-than-air-dynamics log logical-audio-sensor-plugin logical-camera lookup-wheel-slip magnetometer mecanum-drive model-photo-shoot multicopter-control multicopter-motor-model navsat optical-tactile-plugin particle-emitter performer-detector physics pose-publisher python-system-loader rf-comms scene-broadcaster sensors shader-param spacecraft-thruster-model thermal thruster timeline-publisher touch-plugin track-controller tracked-vehicle trajectory-follower triggered-publisher user-commands wheel-slip wind-effects'.split(
    ' ',
  ),
);
const camel = (k) => k.replace(/(^|-)(.)/g, (_, _d, c) => c.toUpperCase());

// ---- sensors ----
/** What a system in the world file must be there for. */
const NEEDS = { gpu_lidar: 'Sensors', lidar: 'Sensors', ray: 'Sensors', camera: 'Sensors', imu: 'Imu' };
class Sensor {
  constructor(body, link, s) {
    const { world } = body;
    this.body = body;
    this.kind = s.type;
    this.name = s.name;
    const { el } = s;
    this.mount = tfMul(body.tilt, tfMul(link.at, s.pose));
    this.rate = numOf(el, 'update_rate', 0);
    this.every = this.rate > 0 ? 1000 / this.rate : 33;
    this.next = 0;
    this.seq = 0;
    const own = textOf(el, 'topic');
    const long = `/world/${world.name}/model/${body.name}/link/${link.name}/sensor/${s.name}`;
    this.frame =
      textOf(el, 'gz_frame_id') || textOf(el, 'frame_id') || `${body.name}::${link.name}::${s.name}`;
    const { net } = world;
    if (this.kind === 'imu') {
      this.topic = own ? full(own) : `${long}/imu`;
      this.pub = net.advertise(this.topic, 'IMU', 'Imu');
      this.start = body.at.yaw;
    } else if (this.kind === 'camera') {
      const c = el.children.find((x) => x.tag === 'camera');
      const img = c?.children.find((x) => x.tag === 'image');
      this.fov = numOf(c, 'horizontal_fov', 1.047);
      this.size = [numOf(img, 'width', 320), numOf(img, 'height', 240)].map((x) =>
        Math.round(clamp(x, 8, 640)),
      );
      this.topic = own ? full(own) : `${long}/image`;
      this.pub = net.advertise(this.topic, 'Image', 'Sensors');
      this.info = net.advertise(this.topic.replace(/[^/]*$/, 'camera_info'), 'CameraInfo', 'Sensors');
    } else {
      const ray = el.children.find((x) => x.tag === 'lidar' || x.tag === 'ray');
      const scan = ray?.children.find((x) => x.tag === 'scan')?.children.find((x) => x.tag === 'horizontal');
      const range = ray?.children.find((x) => x.tag === 'range');
      const noise = ray?.children.find((x) => x.tag === 'noise');
      this.n = Math.round(clamp(numOf(scan, 'samples', 640), 1, 2048));
      this.a0 = numOf(scan, 'min_angle', 0);
      this.a1 = numOf(scan, 'max_angle', 0);
      this.near = numOf(range, 'min', 0);
      this.far = numOf(range, 'max', 0);
      this.noise = numOf(noise, 'stddev', 0);
      this.topic = own ? full(own) : `${long}/scan`;
      this.pub = net.advertise(this.topic, 'LaserScan', 'Sensors');
      this.cloud = net.advertise(`${this.topic}/points`, 'PointCloudPacked', 'Sensors');
    }
    this.off = [this.pub, this.info, this.cloud].filter(Boolean).map((p) => () => p.stop());
  }
  get step() {
    return this.n > 1 ? (this.a1 - this.a0) / (this.n - 1) : 0;
  }
  /** Where the sensor is in the world, and where it looks. */
  eye() {
    const at = tfMul(
      { t: V(this.body.at.x, this.body.at.y, this.body.at.z), q: yawQuat(this.body.at.yaw) },
      this.mount,
    );
    const ahead = turnBy(at.q, V(1));
    const up = turnBy(at.q, V(0, 0, 1));
    return { ...at.t, yaw: Math.atan2(ahead.y, ahead.x), flip: up.z < 0 ? -1 : 1 };
  }
  measure() {
    const { world } = this.body;
    const eye = this.eye();
    const near = [];
    for (const b of world.bodies.values())
      for (const s of b.placed('seen')) {
        const cut = sliceAt(s, eye.z);
        if (cut) near.push(cut);
      }
    const out = new Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const a = eye.yaw + eye.flip * (this.a0 + i * this.step);
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      let d = Infinity;
      // Only what is farther away than the shortest range can be seen: the laser looks out of its own case.
      for (const s of near) {
        const hit = pierce(s, eye.x, eye.y, dx, dy);
        if (hit && hit[0] > 0 && hit[0] < d) d = hit[0];
      }
      out[i] =
        d > this.far
          ? Infinity
          : d < this.near
            ? -Infinity
            : Math.fround(clamp(d + (this.noise ? world.rand.gauss() * this.noise : 0), this.near, this.far));
    }
    this.last = { eye, ranges: out };
    return out;
  }
  publish(now) {
    if (now < this.next) return;
    this.next = now + this.every - 0.5;
    const { body, pub } = this;
    const header = head(now, { frame_id: this.frame, seq: this.seq++ });
    if (this.kind === 'imu') {
      const c = Math.cos(body.at.yaw);
      const s = Math.sin(body.at.yaw);
      const a = body.push || V();
      pub.publish({
        header,
        entity_name: `${body.name}::${body.model.root}::${this.name}`,
        orientation: yawQuat(normAngle(body.at.yaw - this.start)),
        angular_velocity: V(0, 0, body.turn),
        linear_acceleration: V(a.x * c + a.y * s, a.y * c - a.x * s, G),
      });
      return;
    }
    if (this.kind === 'camera') {
      const [width, height] = this.size;
      this.info.publish({ header, width, height });
      if (!pub.heard() && !this.watched) return;
      const data = paint(body.world, this.eye(), width, height, this.fov);
      this.picture = { data, width, height };
      pub.publish({ header, width, height, step: width * 3, data, pixel_format_type: 3 });
      return;
    }
    const ranges = this.measure();
    const e = this.last.eye;
    pub.publish({
      header,
      frame: this.frame,
      world_pose: { position: V(e.x, e.y, e.z), orientation: yawQuat(e.yaw) },
      angle_min: this.a0,
      angle_max: this.a1,
      angle_step: this.step,
      range_min: this.near,
      range_max: this.far,
      count: this.n,
      vertical_angle_step: 0,
      vertical_count: 1,
      ranges,
      intensities: new Array(this.n).fill(0),
    });
  }
  reset() {
    this.next = 0;
    this.start = this.body.at.yaw;
  }
}

// ---- the world ----
export class GzWorld {
  constructor(sys, net, def, { running = false, say = () => {} } = {}) {
    this.sys = sys;
    this.net = net;
    this.def = def;
    this.name = def.name;
    this.say = say;
    this.running = running;
    this.rand = rng(5);
    this.ids = 4;
    this.bodies = new Map();
    this.now = 0; // simulated milliseconds
    this.real = 0;
    this.still = 0; // steps to go after multi_step
    this.speed = def.speed > 0 ? def.speed : 1;
    this.has = new Set(def.plugins.map((p) => p.name.split('::').at(-1)));
    // Jetty adds its three usual ones when they are missing. Harmonic does so only for a world without any.
    for (const k of ['Physics', 'UserCommands', 'SceneBroadcaster']) this.has.add(k);
    for (const m of def.models) this.add(m, m.name, m.pose);
  }
  get paused() {
    return !this.running && !this.still;
  }
  get floor() {
    return [...this.bodies.values()].some((b) => b.floor);
  }
  /** What the view shows from above: everything that stands fixed, and a little floor at least. */
  get bounds() {
    if (this.boundsOf === this.version) return this.box;
    const b = [-2.5, -2.5, 2.5, 2.5];
    for (const o of this.bodies.values())
      for (const s of o.placed('seen')) {
        const pts = s.pts || [
          [s.round.x - s.round.r, s.round.y - s.round.r],
          [s.round.x + s.round.r, s.round.y + s.round.r],
        ];
        for (const [x, y] of pts) {
          b[0] = Math.max(-20, Math.min(b[0], x));
          b[1] = Math.max(-20, Math.min(b[1], y));
          b[2] = Math.min(20, Math.max(b[2], x));
          b[3] = Math.min(20, Math.max(b[3], y));
        }
      }
    this.boundsOf = this.version;
    this.box = b;
    return b;
  }
  changed() {
    this.version = (this.version || 0) + 1;
    this.sys.emit('world');
  }
  add(model, name, pose) {
    const b = new Body(this, model, name, pose);
    this.bodies.set(name, b);
    b.systems = [];
    b.sensors = [];
    const make = (fn) => {
      const made = fn();
      if (made) made.off ||= [];
      return made;
    };
    for (const p of model.plugins) {
      const k = /^(?:lib)?gz-sim-([a-z-]+)-system(?:\.so)?$/.exec(p.filename)?.[1];
      const S = MADE[k];
      if (S && p.name && p.name !== `gz::sim::systems::${camel(k)}`)
        this.say(
          1,
          'SystemLoader.cc:213',
          `Failed to load system plugin: (Reason: library does not contain requested plugin)\n- Requested plugin name: [${p.name}]\n- Requested library name: [${p.filename}]\n- Detected Plugins:\n  - gz::sim::systems::${camel(k)}`,
        );
      else if (S) b.systems.push(make(() => new S(b, p)));
      else if (REAL.has(k) || /gz_ros2_control/.test(p.filename))
        this.say(
          1,
          'browser',
          `The Gazebo of this page does not have the plugin [${p.filename}]. The real one does.`,
        );
      else
        this.say(
          1,
          'SystemLoader.cc:150',
          `Failed to load system plugin [${p.filename}] : Could not find shared library.`,
        );
    }
    for (const l of model.links)
      for (const s of l.sensors) {
        if (!NEEDS[s.type]) {
          this.say(
            1,
            'browser',
            `The Gazebo of this page does not have sensors of the type [${s.type}]. The real one does.`,
          );
          continue;
        }
        if (!this.has.has(NEEDS[s.type])) continue; // the real one says nothing either
        if (s.type === 'lidar' || s.type === 'ray') continue; // these need another system, and nobody says so
        b.sensors.push(make(() => new Sensor(b, l, s)));
      }
    this.settle(b);
    this.changed();
    return b;
  }
  remove(name) {
    const b = this.bodies.get(name);
    if (!b) return false;
    for (const s of [...b.systems, ...b.sensors]) s.off.forEach((f) => f());
    this.bodies.delete(name);
    this.changed();
    return true;
  }
  /** A free name: crate, crate_0, crate_1 ... */
  free(name) {
    if (!this.bodies.has(name)) return name;
    let i = 0;
    while (this.bodies.has(`${name}_${i}`)) i++;
    return `${name}_${i}`;
  }
  /** What is put into a wall or into the ground comes out again. */
  settle(b) {
    if (b.fixed || !this.has.has('Physics')) return;
    if (this.floor && b.at.z + b.low < 0) b.at.z = -b.low;
    b.v.z = 0;
  }
  /** The height on which a body comes to rest. */
  ground(b) {
    let top = this.floor ? 0 : -Infinity;
    for (const o of this.bodies.values()) {
      if (o === b) continue;
      for (const s of o.placed())
        if (
          s.z1 > top &&
          s.z1 <= b.at.z + b.low + 0.03 &&
          b.placed().some((k) => apart({ ...k, z0: s.z0, z1: s.z1 }, s))
        )
          top = s.z1;
    }
    return top;
  }

  /** Goes on by so many milliseconds of the page. */
  tick(ms) {
    if (!this.paused) {
      this.real += ms;
      const steps = this.still; // exactly so many, and then it stands again
      const go = steps || ms * this.speed;
      this.still = 0;
      this.owed = (this.owed || 0) + go;
      let n = 0;
      while (this.owed >= STEP * 1000 - 1e-6 && n++ < 400) {
        this.owed -= STEP * 1000;
        this.round(STEP);
      }
      if (steps && this.owed > 1e-6) {
        this.round(this.owed / 1000);
        this.owed = 0;
      }
    }
    for (const b of this.bodies.values()) for (const s of b.systems) if (!this.paused) s.publish?.(this.now);
  }
  round(dt) {
    this.now += dt * 1000;
    if (this.has.has('Physics')) {
      for (const b of this.bodies.values()) if (!b.fixed && !b.held) this.move(b, dt);
    }
    for (const b of this.bodies.values()) for (const s of b.sensors) s.publish(this.now);
  }
  move(b, dt) {
    const was = { ...b.v };
    // up and down
    const rest = this.ground(b) - b.low;
    if (b.at.z > rest + 1e-4) {
      b.v.z -= G * dt;
      b.at.z = Math.max(rest, b.at.z + b.v.z * dt);
      if (b.at.z === rest) b.v.z = 0;
    } else {
      b.at.z = Number.isFinite(rest) ? rest : b.at.z;
      b.v.z = 0;
    }
    const stands = b.at.z <= rest + 2e-3;
    const drive = b.systems.find((s) => s.plan);
    const { x, y, yaw } = b.at;
    if (drive) {
      const [v, w] = drive.plan(dt);
      if (stands) {
        const mid = yaw + (w * dt) / 2;
        b.v.x = Math.cos(mid) * v;
        b.v.y = Math.sin(mid) * v;
        b.turn = w;
      }
    } else {
      // A ball rolls on for a while. Everything else rubs on the floor and stops.
      const k = b.ball ? Math.max(0, 1 - 0.35 * dt) : 0;
      b.v.x *= k;
      b.v.y *= k;
      b.turn = 0;
      if (Math.hypot(b.v.x, b.v.y) < 0.004) b.v.x = b.v.y = 0;
    }
    b.at.yaw = normAngle(yaw + b.turn * dt);
    b.at.x = x + b.v.x * dt;
    b.at.y = y + b.v.y * dt;
    const hit = this.untangle(b, !!drive, dt);
    if (drive) {
      if (hit && !b.touching) {
        b.bumps = (b.bumps || 0) + 1;
        b.hit = hit;
        this.sys.emit('bump', b);
      }
      b.touching = !!hit;
      b.v.x = (b.at.x - x) / dt;
      b.v.y = (b.at.y - y) / dt;
    }
    b.push = V((b.v.x - was.x) / dt, (b.v.y - was.y) / dt);
    b.dist += Math.hypot(b.at.x - x, b.at.y - y);
    const t = b.trail.at(-1);
    if (Math.hypot(t[0] - b.at.x, t[1] - b.at.y) > 0.05) {
      b.trail.push([b.at.x, b.at.y]);
      if (b.trail.length > 4000) b.trail.shift();
    }
  }
  /** Nobody stands in anybody else. A body with a drive pushes light things, and stops at heavy ones. */
  untangle(b, pushes, dt) {
    let hit = null;
    for (let round = 0; round < 4; round++) {
      let worst = null;
      for (const o of this.bodies.values()) {
        if (o === b || !o.solids.length) continue;
        for (const s of o.placed())
          for (const k of b.placed()) {
            const r = apart(k, s);
            if (r && (!worst || r.depth > worst.depth)) worst = { ...r, o };
          }
      }
      if (!worst) return hit;
      const { o, nx, ny, depth } = worst;
      hit = o.name;
      if (!o.fixed && (pushes ? o.mass <= b.mass * 1.5 : b.ball || o.mass < b.mass)) {
        const from = { ...o.at };
        o.at.x -= nx * (depth + 1e-5);
        o.at.y -= ny * (depth + 1e-5);
        if (o.ball) {
          o.v.x = (-nx * depth) / dt;
          o.v.y = (-ny * depth) / dt;
        }
        // Does it now stand in something else? Then it does not give way, and neither may we go on.
        const stuck = [...this.bodies.values()].some(
          (x) =>
            x !== o &&
            x !== b &&
            x.solids.length &&
            x.placed().some((s) => o.placed().some((k) => apart(k, s))),
        );
        if (!stuck) continue;
        o.at = from;
        o.v.x = o.v.y = 0;
      }
      b.at.x += nx * (depth + 1e-5);
      b.at.y += ny * (depth + 1e-5);
      if (b.ball) b.v.x = b.v.y = 0;
    }
    return hit;
  }
  /** Everything goes back to where it began, and what was added stays. The button of the page does this. */
  rewind() {
    this.now = 0;
    this.real = 0;
    for (const b of this.bodies.values()) {
      Object.assign(b.at, b.first);
      Object.assign(b, { v: V(), turn: 0, touching: false, trail: [[b.first.x, b.first.y]] });
      for (const j of b.joints?.values() || []) Object.assign(j, { pos: 0, vel: 0 });
      for (const s of [...b.systems, ...b.sensors]) s.reset?.();
      this.settle(b);
    }
    this.changed();
  }
  /** As the command does it: only what the world file names is there afterwards. */
  reset() {
    this.now = 0;
    this.real = 0;
    for (const n of [...this.bodies.keys()]) this.remove(n);
    this.ids = 4;
    for (const m of this.def.models) this.add(m, m.name, m.pose);
    this.changed();
  }
  /** The first model with a drive: the robot of this world. */
  get robot() {
    return [...this.bodies.values()].find((b) => b.systems.some((s) => s.plan)) || null;
  }
  /** Where the robot really is, for mapping and localisation, which here know it instead of guessing it. */
  get truth() {
    const b = this.robot;
    if (!b) return null;
    const [x0, y0, x1, y1] = this.bounds;
    const air = 0.2;
    return {
      x: b.at.x,
      y: b.at.y,
      yaw: b.at.yaw,
      rand: this.rand,
      world: { bounds: [x0 - air, y0 - air, x1 + air, y1 + air] },
    };
  }
  stats() {
    return {
      sim_time: time(this.now),
      real_time: time(this.real),
      paused: this.paused,
      iterations: Math.round(this.now / (this.def.step * 1000)),
      real_time_factor: this.paused ? 0 : this.speed,
      step_size: time(this.paused && !this.now ? 0 : this.def.step * 1000),
    };
  }
  clock() {
    const wall = this.sys.sched.wallMs;
    return { system: time(wall), real: time(this.real), sim: time(this.now) };
  }
  poses() {
    return {
      header: { stamp: time(this.now), data: [] },
      pose: [...this.bodies.values()].map((b) => ({
        name: b.name,
        id: b.id,
        position: b.pose.t,
        orientation: b.q,
      })),
    };
  }
  stop() {
    for (const n of [...this.bodies.keys()]) this.remove(n);
  }
}
