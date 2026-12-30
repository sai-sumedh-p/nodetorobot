-- Apply after 002_open_classes.sql. Teachers write their own assignments, choose what
-- is checked, and mark written answers. Existing classes and results stay as they are.
begin;
alter table public.class_results
  add column answer text,
  add column review text check(review in ('waiting','accepted','revise')),
  add column submitted_at timestamptz;
-- Class-specific assignments are immutable. Store plain inputs only. The server
-- validates bounds and permissions but never runs a check or a starter file.
create table classroom.assignments (
  class_id uuid references public.classes on delete cascade,
  task text not null default ('solve/own-'||gen_random_uuid()::text),
  spec jsonb not null,
  primary key (class_id, task)
);
alter table classroom.assignments enable row level security;

create function classroom.valid_question(q jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare f jsonb; a jsonb; k text; v text; path text; paths text[]:='{}'; fields text[]; manual boolean:=false;
begin
  if q is null or jsonb_typeof(q)<>'object' or octet_length(q::text)>32000
    or q-array['title','task','files','checks']<>'{}'::jsonb
    or jsonb_typeof(q->'title') is distinct from 'string' or q->>'title' !~ '[^[:space:]]' or length(q->>'title')>100
    or jsonb_typeof(q->'task') is distinct from 'string' or q->>'task' !~ '[^[:space:]]' or length(q->>'task')>4000
    or jsonb_typeof(q->'files') is distinct from 'array' or jsonb_array_length(q->'files')>12
    or jsonb_typeof(q->'checks') is distinct from 'array' or jsonb_array_length(q->'checks') not between 1 and 12
    then return false; end if;
  for f in select value from jsonb_array_elements(q->'files') loop
    path:=f->>'path';
    if jsonb_typeof(f->'path') is distinct from 'string' or length(path)>160
      or path !~ '^[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*$'
      or jsonb_typeof(f->'text') is distinct from 'string' or f-'path'-'text'<>'{}'::jsonb
      or exists(select from unnest(paths) p where starts_with(path||'/',p||'/') or starts_with(p||'/',path||'/'))
      then return false; end if;
    paths:=array_append(paths,path);
  end loop;
  for a in select value from jsonb_array_elements(q->'checks') loop
    fields:=string_to_array(case a->>'kind'
      when 'node' then 'node' when 'publish' then 'node topic type hz' when 'subscribe' then 'node topic'
      when 'service' then 'service type field expected' when 'parameter' then 'node parameter value topic field expected'
      when 'build' then 'pkg' when 'move' then 'target amount' when 'turn' then 'target amount'
      when 'reach' then 'target x y radius' when 'range' then 'topic field min max' when 'answer' then 'prompt' end,' ');
    if fields is null or a-'kind'-fields<>'{}'::jsonb then return false; end if;
    if a->>'kind'='answer' then
      if manual then return false; end if;
      manual:=true;
    end if;
    foreach k in array fields loop
      v:=a->>k;
      if k in ('hz','amount','x','y','radius','min','max') then
        if jsonb_typeof(a->k) is distinct from 'number' or abs(v::numeric)>1000000
          or (k in ('hz','amount','radius') and v::numeric<=0) then return false; end if;
      elsif jsonb_typeof(a->k) is distinct from 'string' or v !~ '[^[:space:]]'
        or length(v)>(case when k='prompt' then 500 else 160 end)
        or (k in ('node','topic','service') and v !~ '^/[A-Za-z_][A-Za-z0-9_]*(/[A-Za-z_][A-Za-z0-9_]*)*$')
        or (k='type' and (v !~ '^[a-z][a-z0-9_]*/(srv|msg)/[A-Za-z][A-Za-z0-9_]*$'
          or (split_part(v,'/',2)='srv')<>(a->>'kind'='service')))
        or (k in ('parameter','field') and v !~ '^[A-Za-z_][A-Za-z0-9_]*([.][A-Za-z_][A-Za-z0-9_]*)*$')
        or (k='pkg' and v !~ '^[a-z][a-z0-9_]*$')
        or (k='target' and v not in ('robot','turtle')) then return false; end if;
    end loop;
    if a->>'kind'='range' and (a->>'min')::numeric>(a->>'max')::numeric then return false; end if;
  end loop;
  return true;
exception when data_exception then return false;
end $$;

create function classroom.save_question(cid uuid, question jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare key text;
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and expires_at>now() and not closed for update;
  if not found then raise exception 'Class unavailable'; end if;
  if not classroom.valid_question(question) then raise exception 'Invalid assignment. Check the fields and file sizes.'; end if;
  if (select count(*) from classroom.assignments where class_id=cid)>=96 then raise exception 'Class assignment limit reached'; end if;
  insert into classroom.assignments(class_id,spec) values(cid,question) returning task into key;
  return key;
end $$;
create function public.class_save_question(cid uuid,question jsonb) returns text
language sql security invoker set search_path = '' as $$ select classroom.save_question(cid,question) $$;

create function classroom.question(cid uuid,item text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare q jsonb;
begin
  select spec into q from classroom.assignments where class_id=cid and task=item and
    (classroom.owns(cid) or (classroom.seat(cid) is not null and exists(
      select from public.class_sessions where class_id=cid and item=any(tasks) and opens_at<=now())));
  if not found then raise exception 'Assignment unavailable'; end if;
  return q;
end $$;
create function public.class_question(cid uuid,item text) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.question(cid,item) $$;

create function classroom.review(mid uuid,sid uuid,item text,version integer,accepted boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.class_results r set review=case when accepted then 'accepted' else 'revise' end,
    revision=case when accepted then revision else revision+1 end,
    finished_at=case when accepted then clock_timestamp() end
    where r.member_id=mid and r.session_id=sid and r.task=item and r.review='waiting'
      and r.revision=version and accepted is not null and classroom.owns(r.class_id)
      and exists(select from public.class_members m where m.id=mid and m.state='approved');
  if not found then raise exception 'Answer unavailable. Refresh the results.'; end if;
end $$;
create function public.class_review(mid uuid,sid uuid,item text,version integer,accepted boolean) returns void
language sql security invoker set search_path = '' as $$ select classroom.review(mid,sid,item,version,accepted) $$;
revoke all on function public.class_save_question(uuid,jsonb),public.class_question(uuid,text),public.class_review(uuid,uuid,text,integer,boolean)
  from public,anon,authenticated,service_role;
revoke all on classroom.assignments from public,anon,authenticated,service_role;

create or replace function classroom.add_session(cid uuid, label text, items text[], opening timestamptz, closing timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid; start_at timestamptz := coalesce(opening,now());
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and not closed and expires_at>now() for update;
  if not found then raise exception 'Class unavailable'; end if;
  if (select count(*) from public.class_sessions where class_id=cid)>=48 then
    raise exception 'Class session limit reached';
  end if;
  if items is null or cardinality(items) not between 1 and 16 or array_ndims(items)<>1
    or exists(select from unnest(items) t where t is null or t !~ '^(read|practise|solve)/[A-Za-z0-9_./-]{1,100}$')
    or (select count(distinct t) from unnest(items) t)<>cardinality(items)
    or not isfinite(start_at) or start_at<now()-interval '1 day' or start_at>now()+interval '1 year'
    or (closing is not null and (closing<=start_at or closing>start_at+interval '1 year'))
  then raise exception 'Invalid session'; end if;
  if exists(select from unnest(items) t where t like 'solve/own-%'
    and not exists(select from classroom.assignments where class_id=cid and task=t))
    then raise exception 'Assignment unavailable'; end if;
  insert into public.class_sessions(class_id,title,tasks,opens_at,closes_at)
    values(cid,btrim(label),items,start_at,closing) returning id into sid;
  update public.classes set expires_at=greatest(expires_at,
    coalesce(closing,start_at)+make_interval(months=>keep_months)) where id=cid;
  return sid;
end $$;

create or replace function classroom.reopen(mid uuid,sid uuid,item text) returns integer
language plpgsql security definer set search_path = '' as $$
declare prior public.class_results; stamp timestamptz; next_revision integer;
begin
  select r.* into prior from public.class_results r
    join public.classes c on c.id=r.class_id
    join public.class_members m on m.id=r.member_id
    where r.member_id=mid and r.session_id=sid and r.task=item and r.finished_at is not null
      and c.owner_id=classroom.caller() and not c.closed and c.expires_at>clock_timestamp()
      and m.state='approved'
    for share of c for update of m,r;
  if not found then raise exception 'Completed task unavailable'; end if;
  stamp:=clock_timestamp();
  next_revision:=prior.revision+1;
  insert into public.class_reopens(member_id,session_id,task,revision,teacher_id,prior_finish,reopened_at)
    values(mid,sid,item,next_revision,classroom.caller(),prior.finished_at,stamp);
  update public.class_results set finished_at=null,revision=next_revision,review=null,submitted_at=null
    where member_id=mid and session_id=sid and task=item;
  return next_revision;
end $$;

drop function classroom.record_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer);
create function classroom.record_result(mid uuid, sid uuid, item text, done boolean,
  seconds integer, hints_used integer, attempts integer, source_text text, lines text[],expected_revision integer,words text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare manual boolean:=false; cid uuid; received timestamptz; prior public.class_results; deadline timestamptz;
begin
  select m.class_id,s.closes_at into cid,deadline from public.class_members m
    join public.classes c on c.id=m.class_id
    join public.class_sessions s on s.class_id=c.id
    where m.id=mid and m.account_id=classroom.caller() and m.state='approved' and classroom.eligible(c.id,m.account_id)
      and not c.closed and c.expires_at>clock_timestamp()
      and s.id=sid and item=any(s.tasks) and s.opens_at<=clock_timestamp()
    for share of c for update of m;
  if not found then raise exception 'Task unavailable'; end if;
  select * into prior from public.class_results where member_id=mid and session_id=sid and task=item for update;
  received:=clock_timestamp();
  if deadline is not null and deadline<=received and not exists(
      select from public.class_reopens where member_id=mid and session_id=sid and task=item
        and revision=prior.revision and reopened_at>received-interval '7 days'
    ) then raise exception 'Task unavailable: submission window closed'; end if;
  if item not like 'solve/%' and (source_text<>'' or cardinality(lines)>0) then
    raise exception 'Only solve tasks accept programs and commands';
  end if;
  if done is null or lines is null or cardinality(lines)>80 or coalesce(array_ndims(lines),1)<>1
    or array_position(lines,null) is not null or seconds is null or seconds not between 0 and 31536000
    or hints_used is null or hints_used not between 0 and 100000 or attempts is null or attempts not between 0 and 100000
    or source_text is null or octet_length(source_text)+octet_length(array_to_json(lines)::text)>20000
    then raise exception 'Invalid result'; end if;
  if expected_revision is distinct from coalesce(prior.revision,0) then return 'stale revision'; end if;
  if prior.finished_at is not null then return 'already done'; end if;
  if prior.review='waiting' then return 'awaiting teacher'; end if;
  if item like 'solve/own-%' then
    select spec->'checks' @> '[{"kind":"answer"}]'::jsonb into manual
      from classroom.assignments where class_id=cid and task=item;
    if not found then raise exception 'Assignment unavailable'; end if;
  end if;
  if (words is not null and (not manual or not done or length(words)>1000
      or octet_length(words)+octet_length(source_text)+octet_length(array_to_json(lines)::text)>20000))
    or (done and manual and (words is null or words !~ '[^[:space:]]')) then raise exception 'Invalid short answer'; end if;
  if attempts<prior.tries or seconds<prior.active_seconds or hints_used<prior.hints then return 'older counters'; end if;
  insert into public.class_results as r
    (class_id,member_id,session_id,task,started_at,finished_at,active_seconds,hints,tries,program,commands,answer,review,submitted_at)
    values(cid,mid,sid,item,received,case when done and not manual then received end,
      seconds,hints_used,attempts,source_text,lines,words,case when done and manual then 'waiting' end,
      case when done and manual then received end)
  on conflict(member_id,session_id,task) do update set
    active_seconds=excluded.active_seconds,hints=excluded.hints,tries=excluded.tries,
    program=excluded.program,commands=excluded.commands,finished_at=excluded.finished_at,
    answer=excluded.answer,review=excluded.review,submitted_at=excluded.submitted_at;
  return 'saved';
end $$;

create or replace function classroom.board(cid uuid,sid uuid,known jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner boolean:=classroom.owns(cid); mine uuid:=classroom.seat(cid);
  meta jsonb; people jsonb; tag text;
begin
  if not owner and mine is null then raise exception 'Class unavailable'; end if;
  select jsonb_build_object('id',id,'title',title,'teacher',owner,'domain',google_domain,'closed',closed,
    'expires',expires_at,'archived',owner and exists(select from classroom.archives where class_id=cid and expires_at>now()),'code',case when owner and not closed then code end,
    'questions',coalesce((select jsonb_object_agg(q.task,q.spec->>'title') from classroom.assignments q
      where q.class_id=cid and (owner or exists(select from public.class_sessions cs
        where cs.class_id=cid and q.task=any(cs.tasks) and cs.opens_at<=now()))),'{}'),
    'sessions',coalesce((select jsonb_agg(to_jsonb(s) order by opens_at desc,id) from public.class_sessions s
      where s.class_id=cid and (owner or s.opens_at<=now())),'[]'))
    into meta from public.classes where id=cid;
  -- Poll with one tag per row. Programs are only returned on explicit inspection.
  with marks as (
    select r.member_id,jsonb_agg((to_jsonb(r)-'program'-'commands'-'answer'-'submitted_at'-'review')||case when r.review is null then '{}'::jsonb else jsonb_build_object('review',r.review) end||jsonb_build_object('reopened_at',a.reopened_at)
      order by r.session_id,r.task) as results
    from public.class_results r left join public.class_reopens a using(member_id,session_id,task,revision)
    where r.class_id=cid and (owner or r.member_id=mine) and (sid is null or r.session_id=sid)
    group by r.member_id
  ), rows as (
    select m.id,to_jsonb(m)||jsonb_build_object('results',coalesce(k.results,'[]')) as body
      from public.class_members m left join marks k on m.id=k.member_id
      where m.class_id=cid and (owner or m.id=mine)
  ), tagged as (select id,body,md5(body::text) as stamp from rows)
  select jsonb_agg(jsonb_build_object('id',id,'tag',stamp,'row',
    case when stamp is distinct from known->>id::text then body end) order by id) into people from tagged;
  tag:=md5(meta::text);
  return jsonb_build_object('tag',tag,'meta',case when tag is distinct from known->>'meta' then meta end,
    'people',coalesce(people,'[]'));
end $$;

create or replace function classroom.submit(batch jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare entry jsonb; outcomes jsonb:='[]'; outcome text;
begin
  if classroom.caller() is null or jsonb_typeof(batch) is distinct from 'array'
    or jsonb_array_length(batch) not between 1 and 8 or octet_length(batch::text)>350000
  then raise exception 'Invalid batch'; end if;
  for entry in select value from jsonb_array_elements(batch) loop
    begin
      if jsonb_typeof(entry->'lines') is distinct from 'array' or exists(
          select from jsonb_array_elements(entry->'lines') cmd where jsonb_typeof(cmd)<>'string'
        ) then raise exception 'Invalid commands'; end if;
      if entry?'answer' and jsonb_typeof(entry->'answer')<>'string' then raise exception 'Invalid short answer'; end if;
      outcome:=classroom.record_result((entry->>'mid')::uuid,(entry->>'sid')::uuid,entry->>'item',
        (entry->>'done')::boolean,(entry->>'seconds')::integer,(entry->>'hints_used')::integer,
        (entry->>'attempts')::integer,entry->>'source_text',array(select jsonb_array_elements_text(entry->'lines')),
        (entry->>'expected_revision')::integer,entry->>'answer');
    exception when raise_exception then outcome:=sqlerrm;
      when data_exception then outcome:='Invalid submission';
    end;
    outcomes:=outcomes||jsonb_build_array(outcome);
  end loop;
  return outcomes;
end $$;

create or replace function classroom.backup(cid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare snapshot text; until_at timestamptz;
begin
  select expires_at into until_at from public.classes where id=cid and owner_id=classroom.caller()
    and expires_at>now() for share;
  if not found then raise exception 'Class unavailable'; end if;
  -- A single MVCC snapshot. Never export invitation credentials or registration holds.
  select jsonb_build_object('format','nodetorobot.class.1','settings',to_jsonb(c)-'code'-'door_until'-'door_places',
    'sessions',coalesce((select jsonb_agg(to_jsonb(s) order by id) from public.class_sessions s where class_id=cid),'[]'),
    'questions',coalesce((select jsonb_object_agg(task,spec) from classroom.assignments where class_id=cid),'{}'),
    'roster',classroom.roster(cid),
    'members',coalesce((select jsonb_agg(to_jsonb(m) order by id) from public.class_members m where class_id=cid),'[]'),
    'results',coalesce((select jsonb_agg(to_jsonb(r) order by member_id,session_id,task) from public.class_results r where class_id=cid),'[]'),
    'history',coalesce((select jsonb_agg(to_jsonb(a) order by member_id,session_id,task,revision)
      from public.class_reopens a join public.class_members m on m.id=a.member_id where m.class_id=cid),'[]'),
    'earlier',coalesce((select records from classroom.archives where class_id=cid and expires_at>now()),'[]')
  )::text into snapshot from public.classes c where c.id=cid;
  if octet_length(snapshot)>64000000 then raise exception 'Class exceeds the 64 MB backup limit'; end if;
  insert into classroom.receipts values(sha256(convert_to(snapshot,'UTF8')),classroom.caller(),until_at)
    on conflict do nothing;
  return snapshot;
end $$;

create or replace function classroom.restore(payload text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare x jsonb; info jsonb; cid uuid; deadline timestamptz; old jsonb;
begin
  if payload is null or octet_length(payload)>64000000 then raise exception 'Invalid backup size'; end if;
  select expires_at into deadline from classroom.receipts
    where owner_id=classroom.caller() and fingerprint=sha256(convert_to(payload,'UTF8')) and expires_at>now();
  if not found then raise exception 'Use the original, unexpired class file from this teacher account.'; end if;
  x:=payload::jsonb;
  info:=x->'settings';
  if x->>'format' is distinct from 'nodetorobot.class.1' then raise exception 'Unknown backup version'; end if;
  cid:=classroom.make_class(left(info->>'title',88)||' (restored)',(info->>'keep_months')::int,info->>'google_domain');
  update public.classes set expires_at=deadline,closed=(info->>'closed')::boolean where id=cid;
  insert into public.class_sessions(class_id,title,tasks,opens_at,closes_at)
    select cid,title,tasks,opens_at,closes_at from jsonb_populate_recordset(null::public.class_sessions,x->'sessions');
  insert into classroom.assignments select cid,key,value from jsonb_each(x->'questions');
  insert into classroom.roster select cid,key,value from jsonb_each_text(x->'roster');
  -- A restored file cannot impersonate students or give them access. Keep the
  -- historical record separately with its original expiry and no live membership.
  select coalesce(jsonb_agg(v),'[]') into old from jsonb_array_elements(x->'earlier') v
    where (v#>>'{settings,expires_at}')::timestamptz>now();
  insert into classroom.archives values(cid,deadline,old||jsonb_build_array(x-'earlier'));
  return cid;
end $$;

revoke all on function classroom.valid_question(jsonb),classroom.save_question(uuid,jsonb),classroom.question(uuid,text),
  classroom.review(uuid,uuid,text,integer,boolean),classroom.record_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer,text)
  from public,anon,authenticated,service_role;
grant execute on function classroom.save_question(uuid,jsonb),public.class_save_question(uuid,jsonb),
 classroom.question(uuid,text),public.class_question(uuid,text),classroom.review(uuid,uuid,text,integer,boolean),
 public.class_review(uuid,uuid,text,integer,boolean) to authenticated;
grant execute on function classroom.record_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer,text) to authenticated;
commit;
