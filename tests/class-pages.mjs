// Real browser and SQL. All account requests are fulfilled inside Playwright.
// Each context is tied to a fictional local identity. There is no HTTP database listener.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
const from = (dir) => createRequire(process.cwd() + '/out/' + dir + '/x.js');
const { PGlite } = from('class-db')('@electric-sql/pglite');
const { chromium, firefox } = from('pw')('playwright');
const mode = process.argv[2],
  ff = mode === 'firefox' || mode?.endsWith('-firefox');
const friendly = mode?.startsWith('friendly-');
const teacher = mode?.startsWith('teacher-');
const own = mode?.startsWith('own');
const repair = mode?.startsWith('repair');
const preview = mode === 'preview' || mode === 'preview-check';
const db = new PGlite();
const sql = (path) => readFile('supabase/' + path + '.sql', 'utf8');
await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth; grant usage on schema auth to anon,authenticated;
create table auth.users (id uuid primary key, email text);
create table auth.identities (user_id uuid references auth.users(id), provider text, identity_data jsonb);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;`);
await db.exec(await sql('schema'));
await db.exec(await sql('migrations/001_classes'));
await db.exec(await sql('migrations/002_open_classes'));
await db.exec(await sql('migrations/003_assignments'));
await db.exec(await sql('migrations/004_rooms_and_copies'));
const ids = [randomUUID(), randomUUID(), randomUUID()];
for (const id of ids) await db.query('insert into auth.users(id) values($1)', [id]);
await db.query('insert into classroom.teachers values($1)', [ids[0]]);
async function invoke(who, fn, args = {}) {
  assert.match(fn, /^class_[a-z_]+$/);
  const params = Object.keys(args).map((k, i) => {
    assert.match(k, /^[a-z_]+$/);
    return k + '=>$' + (i + 1);
  });
  return db.transaction(async (t) => {
    await t.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: ids[who] })]);
    await t.exec('set local role authenticated');
    const result = await t.query(
      'select public.' + fn + '(' + params.join(',') + ') as answer',
      Object.values(args),
    );
    return result.rows[0].answer;
  });
}
const port = preview ? '4358' : String(12000 + Math.floor(Math.random() * 20000));
const origin = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['serve.mjs', port], { windowsHide: true });
let browser,
  p,
  offline = false,
  errors = [];
const click = (p, name) => p.getByText(name, { exact: true }).first().click();
const expect = (p, text) => p.getByText(text, { exact: true }).first().waitFor();
const field = (p, name) => p.getByLabel(name, { exact: true }).first();
const all = [];
async function fresh(who, enabled = true, locale) {
  const ctx = await browser.newContext({
    locale,
    viewport: { width: 1366, height: 768 },
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  const token = randomUUID();
  const user = { id: ids[who], user_metadata: { user_name: who ? 'orbit_student' : 'orbit_teacher' } };
  await ctx.route('**/*', async (r) => {
    const u = new URL(r.request().url());
    if (u.origin !== origin) {
      errors.push('external request blocked');
      return r.abort();
    }
    const path = u.pathname;
    if (path === '/config.js')
      return r.fulfill({
        contentType: 'text/javascript',
        body:
          'export const CONFIG=' +
          JSON.stringify({
            home: origin + '/',
            classes: enabled,
            supabase: {
              url: origin,
              key: randomUUID(),
              names: true,
              google: mode?.startsWith('teaching-wait') ? randomUUID() : false,
            },
          }),
      });
    if (path.startsWith('/auth/'))
      return r.fulfill({
        json: path.endsWith('user')
          ? user
          : {
              access_token: token,
              refresh_token: randomUUID(),
              expires_in: 3600,
              token_type: 'bearer',
              user,
            },
      });
    if (path === '/rest/v1/progress') return r.fulfill({ json: [] });
    if (path.startsWith('/rest/v1/rpc/')) {
      if (offline && who === 1) return r.abort();
      assert.equal(r.request().headers().authorization, 'Bearer ' + token);
      try {
        const result = await invoke(who, path.split('/').pop(), r.request().postDataJSON() || {});
        return r.fulfill({ json: result ?? null });
      } catch (e) {
        console.log('RPC', e.message);
        return r.fulfill({ status: 400, json: { message: e.message, code: e.code } });
      }
    }
    return r.continue();
  });
  const page = await ctx.newPage();
  all.push(page);
  page.setDefaultTimeout(5500);
  page.on('pageerror', (e) => {
    errors.push(e.message);
    console.log(e.stack);
  });
  return page;
}
async function login(page) {
  await page.locator('dialog input[name=username]').fill('lab_rover');
  await page.locator('dialog input[name=password]').fill(randomUUID());
  await page.locator('dialog button[type=submit]').click();
}
async function shot(page, id) {
  if (mode !== 'pictures' && !repair && !((own || teacher) && !ff)) return;
  await page.evaluate(() => document.fonts.ready);
  const hide = await page.addStyleTag({ content: '#toasts{display:none!important}' });
  if (teacher || own || ['session', 'today', 'results', 'share', 'home'].includes(id)) {
    for (const width of [768, 1920, 2560]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'layout ' + width,
      );
    }
  }
  for (const width of [390, 1366])
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await page.emulateMedia({ colorScheme: theme });
      await page.evaluate(() => window.scrollTo(0, 0));
      if (own && width === 1366 && (await page.locator('.own-work').count())) {
        const contrast = await page.locator('.bench-bar .side-toggle').evaluate((button) => {
          const style = getComputedStyle(button);
          const light = (color) =>
            color
              .match(/\d+/g)
              .slice(0, 3)
              .reduce((sum, v, i) => {
                const channel = Number(v) / 255;
                return (
                  sum +
                  [0.2126, 0.7152, 0.0722][i] *
                    (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
                );
              }, 0);
          const a = light(style.color),
            b = light(style.backgroundColor);
          return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        });
        assert.ok(contrast >= 4.5, 'Lesson button contrast ' + contrast);
      }
      await page.screenshot({
        path:
          (teacher
            ? 'pictures/teacher/'
            : own
              ? 'pictures/assignments/'
              : repair
                ? 'pictures/classes-part3/'
                : 'pictures/classes/') +
          id +
          '-' +
          width +
          '-' +
          theme +
          '.png',
        fullPage: !['welcome', 'menu'].includes(id),
        animations: 'disabled',
      });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow ' + id,
      );
    }
  await page.emulateMedia({ colorScheme: 'light' });
  await hide.evaluate((el) => el.remove());
}
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Local server failed on ' + port);
    }),
  ]);
  browser = await (ff ? firefox : chromium).launch(
    ff
      ? {}
      : {
          channel: 'chrome',
          headless: mode !== 'preview',
          args: [
            ...(friendly ? ['--enable-unsafe-swiftshader'] : []),
            '--disable-background-networking',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
          ],
        },
  );
  console.log('Isolated', browser.version(), mode);
  p = await fresh(0);
  if (mode?.startsWith('round2-')) {
    await (
      await import('./round2-class.mjs')
    ).walk({ mode, fresh, origin, login, invoke, field, expect, click });
  } else if (mode?.startsWith('teaching-')) {
    await (
      await import('./teaching.mjs')
    ).walk({ mode, p, origin, fresh, login, invoke, field, click, expect });
  } else if (mode?.startsWith('safety-')) {
    await (
      await import('./student-safety.mjs')
    ).check({ mode, origin, fresh, login, invoke, field, click, expect });
  } else if (mode?.startsWith('sheets')) {
    await (
      await import('./sheet-pages.mjs')
    ).check({ mode, origin, fresh, login, invoke, field, click, expect, p });
  } else if (friendly) {
    await (await import('./friendly.mjs')).walk({ mode, origin, fresh, login, invoke, click, expect, field });
  } else if (teacher) {
    await (
      await import('./teacher-pages.mjs')
    ).walk({ mode, p, origin, login, invoke, shot, click, expect, field, fresh });
  } else if (own) {
    await (
      await import('./own-pages.mjs')
    ).walk({ mode, p, origin, login, invoke, shot, click, expect, field, fresh });
  } else if (repair) {
    await (
      await import('./class-repairs.mjs')
    ).review({
      step: Number(mode.slice(6)),
      p,
      origin,
      login,
      invoke,
      shot,
      click,
      expect,
      field,
      fresh,
      ids,
    });
  } else if (preview) {
    const learner = await fresh(1);
    for (const page of [p, learner]) {
      await page.goto(origin + '/teachers#' + (page === p ? 'new' : 'join'));
      await page.locator('.classrooms .btn.run').click();
      await login(page);
      await page.locator('form.cl-form').waitFor();
    }
    await p.goto(origin + '/teachers');
    await expect(p, 'My classes');
    console.log(
      'Local preview ready. Two separate Chrome profiles, teacher and student. Close both to discard the in-memory class.',
    );
    if (mode === 'preview')
      await Promise.all([p, learner].map((page) => page.waitForEvent('close', { timeout: 0 })));
  } else {
    await p.goto(origin + '/teachers');
    await expect(p, 'My classes');
    await shot(p, 'home');
    await click(p, 'Make a class');
    (await p.locator('dialog').count()) || (await p.locator('.classrooms .btn.run').click());
    const start = Date.now();
    await login(p);
    await field(p, 'Class name').fill('Orbit lab');
    await shot(p, 'new');
    await p.locator('form.cl-form button[type=submit]').click();
    await field(p, 'Ready-made session or course').selectOption({ label: 'Topics' });
    await expect(p, 'Talker and listener');
    await shot(p, 'session');
    await click(p, 'Save and share');
    const link = await field(p, 'Class link').inputValue();
    assert.match(link, /teachers#join\/[A-Z]{6}$/);
    const elapsed = Date.now() - start;
    console.log('Three tasks shared from login in', elapsed, 'ms including any screenshots');
    assert.ok(elapsed < 180000);
    await shot(p, 'share');
    await click(p, 'Your students have no accounts yet?');
    await field(p, 'Duration').selectOption('20');
    await click(p, 'Open signup');
    await expect(p, 'Signup link');
    const temporary = await field(p, 'Class link').inputValue();
    assert.match(temporary, /#class-signup=/);
    await shot(p, 'signup');
    await click(p, 'Close signup now');
    await expect(p, 'Join code');
    await click(p, 'View requests');
    await expect(p, 'Students');
    const cid = (await invoke(0, 'class_directory')).owned[0].id;
    const code = link.slice(-6);
    assert.equal((await invoke(0, 'class_door', { cid })).always, true, 'a new class is open');
    await invoke(0, 'class_door', { cid, minutes: 0 });
    const sid = (await invoke(0, 'class_board', { cid, sid: null, known: {} })).meta.sessions[0].id;
    const join = (who, learner, number_text) =>
      invoke(who, 'class_join', { letters: code, learner, number_text });
    const who = '<img src=x> Orbit';
    await join(2, who, 'B02');
    await click(p, 'Refresh');
    await expect(p, who);
    await click(p, 'Paste roll numbers and names');
    await p.locator('textarea').fill('B02,Orbit Finch');
    await click(p, 'Approve matching requests');
    await expect(p, 'Approve this spelling');
    await shot(p, 'requests');
    p.once('dialog', (d) => d.accept());
    await click(p, 'Approve this spelling');
    await p.getByText('B02 · approved').waitFor();
    assert.equal(await p.locator('.classrooms img').count(), 0);
    console.log('Signup, name review and manual approval passed.');
    const b = (await invoke(2, 'class_directory')).requests[0];
    const finish = (item, done, source_text = '') =>
      invoke(2, 'class_result', {
        mid: b.id,
        sid,
        item,
        done,
        source_text,
        seconds: 125,
        hints_used: 2,
        attempts: 3,
        lines: source_text ? ['colcon build'] : [],
      });
    const program = '<svg onload=alert(1)>print(42)';
    await finish('read/concepts/topics', true);
    await finish('practise/a1', false);
    await finish('solve/exam-talker', true, program);
    const url = origin + '/teachers#class/' + cid;
    await p.goto(url);
    await expect(p, 'Make a session');
    await shot(p, 'overview');
    await click(p, 'Copy');
    await expect(p, 'Copy a session');
    await shot(p, 'copy');
    await p.goto(url);
    await click(p, 'Results');
    await expect(p, 'Working');
    await shot(p, 'results');
    await p.locator('.cl-cell').last().click();
    await expect(p, program);
    assert.equal(await p.locator('.cl-detail pre svg').count(), 0);
    assert.match(await p.locator('.cl-detail').innerText(), /2\.1/);
    await shot(p, 'details');
    await p.keyboard.press('Escape');
    await field(p, 'Who has not finished').check();
    await field(p, 'Sort students').selectOption('done');
    const resultFile = p.waitForEvent('download');
    await click(p, 'Download CSV');
    const csv = await readFile(await (await resultFile).path(), 'utf8');
    assert.ok(csv.startsWith('\ufeff') && csv.includes(who) && csv.includes('Working'));
    await click(p, 'Projector');
    await expect(p, 'Exit projector');
    const projected = await p.locator('body').innerText();
    assert.ok(!projected.includes(who) && !projected.includes('orbit_teacher') && !projected.includes('B02'));
    await shot(p, 'projector');
    await click(p, 'Exit projector');
    await p.locator('.cl-cell').last().click();
    await click(p, 'Reopen task');
    await p.locator('.cl-Working').nth(1).waitFor();
    console.log('Results, program as text, filter, CSV, projector privacy and targeted reopening passed.');
    if (!['backup', 'example', 'level', 'solve'].includes(mode)) {
      const q = await fresh(1);
      await q.goto(temporary);
      await expect(q, 'Join a class');
      await shot(q, 'signin');
      await q.locator('.classrooms .btn.run').click();
      await login(q);
      await field(q, 'Full name').fill('Orbit Moon');
      await field(q, 'Roll number').fill('C05');
      await shot(q, 'join');
      await field(q, 'Class code').fill(code === 'ZZZZZZ' ? 'AAAAAA' : 'ZZZZZZ');
      await click(q, 'Join');
      await q.getByText(/That code is wrong/).waitFor();
      await field(q, 'Class code').fill(code);
      await click(q, 'Join');
      await expect(q, 'Waiting for approval');
      await click(q, 'Correct or cancel request');
      await shot(q, 'waiting');
      await field(q, 'Roll number').fill('C06');
      await click(q, 'Save correction');
      await expect(q, 'Orbit Moon · C06');
      await click(q, 'Correct or cancel request');
      await click(q, 'Cancel request');
      await expect(q, 'Use your teacher’s six-letter code to get started.');
      await q.goto(link);
      await field(q, 'Full name').fill('Orbit Moon');
      await field(q, 'Roll number').fill('C06');
      await click(q, 'Join');
      await expect(q, 'Waiting for approval');
      await p.goto(origin + '/teachers#people/' + cid);
      await click(p, 'Paste roll numbers and names');
      await p.locator('textarea').fill('C06,Orbit Moon');
      await click(p, 'Approve matching requests');
      await expect(p, 'C06 · approved');
      await click(q, 'Refresh');
      await expect(q, 'Topics · 3 left');
      await shot(q, 'today');
      console.log('Student joined, corrected, cancelled, reapplied and got roster approval.');
      await q.locator('.cl-today button').first().click();
      await q.locator('.cl-tracking').waitFor();
      await q.locator('fieldset.con-ask button').first().click();
      await q.locator('.con-ask .right').waitFor();
      await shot(q, 'reading');
      await q.waitForTimeout(3500);
      let checkRead = async () =>
        (await invoke(1, 'class_board', { cid, sid: null, known: {} })).people[0].row.results.find((r) =>
          r.task.startsWith('read/'),
        );
      assert.equal((await checkRead()).finished_at, null);
      offline = true;
      await q.getByText(/Done · saved/).waitFor({ timeout: 36000 });
      await q.waitForTimeout(3000);
      await q.reload();
      // Let the concept terminal finish its module imports before leaving the page.
      await q.locator('.lab').first().scrollIntoViewIfNeeded();
      await q.locator('.lab .xterm').first().waitFor({ state: 'attached' });
      assert.equal((await checkRead()).finished_at, null);
      assert.ok(
        await q.evaluate(() =>
          Object.keys(localStorage).some(
            (k) => k.startsWith('nodetorobot.class.') && JSON.parse(localStorage[k]).done,
          ),
        ),
      );
      await q.goto(origin + '/teachers#today');
      await expect(q, 'Your unsent work is on this device.');
      await shot(q, 'outbox');
      offline = false;
      await q.evaluate(() => dispatchEvent(new Event('online')));
      await q.waitForTimeout(4000);
      assert.ok((await checkRead()).finished_at);
      await q.goto(origin + '/teachers#today');
      await expect(q, '✓ Done');
      console.log(
        'Correct answer required active time. Blocked hand-in survived reload and sent automatically after reconnect.',
      );
    }
    if (mode === 'level' || mode === 'pictures') {
      const learner = await fresh(2);
      await learner.goto(origin + '/teachers#today');
      await learner.locator('.classrooms .btn.run').click();
      await login(learner);
      await learner.locator('.cl-today button').first().click();
      await learner.locator('.term .xterm').first().waitFor();
      await learner.locator('.mini.go:visible').first().click();
      await learner.waitForTimeout(900);
      await learner.locator('.mini.go:visible').last().click();
      await learner.waitForTimeout(800);
      await learner.locator('.term .xterm-screen').nth(1).click();
      for (let n = 0; n < 4; n++) {
        await learner.keyboard.press('ArrowUp');
        await learner.waitForTimeout(950);
      }
      await learner.getByText(/Both use the same topic/).click();
      await learner.locator('.term .xterm-screen').nth(1).click();
      await learner.keyboard.press('Control+c');
      await click(learner, 'Back to Today');
      await learner.waitForTimeout(3900);
      const proof = await invoke(2, 'class_inspect', { mid: b.id, sid, item: 'practise/a1' });
      assert.ok(proof.finished_at && !proof.program && !proof.commands.length);
      console.log('Real first level completed. No code attached to Practise.');
    }
    if (['example', 'pictures', 'firefox'].includes(mode)) {
      const x = await fresh(2);
      await x.goto(origin + '/teachers');
      await click(x, 'Look at an example');
      await expect(x, 'Example class · All names and work are made up.');
      await shot(x, 'example');
      await field(x, 'Who has not finished').check();
      assert.equal(await x.locator('.cl-grid tbody tr').count(), 4);
      await x.locator('.cl-cell').first().focus();
      await x.keyboard.press('Enter');
      await x.locator('dialog.cl-detail').waitFor();
      await x.keyboard.press('Escape');
      await x.goto(origin + '/teachers#resources');
      await expect(x, 'Teaching resources');
      const old = await fresh(2, false);
      await old.goto(origin + '/teachers');
      await expect(old, 'Teaching resources');
      assert.equal(await old.locator('.classrooms').count(), 0);
      console.log('Account-free example, keyboard, legacy resources and disabled switch passed.');
    }
    if (['backup', 'pictures', 'firefox'].includes(mode)) {
      await p.goto(url);
      await click(p, 'Class backup');
      const wait = p.waitForEvent('download');
      await click(p, 'Download class file');
      const file = await (await wait).path();
      const snapshot = JSON.parse(await readFile(file, 'utf8'));
      assert.equal(snapshot.results.find((r) => r.task === 'solve/exam-talker').program, program);
      await click(p, 'Restore a class');
      await p.locator('input[type=file]').setInputFiles(file);
      await p.getByText(/The server will check/).waitFor();
      await shot(p, 'restore');
      await click(p, 'Restore a copy');
      await expect(p, 'Orbit lab (restored)');
      await click(p, 'View restored work');
      await expect(p, 'Restored work');
      await shot(p, 'archive');
      await click(p, 'View results');
      await p.locator('.cl-cell').nth(2).click();
      await expect(p, program);
      assert.equal(await p.locator('dialog pre svg').count(), 0);
      await p.keyboard.press('Escape');
      await shot(p, 'restored-results');
      await p.goto(origin + '/privacy');
      await expect(p, 'If you join a class');
      await shot(p, 'privacy');
      console.log(
        'Downloaded and restored original JSON. Previous program inspected without executing HTML.',
      );
    }
    if (mode === 'solve') {
      const learner = await fresh(2);
      await learner.goto(origin + '/teachers#today');
      await learner.locator('.classrooms .btn.run').click();
      await login(learner);
      await learner.locator('.cl-today .cl-line').last().locator('button').click();
      await click(learner, 'Show me a solution');
      const actions = learner.locator('.cmds .mini.go');
      const length = await actions.count();
      console.log('Solution steps', length);
      for (let i = 0; i < length; i++) {
        const step = actions.nth(i);
        const cmd = await step.locator('..').innerText();
        await step.click();
        if (!cmd.includes('ros2 run'))
          await learner.waitForFunction(
            (index) => !document.querySelector('.bench').bench.S.ttys[index].busy,
            cmd.includes('Terminal 2') ? 1 : 0,
            { timeout: 30000 },
          );
        await learner.waitForTimeout(350);
      }
      await learner.getByText('Back to Today', { exact: true }).waitFor({ timeout: 60000 });
      await learner.waitForTimeout(3500);
      const proof = await invoke(0, 'class_inspect', { mid: b.id, sid, item: 'solve/exam-talker' });
      assert.ok(
        proof.finished_at &&
          proof.program.includes('class Talker') &&
          proof.program.includes('class Listener') &&
          proof.commands.includes('colcon build') &&
          proof.hints > 0,
      );
      console.log(
        'Python Talker and Listener ran in the workbench, with program, commands and hint in the teacher record.',
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log('All class page checks passed');
} catch (e) {
  for (const page of all)
    if (!page.isClosed()) console.log((await page.locator('body').innerText()).slice(0, 550));
  throw e;
} finally {
  await browser?.close();
  server.kill();
  await db.close();
}
