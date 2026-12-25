// node tests/report.mjs   Reports: made, read, tampered with, and the programs
// in them run again.
import { readFile } from 'node:fs/promises';
import { pythonHost } from './lab.mjs';
import { makeReport, readReport, reportPage } from '../site/js/core/report.js';
import { replay } from '../site/js/core/replay.js';
import { asLevel, parseChallenges } from '../site/js/content/challenges.js';
import { JUDGES } from '../site/js/content/judges.js';
import { DirectLink, PyClient } from '../site/js/py/client.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
const all = parseChallenges(
  await readFile(new URL('../site/js/content/challenges.md', import.meta.url), 'utf8'),
);
globalThis.fetch = async () => ({
  ok: true,
  text: () => readFile(new URL('../site/js/content/challenges.md', import.meta.url), 'utf8'),
});
const m = {};
const box = {
  getItem: (k) => m[k] ?? null,
  setItem: (k, v) => {
    m[k] = v;
  },
};
const files = (id) =>
  Object.fromEntries(all.get(id).solution.map((f) => [f.put.replace('~', '/home/kit'), f.text]));
const data = {
  done: {
    a1: { at: '2026-12-24', clean: true, ms: 200000 },
    l1: { at: '2026-12-24', clean: false, ms: 90000 },
  },
  xp: 400,
  days: ['2026-12-24'],
  drills: { names: { n: 2, best: 61000 } },
  best: { stop: { score: 2.9, medal: 'gold', at: '2026-12-25', n: 3, less: true } },
  solved: [
    {
      id: 'drill-names-12',
      ms: 61000,
      clean: true,
      at: '2026-12-25T10:00:00.000Z',
      cmds: ['ros2 topic list', 'echo "</script><b>x"'],
    },
    { id: 'drill-nope-1', ms: 1 },
  ],
  proof: {
    stop: {
      score: 2.9,
      medal: 'gold',
      seed: 3,
      at: '2026-12-25',
      run: [{ t: 1, c: 'python3 ~/stop.py' }],
      files: files('stop'),
    },
    evil: { score: 1, run: [] },
  },
};
const r = await makeReport('Ada <script>alert(1)</script>', data, box);
const page = await reportPage(r, 'https://learn.example/');
check(
  'the page has no scripts in it',
  !/<script>|<script (?!type="application\/json" id="nodetorobot-report">)/.test(
    page.replace(/<script type="application\/json" id="nodetorobot-report">[\s\S]*?<\/script>/, ''),
  ),
);
check(
  'names and commands cannot break out of it',
  page.split('</script>').length === 2 && page.includes('Ada &lt;script&gt;'),
);
const back = await readReport(page);
check(
  'it can be read again',
  back.signed === 'good' &&
    back.name.startsWith('Ada') &&
    back.progress.done.a1.clean &&
    back.solved.length === 1 &&
    back.work.stop.files['/home/kit/stop.py'].includes('sqrt'),
);
check(
  'two reports from one browser have the same number',
  (await makeReport('Bo', data, box)).finger === back.finger && /^[0-9A-F]{4} [0-9A-F]{4}$/.test(back.finger),
  back.finger,
);
check(
  'another browser has another one',
  (await makeReport('Bo', data, { getItem: () => null, setItem() {} })).finger !== back.finger,
);
check(
  'a changed file is noticed',
  (await readReport(page.replace('"ms":61000', '"ms":21000'))).signed === 'bad',
);
check('and a changed name', (await readReport(page.replace('"name":"Ada', '"name":"Eve'))).signed === 'bad');
const naked = JSON.parse(JSON.stringify(r));
delete naked.sig;
check('a file without a signature says so', (await readReport(JSON.stringify(naked))).signed === 'none');
for (const t of ['', 'hello', '{}', '{"kind":"nodetorobot-progress"}']) {
  let e = '';
  try {
    await readReport(t);
  } catch (x) {
    e = x.message;
  }
  check('other files are refused', /not a report/.test(e));
}
const odd = await readReport(
  JSON.stringify({
    ...naked,
    work: {
      stop: {
        score: 1,
        run: [
          { t: 99, c: 5 },
          { t: 9, c: 'ls' },
        ],
        files: { '/etc/passwd': 'x', '/home/kit/../x': 'x', '/home/kit/ok.py': 'x' },
      },
    },
  }),
);
check(
  'strange paths and commands are left out',
  JSON.stringify(odd.work.stop.files) === '{"/home/kit/ok.py":"x"}' &&
    odd.work.stop.run.length === 1 &&
    odd.work.stop.run[0].t === 4,
);
// ---- the questionnaire "How was it?" in a report ----
const { cleanSurvey, susScore } = await import('../site/js/core/survey.js');
check(
  'usability: all agree with the good, disagree with the bad',
  susScore({ sus: [5, 1, 5, 1, 5, 1, 5, 1, 5, 1] }) === 100 &&
    susScore({ sus: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3] }) === 50 &&
    susScore({ sus: [1, 5, 1, 5, 1, 5, 1, 5, 1, 5] }) === 0,
);
check('usability: no score if one answer is missing', susScore(cleanSurvey({ sus: [5, 1, 5] })) === null);
check(
  'nothing answered is nothing',
  cleanSurvey({ sus: [], study: true }) === null && cleanSurvey('x') === null && cleanSurvey([1]) === null,
);
const strange = cleanSurvey({
  sus: [9, 0, '5', 2.5, 4],
  linux: 7,
  code: 1,
  stuck: 'x'.repeat(9000),
  good: { a: 1 },
  study: 'yes',
  more: 1,
});
check(
  'strange answers are left out',
  JSON.stringify(strange.sus) === '[null,null,null,null,4,null,null,null,null,null]' &&
    strange.linux === null &&
    strange.code === 1 &&
    strange.stuck.length === 1500 &&
    strange.good === '' &&
    strange.study === false &&
    !('more' in strange),
);
const said = await makeReport(
  'P07',
  {
    ...data,
    survey: {
      sus: [4, 2, 5, 1, 4, 2, 5, 1, 4, 2],
      study: true,
      stuck: '<img src=x onerror=alert(1)>',
      at: '2026-12-25T10:00:00Z',
    },
  },
  box,
);
const sheet = await reportPage(said, 'https://learn.example/');
const heard = await readReport(sheet);
check(
  'the answers go into the report and come out again',
  heard.signed === 'good' &&
    susScore(heard.survey) === 85 &&
    heard.survey.study &&
    heard.survey.at === '2026-12-25',
);
check(
  'and cannot be changed unnoticed',
  (await readReport(sheet.replace('"sus":[4,2,5', '"sus":[5,2,5'))).signed === 'bad',
);
check(
  'and cannot carry code',
  !/<img src=x/.test(
    sheet.replace(/<script type="application\/json" id="nodetorobot-report">[\s\S]*?<\/script>/, ''),
  ),
);
check('a report without them stays as it was', !('survey' in r) && !('survey' in back));
const host = await pythonHost();
await host.py.loadPackage('numpy');
const attach = async (sys) => {
  sys.py = new PyClient(sys, new DirectLink(host));
};
const steps = [];
const again = await replay(asLevel(all.get('stop'), JUDGES.stop), back.work.stop, {
  attach,
  on: (e) => steps.push(e),
});
check(
  'the program runs again: same numbers, same result',
  again.length === 3 && Math.abs(again[0].score - 2.9) < 0.15,
  again.map((x) => x.fail || `${x.score} ${x.medal}`).join(', '),
);
check(
  'and wins gold with new numbers',
  again.every((x) => x.medal === 'gold'),
);
check(
  'it tells what it is doing',
  steps.some((e) => /mm to the wall/.test(e.text || '')),
);
const fake = await replay(
  asLevel(all.get('stop'), JUDGES.stop),
  { ...back.work.stop, files: { '/home/kit/stop.py': 'print("I am very fast")\n' } },
  { attach, seeds: [3] },
);
check('a false program is found out', !!fake[0].fail && !fake[0].medal, fake[0].fail);
console.log(bad ? `${bad} problems` : 'Reports work');
process.exit(bad ? 1 : 0);
