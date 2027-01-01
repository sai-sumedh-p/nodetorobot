// Fault drills: broken robots made to order. Every kind draws its details
// from a seed, so the same fault never looks quite the same twice. The broken
// workspaces, a family of their own, are in workspaces.js.
import { rng } from '../engine/util.js';
import { NAV2_PARAMS } from '../sim/nav2.js';
import { CONTROLLERS } from '../sim/control.js';
import { scanError } from './d.js';
import { near } from './kit.js';
import { WORKSPACES, WORKSPACE_IDS, workspace } from './workspaces.js';
import { GZ_KINDS } from './gzdrills.js';

const TW = 'geometry_msgs/msg/Twist';
const robot = async (s, world = 'room') => {
  const { Robot } = await import('../sim/robot.js');
  return new Robot(s.sys, { world });
};
const first = async (s, line, ms = 500, i = 0) => {
  s.sys.ttys[i].submit(line);
  await s.sys.sched.run(ms);
};
const watch = (s) => {
  s.g.tap('/scan', (m) => {
    s.s.scan = m;
  });
};
const TOP = { camera: { overview: true, pitch: 1.25 } };

// k: { area, title, make(r) -> level definition }
export const KINDS = {
  names: {
    area: 'Topics',
    title: 'Commands go nowhere',
    make(r) {
      const to = r.pick(['/base/cmd_vel', '/motors/cmd', '/drive/cmd_vel', '/kit/velocity']);
      return {
        report: `**Kit ignores the keyboard.** The keyboard node in terminal 1 is running, and so is the motor driver. Nobody touched the hardware.`,
        goals: ['The keyboard node reaches the motor driver', 'Kit has moved half a metre'],
        terms: 2,
        views: ['robot', 'graph'],
        async setup(s) {
          await robot(s);
          await s.background(`ros2 run kit_bringup base_driver --ros-args -r cmd_vel:=${to}`);
        },
        ready: (s) => first(s, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'),
        checks: [
          {
            ok: (s) =>
              [...(s.node('/base_driver')?.subs || [])].some(
                (e) => e.type === TW && [...e.matched].some((p) => /teleop/.test(p.node.name)),
              ),
          },
          { ok: (s) => s.robot.dist >= 0.5 },
        ],
        hints: [
          'Which topic does /base_driver subscribe to? Which one does the keyboard node publish on?',
          `The driver listens to ${to}. Restart the keyboard node with a remap.`,
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: `ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -r cmd_vel:=${to}` },
          ...Array.from({ length: 5 }, () => [{ t: 1, keys: ['i'] }, { wait: 450 }]).flat(),
        ],
        debrief: `The driver listened to \`${to}\`, the keyboard published on \`/cmd_vel\`. A topic without a listener is not an error, so nobody complained. \`ros2 topic info\` with a count of zero gives it away.`,
      };
    },
  },
  rival: {
    area: 'Topics',
    title: 'Kit twitches, then stops',
    make(r) {
      const n = r.pick(['parking_brake', 'idle_behaviour', 'charging_hold', 'old_teleop']);
      const hz = r.pick([20, 30, 40]);
      return {
        report:
          '**Kit twitches but does not drive.** Commands arrive: you can see it jerk. A moment later it stands still again.',
        goals: ['Only one node sends drive commands', 'Kit has moved half a metre'],
        terms: 2,
        views: ['robot', 'graph'],
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup base_driver');
          await s.background(`ros2 topic pub -r ${hz} -p 0 -n ${n} /cmd_vel ${TW} "{}"`);
        },
        ready: (s) => first(s, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'),
        checks: [
          { ok: (s) => !s.node(`/${n}`) && !!s.node('/base_driver') },
          { ok: (s) => !s.node(`/${n}`) && s.robot.dist >= 0.5 },
        ],
        hints: [
          'How many publishers does /cmd_vel have? ros2 topic info /cmd_vel --verbose names them.',
          `${n} sends zeros ${hz} times a second. Stop it: pkill -f ${n}`,
        ],
        seq: [
          { t: 2, c: `pkill -f ${n}` },
          ...Array.from({ length: 5 }, () => [{ t: 1, keys: ['i'] }, { wait: 450 }]).flat(),
        ],
        debrief: `\`${n}\` published a zero command ${hz} times a second. ROS has no priorities between publishers: the last message wins. On real robots a multiplexer such as \`twist_mux\` decides who is in charge.`,
      };
    },
  },
  space: {
    area: 'Topics',
    title: 'One robot, too many names',
    make(r) {
      const ns = r.pick(['kit1', 'depot', 'blue', 'fleet']);
      return {
        report: `**The obstacle monitor stays quiet.** Since the fleet got a second robot, every driver runs in a namespace. The monitor in terminal 1 was not told.`,
        goals: ['The monitor hears the lidar', '/nearest or its namespaced twin is published'],
        terms: 2,
        views: ['graph', 'robot'],
        async setup(s) {
          await robot(s);
          await s.background(`ros2 run kit_bringup lidar_driver --ros-args -r __ns:=/${ns}`);
        },
        async ready(s) {
          await first(s, 'ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort');
          await s.background('ros2 lifecycle set /obstacle_monitor configure');
          await s.background('ros2 lifecycle set /obstacle_monitor activate');
        },
        checks: [
          {
            ok: (s) =>
              s
                .nodes(/obstacle_monitor/)
                .some((n) => [...n.subs].some((e) => /scan/.test(e.topic) && e.count > 2 && e.matched.size)),
          },
          { ok: (s) => ['/nearest', `/${ns}/nearest`].some((t) => s.rate(t) > 2) },
        ],
        hints: [
          'Compare ros2 topic list with ros2 node info /obstacle_monitor.',
          `The lidar publishes on /${ns}/scan. Start the monitor in the same namespace: --ros-args -r __ns:=/${ns} -p reliability:=best_effort`,
          'It is a lifecycle node: configure and activate it again after a restart.',
        ],
        seq: [
          { stop: 1 },
          {
            t: 1,
            c: `ros2 run kit_bringup obstacle_monitor --ros-args -r __ns:=/${ns} -p reliability:=best_effort`,
          },
          { t: 2, c: `ros2 lifecycle set /${ns}/obstacle_monitor configure` },
          { t: 2, c: `ros2 lifecycle set /${ns}/obstacle_monitor activate` },
          { wait: 1200 },
        ],
        debrief: `The lidar moved to \`/${ns}/scan\`, the monitor still listened to \`/scan\`. Names that start without a slash follow the namespace, so starting the monitor in \`/${ns}\` moves all its topics at once.`,
      };
    },
  },
  limit: {
    area: 'Parameters',
    title: 'Kit crawls',
    make(r) {
      const max = r.pick([0.35, 0.4, 0.45, 0.5]);
      const bad = Number((max / 10).toFixed(3));
      return {
        report: `**Kit takes an hour for one round.** It drives, but far too slowly. The limit in this hall is ${max} m/s, and Kit should make use of it.`,
        goals: [
          `The limiter allows ${max} m/s`,
          `Kit has driven faster than ${(max * 0.8).toFixed(2)} m/s`,
          'The value in ~/limits.yaml is right too',
        ],
        terms: 2,
        views: ['robot', 'plot'],
        async setup(s) {
          await robot(s, 'depot');
          s.write(
            '~/limits.yaml',
            `speed_limiter:\n  ros__parameters:\n    max_speed: ${bad}\n    max_turn: 1.5\n`,
          );
          await s.background('ros2 run kit_bringup base_driver');
        },
        ready: (s) => first(s, 'ros2 run kit_bringup speed_limiter --ros-args --params-file limits.yaml'),
        checks: [
          { ok: (s) => near(s.param('/speed_limiter', 'max_speed') ?? 0, max, 0.005) },
          { ok: (s) => Math.abs(s.robot.v) > max * 0.8 && Math.abs(s.robot.v) <= max + 0.02 },
          {
            ok: (s) =>
              near(Number(/max_speed:\s*([\d.]+)/.exec(s.file('~/limits.yaml') || '')?.[1]), max, 0.005),
          },
        ],
        hints: [
          'Who is between the command and the motors? ros2 node info /speed_limiter',
          'Read its limit: ros2 param get /speed_limiter max_speed',
          `Set it to ${max}, test with a fast command on /cmd_vel_raw, then correct ~/limits.yaml.`,
        ],
        seq: [
          { t: 2, c: `ros2 param set /speed_limiter max_speed ${max}` },
          { edit: '~/limits.yaml', from: `max_speed: ${bad}`, to: `max_speed: ${max}` },
          { t: 2, c: `ros2 topic pub -r 10 -t 20 -p 20 /cmd_vel_raw ${TW} "{linear: {x: 1.5}}"` },
          { wait: 1200 },
        ],
        debrief: `\`max_speed\` was ${bad} instead of ${max}: the decimal point had slipped. Changing the running node fixes the symptom, changing the file fixes the next restart.`,
      };
    },
  },
  type: {
    area: 'Parameters',
    title: 'The driver will not start',
    make(r) {
      const v = r.pick([0.4, 0.5, 0.35]);
      return {
        report: `**The speed limiter dies at once.** Someone edited \`~/limits.yaml\` by hand this morning. Since then the program ends right after it starts.`,
        goals: ['The limiter runs with ~/limits.yaml', 'It limits to a sensible speed, below 1 m/s'],
        terms: 2,
        views: ['log', 'files'],
        async setup(s) {
          await robot(s);
          s.write(
            '~/limits.yaml',
            `# Highest speeds, changed today\nspeed_limiter:\n  ros__parameters:\n    max_speed: 1\n    max_turn: 1.5\n`,
          );
        },
        ready: (s) => first(s, 'ros2 run kit_bringup speed_limiter --ros-args --params-file limits.yaml'),
        checks: [
          {
            ok: (s) =>
              !!s.node('/speed_limiter') && s.node('/speed_limiter').proc.argv.includes('--params-file'),
          },
          {
            ok: (s) => {
              const p = s.param('/speed_limiter', 'max_speed');
              return p > 0 && p < 1;
            },
          },
        ],
        hints: [
          'Read the last lines in terminal 1. Which parameter does it complain about?',
          'max_speed is declared as a double. 1 is an integer.',
          `Write a decimal number, such as ${v}, and start it again.`,
        ],
        seq: [
          { edit: '~/limits.yaml', from: 'max_speed: 1\n', to: `max_speed: ${v}\n` },
          { t: 1, c: 'ros2 run kit_bringup speed_limiter --ros-args --params-file limits.yaml' },
        ],
        debrief:
          'The file said `max_speed: 1`. For YAML that is an integer, but the node declared a double, so it refused to start. Write `1.0`, always, even when it looks silly.',
      };
    },
  },
  promise: {
    area: 'QoS',
    title: 'Connected, but silent',
    make() {
      return {
        report:
          '**/nearest is empty.** The lidar publishes, the monitor listens on the same topic and is active. Still, not a single value comes out.',
        goals: ['The monitor receives scans', '/nearest is published'],
        terms: 2,
        views: ['graph', 'log'],
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup lidar_driver');
        },
        async ready(s) {
          await first(s, 'ros2 run kit_bringup obstacle_monitor');
          await s.background('ros2 lifecycle set /obstacle_monitor configure');
          await s.background('ros2 lifecycle set /obstacle_monitor activate');
        },
        checks: [{ ok: (s) => s.flows('/scan', '/obstacle_monitor') }, { ok: (s) => s.rate('/nearest') > 2 }],
        hints: [
          'ros2 topic info /scan --verbose. Compare the reliability of both sides.',
          'The monitor has a parameter for it. It is only read when the node is configured, so restart it with -p reliability:=best_effort',
          'Configure and activate it after the restart.',
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: 'ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort' },
          { t: 2, c: 'ros2 lifecycle set /obstacle_monitor configure' },
          { t: 2, c: 'ros2 lifecycle set /obstacle_monitor activate' },
          { wait: 1200 },
        ],
        debrief:
          'The lidar offers *best effort*, the monitor asked for *reliable*. Publisher and subscriber see each other, `ros2 topic info` counts both, and no message ever crosses. The only trace is one warning in the log.',
      };
    },
  },
  asleep: {
    area: 'Lifecycle',
    title: 'Running, but doing nothing',
    make(r) {
      const cfg = r() < 0.5;
      return {
        report:
          '**The monitor is running and publishes nothing.** No warnings, no errors. A restart did not help.',
        goals: ['The monitor is active', '/nearest is published'],
        terms: 2,
        views: ['graph', 'log'],
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup lidar_driver');
        },
        async ready(s) {
          await first(s, 'ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort');
          if (cfg) await s.background('ros2 lifecycle set /obstacle_monitor configure');
        },
        checks: [
          { ok: (s) => s.node('/obstacle_monitor')?.state === 'active' },
          { ok: (s) => s.rate('/nearest') > 2 },
        ],
        hints: [
          'Is it a lifecycle node? ros2 lifecycle nodes',
          `It is ${cfg ? 'inactive' : 'unconfigured'}. ros2 lifecycle list /obstacle_monitor shows what it can do next.`,
        ],
        seq: [
          ...(cfg ? [] : [{ t: 2, c: 'ros2 lifecycle set /obstacle_monitor configure' }]),
          { t: 2, c: 'ros2 lifecycle set /obstacle_monitor activate' },
          { wait: 1200 },
        ],
        debrief: `The node was \`${cfg ? 'inactive' : 'unconfigured'}\`. Managed nodes start quietly and wait. Normally a lifecycle manager wakes them, and here nobody had.`,
      };
    },
  },
  domain: {
    area: 'Network',
    title: 'The lidar has vanished',
    make(r) {
      const d = r.int(3, 90);
      return {
        report:
          '**/scan is gone.** The lidar spins and its driver in terminal 1 says it is fine. In every other terminal the topic does not exist.',
        goals: ['The lidar and a free terminal share a domain', 'You have seen a scan arrive'],
        terms: 2,
        views: ['graph', 'robot'],
        async setup(s) {
          await robot(s);
          s.write(
            '~/lidar.sh',
            `#!/bin/bash\nexport ROS_DOMAIN_ID=${d}\nros2 run kit_bringup lidar_driver\n`,
            { exec: true },
          );
        },
        ready: (s) => first(s, 'bash ~/lidar.sh'),
        checks: [
          {
            ok: (s) => {
              const n = s.node('/lidar_driver');
              return (
                !!n &&
                s.sys.ttys.some(
                  (t) =>
                    t !== n.proc.tty && s.g.sees(s.sys.netOf({ env: t.shell.env, host: 'laptop' }), n.net),
                )
              );
            },
          },
          { ok: (s) => s.subs('/scan').some((e) => e.count > 0) || s.saw(/angle_min/) },
        ],
        hints: [
          'What does the start script do before it starts the driver? cat ~/lidar.sh',
          `The driver runs in domain ${d}. Either join it in terminal 2 with export ROS_DOMAIN_ID=${d}, or take the line out and restart.`,
        ],
        seq: [
          { t: 2, c: `export ROS_DOMAIN_ID=${d}` },
          { t: 2, c: 'ros2 topic echo /scan --once --no-arr' },
        ],
        debrief: `The script put the driver into domain ${d}. Nodes in different domains cannot see each other, not even their names. When a topic is missing although its node runs, check \`echo $ROS_DOMAIN_ID\` on both sides.`,
      };
    },
  },
  twist: {
    area: 'Frames',
    title: 'The scan is turned',
    make(r) {
      const q = r.pick([1.5708, -1.5708, 3.1416]);
      const side = { 1.5708: 'to the left', '-1.5708': 'to the right', 3.1416: 'backwards' }[q];
      return {
        report: `**The walls do not match.** After a repair the lidar was put back on facing ${side}. The red dots of the scan are turned against the walls.`,
        goals: ['The transform matches the lidar', 'The scan matches the walls'],
        terms: 2,
        views: ['robot', 'frames'],
        stage: { ...TOP, layers: { scan: true } },
        async setup(s) {
          const b = await robot(s);
          b.mountYaw = true;
          await s.background('ros2 run kit_bringup base_driver');
          await s.background(`ros2 run kit_bringup lidar_driver --ros-args -p mount_yaw:=${q}`);
          watch(s);
        },
        ready: (s) =>
          first(
            s,
            'ros2 run tf2_ros static_transform_publisher --z 0.18 --yaw 0.0 --frame-id base_footprint --child-frame-id base_scan',
          ),
        checks: [
          {
            ok: (s) => {
              const t = s.static('base_scan');
              return !!t && Math.abs(Math.atan2(Math.sin(t.yaw - q), Math.cos(t.yaw - q))) < 0.09;
            },
          },
          { ok: (s) => scanError(s) < 0.06 },
        ],
        hints: [
          'The transform in terminal 1 still says yaw 0.',
          `Facing ${side} is a yaw of ${q}. Left is positive.`,
        ],
        seq: [
          { stop: 1 },
          {
            t: 1,
            c: `ros2 run tf2_ros static_transform_publisher --z 0.18 --yaw ${q} --frame-id base_footprint --child-frame-id base_scan`,
          },
          { wait: 900 },
        ],
        debrief: `The lidar faced ${side}, the transform claimed that it faced forward. The data was right, only its place was wrong. A scan that is off by a constant angle always means a wrong static transform.`,
      };
    },
  },
  frame: {
    area: 'Frames',
    title: 'The scan has no home',
    make(r) {
      const f = r.pick(['laser', 'laser_link', 'lidar', 'scan_frame']);
      return {
        report:
          '**The scan does not show up in the robot view.** `ros2 topic echo /scan` prints data without a problem. The transform in terminal 1 is published, and its numbers are correct.',
        goals: ['The frame named in the scan is part of the tree', 'The scan matches the walls'],
        terms: 3,
        views: ['robot', 'frames'],
        stage: { ...TOP, layers: { scan: true } },
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup base_driver');
          await s.background(`ros2 run kit_bringup lidar_driver --ros-args -p frame_id:=${f}`);
          watch(s);
        },
        ready: (s) =>
          first(
            s,
            'ros2 run tf2_ros static_transform_publisher --z 0.18 --frame-id base_footprint --child-frame-id base_scan',
          ),
        checks: [
          { ok: (s) => !!s.s.scan && !!s.look('odom', s.s.scan.header.frame_id) },
          { ok: (s) => scanError(s) < 0.06 },
        ],
        hints: [
          'Which frame does the scan name? ros2 topic echo /scan --field header.frame_id --once',
          `The scan says ${f}, the transform says base_scan. Publish the transform for ${f}.`,
        ],
        seq: [
          { stop: 1 },
          {
            t: 1,
            c: `ros2 run tf2_ros static_transform_publisher --z 0.18 --frame-id base_footprint --child-frame-id ${f}`,
          },
          { wait: 900 },
        ],
        debrief: `The scan's header says \`${f}\`, and the tree only knew \`base_scan\`. Both are fine on their own. A frame is matched by its name, letter by letter.`,
      };
    },
  },
  trees: {
    area: 'Frames',
    title: 'Two trees',
    make(r) {
      const z = r.pick([0.05, 0.06, 0.08]);
      return {
        report: `**"Tf has two or more unconnected trees."** That is all the log says. The base moves in \`odom\`, the sensors hang on \`base_link\`, and nobody can say where the lidar is.\n\nThe data sheet: \`base_link\` sits ${z} m above \`base_footprint\`.`,
        goals: ['base_link hangs on base_footprint', 'The whole chain from odom to base_scan works'],
        terms: 2,
        views: ['frames', 'robot'],
        stage: { ...TOP, layers: { scan: true, tf: true } },
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup base_driver');
          await s.background('ros2 run kit_bringup lidar_driver');
          await s.background(
            'ros2 run tf2_ros static_transform_publisher --z 0.13 --frame-id base_link --child-frame-id base_scan',
          );
        },
        ready: (s) => first(s, 'ros2 run tf2_ros tf2_echo odom base_scan', 1500),
        checks: [
          {
            ok: (s) => {
              const t = s.static('base_link');
              return !!t && t.parent === 'base_footprint' && near(t.z, z, 0.011);
            },
          },
          { ok: (s) => !!s.look('odom', 'base_scan') },
        ],
        hints: [
          'Look at the Frames view. Which two frames are the roots?',
          `One link is missing: base_footprint to base_link, ${z} m up. Publish it as a static transform.`,
        ],
        seq: [
          {
            t: 2,
            c: `ros2 run tf2_ros static_transform_publisher --z ${z} --frame-id base_footprint --child-frame-id base_link`,
          },
          { wait: 900 },
        ],
        debrief:
          'Two groups of frames existed, and no transform linked them. Usually `robot_state_publisher` provides this link from the URDF. If it is not running, or the URDF lacks that joint, the tree falls apart exactly here.',
      };
    },
  },
  clocks: {
    area: 'Time',
    title: 'SLAM ignores the lidar',
    make() {
      return {
        report:
          '**No map appears.** The simulated depot runs, the scan is there, the frames are there. SLAM in terminal 1 throws every scan away.',
        goals: ['SLAM and the simulator use the same clock', 'A map is being published'],
        terms: 2,
        views: ['robot', 'log'],
        stage: { ...TOP, layers: { map: true, scan: true } },
        async setup(s) {
          await s.background('ros2 launch kit_sim world.launch.py world:=room', { wait: 1200 });
        },
        ready: (s) => first(s, 'ros2 launch slam_toolbox online_async_launch.py use_sim_time:=false', 1500),
        checks: [
          { ok: (s) => s.param('/slam_toolbox', 'use_sim_time') === true },
          { ok: (s) => s.pubs('/map').some((p) => p.count > 0) },
        ],
        hints: [
          'Read why it drops the scans. What do the time stamps look like?',
          'Compare the clocks: ros2 param get use_sim_time asks every node.',
          'Restart SLAM with use_sim_time:=true',
        ],
        seq: [
          { stop: 1 },
          { t: 1, c: 'ros2 launch slam_toolbox online_async_launch.py use_sim_time:=true' },
          { wait: 3000 },
        ],
        debrief:
          'The simulator counts from zero, SLAM looked at the wall clock. A scan from "second 40" is decades old, so it was dropped. In simulation, `use_sim_time` has to be true on *every* node.',
      };
    },
  },
  door: {
    area: 'Navigation',
    title: 'No way through',
    make(r) {
      const bad = r.pick([0.46, 0.5, 0.55]);
      return {
        report:
          '**"Failed to create plan."** Kit is localized and drives fine inside the workshop. It will not go to the storage room any more, although the door is open and 0.9 m wide. Kit has a radius of 0.18 m.',
        goals: ["The planner knows Kit's real size", 'Kit has reached the storage room'],
        terms: 3,
        views: ['robot', 'log'],
        stage: { layers: { map: true, costmap: true }, camera: { overview: true, pitch: 1.25 } },
        async setup(s) {
          const i = NAV2_PARAMS.indexOf('global_costmap:\n');
          s.write(
            '~/nav2.yaml',
            NAV2_PARAMS.slice(0, i) +
              NAV2_PARAMS.slice(i).replace('robot_radius: 0.18', `robot_radius: ${bad}`),
          );
          await s.background('ros2 launch kit_sim world.launch.py', { wait: 1200 });
        },
        async ready(s) {
          await first(
            s,
            'ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml',
            3200,
          );
          await s.background(
            'ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"',
            { wait: 1500 },
          );
        },
        patience: 100,
        checks: [
          {
            ok: (s) => {
              const v = s.param('/global_costmap/global_costmap', 'robot_radius');
              return v >= 0.15 && v <= 0.3;
            },
          },
          { ok: (s) => (s.robot?.x ?? 0) > 4.8 },
        ],
        hints: [
          'Switch on the Costmap layer and look at the door.',
          `ros2 param get /global_costmap/global_costmap robot_radius says ${bad}.`,
          'Set it to 0.18 and send the goal again.',
        ],
        seq: [
          { t: 2, c: 'ros2 param set /global_costmap/global_costmap robot_radius 0.18' },
          {
            t: 2,
            c: 'ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}}"',
          },
        ],
        debrief: `With a radius of ${bad} m, the forbidden zones left and right of the door meet in the middle. The planner was right about the world it was shown.`,
      };
    },
  },
  lost: {
    area: 'Navigation',
    title: 'Kit does not know where it is',
    make(r) {
      const t = r.pick(['laser_scan', 'lidar/scan', 'scan_filtered', 'base_scan']);
      return {
        report:
          '**amcl never finds Kit.** You set the pose, and nothing happens. No goal is accepted. The map is loaded, and the lidar works.',
        goals: ['amcl receives scans', 'Kit is localized'],
        terms: 3,
        views: ['robot', 'log'],
        stage: { layers: { map: true, scan: true }, camera: { overview: true, pitch: 1.25 } },
        async setup(s) {
          s.write('~/nav2.yaml', NAV2_PARAMS.replace('scan_topic: scan', `scan_topic: ${t}`));
          await s.background('ros2 launch kit_sim world.launch.py', { wait: 1200 });
        },
        ready: (s) =>
          first(s, 'ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml', 3200),
        checks: [{ ok: (s) => s.flows('/scan', '/amcl') }, { ok: (s) => !!s.node('/amcl')?.localized }],
        hints: [
          'Which topics does it subscribe to? ros2 node info /amcl',
          `It waits for /${t}, but the lidar publishes on /scan. Look for scan_topic in ~/nav2.yaml.`,
          'Restart the navigation after the change, then set the pose.',
        ],
        seq: [
          { edit: '~/nav2.yaml', from: `scan_topic: ${t}`, to: 'scan_topic: scan' },
          { stop: 1 },
          { t: 1, c: 'ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml' },
          { wait: 3200 },
          {
            t: 2,
            c: 'ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"',
          },
          { wait: 2500 },
        ],
        debrief: `\`scan_topic\` pointed at \`${t}\`, which does not exist. amcl waited politely and said nothing, because waiting for a topic is normal in ROS.`,
      };
    },
  },
  claim: {
    area: 'Control',
    title: 'The arm refuses',
    make(r) {
      const typo = r() < 0.5;
      return {
        report: `**The arm program fails.** ${typo ? 'The controller cannot even be loaded since the settings were cleaned up.' : 'The controller is loaded but cannot be started. Yesterday somebody moved the arm by hand.'} Terminal 1 runs the controller manager with \`~/controllers.yaml\`.`,
        goals: ['arm_controller is active', 'The arm has moved to 0, 0, 0'],
        terms: 2,
        views: ['robot', 'log'],
        stage: { camera: { dist: 1.25, pitch: 0.42, yaw: 0.75 } },
        async setup(s) {
          s.write(
            '~/controllers.yaml',
            typo
              ? CONTROLLERS.replace(
                  'joint_trajectory_controller/JointTrajectoryController',
                  'joint_trajectory_controller/TrajectoryController',
                )
              : CONTROLLERS,
          );
        },
        async ready(s) {
          await first(
            s,
            'ros2 run controller_manager ros2_control_node --ros-args --params-file ~/controllers.yaml',
            700,
          );
          await s.background(
            `ros2 run controller_manager spawner joint_state_broadcaster ${typo ? '' : 'jog_controller'}`,
            { wait: 1500 },
          );
          if (!typo)
            await s.background('ros2 run controller_manager spawner arm_controller --inactive', {
              wait: 1200,
            });
        },
        checks: [
          { ok: (s) => s.node('/controller_manager')?.cm?.list.get('arm_controller')?.state === 'active' },
          { ok: (s) => !!s.arm && s.arm.pos.slice(0, 3).every((v) => Math.abs(v) < 0.08) },
        ],
        hints: typo
          ? [
              'Spawn it and read terminal 1. Which types are available?',
              'It is joint_trajectory_controller/JointTrajectoryController. Fix the file and restart terminal 1.',
            ]
          : [
              'Who has the joints? ros2 control list_controllers',
              'ros2 control switch_controllers --deactivate jog_controller --activate arm_controller',
            ],
        seq: [
          ...(typo
            ? [
                {
                  edit: '~/controllers.yaml',
                  from: 'joint_trajectory_controller/TrajectoryController',
                  to: 'joint_trajectory_controller/JointTrajectoryController',
                },
                { stop: 1 },
                {
                  t: 1,
                  c: 'ros2 run controller_manager ros2_control_node --ros-args --params-file ~/controllers.yaml',
                },
                { wait: 500 },
                { t: 2, c: 'ros2 run controller_manager spawner joint_state_broadcaster arm_controller' },
              ]
            : [
                {
                  t: 2,
                  c: 'ros2 control switch_controllers --deactivate jog_controller --activate arm_controller',
                },
              ]),
          {
            t: 2,
            c: 'ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.0, 0.0, 0.0], time_from_start: {sec: 2}}]}}"',
          },
        ],
        debrief: typo
          ? 'The type name was wrong, so no plugin could be found. The controller manager lists the valid names, in its own terminal.'
          : '`jog_controller` still held the joints. One command interface, one active controller. `switch_controllers` swaps them without a gap.',
      };
    },
  },
  missing: {
    area: 'Nodes',
    title: 'Nobody passes it on',
    make(r) {
      const raw = r.pick(['cmd_vel_raw', 'joy_vel', 'operator/cmd_vel']);
      const map = raw === 'cmd_vel_raw' ? '' : ` --ros-args -r cmd_vel_raw:=${raw}`;
      return {
        report: `**Kit does not move, and no program complains.** The start script was tidied up yesterday. The plan on the wall says: keyboard, then \`/${raw}\`, then \`speed_limiter\`, then \`/cmd_vel\`, then motors. The limiter must stay in between, or the safety officer gets angry.`,
        goals: [
          'The limiter hears the keyboard, and the motors hear the limiter',
          'Kit has moved half a metre',
        ],
        terms: 2,
        views: ['graph', 'robot'],
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup base_driver');
        },
        ready: (s) =>
          first(s, `ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -r cmd_vel:=${raw}`),
        checks: [
          {
            ok: (s) => {
              const hears = (to, from) =>
                [...(s.node(to)?.subs || [])].some(
                  (e) => e.type === TW && [...e.matched].some((p) => from.test(p.node.name)),
                );
              return hears('/speed_limiter', /teleop/) && hears('/base_driver', /speed_limiter/);
            },
          },
          { ok: (s) => !!s.node('/speed_limiter') && s.robot.dist >= 0.5 },
        ],
        hints: [
          'Compare the plan with the Graph view. Who is not there?',
          `Nobody subscribes to /${raw}: ros2 topic info /${raw} counts zero.`,
          `Start it: ros2 run kit_bringup speed_limiter${map}`,
        ],
        seq: [
          { t: 2, c: `ros2 run kit_bringup speed_limiter${map}` },
          ...Array.from({ length: 6 }, () => [{ t: 1, keys: ['i'] }, { wait: 450 }]).flat(),
        ],
        debrief: `\`speed_limiter\` was not running. Every other node was healthy, and none of them can know that somebody is missing between them. Draw the plan, and compare it with \`rqt_graph\` or \`ros2 node list\`.`,
      };
    },
  },
  units: {
    area: 'Numbers',
    title: 'Kit spins like a top',
    make(r) {
      const deg = r.pick([20, 30, 45, 60]);
      const rad = ((deg * Math.PI) / 180).toFixed(3);
      const right = (m) => near(Math.abs(m.angular.z), Number(rad), 0.03);
      return {
        report: `**Kit spins like a top.** The script in terminal 1 should let it look around slowly: ${deg} degrees in every second. Exactly this number is in \`~/look_around.sh\`.`,
        goals: [`The command means ${deg} degrees per second`, 'Kit turns at this speed'],
        terms: 2,
        views: ['robot', 'plot'],
        async setup(s) {
          await robot(s);
          s.write(
            '~/look_around.sh',
            `#!/bin/bash\n# Turn on the spot, ${deg} degrees per second\nros2 topic pub -r 10 -p 20 /cmd_vel ${TW} "{angular: {z: ${deg}.0}}"\n`,
            { exec: true },
          );
          await s.background('ros2 run kit_bringup base_driver');
          s.g.tap('/cmd_vel', (m) => {
            s.s.cmd = m;
            // The old script may still run in another terminal, and both talk to the wheels.
            if (!right(m)) s.s.wrong = s.sys.sched.now;
          });
        },
        ready: (s) => first(s, 'bash ~/look_around.sh', 1200),
        checks: [
          { ok: (s) => s.s.cmd && right(s.s.cmd) && s.sys.sched.now - (s.s.wrong ?? -1e9) > 600 },
          {
            ok: (s) =>
              near(Math.abs(s.robot.w), Number(rad), 0.05) && s.sys.sched.now - (s.s.wrong ?? -1e9) > 600,
          },
        ],
        hints: [
          'What arrives at the motors? ros2 topic echo /cmd_vel --once',
          'Which unit does ROS use for angles? One full turn is 6.283, not 360.',
          `${deg} degrees are ${deg} × 3.1416 / 180 = ${rad} rad. Correct the script and start it again.`,
        ],
        seq: [
          { edit: '~/look_around.sh', from: `z: ${deg}.0`, to: `z: ${rad}` },
          { stop: 1 },
          { t: 1, c: 'bash ~/look_around.sh' },
          { wait: 1500 },
        ],
        debrief: `The number was right, the unit was not. ROS uses metres, kilograms, seconds and **radians** everywhere (its rule book calls this REP 103), and a message carries only the number. So nothing can warn you: \`${deg}\` was a request for ${Math.round(deg / 6.283)} turns in each second.`,
      };
    },
  },
  wheel: {
    area: 'Calibration',
    title: 'A metre is not a metre',
    make(r) {
      const bad = r.pick([0.027, 0.029, 0.04, 0.066]);
      const far = (0.033 / bad).toFixed(2);
      return {
        report: `**Kit stops in the wrong place.** When \`/odom\` says that it has driven one metre, the tape on the floor shows ${far} m. New wheels came last week. You put a ruler on them: 66 mm across.`,
        goals: ['The driver knows the real wheels', 'Kit has driven half a metre since then'],
        terms: 3,
        views: ['robot', 'plot'],
        async setup(s) {
          await robot(s);
        },
        async ready(s) {
          await first(s, `ros2 run kit_bringup base_driver --ros-args -p wheel_radius:=${bad}`);
          await first(s, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard', 500, 2);
        },
        checks: [
          { ok: (s) => near(s.param('/base_driver', 'wheel_radius') ?? 0, 0.033, 0.0006) },
          {
            ok: (s) => {
              if (!near(s.param('/base_driver', 'wheel_radius') ?? 0, 0.033, 0.0006)) {
                s.s.from = null;
                return false;
              }
              s.s.from ??= s.robot.dist;
              return s.robot.dist - s.s.from >= 0.5;
            },
          },
        ],
        hints: [
          'Odometry counts how often the wheels turn. What else does it need, to get metres out of that?',
          `ros2 param get /base_driver wheel_radius says ${bad}.`,
          '66 mm across is the diameter. The radius is half of it: ros2 param set /base_driver wheel_radius 0.033',
        ],
        seq: [
          { t: 2, c: 'ros2 param set /base_driver wheel_radius 0.033' },
          ...Array.from({ length: 6 }, () => [{ t: 3, keys: ['i'] }, { wait: 450 }]).flat(),
        ],
        debrief: `The driver believed in wheels with a radius of ${bad} m${bad === 0.066 ? ', which is the diameter' : ''}. One turn of a wheel moves the robot by 2π times the radius, so every distance and every angle was wrong by the same factor. Drive a measured metre after every change of the wheels.`,
      };
    },
  },
  late: {
    area: 'Time',
    title: 'The warning comes too late',
    make(r) {
      const hz = r.pick([0.5, 0.8, 1.0, 1.5]).toFixed(1);
      return {
        report:
          '**Kit touches the wall before the monitor says a word.** The distances on `/nearest` are correct, but old. Somebody wanted to save battery and changed `~/lidar.yaml`. The monitor needs at least eight values in a second.',
        goals: ['/scan comes often enough', '/nearest follows'],
        terms: 2,
        views: ['plot', 'graph'],
        async setup(s) {
          await robot(s);
          s.write(
            '~/lidar.yaml',
            `lidar_driver:\n  ros__parameters:\n    frame_id: base_scan\n    scan_frequency: ${hz}\n`,
          );
        },
        async ready(s) {
          await first(s, 'ros2 run kit_bringup lidar_driver --ros-args --params-file lidar.yaml');
          await s.background('ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort');
          await s.background('ros2 lifecycle set /obstacle_monitor configure');
          await s.background('ros2 lifecycle set /obstacle_monitor activate');
        },
        checks: [{ ok: (s) => s.rate('/scan') >= 8 }, { ok: (s) => s.rate('/nearest') >= 8 }],
        hints: [
          'How often does the lidar speak? ros2 topic hz /scan',
          `scan_frequency in ~/lidar.yaml is ${hz}. The lidar can do 10.`,
          'The driver reads it only when it starts. Change the file, then restart terminal 1.',
        ],
        seq: [
          { edit: '~/lidar.yaml', from: `scan_frequency: ${hz}`, to: 'scan_frequency: 10.0' },
          { stop: 1 },
          { t: 1, c: 'ros2 run kit_bringup lidar_driver --ros-args --params-file lidar.yaml' },
          { wait: 2500 },
        ],
        debrief: `The lidar spoke only ${hz} times a second. At 0.4 m/s, Kit moves ${(0.4 / Number(hz)).toFixed(2)} m between two scans, blind. A value can be correct and still be useless because it is old. \`ros2 topic hz\` shows it, and \`ros2 topic delay\` shows how old a message is.`,
      };
    },
  },
  double: {
    area: 'Frames',
    title: 'Kit is in two places',
    make(r) {
      const n = r.pick(['bench_test', 'demo_pose', 'old_calibration', 'photo_shoot']);
      const x = r.pick([0.6, 1.2, -0.8]).toFixed(1);
      return {
        report:
          '**Kit jumps.** Its position flickers between two places. The motors are fine, and `/odom` counts up without a gap. Before the last demo, somebody pinned the robot to one spot for a photo.',
        goals: ['Only the driver says where Kit is', 'Kit has driven, and its frame came along'],
        terms: 2,
        views: ['frames', 'robot'],
        stage: { ...TOP, layers: { tf: true } },
        async setup(s) {
          await robot(s);
          await s.background('ros2 run kit_bringup base_driver');
          await s.background(
            `ros2 run tf2_ros static_transform_publisher --x ${x} --frame-id odom --child-frame-id base_footprint --ros-args -r __node:=${n}`,
          );
        },
        ready: (s) => first(s, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'),
        checks: [
          { ok: (s) => !s.node(`/${n}`) && !!s.node('/base_driver') },
          { ok: (s) => !s.node(`/${n}`) && s.robot.dist >= 0.4 },
        ],
        hints: [
          'Who publishes transforms? ros2 topic info /tf --verbose, and the same for /tf_static.',
          `${n} claims that base_footprint is always ${x} m from odom.`,
          `Stop it: pkill -f ${n}`,
        ],
        seq: [
          { t: 2, c: `pkill -f ${n}` },
          ...Array.from({ length: 5 }, () => [{ t: 1, keys: ['i'] }, { wait: 450 }]).flat(),
        ],
        debrief: `\`${n}\` published a second transform from \`odom\` to \`base_footprint\`. A frame may have only one parent and one source. tf2 does not refuse the second one: whoever spoke last is right, until the other one speaks.`,
      };
    },
  },
  far: {
    area: 'Network',
    title: 'The robot is out of reach',
    make(r) {
      const host = r() < 0.5;
      return {
        report:
          '**The laptop cannot see the robot.** Both are on the same Wi-Fi, and `ping robot` works. On the robot, a talker announces that it is ready. On the laptop, `ros2 topic list` shows nothing of it.',
        goals: ['The laptop hears /chatter from the robot'],
        terms: 2,
        robot: true,
        views: ['graph', 'log'],
        async ready(s) {
          if (host) {
            await s.background('ros2 run demo_nodes_cpp talker', {
              host: 'robot',
              env: { ROS_AUTOMATIC_DISCOVERY_RANGE: 'LOCALHOST' },
            });
            s.sys.hosts.robot.fs.put(
              '/home/kit/start.sh',
              '#!/bin/bash\nexport ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST\nros2 run demo_nodes_cpp talker\n',
              { exec: true },
            );
          } else {
            await s.background('ros2 run demo_nodes_cpp talker', { host: 'robot' });
            s.write('~/.bashrc', `${s.file('~/.bashrc')}export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST\n`);
            for (const t of s.sys.ttys) t.shell.env.ROS_AUTOMATIC_DISCOVERY_RANGE = 'LOCALHOST';
          }
        },
        checks: [
          {
            ok: (s) =>
              s.nodes(/talker/).some((n) => n.net.host === 'robot') &&
              !s.nodes(/talker/).some((n) => n.net.host === 'laptop') &&
              (s.subs('/chatter').some((e) => e.node.net.host === 'laptop' && e.count > 0) ||
                s
                  .progs()
                  .some((r) => r.host === 'laptop' && /^ros2 /.test(r.line) && /Hello World/.test(r.out))),
          },
        ],
        hints: [
          'A network that pings is not enough. Compare the ROS settings on both sides: env | grep ROS',
          host
            ? 'Log in with ssh robot and read start.sh. The robot only talks to itself.'
            : 'On the laptop, ROS_AUTOMATIC_DISCOVERY_RANGE is LOCALHOST. Look in ~/.bashrc.',
          host
            ? 'On the robot: pkill talker, then ros2 run demo_nodes_cpp talker without that setting. Listen on the laptop.'
            : 'export ROS_AUTOMATIC_DISCOVERY_RANGE=SUBNET, then ros2 topic echo /chatter',
        ],
        seq: host
          ? [
              { t: 1, c: 'ssh robot' },
              { t: 1, c: 'pkill talker' },
              { t: 1, c: 'ros2 run demo_nodes_cpp talker' },
              { t: 2, c: 'ros2 topic echo /chatter --once' },
            ]
          : [
              { t: 1, c: 'export ROS_AUTOMATIC_DISCOVERY_RANGE=SUBNET' },
              { t: 1, c: 'ros2 topic echo /chatter --once' },
            ],
        debrief: `\`ROS_AUTOMATIC_DISCOVERY_RANGE\` was \`LOCALHOST\` on the ${host ? 'robot' : 'laptop'}. The network was fine, but that side never looked beyond its own machine. Both ends must be willing.`,
      };
    },
  },
};
Object.assign(KINDS, GZ_KINDS);
export const KIND_IDS = Object.keys(KINDS);
/** Robots and workspaces together. */
export const FAULTS = { ...KINDS, ...WORKSPACES };
export const FAULT_IDS = [...KIND_IDS, ...WORKSPACE_IDS];
export { WORKSPACES, WORKSPACE_IDS };

export const today = () => {
  const d = new Date();
  return d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate();
};
export const todays = () => {
  const n = today();
  return `${KIND_IDS[Math.floor(rng(n * 7919)() * KIND_IDS.length)]}-${n % 1000}`;
};
/** Another fault than `not`, and of the same family: after a workspace comes a workspace. */
export const anyFault = (not) => {
  const r = rng(Math.floor(performance.now() * 1000) % 1e9 || 1);
  const from = WORKSPACES[not] ? WORKSPACE_IDS : KIND_IDS;
  let k;
  do k = r.pick(from);
  while (k === not);
  return `${k}-${r.int(1, 999)}`;
};

// "names-17" -> a level definition the workbench can run. With a p behind the number,
// "names-17p", there is no picture of the messages. That is for studies which want to
// know what the picture is good for.
export async function drill(id) {
  const [kind, seed] = (id === 'today' ? todays() : id).split('-');
  const K = FAULTS[kind];
  if (!K) throw new Error('there is no such fault');
  const r = rng((parseInt(seed, 10) || 1) * 104729 + 11);
  r.no = parseInt(seed, 10) || 1;
  const d = WORKSPACES[kind] ? workspace(K.make(r)) : K.make(r);
  return {
    kind,
    title: K.title,
    area: K.area,
    boss: true,
    plain: /p$/.test(seed || ''),
    ...d,
    steps: [
      {
        t: K.title,
        md: '',
        goals: d.goals,
        checks: d.checks,
        hints: d.hints,
        seq: d.seq.map((x) => ({ ...x, shown: false })),
        patience: d.patience,
      },
    ],
  };
}
