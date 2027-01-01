// Only build output and the explicit classroom files enter the archive.
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { extname } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { zip } from '../../site/js/data/zip.js';

const root = 'out/offline-site/';
const files = [];
const routes = [];
const mime = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  wasm: 'application/wasm',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  mp4: 'video/mp4',
  zip: 'application/zip',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  py: 'text/plain',
  xml: 'application/xml',
};
async function walk(prefix = '') {
  for (const entry of await readdir(root + prefix, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (entry.isDirectory()) await walk(name + '/');
    else if (entry.isFile() && !['_headers', '.nojekyll'].includes(name)) {
      if (!/^[\w./+-]+$/.test(name)) throw Error('Unexpected site path ' + name);
      const data = await readFile(root + name);
      const ext = extname(name).slice(1);
      if (ext === 'html' && !data.includes("connect-src 'self';")) throw Error('Online page ' + name);
      if (ext === 'js' && data.includes('sb_publishable_')) throw Error('Account configuration in ' + name);
      const add = (path) =>
        routes.push([path, 'site/' + name, mime[ext] || 'application/octet-stream'].join('|'));
      add('/' + name);
      if (ext === 'html') add(('/' + name).replace(/\/index\.html$/, '/').replace(/\.html$/, ''));
      files.push({ name: 'site/' + name, data });
    }
  }
}
await walk();
for (const name of [
  'index.html',
  'simulator.html',
  'offline.html',
  'vendor/LICENSES.txt',
  'vendor/clang/llvm.core.wasm.gz',
  'vendor/pyodide/pyodide.asm.wasm',
  'vendor/mujoco/mujoco.wasm',
]) {
  if (!files.some((f) => f.name === 'site/' + name)) throw Error('Missing ' + name);
}
files.push(
  { name: 'routes.txt', data: routes.join('\n') + '\n' },
  { name: 'LICENSE.txt', data: await readFile('LICENSE') },
);
for (const name of ['Start on Windows.cmd', 'start.sh', 'Start on Mac.command', 'server.py', 'README.html']) {
  const text = (await readFile(new URL(name, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  files.push({
    name,
    data: name.endsWith('.cmd') ? text.replaceAll('\n', '\r\n') : text,
    exec: /\.(sh|command)$/.test(name),
  });
}
const archive = zip(files, new Date(), (data, name) =>
  /\.(gz|whl|woff2|zip|webp|mp4|jpg|png)$/.test(name) ? null : deflateRawSync(data),
);
const dest = 'out/NodeToRobot.zip';
await writeFile(dest + '.tmp', archive);
await rename(dest + '.tmp', dest);
console.log(
  dest,
  archive.length,
  'bytes,',
  files.length,
  'files. Extract the whole ZIP and open README.html.',
);
