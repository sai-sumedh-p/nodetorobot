// Storage fixture only. SQL generates synthetic rows in the local test database.
// Roll back before any access tests. Include indexes, TOAST and table overhead.
export async function measure(db, check) {
  const size = async () =>
    Number(
      (
        await db.query(`select sum(pg_total_relation_size(c.oid)) as bytes
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where c.relkind='r' and (n.nspname='classroom' or (n.nspname='public' and
    c.relname in ('classes','class_members','class_sessions','class_results','class_reopens')))`)
      ).rows[0].bytes,
    );
  await db.exec('begin');
  try {
    const before = await size();
    await db.exec(`insert into auth.users(id) select gen_random_uuid() from generate_series(1,81);
      insert into classroom.teachers select id from auth.users where email is null limit 1;
      insert into public.classes(owner_id,title,code,keep_months,expires_at)
        select account_id,'Orbit lab','SAMPLE',6,now()+interval '6 months' from classroom.teachers;
      insert into public.class_members(class_id,account_id,full_name,roll,state,discard_at)
        select c.id,u.id,'Test Rover '||row_number() over(),'R'||row_number() over(),'approved',null
        from public.classes c cross join auth.users u where u.email is null and u.id<>c.owner_id limit 80;
      insert into public.class_sessions(class_id,title,tasks,opens_at)
        select id,'Week '||n,array['read/topic','read/node','practise/a','practise/b','solve/program'],now()+n*interval '1 week'
        from public.classes,generate_series(1,16) n;
      insert into public.class_results(class_id,member_id,session_id,task,started_at,finished_at,active_seconds,hints,tries,program,commands)
        select m.class_id,m.id,s.id,t,s.opens_at,s.opens_at+interval '5 minutes',300,1,2,
          case when t like 'solve/%' then (select string_agg(md5(m.id::text||s.id::text||i),'') from generate_series(1,60) i) else '' end,
          case when t like 'solve/%' then array['colcon build','source install/setup.bash','ros2 run rover drive'] else '{}'::text[] end
        from public.class_members m join public.class_sessions s using(class_id) cross join lateral unnest(s.tasks) as t;
      insert into classroom.roster select class_id,roll,full_name from public.class_members;
      with changed as (
        update public.class_results set revision=1
        where session_id=(select id from public.class_sessions where title='Week 1') and task='solve/program'
        returning *
      ) insert into public.class_reopens
        select member_id,session_id,task,revision,c.owner_id,started_at+interval '1 minute',started_at+interval '2 minutes'
          from changed join public.classes c on c.id=changed.class_id;`);
    const after = await size();
    const row = (
      await db.query(`select count(*)::int as results,count(*) filter(where program<>'')::int as programs,
      sum(octet_length(program)+octet_length(array_to_json(commands)::text)) filter(where program<>'')::int as payload
      from public.class_results`)
    ).rows[0];
    check(
      'semester fixture contains 80 learners x 16 weeks x five tasks',
      row.results === 6400 && row.programs === 1280 && after > before,
    );
    console.log('Semester storage (bytes)', JSON.stringify({ before, after, delta: after - before, ...row }));
  } finally {
    await db.exec('rollback');
  }
}
