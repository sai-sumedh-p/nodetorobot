import assert from 'node:assert/strict';
// Two separate signed-in contexts, local simulated auth and PGlite only.
export async function walk({ mode, fresh, origin, login, invoke, field, expect, click }) {
  const [, pixels, colorScheme] = mode.split('-'),
    width = Number(pixels);
  const page = async (who) => {
    const p = await fresh(who);
    await p.setViewportSize({ width, height: width === 390 ? 844 : width === 1920 ? 1080 : 768 });
    await p.emulateMedia({ colorScheme });
    p.setDefaultTimeout(16000);
    return p;
  };
  const fits = async (p, step) => {
    const layout = await p.evaluate(() => [
      document.documentElement.scrollWidth,
      innerWidth,
      matchMedia('(prefers-color-scheme: dark)').matches,
    ]);
    assert.ok(layout[0] <= layout[1] + 1, step + ' ' + layout);
    assert.equal(layout[2], colorScheme === 'dark');
    console.log('PASS', step, width, colorScheme);
  };
  const p = await page(0);
  await p.goto(origin + '/teachers');
  await p.locator('.cl-visitor .btn.run').press('Enter');
  await p.locator('.classrooms .btn.run').click();
  await login(p);
  await field(p, 'Class name').fill('Comet lab');
  await p.locator('.cl-form button[type=submit]').click();
  const name = field(p, 'Session name');
  await name.fill('Signals');
  await field(p, 'Ready-made session or course').selectOption({ label: 'Topics' });
  await expect(p, 'Talker and listener');
  assert.equal(await p.locator('.cl-picks .cl-line').count(), 3);
  await fits(p, 'Teacher three tasks');
  await click(p, 'Save and share');
  const link = await field(p, 'Class link').inputValue();
  assert.match(link, /\/teachers#join\/[A-Z]{6}$/);
  await fits(p, 'Teacher share');
  const cid = (await invoke(0, 'class_directory')).owned[0].id;
  const board = () => invoke(0, 'class_board', { cid, sid: null, known: {} });
  assert.equal(link, origin + '/teachers#join/' + (await board()).meta.code);
  const q = await page(1);
  await q.goto(link);
  await q.locator('.classrooms .btn.run').click();
  await login(q);
  await field(q, 'Full name').fill('Orbit Comet');
  await field(q, 'Roll number').fill('C01');
  await click(q, 'Join');
  await expect(q, 'Signals · 3 left');
  await fits(q, 'Today');
  const start = q.locator('.cl-priority'),
    bar = q.locator('.cl-tracking');
  const check = async (n) => {
    await bar.getByText('Task ' + n + ' of 3', { exact: true }).waitFor();
    await fits(q, 'Student task ' + n);
  };
  await start.click();
  await check(1);
  await q.reload();
  await check(1);
  await q.goBack();
  await start.press('Enter');
  await check(1);
  await q.locator('fieldset.con-ask button').first().click();
  await q.locator('.con-ask .right').waitFor();
  await bar.getByText(/^Done/).waitFor({ timeout: 50000 });
  await bar.locator('button').click();
  await check(2);
  const pane = async (key) => {
    const button = q.locator('.bench-nav [data-to=' + key + ']');
    if ((await button.isVisible()) && (await button.getAttribute('aria-pressed')) !== 'true')
      await button.click();
  };
  for (let i = 0; i < 2; i++) {
    await pane('lesson');
    await q.locator('.step.now .mini.go').first().click();
    await q.waitForFunction((index) => document.querySelector('.bench').bench.S.at > index, i);
  }
  await pane('term');
  const terminal = q.locator('.term .xterm-screen').nth(1);
  await terminal.click();
  for (let i = 0; i < 10; i++) {
    await q.keyboard.press('ArrowUp');
    await q.waitForTimeout(900);
    if (await q.evaluate(() => document.querySelector('.bench').bench.S.at >= 3)) break;
  }
  await pane('lesson');
  await q.getByText(/Both use the same topic/).click();
  await pane('term');
  await terminal.click();
  await q.keyboard.press('Control+c');
  const next = q.locator('dialog .cl-finish button');
  await next.click();
  await check(3);
  await pane('lesson');
  await click(q, 'Show me a solution');
  const actions = q.locator('.cmds .mini.go');
  for (let i = 0; i < (await actions.count()); i++) {
    await pane('lesson');
    const action = actions.nth(i),
      cmd = await action.locator('..').innerText();
    await action.click();
    await q.waitForTimeout(450);
    if (!cmd.includes('ros2 run'))
      await q.waitForFunction(
        (index) => !document.querySelector('.bench').bench.S.ttys[index].busy,
        cmd.includes('Terminal 2') ? 1 : 0,
        { timeout: 45000 },
      );
  }
  await q
    .locator('dialog .cl-finish')
    .getByText('All done. Your teacher can see it.')
    .waitFor({ timeout: 60000 });
  await next.click();
  await expect(q, 'Signals · 0 left');
  await q.reload();
  await expect(q, 'Signals · 0 left');
  assert.equal((await board()).people[0].row.results.filter((r) => r.finished_at).length, 3);
  await fits(q, 'Return to completed list and teacher sees three results');
}
