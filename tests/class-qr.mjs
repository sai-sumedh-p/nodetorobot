import assert from 'node:assert/strict';
import { matrix } from '../site/js/core/class-qr.js';
import { createRequire } from 'node:module';
const decode = createRequire(process.cwd() + '/out/qr-check/x.js')('jsqr');
for (const text of ['http://127.0.0.1:4310/teachers#join/ABCDEF', 'x'.repeat(134)]) {
  const grid = matrix(text),
    n = 294,
    pixels = new Uint8ClampedArray(n * n * 4).fill(255);
  for (let i = 0; i < n * n; i++)
    if (grid[Math.floor(i / n / 6) - 4]?.[Math.floor((i % n) / 6) - 4]) pixels.fill(0, 4 * i, 4 * i + 3);
  assert.equal(decode(pixels, n, n)?.data, text);
}
assert.throws(() => matrix('x'.repeat(135)));
console.log('Decoded the local join URL and maximum QR payload. Oversized URL rejected.');
