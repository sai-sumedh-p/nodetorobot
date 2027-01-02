// npm run offline first. Use fresh profiles. Only the extracted server is reachable.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { extract, url, withServer } from './offline-server.mjs';
import { readReport } from '../site/js/core/report.js';
import { pathOf } from '../site/js/core/routes.js';

const { chromium } = createRequire((process.env.PW || process.cwd() + '/out/pw') + '/x.js')('playwright');
const cwd = await extract();
const browser = await chromium.launch({
  channel: process.env.CHANNEL || 'chrome',
  args: [
    '--disable-background-networking',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ],
});
console.log('Fresh headless Chrome', browser.version());
const failed = [],
  outside = [],
  assets = new Set();
const group = process.argv[2];
const want = (name) => !group || group === name || (group === 'smoke' && name !== 'pictures');
const lan = 'http://192.0.2.1:4318'; // served from memory via Playwright, never contacted
async function pageFor(width = 1366, colorScheme = 'light', mock = false) {
  const c = await browser.newContext({
    colorScheme,
    viewport: { width, height: width === 390 ? 844 : 768 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  });
  await c.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === url || u.protocol === 'file:') return route.continue();
    if (mock && u.origin === lan) {
      try {
        const local = await fetch(url + u.pathname);
        return await route.fulfill({
          status: local.status,
          contentType: local.headers.get('content-type'),
          body: Buffer.from(await local.arrayBuffer()),
        });
      } catch (e) {
        failed.push([u.pathname, e.cause?.code || e.message]);
        return route.abort();
      }
    }
    outside.push(u.origin);
    return route.abort();
  });
  c.on('response', (r) => {
    if (r.status() >= 400) failed.push([r.status(), r.url()]);
    if (r.url().includes('/vendor/')) assets.add(new URL(r.url()).pathname);
  });
  const p = await c.newPage();
  p.setDefaultTimeout(22000);
  p.on('pageerror', (e) => failed.push(e.message));
  p.on('console', (m) => {
    if (/Content Security Policy|Refused to connect/i.test(m.text())) failed.push(m.text().slice(0, 200));
  });
  return p;
}
async function term(p, line) {
  await p.locator('.term.on .xterm-screen').first().click();
  await p.keyboard.insertText(line);
  await p.keyboard.press('Enter');
  await p.waitForFunction((cmd) => {
    const t = document.querySelector('.bench').bench.S.ttys[0];
    return t.log.at(-1)?.line === cmd && !t.busy;
  }, line);
  return p.evaluate(() => document.querySelector('.bench').bench.S.ttys[0].log.at(-1).out);
}
async function programs(p) {
  await p.goto(url + '/simulator');
  await p.getByRole('button', { name: 'Dismiss tip' }).click();
  assert.match(await term(p, 'pwd'), /\/home\/kit/);
  console.log('PASS simulator terminal');
  assert.match(await term(p, 'git clone https://github.com/example/fictional-rover'), /needs internet/i);
  for (const [file, src, expected] of [
    ['calc.py', 'print("Python result", 6*7)\n', 'Python result 42'],
    ['calc.cpp', '#include <cstdio>\nint main(){ printf("C++ result %d\\n", 7*8); }\n', 'C++ result 56'],
  ]) {
    await term(p, 'nano ' + file);
    const editor = p.locator('.cm-content');
    await editor.click();
    await p.keyboard.insertText(src);
    await p.locator('.files-bar .go').click();
    await p.waitForFunction(
      (s) =>
        document
          .querySelector('.bench')
          .bench.S.ttys.some((t) => t.log.some((e) => e.out.includes(s) && e.code === 0)),
      expected,
      { timeout: 120000 },
    );
    console.log('PASS', file, expected);
  }
  for (const prefix of ['/vendor/pyodide/', '/vendor/clang/'])
    assert(
      [...assets].some((s) => s.startsWith(prefix)),
      prefix,
    );
}
async function physics(p) {
  await p.goto(url + '/tools/mujoco-online');
  await p.waitForFunction(() => parseFloat(document.querySelector('.phys-read')?.textContent) > 0.2);
  const before = await p.locator('.phys-read').innerText();
  await p.waitForFunction(
    (s) => parseFloat(document.querySelector('.phys-read').textContent) > s + 0.25,
    parseFloat(before),
  );
  await p.getByRole('button', { name: 'Pause', exact: true }).click();
  assert(assets.has('/vendor/mujoco/mujoco.wasm'));
  console.log('PASS physics advanced', before, 'to', await p.locator('.phys-read').innerText(), 'and paused');
}
async function save(p) {
  await p.locator('#rep-name').fill('Test Rover');
  const file = p.waitForEvent('download');
  await p.getByRole('button', { name: 'Save my report' }).click();
  const download = await file;
  const dest = cwd + '/' + download.suggestedFilename();
  await download.saveAs(dest);
  const report = await readReport(await readFile(dest, 'utf8'));
  assert.equal(report.name, 'Test Rover');
  return report;
}
async function lesson(p) {
  await p.goto(url + pathOf('l1'));
  const steps = [
    ['pwd'],
    ['ls'],
    ['ls -l'],
    [],
    ['cd robot', 'ls'],
    ['cd logs', 'cd'],
    ['cd ~/robot/config'],
    ['cd', 'ls -a'],
    ['cd a_very_long_folder_name_that_nobody_wants_to_type'],
  ];
  for (const [i, commands] of steps.entries()) {
    await p.locator('.step').nth(i).and(p.locator('.now')).waitFor();
    if (!commands.length) await p.locator('.ask button').filter({ hasText: 'It is a directory' }).click();
    for (const cmd of commands) await term(p, cmd);
    console.log('Level 1 step', i + 1, commands.join(', ') || 'answered question');
  }
  await p.waitForFunction(() => JSON.parse(localStorage.getItem('nodetorobot.v1'))?.done?.l1);
  await p.goto(url + '/progress#report');
  const r = await save(p);
  assert(r.progress.done.l1);
  assert.equal(r.signed, 'good');
  console.log(
    'PASS completed level 1, reloaded progress and read saved HTML report with level and valid signature',
  );
}
async function mockLan() {
  const p = await pageFor(1366, 'light', true);
  await p.goto(lan + '/progress#report');
  const features = await p.evaluate(() => [isSecureContext, !!crypto.subtle, !!navigator.clipboard]);
  assert.deepEqual(features, [false, false, false]);
  await p.getByText(/cannot sign reports/).waitFor();
  assert.equal((await save(p)).signed, 'none');
  console.log(
    'PASS simulated LAN HTTP origin, no secure context, subtle or clipboard. Warning shown and unsigned report saved',
  );
  await p.context().close();
}
async function onlineControls(p) {
  await p.goto(url + '/offline');
  await p
    .getByText(/You are using the offline copy/)
    .first()
    .waitFor();
  assert.equal(await p.locator('[data-account]:visible').count(), 0);
  await p.locator('#foot a[href^="https:"]').first().click();
  await p
    .getByText(/This link needs internet/)
    .first()
    .waitFor();
  await p.locator('#foot [data-feedback]').click();
  await p.getByText(/Sending needs internet/).waitFor();
  assert.equal(await p.locator('dialog').getByRole('button', { name: 'Send' }).count(), 0);
  await p.keyboard.press('Escape');
  console.log('PASS sign-in hidden, external link blocked, feedback available to copy only');
}
async function pictures() {
  for (const width of [390, 1366])
    for (const theme of ['light', 'dark']) {
      const p = await pageFor(width, theme);
      for (const [name, address] of [
        ['offline', url + '/offline'],
        ['readme', pathToFileURL(cwd + '/README.html').href],
      ]) {
        await p.goto(address);
        if (name === 'offline') {
          await p
            .getByText(/You are using the offline copy/)
            .first()
            .waitFor();
          assert.equal(await p.locator('[data-account]:visible').count(), 0);
          await p.locator('summary').first().click();
          await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        }
        await p.evaluate(() => document.fonts.ready);
        assert(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          name + ' overflow ' + width,
        );
        await p.screenshot({ path: 'pictures/' + name + '-' + width + '-' + theme + '.png', fullPage: true });
        console.log('PASS', name, width, theme);
      }
      await p.context().close();
    }
}
try {
  const p = await pageFor();
  const kind = process.env.OFFLINE_SERVER || (process.platform === 'win32' ? 'windows' : 'python');
  await withServer(cwd, kind, async (start) => {
    try {
      if (want('start')) {
        await p.goto(url);
        await p.waitForSelector('#hero-xterm .xterm');
        console.log(
          'First start to interactive home terminal',
          Math.round(performance.now() - start),
          'ms, browser already open',
        );
        assert(await p.evaluate(() => isSecureContext && !!crypto.subtle));
      }
      if (want('controls')) await onlineControls(p);
      if (want('guides')) {
        await p.goto(url + '/commands/ros2-pkg-create');
        const demo = p.locator('.command-guide .lab');
        const terminal = demo.locator('.xterm-screen');
        await terminal.waitFor();
        const original = await terminal.elementHandle();
        await demo.getByRole('button', { name: 'Start again' }).click();
        await original.waitForElementState('hidden');
        await terminal.waitFor();
        console.log('PASS offline command guide opened and restarted');
      }
      if (want('programs')) await programs(p);
      if (want('physics')) await physics(p);
      if (want('lesson')) await lesson(p);
      if (want('lan')) await mockLan();
      if (want('pictures')) await pictures();
    } catch (e) {
      console.log(
        'At',
        p.url(),
        await p.evaluate(() =>
          document
            .querySelector('.bench')
            ?.bench?.S?.ttys.map((t) => [t.title, t.log.at(-1)?.out.slice(-550)]),
        ),
      );
      throw e;
    } finally {
      console.log('External requests', outside.length, outside, 'response/page errors', failed);
      await p.context().close();
    }
  });
  assert.deepEqual(outside, []);
  assert.deepEqual(failed, []);
} finally {
  await browser.close();
}
