// node tools/rosdep-list.mjs [FOLDER]   Makes site/js/engine/rosdepdb.js: the names that rosdep knows, and
// the packages of Ubuntu 26.04 behind them. From the official list, https://github.com/ros/rosdistro
// (BSD licence), which is downloaded, or read from FOLDER.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseYaml } from '../site/js/engine/yaml.js';

const FROM = 'https://raw.githubusercontent.com/ros/rosdistro/master/';
const [folder] = process.argv.slice(2);
const get = async (path) => {
  if (folder)
    return readFile(
      join(folder, path === 'lyrical/distribution.yaml' ? 'lyrical.yaml' : path.split('/').pop()),
      'utf8',
    );
  const r = await fetch(FROM + path);
  if (!r.ok) throw new Error(`${path}: answer ${r.status}`);
  return r.text();
};
const INSTALLERS = new Set(['apt', 'pip', 'snap', 'source', 'gem']);
/** What rosdep does with an entry on Ubuntu 26.04 (resolute): [installer, packages], or null. */
function resolve(entry) {
  let e = entry?.ubuntu;
  const plain = (x) => (Array.isArray(x) ? x : typeof x === 'string' ? x.split(/\s+/).filter(Boolean) : null);
  if (e && typeof e === 'object' && !Array.isArray(e) && !Object.keys(e).some((k) => INSTALLERS.has(k)))
    e = 'resolute' in e ? e.resolute : e['*'];
  if (e === null || e === undefined) return null;
  if (plain(e)) return ['apt', plain(e)];
  const how = Object.keys(e).find((k) => INSTALLERS.has(k));
  return how ? [how, plain(e[how]?.packages ?? e[how]) || []] : null;
}
const ros = new Set();
const { repositories } = parseYaml(await get('lyrical/distribution.yaml'));
for (const [name, r] of Object.entries(repositories)) {
  if (!r.release?.version) continue; // planned, but not there yet
  for (const p of r.release.packages || [name]) ros.add(p);
}
const same = [];
const other = {};
const pip = {};
const none = [];
for (const file of ['rosdep/base.yaml', 'rosdep/python.yaml'])
  for (const [key, entry] of Object.entries(parseYaml(await get(file)))) {
    const r = resolve(entry);
    if (!r) none.push(key);
    else if (r[0] === 'pip') pip[key] = r[1].join(' ');
    else if (r[0] !== 'apt') none.push(key);
    else if (r[1].length === 1 && r[1][0] === key) same.push(key);
    else other[key] = r[1].join(' ');
  }
const words = (l) => JSON.stringify([...l].sort().join(' '));
const pairs = (o) =>
  JSON.stringify(
    Object.entries(o)
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([k, v]) => `${k}=${v}`)
      .join(';'),
  );
await writeFile(
  new URL('../site/js/engine/rosdepdb.js', import.meta.url),
  `// Made by tools/rosdep-list.mjs from https://github.com/ros/rosdistro (BSD 3-Clause licence, copyright Open
// Source Robotics Foundation). Do not edit by hand. The names that rosdep knows for Ubuntu 26.04.
// ROS: packages of ROS 2 Lyrical. SAME: names that are also the name for apt. OTHER: name=names for apt.
// PIP: only with pip. NONE: there is no rule for this version of Ubuntu.
export const ROS =
  ${words(ros)};
export const SAME =
  ${words(same)};
export const OTHER =
  ${pairs(other)};
export const PIP =
  ${pairs(pip)};
export const NONE =
  ${words(none)};
`,
);
console.log(
  `${ros.size} packages of ROS, ${same.length} names that stay, ${Object.keys(other).length} that change, ${Object.keys(pip).length} with pip, ${none.length} without a rule`,
);
