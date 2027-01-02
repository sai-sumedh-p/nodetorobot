// Run with ONLY=visits or ONLY=routes and node tests/workbench.mjs round2.
import assert from 'node:assert/strict';
import { benchActions } from './bench-actions.mjs';
const button = (page, name) => page.getByRole('button', { name, exact: true });
async function beginner(page, url, width) {
  await page.goto(url);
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

  await drive.click();
  await page.waitForFunction(
    ({ x, y }) => Math.hypot(window.position.x - x, window.position.y - y) > 0.08,
    before,
  );

  console.log('PASS beginner drove Kit');
  await page.locator('#top a[href="/simulator"]').press('Enter');
  const { btn, file, edit, enterName, read } = await benchActions(page);
  await btn('Dismiss tip').click();
  if (width === 390) await page.locator('.bench-nav [data-to="files"]').click();
  else await btn('Files').click();
  const tree = async () => {
    if (!(await btn('New file').isVisible())) await btn('Show or hide the file list').click();
  };
  await tree();
  await btn('New file').click();
  await enterName('pixel.py');
  await edit('print(6 * 7)');
  assert.equal(await read('pixel.py'), 'print(6 * 7)');
  await tree();
  await file('pixel.py').press('F2');
  await enterName('answer.py');
  await tree();
  await file('answer.py').press('Delete');
  await btn('Delete').click();
  assert.equal(await read('answer.py'), null);
  await btn('Undo delete').click();
  assert.equal(await read('answer.py'), 'print(6 * 7)');
  await tree();
  await file('answer.py').click();
  await page.locator('.files-bar .go').press('Enter');
  await page.waitForFunction(
    () =>
      document
        .querySelector('.bench')
        .bench.S.ttys.some((t) => t.log.some((e) => e.out.includes('42') && e.code === 0)),
    null,
    { timeout: 60000 },
  );
  console.log('PASS Files new, save, rename, delete, undo, run printed 42');
}
async function project(p, url, i) {
  await p.goto(url + '/tools/ros2-block-editor');
  for (const name of [
    'Drive a circle',
    'Stop at a wall',
    'Wander without a bump',
    'Drive to a flag, around the boxes',
  ]) {
    await button(p, name).press('Enter');
    assert.match(await p.locator('.bl-say').innerText(), /Connected/);
  }
  const flag = () =>
    p.evaluate(
      () => JSON.parse(localStorage.getItem('nodetorobot.blocks')).nodes.find((n) => n.type === 'goal').ahead,
    );
  const from = await flag();
  const floor = p.locator('.lab-floor .pick');
  await floor.scrollIntoViewIfNeeded();
  const rect = await floor.boundingBox();
  for (const [x, y] of [
    [0.71, 0.24],
    [0.33, 0.6],
    [0.46, 0.76],
  ]) {
    await floor.click({ position: { x: x * rect.width, y: y * rect.height } });
    if ((await flag()) !== from) break;
  }
  assert.notEqual(await flag(), from);
  const changed = await flag();
  await p.locator('.bl-set input[type=range]').first().press('ArrowLeft');
  await p.waitForFunction(
    (old) =>
      JSON.parse(localStorage.getItem('nodetorobot.blocks')).nodes.find((n) => n.type === 'goal').ahead !==
      old,
    changed,
  );
  const way = ['Python', 'C++', 'Python, a node for each block'][i % 3];
  console.log('PASS four block examples, mouse and keyboard flag', way);
  await button(p.locator('.bl-code'), way).click();
  await button(p, 'Run it in Gazebo').click();
  await button(p, 'Do all steps for me').click();
  const status = p.locator('.made [role=status]');
  await p.waitForFunction(
    () => /Done|Stopped|failed|timed out/i.test(document.querySelector('.made [role=status]').textContent),
    null,
    { timeout: 90000 },
  );
  if (p.viewportSize().width === 390) await p.locator('.bench-nav [data-to=lesson]').click();
  assert.match(await status.textContent(), /^Done/);
  await p.waitForFunction(
    () => {
      const s = document.querySelector('.bench').bench.sys;
      return !!s.gz && [...(s.graph.topics.get('/cmd_vel')?.pubs || [])].some((x) => x.count > 0);
    },
    null,
    { timeout: 60000 },
  );
  console.log('PASS generated program publishes /cmd_vel', way);
}
async function route(p, url, i) {
  const k = i % 3,
    gz = i >= 3;
  const title = ['Without a map', 'Kit draws the map by itself (SLAM)', 'With a map (Nav2)'][k];
  await p.goto(url + '/simulator');
  const { btn, read } = await benchActions(p);
  await btn('Dismiss tip').click();
  const search = p.locator('.sample-search');
  const open = async () => {
    if (!(await search.isVisible())) {
      if (p.viewportSize().width === 390) await p.locator('.bench-nav [data-to=lesson]').click();
      else await btn('Samples').click();
    }
  };
  await open();
  await search.fill('From A to B by itself');
  const runs = p
    .locator('.recipes details')
    .filter({ has: p.getByText(title, { exact: true }) })
    .first()
    .locator('.cmd .go');
  const run = async (j) => {
    await open();
    if ((i + j) % 2) await runs.nth(j).press('Enter');
    else await runs.nth(j).click();
  };
  await run(gz ? 1 : 0);
  await p.waitForFunction((g) => {
    const s = document.querySelector('.bench').bench.sys;
    return !!s.gz === g && [...(s.graph.topics.get('/scan')?.pubs || [])].some((x) => x.count > 0);
  }, gz);
  if (k) {
    await run(2);
    await p.waitForFunction((slam) => {
      const s = document.querySelector('.bench').bench.sys;
      return slam
        ? [...(s.graph.topics.get('/map')?.pubs || [])].some((x) => x.count > 0)
        : !!s.graph.actions.get('/navigate_to_pose')?.servers.size;
    }, k === 1);
  }
  await run(k ? 3 : 2);
  await p.waitForFunction(() =>
    document
      .querySelector('.bench')
      .bench.S.ttys[1]?.log.some((e) => e.line.includes('cp -n') && e.code === 0),
  );
  assert.ok(await read('~/a_to_b/' + ['go_to_point.py', 'draw_map.py', 'nav2_a_to_b.py'][k]));
  await run(k ? 4 : 3);
  await p.waitForFunction(
    () => {
      const b = document.querySelector('.bench').bench;
      return (
        b.S.ttys[1].log.at(-1)?.line.startsWith('python3') &&
        [...(b.sys.graph.topics.get('/cmd_vel')?.pubs || [])].some((x) => x.count > 1)
      );
    },
    null,
    { timeout: 60000 },
  );
  console.log('PASS Samples through /cmd_vel', title, gz ? 'Gazebo' : 'Kit');
}
export async function matrix({ fresh, url }) {
  const errors = [];
  for (const [i, width] of [390, 1366, 1920, 390, 1366, 1920].entries()) {
    if (process.env.CASES && !process.env.CASES.split(',').includes(String(i))) continue;
    const theme = i % 2 ? 'dark' : 'light';
    const p = await fresh(width, theme);
    if (width === 1920) await p.setViewportSize({ width, height: 1080 });
    console.log('Profile', i, width, theme);
    try {
      if (process.env.ONLY === 'routes') await route(p, url, i);
      else {
        await beginner(p, url, width);
        await project(p, url, i);
      }
    } catch (e) {
      errors.push(i);
      console.log(
        'FAIL',
        i,
        e.message.slice(0, 480),
        (await p.locator('body').innerText()).slice(-280),
        await p.evaluate(() =>
          document
            .querySelector('.bench')
            ?.bench?.S.ttys.map((t) => [t.log.at(-1)?.line, t.log.at(-1)?.out.slice(-230)]),
        ),
      );
    } finally {
      await p.context().close();
    }
  }
  assert.deepEqual(errors, []);
}
