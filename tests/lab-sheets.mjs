// node --experimental-wasm-jspi tests/lab-sheets.mjs [sheet ids]
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { makeSheets } from '../site/js/content/lab-sheets.js';
import { PAGES } from '../site/js/content/cheatsheet.js';
import { pathOf, nameAt } from '../site/js/core/routes.js';

if (typeof WebAssembly.Suspending !== 'function' && !process.execArgv.includes('--experimental-wasm-jspi')) {
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status ?? 1,
  );
}
const data = await makeSheets((p) => readFile(new URL('../site/js/content/' + p, import.meta.url), 'utf8'));
const commands = (s) => s.groups.flatMap((g) => g[1].map((r) => r[0]));
const all = new Set(commands(data.at(-1)));
assert.deepEqual(
  all,
  new Set([
    ...PAGES.flatMap((p) => p.parts.flatMap((g) => g[1].map((r) => r[0]))),
    ...data.slice(0, -1).flatMap(commands),
  ]),
);
assert.equal(data.length, 11);
assert.equal(data[9].faults.length, 10);
const wanted = process.argv.slice(2);
for (const s of data.slice(0, -1)) {
  if (wanted.length && !wanted.includes(s.id)) continue;
  const l = await Lab.withPython();
  if (s.id === 'cpp') attachCpp(l.sys);
  const a = await l.term(),
    b = await l.term(),
    c = await l.term();
  const fs = a.shell.fs,
    home = fs.home;
  const lines = commands(s);
  const called = new Set(),
    written = new Set();
  const put = (index, where = '', insert) => {
    const [name, text] = s.files[index],
      p = home + '/' + where + name.split(' ·')[0];
    if (!fs.isDir(p.slice(0, p.lastIndexOf('/'))))
      fs.mkdir(p.slice(0, p.lastIndexOf('/')), { parents: true });
    if (insert) {
      const old = fs.read(p);
      assert.ok(old.includes(insert));
      fs.write(p, old.replace(insert, text + '\n' + insert));
    } else fs.write(p, text + '\n');
    written.add(index);
  };
  const run = async (i, t = a, stay = false, match) => {
    const cmd = lines[i];
    assert.ok(cmd);
    const out = await l.run(t, cmd, stay ? 1800 : 90000);
    const log = t.log.at(-1);
    if (stay) assert.ok(t.busy, cmd + ' stopped ' + out);
    else assert.ok(!t.busy && log.code === 0, cmd + ' failed (' + log.code + ') ' + out);
    if (match) assert.match(out, match, cmd + ' returned ' + out);
    called.add(i);
    console.log('ok', s.id, cmd);
  };
  const range = async (start, end, t) => {
    for (let i = start; i <= end; i++) await run(i, t);
  };
  try {
    assert.equal(nameAt(pathOf(s.level)), s.level);
    assert.equal(s.mistakes.length, 3);
    switch (s.id) {
      case 'linux':
        await range(0, 4);
        // In the site nano hands the path to Files. Supply the learner's edit there.
        l.sys.on('edit', ({ fs, path }) => fs.write(path, 'lab note\n'));
        await run(5);
        await run(6, a, false, /lab note/);
        await range(7, 9);
        assert.ok(fs.isFile(home + '/ros2_ws/notes.txt') && !fs.exists(home + '/ros2_ws/old.txt'));
        break;
      case 'daily':
        await run(0, a, true);
        await range(1, 9, b);
        await run(10, b, true, /rate/);
        await l.stop(b);
        await range(11, 14, b);
        break;
      case 'workspace':
        await range(0, 6);
        await run(7);
        await range(8, 12);
        break;
      case 'python':
        put(0);
        put(1);
        await run(0, a, true);
        await run(1, b, true);
        await run(2, c, false, /chatter/);
        assert.match(b.log.at(-1).out, /Hello \d+/);
        break;
      case 'cpp':
        await range(0, 3);
        put(0, 'ros2_ws/src/');
        put(1, 'ros2_ws/src/');
        await range(4, 6);
        await run(7, a, true);
        await run(8, b);
        await run(9, b, true);
        await l.wait(2500);
        assert.match(b.log.at(-1).out, /heard: Hello/);
        break;
      case 'services': {
        await run(0, a, true);
        await range(1, 6, b);
        await run(7, b);
        const folder = 'ros2_ws/src/lab5_interfaces/';
        put(0, folder);
        put(1, folder, 'ament_package()');
        put(2, folder, '</package>');
        await range(8, 10, b);
        await run(11, b, false, /float64 number[\s\S]+float64 result/);
        break;
      }
      case 'launch':
        await run(0, a, true);
        await range(1, 4, b);
        await run(5, b, false, /200/);
        await l.stop(a);
        put(0);
        await run(6, b, true);
        await run(7, c, false, /left[\s\S]*right/);
        await run(8, c);
        break;
      case 'qos':
        await run(0, a, true);
        await run(1, b, false, /BEST_EFFORT/i);
        await run(2, b, true, /incompatible QoS/i);
        assert.doesNotMatch(b.log.at(-1).out, /21\.5/);
        await l.stop(b);
        await run(3, b, true, /21\.5/);
        break;
      case 'tf':
        put(0);
        await run(0);
        await run(1, a, true);
        await run(2, b, true);
        await run(3, c, false, /base_link|frames/);
        break;
      case 'errors':
        await range(0, 4);
        break;
    }
    assert.equal(called.size, lines.length);
    assert.equal(written.size, s.files.length);
    console.log(s.id, called.size, 'steps and', written.size, 'files passed');
  } catch (e) {
    console.error(s.id, e.stack);
    process.exitCode = 1;
  } finally {
    for (const t of [a, b, c]) if (t.busy) await l.stop(t);
    l.sys.dispose?.();
  }
}
