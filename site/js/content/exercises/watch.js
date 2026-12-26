// Looks at the work of a learner while it runs: which messages arrive, what the guard says about each
// of them, and what the logger writes. The page calculates the right answer itself, so it does not
// matter how somebody has written the program.
import { T, base, buildGap, packageOf, up } from '../tutor.js';

/** All values of a message in one list: [['position.x', 1.5], ...]. */
export const leaves = (v, at = '') =>
  v === null || typeof v !== 'object'
    ? [[at, v]]
    : Array.isArray(v) || ArrayBuffer.isView(v)
      ? [...v].flatMap((x, i) => leaves(x, `${at}[${i}]`))
      : Object.entries(v).flatMap(([k, x]) => leaves(x, at ? `${at}.${k}` : k));
const same = (a, b) => JSON.stringify(leaves(a)) === JSON.stringify(leaves(b));
export const byHand = (e) => /(^|\/)_/.test(e.by);
const round = (x) => String(Math.round(x * 100) / 100);

/**
 * Follows the messages of a system.
 *   x.topic, x.sensor   where the values come from, and the node that sends them
 *   x.guard, x.param    the node that judges them, and the name of its limit
 *   x.judge(m, limit)   true if this message is bad
 *   x.outs              where the guard says so: [{ topic, says(m, bad), want(bad) }]
 *   x.logger            the node that writes everything down
 *   x.facts             what its line has to show: [{ topic, pick(m) => { name: value }, keep }]
 *   x.alarm             the word in its line when something is bad
 */
export function watch(s, x) {
  const w = {
    x,
    all: [],
    outs: (x.outs || []).map((o) => ({ ...o, open: [], judged: [], extra: 0, kinds: new Set() })),
    facts: new Map(),
    lines: [],
    pids: new Map(),
  };
  s.s.watch = w;
  const keep = (l, v, n) => {
    l.push(v);
    if (l.length > n) l.shift();
  };
  s.g.tap(x.topic, (m, p) => {
    const e = { t: s.now, m, by: p.node.fq };
    keep(w.all, e, 40);
    // Only what the guard gets can be answered: not what came before it listened.
    if (s.subs(x.topic).some((q) => q.node.fq === `/${x.guard}`)) for (const o of w.outs) keep(o.open, e, 40);
  });
  /** A program that was started again begins with a clean sheet. */
  const again = (what, p) => {
    const pid = p.node.proc?.pid;
    const was = w.pids.get(what);
    w.pids.set(what, pid);
    return was !== undefined && was !== pid;
  };
  for (const o of w.outs)
    s.g.tap(o.topic, (m, p) => {
      if (p.node.fq !== `/${x.guard}`) return;
      if (again(o.topic, p)) Object.assign(o, { judged: [], extra: 0, kinds: new Set() });
      let e = o.open.shift();
      while (e && s.now - e.t > 250) e = o.open.shift();
      const limit = s.param(`/${x.guard}`, x.param);
      if (!e) o.extra++;
      else if (typeof limit === 'number') {
        const bad = x.judge(e.m, limit);
        const right = o.says(m, bad);
        keep(o.judged, { ...e, limit, bad, got: m.data, right }, 60);
        if (right) o.kinds.add(bad); // good and bad messages, each at least once
      }
    });
  for (const f of x.facts || [])
    s.g.tap(f.topic, (m) => {
      for (const [k, v] of Object.entries(f.pick(m))) {
        if (!w.facts.has(k)) w.facts.set(k, []);
        keep(w.facts.get(k), v, f.keep || 3);
      }
    });
  if (x.logger)
    s.g.tap('/rosout', (m, p) => {
      if (m.name !== x.logger) return;
      if (again('/rosout', p)) w.lines = [];
      const last = w.lines.at(-1);
      const facts = [...w.facts].map(([k, l]) => [k, [...l]]);
      // Some people write one long line, others several short ones.
      if (last && s.now - last.t < 60) Object.assign(last, { text: `${last.text} ${m.msg}`, facts });
      else keep(w.lines, { t: s.now, text: m.msg, facts }, 60);
    });
  return w;
}
const W = (s) => s.s.watch;
/** The messages of the sensor itself, without those that somebody has sent by hand. */
const own = (s, sensor) => W(s).all.filter((e) => e.by === `/${sensor}`);
const period = (l) => (l.length < 2 ? null : (l.at(-1).t - l[0].t) / (l.length - 1));

// ---- the sensor ----
export function sensorGap(s, { topic, sensor, type, hz, name, faces }) {
  const l = own(s, sensor).slice(-6);
  const pub = s.pubs(topic).find((p) => p.node.fq === `/${sensor}`);
  if (pub && pub.type !== type)
    return `\`${sensor}\` sends messages of the type \`${pub.type}\`. The question asks for \`${type}\`.`;
  if (!l.length || s.now - l.at(-1).t > 2500)
    return `\`${sensor}\` has a publisher, but nothing comes out. Is there a timer, and does its function call \`publish()\`?`;
  const { m } = l.at(-1);
  if (name && m[name[0]] !== name[1])
    return `The field \`${name[0]}\` says \`${m[name[0]] || 'nothing'}\`. The question asks for \`${name[1]}\`.`;
  // In a standard message, a list may stay empty. In our own types, every field has a meaning.
  const hole = faces && Object.entries(m).find(([, v]) => v && typeof v === 'object' && v.length === 0);
  if (hole) return `The list \`${hole[0]}\` is empty. Give it some numbers, for example \`[1.0, 2.0]\`.`;
  if (l.length < 4) return 'The first messages have arrived. Wait a moment.';
  const ms = period(l);
  if (Math.abs(ms - 1000 / hz) > 120 / hz)
    return `A message comes every ${(ms / 1000).toFixed(2)} seconds. The question asks for ${hz} each second. That is \`create_timer(${1 / hz}, ...)\`.`;
  if (l.every((e) => same(e.m, l[0].m)))
    return `Every message of \`${sensor}\` is the same. Let at least one value change, for example with \`math.sin\`.`;
  return null;
}
export const sensorOk = (s, x) => own(s, x.sensor).length >= 5 && sensorGap(s, x) === null;

// ---- the guard ----
export function guardGap(s, { guard, param, limit, topic, calc, value, unit }) {
  const n = s.node(`/${guard}`);
  const { outs, all } = W(s);
  if (!n?.params.has(param))
    return `\`${guard}\` has no parameter \`${param}\` yet. It needs \`self.declare_parameter('${param}', ${limit})\` in \`__init__\`.`;
  if (typeof n.get(param) !== 'number') return `The parameter \`${param}\` is not a number.`;
  for (const { topic: to, judged, extra, want, kinds } of outs) {
    const last = judged.at(-1);
    if (!last || s.now - last.t > 3000)
      return all.length && s.now - all.at(-1).t < 3000
        ? `Messages arrive on \`${topic}\`, but nothing comes out on \`${to}\`. Does the callback calculate, compare and call \`publish()\`?`
        : `\`${guard}\` waits for messages. Is the sensor still running?`;
    if (extra > 5 && extra > judged.length / 2)
      return `\`${guard}\` sends more messages than it gets. Publish in the callback of the subscription, once for each message, and not in a timer.`;
    const wrong = judged.slice(-40).findLast((e) => !e.right);
    if (wrong) {
      // Would it have been right with the limit from the start?
      const old = wrong.limit !== limit && W(s).x.judge(wrong.m, limit) !== wrong.bad;
      return `One answer on \`${to}\` is wrong. For that message, the result is ${round(value(wrong.m))} ${unit} (${calc}), and \`${param}\` is ${round(wrong.limit)}. So ${want(wrong.bad)}. Yours is \`${String(wrong.got).slice(0, 60)}\`.${old ? ` It fits the old limit, ${round(limit)}. Is the parameter read in the callback each time, or only once in \`__init__\`?` : ''}`;
    }
    if (judged.length > 5 && kinds.size < 2)
      return `So far, every value was ${kinds.has(true) ? 'bad' : 'harmless'}. Let the values of the sensor move further up and down, so that the guard has to judge both kinds.`;
  }
  return null;
}
/** The last answers were all right, and there were good messages and bad ones among them. */
export const guardOk = (s) =>
  W(s).outs.every(({ judged, kinds }) => {
    const l = judged.slice(-12);
    return l.length > 4 && l.every((e) => e.right) && s.now - l.at(-1).t < 3000 && kinds.size === 2;
  });
/** The limit was changed, and the guard has judged a message in another way than with the old limit. */
export const followed = (s, limit) =>
  W(s).outs[0].judged.some((e) => e.right && e.limit !== limit && W(s).x.judge(e.m, limit) !== e.bad);
/** A limit that judges the usual values of this sensor in another way. Everybody makes up other values. */
export const otherLimit = (s, { other, limit, value, judge }) => {
  const l = W(s)
    .all.filter((e) => !byHand(e))
    .map((e) => e.m);
  const turns = (x) => l.some((m) => judge(m, x) !== judge(m, limit));
  if (!l.length || turns(other)) return other;
  const near = l.flatMap((m) => [0.9, 1.1].map((f) => Number((value(m) * f).toPrecision(2))));
  return near.find((x) => x > 0 && turns(x)) ?? other;
};
/** Somebody has sent a bad message by hand, and later a good one, and the guard was right both times. */
export const provoked = (s) => {
  const l = W(s).outs[0].judged.filter((e) => byHand(e) && e.right);
  const i = l.findIndex((e) => e.bad);
  return i >= 0 && l.slice(i).some((e) => !e.bad);
};
export const handGap = (s, { topic, type, bad, good }) =>
  W(s).outs[0].judged.some((e) => byHand(e) && e.bad && e.right)
    ? `The guard was right. Now send a message that is within the limit: \`ros2 topic pub --once ${topic} ${type} "${good}"\`.`
    : `Now be the sensor yourself, and send something bad: \`ros2 topic pub --once ${topic} ${type} "${bad}"\`.`;

// ---- the logger ----
const numbers = (t) => (t.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) || []).map(Number);
const near = (a, b) => Math.abs(a - b) <= (Math.abs(b) < 10 ? 0.051 : 0.51);
/** The first fact that this line does not show, or null. The latest values count, and those just before. */
const forgotten = ({ text, facts }) => {
  const n = numbers(text);
  for (const [k, values] of facts)
    if (
      !values.some((v) =>
        typeof v === 'string'
          ? text.includes(v)
          : typeof v === 'number'
            ? n.some((x) => near(x, v))
            : v === null || typeof v === 'boolean',
      )
    )
      return k;
  return null;
};
/** Every value of a message, for the facts of a logger. */
export const allOf = (m) => Object.fromEntries(leaves(m));
export function loggerGap(s, { logger }) {
  const { lines, facts, x } = W(s);
  const last = lines.at(-1);
  if (!last || s.now - last.t > 3000) {
    // print() shows something, too, but nobody else can read it.
    const own = s.progs({ all: true }).findLast((e) => new RegExp(`\\b${logger}$`).test(e.line.trim()));
    return own?.code === null && /^(?!\[(INFO|WARN|ERROR|ros2run)\]).*\S/m.test(own.out)
      ? `\`${logger}\` writes to the terminal, but not to the log. Use \`self.get_logger().info(...)\`: then every line has the time and the name of the node, and other programs can read it on \`/rosout\`.`
      : `\`${logger}\` runs, but it writes nothing when a message arrives. That is \`self.get_logger().info(...)\` in the callback.`;
  }
  for (const f of x.facts)
    if (!s.subs(f.topic).some((e) => e.node.fq === `/${logger}`))
      return `\`${logger}\` does not listen to \`${f.topic}\` yet. Every topic needs a \`create_subscription\` of its own.`;
  const line = lines.slice(-40).findLast(forgotten);
  if (line) {
    const k = forgotten(line);
    const v = line.facts.find(([n]) => n === k)[1].at(-1);
    return `A line of \`${logger}\` does not show \`${k}\` (it was ${typeof v === 'number' ? round(v) : `\`${v}\``}). What comes on another topic has to be kept in \`self\` until the line is written.`;
  }
  if (x.alarm && !lines.some((e) => e.text.includes(x.alarm)))
    return `The lines are right. Now \`${logger}\` needs something bad to write about. Wait until the values cross the limit.`;
  return null;
}
export const loggerOk = (s) => {
  const { lines, x } = W(s);
  const l = lines.slice(-12);
  return (
    l.length > 3 &&
    s.now - l.at(-1).t < 3000 &&
    l.slice(1).every((e) => e.facts.length && !forgotten(e)) &&
    (!x.alarm || lines.some((e) => e.text.includes(x.alarm)))
  );
};

// ---- commands that show how the system is connected ----
/** What: [name, what the command looks like, what its answer has to contain, how to type it]. */
export const commandsOk = (s, list) => list.every((c) => used(s, c));
const used = (s, [, re, out]) =>
  s
    .progs({ all: true })
    .some(
      (r) =>
        re.test(r.line) &&
        [out].flat().every((o) => (o instanceof RegExp ? o.test(r.out) : r.out.includes(o))),
    );
export const commandsGap = (s, list) => {
  const c = list.find((x) => !used(s, x));
  return c ? `Everything runs. Now show it with commands. One is missing: \`${c[3]}\`.` : null;
};
export const lookAround = ({ nodes, topic, guard }) => [
  ['nodes', /^ros2 node list\b/, nodes.map((n) => `/${n}\n`), 'ros2 node list'],
  ['node', /^ros2 node info\b/, /Subscribers:[^]*Publishers:/, `ros2 node info /${guard}`],
  [
    'ends',
    /^ros2 topic info\b.*(-v|--verbose)\b/,
    /Endpoint type: (PUBLISHER|SUBSCRIPTION)/,
    `ros2 topic info ${topic} --verbose`,
  ],
  ['rate', /^(timeout \S+ )?ros2 topic hz\b/, /average rate/, `ros2 topic hz ${topic}`],
];

// ---- packages and types ----
/** What is missing until ROS knows a type. file: 'msg/State.msg'. lines: its fields. */
export function typeGap(s, { ws, faces, file, lines, deps = [], kind = 'message' }) {
  const { fs } = s;
  const root = ws.replace('~', fs.home);
  const k = packageOf(s, faces);
  if (!k) {
    if (!fs.isDir(`${root}/src`))
      return `There is no workspace yet. Make one with \`mkdir -p ${ws}/src\`, and go into it with \`cd ${ws}/src\`.`;
    return `A type of your own needs a package of its own. Go to \`${ws}/src\` and run \`ros2 pkg create ${faces} --build-type ament_cmake${deps.length ? ` --dependencies ${deps.join(' ')}` : ''}\`.`;
  }
  const show = T(k.dir, s);
  if (/<build_type>ament_python/.test(k.xml))
    return `\`${faces}\` is a Python package. Types are always built with CMake. Delete it with \`rm -r ${show}\`, and make it again with \`--build-type ament_cmake\`.`;
  const ext = file.split('.').pop();
  const path = `${k.dir}/${file}`;
  if (!fs.isFile(path)) {
    const other = fs
      .files(k.dir)
      .find((p) => p.endsWith(`.${ext}`) || base(p).toLowerCase() === base(file).toLowerCase());
    return other
      ? `There is a file \`${T(other, s)}\`. It has to be \`${show}/${file}\`, letter by letter: the folder \`${up(file)}\`, and a name that begins with a capital letter.`
      : `The ${kind} is not defined yet. Make the file \`${show}/${file}\`, with one field on each line: first the type, then the name.`;
  }
  const clean = (l) =>
    l
      .replace(/#.*/, '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^(\w+)\/msg\/(\w+)/, '$1/$2');
  const have = fs.read(path).split('\n').map(clean).filter(Boolean);
  for (const [i, want] of lines.entries()) {
    if (have[i] === want) continue;
    if (want === '---')
      return `\`${file}\` needs a line with three dashes, \`---\`, below \`${lines[i - 1]}\`.`;
    const [type, name] = want.split(' ');
    const mine = have.find((l) => l.split(' ')[1] === name);
    return !mine
      ? `\`${file}\` has no field \`${want}\`.`
      : mine.split(' ')[0] !== type
        ? `The field \`${name}\` has the type \`${mine.split(' ')[0]}\` in your file. The question asks for \`${type}\`.`
        : `The fields in \`${file}\` are not in the order of the question. Line ${i + 1} should be \`${want}\`.`;
  }
  if (have.length > lines.length) return `\`${file}\` has one line too many: \`${have[lines.length]}\`.`;
  const cm = fs.isFile(`${k.dir}/CMakeLists.txt`)
    ? fs.read(`${k.dir}/CMakeLists.txt`).replace(/#.*/g, '')
    : '';
  const gen = cm.search(/rosidl_generate_interfaces\s*\(/);
  if (gen < 0)
    return `\`CMakeLists.txt\` does not know the file yet. Above \`ament_package()\`, it needs \`find_package(rosidl_default_generators REQUIRED)\` and \`rosidl_generate_interfaces(\${PROJECT_NAME} "${file}"${deps.length ? ` DEPENDENCIES ${deps.join(' ')}` : ''})\`.`;
  if (!cm.includes(file))
    return `\`rosidl_generate_interfaces\` in \`CMakeLists.txt\` does not name \`"${file}"\`.`;
  if (gen > cm.search(/ament_package\s*\(/))
    return '`rosidl_generate_interfaces(...)` has to stand above `ament_package()` in `CMakeLists.txt`.';
  const call = /rosidl_generate_interfaces\s*\(([^)]*)\)/.exec(cm)?.[1] || '';
  for (const d of ['rosidl_default_generators', ...deps])
    if (!new RegExp(`find_package\\s*\\(\\s*${d}\\b`).test(cm))
      return `\`CMakeLists.txt\` has no \`find_package(${d} REQUIRED)\`.`;
  for (const d of deps)
    if (!new RegExp(`DEPENDENCIES[^)]*\\b${d}\\b`).test(call))
      return `The type uses \`${d}\`. Say so at the end of \`rosidl_generate_interfaces\`: \`DEPENDENCIES ${deps.join(' ')}\`.`;
  if (!/<member_of_group>\s*rosidl_interface_packages\s*</.test(k.xml))
    return `\`package.xml\` of \`${faces}\` needs the line \`<member_of_group>rosidl_interface_packages</member_of_group>\`.`;
  for (const d of ['rosidl_default_generators', 'rosidl_default_runtime', ...deps])
    if (!new RegExp(`<\\w*depend>\\s*${d}\\s*<`).test(k.xml))
      return `\`package.xml\` of \`${faces}\` does not name \`${d}\`.`;
  return buildGap(s, k, faces, null);
}
export const typeOk = (s, { faces, file, lines }) => {
  const [dir, name] = file.replace(/\.\w+$/, '').split('/');
  const k = packageOf(s, faces);
  if (!k || !s.sys.types.has(`${faces}/${dir}/${name}`)) return false;
  const f = `${k.ws}/install/${faces}/share/${faces}/${file}`;
  if (!s.fs.isFile(f)) return false;
  const clean = (l) =>
    l
      .replace(/#.*/, '')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/^(\w+)\/msg\/(\w+)/, '$1/$2');
  return s.fs.read(f).split('\n').map(clean).filter(Boolean).join('|') === lines.join('|');
};
/** Packages that the programs import or include, and package.xml does not name. */
const undeclared = (s, pkg) => {
  const k = packageOf(s, pkg);
  if (!k) return null;
  const used = new Set();
  const take = (d) => {
    if (d !== pkg && (s.sys.pkgs.has(d) || packageOf(s, d) || /^rcl(py|cpp)$/.test(d))) used.add(d);
  };
  for (const f of s.fs.files(k.dir))
    if (f.startsWith(`${k.dir}/${pkg}/`) && f.endsWith('.py'))
      for (const m of s.fs.read(f).matchAll(/^\s*(?:from|import)\s+(\w+)/gm)) take(m[1]);
    else if (/\.(cpp|cc|cxx|hpp|h)$/.test(f))
      for (const m of s.fs.read(f).matchAll(/^\s*#\s*include\s*[<"](\w+)\//gm)) take(m[1]);
  return used.size ? [...used].filter((d) => !new RegExp(`<\\w*depend>\\s*${d}\\s*<`).test(k.xml)) : null;
};
export const dependsOk = (s, pkg) => undeclared(s, pkg)?.length === 0;
export const dependsGap = (s, pkg) => {
  const l = undeclared(s, pkg);
  return l?.length
    ? `\`package.xml\` of \`${pkg}\` does not name ${l.map((d) => `\`${d}\``).join(' and ')}, although your programs import ${l.length > 1 ? 'them' : 'it'}. Add ${l.map((d) => `\`<depend>${d}</depend>\``).join(' and ')}.`
    : null;
};
