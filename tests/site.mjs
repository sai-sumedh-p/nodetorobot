// node tests/site.mjs   The site as a whole: numbers and links on the front
// page, files that are missing or too large for the host, header rules,
// licences, and every script can at least be read by the browser.
import { spawnSync } from 'node:child_process';
import { readFile, readdir, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { PART_COUNT, TRACKS } from '../site/js/content/tracks.js';
import { CONCEPTS } from '../site/js/content/concepts.js';
import { CHALLENGE_IDS } from '../site/js/content/challenges.js';
import { KIND_IDS } from '../site/js/content/drills.js';
import { nameAt } from '../site/js/core/routes.js';

// Static generation uses a DOM without a GPU. It must never try to allocate a renderer.
{
  const { studio } = await import('../site/js/kit/studio.js');
  let attempted = false;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      get() {
        attempted = true;
      },
    });
    if (studio() !== null || attempted) throw new Error('Static build attempted WebGL');
  } finally {
    if (before) Object.defineProperty(globalThis, 'document', before);
    else delete globalThis.document;
  }
}
let bad = 0;
const fail = (t) => {
  bad++;
  console.log(`FAIL ${t}`);
};
const root = fileURLToPath(new URL('../site/', import.meta.url));
const read = (f) => readFile(new URL(`../${f}`, import.meta.url), 'utf8');
const files = [];
const walk = async (d) => {
  for (const e of await readdir(root + d, { withFileTypes: true }))
    if (e.isDirectory()) await walk(`${d}${e.name}/`);
    else files.push([`${d}${e.name}`, (await stat(root + d + e.name)).size]);
};
await walk('');

// Numbers that are written into texts by hand.
const index = await read('site/index.html');
const about = await read('site/js/ui/about.js');
const readme = await read('README.md');
const WORDS = { Twelve: 12, twelve: 12 };
const count = {
  levels: PART_COUNT,
  explanations: CONCEPTS.size,
  challenges: CHALLENGE_IDS.length,
  tracks: TRACKS.length,
};
for (const [name, text] of [
  ['site/index.html', index],
  ['README.md', readme],
  ['site/js/ui/about.js', about],
])
  for (const m of text.matchAll(
    /\b(\d+|[Tt]welve) (levels|explanations|challenges|tracks)\b(?! are bosses)/g,
  )) {
    const n = WORDS[m[1]] ?? Number(m[1]);
    if (n !== count[m[2]]) fail(`${name} says '${m[0]}', there are ${count[m[2]]}`);
  }
if (!about.includes(`${KIND_IDS.length * 6} broken robots`))
  fail(`the page About should say ${KIND_IDS.length * 6} broken robots`);

// Links and files. A link on the front page leads to a page of the app, or to a file.
for (const m of index.matchAll(/(?:src|href)="(?!https?:|data:)([^"]+)"/g)) {
  const [path, hash = ''] = m[1].split('#');
  const page = path.startsWith('/') ? nameAt(path, hash) : null;
  const isFile = files.some(([f]) => `/${f}` === path);
  if (!page && !isFile && m[1] !== '#main') fail(`the front page links to ${m[1]}, which is not there`);
}
const names = new Set(files.map(([f]) => f));
for (const [f] of files)
  if (/^js\/.*\.js$/.test(f)) {
    const t = await read(`site/${f}`);
    for (const m of t.matchAll(/(?:from |import\(|import )'(\.[^']+)'/g)) {
      const at = new URL(m[1], `http://x/${f}`).pathname.slice(1);
      if (!names.has(at)) fail(`${f} imports ${m[1]}, which is not there`);
    }
  }

// What the host allows: https://developers.cloudflare.com/workers/platform/limits/
for (const [f, n] of files) if (n > 25 * 1024 * 1024) fail(`${f} is larger than 25 MiB`);
if (files.length > 20000) fail(`${files.length} files are too many`);
const rules = (await read('site/_headers'))
  .split(/\r?\n/)
  .filter((l) => l.trim() && !l.trim().startsWith('#'));
if (rules.filter((l) => !/^\s/.test(l)).length > 100) fail('too many rules in _headers');
for (const l of rules) if (l.length > 2000) fail(`a line in _headers is too long: ${l.slice(0, 60)}`);

// Licences: everything in the folder vendor is named.
const lic = await read('site/vendor/LICENSES.txt');
for (const f of await readdir(`${root}vendor`))
  if (!/^(LICENSES|APACHE-2\.0)\.txt$/.test(f) && !lic.includes(f))
    fail(`vendor/${f} is not in vendor/LICENSES.txt`);

// Every script can be read, and no text has an old name or a long dash.
const js = files.map(([f]) => f).filter((f) => /^(js\/.*|config)\.js$/.test(f));
for (const f of js) {
  const r = spawnSync(process.execPath, ['--check', root + f], { encoding: 'utf8' });
  if (r.status) fail(`${f}: ${r.stderr.split('\n').slice(0, 5).join(' ')}`);
}
for (const [f] of files)
  if (/\.(js|md|html|css)$/.test(f) && !/^(vendor|js\/engine\/msgdefs)/.test(f)) {
    const t = await read(`site/${f}`);
    if (/\u2014/.test(t.replace(/'[^'\n]*\\u2014[^'\n]*'/g, '')))
      fail(`${f} has a long dash: ${/.{0,30}\u2014.{0,20}/.exec(t)[0]}`);
    if (/\bSprue\b/.test(t)) fail(`${f} still has the old name`);
  }
console.log(
  bad
    ? `${bad} problems`
    : `${files.length} files, ${(files.reduce((n, [, s]) => n + s, 0) / 1e6).toFixed(0)} MB, ${js.length} scripts: the site is complete`,
);
process.exit(bad ? 1 : 0);
