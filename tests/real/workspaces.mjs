// Broken workspaces on two computers: the simulator and a real ROS 2 go through the same past, see
// the same fault, and are repaired with the same commands.
// node tests/real/workspaces.mjs out [KIND]   writes out/workspaces.json (what to do, for
// workspaces.py) and out/workspaces-sim.json (what the simulator answers).
import { fileURLToPath } from 'node:url';
import { rng } from '../../site/js/engine/util.js';
import { WORKSPACES, write } from '../../site/js/content/workspaces.js';
import { HOME, both, command, withFlag } from './scene.mjs';

withFlag(fileURLToPath(import.meta.url));
const [out = 'out', only] = process.argv.slice(2);
const SEEDS = [1, 2, 3, 4, 5, 6];

/** A file system that only remembers texts, so the changes of a past can be written down. */
class Notes {
  constructor() {
    this.now = new Map();
    this.was = new Map();
    this.fs = { rm: (p) => this.now.delete(p) };
  }
  write(p, text) {
    this.now.set(p.replace('~', HOME), text);
  }
  file(p) {
    return this.now.get(p.replace('~', HOME)) ?? null;
  }
  /** What has changed since the last question. */
  step() {
    const files = Object.fromEntries([...this.now].filter(([p, t]) => this.was.get(p) !== t));
    const gone = [...this.was.keys()].filter((p) => !this.now.has(p));
    this.was = new Map(this.now);
    return Object.keys(files).length || gone.length ? [{ files, gone }] : [];
  }
}
/** One broken workspace as a list of things to do, the same for both computers. */
export function scene(kind, no) {
  const r = rng(no * 104729 + 11);
  r.no = no;
  const d = WORKSPACES[kind].make(r);
  const n = new Notes();
  const steps = [];
  for (const x of d.past)
    if (x.build) steps.push(...n.step(), { sh: `cd ${x.build} && colcon build`, secs: 170 });
    else write(n, x);
  steps.push(...n.step(), command(1, d.begin));
  let place = `${HOME}/ros2_ws`;
  for (const a of d.seq) {
    if (a.edit) {
      const old = n.file(a.edit);
      if (!old.includes(a.from)) throw new Error(`${kind}-${no}: ${a.from} is not in ${a.edit}`);
      n.write(a.edit, old.replace(a.from, a.to));
      steps.push(...n.step());
    } else if (a.c) {
      steps.push(command(a.t, a.c));
      // The notes follow the files that a command renames, because a later step may change them.
      const cd = /^cd (\S+)/.exec(a.c);
      if (cd) place = cd[1].replace('~', HOME);
      const mv = /^mv (\S+) (\S+)$/.exec(a.c);
      if (mv) {
        const [from, to] = [
          `${place}/${mv[1]}`,
          `${place}/${mv[2].replace(/\/$/, `/${mv[1].split('/').pop()}`)}`,
        ];
        for (const m of [n.now, n.was])
          for (const [p, t] of [...m])
            if (p === from || p.startsWith(`${from}/`)) {
              m.delete(p);
              m.set(to + p.slice(from.length), t);
            }
      }
    } else if (a.stop) steps.push({ stop: a.stop });
  }
  return {
    id: `${kind}-${no}`,
    kind,
    cpp: !!d.cpp,
    lacks: d.lacks || [],
    steps,
    proof: d.proof.map((x) => ({ secs: 25, ...x })),
  };
}

const kinds = Object.keys(WORKSPACES).filter((k) => !only || only.split(',').includes(k));
const scenes = kinds.flatMap((k) => SEEDS.map((n) => scene(k, n)));
await both(scenes, out, 'workspaces', only);
process.exit(0);
