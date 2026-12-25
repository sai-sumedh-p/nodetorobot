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
create or replace function public.awake() returns timestamptz language sql stable security invoker set search_path = '' as $$
  select now();
$$;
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
