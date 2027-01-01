// Inspect the actual PDF streams. Also compare source downloads with a fresh build.
import assert from 'node:assert/strict';
import { readFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { sheets, pdfName } from '../site/js/content/sheets.js';
import { pathOf } from '../site/js/core/routes.js';
import { writeSheets } from '../tools/site/sheet-pdf.mjs';
const destination = pathToFileURL((await mkdtemp(join(tmpdir(), 'n2r-sheets-'))) + '/');
const pages = await writeSheets(destination);
const src = process.argv[2] || 'site';
const load = (f) => readFile(join(src, 'files', f));
let first = 0;
for (const { id, level } of [...sheets, { id: 'lab-sheets' }]) {
  const name = pdfName(id),
    bytes = await load(name),
    text = bytes.toString('latin1');
  // Compare inflated drawing instructions below. Deflate bytes vary across Node versions.
  if (id === 'services') assert.equal(level, 'c5', 'The custom service belongs to the interface level');
  const count = id === 'all' ? 2 : level ? 1 : 12;
  assert.equal((text.match(/\/Type \/Page\b/g) || []).length, count);
  assert.equal((text.match(/\/MediaBox \[0 0 595.28 841.89\]/g) || []).length, count);
  const commands = Array.from(text.matchAll(/\/Length (\d+) >>\nstream\n/g), (m) =>
    inflateSync(bytes.subarray(m.index + m[0].length, m.index + m[0].length + Number(m[1]))).toString(
      'latin1',
    ),
  );
  assert.equal(commands.length, count);
  let min = Infinity;
  for (const [i, t] of commands.entries()) {
    const page = pages[level ? first + i : i];
    assert.equal(t, page.ops.join('\n'));
    if (level) assert.equal(new URL(page.url).pathname, pathOf(level));
    assert.ok(text.includes('/URI (' + page.url + ')'));
    assert.match(t, /ROS 2 LYRICAL/);
    assert.match(t, /Jazzy/);
    assert.match(t, /Humble/);
    assert.match(t, /Three mistakes/);
    assert.ok((t.match(/ re f/g) || []).length > 600, 'QR modules');
    const fonts = Array.from(t.matchAll(/\/\w ([\d.]+) Tf/g), (m) => +m[1]);
    assert.ok(fonts.length > 20);
    min = Math.min(min, ...fonts);
    assert.ok(min >= 9);
  }
  console.log(name, count, 'A4 page(s), minimum', min, 'pt');
  if (level) first += count;
}
assert.equal(first, 12);
assert.ok((await load('ros2-cheat-sheet.pdf')).subarray(0, 4).equals(Buffer.from('%PDF')));
console.log('12 pages and the preserved original present in ' + src);
