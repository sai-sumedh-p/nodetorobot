// Builds the C++ library of the lab (cpp/) and packs it for the browser.
//   npm install --prefix DIR @yowasp/clang@22.0.0-git20695-13
//   node tools/build-cpp.mjs DIR
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { gzipSync } from 'node:zlib';
import { join, relative, sep } from 'node:path';
import { FLAGS as LAB } from '../site/js/cpp/toolchain.js';

const USER = [...LAB, '-std=c++20', '-O1'];

const root = fileURLToPath(new URL('..', import.meta.url));
const [dir] = process.argv.slice(2);
export const FLAGS = [
  '--target=wasm32-wasip1',
  '-std=c++20',
  '-O1',
  '-fwasm-exceptions',
  '-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST',
  '-Wall',
  '-Wextra',
  '-Wno-unused-parameter',
];

if (!isMainThread) {
  const { commands } = await import(
    pathToFileURL(join(workerData.dir, 'node_modules/@yowasp/clang/gen/bundle.js')).href
  );
  parentPort.on('message', async ({ id, cmd, args, files }) => {
    let err = '';
    const o = (b) => {
      if (b) err += new TextDecoder().decode(b);
    };
    const t = performance.now();
    try {
      const out = await commands[cmd](args, files, { stderr: o, stdout: o, fetchProgress: () => {} });
      parentPort.postMessage({ id, out, err, ms: performance.now() - t });
    } catch (e) {
      parentPort.postMessage({ id, fail: true, err: err || String(e.stack || e), ms: performance.now() - t });
    }
  });
  parentPort.postMessage('ready');
} else {
  const files = {};
  const read = async (d, base = d, pre = '') => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await read(p, base, pre);
      else files[pre + relative(base, p).split(sep).join('/')] = await readFile(p, 'utf8');
    }
  };
  await read(join(root, 'cpp/include'), undefined, 'include/');
  await read(join(root, 'cpp/src'), undefined, 'src/');
  const { Types } = await import('../site/js/engine/types.js');
  const { headersFor } = await import('../site/js/cpp/headers.js');
  for (const [k, v] of Object.entries(headersFor(new Types(), Object.values(files))))
    files[`include/${k}`] = v;
  const own = Object.fromEntries(Object.entries(files).filter(([k]) => k.startsWith('include/')));
  await read(join(root, 'cpp/eh'), undefined, 'eh/');
  // Folders as nested objects, the way the compiler wants them.
  const tree = (flat) => {
    const t = {};
    for (const [p, v] of Object.entries(flat)) {
      const seg = p.split('/');
      let d = t;
      for (const s of seg.slice(0, -1)) d = d[s] ??= {};
      d[seg.at(-1)] = v;
    }
    return t;
  };
  const jobs = [
    { f: 'include/rclcpp/rclcpp.hpp', pch: true },
    { f: 'include/rclcpp/rclcpp.hpp', own: true },
    ...Object.keys(files)
      .filter((f) => /^src\/.*\.cpp$/.test(f))
      .map((f) => ({ f, src: true, args: [...FLAGS, '-Iinclude', '-c', f, '-o', 'out.o'] })),
  ];
  for (const f of Object.keys(files).filter((x) => /^eh\/[^/]+\.(cpp|c|S)$/.test(x)))
    jobs.push({
      f,
      eh: true,
      args: [
        '--target=wasm32-wasip1',
        '-O2',
        '-fwasm-exceptions',
        '-D__WASM_EXCEPTIONS__',
        '-D_LIBCXXABI_BUILDING_LIBRARY',
        '-D_LIBUNWIND_IS_NATIVE_ONLY',
        '-D_LIBUNWIND_DISABLE_VISIBILITY_ANNOTATIONS',
        '-D_LIBCPP_BUILDING_LIBRARY',
        '-Ieh',
        '-w',
        ...(f.endsWith('.S') ? ['-mexception-handling'] : f.endsWith('.c') ? ['-std=c11'] : ['-std=c++23']),
        '-c',
        f,
        '-o',
        'out.o',
      ],
    });
  const n = Math.min(4, jobs.length);
  let next = 0;
  const objs = {};
  let failed = 0;
  let pch;
  let ownPch;
  let ready;
  const haveOwn = new Promise((r) => {
    ready = r;
  });
  const all = tree(files);
  // Files that have not changed since the last build are not compiled again.
  const store = join(tmpdir(), 'n2r-cpp-cache');
  await mkdir(store, { recursive: true });
  const heads = createHash('sha1')
    .update(JSON.stringify([own, USER, files['src/node_impl.hpp']]))
    .digest('hex');
  for (const j of jobs)
    j.key = join(
      store,
      createHash('sha1')
        .update(
          JSON.stringify([
            j.args,
            j.pch,
            j.own,
            j.eh ? Object.entries(files).filter(([k]) => k.startsWith('eh/')) : [heads, files[j.f]],
          ]),
        )
        .digest('hex'),
    );
  const keep = (j, b) => {
    if (j.pch) pch = b;
    else if (j.own) ownPch = b;
    else objs[`${j.f.replace(/\W/g, '_')}.o`] = b;
  };
  for (const j of [...jobs]) {
    const b = await readFile(j.key).catch(() => null);
    if (b) {
      keep(j, b);
      jobs.splice(jobs.indexOf(j), 1);
      if (j.own) ready();
    }
  }
  // The two precompiled headers and the small files first; the library waits for its header.
  jobs.sort((a, b) => (a.src ? 1 : 0) - (b.src ? 1 : 0));
  await Promise.all(
    Array.from(
      { length: Math.min(n, jobs.length) },
      () =>
        new Promise((done) => {
          const w = new Worker(fileURLToPath(import.meta.url), { workerData: { dir } });
          const go = async () => {
            const j = jobs[next++];
            if (!j) {
              w.terminate();
              done();
              return;
            }
            w.job = j;
            if (j.own) {
              w.postMessage({
                id: 1,
                cmd: 'clang++',
                args: [
                  ...FLAGS,
                  '-Iinclude',
                  '-x',
                  'c++-header',
                  'include/rclcpp/rclcpp.hpp',
                  '-Xclang',
                  '-fno-pch-timestamp',
                  '-o',
                  'out.pch',
                ],
                files: all,
              });
              return;
            }
            if (j.src) {
              await haveOwn;
              w.postMessage({
                id: 1,
                cmd: 'clang++',
                args: ['-include-pch', 'own.pch', ...j.args],
                files: { ...all, 'own.pch': ownPch },
              });
              return;
            }
            if (j.pch) {
              w.postMessage({
                id: 1,
                cmd: 'clang++',
                args: [
                  ...USER,
                  '-I/n2r/include',
                  '-x',
                  'c++-header',
                  '/n2r/include/rclcpp/rclcpp.hpp',
                  '-Xclang',
                  '-fno-pch-timestamp',
                  '-o',
                  'out.pch',
                ],
                files: { n2r: { include: tree(own).include } },
              });
              return;
            }
            w.postMessage({
              id: 1,
              cmd: j.f.endsWith('.cpp') ? 'clang++' : 'clang',
              args: j.args,
              files: all,
            });
          };
          w.on('message', (m) => {
            if (m === 'ready') {
              go();
              return;
            }
            const { f } = w.job;
            console.log(
              `${m.fail ? 'FAILED ' : ''}${f}  ${Math.round(m.ms)} ms${m.err ? `\n${m.err.slice(0, 6000)}` : ''}`,
            );
            if (m.fail) failed++;
            else {
              const b = m.out[w.job.pch || w.job.own ? 'out.pch' : 'out.o'];
              keep(w.job, b);
              if (w.job.own) ready();
              writeFile(w.job.key, b).then(go);
              return;
            }
            go();
          });
        }),
    ),
  );
  if (failed) {
    console.log(`${failed} files do not compile`);
    process.exit(1);
  }
  const tm = objs['src_gtest_main_cpp.o'];
  delete objs['src_gtest_main_cpp.o'];
  const { commands } = await import(
    pathToFileURL(join(dir, 'node_modules/@yowasp/clang/gen/bundle.js')).href
  );
  const ar = await commands.ar(['rcs', 'libn2r.a', ...Object.keys(objs)], objs, { fetchProgress: () => {} });
  const lib = ar['libn2r.a'];
  const pack = {
    headers: own,
    lib: Buffer.from(lib).toString('base64'),
    gtest: Buffer.from(tm).toString('base64'),
  };
  await mkdir(join(root, 'site/vendor/clang'), { recursive: true });
  const z = gzipSync(JSON.stringify(pack), { level: 9 });
  await writeFile(join(root, 'site/vendor/clang/rclcpp.json.gz'), z);
  const zp = gzipSync(pch, { level: 9 });
  await writeFile(join(root, 'site/vendor/clang/rclcpp.pch.gz'), zp);
  console.log(`precompiled header ${pch.length} bytes, packed ${zp.length}`);
  console.log(`library ${lib.length} bytes, ${Object.keys(own).length} headers, packed ${z.length} bytes`);
  process.exit(0);
}
