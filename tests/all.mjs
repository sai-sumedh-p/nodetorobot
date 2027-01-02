// npm test                          All tests, a few at a time, with a summary.
// node tests/all.mjs levels shell   Only the tests whose name begins so.
// JOBS=2 npm test                   Fewer at a time, for a small computer.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

// Name, file and arguments. The slow ones come first, so that they do not
// keep the others waiting at the end.
const T = (name, file, ...args) => ({ name, file: `tests/${file}.mjs`, args });
const ALL = [
  T('levels m', 'levels', 'm'),
  T('levels x', 'levels', 'x'),
  T('drills robots', 'drills', 'robots'),
  T('drills gazebo 1', 'drills', 'gazebo1'),
  T('drills gazebo 2', 'drills', 'gazebo2'),
  T('drills workspaces', 'drills', 'workspaces'),
  T('challenges 1', 'challenges', 'chaos', 'explore', 'courier'),
  T('challenges 2', 'challenges', 'race', 'stop', 'estimate', 'radio'),
  T('challenges 3', 'challenges', 'hunt', 'formation', 'balance', 'walk', 'pick'),
  T('levels f', 'levels', 'f'),
  T('levels g h', 'levels', 'g', 'h'),
  T('levels d e', 'levels', 'd', 'e'),
  T('levels b c', 'levels', 'b', 'c'),
  T('levels l p a', 'levels', 'l', 'p', 'a'),
  ...[
    'nodes topics',
    'services ownsrv',
    'ownmsg actions',
    'parameters launch',
    'frames urdf',
    'lifecycle composition',
    'callbacks qos',
    'testing gazebo',
    'navigation',
    'control',
    'perception',
    'bags cameras',
  ].map((g) => T(`whole way ${g}`, 'workflows', ...g.split(' '))),
  ...['auto', 'body', 'inside', 'own', 'work', 'talk'].map((g) => T(`concepts ${g}`, 'concepts', g)),
  T('cpp', 'cpp'),
  ...['commands', 'paused', 'robot', 'bridge', 'traps', 'server', 'maze'].map((g) =>
    T(`gazebo ${g}`, 'gazebo', g),
  ),
  T('gazebo answers', 'real/gazebo-compare'),
  T('sandbox', 'sandbox', 'rest'),
  T('sandbox Gazebo', 'sandbox', 'Gazebo'),
  T('sandbox A to B', 'sandbox', 'From'),
  T('report', 'report'),
  T('physics', 'physics'),
  T('robots in the lab', 'labrobots'),
  T('programs in the lab', 'labprograms'),
  T('project', 'project'),
  T('shell', 'shell'),
  T('git', 'git'),
  T('files', 'files'),
  T('messages', 'messages'),
  T('programs with mistakes', 'programs'),
  T('rclpy', 'rclpy'),
  T('xacro', 'xacro'),
  T('account', 'account'),
  T('feedback', 'feedback'),
  T('plays', 'plays'),
  T('course', 'course'),
  T('choose', 'choose'),
  T('tools', 'tools'),
  T('labs', 'labs'),
  T('again', 'again'),
  T('cheat sheet', 'cheatsheet'),
  T('search', 'search'),
  T('site', 'site'),
  { name: 'error pages', file: 'tools/error-sessions.mjs', args: ['--check'] },
  T('command pages', 'command-pages'),
  T('command options', 'command-options'),
  T('routes', 'routes'),
  T('visits', 'visits'),
  T('trackhome', 'trackhome'),
  T('robots', 'robots'),
  T('stand', 'stand'),
  T('download', 'download'),
  T('published sheet', 'cheatsheet'),
  T('lab sheets', 'lab-sheets'),
  T('sheet PDFs', 'sheet-pdf'),
  T('exam programs 1', 'exam', 'commands', 'talker', 'circle', 'adder', 'launch'),
  T('exam programs 2', 'exam', 'square', 'base', 'interface', 'fibonacci'),
  ...[1, 2, 3].map((i) => T(`beginners' mistakes ${i}`, 'exam', `mistakes:${i}/3`)),
  T('exam facts', 'exam', 'facts'),
  T('class review', 'class-review'),
  T('assignment checks', 'own-checks'),
  T('exercises 1', 'exercises', 'three'),
  T('exercises 2', 'exercises', 'report', 'inspect'),
  T('exercises 3', 'exercises', 'decide', 'hard'),
  T('exercises 4', 'exercises', 'stop', 'ask', 'job'),
  T('exercises 5', 'exercises', 'repair'),
  T('exercises in C++', 'cppexercises'),
  ...[1, 2, 3].map((i) => T(`mistakes in exercises ${i}`, 'exercises', `mistakes:${i}/3`)),
  T('exercises as in an exam', 'exercises', 'exam'),
  T('node maker py', 'nodemaker', 'py'),
  T('node maker cpp', 'nodemaker', 'cpp'),
  T('node maker words', 'nodemaker', 'words'),
  { name: 'build', file: 'tools/build.mjs', args: [] },
];
const want = process.argv.slice(2);
const jobs = ALL.filter((t) => !want.length || want.some((w) => t.name.startsWith(w)));
if (!jobs.length) {
  console.log(`No test has such a name. There are: ${ALL.map((t) => t.name).join(', ')}`);
  process.exit(1);
}
const slots = Math.max(1, Number(process.env.JOBS) || Math.min(4, Math.floor(availableParallelism() / 2)));
const root = fileURLToPath(new URL('..', import.meta.url));
const t0 = Date.now();
const bad = [];
const queue = [...jobs];
const wide = Math.max(...jobs.map((t) => t.name.length));

const run = (t) =>
  new Promise((done) => {
    const start = Date.now();
    let out = '';
    const p = spawn(process.execPath, [t.file, ...t.args], {
      cwd: root,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    for (const s of [p.stdout, p.stderr])
      s.setEncoding('utf8').on('data', (x) => {
        out += x;
      });
    p.on('close', (code) => {
      const last =
        out
          .trim()
          .split('\n')
          .filter((l) => !/ExperimentalWarning|--trace-warnings/.test(l))
          .at(-1) || '';
      console.log(
        `${code === 0 ? 'ok  ' : 'FAIL'} ${t.name.padEnd(wide)} ${String(Math.round((Date.now() - start) / 1000)).padStart(4)} s   ${last.trim().slice(0, 110)}`,
      );
      if (code !== 0) bad.push({ ...t, out });
      done();
    });
  });
await Promise.all(
  Array.from({ length: slots }, async () => {
    while (queue.length) await run(queue.shift());
  }),
);
for (const t of bad)
  console.log(
    `\n---- ${t.name}: node ${t.file} ${t.args.join(' ')}\n${t.out.trim().split('\n').slice(-60).join('\n')}`,
  );
console.log(
  `\n${jobs.length - bad.length} of ${jobs.length} passed in ${Math.round((Date.now() - t0) / 1000)} s, ${slots} at a time.${want.length ? '' : ' Not included: tests/database.mjs, which needs another package. Its first lines say how to run it.'}`,
);
process.exit(bad.length ? 1 : 0);
