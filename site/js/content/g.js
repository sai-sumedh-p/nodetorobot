import { pyPackage, rc } from './ws.js';
import { CONTROLLERS, toolAt } from '../sim/control.js';

const P = (f) => `~/ros2_ws/src/kit_py/kit_py/${f}`;
const ARM = (body) => `import rclpy
from control_msgs.action import FollowJointTrajectory
from rclpy.action import ActionClient
from rclpy.duration import Duration
from rclpy.node import Node
from trajectory_msgs.msg import JointTrajectoryPoint

JOINTS = ['shoulder_pan_joint', 'shoulder_lift_joint', 'elbow_joint']


class Arm(Node):
    def __init__(self):
        super().__init__('arm')
        self.client = ActionClient(self, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
        self.client.wait_for_server()

    def move(self, positions, seconds):
${body}
        future = self.client.send_goal_async(goal)
        rclpy.spin_until_future_complete(self, future)
        result = future.result().get_result_async()
        rclpy.spin_until_future_complete(self, result)
        ok = result.result().result.error_code == 0
        self.get_logger().info(f'{positions}: {"done" if ok else "failed"}')
        return ok


def main():
    rclpy.init()
    arm = Arm()
    arm.move([1.2, 0.3, 0.6], 2.0)
    arm.move([-1.2, 0.3, 0.6], 2.0)
    arm.move([0.0, -0.9, 1.8], 2.0)
`;
const ARM_DONE = ARM(
  '        point = JointTrajectoryPoint()\n        point.positions = positions\n        point.time_from_start = Duration(seconds=seconds).to_msg()\n        goal = FollowJointTrajectory.Goal()\n        goal.trajectory.joint_names = JOINTS\n        goal.trajectory.points = [point]\n',
);
const cm = (s) => s.node('/controller_manager')?.cm;
const ctl = (s, n) => cm(s)?.list.get(n)?.state;
const pose = (s, q, d = 0.06) => !!s.arm && q.every((v, i) => Math.abs(s.arm.pos[i] - v) < d);
const CAM = { camera: { dist: 1.25, pitch: 0.42, yaw: 0.75 } };
const upAndRunning = async (s) => {
  s.sys.ttys[0].submit('ros2 launch kit_arm arm.launch.py');
  await s.sys.sched.run(900);
  await s.background('ros2 run controller_manager spawner joint_state_broadcaster arm_controller', {
    wait: 1500,
  });
};
// Sends one goal after another, as the solution of the boss level.
const send = (s, name, type, goal) =>
  new Promise((done) => {
    const n = s.node('/controller_manager');
    const c = n.actionClient(name, type);
    c.sendCb(s.sys.types.conform(`${type}_Goal`, goal), {
      result: () => {
        n.drop(c);
        done();
      },
    });
  });
const JOINTS = ['shoulder_pan_joint', 'shoulder_lift_joint', 'elbow_joint'];

export default {
  g1: {
    terms: 2,
    views: ['robot', 'graph'],
    stage: CAM,
    steps: [
      { check: (s) => !!s.arm && !!cm(s) },
      { check: (s) => s.ran(/ros2 control list_hardware_interfaces/) },
      {},
      { check: (s) => ctl(s, 'joint_state_broadcaster') === 'active' && s.ran(/topic echo \/?joint_states/) },
      { check: (s) => ctl(s, 'arm_controller') === 'active' && s.ran(/list_controllers/) },
      {
        check: (s) =>
          s.tried(/jog_controller/) && s.saw(/Failed to activate controller|Error (activating|switching)/),
      },
      { check: (s) => ctl(s, 'jog_controller') === 'active' && ctl(s, 'arm_controller') === 'inactive' },
    ],
  },
  g2: {
    terms: 2,
    py: true,
    keep: true,
    views: ['robot'],
    stage: CAM,
    setup(s) {
      pyPackage(s, 'kit_py', {
        files: {
          'arm.py': ARM('        # Build the goal here\n        goal = FollowJointTrajectory.Goal()\n'),
        },
        entries: [['arm', 'arm']],
        deps: ['rclpy', 'control_msgs', 'trajectory_msgs'],
      });
      rc(s);
    },
    ready: upAndRunning,
    steps: [
      { check: (s) => pose(s, [0, 0, 0]) && s.saw(/SUCCEEDED/) },
      { check: (s) => s.saw(/ABORTED/) },
      {
        begin(s) {
          s.mem.off = s.g.on('action', (e) => {
            if (e.phase === 'accepted' && e.goal?.trajectory?.points.length >= 3) s.s.wave = e.id;
            if (e.phase === 'result' && e.id === s.s.wave && e.status === 4) s.s.waved = true;
          });
        },
        check: (s) => !!s.s.waved,
      },
      {
        views: ['files', 'robot'],
        begin() {},
        check: (s) => {
          const f = s.file(P('arm.py')) || '';
          return /joint_names\s*=/.test(f) && /points\s*=\s*\[/.test(f) && /time_from_start\s*=/.test(f);
        },
      },
      {
        check: (s) => {
          const p = (s.mem.p ??= [false, false, false]);
          if (pose(s, [1.2, 0.3, 0.6])) p[0] = true;
          if (p[0] && pose(s, [-1.2, 0.3, 0.6])) p[1] = true;
          if (p[1] && pose(s, [0, -0.9, 1.8])) p[2] = true;
          return p[2] && s.saw(/done/);
        },
      },
      {},
    ],
  },
  g3: {
    terms: 3,
    py: true,
    keep: true,
    boss: true,
    views: ['robot', 'log'],
    stage: CAM,
    async setup(s) {
      pyPackage(s, 'kit_py', {
        files: { 'arm.py': ARM_DONE },
        entries: [['arm', 'arm']],
        deps: ['rclpy', 'control_msgs', 'trajectory_msgs'],
      });
      rc(s, { cd: false });
      s.write(
        '~/controllers.yaml',
        CONTROLLERS.replace(
          'parallel_gripper_action_controller/GripperActionController',
          'parallel_gripper_action_controller/GripperController',
        ),
      );
      await s.background(
        'ros2 run robot_state_publisher robot_state_publisher /opt/ros/lyrical/share/kit_description/urdf/kit_arm.urdf',
      );
    },
    async ready(s) {
      s.sys.ttys[0].submit(
        'ros2 run controller_manager ros2_control_node --ros-args --params-file ~/controllers.yaml',
      );
      await s.sys.sched.run(700);
      await s.background('ros2 run controller_manager spawner joint_state_broadcaster jog_controller', {
        wait: 1500,
      });
      await s.background('ros2 run controller_manager spawner arm_controller --inactive', { wait: 1200 });
    },
    steps: [
      {
        patience: 120,
        acts: {
          async pick(s) {
            const go = async (q, t = 2) =>
              send(
                s,
                '/arm_controller/follow_joint_trajectory',
                'control_msgs/action/FollowJointTrajectory',
                {
                  trajectory: {
                    joint_names: JOINTS,
                    points: [{ positions: q, time_from_start: { sec: t, nanosec: 0 } }],
                  },
                },
              );
            const grip = (p) =>
              send(s, '/gripper_controller/gripper_cmd', 'control_msgs/action/ParallelGripperCommand', {
                command: { name: ['gripper_joint'], position: [p] },
              });
            (async () => {
              await go([0.6, 0.4, 1.0]);
              await go([0.6, 0.9, 1.0]);
              await grip(0);
              await go([0.6, 0.4, 1.0]);
              await go([-0.8, 0.4, 1.0]);
              await go([-0.8, 0.9, 1.0]);
              await grip(0.04);
            })();
          },
        },
        checks: [
          { ok: (s) => ctl(s, 'arm_controller') === 'active' },
          { ok: (s) => ctl(s, 'gripper_controller') === 'active' },
          { ok: (s) => !!s.arm?.held },
          { ok: (s) => !!s.arm?.placed && s.arm.drops > 0 },
        ],
      },
    ],
  },
};
export { toolAt };
