// node tests/real/gazebo-compare.mjs [-v]   Gives the small Gazebo of the site the same commands that the real
// Gazebo Jetty answered (gazebo-answers.json, recorded with gazebo.py), and counts the equal answers.
import { readFile } from 'node:fs/promises';
import { Lab } from '../lab.mjs';

const seen = JSON.parse(await readFile(new URL('gazebo-answers.json', import.meta.url), 'utf8'));
const loud = process.argv.includes('-v');
/** What differs between any two runs of the real one: times, addresses, numbers of entities, measured values. */
export const mask = (s) =>
  s
    .replace(/\x1b\[[\d;?]*[A-Za-z]/g, '')
    .replace(/\r/g, '')
    .replace(/tcp:\/\/[\d.:]+/g, 'tcp://ADDRESS')
    .replace(/\[\d{9,}\.\d+\]/g, '[TIME]')
    .replace(/\(\d{4}-\d\d-\d\d [\d:.]+\)/g, '(TIME)')
    .replace(/\[\d+\]/g, '[N]')
    .replace(/-?\d+\.\d+(e[-+]\d+)?/g, 'X')
    .replace(/((?:nano)?n?sec|id|iterations|value): "?-?\d+(e[-+]\d+)?"?/g, '$1: N')
    .replace(/: -?\d+(e[-+]\d+)?$/gm, ': X')
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l && !/signal_handler|Received signal|gz_frame_id|MESA|^\s*(n?sec|x|y|z): /.test(l))
    .join('\n');

let same = 0;
let all = 0;
for (const { start, also, before, files, asks } of seen) {
  const l = await Lab.withPython();
  for (const [f, t] of Object.entries(files || {})) l.sys.fs.put(f, t);
  const a = await l.term({ cols: 300 });
  const b = await l.term({ cols: 300 });
  if (start) {
    a.submit(start);
    await l.sys.sched.run(6000);
  }
  if (also) {
    const c = await l.term({ cols: 300 });
    c.submit(also);
    await l.sys.sched.run(1500);
  }
  for (const c of before || []) await l.run(b, c);
  for (const [c, want, limit] of asks) {
    all++;
    const t = b;
    t.submit(c);
    const e = t.log.at(-1);
    for (let k = 0; k < limit * 50 && t.busy; k++) await l.sys.sched.run(20);
    if (t.busy) await l.stop(t);
    const [x, y] = [mask(want), mask(e.out)];
    if (x === y) same++;
    else if (loud) console.log(`\n$ ${c}\n--- real\n${x.slice(0, 900)}\n--- here\n${y.slice(0, 900)}`);
    else console.log(`differs: ${c.slice(0, 150)}`);
  }
}
console.log(
  `\n${same} of ${all} answers agree with the real Gazebo Jetty (${((100 * same) / all).toFixed(1)} %)`,
);
process.exit(same < 62 ? 1 : 0);
