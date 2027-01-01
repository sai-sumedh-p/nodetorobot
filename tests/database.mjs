// node tests/database.mjs [FOLDER]   Runs supabase/schema.sql in a real
// Postgres (PGlite) and tries to break its rules. PGlite is not part of this
// project. FOLDER is where "npm install @electric-sql/pglite" was run.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

let PGlite;
try {
  PGlite = (
    await import(
      process.argv[2]
        ? pathToFileURL(createRequire(join(resolve(process.argv[2]), 'x.js')).resolve('@electric-sql/pglite'))
            .href
        : '@electric-sql/pglite'
    )
  ).PGlite;
} catch {
  if (process.argv[2]) {
    console.error('PGlite could not be loaded from the requested test folder.');
    process.exit(1);
  }
  console.log('skipped: PGlite is not installed');
  process.exit(0);
}
const db = new PGlite();
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
// What Supabase brings along: roles, the auth schema, and who is asking.
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; grant usage on schema auth to anon, authenticated; create table auth.users (id uuid primary key, email text);
create table auth.identities (user_id uuid references auth.users(id) on delete cascade, provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$; grant execute on function auth.uid() to anon, authenticated;`);
const sql = await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
// Also start from a completely empty app database in the reverse installation order.
for (const step of ['001_classes', '002_open_classes', '003_assignments', '004_rooms_and_copies'])
  await db.exec(await readFile(new URL('../supabase/migrations/' + step + '.sql', import.meta.url), 'utf8'));
await db.exec(sql);
await db.exec('set role anon; select public.awake(); reset role');
check(
  'class migration first, then base schema runs cleanup',
  (await db.query("select last_run > now()-interval '1 minute' as ok from classroom.maintenance")).rows[0].ok,
);
await db.exec(await readFile(new URL('../supabase/rollback/001_classes.sql', import.meta.url), 'utf8'));
await db.exec(sql);
await db.exec(sql);
check('the file can be run twice', true);
const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
await db.exec(`insert into auth.users values ('${A}', 'a@example.com'), ('${B}', 'b@example.com')`);
const as = async (who, q, args = [], claims = {}) => {
  let r;
  try {
    r = await db.transaction(async (t) => {
      await t.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(who ? { ...claims, sub: who } : {}),
      ]);
      await t.exec(`set local role ${who ? 'authenticated' : 'anon'}`);
      return t.query(q, args);
    });
    return { rows: r.rows, n: r.affectedRows };
  } catch (e) {
    return { error: e.message };
  }
};
const put =
  'insert into public.progress (user_id, data) values ($1, $2) on conflict (user_id) do update set data = excluded.data';
check('a signed-in person can save', !(await as(A, put, [A, { xp: 1 }])).error);
check('and save again', !(await as(A, put, [A, { xp: 2 }])).error);
check('another one, too', !(await as(B, put, [B, { xp: 9 }])).error);
const mine = await as(A, 'select * from public.progress');
check(
  'sees only the own row',
  mine.rows?.length === 1 && mine.rows[0].data.xp === 2,
  JSON.stringify(mine.rows?.map((r) => r.data)),
);
const steal = await as(A, put, [B, { xp: 0 }]);
check("cannot overwrite somebody else's row", /row-level security/.test(steal.error || ''), steal.error);
check(
  "cannot change somebody else's row",
  (await as(A, 'update public.progress set data = $1 where user_id = $2', [{ xp: 0 }, B])).n === 0,
);
check(
  'cannot give the own row away',
  /row-level security|duplicate key/.test(
    (await as(A, 'update public.progress set user_id = $1', [B])).error || '',
  ),
);
check(
  "cannot delete somebody else's row",
  (await as(A, 'delete from public.progress where user_id = $1', [B])).n === 0,
);
for (const q of [
  'select * from public.progress',
  "insert into public.progress (user_id, data) values ('" + A + "', '{}')",
  'delete from public.progress',
  'select public.delete_me()',
  'select private.delete_account()',
]) {
  const r = await as(null, q);
  check(
    `without signing in: ${q.slice(0, 44)}`,
    /permission denied/.test(r.error || ''),
    r.error || 'it worked',
  );
}
const time = await as(null, 'select public.awake() as t');
check(
  'the timer can ask for the time',
  Math.abs(new Date(time.rows?.[0]?.t) - Date.now()) < 60000,
  time.error,
);
const big = await as(A, put, [A, { x: 'y'.repeat(120000) }]);
check('a very large row is refused', /progress_is_small/.test(big.error || ''), big.error);
const t = await as(
  A,
  "update public.progress set updated_at = '2000-01-01' where user_id = $1 returning updated_at",
  [A],
);
check('the time comes from the server', new Date(t.rows?.[0]?.updated_at).getFullYear() > 2020);
check(
  'nobody can read the accounts',
  /permission denied/.test((await as(A, 'select * from auth.users')).error || ''),
);
// ---- accounts with a user name: only the server function gets in ----
const server = async (q, args = []) => {
  try {
    const r = await db.transaction(async (t) => {
      await t.exec('set local role service_role');
      return t.query(q, args);
    });
    return { rows: r.rows };
  } catch (e) {
    return { error: e.message };
  }
};
const HASH = 'a'.repeat(64);
for (const [who, name] of [
  [A, 'signed in'],
  [null, 'not signed in'],
])
  for (const q of [
    "select public.account_knock('x', 'join', 9, 9)",
    `select public.account_keep_key('${B}', 'mine')`,
    `select public.account_by_key('b@example.com', '${HASH}')`,
    'select * from private.rescue',
    'select * from private.knocks',
  ]) {
    const r = await as(who, q);
    check(`${name}: ${q.slice(0, 44)}`, /permission denied/.test(r.error || ''), r.error || 'it worked');
  }
await server('select public.account_keep_key($1, $2)', [B, HASH]);
const byKey = async (mail, key) =>
  (await server('select public.account_by_key($1, $2) as id', [mail, key])).rows?.[0]?.id;
check('the rescue key finds its account', (await byKey('B@Example.com', HASH)) === B);
check('a wrong key finds nothing', (await byKey('b@example.com', 'b'.repeat(64))) === null);
check('a key does not open another account', (await byKey('a@example.com', HASH)) === null);
await server('select public.account_keep_key($1, $2)', [B, 'c'.repeat(64)]);
check('a new key replaces the old one', (await byKey('b@example.com', HASH)) === null);
const knock = async (who) =>
  (await server("select public.account_knock($1, 'join', 3, 5) as ok", [who])).rows?.[0]?.ok;
const knocks = [];
for (const who of ['net1', 'net1', 'net1', 'net1', 'net2', 'net2', 'net3']) knocks.push(await knock(who));
check(
  'one network gets three tries, and all together five',
  JSON.stringify(knocks) === JSON.stringify([true, true, true, false, true, true, false]),
  JSON.stringify(knocks),
);
await db.exec("update private.knocks set at = at - interval '2 days'");
await knock('net9');
check(
  'old knocks are deleted after a day',
  (await db.query('select count(*)::int as n from private.knocks')).rows[0].n === 1,
);

check('a person can delete the own account', !(await as(A, 'select public.delete_me()')).error);
const left = await db.query('select id from auth.users');
const rows = await db.query('select user_id from public.progress');
check(
  'and only that one, with its progress',
  left.rows.length === 1 && left.rows[0].id === B && rows.rows.length === 1 && rows.rows[0].user_id === B,
);
await db.query('delete from auth.users where id = $1', [B]);
check(
  'the rescue key goes with the account',
  (await db.query('select count(*)::int as n from private.rescue')).rows[0].n === 0,
);
// ---- reports: anybody can send one, only the owner can read them ----
const OWNER = '00000000-0000-4000-8000-00000000000c';
await db.exec(`insert into auth.users values ('${OWNER}', 'c@example.com')`);
const sent = await server(
  "select public.report_keep('/levels/1-2', 'It does not go on.', 'x@example.com', 'Terminal: ...') as id",
);
check('the server function keeps a report', Number(sent.rows?.[0]?.id) === 1, sent.error);
await server("select public.report_keep('/', 'A wrong word.', '', '')");
check(
  'a very long one is cut, not refused',
  !(await server("select public.report_keep('/', repeat('x', 9000), '', repeat('y', 20000))")).error,
);
check(
  'an empty one is refused',
  /reports_text_check/.test((await server("select public.report_keep('/', '', '', '')")).error || ''),
);
for (const [who, name] of [
  [A, 'signed in'],
  [null, 'not signed in'],
])
  for (const q of [
    "select public.report_keep('/', 'spam', '', '')",
    "insert into public.reports (text) values ('spam')",
    'delete from public.reports',
    'select * from private.owners',
    `insert into private.owners values ('${A}')`,
  ]) {
    const r = await as(who, q);
    check(`${name}: ${q.slice(0, 44)}`, /permission denied/.test(r.error || ''), r.error || 'it worked');
  }
check(
  'without signing in, nobody reads reports',
  /permission denied/.test((await as(null, 'select * from public.reports')).error || ''),
);
check('another person reads none of them', (await as(A, 'select * from public.reports')).rows?.length === 0);
check('and cannot change them', (await as(A, "update public.reports set state = 'done'")).n === 0);
await db.exec(`insert into private.owners values ('${OWNER}')`);
check('the owner reads all of them', (await as(OWNER, 'select * from public.reports')).rows?.length === 3);
check(
  'the owner ticks one off',
  (await as(OWNER, "update public.reports set state = 'done' where id = 1")).n === 1,
);
check(
  'but does not change what somebody wrote',
  /permission denied/.test((await as(OWNER, "update public.reports set text = 'nice site'")).error || ''),
);
const waiting = await as(null, 'select public.reports_waiting() as n');
check('the timer gets the number of new ones, and nothing else', waiting.rows?.[0]?.n === 2, waiting.error);
check(
  'only the timer',
  /permission denied/.test((await as(A, 'select public.reports_waiting()')).error || ''),
);
await db.exec("update public.reports set at = now() - interval '2 years' where id = 1");
await server("select public.report_keep('/', 'new', '', '')");
check(
  'after a year they are gone',
  (await as(OWNER, 'select * from public.reports where id = 1')).rows?.length === 0,
);

await (await import('./classes.mjs')).checkClasses({ db, as, server, check });
console.log(bad ? `${bad} problems` : 'The database rules hold');
process.exit(bad ? 1 : 0);
