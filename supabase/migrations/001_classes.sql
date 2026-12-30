-- Apply once, before or after schema.sql. Keep classroom outside the exposed API schemas.
begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon;
create schema classroom;
revoke all on schema classroom from public, anon, authenticated, service_role;
grant usage on schema classroom to authenticated, service_role;

-- Only the database owner provisions teachers. No user-editable metadata is consulted.
create table classroom.teachers (
  account_id uuid primary key references auth.users(id) on delete cascade
);
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references classroom.teachers(account_id) on delete restrict,
  title text not null check (length(title) between 1 and 100 and title !~ '[[:cntrl:]]'),
  google_domain text check(length(google_domain)<=253 and google_domain ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?([.][a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$'),
  code text not null unique check (code ~ '^[A-Z]{6}$'),
  closed boolean not null default false,
  door_until timestamptz,
  door_places integer not null default 0 check(door_places between 0 and 160),
  keep_months integer not null check (keep_months between 1 and 12),
  expires_at timestamptz not null
);
create index class_owner on public.classes(owner_id);
create index class_expiry on public.classes(expires_at);
create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes on delete cascade,
  title text not null check (length(title) between 1 and 100 and title !~ '[[:cntrl:]]'),
  tasks text[] not null,
  opens_at timestamptz not null,
  closes_at timestamptz,
  unique(class_id,id)
);
create table public.class_members (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes on delete cascade,
  account_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (length(full_name) between 1 and 100 and full_name !~ '[[:cntrl:]]'),
  roll text not null check (roll ~ '^[A-Z0-9][A-Z0-9./_-]{0,31}$'),
  state text not null default 'waiting' check (state in ('waiting','approved','refused','leaving')),
  discard_at timestamptz default (now() + interval '7 days'),
  unique(class_id,account_id),
  unique(class_id,id)
);
-- A departure reserves the roll until deletion. A refusal never reserves it.
create unique index class_roll on public.class_members(class_id,roll) where state in ('approved','leaving');
create index class_by_account on public.class_members(account_id);
create table public.class_results (
  class_id uuid not null,
  member_id uuid not null,
  session_id uuid not null,
  task text not null,
  revision integer not null default 0 check(revision>=0),
  started_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  active_seconds integer not null check (active_seconds between 0 and 31536000),
  hints integer not null check (hints between 0 and 100000),
  tries integer not null check (tries between 0 and 100000),
  -- Last submission only. Structured counters and IDs above fit in 2 kB.
  program text not null,
  commands text[] not null,
  check (octet_length(program) + octet_length(array_to_json(commands)::text) <= 20000),
  check (task like 'solve/%' or (program='' and cardinality(commands)=0)),
  check (finished_at is null or finished_at >= started_at),
  primary key(member_id,session_id,task),
  foreign key(class_id,member_id) references public.class_members(class_id,id) on delete cascade,
  foreign key(class_id,session_id) references public.class_sessions(class_id,id) on delete cascade
);
create index class_results_by_session on public.class_results(class_id,session_id);
create table public.class_reopens (
  member_id uuid not null,
  session_id uuid not null,
  task text not null,
  revision integer not null,
  teacher_id uuid not null,
  prior_finish timestamptz not null,
  reopened_at timestamptz not null,
  primary key(member_id,session_id,task,revision),
  foreign key(member_id,session_id,task) references public.class_results on delete cascade
);
alter table public.class_reopens enable row level security;
revoke all on public.class_reopens from public,anon,authenticated,service_role;
grant select on public.class_reopens to authenticated;
-- Visibility follows the protected parent result.
create policy reopen_access on public.class_reopens for select to authenticated using (
  exists(select from public.class_results r where r.member_id=class_reopens.member_id
    and r.session_id=class_reopens.session_id and r.task=class_reopens.task)
);
create table classroom.roster (
  class_id uuid not null references public.classes on delete cascade,
  roll text not null check (roll ~ '^[A-Z0-9][A-Z0-9./_-]{0,31}$'),
  full_name text not null check (length(full_name) between 1 and 100 and full_name !~ '[[:cntrl:]]'),
  primary key(class_id,roll)
);
alter table classroom.roster enable row level security;
-- Allow only exact files previously exported by the same owner, even after
-- deleting the source class. No exported contents are stored in receipts.
create table classroom.receipts (
  fingerprint bytea primary key,
  owner_id uuid not null references classroom.teachers on delete cascade,
  expires_at timestamptz not null
);
create table classroom.archives (
  class_id uuid primary key references public.classes on delete cascade,
  expires_at timestamptz not null,
  records jsonb not null
);
alter table classroom.receipts enable row level security;
alter table classroom.archives enable row level security;
create table classroom.join_attempts (
  account_id uuid not null references auth.users(id) on delete cascade,
  tried_at timestamptz not null default clock_timestamp()
);
create index join_window on classroom.join_attempts(account_id,tried_at);
create table classroom.signup_windows (
  id uuid primary key default gen_random_uuid(),
  fingerprint bytea not null unique,
  class_id uuid not null references public.classes on delete cascade,
  opened_at timestamptz not null default clock_timestamp(),
  minutes integer not null check(minutes in (10,20,30)),
  places integer not null check (places between 1 and 100),
  closed boolean not null default false
);
create unique index single_signup_window on classroom.signup_windows(class_id) where not closed;
create table classroom.signup_holds (
  id uuid primary key,
  window_id uuid not null references classroom.signup_windows on delete cascade,
  reserved_at timestamptz not null default clock_timestamp()
);
create index held_places on classroom.signup_holds(window_id);

alter table classroom.teachers enable row level security;
alter table classroom.join_attempts enable row level security;
alter table classroom.signup_holds enable row level security;
alter table classroom.signup_windows enable row level security;
alter table public.classes enable row level security;
alter table public.class_sessions enable row level security;
alter table public.class_members enable row level security;
alter table public.class_results enable row level security;
revoke all on all tables in schema classroom from public, anon, authenticated, service_role;
revoke all on public.classes, public.class_sessions, public.class_members, public.class_results
  from public, anon, authenticated, service_role;
grant select(id,title,google_domain,closed,keep_months,expires_at) on public.classes to authenticated;
grant select on public.class_sessions, public.class_members, public.class_results to authenticated;

-- Temporary anonymous sign-ins can have the authenticated database role.
create function classroom.caller() returns uuid
language sql stable security invoker set search_path = '' as $$
  select case when coalesce(nullif(current_setting('request.jwt.claims',true),'')::json->>'is_anonymous','false')='false'
    then auth.uid() end;
$$;

-- Private helpers take no caller-supplied identity. RLS never needs to query itself.
create function classroom.owns(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.classes where id=cid and owner_id=classroom.caller() and expires_at>now());
$$;
-- Called only within the checked functions. Never inspect user_metadata or a
-- browser-provided email. Google Workspace membership needs the provider's hd claim.
create function classroom.eligible(cid uuid, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.classes c where c.id=cid and (c.google_domain is null or exists(
    select from auth.identities i where i.user_id=uid and i.provider='google'
      and i.identity_data->'email_verified'='true'::jsonb
      and lower(coalesce(i.identity_data#>>'{custom_claims,hd}',i.identity_data->>'hd'))=c.google_domain
      and (i.identity_data->>'email') ~ '^[^@[:space:]]+@[^@[:space:]]+$'
      and lower(split_part(i.identity_data->>'email','@',2))=c.google_domain
  )));
$$;
create function classroom.seat(cid uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select m.id from public.class_members m join public.classes c on c.id=m.class_id
    where m.class_id=cid and m.account_id=classroom.caller() and m.state='approved' and c.expires_at>now() and classroom.eligible(cid,m.account_id);
$$;
create policy class_access on public.classes for select to authenticated
  using (classroom.owns(id) or classroom.seat(id) is not null);
create policy lesson_access on public.class_sessions for select to authenticated
  using (classroom.owns(class_id) or (classroom.seat(class_id) is not null and opens_at<=now()));
create function classroom.own_request(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.classes c join public.class_members m on m.class_id=c.id
    where c.id=cid and c.expires_at>now() and m.account_id=classroom.caller()
      and m.state in ('waiting','refused') and m.discard_at>now());
$$;
create policy roster_access on public.class_members for select to authenticated
  using (classroom.owns(class_id) or id=classroom.seat(class_id)
    or (account_id=classroom.caller() and classroom.own_request(class_id)));
create policy work_access on public.class_results for select to authenticated
  using (classroom.owns(class_id) or member_id=classroom.seat(class_id));

create function classroom.make_class(label text, months integer, domain_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid; letters text; seed bytea;
begin
  if not exists(select from classroom.teachers where account_id=classroom.caller()) then
    raise exception 'Teacher access required';
  end if;
  for attempt in 1..10 loop
    seed := uuid_send(gen_random_uuid());
    select string_agg(chr(65 + get_byte(seed,i) % 26),'' order by i)
      into letters from generate_series(0,5) as i;
    insert into public.classes(owner_id,title,code,google_domain,keep_months,expires_at)
      values(classroom.caller(),btrim(label),letters,lower(btrim(domain_name)),months,now()+make_interval(months=>months))
      on conflict(code) do nothing returning id into cid;
    if found then return cid; end if;
  end loop;
  raise exception 'Try again';
end $$;

create function classroom.code_for(cid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select code from public.classes where id=cid and classroom.owns(cid) and not closed;
$$;

create function classroom.add_session(cid uuid, label text, items text[], opening timestamptz, closing timestamptz)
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
  insert into public.class_sessions(class_id,title,tasks,opens_at,closes_at)
    values(cid,btrim(label),items,start_at,closing) returning id into sid;
  update public.classes set expires_at=greatest(expires_at,
    coalesce(closing,start_at)+make_interval(months=>keep_months)) where id=cid;
  return sid;
end $$;

-- A wrong code gives feedback only after consuming one of the five attempts.
-- These functions run under a class row lock. Only the owner may change admission.
create function classroom.name_key(label text) returns text[]
language sql immutable set search_path = '' as $$
  select array_agg(word order by word collate "C") from
    regexp_split_to_table(lower(label),'[.[:space:]]+') word where word<>'';
$$;

create function classroom.door(cid uuid, minutes integer, places integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.classes; left_seconds integer; listed boolean; available integer;
begin
  select * into c from public.classes where id=cid and owner_id=classroom.caller()
    and expires_at>clock_timestamp() and not closed for update;
  if not found then raise exception 'Class unavailable'; end if;
  select exists(select from classroom.roster where class_id=cid) into listed;
  select 160-count(*) into available from public.class_members where class_id=cid;
  if minutes=0 and places is null then
    update public.classes set door_until=null,door_places=0 where id=cid returning * into c;
  elsif minutes is not null or places is not null then
    if listed then raise exception 'Clear the list before opening the class.'; end if;
    if minutes is null or minutes not in (10,20,30) or places is null or places not between 1 and available
      then raise exception 'Choose 10, 20 or 30 minutes and up to % available places.',available; end if;
    update public.classes set door_until=clock_timestamp()+make_interval(mins=>minutes),door_places=places
      where id=cid returning * into c;
  end if;
  left_seconds:=greatest(0,ceil(extract(epoch from c.door_until-clock_timestamp()))::integer);
  return jsonb_build_object('listed',listed,'available',available,
    'seconds',case when c.door_places>0 and available>0 then left_seconds else 0 end,
    'places',case when left_seconds>0 then least(c.door_places,available) else 0 end);
end $$;
create function public.class_door(cid uuid, minutes integer default null, places integer default null) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.door(cid,minutes,places) $$;

-- Only the unambiguous requests in the teacher's snapshot. Recheck after confirmation.
create function classroom.accept(cid uuid, requests uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ids uuid[];
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and not closed
    and expires_at>clock_timestamp() for update;
  if not found then raise exception 'Class unavailable'; end if;
  if cardinality(requests)>160 then raise exception 'Too many requests'; end if;
  select coalesce(array_agg(m.id),'{}'::uuid[]) into ids from public.class_members m
    where m.class_id=cid and m.state='waiting' and m.discard_at>clock_timestamp()
      and (requests is null or m.id=any(requests))
      and classroom.eligible(cid,m.account_id)
      and not exists(select from public.class_members x where x.class_id=cid and x.roll=m.roll
        and x.id<>m.id and (x.state in ('approved','leaving') or (x.state='waiting' and x.discard_at>now())))
      and (not exists(select from classroom.roster where class_id=cid)
        or exists(select from classroom.roster r where r.class_id=cid and r.roll=m.roll
          and classroom.name_key(r.full_name)=classroom.name_key(m.full_name)));
  if requests is not null then
    update public.class_members set state='approved',discard_at=null where class_id=cid and id=any(ids);
  end if;
  return to_jsonb(ids);
end $$;
create function public.class_accept(cid uuid,requests uuid[] default null) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.accept(cid,requests) $$;

-- Do not raise after counting an attempt: an exception would undo the count.
create function classroom.request_seat(letters text, learner text, number_text text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := classroom.caller(); cid uuid; normalized text := upper(btrim(number_text)); current_state text;
begin
  if uid is null then raise exception 'Sign in first'; end if;
  perform pg_advisory_xact_lock(74101,hashtext(uid::text));
  delete from classroom.join_attempts where account_id=uid and tried_at<=clock_timestamp()-interval '10 minutes';
  if (select count(*) from classroom.join_attempts where account_id=uid)>=5 then return 'wait'; end if;
  insert into classroom.join_attempts(account_id) values(uid);
  if letters is null or length(letters)>12 or upper(btrim(letters)) !~ '^[A-Z]{6}$'
    then return 'wrong code'; end if;
  if learner is null or length(btrim(learner)) not between 1 and 100 or learner ~ '[[:cntrl:]]'
     or normalized is null or normalized !~ '^[A-Z0-9][A-Z0-9./_-]{0,31}$'
  then return 'invalid input'; end if;
  select id into cid from public.classes where code=upper(btrim(letters))
    and owner_id<>uid and not closed and expires_at>now() for update;
  if not found then return 'wrong code'; end if;
  if not classroom.eligible(cid,uid) then return 'verified Google account required'; end if;
  select state into current_state from public.class_members where class_id=cid and account_id=uid;
  if found then return current_state; end if;
  if (select count(*) from public.class_members where class_id=cid)>=160 then return 'class full'; end if;
  current_state:='waiting';
  if not exists(select from public.class_members where class_id=cid and roll=normalized
      and (state in ('approved','leaving') or (state='waiting' and discard_at>now()))) then
    if exists(select from classroom.roster where class_id=cid) then
      if exists(select from classroom.roster r where r.class_id=cid and r.roll=normalized
          and classroom.name_key(r.full_name)=classroom.name_key(learner)) then current_state:='approved'; end if;
    else
      update public.classes set door_places=door_places-1 where id=cid and door_places>0
        and door_until>clock_timestamp();
      if found then current_state:='approved'; end if;
    end if;
  end if;
  insert into public.class_members(class_id,account_id,full_name,roll,state,discard_at)
    values(cid,uid,btrim(learner),normalized,current_state,case when current_state='waiting' then now()+interval '7 days' end);
  return current_state;
end $$;

-- A paste replaces this class's roster atomically. An empty paste is rejected.
-- Only unique waiting name/roll matches are approved. Ambiguity stays for review.
create function classroom.approve_list(cid uuid, pasted text) returns integer
language plpgsql security definer set search_path = '' as $$
declare line text; parts text[]; n integer:=0;
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and not closed
    and expires_at>now() for update;
  if not found then raise exception 'Class unavailable'; end if;
  if pasted is null or octet_length(pasted)>80000 then raise exception 'Invalid roster'; end if;
  update public.classes set door_until=null,door_places=0 where id=cid;
  delete from classroom.roster where class_id=cid;
  foreach line in array string_to_array(replace(pasted,E'\r\n',E'\n'),E'\n') loop
    if btrim(line)='' then continue; end if;
    parts:=regexp_match(line,E'^([^,\t]+)[,\t](.+)$');
    n:=n+1;
    if n>160 or parts is null then raise exception 'Invalid roster line %', n; end if;
    insert into classroom.roster(class_id,roll,full_name)
      values(cid,upper(btrim(parts[1])),btrim(parts[2]));
  end loop;
  if n=0 then raise exception 'Invalid roster'; end if;
  return jsonb_array_length(classroom.accept(cid,array(select id from public.class_members where class_id=cid and state='waiting')));
exception when unique_violation then raise exception 'Duplicate roll in roster';
end $$;

create function classroom.manage(cid uuid, action text, mid uuid) returns void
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
      update public.classes set closed=true,door_until=null,door_places=0 where id=cid;
    when 'delete' then
      delete from public.classes where id=cid;
    else raise exception 'Unknown action';
  end case;
exception when unique_violation then raise exception 'Roll already approved. Review the requests.';
end $$;

create function classroom.leave_class(cid uuid) returns void
language sql security definer set search_path = '' as $$
  update public.class_members set state='leaving', discard_at=now()+interval '7 days'
    where account_id=classroom.caller() and class_id=cid and state='approved';
$$;

-- Reopening is one owner-authorized transition. Never copy program text to history.
create function classroom.reopen(mid uuid,sid uuid,item text) returns integer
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
  update public.class_results set finished_at=null,revision=next_revision
    where member_id=mid and session_id=sid and task=item;
  return next_revision;
end $$;

-- Lock the membership before reading the result so two devices cannot silently
-- replace a finish, and an old queued completion cannot finish a new revision.
create function classroom.record_result(mid uuid, sid uuid, item text, done boolean,
  seconds integer, hints_used integer, attempts integer, source_text text, lines text[],expected_revision integer)
returns text language plpgsql security definer set search_path = '' as $$
declare cid uuid; received timestamptz; prior public.class_results; deadline timestamptz;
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
  if attempts<prior.tries or seconds<prior.active_seconds or hints_used<prior.hints then return 'older counters'; end if;
  insert into public.class_results as r
    (class_id,member_id,session_id,task,started_at,finished_at,active_seconds,hints,tries,program,commands)
    values(cid,mid,sid,item,received,case when done then received end,
      seconds,hints_used,attempts,source_text,lines)
  on conflict(member_id,session_id,task) do update set
    active_seconds=excluded.active_seconds,hints=excluded.hints,tries=excluded.tries,
    program=excluded.program,commands=excluded.commands,finished_at=excluded.finished_at;
  return 'saved';
end $$;

-- One active signup window per class. A replacement invalidates the old link.
-- The relative link keeps the random value in a URL fragment for a future client.
create function classroom.open_signup(cid uuid, amount integer, minutes_open integer) returns text
language plpgsql security definer set search_path = '' as $$
declare token uuid:=gen_random_uuid(); letters text;
begin
  select code into letters from public.classes where id=cid and owner_id=classroom.caller()
    and not closed and expires_at>clock_timestamp() for update;
  if not found or not exists(select from public.class_sessions where class_id=cid
      and opens_at<=now() and (closes_at is null or closes_at>clock_timestamp()))
    then raise exception 'Class unavailable'; end if;
  if exists(select from public.classes where id=cid and google_domain is not null)
    then raise exception 'This class requires a verified Google account'; end if;
  if minutes_open is null or minutes_open not in (10,20,30) or amount is null or amount not between 1 and 100 or
    (select count(*) from classroom.signup_windows where class_id=cid
      and opened_at>now()-interval '1 hour')>=12 then raise exception 'Class signup limit'; end if;
  update classroom.signup_windows set closed=true where class_id=cid and not closed;
  insert into classroom.signup_windows(fingerprint,class_id,places,minutes) values(sha256(uuid_send(token)),cid,amount,minutes_open);
  return '/#class-signup='||letters||'.'||token;
end $$;

-- Server only. A hold occupies a single place immediately. A definitive rejection
-- releases the hold by its private ID, never by a shared link or a client parameter.
create function classroom.signup_allowed(network_tag text, ticket uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid; ordinary integer; local_count integer; total integer;
  window_row classroom.signup_windows; hold uuid := gen_random_uuid();
begin
  if network_tag is null or network_tag !~ '^[0-9a-f]{32}$' then return null; end if;
  perform pg_advisory_xact_lock(74102,1);
  delete from private.knocks where at<=now()-interval '1 day';
  select count(*) filter(where who=network_tag and what='join'),count(*) filter(where who=network_tag),count(*)
    into ordinary,local_count,total from private.knocks
    where what in ('join','class_join') and at>now()-interval '1 hour';
  if total>=600 or local_count>=400 then return null; end if;
  if ticket is null then
    if ordinary>=300 then return null; end if;
  else
    select c.id into cid from public.classes c join classroom.signup_windows w on w.class_id=c.id
      where w.fingerprint=sha256(uuid_send(ticket)) and not c.closed and c.expires_at>clock_timestamp()
      for share of c;
    if not found then return null; end if;
    select * into window_row from classroom.signup_windows
      where fingerprint=sha256(uuid_send(ticket)) and class_id=cid and not closed
        and opened_at>clock_timestamp()-make_interval(mins=>minutes) for update;
    if not found or not exists(select from public.class_sessions s where s.class_id=cid
          and s.opens_at<=now() and (s.closes_at is null or s.closes_at>clock_timestamp()))
      or (select count(*) from classroom.signup_holds where window_id=window_row.id)>=window_row.places
      or (select count(*) from classroom.signup_holds h join classroom.signup_windows w on w.id=h.window_id
          where w.class_id=cid and h.reserved_at>now()-interval '1 hour')>=100
      then return null; end if;
    insert into classroom.signup_holds(id,window_id) values(hold,window_row.id);
  end if;
  insert into private.knocks(who,what) values(network_tag,case when ticket is null then 'join' else 'class_join' end);
  return hold;
end $$;

create function classroom.release_signup(reservation_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from classroom.signup_holds where id=reservation_id;
$$;

create function classroom.purge() returns void language plpgsql security definer set search_path = '' as $$
begin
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

-- Expose only invoker wrappers. Grant the matching private routines explicitly.
create function public.class_create(label text, months integer default 6, domain_name text default null) returns uuid
language sql security invoker set search_path = '' as $$ select classroom.make_class(label,months,domain_name) $$;
create function public.class_code(cid uuid) returns text
language sql stable security invoker set search_path = '' as $$ select classroom.code_for(cid) $$;
create function public.class_session(cid uuid,label text,items text[],opening timestamptz default null,closing timestamptz default null)
returns uuid language sql security invoker set search_path = '' as $$ select classroom.add_session(cid,label,items,opening,closing) $$;
create function public.class_join(letters text,learner text,number_text text) returns text
language sql security invoker set search_path = '' as $$ select classroom.request_seat(letters,learner,number_text) $$;
create function public.class_approve_list(cid uuid,pasted text) returns integer
language sql security invoker set search_path = '' as $$ select classroom.approve_list(cid,pasted) $$;
create function public.class_manage(cid uuid,action text,mid uuid default null) returns void
language sql security invoker set search_path = '' as $$ select classroom.manage(cid,action,mid) $$;
create function public.class_leave(cid uuid) returns void
language sql security invoker set search_path = '' as $$ select classroom.leave_class(cid) $$;
create function public.class_reopen(mid uuid,sid uuid,item text) returns integer
language sql security invoker set search_path = '' as $$ select classroom.reopen(mid,sid,item) $$;
create function public.class_result(mid uuid,sid uuid,item text,done boolean,seconds integer,hints_used integer,
  attempts integer,source_text text default '',lines text[] default '{}',expected_revision integer default 0) returns text
language sql security invoker set search_path = '' as $$
  select classroom.record_result(mid,sid,item,done,seconds,hints_used,attempts,source_text,lines,expected_revision)
$$;
create function public.class_link(cid uuid,amount integer, minutes_open integer default 10) returns text
language sql security invoker set search_path = '' as $$ select classroom.open_signup(cid,amount,minutes_open) $$;
create function public.class_signup(network_tag text,ticket uuid default null) returns uuid
language sql security invoker set search_path = '' as $$ select classroom.signup_allowed(network_tag,ticket) $$;

create function public.class_release(reservation_id uuid) returns void
language sql security invoker set search_path = '' as $$ select classroom.release_signup(reservation_id) $$;

create function classroom.roster(cid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not classroom.owns(cid) then raise exception 'Class unavailable'; end if;
  return coalesce((select jsonb_object_agg(roll,full_name) from classroom.roster where class_id=cid),'{}');
end $$;
create function public.class_roster(cid uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.roster(cid) $$;

create function classroom.confirm_name(cid uuid,mid uuid,listed text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform from public.classes where id=cid and owner_id=classroom.caller() and not closed
    and expires_at>now() for update;
  if not found then raise exception 'Class unavailable'; end if;
  update public.class_members m set state='approved',discard_at=null
    where m.id=mid and m.class_id=cid and m.state='waiting' and m.discard_at>now()
      and classroom.eligible(cid,m.account_id)
      and exists(select from classroom.roster r where r.class_id=cid and r.roll=m.roll and r.full_name=listed);
  if not found then raise exception 'Request or roster changed. Review the names again.'; end if;
exception when unique_violation then raise exception 'Roll already approved. Review the requests.';
end $$;
create function public.class_confirm_name(cid uuid,mid uuid,listed text) returns void
language sql security invoker set search_path = '' as $$ select classroom.confirm_name(cid,mid,listed) $$;

revoke all on function classroom.roster(uuid), public.class_roster(uuid),
  classroom.confirm_name(uuid,uuid,text), public.class_confirm_name(uuid,uuid,text) from public,anon,authenticated,service_role;
create function classroom.request(mid uuid,learner text,number_text text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if learner is null and number_text is null then
    delete from public.class_members where id=mid and state='waiting' and account_id=classroom.caller();
  else
    -- Replace the id to invalidate pending actions against an older spelling.
    update public.class_members m set id=gen_random_uuid(),full_name=btrim(learner),roll=upper(btrim(number_text))
      where m.id=mid and m.state='waiting' and m.discard_at>now() and m.account_id=classroom.caller()
        and classroom.eligible(m.class_id,m.account_id)
        and exists(select from public.classes c where c.id=m.class_id and not c.closed and c.expires_at>now());
  end if;
  if not found then raise exception 'Request unavailable'; end if;
end $$;
create function public.class_request(mid uuid,learner text,number_text text) returns void
language sql security invoker set search_path = '' as $$ select classroom.request(mid,learner,number_text) $$;

revoke all on function classroom.request(uuid,text,text), public.class_request(uuid,text,text) from public,anon,authenticated,service_role;
create function classroom.directory() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid:=classroom.caller();
begin
  if uid is null then raise exception 'Sign in first'; end if;
  return jsonb_build_object(
    'teacher',exists(select from classroom.teachers where account_id=uid),
    'owned',coalesce((select jsonb_agg(jsonb_build_object('id',id,'title',title,'closed',closed) order by title)
      from public.classes where owner_id=uid and expires_at>now()),'[]'),
    'requests',coalesce((select jsonb_agg(to_jsonb(m)||jsonb_build_object('title',case when m.state='approved' then c.title end))
      from public.class_members m join public.classes c on c.id=m.class_id
      where m.account_id=uid and c.expires_at>now() and (m.state in ('waiting','refused') and m.discard_at>now()
        or m.id=classroom.seat(c.id))),'[]'));
end $$;
create function public.class_directory() returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.directory() $$;

create function classroom.board(cid uuid,sid uuid,known jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare owner boolean:=classroom.owns(cid); mine uuid:=classroom.seat(cid);
  meta jsonb; people jsonb; tag text;
begin
  if not owner and mine is null then raise exception 'Class unavailable'; end if;
  select jsonb_build_object('id',id,'title',title,'teacher',owner,'domain',google_domain,'closed',closed,
    'expires',expires_at,'archived',owner and exists(select from classroom.archives where class_id=cid and expires_at>now()),'code',case when owner and not closed then code end,
    'sessions',coalesce((select jsonb_agg(to_jsonb(s) order by opens_at desc,id) from public.class_sessions s
      where s.class_id=cid and (owner or s.opens_at<=now())),'[]'))
    into meta from public.classes where id=cid;
  -- Poll with one tag per row. Programs are only returned on explicit inspection.
  with marks as (
    select r.member_id,jsonb_agg((to_jsonb(r)-'program'-'commands')||jsonb_build_object('reopened_at',a.reopened_at)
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
create function public.class_board(cid uuid,sid uuid,known jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.board(cid,sid,known) $$;

create function classroom.inspect(mid uuid,sid uuid,item text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare detail jsonb;
begin
  select to_jsonb(r)||jsonb_build_object('history',coalesce((select jsonb_agg(to_jsonb(a) order by revision)
    from public.class_reopens a where a.member_id=mid and a.session_id=sid and a.task=item),'[]'))
    into detail from public.class_results r where r.member_id=mid and r.session_id=sid and r.task=item
    and (classroom.owns(r.class_id) or r.member_id=classroom.seat(r.class_id));
  return detail;

end $$;
create function public.class_inspect(mid uuid,sid uuid,item text) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.inspect(mid,sid,item) $$;

revoke all on function classroom.directory(), public.class_directory(),
  classroom.board(uuid,uuid,jsonb), public.class_board(uuid,uuid,jsonb),
  classroom.inspect(uuid,uuid,text), public.class_inspect(uuid,uuid,text) from public,anon,authenticated,service_role;
create function classroom.submit(batch jsonb) returns jsonb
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
      outcome:=classroom.record_result((entry->>'mid')::uuid,(entry->>'sid')::uuid,entry->>'item',
        (entry->>'done')::boolean,(entry->>'seconds')::integer,(entry->>'hints_used')::integer,
        (entry->>'attempts')::integer,entry->>'source_text',array(select jsonb_array_elements_text(entry->'lines')),
        (entry->>'expected_revision')::integer);
    exception when raise_exception then outcome:=sqlerrm;
      when data_exception then outcome:='Invalid submission';
    end;
    outcomes:=outcomes||jsonb_build_array(outcome);
  end loop;
  return outcomes;
end $$;
create function public.class_submit(batch jsonb) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.submit(batch) $$;

revoke all on function classroom.submit(jsonb), public.class_submit(jsonb) from public,anon,authenticated,service_role;
create function classroom.backup(cid uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare snapshot text; until_at timestamptz;
begin
  select expires_at into until_at from public.classes where id=cid and owner_id=classroom.caller()
    and expires_at>now() for share;
  if not found then raise exception 'Class unavailable'; end if;
  -- A single MVCC snapshot. Never export invitation credentials or registration holds.
  select jsonb_build_object('format','nodetorobot.class.1','settings',to_jsonb(c)-'code'-'door_until'-'door_places',
    'sessions',coalesce((select jsonb_agg(to_jsonb(s) order by id) from public.class_sessions s where class_id=cid),'[]'),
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
create function public.class_backup(cid uuid) returns text
language sql security invoker set search_path = '' as $$ select classroom.backup(cid) $$;

create function classroom.restore(payload text) returns uuid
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
  insert into classroom.roster select cid,key,value from jsonb_each_text(x->'roster');
  -- A restored file cannot impersonate students or give them access. Keep the
  -- historical record separately with its original expiry and no live membership.
  select coalesce(jsonb_agg(v),'[]') into old from jsonb_array_elements(x->'earlier') v
    where (v#>>'{settings,expires_at}')::timestamptz>now();
  insert into classroom.archives values(cid,deadline,old||jsonb_build_array(x-'earlier'));
  return cid;
end $$;
create function public.class_restore(payload text) returns uuid
language sql security invoker set search_path = '' as $$ select classroom.restore(payload) $$;

create function classroom.archive(cid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not classroom.owns(cid) then raise exception 'Class unavailable'; end if;
  return coalesce((select jsonb_agg(v) from classroom.archives a cross join lateral jsonb_array_elements(a.records) v
    where a.class_id=cid and a.expires_at>now() and (v#>>'{settings,expires_at}')::timestamptz>now()),'[]');
end $$;
create function public.class_archive(cid uuid) returns jsonb
language sql security invoker set search_path = '' as $$ select classroom.archive(cid) $$;

revoke all on function classroom.backup(uuid), public.class_backup(uuid),
  classroom.restore(text), public.class_restore(text),
  classroom.archive(uuid), public.class_archive(uuid) from public,anon,authenticated,service_role;
revoke all on all functions in schema classroom from public, anon, authenticated, service_role;
revoke all on function public.class_approve_list(uuid,text), public.class_create(text,integer,text), public.class_code(uuid),
  public.class_session(uuid,text,text[],timestamptz,timestamptz), public.class_join(text,text,text),
  public.class_manage(uuid,text,uuid), public.class_leave(uuid),
  public.class_reopen(uuid,uuid,text), public.class_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer),
  public.class_link(uuid,integer,integer), public.class_release(uuid), public.class_signup(text,uuid) from public, anon, authenticated, service_role;

revoke all on function public.class_door(uuid,integer,integer), public.class_accept(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function classroom.door(uuid,integer,integer),public.class_door(uuid,integer,integer),
  classroom.accept(uuid,uuid[]),public.class_accept(uuid,uuid[]) to authenticated;
grant execute on function classroom.roster(uuid), public.class_roster(uuid),
  classroom.confirm_name(uuid,uuid,text), public.class_confirm_name(uuid,uuid,text) to authenticated;
grant execute on function classroom.request(uuid,text,text), public.class_request(uuid,text,text) to authenticated;
grant execute on function classroom.directory(), public.class_directory(),
  classroom.board(uuid,uuid,jsonb), public.class_board(uuid,uuid,jsonb),
  classroom.inspect(uuid,uuid,text), public.class_inspect(uuid,uuid,text) to authenticated;
grant execute on function classroom.submit(jsonb), public.class_submit(jsonb) to authenticated;
grant execute on function classroom.backup(uuid), public.class_backup(uuid),
  classroom.restore(text), public.class_restore(text),
  classroom.archive(uuid), public.class_archive(uuid) to authenticated;
grant execute on function classroom.caller(), classroom.own_request(uuid), classroom.owns(uuid), classroom.seat(uuid), classroom.approve_list(uuid,text), classroom.make_class(text,integer,text),
  classroom.code_for(uuid), classroom.add_session(uuid,text,text[],timestamptz,timestamptz),
  classroom.request_seat(text,text,text), classroom.manage(uuid,text,uuid), classroom.leave_class(uuid),
  classroom.reopen(uuid,uuid,text), classroom.record_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer), classroom.open_signup(uuid,integer,integer),
  public.class_approve_list(uuid,text), public.class_create(text,integer,text), public.class_code(uuid),
  public.class_session(uuid,text,text[],timestamptz,timestamptz), public.class_join(text,text,text),
  public.class_manage(uuid,text,uuid), public.class_leave(uuid),
  public.class_reopen(uuid,uuid,text), public.class_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer), public.class_link(uuid,integer,integer)
  to authenticated;
grant execute on function public.class_release(uuid), public.class_signup(text,uuid), classroom.signup_allowed(text,uuid), classroom.release_signup(uuid) to service_role;

-- Reuse the existing twice-daily POST to awake(). It still returns only server time.
-- Throttle cleanup even if someone repeatedly calls this public health check.
create table classroom.maintenance (
  singleton boolean primary key check(singleton),
  last_run timestamptz not null
);
alter table classroom.maintenance enable row level security;
revoke all on classroom.maintenance from public, anon, authenticated, service_role;
insert into classroom.maintenance values(true,'-infinity');
create function private.class_heartbeat() returns timestamptz
language plpgsql security definer set search_path = '' as $$
begin
  update classroom.maintenance set last_run=now() where last_run<=now()-interval '10 minutes';
  if found then perform classroom.purge(); end if;
  return now();
end $$;
revoke all on function private.class_heartbeat() from public, anon, authenticated, service_role;
grant execute on function private.class_heartbeat() to anon;
create or replace function public.awake() returns timestamptz language sql volatile security invoker set search_path = '' as $$
  select private.class_heartbeat();
$$;
revoke all on function public.awake() from public, authenticated;
grant execute on function public.awake() to anon;
commit;
