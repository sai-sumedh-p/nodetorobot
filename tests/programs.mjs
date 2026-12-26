// node tests/programs.mjs   189 small Python programs, most of them with a typical mistake: is what a learner
// reads here still the same as in the real ROS 2? Its answers are in tests/data/programs-lyrical.json, saved
// from the workflow "Real ROS 2" (part programs). See docs/FIDELITY.md.
import { readFile } from 'node:fs/promises';
import { Lab } from './lab.mjs';
import { judge, lastLine } from './real/judging.mjs';
import { PROGRAMS, SECOND } from './real/programs.mjs';

const LIB = '/opt/ros/lyrical/lib/python3.14/site-packages/';
const real = JSON.parse(await readFile(new URL('data/programs-lyrical.json', import.meta.url), 'utf8'));
real.distro = 'lyrical';
for (const s of real.scenes) for (const a of s.answers) a.out = a.out.replaceAll('$L', LIB);
const scenes = [];
for (const s of [...PROGRAMS, ...SECOND]) {
  const lab = await Lab.withPython();
  const answers = [];
  for (const c of s.nodes || []) await lab.run(await lab.term(), c, 400);
  await lab.wait(3000);
  for (const a of s.ask) {
    const t = await lab.term();
    for (const [f, text] of Object.entries(a.write)) lab.sys.fs.put(`${lab.sys.fs.home}/${f}`, text);
    let out = await lab.run(t, a.c, a.secs * 1000);
    const stopped = t.busy;
    if (stopped) out = await lab.stop(t);
    answers.push({ c: a.c, stopped, out });
  }
  scenes.push({ id: s.id, answers });
}
const rows = judge({ scenes }, real, { rounds: true });
const good = rows.filter((r) => r.mark === 'same' || r.mark === 'numbers').length;
const odd = [];
for (const s of real.scenes)
  s.answers.forEach((r, i) => {
    const mine = scenes.find((x) => x.id === s.id).answers[i].out;
    if (lastLine(mine) !== lastLine(r.out))
      odd.push(`${r.c} (${s.id})\n     here  ${lastLine(mine)}\n     real  ${lastLine(r.out)}`);
  });
console.log(
  `${rows.length} programs: ${good} answers the same, ${rows.length - odd.length} last lines the same`,
);
// A few differ by chance, or in a line that nobody misses. It must not become more.
const ok = rows.length === 189 && good >= 178 && odd.length <= 3;
if (!ok) console.log(odd.join('\n'));
console.log(ok ? 'What learners read is what the real ROS 2 says' : 'More answers differ than before');
process.exit(ok ? 0 : 1);
