// node tests/real/stories.mjs WORKSPACES.json SYSTEMS.json REAL SIM-NOW SIM-1 SIM-2   Writes stories.json:
// whole stories and programs, compared with the real ROS 2. The documents and the paper take their numbers there.
//   WORKSPACES, SYSTEMS   results of wsjudge.mjs
//   REAL                  folder with compare-DISTRO.json of the programs (the part "programs" of the workflow)
//   SIM-NOW               answers of the simulator today
//   SIM-1, SIM-2          its first answers to the first and to the second set, before anybody had looked
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge, lastLine } from './judging.mjs';
import { PROGRAMS, SECOND } from './programs.mjs';

const [ws, systems, folder, now, one, two] = process.argv.slice(2);
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const walk = (d) => (statSync(d).isDirectory() ? readdirSync(d).flatMap((f) => walk(join(d, f))) : [d]);
const reals = walk(folder);
const share = (good, all) => Math.round((1000 * good) / all) / 10;
const count = (sim, real, set) => {
  const ids = new Set(set.map((s) => s.id));
  const part = (x) => ({ ...x, scenes: x.scenes.filter((s) => ids.has(s.id)) });
  const rows = judge(part(sim), part(real), { rounds: true });
  const good = rows.filter((r) => r.mark === 'same' || r.mark === 'numbers').length;
  let last = 0;
  for (const s of part(real).scenes) {
    const mine = sim.scenes.find((x) => x.id === s.id);
    s.answers.forEach((r, i) => (last += lastLine(mine.answers[i].out) === lastLine(r.out)));
  }
  return {
    all: rows.length,
    good,
    share: share(good, rows.length),
    last,
    lastShare: share(last, rows.length),
  };
};
const programs = {};
for (const distro of ['lyrical', 'jazzy', 'humble']) {
  const real = json(reals.find((f) => f.endsWith(`compare-${distro}.json`)));
  programs[distro] = {
    first: count(json(one), real, PROGRAMS),
    second: count(json(two), real, SECOND),
    now: count(json(now), real, [...PROGRAMS, ...SECOND]),
  };
}
const out = { workspaces: json(ws), systems: json(systems), programs };
writeFileSync(fileURLToPath(new URL('stories.json', import.meta.url)), `${JSON.stringify(out, null, 2)}\n`);
for (const [d, p] of Object.entries(programs))
  console.log(
    d.padEnd(8),
    Object.entries(p)
      .map(([k, x]) => `${k}: ${x.good} of ${x.all} (${x.share} %), last line ${x.last} (${x.lastShare} %)`)
      .join(' | '),
  );
