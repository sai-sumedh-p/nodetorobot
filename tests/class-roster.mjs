import { randomUUID } from 'node:crypto';

export async function checkRoster({ db, check, run, one, denied, as, teacher, other, manage }) {
  const [a, b, c, d, e] = Array.from({ length: 5 }, () => randomUUID());
  for (const id of [a, b, c, d, e]) await db.query('insert into auth.users(id) values($1)', [id]);
  const make = "select public.class_create('Roster lab',6,$1)";
  await denied('invalid domain rejected', teacher, make, ['*.example.invalid'], /check constraint/);
  const cid = await one(teacher, make, ['LAB.example.invalid']);
  const sid = await one(teacher, "select public.class_session($1,'Quiz',array['read/intro'])", [cid]);
  const code = await one(teacher, 'select public.class_code($1)', [cid]);
  await denied(
    'restricted classes cannot create username signup links',
    teacher,
    'select public.class_link($1,80)',
    [cid],
    /Google/,
  );
  const domain = 'lab.example.invalid';
  const valid = { email: 'rover@' + domain, email_verified: true, custom_claims: { hd: domain } };
  const identity = async (id, provider = 'google', overrides = {}) => {
    await db.query('delete from auth.identities where user_id=$1', [id]);
    await db.query('insert into auth.identities values($1,$2,$3)', [
      id,
      provider,
      { ...valid, email: id + '@' + domain, ...overrides },
    ]);
  };
  const join = 'select public.class_join($1,$2,$3)';
  const apply = (id, n, r) => one(id, join, [code, n, r]);
  const fake = await as(a, join, [code, 'Lunar Rover', 'R1'], {
    user_metadata: { ...valid, provider: 'google' },
  });
  check(
    'profile email and provider metadata cannot grant entry',
    fake.rows?.[0]?.class_join === 'verified Google account required',
  );
  await denied(
    'student cannot forge linked identity',
    a,
    "insert into auth.identities values($1,'google',$2)",
    [a, valid],
  );
  await denied(
    'teacher cannot query another account eligibility',
    other,
    'select classroom.eligible($1,$2)',
    [cid, a],
  );
  for (const [id, provider, data] of [
    [a, 'email', {}],
    [a, 'google', { email_verified: false }],
    [b, 'google', { email: 'x@' + domain + '.invalid' }],
    [b, 'google', { custom_claims: {} }],
    [b, 'google', { custom_claims: { hd: 'other.invalid' } }],
  ]) {
    await identity(id, provider, data);
    check(
      'wrong provider, verification or exact Google domain rejected',
      (await apply(id, 'Rover', 'R0')) === 'verified Google account required',
    );
  }
  for (const [id, name, roll] of [
    [a, 'Lunar Rover', 'r1'],
    [b, 'Star Kit', 'R2'],
    [c, 'Other Name', 'R3'],
    [d, 'Twin Bot', 'R4'],
    [e, 'Twin Bot', 'R4'],
  ]) {
    await identity(id);
    check('verified identity submits waiting request', (await apply(id, name, roll)) === 'waiting');
  }
  const paste = 'select public.class_approve_list($1,$2)';
  const text = 'R1\tLunar Rover\r\nr2,star kit\nR3\tComet Kit\nR4\tTwin Bot';
  for (const person of [other, a, null]) {
    await denied('only owner can paste', person, paste, [cid, text], /permission denied|unavailable/);
    await denied('roster not exposed', person, 'select * from classroom.roster');
    await denied(
      'only owner can clear list',
      person,
      "select public.class_manage($1,'clear roster')",
      [cid],
      /permission denied|unavailable/,
    );
  }
  await db.query('delete from auth.identities where user_id=$1', [b]);
  check(
    'bulk approval rechecks identity and skips ambiguous or mismatched rolls',
    (await one(teacher, paste, [cid, text])) === 1,
  );
  const mid = (id) =>
    one(teacher, 'select id from public.class_members where class_id=$1 and account_id=$2', [cid, id]);
  await denied(
    'manual approval requires current verified identity',
    teacher,
    "select public.class_manage($1,'approve',$2)",
    [cid, await mid(b)],
    /unavailable/,
  );
  await identity(b);
  await db.query(
    "update public.class_members set state='waiting',discard_at=now()+interval '1 day' where class_id=$1 and account_id=$2",
    [cid, a],
  );
  check('one paste approves both unique matches', (await one(teacher, paste, [cid, text])) === 2);
  check('repeating paste is idempotent', (await one(teacher, paste, [cid, text])) === 0);
  for (const wrong of [
    'R1,A\nr1,B',
    'no delimiter',
    '',
    Array.from({ length: 161 }, (_, i) => 'X' + i + ',Lab Bot').join('\n'),
  ])
    await denied('bad roster rejected atomically', teacher, paste, [cid, wrong], /roster/i);
  await denied(
    'name mismatch cannot bypass list through manual approval',
    teacher,
    "select public.class_manage($1,'approve',$2)",
    [cid, await mid(c)],
    /unavailable/,
  );
  const confirm = 'select public.class_confirm_name($1,$2,$3)';
  const args = [cid, await mid(c), 'Comet Kit'];
  for (const person of [other, c, null]) {
    await denied(
      'cannot inspect name differences',
      person,
      'select public.class_roster($1)',
      [cid],
      /permission denied|unavailable/,
    );
    await denied('cannot approve different name', person, confirm, args, /permission denied|unavailable/);
  }
  const listed = await one(teacher, 'select public.class_roster($1)', [cid]);
  check('owner sees official spelling', listed.R3 === 'Comet Kit');
  await denied('must review current listed name', teacher, confirm, [cid, args[1], 'Old name'], /changed/);
  await run(teacher, confirm, args);
  check(
    'manual approval preserves submitted name',
    await one(c, "select state='approved' and full_name='Other Name' from public.class_members"),
  );
  const edit = 'select public.class_request($1,$2,$3)';
  const before = await mid(d);
  for (const person of [other, teacher, c, null]) {
    await denied(
      'cannot cancel another request',
      person,
      edit,
      [before, null, null],
      /permission denied|unavailable/,
    );
    await denied(
      'cannot edit another request',
      person,
      edit,
      [before, 'Changed', 'R6'],
      /permission denied|unavailable/,
    );
  }
  await denied('approved request locked', a, edit, [await mid(a), 'Changed', 'R6'], /unavailable/);
  await denied('invalid correction denied', d, edit, [before, 'Changed', '!'], /constraint/);
  await run(d, edit, [before, 'New Robot', 'r7']);
  const after = await mid(d);
  check(
    'correction changes only waiting request',
    before !== after &&
      (await one(
        d,
        "select state='waiting' and roll='R7' and full_name='New Robot' from public.class_members",
      )),
  );
  await denied(
    'stale approval rejected',
    teacher,
    "select public.class_manage($1,'approve',$2)",
    [cid, before],
    /unavailable/,
  );
  await run(d, edit, [after, null, null]);
  check('own waiting request cancelled', !(await run(d, 'select * from public.class_members')).length);
  const submit = "select public.class_result($1,$2,'read/intro',true,3,0,1)";
  const am = await mid(a);
  await run(a, submit, [am, sid]);
  await db.query('delete from auth.identities where user_id=$1', [a]);
  check('unlinking Google cuts off reads', !(await run(a, 'select * from public.class_results')).length);
  await denied('unlinking Google cuts off writes', a, submit, [am, sid], /unavailable/);
  await manage(teacher, cid, 'delete');
  check('class deletion clears pasted list', !(await db.query('select from classroom.roster')).rows.length);
}
