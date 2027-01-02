// DIST=1 node tests/workbench.mjs command-build after npm run build
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { pages } from '../site/js/content/command-pages.js';
import { help } from '../site/js/content/command-help.js';
import { pathOf } from '../site/js/core/routes.js';
export async function check({ fresh, url }) {
  assert.ok(process.env.DIST, 'Use the built site');
  const read = (path) => readFile('dist/' + path, 'utf8');
  const { document: ref } = parseHTML(await read('reference.html'));
  const sitemap = await read('sitemap.xml');
  const paths = [...sitemap.matchAll(/<loc>[^<]*?(\/commands\/[^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(pages.size, 25);
  assert.equal(paths.length, pages.size);
  const titles = new Set(),
    descriptions = new Set();
  for (const [id, { name, level, concept, example }] of pages) {
    const path = '/commands/' + id;
    assert.ok(paths.includes(path));
    assert.equal(ref.querySelectorAll('.ref-row a[href="' + path + '"]').length, 1);
    assert.equal(ref.querySelectorAll('#top a[href="' + path + '"]').length, 0);
    const { document: d } = parseHTML(await read(path.slice(1) + '.html'));
    assert.equal(d.querySelector('h1').textContent, name);
    assert.ok(d.querySelector('link[rel=canonical]').getAttribute('href').endsWith(path));
    titles.add(d.title);
    descriptions.add(d.querySelector('meta[name=description]').getAttribute('content'));
    const page = d.querySelector('.command-guide');
    assert.equal(page.querySelector('.cmd code').textContent, example);
    assert.equal(page.querySelector('pre code').textContent, help[id].output);
    for (const route of [level, 'concepts/' + concept])
      assert.ok(page.querySelector('a[href="' + pathOf(route) + '"]'));
    assert.equal(page.querySelectorAll('.command-notes li').length, 3);
    assert.ok(page.querySelectorAll('dt').length >= 2);
  }
  assert.equal(titles.size, 25);
  assert.equal(descriptions.size, 25);
  console.log(
    'PASS 25 static pages, unique titles and descriptions, canonical URLs, reference, sitemap, examples, output, options, mistakes, related links',
  );
  for (const [width, theme] of [
    [1366, 'light'],
    [390, 'dark'],
  ]) {
    const p = await fresh(width, theme);
    try {
      await p.goto(url + '/commands/ros2-topic-pub');
      await p.locator('.lab .xterm').waitFor();
      await p.waitForFunction(() =>
        document.querySelector('.lab .xterm-rows')?.textContent.includes('publishing'),
      );
      const canvas = p.locator('.command-guide canvas.stage-canvas');
      await canvas.waitFor({ timeout: 45000 });
      await p.waitForFunction(() => document.querySelector('.command-guide canvas.stage-canvas').width > 300);
      const terminal = await p.locator('.lab .xterm').boundingBox();
      assert.ok(terminal.y + 90 < p.viewportSize().height, 'terminal visible on arrival');
      await p.screenshot({ path: 'pictures/commands-' + width + '-' + theme + '.png', fullPage: true });
      console.log('PASS direct visit publishes automatically', width, theme);
      await p.locator('.command-guide .con-where a').click();
      await p.locator('#ref-find').fill('ros2 topic pub');
      await p.locator('.ref-row a[href="/commands/ros2-topic-pub"]').click();
      await p.locator('.command-guide .xterm').waitFor();
      console.log('PASS return from Reference', width);
    } finally {
      await p.context().close();
    }
  }
}
