// Occupancy grids, map files, SLAM, the map server and AMCL.
import { friendly, rosContext } from '../engine/machine.js';
import { TfError, listen, tfStamped } from '../engine/tf.js';
import { makeLifecycle } from '../engine/packages.js';
import { normAngle, quatYaw, tf2d, tfInv, tfMul, yawQuat } from '../engine/util.js';
import { stampMs } from '../engine/sched.js';
import { parseYaml } from '../engine/yaml.js';
import { dirname } from '../engine/vfs.js';

export class Grid {
  constructor(w, h, res, ox, oy, fill = -1) {
    this.w = w;
    this.h = h;
    this.res = res;
    this.ox = ox;
    this.oy = oy;
    this.d = new Int8Array(w * h).fill(fill);
  }
  cell(x, y) {
    return [Math.floor((x - this.ox) / this.res), Math.floor((y - this.oy) / this.res)];
  }
  inside(i, j) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h;
  }
  center(i, j) {
    return [this.ox + (i + 0.5) * this.res, this.oy + (j + 0.5) * this.res];
  }
  static from(m) {
    const g = new Grid(
      m.info.width,
      m.info.height,
      m.info.resolution,
      m.info.origin.position.x,
      m.info.origin.position.y,
    );
    g.d = Int8Array.from(m.data);
    return g;
  }
  msg(stamp, frame = 'map') {
    return {
      header: { stamp, frame_id: frame },
      info: {
        map_load_time: stamp,
        resolution: Math.fround(this.res),
        width: this.w,
        height: this.h,
        origin: { position: { x: this.ox, y: this.oy, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
      },
      data: Array.from(this.d),
    };
  }
}

export function rasterMap(world, res = 0.05) {
  const [x0, y0, x1, y1] = world.bounds;
  const g = new Grid(Math.round((x1 - x0) / res), Math.round((y1 - y0) / res), res, x0, y0, -1);
  const [a, b, c, d] = [x0 + 0.2, y0 + 0.2, x1 - 0.2, y1 - 0.2];
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const [x, y] = g.center(i, j);
      const hit = world.boxes.some(
        (q) => x >= q[0] - 0.01 && x <= q[2] + 0.01 && y >= q[1] - 0.01 && y <= q[3] + 0.01,
      );
      if (hit) g.d[j * g.w + i] = 100;
      else if (x > a && x < c && y > b && y < d) g.d[j * g.w + i] = 0;
    }
  return g;
}

export function writeMap(fs, base, g, opt = {}) {
  let px = '';
  for (let j = g.h - 1; j >= 0; j--)
    for (let i = 0; i < g.w; i++) {
      const v = g.d[j * g.w + i];
      px += String.fromCharCode(v < 0 ? 205 : v >= 65 ? 0 : v <= 25 ? 254 : 205);
    }
  fs.write(
    `${base}.pgm`,
    `P5\n# CREATOR: map_saver ${g.res.toFixed(3)} m/pix\n${g.w} ${g.h}\n255\n${px}`,
    opt,
  );
  fs.write(
    `${base}.yaml`,
    `image: ${base.split('/').pop()}.pgm\nmode: trinary\nresolution: ${Number(g.res.toFixed(4))}\norigin: [${Number(g.ox.toFixed(3))}, ${Number(g.oy.toFixed(3))}, 0]\nnegate: 0\noccupied_thresh: 0.65\nfree_thresh: 0.25\n`,
    opt,
  );
}

export function readMap(fs, path) {
  if (!fs.isFile(path))
    throw friendly(`Failed processing YAML file ${path} at position (0:0) for reason: bad file: ${path}`);
  const y = parseYaml(fs.read(path));
  if (!y?.image || !y.resolution)
    throw friendly(
      `Failed to parse map YAML loaded from file ${path} for reason: 'image' or 'resolution' tag missing`,
    );
  const img = y.image.startsWith('/') ? y.image : `${dirname(path)}/${y.image}`;
  if (!fs.isFile(img)) throw friendly(`Failed to load image file ${img} for reason: Unable to open file`);
  const m = /^P5\n(?:#.*\n)*(\d+) (\d+)\n255\n([\s\S]*)$/.exec(fs.read(img));
  if (!m) throw friendly(`Failed to load image file ${img} for reason: not a PGM image`);
  const g = new Grid(Number(m[1]), Number(m[2]), y.resolution, y.origin[0], y.origin[1]);
  for (let j = 0; j < g.h; j++)
    for (let i = 0; i < g.w; i++) {
      const occ = (255 - m[3].charCodeAt((g.h - 1 - j) * g.w + i)) / 255;
      g.d[j * g.w + i] = occ > (y.occupied_thresh ?? 0.65) ? 100 : occ < (y.free_thresh ?? 0.25) ? 0 : -1;
    }
  return g;
}

// Exact distance to the nearest set cell, in cells (Felzenszwalb).
export function distances(src, w, h) {
  const INF = 1e12;
  const f = new Float64Array(Math.max(w, h));
  const d = new Float64Array(w * h);
  const v = new Int32Array(Math.max(w, h));
  const z = new Float64Array(Math.max(w, h) + 1);
  const out = new Float64Array(Math.max(w, h));
  for (let i = 0; i < w * h; i++) d[i] = src[i] ? 0 : INF;
  const pass = (n, get, set) => {
    for (let q = 0; q < n; q++) f[q] = get(q);
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s;
      do {
        const r = v[k];
        s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r);
      } while (s <= z[k] && --k >= 0);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1] < q) k++;
      const t = q - v[k];
      out[q] = t * t + f[v[k]];
    }
    for (let q = 0; q < n; q++) set(q, out[q]);
  };
  for (let x = 0; x < w; x++)
    pass(
      h,
      (y) => d[y * w + x],
      (y, r) => {
        d[y * w + x] = r;
      },
    );
  for (let y = 0; y < h; y++)
    pass(
      w,
      (x) => d[y * w + x],
      (x, r) => {
        d[y * w + x] = r;
      },
    );
  for (let i = 0; i < w * h; i++) d[i] = Math.sqrt(d[i]);
  return d;
}

// The node's own clock: simulated time when use_sim_time is set.
export function nodeClock(n) {
  let sim = null;
  n.sub(
    '/clock',
    'rosgraph_msgs/msg/Clock',
    (m) => {
      sim = stampMs(m.clock);
    },
    { reliability: 'best_effort', depth: 1 },
  );
  return () => (n.get('use_sim_time') ? (sim ?? 0) : n.sys.sched.wallMs);
}
// Mixing simulated and real time is a classic mistake: scans get dropped.
export const staleClock = (now, stamp) => Math.abs(now() - stampMs(stamp)) > 5000;

export const truePose = (robot) => tf2d(robot.x, robot.y, robot.yaw);
/** The robot that really drives: Kit in its own simulator, or the one in Gazebo. */
export const realRobot = (sys) => sys.robot || sys.gz?.truth || null;

async function slamToolbox(p) {
  const { sys } = p;
  const n = rosContext(p).node('slam_toolbox');
  const buf = listen(n);
  const now = nodeClock(n);
  const D = (k, t, v) => n.declare(k, { t, v });
  const odomF = D('odom_frame', 'string', 'odom');
  const mapF = D('map_frame', 'string', 'map');
  const baseF = D('base_frame', 'string', 'base_footprint');
  const topic = D('scan_topic', 'string', '/scan');
  const res = D('resolution', 'double', 0.05);
  D('mode', 'string', 'mapping');
  D('max_laser_range', 'double', 6);
  const every = D('map_update_interval', 'double', 2);
  n.log('info', 'Node using stack size 40000000');
  const mapPub = n.pub('/map', 'nav_msgs/msg/OccupancyGrid', 'latched');
  const tfPub = n.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
  let L = null;
  let g = null;
  let mo = tf2d(0, 0, 0);
  let count = 0;
  let started = false;
  n.sub(
    topic,
    'sensor_msgs/msg/LaserScan',
    (s) => {
      const robot = realRobot(sys);
      if (!robot) return;
      if (staleClock(now, s.header.stamp)) {
        if (++count % 10 === 1)
          n.log(
            'info',
            `Message Filter dropping message: frame '${s.header.frame_id}' at time ${(stampMs(s.header.stamp) / 1000).toFixed(3)} for reason 'discarding message because the queue is full'`,
          );
        return;
      }
      let ob;
      let ol;
      try {
        ob = buf.lookup(odomF, baseF).tf;
        ol = buf.lookup(odomF, s.header.frame_id).tf;
      } catch (e) {
        if (!(e instanceof TfError)) throw e;
        if (++count % 20 === 1)
          n.log('warn', `Failed to compute laser pose, aborting initialization (${e.message.trim()})`);
        return;
      }
      if (!L) {
        const [x0, y0, x1, y1] = robot.world.bounds;
        g = new Grid(Math.round((x1 - x0) / res), Math.round((y1 - y0) / res), res, x0, y0);
        L = new Float32Array(g.w * g.h);
      }
      if (!started) {
        started = true;
        n.log('info', 'Registering sensor: [Custom Described Lidar]');
      }
      mo = tfMul(truePose(robot), tfInv(ob));
      if (count++ % 2) return;
      const ml = tfMul(mo, ol);
      const yaw = quatYaw(ml.q);
      const [ci, cj] = g.cell(ml.t.x, ml.t.y);
      s.ranges.forEach((r, k) => {
        if (r < s.range_min) return; // too near to be measured
        const hit = Number.isFinite(r) && r < s.range_max;
        const a = yaw + s.angle_min + k * s.angle_increment;
        const d = hit ? r : s.range_max;
        ray(ci, cj, ...g.cell(ml.t.x + Math.cos(a) * d, ml.t.y + Math.sin(a) * d), (i, j, end) => {
          if (!g.inside(i, j)) return;
          const q = j * g.w + i;
          if (end) {
            if (hit) L[q] = Math.min(6, L[q] + 0.9);
          } else L[q] = Math.max(-4, L[q] - 0.35);
        });
      });
    },
    'sensor',
  );
  n.timer(50, () => {
    if (started)
      tfPub.publish({ transforms: [tfStamped(sys, mapF, odomF, mo, sys.sched.stamp(now() + 100))] });
  });
  n.timer(every * 1000, () => {
    if (!L) return;
    for (let i = 0; i < L.length; i++) g.d[i] = L[i] > 0.6 ? 100 : L[i] < -0.3 ? 0 : L[i] === 0 ? -1 : g.d[i];
    mapPub.publish(g.msg(sys.sched.stamp(now()), mapF));
  });
  return p.forever();
}

export function ray(i0, j0, i1, j1, fn) {
  const di = Math.abs(i1 - i0);
  const dj = Math.abs(j1 - j0);
  const si = i0 < i1 ? 1 : -1;
  const sj = j0 < j1 ? 1 : -1;
  let e = di - dj;
  let i = i0;
  let j = j0;
  for (let k = 0; k < 2000; k++) {
    const end = i === i1 && j === j1;
    fn(i, j, end);
    if (end) return;
    const e2 = 2 * e;
    if (e2 > -dj) {
      e -= dj;
      i += si;
    }
    if (e2 < di) {
      e += di;
      j += sj;
    }
  }
}

async function mapSaver(p) {
  const { sys } = p;
  const c = rosContext(p);
  const f = c.args.indexOf('-f');
  let name = f >= 0 ? c.args[f + 1] : null;
  const t = c.args.indexOf('-t');
  const topic = t >= 0 ? c.args[t + 1] : 'map';
  if (f >= 0 && !name) {
    p.err('[ERROR] [map_saver_cli]: Incorrect number of arguments\n');
    return 1;
  }
  const n = c.node('map_saver');
  name ||= `map_${Math.floor(sys.sched.wallMs / 1000)}`;
  n.log(
    'info',
    '\n\tmap_saver lifecycle node launched. \n\tWaiting on external lifecycle transitions to activate\n\tSee https://design.ros2.org/articles/node_lifecycle.html for more information.',
  );
  n.log('info', 'Creating');
  n.log('info', 'Configuring');
  n.log('info', `Saving map from '${topic}' topic to '${name}' file`);
  n.log('warn', 'Free threshold unspecified. Setting it to default value: 0.250000');
  n.log('warn', 'Occupied threshold unspecified. Setting it to default value: 0.650000');
  let msg = null;
  n.sub(
    topic,
    'nav_msgs/msg/OccupancyGrid',
    (m) => {
      msg = m;
    },
    'latched',
  );
  for (let i = 0; i < 40 && !msg; i++) await p.sleep(100);
  if (!msg) {
    n.log('error', 'Failed to spin map subscription');
    n.log('info', 'Destroying');
    return 1;
  }
  const path = p.fs.abs(name, p.cwd);
  n.log('warn', 'Image format unspecified. Setting it to: pgm');
  n.log(
    'info',
    `Received a ${msg.info.width} X ${msg.info.height} map @ ${msg.info.resolution.toFixed(2)} m/pix`,
  );
  n.log('info', `Writing map occupancy data to ${name}.pgm`);
  try {
    writeMap(p.fs, path, Grid.from(msg));
  } catch {
    n.log('error', `Failed to write map for reason: Unable to open file ${name}.pgm`);
    return 1;
  }
  n.log('info', `Writing map metadata to ${name}.yaml`);
  n.log('info', 'Map saved');
  n.log('info', 'Map saved successfully');
  n.log('info', 'Destroying');
  sys.emit('mapsaved', { path, grid: Grid.from(msg), tty: p.tty, fs: p.fs });
  return 0;
}

async function mapServer(p) {
  const n = rosContext(p).node('map_server');
  n.declare('yaml_filename', { t: 'string', v: '' });
  n.declare('topic_name', { t: 'string', v: 'map' });
  n.declare('frame_id', { t: 'string', v: 'map' });
  let pub = null;
  let g = null;
  n.log(
    'info',
    '\n\tmap_server lifecycle node launched. \n\tWaiting on external lifecycle transitions to activate\n\tSee https://design.ros2.org/articles/node_lifecycle.html for more information.',
  );
  n.log('info', 'Creating');
  makeLifecycle(n, {
    configure() {
      n.log('info', 'Configuring');
      const f = n.get('yaml_filename');
      if (!f) {
        n.log('info', "yaml-filename parameter is empty, set map through '/map_server/load_map' service");
        return true;
      }
      n.log('info', `Loading yaml file: ${f}`);
      try {
        g = readMap(p.fs, p.fs.abs(f, p.cwd));
      } catch (e) {
        if (!e.friendly) throw e;
        n.log('error', e.message);
        n.log('error', `Failed to load map yaml file: ${f}`);
        return false;
      }
      n.log('info', `Read map ${f}: ${g.w} X ${g.h} map @ ${g.res.toFixed(2)} m/cell`);
      pub = n.pub(n.get('topic_name'), 'nav_msgs/msg/OccupancyGrid', 'latched');
      return true;
    },
    activate() {
      n.log('info', 'Activating');
      if (g) pub.publish(g.msg(p.sys.sched.stamp(), n.get('frame_id')));
    },
  });
  return p.forever();
}

async function amcl(p) {
  const { sys } = p;
  const n = rosContext(p).node('amcl');
  const buf = listen(n);
  const now = nodeClock(n);
  const D = (k, t, v) => n.declare(k, { t, v });
  const baseF = D('base_frame_id', 'string', 'base_footprint');
  const odomF = D('odom_frame_id', 'string', 'odom');
  const mapF = D('global_frame_id', 'string', 'map');
  const topic = D('scan_topic', 'string', 'scan');
  D('set_initial_pose', 'bool', false);
  for (const k of ['x', 'y', 'z', 'yaw']) D(`initial_pose.${k}`, 'double', 0);
  D('max_particles', 'integer', 2000);
  D('min_particles', 'integer', 500);
  let est = null;
  let err = null;
  let haveMap = false;
  let k = 0;
  let pose;
  let tf;
  let cloud;
  let last = null;
  let warn = 0;
  const put = (x, y, yaw) => {
    const r = realRobot(sys);
    n.log(
      'info',
      `Setting pose (${(now() / 1000).toFixed(6)}): ${x.toFixed(3)} ${y.toFixed(3)} ${yaw.toFixed(3)}`,
    );
    est = { x, y, yaw };
    err = r ? { x: x - r.x, y: y - r.y, yaw: normAngle(yaw - r.yaw) } : { x: 0, y: 0, yaw: 0 };
    n.localized = false;
  };
  makeLifecycle(n, {
    configure() {
      n.log('info', 'Configuring');
      pose = n.pub('amcl_pose', 'geometry_msgs/msg/PoseWithCovarianceStamped', 'latched');
      cloud = n.pub('particle_cloud', 'geometry_msgs/msg/PoseArray', 'sensor');
      tf = n.pub('/tf', 'tf2_msgs/msg/TFMessage', 'tf');
      n.sub(
        'map',
        'nav_msgs/msg/OccupancyGrid',
        () => {
          if (!haveMap) n.log('info', 'Received a map');
          haveMap = true;
        },
        'latched',
      );
      n.sub('initialpose', 'geometry_msgs/msg/PoseWithCovarianceStamped', (m) => {
        n.log('info', 'initialPoseReceived');
        if (m.header.frame_id !== mapF) {
          n.log(
            'warn',
            `Ignoring initial pose in frame "${m.header.frame_id}"; initial poses must be in the global frame, "${mapF}"`,
          );
          return;
        }
        if (n.state !== 'active') {
          n.log('warn', 'Received initial pose request, but AMCL is not yet in the active state');
          return;
        }
        put(m.pose.pose.position.x, m.pose.pose.position.y, quatYaw(m.pose.pose.orientation));
      });
    },
    activate() {
      n.log('info', 'Activating');
      if (n.get('set_initial_pose'))
        put(n.get('initial_pose.x'), n.get('initial_pose.y'), n.get('initial_pose.yaw'));
    },
    deactivate() {
      est = null;
    },
  });
  n.sub(
    topic,
    'sensor_msgs/msg/LaserScan',
    (s) => {
      if (n.state !== 'active' || !haveMap || !realRobot(sys)) return;
      if (staleClock(now, s.header.stamp)) {
        if (warn++ % 20 === 0)
          n.log(
            'info',
            `Message Filter dropping message: frame '${s.header.frame_id}' at time ${(stampMs(s.header.stamp) / 1000).toFixed(3)} for reason 'discarding message because the queue is full'`,
          );
        return;
      }
      if (!est) {
        if (warn++ % 20 === 0)
          n.log('warn', 'AMCL cannot publish a pose or update the transform. Please set the initial pose...');
        return;
      }
      const r = realRobot(sys);
      const ob = buf.try(odomF, baseF);
      if (!ob) {
        if (warn++ % 20 === 0)
          n.log('warn', `Failed to transform initial pose in time (no transform from ${odomF} to ${baseF})`);
        return;
      }
      const mounted = buf.try(baseF, s.header.frame_id);
      const skew = mounted ? Math.abs(quatYaw(mounted.tf.q)) > 0.3 && !r.mountYaw : false;
      const good = Math.hypot(err.x, err.y) < 1.2 && Math.abs(err.yaw) < 0.8 && !skew;
      const f = good ? 0.72 : 1;
      err = { x: err.x * f, y: err.y * f, yaw: err.yaw * f };
      n.localized = good && Math.hypot(err.x, err.y) < 0.15;
      est = { x: r.x + err.x, y: r.y + err.y, yaw: normAngle(r.yaw + err.yaw) };
      const mo = tfMul(tf2d(est.x, est.y, est.yaw), tfInv(ob.tf));
      tf.publish({ transforms: [tfStamped(sys, mapF, odomF, mo, sys.sched.stamp(now() + 100))] });
      const spread = 0.04 + Math.hypot(err.x, err.y) * 0.5;
      const hd = { stamp: s.header.stamp, frame_id: mapF };
      if (!last || Math.hypot(est.x - last.x, est.y - last.y) > 0.2 || k % 10 === 0) {
        last = est;
        const c = new Array(36).fill(0);
        c[0] = c[7] = spread ** 2;
        c[35] = 0.05;
        pose.publish({
          header: hd,
          pose: {
            pose: { position: { x: est.x, y: est.y, z: 0 }, orientation: yawQuat(est.yaw) },
            covariance: c,
          },
        });
      }
      if (k++ % 5 === 0)
        cloud.publish({
          header: hd,
          poses: Array.from({ length: 60 }, () => ({
            position: { x: est.x + r.rand.gauss() * spread, y: est.y + r.rand.gauss() * spread, z: 0 },
            orientation: yawQuat(est.yaw + r.rand.gauss() * (0.05 + Math.abs(err.yaw) * 0.4)),
          })),
        });
    },
    'sensor',
  );
  return p.forever();
}

export const mappingPackages = [
  {
    name: 'slam_toolbox',
    version: '2.9.0',
    desc: 'This package provides a sped up improved slam karto with updated SDK and visualization and modification toolsets',
    execs: { async_slam_toolbox_node: slamToolbox, sync_slam_toolbox_node: slamToolbox },
    launch: {
      'online_async_launch.py': {
        ir: [
          { type: 'arg', name: 'use_sim_time', default: 'true', desc: 'Use simulation/Gazebo clock' },
          {
            type: 'node',
            pkg: 'slam_toolbox',
            exec: 'async_slam_toolbox_node',
            name: 'slam_toolbox',
            output: 'screen',
            params: [{ use_sim_time: { s: 'config', name: 'use_sim_time' } }],
          },
        ],
      },
    },
  },
  {
    name: 'nav2_map_server',
    version: '1.4.0',
    desc: 'Refactored map server for ROS2 Navigation',
    execs: { map_saver_cli: mapSaver, map_server: mapServer },
  },
  {
    name: 'nav2_amcl',
    version: '1.4.0',
    desc: 'amcl is a probabilistic localization system for a robot moving in 2D.',
    execs: { amcl },
  },
];
