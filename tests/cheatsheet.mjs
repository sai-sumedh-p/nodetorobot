// node tests/cheatsheet.mjs   Types every command of the sheet into the simulator, in an order in which it can work.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { PAGES, PROGRAM } from '../site/js/content/cheatsheet.js';
// The C++ compiler needs this switch.
if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(process.execPath, ['--experimental-wasm-jspi', fileURLToPath(import.meta.url)], {
      stdio: 'inherit',
    }).status ?? 1,
  );
const all = PAGES.flatMap((p) => p.parts.flatMap(([t, l]) => l.map(([c]) => [t, c])));
const BAD = /not found|unrecognized|No such file|error:|invalid choice|usage:|Could not|not available|Unable/;
const STAYS = /ros2 run|ros2 launch|topic echo \S+$|topic hz|--rate|bag record|tf2_echo/;
const l = await Lab.withPython();
const term = async () => {
  const t = await l.term();
  return t;
};
attachCpp(l.sys);
const main = await term();
const side = await term();
await l.run(side, 'ros2 run turtlesim turtlesim_node', 1500);
let bad = 0,
  n = 0;
const show = !!process.env.ALL;
await l.run(main, 'cp /dev/null run.sh; true', 500);
for (const [part, c] of all) {
  n++;
  if (part === 'Frames and robot models' && /tf2_echo/.test(c)) {
    const w = await term();
    await l.run(w, 'ros2 launch kit_sim world.launch.py', 4000);
  }
  if (/^check_urdf/.test(c))
    await l.run(
      main,
      `echo '<robot name="r"><link name="base_link"/></robot>' > robot.urdf; cp robot.urdf robot.urdf.xacro`,
      500,
    );
  if (/^chmod/.test(c)) await l.run(main, 'touch run.sh', 500);
  if (/^nano/.test(c)) {
    main.submit(c);
    await l.wait(500);
    main.input('hi\x0f\r\x18');
    await l.wait(500);
    if (main.busy) {
      bad++;
      console.log('FAIL nano stays open');
    }
    continue;
  }
  if (/bag record/.test(c)) {
    const w = await term();
    main.submit(c);
    await l.wait(1500);
    await l.run(
      w,
      'ros2 topic pub --times 5 -r 10 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.1}}"',
      4000,
    );
  }
  let out = /bag record/.test(c) ? '' : await l.run(main, c, STAYS.test(c) ? 5000 : 60000);
  const still = main.busy;
  if (still) out = await l.stop(main);
  const code = strip0(await l.run(main, 'echo $?', 500));
  const odd = BAD.test(out) || (!still && code !== '0' && !/param load/.test(c));
  if (odd) bad++;
  if (odd || show)
    console.log(
      `${odd ? 'FAIL' : 'ok  '} ${c}\n      [${code}${still ? ', stopped' : ''}] ${out
        .trim()
        .split('\n')
        .slice(0, odd ? 6 : 1)
        .join('\n      ')
        .slice(0, 500)}`,
    );
}
function strip0(x) {
  return x.trim();
}
{
  // The program of the sheet: written, built, started. Does the turtle move?
  const where = async () =>
    (await l.run(main, 'ros2 topic echo /turtle1/pose --once', 8000))
      .match(/x: (\S+)\ny: (\S+)/)
      .slice(1)
      .map(Number);
  await l.run(main, 'export ROS_DOMAIN_ID=0; cd ~/ros2_ws', 500);
  main.shell.fs.write('/home/kit/ros2_ws/src/my_pkg/my_pkg/talker.py', PROGRAM);
  await l.run(main, 'colcon build --packages-select my_pkg && source install/setup.bash', 60000);
  const a = await where();
  await l.run(main, 'ros2 run my_pkg talker', 4000);
  const o = await l.stop(main);
  const c = await where();
  n++;
  const far = Math.hypot(a[0] - c[0], a[1] - c[1]);
  if (
    !(far > 0.5) ||
    /Traceback/.test(o.replace(/Traceback[\s\S]*(KeyboardInterrupt|ExternalShutdown)[\s\S]*/, ''))
  ) {
    bad++;
    console.log('FAIL the program', a, c, o.slice(0, 600));
  } else console.log(`the program moves the turtle by ${far.toFixed(1)}`);
}
console.log(bad ? `${bad} of ${n} commands went wrong` : `All ${n} commands work`);
process.exit(bad ? 1 : 0);
