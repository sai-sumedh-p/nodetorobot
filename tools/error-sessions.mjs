// node tools/error-sessions.mjs [path ...]   Plays the short sessions of tools/site/errorpages.mjs in the
// simulator and keeps what it answers in tools/site/error-sessions.json. The pages show exactly that.
// With --check it writes nothing and says whether the answers are still the same.
import { readFile, writeFile } from 'node:fs/promises';
import { Lab } from '../tests/lab.mjs';
import { ERROR_PAGES } from './site/errorpages.mjs';

const FILE = new URL('site/error-sessions.json', import.meta.url);
const args = process.argv.slice(2);
const check = args.includes('--check');
const want = args.filter((a) => a !== '--check');
const old = JSON.parse(await readFile(FILE, 'utf8').catch(() => '{}'));

/** Long answers lose their middle. Nobody reads forty lines here. */
const short = (out, max) => {
  const l = out.replace(/\s+$/, '').split('\n');
  return l.length <= max ? l.join('\n') : [...l.slice(0, 2), '...', ...l.slice(3 - max)].join('\n');
};
const now = {};
for (const { path, look } of ERROR_PAGES) {
  if (!look || (want.length && !want.includes(path))) continue;
  const { files = {}, others = [], cmds, from = 0, lines = 9 } = look;
  const lab = await Lab.withPython();
  const { fs } = lab.sys;
  for (const [f, text] of Object.entries(files)) fs.put(f.replace('~', fs.home), text);
  for (const c of others) {
    const t = await lab.term();
    t.submit(c);
    await lab.wait(1500);
  }
  const t = await lab.term();
  const said = [];
  for (const c of cmds) said.push({ c, out: short(await lab.run(t, c, 20000), lines) });
  if (lab.faults.length) throw lab.faults[0];
  now[path] = said.slice(from);
}
if (check) {
  // The time of the day and process numbers are different every time.
  const plain = (x) => JSON.stringify(x).replace(/\d+(\.\d+)?/g, '0');
  const other = Object.keys(now).filter((k) => plain(now[k]) !== plain(old[k]));
  const lost = Object.keys(old).filter((k) => !want.length && !now[k]);
  console.log(
    other.length || lost.length
      ? `These sessions are different now: ${[...other, ...lost].join(', ')}. Run: node tools/error-sessions.mjs`
      : `${Object.keys(now).length} sessions are as the pages show them`,
  );
  process.exit(other.length || lost.length ? 1 : 0);
}
const all = want.length ? { ...old, ...now } : now;
await writeFile(FILE, `${JSON.stringify(all, null, 2)}\n`);
for (const [k, l] of Object.entries(now))
  console.log(`\n== ${k}\n${l.map((x) => `$ ${x.c}\n${x.out}`).join('\n')}`);
process.exit(0);
