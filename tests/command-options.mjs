// Exercise every guide option with its own fresh machine, including parser-only options.
import assert from 'node:assert/strict';
import { Lab } from './lab.mjs';
import { pages } from '../site/js/content/command-pages.js';
import { help } from '../site/js/content/command-help.js';
import { background } from '../site/js/content/command-setup.js';
import { prepareLab } from '../site/js/core/lab-setup.js';
import { HELP } from '../site/js/engine/helptexts.js';

function variant(id, example, opt) {
  if (id === 'ros2-topic-pub') return example.replace('--once', opt);
  if (opt === '--prefix') return example.replace('run ', 'run --prefix echo ');
  if (opt === '--all' && id === 'ros2-bag-record') return example.replace(/--topics .*/, opt);
  if (example.split(' ').includes(opt.split(' ')[0])) {
    assert.ok(example.includes(opt));
    return example;
  }
  return example + ' ' + opt;
}

// Each expression describes a visible effect or command-specific result.
// A real-only flag is also tried in the simulated shell, without treating parsing as support.
const effects = {
  'ros2-bag-record': { '--all': /Subscribed to topic '\/scan'/, '--topics': /Subscribed to topic '\/odom'/ },
  'ros2-bag-play': {
    '--rate 0.5': /Set rate to 0.5/,
    '--loop': /rosbag2_player/,
    '--topics /odom': /rosbag2_player/,
  },
  'ros2-control-list-controllers': {
    '--claimed-interfaces': /claimed interfaces:/,
    '--verbose': /claimed interfaces:/,
  },
  'colcon-test-result': { '--all': /pytest.xml/ },
  'ros2-param-set': { '--atomic': /Set parameters successful/ },
  'ros2-param-get': { '--hide-type': /^69\s*$/ },
  'ros2-action-send-goal': { '--feedback': /Feedback:/ },
  'ros2-topic-pub': { '--times 3': /publishing #3:/, '--rate 10': /publishing #20:/ },
  'ros2-topic-echo': { '--field x': /^5\.5444/ },
  'ros2-topic-info': { '--verbose': /Reliability:/ },
  'ros2-topic-hz': { '--window 20': /window: 20\b/, '--wall-time': /average rate:/ },
  'ros2-topic-bw': { '--window 50': /from 50 messages/ },
  'ros2-run': { '--ros-args -r __node:=blue': /node name \/blue/ },
  'ros2-launch': {
    '--show-args': /'world'/,
    'world:=room': /Loaded world 'room'/,
    '--debug': /verbosity is set to DEBUG/,
  },
  'ros2-node-list': { '--count-nodes': /^1\s*$/ },
  'ros2-topic-list': { '--verbose': /subscriber/ },
};
const limited = new Set([
  '-c /controller_manager',
  '--timeout 5',
  '--no-daemon',
  '--service-timeout 3',
  '--all-comments',
  '--wall-time',
  '--prefix',
  '--spin-time 2',
]);
let total = 0,
  failures = 0,
  partial = 0;
for (const [id, { example }] of pages) {
  if (process.argv.length > 2 && !process.argv.slice(2).includes(id)) continue;
  for (const [opt, description] of help[id].options) {
    total++;
    const cmd = variant(id, example, opt);
    try {
      const l = id.startsWith('colcon-') ? await Lab.withPython() : new Lab();
      const t = await l.term();
      await prepareLab(l.sys, background(id));
      const out = await l.run(t, cmd, 6500);
      assert.ok(t.busy || t.log.at(-1).code === 0, out.slice(-180));
      const match = effects[id]?.[opt];
      if (match) assert.match(out, match);
      else assert.ok(out.includes(help[id].output), out.slice(-170));
      if (opt === '--loop' || opt === '--rate 10') assert.ok(t.busy);
      if (opt === '--rate 1') assert.ok(out.split('response:').length > 3);
      if (opt === '--qos-reliability best_effort') {
        const observer = await l.term();
        const info = () => l.run(observer, 'ros2 topic info /scan --verbose');
        assert.match((await info()).split('Endpoint type: SUBSCRIPTION').at(-1), /Reliability: BEST_EFFORT/);
        await l.stop(t);
        await l.run(t, cmd.replace('best_effort', 'reliable'), 500);
        assert.match((await info()).split('Endpoint type: SUBSCRIPTION').at(-1), /Reliability: RELIABLE/);
      }
      if (
        ['ros2-node-list', 'ros2-node-info', 'ros2-topic-list'].includes(id) &&
        ['--all', '--include-hidden', '--include-hidden-topics'].includes(opt)
      ) {
        const hidden = await l.term();
        await l.run(
          hidden,
          pages.get('ros2-run').example + ' --ros-args -r /turtle1/pose:=/_pose -r __node:=_blue',
          900,
        );
        const query = example.replace('/turtlesim', '/_blue');
        const needle = id === 'ros2-node-list' ? '/_blue' : '/_pose';
        assert.ok(!(await l.run(t, query)).includes(needle));
        assert.ok((await l.run(t, query + ' ' + opt)).includes(needle));
        await l.stop(hidden);
      }
      if (opt === '--times 3' || opt === '--once') {
        assert.equal(t.busy, false);
        assert.equal(
          out.split(id === 'ros2-topic-echo' ? 'theta:' : 'publishing #').length - 1,
          opt === '--times 3' ? 3 : 1,
        );
      }
      if (opt === '--no-comments') assert.ok(!out.includes('#'));
      if (opt === '--ros-args -p background_r:=120') {
        assert.match(
          await l.run(await l.term(), 'ros2 param get /turtlesim background_r'),
          /Integer value is: 120/,
        );
      }
      if (opt === '--node-name greet')
        assert.ok(l.sys.fs.isFile(l.sys.fs.abs('my_package/my_package/greet.py')));
      if (opt === '--dependencies rclpy')
        assert.match(l.sys.fs.read(l.sys.fs.abs('my_package/package.xml')), /<depend>rclpy/);
      if (opt === '--pytest-args -k distance')
        assert.match(await l.run(t, 'colcon test-result'), /Summary: 1 test/);
      if (opt === '--topics /odom') {
        // Inspect the graph while the player still owns its publishers.
        await l.run(t, cmd, 500);
        const topics = await l.run(await l.term(), 'ros2 topic list');
        assert.match(topics, /\/odom/);
        assert.doesNotMatch(topics, /\/cmd_vel/);
      }
      if (id === 'ros2-bag-info') {
        const bag = [...l.sys.bags.values()][0];
        // Deliberately make name, type and count order different.
        bag.topics.set('/aaa', { type: 'std_msgs/msg/String' });
        bag.topics.set('/zzz', { type: 'geometry_msgs/msg/Point' });
        bag.msgs.push({ topic: '/aaa' });
        const names = (await l.run(t, cmd + ' -t')).trim().split('\n');
        assert.deepEqual(
          names,
          opt === '--sort count'
            ? ['/cmd_vel', '/zzz', '/aaa', '/odom']
            : opt === '--sort type'
              ? ['/zzz', '/cmd_vel', '/odom', '/aaa']
              : ['/aaa', '/cmd_vel', '/odom', '/zzz'],
        );
        for (const bad of ['--sort missing', '--storage sqlite3']) {
          await l.run(t, example + ' ' + bad);
          assert.equal(t.log.at(-1).code, 2);
        }
      }
      if (opt === '--no-arr') {
        const scan = new Lab(),
          q = await scan.term();
        await prepareLab(scan.sys, background('ros2-topic-hz'));
        const short = await scan.run(q, 'ros2 topic echo /scan --once ' + opt);
        assert.match(short, /ranges:/);
        assert.ok(short.length < 1000);
      }
      if (t.busy) await l.stop(t);
      assert.deepEqual(l.faults, []);
      if (limited.has(opt)) {
        const key = example
          .split(' ')
          .slice(1, id === 'ros2-run' ? 2 : 3)
          .join(' ');
        if (HELP[key]) assert.ok(HELP[key].includes(opt.split(' ')[0]), key);
        assert.match(description, /only on a ROS 2 computer/i);
        partial++;
      }
      console.log(limited.has(opt) ? 'PARSED, REAL ONLY' : 'PASS', id, opt);
    } catch (e) {
      failures++;
      console.log('FAIL', cmd, e.message.slice(0, 240));
    }
  }
}
console.log(total + ' options, ' + partial + ' marked real only, ' + failures + ' failures');
process.exitCode = failures ? 1 : 0;
