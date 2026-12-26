# e1

The lidar sends. Your node listens. Both have the right topic and the right type, and still nothing arrives. Welcome to **Quality of Service**, the most common silent failure in ROS 2.

## Run into it

The lidar driver is running. The package `kit_py` has a node called `nearest` that prints the distance to the closest obstacle.

@do Run nearest in terminal 1 and read what it says.
@run 1 ros2 run kit_py nearest
@solve wait 1500

## Compare the promises

Each publisher and each subscriber states how it wants messages delivered. `--verbose` shows both sides.

@do Look at the QoS profiles on /scan. Find the line called Reliability on each side.
@run 2 ros2 topic info /scan --verbose
@hint Look for "Endpoint type: PUBLISHER" and "Endpoint type: SUBSCRIPTION", and compare the lines below them.

## Understand the clash

- **Reliable**: a lost message is sent again until it arrives
- **Best effort**: a lost message is gone, and the next one is on its way

A connection is only made if the publisher offers *at least* what the subscriber asks for.

@ask Which pair does NOT connect?
- Publisher reliable, subscriber reliable
- Publisher reliable, subscriber best effort
+ Publisher best effort, subscriber reliable
- Publisher best effort, subscriber best effort
@why The subscriber asks for a promise the publisher does not make. ROS refuses the connection and says so once, in the log. If you miss that one line, you see nothing but silence.
@deep
The rule covers more than reliability. Here is the whole of it:

| Setting | Publisher offers | Subscriber asks | Connects |
|---|---|---|---|
| Reliability | best effort | reliable | no |
| Durability | volatile | transient local | no |
| Deadline | every 1 s | every 0.5 s | no |
| Liveliness | automatic | manual by topic | no |

In every other combination the two connect. The *history depth*, the 10 you write in Python, never prevents a connection. It is private to each side.
@end

## Fix the subscriber

Lidars use best effort on purpose. A scan that arrives late is worthless, because the next one is already there. So the listener has to adapt. ROS has a ready-made profile for sensors:

```py
from rclpy.qos import qos_profile_sensor_data

self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)
```

@do Change nearest.py, build, and run it until it prints distances.
@solve stop 1
@file ~/ros2_ws/src/kit_py/kit_py/nearest.py
```py
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Nearest(Node):
    def __init__(self):
        super().__init__('nearest')
        self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)

    def on_scan(self, msg):
        self.get_logger().info(f'Nearest obstacle: {min(msg.ranges):.2f} m', throttle_duration_sec=1.0)


def main():
    rclpy.init()
    rclpy.spin(Nearest())


if __name__ == '__main__':
    main()
```
@key 1 colcon build --symlink-install && ros2 run kit_py nearest
@solve wait 1500

## Do not trust echo

@ask Before the fix, "ros2 topic echo /scan" printed scans all the time. Your node got none. Why?
- echo is allowed to read everything
+ echo looks at what the publisher offers and adapts to it
- echo reads from the network card
- Your node was too slow
@why The command line tool picks a matching profile by itself. That is handy, and misleading: "echo works, so the topic is fine" does not prove that your node can hear it. Use topic info --verbose to compare the profiles.

@recap
- Publisher and subscriber must agree: the offer has to cover the request
- Best effort for sensors, reliable for commands and states
- `ros2 topic info <topic> --verbose` shows both sides
- `qos_profile_sensor_data` is the right choice for most sensors
- `ros2 topic echo` adapts, so it can hide the problem
@end

# e2

Some messages are sent once and matter forever: the map, the robot's model, the name of the site. What happens to a node that starts one second too late?

## Miss the message

`site` announces where the robot works, once, when it starts.

@do Run site in terminal 1. Then echo /site in terminal 2 and wait a few seconds.
@run 1 ros2 run kit_py site
@run 2 ros2 topic echo /site
@solve wait 2600

## Why nothing came

@ask Why does the echo stay empty?
- The topic has the wrong type
- echo cannot read strings
+ The message was sent before echo was listening, and nobody kept it
- The node has crashed
@why By default a topic is volatile: a message goes to whoever listens at that moment and is then forgotten. For a camera that is right. For a map that is sent once, it is a disaster.

## Keep the last one

The setting is called **durability**. With *transient local*, the publisher keeps its last messages and gives them to everyone who joins later.

```py
from rclpy.qos import DurabilityPolicy, QoSProfile

latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
self.pub = self.create_publisher(String, '/site', latched)
```

@do Change site.py so that latecomers get the message, build and run it.
@solve stop 2
@solve stop 1
@file ~/ros2_ws/src/kit_py/kit_py/site.py
```py
import rclpy
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile
from std_msgs.msg import String


class Site(Node):
    def __init__(self):
        super().__init__('site')
        latched = QoSProfile(depth=1, durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.pub = self.create_publisher(String, '/site', latched)
        self.pub.publish(String(data='Depot 7, Hall B'))
        self.get_logger().info('Announced the site')


def main():
    rclpy.init()
    rclpy.spin(Site())


if __name__ == '__main__':
    main()
```
@key 1 colcon build --symlink-install && ros2 run kit_py site
@hint You need two imports from rclpy.qos: DurabilityPolicy and QoSProfile.

## Come late again

@do Echo /site once more. This time the message is there at once.
@key 2 ros2 topic echo /site
@deep
**Why did `echo` get it without any option?** Because it looks first. If all publishers of a topic are transient local, `ros2 topic echo` asks for transient local, too. Your own node does not do that. So "echo shows it, my node does not" is a typical sign of this mistake.

**Where is the message kept?** In the memory of the publisher. If the node ends, its messages are gone with it. "Transient local" means exactly that: kept for a while, locally. How many are kept is the `depth`. With depth 1, a latecomer gets the last one.

**Two publishers, two old messages.** If two nodes publish the same topic in this way, a latecomer gets the last message of each. After a restart, an old node that is still running can hand out an old map. `ros2 topic info /map` shows how many there are.

You meet this setting on `/map`, `/robot_description` and `/tf_static`. In ROS 1 it was called "latched", and many people still say so.
@end
@solve wait 800

## The other side matters too

@ask Your own node subscribes to /site with the default settings, depth 10. The publisher is transient local. What happens if your node starts late?
- It gets the old message
+ It connects, but only gets new messages
- It does not connect
- ROS prints an error
@why Both sides must ask for transient local to get the kept message. A volatile subscriber connects without complaint and simply misses it. This is the usual reason for "my node never gets the map": subscribe to /map with transient local.

## Recognise it

@ask Which of these should be transient local?
- Laser scans
- Movement commands
+ The robot description
- Battery level, sent every second
@why Something that is sent once and stays true. For movement commands it would be dangerous: a robot that restarts would obey an old command.

@recap
- Volatile, the default: too late means gone
- Transient local: the last messages are kept for latecomers
- Both sides have to ask for it
- `/map`, `/robot_description` and `/tf_static` work this way
@end

# e3

A node starts, prints one line and freezes. No error, no crash, no CPU load. This is a **deadlock**, and sooner or later every ROS programmer writes one. You will write yours today, on purpose.

## Watch it freeze

`router` asks a route planner for a number every second. The planner is running and answers at once.

@do Run router and wait. Count how many answers it gets.
@run 1 ros2 run kit_py router
@solve wait 3500

## Find the waiting line

`rclpy.spin()` runs one callback at a time, on one thread. That one worker is called the **executor**. Look at `router.py`: the timer callback calls `self.cli.call(request)`, which waits for the answer.

@ask The answer has arrived at the computer. Who has to hand it to your code?
- The route planner
- The operating system
+ The executor, which is busy waiting inside your timer callback
- A second thread that Python starts by itself
@why The executor waits for the answer, and the answer waits for the executor. Neither will ever move. The code looks completely reasonable, which is what makes this bug so nasty.

## Two workers, two groups

The cure needs two changes:

1. An executor with **several threads**, so that somebody is free
2. A separate **callback group** for the client, so that its answer may be handled while the timer callback is still running

```py
self.cli = self.create_client(AddTwoInts, 'add_two_ints',
                              callback_group=MutuallyExclusiveCallbackGroup())
...
executor = MultiThreadedExecutor()
executor.add_node(node)
executor.spin()
```

@do Fix router.py so that an answer comes back every second.
@solve stop 1
@file ~/ros2_ws/src/kit_py/kit_py/router.py
```py
import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.executors import MultiThreadedExecutor
from rclpy.node import Node


class Router(Node):
    def __init__(self):
        super().__init__('router')
        self.cli = self.create_client(AddTwoInts, 'add_two_ints',
                                      callback_group=MutuallyExclusiveCallbackGroup())
        self.create_timer(1.0, self.ask)
        self.n = 0

    def ask(self):
        self.n += 1
        self.get_logger().info(f'Asking for route {self.n}')
        answer = self.cli.call(AddTwoInts.Request(a=self.n, b=100))
        self.get_logger().info(f'Route {self.n} has {answer.sum} steps')


def main():
    rclpy.init()
    node = Router()
    executor = MultiThreadedExecutor()
    executor.add_node(node)
    executor.spin()


if __name__ == '__main__':
    main()
```
@key 1 colcon build --symlink-install && ros2 run kit_py router
@solve wait 4500
@hint Both changes are needed. With only one of them it still freezes, for two different reasons.
@hint Imports: MutuallyExclusiveCallbackGroup from rclpy.callback_groups, MultiThreadedExecutor from rclpy.executors.

## Why both

@ask You use a MultiThreadedExecutor but forget the callback group. What happens?
- It works, just slower
+ It still freezes, because all callbacks of a node share one group by default
- Python reports an error
- The timer runs twice at the same time
@why The default group is mutually exclusive: only one of its callbacks may run at a time, no matter how many threads there are. The timer callback occupies the group, and the answer has to wait outside.
@deep
There is a third way that needs no extra threads: do not wait at all. `future = self.cli.call_async(request)` returns immediately, and `future.add_done_callback(self.on_answer)` calls you when the answer is there. For most nodes this is the cleanest solution.

If you write `async def ask(self)`, you can `await` the call. The executor then stays free, but the client still needs its own group or a reentrant one.
@end

## Spot it next time

@ask Which line inside a callback should make you suspicious?
- self.pub.publish(msg)
- self.get_logger().info('...')
+ rclpy.spin_until_future_complete(self, future)
- future.add_done_callback(self.done)
@why It waits for something that only the executor can deliver, from inside the executor. The same goes for client.call(), time.sleep() and any loop that waits for a flag set by another callback.

## Write a job that takes time

Now you can write a good **action server**. `fib_server.py` has a simple one. It calculates a list of numbers, one every half second. The `sleep` stands for real work, such as driving.

- `ActionServer(self, Fibonacci, '/fibonacci', self.work)` makes ROS call `work` for every goal
- `goal.request.order` is what somebody asked for
- `goal.publish_feedback(...)` sends news on the way
- `goal.succeed()` says how it ended, and `return` sends the result

@do Stop router and run fib_server in terminal 1. Then send it a goal from terminal 2, and watch the news come in.
@solve stop 1
@run 1 ros2 run kit_py fib_server
@run 2 ros2 action send_goal /fibonacci example_interfaces/action/Fibonacci "{order: 6}" --feedback
@solve wait 3000

## Let somebody cancel it

Now send a goal with `order: 30`, and press Ctrl+C in terminal 2 after a moment. Terminal 1 goes on counting. There are two reasons: the server has never said that a goal may be cancelled, and its only thread is busy in `work`, so nobody hears the wish.

Three changes help:

1. Give `ActionServer(...)` one more argument, `cancel_callback=self.on_cancel`. The new method `on_cancel(self, goal)` returns `CancelResponse.ACCEPT`.
2. In the loop, before each number, look at `goal.is_cancel_requested`. If it is true, call `goal.canceled()`, and return what is done so far.
3. In `main`, use several threads: `rclpy.spin(FibServer(), executor=MultiThreadedExecutor())`.

@do Make the three changes and run fib_server again. Then send a goal of 30 and cancel it with Ctrl+C. The answer has to be "Goal canceled."
@solve stop 1
@file ~/ros2_ws/src/kit_py/kit_py/fib_server.py
```py
import time

import rclpy
from example_interfaces.action import Fibonacci
from rclpy.action import ActionServer, CancelResponse
from rclpy.executors import MultiThreadedExecutor
from rclpy.node import Node


class FibServer(Node):
    def __init__(self):
        super().__init__('fib_server')
        self.server = ActionServer(self, Fibonacci, '/fibonacci', self.work,
                                   cancel_callback=self.on_cancel)

    def on_cancel(self, goal):
        return CancelResponse.ACCEPT

    def work(self, goal):
        numbers = [0, 1]
        while len(numbers) <= goal.request.order:
            if goal.is_cancel_requested:
                goal.canceled()
                self.get_logger().info('Cancelled')
                return Fibonacci.Result(sequence=numbers)
            time.sleep(0.5)  # a real robot would work here
            numbers.append(numbers[-1] + numbers[-2])
            self.get_logger().info(f'The next number is {numbers[-1]}')
            goal.publish_feedback(Fibonacci.Feedback(sequence=numbers))
        goal.succeed()
        return Fibonacci.Result(sequence=numbers)


def main():
    rclpy.init()
    rclpy.spin(FibServer(), executor=MultiThreadedExecutor())


if __name__ == '__main__':
    main()
```
@key 1 colcon build --symlink-install && ros2 run kit_py fib_server
@key 2 ros2 action send_goal /fibonacci example_interfaces/action/Fibonacci "{order: 30}" --feedback
@solve wait 2200
@solve stop 2
@solve wait 1500
@hint Does it say "Failed to cancel goal"? Then on_cancel is missing, or it is not named in ActionServer(...).
@hint Imports: CancelResponse from rclpy.action, MultiThreadedExecutor from rclpy.executors.
@deep
**Cancelling is only a request.** ROS never stops your function from outside. That would be dangerous, because an arm may be holding something. Your code decides when it is safe to stop, and then calls `goal.canceled()`.

**Bad goals can be refused before the work begins.** `goal_callback=self.on_goal` lets you look at every goal first. Return `GoalResponse.ACCEPT` or `GoalResponse.REJECT`.

**A type of your own** is a file `action/Name.action` in a package for interfaces, as in {{c5}}. It has three parts with `---` between them: goal, result, feedback. [Actions](#concepts/actions) shows more, also in C++.
@end

@recap
- `spin()` runs one callback at a time, on one thread
- Waiting inside a callback for another callback is a deadlock
- `MultiThreadedExecutor` plus a separate callback group solves it
- `call_async()` with a done callback avoids it altogether
- An action server that can be cancelled needs a second thread, and has to look at `is_cancel_requested`
@end

# e4

If all programs of a robot start at once, some need others that are not ready. The lidar is still spinning up while navigation already asks for scans. **Lifecycle nodes** solve this: they start quietly and wait for permission to work.

## Start one

@do Start the demo publisher in terminal 1 and the listener in terminal 2.
@run 1 ros2 run lifecycle lifecycle_talker
@run 2 ros2 run lifecycle lifecycle_listener

## Ask for its state

Nothing is being sent yet. A managed node starts as **unconfigured**.

@do Print the state of /lc_talker in terminal 3.
@run 3 ros2 lifecycle get /lc_talker

## Configure it

*Configure* is where a node opens its devices, reads its settings and creates its publishers. Afterwards it is **inactive**: ready, but silent.

@do Configure the talker, then list what it can do next.
@run 3 ros2 lifecycle set /lc_talker configure
@run 3 ros2 lifecycle list /lc_talker

## Activate it

@do Activate the talker, so that the listener hears something.
@key 3 ros2 lifecycle set /lc_talker activate
@solve wait 1500
@hint The transition is called activate.

## Pause it

@ask The robot should stop talking for a minute, but keep its device open and its settings loaded. Which transition fits?
- cleanup
- shutdown
+ deactivate
- configure
@why deactivate goes back to inactive. It is quick, and activate brings it back at once. cleanup goes further and releases everything, back to unconfigured.

## Do it

@do Deactivate the talker, then activate it again.
@key 3 ros2 lifecycle set /lc_talker deactivate
@key 3 ros2 lifecycle set /lc_talker activate
@deep
On a real robot nobody types these commands. A **lifecycle manager** configures all nodes in order, then activates them in order, and shuts everything down if one of them fails. Nav2 works exactly like this. When navigation does nothing, `ros2 lifecycle get` on its nodes is a good first question. You will need it in the boss level.
@end

@recap
- States: unconfigured → inactive → active, and back
- `ros2 lifecycle get`, `list` and `set <node> <transition>`
- Inactive means ready but silent
- A lifecycle manager brings up a whole system in order
@end

# e5

Every node you started so far was its own process. Messages between them are packed, sent, received and unpacked. For a laser scan nobody notices. For camera images it can eat a whole CPU core. **Components** let nodes share one process.

## Open a container

A container is an empty process that waits for nodes.

@do Start a component container in terminal 1.
@run 1 ros2 run rclcpp_components component_container

## See what can be loaded

@do List the components in the package composition.
@run 2 ros2 component types composition

## Load two nodes

@do Load the talker and the listener into the container.
@run 2 ros2 component load /ComponentManager composition composition::Talker
@run 2 ros2 component load /ComponentManager composition composition::Listener

## Look from outside

@do List the components that are running, then the nodes.
@run 2 ros2 component list
@run 2 ros2 node list

## Know the price

@ask Two nodes run in the same container. One of them crashes. What happens to the other?
- It keeps running
+ It dies too, because they are one process
- The container restarts it
- It becomes a lifecycle node
@why Sharing a process means sharing its fate. Put nodes together that pass large data to each other. Keep things apart that must survive, such as the emergency stop.
@deep
With *intra-process communication* switched on, nodes in the same container can hand over a message without copying it at all. A 6 MB image then travels as a pointer. In C++ you publish a `unique_ptr` for that. Python nodes cannot be loaded into a container.

In launch files the same thing is a `ComposableNodeContainer` with a list of `ComposableNode`.
@end

## Unload one

Components can come and go while the rest keeps running. `ros2 component list` shows a number for each.

@do Unload the listener and leave the talker running.
@key 2 ros2 component unload /ComponentManager 2
@hint Use the number that ros2 component list printed: ros2 component unload /ComponentManager <number>

@recap
- A container is one process that hosts several nodes
- `ros2 component load <container> <package> <plugin>`
- Large messages between nodes in one container are cheap
- One crash takes the whole container down
@end

# e6

@report
**The obstacle monitor sees nothing.** It should publish the distance to the nearest obstacle on `/nearest`. The lidar motor spins, its driver in terminal 1 reports no errors, and the monitor in terminal 2 started without a complaint.

There may be more than one reason.
@end

## Three locks, one door

The script in terminal 1 is `~/start_lidar.sh`. The monitor is `obstacle_monitor` in the package `kit_bringup`. You may restart both.

Go along the chain: can you *see* the lidar's topic at all? Would the two *connect*? Is the monitor *allowed to work*?

@goal Your terminals and the lidar are on the same network domain
@goal The monitor is connected to the lidar
@goal /nearest is being published
@hint Run ros2 topic list in terminal 3. If /scan is missing although the driver runs, they cannot see each other. Read the start script with cat ~/start_lidar.sh
@hint ROS_DOMAIN_ID separates robots on one network. The script sets it to 7, your terminals use 0. Take the line out with nano ~/start_lidar.sh and start the lidar again.
@hint Now compare the QoS profiles: ros2 topic info /scan --verbose. The monitor has a parameter called reliability. Start it with -p reliability:=best_effort
@hint The monitor is a lifecycle node. Ask for its state with ros2 lifecycle get /obstacle_monitor, then configure and activate it.
@solve sub ~/start_lidar.sh export ROS_DOMAIN_ID=7\n => 
@solve stop 1
@key 1 bash ~/start_lidar.sh
@solve stop 2
@key 2 ros2 run kit_bringup obstacle_monitor --ros-args -p reliability:=best_effort
@key 3 ros2 lifecycle set /obstacle_monitor configure
@key 3 ros2 lifecycle set /obstacle_monitor activate
@solve wait 1500

@debrief
Three faults in a row, and each one alone produces the same symptom: silence.

**The domain.** The start script exported `ROS_DOMAIN_ID=7`, perhaps to keep two robots apart. Nodes in different domains do not see each other at all. The giveaway: `ros2 topic list` did not show `/scan`, although the driver was running.

**The QoS.** The lidar offers best effort, the monitor asked for reliable. `ros2 topic info --verbose` shows both. The log had one warning, once.

**The lifecycle.** The monitor had never been activated. It was running, connected and healthy, and waiting for permission.

The order matters. Visibility first, then the connection, then the state of the node. If you go along the chain from the source to the consumer, you never have to guess.
@end
