-- Apply after 003_assignments.sql. Copies of sessions and classes without students, an
-- optional room code for one session, and programs of one task for the teacher to compare.
begin;
-- A session can require one check-in. Private and deliberately absent from backups.
create table classroom.rooms (
  lesson uuid primary key references public.class_sessions on delete cascade,
  pin text not null,
  changes_at timestamptz not null,
  ends_at timestamptz not null
);
create table classroom.checkins (
  lesson uuid references classroom.rooms on delete cascade,
  member uuid references public.class_members on delete cascade,
  admitted boolean not null default false,
  cycle timestamptz,
  guesses integer not null default 0,
  primary key(lesson,member)
);
alter table classroom.rooms enable row level security;
alter table classroom.checkins enable row level security;
revoke all on classroom.rooms,classroom.checkins from public,anon,authenticated,service_role;

create or replace function classroom.manage(cid uuid, action text, mid uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and expires_at>now() for update;
  if not found then raise exception 'Class unavailable'; end if;
  case action
    when 'approve' then
      update public.class_members set state='approved',discard_at=null
        where class_id=cid and id=mid and state='waiting' and discard_at>now()
        and classroom.eligible(cid,account_id)
        and (not exists(select from classroom.roster where class_id=cid)
          or exists(select from classroom.roster r where r.class_id=cid
            and r.roll=class_members.roll and classroom.name_key(r.full_name)=classroom.name_key(class_members.full_name)))
        and exists(select from public.classes where id=cid and not closed);
      if not found then raise exception 'Request unavailable'; end if;
    when 'clear roster' then
      delete from classroom.roster where class_id=cid;
    when 'refuse' then
      update public.class_members set state='refused', discard_at=now()+interval '7 days'
        where class_id=cid and id=mid and state='waiting';
      if not found then raise exception 'Request unavailable'; end if;
    when 'remove' then
      delete from public.class_members where class_id=cid and id=mid;
    when 'close signup' then
      update classroom.signup_windows set closed=true where class_id=cid and not closed;
    when 'close' then
      update classroom.signup_windows set closed=true where class_id=cid and not closed;
      update public.class_members set state='refused', discard_at=now()+interval '7 days'
        where class_id=cid and state='waiting';
      delete from classroom.rooms where lesson in (select id from public.class_sessions where class_id=cid);
      update public.classes set closed=true,door_until=null,door_places=0 where id=cid;
    when 'delete' then
      delete from public.classes where id=cid;
    else raise exception 'Unknown action';
  end case;
exception when unique_violation then raise exception 'Roll already approved. Review the requests.';
end $$;

create or replace function classroom.record_result(mid uuid, sid uuid, item text, done boolean,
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
  if exists(select from classroom.rooms where lesson=sid and ends_at>clock_timestamp())
    and not exists(select from classroom.checkins where lesson=sid and member=mid and admitted)
    then raise exception 'Room check required'; end if;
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

create or replace function classroom.purge() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from classroom.rooms where ends_at<=now();
  delete from classroom.receipts where expires_at<=now();
  delete from classroom.archives where expires_at<=now();
  delete from public.classes where expires_at<=now();
  delete from public.class_members where discard_at<=now();
  delete from classroom.signup_holds where reserved_at<=now()-interval '1 hour';
  delete from classroom.signup_windows w where opened_at<=now()-interval '1 hour'
    and not exists(select from classroom.signup_holds where window_id=w.id);
  delete from classroom.join_attempts where tried_at<=now()-interval '10 minutes';
  if to_regclass('private.knocks') is not null then
    delete from private.knocks where at<=now()-interval '1 day';
  end if;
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
    'sessions',coalesce((select jsonb_agg(to_jsonb(s)||case when r.lesson is null or closed then '{}'::jsonb
      else jsonb_build_object('room',true,'checked',exists(select from classroom.checkins i
        where i.lesson=s.id and i.member=mine and i.admitted)) end order by s.opens_at desc,s.id)
      from public.class_sessions s left join classroom.rooms r on r.lesson=s.id and r.ends_at>now()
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

-- Copy teaching material only. Owner checks and existing validation apply to the
-- entire transaction, including custom questions shared by multiple sessions.
create function classroom.copy_lessons(cid uuid,sid uuid,target uuid,label text,opening timestamptz,closing timestamptz)
returns uuid language plpgsql security definer set search_path='' as $$
declare src public.classes; lesson public.class_sessions; dest uuid; task_id text;
  mapping jsonb:='{}'; tasks_out text[]; fresh text; start_at timestamptz;
begin
  select * into src from public.classes where id=cid and owner_id=classroom.caller() and expires_at>now();
  if not found then raise exception 'Class unavailable'; end if;
  if sid is null then
    if target is not null or closing is not null then raise exception 'Invalid copy'; end if;
    dest:=classroom.make_class(label,src.keep_months,src.google_domain);
  else
    if target is null or target=cid or not classroom.owns(target)
      or not exists(select from public.class_sessions where id=sid and class_id=cid)
      then raise exception 'Session or destination unavailable'; end if;
    dest:=target;
  end if;
  for lesson in select * from public.class_sessions where class_id=cid and (sid is null or id=sid)
    order by opens_at,id loop
    tasks_out:='{}';
    foreach task_id in array lesson.tasks loop
      if task_id like 'solve/own-%' and not mapping?task_id then
        fresh:=classroom.save_question(dest,classroom.question(cid,task_id));
        mapping:=mapping||jsonb_build_object(task_id,fresh);
      end if;
      tasks_out:=array_append(tasks_out,coalesce(mapping->>task_id,task_id));
    end loop;
    start_at:=coalesce(opening,now());
    perform classroom.add_session(dest,case when sid is null then lesson.title else label end,
      tasks_out,start_at,closing);
  end loop;
  return dest;
end $$;
create function public.class_copy_lessons(cid uuid,sid uuid,target uuid,label text,opening timestamptz,closing timestamptz)
returns uuid language sql security invoker set search_path='' as $$
  select classroom.copy_lessons(cid,sid,target,label,opening,closing)
$$;
revoke all on function classroom.copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.class_copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz) from public,anon,authenticated,service_role;
grant execute on function classroom.copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.class_copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz) to authenticated;
-- The projector refreshes an expired code. Neither a device clock nor a student
-- can extend the window. Reloading or pressing Start twice preserves check-ins.
create function classroom.room(sid uuid,action text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r classroom.rooms; deadline timestamptz; fresh text; t timestamptz;
begin
  select s.closes_at into deadline from public.class_sessions s join public.classes c on c.id=s.class_id
    where s.id=sid and c.owner_id=classroom.caller() and not c.closed and c.expires_at>clock_timestamp()
    for update of c;
  if not found or action is null or action not in ('read','start','stop') then raise exception 'Room unavailable'; end if;
  t:=clock_timestamp();
  delete from classroom.rooms where lesson=sid and (action='stop' or ends_at<=t);
  if action='start' then
    if deadline<=t or exists(select from public.class_sessions where id=sid and opens_at>t)
      then raise exception 'Open the session before starting a room code.'; end if;
    insert into classroom.rooms values(sid,'',t,least(deadline,t+interval '2 hours')) on conflict do nothing;
  end if;
  select * into r from classroom.rooms where lesson=sid for update;
  if not found then return '{}'::jsonb; end if;
  if r.changes_at<=t then
    loop
      fresh:=lpad((('x'||left(replace(gen_random_uuid()::text,'-',''),8))::bit(32)::bigint % 1000000)::text,6,'0');
      exit when fresh<>r.pin;
    end loop;
    update classroom.rooms set pin=fresh,changes_at=least(t+interval '60 seconds',ends_at)
      where lesson=sid returning * into r;
  end if;
  return jsonb_build_object('pin',r.pin,'seconds',ceil(extract(epoch from r.changes_at-t)),
    'ends',r.ends_at,'count',(select count(*) from classroom.checkins where lesson=sid and admitted));
end $$;
create function public.class_room(sid uuid,action text) returns jsonb
language sql security invoker set search_path='' as $$ select classroom.room(sid,action) $$;

create function classroom.checkin(sid uuid,digits text) returns text
language plpgsql security definer set search_path='' as $$
declare r classroom.rooms; mid uuid; attempt classroom.checkins;
begin
  select classroom.seat(s.class_id) into mid from public.class_sessions s join public.classes c on c.id=s.class_id
    where s.id=sid and not c.closed and s.opens_at<=now();
  if mid is null then raise exception 'Room unavailable'; end if;
  select * into r from classroom.rooms where lesson=sid for share;
  if not found or r.ends_at<=clock_timestamp() then return 'closed'; end if;
  insert into classroom.checkins(lesson,member) values(sid,mid) on conflict do nothing;
  select * into attempt from classroom.checkins where lesson=sid and member=mid for update;
  if attempt.admitted then return 'ok'; end if;
  if r.changes_at<=clock_timestamp() then return 'expired'; end if;
  if attempt.cycle=r.changes_at and attempt.guesses>=5 then return 'wait'; end if;
  update classroom.checkins set guesses=case when cycle=r.changes_at then guesses+1 else 1 end,
    cycle=r.changes_at,admitted=coalesce(digits=r.pin,false) where lesson=sid and member=mid;
  return case when digits=r.pin then 'ok' else 'wrong' end;
end $$;
create function public.class_checkin(sid uuid,digits text) returns text
language sql security invoker set search_path='' as $$ select classroom.checkin(sid,digits) $$;
revoke all on function classroom.room(uuid,text),
  public.class_room(uuid,text),
  classroom.checkin(uuid,text),
  public.class_checkin(uuid,text) from public,anon,authenticated,service_role;
grant execute on function classroom.room(uuid,text),
  public.class_room(uuid,text),
  classroom.checkin(uuid,text),
  public.class_checkin(uuid,text) to authenticated;
-- Explicit teacher request for a single task. Never add sources to regular polling.
create function classroom.programs(sid uuid,item text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare cid uuid;
begin
  select s.class_id into cid from public.class_sessions s where s.id=sid and classroom.owns(s.class_id)
    and item like 'solve/%' and item=any(s.tasks);
  if not found then raise exception 'Task unavailable'; end if;
  return jsonb_build_object('starter',coalesce((select spec->'files' from classroom.assignments
    where class_id=cid and task=item),'[]'),'programs',coalesce((select jsonb_agg(jsonb_build_object(
    'id',r.member_id,'program',r.program)) from public.class_results r join public.class_members m on m.id=r.member_id
    where r.session_id=sid and r.task=item and r.program<>'' and m.state='approved'),'[]'));
end $$;
create function public.class_programs(sid uuid,item text) returns jsonb
language sql security invoker set search_path='' as $$ select classroom.programs(sid,item) $$;
revoke all on function classroom.programs(uuid,text),
  public.class_programs(uuid,text) from public,anon,authenticated,service_role;
grant execute on function classroom.programs(uuid,text),
  public.class_programs(uuid,text) to authenticated;
commit;
