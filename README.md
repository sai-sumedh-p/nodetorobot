<p align="center">
  <a href="https://nodetorobot.github.io/"><img src="docs/pictures/film.webp" width="100%" alt="Twelve seconds from the film: somebody types a command and a robot drives. A robot dog walks from a Python program. A robot arm stacks cubes. A robot falls apart: 126 broken robots, find the fault. Free, for everybody, forever."></a>
</p>

<h1 align="center">NodeToRobot</h1>

<p align="center">
  <b>Learn ROS 2 in the browser: type real commands, write real Python and C++, and repair broken robots.</b><br>
  Free. Nothing to install. No robot, no Ubuntu and no account needed.
</p>

<p align="center">
  <a href="https://nodetorobot.github.io/"><img alt="Open the website" src="https://img.shields.io/badge/open-nodetorobot.github.io-ffc21a?style=for-the-badge&labelColor=17181a"></a>
  <a href="https://github.com/sai-sumedh-p/nodetorobot/actions/workflows/tests.yml"><img alt="Tests" src="https://img.shields.io/github/actions/workflow/status/sai-sumedh-p/nodetorobot/tests.yml?branch=main&style=for-the-badge&label=tests&labelColor=17181a"></a>
  <a href="docs/FIDELITY.md"><img alt="Agreement with ROS 2 Lyrical" src="https://img.shields.io/badge/answers_like_ROS_2_Lyrical-94.8%25-1f4fe0?style=for-the-badge&labelColor=17181a"></a>
</p>

---

**Try it now:** open the [simulator](https://nodetorobot.github.io/simulator) and type

```sh
ros2 launch kit_sim world.launch.py
```

A robot appears. In the second terminal, `ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.3}}"` makes it drive. That took about a minute and 0.8 MB. The container image of ROS 2 Lyrical with its desktop tools is a download of 1.8 GB.

## What is in it

| | |
|:--|:--|
| <a href="https://nodetorobot.github.io/levels"><img src="docs/pictures/levels.webp" width="400" alt="A level: text on the left, a robot, the message graph and two terminals on the right"></a> | **70 levels in 12 tracks.** From the first Linux command through topics, C++, transforms, SLAM, Nav2 and `ros2_control` to MoveIt 2 and security. A step is done when the state of the system is right, not when a certain text was typed. |
| <a href="https://nodetorobot.github.io/drills"><img src="docs/pictures/drill.webp" width="400" alt="A broken robot with a complaint and a clock"></a> | **216 broken robots.** You get a complaint, a clock and a terminal. The faults follow a [published taxonomy](https://arxiv.org/abs/2407.19292) of what goes wrong in ROS: wrong names, two publishers, silent quality of service, degrees instead of radians, two trees of transforms. And **72 broken workspaces**: a package that is built and nowhere to be found, an old program that still runs, a header that CMake does not find. |
| <a href="https://nodetorobot.github.io/exercises"><img src="docs/pictures/exercise.webp" width="400" alt="An exercise: a page of text on the left, three nodes that run on the right"></a> | **Write whole systems.** Nine kinds of exercises with 999 questions each, in Python or C++, as in a lab exam: three nodes, a message type of your own, a limit that can be changed while it runs. You begin with an empty folder, or with a program full of mistakes. The page runs your programs, checks them, and names the first thing that is missing. Or do it as in an exam: against the clock, and without help. |
| <a href="https://nodetorobot.github.io/write"><img src="docs/pictures/write.webp" width="400" alt="The node maker: choose what a node should do, and read the program"></a> | **A node maker.** Say what a node should do, and get a complete package in Python or C++, with every part explained. Build it, run it and change it in the page. |
| <a href="https://nodetorobot.github.io/simulator"><img src="docs/pictures/dots.webp" width="400" alt="The message graph: a dot bounces off a red line that says: asks for reliable, gets best effort"></a> | **Messages you can see.** Every message is a dot that travels from node to node. If quality of service does not match, it bounces off, and the reason is written next to it. |
| <a href="https://nodetorobot.github.io/tools/mujoco-online"><img src="docs/pictures/lab.webp" width="400" alt="The physics lab with an SO-101 arm that stacks cubes"></a> | **Real physics.** MuJoCo runs in the page. Click on a cube, and an SO-101 arm picks it up. Your clicks become a ROS 2 program. Load your own MJCF or URDF. |
| <a href="https://nodetorobot.github.io/tools/ros2-block-editor"><img src="site/pics/home/blocks.webp" width="400" alt="Four connected blocks: lidar, stop in front, speed limit, wheels"></a> | **Programs from blocks.** Connect a lidar, a decision and wheels, watch the robot, and get the ROS 2 package in Python or C++. Next to it: a route planner that you can put boxes into, and a lab for braking, slip and load. |
| <a href="https://nodetorobot.github.io/tools/urdf-viewer"><img src="docs/pictures/viewer.webp" width="400" alt="The robot viewer with a Unitree Go2 next to its joints"></a> | **Tools for your own robot.** A viewer for URDF and Xacro that opens a folder or a GitHub link, a viewer for recordings (`.mcap`, `.db3`), a QoS checker, a quaternion converter, a serial plotter, and a project generator with Docker and tests. |

For teachers: put a course together, share it as one link, or load it into Moodle or Canvas as a SCORM package. Reports can be checked without accounts.

## How close is it to the real ROS 2?

There is no ROS 2 in the browser. The terminal answers from a model that we wrote for learning. A simulation that answers wrongly teaches mistakes, so we measure it: the same commands go to the simulator and to the real ROS 2 in containers, and a program compares the answers line by line. Every square is one command. Red means that something differs from Lyrical.

<a href="docs/FIDELITY.md"><img src="docs/pictures/commands.svg" width="100%" alt="540 squares, one for each command. Nearly all are yellow: the same answer as the real ROS 2 Lyrical. 28 are red."></a>

<!-- short -->

| In agreement with the real ROS 2 | Lyrical | Jazzy | Humble |
|:--|--:|--:|--:|
| **All 540 commands**, today | 94.8 % | 77.4 % | 68.3 % |
| **134 fresh commands**, asked for the first time | 83.6 % | 78.4 % | 70.9 % |
| The other 406 commands, before anything was corrected | 50.5 % | 48.3 % | 49.8 % |

<!-- /short -->

*In agreement* means: every line is the same, apart from times, process numbers and measured values. The fresh commands came after the corrections from the others. They were written anew or drawn by chance, and the answers of the simulator were frozen before anybody had seen the real ones. What they found is corrected now. The simulator is modelled on Lyrical, so the older versions differ more. **[Method, results and known differences](docs/FIDELITY.md)**

Whole stories are compared, too. All 72 broken workspaces were repaired on the real ROS 2 with the commands from the site, and 98 % of the 493 answers on the way were the same on Lyrical. The solutions of 26 exercises, nine lab programs and six packages from the node maker ran on all three real versions. And of 189 small Python programs, most of them with a typical mistake, 95 % give the same answer as Lyrical, with the whole traceback. The last line, which names the mistake, is the same in 99 %.

## How it works

![The parts of NodeToRobot](docs/pictures/architecture.svg)

- **One deterministic scheduler** holds virtual time. The same commands give the same result on every computer, so tests play a level in milliseconds and a broken robot is broken in the same way for everybody.
- **Python and C++ are real.** CPython (Pyodide) and Clang run in web workers. Blocking calls such as `rclpy.spin()` are suspended, not faked.
- **No server runs anything.** The site is a folder of files. An account is optional, and with a user name it needs no email address.
- **The front page starts with 63 kB**, and every page is complete HTML before any program runs.

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the decisions.

## Run it on your computer

```sh
git clone https://github.com/sai-sumedh-p/nodetorobot.git
cd nodetorobot
node serve.mjs            # http://localhost:4310, nothing to install, no build
node serve.mjs --network  # for a classroom without internet
```

```sh
npm ci && npm run build   # the public version, in dist/
npm test                  # plays every level, fault, exercise and challenge with its solution (Node 24)
```

## What is not proven yet

- **Whether people learn with it.** A study is planned. There are no results, so we claim nothing.
- Nav2, MoveIt 2 and SLAM are simplified models. Their commands and settings look like the originals, their numbers do not. They are not part of the comparison. Gazebo is a small model, too: it answers 62 of 65 commands like the real one, but moves robots on the floor only ([details](docs/FIDELITY.md#gazebo)).
- Nobody has tried the site on a real phone or tablet yet, only with their window sizes. C++ needs Chrome or Edge 137, Firefox 153, Safari 27 or newer.
- English only.

## Help

The most useful thing: a command, what it says here, and what it says on your computer. [CONTRIBUTING.md](CONTRIBUTING.md) explains how a change gets in.

## Who made it

**Sai Sumedh P**, student of robotics and automation engineering: the idea, the requirements, the decisions, and the tests with real robot files. [GitHub](https://github.com/sai-sumedh-p) · [Portfolio](https://sai-sumedh-p.github.io/portfolio_website/) · [LinkedIn](https://www.linkedin.com/in/sai-sumedh-pedarla/)

The code and the lesson texts were written by Claude, an AI made by Anthropic, under this direction. The block editor, the route planner and the dynamics lab began as code that ChatGPT (Codex, by OpenAI) wrote for this project. That is one more reason for the comparison above: you should not have to trust it, you can measure it.

## Licence and names

The website is free to use. The code, the lessons and the pictures are here to be read, not to be copied into another product: see [LICENSE](LICENSE). The small programs from the lessons are yours. Parts by others keep [their own licences](site/vendor/LICENSES.txt).

ROS is a trademark of Open Source Robotics Foundation, Inc. This project is independent and not endorsed by it, nor by the makers of the other programs that it teaches or contains.
