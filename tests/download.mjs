// node tests/download.mjs
// Large files over a weak line: breaks, silence and faults of the server.
import { createServer } from 'node:http';
import { readFileSync, statSync } from 'node:fs';
import { LOST, mb, meter, runtimeLabel, sturdy } from '../site/js/core/download.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `   ${more}` : ''}`);
};
const samples = [];
const count = meter((n) => samples.push(n));
for (const n of [20000, 80000, 70500, 1000000]) count(n);
check(
  'meter accumulates small chunks without counting a second time',
  String(samples) === '100000,1170500' && mb(samples[1]) === '1.2 MB',
);
check(
  'startup, optional package, ready and failure labels',
  runtimeLabel('Python', 'loading', 0) === 'Loading Python…' &&
    runtimeLabel('Python', 'package', 5000000) === 'NumPy · 5.0 MB' &&
    !runtimeLabel('C++', 'ready', 5000000) &&
    runtimeLabel('C++', 'failed').includes('run again'),
);
const file = Uint8Array.from({ length: 400000 }, (_, i) => (i * 31 + (i >> 8)) & 255);
const same = (a) => a.length === file.length && a.every((x, i) => x === file[i]);
let hits = 0;
const wait = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
// Each address behaves badly for its first visits: /break/3 breaks off 3 times.
const server = createServer(async (q, r) => {
  const [, kind, n] = q.url.split('/');
  const no = ++hits;
  const poor = no <= Number(n);
  if (kind === 'none') {
    r.writeHead(404).end('no');
    return;
  }
  if (kind === 'fault' && poor) {
    r.writeHead(503).end('busy');
    return;
  }
  r.writeHead(200, { 'content-type': 'application/wasm', 'content-length': file.length });
  for (let i = 0; i < file.length; i += 50000) {
    if (poor && i >= 100000 * no) {
      if (kind === 'break') {
        r.destroy();
        return;
      }
      if (kind === 'quiet') return;
    }
    r.write(file.subarray(i, i + 50000));
    await wait(1);
  }
  r.end();
});
await new Promise((r) => {
  server.listen(0, '127.0.0.1', r);
});
const at = `http://127.0.0.1:${server.address().port}`;
const load = async (path, more = {}) => {
  hits = 0;
  let told = 0;
  let lost = 0;
  const get = sturdy(fetch, {
    quiet: 250,
    pause: () => 5,
    tell: (n) => {
      told += n;
    },
    lost: () => {
      lost++;
    },
    ...more,
  });
  try {
    const r = await get(at + path);
    return {
      status: r.status,
      type: r.headers.get('content-type'),
      bytes: new Uint8Array(await r.arrayBuffer()),
      told,
      lost,
      hits,
    };
  } catch (e) {
    return { error: e.message, told, lost, hits };
  }
};

let x = await load('/good/0');
check(
  'a good line: one download, the whole file',
  same(x.bytes) && x.hits === 1 && x.told === file.length && x.type === 'application/wasm',
);
x = await load('/break/3');
check(
  'breaks off three times: the reader gets the file without a gap',
  same(x.bytes || []) && x.hits === 4 && x.told === file.length,
  `${x.hits} downloads`,
);
x = await load('/quiet/2');
check('goes quiet twice: it is asked for again', same(x.bytes || []) && x.hits === 3, `${x.hits} downloads`);
x = await load('/fault/2');
check('the server is busy twice', same(x.bytes || []) && x.hits === 3);
x = await load('/none/0');
check('a file that does not exist is not asked for again', x.status === 404 && x.hits === 1);
x = await load('/break/99', { tries: 3 });
check(
  'a line that always breaks: an error that says what to do',
  x.error === LOST && x.lost === 1 && x.hits === 3,
  x.error,
);
server.close();
server.closeAllConnections?.();
x = await load('/good/0', { tries: 3 });
check('no line at all', x.error === LOST && x.lost === 1);
const at2 = (f) => new URL(`../site/vendor/pyodide/${f}`, import.meta.url);
const size = ['pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide.asm.mjs'].reduce(
  (n, f) => n + statSync(at2(f)).size,
  0,
);
check(
  'the percentage counts the real size of Python',
  readFileSync(new URL('../site/js/py/worker.js', import.meta.url), 'utf8').includes(`SIZE = ${size};`),
  `${size} bytes`,
);
console.log(bad ? `\n${bad} checks failed` : '\nall fine');
process.exit(bad ? 1 : 0);
