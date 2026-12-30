-- The database of NodeToRobot: the progress of each account, and the accounts.
-- Open your project on supabase.com, go to "SQL Editor", paste all of this and
-- press "Run". It can be run again at any time and does not delete anything.

create table if not exists public.progress (
  user_id    uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  -- Progress has a few kilobytes. Nobody can use this table as free storage.
  constraint progress_is_small check (octet_length(data::text) <= 100000)
);

-- Nobody can see or change the row of somebody else. The key in config.js is
-- public, so these rules are what protects the data.
alter table public.progress enable row level security;

drop policy if exists "read your own"   on public.progress;
drop policy if exists "add your own"    on public.progress;
drop policy if exists "change your own" on public.progress;
drop policy if exists "delete your own" on public.progress;
create policy "read your own"   on public.progress for select to authenticated using ((select auth.uid()) = user_id);
create policy "add your own"    on public.progress for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "change your own" on public.progress for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete your own" on public.progress for delete to authenticated using ((select auth.uid()) = user_id);

-- Since October 2026, Supabase opens new tables to nobody. This opens it to
-- people who are signed in, and only for what the site does.
revoke all on table public.progress from anon, authenticated;
grant select, insert, update, delete on table public.progress to authenticated;

-- The time of the last change comes from the server, not from the browser.
create or replace function public.progress_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.progress_touch() from public, anon, authenticated;
drop trigger if exists progress_touch on public.progress;
create trigger progress_touch before insert or update on public.progress for each row execute function public.progress_touch();

-- "Delete my account" on the progress page. The part with the rights to do it
-- is in a schema that cannot be reached from outside, and it can only delete
-- the account that is asking. The row above goes with it.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
create or replace function private.delete_account() returns void language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function private.delete_account() from public, anon;
grant execute on function private.delete_account() to authenticated;
create or replace function public.delete_me() returns void language sql security invoker set search_path = '' as $$
  select private.delete_account();
$$;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;

-- Supabase pauses a free project that gets too few questions. A timer calls
-- this a few times each day (see the folder "awake"). It only tells the time.
-- Preserve class expiry even when this base file is applied again after the migration.
create or replace function public.awake() returns timestamptz language plpgsql volatile security invoker set search_path = '' as $$
begin
  if to_regprocedure('private.class_heartbeat()') is not null then
    return private.class_heartbeat();
  end if;
  return now();
end $$;
revoke all on function public.awake() from public, authenticated;
grant execute on function public.awake() to anon;

-- Accounts with a user name and a password, without an e-mail address.
-- They are made by the server function "account" (supabase/functions/account).

-- The rescue key of an account, as a hash. With it, a new password can be set.
create table if not exists private.rescue (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  key_hash text not null,
  made_at  timestamptz not null default now()
);

-- How often somebody knocked in the last hours, so that nobody can make
-- thousands of accounts or guess keys. "who" is a keyed hash of the network
-- address, never the address itself, and is deleted after a day.
create table if not exists private.knocks (
  who  text not null,
  what text not null,
  at   timestamptz not null default now()
);
create index if not exists knocks_by_who on private.knocks (what, who, at);
create index if not exists knocks_by_time on private.knocks (at);
alter table private.rescue enable row level security;
alter table private.knocks enable row level security;
revoke all on private.rescue, private.knocks from public, anon, authenticated;

-- Counts one more knock and says whether it is still within the limits:
-- so many for one network, and so many for everybody, within one hour.
create or replace function public.account_knock(p_who text, p_what text, p_each integer, p_all integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  mine integer;
  everybody integer;
begin
  delete from private.knocks where at < now() - interval '1 day';
  select count(*) filter (where who = p_who), count(*) into mine, everybody
    from private.knocks where what = p_what and at > now() - interval '1 hour';
  if mine >= p_each or everybody >= p_all then
    return false;
  end if;
  insert into private.knocks (who, what) values (p_who, p_what);
  return true;
end $$;

-- Keeps the hash of a new rescue key.
create or replace function public.account_keep_key(p_user uuid, p_hash text)
returns void language sql security definer set search_path = '' as $$
  insert into private.rescue (user_id, key_hash) values (p_user, p_hash)
  on conflict (user_id) do update set key_hash = excluded.key_hash, made_at = now();
$$;

-- The account that belongs to an address and a rescue key, or nothing.
create or replace function public.account_by_key(p_email text, p_hash text)
returns uuid language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u join private.rescue r on r.user_id = u.id
   where lower(u.email) = lower(p_email) and r.key_hash = p_hash;
$$;

-- Only the server function may use these three.
revoke all on function public.account_knock(text, text, integer, integer) from public, anon, authenticated;
revoke all on function public.account_keep_key(uuid, text) from public, anon, authenticated;
revoke all on function public.account_by_key(text, text) from public, anon, authenticated;
grant execute on function public.account_knock(text, text, integer, integer) to service_role;
grant execute on function public.account_keep_key(uuid, text) to service_role;
grant execute on function public.account_by_key(text, text) to service_role;

-- "Report a problem". Reports come in through the server function "report"
-- (supabase/functions/report). Only the owner of the site can read them, and
-- they are deleted after a year.
create table if not exists public.reports (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  state  text not null default 'new' check (state in ('new', 'done')),
  page   text not null default '' check (char_length(page) <= 300),
  text   text not null check (char_length(text) between 1 and 4000),
  answer text not null default '' check (char_length(answer) <= 200),
  facts  text not null default '' check (char_length(facts) <= 9000)
);
comment on column public.reports.answer is 'How the visitor wants to be reached, if at all';
comment on column public.reports.facts is 'Page, browser and terminal, as the visitor saw it before sending';
alter table public.reports enable row level security;
revoke all on table public.reports from anon, authenticated;
grant select on table public.reports to authenticated;
grant update (state) on table public.reports to authenticated;

-- Who owns the site. A row is added by hand, in the SQL Editor:
--   insert into private.owners select id from auth.users where email = '...';
create table if not exists private.owners (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table private.owners enable row level security;
revoke all on private.owners from public, anon, authenticated;
create or replace function private.is_owner() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.owners where user_id = (select auth.uid()));
$$;
revoke all on function private.is_owner() from public, anon;
grant execute on function private.is_owner() to authenticated;
drop policy if exists "the owner reads"     on public.reports;
drop policy if exists "the owner ticks off" on public.reports;
create policy "the owner reads"     on public.reports for select to authenticated using ((select private.is_owner()));
create policy "the owner ticks off" on public.reports for update to authenticated using ((select private.is_owner())) with check ((select private.is_owner()));

-- Keeps one report. Only the server function may call it.
create or replace function public.report_keep(p_page text, p_text text, p_answer text, p_facts text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  number bigint;
begin
  delete from public.reports where at < now() - interval '1 year';
  insert into public.reports (page, text, answer, facts)
    values (left(p_page, 300), left(p_text, 4000), left(p_answer, 200), left(p_facts, 9000))
    returning id into number;
  return number;
end $$;
revoke all on function public.report_keep(text, text, text, text) from public, anon, authenticated;
grant execute on function public.report_keep(text, text, text, text) to service_role;

-- How many reports nobody has read yet: only the number, for a timer that
-- tells the owner once a day. It says nothing about what is in them.
create or replace function private.waiting() returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.reports where state = 'new';
$$;
revoke all on function private.waiting() from public;
grant usage on schema private to anon;
grant execute on function private.waiting() to anon;
create or replace function public.reports_waiting() returns integer language sql stable security invoker set search_path = '' as $$
  select private.waiting();
$$;
revoke all on function public.reports_waiting() from public, authenticated;
grant execute on function public.reports_waiting() to anon;
