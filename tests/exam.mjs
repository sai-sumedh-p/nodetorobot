// node tests/exam.mjs [task ids]   The practice for a lab exam: every task is
// solved with its own solution, cannot be passed by printing text, and the
// tutor finds the mistakes that beginners make.
import { readFile } from 'node:fs/promises';
import { play } from './play.mjs';
import {
  CODES,
  TASKS,
  TASK_IDS,
  asTask,
  codeText,
  gapped,
  parseExam,
  sameCode,
} from '../site/js/content/exam.js';
import { LEVELS } from '../site/js/content/levels.js';

const all = parseExam(await readFile(new URL('../site/js/content/exam.md', import.meta.url), 'utf8'));
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n     ${more}` : ''}`);
};
const want = process.argv.slice(2).filter((x) => TASKS[x]);
for (const id of want.length ? want : process.argv.some((x) => /^(mistakes|facts)/.test(x)) ? [] : TASK_IDS) {
  let r;
  try {
    const fake = {};
    r = await play(`exam-${id}`, asTask(all, id), { record: fake });
    if (!r.problems.length) {
      const again = await play(`exam-${id}`, asTask(all, id), { fake });
      r.problems = again.problems.map((x) => `when faking: ${x}`);
    }
  } catch (e) {
    r = { problems: [e.stack], secs: 0 };
  }
  check(
    `${id}: solved in ${r.secs.toFixed(0)} s of lab time`,
    !r.problems.length,
    r.problems.join('\n     '),
  );
}
// ---- typical mistakes ----
// Each one changes the solution in one place. The tutor has to name it.
const file = (name, f) => (seq) =>
  seq.map((x) => (x.put?.endsWith(`/${name}`) ? { ...x, text: f(x.text) } : x));
const rep = (name, a, b) =>
  file(name, (t) => {
    if (!t.includes(a)) throw new Error(`'${a}' is not in ${name}`);
    return t.replace(a, b);
  });
const cmd = (re, f) => (seq) => {
  let n = 0;
  const out = seq.flatMap((x) => {
    if (!x.c || !re.test(x.c)) return [x];
    n++;
    const y = f(x);
    return y === null ? [] : Array.isArray(y) ? y : [{ ...x, c: y }];
  });
  if (!n) throw new Error(`no command fits ${re}`);
  return out;
};
const T1 = (c) => ({ t: 1, c });
const upTo = (re) => (seq) => seq.slice(0, seq.findLastIndex((x) => x.c && re.test(x.c)) + 1);
const MISTAKES = [
  [
    'talker',
    'the package is for C++',
    (q) => cmd(/pkg create/, () => 'ros2 pkg create lab1')(q.filter((x) => !x.add)),
    /package for C\+\+/,
  ],
  ['talker', 'nothing added to setup.py', (q) => q.filter((x) => !x.add), /does not know `talker`/],
  [
    'talker',
    'a comma is missing in setup.py',
    (q) => q.map((x) => (x.add ? { ...x, to: x.to.replace("talker:main',", "talker:main'") } : x)),
    /comma is missing/,
  ],
  [
    'talker',
    'the file is in the outer folder',
    (q) => q.map((x) => (x.put?.endsWith('/talker.py') ? { ...x, put: '~/ros2_ws/src/lab1/talker.py' } : x)),
    /wrong folder/,
  ],
  ['talker', 'built inside src', cmd(/^cd ~\/ros2_ws$/, () => null), /built inside `src`/],
  ['talker', 'not built at all', (q) => cmd(/colcon build/, () => null)(q), /not built/],
  [
    'talker',
    'the terminal is not sourced',
    cmd(/^source/, () => null),
    /has stopped with an error[\s\S]*sourced/,
  ],
  ['talker', 'no spin()', rep('talker.py', 'rclpy.spin(Talker())', 'Talker()'), /rclpy\.spin/],
  ['talker', 'the topic is spelled wrong', rep('talker.py', "'chatter'", "'chater'"), /sends to `\/chater`/],
  [
    'talker',
    'the node has another name',
    rep('talker.py', "__init__('talker')", "__init__('minimal_publisher')"),
    /called `\/minimal_publisher`/,
  ],
  [
    'talker',
    'spaces at the start of a line are wrong',
    rep('talker.py', '        msg = String()', '      msg = String()'),
    /IndentationError/,
  ],
  [
    'talker',
    'the timer has no function',
    rep('talker.py', '        self.create_timer(0.5, self.tick)\n', ''),
    /nothing comes out/,
  ],
  [
    'talker',
    'every 2 seconds instead of twice a second',
    rep('talker.py', 'create_timer(0.5', 'create_timer(2.0'),
    /every 2\.00 seconds/,
  ],
  [
    'talker',
    'a number instead of a text',
    rep('talker.py', "f'Hello {self.n}'", 'self.n'),
    /has stopped with an error[\s\S]*(str|text)/,
  ],
  [
    'talker',
    'brackets after the callback',
    rep('listener.py', 'self.on_text, 10', 'self.on_text(), 10'),
    /has stopped with an error[\s\S]*TypeError/,
  ],
  [
    'talker',
    'changed, but not built again',
    (q) => [
      ...rep('talker.py', "'chatter'", "'chater'")(upTo(/run lab1 talker/)(q)),
      { wait: 800 },
      { edit: '~/ros2_ws/src/lab1/lab1/talker.py', from: "'chater'", to: "'chatter'" },
    ],
    /changed `talker\.py` since the last build/,
  ],
  [
    'talker',
    'built again, but the old program still runs',
    (q) => [
      ...rep('talker.py', "'chatter'", "'chater'")(upTo(/run lab1 talker/)(q)),
      { wait: 800 },
      { edit: '~/ros2_ws/src/lab1/lab1/talker.py', from: "'chater'", to: "'chatter'" },
      { t: 2, c: 'cd ~/ros2_ws && colcon build' },
    ],
    /still runs as it was before/,
  ],
  ['adder', 'the callback returns nothing', rep('add_server.py', '        return response\n', ''), /return/],
  [
    'adder',
    'the numbers stay text',
    rep('add_client.py', 'int(sys.argv[1])', 'sys.argv[1]'),
    /has stopped with an error/,
  ],
  ['circle', 'the radius is wrong', rep('circle.py', 'speed / 2.0', 'speed'), /radius of 1\.00/],
  [
    'circle',
    'the parameter is read only once',
    (q) => [
      ...rep(
        'circle.py',
        "        speed = self.get_parameter('speed').value\n",
        '',
      )(
        file('circle.py', (t) =>
          t
            .replace(
              "self.declare_parameter('speed', 1.0)",
              "self.speed = self.declare_parameter('speed', 1.0).value",
            )
            .replaceAll('= speed', '= self.speed'),
        )(q),
      ),
    ],
    /inside the timer/,
  ],
  [
    'square',
    'the corners are too small',
    rep('square.py', 'math.pi / 4', 'math.pi / 5'),
    /corner had 7\d degrees/,
  ],
  [
    'interface',
    'the file name has a small s',
    (q) =>
      q.map((x) =>
        x.put?.endsWith('/Square.srv') ? { ...x, put: x.put.replace('Square.srv', 'square.srv') } : x,
      ),
    /capital S/,
  ],
  [
    'interface',
    'nothing in CMakeLists.txt',
    file('CMakeLists.txt', (t) => t.replace(/rosidl_generate_interfaces[\s\S]*?\n\)\n/, '')),
    /does not build the type/,
  ],
  [
    'launch',
    'the launch file is not installed',
    (q) => q.filter((x) => !/glob\('launch/.test(x.add || '')),
    /does not install the launch file/,
  ],
  [
    'launch',
    'one topic has the wrong name',
    rep('twins.launch.py', "'/left/turtle1/pose'", "'/left/pose'"),
    /should be `\/left\/turtle1\/pose`/,
  ],
  [
    'base',
    'the wheels stand upright',
    file('base.urdf', (t) => t.replaceAll('      <origin rpy="1.5708 0 0"/>\n', '')),
    /does not lie like a wheel/,
  ],
];
const quick = (id, change) => {
  const d = asTask(all, id);
  const s = d.steps[0];
  return { ...d, steps: [{ ...s, patience: 3, seq: change(s.seq) }] };
};
const some = process.argv.find((x) => /^mistakes/.test(x));
if ((!want.length && !process.argv.includes('facts')) || some) {
  const [a, b] = (some?.split(':')[1] || '1/1').split('/').map(Number);
  for (const [id, name, change, re] of MISTAKES.filter((_, i) => i % b === a - 1)) {
    let said = null;
    try {
      await play(`exam-${id}`, quick(id, change), {
        after: (S) => {
          said = S.over ? 'the task counts as solved' : asTask(all, id).steps[0].look(S.ctx) || 'nothing';
        },
      });
    } catch (e) {
      said = e.stack;
    }
    check(`${id}, ${name}`, re.test(said), `the tutor says: ${said}`);
  }
}
if (!want.length && !some) {
  for (const [id, c] of Object.entries(CODES)) {
    let n = [];
    let why = '';
    try {
      const t = codeText(all, id);
      n = [1, 2].map((k) => {
        const p = gapped(t, c, k);
        if (p.map((x) => x.text ?? x.gap).join('') !== t)
          throw new Error('the pieces do not make the program');
        return p.filter((x) => x.gap).length;
      });
    } catch (e) {
      why = e.message;
    }
    check(`${c.t}: ${n.join(' and then ')} gaps`, !why && n[0] >= 4 && n[1] > n[0], why);
  }
  check(
    'a gap forgives quotes and spaces',
    sameCode('"chatter"', "'chatter'") &&
      sameCode('request,response', 'request, response') &&
      !sameCode('publish', 'publsh'),
  );
  for (const id of TASK_IDS) {
    const d = asTask(all, id);
    check(
      `${id}: has everything a task needs`,
      d.report &&
        d.debrief &&
        d.steps.length === 1 &&
        d.steps[0].hints.length >= 3 &&
        d.steps[0].look &&
        TASKS[id][4].every((l) => LEVELS[l]),
    );
  }
  // ---- the test before and after, the viva, the plan ----
  const { PAIRS, orderOf } = await import('../site/js/content/knowledge.js');
  const { TEST_SIZE } = await import('../site/js/content/examlist.js');
  const { cleanExam, mergeExam, nextQuestions, parseViva, planFor, scoreOf, later } =
    await import('../site/js/core/exam.js');
  const { CONCEPTS } = await import('../site/js/content/concepts.js');
  const { clean, merge } = await import('../site/js/core/merge.js');
  const { isItem } = await import('../site/js/core/course.js');
  check(
    'the test: every question has four different answers and a reason',
    PAIRS.length === TEST_SIZE &&
      PAIRS.every((p) =>
        ['a', 'b'].every((f) => p[f][1].length === 4 && new Set(p[f][1]).size === 4 && p[f][2]),
      ),
  );
  const places = PAIRS.flatMap((p) => ['a', 'b'].map((f) => orderOf(p[f]).indexOf(0)));
  check(
    'the right answer is not always in the same place',
    [0, 1, 2, 3].every((i) => places.filter((x) => x === i).length >= 4),
    places.join(' '),
  );
  const viva = parseViva(await readFile(new URL('../site/js/content/viva.md', import.meta.url), 'utf8'));
  const qs = viva.flatMap((g) => g.items);
  check(
    `the viva: ${qs.length} questions with answers, and every link leads somewhere`,
    qs.length > 70 &&
      new Set(qs.map((q) => q.id)).size === qs.length &&
      qs.every((q) => q.a.length > 40 && q.a.length < 460 && (!q.more || CONCEPTS.has(q.more))),
    qs
      .filter((q) => q.a.length <= 40 || q.a.length >= 460 || (q.more && !CONCEPTS.has(q.more)))
      .map((q) => `${q.id} ${q.a.length}`)
      .join(', '),
  );
  const v = {};
  for (const q of nextQuestions(qs, v, '2026-12-25')) v[q.id] = [0, '2026-12-25'];
  const second = nextQuestions(qs, v, '2026-12-25');
  check(
    'what somebody did not know comes back, together with new questions',
    second.filter((q) => v[q.id]).length === 5 &&
      second.length === 10 &&
      later(4, '2026-12-30') === '2027-01-03',
  );
  const min = (i) => LEVELS[i]?.[2] ?? 12;
  let wrong = '';
  for (let left = 1; left < 15; left++)
    for (const hours of [1, 3, 8])
      for (const k of [true, false]) {
        const d = new Date(Date.UTC(2026, 11, 25 + left)).toISOString().slice(0, 10);
        const p = planFor({ date: d, today: '2026-12-25', hours, linux: k, python: k }, min);
        const items = p.days.flatMap((x) => x.parts.flatMap((y) => y.items));
        if (
          p.days.length !== left ||
          p.days.at(-1).date >= d ||
          items.some((x) => !isItem(x)) ||
          !items.includes('exam/sheet')
        )
          wrong = `${left} days, ${hours} hours`;
        if (left > 1 && p.days.slice(0, -1).some((x) => x.min > hours * 60 * 1.1 + 45))
          wrong = `too full: ${left} days, ${hours} hours`;
      }
  check('the plan fits every number of days and hours', !wrong, wrong);
  check(
    'on the day of the exam there is no plan any more',
    planFor({ date: '2026-12-25', today: '2026-12-25', hours: 3 }, min).days.length === 0,
  );
  const t = (form, n, at) => ({ form, said: PAIRS.map((_, i) => (i < n ? 0 : -1)), at, ms: 1 });
  const m = merge(
    {
      exam: {
        tasks: { talker: { at: '2026-12-26', ms: 9e5, clean: false } },
        code: { talker: 1 },
        viva: { ros: [2, '2026-12-27'] },
        test: { before: t('a', 3, '2026-12-25T10:00') },
      },
    },
    {
      exam: {
        tasks: { talker: { at: '2026-12-27', ms: 5e5, clean: true }, nonsense: { ms: 1 } },
        code: { talker: 2 },
        viva: { ros: [4, '2026-12-29'] },
        test: { before: t('b', 9, '2026-12-26T10:00'), after: t('b', 12, '2026-12-29T10:00') },
      },
    },
  ).exam;
  check(
    'two devices become one, and nothing is lost',
    m.tasks.talker.clean &&
      m.tasks.talker.ms === 5e5 &&
      m.tasks.talker.at === '2026-12-26' &&
      m.code.talker === 2 &&
      m.viva.ros[0] === 4 &&
      scoreOf(m.test.before) === 3 &&
      scoreOf(m.test.after) === 12 &&
      !m.tasks.nonsense,
  );
  check(
    'nonsense from a file is left out',
    !clean({ exam: { tasks: 5, test: { before: { form: 'x' } }, viva: [1], plan: { date: 'soon' } } }).exam &&
      !cleanExam({ plan: { date: '2026-12-30', hours: -4 } }).plan.linux,
  );
}
console.log(bad ? `\n${bad} checks failed` : '\nall fine');
process.exit(bad ? 1 : 0);
