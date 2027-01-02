import { COMMANDS } from './commands.js';

// A reference command can have several examples. Its first row is the runnable one.
export const families = new Map();
for (const [, level, rows] of COMMANDS) {
  for (const [syntax, brief, example] of rows) {
    if (!/^(ros2|colcon|rosdep) /.test(example)) continue;
    const size = /^ros2 (?!run |launch )/.test(example) ? 3 : 2;
    const name = example.split(' ').slice(0, size).join(' ');
    const id = name.replace(/[ _]/g, '-');
    if (!families.has(id)) families.set(id, { id, name, level, syntax, brief, example });
  }
}

export const pages = new Map();
add(
  'ros2-bag-record',
  'bags',
  'Record selected ROS 2 topics in a bag folder so you can inspect or replay the messages later.',
);
add(
  'ros2-bag-info',
  'bags',
  'Read a recording’s duration, storage format and message counts without replaying it.',
);
add(
  'ros2-bag-play',
  'bags',
  'Replay stored messages on their original topics to test a subscriber against the same data again.',
);
add(
  'ros2-control-list-controllers',
  'control',
  'List the controllers loaded by a controller manager and check which ones are active.',
);
add(
  'ros2-lifecycle-set',
  'lifecycle',
  'Request a state transition on a managed node and check whether the node accepted it.',
);

add(
  'ros2-pkg-create',
  'packages',
  'Create the files for a new ROS 2 package, including its manifest and build instructions.',
);
add(
  'rosdep-install',
  'dependencies',
  'Read package manifests and install the missing dependencies for a ROS 2 workspace.',
);
add(
  'colcon-build',
  'workspaces',
  'Build the packages in a workspace and install their executables and resources into its local overlay.',
);
add('colcon-test', 'testing', 'Run the test suite of a built package and save its results for inspection.');
add(
  'colcon-test-result',
  'testing',
  'Summarize the saved test reports and print details of individual failures.',
);

add(
  'ros2-interface-show',
  'messages',
  'Inspect a message, service or action definition before sending data.',
);
add(
  'ros2-service-call',
  'services',
  'Send a request to a named service and wait for its reply, here to reset the turtle.',
);
add('ros2-param-get', 'parameters', 'Read the current value and type of a setting owned by a running node.');
add(
  'ros2-param-set',
  'parameters',
  'Change a parameter on a running node and check whether the node accepted it.',
);
add(
  'ros2-action-send-goal',
  'actions',
  'Send an action goal, watch progress and read the final status when the operation ends.',
);

add(
  'ros2-topic-pub',
  'topics',
  'Publish a message from the terminal to give a robot a velocity command without writing a node.',
  'a4',
);
add(
  'ros2-topic-echo',
  'topics',
  'Read the messages arriving on a topic as a stream of field names and values.',
);
add(
  'ros2-topic-info',
  'qos',
  'Inspect the publishers, subscribers and quality of service settings for one topic.',
);
add(
  'ros2-topic-hz',
  'measuring',
  'Measure how many messages per second reach a subscriber on a running topic.',
);
add(
  'ros2-topic-bw',
  'measuring',
  'Measure the data arriving each second on a topic and the typical size of one message.',
);

function add(id, concept, one, level) {
  const row = families.get(id);
  if (!row) throw new Error('Missing command in the reference: ' + id);
  pages.set(id, { ...row, level: level || row.level, concept, one });
}

add('ros2-run', 'nodes', 'Start one executable from an installed package and watch it create a ROS 2 node.');
add(
  'ros2-launch',
  'launch',
  'Start a robot and its supporting nodes together using the settings in a launch file.',
);
add(
  'ros2-node-list',
  'nodes',
  'List the names of the ROS 2 nodes that this terminal can discover right now.',
);
add('ros2-node-info', 'nodes', 'Inspect the topics, services and actions connected to one running node.');
add(
  'ros2-topic-list',
  'topics',
  'Find the topic names on a running system and see which message type each carries.',
);
