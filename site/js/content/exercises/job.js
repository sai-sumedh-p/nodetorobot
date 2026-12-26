// An action with a type of our own: a job that takes time, tells how far it is, and can be cancelled.
import { alive, first, gap } from '../tutor.js';
import { F, program } from './code.js';
import { bare, build, code, key, makePackages, start, writePrograms, writeTypes } from './common.js';
import { dependsGap, dependsOk, typeGap, typeOk } from './watch.js';

export const ROBOTS = [
  {
    id: 'garden',
    title: 'The robot that waters plants',
    story:
      'A robot waters the plants in a school garden, one after the other. The gardener wants to see how far along it is. If it begins to rain, the job has to stop.',
    action: 'WaterPlants',
    path: 'water',
    server: 'water_server',
    goal: 'plants',
    done: 'watered',
    extra: ['float32', 'litres', 0.5, 'how many litres of water it took: 0.5 for each plant'],
    one: 'plant',
    many: 'plants',
  },
  {
    id: 'library',
    title: 'The robot in the library',
    story:
      'At night, a robot drives through a library and counts books, shelf by shelf. In the morning, the librarian wants to know the number. If somebody comes in, the robot has to stop and make room.',
    action: 'CountShelves',
    path: 'count',
    server: 'count_server',
    goal: 'shelves',
    done: 'counted',
    extra: ['int32', 'books', 30, 'how many books it has found: 30 on each shelf'],
    one: 'shelf',
    many: 'shelves',
  },
  {
    id: 'shipyard',
    title: 'The robot that paints ships',
    story:
      'A robot paints the side of a ship, metre by metre. That takes hours, so somebody wants to see how far along it is. If the paint runs out, the job has to stop.',
    action: 'PaintHull',
    path: 'paint',
    server: 'paint_server',
    goal: 'metres',
    done: 'painted',
    extra: ['float32', 'litres', 0.2, 'how many litres of paint it took: 0.2 for each metre'],
    one: 'metre',
    many: 'metres',
  },
  {
    id: 'loading',
    title: 'The robot that loads a truck',
    story:
      'A robot arm lifts boxes onto a truck. The office wants to see when the truck can leave. If the truck is full, the job has to stop.',
    action: 'LoadBoxes',
    path: 'load',
    server: 'load_server',
    goal: 'boxes',
    done: 'loaded',
    extra: ['float32', 'weight_kg', 12.5, 'how heavy the load is: 12.5 kg for each box'],
    one: 'box',
    many: 'boxes',
  },
];

export function job({ pick, r }) {
  const c = pick(ROBOTS);
  const [kind, extra, each, words] = c.extra;
  const most = r.pick([12, 15, 20]);
  const seconds = r.pick([0.4, 0.5, 0.6]);
  const n = r.pick([4, 5, 6]);
  const x = {
    c,
    ws: `~/${c.id}_ws`,
    pkg: `${c.id}_control`,
    faces: `${c.id}_interfaces`,
    file: `action/${c.action}.action`,
    lines: [`int32 ${c.goal}`, '---', `int32 ${c.done}`, `${kind} ${extra}`, '---', 'int32 done'],
    deps: [],
    kind: 'action',
  };
  const { ws, pkg, faces } = x;
  x.uses = ['rclpy', faces];
  const name = `/${c.id}/${c.path}`;
  const type = `${faces}/action/${c.action}`;
  const has = { ws, both: true };
  const send = (k, more = '') => `ros2 action send_goal ${name} ${type} "{${c.goal}: ${k}}"${more}`;
  const total = (k) => (Number.isInteger(each) ? k * each : Math.round(k * each * 100) / 100);
  /** Follows every goal from the beginning to the end, whoever has sent it. */
  const listen = (s) => {
    const goals = (s.s.goals = new Map());
    s.g.on('action', (e) => {
      if (e.server.name !== name) return;
      const g = goals.get(e.id) || goals.set(e.id, { news: [], at: [], server: e.server }).get(e.id);
      if (e.goal) g.want = Number(e.goal[c.goal]);
      if (e.phase === 'feedback') {
        g.news.push(Number(e.feedback?.done));
        g.at.push(s.now);
      } else if (e.phase === 'result') Object.assign(g, { status: e.status, result: e.result });
      else g.accepted = e.phase === 'accepted';
    });
  };
  const goals = (s) => [...(s.s.goals || new Map()).values()];
  /** What is wrong with a goal that has ended, or null. */
  const wrong = (g) => {
    const did = Number(g.result?.[c.done]);
    if (g.status === 6)
      return 'The goal ended with ABORTED. The server has to call `goal.succeed()` before it returns.';
    if (g.status === 4 && did !== g.want)
      return `The goal was ${g.want}, and \`${c.done}\` in the result is ${did || 0}.`;
    if (Math.abs(Number(g.result?.[extra]) - did * each) > 0.01)
      return `For ${did} ${did === 1 ? c.one : c.many}, \`${extra}\` should be ${total(did)}. Your result says ${g.result?.[extra]}.`;
    if (g.status === 4 && g.news.join() !== Array.from({ length: g.want }, (_, i) => i + 1).join())
      return g.news.length
        ? `The feedback for ${g.want} ${c.many} should be ${Array.from({ length: g.want }, (_, i) => i + 1).join(', ')}. Yours was ${g.news.slice(0, 8).join(', ')}.`
        : `No feedback arrived on the way. Call \`goal.publish_feedback(...)\` after every ${c.one}.`;
    const ms = g.at.length > 2 ? (g.at.at(-1) - g.at[0]) / (g.at.length - 1) : null;
    if (g.status === 4 && ms !== null && Math.abs(ms / 1000 - seconds) > 0.15)
      return `One ${c.one} takes ${(ms / 1000).toFixed(1)} seconds. The question asks for ${seconds}.`;
    return null;
  };
  const offered = (s) =>
    [...(s.g.actions.get(name)?.servers || [])].find((e) => e.node.fq === `/${c.server}` && e.type === type);
  const sent = (s, re) =>
    s.progs({ all: true }).some((e) => /^ros2 action send_goal\b/.test(e.line) && re.test(e.line));
  const finished = (s) => goals(s).filter((g) => g.status === 4);
  const checks = {
    news: (s) => finished(s).some((g) => g.want >= 3 && !wrong(g)) && sent(s, /(-f|--feedback)\b/),
    refused: (s) =>
      goals(s).some((g) => g.accepted === false && g.want < 1) &&
      goals(s).some((g) => g.accepted === false && g.want > most),
    cancelled: (s) =>
      goals(s).some(
        (g) =>
          g.status === 5 &&
          Number(g.result?.[c.done]) < g.want &&
          // Whoever looks at the request before the last feedback has counted one more.
          [0, 1].includes(Number(g.result?.[c.done]) - (g.news.at(-1) || 0)) &&
          !wrong(g),
      ),
  };
  return {
    title: c.title,
    terms: 2,
    views: ['files', 'log'],
    report: `${c.story} Write the program for this job, in the workspace \`${ws}\`. There is no real robot: let the program sleep in place of the work.

The package \`${faces}\` defines the action type \`${c.action}\`:

${code('', x.lines.join('\n'))}

The package \`${pkg}\` has one node, \`${c.server}\`. It offers the action \`${name}\`:

- Every ${c.one} takes ${seconds} seconds. After each one, the server sends feedback with the number of ${c.many} so far.
- The result says how many ${c.many} are done, and ${words}.
- A goal below 1 or above ${most} is refused.
- If the goal is cancelled, the server stops after the ${c.one} that it is working on. The result then says what was done until then.`,
    setup: bare,
    steps: [
      {
        t: 'Build the server',
        md: 'You begin with an empty home folder. First write a server that finishes a goal. Then add the feedback, the rules for bad goals, and finally cancelling.',
        begin: listen,
        goals: [
          `ROS knows the type \`${type}\``,
          `\`${c.server}\` offers \`${name}\``,
          `You have sent a goal with \`--feedback\`. Feedback came after every ${c.one}, and the result was right`,
          `You have sent a goal of 0 and a goal of ${most + 1}, and the server refused both`,
          'You have cancelled a goal with Ctrl+C. The server stopped early, and the result says what was done',
          `\`package.xml\` of \`${pkg}\` names every package that your program uses`,
        ],
        checks: [
          { ok: (s) => typeOk(s, x) },
          { ok: (s) => !!offered(s) },
          { ok: checks.news },
          { ok: checks.refused },
          { ok: checks.cancelled },
          { ok: (s) => dependsOk(s, pkg) && !!offered(s) },
        ],
        look: (s) =>
          first(
            () => typeGap(s, x),
            () => gap(s, pkg, [c.server], has),
            () => alive(s, pkg, c.server),
            () => {
              if (offered(s)) return null;
              const e = [...s.g.actions.values()]
                .flatMap((a) => [...a.servers])
                .find((q) => q.node.fq === `/${c.server}`);
              return !e
                ? `\`${c.server}\` runs, but it offers no action. That is \`ActionServer(self, ${c.action}, '${name}', self.work)\`.`
                : e.name !== name
                  ? `The action is called \`${e.name}\`. The question asks for \`${name}\`.`
                  : `The action has the type \`${e.type}\`. The question asks for \`${type}\`.`;
            },
            () => {
              // Only what the program does that runs now, and not an older version of it.
              const now = goals(s).filter((g) => g.status && g.server.alive);
              return now.map(wrong).findLast(Boolean) || null;
            },
            () =>
              checks.news(s) ? null : `The server is ready. Send it a goal: \`${send(n, ' --feedback')}\`.`,
            () => {
              if (checks.refused(s)) return null;
              const bad = goals(s).find((g) => g.accepted && (g.want < 1 || g.want > most));
              return bad
                ? `The server has accepted a goal of ${bad.want}. It needs a \`goal_callback\` that returns \`GoalResponse.REJECT\` for such numbers.`
                : `Now send it nonsense, and see that it refuses: \`${send(0)}\`, and then ${most + 1} instead of 0.`;
            },
            () => {
              if (checks.cancelled(s)) return null;
              return s.saw(/Failed to cancel goal/, { all: true })
                ? 'The server did not accept the cancelling. It needs a `cancel_callback` that returns `CancelResponse.ACCEPT`. While `time.sleep` runs, a second thread has to listen: `rclpy.spin(node, executor=MultiThreadedExecutor())`.'
                : `Now cancel a goal: send \`${send(most)}\`, and press Ctrl+C in that terminal after two seconds. The server has to look at \`goal.is_cancel_requested\` after every ${c.one}, and to call \`goal.canceled()\`.`;
            },
            () => dependsGap(s, pkg),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `Two packages, made in \`${ws}/src\`: \`ros2 pkg create ${faces} --build-type ament_cmake\`, and \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          `The file \`${x.file}\` has three parts with three dashes between them: goal, result, feedback. In this order.`,
          `\`from rclpy.action import ActionServer, CancelResponse, GoalResponse\`. The function that works gets \`goal\`. The number is in \`goal.request.${c.goal}\`.`,
          `After every ${c.one}: \`goal.publish_feedback(${c.action}.Feedback(done=...))\`. At the end: \`goal.succeed()\`, then \`return ${c.action}.Result(...)\`.`,
          'Cancelling needs a second thread, because the first one sleeps: `rclpy.spin(node, executor=MultiThreadedExecutor())`. It also needs a `cancel_callback` that returns `CancelResponse.ACCEPT`.',
        ],
        seq: [
          ...makePackages(x),
          ...writeTypes(x, { [x.file]: `${x.lines.join('\n')}\n` }),
          ...writePrograms(x, {
            [c.server]: program({
              name: c.server,
              imports: [
                'import time',
                `from ${faces}.action import ${c.action}`,
                'from rclpy.action import ActionServer, CancelResponse, GoalResponse',
                'from rclpy.executors import MultiThreadedExecutor',
              ],
              init: [
                'self.server = ActionServer(',
                '    self,',
                `    ${c.action},`,
                `    '${name}',`,
                '    execute_callback=self.work,',
                '    goal_callback=self.on_goal,',
                '    cancel_callback=self.on_cancel,',
                ')',
              ],
              methods: [
                [
                  'on_goal(self, request)',
                  [
                    `if 1 <= request.${c.goal} <= ${most}:`,
                    '    return GoalResponse.ACCEPT',
                    'return GoalResponse.REJECT',
                  ],
                ],
                ['on_cancel(self, goal)', ['return CancelResponse.ACCEPT']],
                [
                  'work(self, goal)',
                  [
                    'done = 0',
                    `while done < goal.request.${c.goal} and not goal.is_cancel_requested:`,
                    `    time.sleep(${F(seconds)})`,
                    '    done += 1',
                    `    goal.publish_feedback(${c.action}.Feedback(done=done))`,
                    'if goal.is_cancel_requested:',
                    '    goal.canceled()',
                    'else:',
                    '    goal.succeed()',
                    `return ${c.action}.Result(${c.done}=done, ${extra}=done * ${each})`,
                  ],
                ],
              ],
              main: `def main():\n    rclpy.init()\n    rclpy.spin(${c.server
                .split('_')
                .map((w) => w[0].toUpperCase() + w.slice(1))
                .join('')}(), executor=MultiThreadedExecutor())`,
            }),
          }),
          ...build(x),
          key(1, `ros2 interface show ${type}`),
          ...start(x, [c.server]),
          key(2, `source ${ws}/install/setup.bash`),
          key(2, send(n, ' --feedback')),
          key(2, send(0)),
          key(2, send(most + 1)),
          key(2, send(most, ' --feedback')),
          { wait: 2300 },
          { stop: 2 },
          { wait: 1500 },
        ],
      },
    ],
    debrief: `**Which three parts does an action have?** The goal at the start, feedback on the way, and one result at the end.

**Why not a service?** A service gives no sign of life until it is finished, and nobody can cancel it.

**Why does cancelling need a second thread?** \`time.sleep\` holds the thread that runs your function. With a single thread, the request to cancel would wait until the job is done.

**Does cancelling stop the robot by itself?** No. It is only a request. Your function has to look at \`goal.is_cancel_requested\`, stop the motors, and call \`goal.canceled()\`.

**Where are actions used on real robots?** To drive to a place with Nav2, to move an arm with MoveIt 2, to dock and to charge.`,
  };
}
