// Run with node tests/class-pages.mjs safety-cleanup (or add -firefox).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { examples } from '../site/js/content/exercises/assignment-examples.js';

export async function check({ mode, origin, fresh, login, invoke, field, click, expect }) {
  if (mode.startsWith('safety-key')) {
    for (const create of [true, false]) {
      // No actual credentials. The one-time values live only in this isolated profile.
      const page = await fresh(1, create);
      const issued = randomUUID(),
        ticket = randomUUID(),
        secret = randomUUID();
      let changes = 0,
        logins = 0,
        correctTicket = false,
        correctPassword = false;
      await page.route('**/functions/v1/account', (r) => {
        changes++;
        const body = r.request().postDataJSON();
        correctTicket = create ? body.do === 'join' && body.classLink === ticket : body.do === 'rescue';
        return r.fulfill({ json: { key: issued } });
      });
      await page.route('**/auth/v1/token**', (r) => {
        logins++;
        correctPassword = r.request().postDataJSON().password === secret;
        if (logins > 1) return r.fallback();
        return create ? r.fulfill({ status: 429, json: { message: 'Rate limit' } }) : r.abort();
      });
      await page.goto(origin + (create ? '/#class-signup=ABCDEF.' + ticket : '/progress'));
      if (create) await click(page, 'Create an account');
      else {
        await page.locator('.keep-acc').getByText('Sign in', { exact: true }).click();
        await click(page, 'I forgot my password');
        await page.locator('dialog input[name=key]').fill(randomUUID());
      }
      const name = page.locator('dialog input[name=username]');
      const password = page.locator('dialog input[name=password]');
      const submit = page.locator('dialog button[type=submit]');
      await name.fill('orbit_rider');
      await password.fill(secret);
      await submit.click();
      await page.locator('dialog .si-key').waitFor();
      await page.keyboard.press('Escape');
      assert.equal((await page.locator('dialog .si-key').textContent()) === issued, true);
      assert.equal(logins, 0);
      assert.equal(changes, 1);
      assert.ok(correctTicket);
      const noSecrets = async () =>
        assert.ok(
          await page.evaluate(
            (values) =>
              values.every(
                (v) =>
                  ![JSON.stringify(localStorage), JSON.stringify(sessionStorage), location.href].some((s) =>
                    s.includes(v),
                  ),
              ),
            [issued, secret, ticket],
          ),
        );
      await noSecrets();
      await click(page, 'I have kept it. Sign in');
      if (create) await page.getByText(/Signing in your class/).waitFor();
      await page.locator('dialog .si-error').waitFor({ timeout: 12000 });
      assert.ok(correctPassword);
      assert.match(
        await page.locator('dialog .si-error').innerText(),
        create ? /account was created.*wait/i : /password was changed.*sign.in/i,
      );
      assert.equal(await name.inputValue(), 'orbit_rider');
      assert.equal(await password.inputValue(), '');
      assert.equal(await page.locator('.si-key').count(), 0);
      await noSecrets();
      await password.fill(secret);
      await submit.click();
      await page.locator('dialog.signin').waitFor({ state: 'detached', timeout: 10000 });
      assert.equal(logins, 2);
      assert.equal(changes, 1);
      assert.ok(correctPassword);
      await noSecrets();
      console.log(
        create
          ? 'Class signup showed the rescue key before login. A simulated rate limit led to sign-in only.'
          : 'Password reset showed the replacement key before login. A blocked login retried without another reset.',
      );
    }
    return;
  }
  const p = await fresh(1);
  const cid = await invoke(0, 'class_create', { label: 'Orbit lab' });
  const letters = await invoke(0, 'class_code', { cid });
  await invoke(0, 'class_door', { cid, minutes: 10, places: 1 });
  await invoke(1, 'class_join', { letters, learner: 'Rover Comet', number_text: 'R03' });
  const mid = (await invoke(1, 'class_directory')).requests[0].id;
  const program = mode.startsWith('safety-program');
  const question = program
    ? { ...examples[2], files: [{ path: 'notes.txt', text: 'Start here' }] }
    : examples[4];
  const item = await invoke(0, 'class_save_question', { cid, question });
  const sid = await invoke(0, 'class_session', { cid, label: 'Delivery', items: [item] });
  const open = async () => {
    await p.goto(origin + '/teachers#today');
    await p.locator('.classrooms .btn.run').click();
    await login(p);
    await p.locator('.cl-priority').click();
    await expect(p, 'To do');
  };
  await open();
  const answer = field(p, 'Your answer');
  const words = 'Use matching QoS.';
  if (!program) await answer.fill(words);
  const owner = await p.evaluate(() => JSON.parse(sessionStorage['nodetorobot.assignment']).owner);
  const draft = 'nodetorobot.draft.' + owner + '.' + [mid, sid, item.slice(6)].join('.');
  if (mode.startsWith('safety-cleanup')) {
    const signOut = async (forget, page = p) => {
      await page.goto(origin + '/progress');
      await page.locator('.keep-acc').getByText('Sign out', { exact: true }).click();
      await page
        .locator('dialog[open] button')
        .getByText(forget ? 'Sign out and delete it here' : 'Sign out', { exact: true })
        .click();
      await page.locator('.keep-acc').getByText('Sign in', { exact: true }).waitFor();
    };
    await signOut(false);
    await open();
    assert.equal(await answer.inputValue(), words);
    console.log('Normal sign-out kept the written answer. Reopening the task recovered it.');
    const other = randomUUID();
    const tab = await p.context().newPage();
    await tab.goto(origin + '/progress');
    await tab.locator('.keep-acc').getByText('Sign out', { exact: true }).waitFor();
    const mine = [
      draft,
      draft + '.words',
      'nodetorobot.class.' + owner + '.extra',
      'nodetorobot.own.' + mid + '.previous.words',
    ];
    const kept = [
      'nodetorobot.draft.' + other + '.files',
      'nodetorobot.class.' + other + '.queue',
      'nodetorobot.own.' + randomUUID() + '.previous',
      'unrelated',
    ];
    const session = 'nodetorobot.session.' + owner + '.course.question';
    for (const page of [p, tab])
      await page.evaluate(
        ({ session, owner }) => {
          sessionStorage[session] = 'draft';
          sessionStorage['nodetorobot.preview'] = JSON.stringify({ owner });
        },
        { session, owner },
      );
    await p.evaluate(
      ({ mine, kept }) => {
        for (const key of kept) localStorage[key] = 'keep';
        for (const key of mine)
          if (!localStorage[key]) localStorage[key] = JSON.stringify({ error: 'unsent' });
      },
      { mine, kept },
    );
    await signOut(true, tab);
    await p.waitForURL(origin + '/progress');
    await p.locator('.keep-acc').getByText('Sign in', { exact: true }).waitFor();
    for (const page of [p, tab]) {
      assert.deepEqual(
        await page.evaluate(
          ({ mine, kept, session }) => [
            mine.every((k) => localStorage.getItem(k) === null),
            kept.every((k) => localStorage[k] === 'keep'),
            [session, 'nodetorobot.assignment', 'nodetorobot.preview'].every((k) => !sessionStorage[k]),
          ],
          { mine, kept, session },
        ),
        [true, true, true],
      );
    }
    console.log(
      'Shared sign-out removed files, words, legacy draft, queue and both tabs’ session data. Other accounts and unrelated keys survived.',
    );
    await open();
    assert.equal(await answer.inputValue(), '');
    await answer.fill(words);
    await p.goto(origin + '/progress');
    await p.route('**/rest/v1/rpc/delete_me', (r) => r.fulfill({ json: null }));
    await p.locator('.keep-acc').getByText('Delete my account', { exact: true }).click();
    await p.locator('dialog[open]').getByText('Delete my account', { exact: true }).click();
    await p.locator('.keep-acc').getByText('Sign in', { exact: true }).waitFor();
    assert.equal(await p.evaluate((k) => localStorage.getItem(k + '.words'), draft), null);
    console.log('Simulated successful account deletion also removed the answer.');
    return;
  }
  assert.ok(program || mode.startsWith('safety-quota'));
  const { benchActions } = await import('./bench-actions.mjs');
  const code = 'Watch /chatter';
  const run = async () => (await benchActions(p)).term('ros2 run demo_nodes_cpp talker', false);
  const fail = async (which) =>
    p.evaluate((which) => {
      const write = Storage.prototype.setItem;
      window.originalWrite = write;
      Storage.prototype.setItem = function (key, value) {
        if (
          (which === 'local' && key.startsWith('nodetorobot.class.') && JSON.parse(value).done) ||
          (which === 'tab' && key === 'nodetorobot.assignment' && JSON.parse(value).data.done)
        )
          throw new DOMException('Simulated full storage', 'QuotaExceededError');
        return write.call(this, key, value);
      };
    }, which);
  if (program) await (await benchActions(p)).edit(code);
  if (mode === 'safety-program-limit') {
    const ui = await benchActions(p);
    await p.evaluate(() =>
      document.querySelector('.bench').bench.sys.fs.put('/home/kit/large.py', '界'.repeat(65000)),
    );
    await run();
    await p.getByText(/exceed the 20 kB limit/).waitFor();
    assert.ok(!(await invoke(0, 'class_inspect', { mid, sid, item }))?.finished_at);
    await p.reload();
    await expect(p, 'To do');
    assert.equal((await ui.read('~/large.py')).length, 65000);
    await p.evaluate(() =>
      document.querySelector('.bench').bench.sys.fs.write('/home/kit/large.py', '界'.repeat(6000)),
    );
    await run();
    await expect(p, 'All checks passed.');
    await p.waitForFunction(() => !Object.keys(localStorage).some((k) => k.startsWith('nodetorobot.class.')));
    const result = await invoke(0, 'class_inspect', { mid, sid, item });
    assert.ok(result.finished_at);
    assert.ok(result.program.includes('界'.repeat(6000)));
    console.log('Oversize UTF-8 source stayed editable through reload. The smaller program arrived intact.');
    return;
  }
  await fail('local');
  const send = async () => (program ? run() : click(p, 'Send answer'));
  const warning = p.getByText(/Could not save your hand-in/);
  await send();
  await warning.waitFor();
  if (!program) assert.ok(await answer.isEditable());
  assert.ok(
    await p.evaluate(
      (k) =>
        !!localStorage[k] &&
        !JSON.parse(sessionStorage['nodetorobot.assignment']).data.done &&
        !document.querySelector('.bench').bench.S.over,
      program ? draft : draft + '.words',
    ),
  );
  await p.reload();
  await expect(p, 'To do');
  if (program) assert.equal(await (await benchActions(p)).read('~/notes.txt'), code);
  else assert.equal(await answer.inputValue(), words);
  console.log('Full outbox kept the task editable. The draft survived reload.');
  await fail('tab');
  await send();
  await warning.waitFor();
  assert.equal(
    await p.evaluate(() =>
      Object.keys(localStorage).some(
        (k) => k.startsWith('nodetorobot.class.') && JSON.parse(localStorage[k]).done,
      ),
    ),
    false,
  );
  if (!program) await answer.fill(words + ' Retry.');
  else await (await benchActions(p)).edit(code + ' again');
  await p.route('**/rest/v1/rpc/class_submit', (r) => r.abort());
  // Remove the simulated quota failure without reloading the edited task.
  await p.evaluate(() => {
    Storage.prototype.setItem = window.originalWrite;
  });
  if (program) await click(p, 'Try sending again');
  else await click(p, 'Send answer');
  await expect(p, 'Done · saved on this device');
  await p.waitForEvent('requestfailed', {
    predicate: (r) => r.url().endsWith('/rpc/class_submit'),
    timeout: 7000,
  });
  assert.ok(await p.evaluate((k) => !!localStorage[k], program ? draft : draft + '.words'));
  await p.reload();
  await expect(p, 'Done · saved on this device');
  await p.unroute('**/rest/v1/rpc/class_submit');
  await p.evaluate(() => dispatchEvent(new Event('online')));
  await expect(p, program ? 'All done. Your teacher can see it.' : 'Sent for teacher review');
  const proof = await invoke(0, 'class_inspect', { mid, sid, item });
  if (program) assert.ok(proof.finished_at && proof.program.includes(code + ' again'));
  else assert.equal(proof.answer, words + ' Retry.');
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), program ? draft : draft + '.words'), null);
  console.log(
    'Full tab storage kept edits. A blocked submission survived reload and the updated work reached the local teacher after reconnection.',
  );
}
