// Plays a level the way a learner would, using its own solution, and reports
// whether each step waits for the work and then accepts it.
import { readFile } from 'node:fs/promises';
import { Lab, pythonHost } from './lab.mjs';
import { createMachine } from '../site/js/engine/index.js';
import { settle } from '../site/js/engine/sched.js';
import { Session } from '../site/js/core/session.js';
import { combine, parseLessons } from '../site/js/content/parse.js';
import { DirectLink, PyClient } from '../site/js/py/client.js';
import { attachCpp } from './cpphost.mjs';

export async function loadLevel(id) {
  const r = id[0];
  const text = parseLessons(await readFile(new URL(`../site/js/content/${r}.md`, import.meta.url), 'utf8'))[
    id
  ];
  const logic = (await import(`../site/js/content/${r}.js`)).default[id];
  if (!text || !logic) throw new Error(`missing ${text ? 'logic' : 'text'} for ${id}`);
  return combine(text, logic);
}

/**
 * lost: before every step, each terminal goes to another folder, as a curious learner does. The Run
 * buttons have to find the way back.
 */
export async function play(
  id,
  def,
  { log = false, fake = null, record = null, after = null, lost = false, hold = false } = {},
) {
  const host = def.py ? await pythonHost() : null;
  const problems = [];
  const faults = [];
  const told = [];
  let epoch = 1798087304204;
  const S = new Session({
    id,
    def,
    makeSys: (o) => {
      const sys = createMachine({ epoch: (epoch += 7e6), ...o });
      if (host) sys.py = new PyClient(sys, new DirectLink(host));
      if (def.cpp) attachCpp(sys);
      sys.on('fault', (e) => faults.push(e.stack || e.message));
      return sys;
    },
  });
  S.on('tell', (t) => told.push(t));
  S.on('checkerror', (e) => faults.push(`check failed: ${e.stack}`));
  S.hold = hold; // as in an exam, before the work is handed in
  await S.start();
  const run = async (ms) => {
    for (let t = 0; t < ms; t += 40) {
      await S.sys.sched.run(40);
      if (t % 160 === 0) {
        if (S.tick()) return true;
      }
    }
    return false;
  };
  const shown = {};
  S.on('step', (i) => {
    shown[i] = S.ttys.flatMap((t) => t.log.slice(-4).map((e) => e.out.slice(-6000)));
  });
  const term = async (n) => {
    while (S.ttys.length < n) await S.addTerm();
    return S.ttys[n - 1];
  };
  for (let i = 0; i < def.steps.length; i++) {
    const step = def.steps[i];
    const at = S.at;
    if (at !== i) {
      problems.push(`step ${i + 1} '${step.t}' passed before its work was done`);
      continue;
    }
    if (log) console.log(`  ${i + 1}. ${step.t}`);
    if (step.ask) {
      if (step.ask.ok < 0) problems.push(`step ${i + 1} has no right answer`);
      if (!step.ask.why) problems.push(`step ${i + 1} has no explanation`);
      const wrong = step.ask.ok === 0 ? 1 : 0;
      if (S.answer(wrong)) problems.push(`step ${i + 1} accepts a wrong answer`);
      S.answer(step.ask.ok);
      continue;
    }
    if (step.sheet) {
      // Every answer has to be found with the command that the hint names.
      const t = await term(1);
      const say = async (c) => {
        t.submit(c);
        await settle(30);
        for (let k = 0; k < 120 && t.busy; k++) await run(100);
        return t.log.at(-1).out.replace(/\x1b\[[0-9;]*m/g, '');
      };
      for (const [k, x] of step.sheet.entries()) {
        if (x.ok && (S.write(k, 'nothing') || S.write(k, '-1')))
          problems.push(`question ${k + 1} accepts anything`);
        if (x.ok && !x.hint.includes('`'))
          if (!x.choice) problems.push(`question ${k + 1} has no command in its hint`);
        const out = await say(x.how);
        if (!(x.seen instanceof RegExp ? x.seen.test(out) : out.includes(x.seen)))
          problems.push(
            `question ${k + 1} '${x.q}': '${x.how}' does not show the answer:\n${out.slice(0, 900)}`,
          );
        if (x.ok && !S.write(k, x.a)) problems.push(`question ${k + 1} does not accept '${x.a}'`);
      }
      await run(600);
      if (S.at === i)
        problems.push(
          `the sheet is not finished: ${step.sheet.map((x, k) => (S.sheet.get(k)?.right ? '' : k + 1)).filter(Boolean)}`,
        );
      continue;
    }
    if (step.table) {
      const right = Object.fromEntries(
        step.table.topics.map(({ topic, type, sends, gets }) => [
          topic,
          {
            type,
            ...Object.fromEntries(sends.map((n) => [n, 'sends'])),
            ...Object.fromEntries(gets.map((n) => [n, 'receives'])),
          },
        ]),
      );
      if (!S.fill({}).length) problems.push(`step ${i + 1} accepts an empty table`);
      if (S.at === i && S.fill(right).length) problems.push(`step ${i + 1} does not accept the right table`);
      continue;
    }
    if (!step.check && !step.checks) {
      problems.push(`step ${i + 1} '${step.t}' has nothing to check`);
      S.advance();
      continue;
    }
    if (step.checks && step.checks.length !== step.goals.length)
      problems.push(`step ${i + 1}: ${step.checks.length} checks but ${step.goals.length} goals`);
    await run(step.checks ? 1500 : 900);
    if (S.at !== i) {
      problems.push(`step ${i + 1} '${step.t}' passes without doing anything`);
      continue;
    }
    for (const k of (step.checks && S.passed) || [])
      problems.push(`goal ${k + 1} '${step.goals[k]}' is reached without doing anything`);
    if (fake) {
      // Print the right commands and the right output, without doing the work.
      const before = new Set(S.passed || []);
      const t = await S.sys.newTty({ cols: 200 });
      await t.boot();
      S.sys.fs.put('/tmp/fake.txt', fake[i] || '');
      for (const line of [
        'cat /tmp/fake.txt',
        'echo "$(cat /tmp/fake.txt)"',
        'grep "" /tmp/fake.txt',
        ...step.seq.filter((a) => a.c).map((a) => `echo '${a.c.replace(/'/g, "'\\''")}'`),
      ]) {
        t.submit(line);
        await settle(20);
        await run(260);
        if (S.at !== i) break;
      }
      if (S.at !== i) {
        problems.push(`step ${i + 1} '${step.t}' can be passed by printing text`);
        continue;
      }
      for (const k of S.passed || [])
        if (!before.has(k)) problems.push(`step ${i + 1}, goal ${k + 1} can be reached by printing text`);
      t.hangup();
    }
    if (lost)
      for (const t of S.ttys)
        if (!t.busy && !t.stack.length) {
          t.submit('cd /tmp');
          await settle(20);
          await run(120);
        }
    const acts = [...step.seq];
    const last = [];
    for (const a of acts) {
      if (S.at !== i) break;
      if (a.wait) await run(a.wait);
      else if (a.stop) {
        (await term(a.stop)).interrupt();
        await run(300);
      } else if (a.open) await term(a.open);
      else if (a.put) {
        S.sys.fs.put(a.put.replace('~', S.sys.fs.home), a.text);
      } else if (a.edit) {
        const p = a.edit.replace('~', S.sys.fs.home);
        const old = S.sys.fs.read(p);
        if (!old.includes(a.from)) problems.push(`step ${i + 1}: '${a.from}' is not in ${a.edit}`);
        S.sys.fs.write(p, old.replace(a.from, a.to));
      } else if (a.keys) {
        const t = await term(a.t);
        for (const k of a.keys) {
          t.input(k);
          await run(60);
        }
      } else if (a.act) await step.acts[a.act](S.ctx);
      else if (a.c) {
        const t = await term(a.t);
        for (let k = 0; k < 200 && t.busy; k++) await run(100);
        if (t.busy) {
          problems.push(`step ${i + 1}: terminal ${a.t} was still busy with '${t.title}'`);
          break;
        }
        const way = S.wayTo(a, t);
        if (way && !lost && !(a.t > (def.terms || 1)))
          problems.push(
            `step ${i + 1}: '${a.c}' is meant for ${way.slice(3)}, but the terminal is in ${t.shell.cwd}`,
          );
        if (way) {
          t.submit(way);
          await settle(20);
          await run(60);
        }
        t.submit(a.c);
        await settle(30);
        last.push(t);
        const after = acts[acts.indexOf(a) + 1];
        for (let k = 0; k < (after?.stop || after?.wait ? 5 : 25) && t.busy; k++) await run(100);
      }
    }
    // C++ runs in real time, so a slow computer gets some of it.
    if (S.at === i)
      for (let k = 0; k < (step.patience || 60) && S.at === i; k++) {
        await run(500);
        if (def.cpp && S.at === i)
          await new Promise((r) => {
            setTimeout(r, 60);
          });
      }
    if (S.at === i) {
      problems.push(
        `step ${i + 1} '${step.t}' never passed${told.length ? ` (told: ${told.slice(-2).join(' | ')})` : ''}${step.checks ? `; done: ${[...(S.passed || [])].map((x) => x + 1).join(', ') || 'none'} of ${step.checks.length}` : ''}\n${S.ttys.map((t, n) => `      t${n + 1}: ${(t.log.at(-1)?.line || '').slice(0, 90)} -> ${(t.log.at(-1)?.out || '').slice(-420).replace(/\n/g, '\n        ')}`).join('\n')}`,
      );
      break;
    }
  }
  if (after) await after(S);
  if (!S.over && !problems.length) problems.push('the level did not finish');
  if (record)
    def.steps.forEach((s, i) => {
      record[i] = [
        s.seq
          .filter((a) => a.c)
          .map((a) => a.c)
          .join('\n'),
        ...(shown[i] || []),
      ].join('\n');
    });
  const secs = S.sys.sched.now / 1000;
  S.dispose();
  return { id, problems: [...problems, ...new Set(faults)], secs };
}
export { Lab };
