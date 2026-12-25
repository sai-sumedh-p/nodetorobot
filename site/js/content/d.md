# d1

Kit has a new lidar, a sensor that measures the distance to everything around it. The numbers arrive, but nothing shows up around the robot. Kit does not know where the sensor is mounted.

## Think in frames

Every sensor measures from its own position. A **frame** is a point and a direction to measure from. Robots have many: one for the base, one for each sensor, each wheel, each joint.

A **transform** says where one frame sits inside another.

@ask The lidar sees a wall exactly 1.00 m straight ahead. It is mounted 0.05 m in front of the robot's centre, facing forward. How far is the wall from the centre?
- 0.95 m
- 1.00 m
+ 1.05 m
- It depends on the height of the lidar
@why The lidar already sticks out 5 cm towards the wall. This small addition, done for every sensor and every arm joint, is what the tf2 library does for you.

## Ask for the missing link

`tf2_echo` prints where one frame is inside another. The base is called `base_link`. The lidar stamps its data with the frame `laser`.

@do Ask where laser is inside base_link.
@run 1 ros2 run tf2_ros tf2_echo base_link laser
@solve wait 2500

## Publish the transform

You measured it: the lidar sits 0.05 m forward and 0.13 m above the base, facing forward. It never moves, so its transform is **static**.

@do Publish the transform from base_link to laser in terminal 2.
@run 2 ros2 run tf2_ros static_transform_publisher --x 0.05 --z 0.13 --frame-id base_link --child-frame-id laser
@deep
In ROS, x points forward, y to the left and z up, always. Angles are in radians, counter-clockwise when you look from above. If you learn one convention by heart, learn this one.
@end

## Look again

Terminal 1 found the frame as soon as it appeared. And in the Robot view, red dots now sit on the walls: with the transform, the measurements finally have a place in the world.

@do Open the Frames view and select laser to see where it sits.
@solve do pick
@hint The Frames tab is above the robot. Click the box called laser.

## Get it wrong on purpose

You will meet robots where somebody mounted a sensor sideways and told nobody. See what it looks like.

@do Restart the publisher with an extra --yaw 1.57 and watch the red dots.
@solve stop 2
@key 2 ros2 run tf2_ros static_transform_publisher --x 0.05 --z 0.13 --yaw 1.57 --frame-id base_link --child-frame-id laser
@hint Press Ctrl+C in terminal 2, press the Up arrow to get the command back, and add --yaw 1.57.

## Put it right

The scan no longer matches the walls: it is turned by 90 degrees. Remember this picture. It is how a wrong mounting angle always looks.

@do Publish the correct transform again, without the yaw.
@solve stop 2
@key 2 ros2 run tf2_ros static_transform_publisher --x 0.05 --z 0.13 --frame-id base_link --child-frame-id laser

@recap
- A frame is a place to measure from, a transform links a child frame to its parent
- x forward, y left, z up, metres and radians
- `static_transform_publisher` for things that never move
- `tf2_echo <parent> <child>` prints a transform
- A scan that is turned against the walls means a wrong mounting angle
@end

# d2

A lidar is screwed on. A robot moves. Its place in the world has to be published again and again, with the time it was true. You will write the node that does it.

## Two kinds of transforms

Static transforms go out once on `/tf_static`. Moving ones go out many times a second on `/tf`, each with a time stamp.

@ask Why does every moving transform carry a time stamp?
- To measure how fast the network is
+ So that a measurement can be matched with where the robot was at that moment
- Because all messages must have one
- To delete old data
@why A scan taken half a second ago belongs to where the robot was half a second ago. tf2 keeps the last ten seconds and can answer "where was the lidar at 12:03:04.200?"

## Write the broadcaster

`frame_pub.py` listens to the turtle's pose. For each pose, send a transform from `world` to `turtle1`. A transform needs six things:

```py
t = TransformStamped()
t.header.stamp = self.get_clock().now().to_msg()
t.header.frame_id = 'world'          # the parent
t.child_frame_id = 'turtle1'         # the child
t.transform.translation.x = msg.x
t.transform.translation.y = msg.y
```

The rotation is a **quaternion**, four numbers that describe a direction in space. `quaternion_from_euler(roll, pitch, yaw)` makes one from angles.

@do Finish on_pose() in frame_pub.py and send the transform with self.br.sendTransform(t).
@hint The turtle only turns around the vertical axis: quaternion_from_euler(0, 0, msg.theta) gives x, y, z, w in that order.
@file ~/ros2_ws/src/kit_py/kit_py/frame_pub.py
```py
import rclpy
from geometry_msgs.msg import TransformStamped
from rclpy.node import Node
from tf2_ros import TransformBroadcaster
from tf_transformations import quaternion_from_euler
from turtlesim_msgs.msg import Pose


class FramePub(Node):
    def __init__(self):
        super().__init__('frame_pub')
        self.br = TransformBroadcaster(self)
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)

    def on_pose(self, msg):
        t = TransformStamped()
        t.header.stamp = self.get_clock().now().to_msg()
        t.header.frame_id = 'world'
        t.child_frame_id = 'turtle1'
        t.transform.translation.x = msg.x
        t.transform.translation.y = msg.y
        q = quaternion_from_euler(0, 0, msg.theta)
        t.transform.rotation.x = q[0]
        t.transform.rotation.y = q[1]
        t.transform.rotation.z = q[2]
        t.transform.rotation.w = q[3]
        self.br.sendTransform(t)


def main():
    rclpy.init()
    rclpy.spin(FramePub())


if __name__ == '__main__':
    main()
```

## Run it

@do Build and run frame_pub in terminal 1. The Frames view shows the new frame.
@run 1 colcon build --symlink-install
@run 1 ros2 run kit_py frame_pub

## Check it against the truth

@do Drive the turtle, then compare tf2_echo with the turtle's own pose.
@key 2 ros2 topic pub -r 2 -t 5 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.5}, angular: {z: 0.8}}"
@key 2 ros2 run tf2_ros tf2_echo world turtle1
@solve wait 1800
@hint tf2_echo takes the parent first, then the child: world turtle1

## Hang something on it

Frames form a tree. If you attach a child to `turtle1`, it moves along for free. Put a carrot one unit in front of the turtle's nose.

@do Publish a static frame called carrot, 1.0 in front of turtle1.
@solve stop 2
@key 2 ros2 run tf2_ros static_transform_publisher --x 1.0 --frame-id turtle1 --child-frame-id carrot
@deep
Each frame has exactly **one** parent, so there is exactly one path between any two frames. If two nodes publish the same child with different parents, the frame jumps back and forth between them. When a robot flickers in RViz, look for that first.
@end

@recap
- Moving transforms go on `/tf`, many times a second, with a time stamp
- `TransformBroadcaster(self).sendTransform(t)`
- Rotations are quaternions: use `quaternion_from_euler(roll, pitch, yaw)`
- Frames form a tree, and children move with their parents
@end

# d3

Publishing frames is one half. The other half is asking: where is that thing, *seen from here*? With that one question, one turtle can follow another in a dozen lines.

## Read the question right

```py
buffer.lookup_transform('turtle2', 'turtle1', Time())
```

The first name is where you stand. The second is what you ask about. `Time()` means: the latest you have.

@ask What does the call above give you?
- The position of turtle2 in the world
- The position of turtle2, seen from turtle1
+ The position of turtle1, seen from turtle2
- The distance between them
@why Target first, source second. The answer is in the target's frame: x is how far ahead of turtle2's nose turtle1 is, y is how far to its left. That is exactly what you need to steer.

## Write the follower

Two turtles are in the window and both have frames. `follower.py` has a buffer and a listener that fills it. Finish `step()`:

1. Look up turtle1 as seen from turtle2
2. Steer: `angular.z = 4.0 * atan2(y, x)`
3. Drive: `linear.x = 1.0 * distance`

The lookup fails when a frame is not there yet, so it sits in a `try`.

@do Finish follower.py.
@file ~/ros2_ws/src/kit_py/kit_py/follower.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.time import Time
from tf2_ros import Buffer, TransformException, TransformListener


class Follower(Node):
    def __init__(self):
        super().__init__('follower')
        self.declare_parameter('target', 'turtle1')
        self.buffer = Buffer()
        self.listener = TransformListener(self.buffer, self)
        self.pub = self.create_publisher(Twist, '/turtle2/cmd_vel', 10)
        self.create_timer(0.1, self.step)

    def step(self):
        target = self.get_parameter('target').value
        try:
            t = self.buffer.lookup_transform('turtle2', target, Time())
        except TransformException as e:
            self.get_logger().warning(str(e), throttle_duration_sec=1.0)
            return
        x = t.transform.translation.x
        y = t.transform.translation.y
        cmd = Twist()
        cmd.linear.x = 1.0 * math.hypot(x, y)
        cmd.angular.z = 4.0 * math.atan2(y, x)
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Follower())


if __name__ == '__main__':
    main()
```
@hint t.transform.translation has x and y. No trigonometry with theta is needed: the lookup already did it.

## Let it follow

@do Build and run the follower. Drive turtle1 around until turtle2 has caught up with it.
@run 1 colcon build --symlink-install
@run 1 ros2 run kit_py follower
@key 2 ros2 topic pub -r 2 -t 8 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.5}, angular: {z: 0.7}}"
@solve wait 5000

## Meet the clock trap

`Time()` means the latest transform. It is tempting to ask for *right now* instead. Try it: replace `Time()` with `self.get_clock().now()`.

@do Make that change, build, run, and read the warning.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_py/kit_py/follower.py target, Time()) => target, self.get_clock().now())
@key 1 colcon build --symlink-install && ros2 run kit_py follower
@solve wait 1500
@deep
A transform is always a little old: it was measured, sent and received. "Now" lies in the future of everything in the buffer, and tf2 refuses to guess. That is what *extrapolation into the future* means.

There are two honest ways out. Ask for the latest with `Time()`. Or ask for a certain moment and allow it to arrive: `lookup_transform(a, b, stamp, timeout=Duration(seconds=0.1))`. For a scan, use the stamp of the scan.
@end

## Fix it

@do Go back to Time() and get turtle2 following again.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_py/kit_py/follower.py target, self.get_clock().now()) => target, Time())
@key 1 colcon build --symlink-install && ros2 run kit_py follower
@solve wait 1500

## Chase the carrot

The target frame is a parameter. A frame called `carrot1` is fixed two units behind turtle1.

@do Without stopping the node, make turtle2 follow carrot1.
@key 2 ros2 param set /follower target carrot1
@solve wait 5000
@hint ros2 param set /follower target carrot1

@recap
- `lookup_transform(target, source, time)`: the source, seen from the target
- `Time()` is "the latest", `now()` is usually too new
- Always catch `TransformException`: frames appear late and disappear
- Because every frame is in one tree, you can follow anything
@end

# d4

Publishing each frame by hand gets old. A robot description, called **URDF**, lists all parts and how they are joined. One node reads it and publishes every frame for you.

## Links and joints

A URDF has two kinds of entries. A **link** is a rigid part. A **joint** connects a parent link to a child link and says where and how it may move.

Open `mini.urdf`. It describes a small robot body on a base.

@ask A robot has 7 links. How many joints must its URDF have?
- 7
+ 6
- 8
- As many as you like
@why Every link except the first hangs on exactly one parent. So there is always one joint fewer than there are links. If the count is off, a part is floating or hanging on two parents.

## Show it

`robot_state_publisher` gets the text of the file as a parameter, publishes the frames and announces the model, so that viewers can draw it. `$(cat FILE)` puts the text of a file into a command. You know that from {{l6}}.

@do Start it with mini.urdf in terminal 1.
@run 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/mini.urdf)"

## Add a mast

Give the robot a mast: a new link and a joint that fixes it to the body. In the file, before `</robot>`:

```xml
<link name="mast">
  <visual>
    <origin xyz="0 0 0.1"/>
    <geometry><cylinder radius="0.02" length="0.2"/></geometry>
    <material name="ivory"/>
  </visual>
</link>
<joint name="mast_joint" type="fixed">
  <parent link="body"/>
  <child link="mast"/>
  <origin xyz="0 0 0.06"/>
</joint>
```

@do Add the mast, check the file with check_urdf, then restart the publisher.
@file ~/mini.urdf
```xml
<?xml version="1.0"?>
<robot name="mini">
  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>

  <link name="base_link">
    <visual>
      <geometry><cylinder radius="0.15" length="0.04"/></geometry>
      <material name="dark"/>
    </visual>
  </link>

  <link name="body">
    <visual>
      <geometry><box size="0.2 0.16 0.12"/></geometry>
      <material name="yellow"/>
    </visual>
  </link>
  <joint name="body_joint" type="fixed">
    <parent link="base_link"/>
    <child link="body"/>
    <origin xyz="0 0 0.08"/>
  </joint>

  <link name="mast">
    <visual>
      <origin xyz="0 0 0.1"/>
      <geometry><cylinder radius="0.02" length="0.2"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>
  <joint name="mast_joint" type="fixed">
    <parent link="body"/>
    <child link="mast"/>
    <origin xyz="0 0 0.06"/>
  </joint>
</robot>
```
@key 2 check_urdf mini.urdf
@solve stop 1
@key 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/mini.urdf)"
@hint The origin of the joint says where the child starts. The origin of the visual shifts only the drawing, so that the mast stands on the body instead of poking through it.

## Make something move

A head that turns needs a joint of type `revolute`, with an axis and limits:

```xml
<joint name="head_joint" type="revolute">
  <parent link="mast"/>
  <child link="head"/>
  <origin xyz="0 0 0.2"/>
  <axis xyz="0 0 1"/>
  <limit lower="-1.5" upper="1.5" effort="1" velocity="2"/>
</joint>
```

@do Add a link called head and this joint. Then restart the publisher in terminal 1.
@file ~/mini.urdf
```xml
<?xml version="1.0"?>
<robot name="mini">
  <material name="yellow"><color rgba="1.0 0.76 0.10 1"/></material>
  <material name="ivory"><color rgba="0.95 0.93 0.88 1"/></material>
  <material name="dark"><color rgba="0.17 0.18 0.20 1"/></material>

  <link name="base_link">
    <visual>
      <geometry><cylinder radius="0.15" length="0.04"/></geometry>
      <material name="dark"/>
    </visual>
  </link>

  <link name="body">
    <visual>
      <geometry><box size="0.2 0.16 0.12"/></geometry>
      <material name="yellow"/>
    </visual>
  </link>
  <joint name="body_joint" type="fixed">
    <parent link="base_link"/>
    <child link="body"/>
    <origin xyz="0 0 0.08"/>
  </joint>

  <link name="mast">
    <visual>
      <origin xyz="0 0 0.1"/>
      <geometry><cylinder radius="0.02" length="0.2"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>
  <joint name="mast_joint" type="fixed">
    <parent link="body"/>
    <child link="mast"/>
    <origin xyz="0 0 0.06"/>
  </joint>

  <link name="head">
    <visual>
      <origin xyz="0.02 0 0.04"/>
      <geometry><box size="0.12 0.16 0.08"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>
  <joint name="head_joint" type="revolute">
    <parent link="mast"/>
    <child link="head"/>
    <origin xyz="0 0 0.2"/>
    <axis xyz="0 0 1"/>
    <limit lower="-1.5" upper="1.5" effort="1" velocity="2"/>
  </joint>
</robot>
```
@solve stop 1
@key 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/mini.urdf)"
@hint The head needs a visual too, or you will not see it. A box of 0.12 by 0.16 by 0.08 looks right.

## Turn the head

The publisher needs to know each joint's angle. On a real robot that comes from encoders. For testing there is a tool with sliders.

@do Start the slider tool in terminal 2 and turn the head by at least half a radian.
@run 2 ros2 run joint_state_publisher_gui joint_state_publisher_gui
@solve do slide
@deep
The sliders publish on `/joint_states`. `robot_state_publisher` combines the angles with the URDF and publishes the frames. That is the whole pipeline: *encoders → joint_states → robot_state_publisher → tf*. On Kit, the wheel encoders feed the same topic.
@end

@recap
- URDF: links are parts, joints connect a parent to a child
- One joint fewer than links, always a tree
- `robot_state_publisher` turns the model and `/joint_states` into frames
- `check_urdf` finds mistakes before the robot does
@end

# d5

@report
**The map is a mess.** Mapping worked fine yesterday. In the evening somebody re-mounted the lidar, because its cable was in the way. The cable used to leave at the back. Now it leaves on the right-hand side.

Since then every wall is drawn in the wrong place, and it gets worse whenever Kit turns.
@end

## Find the twist

Kit stands in a small room. The Robot view shows the real walls and, in red, where Kit believes the lidar hits are. Terminal 1 runs the node that says where the lidar is mounted.

Work out how the lidar is turned now, correct it, and then start mapping afresh: a map that is already wrong does not heal.

@goal The lidar's frame matches how it is mounted
@goal The scan lies on the walls
@goal Mapping was restarted after the fix
@hint Compare the red dots with the walls. By what angle would you have to turn them to fit?
@hint The lidar was turned by a quarter turn. The transform in terminal 1 still says yaw 0. Quarter turns are 1.5708 radians, one way or the other.
@hint If the cable moved from the back to the right, the front moved from ahead to the left. Left is positive: --yaw 1.5708
@hint SLAM runs in terminal 2. Stop it with Ctrl+C and start it again once the scan fits.
@solve stop 1
@key 1 ros2 run tf2_ros static_transform_publisher --z 0.18 --yaw 1.5708 --frame-id base_footprint --child-frame-id base_scan
@solve wait 800
@solve stop 2
@key 2 ros2 launch slam_toolbox online_async_launch.py use_sim_time:=false
@solve wait 3000

@debrief
The lidar had been turned by 90 degrees, but the transform still claimed that it faces forward. Every measurement was correct. Only its *meaning* was wrong.

That is why the map got worse with every turn. As long as Kit stood still, the error was one consistent rotation. As soon as it turned, new walls were drawn at new wrong angles over the old ones.

No node reported an error. Software cannot know how a sensor is screwed on. Whenever a scan and the world disagree by a constant angle, look at the static transform first. And after a mechanical change, checking it takes ten seconds.
@end
