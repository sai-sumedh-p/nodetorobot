// MoveIt 2 for the arm "Reach": what the robot believes about its
// surroundings, planners that avoid it, and the execution of what they find.
import { rosContext } from '../engine/machine.js';
import { Node } from '../engine/graph.js';
import { quatRpy, rng, tfInv, tfMul } from '../engine/util.js';
import {
  ARM,
  LIM,
  LINKS,
  STATES,
  apart,
  between,
  fk,
  ik,
  inside,
  links,
  nearest,
  skin,
  timed,
  touching,
} from './reach.js';

export const CODE = {
  SUCCESS: 1,
  FAILURE: 99999,
  PLANNING_FAILED: -1,
  INVALID_MOTION_PLAN: -2,
  CONTROL_FAILED: -4,
  TIMED_OUT: -6,
  PREEMPTED: -7,
  START_STATE_IN_COLLISION: -10,
  GOAL_IN_COLLISION: -12,
  INVALID_GROUP_NAME: -15,
  INVALID_GOAL_CONSTRAINTS: -16,
  INVALID_LINK_NAME: -18,
  ROBOT_STATE_STALE: -23,
  NO_IK_SOLUTION: -31,
};
export const codeName = (c) => Object.keys(CODE).find((k) => CODE[k] === c) || 'UNDEFINED';
const KINDS = { 1: 'box', 2: 'sphere', 3: 'cylinder' };
const NUM = { box: 1, sphere: 2, cylinder: 3 };
const tfOf = (p) => {
  const q = p?.orientation || { x: 0, y: 0, z: 0, w: 1 };
  const n = Math.hypot(q.x, q.y, q.z, q.w);
  return {
    t: { x: p?.position?.x || 0, y: p?.position?.y || 0, z: p?.position?.z || 0 },
    q: n < 1e-9 ? { x: 0, y: 0, z: 0, w: 1 } : { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n },
  };
};
const poseOf = (f) => ({ position: { ...f.t }, orientation: { ...f.q } });
const FINGERS = ['left_finger_link', 'right_finger_link'];

// What MoveIt believes: objects in the world, objects in the hand, and which
// pairs may touch.
export class Scene {
  constructor() {
    this.world = new Map();
    this.held = new Map();
    this.acm = new Map();
  }
  frame(name, q) {
    if (!name || name === 'world' || name === 'base_link')
      return { t: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    const L = links(q);
    return L[name] || null;
  }
  bodiesOf(o, root) {
    const own = tfMul(root, tfOf(o.pose));
    return o.primitives.map((p, i) => ({
      id: o.id,
      kind: KINDS[p.type],
      d: [...p.dimensions],
      tf: tfMul(own, tfOf(o.primitive_poses[i])),
    }));
  }
  // Applies a moveit_msgs/CollisionObject. Returns an error text, or null.
  apply(o, q) {
    if (o.operation === 1) {
      if (!o.id) this.world.clear();
      else if (!this.world.delete(o.id))
        return `Tried to remove world object '${o.id}', but it does not exist in this scene.`;
      return null;
    }
    if (!o.id) return 'Object name cannot be empty';
    if (o.id === '<octomap>')
      return "The ID '<octomap>' cannot be used for collision objects (name reserved)";
    const root = this.frame(o.header?.frame_id, q);
    if (!root) return `Unknown frame: ${o.header.frame_id}`;
    if (o.operation === 3) {
      const w = this.world.get(o.id);
      if (!w) return `World object '${o.id}' does not exist. Cannot move.`;
      w.bodies = this.bodiesOf(
        {
          ...w.msg,
          pose: o.pose,
          primitive_poses: o.primitive_poses?.length ? o.primitive_poses : w.msg.primitive_poses,
        },
        root,
      );
      return null;
    }
    if (!o.primitives?.length && !o.meshes?.length)
      return 'There are no shapes specified in the collision object message';
    if (
      o.primitives.length > o.primitive_poses.length &&
      !(o.primitives.length === 1 && !o.primitive_poses.length)
    )
      return 'Number of primitive shapes does not match number of poses in collision object message';
    const bad = o.primitives.find((p) => p.dimensions.length < { 1: 3, 2: 1, 3: 2 }[p.type]);
    if (bad) return `Insufficient dimensions for primitive of type ${KINDS[bad.type] || bad.type}`;
    const b = this.bodiesOf(o, root).filter((x) => x.kind);
    const old = o.operation === 2 && this.world.get(o.id)?.bodies;
    this.world.set(o.id, { msg: o, bodies: old ? [...old, ...b] : b });
    return null;
  }
  attach(a, q) {
    const o = a.object;
    const link = a.link_name || 'hand_link';
    const L = links(q);
    if (o.operation === 1) {
      const ids = o.id ? [o.id] : [...this.held.keys()];
      for (const id of ids) {
        const h = this.held.get(id);
        if (!h) return `No object named '${id}' is attached to the robot`;
        const tool = L.tool_link;
        this.world.set(id, {
          msg: h.msg,
          bodies: h.bodies.map((b) => ({ ...b, tf: tfMul(tool, b.tf), inv: null, pts: null })),
        });
        this.held.delete(id);
      }
      return null;
    }
    if (!L[link]) return `Robot model has no link with name '${link}'`;
    const back = tfInv(L.tool_link);
    let bodies;
    const w = this.world.get(o.id);
    if (w && !o.primitives?.length) bodies = w.bodies;
    else {
      const root = o.header?.frame_id ? this.frame(o.header.frame_id, q) : L[link];
      if (!root) return `Unknown frame: ${o.header.frame_id}`;
      if (!o.primitives?.length)
        return `Attempting to attach object '${o.id}' to link '${link}' but no geometry specified and such an object does not exist in the collision world`;
      bodies = this.bodiesOf(o, root);
    }
    this.world.delete(o.id);
    this.held.set(o.id, {
      msg: w?.msg || o,
      link,
      touch: new Set([link, ...(a.touch_links || [])]),
      bodies: bodies.map((b) => ({ ...b, tf: tfMul(back, b.tf), inv: null, pts: null })),
    });
    return null;
  }
  allow(a, b, v) {
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      if (!this.acm.has(x)) this.acm.set(x, new Map());
      this.acm.get(x).set(y, v);
    }
  }
  may(a, b) {
    const v = this.acm.get(a)?.get(b);
    if (v !== undefined) return v;
    for (const [x, y] of [
      [a, b],
      [b, a],
    ])
      if (this.held.get(x)?.touch.has(y)) return true;
    return false;
  }
  bodies() {
    return [...this.world.values()].flatMap((w) => w.bodies);
  }
  touching(q, all = null, slack = 0) {
    return touching(q, this.bodies(), {
      held: [...this.held.values()].flatMap((h) => h.bodies),
      ok: (a, b) => this.may(a, b),
      all,
      slack,
    });
  }
  message(sys, q) {
    const obj = (id, w, root) => ({
      header: { stamp: sys.sched.stamp(), frame_id: root ? 'tool_link' : 'world' },
      pose: poseOf({ t: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } }),
      id,
      primitives: w.bodies.map((b) => ({ type: NUM[b.kind], dimensions: b.d })),
      primitive_poses: w.bodies.map((b) => poseOf(b.tf)),
      operation: 0,
    });
    return {
      name: '(noname)',
      robot_model_name: 'reach',
      robot_state: {
        joint_state: {
          header: { stamp: sys.sched.stamp(), frame_id: 'world' },
          name: [...ARM, 'left_finger_joint'],
          position: q || [],
        },
        attached_collision_objects: [...this.held].map(([id, h]) => ({
          link_name: h.link,
          touch_links: [...h.touch],
          object: obj(id, h, true),
        })),
        is_diff: false,
      },
      world: { collision_objects: [...this.world].map(([id, w]) => obj(id, w)) },
      is_diff: false,
    };
  }
}

// ---- planning ----
const N = 6;
const dist = (a, b) => {
  let s = 0;
  for (let i = 0; i < N; i++) s = Math.max(s, Math.abs(a[i] - b[i]));
  return s;
};
const mix = (a, b, u) => a.map((x, i) => x + (b[i] - x) * u);
const clear = (a, b, free, step = 0.045) => {
  const n = Math.max(1, Math.ceil(dist(a, b) / step));
  for (let i = 1; i <= n; i++) if (!free(mix(a, b, i / n))) return false;
  return true;
};
// RRT-Connect: one tree grows from the start, others from each goal, and they
// reach for each other.
export function connect(start, goals, free, rand, budget = 5000) {
  for (const g of goals) if (clear(start, g, free)) return [start, g];
  const A = [{ q: start, p: -1 }];
  const B = goals.map((q) => ({ q, p: -1 }));
  let [s, t] = [A, B];
  const grow = (tree, to, far = 0.35) => {
    let k = 0;
    let best = Infinity;
    for (let i = 0; i < tree.length; i++) {
      const d = dist(tree[i].q, to);
      if (d < best) {
        best = d;
        k = i;
      }
    }
    const q = best <= far ? to : mix(tree[k].q, to, far / best);
    if (!clear(tree[k].q, q, free)) return null;
    tree.push({ q, p: k });
    return best <= far ? 'there' : 'closer';
  };
  for (let n = 0; n < budget && A.length + B.length < budget; n++) {
    const r = ARM.map((j) => LIM[j][0] + rand() * (LIM[j][1] - LIM[j][0]));
    if (grow(s, r)) {
      const q = s.at(-1).q;
      let how;
      do how = grow(t, q);
      while (how === 'closer');
      if (how === 'there') {
        const up = (tree) => {
          const o = [];
          for (let i = tree.length - 1; i >= 0; i = tree[i].p) o.push(tree[i].q);
          return o;
        };
        const a = up(A);
        const b = up(B);
        return [...a.reverse(), ...b.slice(1)];
      }
    }
    [s, t] = [t, s];
  }
  return null;
}
// Cuts corners where the way is free, which turns a wild path into a calm one.
export function shorten(path, free, rand, tries = 160) {
  let P = path;
  for (let n = 0; n < tries && P.length > 2; n++) {
    const len = P.slice(1).map((q, i) => dist(P[i], q));
    const total = len.reduce((a, b) => a + b, 0);
    const pick = (d) => {
      let i = 0;
      let x = d;
      while (i < len.length - 1 && x > len[i]) x -= len[i++];
      return [i, mix(P[i], P[i + 1], len[i] ? Math.min(1, x / len[i]) : 0)];
    };
    let [a, b] = [rand() * total, rand() * total];
    if (a > b) [a, b] = [b, a];
    const [i, p] = pick(a);
    const [k, q] = pick(b);
    if (i === k || !clear(p, q, free)) continue;
    P = [...P.slice(0, i + 1), p, q, ...P.slice(k + 1)].filter((x, m, l) => !m || dist(x, l[m - 1]) > 1e-6);
  }
  return P;
}

export class MoveIt {
  constructor(sys, node, { prefix = '/monitored_planning_scene', log } = {}) {
    this.sys = sys;
    this.node = node;
    this.scene = new Scene();
    this.q = null;
    this.at = -1;
    this.log = log || ((l, t) => node.log(l, t));
    this.rand = rng(1234 + (sys.moveits = (sys.moveits || 0) + 1));
    this.pub = node.pub(prefix, 'moveit_msgs/msg/PlanningScene', { reliability: 'reliable', depth: 100 });
    this.show = node.pub('/display_planned_path', 'moveit_msgs/msg/DisplayTrajectory', 10);
    node.sub(
      '/joint_states',
      'sensor_msgs/msg/JointState',
      (m) => {
        const o = [...(this.q || [0, 0, 0, 0, 0, 0, 0.04])];
        m.name.forEach((n, i) => {
          const k = [...ARM, 'left_finger_joint'].indexOf(n);
          if (k >= 0) o[k] = m.position[i];
        });
        this.q = o;
        this.at = sys.sched.now;
        this.onState?.(o);
      },
      10,
    );
    node.timer(500, () => {
      if (this.q && this.pub.matched?.size) this.tell();
    });
    this.arm = node.actionClient(
      '/arm_controller/follow_joint_trajectory',
      'control_msgs/action/FollowJointTrajectory',
    );
    this.hand = node.actionClient(
      '/gripper_controller/gripper_cmd',
      'control_msgs/action/ParallelGripperCommand',
    );
  }
  // Objects of the scene, for the 3D view.
  tell() {
    this.sys.emit('scene', this);
    if (this.pub.matched?.size)
      this.pub.publish(
        this.sys.types.conform('moveit_msgs/msg/PlanningScene', this.scene.message(this.sys, this.q)),
      );
  }
  get now() {
    return this.q && this.sys.sched.now - this.at < 1000 ? this.q : null;
  }
  change(err) {
    if (err) this.log('error', err);
    this.tell();
    return !err;
  }

  // request: { group, start, goal, pipeline, planner, v, a, attempts }
  // goal: { name } | { joints: [6] } | { pose, link }
  plan(r) {
    const { scene } = this;
    const fail = (code, say, level = 'error') => {
      if (say) this.log(level, say);
      return { code, ok: false, time: 0.02 };
    };
    const start = r.start || this.now;
    const group = r.group || 'arm';
    if (!start) {
      this.log(
        'error',
        "Didn't receive robot state (joint angles) with recent timestamp within 1.000000 seconds.\nCheck clock synchronization if your are running ROS across multiple machines!",
      );
      return fail(CODE.ROBOT_STATE_STALE, 'Failed to fetch current robot state');
    }
    if (group === 'hand') {
      const to = r.goal.name ? STATES.hand[r.goal.name]?.[0] : r.goal.joints?.[0];
      if (to === undefined)
        return fail(CODE.INVALID_GOAL_CONSTRAINTS, 'No goal constraints set for planning request');
      const end = [...start.slice(0, 6), to];
      const hit = scene.touching(end);
      if (hit) {
        this.clash(hit, 'Goal');
        return fail(
          CODE.GOAL_IN_COLLISION,
          'arm/arm: Unable to sample any valid states for goal tree'.replace(/arm\/arm/, 'hand/hand'),
        );
      }
      return {
        ok: true,
        code: 1,
        time: 0.01,
        group,
        path: [start, end],
        end: to,
        points: [
          { t: 0, q: [start[6]], v: [0] },
          { t: Math.max(0.3, Math.abs(to - start[6]) / 0.08), q: [to], v: [0] },
        ],
        names: ['left_finger_joint'],
      };
    }
    const grip = start[6];
    const free = (q) => inside(q) && !scene.touching([...q, grip]);
    const roomy = (q) => inside(q) && !scene.touching([...q, grip], null, -0.008);
    const from = start.slice(0, 6);
    const first = scene.touching(start);
    if (first) {
      this.clash(first, 'Start');
      return fail(CODE.START_STATE_IN_COLLISION, 'Skipping invalid start state (invalid state)', 'warn');
    }
    let goals = [];
    const g = r.goal;
    let pose = null;
    if (g.name !== undefined) {
      const s = STATES.arm[g.name];
      if (!s)
        return fail(
          CODE.INVALID_GOAL_CONSTRAINTS,
          `No predefined joint state found for target name '${g.name}'`,
        );
      goals = [s];
    } else if (g.joints) {
      if (!inside(g.joints))
        return fail(
          CODE.INVALID_GOAL_CONSTRAINTS,
          'arm/arm: Unable to sample any valid states for goal tree',
        );
      goals = [g.joints];
    } else {
      const at = links(from)[g.link];
      if (!at)
        return fail(
          CODE.INVALID_LINK_NAME,
          `Unable to construct goal representation: link '${g.link}' does not exist`,
        );
      const off = tfMul(tfInv(at), fk(from));
      pose = tfMul(tfOf(g.pose), off);
      goals = ik(pose);
      if (!goals.length)
        return fail(
          r.pipeline?.startsWith('pilz') ? CODE.NO_IK_SOLUTION : CODE.PLANNING_FAILED,
          r.pipeline?.startsWith('pilz')
            ? `Failed to compute inverse kinematics solution for goal: no joint angles bring '${g.link}' to this pose`
            : 'arm/arm: Unable to sample any valid states for goal tree',
        );
    }
    const lin = /LIN/i.test(r.planner || '');
    const ptp = !lin && r.pipeline?.startsWith('pilz');
    let path;
    const t0 = performance.now();
    if (!lin && !ptp) this.log('info', "Calling Planner 'OMPL'");
    else this.log('info', "Calling Planner 'Pilz Industrial Motion Planner'");
    if (lin) {
      const a = fk(from);
      const b = pose || fk(goals[0]);
      const len = Math.hypot(b.t.x - a.t.x, b.t.y - a.t.y, b.t.z - a.t.z);
      const turn =
        2 * Math.acos(Math.min(1, Math.abs(a.q.x * b.q.x + a.q.y * b.q.y + a.q.z * b.q.z + a.q.w * b.q.w)));
      const n = Math.max(2, Math.ceil(Math.max(len / 0.008, turn / 0.04)));
      path = [from];
      for (let i = 1; i <= n; i++) {
        const q = nearest(ik(between(a, b, i / n)), path.at(-1));
        if (!q)
          return fail(
            CODE.NO_IK_SOLUTION,
            `Failed to compute inverse kinematics solution for sampled pose: the straight line leaves the reach of the arm after ${(((i - 1) / n) * len * 100).toFixed(0)} cm`,
          );
        if (apart(q, path.at(-1)) > 0.45)
          return fail(
            CODE.PLANNING_FAILED,
            'Joint velocity limit violated: the straight line needs a jump of the joints',
          );
        const hit = scene.touching([...q, grip]);
        if (hit) {
          this.clash(hit, 'Path');
          return fail(
            CODE.INVALID_MOTION_PLAN,
            `Computed path is not valid. Invalid states at index locations: [ ${i} ] out of ${n + 1}`,
          );
        }
        path.push(q);
      }
      const pts = timed(path, { v: Math.min(r.v ?? 0.3, 1), a: Math.min(r.a ?? 0.3, 1), dt: 0.08 });
      const need = len / 0.5;
      const have = pts.at(-1).t;
      if (have < need)
        for (const p of pts) {
          p.t *= need / have;
          p.v = p.v.map((x) => (x * have) / need);
        }
      return this.done({ path, pts, t0, pose: b, lin: true });
    }
    const good = goals.filter(free);
    if (!good.length) {
      const hit = scene.touching([...nearest(goals, from), grip]);
      if (hit) this.clash(hit, 'Goal');
      return fail(CODE.GOAL_IN_COLLISION, 'arm/arm: Unable to sample any valid states for goal tree');
    }
    const calm = (q) =>
      dist(q, from) * 0.4 +
      Math.abs(q[3]) * 0.6 +
      Math.abs(q[5]) * 0.3 +
      (q[2] < 0 ? 2 : 0) +
      (pose && Math.cos(q[0] - Math.atan2(pose.t.y, pose.t.x)) < 0 ? 2 : 0);
    if (pose) good.sort((a, b) => calm(a) - calm(b));
    if (ptp) {
      path = [from, good[0]];
      if (!clear(from, good[0], free)) {
        for (let i = 1; i < 60; i++) {
          const hit = scene.touching([...mix(from, good[0], i / 60), grip]);
          if (hit) {
            this.clash(hit, 'Path');
            break;
          }
        }
        return fail(CODE.INVALID_MOTION_PLAN, 'Computed path is not valid.');
      }
    } else {
      // The calmest way to hold the arm first; the others only when that fails.
      // Ways that keep 8 mm of distance are tried before those that just fit.
      for (const ok of roomy(from) ? [roomy, free] : [free]) {
        for (const g2 of good.filter(ok)) {
          path = connect(from, [g2], ok, this.rand, Math.ceil(5000 / good.length));
          if (path) {
            path = shorten(path, ok, this.rand);
            break;
          }
        }
        if (path) break;
      }
      if (!path)
        return fail(
          CODE.TIMED_OUT,
          'arm/arm: Unable to solve the planning problem: no way found in the time allowed',
        );
    }
    return this.done({
      path,
      pts: timed(path, { v: r.v, a: r.a, dt: 0.08 }),
      t0,
      pose: pose || fk(path.at(-1)),
    });
  }
  done({ path, pts, t0, pose, lin }) {
    this.log('info', "Calling PlanningResponseAdapter 'ValidateSolution'");
    return {
      ok: true,
      code: 1,
      group: 'arm',
      names: ARM,
      points: pts,
      path,
      pose,
      lin,
      time: Math.max(0.004, (performance.now() - t0) / 1000),
    };
  }
  clash([a, b], what) {
    this.log(
      'info',
      `Found a contact between '${a}' (type 'Robot link') and '${b}' (type '${LINKS.includes(b) ? 'Robot link' : b === 'table' ? 'Table' : 'Object'}'), which constitutes a collision. Contact information is not stored.`,
    );
    void what;
  }
  // As a moveit_msgs/RobotTrajectory.
  message(p) {
    return {
      joint_trajectory: {
        header: { stamp: { sec: 0, nanosec: 0 }, frame_id: 'world' },
        joint_names: p.names,
        points: p.points.map((x) => ({
          positions: x.q,
          velocities: x.v,
          accelerations: [],
          effort: [],
          time_from_start: { sec: Math.floor(x.t), nanosec: Math.round((x.t % 1) * 1e9) },
        })),
      },
    };
  }
  display(p) {
    this.sys.emit('planned', p);
    if (this.show.matched?.size)
      this.show.publish(
        this.sys.types.conform('moveit_msgs/msg/DisplayTrajectory', {
          model_id: 'reach',
          trajectory: [this.message(p)],
          trajectory_start: {},
        }),
      );
  }

  // Hands a plan to the controllers and waits for the end.
  execute(p) {
    const say = (l, t) => this.log(l, t);
    return new Promise((resolve) => {
      const end = (code, text) => {
        say(code === 1 ? 'info' : 'error', `Completed trajectory execution with status ${text} ...`);
        this.sys.sched.woke = true;
        resolve(code);
      };
      if (!p?.points?.length) {
        say('error', 'Robot trajectory is undefined');
        resolve(CODE.INVALID_MOTION_PLAN);
        return;
      }
      const hand = p.group === 'hand';
      const c = hand ? this.hand : this.arm;
      const name = hand ? 'gripper_controller' : 'arm_controller';
      const now = this.now;
      if (!hand && now) {
        const off = ARM.findIndex((_, i) => Math.abs(p.points[0].q[i] - now[i]) > 0.01);
        if (off >= 0) {
          say(
            'error',
            `Invalid Trajectory: start point deviates from current robot state more than 0.01 at joint '${ARM[off]}'.\nEnable DEBUG for detailed state info.`,
          );
          end(CODE.CONTROL_FAILED, 'ABORTED');
          return;
        }
      }
      if (!c.ready()) {
        say(
          'error',
          `Action client not connected to action server: ${name}/${hand ? 'gripper_cmd' : 'follow_joint_trajectory'}`,
        );
        say('error', `Failed to send trajectory part 1 of 1 to controller ${name}`);
        end(CODE.CONTROL_FAILED, 'ABORTED');
        return;
      }
      say('info', `sending trajectory to ${name}`);
      const goal = hand
        ? {
            command: {
              header: { stamp: { sec: 0, nanosec: 0 }, frame_id: '' },
              name: ['left_finger_joint'],
              position: [p.points.at(-1).q[0]],
              velocity: [],
              effort: [],
            },
          }
        : {
            trajectory: this.message(p).joint_trajectory,
            path_tolerance: [],
            goal_tolerance: [],
            goal_time_tolerance: { sec: 0, nanosec: 0 },
          };
      c.sendCb(this.sys.types.conform(`${c.type}_Goal`, goal), {
        accepted: (h) => {
          if (!h) {
            say('error', 'Goal was rejected by server');
            end(CODE.CONTROL_FAILED, 'ABORTED');
          } else {
            say('info', `${name} started execution`);
            this.running = h;
          }
        },
        feedback: () => {},
        result: (st) => {
          this.running = null;
          if (st === 4) {
            say('info', `Controller '${name}' successfully finished`);
            this.sys.sched.after(60, () => end(1, 'SUCCEEDED'));
          } else {
            say(
              'warn',
              `Controller '${name}' failed with error ${st === 5 ? 'CANCELED' : 'PATH_TOLERANCE_VIOLATED'}`,
            );
            end(CODE.CONTROL_FAILED, st === 5 ? 'PREEMPTED' : 'ABORTED');
          }
        },
      });
    });
  }
}

// Joint or pose goals out of moveit_msgs/Constraints.
export function goalOf(c) {
  if (c?.joint_constraints?.length) {
    const j = Object.fromEntries(c.joint_constraints.map((x) => [x.joint_name, x.position]));
    if ('left_finger_joint' in j && !('pan_joint' in j)) return { joints: [j.left_finger_joint] };
    return ARM.every((n) => n in j) ? { joints: ARM.map((n) => j[n]) } : null;
  }
  const p = c?.position_constraints?.[0];
  const o = c?.orientation_constraints?.[0];
  if (!p) return null;
  return {
    link: p.link_name,
    pose: {
      position: p.constraint_region.primitive_poses[0]?.position,
      orientation: o?.orientation || { x: 0, y: 0, z: 0, w: 1 },
    },
  };
}

// ---- the move_group program ----
async function moveGroup(p) {
  const { sys } = p;
  const n = rosContext(p).node('move_group');
  const G = '\x1b[32m';
  const E = '\x1b[0m';
  n.log('info', 'Starting planning scene monitor');
  n.log('info', "Listening to '/joint_states' for joint states");
  n.log('info', "Using planning interface 'OMPL'");
  n.log('info', "Using planning interface 'Pilz Industrial Motion Planner'");
  n.log('info', 'Trajectory execution is managing controllers');
  const m = new MoveIt(sys, n);
  sys.moveGroup = m;
  p.defer(() => {
    if (sys.moveGroup === m) sys.moveGroup = null;
    sys.emit('scene', null);
  });
  n.pub('/robot_description_semantic', 'std_msgs/msg/String', {
    durability: 'transient_local',
    depth: 1,
  }).publish({ data: n.params.get('robot_description_semantic')?.v || '' });
  const RS = (q) => ({ joint_state: { name: [...ARM, 'left_finger_joint'], position: q || [] } });
  const start = (s) =>
    s?.joint_state?.name?.length
      ? (() => {
          const q = [...(m.now || [0, 0, 0, 0, 0, 0, 0.04])];
          s.joint_state.name.forEach((x, i) => {
            const k = [...ARM, 'left_finger_joint'].indexOf(x);
            if (k >= 0) q[k] = s.joint_state.position[i];
          });
          return q;
        })()
      : null;
  const ask = (r) => {
    n.log('info', 'Planning request received for MoveGroup action. Forwarding to planning pipeline.');
    const g = goalOf(r.goal_constraints[0]);
    if (!['arm', 'hand'].includes(r.group_name)) {
      n.log('error', `Group '${r.group_name}' was not found.`);
      return { code: CODE.INVALID_GROUP_NAME };
    }
    if (!g) return { code: CODE.INVALID_GOAL_CONSTRAINTS };
    return m.plan({
      group: r.group_name,
      start: start(r.start_state),
      goal: g,
      pipeline: r.pipeline_id,
      planner: r.planner_id,
      v: r.max_velocity_scaling_factor || 0.5,
      a: r.max_acceleration_scaling_factor || 0.5,
    });
  };
  const err = (code) => ({ val: code, message: codeName(code), source: 'move_group' });
  n.actionServer('/move_action', 'moveit_msgs/action/MoveGroup', {
    goal: () => {
      n.log('info', 'Received request');
      return true;
    },
    cancel: () => {
      m.running?.cancel?.();
      return true;
    },
    async execute(h) {
      h.feedback({ state: 'PLANNING' });
      await sys.sched.sleep(80);
      const r = ask(h.goal.request);
      if (r.code !== 1) {
        n.log('info', `${codeName(r.code)}`);
        h.abort({ error_code: err(r.code) });
        return;
      }
      m.display(r);
      const out = {
        error_code: err(1),
        trajectory_start: RS(m.q),
        planned_trajectory: m.message(r),
        planning_time: r.time,
      };
      if (h.goal.planning_options.plan_only) {
        n.log('info', 'Motion plan was computed successfully.');
        h.succeed(out);
        return;
      }
      h.feedback({ state: 'MONITOR' });
      const code = await m.execute(r);
      if (code === 1) {
        n.log('info', 'Solution was found and executed.');
        h.succeed(out);
      } else h.abort({ ...out, error_code: err(code) });
    },
  });
  n.actionServer('/execute_trajectory', 'moveit_msgs/action/ExecuteTrajectory', {
    goal: () => {
      n.log('info', 'Received goal request');
      return true;
    },
    async execute(h) {
      n.log('info', 'Execution request received');
      const j = h.goal.trajectory.joint_trajectory;
      const hand = j.joint_names.length === 1;
      const code = await m.execute({
        group: hand ? 'hand' : 'arm',
        names: j.joint_names,
        points: j.points.map((x) => ({
          t: x.time_from_start.sec + x.time_from_start.nanosec / 1e9,
          q: x.positions,
          v: x.velocities,
        })),
      });
      if (code === 1) h.succeed({ error_code: err(1) });
      else h.abort({ error_code: err(code) });
    },
  });
  n.serve('/plan_kinematic_path', 'moveit_msgs/srv/GetMotionPlan', (r, d) => {
    const x = ask(r.motion_plan_request);
    d({
      motion_plan_response: {
        group_name: r.motion_plan_request.group_name,
        trajectory: x.ok ? m.message(x) : {},
        planning_time: x.time || 0,
        error_code: err(x.code),
      },
    });
  });
  n.serve('/compute_fk', 'moveit_msgs/srv/GetPositionFK', (r, d) => {
    const L = links(start(r.robot_state) || m.q || [0, 0, 0, 0, 0, 0, 0.04]);
    const names = r.fk_link_names;
    const bad = names.find((x) => !L[x]);
    d(
      bad
        ? { error_code: err(CODE.INVALID_LINK_NAME) }
        : {
            pose_stamped: names.map((x) => ({
              header: { stamp: sys.sched.stamp(), frame_id: r.header.frame_id || 'world' },
              pose: poseOf(L[x]),
            })),
            fk_link_names: names,
            error_code: err(1),
          },
    );
  });
  n.serve('/compute_ik', 'moveit_msgs/srv/GetPositionIK', (r, d) => {
    const q = r.ik_request;
    const seed = start(q.robot_state) || m.q || [0, 0, 0, 0, 0, 0, 0.04];
    const s = solve(m, tfOf(q.pose_stamped.pose), q.ik_link_name || 'tool_link', seed, q.avoid_collisions);
    d(s ? { solution: RS([...s, seed[6]]), error_code: err(1) } : { error_code: err(CODE.NO_IK_SOLUTION) });
  });
  n.serve('/check_state_validity', 'moveit_msgs/srv/GetStateValidity', (r, d) => {
    const all = [];
    m.scene.touching(start(r.robot_state) || m.q, all);
    d({ valid: !all.length, contacts: all.map(([a, b]) => ({ contact_body_1: a, contact_body_2: b })) });
  });
  n.serve('/get_planning_scene', 'moveit_msgs/srv/GetPlanningScene', (r, d) =>
    d({ scene: m.scene.message(sys, m.q) }),
  );
  const take = (s) => {
    let ok = true;
    if (!s.is_diff) {
      m.scene.world.clear();
    }
    for (const o of s.world?.collision_objects || []) ok = m.change(m.scene.apply(o, m.q)) && ok;
    for (const a of s.robot_state?.attached_collision_objects || [])
      ok = m.change(m.scene.attach(a, m.q)) && ok;
    return ok;
  };
  n.serve('/apply_planning_scene', 'moveit_msgs/srv/ApplyPlanningScene', (r, d) =>
    d({ success: take(r.scene) }),
  );
  n.sub('/planning_scene', 'moveit_msgs/msg/PlanningScene', take, 10);
  n.sub('/collision_object', 'moveit_msgs/msg/CollisionObject', (o) => m.change(m.scene.apply(o, m.q)), 10);
  n.sub(
    '/attached_collision_object',
    'moveit_msgs/msg/AttachedCollisionObject',
    (o) => m.change(m.scene.attach(o, m.q)),
    10,
  );
  await p.sleep(700);
  n.log(
    'info',
    `\n\n********************************************************\n* MoveGroup using: \n*     - apply_planning_scene_service\n*     - clear_octomap_service\n*     - execute_trajectory_action\n*     - get_group_urdf\n*     - get_planning_scene_service\n*     - kinematics_service\n*     - move_action\n*     - motion_plan_service\n*     - query_planners_service\n*     - state_validation_service\n********************************************************\n`,
  );
  n.log('info', 'MoveGroup context initialization complete');
  p.err(`\n${G}You can start planning now!${E}\n\n`);
  sys.emit('scene', m);
  return p.forever();
}
// The joint angles for a pose of some link, near the seed, or null.
export function solve(m, pose, link, seed, avoid = true) {
  const L = links(seed);
  const off = tfMul(tfInv(L[link] || L.tool_link), L.tool_link);
  let s = ik(tfMul(pose, off));
  if (avoid) s = s.filter((q) => !m.scene.touching([...q, seed[6]]));
  return nearest(s, seed);
}

// ---- what the Python package asks for ----
// MoveItPy runs inside the learner's program, with its own node and scene.
export const pythonSide = {
  open(o, j, send) {
    const { p } = j;
    const { sys } = p;
    const node = new Node(sys, { name: o.name, ns: o.ns || '/', proc: p, net: j.net, lang: 'py' });
    p.nodes.add(node);
    const c = (l) => `${node.logger || node.name}.moveit`;
    const col = { warn: '\x1b[33m', error: '\x1b[31m' };
    const m = new MoveIt(sys, node, {
      prefix: '/moveit_cpp/monitored_planning_scene',
      log: (l, t) => {
        sys.graph.emit('log', { node, level: l, text: t });
        const s = `[${l.toUpperCase()}] [${sys.tstamp()}] [${c()}]: ${t}`;
        p.err(col[l] ? `${col[l]}${s}\x1b[0m\n` : `${s}\n`);
      },
    });
    (j.moveit ??= new Map()).set(o.m, m);
    let last = -1;
    m.onState = (q) => {
      if (sys.sched.now - last < 45) return;
      last = sys.sched.now;
      send({ t: 'state', e: o.m, q });
    };
    m.log('info', "Listening to '/joint_states' for joint states");
    return new Promise((done) => {
      const t0 = sys.sched.now;
      const look = () => {
        if (m.q) {
          sys.sched.woke = true;
          send({ t: 'state', e: o.m, q: m.q });
          m.tell();
          done(true);
        } else if (sys.sched.now - t0 > 10000) {
          m.log('error', 'Did not receive robot state');
          sys.sched.woke = true;
          done(false);
        } else sys.sched.after(20, look);
      };
      sys.sched.after(150, look);
    });
  },
  async plan(o, m, sys) {
    await sys.sched.sleep(60);
    const r = m.plan({
      group: o.group,
      start: o.start,
      goal: o.goal,
      pipeline: o.pipeline,
      planner: o.planner,
      v: o.v,
      a: o.a,
    });
    sys.sched.woke = true;
    if (r.ok) m.display(r);
    (m.plans ??= new Map()).set(o.id, r);
    return {
      ok: r.ok,
      code: r.code,
      time: r.time,
      points: r.ok ? r.points.map((x) => [x.t, x.q, x.v]) : [],
      names: r.names || [],
    };
  },
  async execute(o, m, sys) {
    const code = await m.execute({
      group: o.group,
      names: o.names,
      points: o.points.map(([t, q, v]) => ({ t, q, v })),
    });
    sys.sched.woke = true;
    return { code, name: code === 1 ? 'SUCCEEDED' : 'ABORTED' };
  },
  async apply(o, m) {
    return m.change(m.scene.apply(o.object, m.q));
  },
  async attach(o, m) {
    return m.change(m.scene.attach(o.object, m.q));
  },
  async clear(o, m) {
    m.scene.world.clear();
    return m.change(null);
  },
  async allow(o, m) {
    m.scene.allow(o.a, o.b, o.v);
    return true;
  },
  async touching(o, m) {
    const all = [];
    m.scene.touching(o.q, all);
    return all;
  },
  async ik(o, m) {
    return solve(m, tfOf(o.pose), o.link, o.seed, false);
  },
  async objects(o, m) {
    return { world: [...m.scene.world.keys()], held: [...m.scene.held.keys()] };
  },
};
export const moveitPackages = [
  {
    name: 'moveit_ros_move_group',
    version: '2.15.2',
    desc: 'The move_group node for MoveIt',
    execs: { move_group: moveGroup },
  },
  ...[
    ['moveit_py', 'Python binding for MoveIt 2'],
    ['moveit_configs_utils', 'Python library for loading moveit config parameters in launch files'],
    ['moveit_kinematics', 'Package for all inverse kinematics solvers in MoveIt'],
    ['moveit_planners_ompl', 'MoveIt interface to OMPL'],
    [
      'pilz_industrial_motion_planner',
      'MoveIt plugin to generate industrial trajectories PTP, LIN, CIRC and sequences thereof.',
    ],
    ['moveit_simple_controller_manager', 'A generic, simple controller manager plugin for MoveIt.'],
  ].map(([name, desc]) => ({ name, version: '2.15.2', desc })),
];
export { FINGERS, poseOf, quatRpy, skin, tfOf };
