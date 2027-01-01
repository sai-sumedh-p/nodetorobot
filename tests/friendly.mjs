// Fresh Playwright contexts. The class harness denies external requests and supplies a local config.
import assert from 'node:assert/strict';
const viewport = (width) => ({ width, height: width === 390 ? 844 : width === 1366 ? 768 : 960 });
async function shot(p, id, focus) {
  await p.evaluate(() => document.fonts.ready);
  for (const width of [768, 1920, 2560, 390, 1366]) {
    await p.setViewportSize(viewport(width));
    if (width <= 900 && ['samples', 'views'].includes(id)) {
      const tab = p.locator('.bench-nav button[data-to="' + (id === 'samples' ? 'lesson' : 'views') + '"]');
      if ((await tab.getAttribute('aria-pressed')) !== 'true') await tab.click();
    }
    if (focus) await focus.scrollIntoViewIfNeeded();
    assert.ok(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      id + ' overflow ' + width,
    );
    if (![390, 1366].includes(width)) continue;
    for (const theme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: theme });
      await p.screenshot({
        path: 'pictures/friendly/' + id + '-' + width + '-' + theme + '.png',
        animations: 'disabled',
      });
    }
  }
  await p.emulateMedia({ colorScheme: 'light' });
}
export async function walk(ctx) {
  const { mode, origin, fresh } = ctx;
  const p = await fresh(2, false);
  p.setDefaultTimeout(15000);
  if (mode.startsWith('friendly-first')) {
    for (const width of [1366, 390]) {
      const page = width === 1366 ? p : await fresh(2, false);
      page.setDefaultTimeout(24000);
      await page.setViewportSize(viewport(width));
      const start = Date.now();
      await page.goto(origin);
      const drive = page.getByRole('button', { name: 'Drive in a circle', exact: true });
      await page.locator('.hero-demo').scrollIntoViewIfNeeded();
      await drive.waitFor();
      // Read the actual stage pose on render. The observer never sets a command or position.
      await page.evaluate(async () => {
        const { Stage } = await import('/js/kit/stage.js');
        const draw = Stage.prototype.render;
        Stage.prototype.render = function (...args) {
          const result = draw.apply(this, args);
          if (this.canvas.id === 'hero-canvas' && this.sys.robot) {
            const { x, y } = this.sys.robot;
            window.position = { x, y, drawn: !!this.w };
          }
          return result;
        };
      });
      await page.waitForFunction(() => window.position);
      const before = await page.evaluate(() => window.position);
      assert.ok(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
      const ready = Date.now();
      await drive.click();
      await page.waitForFunction(
        ({ x, y }) => Math.hypot(window.position.x - x, window.position.y - y) > 0.08,
        before,
      );
      const after = await page.evaluate(() => window.position);
      console.log(
        width,
        'one click, ms from navigation',
        Date.now() - start,
        'from click',
        Date.now() - ready,
        { before, after },
      );
      assert.ok(Date.now() - start < 300000);
      if (mode === 'friendly-first' && width === 1366) await shot(page, 'drive', drive);
    }
    return;
  }
  if (mode.startsWith('friendly-empty')) return empty(p, ctx);
  if (mode.startsWith('friendly-errors')) return recovery(p, ctx);
  if (mode.startsWith('friendly-loads')) return loads(p, ctx);
  if (mode.startsWith('friendly-record')) return record(p, ctx);
  throw Error('Unknown friendly mode');
}
async function empty(p, { origin, mode, expect, field, click, fresh, login }) {
  const record = async (id, focus) => {
    if (mode === 'friendly-empty') await shot(p, id, focus);
  };
  const miss = 'zzqqzzqqzzqqzzqq';
  const reset = async (input, id) => {
    await input.fill(miss);
    const clear = p.getByRole('button', { name: 'Clear search', exact: true });
    await clear.waitFor();
    if (id) await record(id, clear);
    await clear.focus();
    await p.keyboard.press('Enter');
    assert.equal(await input.inputValue(), '');
    assert.ok(await input.evaluate((x) => document.activeElement === x));
  };
  for (const [route, label] of [
    ['/learn', 'Search the concepts'],
    ['/reference', 'Search the reference'],
    ['/teachers#builder', 'Search for something to add'],
  ]) {
    await p.goto(origin + route);
    await reset(field(p, label), route === '/learn' ? 'concepts' : '');
    console.log('No matches and keyboard recovery', route);
  }
  await p.locator('#find-btn').click();
  await reset(field(p, 'Search the whole site'), 'search');
  await p.keyboard.press('Escape');
  await p.goto(origin + '/simulator');
  const btn = (name) => p.getByRole('button', { name, exact: true });
  await btn('Dismiss tip').click();
  await btn('Samples').click();
  await reset(field(p, 'Search samples'), 'samples');
  await btn('Samples').click();
  await record('views');
  for (const [tab, sel] of [
    ['Robot', 'robot'],
    ['Graph', 'graph'],
    ['Frames', 'frames'],
    ['Plot', 'plot'],
    ['Log', 'log'],
    ['History', 'git'],
  ]) {
    const action = p.locator('.v-' + sel + ' .view-guide button').first();
    if (!(await action.isVisible())) await btn(tab).click();
    await action.click();
    if (tab === 'Robot') {
      assert.equal(await field(p, 'Search samples').inputValue(), 'turtlesim_node');
      assert.ok((await p.locator('.lesson details[open]:visible').count()) > 0);
      await btn('Samples').click();
      console.log('Robot finds turtlesim in Samples');
      continue;
    }
    assert.ok(await p.evaluate(() => !!document.activeElement.closest('.term')));
    console.log(tab, 'focuses a terminal');
  }
  await btn('Files').click();
  await btn('Create a file').click();
  await p.getByRole('dialog').locator('input').first().waitFor();
  await p.keyboard.press('Escape');
  const q = await fresh(0, true);
  await q.goto(origin + '/teachers#new');
  await q.locator('.classrooms .btn.run').click();
  await login(q);
  await field(q, 'Class name').fill('Moon lab');
  await q.locator('form.cl-form button[type=submit]').click();
  const search = field(q, 'Search Read');
  await search.fill(miss);
  await click(q, 'Clear search');
  assert.equal(await search.inputValue(), '');
  console.log('Global search, simulator samples, file creation and teacher picker passed.');
}
async function recovery(p, { origin, mode }) {
  const file = { name: 'draft.json', mimeType: 'application/json', buffer: Buffer.from('unfinished') };
  const snap = async (id, focus) => {
    if (mode === 'friendly-errors') await shot(p, id, focus);
  };
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  await p.route(
    '**/js/ui/reference.js',
    async (route) => {
      await gate;
      await route.abort();
    },
    { times: 1 },
  );
  await p.goto(origin + '/reference', { waitUntil: 'commit' });
  await p.getByText('Opening Reference…').waitFor();
  release();
  const reload = p.getByRole('button', { name: 'Reload page' });
  await reload.waitFor();
  await snap('reload', reload);
  await reload.click();
  await p.getByRole('searchbox').first().or(p.getByLabel('Search the reference')).first().waitFor();
  assert.equal(await p.locator('.route-wait').count(), 0);
  console.log('Slow, then missing module recovered with Reload page');
  await p.goto(origin + '/progress');
  await p.locator('#keep-load').setInputFiles(file);
  const error = p.getByText(/Choose the JSON from/);
  await error.waitFor();
  await snap('progress', error);
  await p.goto(origin + '/check-a-report');
  const chooser = p.waitForEvent('filechooser');
  await p.getByText('Open reports', { exact: true }).first().click();
  await (await chooser).setFiles([file, { ...file, name: 'other.json' }]);
  const reports = p.getByText(/Choose the original HTML/);
  await reports.waitFor();
  assert.match(await reports.textContent(), /draft.json.*other.json/);
  await snap('reports', reports);
  console.log('Invalid progress file and two invalid reports have recovery instructions');
  await p.goto(origin + '/simulator');
  await p.getByRole('button', { name: 'Dismiss tip' }).click();
  // Python levels normally supply an open file. Exercise the empty component separately.
  await p.evaluate(async () => {
    const { StepView } = await import('/js/ui/stepview.js');
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;inset:0;z-index:500;background:var(--paper)';
    document.body.append(el);
    const steps = new StepView(
      el,
      { fs: { onChange() {} } },
      {
        path: () => null,
        openFiles: () => {
          el.remove();
          Array.from(document.querySelectorAll('.bench button'))
            .find((b) => b.textContent.trim() === 'Files')
            .click();
        },
      },
    );
    steps.frame();
    steps.frame();
  });
  await p.locator('.st-msg button').click();
  await p.getByRole('button', { name: 'Create a file' }).waitFor();
  console.log('Empty Steps opens Files');
}
async function loads(p, { origin, mode }) {
  p.setDefaultTimeout(65000);
  const phone = mode === 'friendly-loads-phone';
  if (phone) {
    await p.setViewportSize(viewport(390));
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.goto(origin + '/teachers#college');
    await p.getByText('Is our Wi-Fi good enough?', { exact: true }).click();
    await p.getByText(/Allow about 14 MB/).waitFor();
    console.log('Teacher download estimates and offline guide shown');
  }
  await p.addInitScript(() => {
    window.examples = [];
    window.overlap = false;
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('.py-chip:not([hidden]),.lab-wait:not([hidden])')) {
        const t = el.textContent;
        const body = document.querySelector('.bench-main');
        if (
          body &&
          el.classList.contains('py-chip') &&
          el.getBoundingClientRect().bottom > body.getBoundingClientRect().top + 1
        )
          window.overlap = true;
        if (t.includes(' MB') && el.getClientRects().length && window.examples.at(-1) !== t)
          window.examples.push(t);
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  });
  await p.goto(origin + '/simulator');
  await p.getByRole('button', { name: 'Dismiss tip' }).click();
  for (const [key, name] of [
    ['python', 'Python'],
    ['cplusplus', 'C++'],
  ]) {
    await p.evaluate(async (key) => {
      const link = (await import('/js/core/links.js'))[key];
      const prepare = async () => {
        if (key === 'python') return link.start();
        const { FLAGS } = await import('/js/cpp/toolchain.js');
        const result = await link.tool(
          'clang++',
          [
            ...FLAGS,
            '-std=c++20',
            '-O1',
            '-include-pch',
            '/n2r/rclcpp.pch',
            '-I/n2r/include',
            '-c',
            '/probe.cpp',
            '-o',
            '/out.o',
          ],
          { '/probe.cpp': 'int main(){return 0;}' },
        );
        if (!result.ok || !result.out['/out.o']?.length) throw new Error(result.err || 'No object returned');
      };
      window.done = prepare().then(
        () => link.state,
        (e) => e.message,
      );
    }, key);
    await p.waitForFunction(
      (n) => window.examples.some((x) => x.startsWith(n) && parseFloat(x.split(' · ')[1]) >= 2),
      name,
    );
    if (mode === 'friendly-loads' || phone)
      await p.screenshot({ path: 'pictures/friendly/' + key + (phone ? '-phone' : '') + '-loading.png' });
    assert.equal(await p.evaluate(() => window.done), 'ready');
    assert.equal(await p.locator('.bench .py-chip').isVisible(), false);
    assert.equal(await p.evaluate(() => window.overlap), false, 'Download progress covered the workspace');
    const seen = await p.evaluate((name) => window.examples.filter((x) => x.startsWith(name)), name);
    console.log(key, seen.length, seen[0], seen.at(-1));
    assert.ok(parseFloat(seen.at(-1).split(' · ')[1]) >= (name === 'Python' ? 13 : 39));
  }
  await p.goto(origin + '/tools/mujoco-online');
  await p.waitForFunction(() => window.examples.some((x) => x.startsWith('Loading physics')));
  await p.waitForFunction(() => window.examples.some((x) => x.startsWith('Loading the robot')));
  await p.locator('.lab-wait').waitFor({ state: 'hidden' });
  console.log(
    'Physics ready after visible progress',
    await p.evaluate(() =>
      window.examples.filter(
        (x, i) =>
          !i || !window.examples[i + 1] || x.split(' · ')[0] !== window.examples[i + 1].split(' · ')[0],
      ),
    ),
  );
}
async function record(p, { origin, mode }) {
  const { benchActions } = await import('./bench-actions.mjs');
  const click = async (name) => p.getByRole('button', { name, exact: true }).click();
  await p.goto(origin + '/progress#report');
  const file = p.waitForEvent('download');
  await click('Save my report');
  assert.match((await file).suggestedFilename(), /report-.*\.html$/);
  await p.getByText(/Open it once yourself/).waitFor();
  console.log('A fresh learner downloaded an HTML report');
  await p.goto(origin + '/simulator');
  const { term } = await benchActions(p);
  await click('Dismiss tip');
  await term('mkdir kit_log');
  await term('cd kit_log');
  await term('git init');
  await click('History');
  await p
    .locator('.v-git')
    .getByText(/Nothing chosen/)
    .waitFor();
  await p
    .locator('.v-git')
    .getByText(/No changes here/)
    .waitFor();
  await p.locator('.v-git .view-guide button').click();
  console.log('New repository suggests editing a file and staging it');
  await term('cd ~');
  await term('touch trip_through_the_depot');
  await p.goto(origin + '/tools/rosbag-viewer');
  const picked = p.waitForEvent('filechooser');
  await p.getByText('Open a recording', { exact: true }).first().click();
  await (
    await picked
  ).setFiles({
    name: '**broken**.mcap',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('unreadable recording'),
  });
  await p.getByText(/Choose the original recording/).waitFor();
  assert.match(await p.locator('.rec-start [role=status]').textContent(), /\*\*broken\*\*/);
  await click('Show me an example');
  await p.locator('.rec-panels .rec-panel').first().waitFor({ timeout: 60000 });
  await p.locator('.rec-add').getByRole('button', { name: 'Picture' }).click();
  await p.locator('.p-image').getByRole('button', { name: 'Close window', exact: true }).click();
  const close = p.getByRole('button', { name: 'Close this window' });
  while (await close.count()) await close.first().click();
  const show = p.getByRole('button', { name: 'Show messages', exact: true });
  if (mode === 'friendly-record') await shot(p, 'recording', show);
  await show.click();
  await p.locator('.rec-panel.p-msg').waitFor();
  console.log('Corrupt file recovery, missing picture, close all and Show messages passed');
  await click('Play it in the simulator');
  await p.waitForURL('**/simulator');
  await p.waitForFunction(() =>
    document
      .querySelector('.bench')
      ?.bench?.S?.ttys[0]?.log.some((e) => e.line.includes('ros2 bag play ~/trip_through_the_depot_2')),
  );
  assert.ok(
    await p.evaluate(() => {
      const fs = document.querySelector('.bench').bench.sys.fs;
      return (
        fs.isFile(fs.home + '/trip_through_the_depot') && fs.isDir(fs.home + '/trip_through_the_depot_2')
      );
    }),
  );
  console.log('Simulator started ros2 bag play under a fresh name and kept the existing file');
}
