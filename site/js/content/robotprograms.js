// ROS 2 programs for robots that somebody opens in the physics lab: a dog walks, a drone climbs and sinks.
// The numbers come from the model itself. Until 26 December 2026, the program of the Go2 only held the dog
// where it was, and a visitor said: nothing is happening here.
import { HEAD, num, pushes } from './physics.js';

const END = (name) => `

rclpy.init()
try:
    rclpy.spin(${name}())
except (KeyboardInterrupt, ExternalShutdownException):
    pass      # Ctrl+C ends it
`;
const CLOCK = `now = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        if self.start is None or now < self.start:
            self.start = now`;

/** dog: a DogWalk from sim/labbrains.js, which has found the legs in the model. */
export function walkProgram(dog, topic) {
  const { ph, legs } = dog;
  const { motors } = ph;
  const force = pushes(motors);
  const three = (l, f) => `(${l.motors.map(f).join(', ')})`;
  const rows = legs.map((l) => {
    const names = three(l, (i) => JSON.stringify(motors[i].joint.name));
    const first = three(l, (i) => num(motors[i].joint.first));
    const sign = three(l, (_, k) => l.sign[k]);
    const phase = l.front === l.left ? '0.0' : 'pi';
    return `    (${names}, ${first}, ${sign},\n     ${l.left}, ${phase}, ${l.knee}, (${num(l.foot[0])}, ${num(l.foot[1])})),`;
  });
  const stiff = 1.77 * ph.m.body_subtreemass[1] * 9.81 * dog.high;
  const [a, b] = legs[0].long;
  const names = motors.map((m) => `    ${JSON.stringify(m.joint.name)}${force ? `: ${num(m.hi)}` : ''},`);
  return `${HEAD('Lets a robot dog walk. Two diagonal feet push the floor back while the other two swing.', 'from math import acos, atan2, cos, hypot, pi, sin\n\n')}from sensor_msgs.msg import JointState
from std_msgs.msg import Float64MultiArray

STRIDE = ${num(dog.gait.stride)}    # length of a step in metres. Try -0.2: it walks backwards
TURN = 0.0      # try 0.5 to walk in a curve to the left, or -0.5 to the right
STEPS = ${num(dog.gait.steps)}     # per second
LIFT = ${num(dog.gait.lift)}    # how high a foot swings, in metres
${force ? `STIFF = ${num(stiff)}    # how hard a joint pulls towards its goal, in Nm for each rad\nBRAKE = 0.02    # makes that spring soft\n` : ''}UPPER, LOWER = ${num(a)}, ${num(b)}    # the two parts of a leg

# ${force ? 'Every motor, and its largest force.' : 'Every motor.'}
MOTORS = ${force ? '{' : '['}
${names.join('\n')}
${force ? '}' : ']'}
# Every leg: hip, thigh and calf, their first angles, their directions,
# left (1) or right (-1), when it swings, its knee, and where its foot stands.
LEGS = [
${rows.join('\n')}
]


def bend(x, z, knee):
    """The angles of both parts of a leg when its foot is at (x, z): the law of cosines."""
    far = min(hypot(x, z), 0.995 * (UPPER + LOWER))
    upper = atan2(x, -z) + knee * acos((UPPER**2 + far**2 - LOWER**2) / (2 * UPPER * far))
    lower = atan2(x - UPPER * sin(upper), -(z + UPPER * cos(upper)))
    return upper, lower


class Walk(Node):
    def __init__(self):
        super().__init__('walk')
        self.out = self.create_publisher(Float64MultiArray, '${topic}', 10)
        self.create_subscription(JointState, 'joint_states', self.on_joints, 10)
        self.start = None

    def goals(self, t):
        goal = {}
        grow = min(1.0, t / 2)      # begin with small steps
        for names, first, sign, left, phase, knee, (x, z) in LEGS:
            a = (2 * pi * STEPS * t + phase) % (2 * pi)
            if a < pi:      # in the air, from the back to the front
                along, up = -cos(a), LIFT * sin(a)
            else:           # on the floor, evenly back
                along, up = 1 - 2 * (a - pi) / pi, -0.01
            step = STRIDE / 2 * (1 - left * TURN)
            upper0, lower0 = bend(x, z, knee)
            upper, lower = bend(x + grow * step * along, z + grow * up, knee)
            turn = (0.0, upper0 - upper, upper - upper0 - lower + lower0)
            for i in range(3):
                goal[names[i]] = first[i] + sign[i] * turn[i]
        return goal

    def on_joints(self, msg):
        ${CLOCK}
        goal = self.goals(now - self.start)
${
  force
    ? `        soon = self.goals(now - self.start + 0.01)
        angle = dict(zip(msg.name, msg.position))
        speed = dict(zip(msg.name, msg.velocity))
        data = []
        for name, most in MOTORS.items():
            wish = (soon[name] - goal[name]) / 0.01      # how fast the joint should be now
            pull = STIFF * (soon[name] - angle[name] + BRAKE * (wish - speed[name]))
            data.append(min(most, max(-most, pull)))
        self.out.publish(Float64MultiArray(data=data))`
    : `        self.out.publish(Float64MultiArray(data=[goal[name] for name in MOTORS]))`
}
${END('Walk')}`;
}

/** drone: a Flyer from sim/labbrains.js, which has measured what its motors do. */
export function flyProgram(drone, topic) {
  const { motors } = drone.ph;
  const rows = drone.inverse.map((r) => `    (${r.map((x) => Number(x.toPrecision(4))).join(', ')}),`);
  const [low, most] = [drone.high, motors.slice(0, 4).map((m) => `(${num(m.lo)}, ${num(m.hi)})`)];
  const rest = motors.length > 4 ? ` + [0.0] * ${motors.length - 4}` : '';
  return `${HEAD('Lets a drone climb and sink, and keeps it level and above its place.', 'from math import asin, atan2, cos, pi\n\n')}from nav_msgs.msg import Odometry
from std_msgs.msg import Float64MultiArray

LOW, HIGH = ${num(low)}, ${num(low + 0.5)}    # it flies between these heights, in metres
SECONDS = 6.0           # up and down again
LEVEL, BRAKE = 9.0, 5.0      # how it answers to a lean. Try a BRAKE of 1

# Which part every motor has in climbing, rolling, pitching and turning.
MIX = [
${rows.join('\n')}
]
LIMITS = [${most.join(', ')}]
G = 9.81


class Fly(Node):
    def __init__(self):
        super().__init__('fly')
        self.out = self.create_publisher(Float64MultiArray, '${topic}', 10)
        self.create_subscription(Odometry, 'ground_truth', self.on_place, 10)
        self.start = None
        self.home = None

    def on_place(self, msg):
        ${CLOCK}
            self.home = msg.pose.pose.position
        p, q = msg.pose.pose.position, msg.pose.pose.orientation
        v, w = msg.twist.twist.linear, msg.twist.twist.angular
        roll = atan2(2 * (q.w * q.x + q.y * q.z), 1 - 2 * (q.x**2 + q.y**2))
        pitch = asin(max(-1.0, min(1.0, 2 * (q.w * q.y - q.z * q.x))))

        wave = (1 - cos(2 * pi * (now - self.start) / SECONDS)) / 2
        goal = LOW + (HIGH - LOW) * wave
        # Leaning forwards moves it ahead, and leaning to a side moves it there.
        ahead = max(-0.1, min(0.1, 0.05 * (self.home.x - p.x) - 0.1 * v.x))
        aside = max(-0.1, min(0.1, 0.05 * (self.home.y - p.y) - 0.1 * v.y))
        need = (
            G + 4 * (goal - p.z) - 4 * v.z,
            LEVEL * (-aside - roll) - BRAKE * w.x,
            LEVEL * (ahead - pitch) - BRAKE * w.y,
            -2 * w.z,
        )
        data = []
        for row, (least, most) in zip(MIX, LIMITS):
            push = sum(a * b for a, b in zip(row, need))
            data.append(min(most, max(least, push)))
        self.out.publish(Float64MultiArray(data=data${rest}))
${END('Fly')}`;
}
