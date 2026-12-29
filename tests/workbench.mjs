// PW points to the test-only Playwright install, like tests/visit.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdir } from 'node:fs/promises';
const { chromium, firefox } = createRequire((process.env.PW || process.cwd() + '/out/pw') + '/x.js')(
  'playwright',
);
const groups = process.argv.slice(2);
const want = (name) => !groups.length || groups.includes(name);
const server = spawn(process.execPath, ['serve.mjs', '4327', ...(process.env.DIST ? ['--dist'] : [])], {
  windowsHide: true,
});
const url = 'http://127.0.0.1:4327';
const errors = [];
let browser;
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => {
      throw Error('Local server stopped');
    }),
  ]);
  const ff = process.env.CHANNEL === 'firefox';
  browser = await (ff ? firefox : chromium).launch(
    ff
      ? {}
      : {
          channel: process.env.CHANNEL,
          args: [
            '--disable-background-networking',
            '--use-angle=swiftshader',
            '--enable-unsafe-swiftshader',
            '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
          ],
        },
  );
  console.log(process.env.CHANNEL, browser.version(), process.env.DIST ? 'build' : 'source');
  const fresh = async (width = 1366, colorScheme = 'light') => {
    const ctx = await browser.newContext({
      viewport: { width, height: width < 600 ? 844 : 768 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
      colorScheme,
      hasTouch: true,
    });
    await ctx.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => {
      console.error(e.message);
      errors.push(e.message);
    });
    p.setDefaultTimeout(15000);
    return p;
  };
  if (want('header')) {
    const page = await fresh();
    await page.goto(url + '/');
    await page.waitForLoadState('networkidle');
    const link = page.locator('#top a[href="/simulator"]');
    for (const width of [390, 768, 1201, 1366, 1920, 2560]) {
      await page.setViewportSize({ width, height: 768 });
      await link.waitFor();
      assert(
        await link.evaluate((el) => {
          const b = el.getBoundingClientRect();
          return (
            b.width > 55 &&
            b.right <= innerWidth &&
            el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)) &&
            el.closest('header').scrollWidth <= innerWidth
          );
        }),
        'header at ' + width,
      );
      console.log('ok header at', width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await link.click();
    await page.waitForSelector('.bench');
    assert.equal(await link.getAttribute('aria-current'), 'page');
    console.log('ok one click to simulator');
    await page.context().close();
  }
  if (want('layout')) {
    const page = await fresh();
    await page.goto(url + '/simulator');
    const btn = (name) => page.getByRole('button', { name, exact: true });
    await page.waitForSelector('.bench .xterm');
    assert.equal(await page.locator('.lesson').isVisible(), false);
    await btn('Dismiss tip').click();
    for (const label of ['Resize the terminals', 'Resize views 1 and 2', 'Resize terminals 1 and 2']) {
      const bar = page.getByRole('separator', { name: label, exact: true });
      const before = Number(await bar.getAttribute('aria-valuenow'));
      await bar.press('ArrowRight');
      assert.equal(Number(await bar.getAttribute('aria-valuenow')), before + 3);
    }
    const split = page.getByRole('separator', { name: 'Resize views 1 and 2' });
    const rect = await split.boundingBox();
    const start = Number(await split.getAttribute('aria-valuenow'));
    // Synthetic pointer inside headless Playwright only.
    await page.mouse.move(rect.x + rect.width / 2, rect.y + 30);
    await page.mouse.down();
    await page.mouse.move(rect.x + 85, rect.y + 30, { steps: 5 });
    await page.mouse.up();
    assert(Number(await split.getAttribute('aria-valuenow')) > start);
    console.log('ok pointer drag');
    for (const label of ['Robot', 'terminal 1']) {
      await btn('Enlarge ' + label).click();
      await btn('Restore panes').click();
    }
    console.log('ok fold, splitters and restore');
    await btn('Samples').click();
    const search = page.getByRole('searchbox', { name: 'Search samples' });
    await search.fill('turtlesim_node');
    assert.equal(await page.locator('.recipes details:visible').count(), 1);
    await page
      .locator('.lesson .cmd')
      .filter({ hasText: 'turtlesim_node' })
      .getByRole('button', { name: 'Run', exact: true })
      .click();
    await page.locator('.turtle-win canvas').waitFor();
    await page.reload();
    await search.waitFor();
    assert.equal(await page.locator('.bench-hint').count(), 0);
    await btn('Samples').click();
    await page.reload();
    await page.waitForSelector('.bench .xterm');
    assert.equal(await search.isVisible(), false);
    console.log('ok sample search, run, memory, once-only tip');
    await page.goto(url + '/levels');
    await page.locator('main a[href^="/levels/"]').first().click();
    await page.waitForSelector('.bench .lesson');
    await btn('Lesson').click();
    assert.equal(await page.locator('.lesson').isVisible(), false);
    await btn('Lesson').click();
    await page.waitForSelector('.lesson');
    console.log('ok lesson toggles');
    await page.context().close();
  }
  async function work(page) {
    const $ = (s) => page.locator(s);
    const btn = (name) => page.getByRole('button', { name, exact: true });
    const dialog = page.getByRole('dialog');
    const file = (name) =>
      $('.file-row')
        .filter({ has: page.getByText(name, { exact: true }) })
        .first();
    const edit = async (text, save = true) => {
      await $('.cm-content').click();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(text);
      if (save) await page.keyboard.press('Control+s');
    };
    const term = async (line, wait = true) => {
      const tty = $('.term.on .xterm-screen').first();
      await tty.click();
      await page.keyboard.insertText(line);
      await page.keyboard.press('Enter');
      if (wait)
        await page.waitForFunction(
          (cmd) => {
            const t = document.querySelector('.bench').bench.S.ttys[0];
            return t.log.at(-1)?.line === cmd && !t.busy;
          },
          line,
          { timeout: 45000 },
        );
    };
    const read = (path) =>
      page.evaluate((p) => {
        const fs = document.querySelector('.bench').bench.sys.fs;
        const name = fs.abs(p);
        return fs.isFile(name) ? fs.read(name) : null;
      }, path);
    const enterName = async (text) => {
      await dialog.locator('input').fill(text);
      await dialog.locator('button[type=submit]').click();
      await dialog.waitFor({ state: 'hidden' });
    };
    await page.goto(url + '/simulator');
    await page.waitForSelector('.bench .term.on .xterm');
    return { $, btn, dialog, file, edit, term, read, enterName };
  }
  if (want('files')) {
    const page = await fresh();
    const { $, btn, dialog, file, edit, term, read, enterName } = await work(page);
    await term('mkdir -p ws/src && touch ws/src/alpha.py');
    await $('.new-files').waitFor();
    await btn('Files').click();
    await file('alpha.py').click();
    await edit('print(42)');
    assert.equal(await read('ws/src/alpha.py'), 'print(42)');
    await term('mv ws/src/alpha.py ws/src/beta.py');
    await file('beta.py').waitFor();
    await term('echo 123 > ws/src/beta.py');
    assert.equal(await $('.cm-line').first().innerText(), '123');
    assert.equal(await read('ws/src/beta.py'), '123\n');
    await term('nano ws/src/two.py');
    await edit('print(2)');
    assert.equal(await $('.file-tab').count(), 2);
    await file('two.py').press('F2');
    await enterName('second.py');
    await file('second.py').click({ button: 'right' });
    await btn('Copy').click();
    await enterName('~/copy.py');
    assert.equal(await read('copy.py'), 'print(2)');
    await file('copy.py').press('Delete');
    await btn('Cancel').click();
    assert.equal(await read('copy.py'), 'print(2)');
    await file('copy.py').press('Delete');
    await btn('Delete').click();
    assert.equal(await read('copy.py'), null);
    await btn('Undo delete').click();
    assert.equal(await read('copy.py'), 'print(2)');
    console.log('ok touch, Ctrl+S, mv, external writes, nano, tabs, F2, copy, delete, undo');
    await file('copy.py').click({ button: 'right' });
    await btn('Move').click();
    await enterName('~/ws/copy.py');
    await file('copy.py').click({ button: 'right' });
    const download = page.waitForEvent('download');
    await btn('Download').click();
    assert.equal((await download).suggestedFilename(), 'copy.py');
    await file('ws').click({ button: 'right' });
    await dialog
      .locator('input[type=file]')
      .setInputFiles({ name: 'note.md', mimeType: 'text/plain', buffer: Buffer.from('notes') });
    await file('note.md').waitFor();
    assert.equal(await read('ws/note.md'), 'notes');
    await btn('New folder').click();
    await enterName('extra');
    await file('extra').click({ button: 'right' });
    await btn('Open a terminal here').click();
    await page.waitForFunction(() =>
      document.querySelector('.bench').bench.S.ttys[2]?.shell.cwd.endsWith('/ws/extra'),
    );
    await term('rm ws/src/beta.py');
    await file('beta.py').waitFor({ state: 'detached' });
    await page.reload();
    await btn('Files').click();
    await file('note.md').click();
    await page.waitForSelector('.cm-content');
    assert.equal(await read('ws/note.md'), 'notes');
    console.log('ok move, download, upload, new folder, terminal here, rm and reload');
    await page.context().close();
  }
  if (want('build')) {
    const page = await fresh();
    const { $, btn, term, edit, read } = await work(page);
    await term(
      'mkdir -p ws/src && cd ws/src && ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name echo_node echo_tools',
    );
    await term('cd ~/ws');
    await term('nano src/echo_tools/echo_tools/echo_node.py');
    await $('.cm-content').waitFor();
    // Enter the command first and submit immediately after the final edit.
    await $('.term.on .xterm-screen').first().click();
    await page.keyboard.insertText('colcon build');
    await page.evaluate(() => {
      const b = document.querySelector('.bench').bench;
      b.sys.on('command', (e) => {
        if (e.line === 'colcon build')
          window.atBuild = b.sys.fs.read(b.sys.fs.abs('ws/src/echo_tools/echo_tools/echo_node.py'));
      });
    });
    const code = 'def main():\n    print("fresh program")\n';
    await edit(code, false);
    await $('.files-state').filter({ hasText: 'Unsaved' }).waitFor();
    await $('.term.on .xterm-screen').first().click();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.atBuild);
    assert.equal(await page.evaluate(() => window.atBuild), code);
    await page.waitForFunction(() => !document.querySelector('.bench').bench.S.ttys[0].busy, null, {
      timeout: 60000,
    });
    assert.equal(
      await read('ws/install/echo_tools/lib/python3.14/site-packages/echo_tools/echo_node.py'),
      code,
    );
    console.log('ok immediate colcon build saw the edit and installed it');
    await $('.files-bar .go').click();
    await page.waitForFunction(
      () =>
        document
          .querySelector('.bench')
          .bench.S.ttys.some((t) =>
            t.log.some((e) => e.line === 'ros2 run echo_tools echo_node' && e.out.includes('fresh program')),
          ),
      null,
      { timeout: 50000 },
    );
    console.log('ok Python package Run builds, sources and launches');
    const revision = code.replace('fresh program', 'changed during build');
    await page.evaluate((text) => {
      const b = document.querySelector('.bench').bench;
      const off = b.sys.on('installed', () => {
        off();
        const view = b.views.get('files').view.view;
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      });
    }, revision);
    await $('.files-bar .go').click();
    await page.getByText('The file or terminal changed during the build.', { exact: false }).waitFor();
    assert.equal(await read('ws/src/echo_tools/echo_tools/echo_node.py'), revision);
    assert.equal(
      await page.evaluate(
        () =>
          document
            .querySelector('.bench')
            .bench.S.ttys.flatMap((t) => t.log)
            .filter((e) => e.line === 'ros2 run echo_tools echo_node').length,
      ),
      1,
    );
    await page.getByRole('dialog').getByText('Close').click();
    await $('.files-bar .go').click();
    await page.waitForFunction(() =>
      document
        .querySelector('.bench')
        .bench.S.ttys.some((t) =>
          t.log.some(
            (e) => e.line === 'ros2 run echo_tools echo_node' && e.out.includes('changed during build'),
          ),
        ),
    );
    console.log('ok edit at install time saved, stale launch blocked, next Run printed revised output');
    await page.context().close();
  }
  if (want('cpp')) {
    const page = await fresh();
    const { $, term, edit } = await work(page);
    await term(
      'mkdir -p ws/src && cd ws/src && ros2 pkg create --build-type ament_cmake --license Apache-2.0 --node-name demo demo_cpp',
    );
    await term('nano demo_cpp/src/demo.cpp');
    await edit('#include <cstdio>\nint main(){ puts("ready to go"); return 0; }\n');
    await $('.files-bar .go').click();
    try {
      await page.waitForFunction(
        () =>
          document
            .querySelector('.bench')
            .bench.S.ttys.some((t) =>
              t.log.some((e) => e.line === 'ros2 run demo_cpp demo' && e.out.includes('ready to go')),
            ),
        null,
        { timeout: 100000 },
      );
    } catch (e) {
      console.log(await $('.term-grid').innerText(), await page.locator('dialog').allInnerTexts());
      throw e;
    }
    console.log('ok C++ package Run builds, sources and launches');
    await page.context().close();
  }
  // Start a real shell write first, then edit while it waits. Both operations
  // run in one browser turn, so the test never depends on a fast CPU.
  async function race(page) {
    await page.evaluate(() => {
      const b = document.querySelector('.bench').bench;
      const tty = b.S.ttys[0];
      const v = b.views.get('files').view.view;
      if (!tty.submit('sleep 0.04 && echo "print(8)" > sample.py')) throw Error('busy');
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'print(19)' } });
    });
    await page.locator('dialog.versions pre').filter({ hasText: 'print(8)' }).waitFor();
  }
  if (want('conflict')) {
    const page = await fresh();
    const { $, btn, dialog, term, read, edit } = await work(page);
    await term('nano sample.py');
    await edit('print(0)');
    await race(page);
    assert.deepEqual(
      (await $('.file-compare pre').allTextContents()).map((s) => s.trim()),
      ['print(19)', 'print(8)'],
    );
    await btn('Decide later').click();
    await term('touch paused.txt', false);
    await dialog.waitFor();
    assert.equal(await read('paused.txt'), null);
    await btn('Decide later').click();
    await page.reload();
    await dialog.waitFor();
    assert.equal(await read('sample.py'), 'print(8)\n');
    await btn('Save both').click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await read('sample.draft.py'), 'print(19)');
    assert.equal(await read('sample.py'), 'print(8)\n');
    console.log('ok blocked command, reload and Save both');
    await edit('print(0)');
    await race(page);
    await btn('Keep my draft').click();
    assert.equal(await read('sample.py'), 'print(19)');
    await edit('print(0)');
    await race(page);
    await btn('Use terminal version').click();
    assert.equal(await read('sample.py'), 'print(8)\n');
    assert.equal(await $('.cm-line').first().innerText(), 'print(8)');
    console.log('ok both primary choices preserve the selected text');
    await page.context().close();
  }
  if (want('links')) {
    const page = await fresh();
    const { $, btn, term, edit } = await work(page);
    await term('nano problem.py');
    await edit('x = 2\nprint(unknown)\n');
    await $('.files-bar .go').click();
    await btn('Open problem.py · line 2').click({ timeout: 60000 });
    await page.waitForFunction(() => document.querySelector('.cm-activeLine')?.innerText.includes('unknown'));
    console.log('ok Python traceback opens the right line');
    await page.context().close();
  }
  if (want('shared')) {
    for (const [route, label] of [
      ['urdf-viewer#lamp', 'Code'],
      ['mujoco-online#panda', 'Program'],
    ]) {
      const p = await fresh();
      p.setDefaultTimeout(45000);
      await p.goto(url + '/tools/' + route);
      await p.locator('.side-tabs button', { hasText: label }).click();
      const cm = p.locator('.cm-content');
      await cm.click();
      await p.keyboard.press('Control+End');
      if (label === 'Code') {
        await p.keyboard.type('<oops');
        await p.locator('.code-wrong:visible').waitFor();
        for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
        await p.locator('.code-wrong').waitFor({ state: 'hidden' });
      } else {
        await p.keyboard.insertText('\n# A change');
        await p.keyboard.press('Control+s');
        await p.locator('.files-state').filter({ hasText: 'Saved' }).waitFor();
        assert((await cm.innerText()).includes('# A change'));
      }
      console.log('ok shared editor', route);
      await p.context().close();
    }
  }
  if (want('help')) {
    for (const [cmd, hint] of [
      ['ros2 run tf2_ros tf2_echo world tool_link', 'No transform'],
      ['rviz2', 'RViz has no'],
      ['ros2 launch kit_navigation navigation.launch.py', 'Navigation needs'],
    ]) {
      const page = await fresh();
      const { term, $ } = await work(page);
      await term(cmd, false);
      try {
        await $('.term-note').filter({ hasText: hint }).waitFor();
      } catch (e) {
        console.log(await $('.term-grid').innerText());
        throw e;
      }
      console.log('ok explanation under terminal', cmd);
      await page.context().close();
    }
  }
  if (want('maps')) {
    await mkdir('pictures', { recursive: true });
    for (const width of process.env.WIDTH ? [Number(process.env.WIDTH)] : [1366, 390])
      for (const theme of ['light', 'dark']) {
        const page = await fresh(width, theme);
        page.setDefaultTimeout(30000);
        const { $, btn, term, dialog, file, read } = await work(page);
        const snap = async (name) =>
          page.screenshot({
            path: 'pictures/' + name + '-' + width + '-' + theme + '.png',
            animations: 'disabled',
          });
        const nav = (label) =>
          page
            .locator(width === 390 ? '.bench-nav' : '.bench')
            .getByRole('button', { name: label, exact: true });
        await btn('Dismiss tip').click();
        {
          await term('ros2 run nav2_map_server map_saver_cli -f ~/nothing');
          await $('.term-note').filter({ hasText: 'No map arrived' }).waitFor();
          assert.equal(await read('nothing.pgm'), null);
          await snap('map-help');
        }
        await nav('Samples').click();
        await page.getByRole('searchbox').fill('Draw a map');
        const steps = $('.recipes details:visible .cmd .go');
        assert.equal(await steps.count(), 4);
        await snap('map-steps');
        if (theme === 'light') {
          await steps.nth(1).click();
          await dialog.getByText('This needs a robot. Start it for you?').waitFor();
          await btn('Cancel').click();
          assert.equal(
            await page.evaluate(() => document.querySelector('.bench').bench.S.ttys[0].busy),
            false,
          );
          await steps.nth(1).click();
          await dialog.waitFor();
          await snap('start-robot');
          await btn('Start it').click();
          if (width === 390) {
            await page.waitForFunction(() =>
              document.querySelector('.bench').bench.S.ttys[2]?.title.includes('slam_toolbox'),
            );
            await nav('Samples').click();
          }
          await steps.nth(3).click();
        } else {
          await steps.nth(3).click();
          await dialog.getByText('This needs a robot. Start it for you?').waitFor();
          await snap('start-robot');
          await btn('Start it').click();
        }
        try {
          await btn('See the map').waitFor();
        } catch (e) {
          console.log(
            await page.locator('dialog').allInnerTexts(),
            await page.evaluate(() =>
              document
                .querySelector('.bench')
                .bench.S.ttys.map((t) => t.log.map((e) => [e.line, e.out.slice(-250)])),
            ),
          );
          throw e;
        }
        assert(
          await page.evaluate(() =>
            document
              .querySelector('.bench')
              .bench.S.ttys[3].log.at(-1)
              .out.includes('Map saved successfully'),
          ),
        );
        await btn('See the map').hover();
        await page.waitForFunction(() => {
          const el = document.querySelector('.term-note .go:hover');
          return (
            el &&
            getComputedStyle(el).backgroundColor === 'rgb(255, 209, 82)' &&
            getComputedStyle(el).color === 'rgb(26, 23, 18)'
          );
        });
        console.log('ok See the map hover', width, theme);
        await snap('map-saved');
        await btn('See the map').click();
        const canvas = $('.picture-view canvas');
        await canvas.waitFor();
        assert((await read('my_map.pgm')).startsWith('P5'));
        const colors = await canvas.evaluate((c) => {
          const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
          return Array.from(new Set(a.filter((_, i) => i % 4 === 0)));
        });
        assert(colors.includes(205) && colors.includes(254) && colors.includes(0));
        await btn('my_map.yaml').waitFor();
        await snap('map');
        const size = await canvas.boundingBox();
        await $('.picture-tools').getByText('Zoom in').click();
        assert((await canvas.boundingBox()).width > size.width);
        await snap('map-zoom');
        await $('.picture-tools').getByText('Zoom out').click();
        const waiting = page.waitForEvent('download');
        await btn('Download PNG').click();
        const png = await waiting;
        assert.equal(png.suggestedFilename(), 'my_map.png');
        const data = await (await import('node:fs/promises')).readFile(await png.path());
        assert.equal(data.subarray(1, 4).toString(), 'PNG');
        await btn('my_map.yaml').click();
        await $('.cm-content').waitFor();
        assert((await $('.cm-content').innerText()).includes('resolution'));
        await page.reload();
        await nav('Files').click();
        if (!(await $('.files-tree').isVisible())) await btn('Show or hide the file list').click();
        await file('my_map.pgm').click();
        await canvas.waitFor();
        if (!(await $('.files-tree').isVisible())) await btn('Show or hide the file list').click();
        await file('my_map.pgm').click({ button: 'right' });
        await dialog
          .locator('input[type=file]')
          .setInputFiles({ name: 'copy.png', mimeType: 'image/png', buffer: data });
        await page.getByRole('img', { name: 'copy.png' }).waitFor();
        await snap('picture');
        console.log(
          'ok missing prerequisites, robot, map, preview, zoom, PNG, YAML, reload and upload',
          width,
          theme,
        );
        await page.context().close();
      }
  }
  if (want('pictures')) {
    await mkdir('pictures', { recursive: true });
    for (const width of process.env.WIDTH ? [Number(process.env.WIDTH)] : [390, 1366]) {
      for (const theme of ['light', 'dark']) {
        const page = await fresh(width, theme);
        page.setDefaultTimeout(35000);
        const { $, btn, dialog, term, read, edit, file, enterName } = await work(page);
        const phone = width === 390;
        const nav = (label) =>
          page.locator(phone ? '.bench-nav' : '.bench').getByRole('button', { name: label, exact: true });
        const snap = async (name) => {
          await page.evaluate(async () => {
            await document.fonts.ready;
          });
          await page.screenshot({
            path: 'pictures/' + name + '-' + width + '-' + theme + '.png',
            animations: 'disabled',
          });
          const issues = await page.evaluate(() =>
            [...document.querySelectorAll('#top,.bench-bar,dialog[open],.bench-nav,.file-tools,.files-bar')]
              .filter((x) => x.offsetWidth && x.scrollWidth > x.clientWidth + 2)
              .map((x) => x.className),
          );
          if (issues.length) console.log('overflow', name, width, issues);
        };
        await snap('simulator');
        await nav('Samples').click();
        await snap('samples');
        await page.getByRole('searchbox').fill('turtlesim');
        await snap('search');
        await nav('Samples').click();
        await btn('Dismiss tip').click();
        await term('touch sample.py');
        await snap('new-file-mark');
        await nav('Files').click();
        await file('sample.py').waitFor();
        await snap('files-tree');
        await $('.file-tools').getByText('New folder').click();
        await snap('new-folder');
        await enterName('scripts');
        await $('.file-tools').getByText('New file').click();
        await snap('new-file');
        await enterName('speed.py');
        await edit('def speed(distance, seconds):\n    return distance / seconds\n\nprint(speed(6, 3))');
        const tree = async () => {
          if (!(await $('.files-tree').isVisible())) await btn('Show or hide the file list').click();
        };
        await tree();
        await file('scripts').click({ button: 'right' });
        await snap('folder-actions');
        await btn('Cancel').click();
        await file('sample.py').click();
        await edit(
          'from scripts.speed import speed\n\nmeters = 10\nseconds = 5\nprint(speed(meters, seconds))',
        );
        await snap('editor');
        if (!phone) {
          await btn('Enlarge Files').click();
          await snap('enlarged');
          await btn('Restore panes').click();
        }
        await tree();
        for (const name of ['Rename', 'Move', 'Copy', 'Delete']) {
          await file('speed.py').click({ button: 'right' });
          if (name === 'Rename') await snap('actions');
          await btn(name).click();
          await snap(name.toLowerCase());
          if (name === 'Delete') await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
          else await btn('Cancel').click();
        }
        await snap('undo');
        await btn('Undo delete').click();
        await file('sample.py').click();
        await race(page);
        await snap('conflict');
        await btn('Decide later').click();
        await snap('unresolved');
        await btn('Compare').click();
        await btn('Keep my draft').click();
        await $('.files-bar .go').click();
        await page.waitForFunction(
          () => document.querySelector('.bench').bench.S.ttys[0].log.at(-1)?.out.includes('19'),
          null,
          { timeout: 60000 },
        );
        await snap('run');
        if (phone) await nav('Files').click();
        await edit('speed = 2\nprint(speeed)\n');
        await $('.files-bar .go').click();
        await btn('Open sample.py · line 2').waitFor();
        await snap('error-link');
        await btn('Open sample.py · line 2').click();
        await page.waitForFunction(() =>
          document.querySelector('.cm-activeLine')?.innerText.includes('speeed'),
        );
        await snap('error-line');
        await page.goto(url + '/levels');
        await page.locator('main a[href^="/levels/"]').first().click();
        await page.waitForSelector('.bench .lesson');
        await nav('Lesson').click();
        await page.locator('.lesson').waitFor({ state: 'hidden' });
        await snap('folded-lesson');
        console.log('captured', width, theme);
        await page.context().close();
      }
    }
  }
  if (want('regressions')) {
    const page = await fresh();
    await page.addInitScript(() => {
      if (!localStorage.getItem('nodetorobot.v1'))
        localStorage.setItem(
          'nodetorobot.v1',
          JSON.stringify({
            v: 1,
            done: { l1: { at: '2026-06-11', clean: true, ms: 48000 } },
            xp: 150,
            files: { sandbox: { at: 0, files: { '/home/kit/old.py': 'print(7)' } } },
          }),
        );
    });
    const { btn, file, term, edit, read, $, dialog } = await work(page);
    await btn('Files').click();
    await file('old.py').click();
    await $('.cm-line').first().waitFor();
    assert.equal(await $('.cm-line').first().innerText(), 'print(7)');
    await term('git init -b main .');
    await term('git config user.name Robot');
    await term('git config user.email robot@example.invalid');
    await term('git add old.py && git commit -m first');
    await edit('print(6)');
    await term('git restore old.py');
    assert.equal(await read('old.py'), 'print(7)');
    assert.equal(await $('.cm-line').first().innerText(), 'print(7)');
    await term('mkdir build install log');
    for (const label of ['build', 'install', 'log', '.git'])
      assert.equal(await file(label).getAttribute('aria-expanded'), 'false');
    console.log('ok old files, git restore and folded folders');
    await term(
      'touch a.hpp a.cpp a.xml a.yaml a.txt a.md a.launch.py a.urdf a.xacro a.msg a.srv a.action CMakeLists.txt',
    );
    for (const name of [
      'a.hpp',
      'a.cpp',
      'a.xml',
      'a.yaml',
      'a.txt',
      'a.md',
      'a.launch.py',
      'a.urdf',
      'a.xacro',
      'a.msg',
      'a.srv',
      'a.action',
      'CMakeLists.txt',
    ]) {
      await file(name).click();
      await edit('a');
      assert.equal(await read(name), 'a');
    }
    console.log('ok other editable types and tabs');
    for (const width of [2560, 1920, 1366, 768, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      if (width <= 900) await $('.bench-nav [data-to="files"]').click();
      await $('.cm-content').waitFor();
      assert(
        await $('.files-bar').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
        'no toolbar overflow ' + width,
      );
      console.log('ok editor at', width);
    }
    await btn('Show or hide the file list').click();
    assert((await $('.file-rows').boundingBox()).height > 260);
    await file('old.py').dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 5 });
    await dialog.waitFor();
    await btn('Cancel').click();
    assert.equal(
      await page.evaluate(() => JSON.parse(localStorage.getItem('nodetorobot.v1')).done.l1.ms),
      48000,
    );
    console.log('ok long-press menu and original progress');
    await page.context().close();
  }
  if (want('consistency')) await (await import('./consistency.mjs')).check({ fresh, work, url });
  if (want('assignments')) await (await import('./assignments.mjs')).check({ fresh, work });
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server.kill();
}
