// node tests/concepts.mjs [group or page ...]   Checks the concept library: every
// page exists and is complete, links lead somewhere, pictures can be drawn,
// every demo command and every program on a page really runs.
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { CONCEPTS, GROUPS, WRITTEN, parseConcepts } from '../site/js/content/concepts.js';
import { ALL_IDS } from '../site/js/content/tracks.js';
import { TOOLS } from '../site/js/content/tools.js';
import { CHALLENGE_IDS } from '../site/js/content/challenges.js';
import { WORKFLOWS } from '../site/js/content/workflows.js';
import './dom.mjs';
import { PLAYS } from '../site/js/ui/plays.js';
import { picture } from '../site/js/ui/pics.js';

if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status,
  );
const want = process.argv.slice(2);
const docs = {};
const bad = [];
const t0 = performance.now();
let demos = 0;
let programs = 0;
for (const g of GROUPS)
  if (WRITTEN.has(g.id)) {
    try {
      Object.assign(
        docs,
        parseConcepts(
          await readFile(new URL(`../site/js/content/concepts/${g.id}.md`, import.meta.url), 'utf8'),
        ),
      );
    } catch (e) {
      bad.push(`${g.id}.md: ${e.message}`);
    }
  }
const chosen = [...CONCEPTS.values()]
  .filter((c) => WRITTEN.has(c.group.id))
  .filter((c) => !want.length || want.includes(c.id) || want.includes(c.group.id));
const PAGES = new Set([
  'write',
  'exercises',
  'about',
  'start',
  'check',
  'levels',
  'concepts',
  'practice',
  'drills',
  'sandbox',
  'tools',
  'reference',
  'progress',
  'teach',
  'verify',
  'privacy',
  'home',
]);
const linkOk = (u) => {
  if (u.startsWith('https://')) return true;
  const [a, b] = u.replace(/^#/, '').split('/');
  return a === 'concepts'
    ? !b || CONCEPTS.has(b)
    : a === 'tools'
      ? !b || TOOLS.some((t) => t[0] === b)
      : PAGES.has(a) || ALL_IDS.includes(a) || CHALLENGE_IDS.some((c) => a === `challenge-${c}`);
};
for (const id of Object.keys(docs)) if (!CONCEPTS.has(id)) bad.push(`${id}: not in the list`);
for (const c of chosen) {
  const d = docs[c.id];
  const say = (m) => bad.push(`${c.id}: ${m}`);
  if (!d) {
    say('the page is missing');
    continue;
  }
  if (!d.blocks[0]?.pic) say('does not begin with a picture');
  if (!d.next.length || !d.docs.length) say('has no "read next" or no official page');
  if (!d.blocks.some((b) => b.deep)) say('has no part that goes deeper');
  for (const l of c.levels) if (!ALL_IDS.includes(l)) say(`level ${l} does not exist`);
  for (const n of d.next) if (!CONCEPTS.has(n) || n === c.id) say(`'${n}' in @next does not exist`);
  for (const b of d.blocks) {
    if (b.play && !PLAYS[b.play]) say(`the picture '${b.play}' does not exist`);
    if (b.work && !WORKFLOWS[b.work]) say(`the way '${b.work}' does not exist`);
    if (b.pic) {
      try {
        const o = picture(b.pic, b.label).outerHTML;
        if (/NaN|undefined/.test(o)) say('the picture has a hole');
      } catch (e) {
        say(`the picture cannot be drawn: ${e.message}`);
      }
    }
    if (b.ask && (b.ask.ok < 0 || b.ask.a.length < 3 || !b.ask.why)) say('the question is not complete');
  }
  if (!d.blocks.some((b) => b.ask)) say('has no question at the end');
  const all = d.blocks.map((b) => [b.md, b.intro, ...(b.tries || []).map((t) => t.md)].join('\n')).join('\n');
  for (const m of all.matchAll(/\]\(([^)\s]+)\)/g)) if (!linkOk(m[1])) say(`the link ${m[1]} leads nowhere`);
  for (const m of all.matchAll(/\{\{(\w+)\}\}/g))
    if (!ALL_IDS.includes(m[1])) say(`{{${m[1]}}} is not a level`);
  if (/—|–/.test(all.replace(/```[\s\S]*?```/g, ''))) say('has a long dash');
  const n = all.split(/\s+/).length;
  if (n > 1500) say(`has ${n} words`);
}
// Demos and programs, played one page after the other.
const show = (o) => o.trim().split('\n').slice(-6).join('\n      ').slice(0, 700);
const FAULT =
  /Traceback \(most recent|command not found|No such file|error:|Error:|not found|usage:|Unknown topic|core dumped|ros2: error/;
for (const c of chosen) {
  const d = docs[c.id];
  if (!d) continue;
  const lab = d.blocks.find((b) => b.lab);
  const codes = d.blocks.filter((b) => b.code);
  if (!lab && !codes.length) continue;
  const say = (m) => bad.push(`${c.id}: ${m}`);
  try {
    const l = await Lab.withPython();
    const { sys } = l;
    const terms = [];
    const term = async (n) => {
      while (terms.length < n) terms.push(await l.term({ cols: 150 }));
      return terms[n - 1];
    };
    for (const b of codes)
      for (const x of b.code)
        if (x.file.startsWith('~/')) sys.fs.put(x.file.replace('~', sys.fs.home), x.text, { sys: false });
    for (const b of lab?.bg || []) {
      const t = await l.term({ cols: 120 });
      t.submit(b);
      await l.wait(900);
    }
    const play = async (t, cmd, sees, what) => {
      const tty = await term(t);
      if (tty.busy) await l.stop(tty);
      tty.submit(cmd);
      const e = tty.log.at(-1);
      await l.wait(300);
      const wanted = sees.some((s) => s?.startsWith('!'));
      const re = sees.filter(Boolean).map((s) => new RegExp(s.replace(/^!/, '')));
      for (
        let i = 0;
        i < 120 && (tty.busy || i < 3) && !(re.length && re.every((r) => r.test(plain(e.out))));
        i++
      )
        await l.wait(100);
      for (let i = 0; i < 12 && tty.busy; i++) await l.wait(100);
      if (!re.length) await l.wait(1500);
      const o = plain(e.out);
      for (const r of re) if (!r.test(o)) say(`${what} '${cmd}' does not show ${r}\n      ${show(o)}`);
      if (FAULT.test(o) && !wanted) say(`${what} '${cmd}' shows an error\n      ${show(o)}`);
    };
    for (const t of lab?.tries || []) {
      demos++;
      if (!t.md) say(`'${t.c}' has no text`);
      await play(t.t, t.c, t.see, 'the demo command');
    }
    for (const b of codes)
      if (b.run) {
        programs++;
        await play(b.run.t, b.run.c, [b.see], 'the program');
      }
    for (const f of l.faults) say(`the lab itself failed: ${f.message}`);
    for (const b of codes)
      for (const x of b.code)
        if (x.lang === 'cpp') {
          programs++;
          const e = await compile(
            /\bint main\s*\(|REGISTER_NODE\(/.test(x.text)
              ? x
              : { ...x, text: `${x.text.replace('#pragma once\n', '')}\nint main() { return 0; }\n` },
          );
          if (e) say(`${x.file} does not compile\n      ${show(e)}`);
        }
    for (const b of codes)
      for (const x of b.code)
        if (x.lang === 'py' && !x.file.startsWith('~/') && !/^(In|After|One|Many)/.test(x.file))
          say(`${x.file} should start with ~/ so that it can run`);
  } catch (e) {
    say(e.stack);
  }
}
function plain(s) {
  return s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '');
}
async function compile(x) {
  const l = new Lab();
  attachCpp(l.sys);
  const t = await l.term({ cols: 160 });
  const p = '/home/kit/ws/src/demo';
  const exec = x.file.replace(/\W.*$/, '');
  const deps = [
    ...new Set([...x.text.matchAll(/#include\s+["<]([a-z]\w*)\/[\w/]+\.hpp[">]/g)].map((m) => m[1])),
  ].filter((d) => l.sys.pkgs?.has?.(d) ?? true);
  l.sys.fs.put(`${p}/src/${exec}.cpp`, x.text);
  l.sys.fs.put(
    `${p}/package.xml`,
    `<?xml version="1.0"?>\n<package format="3">\n  <name>demo</name>\n  <version>0.0.1</version>\n  <description>demo</description>\n  <maintainer email="a@b.c">a</maintainer>\n  <license>Apache-2.0</license>\n  <buildtool_depend>ament_cmake</buildtool_depend>\n${deps.map((d) => `  <depend>${d}</depend>\n`).join('')}  <export><build_type>ament_cmake</build_type></export>\n</package>\n`,
  );
  const target = (d) => (/_msgs$|_srvs$|_interfaces$/.test(d) ? `\${${d}_TARGETS}` : `${d}::${d}`);
  l.sys.fs.put(
    `${p}/CMakeLists.txt`,
    `cmake_minimum_required(VERSION 3.20)\nproject(demo)\nfind_package(ament_cmake REQUIRED)\n${deps.map((d) => `find_package(${d} REQUIRED)\n`).join('')}add_executable(${exec} src/${exec}.cpp)\ntarget_link_libraries(${exec} PUBLIC ${deps.map(target).join(' ')})\ninstall(TARGETS ${exec} DESTINATION lib/\${PROJECT_NAME})\nament_package()\n`,
  );
  const o = plain(await l.run(t, 'cd ~/ws && colcon build', 60000));
  return /1 package finished/.test(o) && !/warning:/.test(o)
    ? ''
    : o
        .split('\n')
        .filter((l) => /error|warning/.test(l))
        .slice(0, 5)
        .join('\n') || o;
}
for (const b of bad) console.log(`FAIL ${b}`);
console.log(
  `\n${chosen.length} pages, ${demos} demo commands and ${programs} programs, ${bad.length} problems (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(bad.length ? 1 : 0);
