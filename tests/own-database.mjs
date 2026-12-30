import { randomUUID } from 'node:crypto';
import { examples } from '../site/js/content/exercises/assignment-examples.js';
export async function questions({ db, check, one, run, denied, teacher, other, manage }) {
  const a = randomUUID(),
    b = randomUUID();
  await db.query('insert into auth.users(id) values($1),($2)', [a, b]);
  const cid = await one(teacher, "select public.class_create('Orbit task')");
  const create = 'select public.class_save_question($1,$2)',
    get = 'select public.class_question($1,$2)',
    review = 'select public.class_review($1,$2,$3,$4,$5)';
  const keys = [];
  for (const q of examples) keys.push(await one(teacher, create, [cid, q]));
  const key = keys.at(-1);
  check('all examples saved as immutable questions', new Set(keys).size === 5);
  for (const patch of [
    { title: ' ' },
    { files: [{ path: '../secret', text: 'x' }] },
    { files: [{ path: '.bashrc', text: 'x' }] },
    { files: [{ path: 'test', text: 'x'.repeat(33000) }] },
    {
      files: [
        { path: 'a', text: '' },
        { path: 'a/b', text: '' },
      ],
    },
    { checks: [] },
    { checks: [{ kind: 'unknown' }] },
    { checks: [{ kind: 'node', node: '/bot', script: 'echo' }] },
    { checks: [{ kind: 'service', type: 'a/msg/B', field: 'x', expected: '0', service: '/q' }] },
    { checks: [{ kind: 'turn', target: 'robot', amount: -1 }] },
    { checks: [{ kind: 'move', target: 'turtle', amount: '3' }] },
    { checks: [{ kind: 'range', min: 2, max: 1, field: 'x', topic: '/foo' }] },
    { checks: [{ kind: 'node', node: '/x;' }] },
    {
      checks: [
        { kind: 'answer', prompt: 'why' },
        { kind: 'answer', prompt: 'what' },
      ],
    },
  ]) {
    await denied(
      'invalid assignment blocked',
      teacher,
      create,
      [cid, { ...examples[0], ...patch }],
      /Invalid assignment/,
    );
  }
  const invite = await one(teacher, 'select public.class_code($1)', [cid]);
  await run(teacher, 'select public.class_door($1,10,2)', [cid]);
  for (const [i, who] of [a, b].entries())
    await run(who, "select public.class_join($1,'Rover Star',$2)", [invite, 'Z' + i]);
  const session = "select public.class_session($1,'Questions',$2)";
  const foreign = await one(other, "select public.class_create('Other')");
  await denied(
    'cannot borrow a question from another class',
    other,
    session,
    [foreign, [key]],
    /unavailable/,
  );
  await manage(other, foreign, 'delete');
  await run(teacher, "select public.class_session($1,'Later',$2,now()+interval '1 day')", [cid, [keys[0]]]);
  await denied('future question private', a, get, [cid, keys[0]], /unavailable/);
  for (const who of [null, other, a]) {
    await denied('only owner can create', who, create, [cid, examples[0]], /permission denied|unavailable/);
    await denied('unassigned files private', who, get, [cid, key], /permission denied|unavailable/);
    await denied('no direct edits', who, 'delete from classroom.assignments');
  }
  const sid = await one(teacher, session, [cid, [key, keys[2]]]);
  const mid = (await one(a, 'select public.class_directory()')).requests[0].id;
  check(
    'approved student receives published question',
    (await one(a, get, [cid, key])).title === examples[4].title,
  );
  const batch = {
    mid,
    sid,
    item: key,
    done: true,
    seconds: 27,
    hints_used: 0,
    attempts: 1,
    expected_revision: 0,
    lines: [],
    source_text: '',
  };
  const send = async (data, who = a) =>
    (await one(who, 'select public.class_submit($1)', [JSON.stringify([{ ...batch, ...data }])]))[0];
  for (const answer of ['', ' ', 'z'.repeat(1001), false])
    check('short answer input validated', (await send({ answer })) === 'Invalid short answer');
  check(
    'ordinary task rejects answer',
    (await send({ answer: 'test', item: keys[2] })) === 'Invalid short answer',
  );
  check(
    'old RPC cannot bypass teacher mark',
    (
      await one(a, 'select public.class_result($1,$2,$3,true,4,0,1)', [mid, sid, key]).catch((e) => e.message)
    ).includes('Invalid short answer'),
  );
  const answer = '<b>test</b>';
  check('other student cannot submit for member', (await send({ answer }, b)) === 'Task unavailable');
  check('submitted', (await send({ answer })) === 'saved');
  const inspect = 'select public.class_inspect($1,$2,$3)';
  const args = [mid, sid, key];
  const result = await one(teacher, inspect, args);
  check(
    'manual hand-in waits for teacher',
    !!result.submitted_at && !result.finished_at && result.answer === answer && result.review === 'waiting',
  );
  check('other student cannot read answer', !(await one(b, inspect, args)));
  check('pending work locked', (await send({ answer: 'replace' })) === 'awaiting teacher');
  for (const who of [null, a, b, other])
    await denied(
      'only class owner may mark',
      who,
      review,
      [...args, 0, true],
      /permission denied|unavailable/,
    );
  await run(teacher, review, [...args, 0, false]);
  check('return for revision rejects stale send', (await send({ answer })) === 'stale revision');
  check('new submission', (await send({ answer, expected_revision: 1 })) === 'saved');
  await denied('stale approval refused', teacher, review, [...args, 0, true], /unavailable/);
  await run(teacher, review, [...args, 1, true]);
  check('server finishes accepted answer', !!(await one(a, inspect, args)).finished_at);
  const backup = await one(teacher, 'select public.class_backup($1)', [cid]);
  const copy = await one(teacher, 'select public.class_restore($1)', [backup]);
  check(
    'restored starter files and answer history',
    (await one(teacher, get, [copy, keys[1]])).files[0].text === examples[1].files[0].text &&
      (await one(teacher, 'select public.class_archive($1)', [copy]))[0].results[0].answer === answer,
  );
  for (const id of [copy, cid]) await manage(teacher, id, 'delete');
  check('questions removed with class', !(await db.query('select * from classroom.assignments')).rows.length);
}
