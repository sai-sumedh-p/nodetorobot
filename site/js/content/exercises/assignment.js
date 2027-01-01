// Data only. A class question can choose observers, never supply a predicate.
import { bare } from './common.js';
import { separation } from '../geometry-checks.js';
import { normAngle } from '../../engine/util.js';

export const kinds = {
  node: ['A node runs', 'node'],
  publish: ['A node publishes at a rate', 'node', 'topic', 'type', 'hz'],
  subscribe: ['A node subscribes', 'node', 'topic'],
  service: ['A service gives an answer', 'service', 'type', 'field', 'expected'],
  parameter: [
    'Changing a parameter changes a message',
    'node',
    'parameter',
    'value',
    'topic',
    'field',
    'expected',
  ],
  build: ['A package builds', 'pkg'],
  move: ['Move a distance', 'target', 'amount'],
  turn: ['Turn through an angle', 'target', 'amount'],
  reach: ['Reach a point', 'target', 'x', 'y', 'radius'],
  range: ['A message value is in range', 'topic', 'field', 'min', 'max'],
  answer: ['Short answer for the teacher', 'prompt'],
};
export const numeric = ['hz', 'amount', 'x', 'y', 'radius', 'min', 'max'];
const plain = (x, limit) =>
  typeof x === 'string' && !!x.trim() && [...x].length <= limit && !x.includes('\0');
const exact = (x, keys) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));
const size = (x) => new TextEncoder().encode(x).length;
const valid = (key, v, kind) => {
  if (numeric.includes(key))
    return (
      Number.isFinite(v) && Math.abs(v) <= 1000000 && (!['amount', 'hz', 'radius'].includes(key) || v > 0)
    );
  if (!plain(v, key === 'prompt' ? 500 : 160)) return false;
  if (['node', 'topic', 'service'].includes(key)) return /^\/[A-Za-z_]\w*(\/[A-Za-z_]\w*)*$/.test(v);
  if (key === 'type')
    return new RegExp('^[a-z][a-z0-9_]*/' + (kind === 'service' ? 'srv' : 'msg') + '/[A-Za-z]\\w*$').test(v);
  if (key === 'field' || key === 'parameter') return /^[a-zA-Z_]\w*(\.[a-zA-Z_]\w*)*$/.test(v);
  if (key === 'target') return ['robot', 'turtle'].includes(v);
  if (key === 'pkg') return /^[a-z][a-z0-9_]*$/.test(v);
  return true;
};
export function validate(q) {
  if (!exact(q, ['title', 'task', 'files', 'checks']) || !plain(q.title, 100) || !plain(q.task, 4000))
    throw Error('Add a title and the task students should do.');
  if (!Array.isArray(q.checks) || !q.checks.length || q.checks.length > 12)
    throw Error('Choose 1 to 12 checks.');
  if (!Array.isArray(q.files) || q.files.length > 12) throw Error('Choose at most 12 starter files.');
  const paths = [];
  for (const f of q.files) {
    if (
      !exact(f, ['path', 'text']) ||
      !plain(f.path, 160) ||
      !f.path.split('/').every((p) => /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(p)) ||
      typeof f.text !== 'string' ||
      f.text.includes('\0')
    )
      throw Error('Use a relative file name like src/driver.py without hidden folders or spaces.');
    if (paths.some((p) => p === f.path || p.startsWith(f.path + '/') || f.path.startsWith(p + '/')))
      throw Error('Use a different path for each file.');
    paths.push(f.path);
  }
  let manual = false;
  q.checks.forEach((c, i) => {
    if (
      typeof c?.kind !== 'string' ||
      !Object.hasOwn(kinds, c.kind) ||
      !exact(c, ['kind', ...kinds[c.kind].slice(1)])
    )
      throw Error('Choose a check for row ' + (i + 1) + '.');
    for (const k of kinds[c.kind].slice(1))
      if (!valid(k, c[k], c.kind))
        throw Error(
          'Check ' +
            (i + 1) +
            ' needs a valid ' +
            k +
            '. Use a leading / for ROS names and a positive rate, distance or tolerance.',
        );
    if (c.kind === 'range' && c.min > c.max) throw Error('The maximum must be at least the minimum.');
    if (c.kind === 'answer' && manual) throw Error('Use one short answer per assignment.');
    if (c.kind === 'answer') manual = true;
  });
  if (size(JSON.stringify(q)) > 30000) throw Error('Keep the assignment and starter files within 30 kB.');
  return q;
}

const read = (m, path) =>
  path.split('.').reduce((x, k) => (x && typeof x === 'object' && Object.hasOwn(x, k) ? x[k] : undefined), m);
const same = (x, v) =>
  x != null && typeof x !== 'object' && (String(x) === v || (typeof x === 'number' && Number(v) === x));
export function instruction(c) {
  switch (c.kind) {
    case 'node':
      return 'Start ' + c.node + ' and leave it running.';
    case 'publish':
      return (
        'Publish ' +
        c.type +
        ' from ' +
        c.node +
        ' on ' +
        c.topic +
        ' at ' +
        c.hz +
        ' Hz (within 10%). Send at least four messages.'
      );
    case 'subscribe':
      return 'Subscribe to ' + c.topic + ' from ' + c.node + '. Check the topic spelling.';
    case 'service':
      return (
        'Call ' + c.service + ' (' + c.type + '). Its reply should have ' + c.field + ' = ' + c.expected + '.'
      );
    case 'parameter':
      return (
        'Publish on ' +
        c.topic +
        ' first. Set ' +
        c.node +
        ' ' +
        c.parameter +
        ' to ' +
        c.value +
        ' and change ' +
        c.field +
        ' to ' +
        c.expected +
        '.'
      );
    case 'build':
      return 'Run colcon build in your workspace and fix any errors in ' + c.pkg + '.';
    case 'move':
      return (
        'Drive the ' + c.target + ' at least ' + c.amount + (c.target === 'robot' ? ' metres.' : ' units.')
      );
    case 'turn':
      return 'Turn the ' + c.target + ' through ' + c.amount + ' degrees.';
    case 'reach':
      return 'Bring the ' + c.target + ' within ' + c.radius + ' of (' + c.x + ', ' + c.y + ').';
    case 'range':
      return 'Send ' + c.field + ' between ' + c.min + ' and ' + c.max + ' on ' + c.topic + '.';
    case 'answer':
      return c.prompt;
  }
}
function observe(s, c) {
  let passed = false;
  switch (c.kind) {
    case 'node':
      return () => !!s.node(c.node);
    case 'subscribe':
      return () => s.subs(c.topic).some((p) => p.node.fq === c.node);
    case 'publish': {
      const times = new WeakMap();
      s.g.tap(c.topic, (_, p) => {
        if (p.node.fq !== c.node || p.type !== c.type) return;
        const list = times.get(p) || [];
        list.push(s.now);
        if (list.length > 20) list.shift();
        times.set(p, list);
      });
      return () =>
        s.pubs(c.topic).some((p) => {
          const t = times.get(p);
          return (
            t?.length >= 4 &&
            s.now - t.at(-1) <= 2000 / c.hz &&
            Math.abs((1000 * (t.length - 1)) / (t.at(-1) - t[0]) - c.hz) <= c.hz * 0.1
          );
        });
    }
    case 'service': {
      const matches = new WeakSet();
      s.g.on('reply', ({ server, res }) => {
        if (server.name !== c.service || server.type !== c.type) return;
        if (same(read(res, c.field), c.expected)) matches.add(server);
        else matches.delete(server);
      });
      return () => [...(s.g.services.get(c.service)?.servers || [])].some((v) => matches.has(v));
    }
    case 'parameter': {
      const before = new WeakMap(),
        changed = new WeakSet();
      s.g.tap(c.topic, (msg, p) => {
        if (p.node.fq !== c.node) return;
        const value = p.node.get(c.parameter),
          output = read(msg, c.field);
        if (value == null || output == null) return;
        changed.delete(p.node);
        if (!same(value, c.value)) before.set(p.node, output);
        else if (before.has(p.node) && !same(before.get(p.node), c.expected) && same(output, c.expected))
          changed.add(p.node);
      });
      return () => changed.has(s.node(c.node)) && same(s.param(c.node, c.parameter), c.value);
    }
    case 'range':
      s.g.tap(c.topic, (m) => {
        const v = read(m, c.field);
        if (Number.isFinite(v) && v >= c.min && v <= c.max) passed = true;
      });
      return () => passed;
    case 'build':
      return () => {
        const latest = s
          .progs()
          .findLast(
            (p) =>
              p.argv[0] === 'colcon' &&
              p.argv[1] === 'build' &&
              (p.out.includes('Starting >>> ' + c.pkg + '\n') ||
                p.out.includes('Finished <<< ' + c.pkg + ' [')),
          );
        return latest?.code === 0 && latest.out.includes('Finished <<< ' + c.pkg + ' [');
      };
    case 'answer':
      return () => !!s.s.shortAnswer?.trim();
    default: {
      let previous,
        total = 0;
      return () => {
        const r = c.target === 'turtle' ? s.turtle() : s.robot;
        if (!r) return false;
        if (c.kind === 'reach') return (passed ||= separation(r, c.x, c.y) <= c.radius);
        if (previous?.object === r)
          total +=
            c.kind === 'turn'
              ? (Math.abs(normAngle((r.theta ?? r.yaw) - previous.angle)) * 180) / Math.PI
              : separation(r, previous.x, previous.y);
        previous = { object: r, x: r.x, y: r.y, angle: r.theta ?? r.yaw };
        return total >= c.amount;
      };
    }
  }
}
export function assignment(spec) {
  const q = validate(spec);
  return {
    title: q.title,
    custom: q,
    terms: 4,
    keep: true,
    py: true,
    views: ['files', 'graph'],
    tabs: ['files', 'graph', 'robot', 'plot', 'log'],
    open: q.files[0] && '~/' + q.files[0].path,
    setup(s) {
      bare(s);
      for (const f of q.files) s.write('~/' + f.path, f.text, { sys: false });
    },
    steps: [
      {
        seq: [],
        begin(s) {
          s.mem.observers = q.checks.map((c) => observe(s, c));
        },
        check(s) {
          const flags = s.mem.observers.map((test) => !!test());
          s.s.onChecks?.(flags);
          return flags.every(Boolean);
        },
      },
    ],
  };
}
