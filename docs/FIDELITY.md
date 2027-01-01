# How close is NodeToRobot to the real ROS 2?

There is no ROS 2 in the browser. What answers in the terminal is a model that was
written for learning. If it answers wrongly, people learn mistakes. So we measure how
close it is, and publish what we find, even when it is not flattering.

![Every square is one of the 540 commands. Red ones differ from ROS 2 Lyrical](pictures/commands.svg)

## The result

<!-- short -->

| In agreement with the real ROS 2 | Lyrical | Jazzy | Humble |
|:--|--:|--:|--:|
| **All 540 commands**, today | 94.8 % | 77.4 % | 68.3 % |
| **134 fresh commands**, asked for the first time | 83.6 % | 78.4 % | 70.9 % |
| The other 406 commands, before anything was corrected | 50.5 % | 48.3 % | 49.8 % |

<!-- /short -->

*In agreement* means that every line of the answer is the same, apart from times, process
numbers and measured values. The simulator is modelled on **Lyrical**. The older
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
| a workspace | 25 | 24 | 17 | 17 |
| help | 89 | 86 | 43 | 34 |
| Python nodes | 14 | 12 | 9 | 5 |
| quality of service | 15 | 15 | 12 | 12 |
| launch files | 12 | 8 | 7 | 7 |
| a program of my own | 9 | 7 | 4 | 3 |
| robot models | 7 | 7 | 6 | 4 |
| settings from files | 13 | 12 | 11 | 10 |
| drawn message types *(fresh)* | 50 | 49 | 50 | 47 |
| settings of a stranger *(fresh)* | 20 | 20 | 19 | 15 |
| two turtles *(fresh)* | 20 | 19 | 20 | 15 |
| more mistakes *(fresh)* | 36 | 32 | 21 | 20 |
| launch files with mistakes *(fresh)* | 8 | 7 | 7 | 7 |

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
- The simulated computer has its own set of packages. A list of all packages or of all types differs for that reason.
- Humble and Jazzy have older texts. The simulator always speaks Lyrical.

## Whole stories: broken workspaces and systems

A learner does not ask single questions. A learner builds, makes a mistake, reads the message and repairs it. So
two more comparisons play whole stories on both sides, command by command, in terminals that stay open:

| | Lyrical | Jazzy | Humble |
|:--|--:|--:|--:|
| 72 broken workspaces, repaired with the commands from the site | 72 | 72 | 72 |
| The answers on the way that agree, of 493 | 98.0 % | 94.1 % | 94.1 % |
| The same before anything was corrected, of 424 | 77.1 % | 77.1 % | 77.1 % |
| 64 systems, written on the site, that do what they should | 64 | 63 | 64 |

- **[Broken workspaces](../tests/real/workspaces.mjs)**: twelve kinds of faults, six examples of each. A package that is
  built and nowhere to be found, an old program that still runs, a header that CMake does not find, a dependency
  that `package.xml` does not name.
- **[Systems](../tests/real/exercises.mjs)**: the solutions of 26 exercises with several nodes, message types, services,
  actions, parameters and launch files, three levels from the first step to the last, six packages from the node maker
  in Python and C++, and 29 packages with a typical mistake in a message type. At the end, a real ROS 2 has to show
  the connections, and the messages have to arrive. In the one that is missing, a command with a limit of four seconds
  gave up before it had met the other nodes.
- **[Mistakes in message types](../tests/messages.mjs)**: we also asked the original program that reads `.msg`, `.srv` and
  `.action` files directly. In 162 of 162 cases, the simulator prints the same text, with the whole traceback.

The first round found much that was wrong here: how `colcon` counts packages without `package.xml`, what `colcon test`
says when there is no test, that a type inside a `.msg` file must not be written `geometry_msgs/msg/Point`, and that
the build of a type with an unknown package ends with a `KeyError` of Python instead of a friendly sentence.

## Programs, not only commands

Nine complete solutions of typical lab tasks were written on the site: publisher and subscriber, a service, an
action, parameters, an interface of its own, a launch file, and turtlesim controlled from Python. The files ran in the
containers of Humble, Jazzy and Lyrical. All 27 runs gave the right result, checked there with the original tools:
[files.mjs](../tests/real/files.mjs), [run.py](../tests/real/run.py).

## Programs with mistakes

What does a learner read after forgetting `self`, or after writing `1` where a field wants `1.0`? This decides whether
the time in the simulator helps later. So we wrote **[189 small programs in Python](../tests/real/programs.mjs)**, most of
them with one typical mistake, and ran them on both sides.

| Lyrical | Same answer, line by line | Same last line, which names the mistake |
|:--|--:|--:|
| 110 programs, asked for the first time | 34 % | 60 % |
| 79 more, written after the first corrections, asked for the first time | 73 % | 84 % |
| **All 189 programs**, today | **95 %** | **99 %** |

The first round was the worst result of all our comparisons. The simulator had shortened the tracebacks, and worded many
errors in its own way. That was friendly, but not true. Now it prints the complete way of an error through `rclpy`, line
by line. The lines come [from the original source](../tests/real/frames.py). On Jazzy and Humble, the last line is
the same in 82 % and 68 % of the programs. The lines above it have other numbers there.

What we had wrong, and learners would have noticed later:

- An error in the work of an **action** does not stop the node. The real one writes it down, gives up the goal and goes on.
- A **cancel request** needs a second thread, but no special callback group.
- `self.get_logger().warn()` does not exist in Lyrical any more. Our own pages had used it. `warning()` works everywhere.
- `rclpy.shutdown()` after Ctrl+C is an error in Jazzy and Humble, but not in Lyrical. `rclpy.try_shutdown()` works everywhere.
- A parameter without a value cannot be declared.

If a program uses a part of `rclpy` that the simulator does not have, it says exactly that.

The answers of the real Lyrical are [kept in the project](../tests/data/programs-lyrical.json), and a
[test](../tests/programs.mjs) compares every change of the simulator with them.

## The programs of the official documentation

People copy programs from the documentation of ROS 2 and from its example packages. So on 26 December, we ran them here: all
29 complete Python programs of the [documentation](https://github.com/ros2/ros2_documentation), and the ones in
[examples](https://github.com/ros2/examples), [demos](https://github.com/ros2/demos) and
[geometry_tutorials](https://github.com/ros/geometry_tutorials).

Every program of the beginner tutorials runs: publisher and subscriber, service and client, parameters, messages of your own,
actions, callback groups, and coordinate frames with tf2. This test also found parts of `rclpy` that were missing, for example the
events of the middleware, `ParameterEventHandler` and `AsyncParameterClient`. They are there now, with a test of their own
(`tests/rclpy.mjs`).

Five modules beside `rclpy` followed on the same day, because tutorials use them: `message_filters`, `rosbag2_py`, `sensor_msgs_py`,
`rosidl_runtime_py` and `yaml`. This time the real ROS 2 was asked first, with 35 commands, and then our version was written. `yaml` is
written by hand, so it got a harder test: 687 random structures to write, and 635 texts to read, most of them damaged by chance. In
**all 1,322 cases** our answer is the same as in Lyrical and in Jazzy, also the text of every error message (`tests/real/programs.mjs`,
the set `THIRD`).

Of the 35 commands, 29 give the same text. The other six differ in small things: the lines inside a traceback, how often a
warning is repeated, the size of a recording, the time zone, the order in a set, and names that `message_filters` has only in the
original, such as `Chain`.

These parts are still missing: `AsyncNode` and other programs with `asyncio`, and the introspection of services.

Exercises can be solved in C++, too. Four complete solutions (three nodes, a service, an action, and the safety system) reach every
goal in the simulator, and they also work on the real Lyrical, Jazzy and Humble.

## Gazebo

The site has a small Gazebo of its own. It reads the same world, robot and bridge files as the real one and answers
to the same commands, but it moves things on the floor only. On 1 January 2027, the real Gazebo Jetty (Lyrical)
answered 65 commands, from `gz topic -l` to `ros2 run ros_gz_sim create`: [gazebo.py](../tests/real/gazebo.py).

| | |
|:--|--:|
| Answers that agree, after corrections | 62 of 65 |
| The same at the first try | 48 of 65 |

It was the first round of questions, so there is no fresh set yet that nobody had seen. The three that differ are a
fault of `gz msg` in Jetty itself, and two answers that depend on the moment.

Beyond the words, we compared what happens:

- Kit pushes a crate to the wall and stands behind it at 2.33 m, in both. The wheels go on turning, so the odometry
  tells of more than that, in both.
- Ten robots with a mistake in their files did the same in both: wheels that are swapped or have the wrong radius, a
  lidar that is blind near by, a world without the sensors system, plugins with old names, a joint that does not exist.
- Programs of the site find their way in the real physics, too: [go_to_point.py](../site/js/sim/navprograms.js) from
  one room into the other through a door, 7.4 m in 18 seconds, and the program that comes out of the block editor
  around three boxes to its flag.
- The [whole way](../site/js/content/workflows/gazebo.md) from an empty folder to an own robot in Gazebo is walked on
  the real Lyrical and Jazzy, too.

What it does not have: falling and tipping over, grippers and legs, most plugins (it says so when a file asks for
one), and `.dae` or `.stl` shapes for collisions.

## What is not compared

- **Nav2, MoveIt 2 and SLAM.** The site has simplified models of them. The commands and settings look like
  the originals. Paths, times and numbers do not.
- **Behaviour under load**, real networks, drivers and real hardware.
- The same people wrote the simulator and most of the commands. Blind spots are possible. If you find one, please
  [tell us](https://github.com/sai-sumedh-p/nodetorobot/issues/new/choose).
