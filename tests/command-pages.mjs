// node tests/command-pages.mjs [slug ...] runs the same setup as the inline lab.
import assert from 'node:assert/strict';
import { Lab } from './lab.mjs';
import { pages } from '../site/js/content/command-pages.js';
import { help } from '../site/js/content/command-help.js';
import { background } from '../site/js/content/command-setup.js';
import { prepareLab } from '../site/js/core/lab-setup.js';
import { CONCEPTS } from '../site/js/content/concepts.js';
import { LEVELS } from '../site/js/content/levels.js';
import { strip } from '../site/js/engine/shell.js';

const only = process.argv.slice(2);
const ids = only.length ? only : [...pages.keys()];
assert.deepEqual(Object.keys(help).sort(), [...pages.keys()].sort());
const mistakes = new Set();
let failures = 0;
for (const id of ids) {
  try {
    const { level, concept, example } = pages.get(id);
    const guide = help[id];
    assert.ok(LEVELS[level] && CONCEPTS.has(concept));
    assert.equal(guide.mistakes.length, 3);
    assert.ok(guide.options.length >= 2);
    for (const text of guide.mistakes) {
      assert.ok(!mistakes.has(text));
      mistakes.add(text);
    }
    const l = id.startsWith('colcon-') ? await Lab.withPython() : new Lab();
    const t = await l.term({ cols: 80 });
    await prepareLab(l.sys, background(id));
    const out = await l.run(t, example, 5000);
    assert.ok(out.includes(guide.output), JSON.stringify(out.slice(-480)));
    assert.ok(t.busy || t.log.at(-1).code === 0);
    assert.deepEqual(l.faults, []);
    if (t.busy) await l.stop(t);
    console.log('PASS', id, strip(guide.output).split('\n')[0]);
  } catch (e) {
    failures++;
    console.log('FAIL', id, e.message.slice(0, 600));
  }
}
console.log(ids.length + ' examples, ' + failures + ' problems');
process.exitCode = failures ? 1 : 0;
