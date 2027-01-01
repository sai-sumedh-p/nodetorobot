// Checking reports: who, what, when, and running the programs again. Several
// at once become a table, for a class or a test with a group.
import { fill, h, icon, paint } from './dom.js';
import { TRACKS, trackNo } from '../content/tracks.js';
import { BOSSES, code, titleOf } from '../content/levels.js';
import { FAULTS } from '../content/drills.js';
import { challenge, challenges } from '../content/challenges.js';
import { MEDALS, show } from '../core/trial.js';
import { clock, readReport } from '../core/report.js';
import { BEFORE, KNEW, OPEN, SUS, susScore } from '../core/survey.js';
import { scoreOf } from '../core/exam.js';
import { TASKS, TASK_IDS, TEST_SIZE } from '../content/examlist.js';
import { EXERCISES } from '../content/exerciselist.js';
import { save } from '../data/zip.js';
import { bytesOf, drop, pickFiles } from './tools.js';
import { medal } from './medal.js';

const NAMES = { gold: 'gold', silver: 'silver', bronze: 'bronze' };
const day = (s, t) => {
  const d = new Date(s);
  return Number.isNaN(d.getTime())
    ? s
    : d.toLocaleString('en', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        ...(t ? { hour: '2-digit', minute: '2-digit' } : {}),
      });
};
const LANG = (p) =>
  ({ py: 'py', cpp: 'cpp', hpp: 'cpp', yaml: 'yaml', xml: 'xml', txt: 'cmake', sh: 'sh' })[
    p.split('.').pop()
  ] || '';

export async function verify(root) {
  const out = h('div', { class: 'ver-out' });
  const err = h('p', { class: 'keep-err', role: 'alert' });
  const reading = h('span', { role: 'status' });
  let running = null;
  let group = [];
  const open = async (l) => {
    if (!l.length) return;
    err.textContent = '';
    if (running) running.stop = true;
    const got = [];
    const bad = [];
    for (const f of l)
      try {
        reading.textContent = `Reading report ${got.length + bad.length + 1} of ${l.length}…`;
        got.push(await readReport(new TextDecoder().decode(await bytesOf(f))));
      } catch (e) {
        bad.push(l.length > 1 ? `${f.name}: ${e.message}` : e.message);
      }
    reading.textContent = '';
    err.textContent = bad.length
      ? bad.join(' ') +
        (bad.some((t) => t.includes('newer version'))
          ? ' Open the report on the newer site.'
          : ' Choose the original HTML or JSON from Make my own report.')
      : '';
    group = got.length > 1 ? got.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) : [];
    if (got.length > 1) table();
    else if (got[0]) await draw(got[0]);
    else fill(out);
  };
  root.append(
    h(
      'div',
      { class: 'verify' },
      h(
        'header',
        { class: 'wrap pr-head' },
        h('h1', {}, 'Check a report'),
        h(
          'p',
          { class: 'lede' },
          'Somebody has sent you a report about their work with ROS 2. Open the file here to see what they have done, and let their programs run again. Open the files of a whole class together, and you get a table.',
        ),
        h(
          'div',
          { class: 'row' },
          pickFiles('Open reports', open, { accept: '.html,.json' }),
          h('a', { class: 'btn ghost', href: '#progress/report' }, 'Make my own report'),
        ),
        h(
          'p',
          { class: 'fine' },
          'You can also drop the files on this page. They are not uploaded: everything happens in your browser.',
        ),
        reading,
        err,
      ),
      out,
      h(
        'section',
        { class: 'wrap prose ver-what' },
        h('h2', {}, 'What a report proves, and what it does not'),
        h(
          'ul',
          {},
          h(
            'li',
            {},
            h('b', {}, 'Challenges: '),
            'the programs are in the report. When you run them again, you see with your own eyes that they work, also with numbers that the author has never seen.',
          ),
          h(
            'li',
            {},
            h('b', {}, 'Repaired robots: '),
            'the report shows which robot it was, how long it took, and what was typed. Ask for a robot with a number that you have just made up, and you know that it is fresh work. ',
            h('a', { href: '#teach' }, 'The page for teachers'),
            ' makes such a test with one click.',
          ),
          h(
            'li',
            {},
            h('b', {}, 'Levels: '),
            'these are only a list. A person with enough patience can write a false one.',
          ),
          h(
            'li',
            {},
            h('b', {}, 'Who did it: '),
            'no file can prove that. The signature only shows that nobody has changed the file since it was saved, and the number that two reports come from the same browser. The best test is still a conversation: let the person explain one of the programs.',
          ),
        ),
      ),
    ),
  );
  const off = drop(root, open);

  // ---- a whole group ----
  const facts = (r) => {
    const { done, best, drills, days } = r.progress;
    const ids = Object.keys(done);
    return {
      ids,
      clean: ids.filter((i) => done[i].clean).length,
      minutes: ids.reduce((n, i) => n + (done[i].ms || 0), 0) / 60000,
      robots: Object.values(drills).reduce((n, d) => n + d.n, 0),
      medals: Object.values(best).filter((b) => b.medal).length,
      days: days.length,
      sign: { good: 'unchanged', bad: 'CHANGED', none: 'none' }[r.signed],
    };
  };
  function table() {
    const twice = new Set(group.map((r) => r.finger).filter((f, i, l) => f && l.indexOf(f) !== i));
    const head = [
      'Name',
      'Levels',
      'Without hints',
      'Minutes',
      'Robots repaired',
      'Medals',
      'Test before',
      'Test after',
      'Usability',
      'File',
    ];
    fill(
      out,
      h(
        'section',
        { class: 'wrap' },
        h('h2', {}, `${group.length} reports`),
        h(
          'p',
          {},
          'Click on a name to see the whole report. The minutes are the time in the finished levels.',
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            { type: 'button', class: 'btn', onclick: () => save('reports.csv', csv(), 'text/csv') },
            icon('save', 18),
            'Save as a table (CSV)',
          ),
        ),
        h(
          'div',
          { class: 'ver-table' },
          h(
            'table',
            {},
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                head.map((t) => h('th', { scope: 'col' }, t)),
              ),
            ),
            h(
              'tbody',
              {},
              group.map((r) => {
                const f = facts(r);
                return h(
                  'tr',
                  {},
                  h(
                    'td',
                    {},
                    h('button', { type: 'button', class: 'linkish', onclick: () => draw(r) }, r.name),
                  ),
                  h('td', {}, String(f.ids.length)),
                  h('td', {}, String(f.clean)),
                  h('td', {}, f.minutes.toFixed(0)),
                  h('td', {}, String(f.robots)),
                  h('td', {}, String(f.medals)),
                  ...['before', 'after'].map((k) =>
                    h('td', {}, String(scoreOf(r.progress.exam?.test[k]) ?? '')),
                  ),
                  h('td', {}, susScore(r.survey) === null ? '' : String(susScore(r.survey))),
                  h(
                    'td',
                    {},
                    f.sign === 'unchanged'
                      ? twice.has(r.finger)
                        ? 'same browser as another'
                        : 'unchanged'
                      : f.sign === 'none'
                        ? 'no signature'
                        : 'changed after saving',
                  ),
                );
              }),
            ),
          ),
        ),
      ),
    );
    out.scrollIntoView();
  }
  // One line for each person, one column for each level: minutes, or empty. For
  // a broken robot: seconds. A leading quote stops a spreadsheet from running a name.
  function csv() {
    const levels = TRACKS.flatMap((t) => t.parts.map((_, i) => `${t.id}${i + 1}`)).filter((i) =>
      group.some((r) => r.progress.done[i]),
    );
    const robots = [...new Set(group.flatMap((r) => r.solved.map((s) => s.id)))].sort();
    const q = (x) => {
      const t = String(x ?? '').replace(/^([=+\-@\t\r])/, "'$1");
      return /[",\n;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
    };
    const rows = [
      [
        'name',
        'saved',
        'signature',
        'browser',
        'levels',
        'without_hints',
        'minutes',
        'robots_repaired',
        'medals',
        'days',
        'may_be_used',
        'test_before',
        'test_after',
        'form_before',
        'usability',
        ...SUS.map((_, i) => `s${i + 1}`),
        ...BEFORE.map(([k]) => `knew_${k}`),
        ...OPEN.map(([k]) => k),
        ...levels.flatMap((i) => [`${code(i)}_minutes`, `${code(i)}_hints`]),
        ...robots.flatMap((i) => [`${i}_seconds`, `${i}_hints`]),
        ...['before', 'after'].flatMap((k) => Array.from({ length: TEST_SIZE }, (_, i) => `${k}_${i + 1}`)),
        ...TASK_IDS.map((k) => `exam_${k}_minutes`),
      ],
      ...group.map((r) => {
        const f = facts(r);
        const d = r.progress.done;
        return [
          r.name,
          r.made,
          f.sign,
          r.finger || '',
          f.ids.length,
          f.clean,
          f.minutes.toFixed(1),
          f.robots,
          f.medals,
          f.days,
          r.survey ? (r.survey.study ? 'yes' : 'no') : '',
          scoreOf(r.progress.exam?.test.before) ?? '',
          scoreOf(r.progress.exam?.test.after) ?? '',
          r.progress.exam?.test.before?.form ?? '',
          susScore(r.survey) ?? '',
          ...SUS.map((_, i) => r.survey?.sus[i] ?? ''),
          ...BEFORE.map(([k]) => KNEW[r.survey?.[k]] ?? ''),
          ...OPEN.map(([k]) => r.survey?.[k] || ''),
          ...levels.flatMap((i) =>
            d[i] ? [(d[i].ms / 60000).toFixed(2), d[i].clean ? 'no' : 'yes'] : ['', ''],
          ),
          ...robots.flatMap((i) => {
            const s = r.solved.find((x) => x.id === i);
            return s ? [(s.ms / 1000).toFixed(0), s.clean ? 'no' : 'yes'] : ['', ''];
          }),
          ...['before', 'after'].flatMap((k) => {
            const t = r.progress.exam?.test[k];
            return Array.from({ length: TEST_SIZE }, (_, i) =>
              !t ? '' : t.said[i] === 0 ? 1 : t.said[i] < 0 ? 'unknown' : 0,
            );
          }),
          ...TASK_IDS.map((k) => {
            const t = r.progress.exam?.tasks[k];
            return t ? (t.ms / 60000).toFixed(2) : '';
          }),
        ];
      }),
    ];
    return `\ufeff${rows.map((r) => r.map(q).join(',')).join('\r\n')}\r\n`;
  }

  async function draw(r) {
    const all = await challenges();
    const { done, best, drills } = r.progress;
    const ids = Object.keys(done);
    const won = Object.entries(best).filter(([id]) => all.has(id));
    const fixed = Object.values(drills).reduce((n, d) => n + d.n, 0);
    const sign = {
      good: ['ok', 'Nothing in this file has been changed since it was saved.'],
      bad: ['bad', 'This file has been changed after it was saved. Do not trust it.'],
      none: ['none', 'This report has no signature, so nobody can tell if it was changed.'],
    }[r.signed];
    fill(
      out,
      h(
        'section',
        { class: 'wrap ver-head' },
        group.length > 1 &&
          h(
            'button',
            { type: 'button', class: 'mini', onclick: table },
            icon('left', 16),
            'Back to all reports',
          ),
        h('h2', {}, r.name),
        h('p', {}, `Saved on ${day(r.made, true)}${r.finger ? `. Number of the browser: ${r.finger}` : ''}`),
        h(
          'p',
          { class: `ver-sign ${sign[0]}` },
          icon(sign[0] === 'ok' ? 'check' : sign[0] === 'bad' ? 'x' : 'eye', 18),
          sign[1],
        ),
        h(
          'dl',
          { class: 'facts' },
          [
            [`${ids.length} of ${TRACKS.reduce((n, t) => n + t.parts.length, 0)}`, 'levels finished'],
            [`${ids.filter((i) => BOSSES.includes(i)).length} of ${BOSSES.length}`, 'boss levels'],
            [ids.filter((i) => done[i].clean).length, 'level without a hint', 'levels without a hint'],
            [won.filter(([, b]) => b.medal).length, 'challenge with a medal', 'challenges with a medal'],
            [fixed, 'broken robot repaired', 'broken robots repaired'],
            [r.progress.days.length, 'day of work', 'days of work'],
          ].map(([n, t, more]) =>
            h('div', {}, h('dt', {}, more && n !== 1 ? more : t), h('dd', {}, String(n))),
          ),
        ),
      ),
      r.progress.exercises &&
        h(
          'section',
          { class: 'wrap prose' },
          h('h2', {}, 'Exercises: whole systems'),
          h(
            'ul',
            {},
            Object.entries(r.progress.exercises).map(([k, e]) =>
              h(
                'li',
                {},
                `${EXERCISES[k][0]}: solved ${e.n === 1 ? 'once' : `${e.n} times`}, fastest in ${clock(e.best)}`,
              ),
            ),
          ),
        ),
      r.progress.papers &&
        h(
          'section',
          { class: 'wrap prose' },
          h('h2', {}, 'Exercises as in an exam, without help'),
          h(
            'ul',
            {},
            Object.entries(r.progress.papers).map(([k, e]) =>
              h('li', {}, `${EXERCISES[k][0]}, question ${e.no}: ${e.got} of ${e.of} in ${clock(e.ms)}`),
            ),
          ),
        ),
      r.progress.exam &&
        (Object.keys(r.progress.exam.tasks).length > 0 || Object.keys(r.progress.exam.test).length > 0) &&
        h(
          'section',
          { class: 'wrap prose' },
          h('h2', {}, 'Lab exam practice'),
          Object.keys(r.progress.exam.test).length > 0 &&
            h(
              'p',
              {},
              'Test of knowledge: ',
              ['before', 'after']
                .filter((k) => r.progress.exam.test[k])
                .map((k) => `${scoreOf(r.progress.exam.test[k])} of ${TEST_SIZE} ${k}`)
                .join(', '),
              '.',
            ),
          h(
            'ul',
            {},
            Object.entries(r.progress.exam.tasks).map(([k, t]) =>
              h('li', {}, `${TASKS[k][0]}, ${clock(t.ms)}${t.clean ? '' : ', with help'}`),
            ),
          ),
        ),
      won.length > 0 &&
        h(
          'section',
          { class: 'wrap ver-ch' },
          h('h2', {}, 'Challenges'),
          won.map(([id, b]) => row(all.get(id), b, r.work[id])),
        ),
      r.solved.length > 0 &&
        h(
          'section',
          { class: 'wrap' },
          h('h2', {}, 'Repaired robots'),
          h(
            'div',
            { class: 'ver-table' },
            h(
              'table',
              {},
              h(
                'thead',
                {},
                h(
                  'tr',
                  {},
                  ['What was broken', 'Number', 'Time', 'Hints', 'When', 'What was typed'].map((t) =>
                    h('th', { scope: 'col' }, t),
                  ),
                ),
              ),
              h(
                'tbody',
                {},
                r.solved
                  .slice()
                  .reverse()
                  .map((s) => {
                    const [, k, i] = s.id.split('-');
                    return h(
                      'tr',
                      {},
                      h('td', {}, FAULTS[k].title),
                      h('td', {}, h('a', { href: `#${s.id}` }, i)),
                      h('td', {}, clock(s.ms)),
                      h('td', {}, s.clean ? 'none' : 'used'),
                      h('td', {}, day(s.at, true)),
                      h(
                        'td',
                        {},
                        s.cmds.length
                          ? h(
                              'details',
                              {},
                              h('summary', {}, `${s.cmds.length} commands`),
                              h('pre', {}, s.cmds.join('\n')),
                            )
                          : '',
                      ),
                    );
                  }),
              ),
            ),
          ),
        ),
      r.survey &&
        h(
          'section',
          { class: 'wrap prose' },
          h('h2', {}, 'How it was'),
          h(
            'p',
            {},
            susScore(r.survey) === null
              ? 'Not all ten statements were answered.'
              : `Usability: ${susScore(r.survey)} of 100 points. `,
            r.survey.study
              ? 'The answers may be used in a study, without the name.'
              : 'The answers may not be used in a study.',
          ),
          OPEN.filter(([k]) => r.survey[k]).map(([k, t]) => h('p', {}, h('b', {}, t), ' ', r.survey[k])),
        ),
      ids.length > 0 &&
        h(
          'section',
          { class: 'wrap' },
          h('h2', {}, 'Levels'),
          TRACKS.map((t) => {
            const l = t.parts.map((_, i) => `${t.id}${i + 1}`).filter((i) => done[i]);
            return (
              l.length > 0 &&
              h(
                'details',
                { class: 'ver-track' },
                h('summary', {}, `${trackNo(t)}. ${t.name}: ${l.length} of ${t.parts.length}`),
                h(
                  'ul',
                  {},
                  l.map((i) =>
                    h(
                      'li',
                      {},
                      `${code(i)} ${titleOf(i)}, ${day(done[i].at)}, ${clock(done[i].ms)}${done[i].clean ? '' : ', with hints'}`,
                    ),
                  ),
                ),
              )
            );
          }),
        ),
    );
    out.scrollIntoView();
  }
  function row(c, b, w) {
    const say = h('div', { class: 'ver-say', role: 'status' });
    const go = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        onclick: async () => {
          if (running) {
            running.stop = true;
            return;
          }
          running = { stop: false };
          const me = running;
          fill(go, icon('stop', 17), 'Stop');
          const lines = [];
          const put = (text) => fill(say, lines, text && h('p', { class: 'ver-live' }, text));
          put('Loading Python…');
          try {
            const { replay } = await import('../core/replay.js');
            const def = await challenge(c.id);
            await replay(def, w, {
              stop: () => me.stop,
              on: (e) => {
                if (e.last) {
                  const l = e.last;
                  const what =
                    e.n === 1
                      ? 'With the same numbers as the author'
                      : `With ${['', '', 'new', 'other new'][e.n] || 'more new'} numbers`;
                  lines.push(
                    h(
                      'p',
                      { class: 'ver-run' },
                      medal(l.medal, 26),
                      h('span', {}, `${what}: `, h('b', {}, l.fail ? l.fail : show(c, l.score))),
                    ),
                  );
                  put('');
                } else put(`${e.n ? `Run ${e.n} of ${e.of}: ` : ''}${e.text || ''}`);
              },
            });
            put('');
          } catch (e) {
            put(`This did not work: ${e.message}`);
          }
          running = null;
          fill(go, icon('play', 17), 'Run it again');
        },
      },
      icon('play', 17),
      'Run it again',
    );
    return h(
      'article',
      { class: 'ver-row' },
      h(
        'div',
        { class: 'ver-top' },
        medal(b.medal, 44),
        h(
          'div',
          {},
          h('h3', {}, c.title),
          h(
            'p',
            {},
            `Reported: ${show(c, b.score)}${b.medal ? `, ${NAMES[b.medal]}` : ''}, on ${day(b.at)}. ${b.medal === 'gold' ? '' : `${MEDALS[0][0].toUpperCase()}${MEDALS[0].slice(1)} needs ${show(c, c.gold)}.`}`,
          ),
        ),
        w ? go : h('p', { class: 'fine' }, 'The program is not in the report.'),
      ),
      say,
      w &&
        h(
          'details',
          {},
          h('summary', {}, 'Read the program'),
          Object.entries(w.files)
            .filter(([p]) => !p.endsWith('/.bashrc'))
            .map(([p, v]) =>
              h(
                'div',
                { class: 'cmd filebox' },
                h('span', { class: 'cmd-t' }, p.replace('/home/kit/', '~/')),
                h(
                  'pre',
                  { tabindex: 0 },
                  h('code', { html: paint(LANG(p), typeof v === 'string' ? v : v.d) }),
                ),
              ),
            ),
        ),
    );
  }
  return () => {
    off?.();
    if (running) running.stop = true;
  };
}
