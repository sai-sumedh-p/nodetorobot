// The program from the block editor as a package: for the simulator, and to take home.
import { packageSteps } from '../content/nodemaker.js';
import { NODE, PKG, programOf, textOf } from './blocks.js';
import { FLOORS } from './floor.js';
import { WORLD_OF } from '../sim/world.js';

/** The command for the same floor, in the simulator of Kit or in Gazebo. */
export function startOf(floor, gazebo = false) {
  const [x, y] = FLOORS[floor].start;
  const at = [x && `x:=${x.toFixed(1)}`, y && `y:=${y.toFixed(1)}`].filter(Boolean);
  const from = gazebo ? 'kit_gazebo sim.launch.py' : 'kit_sim world.launch.py';
  return [`ros2 launch ${from} world:=${WORLD_OF[floor]}`, ...at].join(' ');
}
/** The same form as make() in content/nodemaker.js, so everything that works with that works with this. */
export function madeOf(chain, way = 'py', { floor = 'runway', gazebo = false } = {}) {
  const py = way !== 'cpp';
  const pkg = py ? PKG : `${PKG}_cpp`;
  const program = programOf(chain, way);
  const text = textOf(program);
  const path = py ? `${pkg}/${pkg}/${NODE}.py` : `${pkg}/src/${NODE}.cpp`;
  const [scan, cmd] = [chain[0].type === 'laser' && chain[0].topic, chain.at(-1).topic];
  const goal = chain.find((n) => n.type === 'goal');
  const uses = [
    py ? 'rclpy' : 'rclcpp',
    'geometry_msgs',
    ...(goal ? ['nav_msgs'] : []),
    ...(scan ? ['sensor_msgs'] : []),
  ];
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
    // The flag as a ring on the floor of the 3D view
    marks: goal && [
      {
        x: FLOORS[floor].start[0] + goal.ahead,
        y: FLOORS[floor].start[1] + goal.left,
        r: 0.3,
        color: '#ffc21a',
      },
    ],
    steps: [
      {
        t: gazebo ? 'Start Gazebo' : 'Start the robot',
        md: `This is the floor from the page before, and Kit stands at the same place.${goal ? ' The yellow ring is your flag.' : ''} Its lidar sends on \`/scan\`, and its wheels listen to \`/cmd_vel\`.${gazebo ? ' In Gazebo, they come through a **bridge**.' : ''}`,
        items: [{ t: 2, c: startOf(floor, gazebo) }],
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
