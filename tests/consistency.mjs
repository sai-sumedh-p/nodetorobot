// Run with node tests/workbench.mjs consistency. TEST_PLACE limits focused reruns.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { PREFIX } from '../site/js/engine/machine.js';
import { pathOf } from '../site/js/core/routes.js';

const places = {
  packages: ['/learn/packages', '.lab .term.on'],
  simulator: ['/simulator'],
  home: ['/', '#hero-xterm'],
  physics: ['/tools/mujoco-online#panda', '.phys-term'],
  level: [pathOf('l1')],
  exercise: ['/exercises/three#1'],
  drill: ['/drills/names#1'],
  exam: ['/lab-exam/commands'],
  challenge: ['/challenges/chaos'],
};
const turtle = 'ros2 run turtlesim turtlesim_node';
const commands = [
  [turtle, '.turtle-win canvas'],
  ['rqt_plot', '.plot-view canvas'],
  ['rviz2', '.rviz-bar'],
  ['ros2 launch kit_reach view.launch.py', '.joints input'],
  ['rosnode list', '.terminal-advice', 'ros2 node list'],
  ['rosservice list', '.terminal-advice', 'ros2 service list'],
  ['rostopic list', '.terminal-advice', 'ros2 topic list'],
];
const key = async (p, sel, line) => {
  const term = p.locator(sel + ' .xterm:visible').first();
  await term.click();
  await p.keyboard.insertText(line);
  await p.keyboard.press('Enter');
};
export async function check({ fresh, work, url }) {
  await mkdir('pictures', { recursive: true });
  if (process.env.TEST_PLACE === 'pictures') {
    for (const width of [1366, 390])
      for (const theme of ['light', 'dark']) {
        const p = await fresh(width, theme);
        p.setDefaultTimeout(35000);
        const snap = async (name) =>
          p.screenshot({
            path: 'pictures/' + name + '-' + width + '-' + theme + '.png',
            animations: 'disabled',
          });
        const btn = (name) => p.getByRole('button', { name, exact: true }).first();
        await p.goto(url + '/learn/packages');
        const lab = p.locator('.lab').first();
        await lab.scrollIntoViewIfNeeded();
        const type = (line) => key(p, '.lab .term.on', line);
        await type('echo demo > demo.txt');
        await type(turtle);
        await p.locator('.lab .turtle-win canvas:visible').waitFor();
        await p
          .locator('.lab-right')
          .first()
          .evaluate((el) => el.scrollIntoView({ block: 'center' }));
        await p.waitForTimeout(350);
        await snap('demo-turtle');
        await lab.locator('.cmd .go').first().click();
        await btn('Use another terminal').waitFor();
        await snap('busy');
        await btn('Use another terminal').click();
        await lab.locator('.term-tab').nth(1).waitFor();
        await p.locator('.lab .turtle-win canvas:visible').waitFor();
        await btn('Open in the simulator').click();
        await btn('Start programs').waitFor();
        await snap('restart-programs');
        await btn('Keep stopped').click();
        await p.waitForFunction(() =>
          document.querySelector('.bench').bench.sys.fs.isFile('/home/kit/demo.txt'),
        );
        assert(!(await p.evaluate(() => document.querySelector('.bench').bench.sys.turtles.size)));
        await p.goto(url + '/learn/packages');
        await lab.scrollIntoViewIfNeeded();
        await type('echo changed > demo.txt');
        await p.waitForTimeout(300);
        await btn('Open in the simulator').click();
        await btn('Keep both').waitFor();
        await snap('demo-collision');
        await btn('Keep both').click();
        console.log('ok concept busy, keep stopped and import prompt', width, theme);
        await p.context().close();
      }
    return;
  }
  for (const place of process.env.TEST_PLACE?.split(',') || [...Object.keys(places), 'handoff', 'busy']) {
    const p = await fresh();
    const btn = (name) => p.getByRole('button', { name, exact: true });
    p.setDefaultTimeout(24000);
    const open = async () => {
      await p.goto(url + '/learn/packages');
      await p.locator('.lab').first().scrollIntoViewIfNeeded();
      await p.locator('.lab .term.on .xterm').first().waitFor();
    };
    try {
      if (place === 'handoff') {
        await open();
        const t = (line) => key(p, '.lab .term.on', line);
        await t(
          'mkdir -p build install log .ros && echo data > build/out && echo ok > install/setup.sh && echo trace > log/test && echo config > .ros/config && echo bytes > one.mcap && git init',
        );
        await p.waitForTimeout(400);
        await t('echo lesson > notes.txt');
        await t(turtle);
        await p.locator('.turtle-win canvas:visible').waitFor();
        await btn('Open in the simulator').first().click();
        await btn('Start programs').click();
        await p.locator('.turtle-win canvas:visible').waitFor();
        assert.equal(
          await p.evaluate(() => document.querySelector('.bench').bench.sys.fs.read('/home/kit/notes.txt')),
          'lesson\n',
        );
        console.log('ok handoff and opt-in restart');
        for (const reload of [false, true]) {
          if (reload) await p.reload();
          await p.waitForFunction(() =>
            document.querySelector('.bench')?.bench?.sys?.fs.isFile('/home/kit/notes.txt'),
          );
          const copied = await p.evaluate(() => {
            const fs = document.querySelector('.bench').bench.sys.fs;
            return ['build/out', 'install/setup.sh', 'log/test', '.ros/config', 'one.mcap', '.git/HEAD'].map(
              (name) => fs.read(fs.home + '/' + name).trim(),
            );
          });
          assert.deepEqual(copied.slice(0, 5), ['data', 'ok', 'trace', 'config', 'bytes']);
          assert.ok(copied[5].length);
        }
        console.log('ok Git, build, install, log, .ros and recording transferred and reloaded');
        await open();
        await t('echo changed > notes.txt && echo "echo not-started" > .bashrc');
        await p.waitForTimeout(250);
        await btn('Open in the simulator').first().click();
        await btn('Keep both').click();
        await p.waitForFunction(() =>
          document.querySelector('.bench').bench.sys.fs.isFile('/home/kit/demo-1/notes.txt'),
        );
        assert.equal(
          await p.evaluate(() => document.querySelector('.bench').bench.sys.fs.read('/home/kit/notes.txt')),
          'lesson\n',
        );
        const startup = await p.evaluate(() => {
          const fs = document.querySelector('.bench').bench.sys.fs;
          return [fs.read(fs.home + '/.bashrc'), fs.read(fs.home + '/demo-1/.bashrc')];
        });
        assert.ok(!startup[0].includes('not-started'));
        assert.equal(startup[1].trim(), 'echo not-started');
        console.log('ok collision keeps both and imported startup stays inactive');
      } else if (place === 'busy') {
        const { term, $ } = await work(p);
        await term('sleep 180', false);
        await btn('Samples').click();
        const run = $('.recipes .cmd')
          .filter({ hasText: 'turtlesim_node' })
          .first()
          .getByText('Run', { exact: true });
        await run.click();
        await btn('Use another terminal').click();
        await p.locator('.turtle-win canvas:visible').waitFor();
        assert(await p.evaluate(() => document.querySelector('.bench').bench.S.ttys[0].busy));
        await run.click();
        await btn('Stop it and run').click();
        await p.waitForFunction(() => document.querySelector('.bench').bench.sys.turtles.size === 2);
        console.log('ok busy choices keep or stop original');
      } else {
        const [path, host = '.bench .term.on'] = places[place];
        if (place === 'packages') await open();
        else await p.goto(url + path);
        if (place === 'physics') await p.locator('.side-tabs button', { hasText: 'Program' }).click();
        if (place === 'home' || place === 'physics') await btn('Open in the simulator').first().waitFor();
        if (host.startsWith('.bench')) {
          await p.waitForSelector('.bench');
          await p.waitForFunction(() => document.querySelector('.bench').bench.S?.ttys.some((t) => !t.busy));
          const i = await p.evaluate(() =>
            document.querySelector('.bench').bench.S.ttys.findIndex((t) => !t.busy),
          );
          await p.locator('.term-tab .tab').nth(i).click();
          if (place === 'level') {
            await key(p, host, 'source ' + PREFIX + '/setup.bash');
            console.log('level sourced', PREFIX);
          }
        }
        for (const [line, target, advice] of commands) {
          const sel = host.startsWith('.bench') ? '.bench .term:has(.xterm)' : host;
          const box = host.startsWith('.bench')
            ? p.locator('.bench .term').nth(
                await p.evaluate(() => {
                  const b = document.querySelector('.bench').bench;
                  return b.S.ttys.indexOf(b.active);
                }),
              )
            : p.locator(sel).first();
          await box.locator('.xterm:visible').first().click();
          await p.keyboard.insertText(line);
          await p.keyboard.press('Enter');
          await p
            .locator(target + ':visible')
            .first()
            .waitFor();
          console.log('ok', place, line);
          if (advice)
            await p.locator('.terminal-advice:visible').filter({ hasText: advice }).first().waitFor();
          else {
            await box.locator('.xterm:visible').first().click();
            await p.keyboard.press('Control+c');
            if (line === turtle)
              await p.locator('.turtle-win canvas:visible').first().waitFor({ state: 'hidden' });
            await p.waitForTimeout(350);
          }
        }
      }
    } catch (e) {
      console.log(
        'failed at',
        place,
        p.url(),
        (await p.locator('.xterm-rows:visible').allInnerTexts()).join(' ').slice(-480),
        await p.locator('dialog[open]').allInnerTexts(),
      );
      await p.screenshot({ path: 'evidence/a4-' + place + '-failure.png' });
      throw e;
    } finally {
      await p.context().close();
    }
  }
}
