// Runs only inside the PGlite instance owned by tests/database.mjs.
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

export async function checkClasses({ db, as, server, check }) {
  const read = (path) =>
    readFile(new URL('../supabase/' + path + '/001_classes.sql', import.meta.url), 'utf8');
  const up = await read('migrations'),
    down = await read('rollback');
  await db.exec(`-- Simulate permissive old installations so explicit REVOKEs matter.
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;`);
  const migrate = async (sql) => {
    try {
      await db.exec(sql);
    } catch (e) {
      throw Error(
        e.message +
          ' near ' +
          sql.slice(Number(e.position) - 45, Number(e.position) + 90) +
          ' ' +
          (e.where || ''),
      );
    }
  };
  await migrate(up);
  const later = async () => {
    for (const step of ['002_open_classes', '003_assignments', '004_rooms_and_copies'])
      await migrate(
        await readFile(new URL('../supabase/migrations/' + step + '.sql', import.meta.url), 'utf8'),
      );
  };
  await later();
  await (await import('./class-storage.mjs')).measure(db, check);
  const [teacher, other, a, b, guest, duplicate] = Array.from({ length: 6 }, () => randomUUID());
  for (const id of [teacher, other, a, b, guest, duplicate])
    await db.query('insert into auth.users(id) values($1)', [id]);
  await db.query('insert into classroom.teachers values ($1),($2)', [teacher, other]);
  const run = async (user, q, args = []) => {
    const r = await as(user, q, args);
    if (r.error) throw Error(q + ' ' + r.error);
    return r.rows;
  };
  const one = async (user, q, args) => Object.values((await run(user, q, args))[0])[0];
  const denied = async (label, user, q, args = [], pattern = /permission denied/) => {
    const r = await as(user, q, args);
    check(label, pattern.test(r.error || ''), r.error || 'unexpected success');
  };
  const rows = (user, table) => run(user, 'select id from public.' + table);
  const make = (user) => one(user, "select public.class_create('Moon workshop')");
  const cid = await make(teacher),
    foreign = await make(other);
  const invite = await one(teacher, 'select public.class_code($1)', [cid]);
  check('teacher receives six uppercase letters', /^[A-Z]{6}$/.test(invite));
  const forged = await as(a, "select public.class_create('Moon club')", [], {
    user_metadata: { teacher: true, role: 'teacher', owner_id: teacher },
  });
  check(
    'self-edited profile metadata grants no teacher privileges',
    /Teacher access/.test(forged.error || ''),
  );
  const policyState = await db.query(`select count(*)::int as n, bool_and(relrowsecurity) as locked
    from pg_class c join pg_namespace s on c.relnamespace=s.oid
    where c.relkind='r' and (s.nspname='classroom' or (s.nspname='public' and
      c.relname in ('classes','class_sessions','class_members','class_results','class_reopens')))`);
  check(
    'row security active on all sixteen new tables',
    policyState.rows[0].n === 16 && policyState.rows[0].locked,
  );
  check(
    'no privileged class functions in the public API',
    (
      await db.query(`select count(*)::int as n
    from pg_proc p join pg_namespace s on s.oid=p.pronamespace
    where s.nspname='public' and p.proname like 'class_%' and p.prosecdef`)
    ).rows[0].n === 0,
  );
  const add = (user, id) =>
    one(
      user,
      "select public.class_session($1,'Turtle practice',array['read/topics','practise/l1','solve/speed'])",
      [id],
    );
  const sid = await add(teacher, cid),
    otherSid = await add(other, foreign);
  const join = (id, code, roll) => one(id, "select public.class_join($1,'Rover Learner',$2)", [code, roll]);
  const manage = (user, id, action, member = null) =>
    run(user, 'select public.class_manage($1,$2,$3)', [id, action, member]);
  const roster = () => run(teacher, 'select * from public.class_members where class_id=$1', [cid]);
  const count = async (table) => Number((await db.query('select count(*) from ' + table)).rows[0].count);
  check(
    'teacher sees own class only',
    (await rows(teacher, 'classes')).length === 1 && (await rows(other, 'classes'))[0]?.id === foreign,
  );
  check(
    'another teacher cannot obtain the code',
    (await one(other, 'select public.class_code($1)', [cid])) === null,
  );
  for (const table of ['classes', 'class_members', 'class_sessions', 'class_results']) {
    await denied(
      'visitor cannot list ' + table,
      null,
      'select ' + (table === 'class_results' ? 'task' : 'id') + ' from public.' + table,
    );
    for (const [role, id] of [
      ['student', a],
      ['teacher', teacher],
      ['visitor', null],
    ]) {
      for (const sql of ['insert into public.' + table + ' default values', 'delete from public.' + table])
        await denied(role + ' denied direct ' + sql, id, sql);
    }
  }
  for (const [role, id] of [
    ['student', a],
    ['other teacher', other],
    ['visitor', null],
  ]) {
    for (const table of ['teachers', 'signup_windows', 'signup_holds', 'join_attempts'])
      await denied(role + ' cannot inspect ' + table, id, 'select * from classroom.' + table);
    await denied(role + ' cannot grant teacher rights', id, 'insert into classroom.teachers values ($1)', [
      a,
    ]);
    await denied(role + ' cannot change ownership', id, 'update public.classes set owner_id=$1 where id=$2', [
      a,
      cid,
    ]);
    await denied(role + ' cannot edit a session', id, 'update public.class_sessions set opens_at=now()');
    await denied(role + ' cannot see codes', id, 'select code from public.classes');
    await denied(
      role + ' cannot open signup for this class',
      id,
      'select public.class_link($1,1)',
      [cid],
      /permission denied|unavailable/,
    );
    await denied(role + ' cannot reserve signup slots', id, "select public.class_signup(repeat('a',32))");
    await denied(role + ' cannot release signup holds', id, 'select public.class_release($1)', [
      randomUUID(),
    ]);
    await denied(role + ' cannot call maintenance', id, 'select classroom.purge()');
    for (const action of ['close', 'delete', 'approve', 'refuse', 'remove', 'close signup'])
      await denied(
        role + ' cannot ' + action + ' in this class',
        id,
        'select public.class_manage($1,$2)',
        [cid, action],
        /permission denied|unavailable/,
      );
  }
  await denied(
    'visitor cannot join even knowing valid code',
    null,
    "select public.class_join($1,'Rover','P1')",
    [invite],
  );
  await denied(
    'student cannot become teacher by making a class',
    a,
    "select public.class_create('Orbit')",
    [],
    /Teacher access/,
  );
  await denied(
    'student cannot add session',
    a,
    "select public.class_session($1,'Orbit',array['read/abc'])",
    [cid],
    /unavailable/,
  );
  await denied(
    'teacher cannot extend a foreign class',
    other,
    "select public.class_session($1,'Orbit',array['read/abc'])",
    [cid],
    /unavailable/,
  );
  for (const list of [
    [],
    ['unknown/task'],
    ['solve/task', 'solve/task'],
    [null],
    ['read/' + 'x'.repeat(110)],
  ])
    await denied(
      'session restricts task list',
      teacher,
      "select public.class_session($1,'Task',$2)",
      [cid, list],
      /Invalid session/,
    );
  await denied(
    'retention range checked',
    teacher,
    "select public.class_create('Orbit',0)",
    [],
    /check constraint/,
  );
  const invalid = invite === 'AAAAAA' ? 'BBBBBB' : 'AAAAAA';
  const guesses = [];
  for (let i = 0; i < 7; i++) guesses.push(await join(guest, i === 6 ? invite : invalid, 'R1'));
  check(
    'five guesses then wait, including for valid code',
    guesses.join(',') === 'wrong code,wrong code,wrong code,wrong code,wrong code,wait,wait',
  );
  check('guesses produced no memberships', (await roster()).length === 0);
  check('invalid roll refused', (await join(a, invite, '  ')) === 'invalid input');
  check(
    'invalid name refused',
    (await one(a, "select public.class_join($1,repeat('x',101),'A1')", [invite])) === 'invalid input',
  );
  check('correct code reports waiting', (await join(a, invite.toLowerCase(), ' r1 ')) === 'waiting');
  await join(a, invite, 'R3');
  await join(b, invite, 'R2');
  await join(duplicate, invite, 'r1');
  const tokenGuest = await as(guest, "select public.class_join($1,'Test Rover','A5')", [invite], {
    is_anonymous: true,
  });
  check('temporary anonymous identity cannot join', /Sign in first/.test(tokenGuest.error || ''));
  const requests = await roster();
  const mid = (id) => requests.find((r) => r.account_id === id).id;
  const am = mid(a),
    bm = mid(b);
  check(
    'teacher sees duplicate requests, one seat per account',
    requests.length === 3 && requests.filter((r) => r.roll === 'R1').length === 2,
  );
  check(
    'students see own waiting request only and no class details',
    !(await rows(a, 'classes')).length &&
      JSON.stringify(await run(a, 'select id,state from public.class_members')) ===
        JSON.stringify([{ id: am, state: 'waiting' }]),
  );
  const result = "select public.class_result($1,$2,'solve/speed',$3,20,1,2,$4,array['ros2 topic list'])";
  const noTask = (label, user, m, s) =>
    denied(label, user, result, [m, s, true, ''], /Task unavailable|permission denied/);
  await noTask('pending student cannot submit', a, am, sid);
  await denied(
    'cannot approve through a different class',
    other,
    "select public.class_manage($1,'approve',$2)",
    [foreign, am],
    /unavailable/,
  );
  await manage(teacher, cid, 'approve', am);
  await manage(teacher, cid, 'approve', bm);
  await denied(
    'only one approved seat per normalized roll',
    teacher,
    "select public.class_manage($1,'approve',$2)",
    [cid, mid(duplicate)],
    /Roll already approved/,
  );
  check(
    'students see only themselves',
    (await rows(a, 'class_members')).length === 1 && (await rows(b, 'class_members'))[0]?.id === bm,
  );
  check(
    'student sees only own class and session',
    (await rows(a, 'classes')).length === 1 && (await rows(a, 'class_sessions'))[0]?.id === sid,
  );
  await denied(
    'classmate cannot refuse',
    b,
    "select public.class_manage($1,'refuse',$2)",
    [cid, mid(duplicate)],
    /unavailable/,
  );
  await manage(teacher, cid, 'refuse', mid(duplicate));
  check(
    'refusal visible only to applicant and teacher',
    (await one(duplicate, 'select state from public.class_members')) === 'refused' &&
      !(await rows(duplicate, 'classes')).length &&
      !(await run(a, "select * from public.class_members where state='refused'")).length,
  );
  check('duplicate request cannot undo refusal', (await join(duplicate, invite, 'R6')) === 'refused');
  check('approved status remains visible', (await join(a, invite, 'R4')) === 'approved');
  check('rejoining cannot replace roll', (await roster()).find((r) => r.account_id === a).roll === 'R1');
  for (const [role, id] of [
    ['student', a],
    ['classmate', b],
    ['another teacher', other],
    ['own teacher', teacher],
  ]) {
    await denied(
      role + ' cannot edit roll or state',
      id,
      "update public.class_members set roll='R5',state='approved' where id=$1",
      [am],
    );
    await denied(
      role + ' cannot change finish time',
      id,
      'update public.class_results set finished_at=now() where member_id=$1',
      [am],
    );
  }
  await noTask('classmate cannot submit for student', b, am, sid);
  await noTask('foreign session rejected', a, am, otherSid);
  await noTask('teacher cannot impersonate student', teacher, am, sid);
  await noTask('other teacher cannot submit', other, am, sid);
  await noTask('visitor cannot submit', null, am, sid);
  await denied(
    'unassigned task refused',
    a,
    result.replace('solve/speed', 'solve/fake'),
    [am, sid, true, ''],
    /Task unavailable/,
  );
  await denied('submission bytes capped', a, result, [am, sid, false, '界'.repeat(6700)], /Invalid result/);
  await denied(
    'negative metrics refused',
    a,
    result.replace('20,1,2', '20,-1,2'),
    [am, sid, false, ''],
    /Invalid result/,
  );
  for (const item of ['read/topics', 'practise/l1']) {
    for (const [program, lines] of [
      ['print(1)', []],
      ['', ['pwd']],
    ]) {
      await denied(
        item + ' rejects program or commands',
        a,
        'select public.class_result($1,$2,$3,true,10,0,1,$4,$5)',
        [am, sid, item, program, lines],
        /Only solve/,
      );
    }
  }
  const work = (id) => run(id, 'select * from public.class_results');
  check('browser receives saved', (await one(a, result, [am, sid, false, 'print(1)'])) === 'saved');
  check(
    'browser receives explicit stale counter warning',
    (await one(a, result.replace('20,1,2', '19,1,2'), [am, sid, false, 'old'])) === 'older counters',
  );
  await denied(
    'teacher cannot reopen unfinished result',
    teacher,
    "select public.class_reopen($1,$2,'solve/speed')",
    [am, sid],
    /unavailable/,
  );
  const start = (await work(a))[0];
  check(
    'server creates working result',
    start.finished_at === null && Math.abs(Date.now() - new Date(start.started_at)) < 60000,
  );
  await run(a, result, [am, sid, true, 'print(2)']);
  const end = (await work(a))[0];
  check(
    'browser told replay ignored',
    (await one(a, result, [am, sid, false, 'print(3)'])) === 'already done',
  );
  await run(a, result, [am, sid, true, 'print(4)']);
  check(
    'finish time and final evidence locked on replay',
    end.finished_at &&
      end.finished_at >= start.started_at &&
      Math.abs(Date.now() - new Date(end.finished_at)) < 60000 &&
      JSON.stringify(await work(a)) === JSON.stringify([end]) &&
      end.program === 'print(2)',
  );
  await run(b, result, [bm, sid, true, 'print(5)']);
  check(
    'students see only own results',
    (await work(a)).length === 1 && (await work(b))[0]?.member_id === bm,
  );
  check(
    'teacher sees both results, unrelated teacher sees neither',
    (await work(teacher)).length === 2 && !(await work(other)).length && !(await work(guest)).length,
  );
  await (
    await import('./class-reopen.mjs')
  ).checkReopen({ db, check, one, run, denied, teacher, other, a, b, am, bm, cid, sid, otherSid, end });
  const board = 'select public.class_board($1,$2,$3)';
  const directory = 'select public.class_directory()';
  const details = "select public.class_inspect($1,$2,'solve/speed')";
  const rollcall = await one(teacher, board, [cid, sid, {}]);
  const tags = Object.fromEntries(rollcall.people.map((p) => [p.id, p.tag]));
  const poll = await one(teacher, board, [cid, sid, { ...tags, meta: rollcall.tag }]);
  check('poll omits unchanged data', !poll.meta && poll.people.every((p) => !p.row));
  check(
    'directory separates teacher and applicant',
    (await one(teacher, directory)).teacher === true &&
      (await one(a, directory)).teacher === false &&
      (await one(teacher, directory)).owned.length === 1 &&
      !(await one(a, directory)).owned.length,
  );
  check(
    'student board excludes peers, code and source',
    (await one(a, board, [cid, null, {}])).people.length === 1 &&
      !(await one(a, board, [cid, null, {}])).meta.code &&
      !JSON.stringify(rollcall).includes('print(5)'),
  );
  check(
    'inspection limited to teacher or self',
    !!(await one(teacher, details, [bm, sid])).program &&
      !(await one(a, details, [bm, sid])) &&
      !(await one(other, details, [bm, sid])),
  );
  for (const role of [other, guest, null])
    await denied('board restricted', role, board, [cid, sid, {}], /unavailable|permission denied/);
  const batch = 'select public.class_submit($1)';
  const entry = {
    mid: bm,
    sid,
    item: 'solve/speed',
    done: true,
    seconds: 50,
    hints_used: 1,
    attempts: 4,
    source_text: 'x',
    lines: [],
    expected_revision: 0,
  };
  const outcomes = await one(b, batch, [
    JSON.stringify([
      entry,
      { ...entry, mid: am },
      { ...entry, lines: [{}] },
      { ...entry, item: 'read/topics' },
    ]),
  ]);
  check(
    'batched outcomes report each decision without cross-student access',
    outcomes.join('|') ===
      'already done|Task unavailable|Invalid commands|Only solve tasks accept programs and commands',
  );
  await denied('oversized batch denied', b, batch, [JSON.stringify(Array(9).fill(entry))], /Invalid batch/);
  await (
    await import('./class-backup.mjs')
  ).checkBackup({ db, check, one, denied, teacher, other, a, cid, manage });
  const future = await one(
    teacher,
    "select public.class_session($1,'Tomorrow',array['solve/speed'],now()+interval '1 day')",
    [cid],
  );
  await noTask('not open yet', a, am, future);
  const past = await one(
    teacher,
    "select public.class_session($1,'Yesterday',array['solve/speed'],now()-interval '2 hours',now()-interval '1 hour')",
    [cid],
  );
  await noTask('closed session refuses late submission', a, am, past);
  await denied(
    'cannot inject a timestamp into submission',
    a,
    "select public.class_result($1,$2,'solve/speed',true,0,0,0,finished_at=>now())",
    [am, sid],
    /does not exist/,
  );
  await denied(
    'another student cannot rewrite completed program',
    b,
    "update public.class_results set program='print(9)' where member_id=$1",
    [am],
  );
  check(
    'six-month default follows final scheduled session',
    await one(
      teacher,
      "select c.keep_months=6 and c.expires_at=s.opens_at+interval '6 months' from public.classes c join public.class_sessions s on s.class_id=c.id where s.id=$1",
      [future],
    ),
  );
  await db.exec("update classroom.join_attempts set tried_at=now()-interval '11 minutes'");
  check('guess window recovers after timeout', (await join(guest, invite, 'R5')) === 'waiting');
  const gm = (await roster()).find((r) => r.account_id === guest).id;
  await manage(teacher, cid, 'approve', gm);
  await run(guest, result, [gm, sid, true, 'print(6)']);
  await run(guest, 'select public.delete_me()');
  check(
    'deleting student account erases only their membership and result',
    (await roster()).length === 3 && (await work(teacher)).length === 2,
  );
  await (
    await import('./class-signup.mjs')
  ).signupChecks({ server, db, check, run, one, denied, teacher, cid, other, foreign, manage });
  await (
    await import('./class-roster.mjs')
  ).checkRoster({ db, check, run, one, denied, as, teacher, other, manage });
  await (
    await import('./class-door.mjs')
  ).testAdmission({ db, check, run, one, denied, teacher, other, manage });
  await (
    await import('./own-database.mjs')
  ).questions({ db, check, one, run, denied, teacher, other, manage });
  await (
    await import('./teaching.mjs')
  ).rules({ db, check, one, run, denied, teacher, other, a, b, cid, sid, foreign, manage, make });
  await run(a, 'select public.class_leave($1)', [cid]);
  await noTask('leaving immediately stops writes', a, am, sid);
  check('leaving immediately stops reads', !(await work(a)).length);
  await manage(teacher, cid, 'close');
  await noTask('closed class blocks even an approved student', b, bm, sid);
  await denied(
    'cannot approve a pending learner after closing',
    teacher,
    "select public.class_manage($1,'approve',$2)",
    [cid, mid(duplicate)],
    /unavailable/,
  );
  await manage(teacher, cid, 'remove', bm);
  check('removal erases related result', (await work(teacher)).length === 1);
  await join(b, invite, 'R2');
  check('closed classes reject new requests', (await roster()).length === 2);
  await db.exec(
    "update public.class_members set discard_at=now()-interval '1 minute'; update classroom.join_attempts set tried_at=now()-interval '20 minutes'",
  );
  const base = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await db.exec(base);
  await db.exec(base);
  const tick = () => one(null, 'select public.awake()');
  check('timer still returns only the server time', Math.abs(new Date(await tick()) - Date.now()) < 60000);
  check(
    'cleanup deletes pending and leaving records and their work',
    !(await roster()).length &&
      !(await work(teacher)).length &&
      !(await count('classroom.join_attempts')) &&
      !(await count('public.class_reopens')),
  );
  await db.query("update public.classes set expires_at=now()-interval '1 second' where id=$1", [cid]);
  check('expired class invisible before cleanup', !(await rows(teacher, 'classes')).length);
  await tick();
  check('repeating the public check does not rerun cleanup', (await count('public.classes')) === 2);
  await db.exec("update classroom.maintenance set last_run=now()-interval '12 hours'");
  await tick();
  check(
    'expired class and sessions removed',
    (await count('public.classes')) === 1 && (await count('public.class_sessions')) === 1,
  );
  await manage(other, foreign, 'delete');
  const limits = await make(teacher);
  const limitInvite = await one(teacher, 'select public.class_code($1)', [limits]);
  for (let i = 0; i < 48; i++) await add(teacher, limits);
  await denied(
    'session 49 blocked',
    teacher,
    "select public.class_session($1,'Extra',array['read/topics'])",
    [limits],
    /session limit/,
  );
  await db.query(
    `with temp_users as (insert into auth.users(id) select gen_random_uuid() from generate_series(1,159) returning id)
    insert into public.class_members(class_id,account_id,roll,full_name)
      select $1,id,'M'||row_number() over(),'Lab Rover' from temp_users`,
    [limits],
  );
  await join(a, limitInvite, 'M160');
  check(
    '160 total membership rows including waiting requests',
    (await join(b, limitInvite, 'M161')) === 'class full' &&
      (await one(teacher, 'select count(*)::int from public.class_members where class_id=$1', [limits])) ===
        160,
  );
  await manage(teacher, limits, 'delete');
  check('other teacher deletes own class only', !(await count('public.classes')));
  const retained = await make(teacher);
  let blocked = false;
  try {
    await db.query('delete from classroom.teachers where account_id=$1', [teacher]);
  } catch (e) {
    blocked = ['23001', '23503'].includes(e.code) && e.constraint === 'classes_owner_id_fkey';
  }
  check('cannot remove a registered teacher while classes exist', blocked);
  await denied(
    'teacher self-deletion blocked while classes exist',
    teacher,
    'select public.delete_me()',
    [],
    /foreign key/,
  );
  check('teacher and class survive both attempts', (await rows(teacher, 'classes'))[0]?.id === retained);
  await manage(teacher, retained, 'delete');
  await run(teacher, 'select public.delete_me()');
  check(
    'teacher can leave once classes are gone',
    !(await db.query('select from auth.users where id=$1', [teacher])).rows.length,
  );
  await run(a, "insert into public.progress(user_id,data) values($1,'{}')", [a]);
  await migrate(down);
  check(
    'rollback restores timer and removes class tables and RPC',
    Math.abs(new Date(await tick()) - Date.now()) < 60000 &&
      (
        await db.query(
          "select to_regclass('public.classes') is null and to_regprocedure('public.class_join(text,text,text)') is null as ok",
        )
      ).rows[0].ok,
  );
  check(
    'rollback leaves personal progress and reports',
    (await run(a, 'select * from public.progress')).length === 1 && (await count('public.reports')) > 0,
  );
  await migrate(up);
  await later();
  check('clean reapply initializes a single timer', (await count('classroom.maintenance')) === 1);
  await migrate(down);
}
