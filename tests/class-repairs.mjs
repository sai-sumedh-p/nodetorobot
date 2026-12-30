import assert from 'node:assert/strict';
export async function review({ step, p, origin, login, invoke, shot, click, expect, field, fresh, ids }) {
  if (step === 1) {
    await p.goto(origin + '/teachers');
    await expect(p, 'My classes');
    assert.equal(await p.locator('.cl-sample tbody tr').count(), 3);
    await expect(p, 'Orbit Finch');
    assert.equal(await p.locator('.cl-visitor a.btn').count(), 2);
    await shot(p, 'home');
    await click(p, 'Look at an example');
    await expect(p, 'Example class · All names and work are made up.');
    await p.goto(origin + '/teachers#new');
    await p.locator('.classrooms .btn.run').click();
    await login(p);
    await field(p, 'Class name').waitFor();
    await p.goto(origin + '/teachers');
    await expect(p, 'My classes');
    assert.equal(await p.locator('.cl-sample').count(), 0);
    return;
  }
  const cid = await invoke(0, 'class_create', { label: 'Orbit lab' });
  const tasks = ['read/concepts/topics', 'practise/a1', 'solve/exam-talker'];
  const sid = await invoke(0, 'class_session', { cid, label: 'Topics', items: tasks });
  const code = await invoke(0, 'class_code', { cid });
  const enroll = async (who) => {
    await invoke(who, 'class_join', { letters: code, learner: 'Rover ' + who, number_text: 'R' + who });
    const mid = (await invoke(who, 'class_directory')).requests[0].id;
    await invoke(0, 'class_manage', { cid, mid, action: 'approve' });
    return (i, done = true) =>
      invoke(who, 'class_result', {
        mid,
        sid,
        item: tasks[i],
        done,
        seconds: 90,
        hints_used: 1,
        attempts: 2,
      });
  };
  const sign = async (page) => {
    await page.goto(origin + '/teachers#join');
    await page.locator('.classrooms .btn.run').click();
    await login(page);
    await field(page, 'Full name').waitFor();
  };
  const visit = (page) => p.goto(origin + '/teachers#' + page + '/' + cid + '/'.concat(sid));
  if (step === 2) {
    await sign(p);
    async function bars(expected) {
      await visit('project');
      await expect(p, 'Exit projector');
      for (const width of [390, 768, 1366, 1920, 2560]) {
        await p.setViewportSize({ width, height: 768 });
        const bars = await p.getByRole('progressbar').evaluateAll((list) =>
          list.map((el) => {
            const { x, width } = el.getBoundingClientRect();
            return [x, width, el.firstChild.getBoundingClientRect().width / width];
          }),
        );
        assert.equal(bars.length, 3);
        bars.forEach(([x, w, ratio], i) => {
          assert.equal(x, bars[0][0]);
          assert.equal(w, bars[0][1]);
          assert.ok(Math.abs(ratio - expected[i]) < 0.001);
        });
      }
    }
    await bars([0, 0, 0]);
    const first = await enroll(1),
      second = await enroll(2);
    await first(0);
    await second(0);
    await first(1);
    await first(2, false);
    await bars([1, 0.5, 0]);
    await shot(p, 'projector');
    console.log('Empty class, full, partial and zero widths aligned at five viewport sizes.');
    return;
  }
  if (step === 3) {
    const submit = await enroll(1);
    await submit(1, false);
    await sign(p);
    await visit('results');
    await expect(p, '0 of 1 finished. Most are still at: Start your first nodes.');
    await shot(p, 'results');
    await p.goto(origin + '/teachers#share/' + cid);
    await click(p, 'Your students have no accounts yet?');
    await expect(p, 'Share one temporary link so students can create accounts before joining the class.');
    await field(p, 'Duration').selectOption('30');
    await shot(p, 'share');
    await click(p, 'Open signup');
    await expect(p, 'Signup link');
    return;
  }
  if (step === 4) {
    const q = await fresh(1);
    await sign(q);
    await field(q, 'Full name').fill('Orbit Finch');
    await field(q, 'Roll number').fill('B02');
    assert.ok(!(await q.locator('body').innerText()).includes(ids[1]));
    assert.equal(await q.getByText(/account ID/i).count(), 0);
    await shot(q, 'join');
    for (const locale of ['en-US', 'de-DE']) {
      const page = await fresh(2, true, locale);
      await page.goto(origin + '/teachers#example');
      await page.locator('.cl-cell').first().click();
      const text = await page.locator('.cl-detail dd').first().innerText();
      const expected = await page.evaluate(() =>
        new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(Date.UTC(2026, 0, 12, 10, 8)),
        ),
      );
      assert.equal(text, expected);
      assert.doesNotMatch(text, /\d+:\d+:\d+/);
      console.log(locale, text);
      if (locale === 'de-DE') await shot(page, 'dates');
    }
    return;
  }
  if (step === 5) {
    const q = await fresh(1);
    await sign(q);
    assert.equal(await q.locator('#menu').getByText('My class').isVisible(), false);
    await enroll(1);
    await q.goto(origin + '/');
    const my = q.locator('.hero-copy a[href="/progress#class"]');
    await my.waitFor({ timeout: 15000 });
    assert.equal(await q.locator('.hero-copy h1').innerText(), 'Welcome back');
    await shot(q, 'welcome');
    await my.click();
    await expect(q, 'Topics · 3 left');
    assert.equal(new URL(q.url()).pathname, '/progress');
    await q.locator('#menu-btn').click();
    await q.locator('#menu').getByText('My class', { exact: true }).waitFor();
    await shot(q, 'menu');
    await q.locator('#menu').getByText('My class', { exact: true }).click();
    await expect(q, 'Topics · 3 left');
    await q.goto(origin + '/teachers#today');
    await expect(q, 'Topics · 3 left');
    await q.goto(origin + '/');
    await my.waitFor();
    await q.evaluate(async () => {
      const { account } = await import('/js/core/account.js');
      await account.signOut();
    });
    await my.waitFor({ state: 'detached' });
    assert.equal(await q.locator('#menu a[href="/progress#class"]').getAttribute('hidden'), '');
    console.log('New member, no level progress, menu, front page, legacy URL and sign out checked.');
    return;
  }
  if (step === 6) {
    const q = await fresh(1);
    await sign(q);
    for (const route of ['', '#new', '#restore']) {
      await q.goto(origin + '/teachers' + route);
      await expect(q, 'You don’t have teacher access yet.');
      assert.equal(await q.locator('.classrooms form').count(), 0);
      if (route === '#new') await shot(q, 'access');
      if (!route) await shot(q, 'student-teachers');
    }
    await click(q, 'Ask for teacher access');
    await q.locator('dialog.feedback').waitFor();
    await q.keyboard.press('Escape');
    await assert.rejects(invoke(1, 'class_create', { label: 'Denied' }), /Teacher access/);
    await sign(p);
    await p.goto(origin + '/teachers#new');
    await field(p, 'Class name').waitFor();
    console.log('Owner-granted role required. Feedback opens, no message sent.');
    return;
  }
  if (step === 7) {
    await sign(p);
    await visit('share');
    const choose = field(p, 'Who may join?');
    await choose.selectOption('timed');
    await field(p, 'Open for').selectOption('20');
    await field(p, 'Places to admit').fill('2');
    await click(p, 'Open class');
    await expect(p, 'Close now');
    const clock = p.locator('.cl-admit strong');
    const first = await clock.innerText();
    await p.waitForFunction((old) => document.querySelector('.cl-admit strong').textContent !== old, first);
    await shot(p, 'door');
    await click(p, 'Close now');
    await p.locator('.cl-admit select:enabled').first().waitFor();
    for (const who of [1, 2])
      assert.equal(
        await invoke(who, 'class_join', { letters: code, learner: 'Rover ' + who, number_text: 'R' + who }),
        'waiting',
      );
    await click(p, 'View requests');
    await expect(p, 'Accept all (2)');
    await shot(p, 'bulk');
    let confirmations = 0;
    p.on('dialog', async (d) => {
      confirmations++;
      await d.accept();
    });
    await click(p, 'Accept all (2)');
    await expect(p, 'Requests · 0');
    assert.equal(confirmations, 1);
    assert.equal(await p.getByText('Remove', { exact: true }).count(), 2);
    await click(p, 'Remove');
    await p.waitForFunction(() => document.querySelectorAll('.cl-body .cl-line').length === 1);
    await click(p, 'Share');
    await choose.selectOption('list');
    await field(p, 'Roll number and name, one pair per line').fill('R5,Orbit Finch');
    await shot(p, 'list');
    await click(p, 'Save list');
    await p.getByText('List saved.', { exact: false }).first().waitFor();
    const who = (await invoke(1, 'class_directory')).requests.length ? 2 : 1;
    assert.equal(
      await invoke(who, 'class_join', { letters: code, learner: 'FINCH.   Orbit', number_text: 'r5' }),
      'approved',
    );
    console.log(
      'Timed admission, countdown, immediate close, one confirmation, removal and saved list passed.',
    );
    return;
  }
  if (step === 11) {
    await sign(p);
    await p.goto(origin + '/teachers#new');
    await field(p, 'Class name').fill('Simple lab');
    await p.locator('form.cl-form button[type=submit]').click();
    await field(p, 'Ready-made session or course').selectOption({ label: 'Topics' });
    await click(p, 'Save and share');
    const link = await field(p, 'Class link').inputValue();
    assert.equal(await field(p, 'Who may join?').inputValue(), 'open');
    await shot(p, 'open');
    const q = await fresh(1);
    await q.goto(link);
    await q.locator('.classrooms .btn.run').click();
    await login(q);
    await field(q, 'Full name').fill('Rover Star');
    await field(q, 'Roll number').fill('X01');
    await shot(q, 'join-simple');
    await click(q, 'Join');
    await expect(q, 'Topics · 3 left');
    const letters = link.slice(-6);
    assert.equal(
      await invoke(2, 'class_join', { letters, learner: 'Same Roll', number_text: 'x01' }),
      'waiting',
    );
    await field(p, 'Who may join?').selectOption('manual');
    await click(p, 'Approve each student myself');
    await p.waitForFunction(() => document.querySelector('.cl-admit select')?.value === 'manual');
    await field(p, 'Who may join?').selectOption('open');
    await click(p, 'Let everyone with the code in');
    await expect(p, 'Students type the code, their name and roll number, and start.');
    console.log('A new class is open: code, name, roll number, first task. A taken roll waits.');
    return;
  }
  if (step === 8 || step === 9) {
    if (step === 9)
      await invoke(0, 'class_session', {
        cid,
        label: 'Robot workshop',
        items: ['practise/drill-names', 'solve/exercise-three', 'practise/sandbox'],
      });
    await invoke(0, 'class_door', { cid, minutes: 10, places: 1 });
    const q = await fresh(1);
    await sign(q);
    await field(q, 'Class code').fill(code);
    await field(q, 'Full name').fill('Rover Star');
    await field(q, 'Roll number').fill('X01');
    await click(q, 'Join');
    const start = q.locator('.cl-priority');
    const bar = q.locator('.cl-tracking');
    const checkBar = async (n, label) => {
      await bar.getByText('Task ' + n + ' of 3', { exact: true }).waitFor({ timeout: 15000 });
      assert.ok(await bar.getByText(label, { exact: true }).isVisible());
      for (const width of [390, 1366]) {
        await q.setViewportSize({ width, height: width === 390 ? 844 : 768 });
        await q.waitForTimeout(250);
        const layout = await q.evaluate(() => {
          const rect = document.querySelector('.cl-tracking').getBoundingClientRect();
          const b = document.querySelector('.bench')?.getBoundingClientRect();
          return (
            rect.top >= 0 &&
            rect.right <= innerWidth + 1 &&
            (!b || (b.top >= rect.bottom - 1 && b.bottom <= innerHeight + 1))
          );
        });
        assert.ok(layout, 'bar fits ' + width + ' for task ' + n);
      }
      console.log('Bar checked', label, n);
    };
    await start.waitFor();
    if (step === 9) {
      await start.click();
      for (const [i, screen] of ['drill', 'exercise', 'simulator'].entries()) {
        await checkBar(i + 1, 'Robot workshop');
        await shot(q, screen);
        if (i !== 2) await bar.locator('button').click();
      }
      await q.locator('.term .xterm-screen').first().click();
      await q.keyboard.type('ros2 run turtlesim turtlesim_node');
      await q.keyboard.press('Enter');
      await bar.getByText(/^Done/).waitFor();
      await q.goBack();
      await expect(q, 'Robot workshop · 2 left');
      console.log('Simulator node counted and Back returned to the class.');
      return;
    }
    await shot(q, 'my-class');
    await start.click();
    await checkBar(1, 'Topics');
    await q.reload();
    await checkBar(1, 'Topics');
    await q.goBack();
    await start.click();
    await checkBar(1, 'Topics');
    await q.locator('fieldset.con-ask button').first().click();
    await q.locator('.con-ask .right').waitFor();
    await shot(q, 'read');
    await bar.getByText(/^Done/).waitFor({ timeout: 40000 });
    await shot(q, 'next');
    await bar.locator('button').click();
    await checkBar(2, 'Topics');
    await shot(q, 'practise');
    await q.locator('.mini.go:visible').first().click();
    await q.waitForTimeout(900);
    await q.locator('.mini.go:visible').last().click();
    await q.waitForTimeout(800);
    await q.locator('.term .xterm-screen').nth(1).click();
    for (let n = 0; n < 4; n++) {
      await q.keyboard.press('ArrowUp');
      await q.waitForTimeout(950);
    }
    await q.getByText(/Both use the same topic/).click();
    await q.locator('.term .xterm-screen').nth(1).click();
    await q.keyboard.press('Control+c');
    const next = q.locator('dialog .cl-finish button');
    await next.waitFor();
    await shot(q, 'level-done');
    await next.click();
    await checkBar(3, 'Topics');
    await shot(q, 'solve');
    await click(q, 'Show me a solution');
    const actions = q.locator('.cmds .mini.go');
    const count = await actions.count();
    for (let i = 0; i < count; i++) {
      const control = actions.nth(i),
        cmd = await control.locator('..').innerText();
      await control.click();
      if (!cmd.includes('ros2 run'))
        await q.waitForFunction(
          (index) => !document.querySelector('.bench').bench.S.ttys[index].busy,
          cmd.includes('Terminal 2') ? 1 : 0,
          { timeout: 30000 },
        );
      await q.waitForTimeout(350);
    }
    await q
      .locator('dialog .cl-finish')
      .getByText('All done. Your teacher can see it.')
      .waitFor({ timeout: 60000 });
    await shot(q, 'all-done');
    await next.click();
    await expect(q, 'Topics · 0 left');
    const record = await invoke(0, 'class_board', { cid, sid, known: {} });
    assert.equal(record.people[0].row.results.filter((x) => x.finished_at).length, 3);
    console.log('Student finished Read, Practise and Solve via Next. All three visible to the teacher.');
    return;
  }
  if (step === 10) {
    await p.goto(origin + '/privacy');
    await p.getByText(/With the code you usually join/).waitFor();
    await shot(p, 'privacy');
    const q = await fresh(1);
    await sign(q);
    await invoke(0, 'class_door', { cid, minutes: 10, places: 1 });
    await invoke(0, 'class_session', { cid, label: 'One node', items: ['practise/sandbox'] });
    await field(q, 'Class code').fill(code);
    await field(q, 'Full name').fill('Test Rover');
    await field(q, 'Roll number').fill('X01');
    await click(q, 'Join');
    await q.locator('.cl-priority').click();
    await q.locator('.cl-tracking').getByText('Task 1 of 1').waitFor();
    await q.route('**/rest/v1/rpc/class_submit', (r) => r.abort());
    await q.locator('.term .xterm-screen').first().click();
    await q.keyboard.type('ros2 run turtlesim turtlesim_node');
    await q.keyboard.press('Enter');
    await expect(q, 'Done · saved on this device');
    await q.waitForTimeout(3200);
    await q.reload();
    await expect(q, 'Done · saved on this device');
    assert.equal(await q.getByText(/Your teacher can see it/).count(), 0);
    await q.unroute('**/rest/v1/rpc/class_submit');
    await q.evaluate(() => dispatchEvent(new Event('online')));
    await expect(q, 'All done. Your teacher can see it.');
    console.log(
      'Saved list disclosure, blocked last hand-in, reload, acknowledgement only after reconnect passed.',
    );
    return;
  }
  throw Error('Unknown repair');
}
