// Progress, settings and saved files, kept in this browser.
import { ALL_IDS } from '../content/tracks.js';
import { clean, merge, stable } from './merge.js';
import { cleanExam } from './exam.js';
import { after, dayOf } from './again.js';

const KEY = 'nodetorobot.v1';
const OLD = 'sprue.v1'; // the name of the site before 24 December 2026
const blank = () => ({
  v: 1,
  done: {},
  xp: 0,
  days: [],
  drills: {},
  best: {},
  set: { sound: true, theme: 'auto' },
  files: {},
  last: null,
  at: null,
  start: null,
  read: {},
  course: null,
  solved: [],
  proof: {},
  miss: {},
  log: {},
});
let mem = null;

function load() {
  if (mem) return mem;
  try {
    mem = { ...blank(), ...JSON.parse(localStorage.getItem(KEY) || localStorage.getItem(OLD) || '{}') };
  } catch {
    mem = blank();
  }
  mem.set = { ...blank().set, ...mem.set };
  mem.miss ||= {};
  mem.log ||= {};
  return mem;
}
// Another tab changed something: take it over, so that tabs do not undo each other.
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== KEY || !mem) return;
  mem = null;
  load();
  listeners.forEach((f) => f(mem));
});
function save() {
  let saved = true;
  try {
    localStorage.setItem(KEY, JSON.stringify(mem));
  } catch {
    saved = false; // The session still works. Let the editor warn before a reload.
  }
  listeners.forEach((f) => f(mem));
  return saved;
}
const listeners = new Set();
const today = () => dayOf();

export const RANKS = [
  [0, 'Newcomer'],
  [400, 'Tinkerer'],
  [1300, 'Builder'],
  [2800, 'Integrator'],
  [4600, 'Navigator'],
  [7000, 'Robot engineer'],
];

export const store = {
  get data() {
    return load();
  },
  on(f) {
    listeners.add(f);
    return () => listeners.delete(f);
  },
  fitted() {
    return new Set(ALL_IDS.filter((id) => load().done[id]));
  },
  isDone: (id) => !!load().done[id],
  // What to do next: the first open level after the last one you finished, or
  // after the place where you chose to begin; then whatever is still open.
  next() {
    const d = load();
    const open = (id) => !d.done[id];
    const last = d.at || ALL_IDS.filter((id) => d.done[id]).at(-1);
    const from = last ? ALL_IDS.indexOf(last) : d.start ? ALL_IDS.findIndex((id) => id[0] === d.start) : 0;
    return ALL_IDS.slice(Math.max(0, from)).find(open) || ALL_IDS.find(open) || null;
  },
  begin(track) {
    load().start = track;
    save();
  },
  finish(id, { clean, ms, xp }) {
    const d = load();
    const old = d.done[id];
    const gain = old ? (clean && !old.clean ? 50 : 0) : xp + (clean ? 50 : 0);
    d.done[id] = { at: today(), clean: clean || !!old?.clean, ms: Math.min(ms, old?.ms ?? Infinity) };
    d.xp += gain;
    d.at = id;
    mark(d, 1);
    save();
    return gain;
  },
  // The course on the levels page. '' means: taken away on purpose.
  setCourse(packed) {
    load().course = packed;
    save();
  },
  // The answers of "How was it?". They go into the report and nowhere else.
  setSurvey(x) {
    load().survey = x;
    save();
  },
  // The practice for a lab exam: only what is given changes.
  setExam(x) {
    const d = load();
    const e = cleanExam(d.exam);
    for (const [k, v] of Object.entries(x))
      e[k] = v && typeof v === 'object' && k !== 'plan' ? { ...e[k], ...v } : v;
    d.exam = cleanExam(e);
    mark(d);
    save();
  },
  examDone(id, { clean, ms }) {
    const d = load();
    const old = cleanExam(d.exam).tasks[id];
    const gain = old ? (clean && !old.clean ? 50 : 0) : 150 + (clean ? 50 : 0);
    d.xp += gain;
    mark(d, 1);
    this.setExam({
      tasks: {
        [id]: { at: old?.at || today(), ms: Math.min(ms, old?.ms ?? Infinity), clean: clean || !!old?.clean },
      },
    });
    return gain;
  },
  // The last broken robots that were repaired, and with which commands. This
  // is what a teacher sees in a report.
  solved(x) {
    const d = load();
    d.solved = [...d.solved, x].slice(-40);
    save();
  },
  // The programs behind a best result, so that anybody can run them again.
  proof(id, x) {
    load().proof[id] = x;
    save();
  },
  // A repair is over. If it needed help, it comes back in the next days.
  look(id, clean) {
    const d = load();
    const e = after(d.miss[id], clean, today());
    if (!e || e === d.miss[id]) return null;
    d.miss[id] = e;
    save();
    return e;
  },
  drill(id, ms, clean) {
    const d = load();
    const e = d.drills[id] || { n: 0, best: null };
    e.n++;
    e.best = Math.min(ms, e.best ?? Infinity);
    d.drills[id] = e;
    const gain = clean ? 60 : 40;
    d.xp += gain;
    mark(d, 1);
    save();
    return gain;
  },
  // Exercises count like broken robots: how often a kind was solved, and how fast.
  exercise(id, ms, clean) {
    const d = load();
    const e = (d.exercises ??= {})[id] || { n: 0, best: null };
    e.n++;
    e.best = Math.min(ms, e.best ?? Infinity);
    d.exercises[id] = e;
    const gain = (e.n === 1 ? 200 : 100) + (clean ? 50 : 0);
    d.xp += gain;
    mark(d, 1);
    save();
    return gain;
  },
  // An exercise as in an exam: the best result of every kind stays. r: { no, got, of, ms }
  paper(kind, r) {
    const d = load();
    const old = (d.papers ??= {})[kind];
    const best =
      !old || r.got / r.of > old.got / old.of || (r.got / r.of === old.got / old.of && r.ms < old.ms);
    if (best) d.papers[kind] = { ...r, at: new Date().toISOString().slice(0, 10) };
    mark(d);
    save();
    return best;
  },
  // The best result of a challenge. Better medals are worth more experience.
  trial(id, score, medal, less) {
    const d = load();
    const old = d.best[id];
    const W = { bronze: 80, silver: 140, gold: 200 };
    const gain = Math.max(0, (W[medal] || 0) - (W[old?.medal] || 0));
    const up = !old || (less ? score < old.score : score > old.score);
    d.best[id] = {
      score: up ? score : old.score,
      medal: gain ? medal : old?.medal || medal || null,
      at: up ? today() : old.at,
      n: (old?.n || 0) + 1,
      less: !!less,
    };
    d.xp += gain;
    mark(d, gain ? 1 : 0);
    save();
    return gain;
  },
  streak() {
    const s = new Set(load().days);
    let n = 0;
    const d = new Date();
    const f = () =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (!s.has(f())) d.setDate(d.getDate() - 1);
    while (s.has(f())) {
      n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  },
  rank() {
    const x = load().xp;
    let r = RANKS[0];
    let nx = null;
    for (const k of RANKS)
      if (x >= k[0]) r = k;
      else {
        nx = k;
        break;
      }
    return { name: r[1], from: r[0], next: nx?.[1], at: nx?.[0], xp: x };
  },
  set(k, v) {
    load().set[k] = v;
    save();
  },
  // Remembers which concept pages have been read.
  read(id) {
    const d = load();
    if (d.read[id]) return;
    d.read[id] = today();
    save();
  },
  files(id) {
    return load().files[id];
  },
  saveFiles(id, f) {
    const d = load();
    if (f) d.files[id] = f;
    else delete d.files[id];
    d.last = id;
    return save();
  },
  // Progress without files and settings: what a file or an account keeps.
  progress: () => clean(load()),
  // Adds progress from somewhere else: a file, or another device.
  take(x, { owner } = {}) {
    const d = load();
    const was = stable(clean(d));
    const now = merge(d, x);
    const same = stable(now) === was && (owner === undefined || owner === d.owner);
    if (!same) {
      Object.assign(d, now);
      if (owner !== undefined) d.owner = owner;
      save();
    }
    return now;
  },
  // Another person has signed in. What the one before has here, files
  // included, is put aside and comes back when that person does.
  switchTo(owner, x) {
    const d = load();
    if (d.owner)
      try {
        localStorage.setItem(`${KEY}.${d.owner}`, JSON.stringify(d));
      } catch {
        throw new Error(
          'This browser has no room for a second person. Save the progress to a file, delete it here, and sign in again.',
        );
      }
    let next = blank();
    try {
      next = { ...next, ...JSON.parse(localStorage.getItem(`${KEY}.${owner}`) || '{}') };
      localStorage.removeItem(`${KEY}.${owner}`);
    } catch {
      /* then it starts empty */
    }
    mem = { ...next, ...merge(next, x), set: d.set, owner };
    save();
    return clean(mem);
  },
  takeFiles(files, replace) {
    const d = load();
    let n = 0;
    for (const [k, f] of Object.entries(files))
      if (replace || !d.files[k]) {
        d.files[k] = f;
        n++;
      }
    save();
    return n;
  },
  reset() {
    mem = blank();
    save();
  },
};
// Today was a day of learning. done: how many things were finished just now.
function mark(d, done = 0) {
  const t = today();
  if (done) d.log[t] = (d.log[t] || 0) + done;
  if (!d.days.includes(t)) d.days.push(t);
  if (d.days.length > 400) d.days.shift();
}
