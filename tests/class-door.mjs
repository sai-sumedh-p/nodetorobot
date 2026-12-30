import { randomUUID } from 'node:crypto';
export async function testAdmission({ db, check, one, denied, teacher, other, manage }) {
  const users = Array.from({ length: 140 }, () => randomUUID());
  await db.query('insert into auth.users(id) select unnest($1::uuid[])', [users]);
  const door = 'select public.class_door($1,$2,$3)',
    accept = 'select public.class_accept($1,$2)';
  const state = (cid, m = null, n = null) => one(teacher, door, [cid, m, n]);
  const paste = (cid, text) => one(teacher, 'select public.class_approve_list($1,$2)', [cid, text]);
  const join = (cidCode, i, roll = 'R' + i, learner = 'Star   A. Rover ' + i) =>
    one(users[i], 'select public.class_join($1,$2,$3)', [cidCode, learner, roll]);
  const make = async (domain = null) => {
    const cid = await one(teacher, "select public.class_create('Orbit',6,$1)", [domain]);
    return [cid, await one(teacher, 'select public.class_code($1)', [cid])];
  };
  const ids = (cid) => one(teacher, accept, [cid, null]);
  const [a, code] = await make();
  for (const person of [null, users[0], other]) {
    await denied('only owner can open', person, door, [a, 10, 60], /permission denied|unavailable/);
    await denied('only owner sees bulk requests', person, accept, [a, null], /permission denied|unavailable/);
    await denied(
      'only owner can accept all',
      person,
      accept,
      [a, [randomUUID()]],
      /permission denied|unavailable/,
    );
  }
  for (const [mins, n] of [
    [9, 1],
    [10, 0],
    [30, 161],
    [null, 60],
    [20, null],
  ])
    await denied('server checks duration and places', teacher, door, [a, mins, n], /Choose/);
  for (const mins of [10, 20, 30]) {
    const result = await state(a, mins, 60);
    check(
      'server returns ' + mins + ' minute countdown',
      result.seconds <= 60 * mins && result.seconds > 60 * mins - 3,
    );
  }
  await paste(a, Array.from({ length: 60 }, (_, i) => 'r' + i + ',rover ' + i + ' a STAR.').join('\n'));
  check('paste cancels open door', (await state(a)).seconds === 0);
  await denied('cannot bypass list by opening', teacher, door, [a, 10, 1], /Clear/);
  const burst = async (code, offset, label) => {
    const start = performance.now();
    const replies = [];
    for (let i = offset; i < offset + 60; i++) replies.push(await join(code, i));
    const elapsed = Math.ceil(performance.now() - start);
    check(
      label + ' 60 joins in ' + elapsed + ' ms',
      elapsed < 60000 && replies.every((x) => x === 'approved'),
    );
  };
  await burst(code, 0, 'roster, mixed case, dots, reordered names, extra spaces');
  check('unknown roll waits', (await join(code, 120)) === 'waiting');
  check('list blocks accept all for missing rolls', !(await ids(a)).length);
  const [b, second] = await make();
  await state(b, 10, 60);
  await burst(second, 60, 'open door');
  check('exhausted door waits', (await join(second, 120)) === 'waiting' && (await state(b)).seconds === 0);
  await state(b, 30, 2);
  check(
    'repeat does not use a place',
    (await join(second, 61)) === 'approved' && (await state(b)).places === 2,
  );
  check(
    'duplicate roll waits without consuming a place',
    (await join(second, 121, 'R60')) === 'waiting' && (await state(b)).places === 2,
  );
  await state(b, 0);
  check('immediate close enforced', (await join(second, 122)) === 'waiting');
  await state(b, 20, 1);
  await db.query("update public.classes set door_until=now()-interval '1 second' where id=$1", [b]);
  check('server expiry enforced', (await join(second, 123)) === 'waiting' && (await state(b)).seconds === 0);
  const snapshot = await ids(b);
  await join(second, 124);
  const approved = await one(teacher, accept, [b, snapshot]);
  check(
    'only displayed requests approved, conflict excluded',
    approved.length === 3 && (await ids(b)).length === 1,
  );
  await manage(teacher, b, 'remove', approved[0]);
  check(
    'teacher can undo admission by removal',
    !(await one(teacher, 'select count(*)::int from public.class_members where id=$1', [approved[0]])),
  );
  const [c, restricted] = await make('orbit.example.invalid');
  await state(c, 10, 2);
  const identity = { email: 'bot@wrong.example.invalid', hd: 'wrong.example.invalid', email_verified: true };
  await db.query("insert into auth.identities values($1,'google',$2)", [users[130], identity]);
  check(
    'wrong Google domain blocked, door unchanged',
    (await join(restricted, 130)) === 'verified Google account required' && (await state(c)).places === 2,
  );
  await paste(c, 'R130,Star A Rover 130');
  check('list cannot bypass domain', (await join(restricted, 130)) === 'verified Google account required');
  await manage(teacher, c, 'clear roster');
  await db.query('update auth.identities set identity_data=$2 where user_id=$1', [
    users[130],
    { ...identity, email: 'bot@orbit.example.invalid', hd: 'orbit.example.invalid' },
  ]);
  await join(restricted, 130);
  const pending = await ids(c);
  await db.query('delete from auth.identities where user_id=$1', [users[130]]);
  check(
    'accept all rechecks Google identity',
    pending.length === 1 && !(await one(teacher, accept, [c, pending])).length,
  );
  const [d, full] = await make();
  await state(d, 10, 10);
  await db.query(
    `with u as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,160) returning id)
    insert into public.class_members(class_id,account_id,roll,full_name) select $1,id,'S'||row_number() over(),'Test Orbit' from u`,
    [d],
  );
  check(
    '160-member class refuses even with live timer',
    (await join(full, 135)) === 'class full' && (await state(d)).seconds === 0,
  );
  const [e, free] = await make();
  for (const person of [null, users[0], other])
    await denied(
      'only owner can keep a class open',
      person,
      door,
      [e, -1, null],
      /permission denied|unavailable/,
    );
  const open = await state(e, -1);
  check('class stays open', open.always && !open.seconds && !open.listed);
  await burst(free, 60, 'open class');
  check(
    'an open class has no countdown of places',
    (await state(e)).always && (await state(e)).available === 100,
  );
  check('a taken roll waits in an open class', (await join(free, 136, 'R60')) === 'waiting');
  await paste(e, 'Z1,Orbit Finch');
  check('a list ends the open door', !(await state(e)).always && (await join(free, 137)) === 'waiting');
  await denied('list must go before opening', teacher, door, [e, -1, null], /Clear/);
  await manage(teacher, e, 'clear roster');
  check('clearing the list does not open the class', !(await state(e)).always);
  await state(e, -1);
  await state(e, 0);
  check('closing the open door', !(await state(e)).always && (await join(free, 138)) === 'waiting');
  await state(e, -1);
  await manage(teacher, e, 'close');
  check('a closed class is not open', (await join(free, 139)) === 'wrong code');
  const [g, college] = await make('orbit.example.invalid');
  await state(g, -1);
  check(
    'college rule holds in an open class',
    (await join(college, 131)) === 'verified Google account required',
  );
  for (const id of [a, b, c, d, e, g]) await manage(teacher, id, 'delete');
}
