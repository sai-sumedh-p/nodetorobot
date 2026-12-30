export async function checkBackup({ db, check, one, denied, teacher, other, a, cid, manage }) {
  const save = 'select public.class_backup($1)',
    load = 'select public.class_restore($1)',
    archive = 'select public.class_archive($1)';
  const file = await one(teacher, save, [cid]),
    x = JSON.parse(file);
  check(
    'complete backup excludes invitation data',
    x.members.length === 3 &&
      x.results.length === 2 &&
      x.history.length === 2 &&
      !x.settings.code &&
      !file.includes('signup'),
  );
  for (const id of [a, null, other]) {
    await denied('cannot download another class', id, save, [cid], /permission denied|unavailable/);
    await denied('cannot restore someone else’s file', id, load, [file], /permission denied|original/);
    await denied('private receipt cannot be inserted', id, 'insert into classroom.receipts default values');
  }
  for (const data of ['{}', file.slice(1), file.replace('print(5)', 'print(8)')]) {
    await denied('partial or altered file rejected', teacher, load, [data], /original/);
  }
  const fresh = await one(teacher, load, [file]);
  const records = await one(teacher, archive, [fresh]);
  check(
    'archive restores exact history, commands, times and membership',
    JSON.stringify(records[0]) ===
      JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'earlier'))),
  );
  const board = await one(teacher, 'select public.class_board($1,null,null)', [fresh]);
  check(
    'new class has fresh code, session and no automatic members',
    !board.people.length &&
      board.meta.sessions.length === 1 &&
      board.meta.sessions[0].id !== x.sessions[0].id &&
      board.meta.code !== (await one(teacher, 'select public.class_code($1)', [cid])) &&
      board.meta.archived,
  );
  for (const id of [other, a, null]) {
    await denied('restored work is private', id, archive, [fresh], /unavailable|permission denied/);
    await denied('no direct archive access', id, 'select * from classroom.archives');
  }
  const copy = await one(teacher, save, [fresh]);
  await manage(teacher, fresh, 'delete');
  const next = await one(teacher, load, [copy]);
  check(
    'restore after source deletion preserves earlier work',
    (await one(teacher, archive, [next])).length === 2,
  );
  await manage(teacher, next, 'delete');
  await db.exec("update classroom.receipts set expires_at=now()-interval '1 day'");
  await denied('expired file cannot be restored', teacher, load, [file], /original/);
  await db.exec('select classroom.purge()');
  check('expired receipts erased', !(await db.query('select from classroom.receipts')).rows.length);
}
