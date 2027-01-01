// Run with tests/class-pages.mjs. All traffic outside loopback is denied.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { sheets, pdfName } from '../site/js/content/sheets.js';
import { makeSheets } from '../site/js/content/lab-sheets.js';
import { pathOf } from '../site/js/core/routes.js';
const data = await makeSheets((p) => readFile('site/js/content/' + p, 'utf8'));
async function shot(page, id, mode, focus) {
  if (mode.endsWith('firefox')) return;
  await page.locator('.toast').first().waitFor({ state: 'hidden' });
  await page.evaluate(() => document.fonts.ready);
  for (const width of [768, 1920, 2560, 390, 1366]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 1366 ? 768 : 980 });
    if (focus) await focus.scrollIntoViewIfNeeded();
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      id + ' overflow ' + width,
    );
    if (![390, 1366].includes(width)) continue;
    for (const theme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme: theme });
      await page.screenshot({
        path: 'pictures/sheets/' + id + '-' + width + '-' + theme + '.png',
        animations: 'disabled',
        fullPage: !focus,
      });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
}
async function save(page, link, name) {
  const event = page.waitForEvent('download');
  await link.click();
  const d = await event;
  const bytes = await readFile(await d.path());
  assert.ok(bytes.equals(await readFile('site/files/' + name)), name);
}
export async function check(ctx) {
  const { mode, origin, fresh } = ctx;
  if (mode.startsWith('sheets-class')) return classroom(ctx);
  const p = await fresh(2, false);
  p.setDefaultTimeout(14000);
  await p.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    }),
  );
  const index = p.locator('.cs-list');
  for (const route of ['/learn', '/reference', '/teachers', '/simulator']) {
    await p.goto(origin + route);
    if (route === '/simulator') await p.getByRole('button', { name: 'Samples', exact: true }).click();
    const link = p.getByRole('link', { name: 'Cheat sheets', exact: true });
    await link.click();
    await index.waitFor();
    assert.equal(new URL(p.url()).pathname, '/cheat-sheet');
    console.log('Cheat sheets link from', route);
  }
  await p.goto(origin + '/cheat-sheet');
  await index.waitFor();
  assert.equal(await index.locator('.cs-open').count(), 11);
  await shot(p, 'index', mode);
  await save(p, p.locator('.cs-bundle a'), pdfName('lab-sheets'));
  await p.locator('.cs-legacy summary').click();
  await shot(p, 'original', mode);
  await save(p, p.locator('.cs-legacy a[download]'), 'ros2-cheat-sheet.pdf');
  await p.locator('.cs-legacy summary').click();
  for (const s of data) {
    if (mode === 'sheets-services' && s.id !== 'services') continue;
    const link = p.locator('.cs-open[href="' + pathOf('cheatsheet/' + s.id) + '"]');
    await link.focus();
    await p.keyboard.press('Enter');
    await p.locator('.cs-topic').waitFor();
    assert.equal(await p.locator('.cs-topic h1').textContent(), s.title);
    const expected = s.groups.flatMap((g) => g[1].map((r) => r[0]));
    assert.deepEqual(await p.locator('.cs-part li code').allTextContents(), expected);
    assert.deepEqual(
      await p.locator('.cs-source pre').allTextContents(),
      s.files.map((f) => f[1]),
    );
    assert.equal(await p.locator('.cs-qr').getAttribute('href'), pathOf(s.level));
    assert.equal(await p.locator('.cs-side li').count(), 3);
    await shot(p, s.id, mode);
    await save(p, p.locator('.cs-topic header a[download]').first(), pdfName(s.id));
    await p.locator('.cs-part button').first().click();
    assert.equal(await p.evaluate(() => window.copied), expected[0]);
    if (s.files.length) {
      await p.locator('.cs-source button').first().click();
      assert.equal(await p.evaluate(() => window.copied), s.files[0][1]);
    }
    await p
      .locator('.con-ask button')
      .nth(+s.number % 2)
      .click();
    await p.locator('.con-ask .right').waitFor();
    await p.locator('.cs-back').click();
    await index.waitFor();
    console.log(s.id, 'content, PDF, copy, question, level and return passed');
  }
  await p.goto(origin + '/cheat-sheet#qos');
  await p.locator('.cs-topic').waitFor();
  await p.reload();
  await p.locator('.cs-topic').waitFor();
  await p.getByRole('link', { name: 'Open the simulator' }).click();
  await p.locator('.bench .term').first().waitFor();
  console.log('Direct link survives reload and opens simulator');
}
async function classroom({ p, mode, origin, login, invoke, fresh, click, field, expect }) {
  p.setDefaultTimeout(15000);
  await p.goto(origin + '/teachers#new');
  await p.locator('.classrooms .btn.run').click();
  await login(p);
  await field(p, 'Class name').fill('Moon lab');
  await p.locator('form.cl-form button[type=submit]').click();
  await field(p, 'Session name').fill('Wires and messages');
  await field(p, 'Search Read').fill('cheat sheet');
  const sel = field(p, 'Add Read task');
  assert.equal(await sel.locator('option').count(), sheets.length + 1);
  await sel.selectOption('read/cheatsheet/qos');
  await shot(p, 'teacher', mode, sel);
  await click(p, 'Save and share');
  const code = (await field(p, 'Class link').inputValue()).slice(-6);
  const cid = (await invoke(0, 'class_directory')).owned[0].id;
  await invoke(1, 'class_join', { letters: code, learner: 'Orbit Finch', number_text: 'M23' });
  await p.goto(origin + '/teachers#people/' + cid);
  await click(p, 'Approve');
  await expect(p, 'M23 · approved');
  const q = await fresh(1);
  q.setDefaultTimeout(16000);
  await q.goto(origin + '/teachers#today');
  await q.locator('.classrooms .btn.run').click();
  await login(q);
  await q.locator('.cl-today button').first().click();
  await q.locator('.cl-tracking').waitFor();
  await q.locator('.cs-topic h1').waitFor();
  assert.equal(new URL(q.url()).hash, '#qos');
  await shot(q, 'student', mode);
  const read = async () =>
    (await invoke(1, 'class_board', { cid, sid: null, known: {} })).people[0].row.results.find(
      (r) => r.task === 'read/cheatsheet/qos',
    );
  await q.locator('.con-ask button').nth(1).click();
  await q.locator('.con-ask .wrong').waitFor();
  await q.waitForTimeout(32000);
  assert.equal((await read())?.finished_at, null);
  await q.locator('.con-ask button').first().click();
  await q.locator('.con-ask .right').waitFor();
  let result;
  for (let n = 0; n < 20; n++) {
    result = await read();
    if (result?.finished_at) break;
    await q.waitForTimeout(1000);
  }
  assert.ok(result.finished_at && result.active_seconds >= 30);
  console.log(
    'Local teacher assigned QoS. Wrong answer remained unfinished. Correct answer finished after',
    result.active_seconds,
    'active seconds.',
  );
}
