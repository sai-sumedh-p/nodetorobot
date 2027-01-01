// Local database and isolated class-page checks for classroom tools.
import assert from 'node:assert/strict';
import { examples } from '../site/js/content/exercises/assignment-examples.js';
export async function rules({
  db,
  check,
  one,
  run,
  denied,
  teacher,
  other,
  a,
  b,
  cid,
  sid,
  foreign,
  manage,
  make,
}) {
  const dest = await make(teacher);
  const sql = "select public.class_copy_lessons($1,$2,$3,'Orbit copy',null,null)";
  for (const who of [null, a, other])
    await denied(
      'only owner can copy ' + (!who ? 'as visitor' : 'across accounts'),
      who,
      sql,
      [cid, null, null],
      /permission denied|unavailable/,
    );
  await denied('cannot copy into another teacher’s class', teacher, sql, [cid, sid, foreign], /unavailable/);
  await denied('session belongs to the selected class', teacher, sql, [dest, sid, cid], /unavailable/);
  const item = await one(teacher, 'select public.class_save_question($1,$2)', [dest, examples[2]]);
  const old = await one(teacher, "select public.class_session($1,'Shared',array['practise/a1',$2::text])", [
    dest,
    item,
  ]);
  await one(teacher, "select public.class_session($1,'Repeat',array[$2::text])", [dest, item]);
  await manage(teacher, dest, 'close');
  const copy = await one(teacher, sql, [dest, null, null]);
  const snap = async (id) => JSON.parse(await one(teacher, 'select public.class_backup($1)', [id]));
  const result = await snap(copy);
  check(
    'closed source copies two sessions with one independent assignment',
    result.sessions.length === 2 &&
      !result.settings.closed &&
      Object.keys(result.questions).length === 1 &&
      !result.questions[item] &&
      result.sessions.every((s) => result.questions[s.tasks.at(-1)].title === examples[2].title),
  );
  await denied(
    'closed destination refused',
    teacher,
    sql,
    [copy, result.sessions[0].id, dest],
    /unavailable/,
  );
  await one(teacher, sql, [dest, old, copy]);
  check('cross-class transfer includes custom question', (await snap(copy)).sessions.length === 3);
  const clean = await one(teacher, sql, [cid, null, null]);
  const x = await snap(clean);
  check(
    'no memberships, history, roster or results follow a copy',
    ![...x.members, ...x.results, ...x.history, ...x.earlier, ...Object.keys(x.roster)].length,
  );
  for (const who of [a, other, null])
    await denied(
      'program comparison private to owner',
      who,
      'select public.class_programs($1,$2)',
      [old, item],
      /unavailable|permission denied/,
    );
  check(
    'owner may compare an assigned program',
    (await one(teacher, 'select public.class_programs($1,$2)', [old, item])).programs.length === 0,
  );
  await denied(
    'owner cannot read arbitrary task programs',
    teacher,
    'select public.class_programs($1,$2)',
    [old, 'solve/other'],
    /unavailable/,
  );
  const lesson = result.sessions[0].id;
  const mid = (
    await db.query(
      "insert into public.class_members(class_id,account_id,roll,full_name,state,discard_at) values($1,$2,'R06','Comet Rover','approved',null) returning id",
      [copy, a],
    )
  ).rows[0].id;
  const room = (action) => one(teacher, 'select public.class_room($1,$2)', [lesson, action]);
  const enter = (digits) => one(a, 'select public.class_checkin($1,$2)', [lesson, digits]);
  for (const who of [a, other, null])
    await denied(
      'only owner controls room',
      who,
      "select public.class_room($1,'start')",
      [lesson],
      /unavailable|permission denied/,
    );
  const first = await room('start');
  const submit = 'select public.class_result($1,$2,$3,true,25,0,1)';
  const args = [mid, lesson, result.sessions[0].tasks[0]];
  await denied('check-in enforced on direct submissions', a, submit, args, /Room check/);
  await denied(
    'other student cannot check in',
    b,
    'select public.class_checkin($1,$2)',
    [lesson, first.pin],
    /unavailable/,
  );
  await denied('room table stays private', a, 'select * from classroom.rooms');
  check('minute window', first.seconds === 60 && /^\d{6}$/.test(first.pin));
  for (let n = 0; n < 5; n++) assert.equal(await enter('wrong'), 'wrong');
  check('sixth try blocked even with right number', (await enter(first.pin)) === 'wait');
  await db.query("update classroom.rooms set changes_at=now()-interval '1 second' where lesson=$1", [lesson]);
  check('expired code refused before refresh', (await enter(first.pin)) === 'expired');
  const second = await room('read');
  check(
    'new code and check-in',
    first.pin !== second.pin && (await enter(first.pin)) === 'wrong' && (await enter(second.pin)) === 'ok',
  );
  check('one check-in enables submission', (await one(a, submit, args)) === 'saved');
  check('reloading preserves check-in', (await room('start')).count === 1);
  check('room credentials excluded from backup', !JSON.stringify(await snap(copy)).includes('"pin"'));
  await room('stop');
  check(
    'closing clears attendance',
    (await enter(second.pin)) === 'closed' && (await room('start')).count === 0,
  );
  await db.query('update classroom.rooms set ends_at=now() where lesson=$1', [lesson]);
  check('session room times out', !(await room('read')).pin);
  for (const id of [clean, dest, copy]) await manage(teacher, id, 'delete');
}
export async function walk({ mode, p, origin, fresh, login, invoke, field, click, expect }) {
  const cid = await invoke(0, 'class_create', { label: 'Orbit' });
  const item = await invoke(0, 'class_save_question', { cid, question: examples[2] });
  const sid = await invoke(0, 'class_session', {
    cid,
    label: 'Signals',
    items: ['read/concepts/topics', item],
  });
  const board = async (id = cid, who = 0) =>
    await invoke(who, 'class_board', { cid: id, sid: null, known: {} });
  const sign = async (page, route) => {
    await page.goto(origin + route);
    await page.locator('.classrooms .btn.run').click();
    await login(page);
  };
  if (mode.startsWith('teaching-wait')) {
    const q = await fresh(1);
    await q.goto(origin + '/teachers#join');
    await q.locator('.classrooms .btn.run').click();
    await q.evaluate(async () => {
      const { account } = await import('/js/core/account.js');
      account.signIn = async () => {
        window.invoked = performance.now();
        throw Object.assign(new Error('Rate limit'), { status: 429 });
      };
      window.began = performance.now();
    });
    await q.getByText('Continue with Google', { exact: true }).click();
    await q.getByText(/Signing in your class/).waitFor();
    await q.getByText(/Too many tries/).waitFor();
    const elapsed = await q.evaluate(() => window.invoked - window.began);
    assert.ok(elapsed >= 950);
    const before = Date.now();
    await login(q);
    await q.getByText(/Signing in your class/).waitFor();
    await field(q, 'Full name').waitFor();
    assert.ok(Date.now() - before >= 950);
    await q.getByText(/These checks cannot prove/).waitFor();
    await click(q, 'How your data is kept');
    await q.getByText(/Stopping the check deletes/).waitFor();
    console.log(
      'Simulated provider and password sign-ins both waited. The rate-limit response restored the sign-in options.',
    );
    return;
  }
  async function capture(page, id) {
    if (!mode.endsWith('-pictures')) return;
    await page.locator('#toasts .toast').first().waitFor({ state: 'detached' });
    const old = page.viewportSize();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 768, 1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await page.evaluate(() => window.scrollTo(0, 0));
      if (id === 'replay' && width === 390) {
        const lesson = page.locator('.bench-nav button[data-to=lesson]');
        if ((await lesson.getAttribute('aria-pressed')) !== 'true') await lesson.click();
      }
      if (id === 'replay') await page.getByRole('button', { name: 'Run command 1' }).waitFor();
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        id + ' overflow ' + width,
      );
      if (![390, 1366].includes(width)) continue;
      for (const theme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: theme });
        await page.screenshot({
          path: 'pictures/teaching/' + id + '-' + width + '-' + theme + '.png',
          fullPage: true,
          animations: 'disabled',
        });
      }
    }
    await page.setViewportSize(old);
    await page.emulateMedia({ colorScheme: 'light' });
  }
  const overview = '/teachers#class/' + cid;
  if (mode.startsWith('teaching-copy')) {
    const dest = await invoke(0, 'class_create', { label: 'Moon' });
    await sign(p, overview);
    await click(p, 'Copy to another class');
    await field(p, 'Destination class').selectOption(dest);
    await capture(p, 'session');
    await click(p, 'Copy session');
    await expect(p, 'Moon');
    assert.equal((await board(dest)).meta.sessions[0].tasks.length, 2);
    await p.goto(origin + overview);
    await click(p, 'Reuse these sessions');
    await click(p, 'Copy class without students');
    await field(p, 'New class name').fill('New orbit');
    await capture(p, 'class');
    await click(p, 'Make a copy');
    await expect(p, 'New orbit');
    const id = p.url().split('/').at(-1);
    const data = await board(id);
    assert.ok(!data.people.length && !data.meta.questions[item] && data.meta.sessions.length === 1);
    assert.notEqual(data.meta.code, (await board()).meta.code);
    console.log('Session and class copies have independent assignments. Class code changed.');
    return;
  }
  if (mode.startsWith('teaching-room')) {
    const letters = await invoke(0, 'class_code', { cid });
    await invoke(0, 'class_door', { cid, minutes: 10, places: 2 });
    await invoke(1, 'class_join', { letters, learner: 'Rover Orb', number_text: 'M03' });
    await sign(p, overview);
    await click(p, 'Results');
    await click(p, 'Projector');
    await click(p, 'Start room code');
    await p
      .locator('.cl-pin')
      .filter({ hasText: /^\d{6}$/ })
      .waitFor();
    await p.getByText('Room code', { exact: true }).waitFor();
    const pin = await p.locator('.cl-pin').innerText();
    await capture(p, 'projector');
    assert.ok(!(await p.locator('body').innerText()).includes('Rover Orb'));
    const q = await fresh(1);
    await q.setViewportSize({ width: 390, height: 844 });
    await sign(q, '/teachers#today');
    const digits = field(q, 'Room code');
    await digits.fill(pin === '000000' ? '111111' : '000000');
    await click(q, 'Check in');
    await expect(q, 'Check the number on the projector and try again.');
    await capture(q, 'room');
    let blocked;
    if (mode === 'teaching-room-retry') {
      const mid = (await invoke(1, 'class_directory')).requests[0].id;
      blocked = { mid, sid, item };
      const error = await q.evaluate(async (result) => {
        const { account } = await import('/js/core/account.js');
        const { flush, pending } = await import('/js/core/class-work.js');
        const job = {
          ...result,
          done: true,
          seconds: 30,
          hints_used: 0,
          attempts: 1,
          expected_revision: 0,
          source_text: '',
          lines: [],
        };
        const key = 'nodetorobot.class.' + account.user.id + '.' + [job.mid, job.sid, job.item, 0].join(':');
        localStorage.setItem(key, JSON.stringify(job));
        await flush();
        return pending()[0]?.error;
      }, blocked);
      assert.equal(error, 'Room check required');
      assert.equal(await invoke(0, 'class_inspect', blocked), null);
      await q.reload();
      await digits.waitFor();
    }
    await digits.fill(pin);
    await click(q, 'Check in');
    await expect(q, 'Checked in');
    assert.equal(await q.locator('.cl-priority').count(), 1);
    if (blocked) {
      await q.waitForFunction(
        (mid) =>
          !Object.keys(localStorage).some((key) => key.startsWith('nodetorobot.class.') && key.includes(mid)),
        blocked.mid,
        { timeout: 10000 },
      );
      assert.ok((await invoke(0, 'class_inspect', blocked)).finished_at);
      console.log('A blocked hand-in survived reload and reached the teacher after check-in.');
    }
    if (mode === 'teaching-room-minute') {
      await p.waitForFunction(
        (old) => {
          const next = document.querySelector('.cl-pin')?.textContent;
          return next && next !== old;
        },
        pin,
        { timeout: 70000 },
      );
      assert.equal((await invoke(0, 'class_room', { sid, action: 'read' })).count, 1);
      console.log('Projector rotated the number after a full minute. Check-in survived.');
    }
    await click(p, 'Stop room code');
    await expect(p, 'Start room code');
    assert.ok(!(await board(cid, 1)).meta.sessions[0].room);
    console.log('Anonymous projector, phone check-in, wrong code, priority task and immediate stop passed.');
    return;
  }
  if (mode.startsWith('teaching-hints') || mode.startsWith('teaching-replay')) {
    const letters = await invoke(0, 'class_code', { cid });
    await invoke(0, 'class_door', { cid, minutes: 10, places: 2 });
    const code =
      Array.from({ length: 15 }, (_, i) => 'sample_' + i + ' = ' + i).join('\n') + '\nprint(sample_14)';
    for (const who of [1, 2]) {
      await invoke(who, 'class_join', { letters, learner: 'Moon Orbit ' + who, number_text: 'Z' + who });
      const mid = (await invoke(who, 'class_directory')).requests[0].id;
      const source_text =
        '# /home/kit/watch.py\n' +
        code +
        '\n# Notes ' +
        who +
        '\n\n# /home/kit/sum.cpp\n#include <cstdio>\nint main(){printf("Replay %d\\n",6*7);}\n\n# /home/kit/../bad.txt\nNot a safe path';
      const batch = [
        {
          mid,
          sid,
          item,
          seconds: 2,
          hints_used: 0,
          attempts: 1,
          done: true,
          expected_revision: 0,
          source_text,
          lines: ['python3 watch.py', 'echo "<img src=x>"', 'g++ sum.cpp -o sum && ./sum'],
        },
      ];
      assert.deepEqual(await invoke(who, 'class_submit', { batch }), ['saved']);
    }
    await sign(p, overview);
    await click(p, 'Results');
    await click(p, 'Review hints');
    await p
      .getByText(/under 5 seconds/)
      .first()
      .waitFor();
    await click(p, 'Compare programs');
    await p.getByText(/% of code groups match/).waitFor();
    await capture(p, 'hints');
    await p.locator('.cl-hints button').first().click();
    await p.locator('dialog pre').first().waitFor();
    await capture(p, 'detail');
    console.log('Teacher saw short times and near matches and opened the original program.');
    if (mode.startsWith('teaching-replay')) {
      const prior = await board();
      await click(p, 'Replay in simulator');
      await expect(p, 'Run');
      const { benchActions } = await import('./bench-actions.mjs');
      const ui = await benchActions(p);
      assert.ok((await ui.read('~/watch.py')).includes('print(sample_14)'));
      assert.equal(await p.locator('.own-work img').count(), 0);
      await capture(p, 'replay');
      assert.equal(
        await p.evaluate(() =>
          document
            .querySelector('.bench')
            .bench.S.ttys.some((t) => t.log.some((e) => e.line === 'python3 watch.py')),
        ),
        false,
      );
      await p.getByRole('button', { name: 'Run command 1' }).click();
      await p.waitForFunction(
        () =>
          document
            .querySelector('.bench')
            .bench.S.ttys[0].log.some((e) => e.line === 'python3 watch.py' && e.out.includes('14')),
        {},
        { timeout: 35000 },
      );
      await p.getByLabel('Replay terminal').selectOption('2');
      await p.getByRole('button', { name: 'Run command 2' }).click();
      await p.waitForFunction(() =>
        document.querySelector('.bench').bench.S.ttys[1].log.some((e) => e.out.includes('<img src=x>')),
      );
      await p.getByText(/Some paths could not be loaded/).waitFor();
      assert.equal(await ui.read('/home/bad.txt'), null);
      await p.getByRole('button', { name: 'Run command 3' }).click();
      await p.waitForFunction(
        () => document.querySelector('.bench').bench.S.ttys[1].log.some((e) => e.out.includes('Replay 42')),
        null,
        { timeout: 60000 },
      );
      console.log('Second file compiled in C++ and printed Replay 42. Invalid path skipped.');
      await p.locator('.bench .back').click();
      await expect(p, 'Review hints');
      assert.deepEqual(await board(), prior);
      assert.equal(await p.evaluate(() => JSON.stringify(localStorage).includes('sample_14')), false);
      console.log(
        'Disposable replay: no auto-run, Python output, second terminal, literal markup, back to original results, unchanged marks and no saved program.',
      );
    }
    return;
  }
  throw Error('Unknown classroom test');
}
