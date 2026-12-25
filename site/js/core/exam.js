// What the practice for a lab exam remembers: tasks, code by heart, questions
// of the viva, the test before and after, and the plan. No page needed, so the
// tests use the same code.
import { CODES, TASKS, TASK_IDS, TEST_SIZE } from '../content/examlist.js';

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const DATE = /^\d{4}-\d\d-\d\d$/;
const num = (x, lo, hi, or) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : or;
const day = (x) => (typeof x === 'string' && DATE.test(x) ? x : null);
export const dayOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const cleanTest = (t) => {
  const x = obj(t);
  const n = TEST_SIZE;
  if (!['a', 'b'].includes(x.form) || !Array.isArray(x.said) || x.said.length !== n) return null;
  return {
    form: x.form,
    said: x.said.map((k) => (Number.isInteger(k) && k >= 0 && k < 4 ? k : -1)),
    at: typeof x.at === 'string' ? x.at.slice(0, 16) : '',
    ms: Math.round(num(x.ms, 0, 1e9, 0)),
  };
};

export function cleanExam(x) {
  const d = obj(x);
  const out = { tasks: {}, code: {}, viva: {}, test: {}, plan: null };
  for (const id of TASK_IDS) {
    const t = obj(d.tasks)[id];
    if (t)
      out.tasks[id] = { at: day(t.at) || '2026-12-25', ms: num(t.ms, 0, 1e9, 0), clean: t.clean === true };
  }
  for (const id of Object.keys(CODES)) {
    const c = Math.round(num(obj(d.code)[id], 0, 2, 0));
    if (c) out.code[id] = c;
  }
  for (const [k, v] of Object.entries(obj(d.viva)).slice(0, 300))
    if (/^[\w-]{1,30}$/.test(k) && Array.isArray(v))
      out.viva[k] = [Math.round(num(v[0], 0, 5, 0)), day(v[1]) || '2026-12-25'];
  for (const k of ['before', 'after']) {
    const t = cleanTest(obj(d.test)[k]);
    if (t) out.test[k] = t;
  }
  const p = obj(d.plan);
  if (day(p.date))
    out.plan = {
      date: p.date,
      hours: num(p.hours, 1, 12, 3),
      linux: p.linux === true,
      python: p.python === true,
    };
  return out;
}
export const emptyExam = (d) =>
  !d ||
  (!Object.keys(d.tasks).length &&
    !Object.keys(d.code).length &&
    !Object.keys(d.viva).length &&
    !Object.keys(d.test).length &&
    !d.plan);
// Two places become one: what somebody can do is never lost.
export function mergeExam(x, y) {
  const a = cleanExam(x);
  const b = cleanExam(y);
  const out = cleanExam(a);
  for (const [k, t] of Object.entries(b.tasks)) {
    const o = out.tasks[k];
    out.tasks[k] = o
      ? { at: o.at < t.at ? o.at : t.at, ms: Math.min(o.ms, t.ms), clean: o.clean || t.clean }
      : t;
  }
  for (const [k, n] of Object.entries(b.code)) out.code[k] = Math.max(out.code[k] || 0, n);
  for (const [k, v] of Object.entries(b.viva)) if (!out.viva[k] || out.viva[k][0] < v[0]) out.viva[k] = v;
  if (b.test.before && (!out.test.before || b.test.before.at < out.test.before.at))
    out.test.before = b.test.before;
  if (b.test.after && (!out.test.after || b.test.after.at > out.test.after.at)) out.test.after = b.test.after;
  out.plan ??= b.plan;
  return out;
}

// ---- the test before and after ----
// said holds the number of the chosen answer, 0 is the right one, -1 is "I do not know".
export const scoreOf = (t) => (t ? t.said.filter((k) => k === 0).length : null);

// ---- questions of the viva ----
export function parseViva(text) {
  const out = [];
  let g = null;
  let q = null;
  for (const l of text.replace(/\r/g, '').split('\n')) {
    let m;
    if ((m = /^# (\w+) (.+)$/.exec(l))) out.push((g = { id: m[1], name: m[2], items: [] }));
    else if ((m = /^## (\w+): (.+)$/.exec(l))) g.items.push((q = { id: m[1], q: m[2], a: '', group: g.id }));
    else if ((m = /^@more ([\w-]+)$/.exec(l))) q.more = m[1];
    else if (q && l.trim()) q.a += (q.a ? '\n' : '') + l;
  }
  return out;
}
// A box from 0 (new) to 5 (safe). Who knows an answer sees the question again
// after a longer and longer time, who does not sees it in the same round.
const REST = [0, 0, 1, 2, 4, 7];
export const later = (box, today) => {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() + REST[box]);
  return dayOf(d);
};
export const known = (viva, id) => (viva[id]?.[0] || 0) >= 2;
export function nextQuestions(all, viva, today, n = 10) {
  const due = all
    .filter((q) => viva[q.id] && viva[q.id][1] <= today && viva[q.id][0] < 5)
    .sort((a, b) => viva[a.id][0] - viva[b.id][0]);
  const fresh = all.filter((q) => !viva[q.id]);
  const half = Math.ceil(n / 2);
  const old = due.slice(0, Math.max(half, n - fresh.length));
  const rest = all
    .filter((q) => viva[q.id] && !old.includes(q))
    .sort((a, b) => viva[a.id][0] - viva[b.id][0]);
  return [...old, ...fresh.slice(0, n - old.length), ...rest].slice(0, n);
}

// ---- the plan ----
// In the order in which things matter in an exam. If the time is short, the
// end of the list falls away. The minutes are for somebody who is new.
export const BLOCKS = [
  { t: 'The terminal', skip: 'linux', items: ['l1', 'l2'] },
  { t: 'What ROS 2 is, and how programs talk', items: ['concepts/ros2', 'a1', 'a2', 'a3', 'a4'] },
  { t: 'Services, parameters and actions', items: ['b1', 'b2', 'b3'] },
  { t: 'Just enough Python', skip: 'python', items: ['p1', 'p2', 'p3', 'p5'] },
  { t: 'Your own package and your own node', items: ['c1', 'c2', 'c3'] },
  {
    t: 'Publisher and subscriber by heart',
    items: ['exam/code/talker', 'exam/code/listener', 'exam-talker'],
  },
  { t: 'Work with commands only', items: ['b4', 'exam-commands'] },
  { t: 'Drive the turtle', items: ['exam/code/circle', 'exam-circle'] },
  {
    t: 'Service and client by heart',
    items: ['c5', 'exam/code/add_server', 'exam/code/add_client', 'exam-adder'],
  },
  { t: 'Launch files', items: ['a5', 'c6', 'exam/code/twins', 'exam-launch'] },
  { t: 'Control and the square', items: ['c4', 'exam-square'] },
  { t: 'Robot models', items: ['concepts/urdf', 'd4', 'exam-base'] },
  { t: 'Types of your own', items: ['exam-interface'] },
  { t: 'Action server', items: ['exam/code/fibonacci_server', 'exam-fibonacci'] },
  { t: 'Maps and navigation', items: ['concepts/slam', 'f3', 'f4'] },
];
const between = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 864e5);
const plus = (a, n) => {
  const d = new Date(`${a}T12:00:00`);
  d.setDate(d.getDate() + n);
  return dayOf(d);
};
// minutes(id) says how long something takes. Whoever is new needs more.
export function planFor({ date, today, hours, linux, python, restOfToday = Infinity }, minutes) {
  const left = between(today, date);
  if (left < 1) return { left, days: [], spare: [] };
  const pace = linux && python ? 1.4 : linux || python ? 1.6 : 1.8;
  const cost = (id) => Math.round((minutes(id) * (/^(concepts|exam\/)/.test(id) ? 1 : pace)) / 5) * 5;
  const roomOf = (d) => Math.min(hours * 60, d.date === today ? restOfToday : Infinity);
  const days = Array.from({ length: left }, (_, i) => ({ date: plus(today, i), parts: [], min: 0 }));
  const last = days.at(-1);
  const spare = [];
  const put = (d, t, items) => {
    d.parts.push({ t, items });
    d.min += items.reduce((n, i) => n + cost(i), 0);
  };
  put(days[0], 'Before you begin', ['exam/before']);
  if (left > 1) for (const d of days.slice(1, -1)) put(d, 'To warm up: ten questions', ['exam/viva']);
  // The last day has nothing new: rehearse, repeat, sleep.
  const rehearse = () => {
    const did = days.flatMap((d) => d.parts.flatMap((p) => p.items));
    put(last, 'The rehearsal', ['exam-talker', did.includes('exam-adder') ? 'exam-adder' : 'exam-circle']);
    put(last, 'Repeat', ['exam/viva', 'exam/sheet', 'exam/after']);
  };
  const learn = left > 1 ? days.slice(0, -1) : days;
  let i = 0;
  let full = false;
  for (const b of BLOCKS) {
    if ((b.skip === 'linux' && linux) || (b.skip === 'python' && python)) continue;
    let open = [...b.items];
    while (open.length && !full) {
      const d = learn[i];
      const take = [];
      let m = d.min + (left === 1 ? 45 : 0);
      while (
        open.length &&
        (m + cost(open[0]) <= roomOf(d) * 1.08 ||
          (!take.length && !d.parts.some((p) => p.t !== 'Before you begin' && !p.t.startsWith('To warm up'))))
      ) {
        m += cost(open[0]);
        take.push(open.shift());
      }
      if (take.length) put(d, b.t, take);
      if (open.length) {
        i++;
        if (i >= learn.length) full = true;
      }
    }
    if (open.length) spare.push({ t: b.t, items: open });
  }
  if (left > 1) rehearse();
  else put(days[0], 'In the evening', ['exam/viva', 'exam/sheet']);
  return { left, days, spare, cost };
}
export const taskMinutes = (id) => TASKS[id]?.[2] ?? 0;
