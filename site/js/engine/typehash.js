// The fingerprint of an interface, as in REP 2011: SHA-256 over a JSON text
// of all fields. Two programs with the same fingerprint understand each other.
const ID = {
  int8: 2,
  uint8: 3,
  int16: 4,
  uint16: 5,
  int32: 6,
  uint32: 7,
  int64: 8,
  uint64: 9,
  float32: 10,
  float64: 11,
  char: 3,
  bool: 15,
  byte: 16,
  string: 17,
  wstring: 18,
};
const K = [];
const H0 = [];
for (let n = 2; K.length < 64; n++) {
  let p = true;
  for (let i = 2; i * i <= n; i++)
    if (n % i === 0) {
      p = false;
      break;
    }
  if (!p) continue;
  const frac = (x) => Math.floor((x - Math.floor(x)) * 4294967296);
  if (H0.length < 8) H0.push(frac(Math.sqrt(n)));
  K.push(frac(Math.cbrt(n)));
}
export function sha256(bytes) {
  const n = bytes.length;
  const len = ((n + 9 + 63) >> 6) << 6;
  const b = new Uint8Array(len);
  b.set(bytes);
  b[n] = 128;
  const v = new DataView(b.buffer);
  v.setUint32(len - 8, Math.floor((n * 8) / 4294967296));
  v.setUint32(len - 4, (n * 8) >>> 0);
  const h = [...H0];
  const w = new Uint32Array(64);
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < len; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++)
      w[i] =
        (w[i - 16] +
          (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) +
          w[i - 7] +
          (r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10))) |
        0;
    let [A, B, C, D, E, F, G, X] = h;
    for (let i = 0; i < 64; i++) {
      const t = (X + (r(E, 6) ^ r(E, 11) ^ r(E, 25)) + ((E & F) ^ (~E & G)) + K[i] + w[i]) | 0;
      const u = ((r(A, 2) ^ r(A, 13) ^ r(A, 22)) + ((A & B) ^ (A & C) ^ (B & C))) | 0;
      X = G;
      G = F;
      F = E;
      E = (D + t) | 0;
      D = C;
      C = B;
      B = A;
      A = (t + u) | 0;
    }
    [A, B, C, D, E, F, G, X].forEach((x, i) => {
      h[i] = (h[i] + x) | 0;
    });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('');
}
const type = (id, nested = '', cap = 0, str = 0) =>
  `{"type_id": ${id}, "capacity": ${cap}, "string_capacity": ${str}, "nested_type_name": "${nested}"}`;
const field = (f) => {
  const nested = f.type.includes('/');
  const str = f.max || 0;
  const base = nested ? 1 : str ? (f.type === 'string' ? 21 : 22) : ID[f.type];
  const a = f.arr;
  const id = !a ? base : base + (a.fixed ? 48 : a.bound ? 96 : 144);
  return `{"name": "${f.name}", "type": ${type(id, nested ? f.type : '', a ? a.n || 0 : 0, str)}}`;
};
const text = (name, fields) => `{"type_name": "${name}", "fields": [${fields.join(', ')}]}`;
const EMPTY = `{"name": "structure_needs_at_least_one_member", "type": ${type(3)}}`;

export function rihs01(T, full) {
  const own = new Map();
  const refs = new Set();
  const need = (n) => {
    if (refs.has(n)) return;
    refs.add(n);
    if (own.has(n)) return;
    for (const f of T.get(n).fields) if (f.type.includes('/')) need(f.type);
  };
  const plain = (n) => text(n, T.get(n).fields.length ? T.get(n).fields.map(field) : [EMPTY]);
  const d = T.get(full);
  let top;
  const service = (n, q, a) => {
    const e = `${n}_Event`;
    const sub = (name, t, id = 1, cap = 0) => `{"name": "${name}", "type": ${type(id, t, cap)}}`;
    own.set(
      e,
      text(e, [
        sub('info', 'service_msgs/msg/ServiceEventInfo'),
        sub('request', q, 97, 1),
        sub('response', a, 97, 1),
      ]),
    );
    own.set(n, text(n, [sub('request_message', q), sub('response_message', a), sub('event_message', e)]));
    for (const x of [q, a, 'service_msgs/msg/ServiceEventInfo']) need(x);
    refs.add(e);
  };
  if (d.kind === 'msg' || !d.parts) {
    for (const f of d.fields) if (f.type.includes('/')) need(f.type);
    top = plain(full);
  } else if (d.kind === 'srv') {
    service(full, `${full}_Request`, `${full}_Response`);
    top = own.get(full);
  } else {
    const g = `${full}_Goal`;
    const r = `${full}_Result`;
    const b = `${full}_Feedback`;
    const nest = (name, t) => `{"name": "${name}", "type": ${type(1, t)}}`;
    const uuid = nest('goal_id', 'unique_identifier_msgs/msg/UUID');
    const S = `${full}_SendGoal`;
    const R = `${full}_GetResult`;
    const M = `${full}_FeedbackMessage`;
    const at = nest('stamp', 'builtin_interfaces/msg/Time');
    own.set(`${S}_Request`, text(`${S}_Request`, [uuid, nest('goal', g)]));
    own.set(`${S}_Response`, text(`${S}_Response`, [`{"name": "accepted", "type": ${type(15)}}`, at]));
    own.set(`${R}_Request`, text(`${R}_Request`, [uuid]));
    own.set(
      `${R}_Response`,
      text(`${R}_Response`, [`{"name": "status", "type": ${type(2)}}`, nest('result', r)]),
    );
    own.set(M, text(M, [uuid, nest('feedback', b)]));
    for (const n of [S, R]) {
      service(n, `${n}_Request`, `${n}_Response`);
      refs.add(n);
    }
    refs.add(M);
    for (const n of [g, r, b, 'unique_identifier_msgs/msg/UUID', 'builtin_interfaces/msg/Time']) need(n);
    top = text(full, [
      nest('goal', g),
      nest('result', r),
      nest('feedback', b),
      nest('send_goal_service', S),
      nest('get_result_service', R),
      nest('feedback_message', M),
    ]);
  }
  const list = [...refs]
    .filter((n) => n !== full)
    .sort((a, b) => (a < b ? -1 : 1))
    .map((n) => own.get(n) || plain(n));
  return `RIHS01_${sha256(new TextEncoder().encode(`{"type_description": ${top}, "referenced_type_descriptions": [${list.join(', ')}]}`))}`;
}
