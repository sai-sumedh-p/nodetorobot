// Progress from two places becomes one, and nothing that was reached is lost.
// No browser needed, so the tests use the same code.
import { ALL_IDS, TRACKS } from '../content/tracks.js';
import { BOSSES } from '../content/levels.js';
import { cleanExam, emptyExam, mergeExam } from './exam.js';
import { EXERCISE_IDS } from '../content/exerciselist.js';

const DATE = /^\d{4}-\d\d-\d\d$/;
const KEY = /^[\w-]{1,40}$/;
const MEDAL = { bronze: 1, silver: 2, gold: 3 };
const num = (x, lo, hi, or) =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : or;
const date = (x) => (typeof x === 'string' && DATE.test(x) ? x : null);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const early = (a, b) => (!a ? b : !b ? a : a < b ? a : b);
const ids = new Set(ALL_IDS);
const tracks = new Set(TRACKS.map((t) => t.id));

// Takes over only what makes sense: files and servers may contain anything.
export function clean(x) {
  const d = obj(x);
  const out = {
    done: {},
    drills: {},
    best: {},
    read: {},
    days: [],
    xp: Math.round(num(d.xp, 0, 1e6, 0)),
    at: ids.has(d.at) ? d.at : null,
    start: tracks.has(d.start) ? d.start : null,
    course: typeof d.course === 'string' && /^[\w-]{0,30000}$/.test(d.course) ? d.course : null,
  };
  for (const [k, v] of Object.entries(obj(d.done)))
    if (ids.has(k))
      out.done[k] = { at: date(v?.at) || '2026-12-24', clean: v?.clean === true, ms: num(v?.ms, 0, 1e9, 0) };
  for (const [k, v] of Object.entries(obj(d.drills)).slice(0, 200))
    if (KEY.test(k)) out.drills[k] = { n: Math.round(num(v?.n, 1, 1e6, 1)), best: num(v?.best, 0, 1e9, 1e9) };
  const ex = {};
  for (const [k, v] of Object.entries(obj(d.exercises)))
    if (EXERCISE_IDS.includes(k))
      ex[k] = { n: Math.round(num(v?.n, 1, 1e6, 1)), best: num(v?.best, 0, 1e9, 1e9) };
  if (Object.keys(ex).length) out.exercises = ex;
  const papers = {};
  for (const [k, v] of Object.entries(obj(d.papers))) {
    const of = Math.round(num(v?.of, 1, 50, 1));
    if (EXERCISE_IDS.includes(k))
      papers[k] = {
        no: Math.round(num(v?.no, 1, 999, 1)),
        got: Math.round(num(v?.got, 0, of, 0)),
        of,
        ms: num(v?.ms, 0, 1e9, 0),
        at: date(v?.at) || '2026-12-26',
      };
  }
  if (Object.keys(papers).length) out.papers = papers;
  for (const [k, v] of Object.entries(obj(d.best)).slice(0, 200))
    if (KEY.test(k) && typeof v?.score === 'number' && Number.isFinite(v.score))
      out.best[k] = {
        score: v.score,
        medal: v.medal in MEDAL ? v.medal : null,
        at: date(v.at) || '2026-12-24',
        n: Math.round(num(v.n, 1, 1e6, 1)),
        less: v.less !== false,
      };
  for (const [k, v] of Object.entries(obj(d.read)).slice(0, 500)) if (KEY.test(k) && date(v)) out.read[k] = v;
  out.days = [...new Set((Array.isArray(d.days) ? d.days : []).filter(date))].sort().slice(-400);
  // Repairs that come back, and how much was done on each day.
  const miss = {};
  for (const [k, v] of Object.entries(obj(d.miss)).slice(0, 200))
    if (KEY.test(k) && date(v?.at))
      miss[k] = {
        n: Math.round(num(v.n, 1, 1e6, 1)),
        stage: Math.round(num(v.stage, 0, 2, 0)),
        due: date(v.due),
        at: v.at,
      };
  if (Object.keys(miss).length) out.miss = miss;
  const log = Object.entries(obj(d.log))
    .filter(([k, v]) => date(k) && num(v, 0, 1e6, 0) >= 1)
    .sort(([p], [q]) => (p < q ? -1 : 1))
    .slice(-400)
    .map(([k, v]) => [k, Math.round(num(v, 1, 999, 1))]);
  if (log.length) out.log = Object.fromEntries(log);
  const e = cleanExam(d.exam);
  if (!emptyExam(e)) out.exam = e;
  return out;
}

// What the levels, drills and medals in this progress are worth.
export const xpOf = (d) =>
  Object.entries(d.done).reduce((n, [k, v]) => n + (BOSSES.includes(k) ? 250 : 100) + (v.clean ? 50 : 0), 0) +
  Object.values(d.drills).reduce((n, v) => n + v.n * 40, 0) +
  Object.values(d.exercises || {}).reduce((n, v) => n + 100 + v.n * 100, 0) +
  Object.values(d.best).reduce((n, v) => n + ({ bronze: 80, silver: 140, gold: 200 }[v.medal] || 0), 0) +
  Object.values(d.exam?.tasks || {}).reduce((n, v) => n + 150 + (v.clean ? 50 : 0), 0);

export function merge(x, y) {
  const a = clean(x);
  const b = clean(y);
  const both = (k, f) => {
    const o = {};
    for (const i of new Set([...Object.keys(a[k]), ...Object.keys(b[k])]))
      o[i] = a[k][i] && b[k][i] ? f(a[k][i], b[k][i]) : a[k][i] || b[k][i];
    return o;
  };
  const out = {
    done: both('done', (p, q) => ({
      at: early(p.at, q.at),
      clean: p.clean || q.clean,
      ms: Math.min(p.ms, q.ms),
    })),
    drills: both('drills', (p, q) => ({ n: Math.max(p.n, q.n), best: Math.min(p.best, q.best) })),
    best: both('best', (p, q) => {
      const d =
        (MEDAL[p.medal] || 0) - (MEDAL[q.medal] || 0) || (p.less ? q.score - p.score : p.score - q.score);
      const w = d >= 0 ? p : q;
      return { ...w, n: Math.max(p.n, q.n) };
    }),
    read: both('read', early),
    days: [...new Set([...a.days, ...b.days])].sort().slice(-400),
    at: a.at || b.at,
    start: a.start || b.start,
    course: a.course ?? b.course,
    xp: 0,
  };
  if (a.miss || b.miss) {
    // The later look counts, also when it said: this one is learned.
    out.miss = { ...a.miss };
    for (const [k, v] of Object.entries(b.miss || {})) {
      const w = out.miss[k];
      if (!w || v.at > w.at || (v.at === w.at && (v.stage > w.stage || v.n > w.n))) out.miss[k] = v;
    }
  }
  if (a.log || b.log) {
    out.log = { ...a.log };
    for (const [k, v] of Object.entries(b.log || {})) out.log[k] = Math.max(v, out.log[k] || 0);
  }
  if (a.exam || b.exam) out.exam = mergeExam(a.exam, b.exam);
  if (a.exercises || b.exercises) {
    out.exercises = { ...a.exercises };
    for (const [k, v] of Object.entries(b.exercises || {})) {
      const w = out.exercises[k];
      out.exercises[k] = w ? { n: Math.max(v.n, w.n), best: Math.min(v.best, w.best) } : v;
    }
  }
  if (a.papers || b.papers) {
    out.papers = { ...a.papers };
    for (const [k, v] of Object.entries(b.papers || {})) {
      const w = out.papers[k];
      const more = w && v.got / v.of - w.got / w.of;
      if (!w || more > 0 || (more === 0 && v.ms < w.ms)) out.papers[k] = v;
    }
  }
  out.xp = Math.max(a.xp, b.xp, xpOf(out));
  return out;
}
// The same content gives the same text, whatever the order of the keys.
export const stable = (x) =>
  JSON.stringify(x, (k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((i) => [i, v[i]]),
        )
      : v,
  );

// ---- progress as a file ----
const KIND = 'nodetorobot-progress';
const HOME = /^\/home\/kit\/(?!.*(^|\/)\.\.(\/|$))[^\0]+$/;
export const toFile = (d, files) =>
  JSON.stringify(
    { kind: KIND, v: 1, made: new Date().toISOString().slice(0, 10), progress: clean(d), files },
    null,
    1,
  );
export function fromFile(text) {
  let x;
  try {
    x = JSON.parse(text);
  } catch {
    throw new Error('This is not a progress file: it is not valid JSON.');
  }
  if (x?.kind !== KIND) throw new Error('This is not a progress file of NodeToRobot.');
  if (x.v !== 1) throw new Error('This file was made by a newer version of the site.');
  const files = {};
  for (const [k, v] of Object.entries(obj(x.files))) {
    if (!KEY.test(k)) continue;
    const f = {};
    for (const [p, t] of Object.entries(obj(v?.files)))
      if (HOME.test(p)) {
        if (p.endsWith('/')) f[p] = 0;
        else if (typeof t === 'string') f[p] = t;
        else if (typeof t?.d === 'string') f[p] = { d: t.d, m: num(t.m, 0, 0o7777, 0o644) };
      }
    if (Object.keys(f).length) files[k] = { at: Math.round(num(v.at, 0, 99, 0)), files: f };
  }
  return { progress: clean(x.progress), files, made: date(x.made) };
}
