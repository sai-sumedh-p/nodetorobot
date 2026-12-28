// The program from the block editor as a package: for the simulator, and to take home.
import { packageSteps } from '../content/nodemaker.js';
import { NODE, PKG, programOf, textOf } from './blocks.js';

/** The same form as make() in content/nodemaker.js, so everything that works with that works with this. */
export function madeOf(chain, way = 'py') {
  const py = way !== 'cpp';
  const pkg = py ? PKG : `${PKG}_cpp`;
  const program = programOf(chain, way);
  const text = textOf(program);
  const path = py ? `${pkg}/${pkg}/${NODE}.py` : `${pkg}/src/${NODE}.cpp`;
  const [scan, cmd] = [chain[0].type === 'laser' && chain[0].topic, chain.at(-1).topic];
  const uses = [py ? 'rclpy' : 'rclcpp', 'geometry_msgs', ...(scan ? ['sensor_msgs'] : [])];
  const { files, steps } = packageSteps({ py, pkg, node: NODE, uses, path, text });
  // The robot has its own names. Whoever has chosen others connects them when the node starts.
  const names = [
    cmd !== '/cmd_vel' && `-r ${cmd}:=/cmd_vel`,
    scan && scan !== '/scan' && `-r ${scan}:=/scan`,
  ].filter(Boolean);
  if (names.length) {
    const run = steps.at(-1).items.at(-1);
    run.c += ` --ros-args ${names.join(' ')}`;
    steps.at(-1).md +=
      ' The robot uses other names for its topics than your blocks. `-r` gives a topic another name.';
  }
  return {
    problems: [],
    renew: true,
    pkg,
    node: NODE,
    lang: py ? 'py' : 'cpp',
    path,
    program,
    text,
    uses,
    files,
    steps: [
      {
        t: 'Start the robot',
        md: 'Kit stands in a small room, with a crate in front of it. Its lidar sends on `/scan`, and its wheels listen to `/cmd_vel`.',
        items: [{ t: 2, c: 'ros2 launch kit_sim world.launch.py world:=room' }],
      },
      ...steps,
      {
        t: 'Look at the messages',
        md: 'In a third terminal, while everything runs. The graph beside the robot shows the same as your board.',
        items: [
          { t: 3, c: 'ros2 topic echo /cmd_vel --once' },
          { t: 3, c: 'ros2 topic info /cmd_vel --verbose' },
        ],
      },
    ],
  };
}
