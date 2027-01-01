// Tab completion, fed by the same live state as the commands.
import { commands } from './ros2cli.js';
import { basename } from './vfs.js';
import { cmp } from './graph.js';

export function complete(sys, sh, line) {
  const seg = line.slice(
    Math.max(
      line.lastIndexOf('|'),
      line.lastIndexOf(';'),
      line.lastIndexOf('&&') + (line.includes('&&') ? 1 : 0),
    ) + 1,
  );
  const words = seg.trimStart().split(/\s+/);
  const word = words.at(-1);
  const from = line.length - word.length;
  const pick = (list, end) => ({
    from,
    items: [...new Set(list)]
      .filter((x) => x.startsWith(word))
      .sort(cmp)
      .map((v) => ({ v, end })),
  });
  const files = (only) => pathItems(sh, word, from, only);
  if (words.length === 1) {
    if (word.includes('/') || word.startsWith('.')) return files();
    return pick([
      ...Object.keys(sys.bin).filter((k) => {
        const b = sys.bin[k];
        return !b.apt && (!b.ros || sh.env.PATH.includes('/opt/ros'));
      }),
      ...Object.keys(sys.builtins).filter((k) => /^\w/.test(k)),
    ]);
  }
  const cmd = words[0];
  const p = { env: sh.env, host: sh.host };
  const net = sys.netOf(p);
  const g = sys.graph;
  if (cmd === 'cd') return files('dir');
  if (cmd === 'colcon')
    return words.length === 2
      ? pick(['build', 'test', 'test-result', 'list', 'graph'])
      : word.startsWith('-')
        ? pick(['--packages-select', '--symlink-install', '--packages-up-to', '--event-handlers'])
        : files();
  if (cmd === 'export' && 'ROS_DOMAIN_ID='.startsWith(word))
    return pick(['ROS_DOMAIN_ID=', 'ROS_AUTOMATIC_DISCOVERY_RANGE=', 'RMW_IMPLEMENTATION='], '');
  if (cmd === 'ssh') return pick(Object.keys(sys.hosts).filter((h) => h !== sh.host));
  if (cmd === 'gz') return gazebo(sys, sh, words, word, pick, files);
  if (cmd !== 'ros2') return files();
  if (words.length === 2) return pick(Object.keys(commands));
  const c = commands[words[1]];
  if (!c) return null;
  const pkgs = () => sys.listPackages(sh.env, sh.fs);
  if (words[1] === 'run' || words[1] === 'launch') {
    const a = words.slice(2).filter((w) => !w.startsWith('-'));
    if (a.length <= 1 && !word.startsWith('-') && words.length === 3) {
      const r = pick(
        pkgs().filter((n) => {
          const k = sys.findPackage(sh.env, n, sh.fs);
          return words[1] === 'run'
            ? sys.executables(k, sh.fs).length
            : sh.fs.files(k.share).some((f) => /\.launch\.|_launch\.|launch\./.test(f));
        }),
      );
      const f = words[1] === 'launch' ? files() : null;
      return r.items.length ? r : f;
    }
    const k = sys.findPackage(sh.env, words[2], sh.fs);
    if (k && words.length === 4)
      return pick(
        words[1] === 'run'
          ? sys.executables(k, sh.fs)
          : sh.fs
              .files(k.share)
              .filter((f) => /launch.*\.(py|xml|ya?ml)$/.test(basename(f)))
              .map(basename),
      );
    if (word.startsWith('-'))
      return pick(['--ros-args', '--remap', '--params-file', '--log-level', '--show-args']);
    return files();
  }
  if (!c.verbs) return files();
  if (words.length === 3) return pick(Object.keys(c.verbs));
  const verb = words[2];
  const spec = c.verbs[verb]?.spec;
  if (!spec) return null;
  if (word.startsWith('-')) return pick(Object.keys(spec.opt || {}).flatMap((k) => k.split('|')));
  const vals = words.slice(3, -1).filter((w, i, all) => !w.startsWith('-') && !takesValue(spec, all[i - 1]));
  const n = vals.length;
  const name = (spec.pos || [])[Math.min(n, (spec.pos || []).length - 1)]?.replace(/[?*]$/, '');
  const T = sys.types;
  switch (name) {
    case 'topic_name':
    case 'topics':
      return pick(g.visibleTopics(net).map((t) => t.name));
    case 'message_type': {
      const t = g.visibleTopics(net).find((x) => x.name === vals[0]);
      return pick(t ? t.types : T.list('msg'));
    }
    case 'values':
    case 'goal': {
      const kind = words[1] === 'topic' ? 'msg' : words[1] === 'service' ? 'srv' : 'action';
      const full = T.resolve(vals[1], kind);
      if (!full || word) return null;
      const m = kind === 'msg' ? full : `${full}_${kind === 'srv' ? 'Request' : 'Goal'}`;
      return { from, items: [{ v: `"${flow(T, m, T.create(m))}"`, end: '' }] };
    }
    case 'topic_type':
      return pick(T.list('msg'));
    case 'service_name':
      return pick(g.visibleServices(net).map((s) => s.name));
    case 'service_type': {
      const s = g.visibleServices(net).find((x) => x.name === vals[0]);
      return pick(s ? [s.type] : T.list('srv'));
    }
    case 'action_name':
      return pick(g.visibleActions(net).map((s) => s.name));
    case 'action_type': {
      const s = g.visibleActions(net).find((x) => x.name === vals[0]);
      return pick(s ? [s.type] : T.list('action'));
    }
    case 'node_name':
    case 'container_node_name':
      return pick(
        g
          .visibleNodes(net)
          .filter((x) =>
            words[1] === 'lifecycle' ? x.transition : words[1] === 'component' ? x.comps : true,
          )
          .map((x) => x.fq),
      );
    case 'parameter_name':
    case 'parameter_names':
    case 'args': {
      const nd = g.visibleNodes(net).find((x) => x.fq === vals[0]);
      return nd ? pick([...nd.params.keys()]) : null;
    }
    case 'transition': {
      const nd = g.visibleNodes(net).find((x) => x.fq === vals[0]);
      return nd?.available ? pick(nd.available().map((x) => x.name)) : null;
    }
    case 'type':
      return pick([...T.list('msg'), ...T.list('srv'), ...T.list('action')]);
    case 'package_name':
      return words[1] === 'pkg' && verb === 'create' ? null : pick(pkgs());
    case 'plugin_name':
      return pick(Object.keys(sys.pkgs.get(vals[1])?.comps || {}));
    default:
      return c.verbs[verb].complete?.(sys, sh, vals, pick) || files();
  }
}

const takesValue = (spec, flag) =>
  !!flag?.startsWith('-') &&
  Object.entries(spec.opt || {}).some(([k, v]) => v !== true && k.split('|').includes(flag));

function flow(T, type, m) {
  const d = T.get(type);
  return `{${d.fields.map((f) => `${f.name}: ${f.arr ? '[]' : typeof m[f.name] === 'object' ? flow(T, f.type, m[f.name]) : T.prim(f.type, m[f.name])}`).join(', ')}}`;
}

function pathItems(sh, word, from, only) {
  const i = word.lastIndexOf('/');
  const head = i >= 0 ? word.slice(0, i + 1) : '';
  const tail = word.slice(i + 1);
  const dir = head ? sh.fs.abs(head, sh.cwd) : sh.cwd;
  if (!sh.fs.isDir(dir)) return null;
  const items = sh.fs
    .ls(dir)
    .filter((n) => n.startsWith(tail) && (tail.startsWith('.') || !n.startsWith('.')))
    .map((n) => {
      const d = sh.fs.isDir(`${dir === '/' ? '' : dir}/${n}`);
      return { v: head + n + (d ? '/' : ''), show: n + (d ? '/' : ''), end: d ? '' : ' ', d };
    })
    .filter((x) => !only || x.d);
  return { from, items };
}

/** gz sim, gz topic -t, gz service -s, gz model -m. */
function gazebo(sys, sh, words, word, pick, files) {
  if (words.length === 2) return pick(['sim', 'topic', 'service', 'model', 'sdf', 'msg', 'help']);
  const net = sys.gzNets?.get(`${sh.host}:${sh.env.GZ_PARTITION || ''}`);
  const before = words.at(-2);
  const sub = words[1];
  if (/^(-t|--topic)$/.test(before)) return pick([...(net?.topics.keys() || [])]);
  if (/^(-s|--service)$/.test(before) && sub === 'service') return pick([...(net?.services.keys() || [])]);
  if (/^(-m|--model)$/.test(before) && sub === 'model') return pick([...(sys.gz?.bodies.keys() || [])]);
  if (/^(-m|--msgtype|--reqtype|--reptype)$/.test(before))
    return pick(
      ['Twist', 'StringMsg', 'Boolean', 'WorldControl', 'EntityFactory', 'Entity', 'Pose', 'Double'].map(
        (t) => `gz.msgs.${t}`,
      ),
    );
  if (word.startsWith('-'))
    return pick(
      {
        sim: ['-r', '-s', '-v', '--iterations', '--headless-rendering'],
        topic: ['-l', '-i', '-e', '-f', '-t', '-m', '-p', '-n'],
        service: ['-l', '-i', '-s', '--reqtype', '--reptype', '--timeout', '--req'],
        model: ['--list', '-m', '-p', '-l', '-j'],
        sdf: ['-k', '-p'],
        msg: ['-i', '-l'],
      }[sub] || [],
    );
  return files();
}
