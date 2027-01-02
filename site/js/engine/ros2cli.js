// The `ros2` command. Every answer is read from live engine state.
import { DISTRO, friendly, isCpp, Node, packageXml, paramsFromFile, PREFIX, signalLine } from './machine.js';
import { GOAL, qos, toParam, cmp, isHidden } from './graph.js';
import { YFloat, dumpYaml, parseYaml, plain } from './yaml.js';
import { isPrim } from './types.js';
import { nearest, pyFloat } from './util.js';
import { Interrupt } from './proc.js';
import { stampMs } from './sched.js';
import { createPackage } from './colcon.js';
import { launch } from './launch.js';
import { PyError, evaluate, pyMessage, truth } from './pyexpr.js';
import { encode } from './cdr.js';

const slash = (n) => (n.startsWith('/') ? n : `/${n}`);

// Since Lyrical, some commands let you choose when you leave out the name.
// The original starts the program fzf for that. This is a small one: type to
// search, arrow keys, Enter, and Esc to leave.
async function choose(p, items, prompt, what) {
  if (!items.length) throw friendly(`No ${what} available to select from.`);
  if (p.piped || !p.tty) {
    p.err('Error: Interactive selection requires a TTY terminal.\n');
    return null;
  }
  let q = '';
  let at = 0;
  let drawn = 0;
  let done;
  const end = new Promise((r) => {
    done = r;
  });
  const H = Math.max(4, Math.floor(p.tty.rows * 0.4));
  const fits = (s) => {
    let i = 0;
    const t = s.toLowerCase();
    for (const c of q.toLowerCase()) {
      i = t.indexOf(c, i) + 1;
      if (!i) return false;
    }
    return true;
  };
  const rank = (s) => {
    const i = s.toLowerCase().indexOf(q.toLowerCase());
    return i < 0 ? 1e6 + s.length : i * 100 + s.length;
  };
  const list = () => (q ? items.filter(fits).sort((a, b) => rank(a) - rank(b)) : items);
  const wipe = () => {
    if (drawn) p.tty.raw(`\x1b[${drawn}A\r\x1b[J`);
    drawn = 0;
  };
  const draw = () => {
    const l = list();
    at = Math.max(0, Math.min(at, l.length - 1));
    const from = Math.max(0, Math.min(at - H + 3, l.length - H + 2));
    const rows = l.slice(from, from + H - 2);
    wipe();
    const cut = (s) => s.slice(0, p.tty.cols - 4);
    p.tty.raw(
      `\x1b[1m${prompt}\x1b[0m ${q}\r\n  \x1b[90m${l.length}/${items.length}\x1b[0m\r\n${rows.map((r, i) => (from + i === at ? `\x1b[31m>\x1b[0m \x1b[1;7m${cut(r)}\x1b[0m\r\n` : `  ${cut(r)}\r\n`)).join('')}`,
    );
    drawn = rows.length + 2;
  };
  p.tty.onKey = (k) => {
    if (k === '\r') {
      done(list()[at] ?? null);
      p.sys.sched.woke = true;
      return;
    }
    if (k === '\x1b' || k === '\x03' || k === '\x07') {
      done(null);
      p.sys.sched.woke = true;
      return;
    }
    if (k === '\x1b[A' || k === '\x10' || k === '\x0b') at--;
    else if (k === '\x1b[B' || k === '\x0e' || k === '\n') at++;
    else if (k === '\x7f') {
      q = q.slice(0, -1);
      at = 0;
    } else if (k === '\x15') {
      q = '';
      at = 0;
    } else if (k >= ' ' && !k.startsWith('\x1b')) {
      q += k;
      at = 0;
    }
    draw();
  };
  p.defer(() => {
    p.tty.onKey = null;
  });
  draw();
  const got = await p.wait(end);
  p.tty.onKey = null;
  wipe();
  return got;
}
const typeWords = (t) =>
  t.length === 1
    ? t[0]
    : `[${[...t]
        .sort()
        .map((x) => `'${x}'`)
        .join(', ')}]`;

// ---- arguments ----
// spec.pos: names, with ? for optional and * for the rest. spec.opt: 'flag|alias': true | 'VALUE'
export function parseArgs(p, usage, spec, argv) {
  const opts = {};
  const pos = [];
  const map = {};
  const canon = {};
  for (const [k, v] of Object.entries(spec.opt || {})) {
    const names = k.split('|');
    for (const n of names) {
      map[n] = v;
      canon[n] = names[0].replace(/^-+/, '');
    }
  }
  const bad = (m) => friendly(`usage: ${usage}\n${usage.split(' [')[0].split(' <')[0]}: error: ${m}`, 2);
  // What nobody understands is reported by ros2 itself, not by the command.
  const extra = (x) =>
    usage.startsWith('ros2')
      ? friendly(
          `usage: ros2 [-h] [--use-python-default-buffering]\n            Call \`ros2 <command> -h\` for more detailed usage. ...\nros2: error: unrecognized arguments: ${x}`,
          2,
        )
      : bad(`unrecognized arguments: ${x}`);
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let val = null;
    if (a === '-h' || a === '--help') {
      help(p, usage, spec);
      throw new Interrupt(0);
    }
    if (a.startsWith('--') && a.includes('=')) {
      const j = a.indexOf('=');
      val = a.slice(j + 1);
      a = a.slice(0, j);
    }
    if (a in map) {
      if (map[a] === true) opts[canon[a]] = true;
      else if (map[a] === '+') {
        const l = val === null ? [] : [val];
        while (argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) l.push(argv[++i]);
        if (!l.length) throw bad(`argument ${a}: expected at least one argument`);
        opts[canon[a]] = [...(opts[canon[a]] || []), ...l];
      } else {
        if (val === null) val = argv[++i];
        if (val === undefined) throw bad(`argument ${a}: expected one argument`);
        opts[canon[a]] = val;
      }
    } else if (/^-[A-Za-z]./.test(a) && a.slice(0, 2) in map && map[a.slice(0, 2)] !== true)
      opts[canon[a.slice(0, 2)]] = a.slice(2);
    else if (a.startsWith('-') && a.length > 1 && !/^-\d/.test(a)) throw extra(a);
    else pos.push(a);
  }
  const names = spec.pos || [];
  const need = names.filter((n) => !/[?*]$/.test(n));
  if (pos.length < need.length)
    throw bad(`the following arguments are required: ${need.slice(pos.length).join(', ')}`);
  names.forEach((n, i) => {
    opts[n.replace(/[?*]$/, '')] = n.endsWith('*') ? pos.slice(i) : pos[i];
  });
  if (!names.at(-1)?.endsWith('*') && pos.length > names.length)
    throw extra(pos.slice(names.length).join(' '));
  return opts;
}

function help(p, usage, spec) {
  p.line(`usage: ${usage}\n`);
  if (spec.about) p.line(`${spec.about}\n`);
  if (spec.pos?.length) {
    p.line('positional arguments:');
    for (const n of spec.pos) p.line(`  ${n.replace(/[?*]$/, '')}`);
    p.line('');
  }
  p.line('options:\n  -h, --help            show this help message and exit');
  for (const [k, v] of Object.entries(spec.opt || {}))
    p.line(`  ${k.split('|').join(', ')}${v === true ? '' : ` ${v}`}`);
}

const cliNode = (p) => {
  const n = new Node(p.sys, {
    name: `_ros2cli_${p.pid}`,
    proc: p,
    net: p.sys.netOf(p),
    hidden: true,
    lang: 'py',
  });
  p.nodes.add(n);
  return n;
};
const net = (p) => p.sys.netOf(p);
const G = (p) => p.sys.graph;
const findNode = (p, name) =>
  G(p)
    .visibleNodes(net(p), { hidden: true })
    .find((n) => n.fq === slash(name));

function qosFrom(o, base) {
  const q = { ...base };
  if (o['qos-profile'] === 'sensor_data')
    Object.assign(q, { reliability: 'best_effort', depth: 5, durability: 'volatile' });
  if (o['qos-reliability']) q.reliability = o['qos-reliability'];
  if (o['qos-durability']) q.durability = o['qos-durability'];
  if (o['qos-history']) q.history = o['qos-history'];
  if (o['qos-depth']) q.depth = Number(o['qos-depth']);
  for (const [k, set] of [
    ['reliability', ['reliable', 'best_effort']],
    ['durability', ['transient_local', 'volatile']],
  ])
    if (q[k] === 'best_available' || q[k] === 'system_default' || q[k] === 'unknown') q[k] = base[k];
    else if (!set.includes(q[k]))
      throw friendly(
        `usage: ros2 topic echo \nros2 topic echo: error: argument --qos-${k}: invalid choice: '${q[k]}' (choose from system_default, ${set.join(', ')}, unknown, best_available)`,
        2,
      );
  return q;
}
const QOS_OPT = {
  '--qos-profile': 'PROFILE',
  '--qos-reliability': 'RELIABILITY',
  '--qos-durability': 'DURABILITY',
  '--qos-history': 'HISTORY',
  '--qos-depth': 'N',
  '--qos-liveliness': 'LIVELINESS',
  '--qos-liveliness-lease-duration-seconds': 'N',
};
// Options that many verbs share.
/** How ros2 param describe names the types. */
const TYPE_WORDS = {
  bool: 'boolean',
  bool_array: 'boolean array',
  integer_array: 'integer array',
  double_array: 'double array',
  string_array: 'string array',
};
const NODE_OPT = { '--spin-time': 'SPIN_TIME', '-s|--use-sim-time': true, '--no-daemon': true };
export const ASK_OPT = { ...NODE_OPT, '--include-hidden-nodes': true, '--timeout': 'N' };
const PARAM_OPT = { ...ASK_OPT, '--service-timeout': 'N' };
const TOPIC_OPT = { ...NODE_OPT, '--include-hidden-topics': true };
const hiddenName = (n) => n.split('/').some((x) => x.startsWith('_'));
// Runs --filter with the message as m, as Python would.
function filterOf(p, o, type) {
  const T = p.sys.types;
  if (!o.filter) return () => true;
  return (m) => {
    try {
      return truth(evaluate(o.filter, { m: pyMessage(T, type, m) }));
    } catch (e) {
      if (e instanceof PyError) throw friendly(`${e.type}: ${e.message}`);
      throw e;
    }
  };
}
// A table like the ones of `ros2 topic hz` and `bw` for several topics.
function table(head, rows) {
  const w = head.map((h, i) => Math.max(h.length, ...rows.map((r) => r[i].length)));
  const mid = (t, n) => {
    const k = n - t.length;
    const l = Math.floor(k / 2) + (k & n & 1);
    return ' '.repeat(l) + t + ' '.repeat(k - l);
  };
  return `${head.map((h, i) => mid(h, w[i])).join('   ')}\n${'='.repeat(w.reduce((a, b) => a + b, 0) + 3 * (head.length - 1))}\n${rows.map((r) => r.map((c, i) => c.padEnd(w[i])).join('   ')).join('\n')}\n`;
}
const nodesOf = (p) =>
  G(p)
    .visibleNodes(net(p))
    .map((n) => n.fq);
const topicsOf = (p) =>
  G(p)
    .visibleTopics(net(p))
    .map((x) => x.name)
    .sort();
const someTopics = (p, o) => {
  if (o.a && o.topic_name.length) throw friendly('Cannot specify both --all/-a and topic names');
  const l = o.a
    ? G(p)
        .visibleTopics(net(p))
        .map((x) => x.name)
    : o.topic_name.map(slash);
  if (!l.length) throw friendly('No topics available');
  return l;
};

const secs = (x) => (x === Infinity ? 'Infinite' : `${Math.round(x * 1e6)} nanoseconds`);
const qosText = (q) => `QoS profile:
  Reliability: ${q.reliability.toUpperCase()}
  History (Depth): ${q.history.toUpperCase()} (${q.depth})
  Durability: ${q.durability.toUpperCase()}
  Lifespan: ${secs(q.lifespan)}
  Deadline: ${secs(q.deadline)}
  Liveliness: ${q.liveliness.toUpperCase()}
  Liveliness lease duration: ${secs(q.lease)}
`;

// ---- commands: name -> { about, verbs: { verb: { about, usage, spec, run } } } ----
export const commands = {
  node: {
    about: 'Various node related sub-commands',
    verbs: {
      list: {
        about: 'Output a list of available nodes',
        spec: { opt: { '-a|--all': true, '-c|--count-nodes': true, ...NODE_OPT } },
        async run(p, o) {
          await p.sleep(60);
          const ns = G(p).visibleNodes(net(p), { hidden: o.a });
          const names = ns.map((n) => n.fq);
          if (o.c) {
            p.line(String(ns.length));
            return;
          }
          if (new Set(names).size < names.length)
            p.err(
              'WARNING: Be aware that there are nodes in the graph that share an exact name, which can have unintended side effects.\n',
            );
          names.forEach((n) => p.line(n));
        },
      },
      info: {
        about: 'Output information about a node',
        spec: { pos: ['node_name?'], opt: { ...NODE_OPT, '--include-hidden': true } },
        async run(p, o) {
          await p.sleep(60);
          o.node_name ??= await choose(p, nodesOf(p), 'Select node for info:', 'nodes');
          if (!o.node_name) return 0;
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err(`Unable to find node '${o.node_name}'\n`);
            return 1;
          }
          const same = G(p)
            .visibleNodes(net(p))
            .filter((x) => x.fq === n.fq);
          if (same.length > 1)
            p.err(
              `There are ${same.length} nodes in the graph with the exact name "${n.fq}". You are seeing information about only one of them.\n`,
            );
          p.line(n.fq);
          const sec = (t, set, key) => {
            p.line(`  ${t}:`);
            const shown = [...set].filter((e) => o['include-hidden'] || !isHidden(e[key]));
            [...new Set(shown.map((e) => `${e[key]}: ${e.type}`))]
              .sort(cmp)
              .forEach((l) => p.line(`    ${l}`));
          };
          sec('Subscribers', n.subs, 'topic');
          sec('Publishers', n.pubs, 'topic');
          sec('Service Servers', n.servers, 'name');
          sec('Service Clients', n.clients, 'name');
          p.line('');
          sec('Action Servers', n.actionServers, 'name');
          sec('Action Clients', n.actionClients, 'name');
        },
      },
    },
  },
  topic: {
    about: 'Various topic related sub-commands',
    verbs: {
      list: {
        about: 'Output a list of available topics',
        spec: {
          opt: { '-t|--show-types': true, '-c|--count-topics': true, '-v|--verbose': true, ...TOPIC_OPT },
        },
        async run(p, o) {
          await p.sleep(60);
          const ts = G(p).visibleTopics(net(p), { hidden: o['include-hidden-topics'] });
          if (o.c) {
            p.line(String(ts.length));
            return;
          }
          if (o.v) {
            for (const [h, k] of [
              ['Published topics:', 'pubs'],
              ['Subscribed topics:', 'subs'],
            ]) {
              p.line(`${h}`);
              for (const t of ts) {
                const own = k === 'pubs' && ['/parameter_events', '/rosout'].includes(t.name);
                const n = G(p).endpoints(t.name, net(p))[k].length + (own ? 1 : 0);
                if (n)
                  p.line(
                    ` * ${t.name} [${[...t.types].sort().join(', ')}] ${n} ${k === 'pubs' ? 'publisher' : 'subscriber'}${n > 1 ? 's' : ''}`,
                  );
              }
              p.line('');
            }
            return;
          }
          for (const t of ts) p.line(o.t ? `${t.name} [${[...t.types].sort().join(', ')}]` : t.name);
        },
      },
      type: {
        about: "Print a topic's type",
        spec: { pos: ['topic_name?'], opt: NODE_OPT },
        async run(p, o) {
          await p.sleep(40);
          o.topic_name ??= await choose(p, topicsOf(p), 'Select topic to get type:', 'topics');
          if (!o.topic_name) return 0;
          const t = G(p)
            .visibleTopics(net(p))
            .find((x) => x.name === slash(o.topic_name));
          if (!t) return 1;
          t.types.forEach((x) => p.line(x));
          return 0;
        },
      },
      find: {
        about: 'Output a list of available topics of a given type',
        spec: { pos: ['topic_type'], opt: { '-c|--count-topics': true, ...TOPIC_OPT } },
        async run(p, o) {
          await p.sleep(40);
          const ts = G(p)
            .visibleTopics(net(p))
            .filter((x) => x.types.includes(o.topic_type));
          if (o.c) p.line(String(ts.length));
          else ts.forEach((t) => p.line(t.name));
        },
      },
      info: {
        about: 'Print information about a topic',
        spec: { pos: ['topic_name?'], opt: { '-v|--verbose': true, ...NODE_OPT } },
        async run(p, o) {
          await p.sleep(60);
          o.topic_name ??= await choose(p, topicsOf(p), 'Select topic for info:', 'topics');
          if (!o.topic_name) return 0;
          const name = slash(o.topic_name);
          const t = G(p)
            .visibleTopics(net(p), { hidden: true })
            .find((x) => x.name === name);
          if (!t) {
            p.err(`Unknown topic '${o.topic_name}'\n`);
            return 1;
          }
          const { pubs, subs } = G(p).endpoints(name, net(p));
          p.line(`Type: ${typeWords(t.types)}`);
          const show = (list, kind) => {
            for (const e of list)
              p.line(
                `Node name: ${e.node.name}\nNode namespace: ${e.node.ns}\nTopic type: ${e.type}\nTopic type hash: ${p.sys.types.hash(e.type)}\nEndpoint type: ${kind}\nGID: ${e.gid}\n${qosText(e.qos)}`,
              );
          };
          if (o.v) p.line('');
          p.line(`Publisher count: ${pubs.length}`);
          if (o.v) {
            p.line('');
            show(pubs, 'PUBLISHER');
          }
          p.line(`Subscription count: ${subs.length}`);
          if (o.v) {
            p.line('');
            show(subs, 'SUBSCRIPTION');
          }
          return 0;
        },
      },
      echo: {
        about: 'Output messages from a topic',
        spec: {
          pos: ['topic_name?', 'message_type?'],
          opt: {
            ...QOS_OPT,
            '--once|-1': true,
            '--field': 'FIELD',
            '--no-arr': true,
            '--csv': true,
            '--flow-style': true,
            '--full-length|-f': true,
            '--no-lost-messages': true,
            '--truncate-length|-l': 'N',
            '--no-str': true,
            '--raw': true,
            '--filter': 'EXPR',
            '--timeout': 'N',
            '--include-message-info|-i': true,
            '--clear|-c': true,
            '-n|--node-name': 'NAME',
            ...TOPIC_OPT,
          },
        },
        async run(p, o) {
          o.topic_name ??= await choose(p, topicsOf(p), 'Select topic to echo:', 'topics');
          if (!o.topic_name) return 0;
          const name = slash(o.topic_name);
          await p.sleep(60);
          let type = o.message_type && p.sys.types.resolve(o.message_type);
          if (o.message_type && !type) {
            p.err(`The message type '${o.message_type}' is invalid\n`);
            return 1;
          }
          const t = G(p)
            .visibleTopics(net(p), { hidden: true })
            .find((x) => x.name === name);
          if (!type) {
            if (!t) {
              p.err(
                `WARNING: topic [${o.topic_name}] does not appear to be published yet\nCould not determine the type for the passed topic\n`,
              );
              return 1;
            }
            if (t.types.length > 1) {
              p.err(
                `Cannot echo topic '${o.topic_name}', as it contains more than one type: [${[...t.types].sort().join(', ')}]\n`,
              );
              return 1;
            }
            [type] = t.types;
          }
          const { pubs } = G(p).endpoints(name, net(p));
          const base = { ...qos('default') };
          // Like ros2cli, adapt to what the publishers offer.
          if (pubs.length) {
            const rel = pubs.filter((x) => x.qos.reliability === 'reliable').length;
            if (rel < pubs.length) {
              base.reliability = 'best_effort';
              if (rel)
                p.err(
                  'Some, but not all, publishers are offering QoSReliabilityPolicy.RELIABLE. Falling back to QoSReliabilityPolicy.BEST_EFFORT as it will connect to all publishers\n',
                );
            }
            if (pubs.every((x) => x.qos.durability === 'transient_local'))
              base.durability = 'transient_local';
          }
          if (o['qos-durability'] && !o['qos-reliability'] && !o['qos-profile'])
            base.reliability = 'best_effort';
          const T = p.sys.types;
          const cli = o.n ? new Node(p.sys, { name: o.n, proc: p, net: net(p), lang: 'py' }) : cliNode(p);
          p.nodes.add(cli);
          const pass = filterOf(p, o, type);
          let seq = 0;
          return p.wait(
            new Promise((resolve, reject) => {
              if (o.timeout)
                p.sys.sched.after(Number(o.timeout) * 1000, () => {
                  p.sys.sched.woke = true;
                  resolve(0);
                });
              cli.sub(
                name,
                type,
                (msg) => {
                  let text;
                  try {
                    if (!pass(msg)) return;
                  } catch (e) {
                    p.sys.sched.woke = true;
                    reject(e);
                    return;
                  }
                  seq++;
                  const st = p.sys.sched.wallMs * 1e6;
                  const info = o['include-message-info']
                    ? `source_timestamp: ${st.toFixed(0)}\nreceived_timestamp: ${(st + 180000).toFixed(0)}\npublication_sequence_number: ${seq}\nreception_sequence_number: null\n`
                    : '';
                  if (o.raw)
                    text = `b'${[...encode(T, type, msg)].map((b) => (b >= 32 && b < 127 && b !== 92 && b !== 39 ? String.fromCharCode(b) : `\\x${b.toString(16).padStart(2, '0')}`)).join('')}'\n`;
                  else if (o.field) {
                    let ty = type;
                    let v = msg;
                    let f = null;
                    for (const k of o.field.split('.')) {
                      const m = /^(\w+)(?:\[(\d+)\])?$/.exec(k);
                      const d = m && T.get(ty).fields.find((x) => x.name === m[1]);
                      if (!d) {
                        p.err(
                          `Invalid field '${o.field}': '${T.get(ty).name}' object has no attribute '${k}'\n`,
                        );
                        p.sys.sched.woke = true;
                        resolve(1);
                        return;
                      }
                      v = v[m[1]];
                      f = d;
                      if (m[2] !== undefined) {
                        v = v[Number(m[2])];
                        f = { ...d, arr: null };
                      }
                      ty = d.type;
                    }
                    text = f.arr
                      ? isPrim(f.type)
                        ? `[${v
                            .slice(0, 128)
                            .map((x) => T.prim(f.type, x))
                            .join(', ')}${v.length > 128 ? ', ...' : ''}]\n`
                        : v.map((x) => `- ${T.toYaml(f.type, x, { ind: 2 }).slice(2)}`).join('')
                      : isPrim(f.type)
                        ? `${typeof v === 'string' ? v : T.prim(f.type, v)}\n`
                        : T.toYaml(f.type, v);
                  } else if (o.csv) text = `${csv(T, type, msg).join(',')}\n`;
                  else
                    text =
                      info +
                      (T.toYaml(type, msg, {
                        noArr: o['no-arr'],
                        noStr: o['no-str'],
                        flow: o['flow-style'],
                        maxArr: o['full-length'] ? Infinity : Number(o['truncate-length'] || 128),
                      }) || '{}\n');
                  if (o.clear) p.out('\x1b[H\x1b[2J');
                  p.out(o.csv ? text : `${text}---\n`);
                  if (o.once) {
                    p.sys.sched.woke = true;
                    resolve(0);
                  }
                },
                qosFrom(o, base),
              );
            }),
          );
        },
      },
      pub: {
        about: 'Publish a message to a topic',
        spec: {
          pos: ['topic_name', 'message_type', 'values?'],
          opt: {
            ...QOS_OPT,
            '-r|--rate': 'N',
            '-p|--print': 'N',
            '-1|--once': true,
            '-t|--times': 'TIMES',
            '-w|--wait-matching-subscriptions': 'N',
            '--max-wait-time-secs': 'N',
            '--keep-alive': 'N',
            '-n|--node-name': 'NAME',
            '--use-sim-time|-s': true,
            '--stdin': true,
            '-f|--yaml-file': 'FILE',
          },
        },
        async run(p, o) {
          const T = p.sys.types;
          const { sched } = p.sys;
          const type = T.resolve(o.message_type);
          if (!type) {
            p.err('The passed message type is invalid\n');
            return 1;
          }
          const rate = Number(o.r ?? 1);
          if (!(rate > 0))
            throw friendly(
              `usage: ros2 topic pub [-h]\nros2 topic pub: error: argument -r/--rate: ${Number.isNaN(rate) ? 'Expects a floating point number' : 'Value must be positive'}`,
              2,
            );
          // --yaml-file holds one message after another, separated by ---.
          const file = o.f && p.fs.abs(o.f, p.cwd);
          if (file && !p.fs.isFile(file)) {
            p.err(`[Errno 2] No such file or directory: '${o.f}'\n`);
            return 1;
          }
          const texts = file
            ? p.fs
                .read(file)
                .split(/^---\s*$/m)
                .filter((x) => x.trim())
            : [o.stdin ? await p.stdinText() : (o.values ?? '{}')];
          const all = [];
          for (const x of texts) {
            let v;
            try {
              v = parseYaml(x, { typed: true });
            } catch (e) {
              p.err(`The passed value needs to be a dictionary in YAML format\n${e.message}\n`);
              return 1;
            }
            if (v === null || typeof v !== 'object' || Array.isArray(v)) {
              p.err('The passed value needs to be a dictionary in YAML format\n');
              return 1;
            }
            all.push(v);
          }
          let vals = all[0];
          const make = () => T.fill(type, vals, { now: () => sched.stamp() });
          await p.sleep(80);
          const node = o.n ? new Node(p.sys, { name: o.n, proc: p, net: net(p), lang: 'py' }) : cliNode(p);
          p.nodes.add(node);
          let pub;
          try {
            pub = node.pub(
              slash(o.topic_name),
              type,
              qosFrom(o, { reliability: 'reliable', durability: 'transient_local', depth: 1 }),
            );
          } catch (e) {
            p.err(`${e.message}\n`);
            return 1;
          }
          const times = o['1'] ? 1 : Number(o.t || 0);
          const need = Number(o.w ?? (times ? 1 : 0));
          if (!need && o['max-wait-time-secs']) {
            p.err(
              '--max-wait-time-secs option is only effective with --wait-matching-subscriptions, --once or --times\n',
            );
            return 1;
          }
          for (let i = 0; pub.matched.size < need; i++) {
            if (i % 10 === 0) p.line(`Waiting for at least ${need} matching subscription(s)...`);
            if (o['max-wait-time-secs'] && i / 10 >= Number(o['max-wait-time-secs'])) {
              p.err(
                `Timed out waiting for subscribers: Expected ${need} ${need === 1 ? 'subscriber' : 'subscribers'} but only got ${pub.matched.size} subscribers\n`,
              );
              return 1;
            }
            await p.sleep(100);
          }
          let first = true;
          const every = Number(o.p ?? 1);
          let n = 0;
          for (;;) {
            if (file) {
              if (n >= all.length) break;
              vals = all[n];
            }
            n++;
            let msg;
            try {
              msg = make();
            } catch (e) {
              p.err(`Failed to populate field: ${e.message}\n`);
              return 1;
            }
            if (first) p.line('publisher: beginning loop');
            first = false;
            if (every && n % every === 0) p.line(`publishing #${n}: ${T.repr(type, msg)}\n`);
            pub.publish(msg);
            if (times && n >= times) break;
            await p.sleep(1000 / rate);
          }
          await p.sleep(Number(o['keep-alive'] ?? 0.1) * 1000);
          return 0;
        },
      },
      hz: {
        about: 'Print the average receiving rate to screen',
        spec: {
          pos: ['topic_name*'],
          opt: {
            ...QOS_OPT,
            '-a|--all': true,
            '-w|--window': 'WINDOW',
            '--filter': 'EXPR',
            '--wall-time': true,
            '--acceptable-buffer-backends': 'BACKENDS',
            ...TOPIC_OPT,
          },
        },
        async run(p, o) {
          if (!o.topic_name.length && !o.a) {
            const x = await choose(p, topicsOf(p), 'Select topic for hz:', 'topics');
            if (!x) return 0;
            o.topic_name = [x];
          }
          const w = Number(o.w || 10000);
          const st = [];
          const node = cliNode(p);
          const names = someTopics(p, o);
          for (const name of names) {
            const type = await typeSoon(p, name);
            const e = { name, times: [], seen: 0, total: 0 };
            const pass = filterOf(p, o, type);
            st.push(e);
            node.sub(
              name,
              type,
              (m) => {
                if (!pass(m)) return;
                e.total++;
                e.times.push(p.sys.sched.now);
                if (e.times.length > w + 1) e.times.shift();
              },
              { reliability: 'best_effort' },
            );
            if (names.length > 1) p.line(`Subscribed to [${name}]`);
          }
          p.onSignal = (sig) => {
            if (sig === 'SIGTERM')
              p.err(
                'failed to initialize wait set: the given context is not valid, either rcl_init() was not called or rcl_shutdown() was called., at ./src/rcl/wait.c:110\n',
              );
            return false;
          };
          const stat = (e) => {
            if (e.times.length < 2 || e.total === e.seen) return null;
            e.seen = e.total;
            const d = e.times.slice(1).map((t, i) => (t - e.times[i]) / 1000);
            const mean = d.reduce((a, b) => a + b, 0) / d.length;
            const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length);
            return [
              (1 / mean).toFixed(3),
              Math.min(...d).toFixed(3),
              Math.max(...d).toFixed(3),
              sd.toFixed(5),
              String(d.length),
            ];
          };
          for (;;) {
            await p.sleep(1000);
            if (o.a) p.out('\x1b[H\x1b[2J');
            if (st.length === 1) {
              const r = stat(st[0]);
              if (r)
                p.line(
                  `average rate: ${r[0]}\n\tmin: ${r[1]}s max: ${r[2]}s std dev: ${r[3]}s window: ${r[4]}`,
                );
              continue;
            }
            const rows = st
              .map((e) => [e.name, stat(e)])
              .filter((x) => x[1])
              .map(([n, r]) => [n, ...r]);
            if (rows.length)
              p.line(table(['topic', 'rate', 'min_delta', 'max_delta', 'std_dev', 'window'], rows));
          }
        },
      },
      bw: {
        about: 'Display bandwidth used by topic',
        spec: {
          pos: ['topic_name*'],
          opt: { ...QOS_OPT, '-a|--all': true, '-w|--window': 'WINDOW', ...TOPIC_OPT },
        },
        async run(p, o) {
          if (!o.topic_name.length && !o.a) {
            const x = await choose(p, topicsOf(p), 'Select topic for bw:', 'topics');
            if (!x) return 0;
            o.topic_name = [x];
          }
          const node = cliNode(p);
          const st = [];
          const names = someTopics(p, o);
          const w = Number(o.w || 100);
          if (o.a) p.line(`Subscribing to all ${names.length} available topics...`);
          for (const name of names) {
            const type = await typeSoon(p, name);
            const e = { name, s: [], total: 0, seen: 0 };
            st.push(e);
            p.line(`Subscribed to [${name}]`);
            node.sub(
              name,
              type,
              (m) => {
                e.total++;
                e.s.push([p.sys.sched.now, p.sys.types.size(type, m)]);
                if (e.s.length > w) e.s.shift();
              },
              qosFrom(o, qos({ reliability: 'best_effort' })),
            );
          }
          const stat = (e) => {
            if (e.s.length < 2 || e.seen === e.total) return null;
            e.seen = e.total;
            const sum = e.s.reduce((a, b) => a + b[1], 0);
            const dt = (p.sys.sched.now - e.s[0][0]) / 1000;
            const z = e.s.map((x) => x[1]);
            const bps = sum / dt;
            const u = (b) =>
              bps < 1000
                ? `${b.toFixed(0)} B`
                : bps < 1e6
                  ? `${(b / 1e3).toFixed(2)} KB`
                  : `${(b / 1e6).toFixed(2)} MB`;
            return [
              `${u(bps)}/s`,
              String(e.s.length),
              u(sum / z.length),
              u(Math.min(...z)),
              u(Math.max(...z)),
            ];
          };
          for (;;) {
            await p.sleep(1000);
            if (o.a) p.out('\x1b[H\x1b[2J');
            if (st.length === 1) {
              const r = stat(st[0]);
              if (r)
                p.line(
                  `${r[0]} from ${r[1]} messages\n\tMessage size mean: ${r[2]} min: ${r[3]} max: ${r[4]}`,
                );
              continue;
            }
            const rows = st
              .map((e) => [e.name, stat(e)])
              .filter((x) => x[1])
              .map(([n, r]) => [n, ...r]);
            if (rows.length) p.line(table(['topic', 'bandwidth', 'window', 'mean', 'min', 'max'], rows));
          }
        },
      },
      delay: {
        about: 'Display delay of topic from timestamp in header',
        spec: { pos: ['topic_name'], opt: { ...QOS_OPT, '-w|--window': 'WINDOW', ...NODE_OPT } },
        async run(p, o) {
          const name = slash(o.topic_name);
          const type = await typeSoon(p, name);
          const d = [];
          if (p.sys.types.get(type).fields[0]?.type !== 'std_msgs/msg/Header') {
            p.err('msg does not have header\n');
            return 1;
          }
          cliNode(p).sub(
            name,
            type,
            (m) => {
              d.push((p.sys.sched.wallMs - stampMs(m.header.stamp)) / 1000);
              if (d.length > 100) d.shift();
            },
            { reliability: 'best_effort' },
          );
          for (;;) {
            await p.sleep(1000);
            if (!d.length) continue;
            const m = d.reduce((a, b) => a + b, 0) / d.length;
            p.line(
              `average delay: ${m.toFixed(3)}\n\tmin: ${Math.min(...d).toFixed(3)}s max: ${Math.max(...d).toFixed(3)}s std dev: ${Math.sqrt(d.reduce((a, b) => a + (b - m) ** 2, 0) / d.length).toFixed(5)}s window: ${d.length}`,
            );
          }
        },
      },
    },
  },
  service: {
    about: 'Various service related sub-commands',
    verbs: {
      list: {
        about: 'Output a list of available services',
        spec: {
          opt: {
            '-t|--show-types': true,
            '-c|--count-services': true,
            '--include-hidden-services': true,
            ...NODE_OPT,
          },
        },
        async run(p, o) {
          await p.sleep(60);
          const s = G(p).visibleServices(net(p));
          if (o.c) p.line(String(s.length));
          else s.forEach((x) => p.line(o.t ? `${x.name} [${x.type}]` : x.name));
        },
      },
      type: {
        about: "Output a service's type",
        spec: { pos: ['service_name'] },
        async run(p, o) {
          await p.sleep(40);
          const s = G(p)
            .visibleServices(net(p))
            .find((x) => x.name === slash(o.service_name));
          if (!s) return 1;
          p.line(s.type);
          return 0;
        },
      },
      find: {
        about: 'Output a list of available services of a given type',
        spec: {
          pos: ['service_type'],
          opt: { '-c|--count-services': true, '--include-hidden-services': true, ...NODE_OPT },
        },
        async run(p, o) {
          await p.sleep(40);
          const l = G(p)
            .visibleServices(net(p))
            .filter((x) => x.type === o.service_type);
          if (o.c) p.line(String(l.length));
          else l.forEach((x) => p.line(x.name));
        },
      },
      info: {
        about: 'Print information about a service',
        spec: { pos: ['service_name'], opt: { '-v|--verbose': true } },
        async run(p, o) {
          await p.sleep(60);
          const name = slash(o.service_name);
          const s = G(p)
            .visibleServices(net(p))
            .find((x) => x.name === name);
          const q = G(p).parties(G(p).services, name, net(p));
          if (!s && !q.clients.length) {
            p.err(`Unknown service '${o.service_name}'\n`);
            return 1;
          }
          p.line(
            `Type: ${s?.type || q.clients[0].type}\nClients count: ${q.clients.length}\nServices count: ${q.servers.length}`,
          );
          if (o.v)
            for (const e of [...q.clients, ...q.servers])
              p.line(
                `Node name: ${e.node.name}\nNode namespace: ${e.node.ns}\nService type: ${e.type}\nService type hash: ${p.sys.types.hash(e.type)}\nEndpoint type: ${e.kind.toUpperCase()}\nGID: ${e.gid}\n${qosText(qos(1000))}`,
              );
          return 0;
        },
      },
      call: {
        about: 'Call a service',
        spec: {
          pos: ['service_name', 'service_type', 'values?'],
          opt: { '-r|--rate': 'N', '--stdin': true, '--timeout': 'N', ...QOS_OPT },
        },
        async run(p, o) {
          const T = p.sys.types;
          const type = T.resolve(o.service_type, 'srv');
          if (!type) {
            p.err('The passed service type is invalid\n');
            return 1;
          }
          let vals;
          try {
            vals = parseYaml(o.stdin ? await p.stdinText() : (o.values ?? '{}'), { typed: true }) ?? {};
          } catch (e) {
            p.err(`The passed value needs to be a dictionary in YAML format\n${e.message}\n`);
            return 1;
          }
          let req;
          try {
            req = T.fill(`${type}_Request`, vals, { now: () => p.sys.sched.stamp() });
          } catch (e) {
            p.err(`Failed to populate field: ${e.message}\n`);
            return 1;
          }
          await p.sleep(80);
          const cli = cliNode(p).client(slash(o.service_name), type);
          // The command needs a moment to find the server, so it nearly always says this.
          p.line('waiting for service to become available...');
          for (let i = 0; !cli.ready(); i++) {
            if (o.timeout && i / 10 >= Number(o.timeout)) {
              p.err(
                `Failed to call service: ${slash(o.service_name)} was not available after ${o.timeout} seconds\n`,
              );
              return 1;
            }
            await p.sleep(100);
          }
          for (;;) {
            p.line(`requester: making request: ${T.repr(`${type}_Request`, req)}\n`);
            const res = await p.wait(cli.call(req));
            if (res?.__error) {
              p.err(`Exception while calling service of node '${cli.name}': ${res.__error}\n`);
              return 1;
            }
            p.line(`response:\n${T.repr(`${type}_Response`, T.conform(`${type}_Response`, res))}\n`);
            if (!o.r) return 0;
            await p.sleep(1000 / Number(o.r));
          }
        },
      },
      echo: {
        about: 'Echo a service',
        spec: {
          pos: ['service_name', 'service_type?'],
          opt: {
            ...QOS_OPT,
            '--csv': true,
            '--full-length|-f': true,
            '--truncate-length|-l': 'N',
            '--no-arr': true,
            '--no-str': true,
            '--flow-style': true,
          },
        },
        async run(p, o) {
          await p.sleep(60);
          const name = slash(o.service_name);
          const s = G(p)
            .visibleServices(net(p))
            .find((x) => x.name === name);
          if (!s) {
            p.err(
              `WARNING: service [${o.service_name}] does not appear to be available yet\nCould not determine the type for the passed service\n`,
            );
            return 1;
          }
          const show = (ev, req, res) => {
            const st = p.sys.sched.stamp();
            p.out(
              `info:\n  event_type: ${ev}\n  stamp:\n    sec: ${st.sec}\n    nanosec: ${st.nanosec}\nrequest: ${req ? `[${flow(p, `${s.type}_Request`, req)}]` : '[]'}\nresponse: ${res ? `[${flow(p, `${s.type}_Response`, res)}]` : '[]'}\n---\n`,
            );
          };
          p.defer(G(p).on('call', (e) => e.server.name === name && show('REQUEST_RECEIVED', e.req, null)));
          p.defer(G(p).on('reply', (e) => e.server.name === name && show('RESPONSE_SENT', null, e.res)));
          return p.forever();
        },
      },
    },
  },
  param: {
    about: 'Various param related sub-commands',
    verbs: {
      list: {
        about: 'Output a list of available parameters',
        spec: {
          pos: ['node_name?'],
          opt: {
            '--param-type': true,
            '--param-prefixes': 'PREFIX...',
            '--filter': 'REGEX',
            ...NODE_OPT,
            '--include-hidden-nodes': true,
            '--service-timeout': 'N',
          },
        },
        async run(p, o) {
          await p.sleep(80);
          let ns = G(p).visibleNodes(net(p));
          if (o.node_name) {
            ns = ns.filter((n) => n.fq === slash(o.node_name));
            if (!ns.length) {
              p.err('Node not found\n');
              return 1;
            }
          }
          let re = null;
          if (o.filter)
            try {
              re = new RegExp(`^(?:${o.filter})`);
            } catch {
              p.err(`Invalid regular expression: ${o.filter}\n`);
              return 1;
            }
          const pre = o['param-prefixes'];
          for (const n of ns) {
            const list = [...n.params]
              .filter(([k]) => (!re || re.test(k)) && (!pre || k.startsWith(pre)))
              .sort((a, b) => cmp(a[0], b[0]));
            if (!o.node_name) p.line(`${n.fq}:`);
            for (const [k, v] of list) p.line(`  ${k}${o['param-type'] ? ` (type: ${v.t})` : ''}`);
          }
          return 0;
        },
      },
      get: {
        about: 'Get parameter',
        spec: { pos: ['node_name?', 'parameter_name*'], opt: { '--hide-type': true, ...PARAM_OPT } },
        async run(p, o) {
          await p.sleep(60);
          if (!o.node_name) {
            o.node_name = await choose(p, nodesOf(p), 'Select node:', 'nodes');
            if (!o.node_name) {
              p.err('No node selected\n');
              return 1;
            }
            const x = await choose(
              p,
              [...(findNode(p, o.node_name)?.params.keys() || [])].sort(cmp),
              'Select parameter:',
              'parameters',
            );
            if (!x) return 0;
            o.parameter_name = [x];
          }
          if (!o.parameter_name.length) {
            for (const n of G(p).visibleNodes(net(p))) {
              const v = n.params.get(o.node_name);
              if (v) p.line(`${n.fq}:\n  ${paramText(v, o['hide-type'])}`);
            }
            return 0;
          }
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          for (const k of o.parameter_name) {
            const v = n.params.get(k);
            const many = o.parameter_name.length > 1;
            if (many) p.line(`${k}:`);
            p.line(
              `${many ? '  ' : ''}${v ? paramText(v, o['hide-type']) : n.loose ? 'Parameter not set.' : `Parameter(s) '${k}' not available on node`}`,
            );
          }
          return 0;
        },
      },
      set: {
        about: 'Set parameter',
        spec: { pos: ['node_name', 'args*'], opt: { '--atomic': true, ...PARAM_OPT } },
        async run(p, o) {
          await p.sleep(60);
          if (o.args.length < 2) {
            p.err(
              'usage: ros2 param set [-h] node_name [parameter_name value ...]\nros2 param set: error: the following arguments are required: parameter_name, value\n',
            );
            return 2;
          }
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          let code = 0;
          const read = (x) => {
            try {
              return toParam(parseYaml(x, { typed: true }));
            } catch {
              return { t: 'string', v: x };
            }
          };
          if (o.atomic) {
            // all or nothing: try each one, and put the old values back when one is refused
            const old = [];
            for (let i = 0; i + 1 < o.args.length; i += 2) {
              const k = o.args[i];
              const was = n.params.get(k);
              const keep = was && { t: was.t, v: was.v };
              const r = await p.wait(n.setParam(k, read(o.args[i + 1])));
              if (!r.ok) {
                for (const [a, b] of old) await p.wait(n.setParam(a, b));
                p.line(`Setting parameters failed${r.reason ? `: ${r.reason}` : ''}`);
                return 1;
              }
              if (keep) old.push([k, keep]);
            }
            p.line('Set parameters successful');
            return 0;
          }
          for (let i = 0; i + 1 < o.args.length; i += 2) {
            let v;
            try {
              v = toParam(parseYaml(o.args[i + 1], { typed: true }));
            } catch {
              v = { t: 'string', v: o.args[i + 1] };
            }
            const r = await p.wait(n.setParam(o.args[i], v));
            const pre = o.args.length > 2 ? `${o.args[i]}: ` : '';
            if (r.ok) p.line(`${pre}Set parameter successful${r.reason ? `: ${r.reason}` : ''}`);
            else {
              p.line(`${pre}Setting parameter failed${r.reason ? `: ${r.reason}` : ''}`);
              code = 1;
            }
          }
          return code;
        },
      },
      describe: {
        about: 'Show descriptive information about declared parameters',
        spec: { pos: ['node_name', 'parameter_names*'], opt: PARAM_OPT },
        async run(p, o) {
          await p.sleep(60);
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          for (const k of o.parameter_names) {
            const v = n.params.get(k);
            if (!v) {
              p.err(`Requested parameter not set: ${k}\n`);
              return 1;
            }
            const r = v.desc.int_range || v.desc.float_range;
            const f = v.t === 'double' ? pyFloat : String;
            p.line(
              `Parameter name: ${k}\n  Type: ${TYPE_WORDS[v.t] || v.t}${v.desc.description ? `\n  Description: ${v.desc.description}` : ''}\n  Constraints:${v.desc.read_only ? '\n    Read only: true' : ''}${r ? `\n    Min value: ${f(r[0])}\n    Max value: ${f(r[1])}${r[2] ? `\n    Step: ${f(r[2])}` : ''}` : ''}`,
            );
          }
          return 0;
        },
      },
      dump: {
        about: 'Show all of the parameters of a node in a YAML file format',
        spec: { pos: ['node_name'], opt: { '--output-dir': 'DIR', '--print': true, ...PARAM_OPT } },
        async run(p, o) {
          await p.sleep(80);
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          p.out(dumpParams(n));
          return 0;
        },
      },
      load: {
        about: 'Load parameter file for a node',
        spec: { pos: ['node_name', 'parameter_file'], opt: { '--no-use-wildcard': true, ...PARAM_OPT } },
        async run(p, o) {
          await p.sleep(60);
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          const path = p.fs.abs(o.parameter_file, p.cwd);
          if (!p.fs.isFile(path)) {
            p.err(`[Errno 2] No such file or directory: '${o.parameter_file}'\n`);
            return 1;
          }
          const list = paramsFromFile(p.fs.read(path), o.parameter_file).filter(
            (x) => x.node === n.fq || x.node === '/**',
          );
          if (!list.length) {
            p.err(
              `Param file does not contain parameters for ${n.fq}, only for nodes: ${[...new Set(paramsFromFile(p.fs.read(path)).map((x) => x.node))].join(', ')}\n`,
            );
            return 1;
          }
          let bad = 0;
          for (const x of list) {
            const r = await p.wait(n.setParam(x.name, x.value));
            p.line(
              r.ok ? `Set parameter ${x.name} successful` : `Set parameter ${x.name} failed: ${r.reason}`,
            );
            if (!r.ok) bad = 1;
          }
          return bad;
        },
      },
      delete: {
        about: 'Delete parameter',
        spec: { pos: ['node_name', 'parameter_name'], opt: PARAM_OPT },
        async run(p, o) {
          const n = findNode(p, o.node_name);
          if (!n) {
            p.err('Node not found\n');
            return 1;
          }
          const was = n.params.get(o.parameter_name);
          if (was && n.loose) {
            n.params.delete(o.parameter_name);
            p.line('Deleted parameter successfully');
            return 0;
          }
          p.line(
            `Deleting parameter failed: ${was ? (n.lang === 'cpp' ? 'cannot undeclare a statically typed parameter' : 'Static parameter cannot be undeclared') : 'parameter was not declared'}`,
          );
          return 1;
        },
      },
    },
  },
  action: {
    about: 'Various action related sub-commands',
    verbs: {
      list: {
        about: 'Output a list of action names',
        spec: { opt: { '-t|--show-types': true, '-c|--count-actions': true } },
        async run(p, o) {
          await p.sleep(60);
          const a = G(p).visibleActions(net(p));
          if (o.c) p.line(String(a.length));
          else a.forEach((x) => p.line(o.t ? `${x.name} [${x.type}]` : x.name));
        },
      },
      type: {
        about: "Print a action's type",
        spec: { pos: ['action_name'] },
        async run(p, o) {
          await p.sleep(40);
          const a = G(p)
            .visibleActions(net(p))
            .find((x) => x.name === slash(o.action_name));
          if (!a) return 1;
          p.line(a.type);
          return 0;
        },
      },
      find: {
        about: 'Find actions from type',
        spec: { pos: ['action_type'], opt: { '-c|--count-actions': true, ...NODE_OPT } },
        async run(p, o) {
          await p.sleep(60);
          const l = G(p)
            .visibleActions(net(p))
            .filter((x) => x.type === o.action_type);
          if (o.c) p.line(String(l.length));
          else l.forEach((x) => p.line(x.name));
        },
      },
      echo: {
        about: 'Echo a action',
        spec: {
          pos: ['action_name', 'action_type?'],
          opt: {
            '--interfaces|-i': 'interfaces_name_list',
            '--csv': true,
            '--full-length|-f': true,
            '--truncate-length|-l': 'N',
            '--no-arr': true,
            '--no-str': true,
            '--flow-style': true,
            ...QOS_OPT,
          },
        },
        async run(p, o) {
          await p.sleep(60);
          const name = slash(o.action_name);
          const a = G(p)
            .visibleActions(net(p))
            .find((x) => x.name === name);
          const KINDS = [
            'GOAL_SERVICE',
            'CANCEL_SERVICE',
            'RESULT_SERVICE',
            'FEEDBACK_TOPIC',
            'STATUS_TOPIC',
          ];
          const want = o.interfaces ? o.interfaces.split('|').map((x) => x.trim().toUpperCase()) : KINDS;
          const odd = want.find((x) => !KINDS.includes(x));
          if (odd !== undefined) {
            p.err(`"${odd}" is incorrect interface name.\n`);
            return 1;
          }
          if (!a) {
            p.err(`The action name '${o.action_name}' is invalid\n`);
            return 1;
          }
          const T = p.sys.types;
          const say = (kind, body) => {
            if (want.includes(kind)) p.out(`interface: ${kind}\n${body}---\n`);
          };
          const info = (ev) => {
            const st = p.sys.sched.stamp();
            return `info:\n  event_type: ${ev}\n  stamp:\n    sec: ${st.sec}\n    nanosec: ${st.nanosec}\n`;
          };
          p.defer(
            G(p).on('action', (e) => {
              if (e.server.name !== name) return;
              const uuid = `goal_id: ${e.id}\n`;
              const h = e.server.goals.get(e.id);
              const status = (n) =>
                say('STATUS_TOPIC', `status_list:\n- goal_info:\n    ${uuid}  status: ${n}\n`);
              if (e.phase === 'accepted' || e.phase === 'rejected') {
                say(
                  'GOAL_SERVICE',
                  `${info('REQUEST_RECEIVED')}request:\n- ${uuid}  goal:\n${T.toYaml(`${a.type}_Goal`, e.goal, { ind: 4 })}response: []\n`,
                );
                say(
                  'GOAL_SERVICE',
                  `${info('RESPONSE_SENT')}request: []\nresponse:\n- accepted: ${e.phase === 'accepted'}\n`,
                );
                if (e.phase === 'accepted') status(2);
              } else if (e.phase === 'feedback' && h)
                say(
                  'FEEDBACK_TOPIC',
                  `${uuid}feedback:\n${T.toYaml(`${a.type}_Feedback`, T.conform(`${a.type}_Feedback`, h.fb), { ind: 2 })}`,
                );
              else if (e.phase === 'result') {
                status(e.status);
                say(
                  'RESULT_SERVICE',
                  `${info('RESPONSE_SENT')}request: []\nresponse:\n- status: ${e.status}\n`,
                );
              }
            }),
          );
          return p.forever();
        },
      },
      info: {
        about: 'Print information about an action',
        spec: { pos: ['action_name'], opt: { '-t|--show-types': true, '-c|--count': true } },
        async run(p, o) {
          await p.sleep(60);
          const name = slash(o.action_name);
          const q = G(p).parties(G(p).actions, name, net(p));
          p.line(`Action: ${o.action_name}`);
          for (const [k, l] of [
            ['clients', q.clients],
            ['servers', q.servers],
          ]) {
            p.line(`Action ${k}: ${l.length}`);
            if (!o.c) l.forEach((e) => p.line(`    ${e.node.fq}${o.t ? ` [${e.type}]` : ''}`));
          }
        },
      },
      send_goal: {
        about: 'Send an action goal',
        spec: {
          pos: ['action_name', 'action_type', 'goal?'],
          opt: { '-f|--feedback': true, '-t|--timeout': 'N', '--stdin': true, ...NODE_OPT },
        },
        async run(p, o) {
          const T = p.sys.types;
          const type = T.resolve(o.action_type, 'action');
          if (!type) {
            p.err('The passed action type is invalid\n');
            return 1;
          }
          if (o.goal === undefined && !o.stdin) {
            p.err(
              'usage: ros2 action send_goal [-h] [--stdin] [-f] [-t N] action_name action_type goal\nros2 action send_goal: error: the following arguments are required: goal\n',
            );
            return 2;
          }
          let vals;
          try {
            vals = parseYaml(o.stdin ? await p.stdinText() : o.goal, { typed: true });
            if (!vals || typeof vals !== 'object') throw new Error();
          } catch {
            p.err('The passed action goal is not valid YAML\n');
            return 1;
          }
          let goal;
          try {
            goal = T.fill(`${type}_Goal`, vals, { now: () => p.sys.sched.stamp() });
          } catch (e) {
            p.err(`Failed to populate message fields: AttributeError("${e.message}")\n`);
            return 1;
          }
          await p.sleep(80);
          const ac = cliNode(p).actionClient(slash(o.action_name), type);
          p.line('Waiting for an action server to become available...');
          while (!ac.ready()) await p.sleep(100);
          // As in the original, only the first line is moved to the right.
          p.line(`Sending goal:\n     ${T.toYaml(`${type}_Goal`, goal)}`);
          return p.wait(
            new Promise((resolve) => {
              const end = (c) => {
                p.sys.sched.woke = true;
                resolve(c);
              };
              ac.sendCb(goal, {
                accepted(h) {
                  if (!h) {
                    p.line('Goal was rejected.');
                    end(1);
                    return;
                  }
                  p.line(`Goal accepted with ID: ${h.id}\n`);
                  p.onSignal = (s) => {
                    if (s !== 'SIGINT') return false;
                    p.line('\nCanceling goal...');
                    h.cancel((ok) => {
                      p.line(ok ? 'Goal canceled.' : 'Failed to cancel goal');
                      end(130);
                    });
                    return true;
                  };
                },
                feedback: (fb) =>
                  o.f &&
                  p.line(`Feedback:\n    ${T.toYaml(`${type}_Feedback`, T.conform(`${type}_Feedback`, fb))}`),
                result: (st, r) => {
                  p.line(
                    `Result:\n    ${T.toYaml(`${type}_Result`, T.conform(`${type}_Result`, r || {}))}\nGoal finished with status: ${GOAL[st]}`,
                  );
                  end(0);
                },
              });
            }),
          );
        },
      },
    },
  },
  interface: {
    about: 'Show information about ROS interfaces',
    verbs: {
      show: {
        about: 'Output the interface definition',
        spec: { pos: ['type?'], opt: { '--no-comments': true, '--all-comments': true } },
        async run(p, o) {
          const T = p.sys.types;
          o.type ??= await choose(
            p,
            ['msg', 'srv', 'action']
              .flatMap((k) => T.list(k))
              .filter((x) => visibleType(p, x))
              .sort(cmp),
            'Select interface to show:',
            'interfaces',
          );
          const id = o.type;
          if (!id) {
            p.err('No interface selected\n');
            return 1;
          }
          const full = id.split('/').length === 3 && T.has(id) ? id : null;
          if (!full) {
            const [pkg, ...rest] = id.split('/');
            const known = [...T.map.keys()].some((x) => x.startsWith(`${pkg}/`));
            p.err(
              rest.length !== 2
                ? `Invalid name '${id}'. Expected three parts separated by '/'\n`
                : known
                  ? `Interface '${rest.join('/')}' not found in package '${pkg}'\n`
                  : `Unknown package '${pkg}'\n`,
            );
            return 1;
          }
          if (!visibleType(p, full)) {
            p.err(`Unknown package '${full.split('/')[0]}'\n`);
            return 1;
          }
          p.out(T.show(full, { comments: !o['no-comments'] }));
          return 0;
        },
      },
      list: {
        about: 'List all interface types available',
        spec: { opt: { '-m|--only-msgs': true, '-s|--only-srvs': true, '-a|--only-actions': true } },
        async run(p, o) {
          const any = o.m || o.s || o.a;
          for (const [h, k, f] of [
            ['Messages:', 'msg', o.m],
            ['Services:', 'srv', o.s],
            ['Actions:', 'action', o.a],
          ])
            if (!any || f) {
              p.line(h);
              p.sys.types
                .list(k)
                .filter((x) => visibleType(p, x))
                .forEach((x) => p.line(`    ${x}`));
            }
        },
      },
      package: {
        about: 'Output a list of available interface types within one package',
        spec: {
          pos: ['package_name'],
          opt: { '-m|--only-msgs': true, '-s|--only-srvs': true, '-a|--only-actions': true },
        },
        async run(p, o) {
          const any = o.m || o.s || o.a;
          const l = ['msg', 'srv', 'action']
            .filter((k) => !any || o[k[0]])
            .flatMap((k) => p.sys.types.list(k))
            .filter((x) => x.startsWith(`${o.package_name}/`) && visibleType(p, x));
          if (!l.length) {
            p.err(`Unknown package '${o.package_name}'\n`);
            return 1;
          }
          l.sort(cmp).forEach((x) => p.line(x));
          return 0;
        },
      },
      packages: {
        about: 'Output a list of packages that provide interfaces',
        spec: { opt: { '-m|--only-msgs': true, '-s|--only-srvs': true, '-a|--only-actions': true } },
        async run(p, o) {
          const any = o.m || o.s || o.a;
          [
            ...new Set(
              ['msg', 'srv', 'action']
                .filter((k) => !any || o[k[0]])
                .flatMap((k) => p.sys.types.list(k))
                .filter((x) => visibleType(p, x))
                .map((x) => x.split('/')[0]),
            ),
          ]
            .sort(cmp)
            .forEach((x) => p.line(x));
        },
      },
      proto: {
        about: 'Output an interface prototype',
        spec: { pos: ['type'], opt: { '--no-quotes': true } },
        async run(p, o) {
          const T = p.sys.types;
          const d = T.has(o.type) ? T.get(o.type) : null;
          if (!d) {
            p.err(`Unknown interface '${o.type}'\n`);
            return 1;
          }
          const f = d.kind === 'msg' ? o.type : `${o.type}_${d.kind === 'srv' ? 'Request' : 'Goal'}`;
          const q = o['no-quotes'] ? '' : '"';
          p.line(`${q}${T.toYaml(f, T.create(f))}${q}`);
          return 0;
        },
      },
    },
  },
  pkg: {
    about: 'Various package related sub-commands',
    verbs: {
      create: {
        about: 'Create a new ROS 2 package',
        spec: {
          pos: ['package_name'],
          opt: {
            '--build-type': 'TYPE',
            '--dependencies': 'DEPS...',
            '--node-name': 'NAME',
            '--library-name': 'NAME',
            '--license': 'LICENSE',
            '--description': 'TEXT',
            '--maintainer-name': 'NAME',
            '--maintainer-email': 'EMAIL',
            '--destination-directory': 'DIR',
            '--package-format': 'N',
          },
        },
        raw: true,
        run: (p, argv) => createPackage(p, argv),
      },
      list: {
        about: 'Output a list of available packages',
        spec: {},
        async run(p) {
          p.sys.listPackages(p.env, p.fs).forEach((n) => p.line(n));
        },
      },
      executables: {
        about: 'Output a list of package specific executables',
        spec: { pos: ['package_name?'], opt: { '--full-path': true } },
        async run(p, o) {
          const names = o.package_name ? [o.package_name] : p.sys.listPackages(p.env, p.fs);
          for (const n of names) {
            const k = p.sys.findPackage(p.env, n, p.fs);
            if (!k) {
              p.err(`Package '${n}' not found\n`);
              return 1;
            }
            p.sys
              .executables(k, p.fs)
              .forEach((e) => p.line(o['full-path'] ? `${k.prefix}/lib/${n}/${e}` : `${n} ${e}`));
          }
          return 0;
        },
      },
      prefix: {
        about: 'Output the prefix path of a package',
        spec: { pos: ['package_name'], opt: { '--share': true } },
        async run(p, o) {
          const k = p.sys.findPackage(p.env, o.package_name, p.fs);
          if (!k) {
            p.err('Package not found\n');
            return 1;
          }
          p.line(o.share ? k.share : k.prefix);
          return 0;
        },
      },
      xml: {
        about: 'Output the XML of the package manifest or a specific tag',
        spec: { pos: ['package_name'], opt: { '-t|--tag': 'TAG' } },
        async run(p, o) {
          const k = p.sys.findPackage(p.env, o.package_name, p.fs);
          if (!k) {
            p.err('Package not found\n');
            return 1;
          }
          const x = k.native ? packageXml(k.native) : p.fs.read(`${k.share}/package.xml`);
          if (o.t) {
            const m = new RegExp(`<${o.t}[^>]*>([^<]*)<`).exec(x);
            p.line(m ? m[1] : `No tag '${o.t}' found in '${o.package_name}'`);
          } else p.out(x);
          return 0;
        },
      },
    },
  },
  run: {
    about: 'Run a package specific executable',
    usage: 'ros2 run [-h] [--prefix PREFIX] package_name executable_name ...',
    async run(p, argv) {
      const a = [...argv];
      if (a[0] === '--prefix') a.splice(0, 2);
      if (a[0] === '-h' || a[0] === '--help') {
        p.line('usage: ros2 run [-h] [--prefix PREFIX] [package_name] [executable_name] ...');
        return 0;
      }
      if (!a.length) {
        const x = await choose(
          p,
          [...p.sys.listPackages(p.env, p.fs)].sort(cmp),
          'Select package:',
          'packages',
        );
        if (!x) {
          p.err('No package selected\n');
          return 1;
        }
        a.push(x);
      }
      const k = p.sys.findPackage(p.env, a[0], p.fs);
      if (!k) {
        p.err(`Package '${a[0]}' not found\n`);
        return 1;
      }
      if (a.length < 2) {
        const l = p.sys.executables(k, p.fs);
        if (!l.length) {
          p.err(`No executables found in package '${a[0]}'\n`);
          return 1;
        }
        const x = await choose(p, [...l].sort(cmp), 'Select executable:', 'executables');
        if (!x) {
          p.err('No executable selected\n');
          return 1;
        }
        a.push(x);
      }
      const [pkg, exe, ...rest] = a;
      const prog = p.sys.executable(k, exe, p.fs);
      if (!prog) {
        p.err('No executable found\n');
        return 1;
      }
      p.argv = [exe, ...rest];
      p.pkg = pkg;
      p.exe = exe;
      await p.sleep(120);
      p.onSignal = (sig) => {
        if (sig === 'SIGINT' && !p.fromLaunch) stopLines(p);
        return false;
      };
      const code = await prog(p);
      if (code && (code < 128 || code === 255)) p.err(`[ros2run]: Process exited with failure ${code}\n`);
      return code;
    },
  },
  launch: {
    about: 'Run a launch file',
    usage: 'ros2 launch [-h] [-p] [-s] package_name [launch_file_name] [launch_arguments ...]',
    async run(p, argv) {
      if (argv.some((x) => !x.startsWith('-') && !x.includes(':='))) return launch(p, argv);
      const { HELP } = await import('./helptexts.js');
      p.err(
        `${HELP.launch.split('\n\n')[0]}\nros2 launch: error: the following arguments are required: package_name\n`,
      );
      return 2;
    },
  },
  daemon: {
    about: 'Various daemon related sub-commands',
    verbs: {
      status: {
        about: 'Output the status of the daemon',
        spec: {},
        async run(p) {
          p.line(p.sys.daemonOff ? 'The daemon is not running' : 'The daemon is running');
        },
      },
      stop: {
        about: 'Stop the daemon if it is running',
        spec: {},
        async run(p) {
          await p.sleep(200);
          p.line(p.sys.daemonOff ? 'The daemon is not running' : 'The daemon has been stopped');
          p.sys.daemonOff = true;
        },
      },
      start: {
        about: "Start the daemon if it isn't running",
        spec: {},
        async run(p) {
          await p.sleep(300);
          p.line(p.sys.daemonOff ? 'The daemon has been started' : 'The daemon is already running');
          p.sys.daemonOff = false;
        },
      },
    },
  },
  doctor: {
    about: 'Check ROS setup and other potential issues',
    usage: 'ros2 doctor [-h] [--report | --report-failed] [--include-warnings]',
    async run(p, argv) {
      await p.sleep(400);
      const g = G(p);
      const n = net(p);
      const ts = g.visibleTopics(n).filter((t) => !['/parameter_events', '/rosout'].includes(t.name));
      if (argv.includes('--report') || argv.includes('-r')) {
        const sec = (h, rows) =>
          p.line(`\n   ${h}\n${rows.map(([k, v]) => `${k.padEnd(24)}: ${v}`).join('\n')}`);
        sec('NETWORK CONFIGURATION', [
          ['inet', '192.168.1.10'],
          ['device', 'wlan0'],
          ['flags', '4163<RUNNING,BROADCAST,UP,MULTICAST>'],
          ['mtu', '1500'],
        ]);
        sec('PLATFORM INFORMATION', [
          ['system', 'Linux'],
          ['platform info', 'Linux-7.0.0-15-generic-x86_64-with-glibc2.43'],
          ['processor', 'x86_64'],
        ]);
        sec('RMW MIDDLEWARE', [['middleware name', p.env.RMW_IMPLEMENTATION || 'rmw_fastrtps_cpp']]);
        sec('ROS 2 INFORMATION', [
          ['distribution name', DISTRO],
          ['distribution type', 'ros2'],
          ['distribution status', 'active'],
          ['release platforms', "{'ubuntu': ['resolute']}"],
        ]);
        sec('ROS ENVIRONMENT', [
          [
            'ROS environment variables',
            Object.entries(p.env)
              .filter(([k]) => k.startsWith('ROS_'))
              .map(([k, v]) => `${k}=${v}`)
              .join(', '),
          ],
        ]);
        for (const t of ts) {
          const e = g.endpoints(t.name, n);
          sec('TOPIC LIST', [
            ['topic', t.name],
            ['publisher count', e.pubs.length],
            ['subscriber count', e.subs.length],
          ]);
        }
        for (const t of ts) {
          const e = g.endpoints(t.name, n);
          for (const a of e.pubs)
            for (const b of e.subs)
              if (!a.matched.has(b))
                sec('QOS COMPATIBILITY LIST', [
                  ['topic', t.name],
                  ['publisher node', a.node.name],
                  ['subscriber node', b.node.name],
                  ['compatibility status', 'ERROR: Best effort publisher and reliable subscription;'],
                ]);
        }
        return 0;
      }
      let warned = false;
      for (const t of ts) {
        const e = g.endpoints(t.name, n);
        if (e.pubs.length && !e.subs.length) {
          warned = true;
          p.err(
            `${PREFIX}/lib/python3.14/site-packages/ros2doctor/api/topic.py: 42: UserWarning: Publisher without subscriber detected on ${t.name}.\n`,
          );
        }
        if (!e.pubs.length && e.subs.length) {
          warned = true;
          p.err(
            `${PREFIX}/lib/python3.14/site-packages/ros2doctor/api/topic.py: 45: UserWarning: Subscriber without publisher detected on ${t.name}.\n`,
          );
        }
        for (const a of e.pubs)
          for (const b of e.subs)
            if (a.type === b.type && !a.matched.has(b)) {
              warned = true;
              p.err(
                `${PREFIX}/lib/python3.14/site-packages/ros2doctor/api/qos_compatibility.py: 57: UserWarning: ERROR: Reliability or durability mismatch on ${t.name} between publisher ${a.node.fq} and subscription ${b.node.fq}\n`,
              );
            }
      }
      p.line(
        warned && argv.includes('--include-warnings')
          ? '\n1/6 check(s) failed\n\nFailed modules: middleware'
          : '\nAll 6 checks passed',
      );
      return 0;
    },
  },
};
commands.wtf = { ...commands.doctor, about: 'Use `wtf` as alias to `doctor`' };

// Interfaces built in a workspace are only visible after sourcing it.
export function visibleType(p, full) {
  return p.sys.types.builtin.has(full) || !!p.sys.findPackage(p.env, full.split('/')[0], p.fs);
}

async function typeSoon(p, name) {
  await p.sleep(60);
  for (let i = 0; ; i++) {
    const t = G(p)
      .visibleTopics(net(p), { hidden: true })
      .find((x) => x.name === name);
    if (t) return t.types[0];
    if (i === 0) p.err(`WARNING: topic [${name}] does not appear to be published yet\n`);
    await p.sleep(200);
  }
}

const csv = (T, type, m) =>
  T.get(type).fields.flatMap((f) =>
    f.arr
      ? isPrim(f.type)
        ? m[f.name].map((x) => T.prim(f.type, x))
        : m[f.name].flatMap((x) => csv(T, f.type, x))
      : isPrim(f.type)
        ? [T.prim(f.type, m[f.name])]
        : csv(T, f.type, m[f.name]),
  );
const flow = (p, type, m) => {
  const T = p.sys.types;
  const c = T.conform(type, m);
  return `{${T.get(type)
    .fields.map(
      (f) =>
        `${f.name}: ${f.arr ? JSON.stringify(c[f.name]) : isPrim(f.type) ? T.prim(f.type, c[f.name]) : flow(p, f.type, c[f.name])}`,
    )
    .join(', ')}}`;
};

function paramText(v, bare) {
  const s = (t, x) =>
    t.startsWith('double')
      ? pyFloat(x)
      : t.startsWith('bool')
        ? x
          ? 'True'
          : 'False'
        : t === 'string_array'
          ? `'${x}'`
          : String(x);
  const val = v.t.endsWith('_array') ? `[${v.v.map((x) => s(v.t, x)).join(', ')}]` : s(v.t, v.v);
  if (bare) return val;
  return `${{ bool: 'Boolean value is:', integer: 'Integer value is:', double: 'Double value is:', string: 'String value is:', integer_array: 'Integer values are:', double_array: 'Double values are:', string_array: 'String values are:', bool_array: 'Boolean values are:' }[v.t] || 'Parameter not set.'} ${val}`;
}

export function dumpParams(n) {
  const tree = {};
  for (const [k, v] of [...n.params].sort((a, b) => cmp(a[0], b[0]))) {
    let t = tree;
    const parts = k.split('.');
    parts.slice(0, -1).forEach((x) => {
      t = t[x] ??= {};
    });
    t[parts.at(-1)] =
      v.t === 'double' ? new YFloat(v.v) : v.t === 'double_array' ? v.v.map((x) => new YFloat(x)) : v.v;
  }
  return dumpYaml({ [n.fq]: { ros__parameters: tree } });
}

/** Groups of commands with a switch of their own. */
const HIDDEN = { topic: '--include-hidden-topics', service: '--include-hidden-services' };
/** The first lines of the help, wrapped as Python does it when the terminal is narrow. */
function groupUsage(name, cols = 80) {
  const start = `usage: ros2 ${name}`;
  const options = ['[-h]', HIDDEN[name] && `[${HIDDEN[name]}]`].filter(Boolean).join(' ');
  const rest = `Call \`ros2 ${name} <command> -h\` for more detailed usage. ...`;
  const line = `${start} ${options} ${rest}`;
  return line.length <= Math.max(60, cols - 2) || !HIDDEN[name]
    ? line
    : `${start} ${options}\n${' '.repeat(start.length + 1)}${rest}`;
}

function stopLines(p) {
  const cpp = isCpp(p) && [...p.nodes].some((n) => n.logLevel <= 20);
  p.err(`${cpp ? signalLine(p) : ''}[ros2run]: Received signal:  Interrupt\n${cpp ? signalLine(p) : ''}`);
}

// ---- entry point ----
export async function ros2(p) {
  const [name, ...rest] = p.argv.slice(1);
  const asks = (x) => x === '-h' || x === '--help';
  // The original texts have 130 kB, so they are only fetched when somebody asks.
  const original = async (key) => (await import('./helptexts.js')).HELP[key];
  if (!name || asks(name)) {
    const text = await original('');
    // ros2_control brings a group of its own.
    p.line(text.replace(/^( {2}daemon )/m, '  control    Various control related sub-commands\n$1'));
    return 0;
  }
  if (name === 'extensions' || name === 'extension_points') {
    p.line(await original(`!${name}`));
    return 0;
  }
  if (rest.length <= 2 && asks(rest.at(-1))) {
    const text = await original([name, ...rest.slice(0, -1)].join(' '));
    if (text) {
      p.line(text);
      return 0;
    }
  }
  if (!name || name === '-h' || name === '--help') {
    p.line(
      'usage: ros2 [-h] [--use-python-default-buffering] Call `ros2 <command> -h` for more detailed usage. ...\n\nros2 is an extensible command-line tool for ROS 2.\n\nCommands:',
    );
    for (const k of Object.keys(commands).sort()) p.line(`  ${k.padEnd(11)}${commands[k].about}`);
    p.line('\n  Call `ros2 <command> -h` for more detailed usage.');
    return 0;
  }
  const c = commands[name];
  if (!c) {
    p.err(
      `usage: ros2 [-h] [--use-python-default-buffering] Call \`ros2 <command> -h\` for more detailed usage. ...\nros2: error: argument Call \`ros2 <command> -h\` for more detailed usage.: invalid choice: '${name}' (choose from ${[...Object.keys(commands), 'extension_points', 'extensions', 'plugin'].sort().join(', ')})\n`,
    );
    return 2;
  }
  if (!c.verbs || (c.run && !(rest[0] in c.verbs))) {
    if (rest[0] === '-h' || rest[0] === '--help') {
      p.line(`usage: ${c.usage}\n\n${c.about}`);
      return 0;
    }
    return guard(p, () => c.run(p, rest));
  }
  const [verb, ...args] = rest;
  const head = groupUsage(name, p.tty?.cols);
  if (!verb || verb === '-h' || verb === '--help') {
    const hidden = HIDDEN[name];
    p.line(
      `${head}\n\n${c.about}\n\noptions:\n  -h, --help            show this help message and exit${hidden ? `\n  ${hidden}\n                        Consider hidden ${name}s as well` : ''}\n\nCommands:`,
    );
    const list = Object.entries(c.verbs).sort((x, y) => cmp(x[0], y[0]));
    const wide = Math.max(...list.map(([k]) => k.length)) + 2;
    for (const [k, v] of list) p.line(`  ${k.padEnd(wide)}${v.about}`);
    p.line(`\n  Call \`ros2 ${name} <command> -h\` for more detailed usage.`);
    return 0;
  }
  const v = c.verbs[verb];
  if (!v) {
    p.err(
      `${head}\nros2 ${name}: error: argument Call \`ros2 ${name} <command> -h\` for more detailed usage.: invalid choice: '${verb}' (choose from ${Object.keys(c.verbs).sort().join(', ')})\n`,
    );
    return 2;
  }
  return guard(
    p,
    async () => {
      const usage = `ros2 ${name} ${verb} [-h]${Object.entries(v.spec?.opt || {})
        .slice(0, 5)
        .map(([k, x]) => ` [${k.split('|')[0]}${x === true ? '' : ` ${x}`}]`)
        .join(
          '',
        )}${(v.spec?.pos || []).map((n) => ` ${/[?*]$/.test(n) ? `[${n.slice(0, -1)}]` : n}`).join('')}`;
      if (v.raw) return v.run(p, args, usage);
      return v.run(p, parseArgs(p, usage, v.spec || {}, args));
    },
    async (message) => {
      // Above a mistake stands the usage of the original.
      const text = /^usage: ros2 \w+ \w+ /.test(message) && (await original(`${name} ${verb}`));
      return text
        ? message.replace(/^usage: .*(\n +.*)*/, text.split('\n\n')[0].replace(/\$/g, '$$$$'))
        : message;
    },
  );
}

async function guard(p, fn, better = (m) => m) {
  try {
    return await fn();
  } catch (e) {
    if (e.friendly) {
      p.err(`${await better(e.message)}\n`);
      return e.code;
    }
    throw e;
  }
}

export { cliNode, findNode, slash, net as netFor, plain, nearest };
