// Puts the compiler into site/vendor/clang, small enough for a static host.
//   npm install --prefix DIR @yowasp/clang@22.0.0-git20695-13 esbuild
//   node tools/vendor-clang.mjs DIR
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const [dir] = process.argv.slice(2);
const from = join(dir, 'node_modules/@yowasp/clang/gen');
const to = fileURLToPath(new URL('../site/vendor/clang', import.meta.url));
await mkdir(to, { recursive: true });
const pack = (b) => promisify(gzip)(b, { level: 9 });

// Keep what C++ programs for wasm32-wasip1 can use, and nothing else.
const CLANG =
  /^(__std\w*|stddef|stdarg|stdint|stdbool|stdalign|stdatomic|stdnoreturn|limits|float|__float\w*|inttypes|iso646|tgmath|varargs|unwind|builtins|stdckdint|wasm_simd128)\.h$/;
const keep = (n) => {
  const p = n.replace(/^\.?\//, '');
  if (p.startsWith('include/c++/v1/'))
    return !/\/(__cxx03|experimental|__pstl)\//.test(p) && !/modulemap$/.test(p);
  if (p.startsWith('include/wasm32-wasip1/')) return true;
  if (/^include\/[^/]+$/.test(p)) return CLANG.test(p.slice(8));
  return /^lib\/wasm32-(unknown-)?wasip1\/(crt1[\w-]*\.o|libc\.a|libc\+\+(abi)?\.a|libm\.a|libpthread\.a|librt\.a|libdl\.a|libclang_rt\.builtins\.a)$/.test(
    p,
  );
};
const tar = await readFile(join(from, 'llvm-resources.tar'));
const out = [];
let count = 0;
for (let at = 0; at + 512 <= tar.length;) {
  const h = tar.subarray(at, at + 512);
  if (!h[0]) break;
  const s = (a, n) => {
    const e = h.indexOf(0, a);
    return h.toString('utf8', a, e < 0 || e > a + n ? a + n : e);
  };
  const name =
    (h.toString('latin1', 257, 262) === 'ustar' && s(345, 155) ? `${s(345, 155)}/` : '') + s(0, 100);
  const size = parseInt(s(124, 12).trim() || '0', 8);
  const full = 512 + Math.ceil(size / 512) * 512;
  const type = String.fromCharCode(h[156] || 48);
  if (
    type === '5'
      ? /^(include|lib)/.test(name) && !/\/(__cxx03|experimental|__pstl)(\/|$)/.test(name)
      : keep(name)
  ) {
    out.push(tar.subarray(at, at + full));
    count++;
  }
  at += full;
}
out.push(Buffer.alloc(1024));
const small = Buffer.concat(out);

let js = await readFile(join(from, 'bundle.js'), 'utf8');
const a = 'var fetch_default = fetch2;';
if (js.split(a).length !== 2) throw new Error('the loader of the compiler has changed');
js = js.replace(
  a,
  `// Changed for the lab: the large files are stored compressed.
export const progress = { total: 0, done: 0, tell: null };
var fetch_default = async (url, options) => { const u = String(url); if (!/llvm\\.core\\.wasm$|resources\\.tar$/.test(u)) return fetch2(url, options); const r = await fetch2(new URL(u + '.gz'), options); if (!r.ok) throw new Error('the compiler could not be loaded: ' + r.status); progress.total += Number(r.headers.get('content-length')) || 0; const count = new TransformStream({ transform(c, t) { progress.done += c.length; progress.tell?.(progress); t.enqueue(c); } }); return new Response(r.body.pipeThrough(count).pipeThrough(new DecompressionStream('gzip')), { headers: { 'content-type': u.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream' } }); };`,
);
js = js.replace(/console\.log\(`\$\{source\.argv0\}: fetched[^`]*`\)/, 'void 0'); // no lines about loading in the console
// The original copies the whole file for every few bytes written, which makes
// large programs slow. This one lets the space grow in steps.
const slow =
  /const newData = new Uint8Array\(Math\.max\(this\.file\.data\.length, offset \+ contents\.length\)\);\s*newData\.set\(this\.file\.data\);\s*newData\.subarray\(offset\)\.set\(contents\);\s*this\.file\.data = newData;/;
if (!slow.test(js)) throw new Error('the file system of the compiler has changed');
js = js.replace(
  slow,
  `const old = this.file.data; const need = Math.max(old.length, offset + contents.length); let room = this.file.room; if (!room || room.buffer !== old.buffer || room.length < need) { room = new Uint8Array(Math.max(65536, need * 2)); room.set(old); this.file.room = room; } room.set(contents, offset); this.file.data = room.subarray(0, need);`,
);
const esbuild = createRequire(join(dir, 'node_modules/x.js'))('esbuild');
const min = (await esbuild.transform(js, { minify: true, format: 'esm', target: 'es2022' })).code;
const [w, t] = await Promise.all([readFile(join(from, 'llvm.core.wasm')).then(pack), pack(small)]);
await Promise.all([
  writeFile(join(to, 'llvm.core.wasm.gz'), w),
  writeFile(join(to, 'llvm-resources.tar.gz'), t),
  writeFile(join(to, 'bundle.js'), min),
  ...['llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm'].map(async (f) =>
    writeFile(join(to, f), await readFile(join(from, f))),
  ),
]);
console.log(
  `compiler ${w.length}, headers and libraries ${t.length} (${count} files), loader ${min.length} bytes`,
);
