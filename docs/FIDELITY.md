# How close is NodeToRobot to the real ROS 2?

There is no ROS 2 in the browser. What answers in the terminal is a model that was
written for learning. If it answers wrongly, people learn mistakes. So we measure how
close it is, and publish what we find, also when it is not flattering.

![Every square is one of the 540 commands. Red ones differ from ROS 2 Lyrical](pictures/commands.svg)

## The result

<!-- short -->

| In agreement with the real ROS 2 | Lyrical | Jazzy | Humble |
|:--|--:|--:|--:|
| **All 540 commands**, today | 94.3 % | 77.6 % | 68.5 % |
| **134 fresh commands**, asked for the first time | 83.6 % | 78.4 % | 70.9 % |
| The other 406 commands, before anything was corrected | 50.5 % | 48.3 % | 49.8 % |

<!-- /short -->

*In agreement* means that every line of the answer is the same, apart from times, process
numbers and measured values. The simulator is made after **Lyrical**. The older
versions have other commands, other texts and other templates, so lower numbers are
expected there. They tell you how much of what you see here fits an older installation.

The **fresh commands** are the honest test. They were written after the simulator had been
corrected with the other 406, and 50 of them were drawn by a random number generator. The
answers of the simulator were frozen before anybody had seen the real ones. What the fresh
commands found was corrected afterwards, and the first line of the table contains that.

## The method

1. A *situation* starts up to three nodes and then gives commands, one after the other:
   [scenes.mjs](../tests/real/scenes.mjs), and the fresh ones in [fresh.mjs](../tests/real/fresh.mjs).
2. The real side is the official container image `osrf/ros:DISTRO-desktop`. Every command gets
   its own pseudo-terminal. Programs that never end are stopped with Ctrl+C.
3. The simulator gets the same commands.
4. On both sides we mask what differs between any two runs of the real ROS 2: times, process
   numbers, addresses, identifiers of endpoints, the order of Python sets, and where a usage text
   breaks its lines. [judging.mjs](../tests/real/judging.mjs) holds these rules.
5. Every pair of answers gets a mark: *same*, *numbers* (only measured values differ), *partly*, or
   *different*. We count the first two.

Everything runs on GitHub and can be repeated by anybody who forks this repository: open **Actions**,
**Against the real ROS 2**, **Run workflow**, and choose `compare`.

The versions that were asked:

<!-- versions -->

- **Lyrical**: rclcpp 32.0.3, ros2cli 0.40.9, rosbag2 0.33.4, turtlesim 1.10.10
- **Jazzy**: rclcpp 28.1.23, ros2cli 0.32.14, rosbag2 0.26.11, turtlesim 1.8.4
- **Humble**: rclcpp 16.0.23, ros2cli 0.18.21, rosbag2 0.15.17, turtlesim 1.4.3

<!-- /versions -->

## Every situation

How many of the commands agree:

<!-- long -->

| Situation | Commands | Lyrical | Jazzy | Humble |
|:--|--:|--:|--:|--:|
| nothing runs | 20 | 20 | 19 | 18 |
| packages and mistakes | 34 | 33 | 29 | 28 |
| message types | 49 | 47 | 48 | 41 |
| turtlesim | 57 | 55 | 49 | 42 |
| talker and listener | 12 | 11 | 6 | 4 |
| programs that talk | 9 | 8 | 8 | 8 |
| service of two numbers | 6 | 6 | 6 | 4 |
| lifecycle | 13 | 13 | 13 | 13 |
| components | 9 | 9 | 9 | 9 |
| frames | 6 | 6 | 4 | 5 |
| recordings | 7 | 6 | 1 | 1 |
| a workspace | 25 | 23 | 17 | 17 |
| help | 89 | 86 | 43 | 34 |
| Python nodes | 14 | 12 | 9 | 5 |
| quality of service | 15 | 15 | 12 | 12 |
| launch files | 12 | 8 | 7 | 7 |
| a program of my own | 9 | 4 | 4 | 3 |
| robot models | 7 | 7 | 6 | 4 |
| settings from files | 13 | 12 | 11 | 10 |
| drawn message types *(fresh)* | 50 | 49 | 50 | 47 |
| settings of a stranger *(fresh)* | 20 | 20 | 19 | 15 |
| two turtles *(fresh)* | 20 | 19 | 20 | 15 |
| more mistakes *(fresh)* | 36 | 32 | 21 | 20 |
| launch files with mistakes *(fresh)* | 8 | 8 | 8 | 8 |

<!-- /long -->

## What the comparison taught us

The first comparison found mistakes that would have reached learners. Some examples:

- `ros2 topic pub --once` waits for a subscriber **before** it looks at the message. A misspelled field is
  reported late, or never. We had reported it at once.
- `ros2 topic echo --qos-durability transient_local` stays silent for old messages if nothing else is said,
  because the reliability falls back to best effort. Our own reference page had recommended this very
  command.
- Every node of the recent versions offers the service `get_type_description`, and a C++ node declares more
  parameters than we knew.
- After Ctrl+C, the real nodes say goodbye with lines that we did not print.

It also works in the other direction. In the container of Lyrical, `ros2 interface show sensor_msgs/msg/Image`
printed the definition of `CompressedImage`, and two marker types were mixed up in the same way. That was a defect of `ros2cli` 0.40.9,
[known](https://github.com/ros2/ros2cli/issues/1311) and corrected in the meantime. We left the simulator as it is.

## Differences that stay

- `ros2 control` is always there, although it is a package of its own in the real ROS 2.
- Long tracebacks of Python are shortened to the lines that help.
- The simulated computer has its own set of packages. A list of all packages or of all types differs for that reason.
- Humble and Jazzy have older texts. The simulator always speaks Lyrical.

## Programs, not only commands

Nine complete solutions of typical lab tasks were written on the site: publisher and subscriber, a service, an
action, parameters, an own interface, a launch file, and turtlesim controlled from Python. The files ran in the
containers of Humble, Jazzy and Lyrical. All 27 runs gave the right result, checked there with the original tools:
[files.mjs](../tests/real/files.mjs), [run.py](../tests/real/run.py).

## What is not compared

- **Nav2, MoveIt 2, SLAM and Gazebo.** The site has simplified models of them. The commands and settings look like
  the originals. Paths, times and numbers do not.
- **Behaviour under load**, real networks, drivers and real hardware.
- The same people wrote the simulator and most of the commands. Blind spots are possible. If you find one, please
  [tell us](https://github.com/sai-sumedh-p/nodetorobot/issues/new/choose).
