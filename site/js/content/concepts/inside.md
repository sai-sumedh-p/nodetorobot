# qos
@pic Both sides say what they expect. Only if the offer is at least as good as the wish do they connect.
size 660x196
node a 14,54 204x84 "Laser" yellow "offers: best effort"
node b 442,54 204x84 "Your node" white "wants: reliable"
line a b dash
path "M316 82l28 28M344 82l-28 28" color=red width=7
text 330,172 "no error, no message, just silence" anchor=middle bold
@end
Sometimes a message gets lost. The Wi-Fi hiccups, or a node is too slow. What should happen then? For a drive command: forget it, the next one comes in 50 ms. For "the door is open": send it again until it arrives.

There is no right answer for everything, so each publisher and each subscriber says what it wants. This set of promises is called **QoS**, *quality of service*. It is the most common reason why two nodes on the same topic do not hear each other.

@play match

## The two settings that decide

**Reliability.** *Reliable*: lost messages are sent again. *Best effort*: sent once, and that is it. Sensors use best effort, because a new reading is better than an old one.

**Durability.** *Volatile*: whoever comes late has missed it. *Transient local*: the publisher keeps the last messages for latecomers. Maps and the robot model use this.

**The rule:** the publisher must offer at least what the subscriber wants. A best-effort listener is happy with everything. A reliable listener needs a reliable sender.

@lab graph
@bg ros2 topic pub -r 2 /reading std_msgs/msg/Float32 "{data: 21.5}" --qos-reliability best_effort
A sensor sends with best effort.
@try 1 ros2 topic echo /reading std_msgs/msg/Float32 --qos-reliability reliable
Listen with a wish that it cannot fulfil. ROS warns you once, and then nothing comes.
@see !incompatible QoS
@try 1 ros2 topic echo /reading std_msgs/msg/Float32 --qos-reliability best_effort
Ask for less, and you get it.
@see 21.5
@try 2 ros2 topic info /reading --verbose
The most useful command on this page. It shows the promises of both sides.
@see BEST_EFFORT
@try 2 python3 ~/door.py
Now a message that is sent only once, but kept.
@see told once
@try 1 ros2 topic echo /door std_msgs/msg/Bool --qos-durability transient_local --qos-reliability reliable
You come late and still get it.
@see data: true
@end

@code 2 python3 ~/door.py
@see told once
```py ~/door.py
import rclpy
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import Bool

rclpy.init()
node = rclpy.create_node('door')

# for a state that rarely changes: keep the last one for latecomers
keep_last = QoSProfile(depth=1,
                       reliability=ReliabilityPolicy.RELIABLE,
                       durability=DurabilityPolicy.TRANSIENT_LOCAL)
pub = node.create_publisher(Bool, 'door', keep_last)
pub.publish(Bool(data=True))
node.get_logger().info('told once')

# for a sensor you would write:
# node.create_subscription(LaserScan, 'scan', on_scan, qos_profile_sensor_data)
rclpy.spin(node)
```
```cpp door.cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/bool.hpp"

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("door");

  // for a state that rarely changes: keep the last one for latecomers
  auto pub = node->create_publisher<std_msgs::msg::Bool>(
    "door", rclcpp::QoS(1).reliable().transient_local());
  std_msgs::msg::Bool msg;
  msg.data = true;
  pub->publish(msg);
  RCLCPP_INFO(node->get_logger(), "told once");

  // for a sensor you would use rclcpp::SensorDataQoS()
  rclcpp::spin(node);
  rclcpp::shutdown();
}
```
@end

## What to choose

| For | Reliability | Durability | Depth |
|---|---|---|---|
| Sensors: scan, image, IMU | best effort | volatile | 1 to 5 |
| Commands, results | reliable | volatile | 10 |
| Map, robot model, "door open" | reliable | transient local | 1 |

@work qos

## Mistakes people make

- **"It worked with `ros2 topic echo`!"** `echo` looks at the sender and adapts. Your node does not.
- **Reliable for pictures over Wi-Fi.** The sender repeats and repeats, and everything gets later and later.
- **A huge depth "to be safe".** It does not make anything safer, only older.

@deep all policies, events, and changing QoS without touching code
Eight settings exist. *History* (`keep last` with a depth, or `keep all`), *reliability*, *durability*, *deadline* (a message at least every x ms), *lifespan* (messages older than x are thrown away), *liveliness* with its *lease duration* (is the sender still alive?).

**Compatible?** For deadline and lease duration the publisher must promise a time that is equal or shorter. History, depth and lifespan are never compared: each side minds its own.

**Events** tell you about trouble: incompatible QoS, missed deadline, lost liveliness, lost messages. In Python pass `event_callbacks=SubscriptionEventCallbacks(...)`, in C++ `SubscriptionOptions::event_callbacks`. A deadline callback on the laser topic is a cheap way to notice a dead sensor.

**Best available.** Since Iron there are the values `BEST_AVAILABLE`. A subscriber then takes the best promise that all known publishers can keep. Convenient for tools, less so for robots, because it depends on who is there first.

**Overrides.** If a node declares it (`qos_overriding_options`), you can set QoS as parameters: `qos_overrides./scan.subscription.reliability: best_effort`. A pity that few nodes do.

**Transient local needs both sides.** The publisher keeps the messages, the subscriber must also ask for them. A bridge or a bag in between must know it as well.

Depth and reliability work together: with *keep last 1* and *reliable*, a new message replaces one that has not been delivered yet. So reliable does not mean complete.
@end
@ask Your node subscribes to `/scan` with `10` as its last argument, and no scan arrives. The driver runs fine. Why?
- The number must be larger
+ `10` means reliable, but the driver sends with best effort
- The laser needs transient local
@why Take `qos_profile_sensor_data` instead of `10`. This is the most frequent question about ROS 2 on the internet.
@next debugging discovery big-data
@doc ROS-Framework/interfaces/topics/About-Quality-of-Service-Settings | About quality of service settings

# discovery
@pic Everybody on the same network and with the same number finds each other, all by themselves.
size 660x214
box 12,14 380x186 yellow alpha=0.28
text 32,42 "domain 0" bold
icon laptop 40,64 88 ivory
icon robot 258,58 92 sky
line 136,108 252,108 both dots=1 "hello, I am here" dy=-12
box 420,14 228x186 blue alpha=0.2
text 440,42 "domain 7" bold
icon robot 484,58 92 pink
text 530,178 "not visible" anchor=middle mute
text 200,186 "found each other" anchor=middle mute
@end
You start a node on the laptop and one on the robot, and they talk. You never typed an address. How does that work?

Every node calls out to the network: "I am here, and these are my topics." The others answer. This is called **discovery**. There is no central server, so nothing can fail in the middle.

The other side of the coin: *everybody* on the network finds you, including the robot of the group next door. In a classroom with twenty turtles, that gets funny quickly.

**The domain number** separates groups. Nodes only see others with the same number:

```sh
export ROS_DOMAIN_ID=7
```

Take a number between 0 and 101, the same on the robot and on your laptop, and a different one from your neighbours.

@lab graph
@try 1 ROS_DOMAIN_ID=7 ros2 run demo_nodes_py talker
Start a node in domain 7. It works, but our graph shows nothing, because the graph lives in domain 0.
@see Publishing
@try 2 ros2 node list
From domain 0, nobody is there.
@try 2 ROS_DOMAIN_ID=7 ros2 node list
From domain 7 you see it.
@see /talker
@try 1 ros2 run demo_nodes_py talker
Once more without the number: now it appears.
@see Publishing
@end

## Only this computer

While you are learning, nobody else needs to see your nodes:

```sh
export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST
```

This also avoids trouble in university and company networks.

## Mistakes people make

- **The laptop does not see the robot.** Check in this order: `ping`, the same `ROS_DOMAIN_ID` on both, the same ROS version, the firewall, and whether the Wi-Fi allows *multicast*. Many routers in schools and hotels block it.
- **A guest Wi-Fi.** It isolates devices from each other on purpose. Use your own small router on the robot.
- **After changing the number, old nodes are still listed.** `ros2 daemon stop`.
- **Trusting the number as protection.** It is a door sign, not a lock. For a lock see [Security](#concepts/security).

@deep without multicast, with many nodes, over VPN, and the ports
**Multicast** is one packet for everybody. Test it with `ros2 multicast receive` on one computer and `ros2 multicast send` on the other. If it does not pass, name the partners yourself, with no other change:

```sh
export ROS_STATIC_PEERS="192.168.1.20;192.168.1.21"
```

**Many nodes.** With DDS, every participant introduces itself to every other. From about a hundred nodes this takes noticeable time and traffic. Two ways out: a Fast DDS *discovery server*, which all report to (`fastdds discovery --server-id 0`, and `ROS_DISCOVERY_SERVER` on the clients), or [Zenoh](#concepts/middleware), whose router does this from the start.

**Ports.** DDS calculates its UDP ports from the domain: `7400 + 250 · domain` and following. That is why numbers above 101 collide with the ports that Linux gives to other programs. A firewall must let UDP 7400 to 7650 through for domain 0.

**Docker.** The simplest is `--network host`. With the normal bridge network, containers see each other but not the outside, because multicast stops there.

**VPN and the internet.** VPNs rarely carry multicast. Static peers work, Zenoh works better. Never open the ports of a robot to the internet.

The *simple discovery* repeats its announcement every few seconds and declares somebody dead after a lease time without a sign (20 s by default in Fast DDS). That is why a node that crashed stays in `ros2 node list` for a while.
@end
@ask Two teams work in the same room, and sometimes one robot drives when the other team presses a key. What is the simplest cure?
- Longer cables
+ A different `ROS_DOMAIN_ID` for each team
- New topic names in all programs
@why With different numbers, the two systems do not see each other at all. No code changes.
@next middleware robot-network security
@doc ROS-Framework/nodes/About-Domain-ID | The domain ID
@doc Developer-Tools/Launch/Improved-Dynamic-Discovery | Discovery range and static peers

# middleware
@pic You talk to the upper layers. Below, somebody has to carry the letters. You can choose who.
size 660x236
box 60,10 540x44 yellow
text 330,39 "your code: rclpy, rclcpp" anchor=middle bold color=#1a1712
box 60,62 540x40 ivory
text 330,88 "rcl: the same rules for all languages" anchor=middle color=#1a1712
box 60,110 540x40 dark
text 330,136 "RMW: one socket, several plugs" anchor=middle bold color=white
node a 60,162 166x64 "Fast DDS" sky "the default"
node b 247,162 166x64 "Cyclone DDS" lime "slim"
node c 434,162 166x64 "Zenoh" pink "good over Wi-Fi"
@end
When you publish, somebody has to find the listeners, pack the message into bytes and carry it over the network. ROS 2 did not invent this part. It uses finished software for it, the **middleware**, and reaches it through a socket called **RMW** (*ROS middleware interface*). So you can change the middleware without changing one line of your code.

Two families exist:

- **DDS** is an industry standard, also used in ships, trains and air traffic control. Implementations: *Fast DDS* (the default in Lyrical and Jazzy), *Cyclone DDS*, *Connext*.
- **Zenoh** is younger. It needs a small router program and copes better with Wi-Fi, large systems and connections over the internet.

**As a beginner you do not have to choose.** The default works. Come back when you have a problem with the network.

@lab none
@try 1 ros2 doctor --report | grep -i -A 1 "middleware"
Which one is in use?
@see rmw_fastrtps_cpp
@try 2 ros2 run rmw_zenoh_cpp rmw_zenohd
To try Zenoh, start its router first.
@see router
@try 1 RMW_IMPLEMENTATION=rmw_zenoh_cpp ros2 run demo_nodes_cpp talker
The same talker as always, carried by Zenoh.
@see Publishing
@try 3 RMW_IMPLEMENTATION=rmw_zenoh_cpp ros2 run demo_nodes_cpp listener
Both sides must use the same family.
@see I heard
@end

On your own computer:

```sh
sudo apt install ros-lyrical-rmw-zenoh-cpp
export RMW_IMPLEMENTATION=rmw_zenoh_cpp     # in every terminal, on every computer
```

## Mistakes people make

- **One terminal with another middleware.** Zenoh and DDS cannot talk to each other. The node starts, and is alone in the world.
- **Zenoh without its router.** Nodes then do not find each other. Start `rmw_zenohd` first.
- **`ros2 topic list` still shows the old world** after a change: `ros2 daemon stop`.
- **Changing it on a guess.** First find out *what* is slow or lost. Often it is a reliable subscription to raw pictures.

@deep shared memory, configuration files, and how to compare them
**On one computer** Fast DDS uses shared memory by default, Cyclone can use Iceoryx, Zenoh has it as an option. A message is still serialized unless you use [loaned messages](#concepts/big-data).

**In a container**, shared memory needs `--ipc host` as well as `--network host`. With only the second one, Fast DDS finds the partner, tries shared memory, and nothing arrives. A classic.

**Configuration** happens in files outside ROS: `FASTDDS_DEFAULT_PROFILES_FILE` (XML), `CYCLONEDDS_URI` (XML), `ZENOH_SESSION_CONFIG_URI` and `ZENOH_ROUTER_CONFIG_URI` (JSON5). Frequent uses: only one network card, larger buffers, a fixed list of peers.

**Large messages over UDP.** A picture is cut into many packets, and Linux throws all of them away when one is missing. Larger kernel buffers help: `net.core.rmem_max`, `net.ipv4.ipfrag_high_thresh`, and `net.ipv4.ipfrag_time=3`. The documentation has a page about it.

**Zenoh between robots.** Each robot has its router, and the routers connect to each other over TCP, QUIC or TLS. With a filter in the router's configuration you decide which topics leave the robot. That is hard to do with DDS.

**Which is faster?** It depends on message size, number of nodes, network and version. Measure with your own data (`performance_test`), not with other people's charts. DDS features such as [keys and content filters](#concepts/big-data) do not exist in Zenoh.
@end
@ask You changed `RMW_IMPLEMENTATION` on your laptop, and now the robot is invisible. Why?
+ The robot still uses the other one, and the two cannot understand each other
- The robot must be restarted once
- Zenoh works only on robots
@why All computers must use the same middleware family. Set the variable on both, and restart the nodes.
@next discovery big-data measuring
@doc ROS-Framework/middleware/About-Different-Middleware-Vendors | Different middleware vendors
@doc Get-Started/Installation/RMW-Implementations/Non-DDS-Implementations/Working-with-Zenoh | Working with Zenoh

# executors
@pic A group is a room with one key. Callbacks in the same room wait for each other, even if there are more workers.
size 660x216
node w 14,24 146x56 "Thread 1" ivory
node v 14,126 146x56 "Thread 2" ivory
box 258,10 180x190 yellow alpha=0.35
text 348,34 "group A" anchor=middle bold
node a 278,50 140x54 "timer" white
node b 278,124 140x54 "on_scan" white
box 466,10 180x190 blue alpha=0.25
text 556,34 "group B" anchor=middle bold
node c 486,50 140x54 "slow work" white
line w a dots=1
line v 480,88 dots=1
@end
[Callbacks](#concepts/callbacks) do not call themselves. The **executor** does it: it waits, sees that something is ready, and runs the function. `rclpy.spin(node)` uses the simplest one, with a single thread. One callback after the other, never two at once. That is safe and easy to understand, and one slow callback blocks all others.

A `MultiThreadedExecutor` has several threads. But that alone changes nothing! By default all callbacks of a node are in the same **callback group**, and in this group only one may run at a time. You must say what may run side by side.

- **MutuallyExclusiveCallbackGroup**: one at a time. The default.
- **ReentrantCallbackGroup**: everything at the same time, even the same callback twice.

@play threads

## The famous trap

A callback calls a [service](#concepts/services) and waits for the answer. The answer can only be received by a free thread, and in a free group. There is none. Both wait, forever, without any error.

@lab log
@try 1 python3 ~/frozen.py
Watch the timer. After the call it is dead, although nothing crashed.
@see asking
@try 1 python3 ~/fluent.py
The same program with two changes: `await` lets the callback step aside while it waits, and a second group lets the answer in.
@see answer
@end

@code 1 python3 ~/fluent.py
@see answer
```py ~/fluent.py
import rclpy
from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.node import Node
from std_srvs.srv import Trigger


class Fluent(Node):
    def __init__(self):
        super().__init__('fluent')
        other = MutuallyExclusiveCallbackGroup()
        self.create_service(Trigger, 'fuel', self.fuel, callback_group=other)
        self.client = self.create_client(Trigger, 'fuel', callback_group=other)
        self.create_timer(1.0, self.tick)

    def fuel(self, request, response):
        response.success, response.message = True, '42 percent'
        return response

    async def tick(self):
        self.get_logger().info('asking')
        answer = await self.client.call_async(Trigger.Request())
        self.get_logger().info(f'answer: {answer.message}')


def main():
    rclpy.init()
    rclpy.spin(Fluent())


if __name__ == '__main__':
    main()
```
```py ~/frozen.py
import rclpy
from rclpy.node import Node
from std_srvs.srv import Trigger


class Frozen(Node):
    def __init__(self):
        super().__init__('frozen')
        self.create_service(Trigger, 'fuel', self.fuel)
        self.client = self.create_client(Trigger, 'fuel')
        self.create_timer(1.0, self.tick)

    def fuel(self, request, response):
        response.success, response.message = True, '42 percent'
        return response

    def tick(self):
        self.get_logger().info('asking')
        answer = self.client.call(Trigger.Request())   # waits here forever
        self.get_logger().info(f'answer: {answer.message}')


def main():
    rclpy.init()
    rclpy.spin(Frozen())


if __name__ == '__main__':
    main()
```
@end

## With threads, in C++

@code
```cpp groups.cpp
#include <chrono>
#include <memory>
#include <thread>

#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class Groups : public rclcpp::Node
{
public:
  Groups() : Node("groups")
  {
    slow_group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);
    fast_ = create_timer(100ms, [this]() { RCLCPP_INFO(get_logger(), "fast"); });
    slow_ = create_timer(
      1s,
      [this]() {
        std::this_thread::sleep_for(500ms);  // stands for real work
        RCLCPP_WARN(get_logger(), "slow work done");
      },
      slow_group_);
  }

private:
  rclcpp::CallbackGroup::SharedPtr slow_group_;
  rclcpp::TimerBase::SharedPtr fast_, slow_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::executors::MultiThreadedExecutor executor(rclcpp::ExecutorOptions(), 2);
  auto node = std::make_shared<Groups>();
  executor.add_node(node);
  executor.spin();
  rclcpp::shutdown();
}
```
@end

@work callbacks

## Mistakes people make

- **A MultiThreadedExecutor without groups.** Same behaviour as before, only with more overhead.
- **`await` without a second group.** The waiting callback keeps its group locked, so the answer still cannot come in.
- **Two threads write the same variable.** From the moment you use several threads, shared data needs a lock. {{x5}} lets you cause such a race and see it.
- **Expecting speed from Python threads.** They only help with waiting, not with calculating.

@deep the choice of executors, fairness, static assignment, and waiting in C++
**Which one?** `SingleThreadedExecutor` for almost everything. `MultiThreadedExecutor` when callbacks wait or work long. `EventsCBGExecutor` (C++, new in Lyrical) uses a queue of events instead of asking again and again; the release notes measure 10 to 15 % less CPU, and it works with one or many threads. In Python, `rclpy.experimental.EventsExecutor` and `AsyncNode` go the same way.

**Fairness.** The classic executor takes a snapshot of what is ready, then works through it, timers first. If callbacks take longer than new messages need to arrive, the order is a round-robin, not first come, first served.

**One executor per priority.** For [real-time](#concepts/realtime) work, do not rely on groups. Put the critical callbacks into a group of their own, add only this group to a second executor (`add_callback_group`) and run it in a thread with high priority. Then no camera callback can delay the control loop.

**Waiting for a service in C++:** `async_send_request` with a second lambda as callback, or in a separate group with a multi-threaded executor `future.wait_for(1s)`. Never `spin_until_future_complete` inside a callback: the node is already spinning, and you get an exception.

**Isolated containers.** `component_container_isolated` gives each component its own executor and thread. Often the simplest way to keep nodes in one process from blocking each other.

A node can be added to one executor only. `rclpy.spin` inside a library, called while your own executor runs, is a frequent source of strange errors.
@end
@ask You switch to a `MultiThreadedExecutor` with 8 threads, but your slow callback still blocks the timer. What is missing?
- More threads
+ A callback group of its own for one of the two
- A faster timer
@why Both sit in the default group of the node, which lets only one callback run at a time. The number of threads does not matter then.
@next callbacks realtime services
@doc ROS-Framework/client-libraries/About-Executors/About-Executors | About executors
@doc ROS-Framework/nodes/Working-with-nodes/Using-callback-groups | Using callback groups

# time
@pic Every message carries the moment it was measured. Two clocks that disagree ruin everything.
size 660x206
icon clock 40,20 104 lime
text 92,150 "robot" bold anchor=middle
text 92,176 "12:00:00.0" mono anchor=middle
icon clock 516,20 104 red
text 568,150 "laptop" bold anchor=middle
text 568,176 "12:00:03.2" mono anchor=middle
line 156,72 504,72 "“this scan is 3.2 seconds old”" dots=1 dy=-14
text 330,120 "and is thrown away" anchor=middle bold color=red
@end
A robot moves. "The wall is 1 m away" is only true together with "at this moment". So measurements carry a **time stamp** in their header, and tf2 uses it to work out where the robot was right then.

There are two things to know: all computers must agree on the time, and in a simulator the time is not the real one.

@play offset

## Simulated time

A simulator may run at half speed, or stop. A [recording](#concepts/bags) is from last Monday. If your nodes looked at the clock on the wall, nothing would fit. So the simulator sends its own time on the topic `/clock`, and every node with the parameter `use_sim_time: true` follows it.

@lab robot
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic echo /clock --once
The time of the simulator. It begins at zero.
@see sec
@try 1 ros2 param get use_sim_time
Do all nodes follow it? Since Lyrical you can ask all of them at once.
@see True
@try 1 python3 ~/what_time.py
This node uses the real clock of the computer.
@see time
@try 1 python3 ~/what_time.py --ros-args -p use_sim_time:=true
And now the simulated one.
@see time
@end

@code 1 python3 ~/what_time.py --ros-args -p use_sim_time:=true
@see time
```py ~/what_time.py
import rclpy
from rclpy.node import Node
from rclpy.time import Time
from sensor_msgs.msg import LaserScan


class WhatTime(Node):
    def __init__(self):
        super().__init__('what_time')
        self.create_subscription(LaserScan, 'scan', self.look, 1)
        self.create_timer(1.0, self.tick)
        self.age = None

    def look(self, msg):
        # how old is this measurement?
        self.age = (self.get_clock().now() - Time.from_msg(msg.header.stamp)).nanoseconds / 1e6

    def tick(self):
        now = self.get_clock().now().nanoseconds / 1e9
        self.get_logger().info(f'my time is {now:.1f} s, the last scan is {self.age} ms old')


def main():
    rclpy.init()
    rclpy.spin(WhatTime())


if __name__ == '__main__':
    main()
```
@end

## Rules

- Take the time from the node: `self.get_clock().now()`. Never from `time.time()`, which knows nothing about simulated time.
- Set `use_sim_time` for **all** nodes or for none. In a launch file, `SetParameter(name='use_sim_time', value=True)` at the top does it.
- On the output, keep the stamp of the input. A detection belongs to the moment of the picture.

## Mistakes people make

- **A timer never fires.** The node has `use_sim_time` and nobody sends `/clock`. Its time stays at zero.
- **A Raspberry Pi thinks it is 1970.** It has no battery for a clock and gets the time from the network. Without internet, let it ask your laptop.
- **`Lookup would require extrapolation into the future`.** Two clocks differ, or you ask a few milliseconds too early.

@deep keeping clocks together, kinds of clocks, and time that jumps
**Synchronise.** `chrony` keeps computers within a millisecond over cable, and within a few over Wi-Fi. Make the robot's main computer the server and the others its clients, so that they agree with each other even without internet. `chronyc tracking` shows the difference. For cameras and lidars that must fit within microseconds, there is PTP (`ptp4l`), if the network card supports it.

**Three clocks.** *ROS time* follows `/clock` if `use_sim_time` is set, otherwise the system clock. *System time* is the clock on the wall and may jump when it is corrected. *Steady time* only runs forward and is right for measuring how long something took. In C++, `create_wall_timer` uses steady time, `create_timer` uses the clock of the node. With simulated time you want the second one.

**Comparing** times of different clocks throws an error, and that is a good thing.

**Jumps.** When a bag starts again from the beginning (`--loop`), time goes backwards. tf2 throws its memory away and says so. A node with its own memory should do the same: register a jump callback with the clock.

**Fields.** `builtin_interfaces/Time` has seconds and nanoseconds. As a single decimal number, a 2026 date in seconds has only about 0.2 microseconds of resolution in 64 bits and is useless in 32 bits. Calculate with `Time` and `Duration` objects.

`message_filters` joins messages from several topics: `TimeSynchronizer` wants identical stamps, `ApproximateTimeSynchronizer` accepts a difference (`slop`).
@end
@ask You play a bag with `--clock`. Nine nodes have `use_sim_time:=true`, the tenth does not. What happens?
- The tenth node is faster
+ The tenth lives in the present and finds all data years or days too old
- Nothing, the bag fixes it
@why One node with the wrong clock is enough to break the chain. `ros2 param get use_sim_time` shows all nodes at once.
@next bags frames simulation
@doc https://design.ros2.org/articles/clock_and_time.html | Clock and time (design article)

# lifecycle
@pic Not just "on" and "off": first prepare everything, then start together.
size 660x184
node a 8,58 148x70 "Unconfigured" ivory "running, empty"
node b 262,58 136x70 "Inactive" yellow "ready, silent"
node c 504,58 148x70 "Active" lime "working"
line a b "configure" dy=-14
line b c "activate" dy=-14
text 330,166 "and back the same way" anchor=middle mute
@end
You start ten nodes. The camera needs four seconds to wake up. The navigation is ready after one, sees nothing, and drives off. That must not happen.

A **lifecycle node** (or *managed node*) starts in steps. First it is only there. Then somebody says `configure`: it reads its settings, opens the camera, reserves memory. Then `activate`: now it works. A manager can bring all nodes to the first step, check that nobody failed, and only then switch them on, in the right order. Nav2 works this way.

@play states

@lab graph
@try 1 ros2 run lifecycle lifecycle_talker
A lifecycle node. It runs, but says nothing.
@try 2 ros2 lifecycle get /lc_talker
In which state is it?
@see unconfigured
@try 2 ros2 lifecycle set /lc_talker configure
First step.
@see Transitioning successful
@try 2 ros2 lifecycle set /lc_talker activate
Second step. Look at terminal 1 now.
@see Transitioning successful
@try 2 ros2 lifecycle set /lc_talker deactivate
And quiet again, without ending the program. The camera would stay open.
@see Transitioning successful
@end

@code 1 python3 ~/cam.py
@see 
```py ~/cam.py
import rclpy
from rclpy.lifecycle import Node, State, TransitionCallbackReturn
from std_msgs.msg import String


class Cam(Node):
    def __init__(self):
        super().__init__('cam')
        self.pub = None
        self.timer = None

    def on_configure(self, state: State):
        self.pub = self.create_lifecycle_publisher(String, 'picture', 10)
        self.get_logger().info('camera is open')
        return TransitionCallbackReturn.SUCCESS     # FAILURE if it did not work

    def on_activate(self, state: State):
        self.timer = self.create_timer(1.0, lambda: self.pub.publish(String(data='click')))
        self.get_logger().info('pictures from now on')
        return super().on_activate(state)

    def on_deactivate(self, state: State):
        self.destroy_timer(self.timer)
        return super().on_deactivate(state)

    def on_cleanup(self, state: State):
        self.destroy_publisher(self.pub)
        self.get_logger().info('camera is closed')
        return TransitionCallbackReturn.SUCCESS


def main():
    rclpy.init()
    rclpy.spin(Cam())


if __name__ == '__main__':
    main()
```
@end

Try it in the demo: start it in terminal 1, then `ros2 lifecycle set /cam configure` and `activate` in terminal 2.

@work lifecycle

## Mistakes people make

- **A Nav2 node "does nothing".** Look at its state. If it is not *active*, read the log of the lifecycle manager. It says which node refused.
- **Work in the constructor.** Then the node does everything before anybody said `configure`. The constructor only declares parameters.
- **Making every node a lifecycle node.** For a small helper it is only more code. Use it for hardware and for everything that must start in order.

@deep errors, heartbeats, and who gives the orders
Four main states, and between them short *transition states* (`configuring`, `activating`, ...), in which your callbacks run. A callback answers `SUCCESS`, `FAILURE` (back to where it was) or `ERROR`. After an error, `on_error` may tidy up. If that fails as well, the node is *finalized*.

A *lifecycle publisher* sends only while the node is active. Normal publishers, timers and subscriptions know nothing about the state. Start and stop them yourself.

**Who gives the orders?** By hand with `ros2 lifecycle`. In a launch file with `LifecycleNode` and events (`ChangeState`), where one node is activated when another has reached a state; `autostart=True` does both steps at once. Or with a manager node such as `nav2_lifecycle_manager`, which takes a list of names.

**Heartbeats.** Nav2's manager also keeps a *bond* with every node. If one stops answering, it brings all others down in order, instead of letting the robot drive blind, and can bring them back up. For your own critical nodes, that is worth copying.

Each lifecycle node offers the services `~/change_state`, `~/get_state` and `~/get_available_transitions`, and publishes every change on `~/transition_event`. A robot can show the health of its parts with nothing but these.

ros2_control uses the same state machine inside for hardware and controllers.
@end
@ask A motor driver should open its port early, but the motors must not get power before everything is ready. Where does the power belong?
- Into the constructor
- Into `on_configure`
+ Into `on_activate`
@why `configure` prepares, `activate` makes it work. When the manager deactivates the node, the power goes off again, and the port stays open.
@next launch navigation composition
@doc ROS-Framework/nodes/Working-with-nodes/Managed-Nodes | Managed nodes

# composition
@pic Neighbours in one house hand things over the table. They do not have to send parcels.
size 660x206
box 12,12 400x180 ivory
text 32,40 "one process (container)" bold color=#1a1712
node a 28,70 132x64 "Camera" yellow
node b 266,70 132x64 "Detector" pink
line a b "a pointer" dots=1 dy=-14
node c 474,70 170x64 "Another process" white size=16
line 418,102 468,102 dash
text 559,166 "gets a copy, in bytes" anchor=middle mute
@end
Usually each node is a program of its own. If the camera sends 6 MB to a detector, the picture is packed, copied, unpacked. Thirty times per second, for every listener.

If both nodes live in **one process**, they can simply hand over the address: "The picture is there." Nothing is copied. A node that can be loaded into such a shared process is called a **component**, and the process a **container**. In ROS 1 this was called a *nodelet*.

@play copies

@lab graph
@try 1 ros2 run rclcpp_components component_container
Start an empty house.
@try 2 ros2 component types | grep -A 5 "^composition"
Which components are installed?
@see composition::Talker
@try 2 ros2 component load /ComponentManager composition composition::Talker
Let the first one move in.
@see Loaded component 1
@try 2 ros2 component load /ComponentManager composition composition::Listener
And the second.
@see Loaded component 2
@try 2 ros2 component list
Two nodes, one process.
@see /talker
@end

## In code

Only two things differ from a normal C++ node: the constructor takes `NodeOptions`, and a macro at the end announces the class. The same code still works as a program of its own.

@code
```cpp counter_component.cpp
#include <chrono>
#include <memory>
#include <utility>

#include "rclcpp/rclcpp.hpp"
#include "rclcpp_components/register_node_macro.hpp"
#include "std_msgs/msg/int64.hpp"

namespace demo
{
class Counter : public rclcpp::Node
{
public:
  explicit Counter(const rclcpp::NodeOptions & options) : Node("counter", options)
  {
    pub_ = create_publisher<std_msgs::msg::Int64>("count", 10);
    timer_ = create_timer(std::chrono::seconds(1), [this]() {
      auto msg = std::make_unique<std_msgs::msg::Int64>();
      msg->data = ++n_;
      pub_->publish(std::move(msg));  // give it away, so nobody has to copy it
    });
  }

private:
  int64_t n_ = 0;
  rclcpp::Publisher<std_msgs::msg::Int64>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};
}  // namespace demo

RCLCPP_COMPONENTS_REGISTER_NODE(demo::Counter)
```
@end

Load components from a [launch file](#concepts/launch):

```py vision.launch.py
from launch import LaunchDescription
from launch_ros.actions import ComposableNodeContainer
from launch_ros.descriptions import ComposableNode


def generate_launch_description():
    share = [{'use_intra_process_comms': True}]
    return LaunchDescription([ComposableNodeContainer(
        name='vision', namespace='', package='rclcpp_components',
        executable='component_container',
        composable_node_descriptions=[
            ComposableNode(package='usb_cam', plugin='usb_cam::UsbCamNode',
                           name='camera', extra_arguments=share),
            ComposableNode(package='image_proc', plugin='image_proc::RectifyNode',
                           name='rectify', extra_arguments=share),
        ])])
```

@work composition

## Mistakes people make

- **Forgetting `use_intra_process_comms`.** Then both nodes live together and still send parcels.
- **Publishing a reference.** Only `publish(std::move(unique_ptr))` hands the message over without a copy.
- **Everything into one container.** If one node crashes, all of them are gone. Keep the motor driver separate from the experimental vision code.
- **Looking for it in Python.** Containers load C++ classes only.

@deep kinds of containers, ownership, and when it is worth it
`component_container` runs all components in one thread: a slow one blocks the others. `component_container_mt` has several threads. `component_container_isolated` gives each component a thread and an executor of its own, usually the best choice. Since Lyrical, `--executor-type events-cbg` picks the new executor.

**How many copies exactly?** With a `unique_ptr` published: one subscriber that takes a `unique_ptr` gets the original. Several subscribers that take a `shared_ptr<const T>` share one. Mix both kinds, and copies are made where ownership must be exclusive. As soon as one more subscriber sits *outside* the process, the message is serialized for it as well.

**Transient local** topics work with intra-process communication only since Jazzy. Before, such a combination failed at start.

**When is it worth it?** For pictures and point clouds, always. For a `Twist`, never for speed, but fewer processes also save memory (each C++ node process costs some 15 to 30 MB) and start faster.

**By hand.** Without a container, write a `main()` that creates both nodes and adds them to one executor. Simple, and checked by the compiler. Loading at runtime uses `pluginlib`, so a wrong plugin name shows only when it runs.

**Type adaptation** goes one step further. The nodes exchange a `cv::Mat` or a GPU buffer directly, and it becomes a message only when somebody outside listens.
@end
@ask Which nodes gain most from sharing one process?
- A battery monitor and a lamp
+ A camera driver and the node that works on its pictures
- Two nodes on different computers
@why Large messages at a high rate are where copying costs. For small ones the difference cannot be noticed.
@next big-data executors cameras
@doc ROS-Framework/nodes/About-Composition | About composition
@doc ROS-Framework/nodes/Working-with-nodes/Writing-a-Composable-Node | Writing a composable node

# big-data
@pic Four ways to send less, or to copy less.
size 660x200
node a 10,46 146x92 "Send less" lime "smaller, rarer"
node b 176,46 146x92 "Filter" yellow "only what matters"
node c 342,46 146x92 "Share memory" sky "nobody copies"
node d 508,46 142x92 "Stay on the GPU" pink "nobody moves it" size=15
text 330,176 "try them from left to right" anchor=middle bold
@end
Text messages and drive commands are tiny. A camera, a depth camera and a 3D lidar together produce hundreds of megabytes per second. Then things begin to stutter, and it is rarely clear at once which topic is to blame. So first measure:

```sh
ros2 topic bw --all
```

@lab graph
@bg python3 ~/pictures.py
A node that sends pictures of 77 KB, ten times per second.
@try 1 ros2 topic bw /pictures
How much is it?
@see B/s
@try 1 ros2 topic hz /pictures
And how regular?
@see average rate
@try 2 python3 ~/small.py
A node in between that lets through only every fifth picture, at half the size.
@try 1 ros2 topic bw /pictures_small
Twenty times less, and a person watching will hardly notice.
@see B/s
@end

@code 2 python3 ~/small.py
@see 
```py ~/small.py
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class Small(Node):
    def __init__(self):
        super().__init__('small')
        self.n = 0
        self.pub = self.create_publisher(Image, 'pictures_small', qos_profile_sensor_data)
        self.create_subscription(Image, 'pictures', self.shrink, qos_profile_sensor_data)

    def shrink(self, img):
        self.n += 1
        if self.n % 5:
            return
        rows = [bytes(img.data[y * img.step:(y + 1) * img.step:2]) for y in range(0, img.height, 2)]
        self.pub.publish(Image(header=img.header, width=img.width // 2, height=img.height // 2,
                               encoding=img.encoding, step=img.width // 2, data=b''.join(rows)))


def main():
    rclpy.init()
    rclpy.spin(Small())


if __name__ == '__main__':
    main()
```
```py ~/pictures.py
import rclpy
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image

rclpy.init()
node = rclpy.create_node('pictures')
pub = node.create_publisher(Image, 'pictures', qos_profile_sensor_data)
img = Image(width=320, height=240, encoding='mono8', step=320, data=bytes(320 * 240))
node.create_timer(0.1, lambda: pub.publish(img))
rclpy.spin(node)
```
@end

## From easy to hard

1. **Send less.** Lower the rate (`topic_tools throttle messages /image 5.0`), the size, or compress. That solves nine out of ten cases.
2. **One process.** Sender and listener as [components](#concepts/composition) hand over a pointer.
3. **Shared memory between processes.** Loaned messages, see below.
4. **Leave it on the graphics card.** Buffers, new in Lyrical.

## Mistakes people make

- **Subscribing "just to look".** An open window with a raw picture on the laptop doubles the load of the robot's network.
- **A list of small objects.** `Point[] points` with 100,000 entries is slow to pack. Use a flat list of numbers, or `PointCloud2`.
- **Reliable, over Wi-Fi, large.** One lost packet, and the whole picture is sent again.

@deep content filters, keys, loaned messages, buffers and network settings
**Content filters.** A subscriber can say which messages it wants, and the others are not even delivered, often not even sent:

```cpp
rclcpp::SubscriptionOptions options;
options.content_filter_options.filter_expression = "data > %0";
options.content_filter_options.expression_parameters = {"80.0"};
auto sub = create_subscription<Float32>("temperature", 10, callback, options);
```

Fast DDS and Connext support it, Cyclone DDS and Zenoh do not. There, the client library filters after receiving.

**Topic keys.** Fifty motors on one topic, and with depth 1 a late listener gets only the last one that spoke. With a *key* (`@key` in an `.idl` file, for example the motor's number), QoS counts per key: the last message of *each* motor is kept. Fast DDS and Connext support it. Cyclone does not even match such topics with the others.

**Loaned messages.** `pub->borrow_loaned_message()` gives you memory that already belongs to the middleware. You write into it, and the subscriber in another process reads the same bytes. It works for types without open-ended lists or strings, with Fast DDS and data sharing switched on. For pictures that means a type with a fixed size.

**Buffers.** Since Lyrical, `uint8[]` fields are `rosidl::Buffer<uint8_t>` in C++. Normally they behave like a `std::vector`. With an installed backend, for example for CUDA, the bytes stay in the memory of the graphics card from publisher to subscriber. Subscribers without it receive a normal copy.

**Network.** Use a cable for everything larger than a scan. For UDP, larger kernel buffers (`net.core.rmem_max`) and a shorter `net.ipv4.ipfrag_time` prevent the well-known 30-second freeze after a lost fragment. Jumbo frames (MTU 9000) help for lidars and industrial cameras.
@end
@ask A camera picture is needed by one node on the robot and by a person at a laptop who only wants to look. What is a good solution?
- Send the raw picture to both
+ Raw inside the robot, compressed and at a low rate to the laptop
- Two cameras
@why The node on the robot gets full quality through memory. A person sees no difference between 30 raw and 10 compressed pictures per second, but the Wi-Fi does.
@next composition cameras measuring
@doc ROS-Framework/interfaces/topics/Working-with-topics/Content-Filtering-Subscription | Content filtering
@doc ROS-Framework/interfaces/Working-with-interfaces/Buffer-Backends/About-Buffer-Backends | Buffer backends

# realtime
@pic The average is the same. Only the lower one is real-time.
size 660x196
path "M20 74H640" width=3
path "M20 160H640" width=3
box 34,40 14x34 red r=3
box 104,40 14x34 red r=3
box 166,40 14x34 red r=3
box 246,40 14x34 red r=3
box 392,40 14x34 red r=3
box 412,40 14x34 red r=3
box 466,40 14x34 red r=3
box 536,40 14x34 red r=3
box 602,40 14x34 red r=3
box 34,126 14x34 lime r=3
box 106,126 14x34 lime r=3
box 178,126 14x34 lime r=3
box 250,126 14x34 lime r=3
box 322,126 14x34 lime r=3
box 394,126 14x34 lime r=3
box 466,126 14x34 lime r=3
box 538,126 14x34 lime r=3
box 610,126 14x34 lime r=3
text 326,30 "a gap: the arm jerks" anchor=middle bold color=red
@end
*Real-time* does not mean fast. It means **never late**. A drummer who plays 60 beats per minute is slow, but must not miss a single one.

A motor controller must calculate a new value every millisecond. If one is 20 ms late, the arm jerks, or a balancing robot falls over. It does not help that the other 999 were on time.

Normal Linux makes no promises. While your loop waits, it copies a file, answers the Wi-Fi and cleans up memory. Most of the time you notice nothing.

@play late

## Do you need it?

| What | How punctual | Where to run it |
|---|---|---|
| Vision, planning, navigation | 50 to 100 ms late does not matter | normal nodes, also Python |
| Wheels of an indoor robot | a few ms | [microcontroller](#concepts/microcontrollers), or a normal C++ node |
| Arm with 500 to 1000 Hz | well below 1 ms | ros2_control on a real-time kernel |
| Balancing, walking, force control | below 0.1 ms | the same, very carefully |

**The usual way for beginners:** give the punctual part to a microcontroller. It has nothing else to do, so it is punctual by nature.

## Three rules for a real-time loop

1. **Ask for nothing.** No `new`, no growing `vector`, no `std::string`, no message that grows. All memory is reserved before the loop begins.
2. **Wait for nothing.** No lock that another thread may hold for long, no file, no service, no log line.
3. **Be first.** A high priority, a core of your own, and a kernel that lets you through.

{{x6}} lets you break and then keep these rules, with measurements.

## Mistakes people make

- **Looking at the average.** Look at the *worst* case, over hours, with the camera and the network running.
- **Installing a real-time kernel and nothing else.** Without priority and without rules 1 and 2 nothing changes.
- **Real-time in Python.** Its memory cleaner stops the program whenever it likes.

@deep how to set it up: kernel, priority, memory, executor, and proof
**Kernel.** `PREEMPT_RT` has been part of the normal Linux kernel since version 6.12. Ubuntu offers it as a package, and other distributions as an option. Check with `uname -v`.

**Permission.** In `/etc/security/limits.d/99-realtime.conf`:

```ini
@realtime - rtprio 98
@realtime - memlock unlimited
```

and add your user to the group `realtime`.

**In the program,** at the start of the critical thread:

```cpp
#include <pthread.h>
#include <sys/mman.h>

mlockall(MCL_CURRENT | MCL_FUTURE);          // never swap my memory out
sched_param p{};
p.sched_priority = 80;                       // 1 to 99
pthread_setschedparam(pthread_self(), SCHED_FIFO, &p);
```

`isolcpus` in the kernel's command line and `taskset` keep a core free for it. Turn off frequency scaling (governor `performance`) and deep sleep states.

**With rclcpp.** Critical callbacks in their own group, own executor and own thread. Publish through `realtime_tools::RealtimePublisher`, which hands the message to a normal thread. Exchange data with a lock-free buffer or `try_lock`. An allocator such as TLSF makes the time for memory predictable when you cannot avoid it.

**Priority inversion.** A thread of low priority holds a lock, a middle one runs, the high one waits for both. Use mutexes with priority inheritance (`PTHREAD_PRIO_INHERIT`).

**Proof.** `cyclictest -m -p 80 -i 1000 -D 1h` measures the computer, while `stress-ng` loads it. Then measure your own loop: write the wake-up times into a reserved array and look at the maximum. And try the [tools for allocation](#concepts/measuring).
@end
@ask A control loop runs at 1000 Hz with an average delay of 0.05 ms. Once a minute it is 30 ms late. Is that real-time?
- Yes, the average is excellent
+ No, the worst case counts
- Only on weekdays
@why 30 ms without a new command is enough for an arm to jerk visibly. A steady 0.5 ms would be better than this.
@next executors microcontrollers control
@doc Capabilities/Motion-planning/Real-Time-Programming | Real-time programming

# measuring
@pic Do not guess where the time goes. Put a stopwatch at each door.
size 660x178
node a 10,46 122x62 "Camera" yellow
node b 182,46 122x62 "Detector" pink
node c 354,46 122x62 "Planner" sky
node d 526,46 122x62 "Motors" lime
line a b dots=1
line b c dots=1
line c d dots=1
text 158,148 "4 ms" anchor=middle bold
text 330,148 "118 ms" anchor=middle bold color=red
text 502,148 "9 ms" anchor=middle bold
@end
"The robot reacts slowly." Everybody has an opinion about the reason. Usually all of them are wrong. Measuring takes ten minutes and saves days.

Four questions, four commands:

| Question | Command |
|---|---|
| How often does it come? | `ros2 topic hz /scan` |
| How much data is it? | `ros2 topic bw /scan` |
| How old is it when it arrives? | `ros2 topic delay /scan` |
| Who uses the processor? | `top`, then `1` and `H` |

@lab graph
@bg ros2 launch kit_sim world.launch.py world:=room
@try 1 ros2 topic hz /scan
The rate. Look at `max` and `std dev` too: a regular 10 Hz is not the same as a jumpy one.
@see average rate
@try 1 ros2 topic bw /scan
The size.
@see B/s
@try 1 ros2 topic delay /scan
The age. This needs a header with a time stamp.
@see average delay
@try 2 python3 ~/chain.py
Measure a chain of two nodes: how old is the original scan when the command comes out?
@see worst
@end

@code 2 python3 ~/chain.py
@see worst
```py ~/chain.py
import rclpy
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.qos import qos_profile_sensor_data
from rclpy.time import Time
from sensor_msgs.msg import LaserScan


class Chain(Node):
    def __init__(self):
        super().__init__('chain', parameter_overrides=[Parameter('use_sim_time', value=True)])
        self.ages = []
        self.create_subscription(LaserScan, 'scan', self.look, qos_profile_sensor_data)
        self.create_timer(2.0, self.tell)

    def look(self, scan):
        min(r for r in scan.ranges if r > 0)     # the work of this node
        age = (self.get_clock().now() - Time.from_msg(scan.header.stamp)).nanoseconds / 1e6
        self.ages.append(age)

    def tell(self):
        if self.ages:
            a = sorted(self.ages)
            self.get_logger().info(f'{len(a)} scans, middle {a[len(a) // 2]:.1f} ms, worst {a[-1]:.1f} ms')


def main():
    rclpy.init()
    rclpy.spin(Chain())


if __name__ == '__main__':
    main()
```
@end

**The trick:** every node copies the *stamp of the input* into its output. Then the last one in the chain can see how old the original measurement is, with one subtraction.

## Mistakes people make

- **Only the average.** The worst case and the 99th percentile tell the truth.
- **Measuring with the thing you measure.** `ros2 topic hz` is a Python program. For big or very fast topics it cannot keep up and shows too little.
- **Improving first, measuring later.** Then you do not know whether it helped.
- **Comparing two computers whose clocks differ.** The age becomes negative. [Synchronise them first](#concepts/time).

@deep tracing, topic statistics, service introspection and profilers
**Tracing.** `ros2_tracing` writes down every publish, take and callback, with almost no cost, through LTTng in Linux:

```sh
sudo apt install ros-lyrical-ros2trace ros-lyrical-tracetools-analysis
ros2 trace --session-name slow     # start this, then your robot, Enter to stop
```

`tracetools_analysis` turns it into tables: duration of every callback, waiting times, whole chains. This finds things that nothing else finds, such as a callback that waits 80 ms behind another one.

**Topic statistics.** A C++ subscription can publish its own numbers (age and period: average, minimum, maximum, deviation) on `/statistics`. Switch it on in `SubscriptionOptions::topic_stats_options`.

**Introspection.** Services and actions can publish each call as an event. `ros2 service echo` and `ros2 action echo` show them, with times.

**Profilers.** `perf top` for the whole computer, `perf record -g` with a flame graph for one program, `py-spy top --pid <pid>` for Python, without a change to the program. `heaptrack` for memory, `strace -c` for system calls.

**Allocations in a loop.** In C++, {{x6}} shows how to catch them. `osrf_testing_tools_cpp` contains a checker for tests that fails when a function reserves memory.

**Look at the network** with `iftop`, `nethogs` and Wireshark, which understands the DDS protocol (RTPS).
@end
@ask A robot brakes too late. Lidar 10 Hz, planner 5 ms, motors quick. `ros2 topic delay` at the planner shows 400 ms. Where do you look?
- At the motors
+ Between lidar and planner: a queue, the network or a clock
- At the battery
@why The scan is already old when it arrives. A long queue (depth) of a slow callback, Wi-Fi in between, or clocks that differ. All of these can be checked in minutes.
@next debugging executors time
@doc Developer-Tools/Introspection-and-analysis/Tracing/ROS2-Tracing-Trace-and-Analyze | Trace and analyse
@doc ROS-Framework/interfaces/topics/About-Topic-Statistics | Topic statistics

# security
@pic Without keys, everybody on the network may drive. With keys, only those with a pass.
size 660x206
icon person 20,20 78 red
text 60,124 "stranger" anchor=middle bold
icon person 20,130 62 lime
line 104,60 284,86 dash
path "M184 58l22 22M206 58l-22 22" color=red width=6
line 90,160 284,124 dots=1
icon lock 296,52 100 yellow
line 404,102 470,102 dots=1
icon robot 486,46 112 sky
@end
By default, ROS 2 is open. Whoever is on the same network can read your camera and send `/cmd_vel`. In a closed lab that is fine. At a trade fair, in a hospital or on a farm it is not.

**SROS 2** switches on what the DDS middleware already contains: nodes show a passport (*authentication*), messages are encrypted, and for each node it is written down what it may do (*access control*).

The keys lie in a folder, the **keystore**. Each node gets its own part of it, called an **enclave**.

@lab none
@try 1 ros2 security create_keystore ~/keys
Make a keystore. It also creates your own authority, which signs all passes.
@see keystore
@try 1 ros2 security create_enclave ~/keys /demo/talker && ros2 security create_enclave ~/keys /demo/listener
Two passes.
@see enclave
@try 1 export ROS_SECURITY_KEYSTORE=~/keys ROS_SECURITY_ENABLE=true ROS_SECURITY_STRATEGY=Enforce; ros2 run demo_nodes_py talker --ros-args --enclave /demo/talker
Start a protected talker. `Enforce` means: without a valid pass, do not even start.
@see Publishing
@try 2 ros2 run demo_nodes_py listener
Somebody without a pass listens. The message is there, but not for them.
@try 2 export ROS_SECURITY_KEYSTORE=~/keys ROS_SECURITY_ENABLE=true ROS_SECURITY_STRATEGY=Enforce; ros2 run demo_nodes_py listener --ros-args --enclave /demo/listener
With a pass it works.
@see I heard
@end

## Start with the simple things

Encryption is the last step, not the first. Most robots are open because of these:

1. **The password is `raspberry`** or `ubuntu`. Change it. Better, allow [ssh](#concepts/robot-network) only with keys.
2. **The robot is on the company or guest Wi-Fi.** Give it a network of its own.
3. **A port is open to the internet.** Never do that. Use a VPN.
4. **The software is three years old.** Install security updates, and test them on a second robot first.
5. **Nobody can stop it.** A red button that cuts the motor power does not care about hackers or bugs.

## Mistakes people make

- **Mistaking `ROS_DOMAIN_ID` for protection.** Anybody can try all 232 numbers in a second.
- **The keystore in Git.** The private keys are then public. On the robot, copy only the enclaves it needs, and never the authority's private key.
- **`Permissive` forever.** With this strategy, nodes without a pass still start. Good for the change, dangerous as a permanent state.

@deep what is encrypted, permissions, costs, and Zenoh
Three parts of the DDS Security standard are at work. *Authentication*: certificates (X.509) signed by your authority. *Access control*: two signed XML files, `governance.xml` for the whole domain and `permissions.xml` per enclave. *Cryptography*: AES-GCM for the content.

**What stays visible?** With the standard settings, topic names and the existence of participants can be seen during discovery, unless the governance file asks for protected discovery. Contents cannot.

**Finer rights.** `ros2 security generate_policy my_policy.xml` watches a running system and writes down who uses what. Tidy it up by hand, then `ros2 security create_permission` signs it. From then on, a listener that suddenly wants to publish `/cmd_vel` is refused.

**Costs.** The start takes longer, because everybody checks everybody. For small messages, encryption is hardly noticeable. For raw pictures it costs a good part of a core, and shared memory is not used in every configuration. Measure.

**Certificates end.** They have an expiry date, by default years away. Put it in a calendar, or a whole fleet will stand still on the same morning.

**Zenoh** protects differently: TLS or mutual TLS between routers, and access rules in the router's configuration. `ros2 security` prepares keys for it as well in newer versions.

Security is more than communication: signed images, a separate user without root for the nodes, a read-only file system, and a list of the parts you use and their known holes. The Robot Cybersecurity community and the ROS 2 Security Working Group collect threats and recipes.
@end
@ask Your robot will be shown at a fair, with public Wi-Fi around it. What is the most important first step?
- Encrypt all topics
+ Its own closed network and changed passwords
- A hidden topic name
@why Whoever cannot reach the robot cannot attack it. Encryption is a good second wall, not the first.
@next discovery robot-network deploy
@doc Developer-Tools/Launch/Security/About-Security | About security
@doc Developer-Tools/Launch/Security/Introducing-ros2-security | Setting up security
