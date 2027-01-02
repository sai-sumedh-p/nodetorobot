// Unpack the actual distribution. Python is used by the test runner to check ZIP CRCs.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { ALL_IDS } from '../site/js/content/tracks.js';
import { pathOf } from '../site/js/core/routes.js';
import { pages } from '../site/js/content/command-pages.js';

export const url = 'http://127.0.0.1:4318';
const win = process.platform === 'win32';
const python = win ? 'python' : 'python3';
export async function extract() {
  const cwd = await mkdtemp(resolve('out/Lab copy '));
  execFileSync(
    python,
    [
      '-I',
      '-c',
      `import sys,zipfile
with zipfile.ZipFile("out/NodeToRobot.zip") as z:
    for n in ["start.sh","Start on Mac.command"]:
        assert (z.getinfo(n).external_attr >> 16) & 0o111
    assert len(set(z.namelist())) == len(z.namelist())
    assert all(not n.startswith("/") and ".." not in n.split("/") for n in z.namelist())
    z.extractall(sys.argv[1])
    print("ZIP: verified CRCs and shell modes,",len(z.infolist()),"files,",sum(i.file_size for i in z.infolist()),"bytes unpacked")`,
      cwd,
    ],
    { stdio: 'inherit', windowsHide: true },
  );
  return cwd;
}

export async function withServer(cwd, kind, fn) {
  const windows = kind === 'windows';
  const args = windows
    ? [process.env.ComSpec, '/d', '/s', '/c', '""Start on Windows.cmd" --no-browser"']
    : kind === 'shell'
      ? ['sh', 'start.sh', '--no-browser']
      : [python, '-I', 'server.py', '--no-browser'];
  const start = performance.now();
  const child = spawn(args[0], args.slice(1), {
    cwd,
    windowsHide: true,
    windowsVerbatimArguments: windows,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  let output = '',
    ps;
  child.stdout.on('data', (b) => {
    output += b;
    ps = Number(/Test process (\d+)/.exec(output)?.[1]);
  });
  const exit = once(child, 'exit');
  try {
    for (let n = 0; n < 500; ++n) {
      if (child.exitCode !== null || (output.includes('Open ' + url) && (!windows || ps))) break;
      await sleep(20);
    }
    assert(output.includes('Open ' + url) && (!windows || ps), 'Server failed: ' + output);
    console.log(kind, 'listener ready', Math.round(performance.now() - start), 'ms');
    await fn(start);
  } finally {
    // Only the process just started by this test prints a PID to its private pipe.
    if (child.exitCode === null) {
      if (windows && ps) process.kill(ps);
      else child.kill();
    }
    await exit;
  }
}
async function checks(cwd) {
  for (const [id, page] of pages) {
    const res = await fetch(url + '/commands/' + id);
    assert.equal(res.status, 200, id);
    assert.ok((await res.text()).includes('<h1>' + page.name + '</h1>'), id);
  }
  for (const id of ['navigation', 'control', 'perception']) {
    const path = '/js/content/workflows/' + id + '.md';
    const res = await fetch(url + path);
    assert.equal(res.status, 200, path);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), await readFile('site' + path));
  }
  console.log('PASS', pages.size, 'command guides and current navigation, control and perception files');
  for (const [path, status, type] of [
    ['/', 200, 'text/html'],
    ['/simulator', 200, 'text/html'],
    ['/offline', 200, 'text/html'],
    ['/vendor/mujoco/mujoco.wasm', 200, 'application/wasm'],
    ['/vendor/pyodide/pyodide.asm.mjs', 200, 'text/javascript'],
    ['/routes.txt', 404],
    ['/server.py', 404],
    ['/%2e%2e%2fpackage.json', 404],
  ]) {
    const res = await fetch(url + path, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
    assert.equal(res.status, status, path);
    if (type) assert(res.headers.get('content-type').startsWith(type), path);
  }
  for (const path of ['/js/py/worker.js', '/js/cpp/build-worker.js', '/js/cpp/run-worker.js']) {
    const head = await fetch(url + path, { method: 'HEAD' });
    assert.equal(head.status, 200, path);
    assert.equal(head.headers.get('content-security-policy'), "connect-src 'self'");
  }
  const res = await fetch(url + '/vendor/mujoco/mujoco.wasm');
  assert.deepEqual(
    Buffer.from(await res.arrayBuffer()),
    await readFile(cwd + '/site/vendor/mujoco/mujoco.wasm'),
  );
  for (const id of ALL_IDS) {
    const res = await fetch(url + pathOf(id), { method: 'HEAD' });
    assert.equal(res.status, 200, id);
  }
  console.log(
    'PASS routes, all',
    ALL_IDS.length,
    'level pages, MIME types, binary transfer and path restrictions',
  );
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cwd = await extract();
  for (const kind of win ? ['windows', 'python'] : ['shell']) await withServer(cwd, kind, () => checks(cwd));
}
