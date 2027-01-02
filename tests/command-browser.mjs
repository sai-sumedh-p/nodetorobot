import assert from 'node:assert/strict';
import { pages } from '../site/js/content/command-pages.js';
import { help } from '../site/js/content/command-help.js';
import { pathOf } from '../site/js/core/routes.js';
export async function check({ fresh, url, only }) {
  const ids = only.length ? only : [...pages.keys()];
  const p = await fresh();
  await p.goto(url + '/reference');
  await p.locator('#ref-find').waitFor();
  // Observe the actual terminal without submitting a command or changing its output.
  await p.evaluate(async () => {
    const { LiveLab } = await import('/js/ui/lab.js');
    const start = LiveLab.prototype.start;
    LiveLab.prototype.start = function () {
      this.el.machine = this;
      return start.call(this);
    };
  });
  for (const [i, id] of ids.entries()) {
    const { example, name, level, concept } = pages.get(id);
    const link = p.locator('.ref-row a[href="/commands/' + id + '"]');
    await p.locator('#ref-find').fill(name);
    await link.waitFor();
    await link.press('Enter');
    const article = p.locator('article.command-guide');
    await article.waitFor();
    assert.equal(await article.locator('h1').innerText(), name);
    await p.locator('.command-guide .xterm').waitFor();
    await p
      .waitForFunction(
        ([ex, output]) => {
          const e = document.querySelector('.lab').machine?.terms[0]?.tty.log.at(-1);
          return e?.line === ex && e.out.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '').includes(output);
        },
        [example, help[id].live || help[id].output],
        { timeout: 30000 },
      )
      .catch(async (e) => {
        console.log(
          id,
          await p.evaluate(() =>
            document.querySelector('.lab').machine.terms[0].tty.log.at(-1)?.out.slice(-400),
          ),
        );
        throw e;
      });
    for (const dest of [level, 'concepts/' + concept])
      assert.equal(await article.locator('a[href="' + pathOf(dest) + '"]').count(), 1);
    assert.equal(await article.locator('ol:not(.lab-steps) li').count(), 3);
    for (const width of [390, 1366]) {
      await p.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await p.emulateMedia({ colorScheme: width === 390 ? 'dark' : 'light' });
      await p.waitForTimeout(100);
      assert.ok(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
        id + ' overflow ' + width,
      );
    }
    if (['ros2-pkg-create', 'ros2-lifecycle-set', 'ros2-bag-record'].includes(id)) {
      if (id === 'ros2-bag-record') {
        await p.locator('.lab .xterm-screen').first().click();
        await p.keyboard.press('Control+c');
        await p.waitForFunction(() => !document.querySelector('.lab').machine.terms[0].tty.busy);
      }
      await p.evaluate(() => {
        window.originalTty = document.querySelector('.lab').machine.terms[0].tty;
      });
      const repeat = article.locator('.cmd button');
      await repeat.press('Enter');
      await p.waitForFunction(
        ([example, needle]) => {
          const t = document.querySelector('.lab').machine.terms[0].tty;
          const e = t.log.at(-1);
          return (
            (t !== window.originalTty || t.log.length > 1) &&
            e?.line === example &&
            (e.code !== null || e.out.includes(needle))
          );
        },
        [example, help[id].output],
      );
      const output = await p.evaluate(
        () => document.querySelector('.lab').machine.terms[0].tty.log.at(-1).out,
      );
      assert.ok(output.includes(help[id].output), output.slice(-200));
      assert.equal(await repeat.innerText(), 'Start again');
      assert.equal(await article.getByText('Start again', { exact: true }).count(), 1);
      console.log('PASS fresh repeat', id);
    } else if (i === 0) {
      await article.getByText('Start again', { exact: true }).click();
      await p.waitForFunction(
        (ex) => document.querySelector('.lab').machine?.terms[0]?.tty.log.at(-1)?.line === ex,
        example,
      );
    }
    await p.goBack();
    await p.locator('#ref-find').waitFor();
    console.log('PASS reference, automatic terminal output, links, layouts and Back', id);
  }
  await p.context().close();
  for (const id of ['ros2-topic-echo', 'ros2-topic-hz'].filter((id) => ids.includes(id))) {
    const tab = await fresh();
    await tab.goto(url + '/commands/' + id);
    await tab.locator('.lab .xterm').waitFor();
    await tab.getByRole('button', { name: 'Open in the simulator' }).click();
    const start = tab.getByRole('button', { name: 'Start programs' });
    await start.waitFor();
    const commands = await tab.getByRole('dialog').locator('pre').allTextContents();
    assert.equal(commands.length, 2, JSON.stringify(commands));
    assert.equal(commands[1], pages.get(id).example);
    await start.click();
    await tab.waitForFunction(
      (needle) => document.querySelector('.bench').bench.S.ttys[1]?.log.at(-1)?.out.includes(needle),
      id.endsWith('echo') ? 'theta:' : 'average rate:',
    );
    console.log('PASS replay with publisher', commands);
    await tab.context().close();
  }
}
