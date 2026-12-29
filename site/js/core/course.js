// A course is a list of things to do, put together by a teacher: levels,
// explanations, drills, challenges, tools and links. It is packed into the
// address of a page, so nobody needs a server or an account.
import { ALL_IDS } from '../content/tracks.js';
import { CONCEPT_IDS } from '../content/concepts.js';
import { TOOLS } from '../content/tools.js';
import { FAULT_IDS } from '../content/drills.js';
import { CHALLENGE_IDS } from '../content/challenges.js';
import { CODES, TASK_IDS } from '../content/examlist.js';
import { EXERCISE_IDS, isExercise } from '../content/exerciselist.js';

const KIND = 'nodetorobot-course';
const PLACES = new Set([
  'sandbox',
  'write',
  'exercises',
  'practice',
  'start',
  'reference',
  'cheatsheet',
  'progress',
  'survey',
  'exam',
  'exam/viva',
  'exam/sheet',
  'exam/before',
  'exam/after',
]);
const known = new Set([
  ...ALL_IDS,
  ...CONCEPT_IDS.map((x) => `concepts/${x}`),
  ...TOOLS.map((t) => `tools/${t[0]}`),
  ...FAULT_IDS.map((k) => `drill-${k}`),
  ...CHALLENGE_IDS.map((k) => `challenge-${k}`),
  ...TASK_IDS.map((k) => `exam-${k}`),
  ...EXERCISE_IDS.map((k) => `exercise-${k}`),
  ...Object.keys(CODES).map((k) => `exam/code/${k}`),
  ...PLACES,
]);
export const isItem = (x) =>
  known.has(x) ||
  (x.startsWith('exercise-') && isExercise(x.slice(9))) ||
  (/^drill-[a-z]+-\d{1,3}p?$/.test(x) && known.has(x.replace(/-\d+p?$/, '')));
const line = (x, n) =>
  typeof x === 'string' || typeof x === 'number' ? String(x).replace(/\s+/g, ' ').trim().slice(0, n) : '';
const text = (x, n) => (typeof x === 'string' ? x.replace(/\r/g, '').trim().slice(0, n) : '');

// Checks a course from a file or a link. Notes say what was left out.
export function cleanCourse(x, notes = []) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error('This is not a course.');
  if (x.kind !== undefined && x.kind !== KIND) throw new Error('This file is something else, not a course.');
  const parts = Array.isArray(x.parts) ? x.parts : null;
  if (!parts) throw new Error('A course needs a list called "parts".');
  const out = {
    title: line(x.title, 90) || 'A course without a name',
    by: line(x.by, 60),
    text: text(x.text, 1200),
    parts: [],
  };
  for (const [i, p] of parts.slice(0, 80).entries()) {
    const part = { title: line(p?.title, 90) || `Part ${i + 1}`, text: text(p?.text, 1200), items: [] };
    for (const it of (Array.isArray(p?.items) ? p.items : []).slice(0, 60)) {
      if (typeof it === 'string') {
        const id = it.trim().replace(/^#/, '');
        if (isItem(id)) part.items.push(id);
        else notes.push(`"${line(it, 40)}" in "${part.title}" is not known and was left out.`);
      } else if (it && typeof it.link === 'string') {
        let u = null;
        try {
          u = new URL(it.link);
        } catch {
          /* not an address */
        }
        if (u?.protocol === 'https:' && u.href.length < 500)
          part.items.push({ link: u.href, title: line(it.title, 90) || u.hostname });
        else notes.push(`The link "${line(it.link, 40)}" must begin with https:// and was left out.`);
      } else notes.push(`Something in "${part.title}" was not understood and was left out.`);
    }
    out.parts.push(part);
  }
  return out;
}
export const toCourseFile = (c) => JSON.stringify({ kind: KIND, ...cleanCourse(c) }, null, 2);

// ---- packed into a link ----
const pipe = async (bytes, stream) =>
  new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
export async function pack(c) {
  const { title, by, text: t, parts } = cleanCourse(c);
  const small = [
    title,
    by,
    t,
    parts.map((p) => [p.title, p.text, p.items.map((i) => (typeof i === 'string' ? i : [i.link, i.title]))]),
  ];
  const z = await pipe(new TextEncoder().encode(JSON.stringify(small)), new CompressionStream('deflate-raw'));
  let s = '';
  for (const b of z) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export async function unpack(s) {
  try {
    const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    if (b.length > 40000) throw new Error('too long');
    const [title, by, t, parts] = JSON.parse(
      new TextDecoder().decode(await pipe(b, new DecompressionStream('deflate-raw'))),
    );
    return cleanCourse({
      title,
      by,
      text: t,
      parts: parts.map(([a, x, items]) => ({
        title: a,
        text: x,
        items: items.map((i) => (typeof i === 'string' ? i : { link: i[0], title: i[1] })),
      })),
    });
  } catch {
    throw new Error('This link is not complete. Please ask for it again, or copy all of it.');
  }
}
