// node tests/real/ways.mjs out/way-check && node tests/workbench.mjs ways navigation
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseWorkflows } from '../site/js/content/workflows.js';

export async function check({ fresh, url, ids }) {
  const real = JSON.parse(await readFile('out/way-check/ways.json', 'utf8'));
  assert.ok(ids.length);
  for (const id of ids) {
    const md = await readFile('site/js/content/workflows/' + id + '.md', 'utf8');
    const variants = parseWorkflows(md)[id];
    for (const width of [390, 1366]) {
      const p = await fresh(width, width === 390 ? 'dark' : 'light');
      try {
        await p.goto(url + '/learn/' + id);
        const box = p.locator('#way-' + id);
        await box.waitFor();
        for (const [lang, steps] of Object.entries(variants)) {
          if (Object.keys(variants).length > 1)
            await box
              .locator('.whole-bar .tab')
              .filter({ hasText: lang === 'cpp' ? 'C++' : 'Python' })
              .press('Enter');
          assert.match(
            await box.locator('details').first().innerText(),
            /ran on the real ROS 2 Jazzy on 2 January 2027/,
          );
          await box.getByText('Open all steps', { exact: true }).click();
          assert.equal(await box.locator('details[open]').count(), steps.length);
          const items = steps.flatMap((s) => s.items);
          const commands = items.filter((x) => x.run);
          assert.equal(await box.locator('.whole-cmd').count(), commands.length);
          assert.equal(await box.locator('.whole-file').count(), items.filter((x) => x.code).length);
          assert.ok(await box.locator('a[href^="https://"]').count());
          assert.ok(await box.evaluate((b) => b.getBoundingClientRect().right <= innerWidth + 1));
          const exported = real[id + '-' + lang].flatMap((s) => s.items).filter((x) => x.run);
          assert.ok(exported.some((x) => x.real));
          assert.ok(!exported.some((x) => /\bkit_/.test(x.run)), 'Kit launch in real test export');
          assert.ok(exported.some((x) => x.run.startsWith('colcon build')));
          console.log(
            'PASS',
            id,
            lang,
            width,
            steps.length,
            'steps,',
            commands.length,
            'commands shown,',
            exported.length,
            'in real export',
          );
        }
      } finally {
        await p.context().close();
      }
    }
  }
}
