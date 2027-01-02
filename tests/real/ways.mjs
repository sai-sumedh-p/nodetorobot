// node tests/real/ways.mjs FOLDER   Writes the ways of all pages (see tests/workflows.mjs) for ways.py.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { WORKFLOWS, parseWorkflows } from '../../site/js/content/workflows.js';

const out = {};
for (const id of Object.keys(WORKFLOWS)) {
  const src = await readFile(new URL(`../../site/js/content/workflows/${id}.md`, import.meta.url), 'utf8');
  for (const [lang, steps] of Object.entries(parseWorkflows(src)[id]))
    out[`${id}-${lang}`] = steps
      .filter((s) => s.title !== 'In the simulator only')
      .map((s) => ({ title: s.title, items: s.items.filter((x) => !x.md) }));
}
await mkdir(process.argv[2], { recursive: true });
await writeFile(`${process.argv[2]}/ways.json`, JSON.stringify(out));
console.log(`${Object.keys(out).length} ways`);
