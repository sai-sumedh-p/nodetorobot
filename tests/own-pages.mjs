import assert from 'node:assert/strict';
export async function walk({ mode, p, origin, login, invoke, shot, click, expect, field, fresh }) {
  const cid = await invoke(0, 'class_create', { label: 'Orbit lab' });
  const sign = async (page, route) => {
    await page.goto(origin + route);
    await page.locator('.classrooms .btn.run').click();
    await login(page);
  };
  if (mode === 'own-parameter' || mode.startsWith('own-robot')) {
    const { examples } = await import('../site/js/content/exercises/assignment-examples.js');
    const { benchActions } = await import('./bench-actions.mjs');
    const { check } = await import('./assignments.mjs');
    const letters = await invoke(0, 'class_code', { cid });
    await invoke(0, 'class_door', { cid, minutes: 10, places: 1 });
    await invoke(1, 'class_join', { letters, learner: 'Rover Star', number_text: 'R07' });
    const mid = (await invoke(1, 'class_directory')).requests[0].id;
    if (mode === 'own-parameter') {
      const question = { ...examples[3], files: [{ path: 'speed.py', text: '# Write your node here.\n' }] };
      const item = await invoke(0, 'class_save_question', { cid, question });
      const sid = await invoke(0, 'class_session', { cid, label: 'Live settings', items: [item] });
      const q = await fresh(1);
      await sign(q, '/teachers#today');
      await q.locator('.cl-priority').click();
      const program = `import rclpy
from geometry_msgs.msg import Twist

rclpy.init()
node = rclpy.create_node('driver')
node.declare_parameter('speed', 0.5)
pub = node.create_publisher(Twist, '/turtle1/cmd_vel', 10)

def tick():
    msg = Twist()
    msg.linear.x = node.get_parameter('speed').value
    pub.publish(msg)
    print('Speed', msg.linear.x, flush=True)

node.create_timer(0.1, tick)
rclpy.spin(node)
`;
      await (await benchActions(q)).edit(program);
      await q.reload();
      const ui = await benchActions(q);
      assert.equal(await ui.read('~/speed.py'), program);
      console.log('Changes to an existing starter file survived reload.');
      await ui.term('python3 speed.py', false);
      await q.waitForFunction(
        () => {
          const t = document.querySelector('.bench').bench.S.ttys[0];
          return t.log.at(-1)?.out.includes('Speed 0.5') || !t.busy;
        },
        null,
        { timeout: 60000 },
      );
      const log = await q.locator('.bench').evaluate((b) => b.bench.S.ttys[0].log.at(-1)?.out);
      assert.ok(log?.includes('Speed 0.5'), log);
      await expect(q, 'To do');
      await ui.$('.term-tab .tab').nth(1).click();
      await ui.term('ros2 param set /driver speed 1.0', false);
      await expect(q, 'All checks passed.');
      await expect(q, 'All done. Your teacher can see it.');
      const proof = await invoke(0, 'class_inspect', { mid, sid, item });
      assert.ok(proof.finished_at && proof.program.includes('speed.py'));
      await shot(q, 'parameter');
      console.log('Live Python parameter, changed Twist and recorded hand-in passed.');
      return;
    }
    let item, sid;
    return check({
      tasks: mode.split('-').slice(2),
      work: benchActions,
      async fresh(task) {
        item = await invoke(0, 'class_save_question', {
          cid,
          question: examples[task === 'service' ? 1 : 0],
        });
        sid = await invoke(0, 'class_session', { cid, label: 'Drive ' + task, items: [item] });
        const q = await fresh(1);
        await sign(q, '/teachers#today');
        await q.locator('.cl-priority').click();
        return q;
      },
      async assigned(q, task) {
        const state = q.locator('.own-status');
        console.log(
          'Check status',
          await state.innerText(),
          await q.locator('.own-checks li:not(.cl-check)').allTextContents(),
        );
        await expect(q, 'All checks passed.');
        await q.getByText('All done. Your teacher can see it.', { exact: true }).waitFor({ timeout: 18000 });
        const proof = await invoke(0, 'class_inspect', { mid, sid, item });
        assert.ok(
          proof.finished_at &&
            proof.commands.some((c) => c.includes('colcon build')) &&
            proof.program.includes('publisher.' + (task === 'cpp' ? 'cpp' : 'py')),
        );
        await shot(q, 'robot-' + task);
      },
    });
  }
  await sign(p, '/teachers#new');
  await field(p, 'Class name').waitFor();
  await p.goto(origin + '/teachers#session/' + cid);
  await field(p, 'Session name').fill('Signals');
  const builder = async () => {
    await click(p, 'Write an assignment');
    await field(p, 'Assignment title').waitFor();
  };
  const save = async () => {
    await click(p, 'Add to Solve');
    assert.equal(await field(p, 'Session name').inputValue(), 'Signals');
  };
  const enter = async (page, line) => {
    await page.locator('.term .xterm-screen').first().click();
    await page.keyboard.type(line);
    await page.keyboard.press('Enter');
  };
  if (mode === 'own-builder') {
    await builder();
    await shot(p, 'blank');
    assert.equal(await field(p, 'Start with an example').locator('option').count(), 6);
    await field(p, 'Start with an example').selectOption('1');
    await field(p, 'Starting text 1').waitFor();
    assert.ok((await field(p, 'Task in plain text').inputValue()).startsWith('Create the motion'));
    assert.ok((await field(p, 'Starting text 1').inputValue()).includes('float64 applied'));
    await shot(p, 'service');
    await click(p, 'Try it');
    await expect(p, 'Teacher preview');
    await shot(p, 'preview');
    assert.equal(
      await p.locator('.bench').evaluate((b) => b.bench.sys.fs.read('/home/kit/SetSpeed.srv')),
      'float64 speed\nfloat64 turn\n---\nfloat64 applied\n',
    );
    await click(p, 'Edit assignment');
    await field(p, 'Starting text 1').waitFor();
    p.once('dialog', (d) => d.accept());
    await field(p, 'Start with an example').selectOption('2');
    await field(p, 'Node').waitFor();
    await click(p, 'Try it');
    await expect(p, 'Teacher preview');
    await enter(p, 'ros2 run demo_nodes_cpp talker');
    await expect(p, 'All checks passed. No result was sent.');
    await click(p, 'Edit assignment');
    await save();
    await builder();
    await field(p, 'Assignment title').fill('Reach the depot');
    await field(p, 'Task in plain text').fill('Return to the origin.');
    await field(p, 'Choose a check').selectOption('reach');
    await click(p, 'Add check');
    await field(p, 'What moves?').selectOption('robot');
    await field(p, 'X').fill('0');
    await field(p, 'Y').fill('0');
    await field(p, 'Within').fill('0.2');
    await click(p, 'Try it');
    await p.locator('.own-status').filter({ hasText: 'already pass' }).waitFor();
    await shot(p, 'warning');
    await click(p, 'Edit assignment');
    await p.getByText(/already pass/).waitFor();
    await field(p, 'X').fill('1');
    await save();
    assert.equal(await p.locator('.cl-picks .cl-line').count(), 2);
    await shot(p, 'session');
    await click(p, 'Save and share');
    await expect(p, 'Join code');
    console.log(
      'Builder, five examples, starter text, terminal preview, initial pass warning, two saved questions and session creation passed.',
    );
    return;
  }
  await builder();
  await field(p, 'Start with an example').selectOption('2');
  await field(p, 'Node').waitFor();
  await field(p, 'Task in plain text').fill('Run the C++ demo talker. <img src=x> is text.');
  await click(p, 'Starting files (optional)');
  await field(p, 'Choose starter files').setInputFiles({
    name: 'readme.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Read me. Do not execute.'),
  });
  await click(p, 'Import selected files');
  await field(p, 'Starting text 1').waitFor();
  await save();
  await builder();
  await field(p, 'Start with an example').selectOption('4');
  await field(p, 'Question to answer').waitFor();
  await save();
  await click(p, 'Save and share');
  await expect(p, 'Join code');
  const letters = await invoke(0, 'class_code', { cid });
  await invoke(0, 'class_door', { cid, minutes: 10, places: 2 });
  const q = await fresh(1);
  await sign(q, '/teachers#join');
  await field(q, 'Class code').fill(letters);
  await field(q, 'Full name').fill('Rover Comet');
  await field(q, 'Roll number').fill('R03');
  await click(q, 'Join');
  const start = q.locator('.cl-priority');
  await start.click();
  await expect(q, 'Start /talker and leave it running.');
  assert.equal(await q.locator('.own-work img').count(), 0);
  await q.reload();
  await expect(q, 'To do');
  await shot(q, 'learner');
  await enter(q, 'ros2 run demo_nodes_cpp talker');
  await expect(q, 'Passed');
  await q.locator('.cl-state').getByText('Done', { exact: true }).waitFor();
  await shot(q, 'passed');
  await q.locator('.cl-tracking button').click();
  await expect(q, 'Task 2 of 2');
  const answer = field(q, 'Your answer');
  const text = '<img src=x> A reliable subscriber needs a compatible offer.';
  await answer.fill(text);
  await q.reload();
  assert.equal(await answer.inputValue(), text);
  await shot(q, 'answer');
  const send = async () => {
    await click(q, 'Send answer');
    await expect(q, 'Sent for teacher review');
    assert.equal(await q.getByText('All done. Your teacher can see it.').count(), 0);
    await q.locator('.cl-tracking a').first().click();
    await expect(q, 'Waiting for teacher review');
  };
  await send();
  await shot(q, 'waiting');
  const board = await invoke(0, 'class_board', { cid, sid: null, known: {} });
  const sid = board.meta.sessions[0].id;
  const proof = await invoke(0, 'class_inspect', {
    mid: board.people[0].id,
    sid,
    item: board.meta.sessions[0].tasks[0],
  });
  assert.ok(
    proof.finished_at &&
      proof.commands.includes('ros2 run demo_nodes_cpp talker') &&
      proof.program.includes('Read me.'),
  );
  await p.goto(origin + '/teachers#results/' + cid + '/' + sid);
  await expect(p, 'Needs marking');
  await shot(p, 'results');
  await click(p, 'Needs marking');
  await expect(p, text);
  assert.equal(await p.locator('.cl-detail img').count(), 0);
  await shot(p, 'mark');
  await click(p, 'Ask for revision');
  await expect(p, 'Revise');
  await click(q, 'Refresh');
  await expect(q, 'Your teacher asked for a revision.');
  await shot(q, 'revise');
  await start.click();
  assert.equal(await answer.inputValue(), text);
  const revised = 'Use best effort on both endpoints.';
  await answer.fill(revised);
  await send();
  await p.reload();
  await click(p, 'Needs marking');
  await expect(p, revised);
  await click(p, 'Mark done');
  await expect(p, '1 of 1 finished.');
  await click(q, 'Refresh');
  await q.waitForFunction(() => document.querySelectorAll('.cl-today .cl-check').length === 2);
  await shot(q, 'marked');
  console.log(
    'File upload, literal teacher and student text, workbench, reload, evidence, Next, waiting, revision and final teacher mark passed.',
  );
}
