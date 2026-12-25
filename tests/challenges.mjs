// node tests/challenges.mjs [id…]   Runs every challenge twice: with the
// program that learners start from, and with the solution. The start must run,
// and the solution must win gold, also with other random numbers.
import { readFile } from 'node:fs/promises';
import { pythonHost } from './lab.mjs';
import { createMachine } from '../site/js/engine/index.js';
import '../site/js/sim/index.js';
import { settle } from '../site/js/engine/sched.js';
import { Session } from '../site/js/core/session.js';
import { Trial, show } from '../site/js/core/trial.js';
import { CHALLENGE_IDS, asLevel, parseChallenges } from '../site/js/content/challenges.js';
import { JUDGES } from '../site/js/content/judges.js';
import { DirectLink, PyClient } from '../site/js/py/client.js';
import { loadMujoco } from '../site/js/sim/physics.js';

const args = process.argv.slice(2);
const seeds = args.filter((a) => /^\d+$/.test(a)).map(Number);
const want = args.filter((a) => !/^\d+$/.test(a));
const all = parseChallenges(
  await readFile(new URL('../site/js/content/challenges.md', import.meta.url), 'utf8'),
);
const host = await pythonHost();
await host.py.loadPackage('numpy');
await loadMujoco();
let bad = 0;
const t0 = performance.now();
if (CHALLENGE_IDS.join() !== [...all.keys()].join()) {
  console.log(`FAIL the list of ids is not up to date: ${[...all.keys()]}`);
  bad++;
}
for (const id of Object.keys(JUDGES))
  if (!all.has(id)) {
    console.log(`FAIL ${id}: no text`);
    bad++;
  }
async function once(id, solved, list) {
  const d = all.get(id);
  const def = asLevel(d, JUDGES[id]);
  const faults = [];
  const S = new Session({
    id: `challenge-${id}`,
    def,
    makeSys: (o) => {
      const sys = createMachine({ epoch: 1798087304204, ...o });
      sys.py = new PyClient(sys, new DirectLink(host));
      sys.on('fault', (e) => faults.push(e.stack || e.message));
      return sys;
    },
  });
  S.on('checkerror', (e) => faults.push(e.stack));
  await S.start();
  if (solved) for (const f of d.solution) S.ctx.write(f.put, f.text);
  const T = new Trial(S, def, def.judge);
  const out = [];
  for (const seed of list) {
    const w0 = performance.now();
    T.start(seed);
    for (let i = 0; i < 9000 && (T.state !== 'idle' || i < 3); i++) {
      await S.sys.sched.run(50);
      if (i % 20 === 0) await settle();
    }
    const r = T.last;
    out.push({ ...r, wall: performance.now() - w0, faults: faults.splice(0) });
    await S.sys.sched.run(200);
  }
  if (process.env.LOG)
    for (const t of S.ttys)
      console.log(
        t.log
          .slice(-1)
          .map((e) => e.out.slice(-1500))
          .join('\n'),
      );
  S.dispose();
  return out;
}
for (const [id, d] of all) {
  if (want.length && !want.includes(id)) continue;
  if (!JUDGES[id]) {
    console.log(`FAIL ${id}: no referee`);
    bad++;
    continue;
  }
  const say = (r) =>
    `${r.fail ? `no score: ${r.fail}` : `${show(d, r.score)} ${r.medal || 'no medal'}`}${r.lines ? ` (${r.lines.map((l) => l.join(' ')).join(', ')})` : ''} ${(r.wall / 1000).toFixed(1)}s`;
  const a = await once(id, false, seeds.length ? seeds.slice(0, 1) : [3]);
  console.log(`${id}\n  start:    ${a.map(say).join('\n            ')}`);
  const b = await once(id, true, seeds.length ? seeds : [3, 11, 27]);
  console.log(`  solution: ${b.map(say).join('\n            ')}`);
  for (const r of [...a, ...b])
    if (r.faults.length) {
      bad++;
      console.log(`  FAULT ${r.faults[0].slice(0, 600)}`);
    }
  if (a.some((r) => r.medal === 'gold')) {
    bad++;
    console.log('  FAIL: the start already wins gold');
  }
  if (b.some((r) => r.medal !== 'gold')) {
    bad++;
    console.log('  FAIL: the solution must win gold');
  }
}
console.log(
  `${bad ? `${bad} problems` : 'All challenges fine'} (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(bad ? 1 : 0);
