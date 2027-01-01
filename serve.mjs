// A small web server for this site. It needs nothing but Node.
//
//   node serve.mjs                  only this computer can open the site
//   node serve.mjs 8080             the same on another port
//   node serve.mjs --network        everybody in the same network can open it,
//                                   for a classroom or a workshop
//   node serve.mjs --dist           the finished site that npm run build has made
//
// It sends the same headers as Cloudflare does, from site/_headers.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import { nameAt } from './site/js/core/routes.js';
import { CONFIG } from './site/config.js';
import { runtimePolicy } from './tools/site/runtime-policy.mjs';

const args = process.argv.slice(2);
const finished = args.includes('--dist');
const root = join(fileURLToPath(new URL('.', import.meta.url)), finished ? 'dist' : 'site');
const network = args.includes('--network');
const port = Number(args.find((a) => /^\d+$/.test(a)) || process.env.PORT || 4310);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.pdf': 'application/pdf',
  '.py': 'text/x-python; charset=utf-8',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
};

// The rules of site/_headers: a pattern, and the headers indented below it.
async function rules() {
  const list = [];
  const text = await readFile(join(root, '_headers'), 'utf8').catch(() => '');
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line))
      list.push({
        re: new RegExp(
          `^${line
            .trim()
            .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
            .replace(/\*/g, '.*')}$`,
        ),
        set: [],
      });
    else if (!line.trim().startsWith('!')) {
      const i = line.indexOf(':');
      list.at(-1).set.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  }
  return list;
}

// Text and .wasm files get smaller by more than half. Each is packed once.
const packed = new Map();
async function small(file, time) {
  const old = packed.get(file);
  if (old?.time === time) return old.data;
  const data = gzipSync(await readFile(file), { level: 6 });
  packed.set(file, { time, data });
  return data;
}

async function send(req, res, code, path, file) {
  const type = types[extname(file)] || 'application/octet-stream';
  const time = Math.floor((await stat(file)).mtimeMs / 1000);
  const head = {
    'content-type': type,
    'last-modified': new Date(time * 1000).toUTCString(),
    vary: 'accept-encoding',
  };
  for (const r of await rules()) if (r.re.test(path)) for (const [k, v] of r.set) head[k.toLowerCase()] = v;
  if (!finished && CONFIG.runtimeBase) {
    if (head['content-security-policy'])
      head['content-security-policy'] = runtimePolicy(head['content-security-policy']);
    if (path === '/index.html') {
      head['cache-control'] = 'no-store';
      res.writeHead(code, head);
      res.end(req.method === 'HEAD' ? undefined : runtimePolicy(await readFile(file, 'utf8')));
      return;
    }
  }
  // On your own computer, changes should show at once.
  if (!network || !head['cache-control']) head['cache-control'] = 'no-cache';
  if (code === 200 && Date.parse(req.headers['if-modified-since'] || '') >= time * 1000) {
    res.writeHead(304, head);
    res.end();
    return;
  }
  const pack = /^text|json|xml|wasm/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const data = pack ? await small(file, time) : await readFile(file);
  if (pack) head['content-encoding'] = 'gzip';
  res.writeHead(code, { ...head, 'content-length': data.length });
  res.end(req.method === 'HEAD' ? undefined : data);
}

const server = createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.endsWith('/')) path += 'index.html';
    // Like Cloudflare: /learn/qos is the file /learn/qos.html
    if (!extname(path) && (await stat(join(root, `${path}.html`)).catch(() => null))) path += '.html';
    // Pages of the app have no file here. The finished site (npm run build) has one for each.
    if (!finished && !extname(path) && nameAt(path)) path = '/index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root + sep) || path === '/_headers') throw new Error('not here');
    if (!(await stat(file)).isFile()) throw new Error('not a file');
    await send(req, res, 200, path, file);
  } catch {
    if (res.headersSent) {
      res.end();
      return;
    }
    await send(req, res, 404, '/404.html', join(root, '404.html')).catch(() => res.end());
  }
});
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? `Port ${port} is taken by another program. Try another one: node serve.mjs ${port + 1}`
      : e.message,
  );
  process.exit(1);
});
server.listen(port, network ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`NodeToRobot is running at http://localhost:${port}`);
  if (!network) return;
  const list = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a.address}:${port}`);
  console.log(
    list.length
      ? `Others in your network open one of these:\n${list.map((a) => `  ${a}`).join('\n')}`
      : 'This computer is not in a network.',
  );
});
