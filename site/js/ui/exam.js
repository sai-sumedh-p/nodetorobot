// Practice for a lab exam: a plan, programs to write from an empty file, code
// by heart, the questions of the viva, a test before and after, and one page
// for the last evening.
import { fill, h, icon, inline, md, paint, toast } from './dom.js';
import { CODES, TASKS, TASK_IDS, codeText, examTexts, gapped, sameCode } from '../content/exam.js';
import { PAIRS, orderOf } from '../content/knowledge.js';
import { cleanExam, dayOf, known, later, nextQuestions, parseViva, planFor, scoreOf } from '../core/exam.js';
import { describe, minutesFor, span } from './course.js';
import { CONCEPTS } from '../content/concepts.js';
import { code, titleOf } from '../content/levels.js';
import { store } from '../core/store.js';
import { anyQuestion } from '../content/exerciselist.js';
import { asset } from '../core/where.js';
import { pathOf } from '../core/routes.js';

const today = () => dayOf(new Date());
const mine = () => cleanExam(store.data.exam);
const nice = (d) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' });
let got = null;
export const vivaAll = () =>
  (got ??= fetch(asset('js/content/viva.md'))
    .then((r) => {
      if (!r.ok) throw new Error(`viva.md: ${r.status}`);
      return r.text();
    })
    .then(parseViva)
    .catch((e) => {
      got = null;
      throw e;
    }));
const HARD = ['', 'easy', 'medium', 'hard'];
const goTop = (el) => {
  el?.focus({ preventScroll: true });
  scrollTo(0, 0);
};

export async function exam(root, rest, title) {
  const [a, b] = rest.split('/');
  if (a === 'viva') {
    title?.('Questions of the viva');
    return viva(root);
  }
  if (a === 'sheet') {
    title?.('One page for the last evening');
    return sheet(root);
  }
  if (a === 'code' && CODES[b]) {
    title?.(`${CODES[b].t} by heart`);
    return byHeart(root, b);
  }
  if (a === 'before' || a === 'after') {
    title?.('How much do you know?');
    return test(root, a);
  }
  if (/^\d{4}-\d\d-\d\d$/.test(a)) {
    store.setExam({ plan: { hours: 3, linux: false, python: false, ...mine().plan, date: a } });
    history.replaceState(null, '', pathOf('#exam'));
  }
  const all = await vivaAll();
  const count = all.reduce((n, g) => n + g.items.length, 0);
  const plan = h('section', { class: 'ex-plan' });
  const tasks = h('div', { class: 'ex-tasks' });
  root.append(
    h(
      'div',
      { class: 'ex' },
      h(
        'header',
        { class: 'wrap ex-head' },
        h('h1', {}, 'Practise for your lab exam'),
        h(
          'p',
          { class: 'lede' },
          'Write the programs that are asked for again and again, from an empty file. Answer the questions of the viva. And know for each day what to do.',
        ),
      ),
      plan,
      h(
        'section',
        { class: 'wrap ex-part' },
        h('h2', { id: 'ex-write' }, 'Programs to write'),
        h(
          'p',
          { class: 'lede' },
          'Each one begins with an empty file, like in the exam. The page checks your work. If something is missing, it tells you the first thing to look at.',
        ),
        tasks,
        h('h3', {}, 'And the big questions?'),
        h(
          'p',
          { class: 'lede' },
          'Many exams ask for a whole system: three nodes that work together, a message type of your own, and a list of commands to prove it. The exercises are such questions, and there are as many as you want. You can also do them as in an exam: against the clock, and without help.',
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'a',
            { class: 'btn', href: `#exercise-${anyQuestion('three')}` },
            'Three nodes and a message of your own',
          ),
          h(
            'a',
            { class: 'btn', href: `#exercise-${anyQuestion('stop')}` },
            'Three nodes and an emergency stop',
          ),
          h('a', { class: 'btn ghost', href: '#exercises' }, 'All kinds'),
        ),
      ),
      ownList(),
      h(
        'section',
        { class: 'wrap ex-part' },
        h('h2', {}, 'The viva'),
        h(
          'p',
          { class: 'lede' },
          `${count} questions that are asked aloud, each with an answer of a few sentences. Say your answer first, then look.`,
        ),
        h('div', { class: 'row' }, h('a', { class: 'btn big', href: '#exam/viva' }, 'Ask me ten questions')),
        h(
          'div',
          { class: 'ex-groups' },
          all.map((g) =>
            h(
              'details',
              {},
              h('summary', {}, g.name, h('span', { class: 'fine' }, ` ${g.items.length} questions`)),
              g.items.map((q) =>
                h('div', { class: 'ex-qa' }, h('h3', {}, q.q), h('div', { class: 'prose', html: md(q.a) })),
              ),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'wrap ex-part ex-two' },
        h(
          'div',
          {},
          h('h2', {}, 'The evening before'),
          h(
            'p',
            {},
            'The commands, the shape of every program, and what to check if nothing works. Two sides to read or to print.',
          ),
          h('a', { class: 'btn', href: '#exam/sheet' }, 'Open the page'),
        ),
        h(
          'div',
          {},
          h('h2', {}, 'How much have you learned?'),
          h(
            'p',
            {},
            'Fifteen questions before you begin, and fifteen others about the same things at the end. Then you see it as a number.',
          ),
          h(
            'div',
            { class: 'row' },
            h('a', { class: 'btn', href: '#exam/before' }, 'The test before'),
            h('a', { class: 'btn ghost', href: '#exam/after' }, 'The test after'),
          ),
        ),
      ),
      labRoom(),
    ),
  );
  const draw = async () => {
    const d = mine();
    fill(
      tasks,
      TASK_IDS.map((id) => {
        const [t, goal, min, hard, before] = TASKS[id];
        const done = d.tasks[id];
        const codes = Object.keys(CODES).filter((c) => CODES[c].task === id);
        return h(
          'article',
          { class: `ex-task${done ? ' done' : ''}` },
          h(
            'div',
            {},
            h('h3', {}, h('a', { href: `#exam-${id}` }, t)),
            h('p', {}, goal),
            h(
              'p',
              { class: 'fine' },
              codes.length
                ? [
                    'First by heart: ',
                    codes.map((c, i) => [
                      i ? ', ' : '',
                      h(
                        'a',
                        { href: `#exam/code/${c}` },
                        CODES[c].t.toLowerCase(),
                        d.code[c] === 2 ? ' ✓' : '',
                      ),
                    ]),
                    '. ',
                  ]
                : '',
              'Levels that teach it: ',
              before.map((l, i) => [i ? ', ' : '', h('a', { href: `#${l}`, title: titleOf(l) }, code(l))]),
              '.',
            ),
          ),
          h(
            'div',
            { class: 'ex-side' },
            h(
              'span',
              {},
              done
                ? [icon('check', 18), done.clean ? ' Done without help' : ' Done']
                : `${min} minutes, ${HARD[hard]}`,
            ),
            h('a', { class: `btn${done ? ' ghost' : ''}`, href: `#exam-${id}` }, done ? 'Again' : 'Begin'),
          ),
        );
      }),
    );
    await drawPlan(plan, d.plan);
  };
  await draw();
  return store.on(() => {
    draw();
  });
}

// ---- the plan ----
async function drawPlan(box, p) {
  const date = h('input', {
    type: 'date',
    min: today(),
    value: p?.date || '',
    required: true,
    'aria-label': 'Day of the exam',
  });
  const hours = h(
    'select',
    { 'aria-label': 'Hours per day' },
    [1, 2, 3, 4, 5, 6, 8].map((n) =>
      h('option', { value: n, selected: n === (p?.hours || 3) }, `${n} ${n === 1 ? 'hour' : 'hours'}`),
    ),
  );
  const tick = (label, on) => {
    const i = h('input', { type: 'checkbox', checked: on });
    return [i, h('label', { class: 'tick' }, i, h('span', {}, label))];
  };
  const [linux, l1] = tick('I know the Linux terminal', !!p?.linux);
  const [python, l2] = tick('I can write small programs in Python', !!p?.python);
  const form = h(
    'form',
    {
      class: 'wrap ex-form',
      onsubmit: (e) => {
        e.preventDefault();
        if (!date.value) return;
        store.setExam({
          plan: {
            date: date.value,
            hours: Number(hours.value),
            linux: linux.checked,
            python: python.checked,
          },
        });
        requestAnimationFrame(() => box.scrollIntoView({ block: 'start' }));
      },
    },
    h('h2', {}, p ? 'Change your plan' : 'When is your exam?'),
    h('p', {}, 'You get a plan for every day until then. It takes the most common exam questions first.'),
    h(
      'div',
      { class: 'ex-fields' },
      h('label', { class: 'field' }, h('span', {}, 'The day of the exam'), date),
      h('label', { class: 'field' }, h('span', {}, 'Time you have for each day'), hours),
    ),
    l1,
    l2,
    h('button', { class: 'btn big', type: 'submit' }, p ? 'Make a new plan' : 'Make my plan'),
  );
  if (!p) {
    fill(box, form);
    return;
  }
  const now = new Date();
  const plan = planFor(
    { ...p, today: today(), restOfToday: Math.max(60, 23 * 60 - now.getHours() * 60 - now.getMinutes()) },
    minutesFor,
  );
  if (plan.left < 1) {
    fill(
      box,
      h(
        'div',
        { class: 'wrap ex-form' },
        h('h2', {}, plan.left === 0 ? 'Your exam is today' : 'Your exam is over'),
        h(
          'p',
          { class: 'lede' },
          plan.left === 0
            ? 'Nothing new today. Read the page for the last evening once more, and look at the part "At the computer in your lab" below.'
            : 'How did it go? The test afterwards shows what has stayed with you.',
        ),
        h(
          'div',
          { class: 'row' },
          h(
            'a',
            { class: 'btn big', href: plan.left === 0 ? '#exam/sheet' : '#exam/after' },
            plan.left === 0 ? 'Open the page' : 'Take the test',
          ),
          h(
            'button',
            { type: 'button', class: 'btn big ghost', onclick: () => store.setExam({ plan: null }) },
            'Another exam',
          ),
        ),
      ),
      null,
    );
    return;
  }
  const item = async (id) => {
    const x = await describe(id);
    return h(
      'li',
      {},
      h(
        'a',
        { class: `course-item${x.done ? ' done' : ''}`, href: x.href },
        h('span', { class: 'tick', 'aria-hidden': 'true' }, x.done ? icon('check', 17) : ''),
        h(
          'span',
          {},
          h('b', {}, x.title),
          h('small', {}, x.kind, x.done ? ', done' : `, about ${plan.cost(id)} minutes`),
        ),
      ),
    );
  };
  const part = async (x) =>
    h('div', { class: 'ex-block' }, h('h3', {}, x.t), h('ul', {}, await Promise.all(x.items.map(item))));
  const days = await Promise.all(
    plan.days.map(async (d, i) =>
      h(
        'section',
        { class: 'course-part' },
        h(
          'div',
          {},
          h(
            'h2',
            {},
            i === 0
              ? 'Today'
              : i === 1
                ? 'Tomorrow'
                : new Date(`${d.date}T12:00:00`).toLocaleDateString('en', { weekday: 'long' }),
          ),
          h('p', {}, `${nice(d.date)}, ${span(d.min)}`),
          i === plan.days.length - 1 && plan.days.length > 1
            ? h(
                'p',
                { class: 'fine' },
                'Nothing new on this day. For the rehearsal, set a clock to 45 minutes for each program, and use no hints.',
              )
            : null,
        ),
        h('div', {}, await Promise.all(d.parts.map(part))),
      ),
    ),
  );
  fill(
    box,
    h(
      'div',
      { class: 'wrap ex-days' },
      h(
        'h2',
        { class: 'ex-left' },
        plan.left === 1 ? 'Your exam is tomorrow' : `${plan.left} days until your exam`,
      ),
      h(
        'p',
        { class: 'lede' },
        `It is on ${nice(p.date)}. The times are for somebody to whom all of this is new. What you have done gets a tick by itself.`,
      ),
    ),
    h('div', { class: 'wrap course-parts' }, days),
    plan.spare.length
      ? h(
          'div',
          { class: 'wrap ex-spare' },
          h('h3', {}, 'If there is time left'),
          h(
            'p',
            {},
            `These did not fit into your plan: ${plan.spare.map((x) => x.t.toLowerCase()).join(', ')}. If one of them is on the list of your lab, do it before the others.`,
          ),
        )
      : null,
    h('details', { class: 'wrap ex-change' }, h('summary', {}, 'Change the plan'), form),
  );
}

// ---- the list of one's own lab ----
const FILLER =
  /^\s*(?:(?:experiment|exp|ex|lab|unit|module|task|practical|program|q(?:uestion)?)\b[\s.:#-]*)?[\d.)(:\s–-]*|^\s*[•*▪-]\s*/i;
function ownList() {
  const box = h('textarea', {
    rows: 5,
    'aria-label': 'The list of experiments from your lab',
    placeholder:
      'To write ROS talker-listener code in Python\nTo create a mobile robot base URDF model\nService and client: square of a number',
  });
  const out = h('div', { class: 'ex-found', 'aria-live': 'polite' });
  const run = async () => {
    const lines = box.value
      .split('\n')
      .map((l) =>
        l
          .replace(FILLER, '')
          .replace(/^to (?=\w)/i, '')
          .trim(),
      )
      .filter((l) => l.length > 3)
      .slice(0, 40);
    if (!lines.length) {
      fill(out, h('p', {}, 'Write or paste one experiment in each line.'));
      return;
    }
    fill(out, h('p', {}, 'Looking…'));
    const { search } = await import('./search.js');
    const kinds = new Set(['Exam program', 'Explanation', 'Tool', 'Challenge']);
    const rows = [];
    for (const l of lines) {
      const hits = (await search(l)).filter((x) => kinds.has(x.kind) || x.kind.startsWith('Level'));
      const first = hits.filter((x) => x.kind === 'Exam program').slice(0, 1);
      rows.push([l, [...first, ...hits.filter((x) => !first.includes(x))].slice(0, 4)]);
    }
    fill(
      out,
      h(
        'dl',
        {},
        rows.map(([l, hits]) => [
          h('dt', {}, l),
          h(
            'dd',
            {},
            hits.length
              ? hits.map((x) => h('a', { href: x.href }, h('b', {}, x.title), h('small', {}, x.kind)))
              : 'I have found nothing for this line. Ask your teacher what is meant, or try other words in the search.',
          ),
        ]),
      ),
    );
  };
  return h(
    'section',
    { class: 'wrap ex-part' },
    h('h2', {}, 'Your own list'),
    h(
      'p',
      { class: 'lede' },
      'Every college asks for something else. Paste the list of experiments from your lab, one in each line, and see where you can practise them here.',
    ),
    box,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: run }, 'Find them')),
    out,
  );
}

// ---- in the lab room ----
const VERSIONS = [
  [
    'Tell the terminal where ROS is',
    '`source /opt/ros/lyrical/setup.bash`',
    '`source /opt/ros/humble/setup.bash`, or `jazzy`',
  ],
  ['Position of the turtle', '`turtlesim_msgs/msg/Pose`', '`turtlesim/msg/Pose`'],
  ['A new turtle', '`turtlesim_msgs/srv/Spawn`', '`turtlesim/srv/Spawn`'],
  ['Pen, teleport, turn', '`turtlesim_msgs/...`', '`turtlesim/...`'],
  ['In Python', '`from turtlesim_msgs.msg import Pose`', '`from turtlesim.msg import Pose`'],
  [
    'Record a topic',
    '`ros2 bag record -o name --topics /topic`',
    'Humble: `ros2 bag record -o name /topic`. Jazzy knows both.',
  ],
  [
    'Show a URDF',
    '`... --ros-args -p robot_description:="$(cat my.urdf)"`',
    'the same, or only the name of the file',
  ],
];
const ROS1 = [
  ['Before everything else', 'nothing', '`roscore`, in a terminal of its own'],
  ['Start a program', '`ros2 run pkg program`', '`rosrun pkg program.py`'],
  ['Look at topics', '`ros2 topic list`, `echo`, `hz`', '`rostopic list`, `echo`, `hz`'],
  ['New package', '`ros2 pkg create`', '`catkin_create_pkg my_pkg rospy std_msgs`'],
  ['Build', '`colcon build`', '`catkin_make`'],
  ['Then', '`source install/setup.bash`', '`source devel/setup.bash`'],
  ['Launch', '`ros2 launch pkg x.launch.py`', '`roslaunch pkg x.launch`'],
  ['Library', '`import rclpy`', '`import rospy`'],
  [
    'Publisher',
    "`self.create_publisher(String, 'chatter', 10)`",
    "`rospy.Publisher('chatter', String, queue_size=10)`",
  ],
  [
    'Subscriber',
    "`self.create_subscription(String, 'chatter', cb, 10)`",
    "`rospy.Subscriber('chatter', String, cb)`",
  ],
  ['Again and again', 'a timer', '`rate = rospy.Rate(2)` and `rate.sleep()`'],
  ['Make a program known', 'a line in `setup.py`', '`chmod +x program.py`'],
];
const table = (head, rows) =>
  h(
    'div',
    { class: 'ex-table' },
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
        rows.map((r) =>
          h(
            'tr',
            {},
            r.map((c, i) => h(i ? 'td' : 'th', { html: inline(c), ...(i ? {} : { scope: 'row' }) })),
          ),
        ),
      ),
    ),
  );
function labRoom() {
  return h(
    'section',
    { class: 'wrap ex-part prose' },
    h('h2', { id: 'ex-lab' }, 'At the computer in your lab'),
    h('div', {
      html: md(
        'This site teaches **Lyrical**, the newest version. Your lab may have another one. Find out before the exam: `ls /opt/ros` shows the name.',
      ),
    }),
    h('h3', {}, 'Humble or Jazzy'),
    h('p', {}, 'Nearly everything is the same. This is different:'),
    table(['', 'Here', 'On Humble and Jazzy'], VERSIONS),
    h('h3', {}, 'Noetic, Melodic or Kinetic: that is ROS 1'),
    h('p', {}, 'Many colleges still use it. The ideas are the same, but the words are different:'),
    table(['', 'ROS 2', 'ROS 1'], ROS1),
    h('h3', {}, 'The first five minutes'),
    h('div', {
      html: md(
        '1. Open a terminal and type `printenv ROS_DISTRO`. If nothing comes, ROS is not sourced yet.\n2. Choose a number of your own: `export ROS_DOMAIN_ID=27`, in every terminal. All computers in the room are on one network. Without it, your turtle can move when somebody else sends commands.\n3. Make your workspace and your package **before** you write code, and build it once while it is empty. Then you know that everything around your program works.\n4. After every change: save, build, source, start again. In this order.\n5. If there is an error, read its **last** line first.\n6. `Node not found`, but the node runs? Type the command once more. The first `ros2` command after the start often comes too early.',
      ),
    }),
  );
}

// ---- code by heart ----
async function byHeart(root, id) {
  const c = CODES[id];
  const text = codeText(await examTexts(), id);
  const box = h('div', { class: 'wrap ex-heart' });
  root.append(box);
  const file = c.file || `${id}.py`;
  const play = (round) => {
    let helped = 0;
    const gaps = [];
    const say = h('p', { class: 'ex-say', role: 'status' });
    const pre = h(
      'pre',
      {},
      h(
        'code',
        {},
        gapped(text, c, round).map((p) =>
          p.gap === undefined
            ? h('span', { html: paint(file.endsWith('.py') ? 'py' : '', p.text) })
            : gap(p.gap),
        ),
      ),
    );
    function gap(want) {
      let tries = 0;
      const n = gaps.length + 1;
      const i = h('input', {
        type: 'text',
        class: 'blank',
        size: Math.max(4, want.length + 1),
        'aria-label': `Gap ${n}`,
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
      });
      const g = { i, ok: false };
      gaps.push(g);
      const look = () => {
        if (g.ok || !i.value.trim()) return;
        if (sameCode(i.value, want)) {
          g.ok = true;
          i.value = want;
          i.classList.remove('no');
          i.classList.add('ok');
          i.readOnly = true;
          if (gaps.every((x) => x.ok)) done();
        } else {
          tries++;
          i.classList.add('no');
          if (tries > 1) reveal(g);
        }
      };
      g.show = () => {
        g.ok = true;
        helped++;
        i.value = want;
        i.classList.remove('no');
        i.classList.add('shown');
        i.readOnly = true;
      };
      i.addEventListener('input', () => i.classList.remove('no'));
      i.addEventListener('change', look);
      i.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        look();
        if (g.ok) gaps.find((x) => !x.ok)?.i.focus();
      });
      return i;
    }
    const reveal = (g) => {
      g.show();
      if (gaps.every((x) => x.ok)) done();
    };
    const done = () => {
      const right = gaps.length - helped;
      if (right >= gaps.length * 0.6)
        store.setExam({ code: { [id]: Math.max(round, mine().code[id] || 0) } });
      fill(
        say,
        h('b', {}, `${right} of ${gaps.length} without help.`),
        ' ',
        right < gaps.length * 0.6
          ? 'Read the code once more from top to bottom, then try again.'
          : round === 1
            ? 'Now with more gaps.'
            : 'Now write all of it yourself.',
        h(
          'span',
          { class: 'row' },
          right < gaps.length * 0.6 || round === 2
            ? h('button', { type: 'button', class: 'btn ghost', onclick: () => play(round) }, 'Once more')
            : null,
          round === 1 && right >= gaps.length * 0.6
            ? h('button', { type: 'button', class: 'btn', onclick: () => play(2) }, 'Round 2')
            : null,
          round === 2
            ? h('a', { class: 'btn', href: `#exam-${c.task}` }, 'Write it from an empty file')
            : null,
        ),
      );
      say.scrollIntoView({ block: 'nearest' });
    };
    fill(
      box,
      h('p', { class: 'ex-back' }, h('a', { href: '#exam' }, 'Practise for your lab exam')),
      h('h1', { tabindex: -1 }, `${c.t} by heart`),
      h(
        'p',
        { class: 'lede' },
        round === 1
          ? 'Read the program. Then fill the gaps and press Enter. After two wrong tries you see the answer.'
          : 'Round 2: the same program, with more gaps.',
      ),
      h('p', { class: 'fine' }, `Round ${round} of 2, ${gaps.length} gaps, file `, h('code', {}, file)),
      h('div', { class: 'code ex-code' }, pre),
      say,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              for (const g of gaps) if (!g.ok) g.show();
              done();
            },
          },
          icon('eye', 17),
          'Show me the rest',
        ),
      ),
    );
    goTop(box.querySelector('h1'));
  };
  play(mine().code[id] ? 2 : 1);
  return null;
}

// ---- questions of the viva ----
async function viva(root) {
  const groups = await vivaAll();
  const all = groups.flatMap((g) => g.items);
  const box = h('div', { class: 'wrap quiz ex-viva' });
  root.append(box);
  let queue = [];
  let right = 0;
  let seen = new Set();
  let shown = false;
  const total = 10;
  const begin = () => {
    queue = nextQuestions(all, mine().viva, today(), total);
    right = 0;
    seen = new Set();
    ask();
  };
  const mark = (q, ok) => {
    const box2 = mine().viva[q.id]?.[0] || 0;
    const first = !seen.has(q.id);
    seen.add(q.id);
    const n = ok ? Math.min(5, (first ? box2 : 0) + (first ? 2 : 1)) : 0;
    store.setExam({ viva: { [q.id]: [n, later(n, today())] } });
    if (ok) {
      if (first) right++;
    } else queue.splice(Math.min(3, queue.length), 0, q);
    ask();
  };
  const ask = () => {
    const q = queue.shift();
    shown = false;
    if (!q) {
      end();
      return;
    }
    const answer = h(
      'div',
      { class: 'ex-answer', hidden: true, 'aria-live': 'polite' },
      h('div', { class: 'prose', html: md(q.a) }),
      q.more && CONCEPTS.has(q.more)
        ? h(
            'p',
            { class: 'fine' },
            'Read more: ',
            h(
              'a',
              { href: `#concepts/${q.more}`, target: '_blank', rel: 'noopener' },
              CONCEPTS.get(q.more).name,
            ),
          )
        : null,
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'btn big', onclick: () => mark(q, true) }, 'I knew it'),
        h('button', { type: 'button', class: 'btn big ghost', onclick: () => mark(q, false) }, 'Not yet'),
      ),
    );
    const show = h(
      'button',
      {
        type: 'button',
        class: 'btn big',
        onclick: () => {
          shown = true;
          answer.hidden = false;
          show.remove();
          answer.querySelector('button').focus({ preventScroll: true });
        },
      },
      'Show the answer',
    );
    fill(
      box,
      h('p', { class: 'ex-back' }, h('a', { href: '#exam' }, 'Practise for your lab exam')),
      h(
        'p',
        { class: 'quiz-no' },
        `${groups.find((g) => g.id === q.group).name}. ${seen.size} of ${total} done`,
      ),
      h(
        'div',
        { class: 'xp', 'aria-hidden': 'true' },
        h('i', { style: { width: `${(100 * Math.min(total, seen.size)) / total}%` } }),
      ),
      h('h1', { tabindex: -1 }, q.q),
      show,
      answer,
      h('p', { class: 'fine' }, 'Say your answer aloud before you look. That is the whole trick.'),
    );
    goTop(box.querySelector('h1'));
  };
  const end = () => {
    const v = mine().viva;
    const n = all.filter((q) => known(v, q.id)).length;
    fill(
      box,
      h('p', { class: 'ex-back' }, h('a', { href: '#exam' }, 'Practise for your lab exam')),
      h('h1', { tabindex: -1 }, `${right} of ${total} at the first try`),
      h(
        'p',
        { class: 'lede' },
        `You know ${n} of ${all.length} questions. The ones that were hard come back first.`,
      ),
      h(
        'div',
        {
          class: 'xp',
          role: 'progressbar',
          'aria-label': 'Questions you know',
          'aria-valuemin': 0,
          'aria-valuemax': all.length,
          'aria-valuenow': n,
        },
        h('i', { style: { width: `${(100 * n) / all.length}%` } }),
      ),
      h(
        'div',
        { class: 'row' },
        h('button', { type: 'button', class: 'btn big', onclick: begin }, 'Ten more'),
        h('a', { class: 'btn big ghost', href: '#exam' }, 'Back to the plan'),
      ),
    );
    goTop(box.querySelector('h1'));
  };
  begin();
  return null;
}

// ---- the test before and after ----
function test(root, which) {
  const box = h('div', { class: 'wrap quiz' });
  root.append(box);
  const other = which === 'before' ? 'after' : 'before';
  const back = h('p', { class: 'ex-back' }, h('a', { href: '#exam' }, 'Practise for your lab exam'));
  const begin = () => {
    // Which form comes first is decided by chance, so that a hard form does not always come at the same time.
    const form = mine().test[other]
      ? mine().test[other].form === 'a'
        ? 'b'
        : 'a'
      : crypto.getRandomValues(new Uint8Array(1))[0] % 2
        ? 'a'
        : 'b';
    const said = [];
    const t0 = Date.now();
    const ask = () => {
      const i = said.length;
      if (i === PAIRS.length) {
        store.setExam({
          test: { [which]: { form, said, at: new Date().toISOString(), ms: Date.now() - t0 } },
        });
        end();
        return;
      }
      const q = PAIRS[i][form];
      const [text, ...rest] = q[0].split('\n```');
      const pick = (n) => {
        said.push(n);
        ask();
      };
      fill(
        box,
        h('p', { class: 'quiz-no' }, `Question ${i + 1} of ${PAIRS.length}`),
        h(
          'div',
          { class: 'xp', 'aria-hidden': 'true' },
          h('i', { style: { width: `${(100 * i) / PAIRS.length}%` } }),
        ),
        h('h1', { tabindex: -1, html: inline(text) }),
        h('div', { class: 'prose', html: rest.length ? md(`\`\`\`${rest.join('\n```')}`) : '' }),
        h(
          'div',
          { class: 'quiz-a' },
          orderOf(q).map((n) =>
            h('button', { type: 'button', onclick: () => pick(n), html: inline(q[1][n]) }),
          ),
          h('button', { type: 'button', class: 'dunno', onclick: () => pick(-1) }, 'I do not know'),
        ),
        h(
          'p',
          { class: 'fine' },
          'Do not guess, and do not look anything up. Only then does the number mean something.',
        ),
      );
      goTop(box.querySelector('h1'));
    };
    ask();
  };
  const end = () => {
    const t = mine().test;
    const me = t[which];
    const n = scoreOf(me);
    const o = scoreOf(t[other]);
    const both = me && t[other];
    const num = (l, v) => h('div', { class: 'ex-num' }, h('b', {}, String(v)), h('span', {}, l));
    fill(
      box,
      back,
      h(
        'h1',
        { tabindex: -1 },
        which === 'before' && !both
          ? `${n} of ${PAIRS.length}. That is where you begin`
          : both
            ? `Before ${which === 'after' ? o : n}, after ${which === 'after' ? n : o}`
            : `${n} of ${PAIRS.length}`,
      ),
      both
        ? h(
            'div',
            { class: 'ex-nums' },
            num('before', which === 'after' ? o : n),
            num('after', which === 'after' ? n : o),
            num('questions', PAIRS.length),
          )
        : null,
      h(
        'p',
        { class: 'lede' },
        which === 'before' && !both
          ? 'A small number is fine: you have not learned it yet. You see the right answers after the second test, or the comparison would not be fair.'
          : both
            ? 'Both tests ask about the same fifteen things, with different questions.'
            : 'You did not take the test before, so there is nothing to compare it with.',
      ),
      h(
        'div',
        { class: 'row' },
        h('a', { class: 'btn big', href: '#exam' }, 'To the plan'),
        h('button', { type: 'button', class: 'btn big ghost', onclick: begin }, 'Take it again'),
      ),
      which === 'after' || both
        ? [
            h('h2', {}, 'The answers'),
            h(
              'ol',
              { class: 'quiz-end' },
              PAIRS.map((p, i) => {
                const x = t.after || me;
                const q = p[x.form];
                const ok = x.said[i] === 0;
                return h(
                  'li',
                  { class: ok ? 'ok' : '' },
                  h(
                    'span',
                    { class: 'tick', 'aria-label': ok ? 'Right' : 'Not right' },
                    icon(ok ? 'check' : 'x', 16),
                  ),
                  h(
                    'div',
                    {},
                    h('p', { html: inline(q[0].split('\n```')[0]) }),
                    h('p', { html: `<b>${inline(q[1][0])}</b> ${inline(q[2])}` }),
                    h('p', { class: 'fine' }, p.about),
                  ),
                );
              }),
            ),
          ]
        : null,
    );
    goTop(box.querySelector('h1'));
  };
  const had = mine().test[which];
  if (had) {
    end();
    return null;
  }
  fill(
    box,
    back,
    h('h1', { tabindex: -1 }, which === 'before' ? 'The test before you begin' : 'The test after learning'),
    h(
      'p',
      { class: 'lede' },
      which === 'before'
        ? 'Fifteen questions, about five minutes. If you know nothing about ROS 2, you will know hardly any answer, and that is right. At the end you get fifteen other questions about the same things.'
        : 'Fifteen questions about what you have learned. You see all the answers afterwards.',
    ),
    h(
      'p',
      {},
      'The result stays in this browser. Nobody sees it, unless you put it into your report yourself.',
    ),
    h('button', { type: 'button', class: 'btn big', onclick: begin }, 'Begin'),
  );
  return null;
}

// ---- one page for the last evening ----
const SAY = [
  ['See what runs', '`ros2 node list`, `ros2 node info /name`'],
  ['Topics', '`ros2 topic list -t`, `echo`, `hz`, `info -v`'],
  ['Send a message', '`ros2 topic pub -r 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.0}}"`'],
  ['Services', '`ros2 service list -t`, `ros2 service call /name type "{a: 1}"`'],
  ['Parameters', '`ros2 param list`, `get`, `set /node name 1.0`'],
  ['Actions', '`ros2 action list -t`, `send_goal /name type "{...}" --feedback`'],
  ['Fields of a type', '`ros2 interface show std_msgs/msg/String`'],
  [
    'Record and play',
    '`ros2 bag record -o name --topics /topic`, `ros2 bag info name`, `ros2 bag play name`',
  ],
  ['Picture of the graph', '`rqt_graph`'],
  ['New package', '`ros2 pkg create my_pkg --build-type ament_python --dependencies rclpy std_msgs`'],
  ['Build', '`cd ~/ros2_ws`, `colcon build`, `source install/setup.bash`'],
  ['Start', '`ros2 run my_pkg talker`, `ros2 launch my_pkg x.launch.py`'],
];
async function sheet(root) {
  const all = await examTexts();
  const show = (id) =>
    h(
      'section',
      {},
      h('h3', {}, CODES[id].t),
      h(
        'div',
        { class: 'code' },
        h(
          'pre',
          { tabindex: 0 },
          h('code', { html: paint('py', codeText(all, id).replace(/\n\n\nif __name__[\s\S]*$/, '\n')) }),
        ),
      ),
    );
  root.append(
    h(
      'div',
      { class: 'wrap ex-sheet' },
      h(
        'header',
        {},
        h('p', { class: 'ex-back' }, h('a', { href: '#exam' }, 'Practise for your lab exam')),
        h('h1', {}, 'ROS 2 for the last evening'),
        h('button', { type: 'button', class: 'btn', onclick: () => print() }, 'Print it'),
      ),
      h(
        'section',
        {},
        h('h2', {}, 'The steps of every task'),
        h('div', {
          class: 'prose',
          html: md(
            "1. `mkdir -p ~/ros2_ws/src`, `cd ~/ros2_ws/src`\n2. `ros2 pkg create my_pkg --build-type ament_python --dependencies rclpy std_msgs`\n3. Write the program in the **inner** folder: `my_pkg/my_pkg/talker.py`\n4. Add it to `setup.py`, in `console_scripts`: `'talker = my_pkg.talker:main',`\n5. `cd ~/ros2_ws`, `colcon build`, `source install/setup.bash`\n6. `ros2 run my_pkg talker`",
          ),
        }),
      ),
      h('section', {}, h('h2', {}, 'Commands'), table(['', ''], SAY)),
      h('h2', {}, 'The shape of the programs'),
      h('div', { class: 'ex-codes' }, ['talker', 'listener', 'add_server', 'add_client', 'twins'].map(show)),
      h(
        'section',
        {},
        h('h2', {}, 'If it does not work'),
        h('div', {
          class: 'prose',
          html: md(
            '- **command not found:** source ROS in this terminal.\n- **Package not found:** not built, or `source install/setup.bash` is missing in this terminal.\n- **No executable found:** the line in `setup.py` is missing, or it was not built since.\n- **The program ends at once:** `rclpy.spin(node)` is missing.\n- **No message arrives:** compare name and type on both sides with `ros2 topic info /name -v`.\n- **My change does nothing:** build again, and start the program again.\n- **It runs, but not in the way I want:** `self.get_logger().info(...)` shows what the program thinks.',
          ),
        }),
      ),
      h(
        'section',
        {},
        h('h2', {}, 'Five sentences for the viva'),
        h('div', {
          class: 'prose',
          html: md(
            '- A **node** is a program that does one job. Nodes talk through topics, services and actions.\n- A **topic** is a stream without an answer. A **service** is one question with one answer. An **action** is a long job with feedback, and it can be cancelled.\n- ROS 2 needs **no master**. Nodes find each other through DDS.\n- A **callback** is a function that ROS calls when something arrives. `spin()` waits for it.\n- `colcon build` builds the workspace, and `source install/setup.bash` tells the terminal about it.',
          ),
        }),
      ),
    ),
  );
  return null;
}
export { toast };
