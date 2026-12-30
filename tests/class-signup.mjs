// Exercise the real TypeScript account handler with a closed set of in-process
// stand-ins. No URL is fetched. Only the class reservation goes to local PGlite.
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { transform } from 'esbuild';

export async function signupChecks({
  server,
  db,
  check,
  run,
  one,
  denied,
  teacher,
  cid,
  other,
  foreign,
  manage,
}) {
  const fn = await readFile(new URL('../supabase/functions/account/index.ts', import.meta.url), 'utf8');
  const { code } = await transform(fn, { loader: 'ts', target: 'es2022' });
  const base = 'https://account.invalid';
  let reject,
    handler,
    authCalls = 0,
    saves = 0,
    failure = false,
    recovery;
  const issues = [];
  const tmp = randomUUID();
  const reserve = async (tag, ticket) => {
    const r = await server('select public.class_signup($1,$2) as ok', [tag, ticket]);
    if (r.error) throw Error(r.error);
    return r.rows[0].ok;
  };
  runInNewContext(code, {
    Deno: {
      serve: (f) => (handler = f),
      env: {
        get: (k) => (k === 'SUPABASE_URL' ? base : k === 'SUPABASE_SERVICE_ROLE_KEY' ? tmp : undefined),
      },
    },
    TextEncoder,
    Uint8Array,
    Response,
    crypto,
    console: { error: (e) => issues.push(e) },
    fetch: async (path, options) => {
      const args = JSON.parse(options.body);
      if (path === base + '/rest/v1/rpc/class_signup') {
        if (failure) return Response.json(false, { status: 503 });
        return Response.json(await reserve(args.network_tag, args.ticket));
      }
      if (path === base + '/rest/v1/rpc/class_release') {
        const res = await server('select public.class_release($1)', [args.reservation_id]);
        if (res.error) throw Error(res.error);
        return Response.json(null);
      }
      if (path === base + '/auth/v1/admin/users') {
        if (reject) return Response.json({ code: reject }, { status: 422 });
        authCalls++;
        return Response.json({ id: randomUUID() });
      }
      if (path === base + '/rest/v1/rpc/account_keep_key') {
        saves++;
        return Response.json(null);
      }
      if (path === base + '/rest/v1/rpc/account_knock') {
        recovery = args;
        return Response.json(false);
      }
      throw Error('Unexpected endpoint in local account test');
    },
  });
  let seq = 0;
  async function post(classLink, more = {}) {
    const req = new Request(base, {
      method: 'POST',
      headers: { origin: 'http://127.0.0.1:4310', 'x-forwarded-for': '192.0.2.8' },
      body: JSON.stringify({
        do: 'join',
        name: 'rover_' + ++seq,
        password: randomUUID(),
        classLink,
        ...more,
      }),
    });
    return (await handler(req)).status;
  }
  const open = async (user, id, n) => {
    const link = await one(user, 'select public.class_link($1,$2)', [id, n]);
    if (!/^\/#class-signup=[A-Z]{6}\.[a-f0-9-]{36}$/.test(link)) throw Error('malformed link');
    return link.split('.')[1];
  };
  // Age out the earlier ordinary rate-limit fixture before measuring the class network.
  await db.exec("update private.knocks set at=now()-interval '61 minutes'");
  const first = await open(teacher, cid, 80);
  const second = await open(other, foreign, 80);
  check('two separate class links', first !== second);
  for (const n of [0, 101])
    await denied(
      'invalid link capacity',
      teacher,
      'select public.class_link($1,$2)',
      [cid, n],
      /Class signup limit/,
    );
  const blank = await one(teacher, "select public.class_create('No session')");
  await denied(
    'no links without open session',
    teacher,
    'select public.class_link($1,1)',
    [blank],
    /unavailable/,
  );
  await manage(teacher, blank, 'delete');
  check(
    'invalid signup data denied locally',
    (await post(first, { name: '!' })) === 400 && (await post(first, { password: '' })) === 400,
  );
  check(
    'six-letter code alone is not a signup link',
    (await post(await one(teacher, 'select public.class_code($1)', [cid]))) === 400,
  );
  check('random link cannot register', (await post(randomUUID())) === 429 && !authCalls);
  failure = true;
  check('failed rate check does not call Auth', (await post(first)) === 500 && !authCalls);
  failure = false;
  reject = 'email_exists';
  check('taken name reported', (await post(first)) === 409);
  reject = 'weak_password';
  check('provider password refusal reported', (await post(first)) === 400);
  reject = null;
  check(
    'rejected names and passwords cost zero places',
    !(await db.query('select from classroom.signup_holds')).rows.length,
  );
  const signup = [];
  for (const token of [first, second]) for (let i = 0; i < 80; i++) signup.push(await post(token));
  check(
    'one link per class, 160 registrations from one network after refusals',
    signup.every((s) => s === 200) && authCalls === 160 && saves === 160,
  );
  check(
    'full links cannot create a further account',
    (await post(first)) === 429 && (await post(second)) === 429 && authCalls === 160,
  );
  check(
    'account signup does not grant seats',
    Number((await db.query('select count(*) from public.class_members')).rows[0].count) === 3,
  );
  const normal = [];
  for (let i = 0; i < 81; i++)
    normal.push(await post(undefined, { classCode: 'ABCDEF', teacher: true, limit: 10000 }));
  check(
    'a whole lecture hall can sign up without a link',
    normal.every((s) => s === 200),
  );
  check(
    'existing recovery limits preserved',
    (await post(first, { do: 'rescue' })) === 429 && recovery.p_each === 12 && recovery.p_all === 200,
  );
  const usage = (
    await db.query(
      "select who,count(*)::int as n from private.knocks where what in ('join','class_join') and at>now()-interval '1 hour' group by who",
    )
  ).rows;
  check(
    'one network tag, rejected attempts still rate limited',
    usage.length === 1 && usage[0].n === 243 && /^[0-9a-f]{32}$/.test(usage[0].who),
  );
  const extra = await open(teacher, cid, 20);
  const fill = async (n, who) =>
    db.query(
      "insert into private.knocks(who,what) select $1,'class_join' from generate_series(1,$2::integer)",
      [who, n],
    );
  await fill(157, usage[0].who);
  check('combined network cap 400', (await post(extra)) === 429);
  await fill(200, 'f'.repeat(32));
  check('global cap 600', !(await reserve('e'.repeat(32), extra)) && !(await reserve('d'.repeat(32), null)));
  await db.exec("update private.knocks set at=now()-interval '61 minutes'");
  await db.query("insert into private.knocks(who,what) select $1,'join' from generate_series(1,299)", [
    'c'.repeat(32),
  ]);
  check(
    'ordinary signup limit is 300 for one network',
    (await reserve('c'.repeat(32), null)) && !(await reserve('c'.repeat(32), null)),
  );
  await db.exec("update private.knocks set at=now()-interval '61 minutes'");
  await manage(teacher, cid, 'close signup');
  check(
    'teacher closes link immediately without closing class',
    (await post(extra)) === 429 &&
      (await one(teacher, 'select not closed from public.classes where id=$1', [cid])),
  );
  const old = await open(teacher, cid, 2);
  const last = await open(teacher, cid, 1);
  check('opening a replacement invalidates prior link', (await post(old)) === 429);
  const race = await Promise.all([post(last), post(last)]);
  check('one place survives overlapping calls', race.sort().join(',') === '200,429');
  const rolling = await open(teacher, cid, 100);
  for (let i = 0; i < 19; i++) if ((await post(rolling)) !== 200) throw Error('unexpected class limit');
  check('replacing the link cannot exceed 100 per class per hour', (await post(rolling)) === 429);
  const stale = await open(other, foreign, 1);
  await db.exec("update classroom.signup_windows set opened_at=now()-interval '11 minutes'");
  check('expired link rejected after ten minutes', (await post(stale)) === 429);
  await denied(
    'arbitrary signup lifetime denied',
    other,
    'select public.class_link($1,1,31)',
    [foreign],
    /signup limit/,
  );
  for (const minutes of [20, 30]) {
    const ticket = (await one(other, 'select public.class_link($1,2,$2)', [foreign, minutes])).split('.')[1];
    const age = (n) =>
      db.query(
        'update classroom.signup_windows set opened_at=now()-make_interval(mins=>$2) where class_id=$1 and not closed',
        [foreign, n],
      );
    await age(minutes - 1);
    check('link valid just before ' + minutes + ' minutes', (await post(ticket)) === 200);
    await age(minutes);
    check('link expires after ' + minutes + ' minutes', (await post(ticket)) === 429);
  }
  const closing = await open(other, foreign, 1);
  await manage(other, foreign, 'close');
  check('closing a class invalidates the link', (await post(closing)) === 429);
  await db.exec(
    "update classroom.signup_windows set opened_at=now()-interval '2 hours'; update classroom.signup_holds set reserved_at=now()-interval '2 hours'; select classroom.purge()",
  );
  check(
    'old signup records erased',
    !(await db.query('select from classroom.signup_windows')).rows.length &&
      !(await db.query('select from classroom.signup_holds')).rows.length,
  );
  check(
    'no unexpected calls from account handler',
    issues.length === 1 && issues[0] === 'class_signup answered 503',
  );
}
