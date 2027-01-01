import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';

export async function walk(ctx) {
  const { mode, p, origin, login, invoke, shot, click, expect, field } = ctx;
  if (mode === 'teacher-timed' || mode === 'teacher-timed-firefox') await timed(ctx);
  if (mode === 'teacher-resources' || mode === 'teacher-firefox') await resources(ctx);
  if (mode === 'teacher-home' || mode === 'teacher-firefox') {
    const calls = [];
    p.on('request', (request) => {
      if (/\/(auth|rest)\//.test(new URL(request.url()).pathname)) calls.push(request.method());
    });
    await p.goto(origin + '/teachers');
    await expect(p, 'My classes');
    assert.equal(await p.locator('.cl-sample tbody tr').count(), 3);
    assert.deepEqual(await p.locator('.cl-home .btn').allTextContents(), [
      'Make a class',
      'Look at an example',
    ]);
    await shot(p, 'visitor');
    await p.locator('.cl-visitor .btn.ghost').focus();
    await p.keyboard.press('Enter');
    await expect(p, 'Example class · All names and work are made up.');
    const rows = p.locator('.cl-grid tbody tr');
    assert.equal(await rows.count(), 6);
    await shot(p, 'example');
    await rows.first().locator('.cl-cell').last().click();
    await expect(p, 'Program');
    assert.equal(await p.getByText('Reopen task').count(), 0);
    await shot(p, 'work');
    await p.keyboard.press('Escape');
    await field(p, 'Who has not finished').check();
    assert.equal(await rows.count(), 4);
    await click(p, 'Projector');
    await expect(p, 'Exit projector');
    assert.ok(!(await p.locator('.classrooms').innerText()).includes('Orbit Finch'));
    await shot(p, 'projector');
    await click(p, 'Exit projector');
    await click(p, 'Sessions');
    await expect(p, 'Session tasks');
    assert.equal(await p.locator('.cl-line a').count(), 3);
    await shot(p, 'sessions');
    await click(p, 'Students');
    await expect(p, 'Students · 6');
    assert.equal(await p.locator('.cl-line').count(), 6);
    await shot(p, 'students');
    await click(p, 'View results');
    await expect(p, 'Projector');
    await p.locator('.cl-back').click();
    await expect(p, 'Make a class');
    assert.deepEqual(calls, []);
    console.log(
      'Signed-out example, keyboard, detail, unfinished filter, projector, sessions and six students. No account or database requests.',
    );
    await click(p, 'Make a class');
    await p.locator('.classrooms .btn.run').click();
    await login(p);
    await field(p, 'Class name').waitFor();
    await p.locator('.cl-back').click();
    await expect(p, 'My classes');
    assert.deepEqual(await p.locator('.cl-home .btn').allTextContents(), ['Make a class']);
    await shot(p, 'empty');
    await invoke(0, 'class_create', { label: 'Orbit lab' });
    await invoke(0, 'class_create', { label: 'Comet lab' });
    await p.reload();
    await expect(p, 'Comet lab');
    assert.equal(await p.locator('.cl-owned').count(), 2);
    await shot(p, 'mine');
    await click(p, 'Orbit lab');
    await expect(p, 'Make a session');
    await p.locator('.cl-back').click();
    await click(p, 'Teaching resources');
    for (const label of ['Restore a class', 'Look at an example', 'Join a class', 'Today'])
      await expect(p, label);
    console.log(
      'Teacher dashboard has one button. Returning teacher opened an owned class and secondary tools.',
    );
  }
}

async function resources({ fresh, origin, shot, field, click, expect }) {
  const p = await fresh(2);
  await p.goto(origin + '/teachers');
  await click(p, 'Teaching resources');
  const index = p.locator('.teach-index');
  await index.waitFor();
  assert.equal(await index.locator('li').count(), 8);
  await shot(p, 'resources');
  const go = async (label, key) => {
    await index.getByText(label, { exact: true }).click();
    await p.getByRole('heading', { name: label, exact: true, level: 1 }).waitFor();
    assert.equal(new URL(p.url()).hash, '#' + key);
    assert.equal(await p.locator('.teach h1').count(), 1);
    assert.ok((await p.locator('.teach .btn.run').count()) <= 1);
  };
  const back = async () => {
    await p.locator('.teach-back').click();
    await index.waitFor();
  };
  for (const [label, key] of [
    ['Lecture demos', 'lecture'],
    ['Student reports', 'reports'],
    ['How courses work', 'how'],
    ['College questions', 'college'],
    ['Ready-made courses', 'ready'],
  ]) {
    await go(label, key);
    if (key === 'lecture') assert.equal(await p.locator('.teach-lecture a.btn').count(), 5);
    if (key === 'reports')
      assert.equal(await p.locator('.teach a.btn').getAttribute('href'), '/check-a-report');
    if (key === 'college') {
      assert.equal(await p.locator('.teach details').count(), 7);
      await click(p, 'What does it cost?');
    }
    await shot(p, key);
    if (key !== 'ready') await back();
  }
  await p.getByRole('button', { name: 'Change it' }).nth(1).click();
  await p.locator('.tb-part').first().waitFor();
  const parts = await p.locator('.tb-part').count();
  assert.ok(parts > 5);
  const title = field(p, 'Name of the course');
  const saved = await title.inputValue();
  assert.ok(saved.length);
  assert.equal(await p.locator('.tb-options[open]').count(), 0);
  await shot(p, 'builder');
  await click(p, 'Files and SCORM');
  await expect(p, 'For Moodle or Canvas (SCORM)');
  const json = p.waitForEvent('download');
  await click(p, 'Save as a file');
  assert.ok((await json).suggestedFilename().endsWith('.json'));
  await back();
  await go('Export to SCORM', 'scorm');
  assert.ok((await field(p, 'Course to export').locator('option:checked').innerText()).includes(saved));
  assert.equal(await p.locator('#builder').count(), 0);
  const download = p.waitForEvent('download');
  await click(p, 'Download SCORM ZIP');
  const zip = await download;
  assert.match(zip.suggestedFilename(), /-scorm\.zip$/);
  assert.equal(await zip.failure(), null);
  await shot(p, 'scorm');
  await back();
  await go('Make a course', 'builder');
  assert.equal(await p.locator('.tb-part').count(), parts);
  await back();
  await go('Make a test', 'test');
  await shot(p, 'test');
  p.once('dialog', (d) => d.dismiss());
  await click(p, 'Make a new test');
  await p.locator('.teach-head h1').filter({ hasText: 'Make a test' }).waitFor();
  p.once('dialog', (d) => d.accept());
  await click(p, 'Make a new test');
  await p.locator('.tb-part').first().waitFor();
  assert.ok((await title.inputValue()).startsWith('Test,'));
  await back();
  await go('Ready-made courses', 'ready');
  await p.getByRole('button', { name: 'Look at it' }).nth(1).click();
  await p.locator('.course-part').first().waitFor();
  await expect(p, 'Print the plan');
  const off = await fresh(2, false);
  await off.goto(origin + '/teachers');
  await off.locator('.teach-index').waitFor();
  assert.equal(await off.locator('.classrooms,.teach-index nav').count(), 0);
  await shot(off, 'disabled');
  await off.getByText('Export to SCORM', { exact: true }).click();
  await field(off, 'Course to export').selectOption('1');
  const readyZip = off.waitForEvent('download');
  await click(off, 'Download SCORM ZIP');
  assert.match((await readyZip).suggestedFilename(), /-scorm\.zip$/);
  console.log('Course JSON and SCORM ZIPs from a draft and a ready-made course downloaded.');
  for (const [key, selector] of [
    ['lecture', '.teach-lecture li'],
    ['builder', '#builder .tb-part'],
    ['ready', '.teach-ready li'],
    ['resources', '.teach-index li'],
  ]) {
    await off.goto(origin + '/teachers#' + key);
    await off.locator(selector).first().waitFor();
  }
  console.log(
    'Eight resource pages, legacy links, disabled mode, semester draft across routes, SCORM ZIP download, replacing a draft, test generation and print control passed.',
  );
}

// Time only the UI walk. No seeded class, direct route jumps, screenshots or system clipboard.
async function timed({ fresh, origin, field, expect, invoke, shot }) {
  const p = await fresh(0);
  await p.goto(origin + '/teachers');
  await expect(p, 'My classes');
  assert.equal((await invoke(0, 'class_directory')).owned.length, 0);
  const start = performance.now();
  const sequence = [];
  const elapsed = () => Math.round(performance.now() - start);
  const press = async (label, locator) => {
    await locator.click();
    sequence.push(label);
    console.log('Click', sequence.length, label, elapsed(), 'ms');
  };
  await press('Make a class', p.locator('.cl-visitor .btn.run'));
  await press('Sign in', p.locator('.classrooms .btn.run'));
  await press('Sign-in name', p.locator('dialog input[name=username]'));
  await p.keyboard.type('lab_rover');
  await press('Password', p.locator('dialog input[name=password]'));
  await p.keyboard.type(randomUUID());
  await press('Submit sign-in', p.locator('dialog button[type=submit]'));
  const name = field(p, 'Class name');
  await name.waitFor();
  const signed = elapsed();
  await press('Class name', name);
  await p.keyboard.type('Orbit lab');
  await press('Make a class', p.locator('.cl-form button[type=submit]'));
  const label = field(p, 'Session name');
  await press('Session name', label);
  await p.keyboard.type('Signals');
  await p.keyboard.press('Tab');
  const menu = field(p, 'Ready-made session or course');
  assert.ok(await menu.evaluate((el) => el === document.activeElement));
  await p.keyboard.press('ArrowDown');
  await p.keyboard.press('Enter');
  await expect(p, 'Talker and listener');
  console.log('Used Tab, ArrowDown and Enter to select Topics.');
  assert.equal(await p.locator('.cl-picks .cl-line').count(), 3);
  await press('Save and share', p.getByRole('button', { name: 'Save and share' }));
  const link = await field(p, 'Class link').inputValue();
  assert.match(link, /\/teachers#join\/[A-Z]{6}$/);
  const total = elapsed();
  console.log(
    'Link visible after',
    sequence.length,
    'clicks and',
    total,
    'ms from Make a class,',
    total - signed,
    'ms from signed-in form.',
  );
  assert.ok(total < 180000);
  const cid = (await invoke(0, 'class_directory')).owned[0].id;
  assert.equal(link, origin + '/teachers#join/' + (await invoke(0, 'class_code', { cid })));
  const board = await invoke(0, 'class_board', { cid, sid: null, known: {} });
  const s = board.meta.sessions[0];
  assert.equal(s.title, 'Signals');
  assert.deepEqual(s.tasks, ['read/concepts/topics', 'practise/a1', 'solve/exam-talker']);
  console.log('Local database confirmed Read, Practise, Solve and the displayed invite. Nothing sent.');
  await shot(p, 'share');
  await p.getByText('Your students have no accounts yet?', { exact: true }).click();
  assert.equal(await p.locator('.classrooms .btn.run:visible').count(), 1);
  await p.goBack();
  await field(p, 'Session name').waitFor();
  await shot(p, 'session');
}
