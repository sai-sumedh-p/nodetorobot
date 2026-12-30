// Local PGlite only. The database owner adjusts fixture deadlines to avoid a week-long wait.
export async function checkReopen({
  db,
  check,
  one,
  run,
  denied,
  teacher,
  other,
  a,
  b,
  am,
  sid,
  otherSid,
  end,
}) {
  const reopen = "select public.class_reopen($1,$2,'solve/speed')";
  const args = [am, sid];
  const log = (id) => run(id, 'select * from public.class_reopens order by revision');
  const current = async (id) => (await run(id, 'select * from public.class_results'))[0];
  const finish = "select public.class_result($1,$2,'solve/speed',true,40,2,3,'updated','{}',$3)";
  for (const [label, id] of [
    ['student', a],
    ['classmate', b],
    ['other teacher', other],
    ['visitor', null],
  ]) {
    await denied(label + ' cannot reopen', id, reopen, args, /unavailable|permission denied/);
  }
  await denied('no cross-class reopening', teacher, reopen, [am, otherSid], /unavailable/);
  await denied(
    'wrong task not reopened',
    teacher,
    reopen.replace('solve/speed', 'read/topics'),
    args,
    /unavailable/,
  );
  const peer = await current(b);
  await db.query(
    "update public.class_sessions set opens_at=now()-interval '2 hours',closes_at=now()-interval '1 hour' where id=$1",
    [sid],
  );
  check('owner reopens one task after deadline', (await one(teacher, reopen, args)) === 1);
  await denied('double reopen denied', teacher, reopen, args, /unavailable/);
  const revised = await current(a);
  const [history] = await log(teacher);
  check(
    'reopen keeps original evidence and start',
    revised.revision === 1 &&
      !revised.finished_at &&
      revised.program === end.program &&
      +revised.started_at === +end.started_at,
  );
  check(
    'server records teacher, revision and previous finish',
    history.teacher_id === teacher &&
      history.revision === 1 &&
      +history.prior_finish === +end.finished_at &&
      history.reopened_at >= history.prior_finish,
  );
  check(
    'audit log visible only to owner and affected student',
    (await log(a)).length === 1 && !(await log(b)).length && !(await log(other)).length,
  );
  await denied('visitor cannot read history', null, 'select * from public.class_reopens');
  for (const id of [teacher, a]) {
    for (const q of [
      'delete from public.class_reopens',
      'update public.class_reopens set prior_finish=now()',
      'insert into public.class_reopens select * from public.class_reopens',
    ]) {
      await denied('cannot rewrite history via ' + q.split(' ')[0], id, q);
    }
  }
  await denied('no class-wide extension', b, finish, [peer.member_id, sid, 0], /window closed/);
  for (const revision of [0, 2, null]) {
    check(
      'stale or invented revision gets explicit response',
      (await one(a, finish, [...args, revision])) === 'stale revision',
    );
  }
  check('stale submissions leave current revision unfinished', !(await current(a)).finished_at);
  check('student can submit the current revision', (await one(a, finish, [...args, 1])) === 'saved');
  const updated = await current(a);
  check(
    'next finish is server timed, original start and peer preserved',
    updated.revision === 1 &&
      updated.program === 'updated' &&
      updated.finished_at >= history.reopened_at &&
      +updated.started_at === +end.started_at &&
      JSON.stringify(peer) === JSON.stringify(await current(b)),
  );
  check(
    'duplicate completion acknowledged without rewrite',
    (await one(a, finish, [...args, 1])) === 'already done',
  );
  check(
    'subsequent reopening adds a separate entry',
    (await one(teacher, reopen, args)) === 2 && (await log(teacher)).length === 2,
  );
  await db.query(
    "update public.class_reopens set reopened_at=now()-interval '8 days' where member_id=$1 and revision=2",
    [am],
  );
  await denied('expired individual extension rejected', a, finish, [...args, 2], /window closed/);
  await db.query('update public.class_sessions set opens_at=now(),closes_at=null where id=$1', [sid]);
}
