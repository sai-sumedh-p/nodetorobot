// node tests/again.mjs   Repairs that come back, the squares of the weeks, and how two devices are put together.
import assert from 'node:assert/strict';
import { after, dueOn, shift, weeks } from '../site/js/core/again.js';
import { clean, merge } from '../site/js/core/merge.js';

let n = 0;
const same = (a, b, what) => {
  assert.deepEqual(a, b, what);
  n++;
};
same(shift('2026-12-31', 1), '2027-01-01', 'over the new year');
same(shift('2028-02-28', 1), '2028-02-29', 'a leap year');
same(shift('2027-03-28', -1), '2027-03-27', 'back, over the change of the clock');

same(after(undefined, true, '2026-12-29'), undefined, 'good at once: nothing to remember');
const bad = after(undefined, false, '2026-12-29');
same(bad, { n: 1, stage: 0, due: '2026-12-30', at: '2026-12-29' }, 'with help: back tomorrow');
same(after(bad, true, '2026-12-29'), bad, 'the same day does not count');
const once = after(bad, true, '2026-12-30');
same([once.stage, once.due], [1, '2027-01-02'], 'then after three days');
const twice = after(once, true, '2027-01-05');
same([twice.stage, twice.due], [2, null], 'two good looks: learned');
same(after(twice, false, '2027-02-01').n, 2, 'forgotten later: it comes back');
same(after(once, false, '2027-01-02').stage, 0, 'help again: from the start');
same(dueOn({ a: bad, b: once, c: twice }, '2027-01-02'), ['a', 'b'], 'what is due');

const one = {
  days: ['2026-12-28'],
  done: { a1: { at: '2026-12-28' }, a2: { at: '2026-12-28' } },
  log: { '2026-12-29': 5 },
};
const w = weeks(one, '2026-12-29');
same(w.length, 15 * 7 + 2, 'a Tuesday is the second square of its week');
same(
  w.slice(-3).map((x) => x.n),
  [0, 2, 5],
  'old progress counts, too',
);
same(new Date(`${w[0].day}T12:00`).getDay(), 1, 'it begins on a Monday');

const c = clean({
  miss: { 'drill-remap': bad, x: 5, 'a b': bad, y: { at: 'no' } },
  log: { '2026-12-29': 2, no: 3, '2026-12-30': -1 },
});
same(c.miss, { 'drill-remap': bad }, 'only what makes sense');
same(c.log, { '2026-12-29': 2 }, 'only real days');
same(clean({}).miss, undefined, 'nothing for people without mistakes');
const m = merge(
  { miss: { k: twice }, log: { '2026-12-29': 2 } },
  { miss: { k: bad, l: bad }, log: { '2026-12-29': 4 } },
);
same([m.miss.k.stage, m.miss.l.stage, m.log['2026-12-29']], [2, 0, 4], 'the later look counts');
same(merge(m, m), merge(m, {}), 'twice the same changes nothing');
console.log(`${n} checks of what comes back, all right`);
