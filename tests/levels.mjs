// node tests/levels.mjs [ids or track letters]   Plays levels in parallel.
// Every level is played twice: once properly, and once trying to pass each step
// by only printing the right commands and output. The second way must fail. A third time, the learner
// has gone to another folder before every step, and only the Run buttons help.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { parseLessons } from '../site/js/content/parse.js';

const me = fileURLToPath(import.meta.url);
if (process.env.PLAY) {
  const { loadLevel, play } = await import('./play.mjs');
  for (const id of process.env.PLAY.split(',')) {
    let r;
    try {
      const fake = {};
      r = await play(id, await loadLevel(id), { record: fake });
      if (!r.problems.length) {
        const again = await play(id, await loadLevel(id), { fake });
        r.problems = again.problems.map((x) => `when faking: ${x}`);
      }
      if (!r.problems.length) {
        const third = await play(id, await loadLevel(id), { lost: true });
        r.problems = third.problems.map((x) => `when lost in another folder: ${x}`);
      }
    } catch (e) {
      r = { id, problems: [e.stack] };
    }
    process.send(r);
  }
  process.exit(0);
}
const want = process.argv.slice(2);
const ids = [];
for (const r of 'lpabcxdefgmh') {
  try {
    const t = parseLessons(await readFile(new URL(`../site/js/content/${r}.md`, import.meta.url), 'utf8'));
    ids.push(...Object.keys(t));
  } catch {
    /* not written yet */
  }
}
const list = ids.filter((id) => !want.length || want.includes(id) || want.includes(id[0]));
const lanes = Math.min(4, list.length);
const buckets = Array.from({ length: lanes }, () => []);
list.forEach((id, i) => buckets[i % lanes].push(id));
const t0 = performance.now();
const res = [];
await Promise.all(
  buckets
    .filter((b) => b.length)
    .map(
      (b) =>
        new Promise((done) => {
          const c = fork(me, [], {
            env: { ...process.env, PLAY: b.join(',') },
            execArgv: ['--experimental-wasm-jspi'],
            stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
          });
          c.on('message', (m) => res.push(m));
          c.on('exit', (code) => {
            if (code) res.push({ id: b.join(','), problems: [`the test process ended with code ${code}`] });
            done();
          });
        }),
    ),
);
res.sort((a, b) => (a.id < b.id ? -1 : 1));
let bad = 0;
for (const r of res) {
  if (r.problems.length) {
    bad++;
    console.log(`FAIL ${r.id}`);
    r.problems.forEach((p) => console.log(`  - ${p}`));
  } else console.log(`ok   ${r.id}  ${r.secs.toFixed(0)} s of lab time`);
}
console.log(
  `\n${res.length - bad} of ${res.length} levels pass (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(bad ? 1 : 0);
