# a1

You need two things to drive a robot: something that moves, and something that tells it where to go. In ROS 2 those are two separate programs. You will start both.

## Start the simulator

ROS 2 programs come in **packages**. To start one you name the package and the program inside it:

```sh
ros2 run <package> <program>
```

The package `turtlesim` holds a small robot simulator. Its robot is a turtle, a tradition in robotics that goes back to the 1940s.

@do Run this in terminal 1. Type it yourself, or press Run.
@run 1 ros2 run turtlesim turtlesim_node
@hint Click inside terminal 1 first, so your typing goes there.
@deep
`ros2 run` looks through every package it knows about, finds the program and starts it as an ordinary Linux process. It knows about packages because this terminal has *sourced* ROS 2. You will do that yourself in {{c1}}.
@end

## Start a driver

The simulator is still running, so terminal 1 is busy. That is normal: a robot has many programs running at once, and each one keeps a terminal.

Use terminal 2 for the driver. It reads your keyboard and turns key presses into movement commands.

@do Start the keyboard driver in terminal 2.
@run 2 ros2 run turtlesim turtle_teleop_key

## Drive

Click inside terminal 2 and press the arrow keys. Up drives forward, left and right turn.

The keys only work while terminal 2 is selected, because that is where the driver is reading.

@do Drive the turtle well away from the middle, about a quarter of the way across the window.
@hint Press Up several times. If nothing happens, click inside terminal 2 and try again.
@solve keys 2 UP
@solve wait 900
@solve keys 2 UP
@solve wait 900
@solve keys 2 UP
@solve wait 900

## See what connects them

Open the **Graph** view above the terminals and keep driving. The two rounded shapes are your two programs, called **nodes**. The box between them is a **topic**: a named channel that carries messages.

Every dot is one message.

@ask The two programs were started separately. How does the driver reach the turtle?
- The driver calls a function inside the simulator
- Both programs were started by the same user
+ Both use the same topic name, /turtle1/cmd_vel
- The terminal passes the keys along
@why They only share a topic name and a message type. Neither program knows that the other exists, so you can replace either one without touching the other. That is the main idea of ROS.
@deep
There is no central server in ROS 2. Each program announces its topics on the network, and matching ones connect directly to each other. The part that does this is called the *middleware*. By default it speaks DDS, a standard also used in aircraft and trains.
@end

## Stop one, keep the other

Press **Ctrl+C** in terminal 2 to stop the driver.

@do Stop the driver, but leave the simulator running.
@hint Click inside terminal 2, hold Ctrl and press C.
@solve stop 2
@deep
The turtle did not crash when its driver went away. It simply stopped receiving messages. On a real robot this matters: one failed program should not take the rest down with it.
@end

@recap
- `ros2 run <package> <program>` starts a program
- A running program is a **node**, and nodes talk through named **topics**
- Nodes do not know about each other, only about topic names and message types
- **Ctrl+C** stops the program in the selected terminal
@end

# a2

Someone left this robot running and went home. The turtle is driving by itself. Before you touch anything, find out what is running and who is in charge.

## List the nodes

`ros2 node list` prints every node that is running right now, in any terminal, on any computer in reach.

@do List the running nodes.
@run 1 ros2 node list

## Ask a node about itself

Pick a node and ask for details:

```sh
ros2 node info /turtlesim
```

Read the answer from the top. **Subscribers** are topics the node listens to. **Publishers** are topics it sends on. Skip the long list of services for now.

@do Ask the turtlesim node for its details.
@run 1 ros2 node info /turtlesim

## Read the answer

@ask Which topic does /turtlesim listen to for movement commands?
- /turtle1/pose
+ /turtle1/cmd_vel
- /rosout
- /turtle1/color_sensor
@why It is under Subscribers. The name is short for "command velocity". You will meet cmd_vel on almost every mobile robot. The pose is under Publishers: the turtle reports where it is.

## List the topics

Now look at the channels instead of the programs. The `-t` option adds the type of message each topic carries.

@do List the topics with their types.
@run 1 ros2 topic list -t
@hint The option is a dash and a lower-case t, after the word list.
@deep
Two topics are always there. `/rosout` collects log messages from every node. `/parameter_events` announces changed settings. You can ignore both for now.
@end

## Find who is driving

One topic, several possible senders. `ros2 topic info` counts them, and `--verbose` names them:

```sh
ros2 topic info <topic> --verbose
```

@do Find out which node publishes on /turtle1/cmd_vel.
@key 1 ros2 topic info /turtle1/cmd_vel --verbose
@hint Use the command above, with /turtle1/cmd_vel as the topic.
@hint In the answer, look for the entry with "Endpoint type: PUBLISHER". Its node name is a few lines higher.

## Name the culprit

@ask Which node is driving the turtle?
- /turtlesim
- /turtle1
+ /draw_square
- Nobody, it drifts
@why /draw_square is the only publisher on the topic. You found it without reading a single line of code. This works on any robot.

## Take over

The program behind that node has a process name, like any Linux program. `pkill` stops a process by name.

@do Stop the node that is drawing. Leave /turtlesim running.
@key 1 pkill draw_square
@hint pkill takes the name of the program: here it is the node name without the slash.
@deep
`pkill` sends the process a polite request to end, called SIGTERM. The node leaves the graph and the other nodes notice within moments. Normally you would press Ctrl+C where it was started, but you will not always have that terminal.
@end

@recap
- `ros2 node list` shows what is running
- `ros2 node info <node>` shows what a node sends and receives
- `ros2 topic list -t` shows the channels and their message types
- `ros2 topic info <topic> --verbose` names every sender and receiver
@end

# a3

The turtle is moving again, and this time it is supposed to. You will listen in on what it says about itself.

## Listen to a topic

`ros2 topic echo` prints every message on a topic until you stop it.

@do Watch where the turtle says it is.
@run 1 ros2 topic echo /turtle1/pose
@deep
You forgot the name of the topic? Type only `ros2 topic echo`. In Lyrical, a list opens. Type a few letters or use the arrow keys, and press Enter. It also works for `ros2 topic info`, `hz`, `bw` and `type`, for `ros2 node info`, `ros2 param get`, `ros2 interface show` and `ros2 run`. On your own computer, it needs the small program `fzf`: `sudo apt install fzf`.
@end

## Stop the flood

Messages arrive faster than you can read. Stop the printing with **Ctrl+C**. For a single message, add `--once`.

@do Stop the echo, then print exactly one pose.
@solve stop 1
@key 1 ros2 topic echo /turtle1/pose --once
@hint First press Ctrl+C in terminal 1. Then use the same command with --once at the end.

## Know the message

Every topic carries one **type** of message, and the type fixes its fields. Look one up with `ros2 interface show`:

```sh
ros2 interface show turtlesim_msgs/msg/Pose
```

@do Show the definition of the pose message.
@run 1 ros2 interface show turtlesim_msgs/msg/Pose
@deep
`float32` is a 32-bit decimal number. That is why you sometimes see values like 5.544444561004639: the nearest number that 32 bits can hold. Angles in ROS are always in radians and distances in metres, by convention. It is written down in a document called REP 103.

On Jazzy, Kilted and older versions, this type is called `turtlesim/msg/Pose`. In Lyrical, the messages of the turtle moved into a package of their own, `turtlesim_msgs`. Many examples on the web still have the old name.
@end

## Pick one field

`--field` prints just the part you care about.

@do Print only the x value of the pose, over and over.
@key 1 ros2 topic echo /turtle1/pose --field x
@hint Add --field x to the echo command.

## Measure the rate

A sensor that sends too slowly is as bad as one that is broken. `ros2 topic hz` measures how many messages arrive each second.

@do Stop the echo and measure the rate of /turtle1/pose. Let it run for a few seconds.
@solve stop 1
@key 1 ros2 topic hz /turtle1/pose
@solve wait 2600
@hint The command is ros2 topic hz, followed by the topic.

## Do the sum

A pose message is 24 bytes on the wire: five numbers of 4 bytes and a 4-byte header.

@ask About how much data does this topic use each second?
- 24 bytes
+ 1.5 kilobytes
- 62 kilobytes
- 1.5 megabytes
@why 62 messages of 24 bytes is about 1.5 KB each second. You can check it with ros2 topic bw. A camera image is closer to a megabyte per message, which is why cameras cause trouble on Wi-Fi and poses do not.

@recap
- `ros2 topic echo` prints messages, `--once` prints one, `--field` prints a part
- `ros2 interface show <type>` explains what the fields are
- `ros2 topic hz` measures the rate, `ros2 topic bw` the data
- Units are metres, seconds and radians
@end

# a4

So far a program did the driving. Now you publish the commands yourself, straight from the terminal. It is the fastest way to test whether a robot listens.

## Learn the command message

Movement commands use the type `geometry_msgs/msg/Twist`. Look at it first.

@do Show the definition of the Twist message.
@run 1 ros2 interface show geometry_msgs/msg/Twist
@deep
A robot on wheels only uses two of the six numbers. `linear.x` is speed forward, in metres per second. `angular.z` is turning speed, in radians per second, with left as positive. The other four are for drones and walking robots.
@end

## Send one command

To publish a message you give the topic, the type and the values:

```sh
ros2 topic pub --once <topic> <type> "<values>"
```

The values are written as `{name: value}`. **There must be a space after each colon.** Fields you leave out are zero.

@do Send one command that drives forward and left.
@run 1 ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.8}}"

## Break it on purpose

You will make this mistake one day, so make it now, while it is cheap. Leave out the space after a colon.

@do Run this and read the error.
@run 1 ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x:2.0}}"
@deep
The values are YAML, a text format that uses a colon *and a space* to separate names from values. Without the space, YAML reads `x:2.0` as one long name. ROS then looks for a field with that name and does not find one.
@end

## Keep it moving

The turtle stopped after one second. That is a safety feature: if commands stop coming, a robot should stop too. To keep moving, keep sending.

`--rate 2` sends the same message twice a second until you press Ctrl+C.

@do Make the turtle drive in a full circle.
@key 1 ros2 topic pub --rate 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.8}}"
@solve wait 4500
@hint Take the command that worked and replace --once with --rate 2.

## Design a circle

Speed and turning together set the size of the circle:

> radius = linear speed ÷ angular speed

@do Stop the turtle, then drive a circle with a radius of exactly 2.
@solve stop 1
@key 1 ros2 topic pub --rate 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.0}}"
@solve wait 7500
@hint Any two numbers will do, as long as the first is twice the second.
@hint If the turtle hits the wall, call the turtle back with: ros2 service call /reset std_srvs/srv/Empty

@recap
- `ros2 topic pub --once` sends one message, `--rate` keeps sending
- Values are YAML: always a space after the colon
- Robots stop when commands stop, on purpose
- radius = linear.x ÷ angular.z
@end

# a5

One robot is running. You are going to add a second one that uses exactly the same program. Without care, they get in each other's way.

## Cause a clash

A turtlesim is already running in terminal 1. Start another in terminal 2, then list the nodes in terminal 3.

@do Start a second turtlesim in terminal 2 and list the nodes in terminal 3.
@run 2 ros2 run turtlesim turtlesim_node
@run 3 ros2 node list

## Feel the problem

Both windows are called `/turtlesim`, and ROS warns you about it. Worse, both listen to the same topic.

@do Send one movement command and watch both windows.
@run 3 ros2 topic pub --once -w 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}}"
@deep
`-w 2` waits until two receivers are connected before sending. Without it, a one-off message can be sent before everyone has been found, and get lost. Remember this when a `--once` command seems to do nothing.
@end

## Give it its own space

Every node can be started in a **namespace**. It works like a folder: the node and all its topics move inside it.

```sh
ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/blue
```

Everything after `--ros-args` is for ROS, not for the program. `-r` means *remap*: replace one name with another. `__ns` has two underscores.

@do Stop the second turtlesim, then start it again in the namespace /blue.
@solve stop 2
@key 2 ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/blue
@hint Press Ctrl+C in terminal 2 before you start it again.

## Look at the names

@do List the topics and find the ones that belong to blue.
@key 3 ros2 topic list
@hint You used this command in {{a2}}.

## Drive only the blue one

The keyboard driver publishes on `turtle1/cmd_vel`. To reach the blue robot, that name has to become `/blue/turtle1/cmd_vel`. There are two ways: put the driver in the same namespace, or remap that one topic.

@do Start a keyboard driver in terminal 3 that moves only the blue turtle, and drive it.
@key 3 ros2 run turtlesim turtle_teleop_key --ros-args -r __ns:=/blue
@solve keys 3 UP
@solve wait 900
@solve keys 3 UP
@solve wait 900
@hint The simplest way is the same option you used for the simulator: --ros-args -r __ns:=/blue
@hint Remapping one topic also works: --ros-args -r turtle1/cmd_vel:=/blue/turtle1/cmd_vel

## Slash or no slash

A name that starts with `/` is **absolute** and never moves. A name without it is **relative** and moves with the namespace.

@ask A node in namespace /blue subscribes to "scan" and to "/map". What are the full names?
- /scan and /map
- /blue/scan and /blue/map
+ /blue/scan and /map
- /scan and /blue/map
@why Good programs use relative names for things each robot has, like its lidar, and absolute names for things all robots share, like the map. If you write a node with "/scan" in it, nobody can run two of your robots.

@recap
- Two nodes with the same name is a mistake waiting to happen
- `--ros-args -r __ns:=/name` puts a node and its topics in a namespace
- `--ros-args -r old:=new` renames a single topic
- Relative names move with the namespace, absolute names do not
@end

# a6

@report
**Kit does not react to the keyboard.** The keyboard node is running in terminal 1. The motor driver is running and shows no errors. It worked last week, before somebody "tidied up the names".

Get Kit moving again, and prove it by driving one metre.
@end

## Find out why Kit is deaf

There are no steps this time. Everything you need is in the levels before this one. Work like this:

1. Look at what is running and which topics exist
2. Compare what the keyboard *sends on* with what the driver *listens to*
3. Change one thing, then test again

Terminals 2 and 3 are free. You can stop and restart what runs in terminal 1.

@goal The keyboard node reaches the motor driver
@goal Nothing else is sending drive commands
@goal Kit has driven one metre
@hint Compare ros2 node info /base_driver with ros2 node info /teleop_twist_keyboard. Which topic is each one using?
@hint The driver listens to /base/cmd_vel. The keyboard publishes on /cmd_vel. Restart the keyboard node with a remap.
@hint If Kit twitches but does not move, count the publishers: ros2 topic info /base/cmd_vel --verbose
@hint The node parking_brake sends zeros 20 times a second. Stop it with: pkill -f parking_brake
@key 2 ros2 node info /base_driver
@key 2 ros2 topic info /base/cmd_vel --verbose
@key 2 pkill -f parking_brake
@solve stop 1
@key 1 ros2 run teleop_twist_keyboard teleop_twist_keyboard --ros-args -r cmd_vel:=/base/cmd_vel
@solve keys 1 i
@solve wait 500
@solve keys 1 i
@solve wait 500
@solve keys 1 i
@solve wait 500
@solve keys 1 i
@solve wait 500
@solve keys 1 i
@solve wait 500
@solve keys 1 i
@solve wait 900

@debrief
There were two faults, and the first one hid the second.

**The names did not match.** The driver had been moved to `/base/cmd_vel`, but the keyboard still published on `/cmd_vel`. Nothing reports an error for this, because a topic without a listener is perfectly legal. `ros2 topic info` gives it away: one side has a count of zero.

**A second node was sending zeros.** `parking_brake` published "stop" 20 times a second on the same topic. ROS has no priority between publishers. The last message wins, and the brake almost always had the last word.

When a robot does not move, ask two questions: does the command arrive, and is it the only one?
@end
