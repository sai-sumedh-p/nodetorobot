// The sandbox: a computer without a task, and recipes to begin with. The test
// tests/sandbox.mjs runs all of them.
const R = (t, c) => ({ t, c });
const turtle = R(1, 'ros2 run turtlesim turtlesim_node');
const robot = R(1, 'ros2 launch kit_sim world.launch.py');
const drive = R(2, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard');
const KG = '$(ros2 pkg prefix --share kit_gazebo)';
const gazebo = (world) => R(1, `ros2 launch kit_gazebo sim.launch.py world:=${world}`);
const arena = gazebo('arena');
const maze = gazebo('maze');
const hall = gazebo('depot');
// Kit finds its way by itself. Every one of these begins in one of the two simulators.
const AB = '$(ros2 pkg prefix --share kit_navigation)/examples';
const here = (w) => R(1, `ros2 launch kit_sim world.launch.py world:=${w}`);
const there = (w) => ({ ...gazebo(w), or: true });
const starts = {
  hall: [here('hall'), there('hall')],
  depot: [here('depot'), there('depot')],
  again: [here('depot'), there('depot')],
};
const programs = () => R(2, `mkdir -p ~/a_to_b && cp -n ${AB}/*.py ~/a_to_b/`);
const copied = [programs(), programs(), programs()];
const goTo = R(2, 'python3 ~/a_to_b/go_to_point.py --ros-args -p x:=6.8 -p y:=2.8');
const slam = R(3, 'ros2 launch slam_toolbox online_async_launch.py');
const draw = R(2, 'python3 ~/a_to_b/draw_map.py');
const keep = R(2, 'ros2 run nav2_map_server map_saver_cli -f ~/my_map');
const nav = R(3, 'ros2 launch kit_navigation navigation.launch.py');
const round = R(2, 'python3 ~/a_to_b/nav2_a_to_b.py --ros-args -p use_sim_time:=true -p x:=6.8 -p y:=2.8');
const world = R(1, `gz sim -r ${KG}/worlds/arena.sdf`);
const model = R(2, `xacro ${KG}/urdf/kit.urdf.xacro > ~/kit.urdf`);
const put = R(2, 'ros2 run ros_gz_sim create -name kit -file ~/kit.urdf -z 0.01');
const over = R(
  3,
  'ros2 run ros_gz_bridge parameter_bridge /scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan /cmd_vel@geometry_msgs/msg/Twist]gz.msgs.Twist',
);
const map = R(3, 'ros2 launch slam_toolbox online_async_launch.py');
const samples = {
  title: 'ROS 2 simulator',
  goal: 'A whole ROS 2 computer in your browser, to try things on. No Ubuntu and no Docker needed. Your files stay here.',
  terms: 2,
  views: ['robot', 'graph'],
  tabs: ['robot', 'graph', 'files', 'frames', 'plot', 'log', 'procs', 'git'],
  keep: true,
  steps: [],
  groups: [
    {
      t: 'Drive something',
      recipes: [
        {
          t: 'Turtles',
          open: true,
          md: 'The smallest robot there is. Click into terminal 2 and use the arrow keys.',
          cmds: [turtle, R(2, 'ros2 run turtlesim turtle_teleop_key')],
        },
        {
          t: 'Kit in the depot',
          md: 'A simulated robot with a lidar. In terminal 2, press i to drive, j and l to turn, k to stop.',
          cmds: [robot, drive],
        },
        {
          t: 'Draw a map',
          md: 'Use i to drive, j and l to turn, k to stop. Switch on the Map layer to see what Kit has found.',
          labels: ['Start the robot', 'Start the map', 'Drive around', 'Save the map'],
          cmds: [robot, map, drive, R(4, 'ros2 run nav2_map_server map_saver_cli -f ~/my_map')],
        },
        {
          t: 'Navigate',
          md: 'Start Kit in the depot, without the mapping. Use *Set pose* where Kit stands, then *Set goal* anywhere.',
          cmds: [R(3, 'ros2 launch kit_navigation navigation.launch.py')],
        },
      ],
    },
    {
      t: 'From A to B by itself',
      recipes: [
        {
          t: 'Without a map',
          md: 'Kit drives from one room into the other and finds the door with its lidar. The program is yours: open **Files** and look into `a_to_b`. Change the numbers behind `x` and `y`, and it goes somewhere else. Every one of these programs runs in both simulators, so take the one that you like.',
          labels: [
            'Start Kit',
            'Or: Kit in Gazebo',
            'Copy the programs into your folder',
            'Drive from A to B',
          ],
          cmds: [...starts.depot, copied[0], goTo],
        },
        {
          t: 'Kit draws the map by itself (SLAM)',
          md: 'Kit drives around alone, and SLAM draws what it sees. Switch on the **Map** layer and watch. When the map does not grow any more, the program ends, and you save the map.',
          labels: [
            'Start Kit',
            'Or: Kit in Gazebo',
            'Start SLAM',
            'Copy the programs into your folder',
            'Let Kit explore. This takes a minute',
            'Save the map',
          ],
          cmds: [...starts.hall, slam, copied[1], draw, keep],
        },
        {
          t: 'With a map (Nav2)',
          md: 'Nav2 knows the map, plans the whole way, and drives to B and back to A. Put a box into the way in Gazebo, and watch the green path change. Do you want to use your own map of the hall? Start the hall again, add `map:=$HOME/my_map.yaml` to the command for Nav2, and drive to `x:=3.6 y:=1.0`.',
          labels: [
            'Start Kit',
            'Or: Kit in Gazebo',
            'Start Nav2',
            'Copy the programs into your folder',
            'Drive to B and back to A',
          ],
          cmds: [...starts.again, nav, copied[2], round],
        },
      ],
    },
    {
      t: 'Gazebo',
      recipes: [
        {
          t: 'Kit in Gazebo',
          md: 'A small Gazebo that understands the same files and commands as the real one. Press *Box* above the picture to put something in the way, and *Lidar* or *Camera* to see what Kit sees. [More about Gazebo](#concepts/gazebo)',
          cmds: [arena, { ...drive }],
        },
        {
          t: 'Gazebo step by step',
          md: 'The same by hand, so that you see what each part does. At step 4, Gazebo knows the scan and ROS 2 does not. Step 5 is the bridge, and it brings the scan over.',
          labels: [
            'Start a world',
            'Make one file of the model',
            'Put Kit into it',
            'What Gazebo knows',
            'Open the bridge',
            'What ROS 2 knows',
          ],
          cmds: [world, model, put, R(2, 'gz topic -l'), over, R(2, 'ros2 topic list')],
        },
        {
          t: 'A map of the maze',
          md: 'Kit stands in the middle of a maze, and one way leads out. Drive, and switch on the Map layer.',
          cmds: [maze, { ...map }, { ...drive }],
        },
        {
          t: 'Navigate in Gazebo',
          md: 'The depot with Nav2. Wait for both, use *Set pose* where Kit stands, and then *Set goal* anywhere.',
          cmds: [hall, R(3, 'ros2 launch kit_navigation navigation.launch.py')],
        },
      ],
    },
    {
      t: 'Arms and balance',
      recipes: [
        {
          t: 'An arm with MoveIt 2',
          md: 'The arm Reach has six joints and a gripper. When everything has started, choose a goal in the panel on the right side of the robot view, press *Plan* and then *Execute*.',
          cmds: [R(1, 'ros2 launch kit_reach_moveit demo.launch.py')],
        },
        {
          t: "Kit's small arm",
          md: 'Controllers, trajectories and a cube to pick up.',
          cmds: [
            R(1, 'ros2 launch kit_arm arm.launch.py'),
            R(
              2,
              'ros2 run controller_manager spawner joint_state_broadcaster arm_controller gripper_controller',
            ),
            R(
              2,
              'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.6, 0.9, 1.0], time_from_start: {sec: 2}}]}}"',
            ),
          ],
        },
        {
          t: 'A robot on two wheels',
          md: 'It runs in MuJoCo, a real physics engine. A hand holds it until the first command for its motors comes. Here is one that is not very clever. The [physics lab](#tools/physics) has a better one.',
          cmds: [
            R(1, 'ros2 launch kit_physics balance.launch.py'),
            R(2, 'ros2 topic echo /imu --field orientation'),
            R(
              3,
              'ros2 topic pub --rate 50 /effort_controller/commands std_msgs/msg/Float64MultiArray "{data: [0.05, 0.05]}"',
            ),
          ],
        },
      ],
    },
    {
      t: 'Write code',
      recipes: [
        {
          t: 'A package in Python',
          md: 'Make a workspace and a package, then open Files and write.',
          cmds: [
            R(2, 'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src'),
            R(
              2,
              'ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name my_node my_package',
            ),
            R(2, 'cd ~/ros2_ws && colcon build --symlink-install && source install/setup.bash'),
            R(2, 'ros2 run my_package my_node'),
          ],
        },
        {
          t: 'A package in C++',
          md: 'The same with CMake and a real compiler. The first build loads the compiler, about 40 MB. It needs a browser from 2026.',
          cmds: [
            R(2, 'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src'),
            R(
              2,
              'ros2 pkg create --build-type ament_cmake --license Apache-2.0 --dependencies rclcpp std_msgs --node-name fast_node my_cpp_package',
            ),
            R(2, 'cd ~/ros2_ws && colcon build && source install/setup.bash'),
            R(2, 'ros2 run my_cpp_package fast_node'),
          ],
        },
        {
          t: 'A project from GitHub',
          md: 'This fetches the official examples from the real github.com, builds one and runs it. Any public project works, as long as it is not too large and needs only packages that are installed here.',
          cmds: [
            R(
              2,
              'mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src && git clone https://github.com/ros2/examples.git',
            ),
            R(
              2,
              'cd ~/ros2_ws && colcon build --packages-select examples_rclpy_minimal_publisher && source install/setup.bash',
            ),
            R(2, 'ros2 run examples_rclpy_minimal_publisher publisher_member_function'),
          ],
        },
        {
          t: 'NumPy',
          md: 'Python has NumPy here. Type `python3` for a Python that answers line by line.',
          cmds: [
            R(2, `python3 -c "import numpy as np; print(np.linalg.inv(np.array([[2.0, 1.0], [1.0, 3.0]])))"`),
          ],
        },
      ],
    },
    {
      t: 'Look inside',
      recipes: [
        {
          t: 'Record and look at it later',
          md: 'Start Kit or the turtles first. Stop the recording with Ctrl+C. Then you can open it in the [recording viewer](#tools/recording).',
          cmds: [R(2, 'ros2 bag record --all -o my_drive'), R(2, 'ros2 bag info my_drive')],
        },
        {
          t: 'Two robots that do not hear each other',
          md: 'Every domain is a network of its own. The listener stays silent until both have the same number.',
          cmds: [
            R(1, 'ROS_DOMAIN_ID=5 ros2 run demo_nodes_cpp talker'),
            R(2, 'ROS_DOMAIN_ID=6 ros2 run demo_nodes_py listener'),
          ],
        },
        {
          t: 'Show me the frames of an arm',
          md: 'A robot model, its joints with sliders, and all frames.',
          cmds: [
            R(1, 'ros2 launch kit_reach view.launch.py'),
            R(2, 'ros2 run tf2_ros tf2_echo world tool_link'),
          ],
        },
      ],
    },
  ],
};

// Each requirement points at the same command the learner can run by hand.
// Use live publishers, not an old command in the terminal history.
export const sending = (sys, name) => [...(sys.graph.topics.get(name)?.pubs || [])].some((p) => p.count > 0);
const topic = (name) => (sys) => sending(sys, name);
const requireStep = (step, label, ready, ...needs) => Object.assign(step, { label, ready, needs });
requireStep(robot, 'a robot', topic('/scan'));
requireStep(turtle, 'a turtle', topic('/turtle1/pose'));
requireStep(map, 'a map', topic('/map'), robot);
drive.needs = [robot];
const ready = (sys) => sending(sys, '/scan');
const scripts = ['go_to_point.py', 'draw_map.py', 'nav2_a_to_b.py'];
for (const [a, b] of Object.values(starts)) for (const x of [a, b]) requireStep(x, 'Kit', ready);
for (const [i, c] of copied.entries()) {
  requireStep(c, 'the programs', (s) => s.fs.isFile(s.fs.abs('a_to_b/' + scripts[i])));
}
requireStep(slam, 'SLAM', topic('/map'), starts.hall[0]);
requireStep(nav, 'Nav2', (s) => !!s.graph.actions.get('/navigate_to_pose')?.servers.size, starts.again[0]);
goTo.needs = [starts.depot[0], copied[0]];
draw.needs = [slam, copied[1]];
keep.needs = [slam];
round.needs = [nav, copied[2]];
for (const g of [arena, maze, hall]) requireStep(g, 'Kit in Gazebo', topic('/scan'));
requireStep(world, 'a world', (s) => !!s.gz);
requireStep(model, 'the model', (s) => s.fs.isFile(s.fs.abs('kit.urdf')), world);
requireStep(put, 'Kit in the world', (s) => !!s.gz?.robot, world, model);
requireStep(over, 'the bridge', topic('/scan'), world, put);
for (const { cmds } of samples.groups.find((g) => g.t === 'Gazebo').recipes)
  for (const c of cmds.slice(1))
    if (![model, put, over].includes(c)) c.needs = [cmds[0] === world ? put : cmds[0]];
for (const { cmds } of samples.groups.flatMap((g) => g.recipes)) {
  const [a, b, c, d] = cmds;
  if (a === turtle && b.c.includes('teleop')) b.needs = [turtle];
  if (b === map) d.needs = [robot, map];
  if (a.c.includes('kit_navigation')) a.needs = [robot];
  if (a.c.includes('kit_arm ')) {
    requireStep(
      a,
      'the arm',
      (s) => !!s.graph.services.get('/controller_manager/list_controllers')?.servers.size,
    );
    requireStep(
      b,
      'the arm controllers',
      (s) => !!s.graph.actions.get('/arm_controller/follow_joint_trajectory')?.servers.size,
      a,
    );
    c.needs = [a, b];
  }
  if (a.c.includes('kit_physics')) {
    requireStep(a, 'the balancing robot', topic('/imu'));
    b.needs = c.needs = [a];
  }
  if (a.c.includes('kit_reach ')) {
    requireStep(a, 'the arm model', topic('/tf'));
    b.needs = [a];
  }
  if (a.c.startsWith('mkdir')) {
    const github = a.c.includes('git clone');
    const pkg = cmds.at(-1).c.split(' ')[2];
    const make = github ? a : b;
    const build = github ? b : c;
    const source = (s) =>
      s.fs.isFile(s.fs.abs('ros2_ws/src/' + (github ? 'examples/rclpy/' : pkg + '/') + 'package.xml')) ||
      (github && s.fs.isDir(s.fs.abs('ros2_ws/src/examples')));
    if (!github)
      requireStep(a, 'a workspace', (s, t) => t?.shell.cwd === s.fs.abs('ros2_ws/src') || source(s));
    requireStep(make, github ? 'the GitHub examples' : 'a package', source, ...(github ? [] : [a]));
    requireStep(
      build,
      'a built and sourced package',
      (s, t) => !!t?.shell.env.AMENT_PREFIX_PATH?.split(':').includes(s.fs.abs('ros2_ws/install/' + pkg)),
      make,
    );
    cmds.at(-1).needs = [build];
  }
  if (a.c.startsWith('ros2 bag record')) {
    a.needs = [{ ...turtle, ready: (s) => sending(s, '/scan') || sending(s, '/turtle1/pose') }];
    b.record = a;
  }
}
export function missingSteps(step, sys, terms) {
  const missing = new Set();
  function visit(x) {
    if (x.ready(sys, terms[x.t - 1])) return;
    for (const dep of x.needs || []) visit(dep);
    missing.add(x);
  }
  for (const dep of step.needs || []) visit(dep);
  return [...missing];
}
samples.missingSteps = missingSteps;
export default samples;
