// node tools/pack-robot.mjs FOLDER [name...]
//
// Writes site/vendor/robots/*.bin.gz: one small file for each robot in the menus
// of the tools. Without them, everybody would load 5 to 34 MB from GitHub, one
// file after the other. FOLDER contains the projects of the makers, as cloned
// from GitHub: FOLDER/turtlebot3, FOLDER/mujoco_menagerie and so on.
//
// Triangles (.stl) are stored with 16 bits for each direction, text shapes
// (.dae, .obj) with five digits for each number. Both are far below what a
// robot can be built to. Everything else stays as it is.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join, resolve } from 'node:path';

import { FILES } from '../site/js/content/robotfiles.js';
import { readStl } from '../site/js/data/meshes.js';
import { openPack, packShapes } from '../site/js/data/pack.js';

const [folder, ...wanted] = process.argv.slice(2);
if (!folder) {
  console.log('Which folder? See the first lines of this file.');
  process.exit(1);
}
const root = resolve(folder);
/** The shapes of the UR5e may not be passed on, so it stays on GitHub. The SO-101 has a pack for both tools. */
const SKIP = new Set(['model-ur5e', 'model-so101', 'physics-so101']);

const short = (text) =>
  text.replace(/-?\d+\.\d{4,}(?:e[+-]?\d+)?/gi, (x) => String(Number(Number(x).toPrecision(5))));

/** How large a shape is in one direction. */
function extent(a, k) {
  let [lo, hi] = [Infinity, -Infinity];
  for (let i = k; i < a.length; i += 3) {
    lo = Math.min(lo, a[i]);
    hi = Math.max(hi, a[i]);
  }
  return hi - lo;
}

/** Writes one pack. paths: the files, as "project/folder/file". */
async function pack(name, paths) {
  const meshes = new Map();
  const raw = new Map();
  let before = 0;
  for (const p of paths) {
    const bytes = await readFile(join(root, p));
    before += bytes.length;
    if (/\.stl$/i.test(p)) {
      const triangles = readStl(new Uint8Array(bytes));
      if (triangles) {
        meshes.set(p, triangles);
        continue;
      }
    }
    raw.set(
      p,
      /\.(dae|obj)$/i.test(p)
        ? new TextEncoder().encode(short(bytes.toString('utf8')))
        : new Uint8Array(bytes),
    );
  }
  const data = packShapes(meshes, {}, raw);
  const back = openPack(data);
  for (const [p, a] of meshes) {
    const b = readStl(back.get(p)());
    if (a.length !== b.length) throw new Error(`${p} has lost triangles`);
    const size = Math.max(...[0, 1, 2].map((k) => extent(a, k)));
    for (let i = 0; i < a.length; i++)
      if (Math.abs(a[i] - b[i]) > size * 2e-5) throw new Error(`${p} is not exact enough`);
  }
  for (const [p, a] of raw)
    if (Buffer.compare(Buffer.from(a), Buffer.from(back.get(p)()))) throw new Error(`${p} has changed`);
  const out = gzipSync(data, { level: 9 });
  await mkdir(new URL('../site/vendor/robots/', import.meta.url), { recursive: true });
  await writeFile(new URL(`../site/vendor/robots/${name}.bin.gz`, import.meta.url), out);
  const size = (n) => `${(n / 1e6).toFixed(1)} MB`;
  console.log(
    `${name.padEnd(20)} ${String(paths.length).padStart(3)} files, ${size(before).padStart(8)} -> ${size(out.length).padStart(7)}${meshes.size ? `, no triangle lost` : ''}`,
  );
}

const jobs = Object.entries(FILES)
  .flatMap(([tool, robots]) => Object.entries(robots).map(([id, lists]) => [`${tool}-${id}`, lists.flat()]))
  .filter(([name]) => !SKIP.has(name) && (!wanted.length || wanted.includes(name)));
for (const [name, lists] of jobs) {
  const paths = lists.flatMap((line) => {
    const [dir, ...files] = line.split('|');
    return files.map((f) => dir + f);
  });
  await pack(name, paths);
}
