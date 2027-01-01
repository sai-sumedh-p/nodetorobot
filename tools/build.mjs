// npm run build    Makes the finished site in the folder "dist".
//
// The folder "site" runs as it is, with node serve.mjs. For the public, this
// script makes three things better:
//   1. every page gets a file of its own with its whole text, so that search
//      engines find it and it shows before any program has loaded
//   2. the 170 modules become a few small files with their own fingerprints
//   3. sitemap, robots.txt and a description for AI assistants
//
// Option: --weigh lists what the first page has to load, by module.
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

import './site/browser.mjs';
import { allPages } from './site/pages.mjs';
import { shell, urlOf } from './site/shell.mjs';
import { writeSheets } from './site/sheet-pdf.mjs';
import { weigh } from './site/weigh.mjs';
import { CONFIG } from '../site/config.js';
import { runtimePolicy } from './site/runtime-policy.mjs';

const root = new URL('../', import.meta.url);
const site = new URL('site/', root);
const output = CONFIG.offline ? 'out/offline-site' : 'dist';
const dist = new URL(output + '/', root);
const at = (path) => new URL(path, dist);
const t0 = Date.now();

// ---- programs and styles ----

/** Files in "vendor" are finished programs of other people. They stay what they are. */
const vendor = {
  name: 'vendor',
  setup(b) {
    b.onResolve({ filter: /\/vendor\// }, ({ path }) => ({
      path: path.replace(/^.*\/vendor\//, '/vendor/'),
      external: true,
    }));
  },
};
const plugins = [vendor];
if (CONFIG.offline)
  plugins.push({
    name: 'offline-config',
    setup(b) {
      b.onLoad({ filter: /[\\/]site[\\/]config\.js$/ }, () => ({
        contents: 'export const CONFIG = ' + JSON.stringify(CONFIG),
      }));
    },
  });
const common = {
  bundle: true,
  minify: true,
  format: 'esm',
  target: 'es2024',
  legalComments: 'none',
  metafile: true,
};

await rm(dist, { recursive: true, force: true });
const app = await build({
  ...common,
  plugins,
  entryPoints: [{ in: new URL('js/main.js', site).pathname.replace(/^\/([A-Z]:)/, '$1'), out: 'app' }],
  outdir: output + '/js',
  splitting: true,
  entryNames: '[name]-[hash]',
  chunkNames: 'parts/[name]-[hash]',
});
// Workers are started by their address, so their names stay the same.
await build({
  ...common,
  plugins,
  entryPoints: [
    'site/js/py/worker.js',
    'site/js/cpp/build-worker.js',
    'site/js/cpp/run-worker.js',
    'site/js/early.js',
  ],
  outdir: output + '/js',
  outbase: 'site/js',
});
const styles = await build({
  ...common,
  stdin: { contents: '@import "./site.css"; @import "./bench.css";', resolveDir: 'site/css', loader: 'css' },
  external: ['*.woff2'],
  outfile: output + '/css/site.css',
  entryNames: '[name]',
  write: false,
});
const css = styles.outputFiles[0];
const fingerprint = css.hash.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8);
await mkdir(at('css/'), { recursive: true });
await cp(new URL('css/sheets.css', site), at('css/sheets.css'));
if (CONFIG.classes) await cp(new URL('css/classes.css', site), at('css/classes.css'));
await writeFile(at(`css/site-${fingerprint}.css`), css.text);

const main = Object.entries(app.metafile.outputs).find(([, o]) => o.entryPoint?.endsWith('js/main.js'));
const web = (path) => (path.startsWith(output + '/') ? path.slice(output.length) : path);
const assets = {
  css: `/css/site-${fingerprint}.css`,
  js: web(main[0]),
  // What the start needs anyway can come at the same time, not one after the other.
  preload: main[1].imports
    .filter((i) => i.kind === 'import-statement' && i.path.startsWith(output + '/'))
    .map((i) => web(i.path)),
  /** What the program of a page loads next. Named at once, it comes in one step and not in eight. */
  later(page) {
    const name = page.name?.split('/')[0];
    const first = page.path === '/' ? AT_HOME : page.bench ? AT_BENCH : [`ui/${name}.js`];
    return needs(first).filter((f) => f !== this.js && !this.preload.includes(f));
  },
};
const XTERM = ['/vendor/xterm/xterm.mjs', '/vendor/xterm/addon-fit.mjs'];
const AT_BENCH = ['ui/bench.js', 'ui/terminal.js', 'kit/stage.js', ...XTERM];
const AT_HOME = [
  'ui/home.js',
  'kit/runner.js',
  'kit/studio.js',
  'kit/stage.js',
  'engine/index.js',
  'sim/index.js',
  'ui/terminal.js',
  'ui/graphview.js',
  ...XTERM,
];
/** These modules and everything that they cannot do without. */
function needs(modules) {
  const { outputs } = app.metafile;
  const got = new Set();
  const add = (path) => {
    if (got.has(path)) return;
    got.add(path);
    for (const i of outputs[path]?.imports || []) if (i.kind === 'import-statement') add(i.path);
  };
  for (const m of modules) {
    const packed = Object.keys(outputs).find((o) => outputs[o].entryPoint?.endsWith(`site/js/${m}`));
    if (packed || m.startsWith('/vendor/')) add(packed || m);
  }
  return [...got].map(web);
}

// The original download keeps its address. Rebuild all lab editions from source.
await writeSheets(at('files/'));
await cp(new URL('files/ros2-cheat-sheet.pdf', site), at('files/ros2-cheat-sheet.pdf'));

// ---- files that stay as they are ----

for (const f of [
  'fonts',
  'vendor',
  'pics',
  'files',
  'badges',
  'icon.svg',
  'favicon.ico',
  'icon-192.png',
  'apple-touch-icon.png',
  'og.jpg',
  '_headers',
])
  await cp(new URL(f, site), at(f), { recursive: true }).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
if (CONFIG.runtimeBase && !CONFIG.offline)
  await writeFile(at('_headers'), runtimePolicy(await readFile(at('_headers'), 'utf8')));
await cp(new URL('js/py/shim.py', site), at('js/py/shim.py'));
await cp(new URL('js/content/', site), at('js/content/'), {
  recursive: true,
  filter: async (f) => /\.md$/.test(f) || (await stat(f)).isDirectory(),
});
await writeFile(at('.nojekyll'), ''); // GitHub Pages should not touch the files
// Small files with which search engines check that the site belongs to us.
if (!CONFIG.offline) await cp(new URL('tools/site/root/', root), dist, { recursive: true });

// ---- pages ----

const pages = await allPages();
const seen = new Map();
for (const page of pages) {
  for (const k of ['path', 'title', 'about'])
    if (!page[k]) throw new Error(`a page has no ${k}: ${page.path || page.title}`);
  if (seen.has(page.path)) throw new Error(`${page.path} exists twice`);
  seen.set(page.path, page);
  const html = shell(page, assets);
  for (const file of assets.later(page)) {
    if (!file.startsWith('/')) throw Error('Invalid preload path ' + file + ' on ' + page.path);
  }
  const file = page.path === '/' ? 'index.html' : `${page.path.slice(1)}.html`;
  await mkdir(new URL('.', at(file)), { recursive: true });
  await writeFile(at(file), html);
}
// A folder with the same name as a page must lead to the page.
for (const { path } of pages)
  if (pages.some((p) => p.path.startsWith(`${path}/`)) && path !== '/')
    await cp(at(`${path.slice(1)}.html`), at(`${path.slice(1)}/index.html`));

const open = pages.filter((p) => !p.hidden);
await writeFile(
  at('sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${open.map((p) => `  <url><loc>${urlOf(p.path)}</loc></url>`).join('\n')}\n</urlset>\n`,
);
await writeFile(at('robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${urlOf('/sitemap.xml')}\n`);
const section = (title, test) =>
  `## ${title}\n\n${open
    .filter(test)
    .map((p) => `- [${p.title}](${urlOf(p.path)}): ${p.about}`)
    .join('\n')}\n`;
await writeFile(
  at('llms.txt'),
  [
    `# NodeToRobot\n\n> NodeToRobot (nodetorobot.github.io, also written nodetorobot) is a free website that teaches ROS 2 in the browser: a terminal with ros2, colcon, turtlesim, SLAM, Nav2 and MoveIt 2 (simulated after ROS 2 Lyrical), real Python and C++, 70 levels from the first Linux command to robot arms, a MuJoCo physics lab, and tools for one's own robot. Nothing to install, no payment. Built by ${CONFIG.developer.name}.\n\nThe terminal is a simulation for learning, not a real ROS 2. For real hardware, ROS 2 on Ubuntu is needed.\n`,
    section(
      'Begin',
      (p) => ['/start', '/simulator', '/levels'].includes(p.path) || p.path.startsWith('/guides/'),
    ),
    section('Tools', (p) => p.path.startsWith('/tools/')),
    section('Tutorials', (p) => p.path.startsWith('/learn/')),
    section('Example programs', (p) => p.path.startsWith('/programs')),
    section(
      'Reference',
      (p) => ['/reference', '/cheat-sheet'].includes(p.path) || p.path.startsWith('/errors'),
    ),
  ].join('\n'),
);

// ---- the result ----

/** Every link on every page has to lead somewhere. */
const files = new Set();
async function walk(dir, name = '') {
  for (const e of await readdir(dir, { withFileTypes: true }))
    if (e.isDirectory()) await walk(new URL(`${e.name}/`, dir), `${name}${e.name}/`);
    else files.add(`/${name}${e.name}`);
}
await walk(dist);
let bad = 0;
for (const page of pages) {
  const file = page.path === '/' ? '/index.html' : `${page.path}.html`;
  const html = await readFile(at(file.slice(1)), 'utf8');
  for (const [, link] of html.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    if (seen.has(link) || files.has(link)) continue;
    bad++;
    if (bad < 40) console.log(`${page.path} links to ${link}, which does not exist`);
  }
  const words = html.replace(/<(code|script|pre)[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' ');
  const odd =
    /.{30}(undefined(?! reference)|\[object|NaN).{30}/s.exec(words) ||
    /(href|src)="[^"]*(undefined(?!-reference)|\[object)/.exec(html);
  if (odd) {
    bad++;
    console.log(`${page.path} contains odd text: ${odd[0].replace(/\s+/g, ' ')}`);
  }
}
const size = async (path) => gzipSync(await readFile(at(path.slice(1)))).length;
const first = await Promise.all(['/index.html', assets.css, assets.js, ...assets.preload].map(size));
console.log(
  `${pages.length} pages (${open.length} for search engines), ${files.size} files. The front page needs ${first.length} files with ${(first.reduce((a, b) => a + b) / 1000).toFixed(0)} kB to start. ${((Date.now() - t0) / 1000).toFixed(1)} s${bad ? `, ${bad} PROBLEMS` : ''}`,
);
if (process.argv.includes('--weigh'))
  for (const [f, n] of weigh(app.metafile, main[0]).slice(0, 25))
    console.log(`${String(n).padStart(8)}  ${f}`);
process.exit(bad ? 1 : 0);
