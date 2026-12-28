// Repairs that needed help come back: the next day, and three days after that. A learner remembers more from
// two short looks on two days than from one long one. The idea is from ChatGPT's draft for this site.

const two = (n) => String(n).padStart(2, '0');
/** The date of a day, as in 2026-12-29, in the time of this computer. */
export const dayOf = (d = new Date()) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const shift = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return dayOf(new Date(y, m - 1, d + n));
};
const WAIT = [1, 3]; // days until the first and the second look

/**
 * What to remember about a repair after it was done once more. e: what was known, or undefined.
 * Returns { n, stage, due, at }: how often it needed help, how many looks went well, and when it comes back.
 * Without a due date, it stays away. Returns undefined, if there is nothing to remember.
 */
export function after(e, clean, today) {
  if (!clean) return { n: (e?.n || 0) + 1, stage: 0, due: shift(today, WAIT[0]), at: today };
  if (!e?.due || e.due > today) return e;
  const stage = e.stage + 1;
  return { ...e, stage, due: stage < WAIT.length ? shift(today, WAIT[stage]) : null, at: today };
}
/** The names of what is due today, the oldest first. */
export const dueOn = (miss, today) =>
  Object.keys(miss || {})
    .filter((k) => miss[k].due && miss[k].due <= today)
    .sort((a, b) => (miss[a].due < miss[b].due ? -1 : miss[a].due > miss[b].due ? 1 : a < b ? -1 : 1));

/** The last weeks as squares, from a Monday to today: [{ day, n }]. n: how much was done, 0 for nothing. */
export function weeks(d, today, count = 16) {
  const [y, m, dd] = today.split('-').map(Number);
  const monday = (new Date(y, m - 1, dd).getDay() + 6) % 7;
  const were = new Set(d.days);
  const done = {};
  for (const x of Object.values(d.done)) done[x.at] = (done[x.at] || 0) + 1;
  return Array.from({ length: (count - 1) * 7 + monday + 1 }, (_, i) => {
    const day = shift(today, i - (count - 1) * 7 - monday);
    return { day, n: Math.max(d.log?.[day] || 0, done[day] || 0, were.has(day) ? 1 : 0) };
  });
}
