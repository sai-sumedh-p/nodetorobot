// More `ros2` verbs: bag, lifecycle, component, security and multicast.
import { Node, friendly, checkEnclave } from './machine.js';
import { ASK_OPT, commands, cliNode, dumpParams, findNode, netFor, slash } from './ros2cli.js';
import { hex, pyFloat } from './util.js';
import { cmp, toParam } from './graph.js';
import { parseYaml } from './yaml.js';
import { basename } from './vfs.js';

const two = (n) => String(n).padStart(2, '0');
const stampName = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}_${two(d.getMonth() + 1)}_${two(d.getDate())}-${two(d.getHours())}_${two(d.getMinutes())}_${two(d.getSeconds())}`;
};
const human = (ms) => {
  const d = new Date(ms);
  const secs = (ms / 1000).toFixed(9);
  return `${d.toLocaleString('en-US', { month: 'short' })} ${String(d.getDate()).padStart(2)} ${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${secs.split('.')[1]} (${secs})`;
};
const size = (b) =>
  b >= 1048576 ? `${(b / 1048576).toFixed(1)} MiB` : b >= 1024 ? `${(b / 1024).toFixed(1)} KiB` : `${b} B`;

// A bag on disk is a folder with metadata and one .mcap file. The messages
// themselves are kept in memory under the id written in that file.
export function saveBag(sys, fs, dir, bag) {
  const id = hex(12, sys.graph.rand);
  const start = bag.msgs[0]?.t ?? sys.sched.wallMs;
  const end = bag.msgs.at(-1)?.t ?? start;
  const file = `0_${basename(dir).replace(/_?\d{4}_\d\d_\d\d-\d\d_\d\d_\d\d$/, '') || 'rosbag2'}_${stampName(bag.at ?? start)}.mcap`;
  const full = {
    ...bag,
    start,
    end,
    file,
    bytes: bag.bytes ?? bag.msgs.reduce((a, m) => a + (m.size || 40) + 31, 1100),
  };
  sys.bags.set(id, full);
  fs.mkdir(dir, { parents: true, sys: true });
  fs.write(`${dir}/${file}`, `\x89MCAP0\r\n${id}\n`, { sys: true });
  const counts = new Map();
  for (const m of bag.msgs) counts.set(m.topic, (counts.get(m.topic) || 0) + 1);
  fs.write(
    `${dir}/metadata.yaml`,
    `rosbag2_bagfile_information:\n  version: 9\n  storage_identifier: mcap\n  duration:\n    nanoseconds: ${Math.round((end - start) * 1e6)}\n  starting_time:\n    nanoseconds_since_epoch: ${Math.round(start * 1e6)}\n  message_count: ${bag.msgs.length}\n  topics_with_message_count:\n${[...bag.topics].map(([n, t]) => `    - topic_metadata:\n        name: ${n}\n        type: ${t.type}\n        serialization_format: cdr\n      message_count: ${counts.get(n) || 0}\n`).join('')}  relative_file_paths:\n    - ${file}\n`,
    { sys: true },
  );
  return full;
}

const BAG_USAGE = {
  info: 'usage: ros2 bag info [-h] [-s {mcap,sqlite3}] [-t] [-v] [--sort {count,type,name}] bag_path',
  play: `usage: ros2 bag play [-h] [-i uri [storage_id ...]] [--read-ahead-queue-size READ_AHEAD_QUEUE_SIZE]
                     [-r RATE] [--topics topic [topic ...]] [--services service [service ...]]
                     [--actions action [action ...]] [-e REGEX] [-x EXCLUDE_REGEX]
                     [--exclude-topics topic [topic ...]] [--exclude-services service [service ...]]
                     [--exclude-actions action [action ...]]
                     [--qos-profile-overrides-path QOS_PROFILE_OVERRIDES_PATH] [-l]
                     [--remap REMAP [REMAP ...]] [--storage-config-file STORAGE_CONFIG_FILE] [--clock [Hz] |
                     --clock-topics CLOCK_TOPICS [CLOCK_TOPICS ...] | --clock-topics-all] [-d DELAY]
                     [--playback-duration PLAYBACK_DURATION] [--playback-until-sec PLAYBACK_UNTIL_SEC |
                     --playback-until-nsec PLAYBACK_UNTIL_NSEC] [--disable-keyboard-controls] [-p]
                     [--start-offset START_OFFSET] [--wait-for-all-acked TIMEOUT] [--disable-loan-message]
                     [--publish-service-requests] [--send-actions-as-client]
                     [--service-requests-source {service_introspection,client_introspection}]
                     [--message-order {received,sent}] [--log-level {debug,info,warn,error,fatal}]
                     [--progress-bar-update-rate Hz] [--progress-bar-separation-lines NUM_SEPARATION_LINES]
                     [bag_path]`,
};
/** All recordings on a disk, for Python: { folder: { file, bytes, topics: [name, type, count], rows: [topic, ns, message] } } */
export function bagsOf(fs, sys) {
  const out = {};
  for (const f of ['/home', '/tmp'].flatMap((d) => (fs.isDir(d) ? fs.files(d) : []))) {
    if (!f.endsWith('.mcap')) continue;
    const b = sys.bags.get(fs.read(f).split('\n')[1]?.trim());
    if (!b) continue;
    const count = new Map();
    for (const m of b.msgs) count.set(m.topic, (count.get(m.topic) || 0) + 1);
    out[f.slice(0, f.lastIndexOf('/'))] = {
      file: basename(f),
      bytes: b.bytes,
      topics: [...b.topics].map(([n, t]) => [n, t.type, count.get(n) || 0]),
      rows: b.msgs.map((m) => [m.topic, m.ns ?? `${Math.round(m.t * 1000)}000`, m.msg]),
    };
  }
  return out;
}
/** A recording that a Python program writes with rosbag2_py. */
export function bagFromPython(o, { p }) {
  const { sys, fs } = p;
  const made = (sys.pyBags ??= new Map());
  if (o.call === 'make') {
    made.set(o.uri, sys.sched.wallMs);
    fs.mkdir(o.uri, { parents: true });
    return;
  }
  const qos = { reliability: 'reliable', durability: 'volatile' };
  const bag = {
    at: made.get(o.uri),
    topics: new Map(o.topics.map(([n, type]) => [n, { type, qos }])),
    msgs: o.rows
      .map(([topic, ns, msg, bytes]) => ({ topic, ns, t: Number(ns) / 1e6, msg, size: bytes }))
      .sort((a, b) => a.t - b.t),
  };
  saveBag(sys, fs, o.uri, bag);
  sys.emit('bag', { dir: o.uri, bag });
}
export function openBag(p, arg, verb = 'info') {
  let path = p.fs.abs(arg, p.cwd);
  if (p.fs.isDir(path)) {
    const f = p.fs.ls(path).find((x) => x.endsWith('.mcap'));
    if (!f) throw friendly(`[ERROR] [ros2bag]: '${arg}' is not a bag: no metadata.yaml or .mcap file in it`);
    path += `/${f}`;
  }
  if (!p.fs.isFile(path))
    throw friendly(
      `${BAG_USAGE[verb]}\nros2 bag ${verb}: error: argument bag_path: Bag path '${arg}' does not exist!`,
      2,
    );
  const b = p.sys.bags.get(p.fs.read(path).split('\n')[1]?.trim());
  if (!b)
    throw friendly(`[ERROR] [rosbag2_storage]: Could not open '${arg}'. The file is not a readable bag.`);
  return b;
}

commands.bag = {
  about: 'Various rosbag related sub-commands',
  verbs: {
    record: {
      about: 'Record ROS data to a bag',
      spec: {
        opt: {
          '-a|--all': true,
          '--all-topics': true,
          '-o|--output': 'DIR',
          '--topics': '+',
          '-e|--regex': 'REGEX',
          '-x|--exclude-regex': 'REGEX',
          '-d|--max-bag-duration': 'S',
          '-b|--max-bag-size': 'BYTES',
          '-s|--storage': 'ID',
          '--use-sim-time': true,
          '--qos-profile-overrides-path': 'FILE',
        },
      },
      async run(p, o) {
        const { sys } = p;
        const all = o.a || o['all-topics'];
        o.topics ??= [];
        if (!all && !o.topics.length && !o.e) {
          p.err(
            '[ERROR] [ros2bag]: Need to specify at least one option out of --all, --all-topics, --all-services, --services, --topics, --topic-types,--static-topics-path or --regex\n',
          );
          return 1;
        }
        const dir = p.fs.abs(o.o || `rosbag2_${stampName(sys.sched.wallMs)}`, p.cwd);
        if (p.fs.exists(dir)) {
          p.err(`[ERROR] [ros2bag]: Output folder '${o.o}' already exists.\n`);
          return 1;
        }
        const n = new Node(sys, { name: 'rosbag2_recorder', proc: p, net: netFor(p) });
        p.nodes.add(n);
        n.log('info', 'Press SPACE for pausing/resuming');
        n.log('info', 'Event publisher thread: Started');
        n.log('info', `Starting recording to '${o.o || dir.split('/').pop()}'`);
        n.log(
          'warn',
          "No input serialization format specified, using default rmw serialization format: 'cdr'.",
        );
        n.log('info', 'Listening for topics...');
        n.log('info', 'Recording...');
        n.log('info', 'Topics discovery started.');
        const bag = { topics: new Map(), msgs: [], at: sys.sched.wallMs };
        let paused = false;
        const want = (t) =>
          (all || (o.e && new RegExp(o.e).test(t)) || o.topics.map(slash).includes(t)) &&
          !(o.x && new RegExp(o.x).test(t)) &&
          !t.startsWith('/events/');
        const look = () => {
          for (const t of sys.graph.visibleTopics(n.net)) {
            if (!want(t.name) || bag.topics.has(t.name)) continue;
            const { pubs } = sys.graph.endpoints(t.name, n.net);
            if (!pubs.length && all && t.name !== '/rosout' && t.name !== '/parameter_events') {
              if (!o.topics.length) continue;
            }
            const best = pubs.length && pubs.some((x) => x.qos.reliability === 'best_effort');
            const kept = pubs.length && pubs.every((x) => x.qos.durability === 'transient_local');
            bag.topics.set(t.name, {
              type: t.types[0],
              qos: {
                reliability: best ? 'best_effort' : 'reliable',
                durability: kept ? 'transient_local' : 'volatile',
              },
            });
            n.sub(
              t.name,
              t.types[0],
              (m) => {
                if (!paused)
                  bag.msgs.push({
                    topic: t.name,
                    t: sys.sched.wallMs,
                    msg: m,
                    size: sys.types.size(t.types[0], m),
                  });
              },
              {
                reliability: best ? 'best_effort' : 'reliable',
                durability: kept ? 'transient_local' : 'volatile',
                depth: 100,
              },
            );
            n.log('info', `Subscribed to topic '${t.name}'`);
          }
        };
        await p.sleep(100);
        look();
        if (!all && !o.e && o.topics.every((t) => bag.topics.has(slash(t)))) {
          n.log('info', 'All requested topics are subscribed. Stopping discovery...');
          n.log('info', 'Topics discovery stopped.');
        } else n.timer(100, look);
        if (p.tty)
          p.tty.onKey = (k) => {
            if (k === ' ') {
              paused = !paused;
              n.log('info', paused ? 'Pausing recording.' : 'Resuming recording.');
            }
          };
        p.defer(() => {
          if (p.tty) p.tty.onKey = null;
          saveBag(sys, p.fs, dir, bag);
          sys.emit('bag', { dir, bag });
        });
        p.onSignal = (s) => {
          if (s === 'SIGKILL') return false;
          p.line(
            `[INFO] [${sys.tstamp()}] [rosbag2_cpp]: Writing remaining messages from cache to the bag. It may take a while`,
          );
          n.log('info', 'Recording stopped');
          n.log('info', 'Event publisher thread: Exited');
          return false;
        };
        return p.forever();
      },
    },
    info: {
      about: 'Print information about a bag to the screen',
      spec: {
        pos: ['bag_path'],
        opt: { '-t|--topic-name': true, '-v|--verbose': true, '-s|--storage': 'ID', '--sort': 'ORDER' },
      },
      async run(p, o) {
        if (o.s !== undefined && o.s !== 'mcap')
          throw friendly('This simulator reads MCAP recordings. Use --storage mcap.', 2);
        if (o.sort !== undefined && !['count', 'type', 'name'].includes(o.sort))
          throw friendly('ros2 bag info: choose --sort name, count or type.', 2);
        const b = openBag(p, o.bag_path);
        await p.sleep(80);
        const c = new Map();
        for (const m of b.msgs) c.set(m.topic, (c.get(m.topic) || 0) + 1);
        const key = ([name, topic]) =>
          o.sort === 'count' ? c.get(name) || 0 : o.sort === 'type' ? topic.type : name;
        const topics = [...b.topics].sort((x, y) => cmp(key(x), key(y)) || cmp(x[0], y[0]));
        if (o.t) {
          topics.forEach(([name]) => p.line(name));
          return 0;
        }
        const rows = topics.map(
          ([n, t]) => `Topic: ${n} | Type: ${t.type} | Count: ${c.get(n) || 0} | Serialization Format: cdr`,
        );
        p.line(
          `\nFiles:             ${b.file}\nBag size:          ${size(b.bytes)}\nStorage id:        mcap\nROS Distro:        lyrical\nDuration:          ${((b.end - b.start) / 1000).toFixed(9)}s\nStart:             ${human(b.start)}\nEnd:               ${human(b.end)}\nMessages:          ${b.msgs.length}\nTopic information: ${rows.join('\n                   ')}\nServices:          0\nService information: \nActions:           0\nAction information: \n`,
        );
        return 0;
      },
    },
    play: {
      about: 'Play back ROS data from a bag',
      spec: {
        pos: ['bag_path'],
        opt: {
          '-r|--rate': 'RATE',
          '-l|--loop': true,
          '--topics': 'TOPICS',
          '--remap|-m': 'RULE',
          '--clock': 'HZ',
          '-d|--delay': 'S',
          '--start-offset': 'S',
          '-p|--start-paused': true,
          '--disable-keyboard-controls': true,
          '--exclude-topics': 'TOPICS',
        },
      },
      async run(p, o) {
        const { sys } = p;
        const b = openBag(p, o.bag_path, 'play');
        let rate = Number(o.r || 1);
        const n = new Node(sys, { name: 'rosbag2_player', proc: p, net: netFor(p) });
        p.nodes.add(n);
        const map = Object.fromEntries((o.remap ? [o.remap] : []).map((r) => r.split(':=').map(slash)));
        const pubs = new Map();
        for (const [name, t] of b.topics)
          if (!o.topics || o.topics.split(/[ ,]/).map(slash).includes(name))
            pubs.set(name, n.pub(map[name] || name, t.type, { ...t.qos, depth: 10 }));
        n.log('info', `Set rate to ${rate}`);
        n.log('info', 'Adding keyboard callbacks.');
        n.log('info', 'Press SPACE for Pause/Resume');
        n.log('info', 'Press CURSOR_RIGHT for Play Next Message');
        n.log('info', 'Press CURSOR_UP for Increase Rate 10%');
        n.log('info', 'Press CURSOR_DOWN for Decrease Rate 10%');
        p.line('Progress bar enabled at 3 Hz.');
        p.line('Progress bar [?]: [R]unning, [P]aused, [B]urst, [D]elayed, [S]topped');
        if (o['start-offset']) n.log('info', `Playback until timestamp: -1`);
        else n.log('info', 'Playback until timestamp: -1');
        let paused = !!o.p;
        const clock = o.clock ? n.pub('/clock', 'rosgraph_msgs/msg/Clock', 1) : null;
        let head = b.start;
        if (clock)
          n.timer(1000 / (Number(o.clock) || 40), () => clock.publish({ clock: sys.sched.stamp(head) }));
        if (p.tty)
          p.tty.onKey = (k) => {
            if (k === ' ') {
              paused = !paused;
              n.log('info', paused ? 'Pausing play.' : 'Resuming play.');
            }
            if (k === '\x1b[A') {
              rate *= 1.1;
              n.log('info', `Set rate to ${rate.toFixed(2)}`);
            }
            if (k === '\x1b[B') {
              rate *= 0.9;
              n.log('info', `Set rate to ${rate.toFixed(2)}`);
            }
          };
        p.defer(() => {
          if (p.tty) p.tty.onKey = null;
        });
        await p.sleep(100 + Number(o.d || 0) * 1000);
        do {
          let at = b.start + Number(o['start-offset'] || 0) * 1000;
          for (const m of b.msgs) {
            if (m.t < at) continue;
            while (paused) await p.sleep(50);
            const w = (m.t - at) / rate;
            if (w > 0.05) await p.sleep(w);
            at = m.t;
            head = m.t;
            pubs.get(m.topic)?.publish(m.msg);
          }
        } while (o.l);
        await p.sleep(50);
        return 0;
      },
    },
  },
};

const lcNodes = (p) => p.sys.graph.visibleNodes(netFor(p)).filter((n) => n.transition);
const lc = (p, name) => {
  const n = findNode(p, name);
  if (!n) throw friendly('Node not found');
  if (!n.transition) throw friendly(`Node not found`);
  return n;
};
const SID = { unconfigured: 1, inactive: 2, active: 3, finalized: 4 };
commands.lifecycle = {
  about: 'Various lifecycle related sub-commands',
  verbs: {
    nodes: {
      about: 'Output a list of nodes with lifecycle',
      spec: { opt: { '-a|--all': true, '-c|--count-nodes': true } },
      async run(p, o) {
        await p.sleep(60);
        const l = lcNodes(p);
        if (o.c) p.line(String(l.length));
        else l.forEach((n) => p.line(n.fq));
      },
    },
    get: {
      about: 'Get lifecycle state for one or more nodes',
      spec: { pos: ['node_name?'], opt: ASK_OPT },
      async run(p, o) {
        await p.sleep(80);
        if (o.node_name) {
          const n = lc(p, o.node_name);
          p.line(`${n.state} [${SID[n.state]}]`);
        } else lcNodes(p).forEach((n) => p.line(`${n.fq}: ${n.state} [${SID[n.state]}]`));
      },
    },
    set: {
      about: 'Trigger lifecycle state transition',
      spec: { pos: ['node_name', 'transition'], opt: ASK_OPT },
      async run(p, o) {
        await p.sleep(80);
        const n = lc(p, o.node_name);
        const av = n.available();
        if (!av.some((x) => x.name === o.transition || String(x.id) === o.transition)) {
          p.err(
            `Unknown transition requested, available ones are:\n${av.map((x) => `- ${x.name} [${x.id}]`).join('\n')}\n`,
          );
          return 1;
        }
        const name = av.find((x) => x.name === o.transition || String(x.id) === o.transition).name;
        const ok = await p.wait(
          new Promise((r) =>
            n.transition(name, (v) => {
              p.sys.sched.woke = true;
              r(v);
            }),
          ),
        );
        p.line(ok ? 'Transitioning successful' : 'Transitioning failed');
        return ok ? 0 : 1;
      },
    },
    list: {
      about: 'Output a list of available transitions',
      spec: { pos: ['node_name'], opt: { '-a|--all': true, ...ASK_OPT } },
      async run(p, o) {
        await p.sleep(80);
        lc(p, o.node_name)
          .available()
          .forEach((x) =>
            p.line(
              `- ${x.name} [${x.id}]\n\tStart: ${x.from}\n\tGoal: ${x.name === 'shutdown' ? 'shuttingdown' : { configure: 'configuring', activate: 'activating', deactivate: 'deactivating', cleanup: 'cleaningup' }[x.name]}`,
            ),
          );
      },
    },
  },
};

const containers = (p) => p.sys.graph.visibleNodes(netFor(p)).filter((n) => n.comps);
const loadInto = (n, o) =>
  n.loadComp({
    pkg: o.package_name,
    plugin: o.plugin_name,
    name: o.n,
    ns: o['node-namespace'],
    intra: /use_intra_process_comms:=true/i.test(o.e || ''),
    remaps: o.r ? [{ node: null, from: o.r.split(':=')[0], to: o.r.split(':=')[1] }] : [],
    params: o.p
      ? [
          {
            node: null,
            name: o.p.split(':=')[0],
            value: toParam(parseYaml(o.p.split(':=')[1], { typed: true })),
          },
        ]
      : [],
  });
const cont = (p, name) => {
  const n = containers(p).find((x) => x.fq === slash(name));
  if (!n) throw friendly(`Unable to find container node '${name}'`);
  return n;
};
commands.component = {
  about: 'Various component related sub-commands',
  verbs: {
    types: {
      about: 'Output a list of components registered in the ament index',
      spec: { pos: ['package_name?'] },
      async run(p, o) {
        for (const [n, k] of p.sys.pkgs) {
          const c = Object.keys(k.comps);
          if (!c.length || (o.package_name && o.package_name !== n)) continue;
          p.line(n);
          c.forEach((x) => p.line(`  ${x}`));
        }
      },
    },
    list: {
      about: 'Output a list of running containers and components',
      spec: { pos: ['container_node_name?'], opt: { '--containers-only': true, ...ASK_OPT } },
      async run(p, o) {
        await p.sleep(80);
        for (const n of containers(p)) {
          if (o.container_node_name && slash(o.container_node_name) !== n.fq) continue;
          p.line(n.fq);
          if (!o['containers-only']) for (const [i, c] of n.comps) p.line(`  ${i}  ${c.fq}`);
        }
      },
    },
    load: {
      about: 'Load a component into a container node',
      spec: {
        pos: ['container_node_name', 'package_name', 'plugin_name'],
        opt: {
          '-n|--node-name': 'NAME',
          '--node-namespace': 'NS',
          '-p|--parameter': 'NAME:=VALUE',
          '-r|--remap-rule': 'FROM:=TO',
          '-e|--extra-argument': 'NAME:=VALUE',
          '--log-level': 'LEVEL',
          '-q|--quiet': true,
          ...ASK_OPT,
        },
      },
      async run(p, o) {
        await p.sleep(120);
        const n = cont(p, o.container_node_name);
        const r = loadInto(n, o);
        if (r.error) {
          p.err(`Failed to load component: ${r.error}\n`);
          return 1;
        }
        p.line(
          o.q ? String(r.id) : `Loaded component ${r.id} into '${n.fq}' container node as '${r.node.fq}'`,
        );
        return 0;
      },
    },
    standalone: {
      about: 'Run a component into its own standalone container node',
      spec: {
        pos: ['package_name', 'plugin_name'],
        opt: {
          '-c|--container-node-name': 'NAME',
          '-n|--node-name': 'NAME',
          '--node-namespace': 'NS',
          '-p|--parameter': 'NAME:=VALUE',
          '-r|--remap-rule': 'FROM:=TO',
          '-e|--extra-argument': 'NAME:=VALUE',
          '--log-level': 'LEVEL',
        },
      },
      async run(p, o) {
        const name = o.c || `standalone_container_${p.pid.toString(16).padStart(12, '0')}`;
        const run = p.sys.pkgs.get('rclcpp_components').execs.component_container;
        p.argv = ['component_container', '--ros-args', '-r', `__node:=${name}`];
        const over = run(p);
        over.catch(() => {});
        await p.sleep(150);
        const n = containers(p).find((x) => x.name === name);
        const r = n ? loadInto(n, o) : { error: 'the container did not start' };
        if (r.error) {
          p.err(`Failed to load component: ${r.error}, interrupting container node\n`);
          return 1;
        }
        return over;
      },
    },
    unload: {
      about: 'Unload a component from a container node',
      spec: { pos: ['container_node_name', 'component_uid*'], opt: { '-q|--quiet': true, ...ASK_OPT } },
      async run(p, o) {
        await p.sleep(80);
        const n = cont(p, o.container_node_name);
        let code = 0;
        for (const i of o.component_uid) {
          const c = n.comps.get(Number(i));
          if (!c) {
            p.err(
              `Failed to unload component ${i} from '${n.fq}' container node\n    No node found with unique_id: ${i}\n`,
            );
            code = 1;
            continue;
          }
          c.destroy();
          n.comps.delete(Number(i));
          if (!o.q) p.line(`Unloaded component ${i} from '${n.fq}' container node`);
        }
        return code;
      },
    },
  },
};

const pem = (kind) =>
  `-----BEGIN ${kind}-----\nThis lab does not use real cryptography.\n-----END ${kind}-----\n`;
commands.security = {
  about: 'Various security related sub-commands',
  verbs: {
    create_keystore: {
      about: 'Create keystore',
      spec: { pos: ['ROOT'] },
      async run(p, o) {
        const r = p.fs.abs(o.ROOT, p.cwd);
        await p.sleep(500);
        p.line(`creating keystore: ${o.ROOT}`);
        for (const f of [
          'enclaves/governance.p7s',
          'enclaves/governance.xml',
          'private/ca.key.pem',
          'private/identity_ca.key.pem',
          'private/permissions_ca.key.pem',
          'public/ca.cert.pem',
          'public/identity_ca.cert.pem',
          'public/permissions_ca.cert.pem',
        ])
          p.fs.put(`${r}/${f}`, pem(f.includes('key') ? 'PRIVATE KEY' : 'CERTIFICATE'), { sys: false });
        return 0;
      },
    },
    create_enclave: {
      about: 'Create enclave',
      spec: { pos: ['ROOT', 'NAME'] },
      async run(p, o) {
        const r = p.fs.abs(o.ROOT, p.cwd);
        if (!p.fs.isDir(`${r}/enclaves`)) {
          p.err(`'${o.ROOT}' is not a valid keystore\n`);
          return 1;
        }
        if (!o.NAME.startsWith('/')) {
          p.err(`Invalid enclave name '${o.NAME}': must start with '/'\n`);
          return 1;
        }
        await p.sleep(400);
        p.line(`creating key for enclave: '${o.NAME}'`);
        for (const f of [
          'cert.pem',
          'governance.p7s',
          'identity_ca.cert.pem',
          'key.pem',
          'permissions.p7s',
          'permissions.xml',
          'permissions_ca.cert.pem',
        ])
          p.fs.put(`${r}/enclaves${o.NAME}/${f}`, pem(f === 'key.pem' ? 'PRIVATE KEY' : 'CERTIFICATE'), {
            sys: false,
          });
        return 0;
      },
    },
    list_enclaves: {
      about: 'List enclaves in keystore',
      spec: { pos: ['ROOT'] },
      async run(p, o) {
        const r = `${p.fs.abs(o.ROOT, p.cwd)}/enclaves`;
        if (!p.fs.isDir(r)) {
          p.err(`Unable to list enclaves: '${o.ROOT}' is not a valid keystore\n`);
          return 1;
        }
        p.fs
          .files(r)
          .filter((f) => f.endsWith('/key.pem'))
          .forEach((f) => p.line(f.slice(r.length, -8) || '/'));
        return 0;
      },
    },
    generate_policy: {
      about: 'Generate XML policy file from ROS graph data',
      spec: { pos: ['POLICY_FILE_PATH'] },
      async run(p, o) {
        await p.sleep(200);
        const ns = p.sys.graph.visibleNodes(netFor(p));
        p.fs.write(
          p.fs.abs(o.POLICY_FILE_PATH, p.cwd),
          `<?xml version="1.0" encoding="UTF-8"?>\n<policy version="0.2.0">\n  <enclaves>\n    <enclave path="/">\n      <profiles>\n${ns.map((n) => `        <profile ns="${n.ns}" node="${n.name}">\n${n.pubs.size ? `          <topics publish="ALLOW">\n${[...n.pubs].map((e) => `            <topic>${e.topic.slice(1)}</topic>`).join('\n')}\n          </topics>\n` : ''}${n.subs.size ? `          <topics subscribe="ALLOW">\n${[...n.subs].map((e) => `            <topic>${e.topic.slice(1)}</topic>`).join('\n')}\n          </topics>\n` : ''}        </profile>`).join('\n')}\n      </profiles>\n    </enclave>\n  </enclaves>\n</policy>\n`,
        );
        return 0;
      },
    },
  },
};

commands.multicast = {
  about: 'Various multicast related sub-commands',
  verbs: {
    receive: {
      about: 'Receive a single UDP multicast packet',
      spec: {},
      async run(p) {
        p.line('Waiting for UDP multicast datagram...');
        p.sys.mcast ??= new Set();
        await p.wait(
          new Promise((r) => {
            const e = { host: p.host, r };
            p.sys.mcast.add(e);
            p.defer(() => p.sys.mcast.delete(e));
          }),
        );
        p.line("Received from 192.168.1.42:43751: 'Hello World!'");
        return 0;
      },
    },
    send: {
      about: 'Send a single UDP multicast packet',
      spec: { opt: { '--ttl': 'N' } },
      async run(p) {
        p.line('Sending one UDP multicast datagram...');
        await p.sleep(50);
        for (const e of p.sys.mcast || [])
          if (p.sys.linked(p.host, e.host) && !p.sys.net.noMulticast) {
            p.sys.sched.woke = true;
            e.r();
          }
        return 0;
      },
    },
  },
};

// `ros2 doctor hello`: run it on two computers to see whether they hear each other.
commands.doctor.verbs = {
  hello: {
    about: 'Check network connectivity between multiple hosts',
    spec: {
      opt: {
        '-t|--topic': 'TOPIC',
        '-ep|--emit-period': 'N',
        '-pp|--print-period': 'N',
        '--ttl': 'N',
        '-1|--once': true,
      },
    },
    async run(p, o) {
      const topic = slash(o.t || '/canyouhearme');
      const n = cliNode(p);
      const got = {};
      const cast = {};
      let pubs = 0;
      let sent = 0;
      const me = p.host;
      const { sys } = p;
      sys.hello ??= new Set();
      const self = {
        host: me,
        hear: (h) => {
          if (!sys.net.noMulticast && sys.linked(h, me)) cast[h] = (cast[h] || 0) + 1;
        },
      };
      sys.hello.add(self);
      p.defer(() => sys.hello.delete(self));
      const pub = n.pub(topic, 'std_msgs/msg/String', 10);
      n.sub(
        topic,
        'std_msgs/msg/String',
        (m) => {
          const h = m.data.split(' ').at(-1);
          if (h !== me) got[h] = (got[h] || 0) + 1;
        },
        10,
      );
      const every = Number(o.pp || 1);
      const report = () => {
        const rows = (d) =>
          Object.entries(d)
            .map(([h, c]) => `    ${`${h}:`.padEnd(16)} ${c}`)
            .join('\n') || '    (nobody else)';
        p.line(
          `MULTIMACHINE COMMUNICATION SUMMARY\nTopic: ${topic}, Published Msg Count: ${pubs}\nSubscribed from Host: Msg Count within ${every} seconds\n${rows(got)}\nMulticast Group/Port: 225.0.0.1/49150, Sent Msg Count: ${sent}\nReceived from Host: Msg Count within ${every} seconds\n${rows(cast)}\n${'-'.repeat(60)}`,
        );
        for (const d of [got, cast]) for (const k of Object.keys(d)) delete d[k];
        pubs = 0;
        sent = 0;
      };
      let t = sys.sched.now;
      for (;;) {
        if (sys.sched.now - t >= every * 1000) {
          report();
          t = sys.sched.now;
        }
        pub.publish({ data: `hello, it's me ${me}` });
        pubs++;
        sent++;
        for (const e of sys.hello) if (e !== self && e.host !== me) e.hear(me);
        await p.sleep(Number(o.ep || 0.1) * 1000);
        if (o['1']) {
          report();
          return 0;
        }
      }
    },
  },
};

commands.wtf.verbs = commands.doctor.verbs;

export { checkEnclave, cliNode, dumpParams, pyFloat };
