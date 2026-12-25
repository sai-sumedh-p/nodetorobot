// ros2_control for Kit's arm: hardware interfaces, controllers that claim
// them, trajectories, and a cube to pick up.
import { friendly, paramsFromFile, rosContext } from '../engine/machine.js';
import { commands, netFor } from '../engine/ros2cli.js';
import { clamp } from '../engine/util.js';
import { cmp, Node } from '../engine/graph.js';
import { KIT_URDF } from './urdf.js';
import { ReachArm } from './bench.js';

export const L1 = 0.16;
export const L2 = 0.2;
const LIM = {
  shoulder_pan_joint: [-2.6, 2.6],
  shoulder_lift_joint: [-1.7, 1.7],
  elbow_joint: [-2.2, 2.2],
  gripper_joint: [0, 0.04],
};
export const ARM_JOINTS = Object.keys(LIM);
export const toolAt = (p) => {
  const r = L1 * Math.sin(p[1]) + L2 * Math.sin(p[1] + p[2]);
  return {
    r,
    z: L1 * Math.cos(p[1]) + L2 * Math.cos(p[1] + p[2]),
    pan: p[0],
    x: r * Math.cos(p[0]),
    y: r * Math.sin(p[0]),
  };
};

export class Arm {
  constructor(sys) {
    this.sys = sys;
    this.joints = ARM_JOINTS;
    this.lim = LIM;
    this.grip = 3;
    this.pos = [0, -0.9, 1.8, 0.04];
    this.cmd = [...this.pos];
    this.vel = [0, 0, 0, 0];
    this.held = false;
    this.drops = 0;
    const pick = toolAt([0.6, 0.9, 1.0]);
    this.cube = { x: pick.x, y: pick.y, z: pick.z };
    const bin = toolAt([-0.8, 0.9, 1.0]);
    this.bin = { x: bin.x, y: bin.y, z: bin.z };
    sys.arm = this;
    sys.emit('world');
  }
  tool() {
    return toolAt(this.pos);
  }
  near(o, d) {
    const t = this.tool();
    return Math.hypot(t.x - o.x, t.y - o.y, t.z - o.z) < d;
  }
  get placed() {
    return !this.held && Math.hypot(this.cube.x - this.bin.x, this.cube.y - this.bin.y) < 0.05;
  }
  step(dt) {
    this.pos.forEach((q, i) => {
      const top = i === 3 ? 0.08 : 3.2;
      const v = clamp((this.cmd[i] - q) / dt, -top, top);
      this.pos[i] = q + v * dt;
      this.vel[i] = v;
    });
    const closed = this.pos[3] < 0.018;
    if (!this.held && closed && !this.was && this.near(this.cube, 0.035)) {
      this.held = true;
      this.sys.emit('grip', this);
    }
    if (this.held && this.pos[3] > 0.026) {
      this.held = false;
      this.drops++;
      this.cube.z = this.near(this.bin, 0.06) ? this.bin.z : -0.12;
      this.sys.emit('grip', this);
    }
    this.was = closed;
    if (this.held) {
      const t = this.tool();
      Object.assign(this.cube, { x: t.x, y: t.y, z: t.z });
    }
  }
}

const TYPES = {
  'joint_state_broadcaster/JointStateBroadcaster': {
    claims: () => [],
    make(cm, c) {
      const pub = cm.child(c).pub('/joint_states', 'sensor_msgs/msg/JointState', 10);
      const { arm } = cm;
      c.tick = (k) => {
        if (k % 2) return;
        pub.publish({
          header: { stamp: cm.sys.sched.stamp(), frame_id: 'base_link' },
          name: arm.joints,
          position: [...arm.pos],
          velocity: [...arm.vel],
          effort: [],
        });
      };
    },
  },
  'joint_trajectory_controller/JointTrajectoryController': {
    claims: (c) => c.joints.map((j) => `${j}/position`),
    make(cm, c) {
      const n = cm.child(c);
      const { arm, sys } = cm;
      c.run = null;
      const start = (tr, h) => {
        const bad = tr.joint_names.find((j) => !c.joints.includes(j));
        if (bad) return `Joint '${bad}' in the trajectory does not belong to this controller`;
        if (tr.joint_names.length !== c.joints.length)
          return `Joints on incoming trajectory don't match the controller joints.`;
        if (!tr.points.length) return 'Empty trajectory received.';
        let last = -1;
        for (const [i, p] of tr.points.entries()) {
          const t = p.time_from_start.sec + p.time_from_start.nanosec / 1e9;
          if (p.positions.length !== tr.joint_names.length)
            return `Mismatch between joint_names size (${tr.joint_names.length}) and positions (${p.positions.length}) at point #${i}.`;
          if (t <= last)
            return `Time between points ${i - 1} and ${i} is not strictly increasing, it is ${last.toFixed(6)} and ${t.toFixed(6)} respectively`;
          last = t;
        }
        const idx = tr.joint_names.map((j) => arm.joints.indexOf(j));
        const from = idx.map((i) => arm.cmd[i]);
        const pts = [
          { t: 0, q: from },
          ...tr.points.map((p) => ({
            t: p.time_from_start.sec + p.time_from_start.nanosec / 1e9,
            q: p.positions.map((q, k) => clamp(q, ...arm.lim[tr.joint_names[k]])),
            v: p.velocities?.length === p.positions.length ? p.velocities : null,
          })),
        ];
        if (pts[1].t === 0) pts.shift();
        c.run?.h?.abort({ error_code: -4, error_string: 'Goal cancelled by a newer goal' });
        c.run = { t0: sys.sched.now, pts, idx, h, names: tr.joint_names };
        return null;
      };
      n.sub(
        '~/joint_trajectory',
        'trajectory_msgs/msg/JointTrajectory',
        (m) => {
          if (c.state === 'active') {
            const e = start(m, null);
            if (e) n.log('error', e);
          }
        },
        10,
      );
      const st = n.pub('~/controller_state', 'trajectory_msgs/msg/JointTrajectoryPoint', 10);
      n.actionServer('~/follow_joint_trajectory', 'control_msgs/action/FollowJointTrajectory', {
        goal: (g, h) => {
          n.log('info', 'Received new action goal');
          if (c.state !== 'active') {
            n.log('error', "Can't accept new action goals. Controller is not running.");
            return false;
          }
          const e = start(g.trajectory, h);
          if (e) {
            n.log('error', e);
            return false;
          }
          n.log('info', 'Accepted new action goal');
          return true;
        },
        execute(h) {
          h.onCancel = () => {
            c.run = null;
            n.log('info', 'Got request to cancel goal');
            h.canceled({ error_code: 0, error_string: '' });
          };
        },
      });
      c.tick = (k) => {
        const r = c.run;
        if (k % 10 === 0) st.publish({ positions: c.joints.map((j) => arm.pos[arm.joints.indexOf(j)]) });
        if (!r) return;
        const t = (sys.sched.now - r.t0) / 1000;
        const end = r.pts.at(-1);
        let a = r.pts[0];
        let b = end;
        for (let i = 1; i < r.pts.length; i++)
          if (t <= r.pts[i].t) {
            a = r.pts[i - 1];
            b = r.pts[i];
            break;
          }
        if (arm.blocked && r.h) {
          n.log('error', `Aborted due to state tolerance violation: '${arm.blocked[0]}' cannot go on`);
          c.run = null;
          r.h.abort({ error_code: -4, error_string: 'Aborted due to path tolerance violation' });
          return;
        }
        // With speeds at the points the joints follow a smooth curve, else they stop at each point.
        const w = b.t - a.t;
        const u = t >= end.t ? 1 : (t - a.t) / Math.max(1e-6, w);
        const s = u * u * (3 - 2 * u);
        const m = u * (1 - u);
        r.idx.forEach((i, q) => {
          arm.cmd[i] =
            t >= end.t
              ? end.q[q]
              : a.q[q] +
                (b.q[q] - a.q[q]) * s +
                (b.v && w > 0 ? m * w * ((1 - u) * (a.v?.[q] || 0) - u * b.v[q]) : 0);
        });
        if (k % 10 === 0)
          r.h?.feedback({
            joint_names: r.names,
            actual: { positions: r.idx.map((i) => arm.pos[i]) },
            desired: { positions: r.idx.map((i) => arm.cmd[i]) },
          });
        if (t >= end.t) {
          const err = Math.max(...r.idx.map((i, q) => Math.abs(arm.pos[i] - end.q[q])));
          if (err < 0.02) {
            c.run = null;
            if (r.h) {
              n.log('info', 'Goal reached, success!');
              r.h.succeed({ error_code: 0, error_string: 'Goal successfully reached!' });
            }
          } else if (t > end.t + 0.6) {
            c.run = null;
            if (r.h) {
              n.log('warn', 'Aborted due goal_time_tolerance exceeding');
              r.h.abort({ error_code: -5, error_string: 'Aborted due goal_time_tolerance exceeding' });
            }
          }
        }
      };
    },
  },
  'parallel_gripper_action_controller/GripperActionController': {
    claims: (c) => c.joints.map((j) => `${j}/position`),
    make(cm, c) {
      const n = cm.child(c);
      const { arm } = cm;
      const g = arm.grip;
      const name = arm.joints[g];
      let h = null;
      let still = 0;
      const state = () => ({
        header: { stamp: cm.sys.sched.stamp(), frame_id: '' },
        name: [name],
        position: [arm.pos[g]],
        velocity: [arm.vel[g]],
        effort: [],
      });
      n.actionServer('~/gripper_cmd', 'control_msgs/action/ParallelGripperCommand', {
        goal: (x) => {
          if (c.state !== 'active') return false;
          const { name: names, position } = x.command;
          if (names.length !== 1 || position.length !== 1) {
            n.log(
              'error',
              names.length
                ? `Received command with ${position.length} positions for ${names.length} joints, expected one of each`
                : 'Received command without joint names',
            );
            return false;
          }
          if (names[0] !== name) {
            n.log('error', `Received command for joint '${names[0]}', but this controller moves '${name}'`);
            return false;
          }
          n.log('info', 'Received & accepted new action goal');
          return true;
        },
        execute(x) {
          h?.abort({ state: state() });
          h = x;
          still = 0;
          arm.cmd[g] = clamp(x.goal.command.position[0], ...arm.lim[name]);
          x.onCancel = () => {
            h = null;
            x.canceled({ state: state() });
          };
        },
      });
      // Fingers that press against something stop early. That is a success, too.
      c.tick = (k) => {
        if (!h) return;
        if (k % 10 === 0) h.feedback({ state: state() });
        const off = Math.abs(arm.pos[g] - arm.cmd[g]);
        still = off > 5e-4 && Math.abs(arm.vel[g]) < 1e-5 ? still + 1 : 0;
        if (off < 5e-4 || still > 12) {
          n.log('info', still ? 'Stalled at the goal, which counts as a grasp' : 'Goal reached, success!');
          h.succeed({ state: state(), stalled: still > 0 || arm.held, reached_goal: off < 5e-4 });
          h = null;
        }
      };
    },
  },
  'forward_command_controller/ForwardCommandController': {
    claims: (c) => c.joints.map((j) => `${j}/${c.param('interface_name') || 'position'}`),
    make(cm, c) {
      const n = cm.child(c);
      n.sub(
        '~/commands',
        'std_msgs/msg/Float64MultiArray',
        (m) => {
          if (c.state !== 'active') return;
          if (m.data.length !== c.joints.length) {
            n.log(
              'error',
              `command size (${m.data.length}) does not match number of interfaces (${c.joints.length})`,
            );
            return;
          }
          c.joints.forEach((j, i) => {
            cm.arm.cmd[ARM_JOINTS.indexOf(j)] = clamp(m.data[i], ...LIM[j]);
          });
        },
        10,
      );
      c.tick = () => {};
    },
  },
};
const TYPES_LIST = Object.keys(TYPES);

async function ros2ControlNode(p) {
  const { sys } = p;
  const cx = rosContext(p);
  const n = cx.node('controller_manager');
  const rate = n.declare('update_rate', { t: 'integer', v: 100 });
  // The hardware is described in the robot model: Kit's own arm, or Reach.
  const urdf =
    [...(sys.graph.topics.get('/robot_description')?.pubs || [])].flatMap((q) => q.kept).at(-1)?.msg.data ||
    '';
  const reach = /<ros2_control name="reach"/.test(urdf);
  const arm = sys.arm || (reach ? new ReachArm(sys) : new Arm(sys));
  p.defer(() => {
    if (sys.arm === arm) {
      sys.arm = null;
      sys.emit('world');
    }
  });
  const over = [...cx.overrides];
  const cm = { sys, arm, n, list: new Map(), child: (c) => c.node };
  n.cm = cm;
  const claimed = () =>
    new Map(
      [...cm.list.values()]
        .filter((c) => c.state === 'active')
        .flatMap((c) => c.claims.map((x) => [x, c.name])),
    );
  cm.claimed = claimed;
  cm.load = (name, extra) => {
    if (extra) over.push(...extra);
    if (cm.list.has(name)) return true;
    const own = (k) =>
      over.filter((o) => (o.node === '/**' || o.node === `/${name}` || !o.node) && o.name === k).at(-1)?.value
        .v;
    const type = over.filter((o) => o.name === `${name}.type`).at(-1)?.value.v || own('type');
    n.log('info', `Loading controller '${name}'`);
    if (!type) {
      n.log('error', `The 'type' param was not defined for '${name}'.`);
      return false;
    }
    if (!TYPES[type]) {
      n.log('error', `Loader for controller '${name}' (type '${type}') not found.`);
      n.log('info', 'Available classes:');
      TYPES_LIST.forEach((t) => n.log('info', `  ${t}`));
      return false;
    }
    const c = { name, type, state: 'unconfigured', joints: [], claims: [], param: own, tick() {} };
    c.node = new Node(sys, { name, proc: p, net: cx.net });
    p.nodes.add(c.node);
    cm.list.set(name, c);
    return true;
  };
  cm.configure = (name) => {
    const c = cm.list.get(name);
    if (!c) return false;
    if (c.state !== 'unconfigured') return true;
    n.log('info', `Configuring controller: '${name}'`);
    const j = c.param('joints') ?? (c.param('joint') ? [c.param('joint')] : []);
    c.joints = j;
    const wrong = j.find((x) => !arm.joints.includes(x));
    if (wrong) {
      c.node.log('error', `Joint '${wrong}' does not exist in the robot description`);
      return false;
    }
    if (!j.length && !c.type.startsWith('joint_state')) {
      c.node.log('error', "'joints' parameter is empty.");
      return false;
    }
    c.claims = TYPES[c.type].claims(c);
    TYPES[c.type].make(cm, c);
    c.state = 'inactive';
    sys.graph.changed();
    return true;
  };
  cm.switch = (on, off) => {
    for (const x of [...on, ...off])
      if (!cm.list.has(x)) {
        n.log(
          'error',
          `Could not ${on.includes(x) ? 'activate' : 'deactivate'} controller with name '${x}' because no controller with this name exists`,
        );
        return false;
      }
    const held = claimed();
    for (const x of on) {
      const c = cm.list.get(x);
      if (c.state === 'unconfigured') {
        n.log('error', `Controller '${x}' is not configured`);
        return false;
      }
      for (const k of c.claims) {
        const w = held.get(k);
        if (w && w !== x && !off.includes(w)) {
          n.log(
            'warn',
            `Resource conflict for controller '${x}'. Command interface '${k}' is already claimed.`,
          );
          n.log('error', `Could not activate controller '${x}': '${k}' is claimed by '${w}'.`);
          return false;
        }
      }
    }
    n.log(
      'info',
      `Requested controller switch${on.length ? ` to activate [ ${on.join(' ')} ]` : ''}${off.length ? ` to deactivate [ ${off.join(' ')} ]` : ''}`,
    );
    off.forEach((x) => {
      const c = cm.list.get(x);
      c.state = 'inactive';
      c.run = null;
    });
    on.forEach((x) => {
      cm.list.get(x).state = 'active';
    });
    sys.graph.changed();
    sys.emit('controllers', cm);
    return true;
  };
  n.log('info', `update rate is ${rate} Hz`);
  n.log('info', 'Received robot description from topic.');
  n.log('info', `Initialize hardware '${reach ? 'reach' : 'KitArm'}'`);
  n.log('info', `Successful 'activate' of hardware '${reach ? 'reach' : 'KitArm'}'`);
  let k = 0;
  n.timer(1000 / rate, () => {
    k++;
    arm.step(1 / rate);
    for (const c of cm.list.values()) if (c.state === 'active') c.tick(k);
  });
  n.serve('~/list_controllers', 'controller_manager_msgs/srv/ListControllers', (r, d) =>
    d({
      controller: [...cm.list.values()].map((c) => ({
        name: c.name,
        state: c.state,
        type: c.type,
        claimed_interfaces: c.claims,
      })),
    }),
  );
  n.serve('~/load_controller', 'controller_manager_msgs/srv/LoadController', (r, d) =>
    d({ ok: cm.load(r.name) }),
  );
  n.serve('~/configure_controller', 'controller_manager_msgs/srv/ConfigureController', (r, d) =>
    d({ ok: cm.configure(r.name) }),
  );
  n.serve('~/switch_controller', 'controller_manager_msgs/srv/SwitchController', (r, d) => {
    const ok = cm.switch(r.activate_controllers, r.deactivate_controllers);
    d({ ok, message: '' });
  });
  return p.forever();
}

const findCm = (p, name = '/controller_manager') =>
  p.sys.graph
    .visibleNodes(p.sys.netOf(p))
    .find((n) => n.cm && n.fq === (name.startsWith('/') ? name : `/${name}`))?.cm;

async function spawner(p) {
  const a = p.argv.slice(1);
  const names = [];
  let cmName = '/controller_manager';
  let inactive = false;
  const files = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--ros-args') break;
    if (a[i] === '-c' || a[i] === '--controller-manager') cmName = a[++i];
    else if (a[i] === '--inactive') inactive = true;
    else if (a[i] === '-p' || a[i] === '--param-file') files.push(a[++i]);
    else if (a[i] === '--controller-manager-timeout') i++;
    else if (a[i].startsWith('--')) continue;
    else names.push(a[i]);
  }
  if (!names.length) {
    p.err(
      'usage: spawner [-h] [-c CONTROLLER_MANAGER] [-p PARAM_FILE] [--inactive] controller_names [controller_names ...]\nspawner: error: the following arguments are required: controller_names\n',
    );
    return 2;
  }
  const n = rosContext({
    ...p,
    argv: [p.argv[0]],
    sys: p.sys,
    nodes: p.nodes,
    env: p.env,
    fs: p.fs,
    host: p.host,
    cwd: p.cwd,
    err: (s) => p.err(s),
    pid: p.pid,
  }).node(`spawner_${names[0]}`, { lang: 'py' });
  let cm;
  for (let i = 0; !(cm = findCm(p, cmName)); i++) {
    if (i % 20 === 0) n.log('info', `waiting for service ${cmName}/list_controllers to become available...`);
    await p.sleep(500);
  }
  await p.sleep(200);
  const extra = files.flatMap((f) => {
    const q = p.fs.abs(f, p.cwd);
    if (!p.fs.isFile(q)) throw friendly(`Parameter file '${f}' not found`);
    return paramsFromFile(p.fs.read(q), f);
  });
  for (const x of names) {
    if (cm.list.get(x)?.state === 'active') {
      n.log('warn', `Controller already loaded, skipping load_controller`);
      n.log('error', `Controller ${x} is already active`);
      return 1;
    }
    if (!cm.load(x, extra)) {
      n.log('fatal', `Failed loading controller ${x}`);
      return 1;
    }
    n.log('info', `Loaded ${x}`);
    await p.sleep(80);
    if (!cm.configure(x)) {
      n.log('error', 'Failed to configure controller');
      return 1;
    }
    if (inactive) {
      n.log('info', `Configured ${x}`);
      continue;
    }
    if (!cm.switch([x], [])) {
      n.log('error', `Failed to activate controller : ${x}`);
      return 1;
    }
    n.log('info', `Configured and activated ${x}`);
  }
  return 0;
}

const need = (p) => {
  const cm = findCm(p);
  if (!cm) throw friendly('Could not contact service /controller_manager/list_controllers');
  return cm;
};
commands.control = {
  about: 'Various control related sub-commands',
  verbs: {
    list_controllers: {
      about: 'Output the list of loaded controllers, their type and status',
      spec: {
        opt: { '-c|--controller-manager': 'NAME', '--claimed-interfaces': true, '-v|--verbose': true },
      },
      async run(p, o) {
        await p.sleep(80);
        const cm = need(p);
        const l = [...cm.list.values()];
        if (!l.length) {
          p.line('No controllers are currently loaded!');
          return 0;
        }
        const w = Math.max(...l.map((c) => c.name.length)) + 1;
        const t = Math.max(...l.map((c) => c.type.length)) + 2;
        const col = { active: '\x1b[32m', inactive: '\x1b[36m', unconfigured: '\x1b[33m' };
        for (const c of l) {
          p.line(`${c.name.padEnd(w)}${c.type.padEnd(t)}${col[c.state]}${c.state}\x1b[0m`);
          if (o.v || o['claimed-interfaces']) {
            p.line('\tclaimed interfaces:');
            if (c.state === 'active') c.claims.forEach((x) => p.line(`\t\t${x}`));
          }
        }
        return 0;
      },
    },
    list_hardware_interfaces: {
      about: 'Output the list of available command and state interfaces',
      spec: { opt: { '-c|--controller-manager': 'NAME' } },
      async run(p) {
        await p.sleep(80);
        const cm = need(p);
        const held = cm.claimed();
        const js = [...cm.arm.joints].sort(cmp);
        p.line('command interfaces');
        for (const j of js)
          p.line(
            `\t${j}/position \x1b[36m[available]\x1b[0m ${held.has(`${j}/position`) ? '\x1b[34m[claimed]\x1b[0m' : '[unclaimed]'}`,
          );
        p.line('state interfaces');
        for (const j of js) for (const k of ['position', 'velocity']) p.line(`\t${j}/${k}`);
      },
    },
    list_hardware_components: {
      about: 'Output the list of available hardware components',
      spec: {},
      async run(p) {
        await p.sleep(80);
        const { arm } = need(p);
        p.line(
          `Hardware Component 1\n\tname: ${arm.reach ? 'reach' : 'KitArm'}\n\ttype: system\n\tplugin name: kit_hardware/${arm.reach ? 'ReachHardware' : 'KitArmHardware'}\n\tstate: id=3 label=active\n\tcommand interfaces\n${arm.joints.map((j) => `\t\t${j}/position [available]`).join('\n')}`,
        );
      },
    },
    list_controller_types: {
      about: 'Output the available controller types and their base classes',
      spec: {},
      async run(p) {
        await p.sleep(80);
        need(p);
        TYPES_LIST.forEach((t) => p.line(`${t.padEnd(56)}controller_interface::ControllerInterface`));
      },
    },
    load_controller: {
      about: 'Load a controller in a controller manager',
      spec: {
        pos: ['controller_name', 'param_file?'],
        opt: { '--set-state': 'STATE', '-c|--controller-manager': 'NAME' },
      },
      async run(p, o) {
        await p.sleep(80);
        const cm = need(p);
        const x = o.controller_name;
        const extra = o.param_file ? paramsFromFile(p.fs.read(p.fs.abs(o.param_file, p.cwd))) : null;
        if (!cm.load(x, extra)) {
          p.err('Error loading controller, check controller_manager logs\n');
          return 1;
        }
        if (!o['set-state']) {
          p.line(`Successfully loaded controller ${x}`);
          return 0;
        }
        if (!cm.configure(x)) {
          p.err('Error configuring controller\n');
          return 1;
        }
        if (o['set-state'] === 'active' && !cm.switch([x], [])) {
          p.err('Error activating controller, check controller_manager logs\n');
          return 1;
        }
        p.line(`Successfully loaded controller ${x} into state ${o['set-state']}`);
        return 0;
      },
    },
    set_controller_state: {
      about: 'Adjust the state of the controller',
      spec: { pos: ['controller_name', 'state'] },
      async run(p, o) {
        await p.sleep(80);
        const cm = need(p);
        const c = cm.list.get(o.controller_name);
        if (!c) {
          p.err(`controller ${o.controller_name} does not seem to be loaded\n`);
          return 1;
        }
        if (o.state === 'inactive') {
          if (c.state === 'unconfigured') {
            if (!cm.configure(c.name)) {
              p.err('Error configuring controller, check controller_manager logs\n');
              return 1;
            }
            p.line(`Successfully configured ${c.name}`);
            return 0;
          }
          if (!cm.switch([], [c.name])) return 1;
          p.line(`Successfully deactivated ${c.name}`);
          return 0;
        }
        if (o.state === 'active') {
          if (c.state !== 'inactive') {
            p.err(`cannot activate ${c.name} from its current state ${c.state}\n`);
            return 1;
          }
          if (!cm.switch([c.name], [])) {
            p.err('Error activating controller, check controller_manager logs\n');
            return 1;
          }
          p.line(`Successfully activated ${c.name}`);
          return 0;
        }
        p.err(
          `ros2 control set_controller_state: error: argument state: invalid choice: '${o.state}' (choose from inactive, active)\n`,
        );
        return 2;
      },
    },
    switch_controllers: {
      about: 'Switch controllers in a controller manager',
      raw: true,
      spec: {
        opt: { '--activate': 'NAMES', '--deactivate': 'NAMES', '--strict': true, '--activate-asap': true },
      },
      async run(p, argv) {
        await p.sleep(80);
        const cm = need(p);
        const on = [];
        const off = [];
        let t = null;
        for (const a of argv) {
          if (a === '--activate' || a === '--start') t = on;
          else if (a === '--deactivate' || a === '--stop') t = off;
          else if (a.startsWith('--')) t = null;
          else t?.push(a);
        }
        if (!cm.switch(on, off)) {
          p.err('Error switching controllers, check controller_manager logs\n');
          return 1;
        }
        p.line('Successfully switched controllers');
        return 0;
      },
    },
    unload_controller: {
      about: 'Unload a controller in a controller manager',
      spec: { pos: ['controller_name'] },
      async run(p, o) {
        await p.sleep(80);
        const cm = need(p);
        const c = cm.list.get(o.controller_name);
        if (!c || c.state === 'active') {
          p.err('Error unloading controllers, check controller_manager logs\n');
          return 1;
        }
        c.node.destroy();
        cm.list.delete(c.name);
        p.line(`Successfully unloaded controller ${c.name}`);
        return 0;
      },
    },
  },
};
for (const v of ['set_controller_state', 'unload_controller', 'load_controller'])
  commands.control.verbs[v].complete = (sys, sh, vals, pick) =>
    pick(
      vals.length === 0
        ? [...(findCm({ sys, env: sh.env, host: sh.host })?.list.keys() || [])]
        : ['active', 'inactive'],
    );

const J = (name, parent, child, xyz, axis, lo, hi) =>
  `  <joint name="${name}" type="${name === 'gripper_joint' ? 'prismatic' : 'revolute'}">\n    <parent link="${parent}"/><child link="${child}"/><origin xyz="${xyz}"/><axis xyz="${axis}"/><limit lower="${lo}" upper="${hi}" effort="5" velocity="2.5"/>\n  </joint>\n`;
const V = (name, xyz, geo, mat) =>
  `  <link name="${name}">\n    <visual><origin xyz="${xyz}"/><geometry>${geo}</geometry><material name="${mat}"/></visual>\n  </link>\n`;
export const ARM_URDF = KIT_URDF.replace(
  '</robot>\n',
  `  <material name="orange"><color rgba="1.0 0.42 0.10 1"/></material>\n${J('shoulder_pan_joint', 'base_link', 'shoulder_link', '0 0 0.16', '0 0 1', -2.6, 2.6)}${V('shoulder_link', '0 0 0', '<cylinder radius="0.035" length="0.04"/>', 'orange')}${J('shoulder_lift_joint', 'shoulder_link', 'upper_arm_link', '0 0 0.02', '0 1 0', -1.7, 1.7)}${V('upper_arm_link', '0 0 0.08', '<box size="0.035 0.03 0.16"/>', 'orange')}${J('elbow_joint', 'upper_arm_link', 'forearm_link', '0 0 0.16', '0 1 0', -2.2, 2.2)}${V('forearm_link', '0 0 0.07', '<box size="0.03 0.026 0.14"/>', 'orange')}${J('gripper_joint', 'forearm_link', 'gripper_link', '0 0 0.15', '0 1 0', 0, 0.04)}${V('gripper_link', '0 0 0.02', '<box size="0.02 0.012 0.05"/>', 'dark')}</robot>\n`,
);

export const CONTROLLERS = `controller_manager:
  ros__parameters:
    update_rate: 100
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
    arm_controller:
      type: joint_trajectory_controller/JointTrajectoryController
    gripper_controller:
      type: parallel_gripper_action_controller/GripperActionController
    jog_controller:
      type: forward_command_controller/ForwardCommandController

arm_controller:
  ros__parameters:
    joints:
      - shoulder_pan_joint
      - shoulder_lift_joint
      - elbow_joint

gripper_controller:
  ros__parameters:
    joint: gripper_joint

jog_controller:
  ros__parameters:
    joints:
      - shoulder_pan_joint
      - shoulder_lift_joint
      - elbow_joint
    interface_name: position
`;

export const controlPackages = [
  {
    name: 'controller_manager',
    version: '5.4.0',
    desc: 'The main runnable entrypoint of ros2_control',
    execs: { ros2_control_node: ros2ControlNode, spawner },
  },
  { name: 'ros2controlcli', type: 'ament_python', desc: 'The ROS 2 command line tools for ROS2 Control.' },
  {
    name: 'joint_trajectory_controller',
    desc: 'Controller for executing joint-space trajectories on a group of joints',
  },
  { name: 'joint_state_broadcaster', desc: 'Broadcaster to publish joint state' },
  { name: 'forward_command_controller', desc: 'Generic controller for forwarding commands.' },
  { name: 'parallel_gripper_controller', desc: 'Controller for a gripper with two fingers.' },
];
export { netFor };
