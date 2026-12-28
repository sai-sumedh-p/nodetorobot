// The node maker: somebody says what a node should do, and gets a complete package in Python or C++,
// with a word about every part of it. The simulator can then build and run it.
//
//   const made = make({ lang: 'py', pkg: 'my_package', node: 'my_node', parts: [
//     { kind: 'pub', name: '/status', type: 'std_msgs/msg/String', hz: 2 },
//     { kind: 'param', name: 'speed', value: '0.5' } ] })
//   made.program   the code in pieces: [{ code, note }]
//   made.steps     how to get there by hand: [{ t, md, items: [command, file or lines to add] }]
import { Types } from '../engine/types.js';
import { interfaces } from './exercises/code.js';
import { cmakeCpp, packageXmlCpp } from './ws.js';

export const KINDS = {
  pub: { t: 'Publish on a topic', of: 'msg', name: '/status', type: 'std_msgs/msg/String', hz: 2 },
  sub: { t: 'Listen to a topic', of: 'msg', name: '/chatter', type: 'std_msgs/msg/String' },
  param: { t: 'Have a parameter', name: 'speed', value: '0.5' },
  srv: { t: 'Offer a service', of: 'srv', name: '/add', type: 'example_interfaces/srv/AddTwoInts' },
  cli: { t: 'Call a service', of: 'srv', name: '/add', type: 'example_interfaces/srv/AddTwoInts' },
  act: { t: 'Offer an action', of: 'action', name: '/count', type: 'example_interfaces/action/Fibonacci' },
  goal: { t: 'Call an action', of: 'action', name: '/count', type: 'example_interfaces/action/Fibonacci' },
};
/** The types that people need most. All others can be typed in. */
export const COMMON = {
  msg: [
    'std_msgs/msg/String',
    'std_msgs/msg/Bool',
    'std_msgs/msg/Int32',
    'std_msgs/msg/Float32',
    'geometry_msgs/msg/Twist',
    'geometry_msgs/msg/TwistStamped',
    'geometry_msgs/msg/Pose',
    'geometry_msgs/msg/PoseStamped',
    'geometry_msgs/msg/Point',
    'geometry_msgs/msg/Vector3',
    'sensor_msgs/msg/Range',
    'sensor_msgs/msg/Temperature',
    'sensor_msgs/msg/BatteryState',
    'sensor_msgs/msg/LaserScan',
    'sensor_msgs/msg/Imu',
    'sensor_msgs/msg/JointState',
    'nav_msgs/msg/Odometry',
  ],
  srv: [
    'example_interfaces/srv/AddTwoInts',
    'std_srvs/srv/Trigger',
    'std_srvs/srv/SetBool',
    'std_srvs/srv/Empty',
  ],
  action: ['example_interfaces/action/Fibonacci'],
};
export const HZ = [1, 2, 5, 10, 20, 50];

let own = null;
/** All known types, and those that somebody has defined here. */
export const types = () => (own ??= new Types());
export const allTypes = (of) =>
  [...types().map.keys()].filter(
    (k) => k.split('/')[1] === of && !/_(Request|Response|Goal|Result|Feedback)$/.test(k),
  );

const camel = (t) =>
  t
    .split('_')
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
/** BatteryState is in battery_state.hpp. */
const snake = (t) =>
  t
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .toLowerCase();
const INT = /^u?int(8|16|32|64)$|^(byte|char)$/;
const FLOAT = /^float(32|64)$/;

// ---- values for a message, so that something can be seen ----
/** Meaningful values for the fields of well-known types. Everything else gets its first fields filled. */
const SAMPLES = {
  'geometry_msgs/msg/Twist': ['linear.x', 'angular.z'],
  'geometry_msgs/msg/TwistStamped': ['header', 'twist.linear.x', 'twist.angular.z'],
  'geometry_msgs/msg/Pose': ['position.x', 'position.y', 'orientation.w'],
  'geometry_msgs/msg/PoseStamped': ['header', 'pose.position.x', 'pose.position.y', 'pose.orientation.w'],
  'sensor_msgs/msg/Range': ['header', 'min_range', 'max_range', 'range'],
  'sensor_msgs/msg/Temperature': ['header', 'temperature'],
  'sensor_msgs/msg/BatteryState': ['header', 'voltage', 'percentage'],
  'sensor_msgs/msg/LaserScan': ['header', 'angle_min', 'angle_max', 'range_max', 'ranges'],
  'sensor_msgs/msg/Imu': ['header', 'orientation.w', 'angular_velocity.z', 'linear_acceleration.z'],
  'sensor_msgs/msg/JointState': ['header', 'name', 'position'],
  'nav_msgs/msg/Odometry': ['header', 'child_frame_id', 'pose.pose.position.x', 'twist.twist.linear.x'],
};
const NUMBERS = {
  'linear.x': 0.2,
  'angular.z': 0.1,
  'orientation.w': 1,
  min_range: 0.05,
  max_range: 4,
  range: 1.5,
  temperature: 21.5,
  voltage: 12.6,
  percentage: 0.8,
  angle_min: -1.57,
  angle_max: 1.57,
  range_max: 10,
  'linear_acceleration.z': 9.81,
};
const numberFor = (path) =>
  Object.entries(NUMBERS).find(([k]) => path === k || path.endsWith(`.${k}`))?.[1] ?? 1;
const TEXTS = { child_frame_id: 'base_link', frame_id: 'base_link', message: 'Done' };
/** Messages with long lists: what is worth a line in the log. */
const GIST = {
  'sensor_msgs/msg/LaserScan': {
    py: (v) => `{len(${v}.ranges)} distances, the shortest is {min(${v}.ranges, default=0.0):.2f} m`,
    cpp: (v) => `${v}ranges.size() << " distances"`,
  },
  'sensor_msgs/msg/JointState': {
    py: (v) => `{len(${v}.position)} joints`,
    cpp: (v) => `${v}position.size() << " joints"`,
  },
};

/** The fields of a type, down to the plain values: [{ path, type, list }]. A header counts as one. */
function leaves(full, at = '', deep = 0) {
  const d = types().get(full);
  return d.fields.flatMap((f) => {
    const path = at ? `${at}.${f.name}` : f.name;
    if (f.type === 'std_msgs/msg/Header' && !f.arr) return [{ path, type: 'header' }];
    if (!f.type.includes('/')) return [{ path, type: f.type, list: !!f.arr, n: f.arr?.fixed ? f.arr.n : 0 }];
    if (f.arr) return [];
    return deep < 4 ? leaves(f.type, path, deep + 1) : [];
  });
}
/** Which fields a sample fills. */
function chosen(full) {
  const all = leaves(full);
  const want = SAMPLES[full];
  if (want) return want.map((p) => all.find((f) => f.path === p)).filter(Boolean);
  const rest = all.filter((f) => f.type !== 'header' && !f.n);
  return [...all.filter((f) => f.type === 'header').slice(0, 1), ...rest.slice(0, 4)];
}
/** The fields that a line of the log shows. */
const shown = (full) =>
  chosen(full)
    .filter((f) => f.type !== 'header' && !f.list && !/orientation\.w$|_m(in|ax)$|^m(in|ax)_/.test(f.path))
    .slice(0, 3);

/** What stands in front of a value: position.x, and not pose.pose.position.x. */
const label = (f) => f.path.split('.').slice(-2).join('.');

const PY = {
  value(f, from) {
    const one = () => {
      if (f.type === 'string' || f.type === 'wstring') {
        const t = TEXTS[f.path.split('.').pop()];
        return t ? `'${t}'` : f.path === 'data' ? "f'Hello {self.count}'" : `'${f.path.split('.').pop()}'`;
      }
      if (f.type === 'bool') return 'True';
      if (FLOAT.test(f.type)) {
        const n = numberFor(f.path);
        return Number.isInteger(n) ? `${n}.0` : String(n);
      }
      return /^u?int(16|32|64)$/.test(f.type) ? 'self.count' : '1';
    };
    if (from) return from;
    if (!f.list) return one();
    if (f.type === 'string') return "['left', 'right']";
    return FLOAT.test(f.type) ? '[1.0, 2.0]' : INT.test(f.type) ? '[1, 2]' : `[${one()}]`;
  },
  fill(full, v, { param } = {}) {
    let used = false;
    return chosen(full).flatMap((f) => {
      if (f.type === 'header')
        return [
          `${v}.${f.path}.stamp = self.get_clock().now().to_msg()`,
          `${v}.${f.path}.frame_id = 'base_link'`,
        ];
      const fits =
        param &&
        !used &&
        !f.list &&
        (FLOAT.test(f.type)
          ? param.kind === 'float'
          : f.type === 'string' && param.kind === 'string' && f.path !== 'child_frame_id');
      if (fits) used = true;
      return [`${v}.${f.path} = ${this.value(f, fits && `self.get_parameter('${param.name}').value`)}`];
    });
  },
  /** f'...' with the values of a message. */
  show(full, v) {
    if (GIST[full]) return GIST[full].py(v);
    const l = shown(full);
    if (!l.length) return `{${v}}`;
    if (l.length === 1 && l[0].path === 'data') return `{${v}.data}`;
    return l.map((f) => `${label(f)} {${v}.${f.path}${FLOAT.test(f.type) ? ':.2f' : ''}}`).join(', ');
  },
};
const CPP = {
  value(f, from) {
    if (from) return from;
    const last = f.path.split('.').pop();
    const one = () => {
      if (f.type === 'string')
        return f.path === 'data' ? '"Hello " + std::to_string(count_)' : `"${TEXTS[last] || last}"`;
      if (f.type === 'bool') return 'true';
      if (FLOAT.test(f.type)) {
        const n = numberFor(f.path);
        const t = Number.isInteger(n) ? `${n}.0` : String(n);
        return f.type === 'float32' ? `${t}f` : t;
      }
      return /^u?int(16|32|64)$/.test(f.type) ? 'count_' : '1';
    };
    if (!f.list) return one();
    if (f.type === 'string') return '{"left", "right"}';
    return f.type === 'float32'
      ? '{1.0f, 2.0f}'
      : f.type === 'float64'
        ? '{1.0, 2.0}'
        : f.type === 'bool'
          ? '{true}'
          : '{1, 2}';
  },
  fill(full, v, { param } = {}) {
    let used = false;
    return chosen(full).flatMap((f) => {
      if (f.type === 'header')
        return [`${v}.${f.path}.stamp = now();`, `${v}.${f.path}.frame_id = "base_link";`];
      const fits =
        param &&
        !used &&
        !f.list &&
        (FLOAT.test(f.type)
          ? param.kind === 'float'
          : f.type === 'string' && param.kind === 'string' && f.path !== 'child_frame_id');
      if (fits) used = true;
      const get = `get_parameter("${param?.name}").as_${param?.kind === 'float' ? 'double' : 'string'}()`;
      return [
        `${v}.${f.path} = ${this.value(f, fits && (f.type === 'float32' ? `static_cast<float>(${get})` : get))};`,
      ];
    });
  },
  /** The values of a message for a stream: "x " << msg.x */
  show(full, v, arrow = '.') {
    if (GIST[full]) return GIST[full].cpp(`${v}${arrow}`);
    const l = shown(full);
    if (!l.length) return '"a message"';
    const val = (f) => {
      const x = `${v}${arrow}${f.path}`;
      return /^u?int8$|^(byte|char)$/.test(f.type)
        ? `static_cast<int>(${x})`
        : f.type === 'bool'
          ? `(${x} ? "true" : "false")`
          : x;
    };
    if (l.length === 1 && l[0].path === 'data') return val(l[0]);
    return l.map((f, i) => `"${i ? ', ' : ''}${label(f)} " << ${val(f)}`).join(' << ');
  },
};

// ---- names ----
const RESERVED = new Set(['class', 'def', 'import', 'node', 'print', 'from', 'global', 'lambda', 'return']);
export function problems(spec) {
  const bad = [];
  const say = (field, text) => bad.push({ field, text });
  if (!/^[a-z][a-z0-9_]*$/.test(spec.pkg) || /__|_$/.test(spec.pkg))
    say(
      'pkg',
      'The name of a package begins with a small letter. After it come small letters, digits and single underscores.',
    );
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(spec.node))
    say('node', 'The name of a node begins with a letter. After it come letters, digits and underscores.');
  if (spec.pkg === spec.node && spec.lang === 'py')
    say(
      'node',
      'In Python, the node needs another name than the package. Otherwise both would be the same folder.',
    );
  if (types().map.has(`${spec.pkg}/x`) || RESERVED.has(spec.node))
    say('node', 'This name is taken by Python.');
  if (!spec.parts.length) say('parts', 'Choose at least one thing that the node should do.');
  const seen = new Set();
  spec.parts.forEach((p, i) => {
    const k = KINDS[p.kind];
    if (p.kind === 'param') {
      if (!/^[a-zA-Z]\w*$/.test(p.name))
        say(i, 'The name of a parameter has only letters, digits and underscores.');
    } else {
      if (!/^\/?[A-Za-z_~][\w/~]*$/.test(p.name) || /\/\/|\/$|\/\d/.test(p.name))
        say(
          i,
          'A name in ROS has letters, digits, underscores and slashes. No part of it begins with a digit.',
        );
      if (!types().has(p.type) || p.type.split('/')[1] !== k.of)
        say(i, `There is no type \`${p.type}\`. It should look like \`${k.type}\`.`);
    }
    const id = `${p.kind} ${p.name}`;
    if (seen.has(id)) say(i, 'This is here twice.');
    seen.add(id);
  });
  return bad;
}
/** Defines a type of somebody's own, so that the maker can use it. Returns an error, or null. */
export function define(full, text) {
  try {
    types().unregister?.(full);
    types().register(full, text);
    const d = types().get(full);
    for (const part of d.parts ? Object.values(d.parts) : [d])
      for (const f of part.fields)
        if (f.type.includes('/') && !types().has(f.type))
          throw new Error(`There is no type \`${f.type.replace('/msg/', '/')}\`.`);
    return null;
  } catch (e) {
    types().unregister?.(full);
    return e.message.replace(/ of '[^']+'/, '');
  }
}

/** A short name for variables: /robot/cmd_vel becomes cmd_vel. */
function variable(name, used) {
  const base = snake(
    name
      .split('/')
      .filter((x) => x && x !== '~')
      .pop() || 'topic',
  ).replace(/\W/g, '_');
  let v = base;
  for (let i = 2; used.has(v); i++) v = `${base}_${i}`;
  used.add(v);
  return v;
}
const paramOf = (p) => {
  const v = String(p.value).trim();
  if (/^(true|false)$/i.test(v))
    return {
      name: p.name,
      kind: 'bool',
      py: v.toLowerCase() === 'true' ? 'True' : 'False',
      cpp: v.toLowerCase(),
    };
  if (/^-?\d+$/.test(v)) return { name: p.name, kind: 'int', py: v, cpp: v };
  if (/^-?\d*\.\d*$/.test(v) && /\d/.test(v)) {
    const n = String(Number(v));
    const t = n.includes('.') ? n : `${n}.0`;
    return { name: p.name, kind: 'float', py: t, cpp: t };
  }
  const t = v.replace(/[\\'"]/g, '');
  return { name: p.name, kind: 'string', py: `'${t}'`, cpp: `"${t}"` };
};

/** Lines that are too long for the style of ROS (99 letters in Python, 100 in C++) become several. */
const LOG = /^( *)(self\.get_logger\(\)\.\w+)\((f'.*')(?:, (throttle_duration_sec=[\d.]+))?\)$/;
const shorter = (l, n) => {
  const m = l.length + n > 99 && LOG.exec(l);
  if (!m) return [l];
  const [, pad, call, text, more] = m;
  // A long text in pieces: Python puts texts that stand below each other together.
  const lines = [];
  let rest = text;
  const room = 98 - n - pad.length - 4;
  while (rest.length > room) {
    // Behind a comma, but not inside of { }.
    let cut = room - 1;
    const open = (s) => s.split('{').length > s.split('}').length;
    while (cut > 4 && (rest.slice(cut - 2, cut) !== ', ' || open(rest.slice(0, cut)))) cut--;
    if (cut < 5) break;
    lines.push(`${rest.slice(0, cut)}'`);
    rest = `f'${rest.slice(cut)}`;
  }
  lines.push(rest);
  lines[lines.length - 1] += more ? ',' : '';
  return [
    `${pad}${call}(`,
    ...lines.map((x) => `${pad}    ${x}`),
    ...(more ? [`${pad}    ${more}`] : []),
    `${pad})`,
  ];
};
const STREAM = /^( *)(RCLCPP_\w+)\((get_logger\(\)(?:, \*get_clock\(\), \d+)?), ([^]*)\);$/;
const shorterCpp = (l, n) => {
  const m = l.length + n > 100 && STREAM.exec(l);
  if (!m) return [l];
  const [, pad, macro, first, rest] = m;
  const out = [`${pad}${macro}(`];
  let line = `${pad}  ${first},`;
  for (const part of rest.split(/ (?=<< )/)) {
    if ((line + part).length + n > 97) {
      out.push(line);
      line = `${pad}   `;
    }
    line += ` ${part}`;
  }
  return [...out, `${line});`];
};
const often = (hz) => (hz === 1 ? 'Once a second' : hz === 2 ? 'Twice a second' : `${hz} times a second`);
const DEEP = {
  queue: 'The 10 is the length of the queue: up to 10 messages wait if somebody is slow.',
};

// ---- Python ----
function python(spec) {
  const { node, parts } = spec;
  const C = camel(node).replace(/^./, (x) => x.toUpperCase());
  const used = new Set();
  const std = new Set();
  const from = new Map();
  const imp = (mod, name) => from.set(mod, (from.get(mod) || new Set()).add(name));
  imp('rclpy.node', 'Node');
  const init = [];
  const methods = [];
  const params = parts.filter((p) => p.kind === 'param').map(paramOf);
  let threads = false;
  let free = params.find((p) => p.kind === 'float' || p.kind === 'string') || null;
  const taken = new Set();
  const useParam = (full) => {
    if (!free) return null;
    const p = free;
    const l = PY.fill(full, 'msg', { param: p });
    if (!l.some((x) => x.includes('get_parameter'))) return null;
    taken.add(p.name);
    free = params.find((q) => (q.kind === 'float' || q.kind === 'string') && !taken.has(q.name)) || null;
    return p;
  };
  for (const p of params)
    init.push({
      code: [`self.declare_parameter('${p.name}', ${p.py})`],
      note: `A setting that can be changed while the node runs: \`ros2 param set /${node} ${p.name} ...\`. The value here is what it starts with.`,
    });
  for (const p of parts) {
    if (p.kind === 'param') continue;
    const v = variable(p.name, used);
    const [pk, kind, T] = p.type.split('/');
    imp(`${pk}.${kind}`, T);
    if (p.kind === 'pub') {
      const param = useParam(p.type);
      const slow = p.hz >= 10 ? ', throttle_duration_sec=1.0' : '';
      init.push({
        code: [
          `self.${v}_pub = self.create_publisher(${T}, '${p.name}', 10)`,
          `self.create_timer(${1 / p.hz}, self.send_${v})`,
        ],
        note: `A publisher for \`${T}\` messages. ${DEEP.queue} The timer calls \`send_${v}\` every ${1 / p.hz} seconds.`,
      });
      methods.push({
        head: `send_${v}(self)`,
        code: [
          `msg = ${T}()`,
          ...PY.fill(p.type, 'msg', { param }),
          `self.${v}_pub.publish(msg)`,
          `self.get_logger().info(f'Sent on ${p.name}: ${PY.show(p.type, 'msg')}'${slow})`,
        ],
        note: `${often(p.hz)}: make a message, fill it, send it. Put your own values here.${param ? ` The parameter \`${param.name}\` is read each time, so a change takes effect at once.` : ''}${slow ? ' It writes to the terminal only once a second, because more would be too much to read.' : ''}`,
      });
    } else if (p.kind === 'sub') {
      init.push({
        code: [`self.create_subscription(${T}, '${p.name}', self.on_${v}, 10)`],
        note: `ROS calls \`on_${v}\` for every message on \`${p.name}\`. The name and the type have to be the same as the sender's. ${DEEP.queue}`,
      });
      methods.push({
        head: `on_${v}(self, msg)`,
        code: [`self.get_logger().info(f'Got from ${p.name}: ${PY.show(p.type, 'msg')}')`],
        note: 'What happens when a message arrives. Keep it short: while this function works, no other one can.',
      });
    } else if (p.kind === 'srv') {
      const sum = p.type === 'example_interfaces/srv/AddTwoInts';
      const fill = sum ? ['response.sum = request.a + request.b'] : PY.fill(`${p.type}_Response`, 'response');
      init.push({
        code: [`self.create_service(${T}, '${p.name}', self.on_${v})`],
        note: `Offers the service. ROS calls \`on_${v}\` for every question.`,
      });
      methods.push({
        head: `on_${v}(self, request, response)`,
        code: [`self.get_logger().info('Somebody asks ${p.name}')`, ...fill, 'return response'],
        note: 'Calculate the answer, put it into `response`, and return it. Without `return response`, the one who asks waits forever.',
      });
    } else if (p.kind === 'cli') {
      const sum = p.type === 'example_interfaces/srv/AddTwoInts';
      const fill = sum
        ? ['request.a = self.count', 'request.b = 2']
        : PY.fill(`${p.type}_Request`, 'request');
      init.push({
        code: [
          `self.${v}_client = self.create_client(${T}, '${p.name}')`,
          `self.create_timer(2.0, self.ask_${v})`,
        ],
        note: 'A client for the service. The timer lets it ask every two seconds, so that you can see something.',
      });
      methods.push(
        {
          head: `ask_${v}(self)`,
          code: [
            `if not self.${v}_client.service_is_ready():`,
            `    self.get_logger().info('Waiting for ${p.name}')`,
            '    return',
            `request = ${T}.Request()`,
            ...fill,
            `self.${v}_client.call_async(request).add_done_callback(self.on_${v}_answer)`,
          ],
          note: 'Asks without waiting: `call_async` comes back at once, and the node stays free for other work.',
        },
        {
          head: `on_${v}_answer(self, future)`,
          code: [
            'answer = future.result()',
            `self.get_logger().info(f'Answer: ${PY.show(`${p.type}_Response`, 'answer')}')`,
          ],
          note: 'ROS calls this as soon as the answer is there.',
        },
      );
    } else if (p.kind === 'act') {
      threads = true;
      std.add('time');
      imp('rclpy.action', 'ActionServer');
      imp('rclpy.action', 'CancelResponse');
      const fib = p.type === 'example_interfaces/action/Fibonacci';
      init.push({
        code: [
          `self.${v}_server = ActionServer(`,
          '    self,',
          `    ${T},`,
          `    '${p.name}',`,
          `    execute_callback=self.work_on_${v},`,
          '    cancel_callback=lambda goal: CancelResponse.ACCEPT,',
          ')',
        ],
        note: `Offers the action. \`work_on_${v}\` does the job. The last line says that the job may be cancelled.`,
      });
      methods.push({
        head: `work_on_${v}(self, goal)`,
        code: [
          ...(fib ? ['numbers = [0, 1]', 'for _ in range(goal.request.order):'] : ['for step in range(5):']),
          '    if goal.is_cancel_requested:',
          '        goal.canceled()',
          `        return ${T}.Result()`,
          `    feedback = ${T}.Feedback()`,
          ...(fib
            ? ['    numbers.append(numbers[-1] + numbers[-2])', '    feedback.sequence = numbers']
            : PY.fill(`${p.type}_Feedback`, 'feedback').map((l) => `    ${l}`)),
          '    goal.publish_feedback(feedback)',
          '    time.sleep(0.5)',
          'goal.succeed()',
          `result = ${T}.Result()`,
          ...(fib ? ['result.sequence = numbers'] : PY.fill(`${p.type}_Result`, 'result')),
          'return result',
        ],
        note: 'The long job, step by step. After every step, it reports the progress and checks whether somebody wants to cancel. The goal is in `goal.request`.',
      });
    } else if (p.kind === 'goal') {
      imp('rclpy.action', 'ActionClient');
      const fib = p.type === 'example_interfaces/action/Fibonacci';
      init.push({
        code: [
          `self.${v}_client = ActionClient(self, ${T}, '${p.name}')`,
          `self.${v}_timer = self.create_timer(1.0, self.send_${v}_goal)`,
        ],
        note: 'A client for the action. The timer checks once a second whether the server is there.',
      });
      methods.push(
        {
          head: `send_${v}_goal(self)`,
          code: [
            `if not self.${v}_client.server_is_ready():`,
            `    self.get_logger().info('Waiting for ${p.name}')`,
            '    return',
            `self.${v}_timer.cancel()  # one goal is enough`,
            `goal = ${T}.Goal()`,
            ...(fib ? ['goal.order = 5'] : PY.fill(`${p.type}_Goal`, 'goal')),
            `future = self.${v}_client.send_goal_async(goal, feedback_callback=self.on_${v}_news)`,
            `future.add_done_callback(self.on_${v}_accepted)`,
          ],
          note: 'Sends the goal. Everything that follows arrives in one of the three functions below.',
        },
        {
          head: `on_${v}_news(self, news)`,
          code: [`self.get_logger().info(f'News: {news.feedback}')`],
          note: 'Feedback on the way.',
        },
        {
          head: `on_${v}_accepted(self, future)`,
          code: [
            'goal = future.result()',
            'if not goal.accepted:',
            "    self.get_logger().warning('The goal was refused')",
            '    return',
            `goal.get_result_async().add_done_callback(self.on_${v}_result)`,
          ],
          note: 'The server has said yes or no. If it was yes, ask for the result, and do not wait here.',
        },
        {
          head: `on_${v}_result(self, future)`,
          code: ["self.get_logger().info(f'Result: {future.result().result}')"],
          note: 'The job is done.',
        },
      );
    }
  }
  const lost = params.filter((p) => !taken.has(p.name));
  if (lost.length)
    init.push({
      code: lost.map(
        (p) => `self.get_logger().info(f"${p.name} is {self.get_parameter('${p.name}').value}")`,
      ),
      note: 'This is how you read a parameter. Do it where you need the value, so that a change takes effect at once.',
    });
  // A number that goes up, for all who need one.
  const counts = methods.filter((m) => m.code.some((l) => l.includes('self.count')));
  if (counts.length) {
    init.push({
      code: ['self.count = 0'],
      note: 'A number that goes up. What belongs to the node is kept in `self`.',
    });
    for (const m of counts) m.code.unshift('self.count += 1');
  }
  if (threads) imp('rclpy.executors', 'MultiThreadedExecutor');
  const ros = [...from].map(([mod, names]) => `from ${mod} import ${[...names].sort().join(', ')}`);
  ros.sort((a, b) => a.split(' ')[1].localeCompare(b.split(' ')[1]));
  const body = (l, n = 8) =>
    l
      .flatMap((x) => shorter(x, n))
      .map((x) => `${' '.repeat(n)}${x}`)
      .join('\n');
  return {
    path: `${spec.pkg}/${spec.pkg}/${node}.py`,
    chunks: [
      {
        code: `${[...std].map((m) => `import ${m}\n`).join('')}${std.size ? '\n' : ''}import rclpy\n${ros.join('\n')}`,
        note: '`rclpy` is ROS 2 for Python. The other lines bring in `Node`, which every node builds on, and the types of the messages.',
      },
      {
        code: `\n\nclass ${C}(Node):\n    def __init__(self):\n        super().__init__('${node}')`,
        note: `Your node is a class. \`super().__init__\` gives it the name that \`ros2 node list\` shows. \`__init__\` runs once, at the start.`,
      },
      ...init.map((x) => ({ code: body(x.code), note: x.note })),
      ...methods.map((m) => ({ code: `\n    def ${m.head}:\n${body(m.code)}`, note: m.note })),
      {
        code: `\n\ndef main():\n    rclpy.init()\n    rclpy.spin(${C}()${threads ? ', executor=MultiThreadedExecutor()' : ''})\n\n\nif __name__ == '__main__':\n    main()`,
        note: `The program begins here. \`rclpy.init()\` starts ROS. \`rclpy.spin()\` waits for events and calls your functions, until you press Ctrl+C.${threads ? ' With several threads, the node can listen while a job is running.' : ''}`,
      },
    ],
  };
}

// ---- C++ ----
function cpp(spec) {
  const { node, parts } = spec;
  const C = camel(node).replace(/^./, (x) => x.toUpperCase());
  const used = new Set();
  const std = new Set(['memory']);
  const inc = new Set(['rclcpp/rclcpp.hpp']);
  const init = [];
  const methods = [];
  const members = [];
  const usings = new Map();
  const params = parts.filter((p) => p.kind === 'param').map(paramOf);
  let free = params.find((p) => p.kind === 'float' || p.kind === 'string') || null;
  const taken = new Set();
  let threads = false;
  const useParam = (full) => {
    if (!free) return null;
    const p = free;
    if (!CPP.fill(full, 'msg', { param: p }).some((x) => x.includes('get_parameter'))) return null;
    taken.add(p.name);
    free = params.find((q) => (q.kind === 'float' || q.kind === 'string') && !taken.has(q.name)) || null;
    return p;
  };
  for (const p of params)
    init.push({
      code: [`declare_parameter("${p.name}", ${p.cpp});`],
      note: `A setting that can be changed while the node runs: \`ros2 param set /${node} ${p.name} ...\`. The value here is what it starts with.`,
    });
  const log = (what) => `RCLCPP_INFO_STREAM(get_logger(), ${what});`;
  for (const p of parts) {
    if (p.kind === 'param') continue;
    const v = variable(p.name, used);
    const [pk, kind, T] = p.type.split('/');
    const Q = `${pk}::${kind}::${T}`;
    inc.add(`${pk}/${kind}/${snake(T)}.hpp`);
    if (p.kind === 'pub') {
      std.add('chrono');
      const param = useParam(p.type);
      const ms = 1000 / p.hz;
      init.push({
        code: [
          `${v}_pub_ = create_publisher<${Q}>("${p.name}", 10);`,
          `${v}_timer_ = create_wall_timer(${ms}ms, [this]() { send_${v}(); });`,
        ],
        note: `A publisher for \`${T}\` messages. ${DEEP.queue} The timer calls \`send_${v}\` every ${ms} milliseconds. \`[this]() { ... }\` is a small function without a name.`,
      });
      members.push(
        `rclcpp::Publisher<${Q}>::SharedPtr ${v}_pub_;`,
        `rclcpp::TimerBase::SharedPtr ${v}_timer_;`,
      );
      methods.push({
        head: `void send_${v}()`,
        code: [
          `${Q} msg;`,
          ...CPP.fill(p.type, 'msg', { param }),
          `${v}_pub_->publish(msg);`,
          p.hz >= 10
            ? `RCLCPP_INFO_STREAM_THROTTLE(get_logger(), *get_clock(), 1000, "Sent on ${p.name}: " << ${CPP.show(p.type, 'msg')});`
            : log(`"Sent on ${p.name}: " << ${CPP.show(p.type, 'msg')}`),
        ],
        note: `${often(p.hz)}: make a message, fill it, send it. Put your own values here.${param ? ` The parameter \`${param.name}\` is read each time, so a change takes effect at once.` : ''}`,
      });
    } else if (p.kind === 'sub') {
      init.push({
        code: [
          `${v}_sub_ = create_subscription<${Q}>(`,
          `  "${p.name}", 10, [this](${Q}::ConstSharedPtr msg) { on_${v}(*msg); });`,
        ],
        note: `ROS calls \`on_${v}\` for every message on \`${p.name}\`. The name and the type have to be the same as the sender's. ${DEEP.queue}`,
      });
      members.push(`rclcpp::Subscription<${Q}>::SharedPtr ${v}_sub_;`);
      const none = !shown(p.type).length && !GIST[p.type];
      methods.push({
        head: `void on_${v}(const ${Q} & ${none ? '' : 'msg'})`.replace(' )', ')'),
        code: [log(`"Got from ${p.name}: " << ${CPP.show(p.type, 'msg')}`)],
        note: 'What happens when a message arrives. `const ... &` means that the message is only read, and not copied. Keep it short: while this function works, no other one can.',
      });
    } else if (p.kind === 'srv') {
      const sum = p.type === 'example_interfaces/srv/AddTwoInts';
      const empty = !types().get(`${p.type}_Request`).fields.length;
      const fill = sum
        ? ['response->sum = request->a + request->b;']
        : CPP.fill(`${p.type}_Response`, 'response').map((l) => l.replace(/^response\./, 'response->'));
      init.push({
        code: [
          `${v}_service_ = create_service<${Q}>(`,
          `  "${p.name}",`,
          '  [this](',
          `    const ${Q}::Request::SharedPtr request,`,
          `    ${Q}::Response::SharedPtr response) {`,
          `    on_${v}(request, response);`,
          '  });',
        ],
        note: `Offers the service. ROS calls \`on_${v}\` for every question.`,
      });
      members.push(`rclcpp::Service<${Q}>::SharedPtr ${v}_service_;`);
      methods.push({
        head: `void on_${v}(\n    const ${Q}::Request::SharedPtr${sum ? ' request' : ' /* request */'},\n    ${Q}::Response::SharedPtr${fill.length ? ' response' : ' /* response */'})`,
        code: [log(`"Somebody asks ${p.name}"`), ...fill],
        note: `Calculate the answer and put it into \`response\`. It is a pointer, so it is \`->\` and not a dot.${empty || sum ? '' : ' What was asked is in `request`: remove the comment marks around the name when you use it.'}`,
      });
    } else if (p.kind === 'cli') {
      std.add('chrono');
      const sum = p.type === 'example_interfaces/srv/AddTwoInts';
      const fill = sum
        ? ['request->a = ++count_;', 'request->b = 2;']
        : CPP.fill(`${p.type}_Request`, 'request').map((l) => l.replace(/^request\./, 'request->'));
      init.push({
        code: [
          `${v}_client_ = create_client<${Q}>("${p.name}");`,
          `${v}_timer_ = create_wall_timer(2s, [this]() { ask_${v}(); });`,
        ],
        note: 'A client for the service. The timer lets it ask every two seconds, so that you can see something.',
      });
      members.push(
        `rclcpp::Client<${Q}>::SharedPtr ${v}_client_;`,
        `rclcpp::TimerBase::SharedPtr ${v}_timer_;`,
      );
      const none = !shown(`${p.type}_Response`).length;
      methods.push({
        head: `void ask_${v}()`,
        code: [
          `if (!${v}_client_->service_is_ready()) {`,
          `  ${log(`"Waiting for ${p.name}"`)}`,
          '  return;',
          '}',
          `auto request = std::make_shared<${Q}::Request>();`,
          ...fill,
          `${v}_client_->async_send_request(`,
          `  request, [this](rclcpp::Client<${Q}>::SharedFuture${none ? '' : ' future'}) {`,
          `    ${log(none ? '"The answer is there"' : `"Answer: " << ${CPP.show(`${p.type}_Response`, 'future.get()', '->')}`)}`,
          '  });',
        ],
        note: 'Asks without waiting. The function in the brackets is called as soon as the answer is there.',
      });
    } else {
      inc.add('rclcpp_action/rclcpp_action.hpp');
      usings.set(T, Q);
      const fib = p.type === 'example_interfaces/action/Fibonacci';
      if (p.kind === 'act') {
        threads = true;
        std.add('chrono');
        std.add('thread');
        usings.set(`${T}Handle`, `rclcpp_action::ServerGoalHandle<${T}>`);
        const H = `std::shared_ptr<${T}Handle>`;
        init.push({
          code: [
            `${v}_server_ = rclcpp_action::create_server<${T}>(`,
            `  this, "${p.name}",`,
            `  [](const rclcpp_action::GoalUUID &, std::shared_ptr<const ${T}::Goal>) {`,
            '    return rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE;',
            '  },',
            `  [](const ${H}) { return rclcpp_action::CancelResponse::ACCEPT; },`,
            `  [this](const ${H} goal) {`,
            `    std::thread([this, goal]() { work_on_${v}(goal); }).detach();`,
            '  });',
          ],
          note: `Offers the action. Three small functions answer three questions: Do you take this goal? May it be cancelled? And: begin. The job gets a thread of its own, so that the node can listen meanwhile.`,
        });
        members.push(`rclcpp_action::Server<${T}>::SharedPtr ${v}_server_;`);
        const fb = (l) => l.map((x) => `  ${x.replace(/^feedback\./, 'feedback->')}`);
        methods.push({
          head: `void work_on_${v}(const ${H} goal)`,
          code: [
            `auto feedback = std::make_shared<${T}::Feedback>();`,
            `auto result = std::make_shared<${T}::Result>();`,
            ...(fib
              ? ['feedback->sequence = {0, 1};', 'for (int i = 0; i < goal->get_goal()->order; ++i) {']
              : ['for (int step = 0; step < 5; ++step) {']),
            '  if (goal->is_canceling()) {',
            '    goal->canceled(result);',
            '    return;',
            '  }',
            ...(fib
              ? ['  auto & s = feedback->sequence;', '  s.push_back(s[s.size() - 1] + s[s.size() - 2]);']
              : fb(CPP.fill(`${p.type}_Feedback`, 'feedback'))),
            '  goal->publish_feedback(feedback);',
            '  std::this_thread::sleep_for(500ms);',
            '}',
            ...(fib
              ? ['result->sequence = feedback->sequence;']
              : CPP.fill(`${p.type}_Result`, 'result').map((x) => x.replace(/^result\./, 'result->'))),
            'goal->succeed(result);',
          ],
          note: 'The long job, step by step. After every step, it reports the progress and checks whether somebody wants to cancel. The goal is in `goal->get_goal()`.',
        });
      } else {
        std.add('chrono');
        init.push({
          code: [
            `${v}_client_ = rclcpp_action::create_client<${T}>(this, "${p.name}");`,
            `${v}_timer_ = create_wall_timer(1s, [this]() { send_${v}_goal(); });`,
          ],
          note: 'A client for the action. The timer checks once a second whether the server is there.',
        });
        members.push(
          `rclcpp_action::Client<${T}>::SharedPtr ${v}_client_;`,
          `rclcpp::TimerBase::SharedPtr ${v}_timer_;`,
        );
        methods.push({
          head: `void send_${v}_goal()`,
          code: [
            `if (!${v}_client_->action_server_is_ready()) {`,
            `  ${log(`"Waiting for ${p.name}"`)}`,
            '  return;',
            '}',
            `${v}_timer_->cancel();  // one goal is enough`,
            `${T}::Goal goal;`,
            ...(fib ? ['goal.order = 5;'] : CPP.fill(`${p.type}_Goal`, 'goal')),
            `rclcpp_action::Client<${T}>::SendGoalOptions options;`,
            `options.feedback_callback = [this](auto, const std::shared_ptr<const ${T}::Feedback>) {`,
            `  ${log('"News from the server"')}`,
            '};',
            'options.result_callback = [this](const auto & result) {',
            '  const bool worked = result.code == rclcpp_action::ResultCode::SUCCEEDED;',
            `  ${log('"Done. " << (worked ? "It worked" : "It did not work")')}`,
            '};',
            `${v}_client_->async_send_goal(goal, options);`,
          ],
          note: 'Sends the goal. The options say what to do when feedback arrives, and what to do with the result.',
        });
      }
    }
  }
  const lost = params.filter((p) => !taken.has(p.name));
  if (lost.length)
    init.push({
      code: lost.map((p) =>
        log(
          `"${p.name} is " << get_parameter("${p.name}").as_${{ float: 'double', int: 'int', bool: 'bool', string: 'string' }[p.kind]}()`,
        ),
      ),
      note: 'This is how you read a parameter. Do it where you need the value, so that a change takes effect at once.',
    });
  const counts = methods.filter((m) => m.code.some((l) => /\bcount_\b/.test(l)));
  if (counts.length) {
    members.push('int count_ = 0;');
    for (const m of counts) if (!m.code.some((l) => l.includes('++count_'))) m.code.unshift('++count_;');
  }
  if (JSON.stringify([init, methods]).includes('std::to_string')) std.add('string');
  const chrono = JSON.stringify([init, methods]).match(/\d(ms|s)\b/);
  const body = (l, n) =>
    l
      .flatMap((x) => shorterCpp(x, n))
      .map((x) => (x ? `${' '.repeat(n)}${x}` : ''))
      .join('\n');
  return {
    path: `${spec.pkg}/src/${node}.cpp`,
    chunks: [
      {
        code: `${[...std]
          .sort()
          .map((x) => `#include <${x}>`)
          .join('\n')}\n\n${[...inc]
          .sort()
          .map((x) => `#include "${x}"`)
          .join(
            '\n',
          )}${chrono ? '\n\nusing namespace std::chrono_literals;' : ''}${[...usings].map(([t, q]) => `\nusing ${t} = ${q};`).join('')}`,
        note: `\`rclcpp\` is ROS 2 for C++. Every message type has a file of its own, with small letters in its name.${chrono ? ' The line with `chrono_literals` allows times such as `500ms`.' : ''}`,
      },
      {
        code: `\nclass ${C} : public rclcpp::Node\n{\npublic:\n  ${C}() : Node("${node}")\n  {`,
        note: 'Your node is a class that builds on `rclcpp::Node`. The text in the brackets is the name that `ros2 node list` shows. What follows runs once, at the start.',
      },
      ...init.map((x) => ({ code: body(x.code, 4), note: x.note })),
      { code: '  }\n\nprivate:', note: 'Nobody outside the class needs what follows.' },
      ...methods.map((m, i) => ({
        code: `${i ? '\n' : ''}  ${m.head}\n  {\n${body(m.code, 4)}\n  }`,
        note: m.note,
      })),
      {
        code: `${methods.length ? '\n' : ''}${body(members, 2)}\n};`.replace(/^\n?\s*\n};$/, '};'),
        note: 'What the node has to keep. If nobody kept the publisher or the timer, it would be deleted at the end of the constructor. The underscore shows that a name belongs to the object.',
      },
      {
        code: `\nint main(int argc, char ** argv)\n{\n  rclcpp::init(argc, argv);\n  rclcpp::spin(std::make_shared<${C}>());\n  rclcpp::shutdown();\n  return 0;\n}`,
        note: 'The program begins here. `spin` waits for events and calls your functions, until you press Ctrl+C.',
      },
    ],
    threads,
  };
}

// ---- everything together ----
const yaml = (full) => {
  const out = {};
  for (const f of chosen(full).filter((x) => x.type !== 'header' && !x.list)) {
    const v =
      f.type === 'string'
        ? f.path === 'data'
          ? 'Hello'
          : f.path.split('.').pop()
        : f.type === 'bool'
          ? 'true'
          : FLOAT.test(f.type)
            ? Number.isInteger(numberFor(f.path))
              ? `${numberFor(f.path)}.0`
              : numberFor(f.path)
            : 1;
    let o = out;
    const p = f.path.split('.');
    while (p.length > 1) o = o[p.shift()] ??= {};
    o[p[0]] = v;
  }
  const text = (o) =>
    `{${Object.entries(o)
      .map(([k, v]) => `${k}: ${v && typeof v === 'object' ? text(v) : v}`)
      .join(', ')}}`;
  return text(out);
};
/** Commands that show a part of the node from outside. */
function tests(spec) {
  const out = [];
  for (const p of spec.parts) {
    if (p.kind === 'pub') out.push(`ros2 topic echo --once ${p.name}`);
    else if (p.kind === 'sub') out.push(`ros2 topic pub --once ${p.name} ${p.type} "${yaml(p.type)}"`);
    else if (p.kind === 'srv')
      out.push(
        `ros2 service call ${p.name} ${p.type} "${p.type === 'example_interfaces/srv/AddTwoInts' ? '{a: 2, b: 3}' : yaml(`${p.type}_Request`)}"`,
      );
    else if (p.kind === 'act')
      out.push(
        `ros2 action send_goal ${p.name} ${p.type} "${p.type === 'example_interfaces/action/Fibonacci' ? '{order: 5}' : yaml(`${p.type}_Goal`)}" --feedback`,
      );
    else if (p.kind === 'param') out.push(`ros2 param get /${spec.node} ${p.name}`);
  }
  return out;
}

const WS = '~/ros2_ws';
const cmd = (t, c) => ({ t, c });
/** From an empty workspace to a running node: the files of the package, and the steps that make them. */
export function packageSteps({ py, pkg, node, uses, path, text, first = true }) {
  const files = { [path]: text };
  const steps = [];
  steps.push({
    t: 'Make the package',
    md: `A workspace is a folder with a folder \`src\` in it. The package goes in there. After \`--dependencies\`, name everything that the program imports.`,
    items: [
      ...(first ? [cmd(1, `mkdir -p ${WS}/src`)] : []),
      cmd(1, `cd ${WS}/src`),
      cmd(
        1,
        `ros2 pkg create ${pkg} --build-type ${py ? 'ament_python' : 'ament_cmake'} --license Apache-2.0 --dependencies ${uses.join(' ')}`,
      ),
    ],
  });
  steps.push({
    t: 'Write the program',
    md: py
      ? 'The file goes into the inner folder, which has the same name as the package.'
      : 'The file goes into the folder `src` of the package.',
    program: true,
    items: [{ put: `${WS}/src/${path}`, text }],
  });
  if (py) {
    const line = `            '${node} = ${pkg}.${node}:main',\n`;
    steps.push({
      t: 'Give it a name for ros2 run',
      md: 'This line in `setup.py` says: the command on the left starts the function `main` in the file on the right.',
      items: [
        {
          edit: `${WS}/src/${pkg}/setup.py`,
          from: "'console_scripts': [",
          to: `'console_scripts': [\n${line.trimEnd()}`,
          add: line,
        },
      ],
    });
  } else {
    const cm = cmakeCpp(pkg, uses, { [node]: `src/${node}.cpp` });
    files[`${pkg}/CMakeLists.txt`] = cm;
    files[`${pkg}/package.xml`] = packageXmlCpp(pkg, uses);
    steps.push({
      t: 'Tell CMake about it',
      md: 'Three things: build a program from this file, give it the libraries that it uses, and copy it to where `ros2 run` looks.',
      items: [{ put: `${WS}/src/${pkg}/CMakeLists.txt`, text: cm }],
    });
  }
  steps.push({
    t: 'Build it, and run it',
    md: '`colcon build` puts the result into `install/`. With `source`, this terminal learns that the package is there. Every terminal that you open later needs that line, too.',
    items: [
      cmd(1, `cd ${WS}`),
      cmd(1, 'colcon build'),
      cmd(1, 'source install/setup.bash'),
      cmd(1, `ros2 run ${pkg} ${node}`),
    ],
  });
  return { files, steps };
}

export function make(spec) {
  const bad = problems(spec);
  if (bad.length) return { problems: bad };
  const py = spec.lang !== 'cpp';
  const { path, chunks } = py ? python(spec) : cpp(spec);
  const text = `${chunks.map((c) => c.code).join('\n')}\n`;
  const { pkg, node } = spec;
  const mine = (spec.own || []).filter((o) => spec.parts.some((p) => p.type === o.type));
  const uses = [
    ...new Set([
      py ? 'rclpy' : 'rclcpp',
      ...(!py && spec.parts.some((p) => p.kind === 'act' || p.kind === 'goal') ? ['rclcpp_action'] : []),
      ...spec.parts.filter((p) => p.type).map((p) => p.type.split('/')[0]),
    ]),
  ];
  const steps = [];
  const files = {};
  if (mine.length) {
    const faces = mine[0].type.split('/')[0];
    const defs = Object.fromEntries(
      mine.map((o) => [
        o.type
          .split('/')
          .slice(1)
          .join('/')
          .replace(/\/(\w+)$/, `/$1.${o.type.split('/')[1]}`),
        `${o.text.trim()}\n`,
      ]),
    );
    const deps = [
      ...new Set(
        mine.flatMap((o) => {
          const d = types().get(o.type);
          return (d.parts ? Object.values(d.parts) : [d]).flatMap((q) =>
            q.fields
              .map((f) => f.type.split('/'))
              .filter((x) => x.length > 1 && x[0] !== faces)
              .map((x) => x[0]),
          );
        }),
      ),
    ].filter((d) => d !== 'builtin_interfaces' || JSON.stringify(mine).includes('builtin_interfaces'));
    const all = interfaces(faces, defs, deps);
    for (const [f, t] of Object.entries(all)) files[`${faces}/${f}`] = t;
    steps.push({
      t: 'Define your own type',
      md: `A type of your own needs a package of its own. It is always built with CMake, because it becomes code for Python and for C++.`,
      items: [
        cmd(1, `mkdir -p ${WS}/src`),
        cmd(1, `cd ${WS}/src`),
        cmd(1, `ros2 pkg create ${faces} --build-type ament_cmake --license Apache-2.0`),
        ...Object.entries(all).map(([f, t]) => ({ put: `${WS}/src/${faces}/${f}`, text: t })),
      ],
    });
  }
  const { files: more, steps: way } = packageSteps({ py, pkg, node, uses, path, text, first: !mine.length });
  Object.assign(files, more);
  steps.push(...way, {
    t: 'Look at it from outside',
    md: 'Do this in a second terminal while the node runs. Stop the node with Ctrl+C in the first one.',
    items: [
      cmd(2, `source ${WS}/install/setup.bash`),
      cmd(2, `ros2 node info /${node}`),
      ...tests(spec).map((c) => cmd(2, c)),
    ],
  });
  return {
    problems: [],
    pkg,
    node,
    lang: py ? 'py' : 'cpp',
    path,
    program: chunks,
    text,
    uses,
    files,
    steps,
  };
}
