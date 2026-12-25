// node tests/real/files.mjs FOLDER   Writes the exam tasks with their solutions
// as cases.json, for run.py, which plays them on a real ROS 2.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { TASK_IDS, parseExam } from '../../site/js/content/exam.js';

const out = process.argv[2];
const all = parseExam(await readFile(new URL('../../site/js/content/exam.md', import.meta.url), 'utf8'));
const cases = {};
for (const id of TASK_IDS)
  cases[id] = all[id].steps[0].seq.map((a) =>
    a.put
      ? { put: a.put, text: a.text }
      : a.edit
        ? { edit: a.edit, from: a.from, to: a.to }
        : a.c
          ? { t: a.t, c: a.c }
          : a.wait
            ? { wait: a.wait }
            : a.stop
              ? { stop: a.stop }
              : { act: a.act },
  );
await mkdir(out, { recursive: true });
await writeFile(`${out}/cases.json`, JSON.stringify(cases, null, 1));
console.log(`${Object.keys(cases).length} tasks`);
