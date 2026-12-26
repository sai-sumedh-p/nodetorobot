# commands

@report
Use only commands in this task. You write no program.

1. Start turtlesim.
2. Bring a second turtle called `lab` into the window, at x 2 and y 2.
3. Make the background blue: red 0, green 0, blue 255.
4. Record the topic `/turtle1/pose` into a bag called `lab_bag` while `turtle1` drives.
5. Show what is in the bag.
@end

## Do it

You need three terminals. The button with the plus opens another one.

@goal Turtlesim runs, and the turtle lab is at (2, 2)
@goal The background is blue
@goal The bag lab_bag holds at least 50 poses, and turtle1 moves in them
@goal You have shown what is in the bag
@hint A new turtle comes from the service /spawn. Ask for its type with ros2 service type /spawn, and for the fields with ros2 interface show and that type.
@hint The background belongs to the parameters of /turtlesim: background_r, background_g and background_b.
@hint Start the recorder first: ros2 bag record -o lab_bag --topics /turtle1/pose. Then drive from another terminal. Stop the recorder last, with Ctrl+C.
@key 1 ros2 run turtlesim turtlesim_node
@key 2 ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 2.0, y: 2.0, theta: 0.0, name: 'lab'}"
@key 2 ros2 param set /turtlesim background_r 0
@key 2 ros2 param set /turtlesim background_g 0
@key 2 ros2 param set /turtlesim background_b 255
@key 2 ros2 bag record -o lab_bag --topics /turtle1/pose
@key 3 ros2 topic pub -r 2 -t 8 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.0}, angular: {z: 1.0}}"
@solve stop 2
@key 2 ros2 bag info lab_bag

@debrief
**Why is /spawn a service and not a topic?** You ask once, and you want one answer: the name of the new turtle, or the reason why it did not work.

**How did you know the fields of the request?** `ros2 service type /spawn` gives the type, and `ros2 interface show` shows what is inside. Nobody has to know them by heart.

**What is a bag good for?** It keeps every message with its time. You can play the drive again later, without the robot, and test new software with it.
@end

# talker

@report
Write a ROS 2 package called `lab1` in Python with two nodes.

- The node `talker` publishes a `std_msgs/msg/String` on the topic `/chatter`, twice a second. The text is `Hello 0`, then `Hello 1`, and so on.
- The node `listener` subscribes to `/chatter` and logs every text that arrives, for example `I heard: Hello 0`.

Build the package, run both nodes, and show that they are connected.
@end

## Do it

You begin with an empty home folder: there is no workspace yet. Write the programs in the **Code** view.

@goal The package lab1 is built, with the programs talker and listener
@goal The talker sends a new text on /chatter, twice a second
@goal The listener receives the texts and logs them
@hint The order of work: workspace, package, two programs, two lines in setup.py, build, source, run.
@hint The package: ros2 pkg create lab1 --build-type ament_python --dependencies rclpy std_msgs. Without the build type you get a package for C++.
@hint Every node has the same shape: a class that builds on Node, super().__init__('talker'), then a publisher and a timer. main() calls rclpy.init() and rclpy.spin(Talker()).
@hint The listener has no timer, only self.create_subscription(String, 'chatter', self.on_text, 10). ROS calls on_text(self, msg) for every message.
@hint setup.py needs two lines in console_scripts: 'talker = lab1.talker:main', and 'listener = lab1.listener:main',
@key 1 mkdir -p ~/ros2_ws/src
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab1 --build-type ament_python --dependencies rclpy std_msgs
@file ~/ros2_ws/src/lab1/lab1/talker.py
```py
import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Talker(Node):
    def __init__(self):
        super().__init__('talker')
        self.pub = self.create_publisher(String, 'chatter', 10)
        self.create_timer(0.5, self.tick)
        self.n = 0

    def tick(self):
        msg = String()
        msg.data = f'Hello {self.n}'
        self.pub.publish(msg)
        self.get_logger().info(f'I say: {msg.data}')
        self.n += 1


def main():
    rclpy.init()
    rclpy.spin(Talker())


if __name__ == '__main__':
    main()
```
@file ~/ros2_ws/src/lab1/lab1/listener.py
```py
import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Listener(Node):
    def __init__(self):
        super().__init__('listener')
        self.create_subscription(String, 'chatter', self.on_text, 10)

    def on_text(self, msg):
        self.get_logger().info(f'I heard: {msg.data}')


def main():
    rclpy.init()
    rclpy.spin(Listener())


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab1/setup.py after 'console_scripts': [
```py
            'talker = lab1.talker:main',
            'listener = lab1.listener:main',
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab1 talker
@key 2 source ~/ros2_ws/install/setup.bash
@key 2 ros2 run lab1 listener

@debrief
**What does the 10 mean?** It is the length of the queue: how many messages are kept if the other side is too slow. When it is full, the oldest one is thrown away.

**What does spin() do?** It waits for events and calls your functions: `tick` when the timer is due, `on_text` when a message is there. Without it, the program reaches its end and stops.

**What happens if you start the listener later?** It hears only what is sent from then on. The earlier messages are gone.

**What has to be the same, so that the two find each other?** The name of the topic and the type of the message. They do not have to know anything else about each other.

**How do you prove that they are connected?** `ros2 topic info /chatter --verbose` names both, `ros2 topic echo /chatter` shows the messages, and `rqt_graph` draws the picture.
@end

# adder

@report
Write a ROS 2 package called `lab2` in Python with a service and a client.

- The node `add_server` offers the service `/add_two_ints`. Its type is `example_interfaces/srv/AddTwoInts`: the request has the numbers `a` and `b`, the response has `sum`.
- The program `add_client` takes two numbers from the command line, asks the service and logs the answer. `ros2 run lab2 add_client 4 5` logs `4 + 5 = 9`.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty.

@goal The node add_server offers /add_two_ints
@goal The service adds correctly
@goal ros2 run lab2 add_client 4 5 logs the right answer
@hint The package: ros2 pkg create lab2 --build-type ament_python --dependencies rclpy example_interfaces
@hint The server: self.create_service(AddTwoInts, 'add_two_ints', self.on_add). The callback on_add(self, request, response) fills in response.sum and must return response.
@hint The client: node.create_client(AddTwoInts, 'add_two_ints'), wait_for_service(), then future = client.call_async(request), and rclpy.spin_until_future_complete(node, future). The answer is in future.result().
@hint The numbers from the command line are in sys.argv[1] and sys.argv[2]. They are texts, so turn them into numbers with int().
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab2 --build-type ament_python --dependencies rclpy example_interfaces
@file ~/ros2_ws/src/lab2/lab2/add_server.py
```py
import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


class AddServer(Node):
    def __init__(self):
        super().__init__('add_server')
        self.create_service(AddTwoInts, 'add_two_ints', self.on_add)

    def on_add(self, request, response):
        response.sum = request.a + request.b
        self.get_logger().info(f'Asked for {request.a} + {request.b}')
        return response


def main():
    rclpy.init()
    rclpy.spin(AddServer())


if __name__ == '__main__':
    main()
```
@file ~/ros2_ws/src/lab2/lab2/add_client.py
```py
import sys

import rclpy
from example_interfaces.srv import AddTwoInts


def main():
    rclpy.init()
    node = rclpy.create_node('add_client')
    client = node.create_client(AddTwoInts, 'add_two_ints')
    while not client.wait_for_service(timeout_sec=1.0):
        node.get_logger().info('Waiting for the service')

    request = AddTwoInts.Request()
    request.a = int(sys.argv[1])
    request.b = int(sys.argv[2])
    future = client.call_async(request)
    rclpy.spin_until_future_complete(node, future)

    answer = future.result()
    node.get_logger().info(f'{request.a} + {request.b} = {answer.sum}')


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab2/setup.py after 'console_scripts': [
```py
            'add_server = lab2.add_server:main',
            'add_client = lab2.add_client:main',
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab2 add_server
@key 2 source ~/ros2_ws/install/setup.bash
@key 2 ros2 run lab2 add_client 4 5

@debrief
**What is the difference to a topic?** A topic goes on and on, and nobody answers. A service is one question and one answer.

**Why does the client wait for the service first?** The server may start later, or not at all. Without `wait_for_service()` the question can get lost, and the program waits forever.

**What does call_async() give back?** A *future*: a box in which the answer will be. `spin_until_future_complete` lets ROS work until it is there.

**What happens if the callback forgets `return response`?** The server stops with an error, because it has nothing to send.
@end

# circle

@report
Write a ROS 2 package called `lab3` in Python that drives the turtle of turtlesim in a circle.

- The node `circle` publishes a `geometry_msgs/msg/Twist` on `/turtle1/cmd_vel`, ten times a second.
- The circle has a radius of 2.
- The speed is a parameter of the node, called `speed`. It is 1.0 if nobody says anything else. The radius stays 2, whatever the speed is.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty. Start turtlesim yourself.

@goal The node circle sends commands ten times a second
@goal The turtle has driven a full circle with a radius of 2
@goal With another speed, the radius is still 2
@hint The package: ros2 pkg create lab3 --build-type ament_python --dependencies rclpy geometry_msgs
@hint It is the talker again, with another type: Twist from geometry_msgs.msg, on the topic /turtle1/cmd_vel, with a timer of 0.1 seconds.
@hint radius = linear.x ÷ angular.z. For a radius of 2, angular.z is half of linear.x.
@hint self.declare_parameter('speed', 1.0) in __init__, and self.get_parameter('speed').value inside the timer. Change it with ros2 param set /circle speed 2.0
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab3 --build-type ament_python --dependencies rclpy geometry_msgs
@file ~/ros2_ws/src/lab3/lab3/circle.py
```py
import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node


class Circle(Node):
    def __init__(self):
        super().__init__('circle')
        self.declare_parameter('speed', 1.0)
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.tick)

    def tick(self):
        speed = self.get_parameter('speed').value
        msg = Twist()
        msg.linear.x = speed
        msg.angular.z = speed / 2.0
        self.pub.publish(msg)


def main():
    rclpy.init()
    rclpy.spin(Circle())


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab3/setup.py after 'console_scripts': [
```py
            'circle = lab3.circle:main',
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab3 circle
@key 2 ros2 run turtlesim turtlesim_node
@solve wait 14000
@key 3 ros2 param set /circle speed 2.0
@solve wait 4000

@debrief
**Which fields of Twist does a robot on wheels use?** Two of six: `linear.x` for forward, in metres per second, and `angular.z` for turning, in radians per second. Left is positive.

**Why send the same command again and again?** A robot should stop when commands stop coming, for example because a program has crashed. Turtlesim stops after one second.

**Why is the parameter read inside the timer?** So that a change takes effect at once, while the node runs. In `__init__` it would be read only once.

**How long does one round take?** The distance is 2 π r, which is 12.6. At speed 1.0 it takes 12.6 seconds.
@end

# square

@report
Write a ROS 2 package called `lab4` in Python that lets the turtle of turtlesim drive a square.

- The node is called `square`. It sends commands to `/turtle1/cmd_vel`.
- Every side is 2 long, and every corner has 90 degrees.
- After four sides the turtle stands still, at the place where it began.

How the node knows when a side is finished is up to you: by time, or with the messages on `/turtle1/pose`.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty. Start turtlesim yourself. If a try goes wrong, `ros2 service call /reset std_srvs/srv/Empty` brings the turtle back to the middle.

@goal Your node square drives the turtle
@goal The turtle has driven four sides of 2, with four corners of 90 degrees
@goal After that it stands still
@hint By time: 2 seconds at speed 1.0 make a side of 2. 2 seconds at π/4 radians per second make a turn of 90 degrees.
@hint Do not write a loop with sleep() in it. Count the calls of a timer: with 10 calls a second, a part of 2 seconds is 20 calls.
@hint part = self.n // 20 goes 0, 1, 2 ... Even parts drive, odd parts turn, and from part 8 on the turtle gets zeros.
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab4 --build-type ament_python --dependencies rclpy geometry_msgs
@file ~/ros2_ws/src/lab4/lab4/square.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node


class Square(Node):
    def __init__(self):
        super().__init__('square')
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.tick)
        self.n = 0

    def tick(self):
        msg = Twist()
        part = self.n // 20  # each part lasts 2 seconds
        if part < 8 and part % 2 == 0:
            msg.linear.x = 1.0  # a side: 2 seconds at 1.0
        elif part < 8:
            msg.angular.z = math.pi / 4  # a corner: 2 seconds, 90 degrees
        self.pub.publish(msg)
        self.n += 1


def main():
    rclpy.init()
    rclpy.spin(Square())


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab4/setup.py after 'console_scripts': [
```py
            'square = lab4.square:main',
```
@key 2 ros2 run turtlesim turtlesim_node
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab4 square
@solve wait 19000

@debrief
**What is the weak point of driving by time?** Nobody measures anything. On a real robot the wheels slip and the battery gets weaker, so the square does not close. This is called *open loop*.

**How would you make it better?** With *closed loop*: read `/turtle1/pose`, and end a side when the distance is 2, and a corner when the angle has changed by 90 degrees.

**Why no sleep() in the program?** While a callback sleeps, the node can do nothing else. It hears no message and no Ctrl+C.

**Why are angles in radians?** All of ROS uses metres, seconds and radians. 90 degrees are π/2, about 1.57.
@end

# interface

@report
Write a service with a type of your own. It calculates the square of a number.

- The package `lab5_interfaces` defines the service type `Square`. The request has the field `number`, the response has the field `result`. Both are `float64`.
- The package `lab5`, in Python, has the node `square_server`. It offers the service `/square` with this type.

Show that it works: ask for the square of 7.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty. You need two packages: types of your own are always built with CMake.

@goal ROS knows the type lab5_interfaces/srv/Square
@goal The node square_server offers /square
@goal The answer for 7 is 49
@hint Two packages: ros2 pkg create lab5_interfaces --build-type ament_cmake, and ros2 pkg create lab5 --build-type ament_python --dependencies rclpy lab5_interfaces
@hint The file srv/Square.srv has three lines: float64 number, then ---, then float64 result.
@hint CMakeLists.txt needs find_package(rosidl_default_generators REQUIRED) and rosidl_generate_interfaces(${PROJECT_NAME} "srv/Square.srv"), both above ament_package().
@hint package.xml needs three lines: a buildtool_depend on rosidl_default_generators, an exec_depend on rosidl_default_runtime, and <member_of_group>rosidl_interface_packages</member_of_group>.
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab5_interfaces --build-type ament_cmake
@key 1 ros2 pkg create lab5 --build-type ament_python --dependencies rclpy lab5_interfaces
@file ~/ros2_ws/src/lab5_interfaces/srv/Square.srv
```
float64 number
---
float64 result
```
@file ~/ros2_ws/src/lab5_interfaces/CMakeLists.txt
```
cmake_minimum_required(VERSION 3.20)
project(lab5_interfaces)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/Square.srv"
)

ament_package()
```
@file ~/ros2_ws/src/lab5_interfaces/package.xml
```xml
<?xml version="1.0"?>
<package format="3">
  <name>lab5_interfaces</name>
  <version>0.0.0</version>
  <description>Types for lab 5</description>
  <maintainer email="kit@todo.todo">kit</maintainer>
  <license>Apache-2.0</license>

  <buildtool_depend>ament_cmake</buildtool_depend>
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>

  <export>
    <build_type>ament_cmake</build_type>
  </export>
</package>
```
@file ~/ros2_ws/src/lab5/lab5/square_server.py
```py
import rclpy
from lab5_interfaces.srv import Square
from rclpy.node import Node


class SquareServer(Node):
    def __init__(self):
        super().__init__('square_server')
        self.create_service(Square, 'square', self.on_square)

    def on_square(self, request, response):
        response.result = request.number ** 2
        return response


def main():
    rclpy.init()
    rclpy.spin(SquareServer())


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab5/setup.py after 'console_scripts': [
```py
            'square_server = lab5.square_server:main',
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab5 square_server
@key 2 source ~/ros2_ws/install/setup.bash
@key 2 ros2 service call /square lab5_interfaces/srv/Square "{number: 7.0}"

@debrief
**What do the three dashes mean?** Above them is the request, below them is the response. An `.msg` file has no dashes, and an `.action` file has two rows of them: goal, result, feedback.

**Why a second package with CMake?** The definition is turned into code for Python and C++, and CMake does that work. Your nodes can stay in a Python package.

**Why does the other terminal not know the type?** It was opened before the build. `source install/setup.bash` again, in every terminal that uses it.

**When do you write a type of your own?** Only if nothing fits. `std_msgs`, `geometry_msgs`, `sensor_msgs` and `example_interfaces` have most of what you need, and every tool knows them.
@end

# launch

@report
Write a ROS 2 package called `lab6` with a launch file. One command starts everything: `ros2 launch lab6 twins.launch.py`

- a turtlesim in the namespace `left`
- a second turtlesim in the namespace `right`
- the program `mimic` from the package `turtlesim`. It lets one turtle copy another one: it reads the topic `/input/pose` and sends to `/output/cmd_vel`. Give these two topics the right names, so that the turtle on the right copies the turtle on the left.

Then drive the left turtle, and show that the right one does the same.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty. You write no node in this task, only the launch file, and one line in `setup.py`.

@goal ros2 launch lab6 twins.launch.py starts all three programs
@goal mimic is connected to both turtles
@goal The left turtle drives, and the right one copies it
@hint The package: ros2 pkg create lab6 --build-type ament_python. The launch file belongs in a folder called launch, inside the package.
@hint The function has to be called generate_launch_description, and returns LaunchDescription([...]) with three Node(...) in it.
@hint Node(package='turtlesim', executable='turtlesim_node', namespace='left')
@hint remappings=[('/input/pose', '/left/turtle1/pose'), ('/output/cmd_vel', '/right/turtle1/cmd_vel')]
@hint setup.py needs from glob import glob at the top, and in data_files: ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab6 --build-type ament_python
@file ~/ros2_ws/src/lab6/launch/twins.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node', namespace='left'),
        Node(package='turtlesim', executable='turtlesim_node', namespace='right'),
        Node(package='turtlesim', executable='mimic',
             remappings=[
                 ('/input/pose', '/left/turtle1/pose'),
                 ('/output/cmd_vel', '/right/turtle1/cmd_vel'),
             ]),
    ])
```
@add ~/ros2_ws/src/lab6/setup.py after from setuptools import find_packages, setup
```py
from glob import glob
```
@add ~/ros2_ws/src/lab6/setup.py after ('share/' + package_name, ['package.xml']),
```py
        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 launch lab6 twins.launch.py
@solve wait 1500
@key 2 ros2 topic pub -r 2 -t 6 /left/turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.5}}"
@solve wait 1500

@debrief
**Why the namespaces?** Without them, both windows would have the same node name and the same topics, and every command would move both turtles.

**What is the difference between a namespace and a remapping?** A namespace puts a name in front of everything that a node uses. A remapping changes one single name.

**Why the line in setup.py?** `ros2 launch` looks in the installed package. `data_files` copies the launch file there.

**What happens with Ctrl+C?** The launch stops, and with it every program that it has started.
@end

# base

@report
Describe a robot base with two wheels as a URDF, in the file `~/base.urdf`.

- The link `base_link` is a box: 0.4 long, 0.3 wide and 0.1 high.
- The links `left_wheel` and `right_wheel` are cylinders with a radius of 0.08 and a width of 0.04. One is on the left side of the box, one on the right side.
- Each wheel is connected to `base_link` with a joint of the type `continuous`. It turns around the axis that points to the side.

Check the file, show the robot, and turn both wheels.
@end

## Do it

The **Robot** view shows the model as soon as `robot_state_publisher` runs. On your own computer that would be RViz.

@goal robot_state_publisher shows a robot with base_link and two wheels
@goal Each wheel has a continuous joint around the y axis, one wheel on each side
@goal The wheels point in the right direction: they could roll forward
@goal Both wheels have turned
@hint In ROS, x points forward, y to the left and z up. The box is size="0.4 0.3 0.1". The left wheel is at y = +0.17, the right one at y = -0.17.
@hint A cylinder stands upright, along z. To make a wheel of it, turn the picture: <origin rpy="1.5708 0 0"/> inside <visual>.
@hint The joint: type="continuous", with <parent link="base_link"/>, <child link="left_wheel"/>, <origin xyz="0 0.17 0"/> and <axis xyz="0 1 0"/>.
@hint check_urdf base.urdf finds mistakes. ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/base.urdf)" shows it. ros2 run joint_state_publisher_gui joint_state_publisher_gui turns the wheels.
@file ~/base.urdf
```xml
<?xml version="1.0"?>
<robot name="base">
  <link name="base_link">
    <visual>
      <geometry><box size="0.4 0.3 0.1"/></geometry>
      <material name="yellow"><color rgba="1.0 0.76 0.1 1"/></material>
    </visual>
  </link>

  <link name="left_wheel">
    <visual>
      <origin rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
      <material name="dark"><color rgba="0.2 0.2 0.2 1"/></material>
    </visual>
  </link>
  <joint name="left_wheel_joint" type="continuous">
    <parent link="base_link"/>
    <child link="left_wheel"/>
    <origin xyz="0 0.17 0"/>
    <axis xyz="0 1 0"/>
  </joint>

  <link name="right_wheel">
    <visual>
      <origin rpy="1.5708 0 0"/>
      <geometry><cylinder radius="0.08" length="0.04"/></geometry>
      <material name="dark"/>
    </visual>
  </link>
  <joint name="right_wheel_joint" type="continuous">
    <parent link="base_link"/>
    <child link="right_wheel"/>
    <origin xyz="0 -0.17 0"/>
    <axis xyz="0 1 0"/>
  </joint>
</robot>
```
@key 1 check_urdf base.urdf
@key 1 ros2 run robot_state_publisher robot_state_publisher --ros-args -p robot_description:="$(cat ~/base.urdf)"
@key 2 ros2 run joint_state_publisher_gui joint_state_publisher_gui
@solve do turn

@debrief
**What is the difference between a link and a joint?** A link is a rigid part. A joint connects a parent to a child and says how the child may move.

**Which types of joints are there?** `fixed` does not move, `revolute` turns between two limits, `continuous` turns without an end, `prismatic` slides. There are also `floating` and `planar`.

**What does robot_state_publisher do?** It takes the model and the angles from `/joint_states`, and publishes where every part is, as frames in tf2.

**What is missing for a simulation?** `<collision>` shapes for touching, and `<inertial>` with the mass. `<visual>` is only the picture.
@end

# fibonacci

@report
Write a ROS 2 package called `lab7` in Python with an action server.

- The node `fibonacci_server` offers the action `/fibonacci`. Its type is `example_interfaces/action/Fibonacci`.
- The goal has the field `order`. For the order 6, the result is `0, 1, 1, 2, 3, 5, 8`: every number is the sum of the two before it.
- After every new number, the server sends the numbers so far as feedback, and waits half a second.

Show it with `ros2 action send_goal`, with the feedback visible.
@end

## Do it

The workspace `~/ros2_ws` is there, and it is empty.

@goal The node fibonacci_server offers the action /fibonacci
@goal Feedback arrives while it works
@goal The result for the order 6 is right
@hint The package: ros2 pkg create lab7 --build-type ament_python --dependencies rclpy example_interfaces
@hint from rclpy.action import ActionServer, then self.server = ActionServer(self, Fibonacci, 'fibonacci', self.work)
@hint work(self, goal) gets the goal. The number is in goal.request.order. goal.publish_feedback(feedback) sends the news.
@hint At the end: goal.succeed(), then return Fibonacci.Result(sequence=numbers).
@key 1 cd ~/ros2_ws/src
@key 1 ros2 pkg create lab7 --build-type ament_python --dependencies rclpy example_interfaces
@file ~/ros2_ws/src/lab7/lab7/fibonacci_server.py
```py
import time

import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer
from rclpy.node import Node


class FibonacciServer(Node):
    def __init__(self):
        super().__init__('fibonacci_server')
        self.server = ActionServer(self, Fibonacci, 'fibonacci', self.work)

    def work(self, goal):
        numbers = [0, 1]
        while len(numbers) <= goal.request.order:
            numbers.append(numbers[-1] + numbers[-2])
            goal.publish_feedback(Fibonacci.Feedback(sequence=numbers))
            time.sleep(0.5)
        goal.succeed()
        return Fibonacci.Result(sequence=numbers)


def main():
    rclpy.init()
    rclpy.spin(FibonacciServer())


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/lab7/setup.py after 'console_scripts': [
```py
            'fibonacci_server = lab7.fibonacci_server:main',
```
@key 1 cd ~/ros2_ws
@key 1 colcon build
@key 1 source install/setup.bash
@key 1 ros2 run lab7 fibonacci_server
@key 2 ros2 action send_goal /fibonacci example_interfaces/action/Fibonacci "{order: 6}" --feedback
@solve wait 4500

@debrief
**Which three parts does an action have?** The goal at the start, feedback on the way, and one result at the end. The goal can also be cancelled.

**Why not a service?** A service gives no sign of life until it is finished, and it cannot be cancelled. Actions are for work that takes longer than a moment.

**What is the problem with time.sleep() here?** While the only thread sleeps, the node hears nothing, not even "cancel". A server that can be cancelled needs a second thread: a `MultiThreadedExecutor`.

**Where are actions used on real robots?** For driving to a goal with Nav2, for moving an arm with MoveIt, and for charging or docking.
@end
