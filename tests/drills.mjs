// node tests/drills.mjs [robots|gazebo1|gazebo2|workspaces|KIND] [SEED]   Plays every kind of fault with several seeds.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { play } from './play.mjs';
import { FAULTS, KIND_IDS, WORKSPACE_IDS, drill } from '../site/js/content/drills.js';
import { GZ_KINDS } from '../site/js/content/gzdrills.js';

// C++ programs need a switch of Node.
if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status,
  );

const words = process.argv.slice(2);
const seed = Number(words.find((w) => /^\d+$/.test(w)));
const seeds = seed ? [seed] : [1, 2, 3, 4, 5, 6];
const named = words.filter((w) => !/^\d+$/.test(w));
const gz = Object.keys(GZ_KINDS);
const SETS = {
  robots: KIND_IDS.filter((k) => !gz.includes(k)),
  gazebo1: gz.slice(0, 7),
  gazebo2: gz.slice(7),
  workspaces: WORKSPACE_IDS,
};
const kinds = named.length ? named.flatMap((w) => SETS[w] || [w]) : [...KIND_IDS, ...WORKSPACE_IDS];
let bad = 0;
let n = 0;
const t0 = performance.now();
for (const k of kinds) {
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
  console.log(`${out.length ? 'FAIL' : 'ok  '} ${k.padEnd(9)} ${FAULTS[k].title}`);
  out.slice(0, 2).forEach((x) => console.log(x));
}
console.log(`\n${n - bad} of ${n} drills pass (${((performance.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
