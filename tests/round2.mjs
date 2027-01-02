// CHANNEL=chrome node tests/workbench.mjs round2. Only the loopback site is allowed.
import assert from 'node:assert/strict';
import { benchActions } from './bench-actions.mjs';
const btn = (p, name) => p.getByRole('button', { name, exact: true });
const blocks = '/tools/ros2-block-editor';
const recipe = (p, label) =>
  p
    .locator('.recipes details')
    .filter({ has: p.getByText(label, { exact: true }) })
    .first();
export async function check({ fresh, url }) {
  if (['visits', 'routes'].includes(process.env.ONLY))
    return (await import('./round2-visits.mjs')).matrix({ fresh, url });
  const tests = {
    async settings(p, test) {
      await p.goto(url + blocks);
      await btn(p, 'Drive to a flag, around the boxes').click();
      await p.locator('.bl-node.goal').focus();
      // Read both stores in the input event's turn. A delayed write can race navigation.
      for (const [selector, value, key] of [
        ['range', '1.5', 'ahead'],
        ['text', 'route_marker', 'name'],
      ]) {
        const saved = await p
          .locator('.bl-set input[type=' + selector + ']')
          .first()
          .evaluate(async (input, value) => {
            const { unpack } = await import('/js/core/pack.js');
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            const goal = (board) => board.nodes.find((n) => n.type === 'goal');
            return [
              goal(JSON.parse(localStorage.getItem('nodetorobot.blocks'))),
              goal(unpack(location.hash.slice(1))),
            ];
          }, value);
        await test('Immediate save of ' + key, async () => {
          for (const node of saved) assert.equal(String(node[key]), value);
        });
      }
      await p.reload();
      await p.locator('.bl-node.goal').focus();
      await test('Reload keeps both edits', async () => {
        assert.equal(await p.locator('.bl-set input[type=text]').first().inputValue(), 'route_marker');
        assert.equal(await p.locator('.bl-set input[type=range]').first().inputValue(), '1.5');
      });
    },
    async blocks(p, test) {
      await p.goto(url + blocks);
      await btn(p, 'Stop at a wall').click();
      await btn(p, 'Drive to a flag, around the boxes').click();
      await btn(p, 'Undo').press('Enter');
      await test('Undo restores the floor', async () =>
        assert.equal(await btn(p, 'Runway').getAttribute('aria-pressed'), 'true'));
      await btn(p, 'An empty board').click();
      await p.waitForTimeout(350);
      await test('Disconnected board offers no old program', async () =>
        assert.equal(await p.locator('.bl-out button:enabled:visible').count(), 0));
      await btn(p, 'Drive a circle').click();
      await p.waitForTimeout(300);
      await btn(p, 'Drive to a flag, around the boxes').click();
      await p.reload();
      await p.locator('.bl-node').first().waitFor();
      await test('Immediate reload keeps the latest board', async () =>
        assert.ok(
          (await p.locator('.bl-node.goal').count()) ||
            (await p.locator('.bl-node').filter({ hasText: 'Drive to the flag' }).count()),
        ));
      await btn(p, 'Drive to a flag, around the boxes').click();
      await p.waitForTimeout(250);
      await btn(p, 'Run it in Gazebo').click();
      await p.locator('.made-steps').waitFor();
      await p.locator('.sample-search').fill('Without a map');
      await test('Samples search on generated project', async () =>
        assert.ok(await recipe(p, 'Without a map').isVisible()));
    },
    async arrows(p, test) {
      await p.goto(url + blocks);
      const n = p.locator('.bl-node.goal');
      const old = await n.evaluate((e) => e.style.left);
      await n.press('ArrowRight');
      await p.waitForTimeout(320);
      const moved = await n.evaluate((e) => e.style.left);
      assert.notEqual(old, moved);
      await test('Keyboard movement can be undone', async () => assert.ok(await btn(p, 'Undo').isEnabled()));
      await p.reload();
      await test('Keyboard movement survives reload', async () =>
        assert.equal(await n.evaluate((e) => e.style.left), moved));
    },
    async repeat(p, test) {
      await p.goto(url + blocks);
      await btn(p, 'Run it with ROS 2').click();
      const ui = await benchActions(p);
      const { node, path } = await p.evaluate(() => document.querySelector('.bench').bench.def.made);
      await ui.term(
        'mkdir -p ~/ros2_ws/src/' +
          path.split('/').slice(0, -1).join('/') +
          ' && echo edit > ~/ros2_ws/src/' +
          path +
          ' && echo original > ~/' +
          node +
          '_before.py',
      );
      await btn(p, 'Do all steps for me').click();
      await p.waitForFunction(() => !document.querySelector('.made button').disabled, null, {
        timeout: 30000,
      });
      await test('Existing backup survives another block run', async () => {
        assert.equal(await ui.read('~/' + node + '_before.py'), 'original\n');
        assert.equal(await ui.read('~/' + node + '_before_2.py'), 'edit\n');
      });
    },
    async failed(p, test) {
      await p.goto(url + blocks);
      await btn(p, 'Run it with ROS 2').click();
      const ui = await benchActions(p);
      await ui.term('touch ~/ros2_ws');
      await btn(p, 'Do all steps for me').click();
      await p.waitForTimeout(5200);
      await test('Failed workspace creation stops the sequence and shows the error', async () => {
        assert.ok(await btn(p, 'Do all steps for me').isEnabled());
        assert.match(await p.locator('.made [role=status]').innerText(), /mkdir/);
        assert.equal(
          await p.evaluate(() =>
            document
              .querySelector('.bench')
              .bench.S.ttys[0].log.some((e) => e.line.startsWith('ros2 pkg create')),
          ),
          false,
        );
      });
    },
    async programs(p, test) {
      await p.goto(url + '/simulator');
      const ui = await benchActions(p);
      await btn(p, 'Dismiss tip').click();
      await ui.term('mkdir -p ~/a_to_b && echo personal > ~/a_to_b/go_to_point.py');
      await btn(p, 'Samples').click();
      await p.locator('.sample-search').fill('Without a map');
      const runs = recipe(p, 'Without a map').locator('.cmd .go');
      await runs.nth(2).click();
      await p.waitForFunction(() =>
        document
          .querySelector('.bench')
          .bench.S.ttys[1]?.log.some((x) => x.line.includes('a_to_b') && x.code === 0),
      );
      await test('Copy repairs missing files beside an edited program', async () => {
        assert.equal(await ui.read('~/a_to_b/go_to_point.py'), 'personal\n');
        assert.ok(await ui.read('~/a_to_b/draw_map.py'), 'draw_map.py missing at the advertised path');
        assert.ok(await ui.read('~/a_to_b/nav2_a_to_b.py'));
        assert.equal(await ui.read('~/a_to_b/examples/go_to_point.py'), null);
      });
      await ui.term('rm -f ~/a_to_b/draw_map.py');
      await p.locator('.sample-search').fill('Kit draws the map');
      await recipe(p, 'Kit draws the map by itself (SLAM)').locator('.cmd .go').nth(4).press('Enter');
      await p.locator('dialog[open]').waitFor();
      await test('Missing prerequisite is the requested program', async () =>
        assert.match(await p.locator('dialog[open]').innerText(), /cp .*a_to_b/));
    },
    async controls(p, test) {
      await p.goto(url + '/simulator');
      const ui = await benchActions(p);
      await btn(p, 'Dismiss tip').click();
      await ui.term('ros2 launch kit_gazebo sim.launch.py', false);
      const bar = p.locator('.gz-bar');
      await btn(bar, 'Pause').click();
      await btn(bar, 'Play').waitFor();
      await btn(bar, 'Put everything back to where it began').press('Enter');
      await p.waitForTimeout(300);
      if (await btn(bar, 'Pause').isVisible()) await btn(bar, 'Pause').click();
      await btn(bar, 'Play').waitFor();
      await p.waitForTimeout(300);
      const time = () => p.evaluate(() => document.querySelector('.bench').bench.sys.gz.now);
      const clock = () => bar.locator('.gz-time').innerText();
      const t = await time(),
        before = await clock();
      await btn(bar, 'One step of 20 milliseconds').press('Enter');
      await p.waitForFunction((old) => document.querySelector('.bench').bench.sys.gz.now > old, t);
      await p.waitForTimeout(300);
      console.log('step', t, await time(), before, await clock());
      await test('Step clock shows 20 ms change', async () =>
        assert.ok(Math.abs(1000 * parseFloat(await clock()) - (await time())) < 1));
      const box = btn(bar, 'Box');
      await box.press('Enter');
      await test('Keyboard can place a box', async () => {
        await box.press('ArrowRight');
        await box.press('Enter');
        await btn(bar, 'Delete').waitFor({ timeout: 2000 });
        await btn(bar, 'Delete').press('Enter');
        await btn(bar, 'Delete').waitFor({ state: 'hidden' });
      });
      await test('Mouse can place and delete a box, then resume', async () => {
        const count = () => p.evaluate(() => document.querySelector('.bench').bench.sys.gz.bodies.size);
        const original = await count();
        await box.click();
        await p.locator('.stage-box canvas:visible').first().click();
        await btn(bar, 'Delete').waitFor({ timeout: 4000 });
        assert.equal(await count(), original + 1);
        await btn(bar, 'Delete').click();
        assert.equal(await count(), original);
        await btn(bar, 'Play').click();
        await btn(bar, 'Pause').waitFor();
      });
    },
  };
  const failures = [];
  for (const [name, walk] of Object.entries(tests)) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(name)) continue;
    const p = await fresh();
    const test = async (label, fn) => {
      try {
        await fn();
        console.log('PASS', label);
      } catch (e) {
        failures.push(label);
        console.log('FAIL', label, e.message.slice(0, 240));
      }
    };
    try {
      await walk(p, test);
    } catch (e) {
      failures.push(name);
      console.log(
        'HARNESS',
        name,
        e.message.slice(0, 380),
        (await p.locator('body').innerText()).slice(-300),
      );
    } finally {
      await p.context().close();
    }
  }
  assert.deepEqual(failures, []);
}
