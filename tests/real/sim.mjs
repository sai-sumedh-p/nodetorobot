// node tests/real/sim.mjs FOLDER [programs|modules]   Writes the scenes for the real ROS 2, and the answers that
// the simulated one gives to them. programs: only the Python programs with typical mistakes. modules: only the
// programs with modules beside rclpy.
import { mkdir, writeFile } from 'node:fs/promises';
import { Lab, pythonHost } from '../lab.mjs';
import { FRESH } from './fresh.mjs';
import { PROGRAMS, SECOND, THIRD } from './programs.mjs';
import { SCENES as KNOWN } from './scenes.mjs';

const SCENES = { programs: [...PROGRAMS, ...SECOND], modules: THIRD }[process.argv[3]] || [
  ...KNOWN,
  ...FRESH,
];

const dir = process.argv[2] || 'out';
await mkdir(dir, { recursive: true });
await writeFile(`${dir}/scenes.json`, JSON.stringify(SCENES));
// The clock of this test runs much faster than a real one, so numpy has to be there before it starts.
if (SCENES === THIRD) await (await pythonHost()).prepare({ source: 'import numpy' });
const out = [];
for (const s of SCENES) {
  const lab = await Lab.withPython();
  const answers = [];
  for (const c of s.nodes || []) await lab.run(await lab.term(), c, 400);
  await lab.wait(3000);
  for (const a of s.ask) {
    const { c, secs = 15 } = Array.isArray(a) ? { c: a[0], secs: a[1] } : a;
    const t = await lab.term({ cols: s.cols || 110 });
    for (const [f, text] of Object.entries(a.write || {})) lab.sys.fs.put(`${lab.sys.fs.home}/${f}`, text);
    let text = await lab.run(t, c, secs * 1000);
    const stopped = t.busy;
    if (stopped) text = await lab.stop(t);
    answers.push({ c, stopped, out: text });
  }
  out.push({ id: s.id, answers });
  if (lab.faults.length) console.log(s.id, 'faults:', lab.faults.map((f) => f.message).slice(0, 3));
}
await writeFile(`${dir}/compare-sim.json`, JSON.stringify({ distro: 'sim', scenes: out }, null, 1));
console.log(`${out.reduce((n, s) => n + s.answers.length, 0)} commands in ${out.length} scenes`);
process.exit(0);
