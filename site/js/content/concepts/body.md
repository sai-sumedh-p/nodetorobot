# frames
@pic Three points to measure from. The same cup has another address in each of them.
size 660x238
axes 60,196 58 0 "map"
node r 226,96 128x74 "" yellow
axes 290,134 46 0.35 "base_link" dy=62
axes 392,66 40 0.35 "camera" dy=-18 dx=22
disc 566,120 17 red
text 566,164 "the cup" bold anchor=middle
line 72,186 540,124 dash
line 300,130 544,120 dash
line 404,66 546,112 dash
@end
"The cup is one metre in front." In front of what? Of the camera, of the robot, of the door? A position only means something together with the point it was measured from. This point, with its directions, is called a **frame**.

A robot has many of them: `map` for the room, `base_link` for the robot itself, `laser`, `camera`, one for every joint of the arm. **tf2** is the part of ROS 2 that knows where all frames are, at every moment. You ask: "Where is this point, seen from the map?", and it does the arithmetic.

@play frames

Each frame hangs from exactly one parent, like the parts of a mobile. So the frames form a tree.

@lab frames robot
@bg ros2 launch turtle_tf2_py turtle_tf2_demo.launch.py
Two turtles. Each one publishes its frame, and the second uses tf2 to follow the first.
@try 1 ros2 run tf2_ros tf2_echo turtle2 turtle1
Where is turtle 1, seen from turtle 2?
@see Translation
@try 2 ros2 topic pub -r 2 -t 20 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.5}, angular: {z: 0.8}}"
Move the first turtle and watch the numbers and the follower.
@see publishing
@try 1 ros2 run tf2_ros static_transform_publisher --x 1.0 --frame-id turtle1 --child-frame-id carrot
Hang a new frame one metre in front of turtle 1. It appears in the tree and moves along by itself.
@see Spinning until stopped
@end

## The names everybody uses

| Frame | What it is | Who publishes it |
|---|---|---|
| `map` | The room. Never moves. | the start of the tree |
| `odom` | Where the robot was switched on. Slides slowly against `map`. | `map` → `odom`: [localization](#concepts/localization) |
| `base_link` | The robot. | `odom` → `base_link`: [odometry](#concepts/odometry) |
| `laser`, `camera_link`, ... | Parts on the robot. | the [robot model](#concepts/urdf) |

In all of them **x points forward, y to the left, z up**. Cameras are the exception: in an *optical* frame z points into the picture, x right and y down.

## In code: ask where something is

@code 2 python3 ~/where.py
@see turtle1 is
```py ~/where.py
import rclpy
from rclpy.node import Node
from rclpy.time import Time
from tf2_ros import Buffer, TransformException, TransformListener


class Where(Node):
    def __init__(self):
        super().__init__('where')
        self.buffer = Buffer()
        self.listener = TransformListener(self.buffer, self)
        self.create_timer(0.5, self.tick)

    def tick(self):
        try:
            # target frame, source frame, Time() means: the newest you have
            t = self.buffer.lookup_transform('turtle2', 'turtle1', Time())
        except TransformException as e:
            self.get_logger().warning(f'not yet: {e}')
            return
        p = t.transform.translation
        self.get_logger().info(f'turtle1 is {p.x:.2f} m ahead and {p.y:.2f} m to the left')


def main():
    rclpy.init()
    rclpy.spin(Where())


if __name__ == '__main__':
    main()
```
```cpp where.cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "tf2_ros/buffer.hpp"
#include "tf2_ros/transform_listener.hpp"

class Where : public rclcpp::Node
{
public:
  Where() : Node("where"), buffer_(get_clock()), listener_(buffer_)
  {
    timer_ = create_timer(std::chrono::milliseconds(500), [this]() {
      try {
        auto t = buffer_.lookupTransform("turtle2", "turtle1", tf2::TimePointZero);
        const auto & p = t.transform.translation;
        RCLCPP_INFO(get_logger(), "turtle1 is %.2f m ahead and %.2f m to the left", p.x, p.y);
      } catch (const tf2::TransformException & e) {
        RCLCPP_WARN(get_logger(), "not yet: %s", e.what());
      }
    });
  }

private:
  tf2_ros::Buffer buffer_;
  tf2_ros::TransformListener listener_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Where>());
  rclcpp::shutdown();
}
```
@end

@work frames

## Mistakes people make

- **Two trees.** Somewhere a link is missing, and `lookup_transform` says that the frames are not part of the same tree. `ros2 run tf2_tools view_frames` draws the tree and shows the gap.
- **Two parents.** Two programs publish the same frame. The robot in RViz jumps back and forth.
- **`extrapolation into the future`.** You ask for a moment that tf2 has not heard about yet. Wait a little (`timeout=Duration(seconds=0.2)`), or the clocks of two computers differ. See [Time](#concepts/time).
- **A fixed part published ten times per second.** Use the static publisher or the robot model. It sends once, and everybody gets it.

@deep the ten seconds of memory, time travel, and who may move what
`/tf` carries moving frames and `/tf_static` the fixed ones, which are kept for late listeners. The buffer in every listener remembers ten seconds and interpolates between two known moments. So you can ask where the robot was *when the picture was taken*, and you should: `lookup_transform('map', msg.header.frame_id, msg.header.stamp)`. With `Time()` you mix an old picture with a new position.

`lookup_transform_full` goes further: where was this point two seconds ago, seen from where I am now? It needs a frame that did not move meanwhile, usually `odom` or `map`.

`map` → `odom` looks strange at first. Why not `map` → `base_link`? Because `base_link` already has a parent. Odometry is smooth but drifts. Localization is right but jumps. So the localization publishes only the *difference* and pushes the whole `odom` tree to where it belongs. Controllers that need smoothness work in `odom`, planners that need the truth work in `map`. REP 105 describes this.

`base_footprint` is an optional extra: the shadow of `base_link` on the ground.

With several robots, each needs its own frame names, for example `robot1/base_link`. `robot_state_publisher` has the parameter `frame_prefix` for this. The alternative is one `/tf` topic per robot by remapping.
@end
@ask The laser is mounted 20 cm in front of the robot's centre and sees a wall at 1 m, straight ahead. How far is the wall from `base_link`?
- 0.8 m
- 1.0 m
+ 1.2 m
@why The laser sits further in front, so from the centre it is 20 cm more. This small sum, in three dimensions and with rotations, is what tf2 does all day.
@next rotations urdf time
@doc ROS-Framework/interfaces/Working-with-interfaces/About-Tf2/About-Tf2 | About tf2
@doc Developer-Tools/Debugging/Debugging-Tf2-Problems/Debugging-Tf2-Problems | Debugging tf2 problems

# rotations
@pic Roll tips to the side, pitch nods, yaw turns. A robot on a flat floor only knows yaw.
size 660x196
node a 30,64 130x66 "" yellow
node b 265,64 130x66 "" yellow
node c 500,64 130x66 "" yellow
path "M95 58C150 20 190 60 176 110" color=red width=6 arrow
path "M285 52C300 12 360 12 380 46" color=#12a05a width=6 arrow
path "M512 146C540 176 600 176 622 140" color=blue width=6 arrow
text 95,186 "roll, around x" bold anchor=middle
text 330,186 "pitch, around y" bold anchor=middle
text 565,34 "yaw, around z" bold anchor=middle
@end
People say "turn left by 90 degrees". ROS says `z: 0.707, w: 0.707`. Both mean the same. This page explains why, and how you never have to think about it again.

**Radians.** ROS measures angles in radians. A full turn is 2π, about 6.28. A quarter turn is π/2, about 1.57. Left is positive, right is negative.

**Quaternions.** In messages, a direction is stored as four numbers `x, y, z, w`. That looks clumsy, but it has no weak spots, while three angles do. For a robot on a flat floor only two of the four matter.

@play turn

**You never write a quaternion by hand.** Think in angles and convert.

@code 1 python3 ~/angles.py
@see yaw 90.0
```py ~/angles.py
from math import atan2, cos, degrees, pi, radians, sin


def to_quaternion(yaw):
    """Angle in radians -> x, y, z, w"""
    return 0.0, 0.0, sin(yaw / 2), cos(yaw / 2)


def to_yaw(x, y, z, w):
    """x, y, z, w -> angle in radians, between -pi and pi"""
    return atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z))


def difference(a, b):
    """The short way from angle b to angle a"""
    return (a - b + pi) % (2 * pi) - pi


q = to_quaternion(radians(90))
print('quaternion', [round(v, 3) for v in q])
print('yaw', round(degrees(to_yaw(*q)), 1))
print('from 170 to -170 it is', round(degrees(difference(radians(-170), radians(170)))), 'degrees')
```
```cpp angles.cpp
#include <cmath>
#include <cstdio>

#include "tf2/LinearMath/Matrix3x3.hpp"
#include "tf2/LinearMath/Quaternion.hpp"

int main()
{
  tf2::Quaternion q;
  q.setRPY(0.0, 0.0, M_PI_2);  // roll, pitch, yaw
  std::printf("quaternion %.3f %.3f %.3f %.3f\n", q.x(), q.y(), q.z(), q.w());

  double roll, pitch, yaw;
  tf2::Matrix3x3(q).getRPY(roll, pitch, yaw);
  std::printf("yaw %.1f\n", yaw * 180.0 / M_PI);
}
```
@end

@lab none
@try 1 python3 ~/angles.py
Run the code from above.
@see yaw 90.0
@try 1 python3 -c "from math import radians; print(radians(45))"
A quick conversion at any time.
@see 0.785
@end

## Mistakes people make

- **All four numbers zero.** That is not "no rotation", it is nonsense, and RViz complains. No rotation is `w: 1.0` and the rest 0.
- **Degrees in a message.** `angular.z: 90` means fourteen turns per second.
- **The long way round.** From 170° to -170° it is 20°, not 340°. Always bring a difference back into the range from -180° to 180°, as `difference()` does above.
- **`w` in the wrong place.** ROS and most Python libraries write `x, y, z, w`. Eigen in C++ (its constructor) and some others begin with `w`.

@deep gimbal lock, order of rotations, and calculating with quaternions
Three angles have a weak spot. If you pitch by exactly 90°, roll and yaw turn around the same line, and one direction is lost. This is called *gimbal lock*. Near that point, tiny movements make the angles jump. Quaternions do not have it, can be blended smoothly (*slerp*), and are cheap to combine.

The order matters. ROS means *fixed axes*: first roll around x, then pitch around y, then yaw around z, all around axes that do not move along. This equals yaw-pitch-roll around the moving axes.

Combine two rotations by multiplying: `q = q2 * q1` turns first by `q1`, then by `q2`, both seen from outside. The opposite rotation is the conjugate: `(-x, -y, -z, w)`. `q` and `-q` are the same direction, so never compare quaternions number by number. The angle between two is `2 * acos(|q1 · q2|)`.

After many multiplications the length drifts away from 1. Normalize now and then.

In Python, `tf_transformations`, `scipy.spatial.transform.Rotation` and `transforms3d` do all of this. Look up whether `w` comes first or last: SciPy puts it last, `transforms3d` first.
@end
@ask A message contains `orientation: {x: 0, y: 0, z: 1, w: 0}`. Which way does the robot face?
- Straight ahead, as at the start
- To the left
+ Backwards
@why `z = sin(yaw/2) = 1` means yaw/2 is 90°, so the yaw is 180°. Try it in the picture above.
@next frames drives fusion
@doc ROS-Framework/interfaces/Working-with-interfaces/Quaternion-Fundamentals | Quaternion fundamentals

# urdf
@pic Links are the solid parts. Joints say how they are connected and how they may move.
size 660x226
node b 14,150 150x56 "base_link" ivory
node u 248,86 150x56 "upper_arm" yellow
node l 484,18 150x56 "gripper" red
line b u
line u l
text 20,104 "joint: shoulder" bold
text 20,126 "turns around y" mute
text 384,44 "joint: wrist" bold anchor=end
text 640,130 "link = part" bold anchor=end
text 640,154 "joint = connection" bold anchor=end
@end
RViz should draw your robot. MoveIt should know when the arm hits the table. tf2 should know where the camera sits. All of them read the same file: the **URDF**, a description of the robot in XML.

It knows two things. A **link** is a solid part, with a shape and a colour. A **joint** connects two links and says where, and how the second may move: `fixed`, `revolute` (turns, with limits), `continuous` (a wheel), or `prismatic` (slides).

@lab robot frames
@try 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/lamp.urdf)"
Load the model from the file below. This node reads the file and publishes a frame for every link.
@see Robot initialized
@try 2 ros2 run joint_state_publisher_gui joint_state_publisher_gui
Open a window with one slider per joint. Move them.
@try 3 ros2 run tf2_ros tf2_echo base_link lamp_head
Where is the head of the lamp now?
@see Translation
@try 3 ros2 topic echo /joint_states --once
This message holds the angles. On a real robot it comes from the motors.
@see position
@end

@code 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/lamp.urdf)"
@see Robot initialized
```xml ~/lamp.urdf
<?xml version="1.0"?>
<robot name="lamp">
  <material name="yellow"><color rgba="1 0.76 0.1 1"/></material>
  <material name="ivory"><color rgba="0.94 0.91 0.86 1"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 0.02"/>
      <geometry><cylinder radius="0.12" length="0.04"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>

  <joint name="shoulder" type="revolute">
    <parent link="base_link"/>
    <child link="arm"/>
    <origin xyz="0 0 0.04"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.2" upper="1.2" effort="5" velocity="1"/>
  </joint>
  <link name="arm">
    <visual>
      <origin xyz="0 0 0.2"/>
      <geometry><box size="0.04 0.04 0.4"/></geometry>
      <material name="yellow"/>
    </visual>
  </link>

  <joint name="neck" type="revolute">
    <parent link="arm"/>
    <child link="lamp_head"/>
    <origin xyz="0 0 0.4"/>
    <axis xyz="0 1 0"/>
    <limit lower="-2" upper="2" effort="5" velocity="1"/>
  </joint>
  <link name="lamp_head">
    <visual>
      <origin xyz="0.08 0 0"/>
      <geometry><box size="0.2 0.12 0.06"/></geometry>
      <material name="ivory"/>
    </visual>
  </link>
</robot>
```
@end

**The most important idea:** the `origin` of a joint is measured from its parent. The `origin` inside a `visual` only moves the drawing. A box is drawn around its middle, so a 40 cm arm that starts at the joint needs its drawing 20 cm higher.

## Three shapes for each part

- `visual`: what you see. May be a detailed file from your CAD program (`.stl`, `.dae`).
- `collision`: what planners calculate with. Keep it simple: boxes and cylinders, a little too large.
- `inertial`: mass and how it is spread. Only simulators need it, but they need it for every part.

@work urdf

## Mistakes people make

- **The model is white and all its parts lie in a heap.** No joint angles arrive, so there are no frames for the moving parts. Start a `joint_state_publisher` or your motor driver.
- **A part is a thousand times too big.** CAD programs export millimetres. Add `scale="0.001 0.001 0.001"` to the mesh.
- **The simulated robot shakes or flies away.** A mass or an inertia is missing or absurd.
- **A typo in a link name.** A parent that does not exist splits the robot in two. `check_urdf my_robot.urdf` finds it.

Open your own file in the [robot model viewer](#tools/model). It also lists mistakes.

@deep what URDF cannot do, version 1.2, and neighbours like SRDF, SDF and MJCF
URDF is a tree: each link has exactly one parent. Closed loops, such as the bars of a parallel gripper, do not fit. The usual trick is `<mimic joint="..."/>`, which lets one joint follow another. It has no sensors, no friction worth mentioning, and no world around the robot.

With `<robot name="..." version="1.2">` Lyrical understands more: capsules as shapes, orientation as quaternion (`quat_xyzw`), and limits for acceleration and jerk. RViz does not draw capsules yet.

Related formats: **SRDF** adds what MoveIt needs (groups of joints, named poses, pairs of links that may touch). **SDF** is the format of Gazebo and describes whole worlds, with physics and sensors. **MJCF** is the one of MuJoCo. Converters exist in all directions, and all of them lose something.

`robot_state_publisher` publishes the model itself on `/robot_description`, with durability *transient local*, so that RViz gets it whenever it starts. Since Lyrical it can also read the model from that topic instead (`use_robot_description_topic`).

A rough formula for the inertia of a box with mass m and sides a, b, c: `ixx = m/12 · (b² + c²)`, and the others in the same way. With mass 0.6 kg and 10 cm sides that is 0.001. If you see `ixx="1.0"` on a small part, it is wrong.
@end
@ask A wheel can turn forever. Which type of joint is it?
- `revolute`
+ `continuous`
- `fixed`
@why `revolute` needs a lower and an upper limit, like an elbow. `continuous` has none.
@next xacro frames control
@doc Capabilities/Simulation/URDF/URDF-Main | URDF tutorials

# xacro
@pic One block, used four times. Change the block, and all four change.
size 660x204
node m 14,68 176x66 "macro: leg" yellow "length, x, y"
line 196,101 262,101 "xacro" dy=-14
node a 280,18 90x40 "leg 1" white size=15
node b 280,66 90x40 "leg 2" white size=15
node c 280,114 90x40 "leg 3" white size=15
node d 280,162 90x40 "leg 4" white size=15
line 376,101 440,101
box 456,48 180x18 orange
box 466,66 14x92 ivory r=2
box 612,66 14x92 ivory r=2
box 506,66 12x76 ivory r=2
box 574,66 12x76 ivory r=2
text 546,190 "a normal URDF" bold anchor=middle
@end
Describe a table in [URDF](#concepts/urdf) and you write the same leg four times. Change the height, and you change it in eight places and forget one. **Xacro** adds to URDF what it is missing: variables, sums, building blocks and conditions. The program `xacro` turns the result into an ordinary URDF. ROS itself never sees the xacro file.

@lab robot
@try 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(xacro ~/table.urdf.xacro)"
Turn the file below into a URDF and show it.
@see Robot initialized
@try 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(xacro ~/table.urdf.xacro height:=0.25)"
The same file with another height. A coffee table.
@see Robot initialized
@try 2 xacro ~/table.urdf.xacro | grep -c "<link"
The file has two links written in it. The result has five.
@see 5
@end

@code 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(xacro ~/table.urdf.xacro)"
@see Robot initialized
```xml ~/table.urdf.xacro
<?xml version="1.0"?>
<robot name="table" xmlns:xacro="http://www.ros.org/wiki/xacro">
  <xacro:arg name="height" default="0.6"/>
  <xacro:property name="h" value="$(arg height)"/>
  <xacro:property name="top" value="0.04"/>

  <material name="wood"><color rgba="0.95 0.45 0.1 1"/></material>
  <material name="ivory"><color rgba="0.94 0.91 0.86 1"/></material>

  <link name="base_link">
    <visual>
      <origin xyz="0 0 ${h + top/2}"/>
      <geometry><box size="0.8 0.5 ${top}"/></geometry>
      <material name="wood"/>
    </visual>
  </link>

  <xacro:macro name="leg" params="name x y">
    <link name="leg_${name}">
      <visual>
        <origin xyz="0 0 ${h/2}"/>
        <geometry><cylinder radius="0.025" length="${h}"/></geometry>
        <material name="ivory"/>
      </visual>
    </link>
    <joint name="leg_${name}_joint" type="fixed">
      <parent link="base_link"/>
      <child link="leg_${name}"/>
      <origin xyz="${x} ${y} 0"/>
    </joint>
  </xacro:macro>

  <xacro:leg name="fl" x="0.35" y="0.2"/>
  <xacro:leg name="fr" x="0.35" y="-0.2"/>
  <xacro:leg name="bl" x="-0.35" y="0.2"/>
  <xacro:leg name="br" x="-0.35" y="-0.2"/>
</robot>
```
@end

## The five tools

| You write | It does |
|---|---|
| `<xacro:property name="r" value="0.03"/>` | gives a number a name |
| `${2 * r}` | calculates |
| `<xacro:macro name="leg" params="name x y">` | makes a building block |
| `<xacro:if value="${...}">` | keeps a part only when it is true |
| `<xacro:include filename="arm.xacro"/>` | puts another file here |

`$(arg height)` takes a value from outside. `$(find my_robot)` is the folder of a package.

## Mistakes people make

- **The line with `xmlns:xacro` is missing.** Then nothing is replaced, and you get strange errors about unknown tags.
- **Two links with the same name.** The macro was used twice with the same `name`.
- **Searching for the mistake in the xacro file only.** Look at the result: `xacro my_robot.urdf.xacro > /tmp/a.urdf && check_urdf /tmp/a.urdf`.

@deep blocks as parameters, scope, YAML files and Python inside
A macro can take whole pieces of XML: `params="*origin"` takes one element and `<xacro:insert_block name="origin"/>` puts it in place. `**block` takes the contents. Default values are written `params="name length:=0.3"`, and `:=^` takes the value from outside if there is one.

Properties are evaluated late, when they are used, so the order in the file rarely matters. A property defined inside a macro stays inside, unless you add `scope="parent"` or `scope="global"`.

`${xacro.load_yaml('config/limits.yaml')}` reads settings, so model and controllers can share one file. Inside `${}` you may use most of Python's mathematics, for example `${radians(90)}` or a list with an index.

Large robots split the model: one file per part, each with a macro that takes the parent and an origin, plus a `prefix` for the names. Then the same arm can be mounted twice on one robot. All good vendor models are built like this.

In a launch file, use `Command(['xacro ', path])` and wrap it: `ParameterValue(Command([...]), value_type=str)`. Without the type, a colon in the text makes ROS think it is YAML.
@end
@ask Why does ROS never see your xacro file?
- It is too slow
+ `xacro` turns it into plain URDF before any node reads it
- Only MoveIt can read it
@why Xacro is a tool for writing. What reaches `robot_state_publisher` is always finished URDF.
@next urdf moveit rviz
@doc Developer-Tools/Build/Using-Xacro-to-Clean-Up-a-URDF-File/Using-Xacro-to-Clean-Up-a-URDF-File | Using xacro to clean up a URDF

# rviz
@pic These windows only listen. Close them, and the robot drives on.
size 660x208
node r 14,72 140x72 "Robot" yellow "topics and tf"
line 160,86 246,40 dots=2
line 160,108 246,108 dots=2
line 160,130 246,174 dots=2
node a 262,8 180x56 "RViz" sky "3D: scan, map, model" size=18
node b 262,80 180x56 "rqt" lime "graph, plots, knobs" size=18
node c 262,152 180x56 "Foxglove, Lichtblick" pink "all of it, in a browser" size=16
text 470,42 "everybody has it"
text 470,114 "small helpers"
text 470,186 "best for recordings"
@end
A laser scan is a list of 720 numbers. Nobody can read that. Drawn as points around the robot, you see at once that the laser is mounted backwards.

**RViz** draws what the robot knows: laser points, camera pictures, the map, the planned path, all frames, the model. Remember one thing: RViz is not a simulator. It shows what the *messages* say, not what is true. If the picture is wrong, a message is wrong, and that is exactly what you want to find out.

@lab robot graph
@bg ros2 launch kit_sim world.launch.py world:=room
The view on this page plays the part of RViz.
@try 1 rviz2
Start the viewer. Now the frames are drawn as well: small red, green and blue arrows. The line *Stereo is NOT SUPPORTED* is no mistake. RViz says it on almost every computer, and it only means that there are no 3D glasses.
@try 2 ros2 topic pub -r 10 -t 50 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.2}, angular: {z: 0.6}}"
Drive, and press *Scan* in the view. The red points are what the laser sees.
@see publishing
@try 3 ros2 run rqt_graph rqt_graph
And this one shows who talks to whom.
@end

## First steps in the real RViz

1. **Fixed Frame**, top left: the frame that stands still in the picture. `odom` or `map` when the robot drives, `base_link` when you only have a model.
2. **Add → By topic**: choose from what is really being sent.
3. If a display turns red, open it. It says what is missing, usually a frame or a QoS setting.
4. **File → Save Config As**, and start it next time with `rviz2 -d my.rviz`. In a launch file, pass the same as `arguments`.

## Which tool for what

| Task | Tool |
|---|---|
| See scan, map, path, model in 3D | RViz |
| A number over time | PlotJuggler, `rqt_plot`, Foxglove |
| Nodes and topics as a picture | `rqt_graph` |
| Read and filter log lines | `rqt_console` |
| Turn parameters with sliders | `rqt_reconfigure` |
| Go through a recording with a timeline | Foxglove, Lichtblick, or the [recording viewer](#tools/recording) here |

Lichtblick is the free and open version of what Foxglove used to be. It runs in a browser or on your computer.

## Mistakes people make

- **"Fixed Frame [map] does not exist".** No program publishes `map` yet. Choose `odom` or `base_link`.
- **Nothing to see, no error.** The QoS does not match. Open the topic in the display and set *Reliability* to *Best Effort* for sensors.
- **RViz on the robot, over Wi-Fi.** Run it on your laptop instead. Only the messages have to travel.

@deep your own drawings, working over a slow network, and scripted views
**Markers.** Publish `visualization_msgs/msg/Marker` or `MarkerArray` and RViz draws arrows, boxes, lines and text wherever you like. Draw what your algorithm thinks: the chosen obstacle, the planned grasp, the circle of danger. It is the best debugging tool for everything with geometry. Give each marker a `ns` and an `id`, or the next one replaces it, and a `lifetime`, or old ones stay forever.

**Interactive markers** can be dragged with the mouse and send a message back.

**Slow networks.** `foxglove_bridge` sends only the topics you look at through one WebSocket, which survives bad Wi-Fi better than DDS. `rosbridge_suite` does the same in JSON for your own web pages.

**Plugins.** Displays and panels are C++ classes. MoveIt and Nav2 bring their own. A small panel with three buttons for your robot is an afternoon of work and saves everyone the command line.

On computers without a graphics card, `LIBGL_ALWAYS_SOFTWARE=1 rviz2` draws slowly, but it draws.
@end
@ask In RViz, the laser points are turned by 90° against the walls of the map. What is wrong, most likely?
- RViz is broken
- The laser is broken
+ The transform from `base_link` to `laser` has a wrong angle
@why RViz draws what the messages say. The scan is right in the frame of the laser, but that frame is placed wrongly on the robot.
@next frames bags debugging
@doc Developer-Tools/Visualization/RViz/RViz-User-Guide/RViz-User-Guide | RViz user guide
@doc Developer-Tools/Visualization/About-RQt | About RQt

# drives
@pic One message goes in, two wheel speeds come out. That is the whole job of a base driver.
size 660x200
node n 12,66 172x70 "Navigation" blue "or your keyboard"
topic t 216,84 112 "/cmd_vel"
node d 362,66 150x70 "Base driver" yellow "does the sums"
line n t dots=2
line t d dots=2
icon wheel 566,14 74 orange
icon wheel 566,112 74 orange
line d 562,54 "0.3" dy=-12
line d 562,146 "0.5" dy=26
text 14,186 "linear.x = 0.4   angular.z = 0.67" mono bold
@end
Every mobile robot in the world of ROS understands the same order: a message `Twist` on the topic `/cmd_vel`. It says how fast to move and how fast to turn, in metres and radians per second. It does not say how. That is the business of the **base driver**, the node next to the motors. This is why the same navigation works on a vacuum cleaner and on a forklift.

For a robot with two driven wheels only two fields count:

- `linear.x`: forward, in m/s. Negative is backward.
- `angular.z`: turning, in rad/s. Positive is left.

@play wheels

@lab robot
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic pub -r 10 -t 25 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}"
Straight ahead for two and a half seconds.
@see publishing
@try 1 ros2 topic pub -r 10 -t 25 /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 1.2}}"
On the spot. Only the second number.
@see publishing
@try 1 ros2 topic pub --once /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}"
One single message. The robot moves a little and stops by itself, although nobody said stop. That is a safety rule in the driver.
@see publishing
@try 1 ros2 run teleop_twist_keyboard teleop_twist_keyboard
Drive by hand: click into the terminal, then `i` forward, `j` and `l` turn, `k` stop.
@see Moving around
@end

## Kinds of wheels

| Drive | How it steers | Good for | Watch out |
|---|---|---|---|
| Differential | two wheels at different speeds, one rolls along | almost every first robot | cannot go sideways |
| Skid steer | like it, with four wheels or tracks | rough ground | slips when turning, poor odometry |
| Mecanum, omni | rollers on the wheels | sideways in narrow places, uses `linear.y` | needs flat floor, weak |
| Ackermann | front wheels like a car | fast outdoors | cannot turn on the spot |

## In code: the two sums

@code 1 python3 ~/wheels.py
@see left 0.30
```py ~/wheels.py
def to_wheels(v, w, track):
    """Speed and turn rate of the robot -> speed of both wheels (m/s)"""
    return v - w * track / 2, v + w * track / 2


def to_robot(left, right, track):
    """Speed of both wheels -> speed and turn rate of the robot"""
    return (left + right) / 2, (right - left) / track


left, right = to_wheels(0.4, 0.67, track=0.30)
print(f'left {left:.2f} m/s, right {right:.2f} m/s')
print('and back:', to_robot(left, right, track=0.30))
```
@end

`track` is the distance between the wheels. Divide a wheel speed by the wheel's radius and you get its turn rate in rad/s, which is what motor drivers want.

## Mistakes people make

- **One message and then silence.** Send `/cmd_vel` at least ten times per second as long as the robot should move.
- **A driver without a watchdog.** If the Wi-Fi breaks at full speed, the last order must not live forever. Stop when nothing has arrived for half a second.
- **It turns the wrong way.** The two motors are swapped, or one is wired backwards. Lift the robot and test: `linear.x` alone, then `angular.z` alone.
- **Two nodes send at the same time.** Navigation and joystick fight. Put `twist_mux` in between, which gives each a rank.
- **`Twist` or `TwistStamped`?** Newer programs send the variant with a time stamp. Nav2 uses it by default since Kilted (`enable_stamped_cmd_vel`), and so does `diff_drive_controller`. If nothing moves, compare the types with `ros2 topic info /cmd_vel`.

@deep limits, smoothing, and a drive layer for real robots
Real motors cannot jump from 0 to 0.5 m/s. Limit acceleration somewhere, or the wheels slip and the odometry lies. In Nav2 the `velocity_smoother` does it, in ros2_control the `diff_drive_controller` has limits for speed, acceleration and jerk.

When a wheel is at its limit, reduce both speeds by the same factor. Then the robot keeps its curve and only gets slower. If you cut only the fast wheel, it leaves the path.

The last node before the motors should also be the last line of defence. Nav2 has a `collision_monitor` for this place: it reads the raw laser data and slows down or stops, whatever the planner believes. For people nearby, that is not enough. Then you need certified safety hardware that cuts the power.

The effective track of a skid-steer robot is larger than the real one, because it slips. Measure it: turn ten times on the spot, and correct the number until the odometry agrees.
@end
@ask You want the robot to turn left on the spot. What do you send?
- `linear.x: 0.5`
+ `angular.z: 0.5`
- `linear.y: 0.5`
@why Turning is `angular.z`, and left is positive. The driver lets the right wheel run forward and the left one backward.
@next odometry control navigation
@doc https://docs.nav2.org | Nav2, the navigation project

# odometry
@pic Count the turns of the wheels, and add up all the small steps.
size 660x204
icon wheel 14,52 96 orange
text 62,178 "360 ticks a turn" anchor=middle bold
line 122,100 184,100
node o 198,62 180x76 "Odometry" yellow "adds up small steps"
line 384,100 444,100
path "M452 168C500 168 470 60 540 58S600 120 636 112" color=blue width=6
disc 452,168 9 lime
disc 636,112 9 red
text 544,36 "x, y and angle" bold anchor=middle
@end
Close your eyes and walk ten steps. You know roughly where you are. After a hundred steps you do not. This is odometry: the robot measures how far its wheels have turned and works out where it must be, seen from the point where it was switched on.

It is quick, works in the dark, and is very good over short distances. But every small error stays in the sum forever.

@play drift

@lab robot plot
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic echo /odom --once --field pose.pose.position
Where does the robot think it is?
@see x:
@try 2 ros2 topic pub -r 10 -t 40 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}, angular: {z: 0.5}}"
Drive an arc.
@see publishing
@try 1 ros2 topic echo /odom --once --field pose.pose.position
And now?
@see x:
@try 1 python3 ~/count.py
Do it yourself: this program reads only the wheel angles and arrives at almost the same numbers. Drive the arc again and compare.
@see odom says
@end

## In code

The message `/joint_states` contains the angle of each wheel. Two sums, forty times per second, and you have odometry.

@code 1 python3 ~/count.py
@see odom says
```py ~/count.py
from math import cos, degrees, sin

import rclpy
from nav_msgs.msg import Odometry
from rclpy.node import Node
from sensor_msgs.msg import JointState

RADIUS, TRACK = 0.05, 0.26  # wheel radius, distance of the wheels, in m


class Count(Node):
    def __init__(self):
        super().__init__('count')
        self.x = self.y = self.a = 0.0
        self.last = None
        self.odom = None
        self.create_subscription(JointState, 'joint_states', self.wheels, 10)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)
        self.create_timer(1.0, self.tell)

    def wheels(self, msg):
        now = [msg.position[msg.name.index(f'wheel_{s}_joint')] for s in ('left', 'right')]
        if self.last:
            left = (now[0] - self.last[0]) * RADIUS
            right = (now[1] - self.last[1]) * RADIUS
            step, turn = (left + right) / 2, (right - left) / TRACK
            self.x += step * cos(self.a + turn / 2)
            self.y += step * sin(self.a + turn / 2)
            self.a += turn
        self.last = now

    def on_odom(self, msg):
        self.odom = msg.pose.pose.position

    def tell(self):
        text = f'counted x {self.x:.2f} y {self.y:.2f} angle {degrees(self.a):.0f}'
        if self.odom:
            text += f', odom says x {self.odom.x:.2f} y {self.odom.y:.2f}'
        self.get_logger().info(text)


def main():
    rclpy.init()
    rclpy.spin(Count())


if __name__ == '__main__':
    main()
```
@end

## What an odometry node must send

1. The message `nav_msgs/msg/Odometry` on `/odom`, with position and speed.
2. The [frame](#concepts/frames) `odom` → `base_link` on `/tf`. Exactly one node may do this.

## Mistakes people make

- **Expecting too much.** Odometry is not a position in the room. For that you need [localization](#concepts/localization).
- **Never calibrated.** Drive 5 m along a tape measure and correct the wheel radius. Then turn ten times on the spot and correct the track. These two numbers decide everything.
- **Two senders of `odom` → `base_link`.** The driver sends it, and the sensor fusion too. Switch it off in the driver.
- **Resetting it to zero while driving.** Everything that remembers old positions gets confused. Let it run.

What happens when the tyres slip? The [dynamics lab](#tools/grip) shows where the robot is, and where its wheels think that it is.

@deep covariance, better sources, and testing with a square
Every step has an uncertainty, and it grows with the distance. The message has a `covariance` for the pose and the speed, 36 numbers each. Leave them at zero, and [sensor fusion](#concepts/fusion) believes that you are never wrong. Give at least the diagonal: x, y, z, roll, pitch, yaw.

Wheels slip on carpet, in curves and when they push something. A [gyro](#concepts/fusion) is far better at angles than wheels are. Laser odometry (`rf2o`, KISS-ICP) and visual odometry compare one scan or picture with the next and do not care about slipping, but fail in long smooth corridors and in the dark.

**The square test** (UMBmark): drive a 4 m square five times to the left and five times to the right. Errors of the wheel sizes and of the track show differently in the two directions, and can be told apart.

Use the middle angle `a + turn / 2` as above, or the exact arc. With 40 steps per second the difference is tiny, at 5 it is not. Encoders give whole ticks: at low speed the *speed* flickers between two values. Average it, the position stays right.
@end
@ask After one hour, `odom` says the robot is 3 m away from its charging station, but it is standing in it. What happened?
+ Nothing unusual. Small errors have added up
- The wheels are broken
- The frame `map` is missing
@why Odometry always drifts. Something that looks at the room, such as AMCL or SLAM, has to correct it through `map` → `odom`.
@next fusion localization drives
@doc https://docs.nav2.org | Nav2, with a guide to set up odometry

# fusion
@pic Two imperfect witnesses. Each knows what the other does not.
size 660x200
node g 14,18 206x68 "Gyro" orange "quick, but drifts away"
node a 14,114 206x68 "Accelerometer" pink "honest, but shakes"
node f 300,66 144x68 "Filter" blue "weighs both"
node o 520,66 126x68 "Angle" lime "quick and right"
line g f dots=2 time=1.4
line a f dots=2 time=1.4
line f o dots=2 time=1.4
@end
An **IMU** is a chip that costs a few dollars and measures two things: how fast it turns (*gyroscope*) and how it is pushed (*accelerometer*). Every phone has one. The gyro feels each movement at once, but its small errors add up, and after some minutes the angle is wrong. The accelerometer feels where down is, but every bump disturbs it.

Put together, they are better than each alone. That is **sensor fusion**: trust each sensor for what it is good at.

@play fuse

@lab robot plot
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic echo /imu --once
What an IMU sends: turn rate and acceleration. It stands still, so it feels only gravity: 9.8 upwards.
@see linear_acceleration
@try 2 ros2 topic pub -r 10 -t 50 /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 1.0}}"
Turn. In the plot, choose `/imu` and `angular_velocity.z`.
@see publishing
@try 1 ros2 topic echo /imu --field angular_velocity
Or read the turn rate as numbers.
@see z:
@end

## On a real robot

You do not write the filter yourself. The package `robot_localization` contains an *extended Kalman filter* (EKF). You give it the topics and say for each which values to believe:

```yaml ekf.yaml
ekf_node:
  ros__parameters:
    frequency: 30.0
    two_d_mode: true            # the robot stays on the floor
    odom_frame: odom
    base_link_frame: base_link
    world_frame: odom

    odom0: /wheel/odom          # wheels: believe the forward speed
    odom0_config: [false, false, false,   # x, y, z
                   false, false, false,   # roll, pitch, yaw
                   true,  true,  false,   # speed in x, y, z
                   false, false, false,   # turn rates
                   false, false, false]   # accelerations

    imu0: /imu                  # gyro: believe the turn rate
    imu0_config: [false, false, false,
                  false, false, false,
                  false, false, false,
                  false, false, true,
                  false, false, false]
```

```sh
sudo apt install ros-lyrical-robot-localization
ros2 run robot_localization ekf_node --ros-args --params-file ekf.yaml
```

This short setup (speed from the wheels, turning from the gyro) already beats the wheels alone by far.

## Mistakes people make

- **Switching everything to `true`.** The filter then gets the same information twice and becomes sure of nonsense. Start with the two lines above and add one value at a time.
- **All covariances are zero.** Zero means "I am never wrong". Fill in honest numbers.
- **The IMU is mounted turned or upside down.** Tell tf2 about it, with a frame `imu_link`. Test: tilt the robot to the left, and the roll must become negative.
- **A compass indoors.** Motors and steel in the floor turn it. Leave the magnetometer out.

@deep Kalman in one paragraph, two filters with GPS, and other tools
A Kalman filter keeps a best guess *and* how unsure it is. It repeats two steps. *Predict*: the robot moves on, and the uncertainty grows. *Correct*: a measurement arrives, and the guess moves towards it. How far depends on who is less sure. The share is called the *Kalman gain*, and the slider above is a simple cousin of it. "Extended" means that turning, which is not a straight-line affair, is approximated by straight lines at each step.

**With GPS** you run two filters. The first (`world_frame: odom`) fuses wheels and IMU and is smooth. The second (`world_frame: map`) adds GPS and may jump. `navsat_transform_node` turns latitude and longitude into metres. Normal GPS is off by metres, RTK by centimetres.

**Order of quality for the turn angle:** wheels (bad), cheap gyro (good for minutes), good gyro (good for an hour), laser scan matching (stays right as long as there are walls).

Other choices: `fuse` is a newer framework from the same community, based on optimising over a window of time. `imu_filter_madgwick` from `imu_tools` makes an orientation out of a raw IMU.

Measure the noise instead of guessing it: let the robot stand still for ten minutes, record a bag, and calculate the variance. For the drift of a gyro over time, look for the *Allan variance*.
@end
@ask Your robot drives over a thick carpet and the wheels slip while turning. Which sensor should decide about the angle?
- The wheels
+ The gyro
- The battery
@why The gyro measures the real turning and does not care about the floor.
@next odometry localization rotations
@doc ROS-Framework/interfaces/Working-with-interfaces/Quaternion-Fundamentals | Quaternion fundamentals
@doc https://github.com/cra-ros-pkg/robot_localization | robot_localization

# pid
@pic Measure, compare, correct, and again. The loop never ends.
size 660x214
node w 12,58 128x60 "I want" lime "0.5 m/s"
node c 210,52 170x72 "Controller" blue "what is missing?"
node m 474,52 170x72 "Motor" orange "gets power"
line w c dots=1
line c m "power" dots=2 dy=-12
line m c bend=108 dots=2 dot=red "I measure 0.42 m/s" dy=26
@end
You steer a car to stay in the middle of the lane. You see that you are too far left, so you turn right, a little. You look again. This is **feedback control**: compare what you want with what is, correct, repeat many times per second.

Without feedback you would close your eyes and turn the wheel by 3 degrees for 2 seconds, because it worked yesterday. On another road, with another load, that ends in the ditch.

The most famous controller has three parts, and three letters:

- **P**, the present: the bigger the error, the stronger the push.
- **I**, the past: if a small error stays for a long time, push a bit more.
- **D**, the future: if the error shrinks quickly, brake in time.

@play pid

**How to tune it:** set I and D to zero. Raise P until it reaches the goal quickly and begins to swing. Add D until the swinging stops. Is it still a little short of the goal? Add a small I. Done.

@lab none
@try 1 python3 ~/pid.py
A controller and a small pretend motor with a load on it. It prints the speed.
@see reached
@end

@code 1 python3 ~/pid.py
@see reached
```py ~/pid.py
class PID:
    def __init__(self, p, i, d, limit):
        self.p, self.i, self.d, self.limit = p, i, d, limit
        self.sum = 0.0
        self.last = None

    def step(self, want, have, dt):
        error = want - have
        self.sum += error * dt
        slope = 0.0 if self.last is None else (have - self.last) / dt
        self.last = have
        out = self.p * error + self.i * self.sum - self.d * slope
        if abs(out) > self.limit:            # the motor cannot give more
            self.sum -= error * dt           # so do not add up in vain
            out = max(-self.limit, min(self.limit, out))
        return out


pid = PID(p=8.0, i=12.0, d=0.1, limit=12.0)
speed, load, dt = 0.0, 1.5, 0.02
for k in range(200):
    power = pid.step(want=0.5, have=speed, dt=dt)
    speed += (power * 0.4 - load - speed) * dt / 0.3
    if k % 20 == 0:
        print(f't {k * dt:.1f} s   power {power:5.2f} V   speed {speed:.3f} m/s')
print('reached' if abs(speed - 0.5) < 0.01 else 'not there')
```
```cpp pid.hpp
#pragma once
#include <algorithm>
#include <cmath>

class PID
{
public:
  PID(double p, double i, double d, double limit) : p_(p), i_(i), d_(d), limit_(limit) {}

  double step(double want, double have, double dt)
  {
    const double error = want - have;
    sum_ += error * dt;
    const double slope = first_ ? 0.0 : (have - last_) / dt;
    first_ = false;
    last_ = have;
    double out = p_ * error + i_ * sum_ - d_ * slope;
    if (std::abs(out) > limit_) {  // the motor cannot give more
      sum_ -= error * dt;          // so do not add up in vain
      out = std::clamp(out, -limit_, limit_);
    }
    return out;
  }

private:
  double p_, i_, d_, limit_;
  double sum_ = 0.0, last_ = 0.0;
  bool first_ = true;
};
```
@end

## Mistakes people make

- **The I part grows without end.** The motor is already at full power, and the sum keeps rising. Later it overshoots wildly. Stop adding at the limit, as in the code. (*Integral windup*.)
- **An irregular loop.** If `dt` jumps, the controller jumps. Speed loops belong on the [microcontroller](#concepts/microcontrollers) or into [ros2_control](#concepts/control), not into a Python callback.
- **Tuning on the table.** With the wheels in the air there is no load. Tune on the floor, with the full weight.
- **D on a noisy signal.** It turns every flicker into a kick. Smooth the measurement first, or leave D out. Many motor loops use only P and I.

@deep loops inside loops, feedforward, and when PID is not enough
**Cascade.** Good drives have three loops, one inside the other: current (10 to 40 kHz), speed (about 1 kHz), position (100 Hz). Each inner one should be about five times faster than the next outer one. Tune from the inside out.

**Feedforward.** Give the motor what it will probably need right away (`power = k_s * sign(v) + k_v * v + k_a * a`), and let the PID only repair the rest. The error becomes much smaller, and the PID can be gentle. Most people do this too late.

**D on the measurement, not on the error**, as in the code. Otherwise every jump of the goal gives a kick.

**Rate.** The loop should run at least ten times faster than the thing it controls reacts. A delay of one loop costs stability, and a delay of several makes any tuning hopeless.

**Beyond PID:** LQR and MPC know a model of the robot and look ahead. Nav2 uses MPPI, a sampling kind of MPC, to follow paths. For following a path at low speed, *pure pursuit* is enough: aim at a point 50 cm ahead on the path. {{c4}} builds something like it.

In C++, `control_toolbox::Pid` has all of this with parameters you can turn while it runs.
@end
@ask The robot arm always stops 2 cm below the goal, because of its weight. Which part helps?
- More D
+ A little I
- A shorter cable
@why P alone needs an error to push at all. I adds up the small rest until it is gone. Even better: calculate the weight and add it as feedforward.
@next control drives realtime
@doc https://control.ros.org | ros2_control documentation

# control
@pic Whoever wants to move something speaks to a controller. Whatever hardware is there hides behind the interface.
size 660x240
node a 12,12 196x54 "MoveIt" blue
node b 232,12 196x54 "Nav2" blue
node c 452,12 196x54 "Your node" blue
node p 12,96 196x54 "trajectory controller" yellow size=16
node q 232,96 196x54 "diff drive controller" yellow size=16
node r 452,96 196x54 "gripper controller" yellow size=16
box 12,180 636x50 dark
text 330,212 "controller_manager: reads all, calculates, writes all, 100 times per second" anchor=middle bold color=white size=15.5
line a p dots=1
line b q dots=1
line c r dots=1
line p 110,178 both
line q 330,178 both
line r 550,178 both
@end
Every motor driver speaks its own language: serial, CAN, EtherCAT, PWM. Every program that wants to move something would have to learn all of them. **ros2_control** sits in between. Below, a small piece of code for your hardware, the *hardware interface*, does only two things: read the state, write the command. Above, finished *controllers* do the rest: drive two wheels, follow a trajectory, close a gripper.

The big win: the same controllers run on the real robot and in the simulator. Only the hardware interface is swapped.

@lab robot
@bg ros2 launch kit_arm arm.launch.py
An arm. The motors are ready, but nobody controls them yet.
@try 1 ros2 control list_hardware_interfaces
What does the hardware offer? *Command* interfaces you can write, *state* interfaces you can read.
@see command interfaces
@try 1 ros2 run controller_manager spawner joint_state_broadcaster arm_controller
Load and start two controllers. The first only reports the joint angles.
@see activated
@try 1 ros2 control list_controllers
Who is active?
@see active
@try 1 ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.8, 0.7, 1.2], time_from_start: {sec: 2}}]}}"
Move: be at these three angles in two seconds. The controller fills in everything between.
@see SUCCEEDED
@end

## The three files you write

**1. In the [URDF](#concepts/urdf):** which hardware, which joints.

```xml in my_robot.urdf.xacro
<ros2_control name="base" type="system">
  <hardware>
    <plugin>my_robot_drivers/MyBase</plugin>
    <param name="device">/dev/ttyUSB0</param>
  </hardware>
  <joint name="wheel_left_joint">
    <command_interface name="velocity"/>
    <state_interface name="position"/>
    <state_interface name="velocity"/>
  </joint>
  <joint name="wheel_right_joint">
    <command_interface name="velocity"/>
    <state_interface name="position"/>
    <state_interface name="velocity"/>
  </joint>
</ros2_control>
```

**2. A YAML file:** which controllers, with which numbers.

```yaml controllers.yaml
controller_manager:
  ros__parameters:
    update_rate: 50
    joint_state_broadcaster:
      type: joint_state_broadcaster/JointStateBroadcaster
    drive:
      type: diff_drive_controller/DiffDriveController

drive:
  ros__parameters:
    left_wheel_names: [wheel_left_joint]
    right_wheel_names: [wheel_right_joint]
    wheel_separation: 0.30
    wheel_radius: 0.035
```

**3. The hardware interface in C++:** a class with `on_init`, `read` and `write`. While you have none, take the plugin `mock_components/GenericSystem`. It pretends to be a perfect motor, and you can test everything else.

@work control

## Mistakes people make

- **The controller is loaded but nothing moves.** It is *inactive*. Look with `ros2 control list_controllers`.
- **`Resource conflict`.** Two controllers want the same joint. Only one may own a command interface at a time. Switch with `ros2 control switch_controllers`.
- **Different names.** The joint must be called exactly the same in the URDF, in the YAML file and in the hardware code.
- **Slow code in `read` or `write`.** They run in the loop. A serial port that waits 50 ms stops all controllers. Talk to the device in a thread of its own.

@deep the loop, chaining controllers, and writing your own
In every round the `controller_manager` calls `read()` of all hardware, `update()` of all active controllers in order, then `write()`. It tries to run with real-time priority. Give the user the right to it (`rtprio` in `/etc/security/limits.d`), or it warns and runs as a normal program. Typical rates are 50 to 100 Hz for wheels and 500 to 1000 Hz for arms.

Hardware comes as `system` (several joints, one connection), `actuator` (one joint) or `sensor` (reads only). All of them are [lifecycle nodes](#concepts/lifecycle) inside: configure opens the port, activate switches on the power.

**Chained controllers** feed each other: a diff drive controller writes to a PID controller, which writes effort to the motors.

Your own controller is a class with `command_interface_configuration`, `state_interface_configuration` and `update`. No memory allocation, no logging and no waiting in `update`. For values that come from topics, use the `realtime_tools` package.

For simulation there are `gz_ros2_control` (Gazebo), `mujoco_ros2_control` and `webots_ros2_control`, with the same controllers and YAML files.

Drivers that exist already: Dynamixel, Universal Robots, Franka, KUKA, CANopen motors and many more. Search before you write. The list is at [control.ros.org](https://control.ros.org).
@end
@ask You have a finished robot in the simulator and now get the real one. What has to change?
+ Only the hardware plugin in the URDF
- All controllers and all nodes above them
- The messages
@why That is the purpose of the layer. Controllers, MoveIt and Nav2 do not notice the difference, apart from tuning.
@next pid microcontrollers moveit
@doc https://control.ros.org | ros2_control documentation

# microcontrollers
@pic The big computer thinks. The small one acts, a thousand times per second, always on time.
size 660x216
node p 14,40 184x92 "Raspberry Pi" sky "Linux, ROS 2, maps"
node e 306,40 138x92 "ESP32" yellow "exact timing"
icon wheel 520,8 78 orange
icon gear 526,112 68 ivory
line p e both "USB cable" dots=1 dy=-14
line e 516,52 dots=2
line 520,146 446,116 dots=2 dot=red
text 610,54 "motor" bold
text 652,154 "encoder" bold anchor=end
text 106,166 "sometimes busy for 20 ms" anchor=middle mute
text 375,166 "never" anchor=middle mute
@end
A Raspberry Pi is a full computer. It can hold a map and plan a way, but it cannot promise to do something *exactly* every millisecond, because Linux always has something else to do as well. A motor needs that promise. So almost every robot has a second, small computer next to the motors: an Arduino, an ESP32, a Raspberry Pi Pico, an STM32. It costs 5 to 20 dollars and does only one thing.

**Divide the work like this:** the microcontroller counts encoder ticks, runs the [speed controller](#concepts/pid) and switches the motors off when nothing is heard for half a second. The big computer sends the speeds that it wants, and gets back the measured ones.

## Three ways to connect it

**1. A serial line and your own few words. Begin with this.** The board is not a ROS node at all. It reads and writes short text lines over USB. A small node on the big computer translates.

```arduino motors.ino
float left = 0, right = 0;          // wished speeds in m/s
unsigned long heard = 0;

void setup() { Serial.begin(115200); }

void loop() {
  if (Serial.available()) {         // a line such as: M 0.20 0.35
    if (Serial.read() == 'M') {
      left = Serial.parseFloat();
      right = Serial.parseFloat();
      heard = millis();
    }
  }
  if (millis() - heard > 500) left = right = 0;   // nobody there: stop!

  static unsigned long last = 0;
  if (millis() - last >= 20) {      // 50 times per second
    last = millis();
    driveMotors(left, right);       // your PID and PWM
    Serial.print("E ");
    Serial.print(ticksLeft());
    Serial.print(' ');
    Serial.println(ticksRight());
  }
}
```

```py bridge.py
import rclpy
import serial                       # sudo apt install python3-serial
from geometry_msgs.msg import Twist
from rclpy.node import Node

TRACK = 0.30


class Bridge(Node):
    def __init__(self):
        super().__init__('bridge')
        self.port = serial.Serial('/dev/ttyUSB0', 115200, timeout=0)
        self.create_subscription(Twist, 'cmd_vel', self.drive, 1)

    def drive(self, msg):
        half = msg.angular.z * TRACK / 2
        self.port.write(f'M {msg.linear.x - half:.3f} {msg.linear.x + half:.3f}\n'.encode())


def main():
    rclpy.init()
    rclpy.spin(Bridge())
```

**2. micro-ROS.** A tiny ROS 2 runs on the board itself, with real publishers and subscribers. An *agent* on the big computer connects it to the rest. Elegant, but more to install, and only some boards are supported.

**3. A hardware interface for [ros2_control](#concepts/control).** The bridge as a C++ class instead of a node. This is where a serious robot ends up: you get odometry, limits and controllers for free.

Watch what your board really sends with the [serial monitor](#tools/serial), here in the browser.

## Mistakes people make

- **`Permission denied: '/dev/ttyUSB0'`.** Your user must be in the group `dialout`: `sudo usermod -aG dialout $USER`, then log out and in again.
- **Yesterday `ttyUSB0`, today `ttyUSB1`.** The number depends on the order of plugging. Use the long name under `/dev/serial/by-id/`, which never changes.
- **No common ground.** Connect the minus of the battery and the minus of the board, or the signals mean nothing.
- **3.3 V and 5 V mixed.** An ESP32 or a Pico breaks when it gets 5 V on a signal pin.
- **Motor power through the board.** The board only gives signals. The current comes from the battery through a motor driver.

@deep better protocols, micro-ROS in detail, CAN, and flashing
Text lines are easy to read and slow. When it gets tight, send binary packets with a start byte, a length and a checksum (CRC). COBS framing finds the start of a packet again after an error. Always send the wanted speeds as absolute values. If one packet is lost, the next one repairs it.

**micro-ROS** is built on FreeRTOS, Zephyr or NuttX and speaks XRCE-DDS over serial, Wi-Fi or UDP. It is well suited to ESP32, STM32, the Pico and Teensy, and needs a few tens of kilobytes of memory. The agent is not in the `apt` lists of Jazzy or Lyrical: you run it from a container or build it. Check that both exist for your ROS version before you buy a board. A newer way is Zenoh on the board (*zenoh-pico*), which can talk to robots that use `rmw_zenoh`.

**CAN** is the better cable when there are more than two motors: two wires, many devices, robust against noise, 1 Mbit/s or more. Linux treats it like a network (`ip link set can0 up type can bitrate 1000000`), and `ros2_socketcan`, `ros2_canopen` and many motor drivers use it.

**Latency.** A USB serial chip may collect bytes for 16 ms before it hands them over (FTDI: `latency_timer`, set it to 1). Boards with native USB do not have this delay.

You can flash an ESP32 from the robot itself, over the same cable. Keep the firmware in the same Git repository as the ROS packages, and let the board report its version at the start.
@end
@ask The Raspberry Pi freezes while the robot drives at full speed. What should happen?
- Nothing, it will come back
+ The microcontroller stops the motors by itself after half a second
- The laser stops the robot
@why Only the last computer before the motors can guarantee this. That is why the watchdog belongs there.
@next control drives parts
@doc Integrations-and-related/Related-Projects | Related projects
@doc https://micro.vulcanexus.org/ | micro-ROS
