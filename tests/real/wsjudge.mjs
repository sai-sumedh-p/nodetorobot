// Compares the broken workspaces of the simulator with those of the real ROS 2.
// node tests/real/wsjudge.mjs REAL SIM [FIRST] [--show WORD]
//   REAL    folder with workspaces-DISTRO-PART.json, as the workflow "Real ROS 2" makes them
//   SIM     folder or file with workspaces-sim*.json, from workspaces.mjs
//   FIRST   the same from before anything was corrected
//   --show  prints the differences of the scenes whose name contains WORD
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { judge } from './judging.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--show');
const word = at >= 0 ? args.splice(at, 2)[1] : null;
const [real, sim, first] = args;
const walk = (d) => (statSync(d).isDirectory() ? readdirSync(d).flatMap((f) => walk(join(d, f))) : [d]);
const load = (from, re) => {
  const scenes = new Map();
  for (const f of walk(from))
    if (re.test(f)) for (const s of JSON.parse(readFileSync(f, 'utf8')).scenes) scenes.set(s.id, s);
  return [...scenes.values()];
};
/** Commands and proofs of a scene in one list. */
const flat = (scenes) => scenes.map((s) => ({ id: s.id, answers: [...s.answers, ...s.proof] }));
const share = (rows) => {
  const good = rows.filter((r) => r.mark === 'same' || r.mark === 'numbers').length;
  return { good, all: rows.length, share: Math.round((good / rows.length) * 1000) / 10 };
};
const out = {};
for (const distro of ['lyrical', 'jazzy', 'humble']) {
  const r = load(real, new RegExp(`(?:workspaces|exercises)-${distro}-\\d\\.json$`));
  if (!r.length) continue;
  const [a, b] = [sim, first].map(
    (x) => x && { scenes: flat(load(x, /(?:workspaces|exercises)-sim[\w,-]*\.json$/)) },
  );
  const theirs = { distro, scenes: flat(r) };
  const rows = judge(a, theirs);
  const repaired = r.filter((s) => s.proof.every((p) => p.ok));
  out[distro] = {
    scenes: r.length,
    repaired: repaired.length,
    now: share(rows),
    ...(b ? { first: share(judge(b, theirs)) } : {}),
  };
  const kinds = {};
  for (const x of rows) (kinds[x.scene.split('-')[0]] ??= []).push(x);
  console.log(
    `\n== ${distro}: ${repaired.length} of ${r.length} repaired, ${JSON.stringify(out[distro].now)}${b ? `, at first ${JSON.stringify(out[distro].first)}` : ''}`,
  );
  for (const [k, l] of Object.entries(kinds))
    console.log(`   ${k.padEnd(9)} ${share(l).good} of ${l.length}`);
  for (const s of r)
    if (!repaired.includes(s))
      console.log(
        `   NOT REPAIRED ${s.id}: ${s.proof
          .filter((p) => !p.ok)
          .map((p) => `${p.c} -> ${p.out.slice(-300)}`)
          .join(' ;; ')}`,
      );
  if (word !== null)
    for (const x of rows)
      if (x.scene.includes(word) && x.mark !== 'same' && x.mark !== 'numbers')
        console.log(
          `\n-- ${distro} ${x.scene}: ${x.c}  [${x.mark}]\n   simulator:\n${x.sim.map((l) => `      ${l}`).join('\n')}\n   real:\n${x.real.map((l) => `      ${l}`).join('\n')}`,
        );
}
if (args[3]) writeFileSync(args[3], `${JSON.stringify(out, null, 2)}\n`);
