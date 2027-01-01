// Real physics: MuJoCo (Google DeepMind, Apache 2.0), coupled to the ROS 2
// graph in the same way as mujoco_ros2_control: commands in, sensors out.
import { mb, meter, sturdy } from '../core/download.js';
import { friendly, rosContext } from '../engine/machine.js';
import { runtime } from '../core/runtime.js';
import { MODELS } from '../content/labmodels.js';

let once = null;
const WASM = runtime('vendor/mujoco/mujoco.wasm');
export const loadMujoco = (update) =>
  (once ??= Promise.all([
    import(runtime('vendor/mujoco/mujoco.js').href),
    WASM.protocol === 'file:'
      ? null
      : sturdy(fetch, { tell: meter(update) })(WASM).then((r) => r.arrayBuffer()),
  ])
    .then(([m, wasmBinary]) => m.default(wasmBinary ? { wasmBinary } : {}))
    .catch((e) => {
      once = null;
      throw e;
    }));

export { MODELS };

/** Has a model loose things, but neither a plane nor a landscape to fall on? */
const falls = (m) =>
  Array.from(m.jnt_type.slice(0, m.njnt)).includes(0) &&
  !Array.from(m.geom_type.slice(0, m.ngeom)).some((t) => t < 2);

function meteredLog(n) {
  let reported = 0;
  return (bytes) => {
    if (bytes - reported < 1000000) return;
    reported = bytes;
    n.log('info', 'Loading MuJoCo · ' + mb(bytes));
  };
}

// Builds a model from a file and everything it names: files is a Map from path
// to bytes. The engine reads them from a small file system of its own.
let room = 0;
export function modelFrom(mj, files, main) {
  const { FS } = mj;
  const top = `/own${++room}`;
  const made = [];
  const dir = (d) => {
    let at = '';
    for (const x of d.split('/').filter(Boolean)) {
      at += `/${x}`;
      if (!FS.analyzePath(at).exists) FS.mkdir(at);
    }
  };
  try {
    for (const [p, b] of files) {
      const f = `${top}/${p}`;
      dir(f.slice(0, f.lastIndexOf('/')));
      FS.writeFile(f, b);
      made.push(f);
    }
    const m = mj.MjModel.from_xml_path(`${top}/${main}`);
    // The file of a robot alone has no floor, and the robot would fall for ever. So it gets one.
    if (!falls(m)) return m;
    const under = `${top}/${main.slice(0, main.lastIndexOf('/') + 1)}with_a_floor.xml`;
    FS.writeFile(
      under,
      `<mujoco><include file="${main.split('/').pop()}"/><worldbody><geom name="floor_of_the_lab" type="plane" size="0 0 .05"/></worldbody></mujoco>`,
    );
    made.push(under);
    try {
      const with_ = mj.MjModel.from_xml_path(under);
      m.delete();
      return with_;
    } catch {
      return m;
    }
  } catch (e) {
    throw friendly(`MuJoCo cannot read this model: ${mjError(mj, e)}`);
  } finally {
    for (const f of made) FS.unlink(f);
  }
}

export class Physics {
  constructor(mj, xml, { start } = {}) {
    this.mj = mj;
    this.start = start;
    try {
      this.m = typeof xml === 'string' ? mj.MjModel.from_xml_string(xml) : xml(mj);
    } catch (e) {
      if (e.friendly) throw e;
      throw friendly(`MuJoCo cannot read this model: ${mjError(mj, e)}`);
    }
    this.d = new mj.MjData(this.m);
    this.time = 0;
    this.left = 0;
    this.drag = null;
    this.pushes = [];
    this.reset();
    this.size = this.frameAll();
    // For something without a name, the engine answers with the first four letters
    // of its own memory, which are always "emsc".
    const name = (t, i) => {
      try {
        const n = mj.mj_id2name(this.m, t, i) || '';
        return n === 'emsc' ? '' : n;
      } catch {
        return '';
      }
    };
    this.joints = [];
    for (let i = 0; i < this.m.njnt; i++) {
      const type = this.m.jnt_type[i];
      if (type === 2 || type === 3)
        this.joints.push({
          id: i,
          name: name(3, i) || `joint_${i}`,
          slides: type === 2,
          q: this.m.jnt_qposadr[i],
          v: this.m.jnt_dofadr[i],
          lo: this.m.jnt_range[2 * i],
          hi: this.m.jnt_range[2 * i + 1],
          limited: !!this.m.jnt_limited[i],
        });
    }
    for (const j of this.joints) j.first = this.d.qpos[j.q];
    this.bodies = Array.from({ length: this.m.nbody }, (_, i) => name(1, i));
    this.motors = Array.from({ length: this.m.nu }, (_, i) => ({
      name: name(19, i) || name(3, this.m.actuator_trnid[2 * i]) || `motor ${i + 1}`,
      lo: this.m.actuator_ctrllimited[i] ? this.m.actuator_ctrlrange[2 * i] : -1.57,
      hi: this.m.actuator_ctrllimited[i] ? this.m.actuator_ctrlrange[2 * i + 1] : 1.57,
      start: this.d.ctrl[i],
      angle: this.m.actuator_biastype[i] !== 0 && this.m.actuator_biasprm[10 * i + 1] !== 0,
      joint:
        this.m.actuator_trntype[i] === 0
          ? this.joints.find((j) => j.id === this.m.actuator_trnid[2 * i]) || null
          : null,
    }));
  }
  get dt() {
    return this.m.opt.timestep;
  }
  /** Is the first body of the model free, like a robot that walks or flies? */
  get loose() {
    return this.m.njnt > 0 && this.m.jnt_type[0] === 0;
  }
  // A model can bring a pose to begin with, for example a robot dog that stands.
  reset() {
    if (!this.start && this.m.nkey > 0) this.mj.mj_resetDataKeyframe(this.m, this.d, 0);
    else this.mj.mj_resetData(this.m, this.d);
    this.start?.(this.d);
    this.mj.mj_forward(this.m, this.d);
    this.time = 0;
    this.left = 0;
    this.pushes = [];
    this.clock = this.d.time;
  }
  // Moves on by so many seconds. Forces: a mouse that pulls like a rubber
  // band, and pushes that last for a moment.
  // budget: after so many milliseconds of real time, a heavy model runs slower
  // instead of blocking the page. Without it, the result is always the same.
  advance(sec, budget = 0) {
    if (this.held && !this.drag) {
      this.time += sec;
      return false;
    }
    this.held = false;
    if (this.rests(sec)) {
      this.time += sec;
      return false;
    }
    this.left += sec;
    const { mj, m, d, dt } = this;
    let n = 0;
    const t0 = budget ? performance.now() : 0;
    while (this.left >= dt - 1e-9 && n < 400) {
      if (budget && n % 4 === 3 && performance.now() - t0 > budget) {
        n = 400;
        break;
      }
      this.left -= dt;
      n++;
      const f = d.qfrc_applied;
      f.fill(0);
      d.xfrc_applied.fill(0);
      if (this.drag) {
        const { body, at, to } = this.drag;
        const p = this.point(body, at);
        const v = this.speed(body, p);
        const k = 60 * Math.max(0.15, m.body_subtreemass[m.body_rootid[body]]);
        const g = [0, 1, 2].map((i) => k * (to[i] - p[i]) - k * 0.12 * v[i]);
        mj.mj_applyFT(m, d, g, [0, 0, 0], p, body, d.qfrc_applied);
      }
      for (const p of this.pushes)
        if (this.time >= p.at && this.time < p.at + p.sec)
          for (let i = 0; i < 3; i++) d.xfrc_applied[6 * p.body + i] += p.force[i];
      // As in the motors of real robots: a fast loop that holds the joints, in every step.
      if (!this.led) this.reflex?.();
      mj.mj_step(m, d);
      this.time += dt;
    }
    if (n >= 400) this.left = 0;
    // When the numbers explode, the engine begins again by itself, and only its clock tells.
    const burst = !Number.isFinite(d.qpos[0]) || d.time < this.clock;
    this.clock = d.time;
    return burst;
  }
  /**
   * Stones that lie still need no calculation: 350 contacts of a tower cost as much as everything else
   * on the page. They rest when nothing has left its place for a second and a half, by 2 mm or by one
   * degree. Only for models without motors, and only until somebody touches something.
   */
  rests(sec) {
    if (this.motors?.length !== 0) return false;
    const { m, d } = this;
    const { gravity, timestep } = m.opt;
    const world = `${gravity[0]} ${gravity[1]} ${gravity[2]} ${timestep} ${m.geom_friction[0]}`;
    const touched = this.drag || world !== this.world || this.pushes.some((p) => this.time < p.at + p.sec);
    this.world = world;
    if (!this.give) {
      this.give = new Float32Array(m.nq).fill(0.02);
      for (let j = 0; j < m.njnt; j++) {
        const [type, q] = [m.jnt_type[j], m.jnt_qposadr[j]];
        if (type === 0) this.give.fill(0.002, q, q + 3);
        if (type === 2) this.give[q] = 0.002;
      }
    }
    const still = this.quiet > 1.5;
    // A stone that was thrown is fast before it has left its place.
    const thrown = still && d.qvel.some((v) => Math.abs(v) > 0.2);
    if (
      touched ||
      thrown ||
      !this.place ||
      this.place.some((x, i) => Math.abs(x - d.qpos[i]) > this.give[i])
    ) {
      this.place = Float64Array.from(d.qpos);
      this.quiet = 0;
      return false;
    }
    this.quiet += sec;
    return still;
  }
  point(body, at) {
    const { d } = this;
    const p = d.xpos;
    const R = d.xmat;
    const o = 9 * body;
    return [0, 1, 2].map(
      (i) => p[3 * body + i] + R[o + 3 * i] * at[0] + R[o + 3 * i + 1] * at[1] + R[o + 3 * i + 2] * at[2],
    );
  }
  speed(body, p) {
    const { d, m } = this;
    const c = 6 * body;
    const w = [0, 1, 2].map((i) => d.cvel[c + i]);
    const v = [0, 1, 2].map((i) => d.cvel[c + 3 + i]);
    const r = m.body_rootid[body];
    const o = [0, 1, 2].map((i) => p[i] - d.subtree_com[3 * r + i]);
    return [
      v[0] + w[1] * o[2] - w[2] * o[1],
      v[1] + w[2] * o[0] - w[0] * o[2],
      v[2] + w[0] * o[1] - w[1] * o[0],
    ];
  }
  push(body, force, sec, at = this.time) {
    this.pushes.push({ body: typeof body === 'string' ? this.bodies.indexOf(body) : body, force, sec, at });
  }
  // Position and quaternion (w, x, y, z in MuJoCo) of the first loose body.
  get pose() {
    const q = this.d.qpos;
    return { x: q[0], y: q[1], z: q[2], q: { w: q[3], x: q[4], y: q[5], z: q[6] } };
  }
  /** The box around everything that can be seen, as [lowest corner, highest corner]. */
  box() {
    const lo = [1e9, 1e9, 1e9];
    const hi = [-1e9, -1e9, -1e9];
    const { m, d } = this;
    const box = m.geom_aabb;
    for (let i = 0; i < m.ngeom; i++) {
      if (m.geom_type[i] === 0 || m.geom_group[i] > 2 || m.geom_rgba[4 * i + 3] === 0) continue;
      for (let k = 0; k < 3; k++) {
        let c = d.geom_xpos[3 * i + k];
        let r = 0;
        for (let n = 0; n < 3; n++) {
          const a = d.geom_xmat[9 * i + 3 * k + n];
          c += a * box[6 * i + n];
          r += Math.abs(a) * box[6 * i + 3 + n];
        }
        r = Math.min(2, r);
        lo[k] = Math.min(lo[k], c - r);
        hi[k] = Math.max(hi[k], c + r);
      }
    }
    return lo[0] > hi[0] ? null : [lo, hi];
  }
  // Where a camera should look, and from how far away: around all visible parts.
  frameAll() {
    const [lo, hi] = this.box() || [];
    if (!lo) {
      this.middle = { x: 0, y: 0, z: 0.1 };
      return 1.5;
    }
    this.middle = {
      x: (lo[0] + hi[0]) / 2,
      y: (lo[1] + hi[1]) / 2,
      z: Math.max(0.02, (Math.max(0, lo[2]) + hi[2]) / 2),
    };
    return Math.max(0.12, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 1.35);
  }
  free() {
    this.d.delete();
    this.m.delete();
  }
}
function mjError(mj, e) {
  const s = (
    typeof e === 'number' && mj.getExceptionMessage
      ? String(mj.getExceptionMessage(e)).split(',').pop()
      : String(e?.message || e)
  )
    .replace(/^(Error|MuJoCo Error|Loading error):\s*/gi, '')
    .replace(/^(MuJoCo Error|Loading error):\s*/gi, '')
    .replace(/^Loading error:\s*/i, '')
    .trim();
  return /XML parse error/.test(s) && !/own\d+\//.test(s)
    ? 'the XML is not complete. Is every tag closed, and is there one <mujoco> or <robot> around everything?'
    : s
        .split('\n')
        .filter(Boolean)
        .slice(0, 2)
        .join(', ')
        .replace(/\/own\d+\//g, '');
}
export const lean = (q) => Math.asin(Math.max(-1, Math.min(1, 2 * (q.w * q.y - q.z * q.x))));

// ---- the ROS 2 side: ros2 launch kit_physics balance.launch.py ----
export async function simulate(p) {
  const { sys } = p;
  const c = rosContext(p);
  const n = c.node('mujoco');
  const which = n.declare('model', { t: 'string', v: 'balance' });
  const rate = n.declare('publish_rate', { t: 'double', v: 100 });
  const own = which === 'own' ? sys.ownModel : null;
  const M = own || MODELS[which];
  if (!M?.cmd)
    throw friendly(
      which === 'own'
        ? '[FATAL] [mujoco]: open a model in the physics lab first'
        : `[FATAL] [mujoco]: unknown model '${which}'. Known: balance, walker`,
    );
  if (sys.physics) throw friendly('[FATAL] [mujoco]: a physics simulation is already running');
  n.log('info', 'Loading MuJoCo');
  const mj = await loadMujoco(meteredLog(n));

  const ph = (sys.physics = new Physics(mj, own ? own.make : M.xml, own ? { start: own.start } : M));
  ph.kind = which;
  const held = () => {
    ph.held = own ? !!own.held : which === 'balance';
  };
  held();
  sys.emit('world');
  p.defer(() => {
    sys.physics = null;
    sys.emit('world');
    ph.free();
  });
  if (M.hold)
    M.hold.forEach((v, i) => {
      ph.d.ctrl[i] = v;
    });
  const clock = n.pub('/clock', 'rosgraph_msgs/msg/Clock', 10);
  const imu = own && !own.imu ? null : n.pub('/imu', 'sensor_msgs/msg/Imu', 'sensor');
  const js = n.pub('/joint_states', 'sensor_msgs/msg/JointState', 10);
  const { loose } = ph;
  const odom = loose ? n.pub('/ground_truth', 'nav_msgs/msg/Odometry', 10) : null;
  let heard = -1;
  let told = false;
  n.sub(
    M.cmd,
    'std_msgs/msg/Float64MultiArray',
    (m) => {
      if (m.data.length !== ph.motors.length) {
        if (!told)
          n.log('error', `${M.cmd} needs ${ph.motors.length} numbers (${M.unit}), but got ${m.data.length}`);
        told = true;
        return;
      }
      heard = ph.time;
      ph.held = false;
      ph.motors.forEach((a, i) => {
        const v = Number(m.data[i]);
        ph.d.ctrl[i] = Number.isFinite(v) ? Math.max(a.lo, Math.min(a.hi, v)) : 0;
      });
    },
    10,
  );
  n.serve('~/reset', 'std_srvs/srv/Empty', (_, d) => {
    ph.reset();
    held();
    if (M.hold)
      M.hold.forEach((v, i) => {
        ph.d.ctrl[i] = v;
      });
    heard = -1;
    d({});
  });
  const stamp = () => ({ sec: Math.floor(ph.time), nanosec: Math.round((ph.time % 1) * 1e9) });
  const every = 1000 / rate;
  // Who sets the motors: a ROS 2 program, or the controller of the page.
  const programRuns = () => heard >= 0 && ph.time >= heard && ph.time - heard < 0.5;
  n.timer(every, () => {
    const led = programRuns();
    if (ph.led && !led) ph.brain?.takeOver?.();
    ph.led = led;
    if (!led) ph.brain?.tick();
    const bad = ph.advance(every / 1000, own ? 12 : 0);
    if (bad) {
      n.log('error', 'The simulation has exploded. Starting again.');
      ph.reset();
      ph.brain?.reset?.();
      sys.emit('burst');
    }
    if (!M.hold && !own && heard >= 0 && ph.time - heard > 0.3) ph.d.ctrl.fill(0); // no command for 0.3 s: motors off
    const t = stamp();
    const { d } = ph;
    const s = d.sensordata;
    clock.publish({ clock: t });
    const header = (f) => ({ stamp: t, frame_id: f });
    imu?.publish({
      header: header('imu_link'),
      orientation: { w: s[6], x: s[7], y: s[8], z: s[9] },
      angular_velocity: { x: s[0], y: s[1], z: s[2] },
      linear_acceleration: { x: s[3], y: s[4], z: s[5] },
    });
    js.publish({
      header: header(''),
      name: ph.joints.map((j) => j.name),
      position: ph.joints.map((j) => d.qpos[j.q]),
      velocity: ph.joints.map((j) => d.qvel[j.v]),
      effort: own ? ph.joints.map((j) => d.qfrc_actuator[j.v]) : Array.from(d.actuator_force),
    });
    const o = ph.pose;
    if (loose && ++ph.k % 5 === 1)
      odom.publish({
        header: header('world'),
        child_frame_id: 'body',
        pose: { pose: { position: { x: o.x, y: o.y, z: o.z }, orientation: o.q } },
        twist: {
          twist: {
            linear: { x: d.qvel[0], y: d.qvel[1], z: d.qvel[2] },
            angular: { x: d.qvel[3], y: d.qvel[4], z: d.qvel[5] },
          },
        },
      });
    sys.emit('physics', ph);
  });
  ph.k = 0;
  n.log(
    'info',
    `Simulating '${M.name}' with MuJoCo ${mj.mj_versionString()}, commands on ${M.cmd} (${M.unit})`,
  );
  return p.forever();
}
