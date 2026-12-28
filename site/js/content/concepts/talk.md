# ros2
@pic Four programs from four different people. ROS 2 lets them work together on one robot.
size 660x262
node a 12,14 146x64 "Laser scanner" yellow "from a company"
node b 176,14 146x64 "Map maker" pink "from a university"
node c 340,14 146x64 "Navigation" blue "from a community"
node d 504,14 146x64 "Your idea" lime "from you"
box 12,116 638x54 dark
text 331,150 "ROS 2: how they talk, start and work together" anchor=middle bold color=white size=18
box 12,194 638x54 ivory
text 331,228 "Linux on the robot’s computer" anchor=middle bold color=#1a1712 size=18
line a 85,112 both
line b 249,112 both
line c 413,112 both
line d 577,112 both
@end
A robot is never one program. One reads the camera, one turns the wheels, one plans the way. ROS 2 gives all of them one common language, so programs from people who never met still fit together.

The name says *Robot Operating System*, but it does not replace Linux or Windows. It is a set of libraries and tools that you install on top, like any other software. It is free, for companies as well.

## What you get

- **A way to talk.** Programs send each other messages without knowing who is on the other side: [topics](#concepts/topics), [services](#concepts/services) and [actions](#concepts/actions).
- **Tools.** Look at every message, record a whole day, see the robot in 3D, start thirty programs with one command.
- **Finished parts.** Drivers for laser scanners, map making, navigation, robot arms. You take what exists and write only the part that makes your robot special.

@lab robot graph
@bg ros2 launch kit_sim world.launch.py world:=room
A small robot in a room. It is simulated, but it is made of ROS 2 programs like a real one.
@try 1 ros2 node list
Which programs is this robot made of?
@see /robot_state_publisher
@try 1 ros2 topic list
And which channels do they use to talk? `/scan` carries the laser readings, `/cmd_vel` the drive commands.
@see /cmd_vel
@try 1 ros2 topic pub -r 10 -t 60 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}, angular: {z: 0.9}}"
Now you join in. This sends a drive command ten times per second. No program on the robot was told about you before.
@see publishing
@end

## The first words you will meet

| Word | What it means |
|---|---|
| [Node](#concepts/nodes) | One running program with one job. |
| [Topic](#concepts/topics) | A named channel between nodes. |
| [Message](#concepts/messages) | What is sent: a small form with fields. |
| [Package](#concepts/packages) | A folder of code that can be shared. |
| [Workspace](#concepts/workspaces) | The folder where your own packages live. |
| Distribution, "distro" | One yearly version of ROS 2, such as Lyrical or Jazzy. [Which one to take](#concepts/versions) |

## A trap for beginners: ROS 1

ROS 2 replaced an older system that was called ROS and is now called ROS 1. Its last version ended in May 2025, but the internet is still full of its tutorials. **If a page tells you to type `roscore`, `rosrun` or `catkin_make`, or a program begins with `import rospy`, it is about ROS 1.** Close it. The ideas are similar, the commands are not.

@deep how the layers fit, and who decides
From top to bottom:

1. **Your code** uses a client library: `rclpy` for Python, `rclcpp` for C++. Others exist, for example `rclrs` for Rust.
2. Both are thin layers over one C library, `rcl`. That is why names, parameters and time behave the same in every language.
3. `rcl` speaks to the network through a small interface called [RMW](#concepts/middleware). Behind it sits a DDS implementation, or Zenoh.
4. That middleware finds the other programs, turns messages into bytes and moves them, over shared memory on one computer or over the network between two.

There is no central server. If one computer of the robot dies, the programs on the others keep talking. In ROS 1, everything depended on one program, the *master*.

ROS 2 is developed in the open on GitHub. The Open Source Robotics Alliance looks after it, with companies and volunteers as members. Bigger decisions are written down as REPs (ROS Enhancement Proposals). Three are worth knowing: [REP 103](https://reps.openrobotics.org/rep-0103/) (units and axes), [REP 105](https://reps.openrobotics.org/rep-0105/) (names of frames) and [REP 2000](https://reps.openrobotics.org/rep-2000/) (which version runs on which system).
@end
@ask A tutorial begins with `roscore` and `catkin_make`. What do you do?
- Install both programs first
+ Close it, because it is about ROS 1
- Type `ros2 roscore` instead
@why These commands belong to ROS 1, which ended in May 2025. Look for a page whose commands begin with `ros2` and `colcon`.
@next nodes topics versions
@doc ROS-Framework/How-ROS-Works | How ROS works
@doc First-Steps | First steps

# nodes
@pic One node has stopped. The others keep working.
size 660x216
node cam 14,20 170x64 "Camera" white "stopped"
node las 14,130 170x64 "Laser" yellow "running"
node plan 262,75 160x66 "Plan the way" blue "running"
node mot 486,75 160x66 "Drive" lime "running"
line cam plan dash
line las plan dots=3
line plan mot dots=3
path "M214 60l18 18M232 60l-18 18" color=red width=6
@end
A node is one program with one job: read a sensor, drive the wheels, find the way. A small robot has five to ten nodes, a large one more than a hundred.

Why not one big program? Because small ones are easier to live with. When the camera node crashes, the wheels still obey. When you buy a better laser scanner, you replace one node and leave the rest alone. And you can test each one by itself.

Every node has a name, such as `/talker`. All running nodes and the connections between them are called the **graph**, because it looks like one when you draw it.

@lab graph
@try 1 ros2 run demo_nodes_py talker
Start a node. The first word after `run` is the package, the second is the program in it.
@see Publishing
@try 2 ros2 run demo_nodes_py listener
Start a second one in another terminal. Nobody tells them about each other, and still a line appears between them.
@see I heard
@try 3 ros2 node list
Ask who is there.
@see /talker
@try 3 ros2 node info /talker
Look at one node from close up: what it sends, what it listens to, and what you can ask it.
@see Publishers
@try 1 ros2 node list
This stops the talker, because terminal 1 can do only one thing at a time. The listener stays alive and waits.
@see /listener
@end

## In code

You write a class that builds on `Node`, give it a name, and hand it to `spin`. From then on ROS calls your functions.

@code 3 python3 ~/hello.py
@see I am alive \(2\)
```py ~/hello.py
import rclpy
from rclpy.node import Node


class Hello(Node):
    def __init__(self):
        super().__init__('hello')
        self.count = 0
        self.create_timer(1.0, self.tick)

    def tick(self):
        self.count += 1
        self.get_logger().info(f'I am alive ({self.count})')


def main():
    rclpy.init()
    rclpy.spin(Hello())


if __name__ == '__main__':
    main()
```
```cpp hello.cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"

class Hello : public rclcpp::Node
{
public:
  Hello() : Node("hello")
  {
    timer_ = create_timer(std::chrono::seconds(1), [this]() {
      RCLCPP_INFO(get_logger(), "I am alive (%d)", ++count_);
    });
  }

private:
  int count_ = 0;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Hello>());
  rclcpp::shutdown();
}
```
@end

## Mistakes people make

- **One node that does everything.** It works for a week. Then nobody dares to touch it.
- **Two nodes with the same name.** Both run, but `ros2 param set` and `ros2 node info` no longer know which one you mean. `ros2 node list` warns about it. [Give one a new name](#concepts/names).
- **A node that starts and does nothing.** Most often `spin` is missing, so no callback is ever called.

@deep what a node costs, and what it brings along
A node is not the same as a process. One process can hold many nodes, which saves memory and copying. See [Components](#concepts/composition).

Every node brings some things along without being asked: a publisher on `/rosout` for its log messages, one on `/parameter_events`, and services to read and set its parameters. `ros2 node info` shows all of them. With a few hundred nodes this adds up, because every publisher and every service has to be announced to everybody else. If the start-up of a large system is slow, this is a good place to look. `NodeOptions` in C++ and the arguments of `Node` in Python can switch parts of it off, for example `start_parameter_services=False`.

Nodes whose names begin with an underscore are hidden from `ros2 node list`. Add `--all` to see them. The command line tools use such nodes themselves.

The first call of a `ros2` command starts a small helper, the *daemon*, which remembers the graph so that the next call answers faster. After a change of network settings it can hold an old picture. `ros2 daemon stop` throws that away.
@end
@ask You buy a better laser scanner. How much of your robot's software has to change?
- All of it
+ Only the node that reads the laser
- Nothing, it finds the laser by itself
@why The other nodes only see the messages on `/scan`. Where they come from does not matter to them. This is the reason for many small nodes.
@next topics callbacks names
@doc ROS-Framework/About-Nodes | About nodes

# topics
@pic The laser sends to the topic `/scan`. Whoever wants the readings listens, and the laser does not even notice.
size 660x232
node a 10,84 184x64 "Laser" yellow "10 messages a second"
topic t 256,99 100 "/scan"
node b 442,8 208x58 "Avoid obstacles" white
node c 442,87 208x58 "Draw the map" white
node d 442,166 208x58 "Record everything" white
line a t dots=3 time=1.4
line t b dots=2 time=1.4
line t c dots=2 time=1.4
line t d dots=2 time=1.4
@end
Think of a radio station. It sends all day on one frequency. It does not know who is listening, and it does not stop when nobody does. You can switch on your radio at any time, and what was said before is gone.

A topic works the same way. The sender is called a **publisher**, the listener a **subscriber**. There can be several of both. This is the way most data moves on a robot: laser readings, camera pictures, drive commands, positions.

@lab graph
@bg ros2 run demo_nodes_py talker
A node called talker sends a sentence every second.
@try 1 ros2 topic list
Which topics are there?
@see /chatter
@try 1 ros2 topic echo /chatter
Listen in. Your terminal is now a subscriber too: look at the graph.
@see Hello World
@try 2 ros2 run demo_nodes_py listener
A second listener. The talker does not work harder and does not know.
@see I heard
@try 1 ros2 topic pub --once /chatter example_interfaces/msg/String "{data: 'Hello from me'}"
Anybody can send, you too. The listener in terminal 2 hears both and cannot tell the difference.
@see publishing
@try 1 ros2 topic info /chatter
Who is on this topic, and what kind of message does it carry?
@see Publisher count
@end

## In code: the sender

@code 1 python3 ~/sender.py
@see 
```py ~/sender.py
import rclpy
from rclpy.node import Node
from example_interfaces.msg import String


class Sender(Node):
    def __init__(self):
        super().__init__('sender')
        self.pub = self.create_publisher(String, 'chatter', 10)
        self.create_timer(0.5, self.tick)

    def tick(self):
        self.pub.publish(String(data='Hello from my own node'))


def main():
    rclpy.init()
    rclpy.spin(Sender())


if __name__ == '__main__':
    main()
```
```cpp sender.cpp
#include <chrono>
#include <memory>

#include "example_interfaces/msg/string.hpp"
#include "rclcpp/rclcpp.hpp"

using example_interfaces::msg::String;
using namespace std::chrono_literals;

class Sender : public rclcpp::Node
{
public:
  Sender() : Node("sender")
  {
    pub_ = create_publisher<String>("chatter", 10);
    timer_ = create_timer(500ms, [this]() {
      String msg;
      msg.data = "Hello from my own node";
      pub_->publish(msg);
    });
  }

private:
  rclcpp::Publisher<String>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Sender>());
  rclcpp::shutdown();
}
```
@end

## In code: the listener

@code 2 python3 ~/hears.py
@see heard: Hello
```py ~/hears.py
import rclpy
from rclpy.node import Node
from example_interfaces.msg import String


class Hears(Node):
    def __init__(self):
        super().__init__('hears')
        self.create_subscription(String, 'chatter', self.heard, 10)

    def heard(self, msg):
        self.get_logger().info(f'heard: {msg.data}')


def main():
    rclpy.init()
    rclpy.spin(Hears())


if __name__ == '__main__':
    main()
```
```cpp hears.cpp
#include <memory>

#include "example_interfaces/msg/string.hpp"
#include "rclcpp/rclcpp.hpp"

using example_interfaces::msg::String;

class Hears : public rclcpp::Node
{
public:
  Hears() : Node("hears")
  {
    sub_ = create_subscription<String>(
      "chatter", 10,
      [this](const String & msg) { RCLCPP_INFO(get_logger(), "heard: %s", msg.data.c_str()); });
  }

private:
  rclcpp::Subscription<String>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Hears>());
  rclcpp::shutdown();
}
```
@end

The `10` is the length of the waiting line. If the listener is slow, up to ten messages wait for it, then the oldest one is dropped.

## When not to use a topic

If you need an answer, take a [service](#concepts/services). If the job takes a while and you want to know when it is done, take an [action](#concepts/actions). [How to choose](#concepts/choosing)

## Mistakes people make

- **A typo in the name.** `/cmd_vel` and `/cmdvel` are two topics. ROS does not complain, it just stays silent. `ros2 topic info` shows a publisher without a subscriber.
- **Different types.** Both sides must use exactly the same message type.
- **Different promises.** A listener that insists on every message does not connect to a sender that promises none. This is the most common riddle in ROS 2, and it has its own page: [QoS](#concepts/qos).
- **Sending once, too early.** A node that publishes in its first millisecond talks to nobody, because the others have not found it yet.

Would you like to see nodes and topics before you type anything? Connect them with lines in the [block editor](#tools/blocks). It shows the messages that travel, and writes the program.

@deep how messages really travel, and what `10` does not promise
Publisher and subscriber find each other by name and type, then the data goes straight from one to the other. No program sits in between. The message is turned into bytes (*serialized*) once by the publisher, and each subscriber turns it back. For a small message on one computer this takes some tens of microseconds in C++ and a few hundred in Python. For pictures the copying dominates. See [Big messages](#concepts/big-data).

The `10` is short for a complete QoS profile: *reliable*, *volatile*, *keep last 10*. Reliable means that lost network packets are sent again as long as they are still in the line. It does not mean that every message arrives: if the subscriber is slower than the publisher for long enough, old messages are overwritten on both sides.

Order is kept between one publisher and one subscriber. There is no order between two publishers or two topics. If you need laser scan and picture from the same moment, compare the time stamps in their headers; `message_filters` does this for you.

A publisher can ask how many listeners it has (`get_subscription_count()`), and skip expensive work when the answer is zero. Image drivers do that.
@end
@ask A node sends a map once and then stays silent. You start a listener one minute later. What does it get with normal settings?
+ Nothing
- The map, because topics remember everything
- An error message
@why A normal topic forgets, like a radio station. The sender can be told to keep the last message for latecomers, with [QoS](#concepts/qos).
@next messages services qos
@doc ROS-Framework/interfaces/About-Topics | About topics
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Writing-A-Simple-Py-Publisher-And-Subscriber | A publisher and a subscriber in Python

# messages
@pic The type is an empty form. A message is the same form, filled in.
size 660x232
text 150,24 "The type: an empty form" anchor=middle bold
box 20,38 260x178 ivory r=8
text 40,70 "Twist" bold color=#1a1712 size=19
text 40,112 "linear.x" mono size=15.5 color=#1a1712
box 156,93 104x28 white r=5
text 40,154 "angular.z" mono size=15.5 color=#1a1712
box 156,135 104x28 white r=5
text 40,198 "both decimal numbers" size=15 color=#1a1712
line 300,126 360,126 dots=1
text 510,24 "A message: filled in" anchor=middle bold
box 380,38 260x178 yellow r=8
text 400,70 "Twist" bold color=#1a1712 size=19
text 400,112 "linear.x" mono size=15.5 color=#1a1712
box 516,93 104x28 white r=5
text 568,112 "0.5" mono anchor=middle color=#1a1712
text 400,154 "angular.z" mono size=15.5 color=#1a1712
box 516,135 104x28 white r=5
text 568,154 "0.0" mono anchor=middle color=#1a1712
text 400,198 "drive at half a metre per s" size=15 color=#1a1712
@end
Programs can only work together when both sides agree on what is sent. In ROS 2 this agreement is a **type**: a short text file that lists the fields and what kind of value goes in each.

The full name of a type has three parts: `geometry_msgs/msg/Twist` is the message `Twist` from the package `geometry_msgs`. For services and actions the middle part is `srv` or `action`.

@lab robot
@bg ros2 run turtlesim turtlesim_node
@try 1 ros2 topic type /turtle1/cmd_vel
Which form does this turtle understand?
@see geometry_msgs/msg/Twist
@try 1 ros2 interface show geometry_msgs/msg/Twist
Look at the empty form. The lines that begin with `#` explain the units.
@see linear
@try 1 ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 3.0}, angular: {z: 2.0}}"
Fill in two fields and send it. Everything you leave out is zero.
@see publishing
@try 1 ros2 topic echo /turtle1/pose --once
The other direction: read one filled-in message.
@see theta
@end

## Types you will meet every day

| Type | What it is for |
|---|---|
| `geometry_msgs/msg/Twist`, `TwistStamped` | How fast to drive and turn |
| `sensor_msgs/msg/LaserScan` | One turn of a laser scanner |
| `sensor_msgs/msg/Image`, `CompressedImage` | A picture |
| `sensor_msgs/msg/Imu` | Turn rate and acceleration |
| `sensor_msgs/msg/JointState` | The angles of all joints |
| `nav_msgs/msg/Odometry` | Where the robot thinks it is |
| `geometry_msgs/msg/PoseStamped` | A position and a direction, in a named frame |
| `std_msgs/msg/Header` | Time and frame, as the first field of many others |

Always look for an existing type first. Only then can other people's tools understand your robot.

## Your own type, step by step

When nothing fits, write one. This example is for a robot arm that polishes: its name, the force it presses with, and the speed of its tool. The force is a `Vector3` from `geometry_msgs`. So your type has another type inside.

**1. A package of its own, with CMake.** CMake turns your file into code for Python and for C++. That is why the package is always `ament_cmake`, even if all your nodes are written in Python.

```bash
cd ~/ros2_ws/src
ros2 pkg create my_interfaces --build-type ament_cmake --dependencies geometry_msgs
```

**2. The file.** One line for each field: first the type, then the name. The folder is called `msg`, and the name of the file begins with a capital letter. In here, it is `geometry_msgs/Vector3`, without the `msg` in the middle.

```text my_interfaces/msg/ToolForce.msg
string arm_name
geometry_msgs/Vector3 force    # in newtons
float64 tool_speed             # turns per minute
```

**3. Two commands in `CMakeLists.txt`,** above `ament_package()`. After `DEPENDENCIES` comes every package whose types you use inside. If your type has only simple fields, leave that line out.

```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/ToolForce.msg"
  DEPENDENCIES geometry_msgs
)
```

**4. Three lines in `package.xml`:** what builds the code, what the code needs later, and the group to which all such packages belong.

```xml
<buildtool_depend>rosidl_default_generators</buildtool_depend>
<exec_depend>rosidl_default_runtime</exec_depend>
<member_of_group>rosidl_interface_packages</member_of_group>
```

**5. Build it, and look at it:**

```bash
cd ~/ros2_ws
colcon build --packages-select my_interfaces
source install/setup.bash
ros2 interface show my_interfaces/msg/ToolForce
```

**6. Use it in a node.** The package with your nodes needs `<depend>my_interfaces</depend>` in its `package.xml`. Then `colcon` builds the type first.

```py
from my_interfaces.msg import ToolForce

msg = ToolForce()
msg.arm_name = 'arm_left'
msg.force.z = 12.5
```

**Services and actions go the same way.** A service file is in the folder `srv` and has two parts with `---` between them: the request above, the response below. An action file is in the folder `action` and has three: goal, result, feedback.

{{c5}} walks you through it with a service. In the [exercises](#exercises), you do it from an empty folder, as often as you like. And the [node maker](#write) writes all these files for you.

## A message with a header

Sensor readings and positions begin with a field `header`. It says **when** something was measured, and in which **frame**. Fill it in every time:

```py
from sensor_msgs.msg import Range

msg = Range()
msg.header.stamp = self.get_clock().now().to_msg()
msg.header.frame_id = 'front_sensor'
msg.min_range = 0.05
msg.max_range = 4.0
msg.range = 1.25
```

`self.get_clock().now()` gives the current ROS time, and `.to_msg()` turns it into a message. Two mistakes are common: forgetting `.to_msg()`, and taking `time.time()` instead. In both cases, the program dies when it sends the message.

For a position there is `geometry_msgs/msg/PoseStamped`, with a `header` and a `pose`. Its direction is a quaternion. `msg.pose.orientation.w = 1.0` means straight ahead. If you leave it out, all four numbers are zero, and that is no direction at all.

## Mistakes people make

- **Numbers without a point.** The field `linear.x` wants a decimal number. In Python, `msg.linear.x = 1` seems to work, but the program dies when it sends the message: `Assertion 'PyFloat_Check(field)' failed`. Write `1.0`. While you are learning, put `export ROS_PYTHON_CHECK_FIELDS=1` into your `~/.bashrc`. Then Python names the line with the mistake.
- **A `String` for everything.** Packing five values into one text saves ten minutes today. Then no tool can plot it, and every program needs its own parser.
- **An empty header.** Without time and frame nobody can use a sensor reading later. Fill in `stamp` and `frame_id`, as shown above.
- **Degrees.** ROS uses metres, seconds and radians, everywhere.

@deep limits, defaults, constants, and changing a type later
The simple kinds are `bool`, `byte`, `char`, `float32`, `float64`, `int8` to `int64`, `uint8` to `uint64`, `string` and `wstring`. Every kind can be a list: `float32[]` of any length, `float32[3]` of exactly three, `float32[<=10]` of at most ten. `string<=20` is a string of at most twenty characters. Fields can have a default (`int32 x 42`), and constants use `=` (`uint8 RED=1`).

Lists with a limit are worth it when you count bytes: the middleware can then reserve memory once, and [zero-copy transport](#concepts/big-data) needs types without any open-ended part.

`builtin_interfaces/Time` has seconds and nanoseconds. Copy the stamp of the input to the output, so that the age of the original measurement survives the whole chain.

**Changing a type breaks old programs.** Each type has a fingerprint made from all its fields, and `ros2 topic info --verbose` shows it (`RIHS01_...`). Two programs that were built from different versions of a type do not understand each other. Depending on the middleware they stay silent or read nonsense. Old recordings carry the old definition inside, so they can still be read, but not simply played into new nodes. Keep types in a separate package, change them rarely, and add a new type instead of bending an old one.

In Python, lists of numbers arrive as `array.array` (or as NumPy arrays when the length is fixed), not as plain lists. `list(msg.ranges)` works, but costs time with big messages.

The small kinds have limits, and nobody warns you: `300` in a `uint8` field arrives as `44`.
@end
@ask Your sensor measures temperature and humidity. What do you do first?
- Write both into one `String`
+ Check whether a suitable type exists already, for example in `sensor_msgs`
- Define your own type at once
@why `sensor_msgs/msg/Temperature` and `RelativeHumidity` exist, with units and a time stamp. Tools understand them without any work of yours.
@next topics services names
@doc ROS-Framework/interfaces/Working-with-interfaces/Interface-specifications | How to write interface files
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Custom-ROS2-Interfaces | Your own messages and services

# services
@pic One question, one answer.
size 660x196
node a 14,60 190x76 "Your node" white "client: asks"
node b 456,60 190x76 "Camera node" red "server: answers"
line a b bend=44 dots=1 time=3 "request: take a photo" dy=-10
line b a bend=44 dots=1 time=3 dot=red "response: saved as 12.jpg" dy=24
@end
Think of a counter in an office. You ask one question, wait a moment, and get one answer. The one who asks is the **client**. The one who answers is the **server**.

Use a service for short things that somebody wants *now*: switch on the lamp, save the map, reset the counter, how full is the battery? If the answer takes longer than about a second, use an [action](#concepts/actions) instead.

@lab robot
@bg ros2 run turtlesim turtlesim_node
@try 1 ros2 service list
What can you ask this node? The first ones belong to the turtle, the ones with `parameter` in the name exist on every node.
@see /spawn
@try 1 ros2 service type /spawn
Which form does the question use?
@see turtlesim_msgs/srv/Spawn
@try 1 ros2 interface show turtlesim_msgs/srv/Spawn
Above the line `---` is the request, below it the response.
@see ---
@try 1 ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 3.0, y: 8.0, theta: 0.0, name: 'rosa'}"
Ask for a second turtle. The answer is its name.
@see rosa
@try 1 ros2 service call /clear std_srvs/srv/Empty
A service without any fields: the call itself is the message.
@see response
@end

## In code: the server

@code 1 python3 ~/lamp.py
@see 
```py ~/lamp.py
import rclpy
from rclpy.node import Node
from std_srvs.srv import SetBool


class Lamp(Node):
    def __init__(self):
        super().__init__('lamp')
        self.create_service(SetBool, 'switch', self.switch)

    def switch(self, request, response):
        response.success = True
        response.message = 'lamp is on' if request.data else 'lamp is off'
        self.get_logger().info(response.message)
        return response


def main():
    rclpy.init()
    rclpy.spin(Lamp())


if __name__ == '__main__':
    main()
```
```cpp lamp.cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/set_bool.hpp"

using std_srvs::srv::SetBool;

class Lamp : public rclcpp::Node
{
public:
  Lamp() : Node("lamp")
  {
    service_ = create_service<SetBool>(
      "switch",
      [this](const SetBool::Request::SharedPtr request, SetBool::Response::SharedPtr response) {
        response->success = true;
        response->message = request->data ? "lamp is on" : "lamp is off";
        RCLCPP_INFO(get_logger(), "%s", response->message.c_str());
      });
  }

private:
  rclcpp::Service<SetBool>::SharedPtr service_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Lamp>());
  rclcpp::shutdown();
}
```
@end

## In code: the client

Start the lamp above first, then run this in a second terminal.

@code 2 python3 ~/press.py
@see lamp is on
```py ~/press.py
import rclpy
from std_srvs.srv import SetBool

rclpy.init()
node = rclpy.create_node('press')
client = node.create_client(SetBool, 'switch')
client.wait_for_service()

future = client.call_async(SetBool.Request(data=True))
rclpy.spin_until_future_complete(node, future)
print(future.result().message)
```
```cpp press.cpp
#include <iostream>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/set_bool.hpp"

using std_srvs::srv::SetBool;

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("press");
  auto client = node->create_client<SetBool>("switch");
  client->wait_for_service();

  auto request = std::make_shared<SetBool::Request>();
  request->data = true;
  auto future = client->async_send_request(request);
  rclcpp::spin_until_future_complete(node, future);
  std::cout << future.get()->message << std::endl;
  rclcpp::shutdown();
}
```
@end

## Mistakes people make

- **Waiting inside a callback.** A callback that calls a service and waits for the answer blocks the very thread that should receive the answer. Both wait forever. {{e3}} shows this and its cure.
- **Two servers with the same name.** It is not defined which one answers.
- **A service for sensor data.** Asking a hundred times per second is a topic in disguise, only slower.
- **No plan for silence.** If the server dies, no answer ever comes. Always set a time limit.

@deep time limits, lost answers, and watching service calls
There is no built-in time limit. In Python, `spin_until_future_complete(node, future, timeout_sec=2.0)` returns after two seconds either way; check `future.done()`. In C++, compare the return value with `rclcpp::FutureReturnCode::SUCCESS`, and call `remove_pending_request` for requests you have given up on, or they stay in memory.

Underneath, a service is a pair of hidden topics, one for requests and one for responses, always *reliable*. Every request carries a number, so that the answer finds the right caller. The server answers to all, and the middleware delivers it only to the one who asked.

A server handles one request at a time unless you give it a [callback group](#concepts/executors) that allows more. Ten clients that ask at once are served one after another.

**You can listen in.** *Service introspection* publishes every request and response as an event on `/switch/_service_event`, if the node allows it with `configure_introspection`. Then `ros2 service echo /switch` shows the calls live.

A call can arrive although the answer gets lost. If the action must not happen twice ("open the gripper" is harmless, "move 10 cm" is not), let the request carry the wanted state and not a step.
@end
@ask Which of these fits a service best?
- The picture of the camera, 30 times per second
- Driving to the next room
+ "Save the map now"
@why One question, a quick answer, now and then. Pictures belong on a topic, and driving takes long enough for an action.
@next actions choosing executors
@doc ROS-Framework/interfaces/About-Services | About services
@doc ROS-Framework/interfaces/services/Working-with-services/Sync-Vs-Async | Waiting for an answer, or not

# actions
@pic A goal goes out, progress comes back all the time, and a result at the end.
size 660x250
node a 10,84 164x82 "Your node" white "client"
node b 486,84 164x82 "Navigation" blue "server"
line a b bend=92 dots=1 time=4 "goal: drive to the kitchen" dy=-10
line b a dots=5 time=1.6 dot=lime "feedback: 4 m left, 3 m left, ..." dy=-13
line b a bend=92 dots=1 time=4 dot=red "result: arrived" dy=24
@end
Think of ordering a pizza. You say what you want, the kitchen accepts the order, you can look up how far it is, and while it is not in the oven you can still cancel. At the end you get the pizza, or a call that it did not work out.

An action has the same steps: a **goal** that is accepted or refused, **feedback** while it runs, a **result** at the end, and the right to **cancel**. Use it for everything that takes longer than a moment: drive to a place, move an arm, dock at the charger.

@lab robot
@bg ros2 run turtlesim turtlesim_node
@try 1 ros2 action list -t
Which long jobs does this node offer?
@see rotate_absolute
@try 1 ros2 interface show turtlesim_msgs/action/RotateAbsolute
Three forms, divided by `---`: goal, result, feedback.
@see remaining
@try 1 ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: 3.0}" --feedback
Turn to an angle, and watch the feedback count down. Then you get the result.
@see SUCCEEDED
@try 1 ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: -1.5}"
Once more, and this time press Ctrl+C in the terminal while the turtle is still turning. The goal is cancelled and the turtle stops.
@see Goal accepted
@end

## In code: a server

This one counts, and stops when somebody cancels.

@code 2 python3 ~/counter.py
@see 
```py ~/counter.py
import time

import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer, CancelResponse
from rclpy.executors import MultiThreadedExecutor
from rclpy.node import Node


class Counter(Node):
    def __init__(self):
        super().__init__('counter')
        self.server = ActionServer(
            self, Fibonacci, 'count', self.work,
            cancel_callback=lambda goal: CancelResponse.ACCEPT)

    def work(self, goal):
        numbers = [0, 1]
        while len(numbers) <= goal.request.order:
            if goal.is_cancel_requested:
                goal.canceled()
                return Fibonacci.Result(sequence=numbers)
            numbers.append(numbers[-1] + numbers[-2])
            goal.publish_feedback(Fibonacci.Feedback(sequence=numbers))
            time.sleep(0.5)
        goal.succeed()
        return Fibonacci.Result(sequence=numbers)


def main():
    rclpy.init()
    # Two threads: one works, the other hears "cancel".
    rclpy.spin(Counter(), executor=MultiThreadedExecutor(2))


if __name__ == '__main__':
    main()
```
```cpp counter.cpp
#include <memory>
#include <thread>

#include "example_interfaces/action/fibonacci.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"

using example_interfaces::action::Fibonacci;
using Goal = rclcpp_action::ServerGoalHandle<Fibonacci>;

class Counter : public rclcpp::Node
{
public:
  Counter() : Node("counter")
  {
    server_ = rclcpp_action::create_server<Fibonacci>(
      this, "count",
      [](const rclcpp_action::GoalUUID &, std::shared_ptr<const Fibonacci::Goal>) {
        return rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE;
      },
      [](const std::shared_ptr<Goal>) { return rclcpp_action::CancelResponse::ACCEPT; },
      // The work gets its own thread, so that the node stays awake.
      [this](const std::shared_ptr<Goal> goal) { std::thread([this, goal]() { work(goal); }).detach(); });
  }

private:
  void work(const std::shared_ptr<Goal> goal)
  {
    auto feedback = std::make_shared<Fibonacci::Feedback>();
    auto result = std::make_shared<Fibonacci::Result>();
    auto & numbers = feedback->sequence;
    numbers = {0, 1};
    rclcpp::Rate rate(2);
    while (static_cast<int>(numbers.size()) <= goal->get_goal()->order && rclcpp::ok()) {
      if (goal->is_canceling()) {
        result->sequence = numbers;
        goal->canceled(result);
        return;
      }
      numbers.push_back(numbers.end()[-1] + numbers.end()[-2]);
      goal->publish_feedback(feedback);
      rate.sleep();
    }
    result->sequence = numbers;
    goal->succeed(result);
  }

  rclcpp_action::Server<Fibonacci>::SharedPtr server_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Counter>());
  rclcpp::shutdown();
}
```
@end

## In code: a client

@code 1 python3 ~/order.py
@see result: \[0, 1, 1, 2, 3
```py ~/order.py
import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionClient

rclpy.init()
node = rclpy.create_node('order')
client = ActionClient(node, Fibonacci, 'count')
client.wait_for_server()

sent = client.send_goal_async(
    Fibonacci.Goal(order=6),
    feedback_callback=lambda f: print('so far:', list(f.feedback.sequence)))
rclpy.spin_until_future_complete(node, sent)

handle = sent.result()
if not handle.accepted:
    raise SystemExit('the server refused')

done = handle.get_result_async()
rclpy.spin_until_future_complete(node, done)
print('result:', list(done.result().result.sequence))
```
@end

## Mistakes people make

- **A server that cannot hear "cancel".** If the work runs in the only thread, the request to stop waits until the work is over. Give the work its own thread, or a [multi-threaded executor](#concepts/executors).
- **No answer to the question "what if it fails?"** A goal can be refused, cancelled or aborted. Look at the status, not only at the result.
- **A new goal while the old one runs.** Decide what should happen: refuse, wait in line, or drop the old one. Nav2 drops the old one.

@deep the five hidden parts, states of a goal, and long absences
An action is built from things you know: three services (`_action/send_goal`, `_action/cancel_goal`, `_action/get_result`) and two topics (`_action/feedback`, `_action/status`). `ros2 topic list --include-hidden-topics` shows the topics.

A goal is a small state machine: *accepted*, *executing*, *canceling*, and then one of three ends: *succeeded*, *canceled*, *aborted*. The numbers behind them are in `action_msgs/msg/GoalStatus`: 4, 5 and 6.

The server keeps each result for some time after the end, so that a client can still pick it up. How long is an option of the server (`result_timeout`).

Feedback is a normal topic and may lose messages on a bad network. Never put anything into it that must arrive. The result comes through a service and does arrive.

Client and server are not tied together. If the client dies, the server goes on working. If that is dangerous for your robot, let the server check for a sign of life, or put the job under the control of a [behavior tree](#concepts/behavior-trees).
@end
@ask What can an action do that a service cannot?
- Return a result
+ Report progress and be cancelled on the way
- Be called from Python
@why Both give a result at the end. Only the action tells you how far it is, and lets you change your mind.
@next choosing executors navigation
@doc ROS-Framework/interfaces/About-Actions | About actions
@doc ROS-Framework/interfaces/actions/Working-with-actions/Writing-an-Action-Server-Client/Py | An action server and client in Python

# parameters
@pic Settings on the outside of a node. You turn them while it runs.
size 660x214
icon person 24,56 84 yellow
text 66,166 "ros2 param set" mono anchor=middle size=15
line 126,100 222,100
node n 236,12 400x186 "" teal
text 436,48 "camera_driver" mono bold anchor=middle color=#1a1712 size=18
disc 300,102 25 white
path "M300 102L288 84" width=6
text 300,158 "brightness|70" anchor=middle color=#1a1712 size=15
disc 436,102 25 white
path "M436 102L436 80" width=6
text 436,158 "frame_rate|30.0" anchor=middle color=#1a1712 size=15
disc 572,102 25 white
path "M572 102L592 92" width=6
text 572,158 "upside_down|true" anchor=middle color=#1a1712 size=15
@end
Every program has numbers that depend on the robot: the size of the wheels, the top speed, the name of the USB port. If they are written into the code, every change means editing and building again.

A parameter pulls such a number out of the code. The node declares it with a name and a default value. You can set it when you start the node, keep it in a file, or change it while the node runs.

@lab robot
@bg ros2 run turtlesim turtlesim_node
@try 1 ros2 param list
What can be set? `use_sim_time` and some others exist on every node.
@see background_r
@try 1 ros2 param get /turtlesim background_r
Read one.
@see Integer value is: 69
@try 1 ros2 param set /turtlesim background_r 200
Change it. The node does not have to start again.
@see successful
@try 1 ros2 param dump /turtlesim
Print all settings in the form of a file. Save this, and you can start the node with the same values tomorrow.
@see ros__parameters
@try 1 ros2 param describe /turtlesim background_r
What does the author say about it?
@see Description
@end

## Three ways to set them at the start

```sh One value on the command line
ros2 run turtlesim turtlesim_node --ros-args -p background_r:=200
```

```sh Many values from a file
ros2 run turtlesim turtlesim_node --ros-args --params-file my_settings.yaml
```

```yaml my_settings.yaml
/turtlesim:
  ros__parameters:       # two underscores
    background_r: 200
    background_g: 80
```

The third way is a [launch file](#concepts/launch), and that is what real robots use.

## In code

@code 1 python3 ~/driver.py
@see top speed is 0.5
```py ~/driver.py
import rclpy
from rcl_interfaces.msg import SetParametersResult
from rclpy.node import Node


class Driver(Node):
    def __init__(self):
        super().__init__('driver')
        self.declare_parameter('max_speed', 0.5)
        self.add_on_set_parameters_callback(self.check)
        self.create_timer(1.0, self.tick)

    def check(self, params):
        for p in params:
            if p.name == 'max_speed' and not 0.0 <= p.value <= 1.5:
                return SetParametersResult(successful=False, reason='must be 0.0 to 1.5')
        return SetParametersResult(successful=True)

    def tick(self):
        speed = self.get_parameter('max_speed').value
        self.get_logger().info(f'top speed is {speed}')


def main():
    rclpy.init()
    rclpy.spin(Driver())


if __name__ == '__main__':
    main()
```
```cpp driver.cpp
#include <chrono>
#include <memory>
#include <vector>

#include "rclcpp/rclcpp.hpp"

class Driver : public rclcpp::Node
{
public:
  Driver() : Node("driver")
  {
    declare_parameter("max_speed", 0.5);
    check_ = add_on_set_parameters_callback([](const std::vector<rclcpp::Parameter> & params) {
      rcl_interfaces::msg::SetParametersResult result;
      result.successful = true;
      for (const auto & p : params) {
        if (p.get_name() == "max_speed" && (p.as_double() < 0.0 || p.as_double() > 1.5)) {
          result.successful = false;
          result.reason = "must be 0.0 to 1.5";
        }
      }
      return result;
    });
    timer_ = create_timer(std::chrono::seconds(1), [this]() {
      RCLCPP_INFO(get_logger(), "top speed is %.1f", get_parameter("max_speed").as_double());
    });
  }

private:
  OnSetParametersCallbackHandle::SharedPtr check_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Driver>());
  rclcpp::shutdown();
}
```
@end

While it runs, try `ros2 param set /driver max_speed 9.0` in the demo. The node refuses and says why.

## Mistakes people make

- **The value in the file is ignored.** The name at the top of the file must be the full name of the node, with its [namespace](#concepts/names). `/**:` fits every node.
- **`1` instead of `1.0`.** The type counts. A parameter declared as `0.5` does not accept the whole number `1`.
- **Read once, never again.** If the node reads the value only in its constructor, `ros2 param set` says "successful" and nothing changes.
- **`ros_parameters` with one underscore.** There are two.

@deep types, limits, callbacks, and what happens after a restart
The possible types are `bool`, 64-bit integer, 64-bit decimal, `string`, and lists of these; plus a list of bytes. There are no nested tables. A dot in the name groups parameters: `controller.gain.p` is written in a file as nested keys.

A `ParameterDescriptor` adds a description, allowed ranges and `read_only`. With a range, the node refuses bad values without any code of yours, and `rqt_reconfigure` draws a slider. Since Lyrical, ranges also check the elements of number lists in C++.

Three callbacks can watch a change: one *before* it (may still alter the values), one that *accepts or refuses* it, and one *after* it succeeded. Use the last one to react, because only then is the change certain.

Changes live in the memory of the node. After a restart they are gone. Save them with `ros2 param dump /driver > driver.yaml`.

A parameter file may contain sections for many nodes. Launch passes the whole file to each, and each picks its own part. Since Lyrical, YAML tags such as `!!float 10` remove the last doubt about a type.

For settings that belong to several nodes at once, there is no global parameter server as in ROS 1. The usual answer is one YAML file with a `/**:` section.
@end
@ask You set a parameter with `ros2 param set`, restart the node, and the old value is back. Why?
- The node is broken
+ The new value lived only in the memory of the node
- You need root rights
@why Save it with `ros2 param dump` into a file and start the node with `--params-file`, or write it in your launch file.
@next launch names lifecycle
@doc ROS-Framework/About-Parameters | About parameters

# choosing
@pic Two questions decide it.
size 700x310
node q1 12,118 190x74 "Does it go on|all the time?" white
node t 278,14 160x64 "Topic" yellow "laser, position"
node q2 278,196 190x74 "Does it take longer|than a second?" white size=16
node ac 530,122 160x64 "Action" blue "drive, grasp"
node sv 530,234 160x64 "Service" red "switch, save"
line q1 t "yes" dx=-22 dy=2
line q1 q2 "no" dx=-20 dy=18
line q2 ac "yes" dx=-8 dy=-10
line q2 sv "no" dx=-6 dy=24
@end
Two nodes can talk in three ways, and there is a fourth way to change a setting. Choosing well makes a system easy to understand. Choosing badly works at first, and hurts later.

| | [Topic](#concepts/topics) | [Service](#concepts/services) | [Action](#concepts/actions) | [Parameter](#concepts/parameters) |
|---|---|---|---|---|
| Like | a radio station | a question at a counter | ordering a pizza | a knob on an oven |
| How long | all the time | an instant | seconds to minutes | stays until changed |
| Answer | none | one | progress and a result | accepted or refused |
| Who | many to many | many to one | many to one | many to one |
| Can be cancelled | does not apply | no | yes | does not apply |
| Example | laser scan | save the map | drive to the kitchen | top speed |

## Try it on real cases

Say your answer first, then read on.

- **The temperature of a motor, twice per second.** A topic. It goes on and on, and several nodes may care.
- **"Take one photo and tell me the file name."** A service. One question, one quick answer.
- **"Go to the charger."** An action. It takes a while, may fail, and you may change your mind.
- **"Do not come closer than 40 cm to people."** A parameter of the node that drives.
- **"Stop at once!"** A topic, sent again and again, or better: hardware. A service call that gets lost would be a bad emergency stop. See the last part of this page.
- **"The door is open now."** A topic that [keeps its last message](#concepts/qos), so that a node that starts later still learns about it.

@lab graph
@bg ros2 run turtlesim turtlesim_node
One node, all four ways to talk to it.
@try 1 ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}}"
Topic: say it, and do not wait for an answer.
@see publishing
@try 1 ros2 service call /turtle1/set_pen turtlesim_msgs/srv/SetPen "{r: 255, g: 80, b: 80, width: 5}"
Service: ask, and get "done".
@see response
@try 1 ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: 1.5}"
Action: a job with an end.
@see SUCCEEDED
@try 1 ros2 param set /turtlesim background_g 180
Parameter: a setting that stays.
@see successful
@end

## Mistakes people make

- **A topic with a second topic as the answer.** Two topics, `/request` and `/reply`, are a home-made service without its safety.
- **A service that drives for a minute.** The caller cannot stop it and does not know whether it is alive.
- **A parameter as a command.** `ros2 param set /arm move true` works, but a setting is not an event. Nobody can see that it happened twice.

@deep safety, load and special cases
**Emergency stop.** No message is safe enough alone. A real robot has a red button that cuts the power to the motors without any software. In software, use a *dead man's switch*: the drive node stops by itself when no command has arrived for, say, 0.5 seconds. Almost every base driver does that, which is why drive commands are repeated ten or more times per second.

**Load.** A topic costs one transfer per message and subscriber. A service call costs two messages plus the bookkeeping for the answer. An action adds several more and a status topic. That is nothing for a job of ten seconds, and far too much for something you do 100 times per second.

**State that rarely changes** (a map, the robot model, "door open") belongs on a topic with durability *transient local*. Late subscribers get the last value at once.

**Mode changes** of a whole system are a job for [lifecycle nodes](#concepts/lifecycle) or a [behavior tree](#concepts/behavior-trees), not for twenty separate service calls.
@end
@ask "Open the gripper", which takes half a second. The caller wants to know whether it worked. What fits best?
- A topic, sent once
+ A service, or an action if the caller wants to be able to cancel
- A parameter
@why Somebody asks for something and needs an answer. A topic gives none. Half a second is on the border: many grippers offer an action, so that they can also report "I hold something".
@next qos behavior-trees messages
@doc ROS-Framework/Interfaces-Topics-Services-Actions | Topics, services and actions compared

# names
@pic Two robots with the same programs. The namespace in front of the names keeps them apart.
size 660x212
box 12,12 304x188 yellow alpha=0.3
text 30,42 "/left" mono bold size=18
node a 30,62 118x56 "driver" white
topic ta 200,73 98 "scan" white
line a ta dots=2
text 164,164 "full name: /left/scan" mono anchor=middle size=15
box 344,12 304x188 blue alpha=0.24
text 362,42 "/right" mono bold size=18
node b 362,62 118x56 "driver" white
topic tb 532,73 98 "scan" white
line b tb dots=2
text 496,164 "full name: /right/scan" mono anchor=middle size=15
@end
Names in ROS 2 look like folders on a computer: `/left/turtle1/cmd_vel`. The part in front is called the **namespace**. Put a whole robot into a namespace, and you can run a second one beside it without changing a line of code.

**Remapping** renames something at the start: "when this node says `scan`, use `/front/scan` instead." That is how programs fit together whose authors chose different names.

@play resolve

@lab robot graph
@bg ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/left
One turtle window is running in the namespace `/left`.
@try 1 ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/right
Start the same program again, in another namespace. `__ns` is a special name that means "my namespace".
@see Spawning turtle
@try 2 ros2 topic list
Every topic exists twice now, and each robot has its own.
@see /right/turtle1/cmd_vel
@try 2 ros2 topic pub -r 2 /left/turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.6}}"
Drive the left one. The right one does not care.
@see publishing
@try 3 ros2 run turtlesim mimic --ros-args -r /input/pose:=/left/turtle1/pose -r /output/cmd_vel:=/right/turtle1/cmd_vel
This node copies the movement from its input to its output. Two remappings connect it to the two turtles.
@end

## The three kinds of names

| You write in the code | Node `/left/driver` uses | Good for |
|---|---|---|
| `scan` (relative) | `/left/scan` | Almost everything. It can be moved. |
| `/scan` (absolute) | `/scan` | Rarely. It ignores the namespace. |
| `~/status` (private) | `/left/driver/status` | Things that belong to this node alone |

**Write names without a slash in front.** Whoever uses your node later will be grateful.

## On the command line and in a launch file

```sh After --ros-args
ros2 run my_package driver --ros-args -r __node:=front_driver -r __ns:=/left -r scan:=front_scan
```

```py In a launch file
Node(
    package='my_package', executable='driver',
    name='front_driver', namespace='left',
    remappings=[('scan', 'front_scan')],
)
```

## Mistakes people make

- **A slash in front, in the code.** The namespace then does nothing for this topic, and two robots share it.
- **`--ros-args` forgotten.** Without it, `-r` belongs to your program and ROS never sees it.
- **The remapping points the wrong way.** It is always `name in the code:=name you want`.
- **Frames do not follow.** Namespaces rename topics, not the `frame_id` inside a message. Two robots also need different [frame names](#concepts/frames), usually through a prefix.

@deep the exact rules, order, and names you must not use
A name may contain letters, digits, underscores and slashes. A part must not begin with a digit, and two underscores in a row are not allowed. Names that begin with an underscore are hidden from the lists.

Names are expanded in this order: `~` is replaced by the full node name, then a relative name gets the namespace in front, and only then are the remapping rules compared with the complete name. The first rule that fits wins. Both sides of a rule are expanded too, so `-r scan:=front_scan` in the namespace `/left` turns `/left/scan` into `/left/front_scan`.

With several nodes in one process, put the node name in front: `-r talker:chatter:=news` changes only the node `talker`.

Topics, services, actions and parameters all follow the same rules, and services can be remapped in the same way. Parameter names use dots and are never remapped.

On the wire, DDS puts short prefixes in front, for example `rt/` for topics. That is why ROS topics look slightly different in a DDS tool, or in Wireshark.

Splitting robots by namespace makes all of them visible to all. If they should not even see each other, use different [domain IDs](#concepts/discovery).
@end
@ask Your code says `create_publisher(Twist, '/cmd_vel', 10)`. Somebody starts your node twice, in two namespaces. What happens?
- Each robot gets its own topic
+ Both nodes send to the same topic
- The second one does not start
@why The slash in front means "complete name", so the namespace has no effect. Without the slash each robot would have its own.
@next launch frames fleets
@doc Developer-Tools/Launch/Node-arguments | Passing arguments to nodes
