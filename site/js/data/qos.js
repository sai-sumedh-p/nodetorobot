// The rules by which a publisher and a subscriber connect or do not, and a
// reader for the output of `ros2 topic info --verbose`.
export const PRESETS = {
  default: ['Normal (10)', { rel: 'reliable', dur: 'volatile', hist: 'keep_last', depth: 10 }],
  sensor: ['Sensor data', { rel: 'best_effort', dur: 'volatile', hist: 'keep_last', depth: 5 }],
  latched: [
    'Kept for latecomers (map, robot model)',
    { rel: 'reliable', dur: 'transient_local', hist: 'keep_last', depth: 1 },
  ],
  services: ['Services', { rel: 'reliable', dur: 'volatile', hist: 'keep_last', depth: 10 }],
  params: ['Parameters', { rel: 'reliable', dur: 'volatile', hist: 'keep_last', depth: 1000 }],
};
const T = (ms) => (ms === null || ms === undefined || ms === Infinity ? Infinity : ms);
const say = (ms) => (T(ms) === Infinity ? 'no limit' : `${ms} ms`);
export function checkQos(p, s) {
  const bad = [];
  const hint = [];
  if (s.rel === 'reliable' && p.rel === 'best_effort')
    bad.push([
      'RELIABILITY',
      'The listener insists on every message, but the sender only promises its best effort.',
      'Let the listener use best effort (for sensors), or make the sender reliable.',
    ]);
  if (s.dur === 'transient_local' && p.dur === 'volatile')
    bad.push([
      'DURABILITY',
      'The listener wants the last message from before it started, but the sender keeps none.',
      'Make the sender transient local, or let the listener be volatile.',
    ]);
  if (T(p.deadline) > T(s.deadline))
    bad.push([
      'DEADLINE',
      `The listener expects a message at least every ${say(s.deadline)}, the sender promises ${say(p.deadline)}.`,
      'The deadline of the sender must be equal or shorter.',
    ]);
  const L = { automatic: 0, manual_by_topic: 1 };
  if ((L[p.live] || 0) < (L[s.live] || 0))
    bad.push([
      'LIVELINESS',
      'The listener wants a sign of life from the program itself, the sender leaves that to the middleware.',
      'Set liveliness to manual_by_topic on the sender and call assert_liveliness().',
    ]);
  if (T(p.lease) > T(s.lease))
    bad.push([
      'LIVELINESS_LEASE_DURATION',
      `The listener wants a sign of life every ${say(s.lease)}, the sender promises ${say(p.lease)}.`,
      'The lease of the sender must be equal or shorter.',
    ]);
  if (!bad.length) {
    if (p.dur === 'transient_local' && s.dur !== 'transient_local')
      hint.push(
        'The sender keeps its last messages, but this listener does not ask for them. If it starts late, it gets nothing until the next message.',
      );
    if (s.rel === 'best_effort' && p.rel === 'reliable')
      hint.push('They connect, and lost messages are not sent again to this listener.');
    if (p.dur === 'transient_local' && s.dur === 'transient_local')
      hint.push(
        `A late listener gets the last ${Math.min(p.depth || 1, s.depth || 1)} message${Math.min(p.depth || 1, s.depth || 1) > 1 ? 's' : ''} at once.`,
      );
    if (s.hist === 'keep_last' && s.depth > 100)
      hint.push(`With a depth of ${s.depth}, a slow listener works on very old messages.`);
    if (s.hist === 'keep_all')
      hint.push('Keep all has no limit. If the listener is slower than the sender, its memory fills up.');
    if (Number.isFinite(T(p.lifespan))) hint.push(`Messages older than ${say(p.lifespan)} are thrown away.`);
  }
  return { ok: !bad.length, bad, hint };
}
export function readInfo(text) {
  const out = [];
  let e = null;
  const num = (v) =>
    /infinite/i.test(v) || /9223372036/.test(v)
      ? Infinity
      : /^(\d+) nanoseconds/.test(v)
        ? Number(/^(\d+)/.exec(v)[1]) / 1e6
        : Infinity;
  for (const raw of text.split('\n')) {
    const m = /^\s*([^:]+):\s*(.*?)\s*$/.exec(raw);
    if (!m) continue;
    const [, k, v] = m;
    if (/^Node name$/i.test(k)) {
      e = { node: v, live: 'automatic' };
      out.push(e);
    } else if (!e) continue;
    else if (/^Node namespace$/i.test(k)) e.node = `${v === '/' ? '' : v}/${e.node}`;
    else if (/^Topic type$/i.test(k)) e.type = v;
    else if (/^Topic type hash$/i.test(k)) e.hash = v;
    else if (/^Endpoint type$/i.test(k)) e.kind = v.startsWith('PUB') ? 'pub' : 'sub';
    else if (/^Reliability$/i.test(k)) e.rel = v.toLowerCase();
    else if (/^Durability$/i.test(k)) e.dur = v.toLowerCase();
    else if (/^History/i.test(k)) {
      const h = /(KEEP_\w+)(?: \((\d+)\))?/.exec(v);
      e.hist = h ? h[1].toLowerCase() : 'unknown';
      e.depth = h?.[2] ? Number(h[2]) : undefined;
    } else if (/^Deadline$/i.test(k)) e.deadline = num(v);
    else if (/^Lifespan$/i.test(k)) e.lifespan = num(v);
    else if (/^Liveliness$/i.test(k)) e.live = v.toLowerCase();
    else if (/^Liveliness lease/i.test(k)) e.lease = num(v);
  }
  return out.filter((x) => x.kind && x.rel);
}
const ms = (v) => Number.isFinite(T(v)) && v !== undefined && v !== null;
export function codeFor(q, side) {
  const py = [
    `from rclpy.qos import DurabilityPolicy, HistoryPolicy, LivelinessPolicy, QoSProfile, ReliabilityPolicy`,
    ...(ms(q.deadline) || ms(q.lifespan) || ms(q.lease) ? ['from rclpy.duration import Duration'] : []),
    '',
    'qos = QoSProfile(',
    `    history=HistoryPolicy.${q.hist.toUpperCase()},`,
    ...(q.hist === 'keep_last' ? [`    depth=${q.depth},`] : []),
    `    reliability=ReliabilityPolicy.${q.rel.toUpperCase()},`,
    `    durability=DurabilityPolicy.${q.dur.toUpperCase()},`,
    ...(ms(q.deadline) ? [`    deadline=Duration(nanoseconds=${q.deadline} * 1_000_000),`] : []),
    ...(ms(q.lifespan) ? [`    lifespan=Duration(nanoseconds=${q.lifespan} * 1_000_000),`] : []),
    ...(q.live === 'manual_by_topic' ? ['    liveliness=LivelinessPolicy.MANUAL_BY_TOPIC,'] : []),
    ...(ms(q.lease) ? [`    liveliness_lease_duration=Duration(nanoseconds=${q.lease} * 1_000_000),`] : []),
    ')',
    side === 'pub'
      ? "self.pub = self.create_publisher(String, 'topic', qos)"
      : "self.create_subscription(String, 'topic', self.callback, qos)",
  ];
  const cpp = [
    `auto qos = rclcpp::QoS(${q.hist === 'keep_all' ? 'rclcpp::KeepAll()' : `rclcpp::KeepLast(${q.depth})`})`,
    `  .${q.rel}()`,
    `  .${q.dur === 'volatile' ? 'durability_volatile' : 'transient_local'}()`,
    ...(ms(q.deadline) ? [`  .deadline(std::chrono::milliseconds(${q.deadline}))`] : []),
    ...(ms(q.lifespan) ? [`  .lifespan(std::chrono::milliseconds(${q.lifespan}))`] : []),
    ...(q.live === 'manual_by_topic' ? ['  .liveliness(rclcpp::LivelinessPolicy::ManualByTopic)'] : []),
    ...(ms(q.lease) ? [`  .liveliness_lease_duration(std::chrono::milliseconds(${q.lease}))`] : []),
  ];
  cpp[cpp.length - 1] += ';';
  cpp.push(
    side === 'pub'
      ? 'pub_ = create_publisher<String>("topic", qos);'
      : 'sub_ = create_subscription<String>("topic", qos, callback);',
  );
  const cli = `ros2 topic ${side === 'pub' ? 'pub /topic std_msgs/msg/String "{data: hi}"' : 'echo /topic'} --qos-reliability ${q.rel} --qos-durability ${q.dur}${q.hist === 'keep_all' ? ' --qos-history keep_all' : ` --qos-depth ${q.depth}`}`;
  return {
    py: py.join('\n').replace(/, LivelinessPolicy/, q.live === 'manual_by_topic' ? ', LivelinessPolicy' : ''),
    cpp: cpp.join('\n'),
    cli,
  };
}
