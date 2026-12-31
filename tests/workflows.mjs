// node tests/workflows.mjs [topic or topic-py ...]   Goes the whole way on every page that has one:
// types every command, writes every file, and looks for what the page promises.
import { readFile, readdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { WORKFLOWS, parseWorkflows } from '../site/js/content/workflows.js';

if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status,
  );
const dir = new URL('../site/js/content/workflows/', import.meta.url);
const want = process.argv.slice(2);
const FAULT =
  /Traceback \(most recent|command not found|No such file|error:|Error:|not found|usage:|core dumped|failed|stderr:|WARNING/;
const plain = (s) => s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '');
const bad = [];
let commands = 0;
let ways = 0;
const files = (await readdir(dir)).map((f) => f.replace('.md', ''));
for (const f of files) if (!WORKFLOWS[f]) bad.push(`${f} has no title in workflows.js`);
for (const id of Object.keys(WORKFLOWS)) {
  if (want.length && !want.some((w) => w.split('-')[0] === id)) continue;
  if (!files.includes(id)) {
    bad.push(`${id}.md is missing`);
    continue;
  }
  const all = parseWorkflows(await readFile(new URL(`${id}.md`, dir), 'utf8'))[id];
  for (const [lang, steps] of Object.entries(all)) {
    if (want.length && !want.includes(id) && !want.includes(`${id}-${lang}`)) continue;
    ways++;
    const say = (m) => bad.push(`${id}-${lang}: ${m}`);
    const l = await Lab.withPython();
    attachCpp(l.sys);
    const { fs } = l.sys;
    const terms = [];
    const at = (p) => p.replace('~', fs.home);
    const term = async (n) => {
      while (terms.length < n) terms.push(await l.term({ cols: 160 }));
      return terms[n - 1];
    };
    try {
      for (const [k, step] of steps.entries())
        for (const [i, x] of step.items.entries()) {
          const where = `step ${k + 1}, '${step.title}':`;
          if (/—|–/.test(x.md || '')) say(`${where} a long dash`);
          if (x.code && x.after === undefined) fs.put(at(x.path), x.code, { sys: false });
          else if (x.code) {
            const old = fs.read(at(x.path));
            const s = typeof old === 'string' ? old : new TextDecoder().decode(old);
            if (s.split(x.after).length !== 2) say(`${where} '${x.after}' is not once in ${x.path}\n${s}`);
            fs.put(
              at(x.path),
              s.replace(x.after, () => `${x.after}\n${x.code.trimEnd()}`),
              { sys: false },
            );
          } else if (x.run && !x.real) {
            commands++;
            const t = await term(x.t);
            if (t.busy) await l.stop(t);
            t.submit(x.run);
            const e = t.log.at(-1);
            const see = [];
            for (let j = i + 1; step.items[j]?.see; j++) see.push(step.items[j].see);
            const ok = () => see.length && see.every((s) => plain(e.out).includes(s));
            const building = /colcon|rosdep/.test(x.run);
            for (let n = 0; n < (building ? 900 : 200) && (n < 3 || (t.busy && !ok())); n++)
              await l.wait(100);
            if (/bag_recorder$/.test(x.run)) await l.wait(5000);
            if (!see.length) await l.wait(/ros2 run/.test(x.run) ? 2500 : 700);
            const o = plain(e.out);
            for (const s of see)
              if (!o.includes(s)) say(`${where} '${x.run}' does not show '${s}'\n${o.trim().slice(-900)}`);
            if (building && t.busy) say(`${where} '${x.run}' does not end`);
            // A test that fails on purpose shows an error, and that is right.
            if (FAULT.test(o) && !/colcon test/.test(x.run))
              say(`${where} '${x.run}' shows an error\n${o.trim().slice(0, 1200)}`);
          }
        }
      // A node that dies later is seen here.
      await l.wait(1500);
      for (const t of terms) {
        const o = plain(
          t.log
            .filter((e) => !/colcon test/.test(e.line))
            .map((e) => e.out)
            .join('\n'),
        );
        if (/Traceback|core dumped/.test(o)) say(`a program died\n${o.slice(-1200)}`);
      }
      for (const f of l.faults) say(`the lab itself failed: ${f.message}`);
    } catch (e) {
      say(e.stack);
    }
  }
}
for (const b of [...new Set(bad)]) console.log(`FAIL ${b}`);
console.log(`${ways} ways from an empty folder, ${commands} commands, ${bad.length} problems`);
process.exit(bad.length ? 1 : 0);
