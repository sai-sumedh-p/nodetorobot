// Two loopback origins. Serve the real runtimes with CORS and keep the app on its own origin.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { runtimePolicy } from '../tools/site/runtime-policy.mjs';
import { runtimeRoot } from '../site/js/core/runtime.js';
import { walk } from './friendly.mjs';
const { chromium } = createRequire(process.cwd() + '/out/pw/x.js')('playwright');
const policy = "script-src 'self'; connect-src 'self'; worker-src 'self'";
for (const value of [
  'http://test.invalid',
  'https://*.invalid',
  'https://test.invalid/sub?q=1',
  'https://test.invalid/;bad',
])
  assert.throws(() => runtimeRoot({ runtimeBase: value }));
assert.equal(runtimePolicy(policy, { offline: true, runtimeBase: 'https://test.invalid' }), policy);
assert.equal(runtimePolicy(policy, { runtimeBase: '' }), policy);
const origin = 'http://127.0.0.1:' + (12000 + Math.floor(Math.random() * 19000));
const seen = new Set(),
  errors = [];
const vendor = createServer(async (req, res) => {
  const path = new URL(req.url, origin).pathname;
  if (!/^\/lab\/vendor\/(pyodide|clang|mujoco)\/[a-z0-9_.+-]+$/i.test(path)) {
    res.writeHead(404).end();
    return;
  }
  const data = await readFile('site/' + path.slice(5)).catch(() => null);
  if (!data) {
    res.writeHead(404).end();
    return;
  }
  seen.add(path);
  res.writeHead(200, {
    'access-control-allow-origin': origin,
    'content-type': /\.m?js$/.test(path)
      ? 'text/javascript'
      : path.endsWith('.wasm')
        ? 'application/wasm'
        : 'application/octet-stream',
    'content-length': data.length,
  });
  res.end(data);
});
vendor.listen(0, '127.0.0.1');
await once(vendor, 'listening');
const host = 'http://127.0.0.1:' + vendor.address().port;
const runtimeBase = host + '/lab';
const server = spawn(
  process.execPath,
  [
    '--input-type=module',
    '-e',
    "import {CONFIG} from './site/config.js'; CONFIG.runtimeBase=process.env.TEST_RUNTIME; await import('./serve.mjs');",
  ],
  { windowsHide: true, env: { ...process.env, PORT: new URL(origin).port, TEST_RUNTIME: runtimeBase } },
);
let browser;
try {
  await once(server.stdout, 'data');
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: [
      '--enable-unsafe-swiftshader',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ],
  });
  const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url());
    if (
      ![origin, host].includes(u.origin) ||
      (u.origin === origin && /^\/vendor\/(pyodide|clang|mujoco)\//.test(u.pathname))
    ) {
      errors.push(u.pathname);
      return r.abort();
    }
    if (u.pathname === '/config.js')
      return r.fulfill({
        contentType: 'text/javascript',
        body:
          'export const CONFIG=' +
          JSON.stringify({ runtimeBase, home: origin + '/', classes: false, supabase: null }),
      });
    return r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 180));
  });
  await walk({ origin, mode: 'friendly-loads-host', fresh: async () => p });
  for (const name of [
    'pyodide/pyodide.asm.wasm',
    'clang/llvm.core.wasm.gz',
    'mujoco/mujoco.wasm',
    'mujoco/mujoco.js',
  ])
    assert.ok(seen.has('/lab/vendor/' + name), name);
  assert.deepEqual(errors, []);
  console.log(
    'Two loopback servers. Python, C++ and physics used the configured directory.',
    seen.size,
    'distinct files. No external requests.',
  );
} finally {
  await browser?.close();
  server.kill();
  vendor.close();
  vendor.closeAllConnections();
}
