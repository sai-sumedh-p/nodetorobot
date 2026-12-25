// The questionnaire "How was it?": ten statements of the System Usability
// Scale (John Brooke, 1986), what a person knew before, and three open
// questions. The answers stay in the browser and go into the report.
export const SUS = [
  'I think that I would like to use this website frequently.',
  'I found the website unnecessarily complex.',
  'I thought the website was easy to use.',
  'I think that I would need the support of a technical person to be able to use this website.',
  'I found the various functions in this website were well integrated.',
  'I thought there was too much inconsistency in this website.',
  'I would imagine that most people would learn to use this website very quickly.',
  'I found the website very awkward to use.',
  'I felt very confident using the website.',
  'I needed to learn a lot of things before I could get going with this website.',
];
export const BEFORE = [
  ['linux', 'The Linux terminal'],
  ['code', 'Python or C++'],
  ['ros', 'ROS 1 or ROS 2'],
];
export const KNEW = ['never used', 'tried it a few times', 'use it regularly'];
export const OPEN = [
  ['stuck', 'Where were you stuck, and what helped you?'],
  ['good', 'What was good?'],
  ['change', 'What would you change first?'],
];

const pick = (x, n) => (Number.isInteger(x) && x >= 0 && x < n ? x : null);
// Only known fields, in known ranges: a report may come from anybody.
export function cleanSurvey(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const out = {
    v: 1,
    sus: SUS.map((_, i) => {
      const k = x.sus?.[i];
      return Number.isInteger(k) && k >= 1 && k <= 5 ? k : null;
    }),
    study: x.study === true,
    at: typeof x.at === 'string' ? x.at.slice(0, 10) : '',
  };
  for (const [k] of BEFORE) out[k] = pick(x[k], KNEW.length);
  for (const [k] of OPEN) out[k] = typeof x[k] === 'string' ? x[k].trim().slice(0, 1500) : '';
  return out.sus.some((k) => k !== null) ||
    BEFORE.some(([k]) => out[k] !== null) ||
    OPEN.some(([k]) => out[k])
    ? out
    : null;
}
// 0 to 100. Odd statements are good news, even ones bad news. Without all ten
// answers there is no score.
export const susScore = (s) =>
  s?.sus?.length === 10 && s.sus.every((k) => k !== null)
    ? s.sus.reduce((n, k, i) => n + (i % 2 ? 5 - k : k - 1), 0) * 2.5
    : null;
