import assert from 'node:assert/strict';
import { quick, similar } from '../site/js/core/class-review.js';
const run = (task, n) =>
  quick({ task, started_at: new Date(0).toISOString(), finished_at: new Date(n * 1000).toISOString() });
assert.equal(run('read/topics', 29), 30);
assert.equal(run('read/topics', 30), 0);
assert.equal(run('solve/own-x', 4), 5);
assert.equal(run('solve/own-x', 5), 0);
assert.equal(quick(null), 0);
const code = Array.from({ length: 30 }, (_, i) => 'read_' + i + ' = ' + i).join('\n');
const programs = [
  code,
  code.replaceAll(' ', '   ').replace('read_15', 'own_name'),
  'print("test")',
  code.replaceAll('read_', 'write_'),
].map((program, id) => ({ id, program }));
const pairs = await similar({ programs, starter: [] });
assert.equal(pairs.length, 1);
assert.ok(pairs[0].percent >= 80);
assert.deepEqual(await similar({ programs, starter: [{ text: code }] }), []);
console.log('Short times, thresholds, near matches, distinct work, starter and short fragments passed.');
