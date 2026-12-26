import { Bench, box, can, shelf } from '../sim/bench.js';
import { STATES } from '../sim/reach.js';
import { parseUrdf } from '../sim/urdf.js';
import { qrot } from '../engine/util.js';
import { rc } from './ws.js';

const quote = (t) => `'${t.replace(/'/g, "'\\''")}'`;
const last = (o) => o.trim().split('\n').at(-1)?.slice(0, 160) || 'nothing';
const src = (s, f) => s.file(`~/${f}`) || '';
const swap = (s, f, pairs) => {
  let t = src(s, f);
  for (const [a, b] of pairs) {
    if (!t.includes(a)) throw new Error(`'${a}' is not in ${f}`);
    t = t.replace(a, () => b);
  }
  s.write(`~/${f}`, t);
};
const ran = (s, file) =>
  s.progs().some((r) => /^python3?$/.test(r.argv[0]) && r.argv.some((a) => a.endsWith(file)));
const tested = (s, name) =>
  s
    .progs()
    .some(
      (r) =>
        /pytest/.test(r.line) &&
        r.line.includes(name) &&
        r.code === 0 &&
        /\d+ passed/.test(r.out) &&
        !/failed/.test(r.out),
    );
const tryPy = (s, name, dir, code, want) => {
  const o = s.probe(`${name}${src(s, `${dir}/${name}`)}${code}`, `cd ~/${dir}; python3 -c ${quote(code)}`);
  if (o === null) return false;
  if (want(o)) return true;
  s.tell(
    `The visible test passes, but we also tried ${name} with other values, and there it went wrong: \`${last(o)}\`.`,
  );
  return false;
};

// ---- m1 ----
const ARM = `<?xml version="1.0"?>
<robot name="arm" xmlns:xacro="http://www.ros.org/wiki/xacro">
  <material name="blue"><color rgba="0.27 0.69 0.93 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.04"/>
      <geometry><cylinder radius="0.06" length="0.08"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>

  <joint name="upper_joint" type="revolute">
    <parent link="base_link"/>
    <child link="upper_link"/>
    <origin xyz="0 0 0.08"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.9" upper="1.9" effort="20" velocity="2"/>
  </joint>
  <link name="upper_link">
    <visual>
      <origin xyz="0 0 0.15"/>
      <geometry><box size="0.05 0.05 0.30"/></geometry>
      <material name="blue"/>
    </visual>
  </link>

  <joint name="lower_joint" type="revolute">
    <parent link="upper_link"/>
    <child link="lower_link"/>
    <origin xyz="0 0 0.30"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.9" upper="1.9" effort="20" velocity="2"/>
  </joint>
  <link name="lower_link">
    <visual>
      <origin xyz="0 0 0.125"/>
      <geometry><box size="0.05 0.05 0.25"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>
</robot>
`;
const SEGMENT = `  <xacro:macro name="segment" params="name parent at length color">
    <joint name="\${name}_joint" type="revolute">
      <parent link="\${parent}_link"/>
      <child link="\${name}_link"/>
      <origin xyz="0 0 \${at}"/>
      <axis xyz="0 1 0"/>
      <limit lower="-1.9" upper="1.9" effort="20" velocity="2"/>
    </joint>
    <link name="\${name}_link">
      <visual>
        <origin xyz="0 0 \${length/2}"/>
        <geometry><box size="0.05 0.05 \${length}"/></geometry>
        <material name="\${color}"/>
      </visual>
    </link>
  </xacro:macro>

  <xacro:segment name="upper" parent="base" at="0.08" length="0.20" color="blue"/>
  <xacro:segment name="lower" parent="upper" at="0.20" length="0.25" color="ivory"/>
`;
const FILE = 'arm/arm.urdf.xacro';
// The model that xacro makes of a text, or null while it works or when it fails.
const model = (s, text, args = '') => {
  const o = s.probe(
    `x${args}${text}`,
    `source /opt/ros/lyrical/setup.bash; mkdir -p /tmp/x; printf '%s' ${quote(text)} > /tmp/x/a.xacro; xacro /tmp/x/a.xacro ${args}`,
  );
  if (o === null) return null;
  const t = o.replace(/\x1b\[[\d;]*m/g, '');
  if (!t.includes('</robot>')) {
    const e = /error: (.*)/.exec(t) || /XML parsing error: (.*)/.exec(t);
    if (e) s.tell(`xacro says: \`${e[1].trim()}\``);
    return null;
  }
  try {
    return parseUrdf(t);
  } catch (e) {
    s.tell(e.message);
    return null;
  }
};
const near = (a, b) => Math.abs(a - b) < 1e-6;
const joint = (m, n) => m?.joints.find((j) => j.name === n);
const part = (m, n) => {
  const v = m?.links.get(n)?.visuals[0];
  return v && { len: v.shape.size?.[2], z: v.origin.t.z };
};
const segment = (m, n, len, at) =>
  near(part(m, `${n}_link`)?.len, len) &&
  near(part(m, `${n}_link`)?.z, len / 2) &&
  near(joint(m, `${n}_joint`)?.origin.t.z, at);
// How far each joint has been moved with the sliders during this step.
const moved = (s) => {
  if (!s.s.js) {
    s.s.js = new Map();
    s.g.tap('/joint_states', (m) =>
      m.name.forEach((n, i) => {
        const e = s.s.js.get(n) || s.s.js.set(n, []).get(n);
        e.push([s.now, m.position[i]]);
        if (e.length > 400) e.shift();
      }),
    );
  }
  return (n) => {
    const v = (s.s.js.get(n) || []).filter((x) => x[0] >= s.s.since).map((x) => x[1]);
    return v.length ? Math.max(...v) - Math.min(...v) : 0;
  };
};

// ---- m2 ----
const PLANAR =
  'from math import acos, atan2, cos, sin\n\nL1 = 0.30  # shoulder to elbow, in metres\nL2 = 0.39  # elbow to the tip of the hand\n\n\ndef forward(q1, q2):\n    """Where is the tip, seen from the shoulder? Returns (x, z)."""\n\n\ndef inverse(x, z):\n    """Which angles bring the tip to (x, z)? Returns (q1, q2), or None."""\n';
const INVERSE =
  '    d2 = x**2 + z**2\n    c = (d2 - L1**2 - L2**2) / (2 * L1 * L2)\n    if abs(c) > 1:\n        return None      # too far away, or too close\n    q2 = acos(c)\n    q1 = atan2(x, z) - atan2(L2 * sin(q2), L1 + L2 * cos(q2))\n    return q1, q2\n';
const T_FORWARD =
  'from math import pi\n\nimport pytest\nfrom planar import forward\n\n\ndef test_straight_up():\n    assert forward(0.0, 0.0) == pytest.approx((0.0, 0.69))\n\n\ndef test_all_to_the_front():\n    assert forward(pi / 2, 0.0) == pytest.approx((0.69, 0.0), abs=1e-9)\n\n\ndef test_bent_elbow():\n    assert forward(0.0, pi / 2) == pytest.approx((0.39, 0.30))\n';
const T_INVERSE =
  "import pytest\nfrom planar import forward, inverse\n\n\n@pytest.mark.parametrize('point', [(0.45, 0.26), (0.3, -0.1), (0.1, 0.5)])\ndef test_there_and_back(point):\n    assert forward(*inverse(*point)) == pytest.approx(point)\n\n\ndef test_too_far():\n    assert inverse(1.0, 0.5) is None\n\n\ndef test_too_close():\n    assert inverse(0.01, 0.01) is None\n";
const J6 = "['pan_joint', 'shoulder_joint', 'elbow_joint', 'forearm_joint', 'wrist_joint', 'hand_joint']";
const TOUCH = `"""Moves the arm so that its tip touches the ball."""
import rclpy
from builtin_interfaces.msg import Duration
from control_msgs.action import FollowJointTrajectory
from planar import inverse
from rclpy.action import ActionClient
from trajectory_msgs.msg import JointTrajectoryPoint

BALL_X, BALL_Z = 0.45, 0.42  # above the table
SHOULDER = 0.16              # height of the shoulder above the table
JOINTS = ${J6}

q1, q2 = 0.0, 0.0  # Use inverse() here.
print(f'shoulder {q1:.2f}, elbow {q2:.2f}')

rclpy.init()
node = rclpy.create_node('touch')
client = ActionClient(node, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
client.wait_for_server()
goal = FollowJointTrajectory.Goal()
goal.trajectory.joint_names = JOINTS
goal.trajectory.points = [JointTrajectoryPoint(
    positions=[0.0, q1, q2, 0.0, 0.0, 0.0], time_from_start=Duration(sec=2))]
sent = client.send_goal_async(goal)
rclpy.spin_until_future_complete(node, sent)
rclpy.spin_until_future_complete(node, sent.result().get_result_async())
print('arrived')
`;
const BALL = { x: 0.45, y: 0, z: 0.42 };

// ---- m3 ----
const HEAD = (extra = '') => `import rclpy
from geometry_msgs.msg import PoseStamped
from moveit.planning import MoveItPy
from moveit_configs_utils import MoveItConfigsBuilder
${extra}`;
const SETUP = (name) => `    rclpy.init()
    # The settings of this arm: its model, limits, planners and controllers.
    config = MoveItConfigsBuilder('reach', package_name='kit_reach_moveit').moveit_cpp().to_moveit_configs()
    moveit = MoveItPy(node_name='${name}', config_dict=config.to_dict())
    arm = moveit.get_planning_component('arm')
`;
const REACH = `"""Moves the arm Reach with MoveIt 2."""
${HEAD()}

def main():
${SETUP('reach_py')}
    # Start state, goal state, plan, execute.


if __name__ == '__main__':
    main()
`;
const FOUR =
  "    arm.set_start_state_to_current_state()\n    arm.set_goal_state(configuration_name='up')\n    plan = arm.plan()\n    if plan:\n        moveit.execute(plan.trajectory, controllers=[])\n";
const POSE =
  "    goal = PoseStamped()\n    goal.header.frame_id = 'world'\n    goal.pose.position.x = 0.40\n    goal.pose.position.y = 0.25\n    goal.pose.position.z = 0.40\n    goal.pose.orientation.y = 0.7071  # the hand points forward\n    goal.pose.orientation.w = 0.7071\n    arm.set_goal_state(pose_stamped_msg=goal, pose_link='tool_link')\n";

// ---- m4 ----
const num = (v) => {
  const t = String(+v.toFixed(4));
  return t.includes('.') ? t : `${t}.0`;
}; // Python wants 0.0 for a decimal number
const SHELF_PY = (
  list,
  more = '',
) => `"""The shelf in front of the arm: name, center and size of each board, in metres."""
BOARDS = [
${list.map((b) => `    ('${b.id}', (${[b.tf.t.x, b.tf.t.y, b.tf.t.z].map(num).join(', ')}), (${b.d.map(num).join(', ')})),`).join('\n')}
]
${more}`;
const REACH_IN = `"""Puts the hand on the lower floor of the shelf."""
${HEAD('from geometry_msgs.msg import Pose\nfrom moveit_msgs.msg import CollisionObject\nfrom shape_msgs.msg import SolidPrimitive\nfrom shelf import BOARDS\n')}

def add_box(moveit, name, center, size):
    """Tells MoveIt about one box."""
    # Write this one.


def go(moveit, arm, x, y, z):
    """Plans a way to a point, with the hand pointing forward, and moves there."""
    goal = PoseStamped()
    goal.header.frame_id = 'world'
    goal.pose.position.x, goal.pose.position.y, goal.pose.position.z = x, y, z
    goal.pose.orientation.y = goal.pose.orientation.w = 0.7071
    arm.set_start_state_to_current_state()
    arm.set_goal_state(pose_stamped_msg=goal, pose_link='tool_link')
    plan = arm.plan()
    return bool(plan) and bool(moveit.execute(plan.trajectory, controllers=[]))


def main():
${SETUP('reach_in')}
    for name, center, size in BOARDS:
        add_box(moveit, name, center, size)

    print('above the shelf:', go(moveit, arm, 0.48, 0.0, 0.56))
    print('on the lower floor:', go(moveit, arm, 0.50, 0.0, 0.30))


if __name__ == '__main__':
    main()
`;
const ADD_BOX =
  "    o = CollisionObject()\n    o.header.frame_id = 'world'\n    o.id = name\n    o.primitives.append(SolidPrimitive(type=SolidPrimitive.BOX, dimensions=size))\n    pose = Pose()\n    pose.position.x, pose.position.y, pose.position.z = center\n    pose.orientation.w = 1.0\n    o.primitive_poses.append(pose)\n    o.operation = CollisionObject.ADD\n    with moveit.get_planning_scene_monitor().read_write() as scene:\n        scene.apply_collision_object(o)\n";
const ASK = `"""Would the arm touch something? Asks before moving."""
${HEAD('from geometry_msgs.msg import Pose\nfrom moveit_msgs.msg import CollisionObject\nfrom shape_msgs.msg import SolidPrimitive\nfrom shelf import BOARDS\n').replace('from geometry_msgs.msg import PoseStamped\n', '')}
POINTS = {'middle': (0.50, 0.05, 0.30), 'corner': (0.50, 0.24, 0.30)}


def main():
${SETUP('ask').replace("    arm = moveit.get_planning_component('arm')\n", '')}    monitor = moveit.get_planning_scene_monitor()
    with monitor.read_write() as scene:
        for name, center, size in BOARDS:
            o = CollisionObject(id=name)
            o.header.frame_id = 'world'
            o.primitives.append(SolidPrimitive(type=SolidPrimitive.BOX, dimensions=size))
            at = Pose()
            at.position.x, at.position.y, at.position.z = center
            at.orientation.w = 1.0
            o.primitive_poses.append(at)
            scene.apply_collision_object(o)

    for name, (x, y, z) in POINTS.items():
        pose = Pose()
        pose.position.x, pose.position.y, pose.position.z = x, y, z
        pose.orientation.y = pose.orientation.w = 0.7071
        with monitor.read_only() as scene:
            state = scene.current_state
            if state.set_from_ik('arm', pose, 'tool_link'):
                print(name, scene.is_state_colliding(state, 'arm', True))


if __name__ == '__main__':
    main()
`;

// ---- m5 and m6 ----
const TOOLS = `"""Short names for what you wrote in the last two levels."""
import rclpy
from geometry_msgs.msg import Pose, PoseStamped
from moveit.planning import MoveItPy, PlanRequestParameters
from moveit_configs_utils import MoveItConfigsBuilder
from moveit_msgs.msg import AttachedCollisionObject, CollisionObject
from shape_msgs.msg import SolidPrimitive

# Directions of the hand as quaternions: x, y, z, w
HANDS = {
    'forward': (0.0, 0.7071, 0.0, 0.7071),
    'left': (-0.5, 0.5, 0.5, 0.5),
    'right': (0.5, 0.5, -0.5, 0.5),
    'down': (0.0, 1.0, 0.0, 0.0),
}
FINGERS = ['left_finger_link', 'right_finger_link', 'hand_link']


def make_pose(center, turn=(0.0, 0.0, 0.0, 1.0)):
    pose = Pose()
    pose.position.x, pose.position.y, pose.position.z = center
    pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w = turn
    return pose


class Reach:
    """The arm. Every movement returns True when it has worked."""

    def __init__(self):
        rclpy.init()
        config = MoveItConfigsBuilder('reach', package_name='kit_reach_moveit').moveit_cpp().to_moveit_configs()
        self.moveit = MoveItPy(node_name='arm_tools', config_dict=config.to_dict())
        self.arm = self.moveit.get_planning_component('arm')
        self.hand = self.moveit.get_planning_component('hand')
        self.scene = self.moveit.get_planning_scene_monitor()
        self.line = PlanRequestParameters(self.moveit, 'pilz_lin')

    def move(self, group, parameters=None):
        """Plans to the goal that has been set, and goes there."""
        group.set_start_state_to_current_state()
        if parameters:
            plan = group.plan(single_plan_parameters=parameters)
        else:
            plan = group.plan()
        return bool(plan) and bool(self.moveit.execute(plan.trajectory, controllers=[]))

    def named(self, name):
        """Goes to home, ready, up or down."""
        self.arm.set_goal_state(configuration_name=name)
        return self.move(self.arm)

    def goal(self, x, y, z, hand='forward'):
        """A pose for the point between the fingers."""
        goal = PoseStamped()
        goal.header.frame_id = 'world'
        goal.pose = make_pose((x, y, z), HANDS[hand])
        return goal

    def go(self, x, y, z, hand='forward', straight=False):
        """Brings the point between the fingers to (x, y, z)."""
        self.arm.set_goal_state(pose_stamped_msg=self.goal(x, y, z, hand), pose_link='tool_link')
        return self.move(self.arm, self.line if straight else None)

    def gripper(self, name):
        """open or closed"""
        self.hand.set_goal_state(configuration_name=name)
        return self.move(self.hand)

    def add(self, name, center, shape):
        """Tells MoveIt about a thing in the world."""
        o = CollisionObject(id=name)
        o.header.frame_id = 'world'
        o.primitives.append(shape)
        o.primitive_poses.append(make_pose(center))
        with self.scene.read_write() as scene:
            scene.apply_collision_object(o)

    def add_box(self, name, center, size, extra=0.01):
        """A box, a little bigger than it really is."""
        self.add(name, center, SolidPrimitive(type=SolidPrimitive.BOX, dimensions=[s + extra for s in size]))

    def add_can(self, name, center, height=0.09, radius=0.03):
        """A can. A little shorter, so that it does not touch the floor below it."""
        self.add(name, center, SolidPrimitive(type=SolidPrimitive.CYLINDER, dimensions=[height, radius]))

    def attach(self, name):
        """From now on, this thing belongs to the hand."""
        a = AttachedCollisionObject(link_name='hand_link', touch_links=FINGERS)
        a.object.id = name
        a.object.operation = CollisionObject.ADD
        with self.scene.read_write() as scene:
            scene.process_attached_collision_object(a)

    def detach(self, name):
        """The thing stays where it is, and belongs to the world again."""
        a = AttachedCollisionObject(link_name='hand_link')
        a.object.id = name
        a.object.operation = CollisionObject.REMOVE
        with self.scene.read_write() as scene:
            scene.process_attached_collision_object(a)
`;
const PICK = `"""Takes the can from its stand and puts it on the yellow ring."""
from arm_tools import Reach

X, Y, Z = 0.45, 0.15, 0.17  # the middle of the can

reach = Reach()
reach.add_box('stand', (X, Y, 0.06), (0.10, 0.10, 0.12), extra=0.0)
reach.add_can('can', (X, Y, Z))

# 1. Open the gripper and go to 12 cm in front of the can.
`;
const STEP1 = "print('open', reach.gripper('open'))\nprint('in front of it', reach.go(X - 0.12, Y, Z))\n";
const STEP2 = "\n# 2. Straight to the can.\nprint('at the can', reach.go(X, Y, Z, straight=True))\n";
const STEP3 =
  "\n# 3. Take it and lift it.\nreach.attach('can')\nprint('closed', reach.gripper('closed'))\nprint('lifted', reach.go(X, Y, Z + 0.12, straight=True))\n";
const STEP4 =
  "\n# 4. Put it down on the ring.\nRX, RY = 0.10, -0.45\nprint('above the ring', reach.go(RX, RY, 0.17, hand='right'))\nprint('down', reach.go(RX, RY, 0.05, hand='right', straight=True))\nprint('open', reach.gripper('open'))\nreach.detach('can')\nprint('back', reach.go(RX, RY + 0.12, 0.05, hand='right', straight=True))\n";
const CANS = [
  ['red_can', 0.5, 0.14, '#e5484d'],
  ['green_can', 0.5, 0, '#30a46c'],
  ['blue_can', 0.5, -0.14, '#3e63dd'],
];
const RINGS = [
  [-0.15, 0.46],
  [0, 0.46],
  [0.15, 0.46],
];
const FLOOR = 0.218;
const cansPy = (b) =>
  SHELF_PY(
    b,
    `\n# The middle of each can. They are 10 cm high and 6 cm wide.\nCANS = [\n${CANS.map(([n, x, y]) => `    ('${n}', (${num(x)}, ${num(y)}, ${num(FLOOR + 0.05)})),`).join('\n')}\n]\n\n# The yellow rings on the table: x and y.\nRINGS = [${RINGS.map(([x, y]) => `(${num(x)}, ${num(y)})`).join(', ')}]\n`,
  );
const cansOn = (sys, b) =>
  new Bench(sys, {
    solids: b,
    things: CANS.map(([n, x, y, c]) => can(n, [x, y, FLOOR], c)),
    marks: RINGS.map(([x, y]) => ({ x, y, r: 0.05 })),
    look: [0.22, 0.2, -0.14],
  });
// How many cans stand upright on a ring of their own.
const onRings = (b) =>
  new Set(
    RINGS.map(([x, y]) =>
      b.things.find(
        (c) =>
          !c.held &&
          !c.to &&
          !c.down &&
          Math.hypot(c.tf.t.x - x, c.tf.t.y - y) < 0.03 &&
          Math.abs(c.tf.t.z - 0.05) < 0.004,
      ),
    ).filter(Boolean),
  ).size;
export const CANTABLE = { TOOLS, cansPy, cansOn, onRings };
const CLEAR = `"""Brings three cans from the shelf to the three rings."""
from arm_tools import Reach
from shelf import BOARDS, CANS, RINGS

reach = Reach()

# 1. Tell MoveIt about the boards and the cans.

# 2. For each can: pick it, and place it on a ring.
`;
const CLEARED = `"""Brings three cans from the shelf to the three rings."""
from arm_tools import Reach
from shelf import BOARDS, CANS, RINGS

reach = Reach()
for name, center, size in BOARDS:
    reach.add_box(name, center, size)
for name, center in CANS:
    reach.add_can(name, center)


def must(ok, what):
    if not ok:
        raise SystemExit(f'stuck: {what}')


def pick(name, x, y, z):
    must(reach.gripper('open'), 'open')
    must(reach.go(x - 0.14, y, z), f'in front of {name}')
    must(reach.go(x, y, z, straight=True), f'at {name}')
    reach.attach(name)
    must(reach.gripper('closed'), 'close')
    must(reach.go(x, y, z + 0.02, straight=True), 'lift')
    must(reach.go(x - 0.16, y, z + 0.02, straight=True), 'out')


def place(name, x, y):
    must(reach.go(x, y, 0.17, hand='left'), f'above the ring for {name}')
    must(reach.go(x, y, 0.05, hand='left', straight=True), 'down')
    must(reach.gripper('open'), 'let go')
    reach.detach(name)
    must(reach.go(x, y - 0.12, 0.05, hand='left', straight=True), 'back')


for (name, (x, y, z)), ring in zip(CANS, RINGS):
    pick(name, x, y, z)
    place(name, *ring)
    print(name, 'is on its ring')
reach.named('home')
`;

const CAM = { layers: {}, camera: { yaw: -0.62, pitch: 0.5, dist: 1.85 } };
const arm = (s) => s.sys.arm;
const at = (s, q, d = 0.03) => !!arm(s)?.reach && q.every((v, i) => Math.abs(arm(s).pos[i] - v) < d);
const facing = (s) => qrot(arm(s).tool().q, { x: 0, y: 0, z: 1 });
const motors = async (s, wait = 2200) => {
  await s.background('ros2 launch kit_reach_moveit arm.launch.py', { wait });
};
const home = (s) => rc(s, { overlay: false, cd: false });
// Watches what the arm does wrong, and helps it out of the shelf.
const care = (s) => {
  s.sys.on('bump', () => {
    s.s.hit = s.now;
    arm(s)?.rescue();
    s.tell('The arm has hit something and stopped. We take it out by hand and put it back to `home`.');
  });
  s.sys.on('scene', (m) => {
    s.s.scene = m;
    if (m) for (const id of m.scene.world.keys()) (s.s.known ??= new Set()).add(id);
  });
};
// Does MoveIt know every board, at the right place, and at least `more` bigger?
const covered = (s, more = 0) => {
  const m = s.s.scene;
  if (!m) return false;
  const bodies = m.scene.bodies();
  return s.sys.bench.solids.every((b) =>
    bodies.some(
      (x) =>
        x.kind === 'box' &&
        Math.hypot(x.tf.t.x - b.tf.t.x, x.tf.t.y - b.tf.t.y, x.tf.t.z - b.tf.t.z) < 0.012 &&
        x.d.every((v, i) => v >= b.d[i] + more - 1e-6 && v < b.d[i] + 0.07),
    ),
  );
};
const base = { py: true, keep: true, stage: CAM };
const INSIDE = { x: 0.5, y: 0, z: 0.3 };
export default {
  m1: {
    ...base,
    py: false,
    terms: 2,
    tabs: ['files', 'robot', 'frames'],
    views: ['files', 'robot'],
    stage: { layers: {}, camera: { yaw: -0.6, pitch: 0.4, dist: 1.9 } },
    open: '~/arm/arm.urdf.xacro',
    setup(s) {
      s.write(`~/${FILE}`, ARM);
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/arm\n');
      moved(s);
    },
    steps: [
      {
        acts: {
          sliders: (s) => {
            const j = s.nodes(/joint_state_publisher_gui/)[0].joints;
            let k = 0;
            for (const v of j.values())
              s.sys.sched.after(300 + 200 * k++, () => {
                v.pos = 0.6;
              });
          },
        },
        check: (s) => moved(s)('upper_joint') > 0.15 && moved(s)('lower_joint') > 0.15,
      },
      {
        acts: {
          property: (s) =>
            swap(s, FILE, [
              [
                '  <link name="base_link">',
                '  <xacro:property name="upper" value="0.20"/>\n\n  <link name="base_link">',
              ],
              ['<origin xyz="0 0 0.15"/>', '<origin xyz="0 0 ${upper/2}"/>'],
              ['<box size="0.05 0.05 0.30"/>', '<box size="0.05 0.05 ${upper}"/>'],
              ['<origin xyz="0 0 0.30"/>', '<origin xyz="0 0 ${upper}"/>'],
            ]),
        },
        check: (s) => {
          const t = src(s, FILE);
          const re = /(<xacro:property\s+name="upper"\s+value=")([\d.]+)(")/;
          if (!re.test(t)) return false;
          const m = model(s, t);
          if (!m || !segment(m, 'upper', 0.2, 0.08) || !near(joint(m, 'lower_joint')?.origin.t.z, 0.2))
            return false;
          const m2 = model(s, t.replace(re, '$10.42$3'));
          if (!m2) return false;
          if (segment(m2, 'upper', 0.42, 0.08) && near(joint(m2, 'lower_joint')?.origin.t.z, 0.42))
            return true;
          s.tell(
            'Right for 0.20. But when we change the property to 0.42, not everything follows. Is there still a fixed number somewhere?',
          );
          return false;
        },
      },
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                r.argv[0] === 'xacro' &&
                /arm\.urdf\.xacro/.test(r.line) &&
                r.code === 0 &&
                /0\.05 0\.05 0\.2/.test(r.out),
            ),
      },
      {
        acts: {
          macro: (s) => {
            const t = src(s, FILE);
            const a = t.indexOf('  <joint name="upper_joint"');
            s.write(`~/${FILE}`, `${t.slice(0, a)}${SEGMENT}</robot>\n`);
          },
        },
        check: (s) => {
          const t = src(s, FILE).replace(/<!--[\s\S]*?-->/g, '');
          if (!/<xacro:macro\s/.test(t) || (t.match(/<box\b/g) || []).length > 1) return false;
          const m = model(s, t);
          return (
            !!m && segment(m, 'upper', 0.2, 0.08) && segment(m, 'lower', 0.25, 0.2) && m.joints.length === 2
          );
        },
      },
      {
        acts: {
          wrist: (s) =>
            swap(s, FILE, [
              [
                '</robot>',
                '  <xacro:segment name="wrist" parent="lower" at="0.25" length="0.10" color="blue"/>\n</robot>',
              ],
            ]),
          sliders: (s) => {
            const j = s.nodes(/joint_state_publisher_gui/).at(-1)?.joints;
            s.sys.sched.after(300, () => {
              if (j?.get('wrist_joint')) j.get('wrist_joint').pos = 0.7;
            });
          },
        },
        check: (s) => {
          const m = model(s, src(s, FILE));
          return (
            !!m &&
            segment(m, 'wrist', 0.1, 0.25) &&
            joint(m, 'wrist_joint').parent === 'lower_link' &&
            moved(s)('wrist_joint') > 0.15
          );
        },
      },
      {
        acts: {
          gripper: (s) =>
            swap(s, FILE, [
              [
                '</robot>',
                '\n  <xacro:arg name="gripper" default="false"/>\n  <xacro:if value="$(arg gripper)">\n    <xacro:segment name="gripper" parent="wrist" at="0.10" length="0.04" color="ivory"/>\n  </xacro:if>\n</robot>',
              ],
            ]),
        },
        check: (s) => {
          const t = src(s, FILE);
          const a = model(s, t);
          const b = a && model(s, t, 'gripper:=true');
          return (
            !!b &&
            !a.links.has('gripper_link') &&
            b.links.has('gripper_link') &&
            s
              .progs()
              .some(
                (r) =>
                  /xacro .*gripper:=true/.test(r.line) ||
                  (r.argv[0] === 'xacro' && r.argv.includes('gripper:=true')),
              )
          );
        },
      },
    ],
  },
  m2: {
    ...base,
    terms: 2,
    tabs: ['files', 'robot', 'frames'],
    views: ['files', 'robot'],
    open: '~/arm/planar.py',
    async setup(s) {
      for (const [f, t] of Object.entries({
        'planar.py': PLANAR,
        'test_forward.py': T_FORWARD,
        'test_inverse.py': T_INVERSE,
        'touch.py': TOUCH,
      }))
        s.write(`~/arm/${f}`, t);
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/arm\n');
      new Bench(s.sys, { marks: [{ ...BALL, r: 0.03, ball: true }] });
      await motors(s);
      const a = arm(s);
      a.pos = [0, 0.3, 1.2, 0, 0, 0, 0.04];
      a.cmd = [...a.pos];
    },
    steps: [
      {
        check: (s) =>
          tested(s, 'test_forward') &&
          tryPy(
            s,
            'planar.py',
            'arm',
            'from planar import forward\nx, z = forward(0.7, -1.1)\nprint(f"{x:.4f} {z:.4f}")',
            (o) => /^0\.0414 0\.5887$/m.test(o),
          ),
      },
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                /tf2_echo/.test(r.line) &&
                /world/.test(r.line) &&
                /tool_link/.test(r.line) &&
                /Translation: \[0\.4\d/.test(r.out),
            ),
      },
      {},
      {
        acts: {
          inverse: (s) => {
            const t = src(s, 'arm/planar.py');
            s.write('~/arm/planar.py', `${t.trimEnd()}\n${INVERSE}`);
          },
        },
        check: (s) =>
          tested(s, 'test_inverse') &&
          tryPy(
            s,
            'planar.py',
            'arm',
            'from planar import forward, inverse\nx, z = forward(*inverse(0.21, 0.33))\nprint(f"{x:.4f} {z:.4f} {inverse(0.7, 0.2)} {inverse(0.0, 0.05)}")',
            (o) => /^0\.2100 0\.3300 None None$/m.test(o),
          ),
      },
      {
        check: (s) =>
          ran(s, 'touch.py') &&
          !!arm(s)?.near(BALL, 0.025) &&
          /inverse\s*\(/.test(
            src(s, 'arm/touch.py')
              .replace(/^from.*$/gm, '')
              .replace(/#.*$/gm, ''),
          ),
      },
      {},
    ],
  },
  m3: {
    ...base,
    terms: 2,
    views: ['robot', 'files'],
    tabs: ['files', 'robot', 'graph', 'log'],
    open: '~/reach/reach.py',
    setup(s) {
      home(s);
      s.write('~/reach/reach.py', REACH);
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/reach\n');
      new Bench(s.sys);
      s.sys.on('panelrun', (r) => {
        s.s.panel = { t: s.now, ...r };
      });
    },
    steps: [
      {
        check: (s) =>
          !!s.sys.moveGroup &&
          !!arm(s)?.reach &&
          s.sys.windows.has('rviz') &&
          s.progs().some((r) => /You can start planning now!/.test(r.out)),
      },
      {
        views: ['robot'],
        acts: {
          async panel(s) {
            const m = s.sys.moveGroup;
            const r = m.plan({ goal: { name: 'ready' } });
            m.display(r);
            void m.execute(r).then((code) => s.sys.emit('panelrun', { ...r, code }));
          },
        },
        check: (s) => s.s.panel?.t >= s.s.since && s.s.panel.code === 1 && at(s, STATES.arm.ready),
      },
      {},
      {
        views: ['files', 'robot'],
        acts: {
          up: (s) =>
            swap(s, 'reach/reach.py', [
              [
                '    # Start state, goal state, plan, execute.\n',
                `    # Start state, goal state, plan, execute.\n${FOUR}`,
              ],
            ]),
        },
        check: (s) => ran(s, 'reach.py') && at(s, STATES.arm.up),
      },
      {
        acts: {
          pose: (s) =>
            swap(s, 'reach/reach.py', [["    arm.set_goal_state(configuration_name='up')\n", POSE]]),
        },
        check: (s) => {
          if (!ran(s, 'reach.py') || !arm(s)?.near({ x: 0.4, y: 0.25, z: 0.4 }, 0.02)) return false;
          if (facing(s).x > 0.95) return true;
          s.tell(
            'The hand is at the right point, but it does not point forward. Look at the orientation: y and w are 0.7071.',
          );
          return false;
        },
      },
      { check: (s) => ran(s, 'reach.py') && s.saw(/Unable to sample any valid states for goal tree/) },
      {},
    ],
  },
  m4: {
    ...base,
    terms: 2,
    views: ['files', 'robot'],
    tabs: ['files', 'robot', 'log'],
    open: '~/reach/reach_in.py',
    async setup(s) {
      const b = shelf();
      for (const [f, t] of Object.entries({
        'reach_in.py': REACH_IN,
        'shelf.py': SHELF_PY(b),
        'ask.py': ASK,
      }))
        s.write(`~/reach/${f}`, t);
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/reach\n');
      new Bench(s.sys, { solids: b });
      care(s);
      await motors(s);
    },
    steps: [
      {
        views: ['files', 'robot'],
        check: (s) =>
          ran(s, 'reach_in.py') && s.s.hit >= s.s.since && at(s, STATES.arm.home) && s.now - s.s.hit > 1500,
      },
      {},
      {
        acts: { box: (s) => swap(s, 'reach/reach_in.py', [['    # Write this one.\n', ADD_BOX]]) },
        begin(s) {
          s.mem.bumps = s.sys.bench.bumps;
        },
        check: (s) => {
          if (!ran(s, 'reach_in.py') || !covered(s)) return false;
          if (s.sys.bench.bumps > s.mem.bumps) {
            s.mem.bumps = s.sys.bench.bumps;
            return false;
          }
          return arm(s).near(INSIDE, 0.02) && s.saw(/on the lower floor: True/);
        },
      },
      {},
      {
        acts: {
          padding: (s) => {
            const t = src(s, 'reach/reach_in.py');
            s.write(
              '~/reach/reach_in.py',
              t.replace('dimensions=size', 'dimensions=[s + 0.02 for s in size]'),
            );
          },
        },
        check: (s) =>
          ran(s, 'reach_in.py') &&
          covered(s, 0.0195) &&
          arm(s).near(INSIDE, 0.02) &&
          s.saw(/on the lower floor: True/),
      },
      { check: (s) => ran(s, 'ask.py') && s.saw(/middle False[\s\S]*'left_side'[\s\S]*corner True/) },
    ],
  },
  m5: {
    ...base,
    terms: 2,
    views: ['files', 'robot'],
    tabs: ['files', 'robot', 'log'],
    open: '~/reach/pick.py',
    async setup(s) {
      s.write('~/reach/arm_tools.py', TOOLS);
      s.write('~/reach/pick.py', PICK);
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/reach\n');
      new Bench(s.sys, {
        solids: [box('stand', [0.45, 0.15, 0.06], [0.1, 0.1, 0.12], '#ece7dc')],
        things: [can('can', [0.45, 0.15, 0.12], '#e5484d')],
        marks: [{ x: 0.1, y: -0.45, r: 0.05 }],
        look: [0.2, 0.18, 0.12],
      });
      care(s);
      await motors(s);
      s.s.fresh = () => {
        const b = s.sys.bench;
        const t = b.things[0];
        if (b.held) {
          b.held = null;
          t.held = false;
          arm(s).stall = undefined;
        }
        Object.assign(t, can('can', [0.45, 0.15, 0.12], '#e5484d'), {
          held: false,
          down: false,
          to: null,
          inv: null,
          pts: null,
        });
        const a = arm(s);
        a.pos = [...STATES.arm.home, 0.04];
        a.cmd = [...a.pos];
        a.blocked = null;
      };
      // Each run starts with the can on its stand and the arm at rest.
      s.sys.on('spawn', (p) => {
        if (/^python3?$/.test(p.argv[0]) && p.argv.some((x) => x.endsWith('pick.py'))) {
          s.s.fresh();
          s.s.run = s.now;
          s.s.path = [];
        }
      });
      s.sys.sched.every(100, () => {
        const t = arm(s)?.tool().t;
        if (t && s.s.path) s.s.path.push([s.now, t.x, t.y, t.z]);
      });
    },
    steps: [
      {
        acts: { before: (s) => s.write('~/reach/pick.py', `${src(s, 'reach/pick.py')}${STEP1}`) },
        check: (s) =>
          s.s.run >= s.s.since &&
          arm(s).near({ x: 0.33, y: 0.15, z: 0.17 }, 0.015) &&
          arm(s).pos[6] > 0.036 &&
          facing(s).x > 0.95,
      },
      {
        acts: { line: (s) => s.write('~/reach/pick.py', `${src(s, 'reach/pick.py')}${STEP2}`) },
        check: (s) => {
          const c = s.sys.bench.things[0];
          if (!(s.s.run >= s.s.since) || !arm(s).near({ x: 0.45, y: 0.15, z: 0.17 }, 0.015)) return false;
          if (c.down) {
            s.tell('The can fell over. Did the hand come in a straight line? `straight=True`');
            return false;
          }
          return true;
        },
      },
      {
        acts: { take: (s) => s.write('~/reach/pick.py', `${src(s, 'reach/pick.py')}${STEP3}`) },
        check: (s) => {
          const c = s.sys.bench.things[0];
          return s.s.run >= s.s.since && c.held && c.tf.t.z > 0.27 && s.s.scene?.scene.held.has('can');
        },
      },
      {},
      {
        acts: { place: (s) => s.write('~/reach/pick.py', `${src(s, 'reach/pick.py')}${STEP4}`) },
        check: (s) => {
          const c = s.sys.bench.things[0];
          if (
            !(s.s.run >= s.s.since) ||
            c.held ||
            c.to ||
            Math.hypot(c.tf.t.x - 0.1, c.tf.t.y + 0.45) > 0.025
          )
            return false;
          if (c.down) {
            s.tell(
              'The can is in the right place, but it lies on its side. Lower it straight, and move straight back after opening.',
            );
            return false;
          }
          if (s.s.scene?.scene.held.size) {
            s.tell(
              "The can stands on the ring, but MoveIt still thinks it is in the hand. Something like `reach.detach('can')` is missing.",
            );
            return false;
          }
          return Math.abs(c.tf.t.z - 0.05) < 0.004 && arm(s).tool().t.y > -0.36;
        },
      },
    ],
  },
  m6: {
    ...base,
    boss: true,
    terms: 2,
    views: ['files', 'robot'],
    tabs: ['files', 'robot', 'log'],
    stage: { layers: {}, camera: { yaw: -0.5, pitch: 0.62, dist: 2.35 } },
    open: '~/reach/clear.py',
    async setup(s) {
      const b = shelf();
      s.write('~/reach/arm_tools.py', TOOLS);
      s.write('~/reach/clear.py', CLEAR);
      s.write('~/reach/shelf.py', cansPy(b));
      s.write('~/.bashrc', 'source /opt/ros/lyrical/setup.bash\ncd ~/reach\n');
      cansOn(s.sys, b);
      care(s);
      await motors(s);
    },
    steps: [
      {
        patience: 160,
        acts: { clear: (s) => s.write('~/reach/clear.py', CLEARED) },
        checks: [
          { ok: (s) => onRings(s.sys.bench) === 3 },
          { ok: (s) => s.s.passed?.has(0) && !s.sys.bench.knocked.length && s.sys.bench.drops === 0 },
          { ok: (s) => s.s.passed?.has(0) && s.sys.bench.bumps === 0 },
          { ok: (s) => covered(s, 0) },
        ],
      },
    ],
  },
};
