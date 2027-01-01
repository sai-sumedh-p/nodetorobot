-- Destructive to Stage C class data only. Revert the account function first.
begin;
create or replace function public.awake() returns timestamptz language sql stable security invoker set search_path = '' as $$
  select now();
$$;
drop function classroom.copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz),
  public.class_copy_lessons(uuid,uuid,uuid,text,timestamptz,timestamptz);
drop function classroom.room(uuid,text),
  public.class_room(uuid,text),
  classroom.checkin(uuid,text),
  public.class_checkin(uuid,text);
drop table classroom.checkins,classroom.rooms;
drop function classroom.programs(uuid,text),
  public.class_programs(uuid,text);
drop function private.class_heartbeat();
drop function classroom.door(uuid,integer,integer),public.class_door(uuid,integer,integer),
  classroom.accept(uuid,uuid[]),public.class_accept(uuid,uuid[]),classroom.name_key(text);
drop function classroom.backup(uuid), public.class_backup(uuid),
  classroom.restore(text), public.class_restore(text),
  classroom.archive(uuid), public.class_archive(uuid);
drop function classroom.submit(jsonb), public.class_submit(jsonb);
drop function classroom.directory(), public.class_directory(),
  classroom.board(uuid,uuid,jsonb), public.class_board(uuid,uuid,jsonb),
  classroom.inspect(uuid,uuid,text), public.class_inspect(uuid,uuid,text);
drop function classroom.request(uuid,text,text), public.class_request(uuid,text,text);
drop function classroom.roster(uuid), public.class_roster(uuid),
  classroom.confirm_name(uuid,uuid,text), public.class_confirm_name(uuid,uuid,text);
drop function public.class_approve_list(uuid,text), public.class_create(text,integer,text), public.class_code(uuid),
  public.class_session(uuid,text,text[],timestamptz,timestamptz), public.class_join(text,text,text),
  public.class_manage(uuid,text,uuid), public.class_leave(uuid),
  public.class_reopen(uuid,uuid,text), public.class_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer),
  public.class_link(uuid,integer,integer), public.class_signup(text,uuid), public.class_release(uuid);
drop function classroom.save_question(uuid,jsonb),public.class_save_question(uuid,jsonb),
  classroom.question(uuid,text),public.class_question(uuid,text),classroom.review(uuid,uuid,text,integer,boolean),
  public.class_review(uuid,uuid,text,integer,boolean),classroom.valid_question(jsonb);
drop table classroom.assignments,classroom.archives,classroom.receipts,classroom.roster,public.class_reopens,public.class_results,public.class_members,public.class_sessions,classroom.signup_holds,classroom.signup_windows,public.classes;
drop function classroom.own_request(uuid), classroom.owns(uuid), classroom.seat(uuid), classroom.eligible(uuid,uuid), classroom.approve_list(uuid,text), classroom.make_class(text,integer,text),
  classroom.code_for(uuid), classroom.add_session(uuid,text,text[],timestamptz,timestamptz),
  classroom.request_seat(text,text,text), classroom.manage(uuid,text,uuid), classroom.leave_class(uuid),
  classroom.reopen(uuid,uuid,text), classroom.record_result(uuid,uuid,text,boolean,integer,integer,integer,text,text[],integer,text),
  classroom.open_signup(uuid,integer,integer), classroom.signup_allowed(text,uuid), classroom.release_signup(uuid), classroom.purge();
drop function classroom.caller();
drop table classroom.teachers,classroom.join_attempts,classroom.maintenance;
drop schema classroom;
do $$ begin
  if to_regclass('private.knocks') is not null then delete from private.knocks where what='class_join'; end if;
end $$;
commit;
