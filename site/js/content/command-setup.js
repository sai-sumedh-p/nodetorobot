import { COMMANDS } from './commands.js';
import { families } from './command-pages.js';
const example = (id) => families.get(id).example;
const turtle = example('ros2-run');
const workspace = 'mkdir -p src && cd src && ' + example('ros2-pkg-create') + ' --dependencies rclpy';
const testFile = "echo 'def test_distance(): assert 0.5 * 4 == 2' > src/my_package/test/test_distance.py";
const build = { command: example('colcon-build'), finish: true };

const kit = example('ros2-launch');
const record = { command: example('ros2-bag-record'), duration: 2200, interrupt: true };
const arm = COMMANDS.flatMap(([, , rows]) => rows).find(([syntax]) =>
  syntax.startsWith('ros2 run controller_manager spawner'),
)[2];
export function background(id) {
  switch (id) {
    case 'ros2-bag-record':
      return [kit];
    case 'ros2-bag-info':
    case 'ros2-bag-play':
      return [{ command: kit, temporary: true }, record];
    case 'ros2-control-list-controllers':
      return ['ros2 launch kit_arm arm.launch.py', arm];
    case 'ros2-lifecycle-set':
      return ['ros2 run lifecycle lifecycle_talker'];
    case 'colcon-build':
    case 'rosdep-install':
      return [workspace];
    case 'colcon-test':
      return [workspace, testFile, build];
    case 'colcon-test-result':
      return [workspace, testFile, build, { command: example('colcon-test'), finish: true }];
    case 'ros2-service-call':
    case 'ros2-param-get':
    case 'ros2-param-set':
    case 'ros2-action-send-goal':
      return [turtle];
    case 'ros2-topic-echo':
      return [turtle];
    case 'ros2-topic-info':
    case 'ros2-topic-hz':
    case 'ros2-topic-bw':
    case 'ros2-topic-pub':
      return [example('ros2-launch')];
    case 'ros2-node-info':
    case 'ros2-node-list':
    case 'ros2-topic-list':
      return [turtle];
    default:
      return [];
  }
}
