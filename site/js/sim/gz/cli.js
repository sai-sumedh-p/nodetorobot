// The gz command: gz sim, gz topic, gz service, gz model, gz sdf and gz msg. What it prints was compared with
// the real Gazebo Jetty (tests/real/gazebo.py).
import { Interrupt } from '../../engine/proc.js';
import { quatRpy, rpyQuat } from '../../engine/util.js';
import { PROTO, TextError, definition, fromText, full, toText, transportOf, typeOf } from './transport.js';
import { SdfError, readSdf } from './sdf.js';
import { GzWorld } from './world.js';

export const GZ_SHARE = '/opt/ros/lyrical/opt/gz_sim_vendor/share/gz/gz-sim';
const LOOKING = 700; // Gazebo Transport listens for a moment before it knows who is there

const TOP = `The 'gz' command provides a command line interface to the Gazebo Tools.

  gz <command> [options]

List of available commands:

  help:          Print this help text.
  model:         Print information about models.
  msg:           Print information about messages.
  sdf:           Utilities for SDF files.
  service:       Print information about services.
  sim:           Run and manage the Gazebo Simulator.
  topic:         Print information about topics.

Options:

  --force-version <VERSION>  Use a specific library version.
  --versions                 Show the available versions.
  --commands                 Show the available commands.
Use 'gz help <command>' to print help for a command.`;
const HELP = {
  sim: `Run and manage Gazebo simulations.

  gz sim [options] [file]

Available Options:
  --iterations [arg]           Number of iterations to execute.

  --headless-rendering         Run rendering in headless mode

  -r                           Run simulation on start.

  -s                           Run only the server (headless mode). This
                               overrides -g, if it is also present.

  -v [ --verbose ] [arg]       Adjust the level of console output (0~4).
                               The default verbosity is 1, use -v without
                               arguments for level 3.

  -h [ --help ]                Print this help message.

  --versions                   Show the available versions.

Environment variables:
  GZ_SIM_RESOURCE_PATH         Colon separated paths used to locate
                               resources such as worlds and models.`,
  topic: `Introspect Gazebo topics
Usage: gz topic [OPTIONS]

Options:
  -h [--help]                 Print this help message and exit
  -t [--topic] TEXT           Name of a topic.
  -m [--msgtype] TEXT         Type of message to publish.
  -d [--duration] FLOAT       Duration (seconds) to run.
  -n [--num] INT              Number of messages to echo and then exit.

[Option Group: command]
  Command to be executed.
  Options:
    -l [--list]                 List all topics.
    -i [--info]                 Get info about a topic. E.g.:
                                  gz topic -i -t /foo
    -e [--echo]                 Output data to screen. E.g.:
                                  gz topic -e -t /foo
    -f [--frequency]            Calculate the frequency of a topic:
                                  gz topic -f -t /foo
    -p [--pub] TEXT             Publish a message.
                                TEXT is the message data. The format expected is
                                the same used by google::protobuf::TextFormat::PrintToString(). E.g.:
                                  gz topic -t /foo -m gz.msgs.StringMsg \\
                                    -p 'data:"Custom data"'`,
  service: `Introspect Gazebo services
Usage: gz service [OPTIONS]

Options:
  -h [--help]                 Print this help message and exit
  -s [--service] TEXT         Name of a service.
  --reqtype TEXT              Type of a request.
  --reptype TEXT              Type of a response.
  --timeout INT               Timeout in milliseconds (default 5000).

[Option Group: command]
  Command to be executed.
  Options:
    -l [--list]                 List all services.
    -i [--info]                 Get info about a service.
    -r [--req] TEXT             Request a service. E.g.:
                                  gz service -s /echo --req 'data: "Hello"'`,
  model: `Print information about models.

  gz model [options]

Available Options:
  --list                     Get a list of the available models.
  -m [--model] arg           Select the model to be shown.
  -p [--pose]                Print the pose of the model.
  -l [--link]  arg           Select a link to show its properties.
                             If no arg is passed all links are printed
                             Requires the -m option
  -j [--joint] arg           Select a joint to show its properties.
                             If no arg is passed all joints are printed
                             Requires the -m option
  -h [--help]                Print this help message.`,
  sdf: `Utilities for SDF files.

  gz sdf [options]

Options:

  -k [ --check ] arg                Check if an SDFormat file is valid.
  -p [ --print ] arg                Print converted arg.
  -h [ --help ]                     Print this help message.`,
  msg: `Print information about Gazebo messages.

  gz msg [options]

Options:

  -i [ --info ] arg          Get info about the specified message type.
  -l [ --list ]              List all message types.
  -h [ --help ]              Print this help message.`,
};
const VERSIONS = {
  sim: '10.7.0',
  topic: '15.0.0',
  service: '15.0.0',
  model: '10.7.0',
  msg: '12.0.0',
  sdf: '16.0.0',
};

export async function gzCommand(p) {
  const [cmd, ...a] = p.argv.slice(1);
  if (cmd === '--commands') {
    p.line(Object.keys(HELP).join('\n'));
    return 0;
  }
  if (cmd === 'help' && HELP[a[0]]) {
    p.line(HELP[a[0]]);
    return 0;
  }
  if (!HELP[cmd]) {
    p.line(TOP);
    return 255;
  }
  if (a.includes('--versions') || a.includes('--version')) {
    p.line(VERSIONS[cmd]);
    return 0;
  }
  if (a.includes('-h') || a.includes('--help') || (!a.length && cmd !== 'sim')) {
    p.line(HELP[cmd]);
    return 0;
  }
  return { sim: simulate, topic, service, model, sdf, msg }[cmd](p, a);
}

/** Options with their long names. `flags` stand alone, the others take a word. */
function options(p, a, short, flags) {
  const o = { _: [] };
  for (let i = 0; i < a.length; i++) {
    let x = a[i];
    let v;
    if (x.startsWith('--') && x.includes('='))
      [x, v] = [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)];
    if (!x.startsWith('-')) {
      o._.push(x);
      continue;
    }
    const k = x.startsWith('--') ? x.slice(2) : short[x[1]];
    if (k === undefined || (x.startsWith('--') && !Object.values(short).includes(k) && !flags.includes(k))) {
      p.err(`The following argument was not expected: ${x}\nRun with --help for more information.\n`);
      return null;
    }
    if (flags.includes(k)) o[k] = true;
    else o[k] = v ?? (x.length > 2 && !x.startsWith('--') ? x.slice(2) : a[++i]);
  }
  return o;
}

// ---- gz topic ----
async function topic(p, a) {
  const o = options(
    p,
    a,
    {
      l: 'list',
      i: 'info',
      e: 'echo',
      f: 'frequency',
      p: 'pub',
      t: 'topic',
      m: 'msgtype',
      n: 'num',
      d: 'duration',
    },
    ['list', 'info', 'echo', 'frequency', 'json-output'],
  );
  if (!o) return 109;
  const net = transportOf(p);
  const need = (k, what) => {
    p.err(`--${k} requires --${what}\nRun with --help for more information.\n`);
    return 107;
  };
  if (o.list) {
    await p.sleep(LOOKING);
    const all = [...net.topics.values()];
    const names = (list) => list.map((t) => t.name).sort();
    for (const n of [...names(all.filter((t) => t.pubs.size)), ...names(all.filter((t) => !t.pubs.size))])
      p.line(n);
    return 0;
  }
  for (const k of ['info', 'echo', 'frequency', 'pub'])
    if (o[k] !== undefined && !o.topic) return need(k, 'topic');
  if (!o.topic) {
    p.line(HELP.topic);
    return 0;
  }
  const name = full(o.topic);
  if (o.info) {
    await p.sleep(LOOKING);
    const t = net.topics.get(name);
    for (const [k, what] of [
      ['pubs', 'ublishers'],
      ['subs', 'ubscribers'],
    ]) {
      const list = [...(t?.[k] || [])];
      const first = k === 'pubs' ? 'P' : 'S';
      if (!list.length) p.line(`No ${first.toLowerCase()}${what} on topic [${name}]`);
      else {
        p.line(`${first}${what} [Address, Message Type]:`);
        for (const e of list)
          p.line(`  ${e.address}, ${e.type ? `gz.msgs.${e.type}` : 'google.protobuf.Message'}`);
      }
    }
    return 0;
  }
  if (o.pub !== undefined) {
    if (!o.msgtype) return need('pub', 'msgtype');
    const type = typeOf(o.msgtype);
    let m = null;
    if (type)
      try {
        m = fromText(o.pub, type);
      } catch (e) {
        if (!(e instanceof TextError)) throw e;
        p.err(`[libprotobuf ERROR google/protobuf/text_format.cc:337] ${e.message}\n`);
      }
    if (!m) {
      p.line(`Unable to create message of type[${o.msgtype}] with data[${o.pub}].`);
      return 0;
    }
    const pub = net.advertise(name, type, 'gz topic');
    p.defer(() => pub.stop());
    await p.sleep(LOOKING);
    pub.publish(m);
    await p.sleep(100);
    return 0;
  }
  const most = o.num ? Number(o.num) : Infinity;
  let n = 0;
  let done;
  const end = new Promise((r) => {
    done = () => {
      p.sys.sched.woke = true;
      r();
    };
  });
  if (o.duration) p.sys.sched.after(Number(o.duration) * 1000, done);
  if (o.echo) {
    p.defer(
      net.subscribe(
        name,
        null,
        (m, type) => {
          if (!p.alive || p.held || n >= most) return;
          p.out(`${toText(m, type)}\n`);
          if (++n >= most) done();
        },
        'gz topic',
      ),
    );
    await p.wait(end);
    return 0;
  }
  if (o.frequency) {
    let last = null;
    const gaps = [];
    const show = (x) => String(Number(x.toPrecision(6)));
    const heard = () => {
      if (!p.alive || p.held) return;
      const { now } = p.sys.sched;
      if (last !== null) gaps.push((now - last) / 1000);
      last = now;
      if (gaps.length < 10) return;
      const mean = gaps.reduce((t, x) => t + x, 0) / gaps.length;
      const off = Math.sqrt(gaps.reduce((t, x) => t + (x - mean) ** 2, 0) / gaps.length);
      p.line(
        `\n\n${gaps.map((x, i) => `interval [${i}]:    ${show(x)}s`).join('\n')}\naverage rate: ${show(1 / mean)}\nmin: ${show(Math.min(...gaps))}s max: ${show(Math.max(...gaps))}s std dev: ${show(off)}s window: ${gaps.length}`,
      );
      gaps.length = 0;
    };
    p.defer(net.subscribe(name, null, heard, 'gz topic'));
    await p.wait(end);
    return 0;
  }
  p.line(HELP.topic);
  return 0;
}

// ---- gz service ----
async function service(p, a) {
  const o = options(
    p,
    a,
    { l: 'list', i: 'info', s: 'service', r: 'req', 1: 'reqtype', 2: 'reptype', 3: 'timeout' },
    ['list', 'info', 'oneway', 'verbose'],
  );
  if (!o) return 109;
  const net = transportOf(p);
  if (o.list) {
    await p.sleep(LOOKING);
    for (const n of [...net.services.keys()].sort()) p.line(n);
    return 0;
  }
  if (!o.service) {
    p.line(HELP.service);
    return 0;
  }
  const name = full(o.service);
  if (o.info) {
    await p.sleep(LOOKING);
    const s = net.services.get(name);
    p.line(
      s
        ? `Service providers [Address, Request Message Type, Response Message Type]:\n  ${s.address}, gz.msgs.${s.req}, gz.msgs.${s.rep}`
        : `No service providers on service [${name}]`,
    );
    return 0;
  }
  const wait = Number(o.timeout) || 5000;
  await p.sleep(200);
  const s = net.services.get(name);
  const type = o.reqtype ? typeOf(o.reqtype) : s?.req;
  let m = null;
  if (type)
    try {
      m = fromText(o.req || '', type);
    } catch (e) {
      if (!(e instanceof TextError)) throw e;
      p.err(`[libprotobuf ERROR google/protobuf/text_format.cc:337] ${e.message}\n`);
    }
  if (o.reqtype && !m) {
    p.line(`Unable to create request of type[${o.reqtype}] with data[${o.req || ''}].`);
    return 0;
  }
  if (!s || s.req !== type || (o.reptype && o.reptype !== `gz.msgs.${s.rep}`)) {
    await p.sleep(wait);
    p.line('Service call timed out');
    return 0;
  }
  const r = await p.wait(
    new Promise((resolve) =>
      s.run(m, (x) => {
        p.sys.sched.woke = true;
        resolve(x);
      }),
    ),
  );
  p.line(toText(r, s.rep));
  return 0;
}

// ---- gz model ----
const six = (x) => (Object.is(x, -0) ? 0 : x).toFixed(6);
const threes = (v, pad) => `${pad}[${v.map(six).join(' ')}]`;
async function model(p, a) {
  const o = options(
    p,
    a.flatMap((x, i) => (/^-[lj]$/.test(x) && (!a[i + 1] || a[i + 1].startsWith('-')) ? [x, ''] : [x])),
    { m: 'model', p: 'pose', l: 'link', j: 'joint', s: 'sensor' },
    ['list', 'pose'],
  );
  if (!o) return 109;
  const net = transportOf(p);
  const w = net.world;
  p.line();
  if (!w) {
    await p.sleep(5000);
    p.line(
      'Service call to [/gazebo/worlds] timed out\nCommand failed when trying to get the world name of the running simulation.',
    );
    return 0;
  }
  p.line(`Requesting state for world [${w.name}]...\n`);
  await p.sleep(200);
  if (o.list) {
    p.line('Available models:');
    for (const n of w.bodies.keys()) p.line(`    - ${n}`);
    return 0;
  }
  const b = w.bodies.get(o.model);
  if (!b) {
    p.line(o.model ? `No model named <${o.model}> was found` : HELP.model);
    return 0;
  }
  const pose = (t, q, pad) => {
    p.line(threes([t.x, t.y, t.z], pad));
    p.line(threes(quatRpy(q), pad));
  };
  const all = o.link === undefined && o.joint === undefined && !o.pose;
  if (all || o.pose) {
    p.line(`Model: [${b.id}]\n  - Name: ${b.name}\n  - Pose [ XYZ (m) ] [ RPY (rad) ]:`);
    pose(b.at, b.q, '    ');
  }
  const pad = all ? '  ' : '';
  const ids = new Map();
  let id = b.id + 1;
  for (const l of b.model.links) {
    ids.set(l.name, id);
    id += 1 + l.visuals.length + l.collisions.length;
  }
  for (const l of b.model.links) {
    if (!(all || o.link !== undefined) || (o.link && o.link !== l.name)) continue;
    const { at, I } = l.inertial;
    const row = (k) => threes(I.slice(3 * k, 3 * k + 3), `${pad}    `);
    p.line(
      `${pad}- Link [${ids.get(l.name)}]\n${pad}  - Name: ${l.name}\n${pad}  - Parent: ${b.name} [${b.id}]\n${pad}  - Mass (kg): ${six(l.mass)}\n${pad}  - Inertial Pose [ XYZ (m) ] [ RPY (rad) ]:`,
    );
    pose(at.t, at.q, `${pad}    `);
    p.line(
      `${pad}  - Inertial Matrix (kg.m^2):\n${[0, 1, 2].map(row).join('\n')}\n${pad}  - Pose [ XYZ (m) ] [ RPY (rad) ]:`,
    );
    pose(l.at.t, l.at.q, `${pad}    `);
  }
  b.model.joints.forEach((j, i) => {
    if (!(all || o.joint !== undefined) || (o.joint && o.joint !== j.name)) return;
    const who = (k) => `${k} [${ids.get(k) ?? 0}]`;
    p.line(
      `${pad}- Joint [${id + i}]\n${pad}  - Name: ${j.name}\n${pad}  - Parent: ${b.name} [${b.id}]\n${pad}  - Type: ${j.type}\n${pad}  - Parent Link: ${who(j.parent)}\n${pad}  - Child Link: ${who(j.child)}\n${pad}  - Pose [ XYZ (m) ] [ RPY (rad) ]:`,
    );
    pose({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, `${pad}    `);
    p.line(`${pad}  - Axis unit vector [ XYZ ]:\n${pad}    [${j.axis.join(' ')}]`);
  });
  return 0;
}

// ---- gz sdf and gz msg ----
const readFile = (p, f) => {
  const path = p.fs.abs(f, p.cwd);
  return p.fs.isFile(path) ? p.fs.read(path) : null;
};
async function sdf(p, a) {
  const o = options(p, a, { k: 'check', p: 'print' }, []);
  if (!o) return 109;
  const f = o.check ?? o.print ?? o._[0];
  const text = f && readFile(p, f);
  if (text === null || text === undefined) {
    p.err(`Error Code 1: Msg: Error finding file [${f ?? ''}].\n`);
    return 255;
  }
  try {
    const r = readSdf(text, p.fs.abs(f, p.cwd), finder(p));
    for (const n of framesNotes(r.model, f)) p.err(`${n}\n`);
  } catch (e) {
    if (!(e instanceof SdfError)) throw e;
    for (const x of e.list) p.err(`Error Code ${x.code}: Msg: ${x.text}\n`);
    return 255;
  }
  if (o.check !== undefined) p.line('Valid.');
  else p.out(text.endsWith('\n') ? text : `${text}\n`);
  return 0;
}
async function msg(p, a) {
  const o = options(p, a, { i: 'info', l: 'list' }, ['list']);
  if (!o) return 109;
  if (o.list) {
    for (const t of [...PROTO.keys()].filter((t) => !t.includes('.')).sort()) p.line(`gz.msgs.${t}`);
    return 0;
  }
  const t = typeOf(o.info);
  if (!t) {
    p.err(`Unable to get message info for type [${o.info}].\n`);
    return 255;
  }
  p.line(definition(t));
  return 0;
}

// ---- gz sim ----
/** Finds worlds and models: here, in GZ_SIM_RESOURCE_PATH, and among those that come with Gazebo. */
export function finder(p) {
  const dirs = () => (p.env.GZ_SIM_RESOURCE_PATH || '').split(':').filter(Boolean);
  return (uri) => {
    const model = /^model:\/\/([^/]+)(\/.*)?$/.exec(uri);
    const plain = uri.replace(/^file:\/\//, '');
    const tries = model
      ? dirs().map((d) => `${d}/${model[1]}${model[2] || '/model.sdf'}`)
      : [
          p.fs.abs(plain, p.cwd),
          `${p.fs.abs(plain, p.cwd)}/model.sdf`,
          ...dirs().map((d) => `${d}/${plain}`),
        ];
    const hit = tries.find((f) => p.fs.isFile(f));
    return hit ? p.fs.read(hit) : null;
  };
}
/** The real one prints these three lines for every Kit, and they worry everybody. They do no harm. */
function framesNotes(m, from) {
  if (!m?.notes) return [];
  const out = [...m.notes];
  for (const l of m.links)
    for (const s of l.sensors)
      if (s.el.children.some((c) => c.tag === 'gz_frame_id'))
        out.push(
          `\x1b[1;33mWarning [Utils.cc:132]\x1b[0m [/sdf/model[@name="${m.name}"]/link[@name="${l.name}"]/sensor[@name="${s.name}"]/gz_frame_id:${from}:L0]: XML Element[gz_frame_id], child of element[sensor], not defined in SDF. Copying[gz_frame_id] as children of [sensor].`,
        );
  return out;
}
const LEVEL = { 1: 'error', 2: 'warning', 3: 'info', 4: 'debug' };
const two = (n, w = 2) => String(n).padStart(w, '0');
function clockText(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
}

async function simulate(p, a) {
  const o = options(
    p,
    a.flatMap((x, i) => (/^(-v|--verbose)$/.test(x) ? (/^\d$/.test(a[i + 1] || '') ? [x] : [x, '3']) : [x])),
    {
      r: 'run',
      s: 'server',
      g: 'gui',
      v: 'verbose',
      1: 'iterations',
      2: 'force-version',
      3: 'render-engine',
      4: 'physics-engine',
      5: 'seed',
      6: 'gui-config',
      7: 'render-engine-server',
      8: 'render-engine-gui',
      9: 'initial-sim-time',
    },
    ['run', 'server', 'gui', 'headless-rendering', 'levels', 'record'],
  );
  if (!o) return 109;
  return runServer(p, {
    file: o._[0],
    running: !!o.run,
    gui: !o.server,
    level: o.verbose === undefined ? 1 : Number(o.verbose),
    steps: o.iterations ? Number(o.iterations) : 0,
  });
}

/** The program itself, for gz sim and for the node gzserver. */
export async function runServer(p, { file, text = null, running, gui, level, steps = 0, ready }) {
  const { sys } = p;
  const net = transportOf(p);
  const say = (lv, where, t) => {
    if (lv <= level) p.err(`(${clockText(sys.sched.wallMs)}) [${LEVEL[lv]}] [${where}] ${t}\n`);
  };
  let src = text;
  let path = '';
  if (src === null) {
    const name = file || 'empty.sdf';
    const dirs = [
      p.cwd,
      ...(p.env.GZ_SIM_RESOURCE_PATH || '').split(':').filter(Boolean),
      `${GZ_SHARE}/worlds`,
    ];
    path =
      name.startsWith('/') || name.startsWith('~')
        ? p.fs.abs(name, p.cwd)
        : dirs.map((d) => `${d}/${name}`).find((f) => p.fs.isFile(f));
    if (!path || !p.fs.isFile(path)) {
      p.err(`Unable to find or download file ${name}\n`);
      return 255;
    }
    src = p.fs.read(path);
  }
  say(3, 'gz.cc:407', `Gazebo Sim Server v${VERSIONS.sim}`);
  say(3, 'ServerPrivate.cc:697', `Loading SDF world ${path ? `file[${path}]` : 'string'}.`);
  let def;
  try {
    def = readSdf(src, path || 'data-string', finder(p));
    if (!def.world) {
      // A file with only a model in it gets an empty world around it, as in the real one.
      def = {
        world: { name: 'default', step: 0.001, speed: 1, plugins: [], lights: [], models: [def.model] },
      };
    }
  } catch (e) {
    if (!(e instanceof SdfError)) throw e;
    for (const x of e.list) say(1, 'Server.cc:86', `Error Code ${x.code}: Msg: ${x.text}`);
    return 255;
  }
  await p.sleep(500);
  if (net.world) {
    say(
      1,
      'SimulationRunner.cc:274',
      net.world.name === def.world.name
        ? 'Another world of the same name is running'
        : 'Another Gazebo is running on this computer. This page can show only one.',
    );
    return 255;
  }
  const w = new GzWorld(sys, net, def.world, { running, say });
  net.world = w;
  w.gui = gui;
  w.proc = p;
  sys.gz = w;
  const off = serveWorld(p, net, w, say, level);
  p.defer(() => {
    off.forEach((f) => f());
    w.stop();
    net.world = null;
    if (sys.gz === w) sys.gz = null;
    sys.emit('world');
  });
  sys.emit('world');
  if (gui) sys.emit('window', { kind: 'gazebo', world: w });
  ready?.(w);
  if (steps) {
    w.still = steps * def.world.step * 1000;
    w.running = false;
  }
  const ck = [
    net.advertise('/clock', 'Clock', 'server'),
    net.advertise(`/world/${w.name}/clock`, 'Clock', 'server'),
  ];
  const st = [
    net.advertise('/stats', 'WorldStatistics', 'server'),
    net.advertise(`/world/${w.name}/stats`, 'WorldStatistics', 'server'),
  ];
  const ps = [
    net.advertise(`/world/${w.name}/pose/info`, 'Pose_V', 'server'),
    net.advertise(`/world/${w.name}/dynamic_pose/info`, 'Pose_V', 'server'),
  ];
  off.push(...[...ck, ...st, ...ps].map((e) => () => e.stop()));
  let k = 0;
  p.every(20, () => {
    w.tick(20);
    const c = w.clock();
    for (const e of ck) if (e.heard()) e.publish(c);
    if (++k % 10 === 0) for (const e of st) if (e.heard()) e.publish(w.stats());
    if (k % 2 === 0) for (const e of ps) if (e.heard()) e.publish(w.poses());
    if (steps && w.paused) p.die(0);
  });
  try {
    await p.forever();
  } catch (e) {
    if (e instanceof Interrupt && steps) return 0;
    throw e;
  }
  return 0;
}

/** Everything a world offers as a service, and the commands that change it. They take effect in the next round. */
function serveWorld(p, net, w, say, level) {
  const { sys } = p;
  const W = `/world/${w.name}`;
  const off = [];
  const serve = (name, req, rep, run) =>
    off.push(
      net.serve(name, req, rep, (m, done) =>
        sys.sched.after(4, () => {
          if (p.alive) done(run(m));
        }),
      ),
    );
  const ok = (fn) => (m) => {
    sys.sched.after(2, () => p.alive && fn(m));
    return { data: true };
  };
  serve('/gazebo/worlds', 'Empty', 'StringMsg_V', () => ({ data: [w.name] }));
  for (const k of ['add', 'get', 'resolve'])
    serve(`/gazebo/resource_paths/${k}`, 'StringMsg_V', 'StringMsg_V', () => ({
      data: (p.env.GZ_SIM_RESOURCE_PATH || '').split(':').filter(Boolean),
    }));
  serve('/server_control', 'Empty', 'Boolean', () => ({ data: true }));
  serve(
    `${W}/control`,
    'WorldControl',
    'Boolean',
    ok((m) => control(w, m)),
  );
  const quiet = [
    'control/state',
    'declare_parameter',
    'entity/system/add',
    'generate_world_sdf',
    'get_parameter',
    'gui/info',
    'level/set_performer',
    'list_parameters',
    'playback/control',
    'set_parameter',
    'system/info',
  ];
  for (const k of quiet) serve(`${W}/${k}`, 'Empty', 'Empty', () => ({}));
  off.push(net.advertise('/gazebo/resource_paths', 'StringMsg_V', 'server').stop);
  if (w.has.has('SceneBroadcaster')) {
    serve(`${W}/scene/info`, 'Empty', 'Scene', () => ({
      name: w.name,
      model: [...w.bodies.values()].map((b) => ({ name: b.name, id: b.id, is_static: b.fixed })),
    }));
    for (const k of ['scene/graph', 'state', 'state_async']) serve(`${W}/${k}`, 'Empty', 'Empty', () => ({}));
    for (const [k, t] of [
      ['scene/info', 'Scene'],
      ['scene/deletion', 'UInt32_V'],
      ['state', 'SerializedStepMap'],
    ])
      off.push(net.advertise(`${W}/${k}`, t, 'server').stop);
  }
  if (w.has.has('UserCommands')) {
    const both = (name, req, fn) => {
      serve(`${W}/${name}`, req, 'Boolean', ok(fn));
      serve(`${W}/${name}/blocking`, req, 'Boolean', (m) => ({ data: fn(m) !== false }));
    };
    both('create', 'EntityFactory', (m) => create(p, w, m, say, level));
    both('remove', 'Entity', (m) => {
      const name = m.name || [...w.bodies.values()].find((b) => b.id === Number(m.id))?.name;
      if (w.remove(name)) return true;
      say(
        1,
        'UserCommands.cc:1133',
        `Entity named [${m.name || ''}] of type [${m.type || 0}] not found, so not removed.`,
      );
      return false;
    });
    both('set_pose', 'Pose', (m) => {
      const b = w.bodies.get(m.name) || [...w.bodies.values()].find((x) => x.id === Number(m.id));
      if (!b) {
        say(
          1,
          'UserCommands.cc:1332',
          `Unable to update the pose for entity id:[${m.id || 0}], name[${m.name || ''}]`,
        );
        return false;
      }
      const t = m.position || {};
      b.moveTo(
        t.x || 0,
        t.y || 0,
        t.z || 0,
        m.orientation ? quatRpy({ x: 0, y: 0, z: 0, w: 0, ...m.orientation })[2] : 0,
      );
      w.changed();
      return true;
    });
    for (const k of [
      'create_multiple',
      'disable_collision',
      'enable_collision',
      'light_config',
      'set_physics',
      'set_pose_vector',
      'set_spherical_coordinates',
      'visual_config',
      'wheel_slip',
    ])
      both(k, 'Empty', () => true);
    for (const [k, t] of [
      ['light_config', 'Light'],
      ['material_color', 'MaterialColor'],
    ])
      off.push(net.subscribe(`${W}/${k}`, t, () => {}, 'server'));
  }
  return off;
}
/** Pause, play, steps and reset. The buttons of the page use it, too. */
export function control(w, m) {
  if (m.reset?.all || m.reset?.model_only || m.reset?.time_only) {
    if (m.reset.time_only) {
      w.now = 0;
      w.real = 0;
    } else w.reset();
  }
  if (m.multi_step || m.step) {
    w.still = (Number(m.multi_step) || 1) * w.def.step * 1000;
    w.running = false;
  } else if (!m.reset || m.pause !== undefined) w.running = !m.pause;
  w.sys.emit('world');
}
/** Puts a model into the world. What goes wrong is said in the terminal of Gazebo, and only there. */
export function create(p, w, m, say, level = 1) {
  let text = m.sdf;
  let from = 'urdf-string';
  const bad = (code, t, where = 934) => say(1, `UserCommands.cc:${where}`, `Error Code ${code}: Msg: ${t}`);
  if (!text && m.sdf_filename) {
    text = finder(p)(m.sdf_filename);
    from = m.sdf_filename;
    if (text === null) {
      bad(1, `Error finding file [${m.sdf_filename}].`);
      bad(1, `Unable to read file: [${m.sdf_filename}]`);
      return false;
    }
  }
  let r;
  try {
    r = readSdf(text || '', from, finder(p));
    if (!r.model && r.world) r.model = r.world.models[0];
    if (!r.model) throw new SdfError([{ code: 14, text: 'There is no model in it.' }]);
  } catch (e) {
    if (!(e instanceof SdfError)) throw e;
    for (const x of e.list) bad(x.code, x.text);
    if (!m.sdf_filename) bad(30, `Unable to read SDF string: ${String(text).slice(0, 200)}`);
    return false;
  }
  if (level > 0) for (const n of framesNotes(r.model, `<${from}>`.replace('<<', '<'))) p.err(`${n}\n`);
  let name = m.name || r.model.name;
  if (w.bodies.has(name)) {
    if (!m.allow_renaming) {
      say(
        2,
        'UserCommands.cc:1004',
        `Entity named [${name}] already exists and [allow_renaming] is false. Entity not spawned.`,
      );
      return false;
    }
    name = w.free(name);
  }
  const t = m.pose?.position || {};
  const own = r.model.pose;
  const pose = m.pose
    ? {
        t: { x: t.x || 0, y: t.y || 0, z: t.z || 0 },
        q:
          m.pose.orientation?.w !== undefined
            ? { x: 0, y: 0, z: 0, ...m.pose.orientation }
            : rpyQuat(0, 0, 0),
      }
    : own;
  w.add(r.model, name, pose);
  return true;
}
