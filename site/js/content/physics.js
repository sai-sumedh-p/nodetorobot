// Programs and models of the physics lab.
export const BALANCE = `"""Keeps a robot on two wheels upright."""
from math import asin

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu, JointState
from std_msgs.msg import Float64MultiArray

RADIUS = 0.05   # of the wheels, in metres

# Play with these four numbers. What happens without the last two?
LEAN, TURN, SPEED, PLACE = 4.0, 0.3, 0.6, 0.6


class Balance(Node):
    def __init__(self):
        super().__init__('balance')
        self.place = self.speed = 0.0
        self.motors = self.create_publisher(Float64MultiArray, '/effort_controller/commands', 10)
        self.create_subscription(JointState, 'joint_states', self.on_wheels, 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)

    def on_wheels(self, msg):
        self.place = sum(msg.position) / 2 * RADIUS
        self.speed = sum(msg.velocity) / 2 * RADIUS

    def on_imu(self, msg):
        q = msg.orientation
        lean = asin(2 * (q.w * q.y - q.z * q.x))      # forward is positive
        effort = (LEAN * lean + TURN * msg.angular_velocity.y
                  + SPEED * self.speed + PLACE * self.place)
        if abs(lean) > 0.8:
            effort = 0.0      # it has fallen: motors off
        self.motors.publish(Float64MultiArray(data=[effort, effort]))


rclpy.init()
try:
    rclpy.spin(Balance())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
export const WALK = `"""Makes four legs trot: two diagonal legs swing while the other two push."""
from math import cos, pi, sin

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Float64MultiArray

STEPS = 4.0          # per second
SWING, LIFT = 0.2, 0.65        # rad. A swing of 0.35 is faster, but it trips
HIP, KNEE = -0.65, 1.3         # the pose in which it stands

# front left, front right, rear left, rear right
PHASE = [0.0, pi, pi, 0.0]


class Walk(Node):
    def __init__(self):
        super().__init__('walk')
        self.t = 0.0
        self.legs = self.create_publisher(Float64MultiArray, '/position_controller/commands', 10)
        self.create_timer(0.01, self.tick)

    def tick(self):
        self.t += 0.01
        grow = min(1.0, self.t / 0.6)          # begin gently
        data = []
        for phase in PHASE:
            a = 2 * pi * STEPS * self.t + phase
            data.append(HIP + grow * SWING * cos(a))
            data.append(KNEE + grow * LIFT * max(0.0, sin(a)))
        self.legs.publish(Float64MultiArray(data=data))


rclpy.init()
try:
    rclpy.spin(Walk())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
export const HOVER = `"""Holds a drone at one height, and keeps it level."""
from math import asin, atan2

import rclpy
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu
from std_msgs.msg import Float64MultiArray

MASS = 0.52      # kg
HEIGHT = 0.8     # metres. Try 1.5
LEAN, BRAKE = 2.6, 0.42


class Hover(Node):
    def __init__(self):
        super().__init__('hover')
        self.z = self.climb = 0.0
        self.motors = self.create_publisher(Float64MultiArray, '/thrust_controller/commands', 10)
        self.create_subscription(Odometry, 'ground_truth', self.on_place, 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)

    def on_place(self, msg):
        self.z = msg.pose.pose.position.z
        self.climb = msg.twist.twist.linear.z

    def on_imu(self, msg):
        q, w = msg.orientation, msg.angular_velocity
        roll = atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x ** 2 + q.y ** 2))
        pitch = asin(max(-1.0, min(1.0, 2 * (q.w * q.y - q.z * q.x))))
        lift = MASS * (9.81 + 6 * (HEIGHT - self.z) - 4 * self.climb) / 4
        r = 0.9 * MASS * (-LEAN * roll - BRAKE * w.x)
        p = 0.9 * MASS * (-LEAN * pitch - BRAKE * w.y)
        y = -0.3 * MASS * w.z
        # front left, front right, rear left, rear right
        thrust = [lift + r - p - y, lift - r - p + y, lift + r + p + y, lift - r + p - y]
        self.motors.publish(Float64MultiArray(data=[max(0.0, min(5.0, t)) for t in thrust]))


rclpy.init()
try:
    rclpy.spin(Hover())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
/** A program that repeats moves of an arm. way: [angles and gripper..., seconds] for each move. */
export const movesProgram = (way) => `"""Repeats moves of the SO-101 arm, one after the other."""
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import Float64MultiArray

# pan, lift, elbow, wrist, roll, gripper (rad), and how long the move takes (s)
MOVES = [
${way.map((m) => `    (${m.map((x, i) => (i === m.length - 1 ? x.toFixed(1) : x.toFixed(3))).join(', ')}),`).join('\n')}
]


class Moves(Node):
    def __init__(self):
        super().__init__('moves')
        self.motors = self.create_publisher(
            Float64MultiArray, '/position_controller/commands', 10)
        self.number = 0
        self.t = 0.0
        self.start = list(MOVES[0][:-1])
        self.create_timer(0.02, self.step)

    def step(self):
        *goal, seconds = MOVES[self.number]
        self.t += 0.02
        u = min(1.0, self.t / seconds)
        u = u * u * (3 - 2 * u)          # start and stop gently
        now = [a + (b - a) * u for a, b in zip(self.start, goal)]
        self.motors.publish(Float64MultiArray(data=now))
        if self.t >= seconds:
            self.start, self.t = goal, 0.0
            self.number += 1
            if self.number == len(MOVES):
                self.get_logger().info('Done. Starting again.')
                self.number = 0


rclpy.init()
try:
    rclpy.spin(Moves())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
export const OWN = `<mujoco model="pendulum">\n  <compiler angle="degree"/>\n  <option timestep="0.002"/>\n  <worldbody>\n    <geom name="floor" type="plane" size="0 0 .05"/>\n    <body name="stand" pos="0 0 .5">\n      <geom type="box" size=".03 .03 .03" rgba=".2 .21 .23 1"/>\n      <body name="arm">\n        <joint name="shoulder" type="hinge" axis="0 1 0" damping=".002"/>\n        <geom type="capsule" fromto="0 0 0 .22 0 0" size=".014" rgba="1 .76 .1 1"/>\n        <body name="forearm" pos=".22 0 0">\n          <joint name="elbow" type="hinge" axis="0 1 0" damping=".001"/>\n          <geom type="capsule" fromto="0 0 0 .18 0 0" size=".011" rgba=".24 .42 .94 1"/>\n          <geom type="sphere" pos=".18 0 0" size=".03" rgba=".88 .19 .09 1"/>\n        </body>\n      </body>\n    </body>\n  </worldbody>\n  <actuator>\n    <motor joint="shoulder" ctrllimited="true" ctrlrange="-2 2"/>\n  </actuator>\n</mujoco>\n`;

// A first program for a model of one's own, with the names of its motors.
export const num = (x) => (Number.isInteger(x) ? `${x}.0` : String(Number(x.toFixed(3))));
export const HEAD = (doc, more) => `"""${doc}"""
${more}import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
`;
// Motors that follow an angle need only the angle. Motors that push with a force
// need a controller, or a robot dog falls over at once.
export const pushes = (motors) => motors.length > 0 && motors.every((m) => !m.angle && m.joint);
/** loose: the robot stands on the floor by itself, and would fall if its joints swing. */
export const moveProgram = (motors, topic, loose = false) =>
  pushes(motors)
    ? `${HEAD(`${loose ? 'Holds every joint of your model at its first angle.' : 'Swings every joint of your model a little.'} The motors push with a\nforce, so the program must pull each joint to its goal, like a spring with a brake.`, 'from math import sin\n\n')}from sensor_msgs.msg import JointState
from std_msgs.msg import Float64MultiArray

# Every motor: its joint, its largest force, its first angle.
MOTORS = [
${motors.map((m) => `    (${JSON.stringify(m.joint.name)}, ${num(m.hi)}, ${num(m.joint.first)}),`).join('\n')}
]
BEND = 0.4      # this many rad away, a motor uses all its force
BRAKE = 0.04    # makes the spring soft. Try 0
SWING = ${loose ? '0.0     # rad. Try 0.1: every joint swings, but this robot may fall' : '0.25    # how far every joint swings, in rad'}


class Hold(Node):
    def __init__(self):
        super().__init__('hold')
        self.out = self.create_publisher(Float64MultiArray, '${topic}', 10)
        self.create_subscription(JointState, 'joint_states', self.on_joints, 10)
        self.start = None

    def on_joints(self, msg):
        now = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        if self.start is None or now < self.start:
            self.start = now
        t = now - self.start
        far = SWING * min(1.0, t / 2)      # begin gently
        angle = dict(zip(msg.name, msg.position))
        speed = dict(zip(msg.name, msg.velocity))
        force = []
        for i, (name, most, first) in enumerate(MOTORS):
            goal = first + far * sin(t - 0.6 * i)
            pull = most / BEND * (goal - angle[name] - BRAKE * speed[name])
            force.append(min(most, max(-most, pull)))
        self.out.publish(Float64MultiArray(data=force))


rclpy.init()
try:
    rclpy.spin(Hold())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`
    : `${HEAD('Moves the motors of your model, one a little later than the other.', 'from math import sin\n\n')}from std_msgs.msg import Float64MultiArray

# Every motor: name, smallest and largest value, value at the start.
MOTORS = [
${motors.map((m) => `    (${JSON.stringify(m.name)}, ${num(m.lo)}, ${num(m.hi)}, ${num(m.start)}),`).join('\n')}
]
PART = 0.25     # how much of its range a motor uses


class Move(Node):
    def __init__(self):
        super().__init__('move')
        self.out = self.create_publisher(Float64MultiArray, '${topic}', 10)
        self.t = 0.0
        self.create_timer(0.02, self.step)

    def step(self):
        self.t += 0.02
        grow = min(1.0, self.t / 2)      # begin gently
        goal = []
        for i, (name, low, high, start) in enumerate(MOTORS):
            far = PART * (high - low) / 2 * grow
            goal.append(min(high, max(low, start + far * sin(self.t - 0.6 * i))))
        self.out.publish(Float64MultiArray(data=goal))


rclpy.init()
try:
    rclpy.spin(Move())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
