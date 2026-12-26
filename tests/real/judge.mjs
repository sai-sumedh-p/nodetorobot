// node tests/real/judge.mjs SIM.json REAL.json [REPORT.md] [NUMBERS.json] [--programs]
//
// Compares the answers of the simulator with those of a real ROS 2, line by
// line, and writes down what differs. How two answers are compared stands in
// judging.mjs.
import { readFile, writeFile } from 'node:fs/promises';
import { judge, shape } from './judging.mjs';

const rounds = process.argv.includes('--programs');
const [simFile, realFile, report, numbers] = process.argv.slice(2).filter((x) => x !== '--programs');
const sim = JSON.parse(await readFile(simFile, 'utf8'));
const real = JSON.parse(await readFile(realFile, 'utf8'));
const rows = judge(sim, real, { rounds });
const count = (f) => rows.filter(f).length;
const total = rows.reduce((n, r) => n + Math.max(r.sim.length, r.real.length), 0);
const alike = rows.reduce((n, r) => n + r.like, 0);
console.log(
  `${real.distro}: ${rows.length} commands. ${['same', 'numbers', 'partly', 'different'].map((m) => `${m} ${count((r) => r.mark === m)}`).join(', ')}. Lines: ${alike} of ${total} (${((100 * alike) / total).toFixed(1)} %)`,
);
for (const s of real.scenes) {
  const l = rows.filter((r) => r.scene === s.id);
  console.log(
    `  ${s.id.padEnd(24)} ${String(l.length).padStart(3)}  same ${String(l.filter((r) => r.mark === 'same').length).padStart(3)}  numbers ${String(l.filter((r) => r.mark === 'numbers').length).padStart(2)}  partly ${String(l.filter((r) => r.mark === 'partly').length).padStart(2)}  different ${l.filter((r) => r.mark === 'different').length}`,
  );
}
if (report) {
  const text = [];
  for (const r of rows.filter((x) => x.mark === 'partly' || x.mark === 'different')) {
    text.push(`## ${r.mark}: \`${r.c}\` (${r.scene})\n`);
    const A = new Set(r.sim.map(shape));
    const B = new Set(r.real.map(shape));
    text.push('```diff');
    for (const l of r.real) text.push(`${A.has(shape(l)) ? ' ' : '+'} ${l}`);
    text.push('--- only in the simulator');
    for (const l of r.sim) if (!B.has(shape(l))) text.push(`- ${l}`);
    text.push('```\n');
  }
  await writeFile(report, text.join('\n'));
}
if (numbers) {
  const marks = (l) =>
    Object.fromEntries(
      ['same', 'numbers', 'partly', 'different'].map((m) => [m, l.filter((r) => r.mark === m).length]),
    );
  await writeFile(
    numbers,
    JSON.stringify(
      {
        distro: real.distro,
        commands: rows.length,
        ...marks(rows),
        lines: [alike, total],
        scenes: Object.fromEntries(
          [...new Set(rows.map((r) => r.scene))].map((id) => [id, marks(rows.filter((r) => r.scene === id))]),
        ),
      },
      null,
      1,
    ),
  );
}
