<!-- Challenges with a measured score. The format is explained in challenges.js. -->

# race
title: The fastest lap
area: drive
hard: 2
minutes: 40
goal: Drive Kit through nine gates and back to the dock, as fast as you can.
what: Path tracking, odometry and gyro
unit: s
digits: 1
less: yes
gold: 44
silver: 60
bronze: 110
@rules
The gates are rings on the floor, half a metre wide. Kit must pass them in order: red is the next one. The last ring is the dock.

- `/gates` (`geometry_msgs/PoseArray`) has the middle of every gate, measured from where Kit starts. They move a little for every run.
- Kit drives at most 0.6 m/s and turns at most 2.5 rad/s.
- The odometry drifts a little. After a whole lap it is wrong by the width of a hand.
- Every bump costs 5 seconds.
- The clock starts with your first command on `/cmd_vel`.

The program in the editor works, but it stops at every gate and turns on the spot.
@end
@file ~/race.py
"""Turns towards the next gate, then drives straight to it."""
from math import atan2, hypot, pi

import rclpy
from geometry_msgs.msg import PoseArray, Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile


def yaw_of(q):
    return atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


def wrap(a):
    return (a + pi) % (2 * pi) - pi


class Race(Node):
    def __init__(self):
        super().__init__('race')
        self.gates = []
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(PoseArray, 'gates', self.on_gates, latched)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)

    def on_gates(self, msg):
        self.gates = [(p.position.x, p.position.y) for p in msg.poses]

    def on_odom(self, msg):
        if not self.gates:
            return
        me = msg.pose.pose
        x, y = self.gates[0]
        dx, dy = x - me.position.x, y - me.position.y
        if hypot(dx, dy) < 0.1 and len(self.gates) > 1:
            self.gates.pop(0)
            return
        turn = wrap(atan2(dy, dx) - yaw_of(me.orientation))
        cmd = Twist()
        cmd.angular.z = max(-1.0, min(1.0, 2.0 * turn))
        if abs(turn) < 0.3:
            cmd.linear.x = 0.35
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Race())
@end
@run 1 python3 ~/race.py
@hint Every stop costs time twice: for braking and for speeding up. Let Kit turn while it drives, and slow down only for sharp corners.
@hint The odometry drifts, most of all its angle. The gyro in `/imu` does not: its orientation is exact here. Take the speed from `/odom` and the direction from `/imu`, and add up your own position.
@hint A gate is a ring, not a point. As soon as you are inside, aim at the next one. Better still: aim at the side of the ring that is closer to the next gate.
@solution ~/race.py
"""Never stops: aims ahead, cuts the corners, and trusts the gyro."""
from math import atan2, cos, hypot, pi, sin

import rclpy
from geometry_msgs.msg import PoseArray, Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, qos_profile_sensor_data
from sensor_msgs.msg import Imu

TOP, TURN = 0.6, 2.5      # what Kit can do
RING = 0.25               # radius of a gate


def yaw_of(q):
    return atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


def wrap(a):
    return (a + pi) % (2 * pi) - pi


class Race(Node):
    def __init__(self):
        super().__init__('race')
        self.gates, self.at = [], 0
        self.x = self.y = 0.0
        self.yaw = self.last = None
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(PoseArray, 'gates', self.on_gates, latched)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)

    def on_gates(self, msg):
        self.gates = [(p.position.x, p.position.y) for p in msg.poses]

    def on_imu(self, msg):
        self.yaw = yaw_of(msg.orientation)

    def on_odom(self, msg):
        t = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        if self.yaw is None or not self.gates or self.at == len(self.gates):
            self.last = t
            return
        # Speed from the wheels, direction from the gyro: almost no drift.
        if self.last is not None:
            step = msg.twist.twist.linear.x * (t - self.last)
            self.x += step * cos(self.yaw)
            self.y += step * sin(self.yaw)
        self.last = t
        self.steer()

    def steer(self):
        gx, gy = self.gates[self.at]
        if hypot(gx - self.x, gy - self.y) < RING - 0.07:
            self.at += 1
            if self.at == len(self.gates):
                self.pub.publish(Twist())
                return
            gx, gy = self.gates[self.at]
        # Aim at the side of the ring that is closer to the gate after it.
        if self.at + 1 < len(self.gates):
            nx, ny = self.gates[self.at + 1]
            d = hypot(nx - gx, ny - gy)
            gx += 0.1 * (nx - gx) / d
            gy += 0.1 * (ny - gy) / d
        turn = wrap(atan2(gy - self.y, gx - self.x) - self.yaw)
        cmd = Twist()
        cmd.angular.z = max(-TURN, min(TURN, 5.0 * turn))
        cmd.linear.x = TOP if abs(turn) < 1.2 else 0.3
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Race())
@end
@after
This is **path tracking** in its simplest form: aim at a point ahead and turn towards it. *Pure pursuit*, which Nav2 uses in its Regulated Pure Pursuit controller, does the same with a point that moves along a planned path.

The second lesson is about sensors. Each one is good at something: the wheels at distances, the gyro at angles. Robots combine them. The challenge "Where am I?" goes further.
@end

# stop
title: The closest stop
area: control
hard: 1
minutes: 25
goal: Race towards a wall and stop as close to it as you can, without touching it.
what: Braking distance, noise and filters
unit: mm
digits: 1
less: yes
gold: 6
silver: 25
bronze: 150
@rules
Kit stands more than five metres from a wall and looks straight at it. You have 12 seconds, so creeping does not work.

- `/scan` measures the distance ten times per second, with a noise of about 6 mm per ray. It is measured from the middle of Kit. Kit's radius is 18 cm.
- Kit speeds up and slows down with at most 1.6 m/s². Its top speed is 0.6 m/s.
- Touching the wall ends the run without a score.
- The score is the gap when Kit has stood still for a moment.
@end
@file ~/stop.py
"""Drives until the wall is near, then stops."""
import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Stop(Node):
    def __init__(self):
        super().__init__('stop')
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)

    def on_scan(self, msg):
        ahead = msg.ranges[0]          # the ray that looks straight forward
        cmd = Twist()
        if ahead > 0.40:
            cmd.linear.x = 0.6
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Stop())
@end
@run 1 python3 ~/stop.py
@hint How far does Kit roll while it brakes? From speed v it needs v² / (2 · 1.6) metres. Turned round: with d metres left it may drive at most √(2 · 1.6 · d).
@hint One ray is noisy. All rays that hit the same wall know its distance: r · cos(angle). The median of many of them is much calmer than one, and it does not care about a crate at the side.
@hint Between two scans Kit drives up to 6 cm. `/odom` tells you 25 times per second how fast it is, so you can count the distance down between the scans.
@solution ~/stop.py
"""Brakes along the curve v = sqrt(2 a d), and counts between the scans."""
from math import cos, sqrt
from statistics import median

import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan

RADIUS = 0.18
BRAKE = 1.2          # m/s², less than Kit can do
MARGIN = 0.002       # what we leave on purpose


class Stop(Node):
    def __init__(self):
        super().__init__('stop')
        self.gap = None
        self.done = False
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)

    def on_scan(self, msg):
        wall = []
        for i, r in enumerate(msg.ranges):
            c = cos(msg.angle_min + i * msg.angle_increment)
            if c > 0.9 and r < msg.range_max:
                wall.append(r * c)
        if not wall:
            return
        seen = median(wall) - RADIUS
        # Believe the first scan, then let every new one correct a little.
        self.gap = seen if self.gap is None else self.gap + 0.25 * (seen - self.gap)

    def on_odom(self, msg):
        if self.gap is None:
            return
        self.gap -= msg.twist.twist.linear.x * 0.04      # 25 times per second
        left = max(0.0, self.gap - MARGIN)
        self.done = self.done or left < 0.001        # near enough: stay there
        cmd = Twist()
        if not self.done:
            cmd.linear.x = max(0.004, min(0.6, sqrt(2 * BRAKE * left), 3.0 * left))
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Stop())
@end
@after
You have used three ideas that are in nearly every motion controller:

1. **A braking curve.** The allowed speed depends on the distance that is left: v = √(2·a·d).
2. **Averages instead of single values.** Twenty noisy rays are better than one good one.
3. **Predict and correct.** Between two measurements you count on. Every new measurement pulls the estimate back. With the right weights this is a Kalman filter.
@end

# estimate
title: Where am I?
area: data
hard: 3
minutes: 60
goal: Combine slipping wheels, a drifting gyro and a noisy beacon into one good position.
what: Sensor fusion, Kalman filters, outliers
unit: cm
digits: 1
less: yes
gold: 9
silver: 15
bronze: 50
@rules
A robot drives through a hall for one minute. You do not steer it. You only listen to its sensors, and say where it is:

- `/wheels` (`geometry_msgs/TwistStamped`), 25 times per second: the speed, up to 10% too high. Sometimes the wheels slip, and then it is far too high.
- `/imu` (`sensor_msgs/Imu`), 50 times per second: the turn rate, with noise and a constant error of up to 0.06 rad/s.
- `/beacon` (`geometry_msgs/PointStamped`), once per second: the position, give or take 12 cm. Now and then it is wrong by a metre or more.
- `/start_pose` (`geometry_msgs/PoseStamped`), kept for late listeners: where the robot stands at the start.

Publish your estimate on `/estimate` (`geometry_msgs/PoseStamped`), as often as you like. The score is the typical distance (root mean square) between your estimate and the truth, measured ten times per second after the first five seconds.
@end
@file ~/estimate.py
"""Believes the beacon, and nothing else."""
import rclpy
from geometry_msgs.msg import PointStamped, PoseStamped
from rclpy.node import Node


class Estimate(Node):
    def __init__(self):
        super().__init__('estimate')
        self.pub = self.create_publisher(PoseStamped, 'estimate', 10)
        self.create_subscription(PointStamped, 'beacon', self.on_beacon, 10)

    def on_beacon(self, msg):
        out = PoseStamped(header=msg.header)
        out.pose.position = msg.point
        self.pub.publish(out)


rclpy.init()
rclpy.spin(Estimate())
@end
@run 1 python3 ~/estimate.py
@hint Start without the beacon: add up speed and turn rate from the start pose. Look at the error in the live line. It begins small and grows. The beacon is the opposite: never very good, but it does not get worse.
@hint The robot stands still until your first estimate. While it stands, the gyro shows only its constant error. Average it before you publish anything.
@hint In a Kalman filter, a beacon reading that is much further away than the filter thinks possible is thrown away. Compare the distance with the uncertainty of filter and beacon together.
@hint Plot `/wheels/twist/linear/x`. No motor can jump by 80% between two messages. A jump like that is the beginning of a slip, a jump down is its end. If you know how large the jump was, you even know the true speed in between.
@solution ~/estimate.py
"""An extended Kalman filter: position, direction, and the wheels' error."""
from math import atan2, cos, sin

import numpy as np
import rclpy
from geometry_msgs.msg import PointStamped, PoseStamped, TwistStamped
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, qos_profile_sensor_data
from sensor_msgs.msg import Imu

JUMP = 0.12         # m/s between two messages: no motor can do this
DT = 0.02           # the gyro comes 50 times per second


class Estimate(Node):
    def __init__(self):
        super().__init__('estimate')
        self.x = None                    # x, y, yaw, gyro error, wheel scale
        self.P = np.diag([1e-4, 1e-4, 1e-4, 1e-4, 4e-3])
        self.v = self.last = 0.0
        self.slip = 1.0                  # how much too fast the wheels turn
        self.still = []
        self.pub = self.create_publisher(PoseStamped, 'estimate', 10)
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(PoseStamped, 'start_pose', self.on_start, latched)
        self.create_subscription(TwistStamped, 'wheels', self.on_wheels, 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)
        self.create_subscription(PointStamped, 'beacon', self.on_beacon, 10)

    def on_start(self, msg):
        p, q = msg.pose.position, msg.pose.orientation
        self.x = np.array([p.x, p.y, 2 * atan2(q.z, q.w), 0.0, 1.07])

    def on_wheels(self, msg):
        v = msg.twist.linear.x
        if v - self.last > JUMP:                 # a slip begins
            self.slip = v / max(self.last, 0.05)
        elif self.last - v > JUMP:               # and ends
            self.slip = 1.0
        self.last = v
        self.v = v / self.slip

    def on_imu(self, msg):
        if self.x is None:
            return
        rate = msg.angular_velocity.z
        if self.still is not None:       # the robot waits: learn the gyro's error
            self.still.append(rate)
            if len(self.still) < 150:
                return
            self.x[3] = np.mean(self.still)
            self.still = None
        self.predict(rate)
        out = PoseStamped()
        out.header.stamp, out.header.frame_id = msg.header.stamp, 'map'
        out.pose.position.x, out.pose.position.y = float(self.x[0]), float(self.x[1])
        out.pose.orientation.z = sin(self.x[2] / 2)
        out.pose.orientation.w = cos(self.x[2] / 2)
        self.pub.publish(out)

    def predict(self, rate):
        x = self.x
        d = self.v / x[4] * DT           # what the wheels say, corrected
        x[2] += (rate - x[3]) * DT
        c, s = cos(x[2]), sin(x[2])
        x[0] += d * c
        x[1] += d * s
        F = np.eye(5)
        F[0, 2], F[1, 2] = -d * s, d * c
        F[0, 4], F[1, 4] = -d * c / x[4], -d * s / x[4]
        F[2, 3] = -DT
        self.P = F @ self.P @ F.T + np.diag([1e-6, 1e-6, 5e-7, 1e-11, 1e-10])

    def on_beacon(self, msg):
        if self.x is None or self.still is not None:
            return
        off = np.array([msg.point.x, msg.point.y]) - self.x[:2]
        S = self.P[:2, :2] + np.eye(2) * 0.12 ** 2
        if off @ np.linalg.solve(S, off) > 12:       # not possible: throw it away
            return
        K = self.P[:, :2] @ np.linalg.inv(S)
        self.x = self.x + K @ off
        self.P = self.P - K @ S @ K.T


rclpy.init()
rclpy.spin(Estimate())
@end
@after
This is what `robot_localization` does on thousands of robots: an **extended Kalman filter** with a motion model and several sensors. Three things made the difference, and they do on real robots, too:

- **Constant errors are states.** The filter does not only estimate where the robot is. It also estimates how wrong its sensors are.
- **Reject what cannot be true.** One wild measurement can ruin a minute of good ones.
- **Use the quiet moments.** While a robot stands still, its gyro can be calibrated for free.
@end

# radio
title: The thin radio link
area: data
hard: 2
minutes: 45
goal: Send Kit's laser scans over a radio link with as few bytes as possible.
what: Encoding, precision, two programs that must agree
unit: bytes
digits: 0
less: yes
gold: 100
silver: 150
bronze: 400
@rules
Kit drives through the depot. Its scans must reach the control room, but the radio link is thin. You write both ends:

- `pack.py` runs on the robot. It hears `/scan` and publishes on `/radio` (`std_msgs/UInt8MultiArray`).
- `unpack.py` runs in the control room. It hears **only** `/radio` and publishes the scan again, on `/scan_far` (`sensor_msgs/LaserScan`).

Only the 180 ranges are compared. Every ray must be right within 2 cm, and a ray without an echo (`inf`) must stay one. At most 2% of the scans may be wrong, and at least 95% must arrive before the next scan.

The score is the average size of everything on `/radio`, per scan, during 30 seconds. An empty message already has 16 bytes.
@end
@file ~/pack.py
"""On the robot: every range as a number of millimetres, two bytes each."""
import struct
from math import isinf

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan
from std_msgs.msg import UInt8MultiArray


class Pack(Node):
    def __init__(self):
        super().__init__('pack')
        self.pub = self.create_publisher(UInt8MultiArray, 'radio', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)

    def on_scan(self, msg):
        mm = [65535 if isinf(r) else round(r * 1000) for r in msg.ranges]
        self.pub.publish(UInt8MultiArray(data=struct.pack(f'<{len(mm)}H', *mm)))


rclpy.init()
rclpy.spin(Pack())
@end
@file ~/unpack.py
"""In the control room: makes a scan out of the bytes again."""
import struct
from math import inf

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan
from std_msgs.msg import UInt8MultiArray


class Unpack(Node):
    def __init__(self):
        super().__init__('unpack')
        self.pub = self.create_publisher(LaserScan, 'scan_far', qos_profile_sensor_data)
        self.create_subscription(UInt8MultiArray, 'radio', self.on_radio, 10)

    def on_radio(self, msg):
        raw = bytes(msg.data)
        mm = struct.unpack(f'<{len(raw) // 2}H', raw)
        self.pub.publish(LaserScan(ranges=[inf if v == 65535 else v / 1000 for v in mm]))


rclpy.init()
rclpy.spin(Unpack())
@end
@run 1 python3 ~/unpack.py
@run 2 python3 ~/pack.py
@hint You may be wrong by 2 cm in each direction. So steps of almost 4 cm are fine enough, and 6 metres are only about 155 steps. That fits in one byte.
@hint Neighbouring rays are often almost equal. Send the difference to the ray before. Most differences are small numbers, and `zlib.compress` likes that.
@hint Better than zlib: write bits yourself. Give the smallest numbers the shortest codes, for example 0 → `1`, then ±1, ±2 with a few more bits. Look for "Rice code" or "Exp-Golomb code".
@hint On a straight wall even the differences change slowly. Predict the next ray from the last two: a + (a - b). Send only how wrong the prediction was.
@solution ~/pack.py
"""On the robot: predicts every ray, and sends the mistakes in few bits."""
from math import isinf

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan
from std_msgs.msg import UInt8MultiArray

STEP = 0.039        # metres per step: never more than 2 cm wrong
NOTHING = 170       # stands for a ray without an echo


def guess(row, i):
    """What the next step will be, judging from the ones before."""
    if i == 0:
        return 40
    if i == 1 or abs(row[i - 1] - row[i - 2]) > 3:
        return row[i - 1]
    return 2 * row[i - 1] - row[i - 2]


def bits_of(n):
    """0 -> 1, 1 -> 010, -1 -> 011, 2 -> 00100 and so on (Exp-Golomb)."""
    u = 2 * n - 1 if n > 0 else -2 * n
    b = bin(u + 1)[2:]
    return '0' * (len(b) - 1) + b


class Pack(Node):
    def __init__(self):
        super().__init__('pack')
        self.pub = self.create_publisher(UInt8MultiArray, 'radio', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)

    def on_scan(self, msg):
        row = [NOTHING if isinf(r) else round(r / STEP) for r in msg.ranges]
        bits = ''.join(bits_of(row[i] - guess(row, i)) for i in range(len(row)))
        bits += '0' * (-len(bits) % 8)
        self.pub.publish(UInt8MultiArray(data=int(bits, 2).to_bytes(len(bits) // 8, 'big')))


rclpy.init()
rclpy.spin(Pack())
@end
@solution ~/unpack.py
"""In the control room: makes the same predictions, and corrects them."""
from math import inf

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan
from std_msgs.msg import UInt8MultiArray

STEP, NOTHING, RAYS = 0.039, 170, 180


def guess(row, i):
    if i == 0:
        return 40
    if i == 1 or abs(row[i - 1] - row[i - 2]) > 3:
        return row[i - 1]
    return 2 * row[i - 1] - row[i - 2]


class Unpack(Node):
    def __init__(self):
        super().__init__('unpack')
        self.pub = self.create_publisher(LaserScan, 'scan_far', qos_profile_sensor_data)
        self.create_subscription(UInt8MultiArray, 'radio', self.on_radio, 10)

    def on_radio(self, msg):
        raw = bytes(msg.data)
        bits = bin(int.from_bytes(b'\x01' + raw, 'big'))[3:]
        row, at = [], 0
        while len(row) < RAYS:
            zeros = bits.index('1', at) - at
            u = int(bits[at + zeros:at + 2 * zeros + 1], 2) - 1
            at += 2 * zeros + 1
            n = (u + 1) // 2 if u % 2 else -u // 2
            row.append(guess(row, len(row)) + n)
        self.pub.publish(LaserScan(ranges=[inf if v == NOTHING else v * STEP for v in row]))


rclpy.init()
rclpy.spin(Unpack())
@end
@after
Every compressor works like this: **throw away what nobody needs** (steps of 4 cm instead of millimetres), **predict what can be known**, and **give short codes to what happens often**. JPEG and video codecs do the same with pictures, and `point_cloud_transport` with Draco does it for point clouds in ROS 2.

One more step is possible: the scan before this one is an even better prediction, because Kit moves only a few centimetres in between. But then a lost message ruins all that follow, unless you send a complete scan from time to time. Video has the same problem, and the same answer: key frames.
@end

# chaos
title: Chaos night
area: ops
hard: 2
minutes: 40
goal: Somebody kills your nodes at random. Keep the robot's safety sensor alive.
what: Restarts, managed nodes, redundancy
unit: %
digits: 1
gold: 97
silver: 80
bronze: 30
@rules
Kit's obstacle monitor must never go silent. It hears `/scan` from the lidar driver and publishes the distance to the nearest obstacle on `/nearest`.

Tonight, every three to seven seconds, one random program of your launch file is killed with `SIGKILL`. It gets no chance to say goodbye. The night lasts one minute.

- You decide what the launch file starts, and how. You may also write nodes of your own, but they can be killed, too.
- `obstacle_monitor` is a managed node: after every start it must be configured and activated.
- The score is the part of the time in which `/nearest` was alive. Alive means that the last message is at most half a second old.
@end
@file ~/robot.launch.py
"""Starts the lidar and the obstacle monitor, once."""
from launch import LaunchDescription
from launch_ros.actions import LifecycleNode, Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='kit_bringup', executable='lidar_driver', name='lidar_driver'),
        LifecycleNode(
            package='kit_bringup', executable='obstacle_monitor', name='obstacle_monitor',
            namespace='', autostart=True, output='screen',
            parameters=[{'reliability': 'best_effort'}]),
    ])
@end
@run 1 ros2 launch ~/robot.launch.py
@hint `respawn=True` starts a program again when it dies. Try it, and look closely at what the monitor does after its second start.
@hint `autostart=True` works only once, at the beginning of the launch. For every later start you need an event: `OnProcessStart` with `EmitEvent(ChangeState(...))`, and `OnStateTransition` for the second step.
@hint A restart always takes a moment. What if there were two lidar drivers and two monitors, with different names?
@solution ~/robot.launch.py
"""Two of everything. Whatever dies comes back and is activated again."""
from launch import LaunchDescription
from launch.actions import EmitEvent, RegisterEventHandler
from launch.event_handlers import OnProcessStart
from launch.events import matches_action
from launch_ros.actions import LifecycleNode, Node
from launch_ros.event_handlers import OnStateTransition
from launch_ros.events.lifecycle import ChangeState
from lifecycle_msgs.msg import Transition


def monitor(name):
    node = LifecycleNode(
        package='kit_bringup', executable='obstacle_monitor', name=name,
        namespace='', respawn=True, output='screen',
        parameters=[{'reliability': 'best_effort'}])

    def ask(transition):
        return EmitEvent(event=ChangeState(
            lifecycle_node_matcher=matches_action(node), transition_id=transition))

    return [
        # after every start: configure ...
        RegisterEventHandler(OnProcessStart(
            target_action=node, on_start=[ask(Transition.TRANSITION_CONFIGURE)])),
        # ... and when that has worked: activate
        RegisterEventHandler(OnStateTransition(
            target_lifecycle_node=node, goal_state='inactive',
            entities=[ask(Transition.TRANSITION_ACTIVATE)])),
        node,
    ]


def lidar(name):
    return Node(package='kit_bringup', executable='lidar_driver', name=name, respawn=True)


def generate_launch_description():
    return LaunchDescription([
        lidar('lidar_a'), lidar('lidar_b'),
        *monitor('monitor_a'), *monitor('monitor_b'),
    ])
@end
@after
There are three ways to survive a crash, and you have now used all of them:

1. **Start again** (`respawn`). Easy, but there is a gap, and the program has forgotten everything.
2. **Bring it back into the right state.** A managed node that nobody activates is alive and useless. On big robots a *lifecycle manager* does this for all nodes. Nav2 has one, and it also notices when a node stops answering ("bond").
3. **Have two.** While one restarts, the other one works. Aeroplanes, trains and self-driving cars do this for everything that matters. The price is twice the computing, and in real life a second lidar.
@end

# hunt
title: The turtle hunt
area: many
hard: 2
minutes: 40
goal: Fifteen turtles walk around the pond. Catch them all as fast as you can.
what: Many topics, planning, interception
unit: s
digits: 1
less: yes
gold: 24
silver: 32
bronze: 60
@rules
You steer `turtle1`. The others are called `prey1` to `prey15`. They wander about at half a unit per second. A turtle is caught when you are closer than half a unit.

- Every turtle tells its place on `/<name>/pose` (`turtlesim_msgs/Pose`), 62 times per second. When it is caught, it is gone.
- You drive at most 2 units per second and turn at most 3 rad/s. Whoever is faster is out.
- Teleporting does not count as driving. The referee looks the other way, but you would know.
- The clock starts when `turtle1` moves.
@end
@file ~/hunt.py
"""Hunts the turtles in the order of their names."""
from math import atan2, hypot, pi

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose


class Hunt(Node):
    def __init__(self):
        super().__init__('hunt')
        self.me = None
        self.prey = {}
        self.create_subscription(Pose, 'turtle1/pose', self.on_me, 10)
        for i in range(1, 16):
            name = f'prey{i}'
            self.create_subscription(Pose, f'{name}/pose', lambda m, n=name: self.on_prey(n, m), 10)
        self.pub = self.create_publisher(Twist, 'turtle1/cmd_vel', 10)
        self.create_timer(0.04, self.tick)

    def on_me(self, msg):
        self.me = msg

    def on_prey(self, name, msg):
        self.prey[name] = msg

    def tick(self):
        if not self.me or not self.prey:
            return
        name = sorted(self.prey)[0]
        t = self.prey[name]
        dx, dy = t.x - self.me.x, t.y - self.me.y
        if hypot(dx, dy) < 0.45:
            del self.prey[name]
            return
        turn = (atan2(dy, dx) - self.me.theta + pi) % (2 * pi) - pi
        cmd = Twist()
        cmd.angular.z = max(-3.0, min(3.0, 4.0 * turn))
        if abs(turn) < 0.4:
            cmd.linear.x = 2.0
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Hunt())
@end
@run 1 python3 ~/hunt.py
@hint The order matters most. Take the nearest one first, and count a turn as distance, too: 3 rad/s is not much.
@hint Nobody has to stand still to turn. Keep driving while you turn, only slower when the turtle is beside or behind you.
@hint Aim at the place where the turtle will be when you arrive, not at where it is. You know its speed, its direction and your distance.
@hint You can try many orders in your head: for each, add up all distances and turns, and take the best. All fifteen are too many, but the next four or five are enough. Do it again after every catch.
@solution ~/hunt.py
"""Plans a round trip through all turtles, and aims ahead of them."""
from math import atan2, cos, hypot, pi, sin

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose

SPEED, TURN, REACH = 2.0, 3.0, 0.45


def wrap(a):
    return (a + pi) % (2 * pi) - pi


class Hunt(Node):
    def __init__(self):
        super().__init__('hunt')
        self.me = None
        self.prey, self.seen, self.tour = {}, {}, []
        self.create_subscription(Pose, 'turtle1/pose', self.on_me, 10)
        for i in range(1, 16):
            name = f'prey{i}'
            self.create_subscription(Pose, f'{name}/pose', lambda m, n=name: self.on_prey(n, m), 10)
        self.pub = self.create_publisher(Twist, 'turtle1/cmd_vel', 10)
        self.n = 0
        self.create_timer(0.04, self.tick)

    def on_me(self, msg):
        self.me = msg

    def on_prey(self, name, msg):
        self.prey[name] = msg
        self.seen[name] = self.n

    def ahead(self, name, t):
        """Where this turtle will be in t seconds. Nobody knows more than 2."""
        p = self.prey[name]
        t = min(t, 2.0)
        return p.x + p.linear_velocity * t * cos(p.theta), p.y + p.linear_velocity * t * sin(p.theta)

    def cost(self, names):
        """Seconds needed to catch these turtles in this order."""
        x, y, th, total = self.me.x, self.me.y, self.me.theta, 0.0
        for n in names:
            px, py = self.ahead(n, total)
            way = atan2(py - y, px - x)
            total += max(0.0, hypot(px - x, py - y) - REACH) / SPEED + 0.5 * abs(wrap(way - th)) / TURN
            x, y, th = px, py, way
        return total

    def plan(self):
        """Puts new turtles where they cost least, then turns pieces round."""
        tour = [n for n in self.tour if n in self.prey]
        for n in self.prey:
            if n not in tour:
                tour = min((tour[:i] + [n] + tour[i:] for i in range(len(tour) + 1)), key=self.cost)
        best = self.cost(tour)
        better = True
        while better:
            better = False
            for i in range(len(tour)):
                for j in range(i + 2, len(tour) + 1):
                    other = tour[:i] + tour[i:j][::-1] + tour[j:]
                    c = self.cost(other)
                    if c < best - 0.05:
                        tour, best, better = other, c, True
        self.tour = tour

    def tick(self):
        self.n += 1
        # A turtle that has gone silent has been caught.
        for name in [n for n in self.prey if self.n - self.seen[n] > 3]:
            del self.prey[name]
        if not self.me or not self.prey:
            return
        if not self.tour or self.tour[0] not in self.prey or self.n % 10 == 0:
            self.plan()
        me, p = self.me, self.prey[self.tour[0]]
        x, y = self.ahead(self.tour[0], hypot(p.x - me.x, p.y - me.y) / SPEED)
        far = hypot(x - me.x, y - me.y)
        turn = wrap(atan2(y - me.y, x - me.x) - me.theta)
        cmd = Twist()
        cmd.angular.z = max(-TURN, min(TURN, 8.0 * turn))
        # Drive a curve that still ends at the turtle: never circle around it.
        curve = far * TURN / (2 * abs(sin(turn)) + 0.01)
        cmd.linear.x = min(SPEED, curve) if abs(turn) < 1.6 else 0.4
        self.pub.publish(cmd)


rclpy.init()
rclpy.spin(Hunt())
@end
@after
A robot that serves many customers has exactly this problem: warehouse robots, delivery robots, pickers with a camera above a moving belt. The best order of all fifteen is a **travelling salesman problem**. Nobody solves it perfectly while things move. Good systems plan a few steps ahead and plan again all the time. In control this idea is called *receding horizon*.
@end

# formation
title: Fly in formation
area: many
hard: 2
minutes: 45
goal: Four turtles follow a leader and keep their places in a V, like geese.
what: Frames, feed-forward, one node for many robots
unit: cm
digits: 1
less: yes
gold: 9
silver: 25
bronze: 90
@rules
The leader flies through the pond in curves that nobody knows in advance. Your four turtles must keep these places, seen from the leader. x points forward, y to the left. One unit counts as one metre.

| Turtle | x | y |
|---|---|---|
| `f1` | -1 | 0.9 |
| `f2` | -1 | -0.9 |
| `f3` | -2 | 1.8 |
| `f4` | -2 | -1.8 |

- Every turtle tells its place on `/<name>/pose`. You steer with `/f1/cmd_vel` to `/f4/cmd_vel`.
- At most 3 units per second and 4 rad/s.
- The flight lasts 45 seconds. The first five do not count. The score is the average distance of the four from their places.
@end
@file ~/formation.py
"""Every follower runs to its place, wherever it is right now."""
from math import atan2, cos, hypot, pi, sin

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose

PLACES = {'f1': (-1.0, 0.9), 'f2': (-1.0, -0.9), 'f3': (-2.0, 1.8), 'f4': (-2.0, -1.8)}


class Formation(Node):
    def __init__(self):
        super().__init__('formation')
        self.pose = {}
        self.out = {}
        for name in ['leader', *PLACES]:
            self.create_subscription(Pose, f'{name}/pose', lambda m, n=name: self.pose.update({n: m}), 10)
        for name in PLACES:
            self.out[name] = self.create_publisher(Twist, f'{name}/cmd_vel', 10)
        self.create_timer(0.04, self.tick)

    def tick(self):
        if len(self.pose) < 5:
            return
        lead = self.pose['leader']
        for name, (x, y) in PLACES.items():
            me = self.pose[name]
            gx = lead.x + cos(lead.theta) * x - sin(lead.theta) * y
            gy = lead.y + sin(lead.theta) * x + cos(lead.theta) * y
            far = hypot(gx - me.x, gy - me.y)
            turn = (atan2(gy - me.y, gx - me.x) - me.theta + pi) % (2 * pi) - pi
            cmd = Twist()
            if far > 0.1:
                cmd.linear.x = min(3.0, 1.2 * far) * max(0.0, cos(turn))
                cmd.angular.z = max(-4.0, min(4.0, 3.0 * turn))
            self.out[name].publish(cmd)


rclpy.init()
rclpy.spin(Formation())
@end
@run 1 python3 ~/formation.py
@hint A follower that only runs after its place is always behind it. Its place has a speed of its own: the leader's speed, plus what the leader's turning adds. Command that speed first, then add a correction for the distance.
@hint In a curve the outer goose flies faster than the inner one. At the place (x, y) the leader's turn rate w adds -w·y to the forward speed and w·x to the sideways speed.
@hint A turtle cannot fly sideways. Turn it into the direction of the speed you want, and drive with the part of it that points forward.
@solution ~/formation.py
"""Every follower flies with the speed of its place, and corrects the rest."""
from math import atan2, cos, hypot, pi, sin

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose

PLACES = {'f1': (-1.0, 0.9), 'f2': (-1.0, -0.9), 'f3': (-2.0, 1.8), 'f4': (-2.0, -1.8)}
PULL = 2.5       # how strongly a turtle is pulled to its place
AHEAD = 0.12     # seconds: what it takes until a command has an effect


class Formation(Node):
    def __init__(self):
        super().__init__('formation')
        self.pose, self.out, self.heading = {}, {}, {}
        for name in ['leader', *PLACES]:
            self.create_subscription(Pose, f'{name}/pose', lambda m, n=name: self.pose.update({n: m}), 10)
        for name in PLACES:
            self.out[name] = self.create_publisher(Twist, f'{name}/cmd_vel', 10)
        self.create_timer(0.02, self.tick)

    def tick(self):
        if len(self.pose) < 5:
            return
        lead = self.pose['leader']
        v, w = lead.linear_velocity, lead.angular_velocity
        th = lead.theta + w * AHEAD                 # where the leader will look
        lx = lead.x + v * AHEAD * cos(lead.theta)
        ly = lead.y + v * AHEAD * sin(lead.theta)
        c, s = cos(th), sin(th)
        for name, (x, y) in PLACES.items():
            me = self.pose[name]
            # where my place will be, and how fast it moves
            gx, gy = lx + c * x - s * y, ly + s * x + c * y
            fx, fy = v - w * y, w * x
            mx = me.x + me.linear_velocity * AHEAD * cos(me.theta)
            my = me.y + me.linear_velocity * AHEAD * sin(me.theta)
            vx = c * fx - s * fy + PULL * (gx - mx)
            vy = s * fx + c * fy + PULL * (gy - my)
            want = hypot(vx, vy)
            cmd = Twist()
            if want > 0.05:
                turn = (atan2(vy, vx) - me.theta + pi) % (2 * pi) - pi
                cmd.linear.x = min(3.0, want * max(0.0, cos(turn)))
                cmd.angular.z = max(-4.0, min(4.0, 6.0 * turn + w))
            self.out[name].publish(cmd)


rclpy.init()
rclpy.spin(Formation())
@end
@after
The big step was **feed-forward**: use what you know about the future instead of waiting for an error. A controller that only reacts to errors needs an error to do anything at all. Every good arm, drone and car controller has both parts: feed-forward for what is planned, and feedback for what goes wrong.

The second idea is the **frame**. "One metre behind and to the left of the leader" is a fixed place in the leader's frame and a flying one in the world's. With tf2 the library would do the sine and cosine for you.
@end

# balance
title: Stay up!
area: phys
hard: 2
minutes: 40
goal: Keep a robot on two wheels upright while it gets pushed, harder and harder.
what: Feedback control on a real physics engine
unit: N
digits: 0
gold: 30
silver: 20
bronze: 10
@rules
The robot runs in MuJoCo, a real physics engine. It has two wheels, two motors and a sensor for its tilt. Without control it falls over within a second.

- `/imu` (`sensor_msgs/Imu`), 100 times per second: how it is tilted, and how fast it tilts.
- `/joint_states`: angle and speed of the two wheels. Their radius is 5 cm.
- `/effort_controller/commands` (`std_msgs/Float64MultiArray`): your two motor torques, left and right, at most 0.5 Nm. If no command comes for 0.3 seconds, the motors switch off.

Every three seconds somebody pushes the robot for a tenth of a second, in turns from behind and from the front: first with 5 newtons, then with 10, 15, 20 and so on. The robot weighs one kilogram. The score is the hardest push it survived for three seconds. It may roll at most two and a half metres away.
@end
@file ~/balance.py
"""Leans forward? Drive forward. That is all it knows."""
from math import asin

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu
from std_msgs.msg import Float64MultiArray


class Balance(Node):
    def __init__(self):
        super().__init__('balance')
        self.motors = self.create_publisher(Float64MultiArray, 'effort_controller/commands', 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)

    def on_imu(self, msg):
        q = msg.orientation
        lean = asin(2 * (q.w * q.y - q.z * q.x))      # forward is positive
        effort = 2.0 * lean + 0.1 * msg.angular_velocity.y
        self.motors.publish(Float64MultiArray(data=[effort, effort]))


rclpy.init()
rclpy.spin(Balance())
@end
@run 1 python3 ~/balance.py
@hint The robot stands, but it rolls away faster and faster. It does not know where it is. Add the speed and the place of the wheels to the effort, both with a plus sign.
@hint Why plus? To come back from the front, the robot must first lean back. For that its wheels have to run forward for a moment, out from under it.
@hint More gain on the lean makes it stiffer. More gain on the turn rate calms it down. Raise them together, until it starts to tremble.
@solution ~/balance.py
"""Feeds back all four states: lean, how fast it leans, speed and place."""
from math import asin

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu, JointState
from std_msgs.msg import Float64MultiArray

RADIUS = 0.05
LEAN, TURN, SPEED, PLACE = 4.0, 0.3, 0.6, 0.6


class Balance(Node):
    def __init__(self):
        super().__init__('balance')
        self.place = self.speed = 0.0
        self.motors = self.create_publisher(Float64MultiArray, 'effort_controller/commands', 10)
        self.create_subscription(JointState, 'joint_states', self.on_wheels, 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)

    def on_wheels(self, msg):
        self.place = sum(msg.position) / 2 * RADIUS
        self.speed = sum(msg.velocity) / 2 * RADIUS

    def on_imu(self, msg):
        q = msg.orientation
        lean = asin(2 * (q.w * q.y - q.z * q.x))
        effort = (LEAN * lean + TURN * msg.angular_velocity.y
                  + SPEED * self.speed + PLACE * max(-0.5, min(0.5, self.place)))
        self.motors.publish(Float64MultiArray(data=[effort, effort]))


rclpy.init()
rclpy.spin(Balance())
@end
@after
A robot on two wheels is an **inverted pendulum**, the best-known exercise in control. What you have built is *state feedback*: every state that matters gets its own gain. Engineers do not try out the four numbers. They describe the robot with a small matrix and let an algorithm called **LQR** compute them.

The `mujoco_ros2_control` package connects MuJoCo with ROS 2 on your own computer. Then you can practise with your own robot before you drop the real one.
@end

# walk
title: The ten-second sprint
area: phys
hard: 3
minutes: 60
goal: Teach a robot with four legs to run. How far does it get in ten seconds?
what: Gaits, joint commands, a lot of trying
unit: m
digits: 2
gold: 6
silver: 4
bronze: 1.5
@rules
The robot runs in MuJoCo, a real physics engine. Each leg has a hip and a knee.

- `/position_controller/commands` (`std_msgs/Float64MultiArray`): eight angles in rad. Hip and knee of the front left leg, then front right, rear left, rear right.
- Standing means hip -0.65 and knee 1.3. A smaller hip angle moves the foot forward. A larger knee angle lifts it.
- `/imu` tells you the tilt, `/joint_states` the real angles.

The score is how far it gets in the direction in which it faces at the start, during ten seconds from your first command. It has to be on its feet at the end.
@end
@file ~/walk.py
"""A slow and careful trot."""
from math import cos, pi, sin

import rclpy
from rclpy.node import Node
from std_msgs.msg import Float64MultiArray

STEPS = 2.0                   # per second
SWING, LIFT = 0.15, 0.4       # rad
HIP, KNEE = -0.65, 1.3        # standing

# front left, front right, rear left, rear right
PHASE = [0.0, pi, pi, 0.0]


class Walk(Node):
    def __init__(self):
        super().__init__('walk')
        self.t = 0.0
        self.legs = self.create_publisher(Float64MultiArray, 'position_controller/commands', 10)
        self.create_timer(0.01, self.tick)

    def tick(self):
        self.t += 0.01
        data = []
        for phase in PHASE:
            a = 2 * pi * STEPS * self.t + phase
            data.append(HIP + SWING * cos(a))
            data.append(KNEE + LIFT * max(0.0, sin(a)))
        self.legs.publish(Float64MultiArray(data=data))


rclpy.init()
rclpy.spin(Walk())
@end
@run 1 python3 ~/walk.py
@hint Speed is step length times steps per second. Raise one, run, look, and only then the other.
@hint It falls at the start? Let the movement grow during the first half second instead of beginning at full size.
@hint It drifts to one side, or tips over late in the run? Use `/imu`: when it turns to the left, make the steps on the right side a little shorter.
@hint Try other rhythms. In a trot, diagonal legs move together. In a bound, first both front legs, then both rear legs.
@solution ~/walk.py
"""A fast trot that grows gently and steers with the gyro."""
from math import atan2, cos, pi, sin

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu
from std_msgs.msg import Float64MultiArray

STEPS = 4.0
SWING, LIFT = 0.3, 0.8
HIP, KNEE = -0.65, 1.3
PHASE = [0.0, pi, pi, 0.0]
SIDE = [1, -1, 1, -1]          # left legs +1, right legs -1


class Walk(Node):
    def __init__(self):
        super().__init__('walk')
        self.t = self.yaw = 0.0
        self.legs = self.create_publisher(Float64MultiArray, 'position_controller/commands', 10)
        self.create_subscription(Imu, 'imu', self.on_imu, qos_profile_sensor_data)
        self.create_timer(0.01, self.tick)

    def on_imu(self, msg):
        q = msg.orientation
        self.yaw = atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))

    def tick(self):
        self.t += 0.01
        grow = min(1.0, self.t / 0.5)
        data = []
        for phase, side in zip(PHASE, SIDE):
            a = 2 * pi * STEPS * self.t + phase
            # Turned to the left: longer steps on the left bring it back.
            swing = SWING + side * max(-0.1, min(0.1, 0.5 * self.yaw))
            data.append(HIP + grow * swing * cos(a))
            data.append(KNEE + grow * LIFT * max(0.0, sin(a)))
        self.legs.publish(Float64MultiArray(data=data))


rclpy.init()
rclpy.spin(Walk())
@end
@after
You were the optimiser: change a number, try, keep what is better. Today's walking robots learn in the same way, only with thousands of simulated robots at once and millions of tries. That is **reinforcement learning**, and MuJoCo is one of the simulators it runs in.

Your gait is *open loop*: it plays the same movement, whatever the ground does. The next step would be to react: place a foot further out when the body tips.
@end

# courier
title: The fast courier
area: auto
hard: 2
minutes: 45
goal: Visit three shelves and the workbench with Nav2, and return to the dock. How fast can it be?
what: Tuning Nav2, order of the goals
unit: s
digits: 1
less: yes
gold: 75
silver: 95
bronze: 130
@rules
Kit is a courier. It has to stop at four places, in any order, and then come back to the dock:

| Place | x | y |
|---|---|---|
| `bench` | 1.3 | 4.3 |
| `shelf_a` | 6.8 | 0.9 |
| `shelf_b` | 6.8 | 2.8 |
| `shelf_c` | 6.8 | 4.9 |

- A stop counts when Kit has stood still for one second, within 30 cm of the place. The direction does not matter.
- Terminal 1 starts Nav2 with **your** settings, `~/courier/nav2_params.yaml`. Terminal 2 starts `courier.py`.
- Kit's motors can do 0.6 m/s and 2.5 rad/s.
- Every bump costs 5 seconds.

Everything works from the beginning. It is just slow.
@end
@file ~/courier/courier.py
"""Drives to all places, one after the other, and back to the dock."""
from math import cos, radians, sin
from time import sleep

import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator, TaskResult

# name, x, y, direction in degrees
TOUR = [
    ('shelf_c', 6.8, 4.9, 0),
    ('shelf_a', 6.8, 0.9, 0),
    ('bench', 1.3, 4.3, 90),
    ('shelf_b', 6.8, 2.8, 0),
    ('dock', 0.0, 0.0, 0),
]


def pose(nav, x, y, degrees):
    p = PoseStamped()
    p.header.frame_id = 'map'
    p.header.stamp = nav.get_clock().now().to_msg()
    p.pose.position.x, p.pose.position.y = float(x), float(y)
    p.pose.orientation.z = sin(radians(degrees) / 2)
    p.pose.orientation.w = cos(radians(degrees) / 2)
    return p


rclpy.init()
nav = BasicNavigator()
nav.setInitialPose(pose(nav, 0, 0, 0))
nav.waitUntilNav2Active()
for name, x, y, degrees in TOUR:
    nav.goToPose(pose(nav, x, y, degrees))
    while not nav.isTaskComplete():
        sleep(0.1)
    if nav.getResult() != TaskResult.SUCCEEDED:
        print('could not reach', name)
    else:
        print('arrived:', name, flush=True)
    sleep(1.2)          # hand over the parcel
@end
@run 1 ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/courier/nav2_params.yaml
@run 2 python3 ~/courier/courier.py
@hint Look at the map and think like a postman. Every trip through the door costs ten metres. How often do you need it?
@hint `desired_linear_vel` under `FollowPath` is the speed the controller wants. After it comes the *velocity smoother*, which has a limit of its own, `max_velocity: [x, y, turn]`, at the end of the file. Both must allow more.
@hint Kit slows down where the costmap says "close to a wall". A smaller `inflation_radius` and a larger `cost_scaling_factor` make it braver. Do both in the global and the local costmap.
@hint At every goal Kit turns to the direction you asked for. Nobody needs that here. Ask for the direction in which it arrives, or in which it leaves.
@solution ~/courier/courier.py
"""The short way round: through the door only twice, and few turns."""
from math import cos, radians, sin
from time import sleep

import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator, TaskResult

# name, x, y, and the direction in which Kit arrives there
TOUR = [
    ('bench', 1.3, 4.2, 60),
    ('shelf_c', 6.7, 4.9, 0),
    ('shelf_b', 6.8, 2.8, 180),
    ('shelf_a', 6.8, 0.9, 180),
    ('dock', 0.05, 0.05, 225),
]


def pose(nav, x, y, degrees):
    p = PoseStamped()
    p.header.frame_id = 'map'
    p.header.stamp = nav.get_clock().now().to_msg()
    p.pose.position.x, p.pose.position.y = float(x), float(y)
    p.pose.orientation.z = sin(radians(degrees) / 2)
    p.pose.orientation.w = cos(radians(degrees) / 2)
    return p


rclpy.init()
nav = BasicNavigator()
nav.setInitialPose(pose(nav, 0, 0, 0))
nav.waitUntilNav2Active()
for name, x, y, degrees in TOUR:
    nav.goToPose(pose(nav, x, y, degrees))
    while not nav.isTaskComplete():
        sleep(0.05)
    print('arrived:' if nav.getResult() == TaskResult.SUCCEEDED else 'could not reach', name, flush=True)
    sleep(1.6)          # braking takes a moment, too
@end
@solution ~/courier/nav2_params.yaml
# Nav2 settings for a Kit in a hurry.
amcl:
  ros__parameters:
    base_frame_id: "base_footprint"
    global_frame_id: "map"
    odom_frame_id: "odom"
    scan_topic: scan

bt_navigator:
  ros__parameters:
    global_frame: map
    robot_base_frame: base_link

controller_server:
  ros__parameters:
    enable_stamped_cmd_vel: false     # Kit's motors want plain Twist messages
    controller_frequency: 20.0
    general_goal_checker:
      xy_goal_tolerance: 0.25
      yaw_goal_tolerance: 3.14        # any direction is fine
    FollowPath:
      desired_linear_vel: 0.6         # all that the motors can do
      lookahead_dist: 0.4
      rotate_to_heading_angular_vel: 2.5

behavior_server:
  ros__parameters:
    enable_stamped_cmd_vel: false

velocity_smoother:
  ros__parameters:
    enable_stamped_cmd_vel: false
    max_velocity: [0.6, 0.0, 2.5]     # or it would cut the speed again

local_costmap:
  local_costmap:
    ros__parameters:
      robot_radius: 0.18
      inflation_layer:
        cost_scaling_factor: 8.0      # brave: slow only very close to walls
        inflation_radius: 0.32

global_costmap:
  global_costmap:
    ros__parameters:
      robot_radius: 0.18
      inflation_layer:
        cost_scaling_factor: 8.0
        inflation_radius: 0.32

planner_server:
  ros__parameters:
    GridBased:
      tolerance: 0.5
      use_astar: true
@end
@after
Tuning Nav2 is mostly this: find out **who limits the speed right now**. The planner chooses the way, the controller the speed, the costmap slows down near walls, and the smoother has the last word. Changing the wrong one does nothing at all. A plot of `/cmd_vel_nav` next to `/cmd_vel` shows at once who is braking.

The largest gain, though, came from a pencil and the map: a better order.
@end

# explore
title: Unknown building
area: auto
hard: 3
minutes: 75
goal: Kit wakes up in a building without a map. Let it explore everything by itself.
what: SLAM, frontiers, goals that change
unit: s
digits: 0
less: yes
gold: 85
silver: 120
bronze: 290
@rules
`slam_toolbox` and Nav2 are running, but the map is empty at first. Your program decides where Kit drives next. It is finished when 95% of the building is on the map.

- `/map` (`nav_msgs/OccupancyGrid`) comes every two seconds: 0 is free, 100 is a wall, and -1 is unknown. It is kept for late listeners.
- Nav2 plans on the same map. You can send goals with `BasicNavigator`, or with the action `/navigate_to_pose`.
- Kit's lidar sees 6 metres far, all around.
- The clock starts when Kit moves. After 300 seconds the lights go out.

The program in the editor drives to random places nearby. That takes a while.
@end
@file ~/explore.py
"""Drives to random free places near Kit, again and again."""
import random
from time import sleep

import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator
from nav_msgs.msg import OccupancyGrid
from rclpy.qos import DurabilityPolicy, QoSProfile

grid = None


def on_map(msg):
    global grid
    grid = msg


def random_place():
    """The middle of a random free cell of the map."""
    info = grid.info
    while True:
        i = random.randrange(info.width * info.height)
        if grid.data[i] == 0:
            col, row = i % info.width, i // info.width
            return (info.origin.position.x + (col + 0.5) * info.resolution,
                    info.origin.position.y + (row + 0.5) * info.resolution)


rclpy.init()
nav = BasicNavigator()
latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
nav.create_subscription(OccupancyGrid, 'map', on_map, latched)
while grid is None:
    rclpy.spin_once(nav)
while True:
    goal = PoseStamped()
    goal.header.frame_id = 'map'
    goal.pose.position.x, goal.pose.position.y = random_place()
    goal.pose.orientation.w = 1.0
    nav.goToPose(goal)
    while not nav.isTaskComplete():
        sleep(0.2)
@end
@run 1 python3 ~/explore.py
@hint Interesting places are *frontiers*: free cells with an unknown cell beside them. Find them all, and ignore tiny groups.
@hint Put frontier cells that touch each other into groups. Drive to a group that is close and large. A simple rating such as `size / distance` works surprisingly well.
@hint Do not wait until Kit has arrived. With every new map, look again: if the frontier it drives to is gone, send the next goal at once.
@hint A frontier is often close to a wall. Pick a free cell of the group that keeps at least 25 cm distance from everything that is not free, or Nav2 will refuse the goal.
@solution ~/explore.py
"""Explores by frontiers: always to the best border between known and unknown."""
from math import hypot
from time import sleep

import numpy as np
import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator
from nav_msgs.msg import OccupancyGrid
from rclpy.qos import DurabilityPolicy, QoSProfile
from rclpy.time import Time
from tf2_ros import Buffer, TransformException, TransformListener


class Explorer(BasicNavigator):
    def __init__(self):
        super().__init__()
        self.grid = None
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(OccupancyGrid, 'map', self.on_map, latched)
        self.tf = Buffer()
        self.listener = TransformListener(self.tf, self)
        self.refused = []

    def on_map(self, msg):
        self.meta = msg.info
        self.grid = np.array(msg.data, dtype=np.int8).reshape(msg.info.height, msg.info.width)

    def here(self):
        try:
            t = self.tf.lookup_transform('map', 'base_footprint', Time()).transform.translation
            return t.x, t.y
        except TransformException:
            return None

    def place(self, row, col):
        o, r = self.meta.origin.position, self.meta.resolution
        return o.x + (col + 0.5) * r, o.y + (row + 0.5) * r

    def frontiers(self):
        """Groups of free cells that touch unknown ones."""
        unknown, free = self.grid < 0, self.grid == 0
        near = np.zeros_like(unknown)
        near[1:] |= unknown[:-1]
        near[:-1] |= unknown[1:]
        near[:, 1:] |= unknown[:, :-1]
        near[:, :-1] |= unknown[:, 1:]
        left = set(zip(*np.nonzero(free & near)))
        while left:
            group, todo = [], [left.pop()]
            while todo:
                r, c = todo.pop()
                group.append((r, c))
                for n in ((r + a, c + b) for a in (-1, 0, 1) for b in (-1, 0, 1)):
                    if n in left:
                        left.remove(n)
                        todo.append(n)
            if len(group) >= 8:
                yield np.array(group)

    def goal_for(self, group):
        """A free cell near the middle of the group, away from the walls."""
        middle = group.mean(axis=0)
        k = 5                                          # 25 cm
        best = None
        r0, c0 = (int(v) for v in middle)
        for r in range(r0 - 14, r0 + 15):
            for c in range(c0 - 14, c0 + 15):
                if r < k or c < k or r >= self.grid.shape[0] - k or c >= self.grid.shape[1] - k:
                    continue
                if self.grid[r, c] != 0 or (self.grid[r - k:r + k + 1, c - k:c + k + 1] > 50).any():
                    continue
                d = hypot(r - middle[0], c - middle[1])
                if best is None or d < best[0]:
                    best = (d, r, c)
        return self.place(best[1], best[2]) if best else None

    def choose(self):
        me = self.here()
        if me is None:
            return None
        best = None
        for group in self.frontiers():
            goal = self.goal_for(group)
            if goal is None or any(hypot(goal[0] - x, goal[1] - y) < 0.2 for x, y in self.refused):
                continue
            far = hypot(goal[0] - me[0], goal[1] - me[1])
            value = len(group) / (far + 1.0)
            if best is None or value > best[0]:
                best = (value, goal, far)
        return best[1] if best else None


rclpy.init()
nav = Explorer()
while nav.grid is None or nav.here() is None:
    rclpy.spin_once(nav, timeout_sec=0.1)

target = None
while rclpy.ok():
    seen = nav.grid
    goal = nav.choose()
    if goal is None:
        nav.refused.clear()
        rclpy.spin_once(nav, timeout_sec=0.5)
        continue
    if target is None or hypot(goal[0] - target[0], goal[1] - target[1]) > 0.4:
        target = goal
        p = PoseStamped()
        p.header.frame_id = 'map'
        p.pose.position.x, p.pose.position.y = target
        p.pose.orientation.w = 1.0
        if not nav.goToPose(p):
            nav.refused.append(target)
            target = None
            continue
    # Look again as soon as there is a new map.
    while nav.grid is seen:
        if nav.isTaskComplete():
            nav.refused.append(target)
            target = None
            break
        sleep(0.05)
@end
@after
**Frontier exploration** is almost thirty years old (Brian Yamauchi, 1997) and still the basis of most robots that explore on their own, underground and on other planets. What newer systems add is a better guess of how much there is to see behind each frontier, and a plan for several robots.

**When is a map good enough?** We first asked for 97%. In forty runs with four different programs, 95% took 45 to 77 seconds, and the last two percent up to 150 seconds more: small gaps behind furniture, one here and one at the other end of the building. Which program was best was pure luck. So this challenge stops at 95%. On a real robot you have to draw that line yourself, and you only find it by running the same thing many times. One good run proves nothing.

Did you notice how much time it saves to change your mind on the way? Robots that wait until a goal is reached look stupid. Robots that change it too often do not get anywhere. A small amount of stubbornness (here: 40 cm) helps.
@end

# pick
title: The quick hand
area: control
hard: 2
minutes: 40
goal: Bring three cans from the shelf to the rings with MoveIt 2, as fast as you can.
what: Speed limits, short movements, collision checking
unit: s
digits: 1
less: yes
gold: 23
silver: 29
bronze: 40
@rules
The arm Reach clears a shelf, as in the last level of the arm track. This time the clock runs. It starts with the first movement of the arm and stops when all three cans stand on a ring of their own, upright and let go.

- Touching the shelf, knocking over a can or dropping one ends the run.
- `arm_tools.py` is yours, too. You may change everything in it.
- `shelf.py` has the positions of the boards, the cans and the rings.

`clear.py` works from the beginning. It is just careful, and it takes many detours.
@end
@file ~/reach/clear.py
"""Brings three cans from the shelf to the three rings. Careful and slow."""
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
    print(name, 'is on its ring', flush=True)
@end
@run 1 cd ~/reach && python3 clear.py
@hint Who limits the speed? `plan()` without settings uses 60% of the allowed speed, and a straight line only 30%. The values are in a `PlanRequestParameters` object: `max_velocity_scaling_factor` and `max_acceleration_scaling_factor`.
@hint Which movements are really necessary? The last "back" can end closer, and the first "open" does nothing when the gripper is open already.
@hint Which can goes to which ring? The arm turns less when the nearest can goes to the nearest ring. Try the orders on paper first.
@solution ~/reach/clear.py
"""Brings three cans from the shelf to the three rings. No detours, full speed."""
from arm_tools import Reach
from moveit.planning import PlanRequestParameters
from shelf import BOARDS, CANS, RINGS

reach = Reach()
fast = PlanRequestParameters(reach.moveit, 'ompl_rrtc')
for p in (fast, reach.line):
    p.max_velocity_scaling_factor = 1.0
    p.max_acceleration_scaling_factor = 1.0
for name, center, size in BOARDS:
    reach.add_box(name, center, size)
for name, center in CANS:
    reach.add_can(name, center)


def must(ok, what):
    if not ok:
        raise SystemExit(f'stuck: {what}')


def go(x, y, z, hand='forward', straight=False):
    """Like reach.go, but always as fast as allowed."""
    goal = reach.goal(x, y, z, hand)
    reach.arm.set_goal_state(pose_stamped_msg=goal, pose_link='tool_link')
    return reach.move(reach.arm, reach.line if straight else fast)


def pick(name, x, y, z):
    must(go(x - 0.13, y, z), f'in front of {name}')
    must(go(x, y, z, straight=True), f'at {name}')
    reach.attach(name)
    must(reach.gripper('closed'), 'close')
    must(go(x, y, z + 0.012, straight=True), 'lift')
    must(go(x - 0.15, y, z + 0.012, straight=True), 'out')


def place(name, x, y):
    must(go(x, y, 0.13, hand='left'), f'above the ring for {name}')
    must(go(x, y, 0.05, hand='left', straight=True), 'down')
    must(reach.gripper('open'), 'let go')
    reach.detach(name)
    must(go(x, y - 0.10, 0.05, hand='left', straight=True), 'back')


must(reach.gripper('open'), 'open')
# the nearest can goes to the nearest ring
for (name, (x, y, z)), ring in zip(CANS, sorted(RINGS, reverse=True)):
    pick(name, x, y, z)
    place(name, *ring)
    print(name, 'is on its ring', flush=True)
@end
@after
In a factory, the **cycle time** decides whether a robot pays off. You have done what engineers there do: raise the speed first, then remove movements, then change the order.

The next step would be *blending*: the arm does not stop at the points in between but cuts the corners. In MoveIt the Pilz planner can do that with a sequence of movements (`MotionSequenceRequest`).
@end
