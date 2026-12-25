// Broken workspaces on two computers: the simulator and a real ROS 2 go through the same past, see
// the same fault, and are repaired with the same commands.
// node tests/real/workspaces.mjs out [KIND]   writes out/workspaces.json (what to do, for
// workspaces.py) and out/workspaces-sim.json (what the simulator answers).
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rng } from '../../site/js/engine/util.js';
import { WORKSPACES, write } from '../../site/js/content/workspaces.js';

if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status,
  );
const [out = 'out', only] = process.argv.slice(2);
const SEEDS = [1, 2, 3, 4, 5, 6];
const HOME = '/home/kit';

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
const LASTS = /\bros2 (run|launch|topic pub -r)\b/;
const command = (t, c) => ({
  t,
  c,
  secs: /colcon build/.test(c) ? 170 : /rosdep|apt/.test(c) ? 120 : 25,
  lasts: LASTS.test(c) && !/^timeout/.test(c),
});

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

/** The simulator goes through a scene. */
async function simulate(s) {
  const { createMachine } = await import('../../site/js/engine/index.js');
  await import('../../site/js/sim/index.js');
  const { settle } = await import('../../site/js/engine/sched.js');
  const { strip } = await import('../../site/js/engine/shell.js');
  const { pythonHost } = await import('../lab.mjs');
  const { DirectLink, PyClient } = await import('../../site/js/py/client.js');
  const sys = createMachine({ epoch: 1798087304204 });
  sys.py = new PyClient(sys, new DirectLink(await pythonHost()));
  if (s.cpp) (await import('../cpphost.mjs')).attachCpp(sys);
  sys.fs.rm(`${HOME}/.bashrc`);
  for (const m of s.lacks) sys.missing.add(`laptop:py:${m}`);
  const terms = new Map();
  const open = async (k) => {
    if (!terms.has(k)) {
      const t = sys.newTty({ cols: 110, rows: 40 });
      terms.set(k, t);
      await t.boot();
      await settle();
    }
    return terms.get(k);
  };
  const ask = async (t, c, { secs, lasts }) => {
    if (t.busy) {
      t.interrupt();
      for (let i = 0; i < 100 && t.busy; i++) await sys.sched.run(50);
    }
    t.submit(c);
    await settle(40);
    const e = t.log.at(-1);
    const end = sys.sched.now + (lasts ? 6000 : secs * 1000);
    while (t.busy && sys.sched.now < end) {
      await sys.sched.run(50);
      if (s.cpp)
        await new Promise((r) => {
          setTimeout(r, 4);
        });
    }
    return { c, code: e.code, stopped: t.busy, out: strip(e.out) };
  };
  const answers = [];
  let k = 0;
  for (const x of s.steps) {
    if (x.files) {
      for (const [p, t] of Object.entries(x.files)) sys.fs.put(p, t);
      for (const p of x.gone) if (sys.fs.exists(p)) sys.fs.rm(p);
    } else if (x.sh)
      answers.push({
        past: true,
        ...(await ask(await open(`past${++k}`), `source /opt/ros/lyrical/setup.bash; ${x.sh}`, x)),
        c: x.sh,
      });
    else if (x.stop) {
      const t = await open(x.stop);
      t.interrupt();
      for (let i = 0; i < 100 && t.busy; i++) await sys.sched.run(50);
    } else answers.push(await ask(await open(x.t), x.c, x));
  }
  const proof = [];
  for (const x of s.proof) proof.push({ say: x.say, ...(await ask(await open(`proof${++k}`), x.c, x)) });
  for (const p of [...sys.procs.values()]) p.signal('SIGKILL');
  sys.py.dispose?.();
  return { id: s.id, answers, proof };
}

const kinds = Object.keys(WORKSPACES).filter((k) => !only || only.split(',').includes(k));
const scenes = kinds.flatMap((k) => SEEDS.map((n) => scene(k, n)));
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/workspaces.json`, JSON.stringify(scenes, null, 1));
const done = [];
for (const s of scenes) done.push(await simulate(s));
writeFileSync(
  `${out}/workspaces-sim${only ? `-${only}` : ''}.json`,
  JSON.stringify({ distro: 'simulator', scenes: done }, null, 1),
);
const good = done.filter((s) => s.proof.every((p) => new RegExp(p.say, 'm').test(p.out)));
console.log(
  `${scenes.length} scenes, ${done.reduce((n, s) => n + s.answers.length + s.proof.length, 0)} commands. Repaired in the simulator: ${good.length}.`,
);
for (const s of done)
  if (!good.includes(s))
    console.log(
      `  ${s.id}: ${s.proof
        .filter((p) => !new RegExp(p.say, 'm').test(p.out))
        .map((p) => `${p.c} -> ${p.out.slice(-160).replace(/\n/g, ' | ')}`)
        .join(' ;; ')}`,
    );
process.exit(0);
