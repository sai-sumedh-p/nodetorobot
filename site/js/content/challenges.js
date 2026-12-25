// Challenges for people who already know their way: open tasks with a
// measured score. Text and programs are in challenges.md, the referees in
// judges.js.
import { asset } from '../core/where.js';

export const AREAS = {
  drive: 'Driving',
  control: 'Control',
  data: 'Data and estimation',
  ops: 'Operations',
  many: 'Many robots',
  auto: 'Autonomy',
  phys: 'Physics',
};

export const CHALLENGE_IDS = [
  'race',
  'stop',
  'estimate',
  'radio',
  'chaos',
  'hunt',
  'formation',
  'balance',
  'walk',
  'courier',
  'explore',
  'pick',
];

// One challenge starts with '# id'. Settings are 'key: value' lines, blocks
// start with '@name' and end with '@end'.
export function parseChallenges(src) {
  const all = new Map();
  let d = null;
  const lines = src.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const at = `challenges.md:${i + 1}`;
    let m = /^# (\w+)$/.exec(l);
    if (m) {
      d = { id: m[1], files: [], solution: [], hints: [], run: [], digits: 1, less: false };
      all.set(d.id, d);
      continue;
    }
    if (!d || !l.trim() || l.startsWith('<!--')) continue;
    m = /^(title|area|hard|minutes|goal|unit|digits|gold|silver|bronze|less|lang|what): (.+)$/.exec(l);
    if (m) {
      const v = m[2];
      d[m[1]] = /^(hard|minutes|digits|gold|silver|bronze)$/.test(m[1])
        ? Number(v)
        : m[1] === 'less'
          ? v === 'yes'
          : v;
      continue;
    }
    m = /^@run (\d) (.+)$/.exec(l);
    if (m) {
      d.run.push({ t: Number(m[1]), c: m[2] });
      continue;
    }
    m = /^@hint (.+)$/.exec(l);
    if (m) {
      d.hints.push(m[1]);
      continue;
    }
    m = /^@(rules|after|file|solution)(?: (.+))?$/.exec(l);
    if (!m) throw new Error(`${at}: '${l}' is not understood`);
    const body = [];
    for (i++; i < lines.length && lines[i] !== '@end'; i++) body.push(lines[i]);
    if (i >= lines.length) throw new Error(`${at}: @end is missing`);
    const text = `${body.join('\n').trim()}\n`;
    if (m[1] === 'file') d.files.push({ put: m[2], text });
    else if (m[1] === 'solution') d.solution.push({ put: m[2], text });
    else d[m[1]] = text;
  }
  return all;
}

let got = null;
export const challenges = () =>
  (got ??= fetch(asset('js/content/challenges.md'))
    .then((r) => {
      if (!r.ok) throw new Error(`challenges.md: ${r.status}`);
      return r.text();
    })
    .then(parseChallenges)
    .catch((e) => {
      got = null;
      throw e;
    }));
export async function challenge(id) {
  const [all, { JUDGES }] = await Promise.all([challenges(), import('./judges.js')]);
  const d = all.get(id);
  if (!d) throw new Error(`There is no challenge '${id}'`);
  return asLevel(d, JUDGES[id]);
}
// The shape in which the workbench and the tests open it.
export function asLevel(d, judge) {
  return {
    ...d,
    judge,
    steps: [],
    keep: true,
    py: true,
    terms: Math.max(1, ...d.run.map((r) => r.t)) + (judge.extra ?? 1),
    views: judge.views || ['files', 'robot'],
    tabs: judge.tabs || ['files', 'robot', 'graph', 'plot', 'log'],
    stage: judge.stage,
    open: d.files[0]?.put,
    sourced: true,
    async setup(c) {
      for (const f of d.files) c.write(f.put, f.text, { sys: false });
      await judge.setup?.(c);
    },
    async ready(c) {
      await judge.ready?.(c);
    },
  };
}
