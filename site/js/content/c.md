# c1

Until now you ran programs other people wrote. To run your own, ROS needs to know where they are. That takes a **workspace** and a **package**, and one habit that saves hours.

## Tell the terminal where ROS is

This computer is freshly installed. Try any ros2 command in terminal 1 and you will see that it does not exist. The program is on the disk, but this terminal has not been told.

A **setup file** tells it. Reading it into the terminal is called *sourcing*.

@do Source ROS 2 in terminal 1, then run any ros2 command.
@run 1 ros2 node list
@run 1 source /opt/ros/lyrical/setup.bash
@run 1 ros2 node list
@deep
Sourcing changes the terminal's *environment variables*, such as `PATH`, which lists the folders with programs. See for yourself with `env | grep ROS`. The change only lives in this one terminal, which is why ROS keeps "disappearing" when you open a new one.
@end

## Do it for every terminal

Each new terminal reads the file `.bashrc` in your home folder. Add the line there once and you never have to think about it again.

`>>` adds a line to the end of a file. A single `>` would replace the whole file.

@do Add the line to ~/.bashrc, open a new terminal with the + button, and run a ros2 command in it.
@run 1 echo "source /opt/ros/lyrical/setup.bash" >> ~/.bashrc
@solve open 2
@solve run 2 ros2 node list

## Make a workspace

A workspace is just a folder with a folder called `src` in it. Your packages go into `src`.

@do Create the workspace and go into its src folder.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src

## Make a package

`ros2 pkg create` writes all the files a package needs.

- `--build-type ament_python` means it holds Python code
- `--node-name hello` adds a first small program

@do Create a package called kit_py inside src.
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name hello kit_py

## Find your way around

Open the **Code** view and look at the new package. `package.xml` says who made it and what it needs. The inner folder `kit_py` holds your code. `setup.py` says how to install it.

@ask You add a second program to the package. Which file has to know about it, so that ros2 run can find it?
- package.xml
+ setup.py, in the list console_scripts
- setup.cfg
- resource/kit_py
@why console_scripts connects a program name to a function: 'hello = kit_py.hello:main' means "hello runs main() in kit_py/hello.py". Forgetting this line is the usual reason for "No executable found".

## Build it

`colcon` builds every package in a workspace. Always run it from the top folder, never from inside `src`.

@do Go to ~/ros2_ws and build.
@key 1 cd ~/ros2_ws
@key 1 colcon build
@hint cd ~/ros2_ws first, then colcon build.
@hint If you already built inside src, delete the folders build, install and log there and build again from ~/ros2_ws.
@deep
colcon makes three folders. `build` is scratch space. `log` keeps the output. `install` is the result: a copy of your code arranged the way ROS expects it. You run what is in `install`, not what is in `src`. Remember that sentence, it explains half of all "my change does nothing" problems.
@end

## Run it

Your package is installed, but this terminal does not know about your workspace yet. It is the same story as at the start: source it.

@do Source your workspace and run the hello program from kit_py.
@key 1 source ~/ros2_ws/install/setup.bash
@key 1 ros2 run kit_py hello
@hint The setup file of your workspace is ~/ros2_ws/install/setup.bash
@deep
Sourcing the workspace puts it *on top of* the system installation. It is called an overlay. If both have a package with the same name, yours wins. That is how you can fix a bug in someone else's package without touching the original.
@end

@recap
- Source `/opt/ros/lyrical/setup.bash` in every terminal, best done in `~/.bashrc`
- Packages live in `~/ros2_ws/src`, and you build from `~/ros2_ws`
- After building, source `~/ros2_ws/install/setup.bash`
- New programs must be listed in `setup.py`
@end

# c2

Time to write a node. It will be a beacon: twice a second it tells everyone that Kit is here. The file is open in the **Code** view, with two lines missing.

## Read the skeleton

Nearly every ROS 2 node in Python has this shape. A class that builds on `Node`, a constructor that sets things up, and short functions that ROS calls when something happens. Those are **callbacks**.

`rclpy.spin(node)` hands control to ROS. From then on, your callbacks run when they are due.

@ask Nothing in the file calls the function tick(). Who does?
- rclpy.init()
- The for loop in main()
+ The timer, every 0.5 seconds, while spin() is running
- Python runs every function once
@why create_timer(0.5, self.tick) asks ROS to call tick twice a second. Without spin() nothing would ever happen: the program would reach its end and stop.

## Write the missing lines

Two things are missing:

1. In `__init__`, create a publisher. It needs the message type, the topic name, and how many messages to keep in the queue:

```py
self.pub = self.create_publisher(String, 'beacon', 10)
```

2. In `tick`, publish the message:

```py
self.pub.publish(msg)
```

@do Add both lines to beacon.py where the comments are.
@hint Mind the spaces at the start of the line: 8 spaces, like the lines around it.
@file ~/ros2_ws/src/kit_py/kit_py/beacon.py
```py
import rclpy
from rclpy.node import Node
from std_msgs.msg import String


class Beacon(Node):
    def __init__(self):
        super().__init__('beacon')
        self.pub = self.create_publisher(String, 'beacon', 10)
        self.timer = self.create_timer(0.5, self.tick)
        self.count = 0

    def tick(self):
        msg = String()
        msg.data = f'Kit is here {self.count}'
        self.pub.publish(msg)
        self.get_logger().info(msg.data)
        self.count += 1


def main():
    rclpy.init()
    node = Beacon()
    rclpy.spin(node)


if __name__ == '__main__':
    main()
```

## Announce the program

ROS cannot find your node until `setup.py` lists it. Open `setup.py` and add a line next to `hello`:

```py
'beacon = kit_py.beacon:main',
```

@do Add beacon to console_scripts in setup.py.
@solve sub ~/ros2_ws/src/kit_py/setup.py 'hello = kit_py.hello:main', => 'hello = kit_py.hello:main',\n            'beacon = kit_py.beacon:main',
@hint Keep the quotes and the comma at the end.
@file ~/ros2_ws/src/kit_py/setup.py
```py
from glob import glob

from setuptools import find_packages, setup

package_name = 'kit_py'

setup(
    name=package_name,
    version='0.0.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='kit',
    maintainer_email='kit@todo.todo',
    description='Nodes for Kit',
    license='Apache-2.0',
    entry_points={
        'console_scripts': [
            'hello = kit_py.hello:main',
            'beacon = kit_py.beacon:main',
        ],
    },
)
```

## Build and run

The terminals here are already in your workspace and source it when they open.

@do Build the workspace and run your beacon in terminal 1.
@run 1 colcon build
@run 1 ros2 run kit_py beacon
@hint If Python complains, read the last line of the error first. It names the problem. Then go up to the lowest line with your own file: there it happened. The lines from /opt/ros between them are not your mistake.
@deep
Watch the Code view while it runs. The lines of `tick` light up each time the timer fires. Between two ticks your program does nothing at all. That is normal: a good node sleeps until something happens.
@end

## Check it from outside

Your node now looks like any other. Every tool you know works on it.

@do In terminal 2, measure how often /beacon is published.
@key 2 ros2 topic hz /beacon
@solve wait 2600
@hint You used this in {{a3}}: ros2 topic hz

## Change it

Make the beacon faster: five times a second. Change the timer, then build and start it again.

> To avoid building after every small change, use `colcon build --symlink-install`. It installs links to your files instead of copies. After the first build with links, source the workspace once more in each open terminal. Otherwise Python still looks for the copies, and says *No package metadata was found*.

@do Make /beacon run at 5 Hz.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_py/kit_py/beacon.py create_timer(0.5, => create_timer(0.2,
@key 1 colcon build --symlink-install
@key 1 source install/setup.bash
@key 1 ros2 run kit_py beacon
@solve wait 1500
@hint Five times a second is every 0.2 seconds.
@hint Stop the old node with Ctrl+C, build, then run it again. A running node never picks up changes.

## End it quietly

Ctrl+C stops the node, but with a long message. Its last line is `KeyboardInterrupt`, and that is only Python's word for Ctrl+C. Most programs catch it. So you find these lines in almost every example:

```py
def main():
    rclpy.init()
    node = Beacon()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
```

`except KeyboardInterrupt` says what happens after Ctrl+C: nothing. The lines below `finally` run in every case, also after an error.

@do Write main() in this way and start the beacon again. Then stop it with Ctrl+C. It has to end without an error message.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_py/kit_py/beacon.py     rclpy.spin(node) =>     try:\n        rclpy.spin(node)\n    except KeyboardInterrupt:\n        pass\n    finally:\n        node.destroy_node()\n        rclpy.try_shutdown()
@key 1 ros2 run kit_py beacon
@solve wait 1200
@solve stop 1
@solve wait 400
@hint You do not have to build this time, because of the links. Starting it again is enough.
@deep
**Why `try_shutdown()` and not `shutdown()`?** Ctrl+C has already closed ROS at that point. Lyrical does not mind if you close it again. Jazzy and Humble stop with the error "rcl_shutdown already called". `try_shutdown()` works in every version.

**Do you need all this?** Not for the work itself. A node that ends with `KeyboardInterrupt` has done nothing wrong. The programs in this course leave these lines out, so that you see more of what matters. In an exam or in your own project, write them.
@end

@recap
- A node is a class: set things up in `__init__`, react in callbacks
- `create_publisher(type, topic, 10)` and `publish(msg)`
- `create_timer(seconds, callback)` for anything regular
- `try`, `except KeyboardInterrupt` and `rclpy.try_shutdown()` end it quietly
- Edit, build, restart: in that order, every time
@end

# c3

A node that only talks is half a node. This one listens to where the turtle is and raises an alarm when it gets close to a wall.

## How listening works

You tell ROS which topic you want and which function to call. ROS then calls it with every message that arrives:

```py
self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
```

There is no loop and no waiting in your code.

@ask Why does the subscription get self.on_pose, and not self.on_pose()?
- Both work the same
+ You hand over the function itself, so that ROS can call it later
- The brackets are added automatically
- Because it has no arguments
@why With brackets you would call it right now, once, and hand over its result. Those two characters have cost many beginners an evening.

## Write the callback

The file `guard.py` has the parts. Finish it:

1. Subscribe to `/turtle1/pose`
2. In `on_pose`, set `near` to true when the turtle is less than 1.0 from any wall. The window goes from 0 to 11.09 in both directions.
3. Publish `near` on `/near_wall`

@do Finish guard.py.
@hint near is true if x or y is below 1.0, or above 10.09.
@hint In Python: near = min(msg.x, msg.y) < 1.0 or max(msg.x, msg.y) > 10.09
@file ~/ros2_ws/src/kit_py/kit_py/guard.py
```py
import rclpy
from rclpy.node import Node
from std_msgs.msg import Bool
from turtlesim_msgs.msg import Pose

SIZE = 11.09


class Guard(Node):
    def __init__(self):
        super().__init__('guard')
        self.pub = self.create_publisher(Bool, '/near_wall', 10)
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.was_near = False

    def on_pose(self, msg):
        near = min(msg.x, msg.y) < 1.0 or max(msg.x, msg.y) > SIZE - 1.0
        self.pub.publish(Bool(data=near))
        if near and not self.was_near:
            self.get_logger().warning(f'Close to a wall at {msg.x:.1f}, {msg.y:.1f}')
        self.was_near = near


def main():
    rclpy.init()
    rclpy.spin(Guard())


if __name__ == '__main__':
    main()
```

## Run it

`setup.py` already lists this program. A turtlesim is running in the background.

@do Build, then run the guard in terminal 1.
@run 1 colcon build --symlink-install
@run 1 ros2 run kit_py guard

## Test it

Trust nothing you have not seen fail. Drive the turtle to a wall and check that the alarm goes on. Then drive back and check that it goes off.

@do Make /near_wall become true, then false again.
@key 2 ros2 topic pub -r 2 -t 6 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}}"
@key 2 ros2 topic pub -r 2 -t 6 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: -2.0}}"
@solve wait 1500
@hint Drive with ros2 topic pub, or with turtle_teleop_key in terminal 2.
@hint A negative linear.x drives backwards.

## Keep callbacks short

@ask on_pose is called 62 times a second. What happens if it takes a full second to run?
- ROS starts a second copy in parallel
- The turtle slows down
+ Most poses are lost, because the queue only keeps the newest 10
- Nothing changes
@why While one callback runs, the others wait. Messages pile up in the queue, and when it is full the oldest are dropped. So: no long loops and no sleeping inside a callback. {{e3}} shows what to do when you need to.
@deep
The 10 in `create_subscription(..., 10)` is that queue. A larger number does not make a slow node faster. It only makes it react to older news. For sensors, a small queue is usually better.
@end

@recap
- `create_subscription(type, topic, callback, 10)`, without brackets after the callback
- ROS calls the callback once per message
- Test both directions: the alarm on, and the alarm off
- Keep callbacks short, or messages get lost
@end

# c4

Sending a command and hoping is not control. Control means: look where you are, compare it with where you want to be, correct, and repeat. That loop is inside every robot.

## The geometry

The turtle is at `(x, y)` and faces `theta`. The goal is at `(gx, gy)`. Two numbers matter:

```py
distance = math.hypot(gx - x, gy - y)
heading  = math.atan2(gy - y, gx - x)
```

The error in direction is `heading - theta`. It can be off by a full turn, so bring it back between -π and π:

```py
error = math.atan2(math.sin(e), math.cos(e))
```

@ask The turtle faces 3.0 rad and the goal is at -3.0 rad. Without the correction the error is -6.0. What would the turtle do?
- Nothing, the error is too large
- Drive straight on
+ Turn almost a full circle, instead of a small step the other way
- Report an error
@why The two directions are only 0.28 rad apart. Angles that wrap around are behind a surprising share of robot bugs, so normalise every difference between two angles.

## Write the controller

Make the correction proportional to the error: far away means fast, almost there means slow.

```py
cmd.linear.x  = kp * distance
cmd.angular.z = 4.0 * error
```

Open `go_to.py` and finish `step()`. It runs ten times a second. Stop when the turtle is closer than 0.1.

@do Finish step() in go_to.py.
@hint If the goal is behind the turtle, driving forward makes it worse. Drive slower while the error is large: multiply the speed by max(0, cos(error)).
@file ~/ros2_ws/src/kit_py/kit_py/go_to.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from turtlesim_msgs.msg import Pose


class GoTo(Node):
    def __init__(self):
        super().__init__('go_to')
        self.declare_parameter('goal_x', 9.0)
        self.declare_parameter('goal_y', 9.0)
        self.declare_parameter('kp', 1.0)
        self.pose = None
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.step)

    def on_pose(self, msg):
        self.pose = msg

    def step(self):
        if self.pose is None:
            return
        gx = self.get_parameter('goal_x').value
        gy = self.get_parameter('goal_y').value
        kp = self.get_parameter('kp').value
        dx = gx - self.pose.x
        dy = gy - self.pose.y

        distance = math.hypot(dx, dy)
        e = math.atan2(dy, dx) - self.pose.theta
        error = math.atan2(math.sin(e), math.cos(e))

        cmd = Twist()
        if distance > 0.1:
            cmd.linear.x = min(3.0, kp * distance) * max(0.0, math.cos(error))
            cmd.angular.z = 4.0 * error
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(GoTo())


if __name__ == '__main__':
    main()
```

## Reach the goal

@do Build and run go_to. The turtle must reach (9, 9) and stay there.
@run 1 colcon build --symlink-install
@run 1 ros2 run kit_py go_to
@solve wait 6000

## Move the goal

The goal is a parameter, so you can move it while the node runs. Your code reads it on every step, and the turtle turns to follow.

@do Without stopping the node, send the turtle to (2, 8).
@key 2 ros2 param set /go_to goal_x 2.0
@key 2 ros2 param set /go_to goal_y 8.0
@solve wait 7000
@hint Use ros2 param set. The values are doubles, so write 2.0 and not 2.

## Turn the gain up

`kp` decides how hard the turtle reacts. Open the **Plot** view and add the pose's `linear_velocity`. Then try different gains and give it a new goal each time.

@do Set kp to 3.0 or more and send the turtle to (9, 2).
@key 2 ros2 param set /go_to kp 3.0
@key 2 ros2 param set /go_to goal_x 9.0
@key 2 ros2 param set /go_to goal_y 2.0
@solve wait 7000

## Know the limit

@ask What usually happens on a real robot when you keep turning the gain up?
- It gets more precise without limit
- Nothing, motors have a maximum
+ It overshoots, swings back and starts to oscillate
- The computer gets slower
@why Real robots react late: motors need time to speed up and sensor data is a little old. With a high gain the robot corrects for an error that is already gone. The simple cure is a lower gain. The better one adds a term for how fast the error changes, which is the D in PID.
@deep
This controller is only the P in PID. It works here because the turtle obeys at once. Look at Nav2's controllers in track 9: they solve the same problem with a path instead of a single point, and limits on speed and acceleration.
@end

@recap
- Measure, compare, correct, repeat: that is a control loop
- Normalise every angle difference with `atan2(sin(e), cos(e))`
- Reading parameters inside the loop lets you tune while it runs
- More gain reacts faster, until it starts to oscillate
@end

# c5

`Twist` and `Pose` were designed by others. When nothing fits, define your own. You will make a service called DriveTo, so that anyone can send the turtle somewhere and get an answer.

## Write the definition

Interfaces live in a package of their own. It is already there: `kit_interfaces`. A service file has the request, three dashes, and the response. Types come first, then names.

@do Create srv/DriveTo.srv in kit_interfaces. The request is float64 x and float64 y. The response is bool accepted and string message.
@key 1 mkdir -p ~/ros2_ws/src/kit_interfaces/srv && nano ~/ros2_ws/src/kit_interfaces/srv/DriveTo.srv
@file ~/ros2_ws/src/kit_interfaces/srv/DriveTo.srv
```
float64 x
float64 y
---
bool accepted
string message
```
@hint Make the folder with mkdir, open the file with nano, then write the five lines in the Code view.
@hint The file name matters: DriveTo.srv, with capital D and T.

## Tell the build about it

Interface packages are built with CMake, because the definition is turned into code for C++, Python and others. Three lines in `CMakeLists.txt` do it:

```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/DriveTo.srv"
)
```

They go after `find_package(ament_cmake REQUIRED)` and before `ament_package()`. The `package.xml` is already prepared.

@do Add the lines to CMakeLists.txt and build only kit_interfaces.
@file ~/ros2_ws/src/kit_interfaces/CMakeLists.txt
```
cmake_minimum_required(VERSION 3.20)
project(kit_interfaces)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/DriveTo.srv"
)

ament_package()
```
@key 1 colcon build --packages-select kit_interfaces
@hint Build one package with: colcon build --packages-select kit_interfaces
@deep
`package.xml` needs one unusual line, `<member_of_group>rosidl_interface_packages</member_of_group>`. Without it the build stops with a clear message. Have a look at the file: it lists what is needed to *generate* the code and what is needed to *run* it.

A field can have a type of another package, for example `geometry_msgs/Point goal`. Then `CMakeLists.txt` also needs `find_package(geometry_msgs REQUIRED)`, and `DEPENDENCIES geometry_msgs` as the last line inside `rosidl_generate_interfaces`. [Messages and types](#concepts/messages) shows every file.
@end

## Check that ROS knows it

@do Source the workspace again and show your own service type.
@key 1 source install/setup.bash
@key 1 ros2 interface show kit_interfaces/srv/DriveTo
@hint A new package is only visible after sourcing: source install/setup.bash

## Offer the service

`driver.py` holds the controller from the last level. Add the service:

1. Import it: `from kit_interfaces.srv import DriveTo`
2. In `__init__`: `self.create_service(DriveTo, 'drive_to', self.on_drive_to)`
3. Write `on_drive_to(self, request, response)`. If the goal is inside the window (0 to 11.09), store it in `self.goal` and accept. If not, refuse and say why. **Return the response** at the end.

@do Finish driver.py.
@hint The callback gets an empty response. Fill in response.accepted and response.message, then return response.
@file ~/ros2_ws/src/kit_py/kit_py/driver.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from kit_interfaces.srv import DriveTo
from rclpy.node import Node
from turtlesim_msgs.msg import Pose


class Driver(Node):
    def __init__(self):
        super().__init__('driver')
        self.pose = None
        self.goal = None
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.pub = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.create_service(DriveTo, 'drive_to', self.on_drive_to)
        self.create_timer(0.1, self.step)

    def on_drive_to(self, request, response):
        inside = 0.0 <= request.x <= 11.09 and 0.0 <= request.y <= 11.09
        if inside:
            self.goal = (request.x, request.y)
            response.message = f'Driving to {request.x:.1f}, {request.y:.1f}'
        else:
            response.message = 'That is outside the window'
        response.accepted = inside
        return response

    def on_pose(self, msg):
        self.pose = msg

    def step(self):
        if self.pose is None or self.goal is None:
            return
        dx, dy = self.goal[0] - self.pose.x, self.goal[1] - self.pose.y
        distance = math.hypot(dx, dy)
        e = math.atan2(dy, dx) - self.pose.theta
        error = math.atan2(math.sin(e), math.cos(e))
        cmd = Twist()
        if distance > 0.1:
            cmd.linear.x = min(3.0, 1.5 * distance) * max(0.0, math.cos(error))
            cmd.angular.z = 4.0 * error
        else:
            self.goal = None
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Driver())


if __name__ == '__main__':
    main()
```

## Use it

@do Build, run driver in terminal 1, and send the turtle to (2, 2) with a service call from terminal 2.
@key 1 colcon build --symlink-install
@key 1 ros2 run kit_py driver
@key 2 source install/setup.bash
@key 2 ros2 service call /drive_to kit_interfaces/srv/DriveTo "{x: 2.0, y: 2.0}"
@solve wait 6000
@hint Terminal 2 was opened before you built kit_interfaces. Source the workspace there too.

## Try to break it

@do Ask for a place outside the window and check that the driver refuses.
@key 2 ros2 service call /drive_to kit_interfaces/srv/DriveTo "{x: 50.0, y: 2.0}"

## Ask from a program

`ros2 service call` is for people. A program asks with a **client**, and the four steps are always the same:

```py
client = node.create_client(DriveTo, '/drive_to')
client.wait_for_service()
future = client.call_async(request)
rclpy.spin_until_future_complete(node, future)
```

The question goes out at once, but the answer comes later. Until then, `future` is like an empty box. `spin_until_future_complete` lets ROS work until the answer is in the box, and `future.result()` takes it out.

The place comes from the terminal. After `ros2 run kit_py send_turtle 8 3`, the list `sys.argv` holds the name of the program, then `'8'` and `'3'`. They are text, so `float(sys.argv[1])` makes a number of the first one.

@do Finish send_turtle.py: make the client, fill in the request, send it, and log the answer.
@hint The request is an object, too: request = DriveTo.Request(). Then set request.x and request.y.
@hint The four lines from the text above fit as they are. The answer has the fields of your .srv file: future.result().message.
@file ~/ros2_ws/src/kit_py/kit_py/send_turtle.py
```py
import sys

import rclpy
from kit_interfaces.srv import DriveTo


def main():
    rclpy.init()
    node = rclpy.create_node('send_turtle')
    client = node.create_client(DriveTo, '/drive_to')
    client.wait_for_service()

    request = DriveTo.Request()
    request.x = float(sys.argv[1])
    request.y = float(sys.argv[2])
    future = client.call_async(request)
    rclpy.spin_until_future_complete(node, future)

    node.get_logger().info(future.result().message)


if __name__ == '__main__':
    main()
```
@deep
**This program may wait,** because it has nothing else to do. Inside a callback, the same line stops the whole node: {{e3}} shows why, and what helps.

**What if the server is not running?** `wait_for_service()` waits forever and says nothing. With `client.wait_for_service(timeout_sec=1.0)` it gives up after a second and returns `False`. So good programs wait in a loop, and write a line each time.
@end

## Send the turtle with it

A new program needs its line in `setup.py`, and then a build. `driver` can go on running in terminal 1.

@do List send_turtle in setup.py and build. Then send the turtle to (8, 3) with your own program.
@add ~/ros2_ws/src/kit_py/setup.py after 'driver = kit_py.driver:main',
```
            'send_turtle = kit_py.send_turtle:main',
```
@key 2 colcon build --symlink-install
@key 2 source install/setup.bash
@key 2 ros2 run kit_py send_turtle 8 3
@solve wait 6000
@hint Does it say "No executable found"? Then the line in setup.py is missing, or you have not built since you added it.
@hint Does nothing happen? Then driver is not running, and the client waits for it.

@recap
- Interfaces go into their own `ament_cmake` package
- `rosidl_generate_interfaces` turns `.msg`, `.srv` and `.action` files into code
- `create_service(type, name, callback)`, and the callback must return the response
- A client: `create_client`, `wait_for_service`, `call_async`, then spin until the answer is there
- Source again after building new interfaces, in every terminal that uses them
@end

# c6

Three terminals for a turtle is fine. A robot has forty programs. **Launch files** start them all with one command, with the right names and settings.

## Write a launch file

A launch file in Python has one function that returns a list of things to start. Open `launch/patrol.launch.py`. It starts the simulator. Add your `go_to` node:

```py
Node(package='kit_py', executable='go_to'),
```

@do Add the go_to node to the list.
@file ~/ros2_ws/src/kit_py/launch/patrol.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node'),
        Node(package='kit_py', executable='go_to'),
    ])
```
@deep
Launch files can also be written in XML or YAML, which is shorter for simple cases. Python is common because you can use conditions, loops and other launch files. All three do the same thing underneath.
@end

## Install it

`ros2 launch` looks in the *installed* package, so `setup.py` must copy the launch folder there. Add this line to `data_files`:

```py
('share/' + package_name + '/launch', glob('launch/*.launch.py')),
```

@do Add the line to data_files in setup.py and build.
@solve sub ~/ros2_ws/src/kit_py/setup.py ('share/' + package_name, ['package.xml']), => ('share/' + package_name, ['package.xml']),\n        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
@key 1 colcon build --symlink-install
@hint It goes inside the list, under the line with package.xml. Mind the comma at the end.
@file ~/ros2_ws/src/kit_py/setup.py
```py
from glob import glob

from setuptools import find_packages, setup

package_name = 'kit_py'

setup(
    name=package_name,
    version='0.0.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='kit',
    maintainer_email='kit@todo.todo',
    description='Nodes for Kit',
    license='Apache-2.0',
    entry_points={
        'console_scripts': [
            'hello = kit_py.hello:main',
            'go_to = kit_py.go_to:main',
        ],
    },
)
```

## Launch

@do Start everything with one command.
@run 1 ros2 launch kit_py patrol.launch.py

## Stop it all

One **Ctrl+C** stops every program the launch file started.

@do Stop the launch and check that both nodes are gone.
@solve stop 1

## Give settings

Settings belong in the launch file, not in your head. A node takes a list of parameters:

```py
Node(package='kit_py', executable='go_to',
     parameters=[{'goal_x': 3.0, 'goal_y': 3.0}]),
```

@do Launch the patrol so that the turtle drives to (3, 3) and the window has background_r set to 120.
@file ~/ros2_ws/src/kit_py/launch/patrol.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node',
             parameters=[{'background_r': 120}]),
        Node(package='kit_py', executable='go_to',
             parameters=[{'goal_x': 3.0, 'goal_y': 3.0}]),
    ])
```
@key 1 ros2 launch kit_py patrol.launch.py
@solve wait 6000
@hint Both nodes can have a parameters list. background_r is an integer, goal_x a double.

## Make it adjustable

A **launch argument** lets whoever starts it choose a value:

```py
DeclareLaunchArgument('goal_x', default_value='3.0')
...
parameters=[{'goal_x': LaunchConfiguration('goal_x')}]
```

@do Add an argument goal_x, then launch with goal_x:=8.0 so that the turtle ends near x 8.
@solve stop 1
@file ~/ros2_ws/src/kit_py/launch/patrol.launch.py
```py
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        DeclareLaunchArgument('goal_x', default_value='3.0'),
        Node(package='turtlesim', executable='turtlesim_node',
             parameters=[{'background_r': 120}]),
        Node(package='kit_py', executable='go_to',
             parameters=[{'goal_x': LaunchConfiguration('goal_x'), 'goal_y': 3.0}]),
    ])
```
@key 1 ros2 launch kit_py patrol.launch.py goal_x:=8.0
@solve wait 6000
@hint You need two more imports: DeclareLaunchArgument from launch.actions, LaunchConfiguration from launch.substitutions.
@hint Pass the value with := and no spaces.

## Settings from a file

A real node has twenty settings, and people change them often. They go into a YAML file, usually in a folder `config` in the package:

```yaml
go_to:
  ros__parameters:
    goal_x: 5.0
    goal_y: 9.0
```

The first line is the name of the node, and the second line is always `ros__parameters`. Then two things are left to do. The folder has to be installed, with one more line in `setup.py`:

```py
('share/' + package_name + '/config', glob('config/*.yaml')),
```

And the launch file has to find the installed file:

```py
share = get_package_share_directory('kit_py')
settings = os.path.join(share, 'config', 'patrol.yaml')
```

Now the node gets the file and no numbers: `parameters=[settings]`.

@do Write config/patrol.yaml, install it, and give it to go_to in the launch file. The turtle has to end at (5, 9).
@solve stop 1
@file ~/ros2_ws/src/kit_py/config/patrol.yaml
```yaml
go_to:
  ros__parameters:
    goal_x: 5.0
    goal_y: 9.0
```
@add ~/ros2_ws/src/kit_py/setup.py after ('share/' + package_name, ['package.xml']),
```
        ('share/' + package_name + '/config', glob('config/*.yaml')),
```
@file ~/ros2_ws/src/kit_py/launch/patrol.launch.py
```py
import os

from ament_index_python.packages import get_package_share_directory
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    share = get_package_share_directory('kit_py')
    settings = os.path.join(share, 'config', 'patrol.yaml')
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node',
             parameters=[{'background_r': 120}]),
        Node(package='kit_py', executable='go_to', parameters=[settings]),
    ])
```
@key 1 colcon build --symlink-install
@key 1 ros2 launch kit_py patrol.launch.py
@solve wait 6000
@hint In the Code view, "New file" also makes the folder: write ~/ros2_ws/src/kit_py/config/patrol.yaml.
@hint Two imports are new: os, and get_package_share_directory from ament_index_python.packages.
@hint Does the turtle go somewhere else? Then the first line of the file is not the name of the node. ROS ignores such a file without a word.
@deep
**Why not the path in `src`?** It works on your computer, and nowhere else. `get_package_share_directory` finds the file wherever the package is installed.

**Several nodes, one file.** Write one block for each node. `/**:` in the place of a name means every node.

**A file and single values.** In `parameters=[settings, {'kp': 2.0}]`, the later one wins.
@end

@recap
- A launch file returns a `LaunchDescription` with a list of actions
- It must be installed through `data_files` in `setup.py`, and so must every YAML file
- `parameters=[{...}]` sets parameters, `namespace=` and `remappings=` work too
- `DeclareLaunchArgument` and `name:=value` make it adjustable
- `get_package_share_directory` finds the settings wherever the package is installed
@end

# c7

@report
**Wanted: a night patrol.** The night guard is retiring. Build a package called `patrol` that takes over.

- One command starts everything: `ros2 launch patrol night.launch.py`. It opens turtlesim and starts your node.
- The turtle visits four corners in this order, forever: (2, 2), (9, 2), (9, 9), (2, 9).
- After each full round your node publishes the number of rounds so far on `/laps`, as `std_msgs/msg/Int32`.
- A parameter `speed` on your node, a double, sets the top speed and can be changed while the patrol runs.
@end

## Build it from nothing

There is no skeleton this time. Your old package `kit_py` is still in the workspace, with a controller you can borrow from. Terminals open in `~/ros2_ws`.

A good order: create the package, get the node to drive to one corner, then all four, then count, then the launch file. Run it after every step.

@goal ros2 launch patrol night.launch.py starts turtlesim and your node
@goal The turtle visits the four corners in order
@goal /laps counts finished rounds
@goal Changing speed while it runs changes the pace
@hint Create it with: cd src && ros2 pkg create --build-type ament_python --license Apache-2.0 patrol
@hint Keep a list of corners and an index. When the turtle is closer than 0.3 to the current corner, move the index on. When it wraps around to 0, a round is finished.
@hint Read the speed parameter inside your control step, not only in __init__, so that changes take effect at once.
@hint Three things in setup.py: the program in console_scripts, the launch folder in data_files, and from glob import glob at the top.
@key 1 cd src
@key 1 ros2 pkg create --build-type ament_python --license Apache-2.0 patrol
@file ~/ros2_ws/src/patrol/patrol/night.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from std_msgs.msg import Int32
from turtlesim_msgs.msg import Pose

CORNERS = [(2.0, 2.0), (9.0, 2.0), (9.0, 9.0), (2.0, 9.0)]


class Patrol(Node):
    def __init__(self):
        super().__init__('patrol')
        self.declare_parameter('speed', 2.0)
        self.pose = None
        self.at = 0
        self.laps = 0
        self.create_subscription(Pose, '/turtle1/pose', self.on_pose, 10)
        self.cmd = self.create_publisher(Twist, '/turtle1/cmd_vel', 10)
        self.lap_pub = self.create_publisher(Int32, '/laps', 10)
        self.create_timer(0.05, self.step)

    def on_pose(self, msg):
        self.pose = msg

    def step(self):
        if self.pose is None:
            return
        gx, gy = CORNERS[self.at]
        dx, dy = gx - self.pose.x, gy - self.pose.y
        distance = math.hypot(dx, dy)
        if distance < 0.25:
            self.at = (self.at + 1) % len(CORNERS)
            if self.at == 0:
                self.laps += 1
                self.lap_pub.publish(Int32(data=self.laps))
                self.get_logger().info(f'Round {self.laps} finished')
            return
        e = math.atan2(dy, dx) - self.pose.theta
        error = math.atan2(math.sin(e), math.cos(e))
        speed = self.get_parameter('speed').value
        cmd = Twist()
        cmd.linear.x = min(speed, 2.0 * distance) * max(0.0, math.cos(error))
        cmd.angular.z = 5.0 * error
        self.cmd.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Patrol())
```
@file ~/ros2_ws/src/patrol/launch/night.launch.py
```py
from launch import LaunchDescription
from launch_ros.actions import Node


def generate_launch_description():
    return LaunchDescription([
        Node(package='turtlesim', executable='turtlesim_node'),
        Node(package='patrol', executable='night', output='screen',
             parameters=[{'speed': 2.0}]),
    ])
```
@file ~/ros2_ws/src/patrol/setup.py
```py
from glob import glob

from setuptools import find_packages, setup

package_name = 'patrol'

setup(
    name=package_name,
    version='0.0.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
        ('share/' + package_name + '/launch', glob('launch/*.launch.py')),
    ],
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='kit',
    maintainer_email='kit@todo.todo',
    description='Night patrol',
    license='Apache-2.0',
    entry_points={
        'console_scripts': [
            'night = patrol.night:main',
        ],
    },
)
```
@key 1 cd ~/ros2_ws && colcon build --symlink-install && source install/setup.bash
@key 1 ros2 launch patrol night.launch.py
@solve wait 24000
@key 2 ros2 param set /patrol speed 4.0
@solve wait 6000

@debrief
You built a complete ROS 2 package from an empty folder: a node with a subscription, two publishers, a timer and a live parameter, plus a launch file that starts the whole system.

This is the shape of most robot software. The state (which corner is next) lives in the class. Callbacks are short. Settings are parameters. One command starts it all.

Two things worth keeping: move on to the next corner when you are *close enough*, because an exact position is never reached. And read parameters where you use them, so the robot can be tuned while it works.
@end
