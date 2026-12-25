// node tests/plays.mjs   Moves every slider and presses every button of the
// pictures to play with, and looks for nonsense in what they show and say.
import './dom.mjs';
const { PLAYS, play, startOf } = await import('../site/js/ui/plays.js');
const bad = [];
let n = 0;
const look = (id, p, s, how) => {
  n++;
  let r;
  try {
    r = p.draw(s);
  } catch (e) {
    bad.push(`${id} ${how}: ${e.stack.split('\n').slice(0, 3).join(' ')}`);
    return;
  }
  const flat = r.pic
    .flat(9)
    .filter(Boolean)
    .map((x) => x.outerHTML)
    .join('');
  const all = flat + r.say;
  const m = /NaN|undefined|Infinity|\[object|null/.exec(all);
  if (m) bad.push(`${id} ${how}: shows '${m[0]}' in ${all.slice(Math.max(0, m.index - 60), m.index + 30)}`);
  if (!r.say.trim()) bad.push(`${id} ${how}: says nothing`);
};
for (const [id, p] of Object.entries(PLAYS)) {
  look(id, p, startOf(p), 'at the start');
  const slides = p.ctl.filter((c) => c.length > 4);
  const picks = p.ctl.filter((c) => Array.isArray(c[2]));
  const values = (c) => (Array.isArray(c[2]) ? c[2] : [c[2], c[5], (c[2] + c[3]) / 2, c[3]]);
  let all = [{}];
  for (const c of [...slides, ...picks])
    all = all.flatMap((o) => values(c).map((v) => ({ ...o, [c[0]]: v })));
  for (const o of all) look(id, p, { ...startOf(p), ...o }, JSON.stringify(o));
  if (p.press) {
    const s = startOf(p);
    const b = p.ctl.filter((c) => c.length === 2);
    for (let i = 0; i < 80; i++) {
      p.press(s, b[(i * 7 + (i >> 2)) % b.length][0]);
      look(id, p, s, `after ${i + 1} presses`);
    }
  }
  if (p.tap) {
    const s = startOf(p);
    for (let i = 0; i < 60; i++) {
      p.tap(s, (i * 97) % p.size[0], (i * 53) % p.size[1], i % 3 === 0);
      look(id, p, s, `after ${i + 1} touches`);
    }
  }
  try {
    const el = play(id, '', 'concepts/x');
    for (const e of el.all()) {
      if (e.tagName === 'input') {
        e.value = e.getAttribute('max');
        e.fire('input');
      } else if (e.tagName === 'button' && !/Copy/.test(e.textContent)) e.fire('click');
    }
    if (/NaN|undefined/.test(el.outerHTML)) bad.push(`${id}: nonsense on the page`);
  } catch (e) {
    bad.push(`${id} on the page: ${e.stack.split('\n').slice(0, 3).join(' ')}`);
  }
}
// A few answers that are known.
const say = (id, o) => PLAYS[id].draw({ ...startOf(PLAYS[id]), ...o }).say;
const is = (id, o, re) => {
  if (!re.test(say(id, o))) bad.push(`${id} ${JSON.stringify(o)} says '${say(id, o)}'`);
};
is('match', { pr: 'reliable', pd: 'forgets', sr: 'best effort', sd: 'forgets' }, /^They connect/);
is('match', {}, /do not connect/);
is(
  'match',
  { pr: 'reliable', pd: 'keeps the last', sr: 'reliable', sd: 'keeps the last' },
  /last message at once/,
);
is('pid', { p: 30, i: 0, d: 0, w: 0 }, /swings|past/);
is('pid', { p: 20, i: 8, d: 7, w: 2 }, /Settled/);
is('threads', { ex: 'two threads', g: 'one each' }, /on time/);
is('threads', { ex: 'two threads', g: 'the same' }, /late/);
is('scan', { i: 18 }, /straight ahead/);
is('wheels', { l: 0.3, r: 0.3 }, /straight ahead/);
is('wheels', { l: -0.2, r: 0.2 }, /on the spot/);
is('camera', { size: '1920×1080', fps: 30, zip: 'raw' }, /11\.2 GB/);
is('speed', { d: 10, n: 60 }, /π × 10 cm × 60/);
{
  const p = PLAYS.corridor;
  const s = startOf(p);
  for (let i = 0; i < 14; i++) {
    p.press(s, 'look');
    p.press(s, 'go');
  }
  p.press(s, 'look');
  if (!/knows where it is/.test(p.draw(s).say)) bad.push(`corridor: never finds its place: ${p.draw(s).say}`);
}
for (const b of bad.slice(0, 40)) console.log(`FAIL ${b}`);
console.log(`${Object.keys(PLAYS).length} pictures, ${n} states, ${bad.length} problems`);
process.exit(bad.length ? 1 : 0);
