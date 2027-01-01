// npm run offline, then node tests/sheet-offline.mjs. No account or remote access.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extract, withServer, url } from './offline-server.mjs';
import { sheets, pdfName } from '../site/js/content/sheets.js';
const { chromium } = createRequire(process.cwd() + '/out/pw/x.js')('playwright');
const cwd = await extract();
await withServer(cwd, 'python', async () => {
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  try {
    const ctx = await browser.newContext({ serviceWorkers: 'block', reducedMotion: 'reduce' });
    const errors = [];
    await ctx.route('**/*', (r) => {
      if (new URL(r.request().url()).origin !== url) {
        errors.push(r.request().url());
        return r.abort();
      }
      return r.continue();
    });
    const p = await ctx.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
    });
    await p.goto(url + '/cheat-sheet');
    await p.locator('.cs-list').waitFor();
    const download = async (id, link) => {
      const name = pdfName(id);
      const event = p.waitForEvent('download');
      await link.click();
      const actual = await readFile(await (await event).path());
      assert.ok(actual.equals(await readFile('site/files/' + name)), name);
      console.log('Downloaded', name, actual.length);
    };
    await download('lab-sheets', p.locator('.cs-bundle a'));
    for (const s of sheets) {
      await p.locator('.cs-open[href$="#' + s.id + '"]').click();
      await p.locator('.cs-topic h1').waitFor();
      assert.equal(await p.locator('.cs-topic h1').textContent(), s.title);
      await download(s.id, p.locator('.cs-topic a[download]').first());
      await p.locator('.cs-back').click();
      await p.locator('.cs-list').waitFor();
    }
    await p.goto(url + '/cheat-sheet#services');
    await p.locator('.cs-qr').getByText('Your own messages and services').waitFor();
    await p.goto(url + '/cheat-sheet#cpp');
    await p.locator('.cs-topic .cs-source').first().waitFor();
    await p.locator('.cs-qr').click();
    await p.locator('.bench').waitFor();
    assert.deepEqual(errors, []);
    console.log('No external requests or page errors. Direct C++ link and local practice level passed.');
  } finally {
    await browser.close();
  }
});
