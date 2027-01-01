// Local-only virtual classrooms. No network, credentials, Auth service or production data.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { PGlite } = createRequire(process.cwd() + '/out/class-db/local.js')('@electric-sql/pglite');
const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
const tasks = [
  'read/concepts/topics',
  'read/concepts/nodes',
  'practise/a1',
  'practise/a2',
  'solve/exam-talker',
];
const duration = [60, 60, 180, 180, 420];
const lines = ['colcon build', 'source install/setup.bash', 'ros2 run rover drive'];
const program = () => randomBytes(960).toString('hex'); // varied synthetic payload only
const setup = `create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; grant usage on schema auth to anon,authenticated;
create table auth.users(id uuid primary key,email text);
create table auth.identities(user_id uuid references auth.users(id),provider text,identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims',true)::json ->> 'sub','')::uuid $$;`;
// One PGlite connection. Group calls at the JS/WASM boundary, with a new caller for each RPC.
const invoke = `create function pg_temp.act(actor uuid, op text, a jsonb) returns jsonb
language plpgsql security invoker as $$
declare cid uuid := (a->>'cid')::uuid;
begin
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor)::text,true);
  case op
    when 'create' then return to_jsonb(public.class_create(a->>'label'));
    when 'session' then return to_jsonb(public.class_session(cid,a->>'label',array(select jsonb_array_elements_text(a->'items'))));
    when 'code' then return to_jsonb(public.class_code(cid));
    when 'join' then return to_jsonb(public.class_join(a->>'letters',a->>'learner',a->>'number_text'));
    when 'approve' then return to_jsonb(public.class_approve_list(cid,a->>'pasted'));
    when 'directory' then return public.class_directory();
    when 'board' then return public.class_board(cid,(a->>'sid')::uuid,a->'known');
    when 'submit' then return public.class_submit(a->'batch');
    when 'link' then return to_jsonb(public.class_link(cid,(a->>'amount')::int,10));
    else raise exception 'Unknown operation';
  end case;
end $$;`;

async function gates(db, groups, n) {
  const counts = {};
  for (const shared of [true, false]) {
    await db.exec('begin; set local role authenticated');
    try {
      const tickets = [];
      for (const g of groups) {
        const { rows } = await db.query("select pg_temp.act($1,'link',$2) as link", [
          g.uid,
          JSON.stringify({ cid: g.cid, amount: n }),
        ]);
        tickets.push(rows[0].link.split('.').at(-1));
      }
      await db.exec('set local role service_role');
      let accepted = 0;
      for (const [i, ticket] of tickets.entries()) {
        const tag = (shared ? 1 : i + 1).toString(16).padStart(32, '0');
        const { rows } = await db.query(
          'select public.class_signup($1,$2) is not null as allowed from generate_series(1,$3::int)',
          [tag, ticket, n],
        );
        for (const r of rows) if (r.allowed) accepted++;
      }
      assert.equal(accepted, Math.min(groups.length * n, shared ? 400 : 600));
      counts[shared ? 'oneNetwork' : 'separateNetworks'] = accepted;
    } finally {
      await db.exec('rollback');
    }
  }
  console.log('Signup trials, rolled back', JSON.stringify({ attemptsEach: groups.length * n, ...counts }));
}

async function run(db, count, n) {
  console.log('Classes', count, 'students each', n);
  await db.exec(setup);
  for (const path of [
    'schema',
    'migrations/001_classes',
    'migrations/002_open_classes',
    'migrations/003_assignments',
    'migrations/004_rooms_and_copies',
  ])
    await db.exec(await readFile('supabase/' + path + '.sql', 'utf8'));
  await db.exec(invoke);
  const size = async () =>
    Number(
      (
        await db.query(`select sum(pg_total_relation_size(c.oid)) as n from pg_class c
    join pg_namespace s on s.oid=c.relnamespace where c.relkind='r' and (s.nspname='classroom' or
    (s.nspname='public' and c.relname in ('classes','class_members','class_sessions','class_results','class_reopens')))`)
      ).rows[0].n,
    );
  const storage = { empty: await size() };
  const groups = Array.from({ length: count }, (_, i) => ({
    uid: randomUUID(),
    label: 'Orbit ' + (i + 1),
    known: {},
  }));
  for (const g of groups)
    g.students = Array.from({ length: n }, (_, i) => ({
      uid: randomUUID(),
      g,
      roll: 'R' + (i + 1),
      name: 'Test Rover ' + (i + 1),
    }));
  const learners = groups.flatMap((g) => g.students);
  // Interleave classes at each time step.
  learners.sort((a, b) => Number(a.roll.slice(1)) - Number(b.roll.slice(1)));
  for (const [table, actors] of [
    ['auth.users', [...groups, ...learners]],
    ['classroom.teachers', groups],
  ])
    await db.query('insert into ' + table + ' select unnest($1::uuid[])', [actors.map((w) => w.uid)]);
  const stats = {};
  async function wave(key, actors, make, receive) {
    const bucket = (stats[key] ??= { requests: 0, up: 0, down: 0 });
    const op = key.endsWith('board') ? 'board' : key;
    await db.exec('set role authenticated');
    try {
      for (let i = 0; i < actors.length; i += 100) {
        const part = actors.slice(i, i + 100);
        const calls = part.map((w) => ({ actor: w.uid, args: make(w) }));
        const { rows } = await db.query(
          `select pg_temp.act(actor,$1,args) as reply
          from jsonb_to_recordset($2::jsonb) x(actor uuid,args jsonb)`,
          [op, JSON.stringify(calls)],
        );
        assert.equal(rows.length, part.length);
        rows.forEach(({ reply }, j) => {
          const { args } = calls[j];
          receive(part[j], reply, args);
          bucket.requests++;
          bucket.up += bytes(args);
          bucket.down += bytes(reply);
        });
      }
    } finally {
      await db.exec('reset role');
    }
  }
  await wave(
    'create',
    groups,
    (g) => ({ label: g.label }),
    (g, id) => (g.cid = id),
  );
  await wave(
    'session',
    groups,
    (g) => ({ cid: g.cid, label: 'Week 1', items: tasks }),
    (g, id) => (g.sid = id),
  );
  await wave(
    'code',
    groups,
    (g) => ({ cid: g.cid }),
    (g, value) => (g.letters = value),
  );
  await gates(db, groups, n);
  await wave(
    'approve',
    groups,
    (g) => ({ cid: g.cid, pasted: g.students.map((w) => w.roll + ',' + w.name).join('\n') }),
    (_, v) => assert.equal(v, 0),
  );
  await wave(
    'join',
    learners,
    (w) => ({ letters: w.g.letters, learner: w.name, number_text: w.roll }),
    (_, status) => assert.equal(status, 'approved'),
  );
  storage.enrolled = await size();
  let unchanged = 0,
    finalBoardBytes = 0;
  const poll = () =>
    wave(
      'teacher-board',
      groups,
      (g) => ({ cid: g.cid, sid: g.sid, known: g.known }),
      (g, b) => {
        assert.equal(b.people.length, n);
        if (!b.people.some((p) => p.row)) unchanged++;
        g.known = { meta: b.tag };
        for (const p of b.people) {
          g.known[p.id] = p.tag;
          if (p.row) {
            assert.equal(p.row.class_id, g.cid);
            assert.ok(p.row.results.every((r) => !('program' in r)));
          }
        }
      },
    );
  const today = async (finished) => {
    await wave(
      'directory',
      learners,
      () => ({}),
      (w, d) => {
        assert.equal(d.requests.length, 1);
        assert.equal(d.requests[0].account_id, w.uid);
        assert.equal(d.requests[0].state, 'approved');
        w.mid = d.requests[0].id;
      },
    );
    await wave(
      'student-board',
      learners,
      (w) => ({ cid: w.g.cid, sid: null, known: {} }),
      (w, b) => {
        assert.equal(b.people.length, 1);
        assert.equal(b.people[0].id, w.mid);
        assert.equal(b.people[0].row.results.filter((r) => r.finished_at).length, finished);
        if (finished === tasks.length) finalBoardBytes += bytes(b);
      },
    );
  };
  await today(0);
  await poll();
  let t = 0;
  for (const [index, item] of tasks.entries()) {
    for (let seconds = 0; seconds <= duration[index]; seconds += 15) {
      const done = seconds === duration[index],
        handIn = done && item.startsWith('solve/');
      await wave(
        'submit',
        learners,
        (w) => ({
          batch: [
            {
              mid: w.mid,
              sid: w.g.sid,
              item,
              done,
              seconds,
              hints_used: 0,
              attempts: 1,
              expected_revision: 0,
              source_text: handIn ? program() : '',
              lines: handIn ? lines : [],
            },
          ],
        }),
        (_, status) => assert.deepEqual(status, ['saved']),
      );
      if (seconds > 0) t += 15;
      // All durations are multiples of 60. A poll exactly on a boundary sees the finish.
      if (seconds > 0 && (t % 20 === 0 || t % 20 > 5)) await poll();
    }
    if (index === tasks.length - 1) await today(index + 1);
    console.log('Completed', item, 'for', learners.length);
  }
  while (t < 1200) {
    t += 20;
    await poll();
  }
  assert.equal(stats['teacher-board'].requests, count * 61);
  assert.equal(unchanged, 15 * count);
  assert.ok(finalBoardBytes > 0);
  console.log('Week 1 final Today down', finalBoardBytes);
  storage.afterLab = await size();
  const totals = (
    await db.query(`select count(*)::int as results,count(finished_at)::int as finished,
    count(*) filter(where octet_length(program)=1920 and cardinality(commands)=3)::int as programs from public.class_results`)
  ).rows[0];
  assert.equal(totals.results, learners.length * tasks.length);
  assert.equal(totals.finished, totals.results);
  assert.equal(totals.programs, learners.length);
  console.log('Checks', JSON.stringify({ ...totals, unchanged }));
  console.log('RPC bodies', JSON.stringify(stats));
  console.log(
    'Total',
    JSON.stringify(
      Object.fromEntries(
        ['requests', 'up', 'down'].map((k) => [k, Object.values(stats).reduce((sum, x) => sum + x[k], 0)]),
      ),
    ),
  );
  // Reclaim old row versions for a separate comparison, never as part of the workload.
  await db.exec('vacuum full public.class_results');
  storage.compacted = await size();
  // A retention fixture, separate from the timed waves. Copy only finished rows
  // into 15 prior sessions, in small transactions to keep local memory bounded.
  for (let week = 1; week <= 15; week++) {
    await db.query(
      `with previous as (
        insert into public.class_sessions(class_id,title,tasks,opens_at)
        select class_id,'Earlier '||$1::int,tasks,opens_at-$1::int*interval '7 days'
        from public.class_sessions where title='Week 1' returning class_id,id
      )
      insert into public.class_results(class_id,member_id,session_id,task,started_at,finished_at,active_seconds,hints,tries,program,commands)
      select r.class_id,r.member_id,p.id,r.task,r.started_at-$1::int*interval '7 days',
        r.finished_at-$1::int*interval '7 days',r.active_seconds,r.hints,r.tries,r.program,r.commands
      from previous p join public.class_results r using(class_id)
      join public.class_sessions s on r.session_id=s.id where s.title='Week 1'`,
      [week],
    );
  }
  storage.semester = await size();
  console.log('Class storage in bytes', JSON.stringify(storage));
  await wave(
    'history-board',
    learners,
    (w) => ({ cid: w.g.cid, sid: null, known: {} }),
    (w, b) => {
      assert.equal(b.people.length, 1);
      assert.equal(b.people[0].id, w.mid);
      assert.equal(b.people[0].row.results.length, 16 * tasks.length);
      assert.equal(b.meta.sessions.length, 16);
    },
  );
  console.log('Separate final Today with 16 weeks', JSON.stringify(stats['history-board']));
}

try {
  for (const count of process.argv.includes('--smoke') ? [1] : [5, 25]) {
    const db = new PGlite();
    try {
      await run(db, count, count === 1 ? 4 : 80);
    } finally {
      await db.close();
    }
  }
} catch (e) {
  console.error(e.message, e.where || e.stack);
  process.exitCode = 1;
}
