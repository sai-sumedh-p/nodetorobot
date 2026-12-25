// node tools/robot-files.mjs [folder with saved answers]   Writes
// site/js/content/robotfiles.js: which files each robot in the menus of the
// tools needs. GitHub answers only 60 questions per hour for one internet
// connection, and a classroom shares them. With this list, the browser asks
// for the files directly, which is not counted. Run it again when a robot in
// site/js/content/robots.js changes.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fromHub } from '../site/js/data/gather.js';
import { gatherPhysics, openText, shapesOf } from '../site/js/sim/openmodel.js';
import { parseUrdf } from '../site/js/sim/urdf.js';
import { PHYSICAL, ROBOTS } from '../site/js/content/robots.js';

const saved = process.argv[2];
const get = async (u, o) => {
  const f = saved && `${saved}/${createHash('sha1').update(u).digest('hex')}`;
  return f && existsSync(f) ? new Response(readFileSync(f)) : fetch(u, o);
};
const args = (a = '') =>
  Object.fromEntries(
    a
      .split(/\s+/)
      .filter((x) => x.includes(':='))
      .map((x) => [
        x.slice(0, x.indexOf(':=')),
        x.slice(x.indexOf(':=') + 2).replace(/^(["'])(.*)\1$/, '$2'),
      ]),
  );
const out = { model: {}, physics: {} };
// Notes every file that is really read. Shapes are only counted, not loaded.
const watch = (s) => {
  const used = new Set();
  const real = s.bytes.bind(s);
  s.bytes = (p) => {
    used.add(p);
    return /\.(stl|dae|obj|glb|png|msh|hdr)$/i.test(p) && !s.deep
      ? Promise.resolve(new Uint8Array())
      : real(p);
  };
  return used;
};
const sort = (used, srcs) => srcs.map((s) => [...used].filter((p) => s.has(p)).sort());
for (const r of ROBOTS) {
  const links = [r.link, ...(r.more || [])];
  const srcs = [];
  for (const l of links) srcs.push(await fromHub(l, { get }));
  const s = await fromHub(r.link, { get });
  for (const x of srcs.slice(1)) s.add(x);
  s.pack = null;
  const used = watch(s);
  const packs = await s.packages();
  const all = new Set(used);
  used.clear();
  const keep = new Map();
  const { text } = await openText(s, s.path, { args: args(r.args), keep });
  for (const p of keep.keys()) used.add(p);
  for (const x of shapesOf(parseUrdf(text), s, s.path))
    if (x.path) used.add(x.path);
    else throw new Error(`${r.id}: ${x.file} is missing`);
  const said = [...keep.values()].join('\n');
  const names = new Map([...packs].map(([k, d]) => [`${d}/package.xml`, k]));
  for (const p of all)
    if (
      [...used].some((u) => u.startsWith(p.slice(0, -'package.xml'.length))) ||
      said.includes(`find ${names.get(p)})`)
    )
      used.add(p);
  out.model[r.id] = sort(used, srcs);
  console.log('model', r.id, out.model[r.id].map((l) => l.length).join(' + '), 'files');
}
for (const r of PHYSICAL) {
  const s = await fromHub(r.link, { get });
  const used = watch(s);
  s.deep = false;
  const g = await gatherPhysics(s, s.path);
  if (g.missing.length) throw new Error(`${r.id}: ${g.missing}`);
  out.physics[r.id] = [[...used].sort()];
  console.log('physics', r.id, used.size, 'files');
}
// Paths share long beginnings, so each list is written as folder and names.
const pack = (l) => {
  const by = new Map();
  for (const p of l) {
    const i = p.lastIndexOf('/') + 1;
    const d = p.slice(0, i);
    by.set(d, [...(by.get(d) || []), p.slice(i)]);
  }
  return [...by].map(([d, n]) => `${d}|${n.join('|')}`);
};
const text = Object.fromEntries(
  Object.entries(out).map(([k, v]) => [
    k,
    Object.fromEntries(Object.entries(v).map(([id, l]) => [id, l.map(pack)])),
  ]),
);
await writeFile(
  new URL('../site/js/content/robotfiles.js', import.meta.url),
  `// Made by tools/robot-files.mjs. The files that each robot in the menus of the\n// tools needs: for every project one list of "folder|file|file".\nexport const FILES = ${JSON.stringify(text, null, 1)};\nexport const listOf = (tool, id) => FILES[tool][id]?.map((l) => l.flatMap((x) => { const [d, ...n] = x.split('|'); return n.map((f) => d + f); }));\n`,
);
console.log('written');
