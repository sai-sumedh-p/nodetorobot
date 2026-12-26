// What the comparisons with a real ROS 2 have in common: a scene is a list of things to do, and the
// simulator goes through it here. workspaces.py does the same on a real computer.
//   { files: { path: text }, gone: [path] }   writes and deletes files
//   { edit: path, from, to }                   changes a file that a command has made
//   { sh: line }                               something that was done before
//   { t, c, secs, lasts }                      a command in terminal t
//   { stop: t }  { wait: seconds }
// proof: commands at the end, { c, say }, or { term, say } for what a running program has written.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

export const HOME = '/home/kit';
/** Node 24 needs a flag for C++ programs. */
export function withFlag(file) {
  if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
    process.exit(
      spawnSync(
        process.execPath,
        ['--experimental-wasm-jspi', '--no-warnings', file, ...process.argv.slice(2)],
        { stdio: 'inherit' },
      ).status,
    );
}
const LASTS = /\bros2 (run|launch|topic pub -r)\b/;
export const command = (t, c) => ({
  t,
  c,
  secs: /colcon build/.test(c) ? 170 : /rosdep|apt/.test(c) ? 120 : 25,
  lasts: LASTS.test(c) && !/^timeout/.test(c),
});

/** The simulator goes through a scene. */
export async function simulate(s) {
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
  for (const m of s.lacks || []) sys.missing.add(`laptop:py:${m}`);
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
    if (x.edit) {
      const p = x.edit.replace('~', HOME);
      const old = sys.fs.read(p);
      if (!old.includes(x.from)) throw new Error(`${s.id}: ${x.from} is not in ${x.edit}`);
      sys.fs.put(
        p,
        old.replace(x.from, () => x.to),
      );
    } else if (x.wait) await sys.sched.run(x.wait * 1000);
    else if (x.files) {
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
  for (const x of s.proof)
    if (x.term) {
      // What a program that is still running has written in its terminal.
      await sys.sched.run(1500);
      proof.push({
        c: `terminal ${x.term}`,
        say: x.say,
        out: strip(terms.get(x.term).log.at(-1).out).slice(-6000),
      });
    } else proof.push({ say: x.say, ...(await ask(await open(`proof${++k}`), x.c, x)) });
  for (const p of [...sys.procs.values()]) p.signal('SIGKILL');
  sys.py.dispose?.();
  return { id: s.id, answers, proof };
}

/** Writes the scenes, plays them in the simulator, and writes what it answers. */
export async function both(scenes, out, name, only = '') {
  mkdirSync(out, { recursive: true });
  writeFileSync(`${out}/${name}.json`, JSON.stringify(scenes, null, 1));
  const done = [];
  for (const s of scenes) done.push(await simulate(s));
  writeFileSync(
    `${out}/${name}-sim${only ? `-${only}` : ''}.json`,
    JSON.stringify({ distro: 'simulator', scenes: done }, null, 1),
  );
  const good = done.filter((s) => s.proof.every((p) => new RegExp(p.say, 'm').test(p.out)));
  console.log(
    `${scenes.length} scenes, ${done.reduce((n, s) => n + s.answers.length + s.proof.length, 0)} commands. All right in the simulator: ${good.length}.`,
  );
  for (const s of done)
    if (!good.includes(s))
      console.log(
        `  ${s.id}: ${s.proof
          .filter((p) => !new RegExp(p.say, 'm').test(p.out))
          .map((p) => `${p.c} -> ${p.out.slice(-400).replace(/\n/g, ' | ')}`)
          .join(' ;; ')}`,
      );
}
