// Nav2: costmaps, an A* planner, a pure-pursuit controller and the behaviour
// that ties them together. Parameters have the names and effects of the real ones.
import { friendly, rosContext, Node } from '../engine/machine.js';
import { listen } from '../engine/tf.js';
import { makeLifecycle } from '../engine/packages.js';
import { clamp, normAngle, quatYaw, yawQuat } from '../engine/util.js';
import { Grid, distances, nodeClock } from './mapping.js';
import { stampMs } from '../engine/sched.js';

const hubs = new WeakMap();
function hub(sys, domain) {
  let m = hubs.get(sys);
  if (!m) {
    m = new Map();
    hubs.set(sys, m);
  }
  if (!m.has(domain)) m.set(domain, {});
  return m.get(domain);
}
const up = (n) => n && n.alive && n.state === 'active';
const fx = (x) => x.toFixed(2);

// ---- costmaps ----
function costmapNode(p, ctx, name, local) {
  const { sys } = p;
  const n = new Node(sys, { name, ns: `/${name}`, proc: p, net: ctx.net, overrides: ctx.overrides });
  p.nodes.add(n);
  const D = (k, t, v, d) => n.declare(k, { t, v }, d);
  D('global_frame', 'string', local ? 'odom' : 'map');
  D('robot_base_frame', 'string', 'base_link');
  D('resolution', 'double', 0.05);
  D('robot_radius', 'double', 0.18);
  D('track_unknown_space', 'bool', true);
  D(
    'plugins',
    'string_array',
    local ? ['obstacle_layer', 'inflation_layer'] : ['static_layer', 'obstacle_layer', 'inflation_layer'],
  );
  D('obstacle_layer.enabled', 'bool', true);
  D('obstacle_layer.observation_sources', 'string', 'scan');
  D('obstacle_layer.scan.topic', 'string', '/scan');
  D('inflation_layer.inflation_radius', 'double', 0.45);
  D('inflation_layer.cost_scaling_factor', 'double', 3);
  n.map = null;
  n.hits = [];
  n.version = 0;
  if (!local)
    n.sub(
      '/map',
      'nav_msgs/msg/OccupancyGrid',
      (m) => {
        n.log(
          'info',
          `StaticLayer: Resizing costmap to ${m.info.width} X ${m.info.height} at ${m.info.resolution.toFixed(6)} m/pix`,
        );
        n.map = Grid.from(m);
        n.cost = null;
      },
      'latched',
    );
  const buf = listen(n);
  n.buf = buf;
  n.sub(
    n.get('obstacle_layer.scan.topic'),
    'sensor_msgs/msg/LaserScan',
    (s) => {
      if (!n.get('obstacle_layer.enabled') || !n.on) return;
      const f = buf.try('map', s.header.frame_id);
      if (!f) return;
      const yaw = quatYaw(f.tf.q);
      const pts = [];
      s.ranges.forEach((r, i) => {
        if (Number.isFinite(r) && r < 3) {
          const a = yaw + s.angle_min + i * s.angle_increment;
          pts.push([f.tf.t.x + Math.cos(a) * r, f.tf.t.y + Math.sin(a) * r]);
        }
      });
      n.hits.push(pts);
      if (n.hits.length > 12) n.hits.shift();
    },
    'sensor',
  );
  const pub = n.pub('~/costmap'.replace('~', `/${name}`), 'nav_msgs/msg/OccupancyGrid', 'latched');
  n.clear = () => {
    n.hits = [];
    n.log('info', `Received request to clear entirely the ${name}`);
  };
  n.serve(`clear_entirely_${name}`, 'nav2_msgs/srv/ClearEntireCostmap', (r, done) => {
    n.clear();
    done({});
  });
  n.build = () => {
    const g = n.map;
    if (!g) return null;
    const src = new Uint8Array(g.w * g.h);
    for (let i = 0; i < src.length; i++) src[i] = g.d[i] >= 65 ? 1 : 0;
    // Hits that match a mapped wall add nothing; the rest are new obstacles.
    for (const h of n.hits)
      for (const [x, y] of h) {
        const [i, j] = g.cell(x, y);
        if (!g.inside(i, j) || src[j * g.w + i]) continue;
        let near = false;
        for (let a = -2; a <= 2 && !near; a++)
          for (let b = -2; b <= 2; b++)
            if (g.inside(i + a, j + b) && g.d[(j + b) * g.w + i + a] >= 65) {
              near = true;
              break;
            }
        if (!near) src[j * g.w + i] = 1;
      }
    const d = distances(src, g.w, g.h);
    const c = new Uint8Array(src.length);
    const rr = n.get('robot_radius');
    const ir = n.get('inflation_layer.inflation_radius');
    const k = n.get('inflation_layer.cost_scaling_factor');
    for (let i = 0; i < c.length; i++) {
      const m = d[i] * g.res;
      c[i] = src[i]
        ? 254
        : m <= rr
          ? 253
          : m <= ir
            ? Math.max(1, Math.round(252 * Math.exp(-k * (m - rr))))
            : g.d[i] < 0
              ? 255
              : 0;
    }
    n.cost = c;
    n.grid = g;
    return c;
  };
  n.timer(local ? 500 : 1000, () => {
    if (!n.on) return;
    const src = local ? hub(sys, ctx.net.domain).global : n;
    if (!src?.map) return;
    if (!src.build()) return;
    const g = src.grid;
    const pct = (v) => (v === 255 ? -1 : v >= 254 ? 100 : v === 253 ? 99 : Math.round((v / 252) * 98));
    const st = sys.sched.stamp();
    if (!local) {
      const o = new Grid(g.w, g.h, g.res, g.ox, g.oy);
      for (let i = 0; i < o.d.length; i++) o.d[i] = pct(src.cost[i]);
      pub.publish(o.msg(st));
      return;
    }
    const pose = buf.try('map', 'base_link') || buf.try('map', 'base_footprint');
    if (!pose) return;
    const w = Math.round(3 / g.res);
    const [ci, cj] = g.cell(pose.tf.t.x, pose.tf.t.y);
    const o = new Grid(w, w, g.res, g.ox + (ci - w / 2) * g.res, g.oy + (cj - w / 2) * g.res);
    for (let j = 0; j < w; j++)
      for (let i = 0; i < w; i++) {
        const a = ci - w / 2 + i;
        const b = cj - w / 2 + j;
        if (g.inside(a, b)) o.d[j * w + i] = pct(src.cost[b * g.w + a]);
      }
    pub.publish(o.msg(st));
  });
  return n;
}

// ---- planner ----
export function plan(g, cost, from, to, tol = 0.5) {
  const [si, sj] = g.cell(...from);
  let [gi, gj] = g.cell(...to);
  const at = (i, j) => (g.inside(i, j) ? cost[j * g.w + i] : 254);
  if (!g.inside(gi, gj))
    return {
      error: `The goal sent to the planner is off the global costmap. Planning will always fail to this goal.`,
      off: true,
    };
  if (at(gi, gj) >= 253 && at(gi, gj) !== 255) {
    let best = null;
    let bd = tol / g.res;
    const r = Math.ceil(bd);
    for (let a = -r; a <= r; a++)
      for (let b = -r; b <= r; b++) {
        const d = Math.hypot(a, b);
        const c = at(gi + a, gj + b);
        if (d <= bd && c < 253) {
          bd = d;
          best = [gi + a, gj + b];
        }
      }
    if (!best) return { error: 'occupied' };
    [gi, gj] = best;
  }
  const N = g.w * g.h;
  const G = new Float32Array(N).fill(Infinity);
  const from_ = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const heap = [];
  const push = (f, n) => {
    heap.push([f, n]);
    let i = heap.length - 1;
    while (i) {
      const q = (i - 1) >> 1;
      if (heap[q][0] <= heap[i][0]) break;
      [heap[q], heap[i]] = [heap[i], heap[q]];
      i = q;
    }
  };
  const pop = () => {
    const t = heap[0];
    const l = heap.pop();
    if (heap.length) {
      heap[0] = l;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[i], heap[c]] = [heap[c], heap[i]];
        i = c;
      }
    }
    return t[1];
  };
  const s = sj * g.w + si;
  const t = gj * g.w + gi;
  if (!g.inside(si, sj)) return { error: 'start' };
  G[s] = 0;
  push(0, s);
  while (heap.length) {
    const n = pop();
    if (done[n]) continue;
    done[n] = 1;
    if (n === t) break;
    const i = n % g.w;
    const j = (n / g.w) | 0;
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        if (!a && !b) continue;
        const c = at(i + a, j + b);
        const esc = Math.hypot(i + a - si, j + b - sj) < 5 && c === 253;
        if (c >= 253 && c !== 255 && !esc) continue;
        if (!g.inside(i + a, j + b)) continue;
        const m = (j + b) * g.w + i + a;
        const step = (a && b ? 1.4142 : 1) * (1 + (c === 255 ? 60 : c) / 45);
        const v = G[n] + step;
        if (v < G[m]) {
          G[m] = v;
          from_[m] = n;
          push(v + Math.hypot(i + a - gi, j + b - gj), m);
        }
      }
  }
  if (!done[t]) return { error: 'blocked' };
  const pts = [];
  for (let n = t; n >= 0; n = from_[n]) pts.push(g.center(n % g.w, (n / g.w) | 0));
  pts.reverse();
  if (at(...g.cell(...to)) < 253) pts[pts.length - 1] = [...to];
  for (let k = 0; k < 30; k++)
    for (let i = 1; i < pts.length - 1; i++) {
      const x = pts[i][0] + 0.45 * (pts[i - 1][0] + pts[i + 1][0] - 2 * pts[i][0]);
      const y = pts[i][1] + 0.45 * (pts[i - 1][1] + pts[i + 1][1] - 2 * pts[i][1]);
      if (at(...g.cell(x, y)) <= Math.max(60, at(...g.cell(...pts[i])))) pts[i] = [x, y];
    }
  return { path: pts };
}

const server = (name, make) => async (p) => {
  const c = rosContext(p);
  const n = c.node(name);
  const h = hub(p.sys, c.net.domain);
  n.buf = listen(n);
  n.now = nodeClock(n);
  h[name] = n;
  n.hub = h;
  n.log(
    'info',
    `\n\t${name} lifecycle node launched. \n\tWaiting on external lifecycle transitions to activate\n\tSee https://design.ros2.org/articles/node_lifecycle.html for more information.`,
  );
  n.log('info', 'Creating');
  const hk = make(n, p, c, h) || {};
  makeLifecycle(n, {
    configure() {
      n.log('info', 'Configuring');
      return hk.configure?.();
    },
    activate() {
      n.log('info', 'Activating');
      return hk.activate?.();
    },
    deactivate() {
      n.log('info', 'Deactivating');
      hk.deactivate?.();
    },
    cleanup() {
      n.log('info', 'Cleaning up');
      hk.cleanup?.();
    },
  });
  p.defer(() => {
    if (h[name] === n) delete h[name];
  });
  return p.forever();
};

// Since Kilted, Nav2 sends its speeds with a time stamp unless a parameter says otherwise.
const speeds = (n, topic) => {
  if (!n.params.has('enable_stamped_cmd_vel')) n.declare('enable_stamped_cmd_vel', { t: 'bool', v: true });
  const s = n.get('enable_stamped_cmd_vel');
  const e = n.pub(topic, s ? 'geometry_msgs/msg/TwistStamped' : 'geometry_msgs/msg/Twist', 1);
  return {
    publish: (m) =>
      e.publish(s ? { header: { stamp: n.sys.sched.stamp(n.now()), frame_id: 'base_link' }, twist: m } : m),
  };
};
const robotPose = (n) => {
  const f = n.buf.try('map', 'base_link') || n.buf.try('map', 'base_footprint');
  return f && { x: f.tf.t.x, y: f.tf.t.y, yaw: quatYaw(f.tf.q), t: f.t };
};
const pathMsg = (sys, now, pts) => ({
  header: { stamp: sys.sched.stamp(now()), frame_id: 'map' },
  poses: pts.map(([x, y], i) => ({
    header: { stamp: sys.sched.stamp(now()), frame_id: 'map' },
    pose: {
      position: { x, y, z: 0 },
      orientation: yawQuat(i + 1 < pts.length ? Math.atan2(pts[i + 1][1] - y, pts[i + 1][0] - x) : 0),
    },
  })),
});

const plannerServer = server('planner_server', (n, p, c, h) => {
  n.declare('expected_planner_frequency', { t: 'double', v: 1 });
  n.declare('planner_plugins', { t: 'string_array', v: ['GridBased'] });
  n.declare('GridBased.plugin', { t: 'string', v: 'nav2_navfn_planner::NavfnPlanner' });
  n.declare('GridBased.tolerance', { t: 'double', v: 0.5 });
  n.declare('GridBased.use_astar', { t: 'bool', v: true });
  n.declare('GridBased.allow_unknown', { t: 'bool', v: true });
  const g = costmapNode(p, c, 'global_costmap', false);
  h.global = g;
  let pub;
  n.make = (from, to) => {
    if (!g.map) return { error: 'nomap' };
    g.build();
    const tol = n.get('GridBased.tolerance');
    const r = plan(g.grid, g.cost, [from.x, from.y], to, tol);
    if (r.path) pub.publish(pathMsg(p.sys, n.now, r.path));
    else {
      if (r.off) n.log('warn', r.error);
      else n.log('warn', `GridBased: failed to create plan with tolerance ${tol.toFixed(2)}.`);
      n.log(
        'warn',
        `Planning algorithm GridBased failed to generate a valid path to (${fx(to[0])}, ${fx(to[1])})`,
      );
      n.log('warn', '[compute_path_to_pose] [ActionServer] Aborting handle.');
    }
    return r;
  };
  // One path through all places. The first leg that cannot be planned decides.
  n.through = (from, list) => {
    if (list.length === 1) return n.make(from, list[0]);
    if (!g.map) return { error: 'nomap' };
    g.build();
    const tol = n.get('GridBased.tolerance');
    const all = [];
    let at = [from.x, from.y];
    for (const to of list) {
      const r = plan(g.grid, g.cost, at, to, tol);
      if (!r.path) {
        n.log(
          'warn',
          `Planning algorithm GridBased failed to generate a valid path to (${fx(to[0])}, ${fx(to[1])})`,
        );
        return r;
      }
      all.push(...(all.length ? r.path.slice(1) : r.path));
      at = r.path.at(-1);
    }
    pub.publish(pathMsg(p.sys, n.now, all));
    return { path: all };
  };
  const NO = { nomap: 208, start: 205, occupied: 206, blocked: 208 };
  const serve = (name, type, places, base) =>
    n.actionServer(name, type, {
      goal: () => n.state === 'active',
      execute(a) {
        const q = a.goal;
        const at = q.use_start ? { x: q.start.pose.position.x, y: q.start.pose.position.y } : robotPose(n);
        const t0 = p.sys.sched.now;
        if (!at) {
          a.abort({ error_code: base + 2, error_msg: 'Unable to get start pose' });
          return;
        }
        const list = places(q);
        if (!list.length) {
          a.abort({ error_code: base + 9, error_msg: 'No viapoints given' });
          return;
        }
        const r = n.through(at, list);
        if (r.path)
          a.succeed({
            path: pathMsg(p.sys, n.now, r.path),
            planning_time: { sec: 0, nanosec: Math.round((p.sys.sched.now - t0 + 12) * 1e6) },
            error_code: 0,
          });
        else
          a.abort({
            error_code: r.off ? base + 4 : base + ((NO[r.error] || 208) - 200),
            error_msg: r.off ? r.error : 'Failed to create plan',
          });
      },
    });
  const xy = (q) => [q.pose.position.x, q.pose.position.y];
  return {
    configure() {
      serve('compute_path_to_pose', 'nav2_msgs/action/ComputePathToPose', (q) => [xy(q.goal)], 200);
      serve(
        'compute_path_through_poses',
        'nav2_msgs/action/ComputePathThroughPoses',
        (q) => q.goals.goals.map(xy),
        300,
      );
      n.log('info', 'Created global planner plugin GridBased of type nav2_navfn_planner::NavfnPlanner');
      pub = n.pub('plan', 'nav_msgs/msg/Path', 10);
    },
    activate() {
      g.on = true;
      if (!g.buf.try('map', 'base_link'))
        g.log(
          'info',
          'Timed out waiting for transform from base_link to map to become available, tf error: Invalid frame ID "map" passed to canTransform argument target_frame - frame does not exist',
        );
    },
    deactivate() {
      g.on = false;
    },
  };
});

const controllerServer = server('controller_server', (n, p, c, h) => {
  const D = (k, v) => n.declare(k, { t: 'double', v });
  D('controller_frequency', 20);
  D('general_goal_checker.xy_goal_tolerance', 0.25);
  D('general_goal_checker.yaw_goal_tolerance', 0.25);
  n.declare('FollowPath.plugin', {
    t: 'string',
    v: 'nav2_regulated_pure_pursuit_controller::RegulatedPurePursuitController',
  });
  D('FollowPath.desired_linear_vel', 0.4);
  D('FollowPath.lookahead_dist', 0.45);
  D('FollowPath.rotate_to_heading_angular_vel', 1.4);
  const l = costmapNode(p, c, 'local_costmap', true);
  h.local = l;
  let pub;
  n.send = (v, w) => pub.publish({ linear: { x: v, y: 0, z: 0 }, angular: { x: 0, y: 0, z: w } });
  // One control step. Returns 'done', 'stuck' or null.
  n.follow = (pose, path, goalYaw, st) => {
    const G = path.at(-1);
    const dg = Math.hypot(G[0] - pose.x, G[1] - pose.y);
    const xy = n.get('general_goal_checker.xy_goal_tolerance');
    const wMax = n.get('FollowPath.rotate_to_heading_angular_vel');
    if (dg < Math.min(xy, 0.25) * 0.6 || st.there) {
      st.there = true;
      const e = normAngle(goalYaw - pose.yaw);
      if (Math.abs(e) < n.get('general_goal_checker.yaw_goal_tolerance') * 0.6) {
        n.send(0, 0);
        return 'done';
      }
      n.send(0, clamp(e * 2.2, -wMax, wMax));
      return null;
    }
    let best = 0;
    let bd = Infinity;
    path.forEach((q, i) => {
      const d = Math.hypot(q[0] - pose.x, q[1] - pose.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    const L = n.get('FollowPath.lookahead_dist');
    let i = best;
    while (i < path.length - 1 && Math.hypot(path[i][0] - pose.x, path[i][1] - pose.y) < L) i++;
    const e = normAngle(Math.atan2(path[i][1] - pose.y, path[i][0] - pose.x) - pose.yaw);
    st.left = 0;
    for (let k = best; k < path.length - 1; k++)
      st.left += Math.hypot(path[k + 1][0] - path[k][0], path[k + 1][1] - path[k][1]);
    if (Math.abs(e) > 0.9) {
      n.send(0, clamp(e * 2, -wMax, wMax));
      return null;
    }
    const src = h.global;
    let near = 0;
    if (src?.cost) {
      const [a, b] = src.grid.cell(pose.x, pose.y);
      near = src.grid.inside(a, b) ? src.cost[b * src.grid.w + a] : 0;
      if (near === 255) near = 0;
    }
    const v =
      n.get('FollowPath.desired_linear_vel') *
      clamp(1 - near / 420, 0.4, 1) *
      clamp(1 - Math.abs(e) * 0.6, 0.3, 1) *
      clamp(dg / 0.45, 0.25, 1);
    n.send(v, clamp(((2 * Math.sin(e)) / L) * v + e * 0.6, -wMax, wMax));
    return null;
  };
  return {
    configure() {
      n.log(
        'info',
        'Created controller : FollowPath of type nav2_regulated_pure_pursuit_controller::RegulatedPurePursuitController',
      );
      n.log('info', 'Controller Server has FollowPath  controllers available.');
      pub = speeds(n, 'cmd_vel_nav');
    },
    activate() {
      l.on = true;
    },
    deactivate() {
      l.on = false;
    },
  };
});

const smoother = server('velocity_smoother', (n) => {
  n.declare('max_velocity', { t: 'double_array', v: [0.5, 0, 2] });
  n.declare('enable_stamped_cmd_vel', { t: 'bool', v: true });
  let out;
  return {
    configure() {
      const s = n.get('enable_stamped_cmd_vel');
      n.sub(
        'cmd_vel_nav',
        s ? 'geometry_msgs/msg/TwistStamped' : 'geometry_msgs/msg/Twist',
        (x) => {
          if (n.state !== 'active') return;
          const m = s ? x.twist : x;
          const [vx, , wz] = n.get('max_velocity');
          out.publish({
            linear: { x: clamp(m.linear.x, -vx, vx), y: 0, z: 0 },
            angular: { x: 0, y: 0, z: clamp(m.angular.z, -wz, wz) },
          });
        },
        1,
      );
      out = speeds(n, 'cmd_vel');
    },
  };
});

const behaviorServer = server('behavior_server', (n, p, c, h) => {
  let pub;
  const out = (w) => pub.publish({ linear: { x: 0, y: 0, z: 0 }, angular: { x: 0, y: 0, z: w } });
  n.spinBy = (a, done) => {
    let turned = 0;
    let last = null;
    const t = n.timer(50, () => {
      const r = robotPose(n) || { yaw: p.sys.robot?.odom.yaw ?? 0 };
      if (last !== null) turned += Math.abs(normAngle(r.yaw - last));
      last = r.yaw;
      if (turned >= Math.abs(a) - 0.05) {
        t.cancel();
        out(0);
        done(turned);
      } else out(Math.sign(a) * 1);
    });
    return t;
  };
  return {
    configure() {
      n.log('info', 'Creating behavior plugin spin of type nav2_behaviors::Spin');
      pub = speeds(n, 'cmd_vel');
      n.actionServer('spin', 'nav2_msgs/action/Spin', {
        goal: () => n.state === 'active',
        execute(g) {
          n.log('info', `Running spin`);
          const t = n.spinBy(g.goal.target_yaw, () => {
            n.log('info', 'spin completed successfully');
            g.succeed({ total_elapsed_time: { sec: 3, nanosec: 0 }, error_code: 0 });
          });
          g.onCancel = () => {
            t.cancel();
            out(0);
            g.canceled({});
          };
        },
      });
      drive('drive_on_heading', 'nav2_msgs/action/DriveOnHeading', 'DriveOnHeading', 1, 720);
      drive('backup', 'nav2_msgs/action/BackUp', 'BackUp', -1, 710);
      n.actionServer('wait', 'nav2_msgs/action/Wait', {
        goal: () => n.state === 'active',
        execute(g) {
          n.log('info', 'Running wait');
          const ms = g.goal.time.sec * 1000 + g.goal.time.nanosec / 1e6;
          const t0 = p.sys.sched.now;
          const t = n.timer(100, () => {
            const left = ms - (p.sys.sched.now - t0);
            if (left <= 0) {
              t.cancel();
              n.log('info', 'wait completed successfully');
              g.succeed({ total_elapsed_time: secs(ms), error_code: 0 });
            } else g.feedback({ time_left: secs(left) });
          });
          g.onCancel = () => {
            t.cancel();
            g.canceled({});
          };
        },
      });
    },
  };
  // Straight on or back, by odometry, as long as nothing is in the way.
  function drive(name, type, label, dir, base) {
    n.actionServer(name, type, {
      goal: () => n.state === 'active',
      execute(g) {
        const far = Math.abs(g.goal.target.x);
        const v = Math.abs(g.goal.speed) || 0.025;
        const t0 = p.sys.sched.now;
        const allow = g.goal.time_allowance.sec * 1000 + g.goal.time_allowance.nanosec / 1e6;
        const at = () => {
          const f = n.buf.try('odom', 'base_link') || n.buf.try('odom', 'base_footprint');
          return f && { x: f.tf.t.x, y: f.tf.t.y };
        };
        const from = at();
        n.log('info', `Running ${name}`);
        const stop = (f) => {
          t.cancel();
          pub.publish({});
          f();
        };
        const bad = (code, msg) =>
          stop(() => {
            n.log('warn', msg);
            g.abort({ total_elapsed_time: secs(p.sys.sched.now - t0), error_code: code, error_msg: msg });
          });
        const t = n.timer(100, () => {
          const r = at();
          if (!r || !from) {
            bad(base + 2, 'Current robot pose is not available.');
            return;
          }
          const gone = Math.hypot(r.x - from.x, r.y - from.y);
          g.feedback({ distance_traveled: gone });
          if (gone >= far) {
            stop(() => {
              n.log('info', `${name} completed successfully`);
              g.succeed({ total_elapsed_time: secs(p.sys.sched.now - t0), error_code: 0 });
            });
            return;
          }
          if (allow > 0 && p.sys.sched.now - t0 > allow) {
            bad(base + 1, `Exceeded time allowance before reaching the ${label} goal - Exiting ${label}`);
            return;
          }
          const m = robotPose(n);
          const { global: gm } = h;
          if (m && gm?.cost && !g.goal.disable_collision_checks)
            for (let d = 0.05; d <= Math.min(far - gone, v * 2) + 0.05; d += 0.05) {
              const [i, j] = gm.grid.cell(m.x + Math.cos(m.yaw) * d * dir, m.y + Math.sin(m.yaw) * d * dir);
              if (
                gm.grid.inside(i, j) &&
                gm.cost[j * gm.grid.w + i] >= 253 &&
                gm.cost[j * gm.grid.w + i] !== 255
              ) {
                bad(base + 4, `Collision Ahead - Exiting ${label}`);
                return;
              }
            }
          pub.publish({ linear: { x: v * dir, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } });
        });
        g.onCancel = () => stop(() => g.canceled({}));
      },
    });
  }
});
const secs = (ms) => ({ sec: Math.floor(ms / 1000), nanosec: Math.round((ms % 1000) * 1e6) });

const btNavigator = server('bt_navigator', (n, p, c, h) => {
  const { sys } = p;
  n.declare('global_frame', { t: 'string', v: 'map' });
  n.declare('robot_base_frame', { t: 'string', v: 'base_link' });
  n.declare('default_nav_to_pose_bt_xml', { t: 'string', v: '' });
  let job = null;
  const end = (ok, msg, code = 0) => {
    const j = job;
    if (!j) return;
    job = null;
    j.t.cancel();
    if (up(h.controller_server)) h.controller_server.send(0, 0);
    if (ok === 'canceled') {
      n.log('info', 'Goal canceled');
      j.done('canceled');
    } else if (ok) {
      n.log('info', 'Goal succeeded');
      j.done('ok');
    } else {
      n.log('error', `Goal failed${msg ? ` error_code:${code} error_msg:'${msg}'` : ''}`);
      j.done('failed', msg, code);
    }
  };
  // done(result, message, code); fb(feedback)
  n.navigate = (pose, done, fb, via = []) => {
    const at = robotPose(n);
    const to = [pose.pose.position.x, pose.pose.position.y];
    const yaw = quatYaw(pose.pose.orientation);
    if (!at) {
      n.log('error', 'Initial robot pose is not available.');
      done('failed', 'Initial robot pose is not available.', 9002);
      return;
    }
    if (job) {
      const old = job;
      job = null;
      old.t.cancel();
      old.done('failed', 'preempted');
    }
    n.log(
      'info',
      via.length
        ? `Begin navigating from current location through ${via.length + 1} poses to (${fx(to[0])}, ${fx(to[1])})`
        : `Begin navigating from current location (${fx(at.x)}, ${fx(at.y)}) to (${fx(to[0])}, ${fx(to[1])})`,
    );
    const st = {};
    let path = null;
    let tick = 0;
    let fails = 0;
    let hold = 0;
    const t0 = sys.sched.now;
    let recov = 0;
    let stuck = { x: at.x, y: at.y, t: sys.sched.now };
    const j = { done, to };
    job = j;
    j.t = n.timer(50, () => {
      if (job !== j) return;
      const r = robotPose(n);
      if (!r) return end(false, 'Transform data too old when converting from odom to map', 9002);
      if (!up(h.planner_server) || !up(h.controller_server))
        return end(false, 'ComputePathToPose action server is not available', 201);
      if (hold > sys.sched.now) return undefined;
      if (tick++ % 20 === 0) {
        while (via.length && Math.hypot(via[0][0] - r.x, via[0][1] - r.y) < 0.7) via.shift(); // passed
        const res = h.planner_server.through(r, [...via, to]);
        if (res.path) {
          if (!path) h.controller_server.log('info', 'Received a goal, begin computing control effort.');
          else if (tick % 100 === 1) h.controller_server.log('info', 'Passing new path to controller.');
          path = res.path;
        } else {
          fails++;
          recov++;
          path = null;
          h.controller_server.send(0, 0);
          if (fails > 3)
            return end(
              false,
              res.off ? 'Goal is outside the map' : 'GridBased plugin failed to plan',
              res.off ? 204 : 208,
            );
          if (fails === 1 && h.global) {
            h.global.hits = [];
            h.global.log('info', 'Received request to clear entirely the global_costmap');
          } else if (up(h.behavior_server)) {
            h.behavior_server.log('info', 'Running wait');
          }
          hold = sys.sched.now + 900;
          tick = 0;
          return undefined;
        }
      }
      const s = h.controller_server.follow(r, path, yaw, st);
      if (s === 'done') {
        h.controller_server.log('info', 'Reached the goal!');
        return end(true);
      }
      if (Math.hypot(r.x - stuck.x, r.y - stuck.y) > 0.1 || st.there)
        stuck = { x: r.x, y: r.y, t: sys.sched.now };
      if (sys.sched.now - stuck.t > 12000) {
        h.controller_server.log('error', 'Failed to make progress');
        recov++;
        if (recov > 3) return end(false, 'Failed to make progress', 105);
        stuck.t = sys.sched.now;
        if (up(h.behavior_server)) {
          hold = sys.sched.now + 7000;
          h.behavior_server.log('info', 'Running spin');
          h.behavior_server.spinBy(1.57, () => {
            hold = 0;
          });
        }
      }
      if (tick % 10 === 0) {
        const e = (sys.sched.now - t0) / 1000;
        const left = st.left ?? Math.hypot(to[0] - r.x, to[1] - r.y);
        const eta = left / 0.35;
        fb?.({
          current_pose: {
            header: { stamp: sys.sched.stamp(n.now()), frame_id: 'map' },
            pose: { position: { x: r.x, y: r.y, z: 0 }, orientation: yawQuat(r.yaw) },
          },
          navigation_time: { sec: Math.floor(e), nanosec: Math.round((e % 1) * 1e9) },
          estimated_time_remaining: { sec: Math.floor(eta), nanosec: Math.round((eta % 1) * 1e9) },
          number_of_recoveries: recov,
          distance_remaining: left,
          number_of_poses_remaining: via.length + 1,
        });
      }
      return undefined;
    });
  };
  n.stop = () => end('canceled');
  return {
    configure() {
      n.actionServer('navigate_to_pose', 'nav2_msgs/action/NavigateToPose', {
        goal: () => {
          if (n.state !== 'active') {
            n.log('warn', '[navigate_to_pose] [ActionServer] Action server is inactive. Rejecting the goal.');
            return false;
          }
          return true;
        },
        execute(g) {
          const f = g.goal.pose.header.frame_id;
          if (f && f !== 'map') {
            n.log(
              'error',
              `Failed to transform a goal pose provided with frame_id '${f}' to the global frame 'map'.`,
            );
            g.abort({
              error_code: 9002,
              error_msg: `Failed to transform a goal pose provided with frame_id '${f}' to the global frame 'map'.`,
            });
            return;
          }
          if (!f) {
            n.log(
              'error',
              "Failed to transform a goal pose provided with frame_id '' to the global frame 'map'.",
            );
            g.abort({ error_code: 9002, error_msg: 'goal pose has an empty frame_id' });
            return;
          }
          g.onCancel = () => n.stop();
          n.navigate(
            g.goal.pose,
            (r, msg, code) =>
              r === 'ok'
                ? g.succeed({ error_code: 0 })
                : r === 'canceled'
                  ? g.canceled({})
                  : g.abort({ error_code: code || 9000, error_msg: msg || '' }),
            (fb) => g.feedback(fb),
          );
        },
      });
      n.actionServer('navigate_through_poses', 'nav2_msgs/action/NavigateThroughPoses', {
        goal: (q) => {
          if (n.state !== 'active') {
            n.log(
              'warn',
              '[navigate_through_poses] [ActionServer] Action server is inactive. Rejecting the goal.',
            );
            return false;
          }
          return !q?.poses || q.poses.goals.length > 0;
        },
        execute(g) {
          const list = g.goal.poses.goals;
          if (!list.length) {
            g.succeed({ error_code: 0 });
            return;
          }
          const f = list.find((x) => x.header.frame_id !== 'map');
          if (f) {
            n.log(
              'error',
              `Failed to transform a goal pose provided with frame_id '${f.header.frame_id}' to the global frame 'map'.`,
            );
            g.abort({ error_code: 9102, error_msg: 'Failed to transform a goal pose' });
            return;
          }
          g.onCancel = () => n.stop();
          n.navigate(
            list.at(-1),
            (r, msg, code) =>
              r === 'ok'
                ? g.succeed({ error_code: 0 })
                : r === 'canceled'
                  ? g.canceled({})
                  : g.abort({ error_code: code || 9100, error_msg: msg || '' }),
            (fb) => g.feedback(fb),
            list.slice(0, -1).map((x) => [x.pose.position.x, x.pose.position.y]),
          );
        },
      });
      n.sub(
        'goal_pose',
        'geometry_msgs/msg/PoseStamped',
        (m) => {
          if (n.state === 'active') n.navigate(m, () => {});
        },
        10,
      );
    },
  };
});

const waypointFollower = server('waypoint_follower', (n, p, c, h) => ({
  configure() {
    n.actionServer('follow_waypoints', 'nav2_msgs/action/FollowWaypoints', {
      goal: () => n.state === 'active' && up(h.bt_navigator),
      execute(g) {
        const list = g.goal.poses;
        const missed = [];
        let stop = false;
        n.log('info', `Received follow waypoint request with ${list.length} waypoints.`);
        g.onCancel = () => {
          stop = true;
          h.bt_navigator.stop();
        };
        const next = (i) => {
          if (stop) {
            g.canceled({ missed_waypoints: missed });
            return;
          }
          if (i === list.length) {
            n.log('info', `Completed all ${list.length} waypoints requested.`);
            g.succeed({ missed_waypoints: missed, error_code: 0 });
            return;
          }
          g.feedback({ current_waypoint: i });
          h.bt_navigator.navigate(list[i], (r) => {
            if (r === 'failed') {
              n.log('warn', `Failed to process waypoint ${i}, moving to next.`);
              missed.push(i);
            } else if (r === 'ok')
              n.log('info', `Succeeded processing waypoint ${i}, processing waypoint task execution`);
            next(i + 1);
          });
        };
        next(0);
      },
    });
  },
}));

async function lifecycleManager(p) {
  const { sys } = p;
  const n = rosContext(p).node('lifecycle_manager');
  const auto = n.declare('autostart', { t: 'bool', v: false });
  const names = n.declare('node_names', { t: 'string_array', v: [] });
  n.log('info', 'Creating');
  const find = (x) => [...sys.graph.nodes].find((k) => k.fq === `/${x}` && sys.graph.sees(k.net, n.net));
  const all = async (list, verb, word) => {
    for (const x of list) {
      let k;
      for (let i = 0; i < 50 && !(k = find(x))?.transition; i++) {
        if (i === 20) n.log('info', `Waiting for service ${x}/get_state...`);
        await p.sleep(100);
      }
      if (!k?.transition) {
        n.log('error', `Failed to change state for node: ${x}`);
        return false;
      }
      n.log('info', `${word} ${x}`);
      if (
        !(await p.wait(
          new Promise((r) =>
            k.transition(verb, (ok) => {
              sys.sched.woke = true;
              r(ok);
            }),
          ),
        ))
      ) {
        n.log('error', `Failed to change state for node: ${x}`);
        return false;
      }
      if (verb === 'activate') n.log('info', `Server ${x} connected with bond.`);
    }
    return true;
  };
  const start = async () => {
    n.log('info', 'Starting managed nodes bringup...');
    if ((await all(names, 'configure', 'Configuring')) && (await all(names, 'activate', 'Activating'))) {
      n.log('info', 'Managed nodes are active');
      n.ready = true;
      return true;
    }
    n.log('error', 'Failed to bring up all requested nodes. Aborting bringup.');
    return false;
  };
  n.serve('~/manage_nodes', 'nav2_msgs/srv/ManageLifecycleNodes', (r, done) => {
    if (r.command === 0)
      start().then((ok) => {
        sys.sched.woke = true;
        done({ success: ok });
      });
    else done({ success: false });
  });
  await p.sleep(300);
  if (auto) await start();
  return p.forever();
}

export const NAV2_PARAMS = `# Nav2 settings for Kit. Radii are in metres.
amcl:
  ros__parameters:
    base_frame_id: "base_footprint"
    global_frame_id: "map"
    odom_frame_id: "odom"
    scan_topic: scan

bt_navigator:
  ros__parameters:
    global_frame: map
    robot_base_frame: base_link

controller_server:
  ros__parameters:
    enable_stamped_cmd_vel: false     # Kit's motors want plain Twist messages
    controller_frequency: 20.0
    general_goal_checker:
      xy_goal_tolerance: 0.25
      yaw_goal_tolerance: 0.25
    FollowPath:
      desired_linear_vel: 0.4
      lookahead_dist: 0.45

local_costmap:
  local_costmap:
    ros__parameters:
      robot_radius: 0.18
      inflation_layer:
        cost_scaling_factor: 3.0
        inflation_radius: 0.45

global_costmap:
  global_costmap:
    ros__parameters:
      robot_radius: 0.18
      inflation_layer:
        cost_scaling_factor: 3.0
        inflation_radius: 0.45

planner_server:
  ros__parameters:
    GridBased:
      tolerance: 0.5
      use_astar: true

behavior_server:
  ros__parameters:
    enable_stamped_cmd_vel: false

velocity_smoother:
  ros__parameters:
    enable_stamped_cmd_vel: false
    max_velocity: [0.5, 0.0, 2.0]
`;

const cfg = (name) => ({ s: 'config', name });
const node = (pkg, exec, name, params = [], own = true) => ({
  type: 'node',
  pkg,
  exec,
  name,
  output: 'screen',
  params: [...(own ? [cfg('params_file')] : []), { use_sim_time: cfg('use_sim_time') }, ...params],
});
const LOC = [
  node('nav2_map_server', 'map_server', 'map_server', [{ yaml_filename: cfg('map') }]),
  node('nav2_amcl', 'amcl', 'amcl'),
  node(
    'nav2_lifecycle_manager',
    'lifecycle_manager',
    'lifecycle_manager_localization',
    [{ autostart: cfg('autostart') }, { node_names: ['map_server', 'amcl'] }],
    false,
  ),
];
const NAV_NAMES = [
  'controller_server',
  'planner_server',
  'behavior_server',
  'bt_navigator',
  'waypoint_follower',
  'velocity_smoother',
];
const NAV = [
  node('nav2_controller', 'controller_server', 'controller_server'),
  node('nav2_planner', 'planner_server', 'planner_server'),
  node('nav2_behaviors', 'behavior_server', 'behavior_server'),
  node('nav2_bt_navigator', 'bt_navigator', 'bt_navigator'),
  node('nav2_waypoint_follower', 'waypoint_follower', 'waypoint_follower'),
  node('nav2_velocity_smoother', 'velocity_smoother', 'velocity_smoother'),
  node(
    'nav2_lifecycle_manager',
    'lifecycle_manager',
    'lifecycle_manager_navigation',
    [{ autostart: cfg('autostart') }, { node_names: NAV_NAMES }],
    false,
  ),
];
const args = (map) => [
  ...(map
    ? [
        {
          type: 'arg',
          name: 'map',
          default: { s: 'path', parts: [{ s: 'share', pkg: 'kit_navigation' }, 'maps', 'depot.yaml'] },
          desc: 'Full path to map yaml file to load',
        },
      ]
    : []),
  {
    type: 'arg',
    name: 'params_file',
    default: { s: 'path', parts: [{ s: 'share', pkg: 'kit_navigation' }, 'params', 'nav2_params.yaml'] },
    desc: 'Full path to the ROS2 parameters file to use',
  },
  { type: 'arg', name: 'use_sim_time', default: 'true', desc: 'Use simulation (Gazebo) clock if true' },
  { type: 'arg', name: 'autostart', default: 'true', desc: 'Automatically startup the nav2 stack' },
];

const one = (name, exec, run, desc) => ({ name, version: '1.4.0', desc, execs: { [exec]: run } });
export const nav2Packages = [
  one('nav2_controller', 'controller_server', controllerServer, 'Controller action interface'),
  one('nav2_planner', 'planner_server', plannerServer, 'Nav2 planner server package'),
  one('nav2_behaviors', 'behavior_server', behaviorServer, 'Nav2 behavior server'),
  one('nav2_bt_navigator', 'bt_navigator', btNavigator, 'Nav2 BT Navigator Server'),
  one(
    'nav2_waypoint_follower',
    'waypoint_follower',
    waypointFollower,
    'A waypoint follower navigation server',
  ),
  one('nav2_velocity_smoother', 'velocity_smoother', smoother, "Nav2's Output velocity smoother"),
  one(
    'nav2_lifecycle_manager',
    'lifecycle_manager',
    lifecycleManager,
    'A controller/manager for the lifecycle nodes of the Navigation 2 system',
  ),
  {
    name: 'nav2_simple_commander',
    type: 'ament_python',
    version: '1.4.0',
    desc: 'An importable library for writing mobile robot applications in python3',
  },
  {
    name: 'nav2_bringup',
    version: '1.4.0',
    desc: 'Bringup scripts and configurations for the Nav2 stack',
    launch: {
      'bringup_launch.py': { ir: [...args(true), ...LOC, ...NAV] },
      'localization_launch.py': { ir: [...args(true), ...LOC] },
      'navigation_launch.py': { ir: [...args(false), ...NAV] },
    },
  },
];
export const NAV_IR = [...args(true), ...LOC, ...NAV];
export { friendly, robotPose, stampMs };
