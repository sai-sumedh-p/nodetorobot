# b1

A topic is a broadcast: it keeps going, and nobody answers. Sometimes you want the opposite. You ask once, and you want one answer. That is a **service**.

## See who takes questions

Terminal 1 is free, and a turtlesim is already running.

`ros2 service list` shows every service on offer. Each node also has a few standard ones for its settings, so the list is long. Look at the short names at the top and bottom.

@do List the services with their types.
@run 1 ros2 service list -t
@deep
Six services per node, such as `/turtlesim/get_parameters`, come for free. They are how `ros2 param` talks to a node. You will use them in the next level without noticing.
@end

## Read the form

A service has two messages: the **request** you send and the **response** you get. In the definition, three dashes separate them.

@do Show the definition of turtlesim_msgs/srv/Spawn.
@run 1 ros2 interface show turtlesim_msgs/srv/Spawn

## Ask for another turtle

Calling a service looks like publishing a message: name, type, values.

```sh
ros2 service call <service> <type> "<values>"
```

@do Ask for a new turtle called leo at x 2, y 2.
@run 1 ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 2.0, y: 2.0, theta: 0.0, name: 'leo'}"
@deep
The call waits until the answer arrives. If no node offers the service, it waits forever and says so. That is the main risk of services: your program can hang because another one is missing. You will handle that in code in {{e3}}.
@end

## Change the pen

turtle1 has its own service for its pen: `/turtle1/set_pen`. Look up its type in the list, then its fields.

@do Give turtle1 a thick red pen: at least 5 wide, red above 200, green and blue below 80.
@key 1 ros2 interface show turtlesim_msgs/srv/SetPen
@key 1 ros2 service call /turtle1/set_pen turtlesim_msgs/srv/SetPen "{r: 255, g: 30, b: 30, width: 6}"
@hint The type is turtlesim_msgs/srv/SetPen. Use ros2 interface show to see its fields.
@hint You only need r, g, b and width. Fields you leave out are zero.

## Move without a trace

`/turtle1/teleport_absolute` puts the turtle anywhere at once, but it draws a line on the way. Lift the pen first, by setting its field `off` to 1.

> There is a catch. In YAML the words `on`, `off`, `yes` and `no` mean true and false. As a field name, `off` needs quotes: `'off': 1`.

@do Put turtle1 near the top right corner, x 9 and y 9, without leaving a line.
@key 1 ros2 service call /turtle1/set_pen turtlesim_msgs/srv/SetPen "{'off': 1}"
@key 1 ros2 service call /turtle1/teleport_absolute turtlesim_msgs/srv/TeleportAbsolute "{x: 9.0, y: 9.0, theta: 0.0}"
@hint Two calls: set_pen with 'off': 1, then teleport_absolute.
@hint If you left a line by accident, wipe the window with: ros2 service call /clear std_srvs/srv/Empty

## Pick the right tool

@ask A camera delivers 30 pictures each second. Why is a service the wrong way to get them?
- Services cannot carry pictures
+ You would have to ask 30 times a second and wait each time
- Only one node may use a service
- Services are not reliable
@why Data that keeps flowing belongs on a topic. Use a service for things that happen now and then and finish quickly: spawn, reset, save, switch a light on.

@recap
- A service is one request and one response
- `ros2 service list -t`, then `ros2 interface show <type>`, then `ros2 service call`
- A call waits until somebody answers
- Streams go on topics, quick questions go to services
@end

# b2

Robots have hundreds of settings: speeds, sizes, colours, serial ports. In ROS 2 each node keeps its own settings, called **parameters**, and you can change them while it runs.

## List the settings

A turtlesim is running in terminal 1. Use terminal 2.

@do List the parameters of all nodes.
@run 2 ros2 param list

## Read one

@do Read the red part of the background colour.
@run 2 ros2 param get /turtlesim background_r

## Change it live

@do Make the background clearly more red. Set background_r to 180 or more.
@key 2 ros2 param set /turtlesim background_r 200
@hint It is ros2 param set, then the node, the name and the value.

## Meet the strict type

Try the same with a decimal point.

@do Run this and read the answer.
@run 2 ros2 param set /turtlesim background_r 200.0
@deep
A parameter keeps the type it was created with. For ROS, `200` is an integer and `200.0` is a double, and it never converts one to the other. The reverse is the more common trap: a speed that expects `1.0` refuses `1`, and a node started with the wrong type in its settings file stops with an error.
@end

## Save the settings

`ros2 param dump` prints all settings of a node as YAML. The `>` sign sends what a command prints into a file.

@do Save the settings of /turtlesim to a file called sim.yaml.
@run 2 ros2 param dump /turtlesim > sim.yaml

## Start with your settings

Settings live inside the running node. Restart it and they are gone, unless you hand them over:

```sh
ros2 run <package> <program> --ros-args --params-file <file>
```

@do Stop the turtlesim in terminal 1, then start it again there with sim.yaml.
@solve stop 1
@key 1 ros2 run turtlesim turtlesim_node --ros-args --params-file sim.yaml
@hint Click in terminal 1 and press Ctrl+C. Then run it with --params-file sim.yaml at the end.
@deep
Open the file with `cat sim.yaml`. The first line is the node's name and the second is always `ros__parameters`, with **two** underscores. If either is wrong, ROS ignores the file without a word. It is one of the most common reasons why "my settings do nothing".
@end

## One setting, no file

@ask You want to start a node with one different setting and no file. What works?
- ros2 run pkg node speed=0.5
+ ros2 run pkg node --ros-args -p speed:=0.5
- ros2 run pkg node --speed 0.5
- ros2 param set node speed 0.5, before starting it
@why -p sets one parameter, with := between name and value. The last answer fails because the node must be running before you can set anything on it.

@recap
- `ros2 param list`, `get`, `set` work on a running node
- Types are strict: 1 is not 1.0
- `ros2 param dump` saves settings, `--params-file` loads them
- The file needs the node's name and `ros__parameters`
@end

# b3

"Drive to the kitchen" is not a quick question. It takes a while, you want to know how it is going, and you may change your mind. For that there are **actions**.

## Find the action

@do List the actions with their types.
@run 2 ros2 action list -t

## Read its three parts

An action has three messages: the **goal** you send, the **result** at the end, and **feedback** on the way.

@do Show the definition of the turtle's rotate action.
@run 2 ros2 interface show turtlesim_msgs/action/RotateAbsolute

## Send a goal

`theta` is the direction to face, in radians. 3.14 is half a turn.

@do Turn the turtle to face left, and watch the feedback.
@run 2 ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: 3.0}" --feedback

## Change your mind

A goal can be cancelled at any time. In the terminal, press **Ctrl+C** while it is running.

@do Send a goal in the other direction and cancel it before it finishes.
@run 2 ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: -0.5}"
@solve stop 2
@hint You have about three seconds. Press Ctrl+C in terminal 2 while the turtle is turning.
@deep
Cancelling is a request, not an order. The node decides whether and when to stop, so it can finish cleanly: put down what it carries, slow down first. The status tells you how it ended: succeeded, canceled or aborted.
@end

## Choose: a battery

@ask A robot reports its battery level once a second to anyone interested. Which one fits?
+ A topic
- A service
- An action
@why It repeats, nobody answers, and any number of nodes may listen.

## Choose: a drive

@ask "Go to room 12." It takes three minutes, and an operator may stop it. Which one fits?
- A topic
- A service
+ An action
@why It takes time, has progress worth showing, and must be possible to cancel. Navigation in ROS 2 is an action, and you will use exactly this in track 9.

## Choose: a lamp

@ask "Switch the work light on" and tell me if it worked. Which one fits?
- A topic
+ A service
- An action
@why It is over in a moment and has one clear answer.

@recap
- An action is a goal, feedback along the way and a result
- `ros2 action send_goal ... --feedback` runs one from the terminal
- Goals can be cancelled, and the node decides how to stop
- Streams: topic. Quick questions: service. Long jobs: action.
@end

# b4

When a robot misbehaves, the interesting part is already over. Two tools let you go back: the **log**, which says what programs noticed, and the **bag**, which keeps what they said to each other.

## Provoke a warning

Nodes report what they do, each line with a level: debug, info, warn, error or fatal. Open the **Log** view. It collects them from every node through the topic `/rosout`.

@do Drive the turtle into a wall and find the warning in the log.
@run 2 ros2 topic pub -r 2 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 3.0}}"
@solve wait 3500
@hint Let the command run for a few seconds. The turtle drives right until it hits the edge.
@deep
Pick a level when you write your own nodes. `info` is for things you want to read every day. `warn` means "it still works, but look at this". `error` means something failed. A robot that logs everything as an error trains people to ignore errors.
@end

## Start a recording

A **bag** records topics to a file. Stop the last command first.

@do In terminal 2, start recording the turtle's commands and position into a bag called drive.
@solve stop 2
@run 2 ros2 bag record -o drive --topics /turtle1/cmd_vel /turtle1/pose

## Do something worth recording

With the recorder running, drive a curve from terminal 3.

@do Drive for a few seconds, then stop the recorder with Ctrl+C in terminal 2.
@run 3 ros2 topic pub -r 2 -t 8 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: -1.5}, angular: {z: 1.2}}"
@solve wait 700
@solve stop 2
@hint The recorder must see the drive, so stop it last.

## Look inside

@do Show what the bag contains.
@run 2 ros2 bag info drive

## Read the numbers

Compare the two counts in that answer.

@ask The bag has a handful of cmd_vel messages and hundreds of poses. Why?
- The recorder dropped most commands
+ The pose is sent 62 times a second, commands only when someone sends them
- Commands are larger, so fewer fit
- Poses are recorded twice
@why A bag stores every message exactly when it came. The counts tell you at a glance which topics are chatty. That matters when you record a robot with cameras.

## Play it back

Replaying a bag publishes every recorded message again, with the original timing. The turtle cannot tell the difference.

@do Reset the turtle, then play the bag and watch it repeat the drive.
@run 2 ros2 service call /reset std_srvs/srv/Empty
@run 2 ros2 bag play drive
@deep
The turtle will not end in exactly the same spot. The bag replays *commands*, and tiny differences in timing add up. That is why serious recordings also keep the sensors: you can then run new software on old data and compare, without a robot.
@end

@recap
- The Log view shows `/rosout`: every node's messages with their level
- `ros2 bag record -o <name> --topics <topics>` records, Ctrl+C stops and saves
- `ros2 bag info` lists topics, types, counts and duration
- `ros2 bag play` publishes the messages again
@end

# b5

@report
**Kit drove into a shelf last night.** Nobody was in the room. The operator says the joystick got stuck, but the speed limiter should have caught that: Kit must never drive faster than **0.4 m/s** indoors.

The recorder was running. The file is `~/crash`.

Find out why the limiter did not help, fix it, and make sure it stays fixed after a restart.
@end

## Work the evidence

Three nodes matter. The joystick sends `/cmd_vel_raw`. The **speed limiter** in terminal 1 reads it and passes a capped version on as `/cmd_vel`. The base driver obeys `/cmd_vel`.

The recording has both topics. Play it in one terminal and look at them from another, or add them to the **Plot** view.

@goal You have looked inside the recording
@goal The limiter now caps at 0.4 m/s
@goal A command for 1.5 m/s moves Kit at 0.4 m/s or less
@goal The setting in ~/limits.yaml is right too
@hint Start with ros2 bag info crash. Then play it and compare /cmd_vel_raw with /cmd_vel. What should the limiter have changed?
@hint The limiter passed 1.5 m/s straight through. Ask it for its limit: ros2 param get /speed_limiter max_speed
@hint Somebody typed 4.0 instead of 0.4. Set it on the running node, then test with a fast command on /cmd_vel_raw.
@hint The node reads ~/limits.yaml when it starts. Open it in an editor with nano limits.yaml, or use sed -i.
@key 2 ros2 bag info crash
@key 2 ros2 param set /speed_limiter max_speed 0.4
@key 2 ros2 topic pub -r 10 -t 25 -p 25 /cmd_vel_raw geometry_msgs/msg/Twist "{linear: {x: 1.5}}"
@solve sub ~/limits.yaml max_speed: 4.0 => max_speed: 0.4
@file ~/limits.yaml
```yaml
speed_limiter:
  ros__parameters:
    max_speed: 0.4
    max_turn: 1.5
```

@debrief
The joystick did get stuck: `/cmd_vel_raw` jumps to 1.5 m/s and stays there. But that is what a limiter is for. In the recording `/cmd_vel` shows the same 1.5, so the limiter let it through.

Its parameter `max_speed` was `4.0`, a decimal point away from `0.4`. The node was healthy, the graph was healthy, and nothing logged an error, because 4.0 is a perfectly valid number.

Fixing the running node is only half the job. Parameters live in memory, and the wrong value was waiting in `limits.yaml` for the next restart.

A good node refuses nonsense. In your own code you can declare a parameter with a range, so that 4.0 is rejected when it is set. You will see how in track 5.
@end
