// Three programs with which Kit finds its way by itself. They are ordinary files for a real ROS 2, too:
// share/kit_navigation/examples.

const ANGLES = `def turn(a):
    """The same angle, between -pi and pi."""
    return math.atan2(math.sin(a), math.cos(a))


def sectors(scan):
    """The nearest thing in each of 72 directions. The first one is straight ahead, then left."""
    near = [math.inf] * 72
    for i, d in enumerate(scan.ranges):
        if d >= scan.range_min:
            k = round(math.degrees(scan.angle_min + i * scan.angle_increment) / 5) % 72
            near[k] = min(near[k], d)
    return near
`;

export const GO_TO_POINT = `"""Drives from A, where the robot stands now, to B. It goes around things, and needs no map.

python3 go_to_point.py --ros-args -p x:=6.8 -p y:=2.8
x: metres ahead of the start, y: metres to the left of it
"""
import math

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from rclpy.signals import SignalHandlerOptions
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from sensor_msgs.msg import LaserScan

SPEED = 0.5   # metres per second
WIDTH = 0.28  # room that the robot needs to each side, in metres
LOOK = 1.0    # so far ahead the way has to be free


${ANGLES}

def free_way(near, want, far, last):
    """The free direction that is nearest to the wanted one, or None."""
    best = None
    for a in [want] + [math.radians(5 * i) for i in range(72)]:
        for k, d in enumerate(near):
            b = math.radians(5 * k) - a
            if 0.0 < d * math.cos(b) < far and abs(d * math.sin(b)) < WIDTH:
                break  # something stands in this way
        else:
            cost = abs(turn(a - want)) + 0.8 * abs(turn(a - last))
            if best is None or cost < best[0]:
                best = (cost, turn(a))
    return best and best[1]


class GoToPoint(Node):
    def __init__(self):
        super().__init__('go_to_point')
        self.x = self.declare_parameter('x', 2.5).value
        self.y = self.declare_parameter('y', 0.0).value
        self.pose = None  # where the robot is, seen from its start
        self.last = None  # the direction it took last
        self.there = False
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)
        self.get_logger().info(f'Going to ({self.x}, {self.y})')

    def on_odom(self, msg):
        p, q = msg.pose.pose.position, msg.pose.pose.orientation
        yaw = math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))
        self.pose = p.x, p.y, yaw

    def on_scan(self, scan):
        if self.pose is None or self.there:
            return
        x, y, yaw = self.pose
        away = math.hypot(self.x - x, self.y - y)
        if away < 0.15:
            self.there = True
            self.drive(0.0, 0.0)
            self.get_logger().info(f'Arrived at ({x:.2f}, {y:.2f})')
            return
        self.get_logger().info(f'{away:.1f} m to go', throttle_duration_sec=2.0)
        want = math.atan2(self.y - y, self.x - x) - yaw
        last = want if self.last is None else self.last - yaw
        a = free_way(sectors(scan), want, min(LOOK, away), last)
        self.last = None if a is None else a + yaw
        if a is None:
            self.drive(0.0, 0.8)  # no way is free: look around
        else:
            # Straight on is fast. The more it has to turn, the slower it gets.
            self.drive(SPEED * max(0.0, 1.0 - abs(a) / 0.9), max(-1.5, min(1.5, 2.0 * a)))

    def drive(self, v, w):
        msg = Twist()
        msg.linear.x = v
        msg.angular.z = w
        self.pub.publish(msg)


# Without this option, Ctrl+C would end ROS 2 before the robot has heard that it has to stop.
rclpy.init(signal_handler_options=SignalHandlerOptions.NO)
node = GoToPoint()
try:
    while not node.there:
        rclpy.spin_once(node)
except KeyboardInterrupt:
    node.drive(0.0, 0.0)
`;

export const DRAW_MAP = `"""Drives around by itself while SLAM draws the map, until the map does not grow any more.

ros2 launch slam_toolbox online_async_launch.py      (in another terminal)
python3 draw_map.py
"""
import math

import rclpy
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, qos_profile_sensor_data
from rclpy.signals import SignalHandlerOptions
from geometry_msgs.msg import Twist
from nav_msgs.msg import OccupancyGrid
from sensor_msgs.msg import LaserScan

SPEED = 0.4
NEAR = 0.55   # turn when something is nearer than this, in metres
ROUNDS = 12   # so many maps without news, and it is ready


${ANGLES}

class DrawMap(Node):
    def __init__(self):
        super().__init__('draw_map')
        self.side = 0    # 1: turning left, -1: right, 0: driving
        self.known = 0   # cells of the map that are not unknown
        self.quiet = 0   # maps without anything new
        self.ready = False
        self.pub = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)
        kept = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(OccupancyGrid, 'map', self.on_map, kept)

    def on_map(self, msg):
        known = sum(1 for cell in msg.data if cell >= 0)
        new = known - self.known
        self.known = max(known, self.known)
        self.quiet = 0 if new > 0.01 * known else self.quiet + 1
        area = known * msg.info.resolution ** 2
        self.get_logger().info(f'{area:.0f} square metres are on the map')
        if self.quiet >= ROUNDS:
            self.ready = True

    def on_scan(self, scan):
        near = sectors(scan)
        front = min(near[k] for k in range(-8, 9))  # 40 degrees to both sides
        if front > NEAR:
            self.side = 0
            self.drive(SPEED, 0.0)
            return
        if self.side == 0:  # choose the side with more room once, and keep to it
            left = sum(min(d, 3.0) for d in near[1:19])
            right = sum(min(d, 3.0) for d in near[54:72])
            self.side = 1 if left >= right else -1
        self.drive(0.0, self.side * 1.0)

    def drive(self, v, w):
        msg = Twist()
        msg.linear.x = v
        msg.angular.z = w
        self.pub.publish(msg)


rclpy.init(signal_handler_options=SignalHandlerOptions.NO)
node = DrawMap()
try:
    while not node.ready:
        rclpy.spin_once(node)
    print('The map is ready. Save it with: ros2 run nav2_map_server map_saver_cli -f ~/my_map')
except KeyboardInterrupt:
    pass
node.drive(0.0, 0.0)
`;

export const NAV2_A_TO_B = `"""From A to B and back with Nav2: it knows the map, plans the way, and steers around what is new.

ros2 launch kit_navigation navigation.launch.py      (in another terminal)
python3 nav2_a_to_b.py --ros-args -p use_sim_time:=true -p x:=6.8 -p y:=2.8
x, y: the place B on the map, in metres. A is where the robot stands now: (0, 0)
"""
import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator, TaskResult


def place(nav, x, y):
    """A place on the map, looking along the x axis."""
    pose = PoseStamped()
    pose.header.frame_id = 'map'
    pose.header.stamp = nav.get_clock().now().to_msg()
    pose.pose.position.x = x
    pose.pose.position.y = y
    pose.pose.orientation.w = 1.0
    return pose


rclpy.init()
nav = BasicNavigator()
x = nav.declare_parameter('x', 6.8).value
y = nav.declare_parameter('y', 2.8).value

nav.setInitialPose(place(nav, 0.0, 0.0))  # tell AMCL where the robot is
nav.waitUntilNav2Active()

for name, goal in (('B', (x, y)), ('A', (0.0, 0.0))):
    nav.goToPose(place(nav, *goal))
    shown = None
    while not nav.isTaskComplete():
        feedback = nav.getFeedback()
        if feedback and round(feedback.distance_remaining) != shown:
            shown = round(feedback.distance_remaining)
            print(f'{feedback.distance_remaining:.1f} m to {name}')
    if nav.getResult() == TaskResult.SUCCEEDED:
        print(f'Arrived at {name}')
    else:
        print(f'Did not reach {name}')
        break
`;
