// node tests/nodemaker.mjs [py|cpp|words]   The node maker: what it writes can be built, runs, and answers.
// Every step is done as its page says it, in the simulator.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { COMMON, HZ, KINDS, define, make, types } from '../site/js/content/nodemaker.js';

// Node 24 needs a flag for C++ programs.
if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status ?? 1,
  );
let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${name}  ${more}`);
};
const P = (kind, more = {}) => ({ ...KINDS[kind], kind, ...more });
const want = process.argv[2];

/** Goes through all steps, and returns what the terminals said. */
async function follow(L, made) {
  const T = [await L.term({ cols: 140 }), await L.term({ cols: 140 })];
  const home = L.sys.fs.home;
  const out = [];
  for (const step of made.steps)
    for (const x of step.items) {
      if (x.c) {
        const t = T[x.t - 1];
        const runs = x.c.startsWith('ros2 run');
        const o = await L.run(t, x.c, runs ? 1500 : 9000);
        out.push([x.c, o, t.log.at(-1).code]);
        if (t.busy && !runs) await L.stop(t);
      } else if (x.put) L.sys.fs.put(x.put.replace('~', home), x.text);
      else {
        const p = x.edit.replace('~', home);
        const t = L.sys.fs.read(p);
        if (!t.includes(x.from)) throw new Error(`${x.edit} has no ${x.from}`);
        L.sys.fs.write(
          p,
          t.replace(x.from, () => x.to),
        );
      }
    }
  await L.wait(2600);
  const last = await L.stop(T[0]);
  return { out, last };
}
async function works(name, spec, expect = []) {
  const made = make(spec);
  if (made.problems.length) {
    check(name, false, JSON.stringify(made.problems));
    return;
  }
  const L = await Lab.withPython();
  if (spec.lang === 'cpp') attachCpp(L.sys);
  let r;
  try {
    r = await follow(L, made);
  } catch (e) {
    check(name, false, e.stack);
    return;
  }
  const all = r.out.map(([c, o]) => `$ ${c}\n${o}`).join('\n');
  const fault = /Traceback \(most|Failed {3}<<<|error:|warning:|Unable to|Unknown|not found/.exec(
    `${all}\n${r.last.split('KeyboardInterrupt')[0].replace(/Traceback[^]*$/, '')}`,
  );
  check(`${name}: no error`, !fault, `${fault?.[0]}\n${all.slice(-2500)}\n${r.last.slice(0, 1500)}`);
  const long = made.text.split('\n').find((l) => l.length > (spec.lang === 'cpp' ? 100 : 99));
  check(`${name}: no line is too long`, !long, long);
  for (const e of [`/${spec.node}`, ...expect])
    check(
      `${name}: shows ${e}`,
      e instanceof RegExp ? e.test(all + r.last) : (all + r.last).includes(e),
      `${all.slice(-1800)}\n${r.last.slice(0, 900)}`,
    );
  for (const p of L.faults) check(`${name}: the simulator`, false, p.stack);
  for (const p of [...L.sys.procs.values()]) p.signal('SIGKILL');
}
const node = { pkg: 'my_package', node: 'my_node' };
const ALL = (lang) => [
  ['the first one', { lang, ...node, parts: [P('pub')] }, ['Sent on /status: Hello 1', 'data: Hello']],
  [
    'speed as a parameter',
    {
      lang,
      ...node,
      parts: [P('param'), P('pub', { name: '/cmd_vel', type: 'geometry_msgs/msg/Twist', hz: 10 })],
    },
    ['linear.x 0.5', /(Double|Integer) value is: 0\.5/],
  ],
  ['listens', { lang, ...node, parts: [P('sub')] }, ['Got from /chatter: Hello']],
  ['answers', { lang, ...node, parts: [P('srv')] }, [/sum=5/]],
  [
    'two services',
    {
      lang,
      ...node,
      parts: [
        P('srv', { name: '/robot/stop', type: 'std_srvs/srv/Trigger' }),
        P('srv', { name: '/robot/lamp', type: 'std_srvs/srv/SetBool' }),
      ],
    },
    [/success=True, message='Done'/],
  ],
  ['asks itself', { lang, ...node, parts: [P('srv'), P('cli')] }, ['Answer: ']],
  ['works on a goal', { lang, ...node, parts: [P('act')] }, ['SUCCEEDED', /Feedback:/]],
  ['sends itself a goal', { lang, ...node, parts: [P('act'), P('goal')] }, [/Result: |It worked/]],
  [
    'everything at once',
    {
      lang,
      pkg: 'big_package',
      node: 'octopus',
      parts: [
        P('pub'),
        P('sub', { name: '/status' }),
        P('param'),
        P('param', { name: 'robot_name', value: 'kit' }),
        P('param', { name: 'tries', value: '3' }),
        P('param', { name: 'loud', value: 'true' }),
        P('srv'),
        P('act'),
      ],
    },
    ['Got from /status', /tries is 3/],
  ],
];
if (!want || want === 'py') {
  for (const [name, spec, e] of ALL('py')) await works(`py, ${name}`, spec, e);
  // Every type that the page offers, sent and received by the same node.
  for (let i = 0; i < COMMON.msg.length; i += 6) {
    const l = COMMON.msg.slice(i, i + 6);
    await works(
      `py, ${l.map((t) => t.split('/')[2]).join(' ')}`,
      {
        lang: 'py',
        ...node,
        parts: l.flatMap((type, k) => [
          P('pub', { type, name: `/t${k}/x`, hz: HZ[k % 3] }),
          P('sub', { type, name: `/t${k}/x` }),
        ]),
      },
      l.map((_, k) => `Got from /t${k}/x`),
    );
  }
  check(
    "a type of one's own is understood",
    define('my_interfaces/msg/RobotState', 'string name\ngeometry_msgs/Point position\nfloat64 speed') ===
      null,
  );
  check(
    'and so is a service',
    define('my_interfaces/srv/GoTo', 'float64 x\nfloat64 y\n---\nbool accepted') === null,
  );
  await works(
    "py, types of one's own",
    {
      lang: 'py',
      ...node,
      own: [
        {
          type: 'my_interfaces/msg/RobotState',
          text: 'string name\ngeometry_msgs/Point position\nfloat64 speed',
        },
        { type: 'my_interfaces/srv/GoTo', text: 'float64 x\nfloat64 y\n---\nbool accepted' },
      ],
      parts: [
        P('pub', { name: '/state', type: 'my_interfaces/msg/RobotState' }),
        P('srv', { name: '/go_to', type: 'my_interfaces/srv/GoTo' }),
      ],
    },
    ['name: name', /accepted=True/],
  );
}
if (!want || want === 'cpp') for (const [name, spec, e] of ALL('cpp')) await works(`cpp, ${name}`, spec, e);
if (!want || want === 'words') {
  const says = (spec, re) => {
    const l = make(spec).problems;
    check(
      `a mistake is explained: ${re}`,
      l.length && re.test(l.map((x) => x.text).join(' ')),
      JSON.stringify(l),
    );
  };
  says({ lang: 'py', pkg: 'My-Package', node: 'a', parts: [P('pub')] }, /begins with a small letter/);
  says({ lang: 'py', pkg: 'same', node: 'same', parts: [P('pub')] }, /another name than the package/);
  says({ lang: 'py', ...node, parts: [] }, /at least one thing/);
  says({ lang: 'py', ...node, parts: [P('pub', { type: 'std_msgs/String' })] }, /no type `std_msgs\/String`/);
  says({ lang: 'py', ...node, parts: [P('pub', { name: '/2/x' })] }, /No part of it begins with a digit/);
  says({ lang: 'py', ...node, parts: [P('pub'), P('pub')] }, /twice/);
  check(
    'a mistake in a type is explained',
    /capital|pattern|line|no type/i.test(define('my_interfaces/msg/Bad', 'strin name')) &&
      /no type/.test(define('my_interfaces/msg/Bad', 'geometry_msgs/Pointt p')),
  );
  // Every piece of every program has a word about it, and no word speaks of something that is not there.
  for (const lang of ['py', 'cpp'])
    for (const [name, spec] of ALL(lang))
      for (const c of make(spec).program)
        check(
          `${lang}, ${name}: every part is explained`,
          c.note && c.note.length > 15 && /[.?]$/.test(c.note),
          c.code.slice(0, 80),
        );
  for (const [k, l] of Object.entries(COMMON))
    for (const t of l) check(`${t} exists`, types().has(t) && t.split('/')[1] === k);
}
console.log(bad ? `${bad} of ${n} failed` : `${n} checks: what the node maker writes can be built and runs`);
process.exit(bad ? 1 : 0);
