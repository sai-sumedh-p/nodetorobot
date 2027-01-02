# lidar
@pic A laser turns in a circle and measures how far it is to the next thing. Many times per turn.
size 660x226
path "M40 20H620V206H400V160H40Z" width=6
icon lidar 268,66 62 steel
line 299,96 620,40 color=red
line 299,96 620,140 color=red
line 299,96 470,206 color=red
line 299,96 120,160 color=red
line 299,96 40,96 color=red
line 299,96 160,20 color=red
line 299,96 440,20 color=red
@end
A lidar is a small tower in which a laser spins, ten times per second or so. It sends out light, measures how long it takes to come back, and gets the distance. One turn gives a slice through the room at the height of the laser: walls, table legs, feet. No colours, no names, just distances. But they are exact to one or two centimetres, by day and by night.

It is the most useful sensor for a robot that should find its way indoors. Good ones for beginners cost $70 to $100.

@play scan

@lab robot
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic echo /scan --once --no-arr
One turn. The long lists are left out. Note the start angle, the step and the largest range.
@see angle_min
@try 1 ros2 topic hz /scan
How often does it turn?
@see average rate
@try 1 python3 ~/closest.py
Which thing is closest, and where? The program is below.
@see closest
@try 2 ros2 topic pub -r 10 -t 40 /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 0.8}}"
Turn the robot and watch how the direction changes. Switch on *Scan* in the view to see the points.
@see publishing
@end

@code 1 python3 ~/closest.py
@see closest
```py ~/closest.py
from math import degrees, isfinite

import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Closest(Node):
    def __init__(self):
        super().__init__('closest')
        self.create_subscription(LaserScan, 'scan', self.look, qos_profile_sensor_data)

    def look(self, scan):
        good = [(r, i) for i, r in enumerate(scan.ranges)
                if isfinite(r) and scan.range_min <= r <= scan.range_max]
        if not good:
            return
        r, i = min(good)
        angle = degrees(scan.angle_min + i * scan.angle_increment)
        self.get_logger().info(f'closest: {r:.2f} m at {angle:.0f} degrees', throttle_duration_sec=1.0)


def main():
    rclpy.init()
    rclpy.spin(Closest())


if __name__ == '__main__':
    main()
```
```cpp closest.cpp
#include <cmath>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/laser_scan.hpp"

using sensor_msgs::msg::LaserScan;

class Closest : public rclcpp::Node
{
public:
  Closest() : Node("closest")
  {
    sub_ = create_subscription<LaserScan>(
      "scan", rclcpp::SensorDataQoS(), [this](const LaserScan & scan) { look(scan); });
  }

private:
  void look(const LaserScan & scan)
  {
    float best = INFINITY;
    size_t at = 0;
    for (size_t i = 0; i < scan.ranges.size(); ++i) {
      const float r = scan.ranges[i];
      if (std::isfinite(r) && r >= scan.range_min && r <= scan.range_max && r < best) {
        best = r;
        at = i;
      }
    }
    const double angle = scan.angle_min + at * scan.angle_increment;
    RCLCPP_INFO(get_logger(), "closest: %.2f m at %.0f degrees", best, angle * 180.0 / M_PI);
  }

  rclcpp::Subscription<LaserScan>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Closest>());
  rclcpp::shutdown();
}
```
@end

## Mistakes people make

- **No scan arrives, but `hz` shows data.** Sensors send with *best effort*. A subscriber with the usual `10` wants *reliable*, and they do not connect. Use the sensor profile, as above. See [QoS](#concepts/qos).
- **`inf` and `nan` in the list.** `inf` means nothing was in range, `nan` means the reading failed. Filter both.
- **Assuming that 0 is in front.** Each lidar begins somewhere else. Always calculate the angle from `angle_min` and `angle_increment`.
- **Things it cannot see.** Glass, mirrors, black velvet, and everything above or below the slice: a table top, a step down. Never let a robot drive near stairs with a lidar alone.

@deep time inside a scan, filters, 3D lidars, and what to look for when buying
**A scan is not a photo.** One turn takes 100 ms. A robot that turns with 1 rad/s has moved almost 6 degrees between the first and the last beam, and walls look bent. `time_increment` in the message lets you correct this (*deskewing*). The stamp in the header belongs to the first beam.

**Filters.** The package `laser_filters` removes the robot's own body, lone points and "veils" at edges, by configuration and without code.

**Numbers that matter:** range (6 to 12 m is enough indoors), points per second (4000 is modest, 10000 good), turns per second, and whether sunlight disturbs it. Triangulation lidars are cheap and exact up close. Time-of-flight lidars reach further and work outdoors.

**Height.** Mount it so low that it sees a cat, and so that nothing on the robot blocks it. A shelf with an open bottom looks like four thin legs. That is why robots add a depth camera or a bumper.

**3D lidars** have 16 to 128 rings and send [point clouds](#concepts/pointclouds). `pointcloud_to_laserscan` cuts a slice out of a cloud, so that 2D tools can use it.

Check that a driver for your model is released for your ROS version. For many cheap ones it is not in the package list, and you build it from the maker's GitHub page.
@end
@ask Your scan has 360 numbers, `angle_min` is -3.14 and `angle_increment` is 0.0175. Where is straight ahead?
- `ranges[0]`
- `ranges[90]`
+ `ranges[180]`
@why -3.14 + 180 × 0.0175 is about 0, and angle 0 is the x axis of the laser: straight ahead.
@next slam pointclouds qos
@doc https://docs.ros.org/en/lyrical/p/sensor_msgs/ | sensor_msgs, with LaserScan

# cameras
@pic A picture is huge. The way it travels decides whether your robot is quick or stuck.
size 660x196
icon camera 12,40 98 ivory
topic a 156,34 172 "/image_raw" red
topic b 156,112 172 "/image_raw/ffmpeg" lime
line 114,82 150,58
line 114,96 150,122
text 348,58 "80 MB per second" bold size=18
text 348,136 "1 MB per second" bold size=18
text 652,84 "inside one computer" mute anchor=end
text 652,162 "over Wi-Fi" mute anchor=end
@end
A camera sees colours, faces, writing and lanes, which a [lidar](#concepts/lidar) never will. The price is data. One HD picture has 2.7 million numbers, and there are 30 of them every second.

In ROS 2 a picture is the message `sensor_msgs/msg/Image`: width, height, how the colours are stored, and one long list of bytes. A second message, `CameraInfo`, describes the lens. You need it as soon as you want to measure something in the picture.

@play camera

@lab graph
@bg python3 ~/fake_camera.py
A pretend camera sends tiny pictures with a bright spot that wanders.
@try 1 ros2 topic info /image_raw --verbose
Look at the sender: *best effort*, as with almost all sensors.
@see BEST_EFFORT
@try 1 ros2 topic bw /image_raw
How much data is that per second?
@see B/s
@try 2 python3 ~/find_spot.py
Find the bright spot in every picture. This is computer vision at its smallest.
@see spot at
@end

@code 2 python3 ~/find_spot.py
@see spot at
```py ~/find_spot.py
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class FindSpot(Node):
    def __init__(self):
        super().__init__('find_spot')
        self.create_subscription(Image, 'image_raw', self.look, qos_profile_sensor_data)

    def look(self, img):
        # mono8: one byte per pixel, row after row, img.step bytes per row
        best = max(range(len(img.data)), key=img.data.__getitem__)
        row, column = divmod(best, img.step)
        self.get_logger().info(f'spot at column {column}, row {row}', throttle_duration_sec=1.0)


def main():
    rclpy.init()
    rclpy.spin(FindSpot())


if __name__ == '__main__':
    main()
```
```py ~/fake_camera.py
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class FakeCamera(Node):
    def __init__(self):
        super().__init__('fake_camera')
        self.pub = self.create_publisher(Image, 'image_raw', qos_profile_sensor_data)
        self.at = 0
        self.create_timer(0.2, self.shoot)

    def shoot(self):
        w, h = 64, 48
        data = bytearray([40]) * (w * h)
        self.at = (self.at + 1) % w
        data[24 * w + self.at] = 255
        img = Image(width=w, height=h, encoding='mono8', step=w, data=bytes(data))
        img.header.stamp = self.get_clock().now().to_msg()
        img.header.frame_id = 'camera_optical'
        self.pub.publish(img)


def main():
    rclpy.init()
    rclpy.spin(FakeCamera())


if __name__ == '__main__':
    main()
```
@end

## With OpenCV on your own computer

The package `cv_bridge` turns the message into a picture for OpenCV, the most widely used library for image processing, and back:

```py
from cv_bridge import CvBridge
import cv2

self.bridge = CvBridge()

def look(self, msg):
    img = self.bridge.imgmsg_to_cv2(msg, desired_encoding='bgr8')
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    edges = cv2.Canny(gray, 80, 160)
```

Drivers you can install at once: `usb_cam` and `v4l2_camera` for webcams, `camera_ros` for the cameras of the Raspberry Pi, `realsense2_camera` and `depthai_ros` for depth cameras. `ros2 run image_tools showimage` or `rqt_image_view` show the picture.

@work cameras

## Mistakes people make

- **Raw pictures over Wi-Fi.** The network is full, and the drive commands arrive late too. Subscribe to `/image_raw/compressed` instead. It appears by itself when `image_transport_plugins` is installed.
- **Red and blue are swapped.** OpenCV uses the order BGR, most others RGB. Always say which one you want.
- **Working on old pictures.** Your node needs 200 ms per picture, and ten are waiting in line. Use depth 1 and take only the newest.
- **Measuring without calibration.** Every lens bends straight lines. Calibrate once with a printed chessboard and the package `camera_calibration`.

@deep image transport, optical frames, exposure, and staying off the network
`image_transport` offers several forms of the same topic: `raw`, `compressed` (JPEG or PNG), `theora`, `ffmpeg` (H.264 or H.265 with hardware support), `zstd`. Subscribe with `ros2 run image_transport republish` near the receiver, or directly in C++ with the hint `compressed`.

**Optical frames.** In a camera frame ending in `_optical`, z points into the picture, x right, y down. `camera_link` itself follows the usual rule (x forward). Drivers publish both. Mixing them up turns everything by 90 degrees.

**Rolling shutter.** Cheap sensors read line by line, so fast movement bends objects. For a robot that moves quickly and measures, buy a *global shutter*. Fix exposure and white balance too: automatic exposure in a dark room means 50 ms per picture, and everything is blurred.

**Copies.** Driver, rectification and detection in one [container](#concepts/composition) with intra-process communication hand over a pointer instead of 3 MB. For the GPU, Lyrical has [buffers](#concepts/big-data) that can stay on the card.

`image_pipeline` contains what everybody needs: `image_proc` (colour, rectify, resize), `stereo_image_proc`, `depth_image_proc`. Since Lyrical, `uint8[]` fields are `rosidl::Buffer` in C++. Old code that uses them like a `std::vector` usually still compiles.
@end
@ask The robot's camera picture on your laptop is two seconds late, and driving by hand becomes impossible. What do you change first?
- Buy a faster laptop
+ Subscribe to the compressed picture, with depth 1
- Use a longer USB cable
@why Raw HD video does not fit through Wi-Fi, so it queues up. Compressed it needs about a tenth or less, and depth 1 throws old pictures away.
@next perception pointclouds big-data
@doc Capabilities/About-Perception | About perception

# pointclouds
@pic Each pixel also knows its distance. Together they are points in space.
size 660x212
icon camera 14,60 86 pink
box 160,34 170x140 dark
disc 214,92 26 sky
disc 280,116 18 orange
text 245,198 "depth picture" anchor=middle bold
line 340,104 410,104 "x, y, z" dy=-14
disc 470,60 5 blue
disc 486,48 5 blue
disc 502,56 5 blue
disc 512,74 5 blue
disc 506,92 5 blue
disc 488,102 5 blue
disc 470,96 5 blue
disc 462,78 5 blue
disc 486,76 5 blue
disc 580,112 5 orange
disc 594,102 5 orange
disc 608,112 5 orange
disc 608,130 5 orange
disc 592,138 5 orange
disc 578,130 5 orange
path "M430 168H646" width=5
text 538,198 "point cloud" anchor=middle bold
@end
A normal camera says what colour a pixel has. A **depth camera** also says how far away it is. From the pixel and its depth you can work out a point in space, with x, y and z. A few hundred thousand of them together are a **point cloud**. It shows what a flat [laser scan](#concepts/lidar) misses: the table top, the box on the floor, the hole in the ground.

@play pixel

@lab graph
@try 1 python3 ~/cloud.py
A small program that builds a cloud of 200 points and sends it.
@see sent
@try 2 ros2 topic echo /points --once --no-arr
Look at the message. `fields` says what each point contains, `point_step` how many bytes it takes.
@see point_step
@try 2 ros2 topic bw /points
200 points are nothing. A real depth camera sends 300,000.
@see B/s
@end

@code 1 python3 ~/cloud.py
@see sent
```py ~/cloud.py
import struct
from math import cos, pi, sin

import rclpy
from rclpy.node import Node
from sensor_msgs.msg import PointCloud2, PointField


class Cloud(Node):
    def __init__(self):
        super().__init__('cloud')
        self.pub = self.create_publisher(PointCloud2, 'points', 10)
        self.create_timer(0.5, self.send)

    def send(self):
        # a spiral: 200 points, each three 32-bit numbers
        points = [(0.5 * cos(i * pi / 20), 0.5 * sin(i * pi / 20), i * 0.005) for i in range(200)]
        msg = PointCloud2()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.header.frame_id = 'base_link'
        msg.height, msg.width = 1, len(points)
        msg.fields = [PointField(name=n, offset=4 * i, datatype=PointField.FLOAT32, count=1)
                      for i, n in enumerate('xyz')]
        msg.point_step = 12
        msg.row_step = 12 * len(points)
        msg.is_dense = True
        msg.data = b''.join(struct.pack('<fff', *p) for p in points)
        self.pub.publish(msg)
        self.get_logger().info(f'sent {len(points)} points')


def main():
    rclpy.init()
    rclpy.spin(Cloud())


if __name__ == '__main__':
    main()
```
@end

## The usual way of working

1. **Make it smaller.** A *voxel grid* keeps one point per small cube, for example 2 cm. 300,000 points become 10,000, and you lose nothing you need.
2. **Cut away** what is too far, too high or part of the robot.
3. **Remove the floor.** Find the largest flat plane and take it out. What remains are things.
4. **Group** points that are close together. Each group is an object.

The library for this is **PCL**. In Python, NumPy with `sensor_msgs_py.point_cloud2.read_points_numpy` or Open3D.

## Mistakes people make

- **A `for` loop over all points in Python.** It takes seconds. Use NumPy, or C++.
- **Wrong frame.** The points are in the frame of the camera, where z points away from you. Transform the cloud to `base_link` first, then ask how high something is.
- **Trusting the edges.** Between a near and a far object, depth cameras invent points in the air. A filter for lone points removes most of them.
- **Sun, glass and black surfaces.** Many depth cameras project infrared light. The sun is stronger.

@deep the byte layout, organised clouds, fast code, and occupancy in 3D
`PointCloud2` is a block of bytes with a description. That makes it flexible and awkward. The iterators `sensor_msgs::PointCloud2ConstIterator<float> x(cloud, "x")` read a field in C++ without converting the whole cloud. `pcl::fromROSMsg` makes a PCL cloud, with one copy.

**Organised clouds** keep the picture's shape: `height` and `width` are those of the camera, and missing points are `nan`. Then the neighbour of a point is known at once, and normals and planes are found ten times faster. A cloud from a 3D lidar or after a voxel grid is a plain list with `height: 1`.

`depth_image_proc` calculates clouds from depth pictures, inside a container without copies. Often you can skip the cloud: the depth picture itself is smaller and quicker to search.

**Over the network** use `point_cloud_transport` with Draco or Zstd compression.

For planning, turn clouds into a map of cells. The *voxel layer* and the *spatio-temporal voxel layer* do it for Nav2, `octomap` and MoveIt's occupancy monitor do it for arms. Decide how long a point is remembered: too short and the robot forgets the box under its nose, too long and people leave walls of ghosts behind them.
@end
@ask A depth camera sees a cup at pixel column 480, depth 2 m, with fx = 525 and cx = 320. How far to the right of the camera's middle is it?
+ about 0.61 m
- about 0.30 m
- 160 m
@why x = (480 - 320) · 2 / 525 = 0.61. Twice the depth means twice the distance for the same pixel.
@next perception frames lidar
@doc https://docs.ros.org/en/lyrical/p/sensor_msgs/ | sensor_msgs, with PointCloud2

# perception
@pic From pixels to a sentence that the rest of the robot can use.
size 660x186
icon camera 10,42 86 ivory
node a 136,46 150x76 "Detector" pink "neural network"
node b 332,46 150x76 "Position" sky "depth and tf2"
node c 528,46 122x76 "Plan" lime "drive, grasp"
line 100,84 130,84 dots=1
line a b dots=1
line b c dots=1
text 211,156 "“cup, 91 % sure”" bold anchor=middle
text 407,156 "“0.6 m ahead”" bold anchor=middle
@end
A picture is only numbers. *Perception* turns it into something to act on: there is a cup, this is the door handle, a person stands 1.2 m in front of me.

There are three ways, from simple to clever. Always begin with the simplest one that works.

**1. Make the world easier.** Print a square marker and stick it on the thing. **AprilTags** and ArUco markers are found quickly and without any learning, and they give the exact position and angle. Docking stations, shelves and test setups in industry use them all the time.

**2. Rules.** The ball is the only orange thing. Find orange pixels, take their middle. Ten lines, thousands of times per second, and it breaks when the sun goes down.

**3. A neural network.** It was shown thousands of pictures with cups and finds cups it has never seen. Ready networks know 80 everyday things. For your own parts, you take a few hundred pictures and train it further.

@play boxes

@lab none
@try 1 python3 ~/find_orange.py
Way 2 in action, on a tiny picture made of letters. `o` is orange.
@see middle at
@end

@code 1 python3 ~/find_orange.py
@see middle at
```py ~/find_orange.py
PICTURE = """
. . . . . . . . . . . .
. . . . . . . . . . . .
. . . . . . o o . . . .
. . . . . o o o o . . .
. o . . . o o o o . . .
. . . . . . o o . . . .
"""
rows = [line.split() for line in PICTURE.strip().splitlines()]
orange = {(x, y) for y, row in enumerate(rows) for x, c in enumerate(row) if c == 'o'}

# Join neighbours into groups, so that a single wrong pixel does not count.
groups = []
while orange:
    todo, group = [orange.pop()], []
    while todo:
        x, y = todo.pop()
        group.append((x, y))
        for n in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if n in orange:
                orange.remove(n)
                todo.append(n)
    groups.append(group)

ball = max(groups, key=len)
cx = sum(x for x, _ in ball) / len(ball)
cy = sum(y for _, y in ball) / len(ball)
print(f'{len(groups)} orange groups, the largest has {len(ball)} pixels, middle at ({cx:.1f}, {cy:.1f})')
print('drive', 'right' if cx > len(rows[0]) / 2 else 'left')
```
@end

@work perception

## A neural network as a node

On your own computer this is short, because libraries do the work:

```py detector.py
from ultralytics import YOLO          # in a virtual environment
from vision_msgs.msg import Detection2D, Detection2DArray, ObjectHypothesisWithPose

self.model = YOLO('yolo11n.pt')       # a small, quick network

def look(self, msg):
    img = self.bridge.imgmsg_to_cv2(msg, 'bgr8')
    out = Detection2DArray(header=msg.header)      # keep the time of the picture!
    for box in self.model(img, verbose=False)[0].boxes:
        d = Detection2D(header=msg.header)
        d.bbox.center.position.x, d.bbox.center.position.y, w, h = map(float, box.xywh[0])
        d.bbox.size_x, d.bbox.size_y = w, h
        h = ObjectHypothesisWithPose()
        h.hypothesis.class_id = self.model.names[int(box.cls)]
        h.hypothesis.score = float(box.conf)
        d.results.append(h)
        out.detections.append(d)
    self.pub.publish(out)
```

`vision_msgs` contains the messages that other programs understand. Check the licence of a network before you use it in a product: the one above is AGPL, others are freer.

## Mistakes people make

- **Trying it with one picture.** It works in the lab at noon. Collect pictures from the real place, at all times of day, before you believe anything.
- **The wrong time stamp.** The network needs 100 ms. If you stamp the result with *now*, the object is placed where it was not. Copy the header of the picture.
- **Acting on a single detection.** Wait until the same thing has been seen in three of five pictures.
- **A big network on a small computer.** A Raspberry Pi manages a few pictures per second. A Jetson or a Coral stick makes thirty.

@deep from a box to a grasp, tracking, training your own, and tests
**From 2D to 3D.** Take the depth picture of the same moment, use the median depth inside the box (not the middle pixel, it may see through the handle), turn it into a point with the [camera formula](#concepts/pointclouds), and let [tf2](#concepts/frames) move it into `base_link` *at the time of the picture*.

**Tracking.** A filter that connects detections over time gives each object a number and a speed, survives a missed picture, and removes flicker. ByteTrack and simple Kalman trackers are enough for most robots.

**Your own objects.** 200 to 500 pictures per kind, with different light, distance and background, and also pictures *without* the object. Label them, train a small network further from existing weights, keep a fifth of the pictures away from the training for testing. Look at the mistakes one by one. That teaches more than any number.

**Numbers.** *Precision*: how many of my detections are right. *Recall*: how many of the real things I found. The slider above moves you from one to the other. mAP averages over all thresholds.

**Speed.** Export the network to ONNX, TensorRT or OpenVINO, use 16-bit or 8-bit numbers, and make the input smaller. Run detection at 10 Hz and track in between.

Segmentation (a mask instead of a box) helps with grasping. Networks that understand words ("the red mug on the left") are slow, but good at labelling training pictures for a quick one.
@end
@ask You want a robot to dock at its charging station, always the same one, indoors. What is the best start?
- Train a network with pictures of the station
+ Stick an AprilTag on it
- Search for its colour
@why A marker gives position and angle within a centimetre, needs no training and works from the first day. The package `apriltag_ros` is ready to install.
@next cameras pointclouds languages
@doc Capabilities/About-Perception | About perception

# slam
@pic To draw a map you must know where you are. To know where you are you need a map. SLAM does both at once.
size 660x214
node a 40,66 210x78 "Where am I?" yellow "compare with the map"
node b 410,66 210x78 "What is here?" lime "add it to the map"
line a b bend=46 dots=2 time=2.4 "position" dy=-12
line b a bend=46 dots=2 time=2.4 "map" dy=26
@end
You enter a dark building with a torch and a sheet of paper. You draw what you see, take three steps, look again, and find the wall you have already drawn. From that you know how far you have walked, and draw on. This is **SLAM**: *simultaneous localization and mapping*.

The result is a picture made of small squares, usually 5 cm wide. White is free, black is wall, grey is unknown. It is called an **occupancy grid** and travels on the topic `/map`.

@play loop

@lab robot
@bg ros2 launch kit_sim world.launch.py
@try 1 ros2 launch slam_toolbox online_async_launch.py
Start the map maker. The first scan already gives a piece of the map. Press *Map* in the view if you do not see it.
@try 2 ros2 topic pub -r 10 -t 120 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.35}, angular: {z: 0.12}}"
Drive a little. The map grows wherever the laser reaches.
@see publishing
@try 2 ros2 run tf2_ros tf2_echo map odom
SLAM also publishes this frame: its correction of the odometry.
@see Translation
@try 2 ros2 run nav2_map_server map_saver_cli -f ~/my_map
Save the map: a picture (`.pgm`) and a small text file with its scale.
@see saved
@end

## How to get a good map

- **Drive slowly**, below 0.3 m/s, and turn even more slowly. Fast turning is the main reason for bad maps.
- **Close loops.** Come back to places you know. Then small errors are found and spread over the loop.
- **Save often.** Also the *pose graph* (service `/slam_toolbox/serialize_map`), if you want to go on tomorrow.
- **Tidy up.** Erase people, open doors and ghosts in a normal image editor afterwards.

## Mistakes people make

- **Every wall is there twice, at an angle.** Almost always the laser frame is turned, or the odometry turns the wrong way. Test it before mapping: spin the robot in RViz with `odom` as the fixed frame. The walls must stand still.
- **SLAM and AMCL at the same time.** Both publish `map` → `odom` and fight. Map first, then localize.
- **A long, smooth corridor.** All scans look alike there, and the map becomes too short. Good odometry helps, or put a few things into the corridor.
- **`use_sim_time` forgotten** in the simulator. Nothing happens, or everything jumps.

@deep pose graphs, parameters worth turning, and alternatives
`slam_toolbox` remembers the robot's poses as points of a graph, connected by "from here to there it was this far". Each new scan is matched against the last ones. When it fits to a much older one, a *loop closure* adds a connection, and an optimiser (Ceres) bends all poses until the sum of the errors is smallest. The map is only drawn from the result.

**Parameters:** `minimum_travel_distance` and `minimum_travel_heading` (how often a new pose is added), `resolution`, `max_laser_range` (set it to what your laser really sees), `loop_search_maximum_distance` (larger finds more loops, and more wrong ones).

**Modes:** `async` keeps up with the robot and skips scans if needed, `sync` handles every one, good for recordings. `localization` mode uses a saved pose graph instead of AMCL. A *lifelong* mode keeps changing the map, still experimental.

**Occupancy as mathematics.** Each cell holds the logarithm of its odds. A hit adds a fixed amount, a beam that passes through takes some away. That is why a person who walked by disappears after a while.

**Alternatives:** Cartographer (Google, no longer developed, still good), RTAB-Map (with cameras, in 3D), and for 3D lidars KISS-ICP, FAST-LIO and MOLA. For cameras alone: ORB-SLAM3, and newer ones based on neural networks.

The map file has two thresholds: `occupied_thresh` and `free_thresh`. What lies between them is unknown, and planners treat unknown differently.
@end
@ask Your robot drove a long loop. At the end the map shows the start room a second time, 1 m away from the first. What was missing?
- More light
+ A loop closure: it did not recognise the place
- A higher speed
@why The error of the odometry has grown on the way. Only recognising an old place can pull the map together. Drive a little further into the known area and it often snaps.
@next localization odometry navigation
@doc https://github.com/SteveMacenski/slam_toolbox | slam_toolbox
@doc https://docs.nav2.org | Nav2, with a guide to mapping

# localization
@pic Many guesses at first. Every look at the walls removes the wrong ones.
size 660x206
box 14,20 190x130 white r=4
box 236,20 190x130 white r=4
box 458,20 190x130 white r=4
disc 40,48 5 blue
disc 84,120 5 blue
disc 128,60 5 blue
disc 170,96 5 blue
disc 60,86 5 blue
disc 110,130 5 blue
disc 180,44 5 blue
disc 146,126 5 blue
disc 284,60 5 blue
disc 292,70 5 blue
disc 276,72 5 blue
disc 380,110 5 blue
disc 390,102 5 blue
disc 386,118 5 blue
disc 604,104 5 blue
disc 610,110 5 blue
disc 600,112 5 blue
disc 608,100 5 blue
text 109,186 "no idea" bold anchor=middle
text 331,186 "here or there" bold anchor=middle
text 553,186 "here" bold anchor=middle
@end
The [map](#concepts/slam) is finished. Tomorrow you switch the robot on, somewhere in the building. Where is it? The [odometry](#concepts/odometry) says "at zero", wherever it stands. So the robot looks around and compares what the laser sees with the map.

**AMCL** does it with a trick. It spreads thousands of guesses, called *particles*, over the map. Each says: "Suppose the robot were here, looking that way." When the robot moves, all move along. When it looks, guesses that do not fit the walls die, and good ones multiply. After a few metres they all sit in one place.

@play corridor

@lab robot
@bg ros2 launch kit_sim world.launch.py
@try 1 ros2 launch kit_navigation navigation.launch.py
Start navigation with a finished map. It waits, because nobody has told it where the robot is.
@see !Please set the initial pose
@try 2 ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"
Say: "You are at the origin of the map." In RViz this is the button *2D Pose Estimate*, here *Set pose*.
@see publishing
@try 2 ros2 topic echo /amcl_pose --once
Its answer. The `covariance` says how sure it is.
@see covariance
@try 2 ros2 run tf2_ros tf2_echo map base_link
From now on everybody can ask where the robot is in the room.
@see Translation
@end

## Mistakes people make

- **Forgetting the first pose.** Without it AMCL publishes nothing, and Nav2 waits forever.
- **A first pose that is far off.** Half a metre and 20 degrees are fine. The next room is not.
- **The room has changed.** AMCL copes with people and boxes. When half of the walls are hidden behind new shelves, make a new map.
- **Thinking of it as odometry.** It jumps by a few centimetres now and then. That is right. Whoever needs a smooth value uses the frame `odom`.

@deep the particle filter exactly, tuning, and starting without a hint
Each round has three steps. *Motion*: every particle moves by the odometry plus a random error, whose size comes from `alpha1` to `alpha5`. *Weight*: for each particle, some 60 beams are compared with the map. With the model `likelihood_field`, a beam that ends near a wall gives a high value. *Resampling*: draw new particles, likely ones more often. "Adaptive" means that the number of particles shrinks when all agree (KLD sampling, `min_particles` 500, `max_particles` 2000).

**Tuning in this order:** the laser's `max_beams` and `laser_max_range`, then the alphas. If the cloud is always very tight although the odometry is bad, the alphas are too small, and the robot is sure of a wrong place. `update_min_d` and `update_min_a` decide how far it must move before it looks again: standing still, nothing improves.

**Kidnapped robot.** Somebody carries it away. The parameters `recovery_alpha_slow` and `recovery_alpha_fast` add random particles when the fit gets worse. The service `/reinitialize_global_localization` spreads them over the whole map. In a building with twenty identical offices, that will not help. A marker on the wall does.

**Start without a hand.** Save the last pose when shutting down, or begin at the charging station, whose place you know.

Alternatives: the localization mode of `slam_toolbox`, or matching 3D scans (NDT) for cars. Outdoors, RTK GPS fused with an IMU.
@end
@ask The corridor has two identical doors, and the robot stands in front of one of them. What will the particles look like?
- One cloud at the right door
+ Two clouds, one at each door
- They disappear
@why Both places explain the reading equally well. Only when the robot moves on and sees something different does one cloud die.
@next navigation slam frames
@doc https://docs.nav2.org | Nav2 documentation

# navigation
@pic Two planners share the work. One thinks of the whole building, the other of the next two metres.
size 660x226
node g 12,18 130x56 "Goal" lime
node p 190,14 196x64 "Planner" blue "the whole way"
node c 440,14 208x64 "Controller" orange "the next two metres"
line g p
line p c "path" dy=-12
topic v 482,122 124 "/cmd_vel"
line c v dots=2
node m 190,122 196x64 "Costmap" ivory "map, laser, safety distance"
line m p
line m c
node a 12,122 130x64 "AMCL" yellow "where am I"
line a m
@end
"Go to the kitchen." For that a robot needs a [map](#concepts/slam), its [place in it](#concepts/localization), a way, and the ability to steer along it without running over the cat. **Nav2** is a set of nodes that does all this. It drives in hospitals, warehouses and restaurants, and you can use it on a robot that you built from wood.

- The **planner** looks at the whole map and finds a way.
- The **controller** follows it, steers around new obstacles and sends `/cmd_vel`.
- The **costmap** is their common view: walls, fresh laser readings, and around them a zone that is better avoided.
- **Behaviors** help when it is stuck: wait, back up, turn around.
- A [behavior tree](#concepts/behavior-trees) decides who works when.

@play grid

@lab robot
@bg ros2 launch kit_sim world.launch.py
@try 1 ros2 launch kit_navigation navigation.launch.py
Start all of it.
@see !Please set the initial pose
@try 2 ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"
Tell it where it stands. Now the costmap appears.
@see publishing
@try 2 python3 ~/go.py
Send it to a place, from Python. Or press *Set goal* in the view and click anywhere.
@see arrived
@end

@code 2 python3 ~/go.py
@see arrived
```py ~/go.py
import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator, TaskResult

rclpy.init()
nav = BasicNavigator()
nav.waitUntilNav2Active()

goal = PoseStamped()
goal.header.frame_id = 'map'
goal.header.stamp = nav.get_clock().now().to_msg()
goal.pose.position.x = 2.4
goal.pose.position.y = 0.0
goal.pose.orientation.w = 1.0

nav.goToPose(goal)
while not nav.isTaskComplete():
    feedback = nav.getFeedback()
    if feedback:
        print(f'{feedback.distance_remaining:.1f} m to go')
    rclpy.spin_once(nav, timeout_sec=1.0)

print('arrived' if nav.getResult() == TaskResult.SUCCEEDED else 'did not work')
```
@end

## From A to B, in three steps

A robot can find its way without a map. But it gets lost in a dead end, because it only sees what is near. Try all three in the [simulator](#sandbox), under **Samples**, *From A to B by itself*. They run with Kit and in [Gazebo](#concepts/gazebo), and every program is a Python file that you can read and change.

| Program | What it knows | What it can do |
|---|---|---|
| `go_to_point.py` | its lidar and `/odom` | goes to a point, around boxes and through a door |
| `draw_map.py` | its lidar | drives around alone while [SLAM](#concepts/slam) draws the map |
| `nav2_a_to_b.py` | the map, with Nav2 | plans the whole way, to B and back to A |

You would rather begin without code? The [block editor](#tools/blocks) has the first one as a block: *Drive to the flag*.

@work navigation

## The four numbers that matter most

| Parameter | What it means | Typical fault |
|---|---|---|
| `robot_radius` or `footprint` | how large the robot is | too large: it refuses every door |
| `inflation_radius` | how far the "better not" zone reaches | too small: it scrapes along walls |
| `cost_scaling_factor` | how quickly the zone fades | too small: it finds no way through narrow places |
| the maximum speeds | what the motors can really do | too high: it overshoots curves |

## Mistakes people make

- **Starting with Nav2.** First odometry, then the laser frame, then a map, then localization, and only then navigation. A fault below cannot be tuned away above.
- **Changing twenty parameters.** Go back to the default file and change one at a time.
- **It waits forever.** Look at the log of `lifecycle_manager`. One node did not start, most often because a transform is missing.
- **It drives, but the wrong message type arrives.** Nav2 sends `TwistStamped` since Kilted. An old driver wants `Twist`. Set `enable_stamped_cmd_vel: false`.

How does a robot choose its way? In the [route planner](#tools/route) you can watch the search, and put a box in front of the robot.

@deep planners and controllers to choose from, layers, speed, and what to read next
**Planners:** NavFn (simple, for round robots), Smac 2D, Smac Hybrid-A* (for cars and long robots that cannot turn on the spot), Smac State Lattice (any shape), Theta* (straight lines). **Controllers:** MPPI (tries hundreds of short futures per step and mixes the best, the usual choice today), Regulated Pure Pursuit (simple, calm, follows exactly), DWB (older), Graceful. The *rotation shim* turns the robot first and then hands over.

**Costmap layers:** `static_layer` (the map), `obstacle_layer` or `voxel_layer` (laser, depth camera), `inflation_layer`, always last. Filters add zones: *keepout*, speed limits. The global costmap covers the building, the local one a few metres around the robot, in the frame `odom`.

**Clearing.** An obstacle disappears only when a beam passes through its cell. If the laser cannot see far enough, ghosts stay. Set `raytrace_max_range` larger than `obstacle_max_range`.

**Behind the scenes** Nav2 is a set of [lifecycle nodes](#concepts/lifecycle), best run in one [container](#concepts/composition). In the version after Lyrical, one manager starts them all.

`nav2_simple_commander` also knows waypoints, docking and cancelling. The *collision monitor* watches the raw laser and stops the robot, whatever the planner thinks. *Docking* and *route* servers exist since Jazzy and Kilted.

**Test in the simulator** with `nav2_loopback_sim`, which needs no physics: it pretends that every command is followed perfectly. Very quick for checking logic.
@end
@ask The robot stops in front of an open door that is 80 cm wide. It is 50 cm wide itself. What do you check first?
- The wheels
+ `robot_radius` and `inflation_radius`
- The speed of the laser
@why A radius of 0.5 makes the robot 1 m wide for the planner, and the door is closed for it. The robot is 0.25 in radius. {{f5}} is exactly this fault.
@next behavior-trees localization simulation
@doc https://docs.nav2.org | Nav2 documentation

# behavior-trees
@pic Read it from left to right. Every box says yes, no, or "still busy".
size 660x230
node r 250,8 160x46 "Fallback ?" yellow
node s 90,86 170x46 "Sequence →" sky
node h 420,86 170x46 "Call for help" red
node a 12,168 130x48 "Find a way" white size=16
node b 162,168 130x48 "Drive" white size=16
node c 312,168 130x48 "Pick up" white size=16
line r s
line r h
line s a
line s b
line s c
@end
Your robot can drive and can grasp. Who decides what comes next? And what happens when the door is closed? You could write it with `if` inside `if` inside `while`. After three weeks nobody understands it any more, you included.

A **behavior tree** draws the plan. At the bottom are actions and questions: "drive to the shelf", "is the battery full?". Each of them reports **success**, **failure** or **running**. Above them are a few kinds of nodes that decide in which order to ask:

- **Sequence** (→): one after the other, until something fails. *All* must work.
- **Fallback** (?), also called *selector*: try the first, if it fails the next. *One* must work.
- **Decorator**: changes one child, for example "try three times" or "at most 30 seconds".

@play tree

@lab none
@try 1 python3 ~/tree.py
A complete behavior tree in 30 lines. The first attempt to drive fails, and the tree finds another way.
@see delivered
@end

@code 1 python3 ~/tree.py
@see delivered
```py ~/tree.py
def sequence(*children):
    def run():
        for child in children:
            if not child():
                return False
        return True
    return run


def fallback(*children):
    def run():
        return any(child() for child in children)   # stops at the first True
    return run


def retry(times, child):
    return fallback(*[child] * times)


def action(name, results):
    results = iter(results)
    def run():
        ok = next(results)
        print(f'  {name}: {"ok" if ok else "failed"}')
        return ok
    return run


drive = action('drive to the shelf', [False, True])
clear = action('back up and clear the map', [True])
grab = action('take the box', [False, True])
bell = action('ring for help', [True])

robot = fallback(
    sequence(
        fallback(drive, sequence(clear, drive)),
        retry(2, grab),
    ),
    bell,
)
print('delivered' if robot() else 'gave up')
```
@end

(In a real tree, *running* is the third answer: the tree is asked again many times per second, and long jobs are [actions](#concepts/actions) that can be cancelled.)

## In ROS 2

- **Nav2** uses the library *BehaviorTree.CPP*. The trees are XML files that you can change without programming. The program *Groot2* draws them.
- **py_trees** and `py_trees_ros` do the same in Python.

```xml a piece of a Nav2 tree
<RecoveryNode number_of_retries="6" name="NavigateRecovery">
  <PipelineSequence name="NavigateWithReplanning">
    <RateController hz="1.0">
      <ComputePathToPose goal="{goal}" path="{path}" planner_id="GridBased"/>
    </RateController>
    <FollowPath path="{path}" controller_id="FollowPath"/>
  </PipelineSequence>
  <ClearEntireCostmap name="ClearLocalCostmap" service_name="local_costmap/clear_entirely_local_costmap"/>
</RecoveryNode>
```

## Mistakes people make

- **Long work in one leaf.** If "drive" blocks for a minute, the tree cannot react to "battery low". Leaves must answer at once with *running*.
- **Everything is a tree.** For "do A, then B, then C" ten lines of Python are enough.
- **Hidden side effects.** A question such as "do I see the cup?" must not move the robot.

@deep reactive nodes, the blackboard, and state machines
**With or without memory.** A plain sequence remembers which child was running and goes on there. A *reactive* sequence asks from the left again in every round. Put a condition first, such as "battery above 20 %", and the drive is stopped at the moment it becomes false. That is the strength of trees, and the source of most surprises: decide it consciously for each node.

**Blackboard.** Leaves share data through a common table: `{goal}` and `{path}` above are entries in it. Keep it small and give clear names, or it becomes a heap of global variables. Subtrees have their own table, and you say what is passed in and out.

**Halt.** When a running child is no longer wanted, the tree calls `halt()`. The leaf must then cancel its action. Test this case. It is the one that is forgotten.

**State machines** are the other way: "I am in state A, and event X brings me to B." They are clearer when there are few states and strict transitions, such as a door or a [lifecycle](#concepts/lifecycle). With twenty states and errors possible everywhere, the arrows explode, while a tree stays readable. `yasmin` and `smach` are libraries for them.

Nav2 accepts your own leaves as plugins, so your robot's gripper can become part of its tree. The `nav2_behavior_tree` package has about fifty to learn from.
@end
@ask A robot should take the lift, and if the lift is broken, the ramp. Which node do you need?
- A sequence with "lift" and "ramp"
+ A fallback with "lift" and "ramp"
- A timer
@why One of them must work, in this order. A sequence would take the lift and then the ramp as well.
@next navigation actions lifecycle
@doc https://docs.nav2.org | Nav2, with its behavior trees
@doc https://www.behaviortree.dev | BehaviorTree.CPP

# moveit
@pic The hand should be here. Which six angles bring it there, and is the way free?
size 660x214
node a 10,70 150x74 "Where to?" lime "x, y, z, direction"
node b 190,70 142x74 "Which angles?" yellow "inverse kinematics"
node c 362,70 136x74 "Which way?" blue "planning"
node d 528,70 122x74 "Move" orange "ros2_control"
line a b dots=1
line b c dots=1
line c d dots=1
text 430,30 "asks again and again: do I hit something?" anchor=middle bold size=15
path "M430 38V64" width=3 arrow
text 330,186 "planning scene: the robot, the table, the shelf, the thing in its hand" anchor=middle bold
@end
You want the cup. For your arm this is no work at all. For a robot it is three problems: which angles do the joints need, which way leads there without hitting the table, and how fast may each joint move? **MoveIt 2** solves all three. You say *what*, and it finds *how*.

@play arm

@lab robot
@try 1 ros2 launch kit_reach_moveit demo.launch.py
An arm with six joints, with MoveIt and the viewer. In the panel you can choose a pose, plan and execute with the mouse.
@see You can start planning now
@try 2 python3 ~/reach.py
Or from Python: go to a named pose, then bring the hand to a point.
@see reached
@end

@code 2 python3 ~/reach.py
@see reached
```py ~/reach.py
import rclpy
from geometry_msgs.msg import PoseStamped
from moveit.planning import MoveItPy
from moveit_configs_utils import MoveItConfigsBuilder

rclpy.init()
config = MoveItConfigsBuilder('reach', package_name='kit_reach_moveit').moveit_cpp().to_moveit_configs()
moveit = MoveItPy(node_name='reach_demo', config_dict=config.to_dict())
arm = moveit.get_planning_component('arm')


def go():
    arm.set_start_state_to_current_state()
    plan = arm.plan()
    return bool(plan) and bool(moveit.execute(plan.trajectory, controllers=[]))


arm.set_goal_state(configuration_name='ready')
print('ready:', go())

goal = PoseStamped()
goal.header.frame_id = 'world'
goal.pose.position.x, goal.pose.position.y, goal.pose.position.z = 0.40, 0.20, 0.35
goal.pose.orientation.y = goal.pose.orientation.w = 0.7071   # the hand looks forward
arm.set_goal_state(pose_stamped_msg=goal, pose_link='tool_link')
print('reached' if go() else 'no way found')
```
@end

## Five words you will meet

- **Planning group**: the joints that move together, such as `arm` or `hand`.
- **Planning scene**: what MoveIt knows about the world. It only avoids what you tell it about.
- **Inverse kinematics (IK)**: from the pose of the hand to the angles of the joints.
- **Trajectory**: the way, with times.
- **End effector**: whatever sits at the end: gripper, suction cup, camera.

For your own arm, the *Setup Assistant* reads the [URDF](#concepts/urdf) and asks for groups, named poses and pairs of links that may touch.

## Mistakes people make

- **It drives through the table.** Nobody told it about a table. Add it to the planning scene, a little larger than it is.
- **`Unable to sample any valid states for goal tree`.** The goal cannot be reached: too far, the wrong direction of the hand, or already inside an obstacle. Try the point first without a fixed direction.
- **A strange, long detour.** Random planners find *a* way, not the best. Plan several times and take the shortest, or use a straight-line planner for short moves.
- **Full speed on the first day.** Set the scaling of speed and acceleration to 0.1.

@deep planners, timing, servoing, grasping, and calibrating the camera
**Planners.** OMPL (RRT-Connect and relatives) searches with random samples and almost always finds a way. *Pilz* moves exactly: PTP, straight lines (LIN), arcs (CIRC), predictable and repeatable. STOMP and CHOMP smooth a first guess. NVIDIA's cuMotion does it on a graphics card within milliseconds. Good programs combine them: OMPL for the long way, Pilz LIN for the last ten centimetres.

**Timing.** A path has no times. *Time-optimal trajectory generation* and *Ruckig* add them within the limits of `joint_limits.yaml`. Without acceleration limits the motion is jerky. Fill them in, even if your model does not mention them.

**Servo.** `moveit_servo` moves the hand continuously from a joystick or a camera, slows down near obstacles and singular positions. Planning is for "go there", servoing for "follow this".

**Task constructor.** A grasp is many steps that depend on each other: approach, close, lift, carry, place. `moveit_task_constructor` plans them as one and tries other grasps when a later step fails.

**Eye and hand.** To grasp what a camera sees, you need the transform between camera and arm within a few millimetres. *Hand-eye calibration* measures it with a marker and fifteen poses. Without it everything lands 2 cm beside the target.

**Singular positions.** When two axes line up, the hand can lose a direction, and joints would have to turn infinitely fast. Straight lines fail there. An arm with seven joints can avoid it.
@end
@ask MoveIt plans happily through a shelf that you can see with your own eyes. Why?
- The planner is broken
+ The shelf is not in the planning scene
- The arm is too fast
@why MoveIt knows only what it is told: by you, with collision objects, or by a depth camera. {{m4}} shows both the crash and the cure.
@next control urdf perception
@doc https://moveit.picknik.ai | MoveIt 2 documentation

# simulation
@pic The same nodes, once with a real robot and once with a simulated one. They do not notice.
size 660x206
node n 20,60 190x84 "Your nodes" yellow "nothing changes here"
node r 420,14 226x70 "Real robot" lime "can break, costs money"
node s 420,118 226x70 "Simulator" sky "can crash a thousand times"
line n r both dots=1
line n s both dots=1
text 300,34 "/scan, /odom" mono anchor=middle size=15
text 300,184 "/scan, /odom" mono anchor=middle size=15
@end
A simulator is a program that pretends to be a robot in a room. It calculates how wheels roll, what the laser would see and what falls over. It sends the same topics as the real robot, so your code does not know the difference.

You can start before the hardware arrives. You can test at night on the train. You can crash a thousand times. And a hundred students can work with the one robot that the university owns.

@lab robot
@try 1 ros2 launch kit_sim world.launch.py world:=depot
The simulator of this site: small and quick, made for learning.
@try 2 ros2 topic list
From outside it looks like a robot.
@see /scan
@try 2 ros2 topic echo /clock --once
With one difference: a simulator brings its own time.
@see clock
@end

## Which one?

| | Best at | Needs | Free? |
|---|---|---|---|
| **[Gazebo](#concepts/gazebo)** | mobile robots, sensors, whole worlds with ROS 2 | Ubuntu, a normal computer | yes, open source |
| **Webots** | getting started quickly, many finished robots | Windows, Mac or Linux | yes, open source |
| **MuJoCo** | arms, legs, contacts, learning with neural networks | almost nothing | yes, open source |
| **Isaac Sim** | cameras that look real, thousands of robots at once | a strong NVIDIA RTX card | free to use |
| **MVSim** | many simple robots, very fast in 2.5D | a normal computer | yes, open source |

**New to it?** Take Gazebo if you use Ubuntu, Webots if you use Windows without WSL. **An arm that must touch things?** MuJoCo. **Training a camera network?** Isaac Sim.

For all of them there is a connection to [ros2_control](#concepts/control), so that the controllers stay the same.

You can try two of them here in the browser: MuJoCo in the [physics lab](#tools/physics), and a [small Gazebo](#concepts/gazebo) with the same files and commands as the real one.

## Mistakes people make

- **Believing it.** In a simulator there is no dust on the laser, no slipping wheel and no loose cable. What works there *may* work outside. What fails there certainly fails outside.
- **`use_sim_time` forgotten** for one node of ten. This one lives in another time, and tf2 breaks. See [Time](#concepts/time).
- **Building the building.** Two weeks of work for beautiful furniture that no test needs. Boxes are enough.
- **Too slow.** If the simulator reaches only a third of real time, simplify the collision shapes first.

@deep closing the gap to reality, tests without a window, and what the engines differ in
**Sim-to-real.** Measure the real robot and put the numbers in: mass, delay of the motors, noise of the laser, friction. For learned controllers, vary all of this at random in training (*domain randomisation*), so that the real world is just one more variation.

**Delays** matter most and are forgotten most. A real motor reacts after 30 to 100 ms, a camera picture is 60 ms old.

**Without a window** (*headless*) a simulator runs in [CI](#concepts/ci): start it, send a goal, check that the robot arrives within 60 seconds, after every change.

**Engines.** Rigid bodies are easy. Contacts are hard: is the cup pressed, sliding or tipping? MuJoCo treats contacts as slightly soft and stays fast and stable. Gazebo uses DART by default and can use Bullet. PhysX runs on the graphics card. If a grasp only works in one engine, your grasp is bad, not the engine good.

**Speed.** *Real-time factor* 1.0 means as fast as reality. Without cameras, MuJoCo reaches several hundred for one arm, and that is why robots learn to walk in it.

The packages `simulation_interfaces` define common services (reset, spawn, step) that several simulators understand. With them, tests do not depend on one product.
@end
@ask Your robot follows a line perfectly in the simulator and swings wildly on the real floor. What is a likely reason?
- ROS 2 behaves differently on real robots
+ Real motors and cameras react later than the simulated ones
- The line is too long
@why A delay turns a well-tuned controller into a swinging one. Measure the real delay, put it into the simulator, and tune again.
@next gazebo urdf time
@doc Capabilities/About-Simulation | About simulation

# gazebo
@pic Gazebo has its own topics. The bridge translates in both directions.
size 660x196
node g 12,54 200x84 "Gazebo" orange "world, physics, sensors"
node b 258,54 144x84 "Bridge" dark "ros_gz_bridge"
node r 448,54 200x84 "ROS 2" sky "your nodes"
line g b both dots=1
line b r both dots=1
text 112,172 "gz.msgs.LaserScan" mono anchor=middle size=14.5
text 548,172 "sensor_msgs/LaserScan" mono anchor=middle size=14.5
@end
Gazebo is the simulator that most ROS 2 projects use. It calculates gravity, wheels and collisions, has lasers, cameras and IMUs, and draws it all. It is a program of its own with its own messages. A small node, the **bridge**, connects it with ROS 2.

**Mind the names.** Until 2022 there were two: the old Gazebo ("Classic", with the command `gazebo`), which ended in January 2025, and the new one, for a time called *Ignition*. Today only the new one lives, simply called Gazebo, with the command `gz`. If a tutorial uses `gazebo_ros` or `<gazebo>` plugins that begin with `libgazebo_ros`, it is about the old one.

## Install

Each ROS version has one matching Gazebo. The package takes care of it:

```sh
sudo apt install ros-lyrical-ros-gz
```

Open a new terminal afterwards. The old one does not know the command `gz` yet.

| ROS 2 | Gazebo |
|---|---|
| Jazzy | Harmonic |
| Kilted | Ionic |
| Lyrical | Jetty |

## A first world

A world is a file in the format SDF, a relative of [URDF](#concepts/urdf):

```xml my_world.sdf
<?xml version="1.0"?>
<sdf version="1.10">
  <world name="room">
    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors"/>

    <light type="directional" name="sun"><direction>-0.5 0.1 -0.9</direction></light>
    <model name="floor">
      <static>true</static>
      <link name="link">
        <collision name="c"><geometry><plane><normal>0 0 1</normal></plane></geometry></collision>
        <visual name="v"><geometry><plane><normal>0 0 1</normal><size>20 20</size></plane></geometry></visual>
      </link>
    </model>
    <model name="crate">
      <pose>2 0 0.25 0 0 0</pose>
      <link name="link">
        <collision name="c"><geometry><box><size>0.5 0.5 0.5</size></box></geometry></collision>
        <visual name="v"><geometry><box><size>0.5 0.5 0.5</size></box></geometry></visual>
      </link>
    </model>
  </world>
</sdf>
```

```sh
gz sim my_world.sdf
```

## Your robot in it

In the URDF you add what only the simulator needs, inside `<gazebo>` tags: the drive and the sensors.

```xml in my_robot.urdf.xacro
<gazebo>
  <plugin filename="gz-sim-diff-drive-system" name="gz::sim::systems::DiffDrive">
    <left_joint>wheel_left_joint</left_joint>
    <right_joint>wheel_right_joint</right_joint>
    <wheel_separation>0.30</wheel_separation>
    <wheel_radius>0.035</wheel_radius>
    <topic>cmd_vel</topic>
    <odom_topic>odom</odom_topic>
  </plugin>
</gazebo>
<gazebo reference="laser">
  <sensor name="laser" type="gpu_lidar">
    <topic>scan</topic>
    <update_rate>10</update_rate>
    <lidar>
      <scan><horizontal><samples>360</samples><min_angle>-3.14</min_angle><max_angle>3.14</max_angle></horizontal></scan>
      <range><min>0.1</min><max>10</max></range>
    </lidar>
  </sensor>
</gazebo>
```

And the bridge says which topics cross over, in which direction:

```yaml bridge.yaml
- ros_topic_name: /clock
  gz_topic_name: /clock
  ros_type_name: rosgraph_msgs/msg/Clock
  gz_type_name: gz.msgs.Clock
  direction: GZ_TO_ROS
- ros_topic_name: /scan
  gz_topic_name: /scan
  ros_type_name: sensor_msgs/msg/LaserScan
  gz_type_name: gz.msgs.LaserScan
  direction: GZ_TO_ROS
- ros_topic_name: /cmd_vel
  gz_topic_name: /cmd_vel
  ros_type_name: geometry_msgs/msg/Twist
  gz_type_name: gz.msgs.Twist
  direction: ROS_TO_GZ
```

```sh
ros2 run ros_gz_bridge parameter_bridge --ros-args -p config_file:=bridge.yaml
```

For a quick try, the same goes on one line: **topic@ROS type**, a sign, **Gazebo type**.

| Sign | Direction | For |
|---|---|---|
| `[` | from Gazebo to ROS 2 | sensors, `/clock`, `/odom` |
| `]` | from ROS 2 to Gazebo | commands |
| `@` | both | rarely needed |

The flat side of the bracket is where the data goes.

@lab robot
This page has a small Gazebo of its own. It understands the same files and commands as the real one, but it moves robots on the floor only: nothing tips over, and it has no grippers.
@bg gz sim -r /opt/ros/lyrical/share/kit_gazebo/worlds/arena.sdf
@try 1 gz model --list
These things are in the world. A robot is not among them yet.
@see crate_1
@try 1 xacro /opt/ros/lyrical/share/kit_gazebo/urdf/kit.urdf.xacro > kit.urdf
First make one file out of the model.
@try 1 ros2 run ros_gz_sim create -name kit -file ~/kit.urdf -z 0.01
Then put it into the world.
@see Entity creation successful
@try 1 gz topic -l
Gazebo knows `/scan`. Ask `ros2 topic list`, and you will not find it there.
@see /scan/points
@try 2 ros2 run ros_gz_bridge parameter_bridge /scan@sensor_msgs/msg/LaserScan[gz.msgs.LaserScan /cmd_vel@geometry_msgs/msg/Twist]gz.msgs.Twist
The bridge opens: the scan comes over, and commands go the other way.
@see Creating GZ->ROS Bridge
@try 1 ros2 topic echo /scan --once --no-arr
Now ROS 2 has it, too.
@see range_max
@try 1 ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.2}, angular: {z: 0.4}}"
Kit drives in circles until the next command comes.
@see publishing #1
@end

With the buttons above the picture you can pause the world, put a box in the way of Kit, and see what its lidar and its camera see. All of it together, with one command: `ros2 launch kit_gazebo sim.launch.py`.

Fifteen robots in Gazebo have something wrong with them, and [you can repair them](#drills).

@work gazebo

## Mistakes people make

- **Nothing moves and no sensor speaks.** Gazebo starts paused. Press play, or start it with `-r`.
- **The topic exists in Gazebo but not in ROS.** The bridge lacks a line. `gz topic -l` lists one side, `ros2 topic list` the other.
- **The topic is on both sides and stays empty.** The direction is the wrong way round. `ros2 topic info` shows that nobody sends.
- **No laser data.** The world lacks the plugin `gz-sim-sensors-system`. The world `empty.sdf` that comes with Gazebo does not have it. Or the computer has no graphics support (try `--render-engine ogre`).
- **The scan has a strange frame**, such as `my_robot/base_footprint/lidar`. Write `<gz_frame_id>laser</gz_frame_id>` into the sensor.
- **"Entity creation successful", and nothing is there.** `create` only knows that Gazebo has received the wish. The reason is in the terminal of Gazebo, often a name that is taken.
- **The robot falls through the floor or explodes.** A link has no `collision` or no `inertial`, or parts overlap at the start.
- **`/clock` is not bridged.** Then all nodes with `use_sim_time` stand still.

@deep ros2_control inside, spawning, speed, and running without a window
**With ros2_control.** For more than two wheels, leave the finished drive plugin out and use `gz_ros2_control`. The URDF then names `gz_ros2_control/GazeboSimSystem` as hardware, and your real controllers and YAML files run unchanged.

**Spawning.** `ros2 run ros_gz_sim create -topic robot_description -z 0.1` puts the robot from `/robot_description` into a running world. The same can be done for obstacles during a test.

**Frames.** The drive plugin publishes `odom` → `base_link` on its own topic; bridge it to `/tf`, or let your own odometry do it, never both. Sensors use a frame with the name of the link. Set `gz_frame_id` if it does not match.

**Speed.** `max_step_size` (1 ms) and `real_time_factor` in the world file. Set the factor to 0 for "as fast as possible". Cameras and `gpu_lidar` cost most: lower their rate.

**Without a window:** `gz sim -s -r --headless-rendering my_world.sdf`. `-s` is the server only, `-r` starts at once.

Finished models and worlds are at app.gazebosim.org. A link in the world file is enough, and Gazebo downloads the model.

`gz sim` can also record and replay whole runs (`--record`), which is handy to look at a failed test from CI.
@end
@ask You follow a tutorial that says `sudo apt install ros-humble-gazebo-ros-pkgs`. What do you think?
+ It is about the old Gazebo Classic. I look for a newer one that uses `ros_gz`
- I replace `humble` with `lyrical`, then it works
- I need a stronger computer
@why The old packages were not carried over to newer versions. The ideas are similar, but plugins and commands have other names.
@next simulation urdf control
@doc Integrations-and-related/Simulators/Gazebo/Simulation-Gazebo | Gazebo tutorials
@doc https://gazebosim.org/docs/latest/getstarted/ | Gazebo documentation
