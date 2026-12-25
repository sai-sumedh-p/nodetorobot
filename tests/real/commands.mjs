// node tests/real/commands.mjs FOLDER   Collects every ros2, colcon and URDF
// command that the site shows, for syntax.py, which gives them to a real ROS 2.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { COMMANDS } from '../../site/js/content/commands.js';
import { ERRORS } from '../../site/js/content/errors.js';
import sandbox from '../../site/js/content/sandbox.js';

const root = new URL('../../site/js/content/', import.meta.url);
const all = new Map();
const add = (c, where) => {
  let x = c
    .trim()
    .replace(/^\$ /, '')
    .replace(/\s+#.*$/, '');
  if (!/^(ros2|colcon|check_urdf|xacro|rviz2|rqt\w*)\b/.test(x)) {
    const m = /(?:&&|;|\|)\s*((?:ros2|colcon)\s[^&;|]+)/.exec(x);
    if (!m) return;
    x = m[1].trim();
  }
  if (/<\w[^>]*>|\.\.\.|…/.test(x.replace(/"[^"]*"/g, ''))) return;
  x = x.replace(/\s*(>>?|\|)\s.*$/, '').replace(/\s*&$/, '');
  if (!all.has(x)) all.set(x, new Set());
  all.get(x).add(where);
};
const files = [
  ...(await readdir(root)).filter((f) => f.endsWith('.md')),
  ...(await readdir(new URL('concepts/', root))).map((f) => `concepts/${f}`),
];
for (const f of files) {
  const t = (await readFile(new URL(f, root), 'utf8')).replace(/\r/g, '');
  let id = '';
  let sh = false;
  let long = '';
  for (const l of t.split('\n')) {
    let m;
    if ((m = /^# ([\w-]+)$/.exec(l))) id = m[1];
    if (/^```/.test(l)) {
      sh = !sh && /^```(sh|bash)\b/.test(l);
      continue;
    }
    const at = `${f.replace(/\.md$/, '')}#${id}`;
    if ((m = /^@(?:run|key|try|code) \d (.+)$/.exec(l))) add(m[1], at);
    else if ((m = /^@solve run \d (.+)$/.exec(l))) add(m[1], at);
    else if (sh) {
      long += l;
      if (l.endsWith('\\')) {
        long = long.slice(0, -1);
        continue;
      }
      add(long, at);
      long = '';
    } else for (const c of l.matchAll(/`(ros2 [^`]+)`/g)) add(c[1], at);
  }
}
for (const [t, , l] of COMMANDS) for (const [, , ex] of l) add(ex, `reference: ${t}`);
for (const e of ERRORS) add(e.fix, `error ${e.id}`);
for (const g of sandbox.groups)
  for (const r of g.recipes) for (const c of r.cmds) add(c.c, `sandbox: ${r.t}`);
await mkdir(process.argv[2], { recursive: true });
await writeFile(
  `${process.argv[2]}/commands.json`,
  JSON.stringify(
    [...all].map(([c, w]) => ({ c, where: [...w] })),
    null,
    1,
  ),
);
console.log(`${all.size} commands`);
