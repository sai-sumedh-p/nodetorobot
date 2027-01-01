// A report of what somebody has done: levels, repaired robots, and the
// programs behind every challenge result. It is one readable HTML file with
// the data inside. A signature shows if the file was changed afterwards.
import { TRACKS, trackNo } from '../content/tracks.js';
import { code, titleOf } from '../content/levels.js';
import { FAULTS } from '../content/drills.js';
import { CHALLENGE_IDS, challenges } from '../content/challenges.js';
import { clean, stable } from './merge.js';
import { BEFORE, KNEW, OPEN, SUS, cleanSurvey, susScore } from './survey.js';
import { scoreOf } from './exam.js';
import { TASKS, TEST_SIZE } from '../content/examlist.js';
import { EXERCISES } from '../content/exerciselist.js';

const KIND = 'nodetorobot-report';
const KEY = 'nodetorobot.key';
const HOME = '/home/kit/';
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const num = (x, or = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : or);
export const clock = (ms) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

// The learner's own files: no build results, no recordings, nothing huge.
export function workFiles(fs, { sizeLimit = true } = {}) {
  const out = {};
  let size = 0;
  for (const [p, v] of Object.entries(fs.export())) {
    if (
      p.endsWith('/') ||
      /\/(build|install|log|\.ros|\.git|__pycache__)\//.test(p) ||
      /\.(mcap|db3|pgm|png)$|\/\.(bash_history|profile|bash_logout|lesshst)$/.test(p)
    )
      continue;
    const t = typeof v === 'string' ? v : v?.d;
    if (
      typeof t !== 'string' ||
      t.startsWith('\x7fELF') ||
      (sizeLimit && (t.length > 60000 || size + t.length > 250000))
    )
      continue;
    size += t.length;
    out[p] = v;
  }
  return out;
}

function cleanWork(w) {
  const out = {};
  for (const [id, x] of Object.entries(obj(w))) {
    if (!CHALLENGE_IDS.includes(id) || typeof x?.score !== 'number' || !Array.isArray(x.run)) continue;
    const files = {};
    let size = 0;
    for (const [p, v] of Object.entries(obj(x.files))) {
      const t = typeof v === 'string' ? v : v?.d;
      if (
        !p.startsWith(HOME) ||
        /(^|\/)\.\.(\/|$)|\0/.test(p) ||
        typeof t !== 'string' ||
        size + t.length > 400000
      )
        continue;
      size += t.length;
      files[p] = typeof v === 'string' ? t : { d: t, m: Math.round(num(v.m, 0o644)) & 0o777 };
    }
    const run = x.run
      .slice(0, 4)
      .filter((r) => typeof r?.c === 'string')
      .map((r) => ({ t: Math.min(4, Math.max(1, Math.round(num(r.t, 1)))), c: r.c.slice(0, 500) }));
    if (run.length)
      out[id] = {
        score: x.score,
        medal: ['gold', 'silver', 'bronze'].includes(x.medal) ? x.medal : null,
        seed: Math.round(num(x.seed, 1)),
        at: str(x.at, 10),
        run,
        files,
      };
  }
  return out;
}
const cleanSolved = (l) =>
  (Array.isArray(l) ? l : [])
    .slice(-40)
    .filter((x) => /^drill-[a-z]+-\d{1,3}p?$/.test(x?.id) && FAULTS[x.id.split('-')[1]])
    .map((x) => ({
      id: x.id,
      ms: num(x.ms),
      clean: x.clean === true,
      at: str(x.at, 24),
      cmds: (Array.isArray(x.cmds) ? x.cmds : []).slice(0, 80).map((c) => str(c, 300)),
    }));
const body = (r) =>
  stable({
    kind: KIND,
    v: 1,
    name: r.name,
    made: r.made,
    progress: r.progress,
    solved: r.solved,
    work: r.work,
    ...(r.survey ? { survey: r.survey } : {}),
  });

// ---- signature ----
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const HOW = { name: 'ECDSA', hash: 'SHA-256' };
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
const un = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
async function keys(box) {
  const { subtle } = globalThis.crypto || {};
  if (!subtle) return null;
  let k = null;
  try {
    k = JSON.parse(box.getItem(KEY));
  } catch {
    /* make a new one */
  }
  if (!k?.d) {
    const p = await subtle.generateKey(EC, true, ['sign', 'verify']);
    k = await subtle.exportKey('jwk', p.privateKey);
    try {
      box.setItem(KEY, JSON.stringify(k));
    } catch {
      /* the next report has another number then */
    }
  }
  return {
    sign: await subtle.importKey('jwk', { ...k, key_ops: ['sign'] }, EC, false, ['sign']),
    pub: { kty: k.kty, crv: k.crv, x: k.x, y: k.y },
  };
}
const finger = async (pub) => {
  const h = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${pub.x}.${pub.y}`)),
  );
  return [...h.slice(0, 4)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
    .replace(/(....)(....)/, '$1 $2');
};

export async function makeReport(name, data, box = globalThis.localStorage) {
  const r = {
    kind: KIND,
    v: 1,
    name: name.trim().slice(0, 80) || 'Somebody',
    made: new Date().toISOString(),
    progress: clean(data),
    solved: cleanSolved(data.solved),
    work: cleanWork(data.proof),
  };
  r.progress.course = null;
  delete r.progress.miss; // what somebody has to look at again is nobody else's business
  delete r.progress.log;
  const said = cleanSurvey(data.survey);
  if (said) r.survey = said;
  const k = await keys(box);
  if (k) {
    r.key = k.pub;
    r.sig = b64(await crypto.subtle.sign(HOW, k.sign, new TextEncoder().encode(body(r))));
    r.finger = await finger(k.pub);
  }
  return r;
}
// Reads a report, as HTML or as plain JSON, and checks it.
export async function readReport(text) {
  const m = /<script type="application\/json" id="nodetorobot-report">([\s\S]*?)<\/script>/.exec(text);
  let x;
  try {
    x = JSON.parse(m ? m[1] : text);
  } catch {
    throw new Error('This is not a report of NodeToRobot.');
  }
  if (x?.kind !== KIND) throw new Error('This is not a report of NodeToRobot.');
  if (x.v !== 1) throw new Error('This report was made by a newer version of the site.');
  const r = {
    name: str(x.name, 80) || 'Somebody',
    made: str(x.made, 30),
    progress: clean(x.progress),
    solved: cleanSolved(x.solved),
    work: cleanWork(x.work),
    signed: 'none',
    finger: '',
  };
  r.progress.course = null;
  const said = cleanSurvey(x.survey);
  if (said) r.survey = said;
  if (x.sig && x.key && globalThis.crypto?.subtle) {
    try {
      const pub = { kty: 'EC', crv: 'P-256', x: str(x.key.x, 60), y: str(x.key.y, 60) };
      const key = await crypto.subtle.importKey('jwk', pub, EC, false, ['verify']);
      r.signed = (await crypto.subtle.verify(
        HOW,
        key,
        un(str(x.sig, 200)),
        new TextEncoder().encode(body(r)),
      ))
        ? 'good'
        : 'bad';
      r.finger = await finger(pub);
    } catch {
      r.signed = 'bad';
    }
  }
  return r;
}

// ---- the readable file ----
const CSS =
  'body{font:17px/1.55 system-ui,sans-serif;color:#17181a;max-width:880px;margin:0 auto;padding:40px 24px 80px}h1{font-size:40px;line-height:1.1;margin:0 0 8px}h2{font-size:25px;margin:44px 0 12px;border-top:3px solid #17181a;padding-top:18px}h3{font-size:19px;margin:26px 0 6px}p{margin:8px 0}ul{padding-left:22px}li{margin:3px 0}small,.q{color:#5c6066}pre{background:#17181a;color:#ecebe6;padding:16px 18px;border-radius:10px;overflow:auto;font:13.5px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:7px 10px 7px 0;border-bottom:1px solid #d9d9d4;vertical-align:top}@media print{pre{white-space:pre-wrap}}';
export async function reportPage(r, site) {
  const all = await challenges();
  const { done } = r.progress;
  const n = Object.keys(done).length;
  const day = (s) => {
    const d = new Date(s);
    return Number.isNaN(d.getTime())
      ? s
      : d.toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const show = (c, s) => `${s.toFixed(c.digits)}${c.unit ? ` ${c.unit}` : ''}`;
  const won = Object.entries(r.progress.best).filter(([id]) => all.has(id));
  const levels = TRACKS.map((t) => {
    const l = t.parts.map((_, i) => `${t.id}${i + 1}`).filter((id) => done[id]);
    return l.length
      ? `<h3>${trackNo(t)}. ${esc(t.name)} <small>${l.length} of ${t.parts.length}</small></h3><ul>${l.map((id) => `<li>${code(id)} ${esc(titleOf(id))}${done[id].clean ? '' : ' <small>with hints</small>'}</li>`).join('')}</ul>`
      : '';
  }).join('');
  const work = won
    .map(([id, b]) => {
      const c = all.get(id);
      const w = r.work[id];
      const names = w ? Object.keys(w.files).filter((p) => !p.endsWith('/.bashrc')) : [];
      return `<h3>${esc(c.title)}: ${esc(show(c, b.score))}${b.medal ? `, ${b.medal}` : ''}</h3><p>${esc(c.goal)}</p>${names.map((p) => `<p><b>${esc(p.replace(HOME, '~/'))}</b></p><pre>${esc(typeof w.files[p] === 'string' ? w.files[p] : w.files[p].d)}</pre>`).join('')}`;
    })
    .join('');
  const fixed = r.solved.length
    ? `<table><tr><th>What was broken</th><th>Time</th><th>Hints</th><th>When</th></tr>${r.solved
        .map((s) => {
          const [, k, i] = s.id.split('-');
          return `<tr><td>${esc(FAULTS[k].title)} <small>no. ${i}</small></td><td>${clock(s.ms)}</td><td>${s.clean ? 'none' : 'used'}</td><td>${esc(day(s.at))}</td></tr>`;
        })
        .join('')}</table>`
    : '';
  const systems = Object.entries(r.progress.exercises || {});
  const practised = systems.length
    ? `<h2>Exercises: whole systems</h2><table><tr><th>What was written</th><th>How often</th><th>Best time</th></tr>${systems
        .map(([k, e]) => `<tr><td>${esc(EXERCISES[k][0])}</td><td>${e.n}</td><td>${clock(e.best)}</td></tr>`)
        .join('')}</table>`
    : '';
  const papers = Object.entries(r.progress.papers || {});
  const examined = papers.length
    ? `<h2>Exercises as in an exam, without help</h2><table><tr><th>What was asked</th><th>Reached</th><th>Time</th><th>When</th></tr>${papers
        .map(
          ([k, e]) =>
            `<tr><td>${esc(EXERCISES[k][0])} <small>no. ${e.no}</small></td><td>${e.got} of ${e.of}</td><td>${clock(e.ms)}</td><td>${esc(day(e.at))}</td></tr>`,
        )
        .join('')}</table>`
    : '';
  const ex = r.progress.exam;
  const [t1, t2] = [scoreOf(ex?.test.before), scoreOf(ex?.test.after)];
  const wrote = Object.keys(ex?.tasks || {});
  const exam =
    ex && (t1 !== null || t2 !== null || wrote.length)
      ? `<h2>Lab exam practice</h2>${t1 !== null || t2 !== null ? `<p>Test of knowledge: ${[t1 === null ? '' : `${t1} of ${TEST_SIZE} before`, t2 === null ? '' : `${t2} of ${TEST_SIZE} after`].filter(Boolean).join(', ')}.</p>` : ''}${wrote.length ? `<p>Programs written from an empty file:</p><ul>${wrote.map((k) => `<li>${esc(TASKS[k][0])}${ex.tasks[k].clean ? '' : ' <small>with help</small>'}</li>`).join('')}</ul>` : ''}`
      : '';
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(r.name)}: ROS 2 work report</title><style>${CSS}</style></head><body>\n<h1>${esc(r.name)}</h1><p>What this person has done on <a href="${esc(site)}">NodeToRobot</a>, a free course for ROS 2. Saved on ${esc(day(r.made))}.</p>\n<p><b>${n}</b> ${n === 1 ? 'level' : 'levels'} finished, <b>${won.filter(([, b]) => b.medal).length}</b> challenges with a medal, <b>${Object.values(r.progress.drills).reduce((a, d) => a + d.n, 0)}</b> broken robots repaired.</p>\n<p class="q">To check this report, open it on the page <a href="${esc(site)}#verify">${esc(site)}#verify</a>. There, the programs below can run again, and you see the score yourself.${r.finger ? ` Number of this learner's browser: ${esc(r.finger)}.` : ''}</p>\n${practised}${examined}${exam}${work ? `<h2>Programs for the challenges</h2>${work}` : ''}${fixed ? `<h2>Repaired robots</h2>${fixed}` : ''}${levels ? `<h2>Levels</h2>${levels}` : ''}${
    r.survey
      ? `<h2>How it was</h2><p>${susScore(r.survey) === null ? 'Not all ten statements were answered.' : `Usability: <b>${susScore(r.survey)}</b> of 100 points.`} ${r.survey.study ? 'These answers may be used in a study without the name.' : 'These answers may <b>not</b> be used in a study.'}</p><ul>${BEFORE.filter(
          ([k]) => r.survey[k] !== null,
        )
          .map(([k, t]) => `<li>${esc(t)}: ${KNEW[r.survey[k]]}</li>`)
          .join(
            '',
          )}${SUS.map((t, i) => (r.survey.sus[i] === null ? '' : `<li>${esc(t)} <b>${r.survey.sus[i]}</b> of 5</li>`)).join('')}</ul>${OPEN.filter(
          ([k]) => r.survey[k],
        )
          .map(([k, t]) => `<p><b>${esc(t)}</b><br>${esc(r.survey[k])}</p>`)
          .join('')}`
      : ''
  }\n<script type="application/json" id="nodetorobot-report">${JSON.stringify(r).replace(/</g, '\\u003c')}</script>\n</body></html>\n`;
}
