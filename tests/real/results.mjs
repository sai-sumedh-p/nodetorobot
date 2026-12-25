// node tests/real/results.mjs FOLDER NOW.json [FIRST.json] [OLD.json]
//
// Takes the answers of the real ROS 2 (FOLDER/compare-DISTRO/, as the workflow
// saves them), judges the answers of the simulator, and writes
//   tests/real/results.json        the numbers
//   docs/FIDELITY.md, README.md    the tables between the markers
//   site/js/content/measured.js    what the front page and the About page say
//   docs/pictures/commands.svg     every command as a square
// NOW.json    what the simulator answers today (from sim.mjs)
// FIRST.json  what it answered when the fresh commands were asked for the first time
// OLD.json    what it answered before anything was corrected
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { FRESH } from './fresh.mjs';
import { judge } from './judging.mjs';

const [folder, nowFile, firstFile = nowFile, oldFile] = process.argv.slice(2);
const json = async (f) => JSON.parse(await readFile(f, 'utf8'));
const fresh = new Set(FRESH.map((s) => s.id));
const MARKS = ['same', 'numbers', 'partly', 'different'];
const marks = (rows) =>
  Object.fromEntries([
    ['commands', rows.length],
    ...MARKS.map((m) => [m, rows.filter((r) => r.mark === m).length]),
  ]);

const results = { asked: new Date().toISOString().slice(0, 10), distros: {} };
let odd = [];
const isFresh = (r) => fresh.has(r.scene);
const isKnown = (r) => !fresh.has(r.scene);
for (const distro of ['lyrical', 'jazzy', 'humble']) {
  const dir = `${folder}/compare-${distro}`;
  if (!(await readdir(dir).catch(() => [])).length) continue;
  const real = await json(`${dir}/compare-${distro}.json`);
  const now = judge(await json(nowFile), real);
  const first = judge(await json(firstFile), real);
  const old = oldFile ? judge(await json(oldFile), real) : [];
  // The places of the answers that do not agree, for the picture with the squares.
  if (distro === 'lyrical')
    odd = now.map((r, i) => (r.mark === 'same' || r.mark === 'numbers' ? -1 : i)).filter((i) => i >= 0);
  results.distros[distro] = {
    versions: Object.fromEntries(
      (await readFile(`${dir}/versions-${distro}.txt`, 'utf8'))
        .trim()
        .split('\n')
        .map((l) => l.split('\t'))
        .map(([k, v]) => [k.replace(`ros-${distro}-`, ''), v.replace(/-.*/, '')]),
    ),
    now: marks(now),
    // Known commands were used to correct the simulator, fresh ones were not.
    first: { known: marks(first.filter(isKnown)), fresh: marks(first.filter(isFresh)) },
    ...(oldFile && { old: { known: marks(old.filter(isKnown)), fresh: marks(old.filter(isFresh)) } }),
    situations: Object.fromEntries(
      [...new Set(now.map((r) => r.scene))].map((id) => {
        const of = (l) => marks(l.filter((r) => r.scene === id));
        return [id, { now: of(now), first: of(first), ...(oldFile && { old: of(old) }) }];
      }),
    ),
  };
}
await writeFile('tests/real/results.json', JSON.stringify(results, null, 1) + '\n');

export const share = (m) => ((100 * (m.same + m.numbers)) / m.commands).toFixed(1);
const NAMES = { lyrical: 'Lyrical', jazzy: 'Jazzy', humble: 'Humble' };
const D = Object.entries(results.distros);
const line = (name, get) => `| ${name} | ${D.map(([, d]) => `${share(get(d))} %`).join(' | ')} |`;
const top = D[0][1];
const short = [
  `| In agreement with the real ROS 2 | ${D.map(([k]) => NAMES[k]).join(' | ')} |`,
  `|:--|${D.map(() => '--:').join('|')}|`,
  line(`**All ${top.now.commands} commands**, today`, (d) => d.now),
  line(`**${top.first.fresh.commands} fresh commands**, asked for the first time`, (d) => d.first.fresh),
  ...(oldFile
    ? [
        line(
          `The other ${top.old.known.commands} commands, before anything was corrected`,
          (d) => d.old.known,
        ),
      ]
    : []),
].join('\n');
const agree = (m) => m.same + m.numbers;
const long = [
  `| Situation | Commands | ${D.map(([k]) => NAMES[k]).join(' | ')} |`,
  `|:--|--:|${D.map(() => '--:').join('|')}|`,
  ...Object.keys(top.situations).map(
    (id) =>
      `| ${id}${fresh.has(id) ? ' *(fresh)*' : ''} | ${top.situations[id].now.commands} | ${D.map(([, d]) => agree(d.situations[id].now)).join(' | ')} |`,
  ),
].join('\n');
const versions = D.map(
  ([k, d]) =>
    `- **${NAMES[k]}**: ${Object.entries(d.versions)
      .map(([p, v]) => `${p} ${v}`)
      .join(', ')}`,
).join('\n');
for (const file of ['README.md', 'docs/FIDELITY.md']) {
  let text = await readFile(file, 'utf8').catch(() => '');
  for (const [name, value] of Object.entries({ short, long, versions }))
    text = text.replace(
      new RegExp(`(<!-- ${name} -->\\n)[^]*?(\\n<!-- /${name} -->)`),
      (m, a, b) => `${a}\n${value}\n${b}`,
    );
  text = text.replace(/(answers_like_ROS_2_Lyrical-)[\d.]+(%25)/, `$1${share(top.now)}$2`);
  if (text) await writeFile(file, text);
}
await writeFile(
  'site/js/content/measured.js',
  `// Written by tests/real/results.mjs. How many answers agree with the real ROS 2, in percent.
export const MEASURED = ${JSON.stringify({
    asked: results.asked,
    commands: top.now.commands,
    fresh: top.first.fresh.commands,
    odd,
    distros: D.map(([k, d]) => ({
      name: NAMES[k],
      now: Number(share(d.now)),
      fresh: Number(share(d.first.fresh)),
      ...(d.old && { old: Number(share(d.old.known)) }),
    })),
  })};
`,
);
const squares = (cols) => {
  const at = (i) => `M${(i % cols) * 10} ${Math.floor(i / cols) * 10}h8v8h-8z`;
  const all = Array.from({ length: top.now.commands }, (_, i) => i);
  const height = Math.ceil(top.now.commands / cols) * 10 - 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -14 ${cols * 10 + 26} ${height + 28}" role="img" aria-labelledby="t"><title id="t">${top.now.commands} squares, one for each command. ${top.now.commands - odd.length} are yellow: the same answer as the real ROS 2 Lyrical. ${odd.length} are red: something differs.</title><rect x="-14" y="-14" width="${cols * 10 + 26}" height="${height + 28}" rx="10" fill="#17181a"/><path fill="#ffc21a" d="${all
    .filter((i) => !odd.includes(i))
    .map(at)
    .join('')}"/><path fill="#ff6b57" d="${odd.map(at).join('')}"/></svg>\n`;
};
await writeFile('docs/pictures/commands.svg', squares(60));
console.log(short);
