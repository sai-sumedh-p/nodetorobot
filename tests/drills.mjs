// node tests/drills.mjs   Plays every kind of fault with several seeds.
import { play } from './play.mjs';
import { KINDS, drill } from '../site/js/content/drills.js';

const seeds = process.argv[2] ? [Number(process.argv[2])] : [1, 2, 3, 4, 5, 6];
let bad = 0;
let n = 0;
const t0 = performance.now();
for (const k of Object.keys(KINDS)) {
  const out = [];
  for (const s of seeds) {
    n++;
    let r;
    try {
      const fake = {};
      r = await play(`drill-${k}-${s}`, await drill(`${k}-${s}`), { record: fake });
      if (!r.problems.length) {
        const again = await play(`drill-${k}-${s}`, await drill(`${k}-${s}`), { fake });
        r.problems = again.problems.map((x) => `when faking: ${x}`);
      }
    } catch (e) {
      r = { problems: [e.stack] };
    }
    if (r.problems.length) {
      bad++;
      out.push(`  seed ${s}: ${r.problems.join('\n    ')}`);
    }
  }
  console.log(`${out.length ? 'FAIL' : 'ok  '} ${k.padEnd(9)} ${KINDS[k].title}`);
  out.slice(0, 2).forEach((x) => console.log(x));
}
console.log(`\n${n - bad} of ${n} drills pass (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
