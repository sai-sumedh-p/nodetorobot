// Same optional decoder as tests/class-qr.mjs. Scan the rendered paper, not the input matrix.
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { sheets } from '../site/js/content/sheets.js';
import { pathOf } from '../site/js/core/routes.js';
import { CONFIG } from '../site/config.js';
const decode = createRequire(process.cwd() + '/out/qr-check/x.js')('jsqr');
for (const [i, s] of [...sheets, sheets.at(-1)].entries()) {
  const pgm = execFileSync(
    'pdftoppm',
    [
      '-gray',
      '-r',
      '216',
      '-f',
      String(i + 1),
      '-singlefile',
      '-x',
      '1440',
      '-y',
      '2160',
      '-W',
      '330',
      '-H',
      '330',
      'site/files/ros2-lab-sheets.pdf',
    ],
    { windowsHide: true },
  );
  const header = 'P5\n330 330\n255\n';
  assert.equal(pgm.subarray(0, header.length).toString(), header);
  const pixels = new Uint8ClampedArray(330 * 330 * 4).fill(255);
  pgm.subarray(header.length).forEach((v, j) => pixels.fill(v, j * 4, j * 4 + 3));
  const value = decode(pixels, 330, 330)?.data;
  assert.equal(value, new URL(pathOf(s.level), CONFIG.home).href);
  console.log('A4 page', i + 1, s.id, value);
}
