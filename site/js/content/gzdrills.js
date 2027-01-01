// Broken robots in Gazebo: the faults that stop people between the simulator and ROS 2. Each one was tried
// on the real Gazebo, too (tests/real/gazebo.py). The learner repairs ordinary files in ~/gz.
import { BRIDGE, KIT_WORLDS, KIT_XACRO } from '../sim/gz/files.js';
import { near } from './kit.js';

const LAUNCH = `<launch>
  <!-- 1. Gazebo with the world. -r starts at once -->
  <include file="$(find-pkg-share ros_gz_sim)/launch/gz_sim.launch.py">
    <arg name="gz_args" value="-r $(dirname)/world.sdf"/>
  </include>
  <!-- 2. the model of the robot, for everybody -->
  <node pkg="robot_state_publisher" exec="robot_state_publisher">
    <param name="robot_description" value="$(command 'xacro $(dirname)/kit.urdf.xacro')" type="str"/>
    <param name="use_sim_time" value="true"/>
  </node>
  <!-- 3. the robot, put into the world -->
  <node pkg="ros_gz_sim" exec="create" output="screen" args="-name kit -topic robot_description -z 0.01"/>
  <!-- 4. the bridge between Gazebo and ROS 2 -->
  <node pkg="ros_gz_bridge" exec="parameter_bridge" output="screen">
    <param name="config_file" value="$(dirname)/bridge.yaml"/>
  </node>
</launch>
`;
const START = 'ros2 launch ~/gz/sim.launch.xml';
const go = (x = 0.3, z = 0) =>
  `ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: ${x}}, angular: {z: ${z}}}"`;
const kit = (s) => s.sys.gz?.robot || null;
const odom = (s) => kit(s)?.systems.find((x) => x.odom)?.odom;
const gz = (s, t) => [...(s.sys.gz?.net.topics.get(t)?.pubs || [])].length > 0;
const flows = (s, t) => s.pubs(t).some((p) => p.node.name === 'ros_gz_bridge') && s.rate(t) > 2;
/** Kit has gone so far since everything is right. What it did before does not count. */
const gone = (right, far = 0.5) => ({
  ok: (s) => {
    const b = kit(s);
    if (!b || !right(s)) {
      s.s.from = null;
      return false;
    }
    if (s.s.who !== b) [s.s.who, s.s.from] = [b, null];
    s.s.from ??= b.dist;
    return b.dist - s.s.from >= far;
  },
});
const hears = (s) => s.subs('/cmd_vel').some((e) => e.node.name === 'ros_gz_bridge');
/** Changes a text, and is angry when there is nothing to change. */
const swap = (from, to) => (t) => {
  const out = t.replace(from, to);
  if (out === t) throw new Error(`nothing to change: ${from}`);
  return out;
};
const entry = (topic) => new RegExp(`- ros_topic_name: ${topic}\\n(?:  .*\\n)+`);
const textOf = (topic) => entry(topic).exec(BRIDGE)[0];

/**
 * A drill: files with one fault, and Gazebo in terminal 1. \`drive\` is sent once when everything runs, so
 * that there is something to see.
 */
const fault = ({ sdf, xacro, bridge, launch, world = 'arena', more, ready, ...d }) => ({
  terms: 2,
  views: ['robot', 'files'],
  tabs: ['robot', 'files', 'graph', 'frames', 'log'],
  async setup(s) {
    const files = {
      'world.sdf': [KIT_WORLDS[`${world}.sdf`], sdf],
      'kit.urdf.xacro': [KIT_XACRO, xacro],
      'bridge.yaml': [BRIDGE, bridge],
      'sim.launch.xml': [LAUNCH, launch],
    };
    for (const [f, [text, change]] of Object.entries(files))
      s.write(`~/gz/${f}`, change ? change(text) : text);
    await more?.(s);
  },
  async ready(s) {
    s.sys.ttys[0].submit(START);
    await s.sys.sched.run(4500);
    await ready?.(s);
  },
  ...d,
});
/** The way to repair a file and to start again. */
const mend = (file, from, to) => [
  { edit: `~/gz/${file}`, from, to },
  { stop: 1 },
  { t: 1, c: START },
  { wait: 5000 },
];
const AGAIN = `Change the file, stop Gazebo in terminal 1 with Ctrl+C, and start it again: ${START}`;

export const GZ_KINDS = {
  unbridged: {
    area: 'Gazebo',
    title: 'Gazebo sees it, ROS does not',
    make(r) {
      const [topic, type, what] = r.pick([
        ['/scan', 'LaserScan', 'The scan'],
        ['/imu', 'IMU', 'The IMU'],
        ['/odom', 'Odometry', 'The odometry'],
      ]);
      return fault({
        report: `**${what} is missing.** Gazebo runs, Kit stands in the arena, and all sensors are in its model. \`ros2 topic list\` does not show \`${topic}\`.`,
        goals: [`\`${topic}\` arrives in ROS 2`, 'Kit has driven half a metre since then'],
        bridge: swap(entry(topic), ''),
        checks: [{ ok: (s) => flows(s, topic) }, gone((s) => flows(s, topic))],
        hints: [
          'Gazebo and ROS 2 each have topics of their own. Compare gz topic -l with ros2 topic list.',
          `Gazebo has ${topic}. So somebody has to carry it over. What does ~/gz/bridge.yaml say?`,
          `Add a part for ${topic}: direction GZ_TO_ROS and the type gz.msgs.${type}. ${AGAIN}`,
        ],
        seq: [
          ...mend('bridge.yaml', '# What crosses', `${textOf(topic)}# What crosses`),
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief: `Gazebo has a network of its own. \`${topic}\` was there all the time, as \`gz.msgs.${type}\`, but no line in \`bridge.yaml\` carried it over. First look at \`gz topic -l\`, then at \`ros2 topic list\`. What is only in the first list needs a bridge.`,
      });
    },
  },
  arrow: {
    area: 'Gazebo',
    title: 'A bridge in the wrong direction',
    make(r) {
      const drive = r.chance ? r.chance(0.5) : r() < 0.5;
      const [topic, good, bad] = drive
        ? ['/cmd_vel', 'ROS_TO_GZ', 'GZ_TO_ROS']
        : ['/scan', 'GZ_TO_ROS', 'ROS_TO_GZ'];
      const right = (s) => (drive ? hears(s) : flows(s, '/scan'));
      return fault({
        report: drive
          ? '**Kit does not move.** You send commands to `/cmd_vel`, and nothing happens in Gazebo. There is no error, and `ros2 topic list` shows the topic.'
          : '**The scan stays empty.** `ros2 topic list` shows `/scan`, but `ros2 topic echo /scan` prints nothing at all. There is no error.',
        goals: [
          drive ? 'Commands cross from ROS 2 to Gazebo' : 'The scan crosses from Gazebo to ROS 2',
          'Kit has driven half a metre since then',
        ],
        bridge: (t) => t.replace(entry(topic), (e) => swap(good, bad)(e)),
        checks: [{ ok: right }, gone(right)],
        hints: [
          `Who sends ${topic}, and who listens? ros2 topic info ${topic} counts both.`,
          `${drive ? 'The bridge should listen here, and it sends' : 'The bridge should send here, and it listens'}. Look at the direction in ~/gz/bridge.yaml.`,
          `${topic} needs ${good}. ${AGAIN}`,
        ],
        seq: [
          ...mend('bridge.yaml', textOf(topic).replace(good, bad), textOf(topic)),
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief: `\`${topic}\` was bridged as \`${bad}\`. The topic exists then on both sides, and both ends wait for each other. Sensors go \`GZ_TO_ROS\`, on the command line \`[\`. Commands go \`ROS_TO_GZ\`, that is \`]\`. The flat side of the bracket is where the data goes: \`[\` into ROS 2, \`]\` into Gazebo.`,
      });
    },
  },
  longname: {
    area: 'Gazebo',
    title: 'The name nobody asked for',
    make() {
      const right = (s) =>
        hears(s) &&
        !!kit(s) &&
        [...(s.sys.gz.net.topics.get(kit(s).systems[0].topic)?.pubs || [])].some((e) => e.type === 'Twist');
      return fault({
        report:
          '**Kit ignores every command.** The bridge carries `/cmd_vel` from ROS 2 to Gazebo, in the right direction and with the right types. Somebody has tidied up the robot model last week.',
        goals: [
          'The bridge and the motors use the same topic in Gazebo',
          'Kit has driven half a metre since then',
        ],
        xacro: swap('      <topic>cmd_vel</topic>\n', ''),
        checks: [{ ok: right }, gone(right)],
        hints: [
          'In Gazebo, somebody sends /cmd_vel. Does anybody listen? gz topic -i -t /cmd_vel',
          'gz topic -l shows another topic that ends with cmd_vel. The drive plugin listens there.',
          `Either give the plugin <topic>cmd_vel</topic> in ~/gz/kit.urdf.xacro, or write gz_topic_name: /model/kit/cmd_vel in ~/gz/bridge.yaml. ${AGAIN}`,
        ],
        seq: [
          ...mend('bridge.yaml', 'gz_topic_name: /cmd_vel', 'gz_topic_name: /model/kit/cmd_vel'),
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief:
          'Without a `<topic>`, the drive plugin takes the long name `/model/kit/cmd_vel`. With several robots in one world that is what you want. The bridge can translate names: `ros_topic_name` and `gz_topic_name` do not have to be the same.',
      });
    },
  },
  frozen: {
    area: 'Gazebo',
    title: 'The world stands still',
    make() {
      const runs = (s) => !!s.sys.gz && !s.sys.gz.paused && s.sys.gz.now > 300;
      return fault({
        report:
          '**All sensors are silent.** Kit stands in the arena, the bridge runs, and `ros2 topic list` shows every topic. But `ros2 topic hz /scan` prints nothing, and Kit does not obey either.',
        goals: ['Time passes in Gazebo', 'The scan arrives in ROS 2', 'Kit has driven half a metre'],
        launch: swap('-r $(dirname)', '$(dirname)'),
        checks: [{ ok: runs }, { ok: (s) => runs(s) && flows(s, '/scan') }, gone(runs)],
        hints: [
          'What time is it in Gazebo? Ask twice: gz topic -e -t /stats -n 1',
          'It says paused: true. Gazebo waits for somebody to press play.',
          'Press play above the 3D view. Or send pause: false to the service /world/arena/control, or write -r into gz_args in ~/gz/sim.launch.xml.',
        ],
        seq: [
          {
            t: 2,
            c: "gz service -s /world/arena/control --reqtype gz.msgs.WorldControl --reptype gz.msgs.Boolean --timeout 3000 --req 'pause: false'",
          },
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief:
          'Gazebo starts paused. No time passes, so no sensor measures and no motor turns, and nobody reports an error. `gz sim -r world.sdf` runs at once. With a launch file, write it into `gz_args`.',
      });
    },
  },
  noclock: {
    area: 'Gazebo',
    title: 'A program without a clock',
    make(r) {
      const sec = r.pick(['0.5', '1.0']);
      const ticks = (s) => s.pubs('/clock').some((p) => p.node.name === 'ros_gz_bridge' && p.count > 5);
      return {
        ...fault({
          report:
            '**The patrol does not begin.** `patrol.py` in terminal 2 has started, and `ros2 node list` shows it. Its timer should send a command again and again. Nothing comes, and there is no error.',
          goals: ['The time of Gazebo arrives in ROS 2', 'Kit has driven half a metre on its patrol'],
          bridge: swap(entry('/clock'), ''),
          more: (s) =>
            s.write(
              '~/gz/patrol.py',
              `import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node


class Patrol(Node):
    def __init__(self):
        super().__init__('patrol')
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_timer(${sec}, self.tick)
        self.get_logger().info('Ready for the patrol')

    def tick(self):
        msg = Twist()
        msg.linear.x = 0.2
        msg.angular.z = 0.4
        self.pub.publish(msg)
        self.get_logger().info('On my way', throttle_duration_sec=2.0)


rclpy.init()
rclpy.spin(Patrol())
`,
            ),
          ready: async (s) => {
            s.sys.ttys[1].submit('python3 ~/gz/patrol.py --ros-args -p use_sim_time:=true');
            await s.sys.sched.run(2500);
          },
          checks: [{ ok: ticks }, gone((s) => ticks(s) && !!s.node('/patrol'))],
          hints: [
            'The program uses simulated time: ros2 param get /patrol use_sim_time. Where does it get that time from?',
            'From the topic /clock. Who sends it? ros2 topic info /clock',
            `Nobody does. Add /clock to ~/gz/bridge.yaml: rosgraph_msgs/msg/Clock, gz.msgs.Clock, GZ_TO_ROS. ${AGAIN}`,
          ],
          seq: [
            ...mend('bridge.yaml', '# What crosses', `${textOf('/clock')}# What crosses`),
            { wait: 4000 },
          ],
          debrief:
            'With `use_sim_time`, a node lives in the time of the simulator, and that time comes on `/clock`. Without it, the time stays at zero, and no timer ever rings. `/clock` is the first line of every bridge.',
        }),
        py: true,
        terms: 3,
      };
    },
  },
  gzframe: {
    area: 'Gazebo',
    title: 'A frame called kit/base_footprint/lidar',
    make() {
      const home = (s) => {
        const f = s.s.scan?.header.frame_id;
        return !!f && !!s.look('odom', f);
      };
      return fault({
        report:
          '**SLAM does not draw a map.** The scan arrives in ROS 2, ten times per second. The frames are complete, too. SLAM in terminal 2 throws every scan away.',
        goals: ['The frame of the scan is part of the tree', 'A map is being published'],
        views: ['robot', 'frames'],
        stage: { layers: { scan: true, map: true } },
        xacro: swap('      <gz_frame_id>base_scan</gz_frame_id>\n', ''),
        more: (s) =>
          s.g.tap('/scan', (m) => {
            s.s.scan = m;
          }),
        ready: async (s) => {
          s.sys.ttys[1].submit('ros2 launch slam_toolbox online_async_launch.py');
          await s.sys.sched.run(2000);
        },
        terms: 3,
        checks: [{ ok: home }, { ok: (s) => home(s) && s.pubs('/map').some((p) => p.count > 0) }],
        hints: [
          'Which frame does the scan name? ros2 topic echo /scan --once --field header.frame_id',
          'It says kit/base_footprint/lidar. Gazebo makes this name from robot, link and sensor. The tree knows only base_scan.',
          `Write <gz_frame_id>base_scan</gz_frame_id> into the sensor in ~/gz/kit.urdf.xacro, or frame_id: base_scan into the part for /scan in ~/gz/bridge.yaml. ${AGAIN}`,
        ],
        seq: [
          ...mend(
            'kit.urdf.xacro',
            '<topic>scan</topic>\n',
            '<topic>scan</topic>\n      <gz_frame_id>base_scan</gz_frame_id>\n',
          ),
          { stop: 2 },
          { t: 2, c: 'ros2 launch slam_toolbox online_async_launch.py' },
          { wait: 4000 },
        ],
        debrief:
          'Gazebo joins all parts that cannot move. So the lidar sits on `base_footprint` for it, and its frame gets the name `kit/base_footprint/lidar`. `gz_frame_id` in the sensor puts that right. The warning "not defined in SDF" that it brings along is harmless.',
      });
    },
  },
  capital: {
    area: 'Gazebo',
    title: 'One letter in the bridge',
    make(r) {
      const [topic, good, bad] = r.pick([
        ['/scan', 'gz.msgs.LaserScan', 'gz.msgs.Laserscan'],
        ['/imu', 'gz.msgs.IMU', 'gz.msgs.Imu'],
        ['/scan', 'sensor_msgs/msg/LaserScan', 'sensor_msgs/LaserScan'],
        ['/odom', 'gz.msgs.Odometry', 'gz.msgs.Odom'],
        ['/tf', 'gz.msgs.Pose_V', 'gz.msgs.TFMessage'],
      ]);
      const was = textOf(topic);
      return fault({
        report: `**\`${topic}\` is not there.** The bridge runs, and the other topics cross it without trouble. \`bridge.yaml\` has a part for \`${topic}\`, in the right direction.`,
        goals: [`\`${topic}\` arrives in ROS 2`, 'Kit has driven half a metre since then'],
        bridge: swap(was, was.replace(good, bad)),
        checks: [{ ok: (s) => flows(s, topic) }, gone((s) => flows(s, topic))],
        hints: [
          'Read what the bridge said when it started. Scroll up in terminal 1, and look for WARN.',
          `"No template specialization for the pair" means that it does not know these two types together. gz topic -i -t ${topic} names the type in Gazebo.`,
          `It has to be ${good}, not ${bad}. ${AGAIN}`,
        ],
        seq: [...mend('bridge.yaml', was.replace(good, bad), was), { t: 2, c: go() }, { wait: 2500 }],
        debrief: `\`${bad}\` does not exist. The bridge said so in one yellow line, between many others, and went on with the rest. The Gazebo names are not the ROS 2 names: \`IMU\` and not \`Imu\`, \`Pose_V\` for \`/tf\`, \`Model\` for \`/joint_states\`. \`gz topic -i -t ${topic}\` tells you the right one.`,
      });
    },
  },
  mirror: {
    area: 'Gazebo',
    title: 'Left is right',
    make() {
      const right = (s) => {
        const d = kit(s)?.systems.find((x) => x.wheels);
        return !!d && d.wheels.every(Boolean) && d.wheels[0].y > 0 && d.wheels[1].y < 0;
      };
      return fault({
        report:
          '**Kit turns the wrong way.** Forward is fine. But a command to turn left turns it right, and `/odom` believes that it turned left. The map in the head of Kit is a mirror of the world.',
        goals: ['The plugin knows which wheel is left', 'Kit turns left when you say left'],
        xacro: (t) =>
          t
            .replace('<left_joint>wheel_left_joint', '<left_joint>wheel_right_joint')
            .replace('<right_joint>wheel_right_joint', '<right_joint>wheel_left_joint'),
        ready: async (s) => {
          s.sys.ttys[1].submit(go(0, 0.6));
          await s.sys.sched.run(1500);
        },
        checks: [
          { ok: right },
          { ok: (s) => right(s) && kit(s).turn > 0.1 && near(odom(s).w, kit(s).turn, 0.1) },
        ],
        hints: [
          'In ROS 2, a positive angular.z turns to the left. The command is right. So who mixes it up?',
          'The drive plugin turns two joints. Which one does it call left? Look at ~/gz/kit.urdf.xacro, near DiffDrive.',
          `left_joint and right_joint are swapped. ${AGAIN}`,
        ],
        seq: [
          {
            edit: '~/gz/kit.urdf.xacro',
            from: '<left_joint>wheel_right_joint',
            to: '<left_joint>wheel_left_joint',
          },
          ...mend('kit.urdf.xacro', '<right_joint>wheel_left_joint', '<right_joint>wheel_right_joint'),
          { t: 2, c: go(0, 0.6) },
          { wait: 1500 },
        ],
        debrief:
          'The plugin believed that the right wheel was the left one. Odometry counts the same swapped wheels, so the two mistakes hide each other: on `/odom` everything looks right. Compare with something from outside, such as `gz model -m kit -p`, or the lidar.',
      });
    },
  },
  rim: {
    area: 'Gazebo',
    title: 'Faster on paper',
    make(r) {
      const bad = r.pick([0.1, 0.08, 0.025, 0.035]);
      const d = (s) => kit(s)?.systems.find((x) => x.wheels);
      const right = (s) => !!d(s) && near(d(s).radius, 0.05, 0.0011);
      const k = (0.05 / bad).toFixed(2);
      return fault({
        report: `**Kit drives ${bad > 0.05 ? 'too slowly' : 'too fast'}.** You ask for 0.2 m/s. \`/odom\` says 0.2 m/s, too. But in the arena, Kit makes ${(0.01 / bad).toFixed(2)} metres in every second.`,
        goals: ['The plugin knows the real wheels', 'Kit has driven half a metre since then'],
        xacro: swap('<wheel_radius>${wheel_radius}<', `<wheel_radius>${bad}<`),
        ready: async (s) => {
          s.sys.ttys[1].submit(go(0.2, 0.3));
          await s.sys.sched.run(1500);
        },
        checks: [{ ok: right }, gone(right)],
        hints: [
          'The plugin turns the wheels. How fast a wheel has to turn for 0.2 m/s depends on its size.',
          'Compare two numbers in ~/gz/kit.urdf.xacro: the radius of the wheels at the top, and the one in the drive plugin.',
          `The wheels have 0.05 m. The plugin says ${bad}. ${AGAIN}`,
        ],
        seq: [
          ...mend('kit.urdf.xacro', `<wheel_radius>${bad}<`, '<wheel_radius>0.05<'),
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief: `The wheels of the model have a radius of 5 cm, and the plugin calculated with ${bad} m. Every speed was wrong by the factor ${k}, and the odometry as well, because it uses the same number. Name a size once, as a property, and use it everywhere.`,
      });
    },
  },
  blind: {
    area: 'Gazebo',
    title: 'Nearest obstacle: -inf',
    make(r) {
      const bad = r.pick(['0.9', '1.0', '1.2']);
      const lidar = (s) => kit(s)?.sensors.find((x) => x.kind === 'gpu_lidar');
      return fault({
        report:
          '**Kit does not see the crate in front of it.** The monitor in terminal 2 says `Nearest obstacle: -inf m`. Farther things are measured well.',
        goals: ['The lidar also measures what is near', 'The monitor reports the crate'],
        xacro: swap('<min>0.12</min>', `<min>${bad}</min>`),
        sdf: swap('<pose>1.6 0 0.25 0 0 0</pose>', '<pose>0.8 0 0.25 0 0 0</pose>'),
        terms: 3,
        more: (s) => {
          s.g.tap('/nearest', (m) => {
            s.s.nearest = m.data;
          });
        },
        ready: async (s) => {
          s.sys.ttys[1].submit(
            'ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort',
          );
          await s.sys.sched.run(600);
          await s.background('ros2 lifecycle set /obstacle_monitor configure');
          await s.background('ros2 lifecycle set /obstacle_monitor activate');
        },
        checks: [
          { ok: (s) => !!lidar(s) && lidar(s).near <= 0.3 },
          { ok: (s) => !!lidar(s) && lidar(s).near <= 0.3 && s.s.nearest > 0.3 && s.s.nearest < 0.7 },
        ],
        hints: [
          'What does the scan say about itself? ros2 topic echo /scan --once --no-arr',
          `range_min is ${bad}. Everything nearer comes as -inf, and the smallest number of all wins.`,
          `The crate is half a metre away. Put <min> in the lidar back to 0.12 in ~/gz/kit.urdf.xacro. ${AGAIN}`,
        ],
        seq: [...mend('kit.urdf.xacro', `<min>${bad}</min>`, '<min>0.12</min>'), { wait: 2000 }],
        debrief:
          'Every lidar has a blind zone. In Gazebo you set it yourself, with `<min>`, and what is nearer is reported as `-inf`. A program that only takes the smallest number then believes in a wall inside the robot. Throw away everything below `range_min` and above `range_max`, always.',
      });
    },
  },
  nosense: {
    area: 'Gazebo',
    title: 'A lidar that was never switched on',
    make() {
      const PLUG = /    <plugin filename="gz-sim-sensors-system"[\s\S]*?<\/plugin>\n/;
      const was = PLUG.exec(KIT_WORLDS['arena.sdf'])[0];
      return fault({
        report:
          '**There is no scan.** Not in ROS 2, and not even in Gazebo: `gz topic -l` has no `/scan`. The lidar is in the robot model, and the same model worked in another world yesterday.',
        goals: ['Gazebo offers `/scan`', 'The scan arrives in ROS 2'],
        sdf: swap(PLUG, ''),
        checks: [{ ok: (s) => gz(s, '/scan') }, { ok: (s) => flows(s, '/scan') }],
        hints: [
          'The robot is the same, the world is not. What does a world have to bring along?',
          'Systems do the work in Gazebo: one for physics, one for sensors … Look at the plugins at the top of ~/gz/world.sdf.',
          `gz-sim-sensors-system is missing. Write into the world: <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors"><render_engine>ogre2</render_engine></plugin> ${AGAIN}`,
        ],
        seq: [
          ...mend(
            'world.sdf',
            '    <plugin filename="gz-sim-imu-system"',
            `${was}    <plugin filename="gz-sim-imu-system"`,
          ),
        ],
        debrief:
          'A sensor in the model is only a wish. The system `gz-sim-sensors-system` in the world fulfils it for lidars and cameras, `gz-sim-imu-system` for the IMU. Without them, Gazebo does not say a word. The world `empty.sdf` that comes with it does not have them.',
      });
    },
  },
  twice: {
    area: 'Gazebo',
    title: 'Created, and not there',
    make(r) {
      const [thing, size] = r.pick([
        ['statue', '0.3 0.3 0.6'],
        ['parcel', '0.4 0.3 0.3'],
      ]);
      const ok = (s) => !!kit(s);
      return fault({
        report: `**No robot.** \`create\` says "Entity creation successful". But there is only a ${thing} in the arena, and no Kit. You tried it three times, and it was successful three times.`,
        goals: ['A robot with wheels is in the world', 'It has driven half a metre'],
        sdf: swap(
          '  </world>',
          `    <model name="kit">\n      <static>true</static>\n      <pose>-1 -0.3 0.3 0 0 0</pose>\n      <link name="link">\n        <collision name="collision"><geometry><box><size>${size}</size></box></geometry></collision>\n        <visual name="visual"><geometry><box><size>${size}</size></box></geometry></visual>\n      </link>\n    </model>\n  </world>`,
        ),
        launch: swap('-r $(dirname)', '-r -v 2 $(dirname)'),
        checks: [{ ok }, gone(ok)],
        hints: [
          'create only tells you that Gazebo has received the wish. What does Gazebo itself say? Look for [gazebo-1] in terminal 1.',
          `gz model --list: there is a kit already. It is the ${thing}.`,
          `Two models cannot have the same name. Call the ${thing} something else in ~/gz/world.sdf and start again. Or take it away, and run create once more.`,
        ],
        seq: [
          { t: 2, c: 'ros2 run ros_gz_sim remove --ros-args -p entity_name:=kit' },
          { t: 2, c: 'ros2 run ros_gz_sim create -name kit -topic robot_description -z 0.01' },
          { wait: 800 },
          { t: 2, c: go() },
          { wait: 2500 },
        ],
        debrief: `A ${thing} had the name \`kit\`, and names are unique in a world. Gazebo refused, in its own terminal and only as a warning, so you need \`-v 2\` to see it. \`create\` cannot know that. Trust \`gz model --list\`. With \`-allow_renaming\`, the robot would have become \`kit_0\`.`,
      });
    },
  },
  worldname: {
    area: 'Gazebo',
    title: 'Waiting for a service',
    make(r) {
      const bad = r.pick(['empty', 'default', 'my_world']);
      const ok = (s) => !!kit(s);
      return fault({
        report:
          '**The arena stays empty.** Gazebo runs, the bridge runs, the model is published. The program that should put Kit into the world waits for a service, and waits.',
        goals: ['Kit is in the world', 'Kit has driven half a metre'],
        launch: swap('args="-name kit', `args="-world ${bad} -name kit`),
        checks: [{ ok }, gone(ok)],
        hints: [
          'Which service does it wait for? Read the line of [create-3] again, every word.',
          `/world/${bad}/create. gz service -l shows how the world is really called.`,
          `The world has the name arena. Take -world ${bad} out of ~/gz/sim.launch.xml, or write arena. ${AGAIN}`,
        ],
        seq: [...mend('sim.launch.xml', `-world ${bad} `, ''), { t: 2, c: go() }, { wait: 2500 }],
        debrief: `All services of a world carry its name: \`/world/arena/create\`. The name is the one inside the file, in \`<world name="arena">\`, and not the name of the file. Without \`-world\`, \`create\` asks Gazebo for it.`,
      });
    },
  },
  classic: {
    area: 'Gazebo',
    title: 'From an old tutorial',
    make() {
      const good = 'filename="gz-sim-diff-drive-system" name="gz::sim::systems::DiffDrive"';
      const bad = 'filename="libgazebo_ros_diff_drive.so" name="diff_drive"';
      const ok = (s) => !!kit(s);
      return fault({
        report:
          '**Kit has no motors.** It stands in the arena, and the lidar measures. But it does not obey, and there is no `/odom`. The lines for the drive come from a tutorial of 2021.',
        goals: ['The drive plugin is loaded', 'Kit has driven half a metre'],
        xacro: swap(good, bad),
        checks: [{ ok }, gone(ok)],
        hints: [
          'What did Gazebo say when Kit was put into the world? Look for [gazebo-1] and error in terminal 1.',
          'libgazebo_ros_... belongs to Gazebo Classic, which ended in January 2025. Today’s Gazebo has other names.',
          `In ~/gz/kit.urdf.xacro it has to be: <plugin ${good}>. ${AGAIN}`,
        ],
        seq: [...mend('kit.urdf.xacro', bad, good), { t: 2, c: go() }, { wait: 2500 }],
        debrief:
          'Plugins with names like `libgazebo_ros_...` are for the old Gazebo Classic. The new one has `gz-sim-...-system`, and tutorials from the years between say `ignition-gazebo-...`. Look at the date of a tutorial before you copy from it.',
      });
    },
  },
  twoclocks: {
    area: 'Gazebo',
    title: 'Time jumps back',
    make(r) {
      const n = r.pick(['old_recording', 'test_clock', 'replay']);
      const at = r.pick([3, 5, 8]);
      const one = (s) => s.pubs('/clock').length === 1 && flows(s, '/clock');
      return fault({
        report:
          '**The time of the robot jumps.** Forward, back, forward again. Programs with simulated time lose their frames, and everything that waits for a moment waits for ever. Gazebo itself runs evenly.',
        goals: ['Only one node sends the time', 'Kit has driven half a metre since then'],
        views: ['robot', 'graph'],
        ready: (s) =>
          s.background(
            `ros2 topic pub -r 20 -p 0 -n ${n} /clock rosgraph_msgs/msg/Clock "{clock: {sec: ${at}}}"`,
          ),
        checks: [{ ok: one }, gone(one)],
        hints: [
          'Look at the time yourself: ros2 topic echo /clock --field clock.sec',
          'Two different times come in turn. ros2 topic info /clock --verbose names everybody who sends them.',
          `${n} sends the time, too. Stop it: pkill -f ${n}`,
        ],
        seq: [{ t: 2, c: `pkill -f ${n}` }, { t: 2, c: go() }, { wait: 3500 }],
        debrief: `\`${n}\` also published \`/clock\`, always with second ${at}. Every node with \`use_sim_time\` believes the last message. So there must be one clock only: one simulator, or one \`ros2 bag play --clock\`, and never both.`,
      });
    },
  },
};
