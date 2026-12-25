// node tests/project.mjs   Makes projects with the starter, builds them in the
// simulated computer, starts them, drives, and runs their own tests.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { makeProject } from '../site/js/data/project.js';
import { unzip, zip } from '../site/js/data/zip.js';
import { parseYaml } from '../site/js/engine/yaml.js';
import { checkModel } from '../site/js/sim/modelcheck.js';

if (typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', '--no-warnings', fileURLToPath(import.meta.url)],
      { stdio: 'inherit' },
    ).status,
  );
const bad = [];
const strip = (s) => s.replace(/\x1b\[[\d;]*m/g, '');
for (const o of [
  { lang: 'py', distro: 'lyrical' },
  { lang: 'cpp', distro: 'lyrical' },
  { lang: 'py', distro: 'jazzy', pc: 'mac' },
]) {
  const id = Object.values(o).join(' ');
  const say = (m) => bad.push(`${id}: ${m}`);
  const files = makeProject({ name: 'my_robot', ...o });
  const back = await unzip(zip(files));
  if (back.length !== files.length || back.some((f, i) => new TextDecoder().decode(f.data) !== files[i].data))
    say('the ZIP file does not give the same files back');
  for (const f of files) {
    if (/\.json$/.test(f.name)) JSON.parse(f.data);
    if (/\.ya?ml$/.test(f.name)) parseYaml?.(f.data);
    if (/undefined|\[object|NaN/.test(f.data)) say(`${f.name} contains nonsense`);
    if (o.distro === 'jazzy' && /lyrical/i.test(f.data)) say(`${f.name} mentions Lyrical`);
    if (/[ \t]+$/m.test(f.data) && !/\.md$/.test(f.name)) say(`${f.name} has blanks at a line end`);
  }
  const l = await Lab.withPython();
  if (o.lang === 'cpp') attachCpp(l.sys);
  for (const f of files) l.sys.fs.put(`/home/kit/${f.name}`, f.data, { sys: false });
  const t = await l.term({ cols: 200 });
  await l.run(t, 'cd ~/my_robot');
  const b = strip(await l.run(t, 'colcon build', 60000));
  if (!/3 packages finished/.test(b) || /failed|warning:/i.test(b)) say(`colcon build\n${b.slice(-900)}`);
  await l.run(t, 'source install/setup.bash');
  const g = await l.term({ cols: 200 });
  await l.run(g, 'source ~/my_robot/install/setup.bash');
  g.submit('ros2 launch my_robot_bringup robot.launch.py');
  await l.wait(3000);
  const e = strip(g.log.at(-1).out);
  if (!/base is ready/.test(e) || /Traceback|error/i.test(e)) say(`launch\n${e.slice(-900)}`);
  await l.run(
    t,
    'ros2 topic pub -r 10 -t 40 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}, angular: {z: 0.4}}"',
    9000,
  );
  await l.wait(1200);
  const od = strip(await l.run(t, 'ros2 topic echo /odom --once --field pose.pose.position'));
  const x = Number(/x: (\S+)/.exec(od)?.[1]);
  if (!(x > 0.7 && x < 1.3)) say(`after driving, odom says ${od}`);
  const tf = strip(await l.run(t, 'ros2 topic echo /odom --once --field twist.twist.linear.x'));
  if (!/^0\.0/.test(tf.trim())) say(`it does not stop by itself: ${tf}`);
  const desc = strip(await l.run(t, 'xacro ~/my_robot/src/my_robot_description/urdf/my_robot.urdf.xacro'));
  for (const n of checkModel(desc).notes) if (n.level !== 'info') say(`the model: ${n.what}`);
  await l.stop(g);
  const q = strip(await l.run(t, 'colcon test && colcon test-result --all', 60000));
  if (!/0 errors, 0 failures/.test(q) || !/[3-9] tests/.test(q)) say(`colcon test\n${q.slice(-700)}`);
  for (const f of l.faults) say(f.message);
}
for (const b of bad) console.log(`FAIL ${b}`);
console.log(`3 projects, ${bad.length} problems`);
process.exit(bad.length ? 1 : 0);
