-- Apply after 001_classes.sql. A class can stay open for everybody who has the code:
-- minutes -1 in class_door. Name and roll number are enough then. A roll number that
-- is already taken still waits for the teacher.
begin;
create or replace function classroom.door(cid uuid, minutes integer, places integer) returns jsonb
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
  elsif minutes=-1 and places is null then
    if listed then raise exception 'Clear the list before opening the class.'; end if;
    update public.classes set door_until='infinity',door_places=160 where id=cid returning * into c;
  elsif minutes is not null or places is not null then
    if listed then raise exception 'Clear the list before opening the class.'; end if;
    if minutes is null or minutes not in (10,20,30) or places is null or places not between 1 and available
      then raise exception 'Choose 10, 20 or 30 minutes and up to % available places.',available; end if;
    update public.classes set door_until=clock_timestamp()+make_interval(mins=>minutes),door_places=places
      where id=cid returning * into c;
  end if;
  left_seconds:=case when isfinite(c.door_until) then greatest(0,ceil(extract(epoch from c.door_until-clock_timestamp()))::integer) else 0 end;
  return jsonb_build_object('always',coalesce(c.door_until='infinity',false),'listed',listed,'available',available,
    'seconds',case when c.door_places>0 and available>0 then left_seconds else 0 end,
    'places',case when left_seconds>0 then least(c.door_places,available) else 0 end);
end $$;

create or replace function classroom.request_seat(letters text, learner text, number_text text) returns text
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
      update public.classes set door_places=door_places-(case when isfinite(door_until) then 1 else 0 end) where id=cid and door_places>0
        and door_until>clock_timestamp();
      if found then current_state:='approved'; end if;
    end if;
  end if;
  insert into public.class_members(class_id,account_id,full_name,roll,state,discard_at)
    values(cid,uid,btrim(learner),normalized,current_state,case when current_state='waiting' then now()+interval '7 days' end);
  return current_state;
end $$;
commit;
