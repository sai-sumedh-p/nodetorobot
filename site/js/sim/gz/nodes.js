// The programs of ros_gz_sim: create, remove, and the server as a node of ROS 2.
import { rosContext } from '../../engine/machine.js';
import { quatRpy } from '../../engine/util.js';
import { transportOf } from './transport.js';
import { control, create as put, runServer } from './cli.js';

/** Asks Gazebo for the name of its world, again every five seconds until somebody answers. */
async function worldName(p, n, net) {
  for (;;) {
    n.log('info', 'Requesting list of world names.');
    for (let i = 0; i < 25; i++) {
      await p.sleep(200);
      const s = net.services.get('/gazebo/worlds');
      if (s) return new Promise((r) => s.run({}, (m) => ((p.sys.sched.woke = true), r(m.data[0]))));
    }
  }
}
/** Sends a request, and waits for the service as long as it takes. */
async function request(p, n, net, service, m) {
  for (;;) {
    const s = net.services.get(service);
    if (s) return p.wait(new Promise((r) => s.run(m, (x) => ((p.sys.sched.woke = true), r(x)))));
    await p.sleep(5000);
    n.log('warn', `Waiting for service [${service}] to become available ...`);
  }
}

const USAGE = 'world file param string topic name allow_renaming x y z R P Y'.split(' ');
/** The words with one dash, such as -name kit -x 1.0. */
function gflags(args) {
  const f = {};
  for (let i = 0; i < args.length; i++) {
    const m = /^--?([A-Za-z_]+)(?:=(.*))?$/s.exec(args[i]);
    if (!m) continue;
    if (!USAGE.includes(m[1])) return { unknown: m[1] };
    if (m[1] === 'allow_renaming') f[m[1]] = m[2] === undefined || m[2] === 'true';
    else f[m[1]] = m[2] ?? args[++i] ?? '';
  }
  return f;
}
export async function create(p) {
  const c = rosContext(p);
  const n = c.node('ros_gz_sim');
  const net = transportOf(p);
  const f = gflags(c.args);
  if (f.unknown) {
    p.err(`ERROR: unknown command line flag '${f.unknown}'\n`);
    return 1;
  }
  const S = (k) => String(n.declare(k, { t: 'string', v: '' }) || '');
  const N = (k) => n.declare(k, { t: 'double', v: 0 }) || Number(f[k]) || 0;
  const own = Object.fromEntries(['world', 'file', 'string', 'topic', 'name'].map((k) => [k, S(k)]));
  const renaming = n.declare('allow_renaming', { t: 'bool', v: false }) || !!f.allow_renaming;
  const [x, y, z, R, P, Y] = ['x', 'y', 'z', 'R', 'P', 'Y'].map(N);
  const w = own.world || f.world || (await worldName(p, n, net));
  const req = { allow_renaming: renaming, name: own.name || f.name || '' };
  p.onSignal = () => {
    n.log('info', 'Entity creation was interrupted.');
    return false;
  };
  const any = own.file || own.string || own.topic;
  const pick = (k) => (any ? own[k] : f[k]);
  if (pick('file')) req.sdf_filename = pick('file');
  else if (!any && f.param) {
    n.declare(f.param, { t: 'string', v: '' });
    req.sdf = n.get(f.param);
    if (!req.sdf) {
      n.log('error', `Failed to get XML from param [${f.param}].`);
      return 255;
    }
  } else if (pick('string')) req.sdf = pick('string');
  else if (pick('topic')) {
    const topic = pick('topic');
    let got = null;
    n.sub(topic, 'std_msgs/msg/String', (m) => (got ??= m.data), {
      reliability: 'reliable',
      durability: 'transient_local',
      depth: 1,
    });
    p.onSignal = () => {
      n.log('error', `Failed to get XML from topic [${topic}].`);
      return false;
    };
    for (let i = 0; got === null; i++) {
      if (i % 10 === 0) n.log('info', `Waiting messages on topic [${topic}].`);
      await p.sleep(100);
    }
    p.onSignal = null;
    req.sdf = got;
  } else {
    n.log(
      'error',
      c.args.length
        ? 'Must specify either -file, -param, -string or -topic'
        : 'Must specify either file, string or topic as ROS 2 parameters',
    );
    return 255;
  }
  const half = [R, P, Y].map((a) => [Math.cos(a / 2), Math.sin(a / 2)]);
  const [[cr, sr], [cp, sp], [cy, sy]] = half;
  req.pose = {
    position: { x, y, z },
    orientation: {
      w: cr * cp * cy + sr * sp * sy,
      x: sr * cp * cy - cr * sp * sy,
      y: cr * sp * cy + sr * cp * sy,
      z: cr * cp * sy - sr * sp * cy,
    },
  };
  await request(p, n, net, `/world/${w}/create`, req);
  // It only hears that the wish has arrived. Whether it works is said by Gazebo, in its own terminal.
  n.log('info', 'Entity creation successful.');
  return 0;
}
export async function remove(p) {
  const n = rosContext(p).node('ros_gz_sim_remove_entity');
  const net = transportOf(p);
  const world = n.declare('world', { t: 'string', v: '' });
  const name = n.declare('entity_name', { t: 'string', v: '' });
  const w = world || (await worldName(p, n, net));
  if (!name) {
    n.log('info', 'Entity to remove name is not provided, entity will not be removed.');
    return 255;
  }
  await request(p, n, net, `/world/${w}/remove`, { name, type: 2 });
  n.log('info', 'Entity removal successful.');
  return 0;
}

// ---- gzserver: Gazebo without a window, with the common services of all simulators ----
const OK = { result: 1, error_message: '' };
const no = (result, error_message) => ({ result, error_message });
export async function gzserver(p) {
  const n = rosContext(p).node('gzserver');
  const file = n.declare('world_sdf_file', { t: 'string', v: '' });
  const text = n.declare('world_sdf_string', { t: 'string', v: '' });
  const level = n.declare('verbosity_level', { t: 'integer', v: 4 });
  const I = 'simulation_interfaces/srv/';
  const ready = (w) => {
    const serve = (name, type, run) =>
      n.serve(`~/${name}`, I + type, (r, done) => done(run(r) || { result: OK }));
    const stamp = () => ({ sec: Math.floor(w.now / 1000), nanosec: Math.round((w.now % 1000) * 1e6) });
    const names = (filter) => {
      let re;
      try {
        re = new RegExp(`^(?:${filter || '.*'})$`);
      } catch {
        re = /^$/;
      }
      return [...w.bodies.keys()].filter((k) => re.test(k));
    };
    const state = (b) => ({
      header: { stamp: stamp(), frame_id: 'world' },
      pose: { position: b.pose.t, orientation: b.q },
      twist: { linear: { ...b.v }, angular: { x: 0, y: 0, z: b.turn } },
      acceleration: {},
    });
    const lost = (k) => ({ result: no(2, `Requested entity: ${k} not found`) });
    serve('get_simulation_state', 'GetSimulationState', () => ({
      state: { state: w.paused ? 2 : 1 },
      result: OK,
    }));
    serve('set_simulation_state', 'SetSimulationState', (r) => {
      const s = r.state.state;
      if (s === 0) control(w, { reset: { all: true }, pause: true });
      else if (s === 1 || s === 2) control(w, { pause: s === 2 });
      else if (s === 3) p.sys.sched.after(50, () => p.signal('SIGTERM'));
    });
    serve('reset_simulation', 'ResetSimulation', () => control(w, { reset: { all: true }, pause: w.paused }));
    serve('step_simulation', 'StepSimulation', (r) => {
      if (!w.paused) return { result: no(3, 'Simulation has to be paused before stepping') };
      return control(w, { multi_step: r.steps || 1 });
    });
    serve('get_entities', 'GetEntities', (r) => ({ result: OK, entities: names(r.filters.filter) }));
    serve('get_entities_states', 'GetEntitiesStates', (r) => {
      const list = names(r.filters.filter);
      return { result: OK, entities: list, states: list.map((k) => state(w.bodies.get(k))) };
    });
    serve('get_entity_state', 'GetEntityState', (r) => {
      const b = w.bodies.get(r.entity);
      return b ? { result: OK, state: state(b) } : lost(r.entity);
    });
    serve('get_entity_info', 'GetEntityInfo', (r) =>
      w.bodies.has(r.entity) ? { result: OK } : lost(r.entity),
    );
    serve('set_entity_state', 'SetEntityState', (r) => {
      const b = w.bodies.get(r.entity);
      if (!b) return lost(r.entity);
      const { position: t, orientation: q } = r.state.pose;
      b.moveTo(t.x, t.y, t.z, quatRpy(q)[2]);
      return w.changed();
    });
    serve('get_simulator_features', 'GetSimulatorFeatures', () => ({
      features: { features: [0, 1, 10, 11, 13, 20, 30, 31, 40, 41], spawn_formats: ['sdf', 'urdf'] },
    }));
    serve('spawn_entity', 'SpawnEntity', (r) => {
      const said = [];
      const at = r.initial_pose.pose;
      const made = put(
        p,
        w,
        {
          name: r.name,
          allow_renaming: r.allow_renaming,
          sdf: r.entity_resource.resource_string,
          sdf_filename: r.entity_resource.uri.replace(/^file:\/\//, ''),
          pose: { position: at.position, orientation: at.orientation },
        },
        (lv, where, t) => said.push(t),
      );
      const taken = said.some((t) => /already exists/.test(t));
      return {
        result: made ? OK : no(taken ? 101 : 106, said.join(' ')),
        entity_name: made ? r.name : '',
      };
    });
    serve('delete_entity', 'DeleteEntity', (r) => (w.remove(r.entity) ? null : lost(r.entity)));
  };
  return runServer(p, {
    file: file || (text ? null : 'empty.sdf'),
    text: text || null,
    running: true,
    gui: false,
    level: Math.min(3, level),
    ready,
  });
}
