# languages
@pic The language does not matter to the others. They only see messages.
size 660x190
node a 14,54 180x80 "Camera node" blue "written in C++"
topic t 268,77 124 "/image"
node b 466,54 180x80 "Find the cup" yellow "written in Python"
line a t dots=3 time=1.4
line t b dots=3 time=1.4
@end
You can mix languages freely. A C++ node and a Python node talk to each other as if they were the same, because both use the same messages. So this is not a decision for life. You can choose anew for every node.

**If you are new, start with Python.** It is shorter, there is nothing to compile, and mistakes are easier to understand.

| | Python (`rclpy`) | C++ (`rclcpp`) |
|---|---|---|
| Learning it | days to weeks | weeks to months |
| After a change | just start again | build first |
| Good for | logic, tests, tools, neural networks | drivers, cameras, control loops, large data |
| Weak at | fast loops, big messages, many threads | quick experiments |
| Typical in | your first year, research, glue between programs | Nav2, MoveIt, ros2_control, most drivers |

@lab graph
@try 1 ros2 run demo_nodes_cpp talker
This node is written in C++.
@see Publishing
@try 2 ros2 run demo_nodes_py listener
And this one in Python. They understand each other at once.
@see I heard
@try 3 ros2 interface show example_interfaces/msg/String
The reason: both sides were made from this one file.
@see string data
@end

## How to decide for one node

- **More than about 100 rounds per second, or a fixed rhythm?** C++.
- **Pictures or point clouds that only pass through?** C++. In Python, unpacking them alone takes too long.
- **A neural network?** Python. The heavy part runs in fast libraries anyway.
- **"When the button is pressed, drive to the door"?** Python.
- **Do you not know yet?** Python. If it turns out to be too slow, translate that one node.

## Mistakes people make

- **Learning C++ first "because professionals use it".** Two hard things at once. Learn ROS 2 with Python, then C++ with nodes you already understand. That is how the tracks here are ordered.
- **Mixing build types without need.** One package is either Python or C++. If you need both, make two packages.

@deep how slow is Python really, and which other languages exist
A callback in `rclpy` costs very roughly ten times as much as one in `rclcpp`. For ten messages per second nobody notices. At a thousand per second, Python alone fills a processor core.

Python runs only one thread at a time (the *global interpreter lock*), so a `MultiThreadedExecutor` helps only when callbacks wait: for a file, a service, a network. It does not make calculations faster. NumPy and PyTorch release the lock while they compute. A newer way in Lyrical is `rclpy.experimental.AsyncNode`, which uses `asyncio` and needs clearly less processor time than the normal executor.

Other languages are kept up by the community: `rclrs` for Rust, `rclnodejs` for JavaScript, bindings for Java and .NET, and more. They use the same C library `rcl` underneath. Check whether they already support your version of ROS 2 before you build on them.

Lyrical expects C++20 and Python 3.12 to 3.14.
@end
@ask Your node reads a temperature sensor twice per second and warns when it gets too hot. Which language?
- C++, because it is a sensor
+ Python, because twice per second is slow and the logic is simple
- It must be the same language as the other nodes
@why Twice per second is nothing for Python. And the other nodes never notice which language it was.
@next packages callbacks executors
@doc ROS-Framework/About-Client-Libraries | About client libraries

# workspaces
@pic You write in `src`. colcon makes the other three. If something is strange, delete them and build again.
size 660x226
icon folder 14,60 84 yellow
text 56,166 "~/ros2_ws" mono bold anchor=middle
line 108,104 162,104
node s 176,12 150x54 "src" lime "your code"
node b 176,86 150x54 "build" ivory "scraps of building"
node i 176,160 150x54 "install" sky "ready to run"
node l 360,86 130x54 "log" ivory "what happened"
line s i bend=-70 color=red
text 380,34 "colcon build" mono bold color=red
text 380,58 "turns src into install" size=15
text 380,192 "source install/setup.bash" mono bold size=15
@end
A workspace is an ordinary folder with a `src` folder in it. All your packages go into `src`, your own and those you download. The tool `colcon` looks through `src`, finds every package, works out the order, and builds them.

There is nothing special about the name. Most people call it `ros2_ws`, and some have one for each project.

@lab none
@try 1 mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src && ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name hello my_first
Make a workspace, and a small package with one program in it.
@see creating folder
@try 1 cd ~/ros2_ws && colcon build --symlink-install
Build. Always from the top folder of the workspace, never inside `src`.
@see 1 package finished
@try 1 ls ~/ros2_ws
Three new folders appeared beside `src`.
@see install
@try 1 source ~/ros2_ws/install/setup.bash && ros2 run my_first hello
Tell this terminal about the result, then run the program.
@see Hi from my_first
@end

## The three commands of every day

```sh
cd ~/ros2_ws
colcon build --symlink-install
source install/setup.bash
```

`--symlink-install` puts links into `install` instead of copies. Then you can change Python files, launch files and settings and use them at once, without building again. New files and C++ still need a build.

With many packages, build only what you need: `--packages-select my_first` for one, `--packages-up-to my_first` for one and everything it depends on.

## Mistakes people make

- **`Package 'my_first' not found`.** This terminal has not been [sourced](#concepts/sourcing) since the build. It happens to everybody, for years.
- **colcon was started in the wrong folder.** Now there is a `build` folder inside `src` or in your home folder. Delete the wrong `build`, `install` and `log`, go to the workspace, and build again.
- **An old version keeps running.** You renamed or deleted a file, but the old one is still in `install`. Delete `build` and `install`. That is always allowed: they can be made again from `src`.
- **Saving `build` and `install` in Git.** Only `src` belongs there.

@deep layers of workspaces, mixins, and building on small computers
Workspaces stack like sheets of paper. `/opt/ros/lyrical` is the bottom sheet, called the **underlay**. Yours lies on top, the **overlay**. If both have a package of the same name, the upper one wins. This is how you can change one package of Nav2 without building all of it: put its source into your workspace. Packages that were built against the old version may then not fit any more, and colcon warns about it.

`install/setup.bash` sources your workspace *and* everything that was sourced when you built it. `install/local_setup.bash` sources only yours. Build in a terminal where only the underlay is sourced. Otherwise the workspace remembers a path to itself.

C++ is built without optimisation unless you ask for it: `--cmake-args -DCMAKE_BUILD_TYPE=Release` (or `RelWithDebInfo`, which also keeps the names for a debugger). For a point cloud that can mean ten times the speed. Write your usual options into `~/.colcon/defaults.yaml`, and you never have to type them again.

On a Raspberry Pi, the build may run out of memory and simply stop. Use `--executor sequential` or `--parallel-workers 1`, and add swap space. To keep colcon out of a folder, put an empty file with the name `COLCON_IGNORE` into it.
@end
@ask You changed one line in a Python node. The workspace was built with `--symlink-install`. What do you do?
+ Start the node again
- Build, source, then start the node
- Delete `build` and `install` first
@why `install` only holds a link to your file, so the change is already there. A new file or a change in `setup.py` would need a build.
@next packages sourcing dependencies
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Colcon-Tutorial | Using colcon
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Creating-A-Workspace/Creating-A-Workspace | Creating a workspace

# packages
@pic A box with a label: what it is called, what is inside, and what it needs from others.
size 660x216
icon box 24,34 150 yellow
node p 214,14 250x80 "package.xml" white "name, version, licence, needs"
node c 214,114 250x80 "your code" lime "nodes, launch files, settings"
icon box 520,14 64 pink
icon box 520,82 64 sky
icon box 520,150 64 ivory
text 604,52 "rclpy" mono
text 604,120 "nav2" mono
text 594,188 "OpenCV" size=15
line 516,46 470,46
line 516,112 470,66
line 516,176 470,88
@end
A package is the smallest thing you can build, run and share. It is a folder with a label. The label is the file `package.xml`: name, version, author, licence, and a list of the other packages it needs.

Everything in ROS 2 is a package. Navigation is about forty of them. Your robot will be five to ten.

@lab none
@try 1 ros2 pkg executables turtlesim
Which programs are in the package turtlesim?
@see turtlesim_node
@try 1 ros2 pkg xml turtlesim
Read its label.
@see <name>turtlesim</name>
@try 1 cd ~ && ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name wave my_robot
Make your own. The option `--node-name` adds a first small program.
@see creating
@try 1 find ~/my_robot -type f
These files make a Python package.
@see package.xml
@try 1 cat ~/my_robot/setup.py
And this one tells ROS which programs there are, near the end under `console_scripts`.
@see console_scripts
@end

## What is in it

| File | Python package | C++ package |
|---|---|---|
| Label | `package.xml` | `package.xml` |
| How to build | `setup.py`, `setup.cfg` | `CMakeLists.txt` |
| Code | `my_robot/wave.py` | `src/wave.cpp`, `include/my_robot/` |
| Launch files | `launch/` | `launch/` |
| Settings | `config/` | `config/` |
| Tests | `test/` | `test/` |

`launch` and `config` are not copied by themselves. In Python they must be listed under `data_files` in `setup.py`, in C++ with `install(DIRECTORY ...)`.

## A good way to split a robot

- `my_robot_description` for the [model](#concepts/urdf)
- `my_robot_interfaces` for your own [messages](#concepts/messages)
- `my_robot_drivers` for the nodes next to the hardware
- `my_robot_bringup` with the [launch files](#concepts/launch) and settings that start it all
- one package for each larger job, such as `my_robot_docking`

@work nodes

## Mistakes people make

- **`No executable found`.** The program is missing from `console_scripts`, or in C++ from `install(TARGETS ...)`. Or you have not built since you added it.
- **It works on your computer only.** Something is missing in `package.xml`. You have it installed, the others do not.
- **A name with capitals or a dash.** Use small letters, digits and underscores, and begin with a letter.

@deep dependency tags, licences and sharing a package
`<depend>` means "to build and to run". The finer words are `<build_depend>`, `<exec_depend>` (only while running), `<test_depend>`, and `<build_export_depend>` for headers that your users need as well. `<buildtool_depend>` names the build tool, for example `ament_cmake`.

What you write there are *rosdep keys*, not Ubuntu packages. `python3-numpy` happens to be both. [rosdep](#concepts/dependencies) translates the key for each system.

There are three build types: `ament_python`, `ament_cmake`, and `ament_cmake_python` for C++ packages that also carry a Python module. Interfaces (`.msg`, `.srv`, `.action`) always need `ament_cmake`, which is one more reason to keep them in a package of their own.

A package without a licence may legally be used by nobody. `ros2 pkg create --license` writes the text for you. Apache-2.0 and BSD-3-Clause are usual in ROS.

ROS finds files through the *ament index*, a folder of small marker files in `install/share`. Never write an absolute path into your code: `get_package_share_directory('my_robot')` gives you the right folder on every computer.

To give your package to everybody through `apt`, you *release* it with `bloom` and a pull request to `rosdistro`. After that the official build farm makes the files for every supported system.
@end
@ask Your launch file is in the folder `launch`, but `ros2 launch my_robot start.launch.py` cannot find it. Why, most likely?
- Launch files must be in `src`
+ `setup.py` does not list it under `data_files`, so it was never installed
- The package needs a licence
@why ROS looks in `install`, not in your source folder. Only what `setup.py` or `CMakeLists.txt` installs arrives there.
@next workspaces dependencies launch
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Creating-Your-First-ROS2-Package | Creating your first package

# sourcing
@pic Every terminal starts empty. `source` tells it where ROS 2 is.
size 660x206
icon laptop 14,18 120 ivory
text 74,152 "new terminal" bold anchor=middle
text 82,178 "ros2: command not found" mono anchor=middle size=13 color=red
node f 236,56 188x66 "setup.bash" yellow "a list of paths"
line 146,86 230,88
line 430,88 512,86
text 330,152 "source" mono bold anchor=middle size=18
icon laptop 526,18 120 lime
text 586,152 "same terminal" bold anchor=middle
text 586,178 "knows ros2" anchor=middle size=15
@end
Installing ROS 2 puts it into the folder `/opt/ros/lyrical`. Your terminal does not look there by itself. The file `setup.bash` contains the paths, and `source` reads them into the terminal that is open right now. Only this one. The next terminal starts empty again.

So one line belongs in the file `~/.bashrc`, which every new terminal reads:

```sh
echo "source /opt/ros/lyrical/setup.bash" >> ~/.bashrc
```

@lab none
@try 1 env -i HOME=$HOME PATH=/usr/bin bash -c "ros2 node list"
A terminal that knows nothing. (`env -i` starts a program with an empty memory.)
@see !command not found
@try 1 env -i HOME=$HOME PATH=/usr/bin bash -c "source /opt/ros/lyrical/setup.bash; ros2 pkg prefix turtlesim"
The same, but sourced first.
@see /opt/ros/lyrical
@try 1 env | grep -E "ROS|AMENT"
What did it change? A handful of variables.
@see ROS_DISTRO=lyrical
@try 1 cat ~/.bashrc
And this is why your terminals here already know ROS 2.
@see setup.bash
@end

## Two files to source

1. `/opt/ros/lyrical/setup.bash` for ROS 2 itself. In `~/.bashrc`, so you can forget about it.
2. `~/ros2_ws/install/setup.bash` for your own [workspace](#concepts/workspaces). After the first build, and in every terminal that should run your nodes. Many people put this into `~/.bashrc` too.

## Variables worth knowing

| Variable | What it does |
|---|---|
| `ROS_DISTRO` | Which version is active. Look here first when things are odd. |
| `ROS_DOMAIN_ID` | A number from 0 to 101. Only robots with the same number [see each other](#concepts/discovery). |
| `ROS_AUTOMATIC_DISCOVERY_RANGE` | `LOCALHOST` keeps your nodes on this computer. |
| `RMW_IMPLEMENTATION` | Which [middleware](#concepts/middleware) carries the messages. |
| `ROS_PYTHON_CHECK_FIELDS` | `1` makes Python name the line where a message is filled in wrongly. |

## Mistakes people make

- **Two versions in one terminal.** Jazzy and Lyrical both sourced gives errors nobody can explain. Take the old line out of `~/.bashrc` and open a new terminal.
- **`./setup.bash` instead of `source`.** Then a second shell learns the paths and forgets them a moment later.
- **It works in the terminal but not on boot, in cron or in VS Code.** Those do not read `~/.bashrc`. They must source by themselves. See [Running without you](#concepts/deploy).

@deep what exactly is set, and in which order
`setup.bash` changes four search paths: `PATH` (programs), `PYTHONPATH` (Python modules), `LD_LIBRARY_PATH` (libraries for C++) and `AMENT_PREFIX_PATH` (packages). The folder that was sourced last comes first, and the first hit wins. That is all the magic behind overlays.

Other shells have their own files: `setup.zsh`, `setup.sh`, on Windows `setup.bat` and `setup.ps1`. Lyrical added `setup.fish`.

`setup.bash` sources the whole chain of workspaces below, `local_setup.bash` only its own. For a clean test, `env -i bash --norc` gives you a shell without any history.

`~/.bashrc` ends early for shells that are not interactive. That is why `ssh robot "ros2 topic list"` fails although it works after a normal login. Write it out: `ssh robot "source /opt/ros/lyrical/setup.bash; ros2 topic list"`.

If sourcing takes several seconds, a large workspace is usually the reason. `colcon build --merge-install` makes one common folder and much shorter paths.
@end
@ask `ros2 run my_robot wave` works in terminal 1 but not in terminal 2. Both are open side by side. What is missing?
- A second build
- The package is locked by terminal 1
+ Terminal 2 has not sourced the workspace
@why Every terminal has its own memory. What you source in one has no effect on the other.
@next workspaces dependencies discovery
@doc Get-Started/Configuring-ROS2-Environment | Configuring the environment

# dependencies
@pic Three sources. Try them in this order.
size 660x196
node a 14,40 190x90 "1. apt" lime "finished packages"
text 109,116 "for Ubuntu and ROS" anchor=middle size=14 color=#1a1712
node b 235,40 190x90 "2. src" yellow "source code"
text 330,116 "that you build yourself" anchor=middle size=14 color=#1a1712
node c 456,40 190x90 "3. pip" pink "Python only"
text 551,116 "in its own corner" anchor=middle size=14 color=#1a1712
text 14,176 "rosdep reads package.xml and picks the right one for you." bold
@end
Nobody writes a robot alone. You will use drivers, libraries and whole systems by others. There are three ways to get them.

**1. From the package list with `apt`.** Most ROS packages exist as finished packages. The name is always the same pattern: `ros-`, the version, and the name with dashes instead of underscores.

```sh
sudo apt install ros-lyrical-slam-toolbox
```

**2. As source code.** If there is no finished package, or you want to change something, clone it into the `src` folder of your workspace and [build](#concepts/workspaces).

**3. With `pip`, for Python libraries only.** Last choice, because it can break what `apt` installed.

And then there is **`rosdep`**, which does the work for you. It reads the `package.xml` of everything in `src` and installs what is missing:

```sh
cd ~/ros2_ws
rosdep install --from-paths src --ignore-src -y
```

@lab none
@try 1 pip install requests
Ubuntu protects its own Python. This message is not a bug.
@see !externally-managed-environment
@try 1 mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src && ros2 pkg create kit_talk --dependencies rclcpp std_msgs && cd ~/ros2_ws
A package that needs two others. Its `package.xml` names them.
@see going to create a new package
@try 1 rosdep install --from-paths src --ignore-src -y
Let rosdep check the workspace. (Nothing is really installed in this demo.)
@see All required rosdeps installed
@try 1 ros2 pkg prefix slam_toolbox
Is a package there already, and where?
@see /opt/ros/lyrical
@end

## A project from GitHub, step by step

```sh
cd ~/ros2_ws/src
git clone -b lyrical https://github.com/someone/their_robot.git
cd ..
rosdep install --from-paths src --ignore-src -y
colcon build --symlink-install
source install/setup.bash
```

Look for a branch with the name of your ROS version. If there is none, try `ros2` or the main branch, and read the last date of a change. A package that nobody has touched for three years will cost you days.

## Mistakes people make

- **`sudo pip install --break-system-packages`.** The name says it. Next month something unrelated stops working.
- **Installed by hand, and forgotten.** Whatever you install, add it to `package.xml` as well. The next computer will thank you.
- **`Unable to locate package`.** You did not run `sudo apt update`, the version in the name is wrong, or the package has not been released for this version yet. Search on [index.ros.org](https://index.ros.org).

@deep Python environments, lists of repositories, and pinning versions
When a library exists only on PyPI, use a virtual environment that can still see ROS:

```sh
cd ~/ros2_ws
python3 -m venv --system-site-packages venv
touch venv/COLCON_IGNORE
source venv/bin/activate
pip install some-library
```

Use the Python of the system. Conda brings its own Python, and `rclpy` from `apt` does not fit it. (RoboStack is the way to have both: ROS 2 itself as conda packages.) One trap remains: `ros2 run` starts your program with the Python that is written in its first line, and that is `/usr/bin/python3`. Two lines in the `setup.cfg` of your package change this to whatever is active:

```ini
[build_scripts]
executable = /usr/bin/env python3
```

A project with several repositories keeps a list, usually named `project.repos`. `vcs import src < project.repos` clones all of them, and the list can hold exact commits.

`apt` gives you whatever is newest today. In the ROS repositories only the newest build of each package is kept, and a sync can change many at once. For a robot that must behave the same next year, freeze it: a [container image](#concepts/docker), or the official snapshot repository, which keeps the state of a given day.
@end
@ask A tutorial says: `pip install pyserial`. Ubuntu refuses. What is the best first try?
- `sudo pip install --break-system-packages pyserial`
+ `sudo apt install python3-serial`
- Install an older Ubuntu
@why Many Python libraries exist as Ubuntu packages with the name `python3-...`. They fit the rest of the system and are kept up to date.
@next packages docker versions
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Rosdep | Managing dependencies with rosdep
@doc Developer-Tools/Build/Using-Python-Packages | Using Python packages with ROS 2

# callbacks
@pic You hand over your functions and call `spin`. From then on, ROS decides when they run.
size 660x224
node a 12,14 150x52 "message arrives" white size=15
node b 12,86 150x52 "timer rings" white size=15
node c 12,158 150x52 "someone asks" white size=15
node s 262,68 150x88 "spin" dark "waits and calls" size=22
node x 506,14 144x52 "on_scan()" yellow size=16
node y 506,86 144x52 "tick()" lime size=16
node z 506,158 144x52 "answer()" red size=16
line a s dots=1 time=2.4
line b s dots=1 time=2.4
line c s dots=1 time=2.4
line s x dots=1 time=2.4
line s y dots=1 time=2.4
line s z dots=1 time=2.4
@end
A normal program runs from top to bottom and ends. A robot program waits. Something happens, it reacts, it waits again.

So you do not write *when* things happen. You write small functions and tell ROS: call this one when a message arrives, call that one ten times per second. Such a function is a **callback**. The line `rclpy.spin(node)` starts the waiting and never comes back until you press Ctrl+C.

It is like leaving your phone number at the workshop. You do not stand there and ask every minute. They call you.

@lab log
@try 1 python3 ~/two.py
One timer rings every second, another every three seconds. Both live in one program, and neither has to know about the other.
@see slow
@try 1 python3 ~/greedy.py
The same two timers, but the slow one now does work that takes two seconds. Watch what happens to the fast one.
@see fast
@end

@code 1 python3 ~/two.py
@see slow
```py ~/two.py
import rclpy
from rclpy.node import Node


class Two(Node):
    def __init__(self):
        super().__init__('two')
        self.create_timer(1.0, self.fast)
        self.create_timer(3.0, self.slow)

    def fast(self):
        self.get_logger().info('fast')

    def slow(self):
        self.get_logger().info('slow')


def main():
    rclpy.init()
    rclpy.spin(Two())


if __name__ == '__main__':
    main()
```
```cpp two.cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class Two : public rclcpp::Node
{
public:
  Two() : Node("two")
  {
    fast_ = create_timer(1s, [this]() { RCLCPP_INFO(get_logger(), "fast"); });
    slow_ = create_timer(3s, [this]() { RCLCPP_INFO(get_logger(), "slow"); });
  }

private:
  rclcpp::TimerBase::SharedPtr fast_, slow_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Two>());
  rclcpp::shutdown();
}
```
@end

## The golden rule: be quick

While one callback runs, all others wait. With a normal `spin` there is only one worker. A callback should be done in a few milliseconds.

@code 1 python3 ~/greedy.py
@see fast
```py ~/greedy.py
import time

import rclpy
from rclpy.node import Node


class Greedy(Node):
    def __init__(self):
        super().__init__('greedy')
        self.create_timer(1.0, lambda: self.get_logger().info('fast'))
        self.create_timer(3.0, self.slow)

    def slow(self):
        self.get_logger().warning('slow work begins, everybody waits')
        time.sleep(2.0)
        self.get_logger().warning('slow work is done')


def main():
    rclpy.init()
    rclpy.spin(Greedy())


if __name__ == '__main__':
    main()
```
@end

@play threads

@work callbacks

## Mistakes people make

- **`time.sleep()` or a long loop in a callback.** The node is deaf during that time. Use a timer, or a thread of its own.
- **`while True:` instead of a timer.** The program never gets to `spin`, so no message ever arrives.
- **Too many brackets.** `create_timer(1.0, self.tick)` hands over the function. `create_timer(1.0, self.tick())` calls it right now and hands over the result, which is `None`.
- **Waiting for a service inside a callback.** The answer needs the same worker that is waiting. See [Executors](#concepts/executors).

@deep what spin does, timers that fall behind, and callbacks of a message that is already old
`spin` hands the node to an *executor*. In a loop it asks the middleware: "Is anything ready?", sleeps until something is, picks one ready item, and calls its function. The order among several ready items is fixed (timers first, then subscriptions, services, clients), so a flood of messages does not block timers, but the reverse can happen.

`rclpy.spin_once(node, timeout_sec=0.1)` does one round. You need it when another library already owns the main loop, for example a window toolkit.

If a timer callback takes longer than its period, the missed calls are not made up. The timer jumps to the next regular moment. A timer is regular on average, not exact: expect a jitter of fractions of a millisecond in C++ on a calm computer, of a few milliseconds in Python, and much more under load. See [Real-time](#concepts/realtime).

Messages wait in the line of the subscriber. A slow callback with depth 10 therefore works on data that is up to ten messages old. For driving, that is dangerous. Use depth 1 and always take the newest: old positions have no value.

A node object must stay alive. In C++, keep the returned `SharedPtr` of every timer and subscription as a member. If it goes out of scope, the callback silently stops.
@end
@ask A node has a timer that should run every 0.1 s and a callback that needs 0.5 s for each picture. What will you see?
- Both run at the same time
- ROS stops the slow callback after 0.1 s
+ The timer pauses for half a second whenever a picture is processed
@why One worker does one thing at a time. Give the slow work its own thread, or make the picture smaller.
@next executors launch time
@doc ROS-Framework/client-libraries/About-Executors/About-Executors | About executors

# launch
@pic One command, and the whole robot wakes up.
size 660x224
node l 14,72 190x80 "robot.launch.py" yellow "one file"
node a 330,10 316x46 "camera  +  camera.yaml" white size=16
node b 330,64 316x46 "laser driver, port:=/dev/ttyUSB0" white size=16
node c 330,118 316x46 "navigation, included from Nav2" white size=16
node d 330,172 316x46 "RViz, only if rviz:=true" white size=16
line l a
line l b
line l c
line l d
@end
A robot needs ten programs, each with its own settings, names and options. Nobody wants to open ten terminals every morning. A launch file writes it all down once. `ros2 launch` reads it, starts everything, shows all messages in one place, and stops everything together when you press Ctrl+C.

@lab graph
@try 1 ros2 launch demo_nodes_cpp talker_listener_launch.py
A launch file that comes with ROS. Two nodes with one command.
@see I heard
@try 1 ros2 launch ~/pair.launch.py
Your own, from the code below. The talker has a new name and a new topic.
@see news_reader
@try 1 ros2 launch ~/pair.launch.py topic:=weather
The same file, with another value for its argument. Look at the graph.
@see I heard
@try 1 ros2 launch ~/pair.launch.py --show-args
What can be set from outside?
@see topic
@end

@code 1 ros2 launch ~/pair.launch.py
@see I heard
```py ~/pair.launch.py
from launch import LaunchDescription
from launch.actions import DeclareLaunchArgument
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    topic = LaunchConfiguration('topic')
    return LaunchDescription([
        DeclareLaunchArgument('topic', default_value='news',
                              description='The channel both nodes use'),
        Node(package='demo_nodes_py', executable='talker',
             name='news_reader', remappings=[('chatter', topic)]),
        Node(package='demo_nodes_py', executable='listener',
             remappings=[('chatter', topic)]),
    ])
```
```xml ~/pair.launch.xml
<launch>
  <arg name="topic" default="news" description="The channel both nodes use"/>
  <node pkg="demo_nodes_py" exec="talker" name="news_reader">
    <remap from="chatter" to="$(var topic)"/>
  </node>
  <node pkg="demo_nodes_py" exec="listener">
    <remap from="chatter" to="$(var topic)"/>
  </node>
</launch>
```
```yaml ~/pair.launch.yaml
launch:
  - arg:
      name: topic
      default: news
  - node:
      pkg: demo_nodes_py
      exec: talker
      name: news_reader
      remap:
        - from: chatter
          to: $(var topic)
  - node:
      pkg: demo_nodes_py
      exec: listener
      remap:
        - from: chatter
          to: $(var topic)
```
@end

You can write launch files in Python, XML or YAML. **For most robots XML is enough**, and it is the easiest to read. Take Python when you need to calculate or decide something.

## What else it can do

- **Settings from a file:** `parameters=['config/camera.yaml']`. In real packages, build the path with `get_package_share_directory`.
- **Other launch files:** `IncludeLaunchDescription` starts a whole subsystem, such as Nav2.
- **Conditions:** `condition=IfCondition(LaunchConfiguration('rviz'))`.
- **Restart a node that died:** `respawn=True, respawn_delay=2.0`.
- **Order:** "when this program ends, start that one", with event handlers.

@work launch

## Mistakes people make

- **`file 'x.launch.py' was not found in the share directory`.** The file is not installed. List the `launch` folder in `setup.py` or `CMakeLists.txt`, and [build](#concepts/packages).
- **`print()` shows nothing useful.** The launch file only *describes* what will happen. An argument has no value yet while the file is read. Use `LogInfo`, or an `OpaqueFunction`.
- **Waiting with `sleep` until another node is ready.** It works until the computer is busy. Let nodes wait for each other themselves (`wait_for_service`), or use [lifecycle nodes](#concepts/lifecycle).

@deep how a launch file is read, groups, containers, and large projects
`generate_launch_description` returns a list of *actions*. The launch system then works through it. Everything written with `LaunchConfiguration` or another *substitution* is filled in only at that moment, which is why you cannot use it in a Python `if`. `OpaqueFunction` gives you a normal function that runs late enough to see the values.

`GroupAction` with `PushRosNamespace('robot1')` puts everything inside into a namespace. Together with an argument, one file starts any number of robots.

`ComposableNodeContainer` loads several C++ nodes into one process. See [Components](#concepts/composition).

A node writes to the screen only with `output='screen'`, otherwise to the log folder `~/.ros/log`. For nodes started by launch the default sends warnings and errors to the screen too. `emulate_tty=True` brings the colours back.

For a large robot, keep three levels: one file per device, one per subsystem, and one *bringup* file at the top with only a few arguments (`sim`, `rviz`, `robot_name`). Keep the numbers in YAML files, not in the launch files.

`prefix=['gdb -ex run --args']` starts a node in a debugger, and `sigterm_timeout` gives a slow program more time to stop.
@end
@ask You add `Node(package='camera', executable='driver', parameters=['camera.yaml'])` and the settings are ignored. What do you look at first?
- Whether the computer has enough memory
+ Whether the node name at the top of `camera.yaml` is the name of the running node
- Whether the launch file is in XML
@why A parameter file is sorted by node names. If the name does not fit, its values are skipped without a word. `/**:` at the top fits every node.
@next parameters names deploy
@doc Developer-Tools/Launch/Creating-Launch-Files | Creating launch files
@doc Developer-Tools/Launch/Using-ROS2-Launch-For-Large-Projects | Launch files for large projects

# logging
@pic Five steps of importance. You decide from which step on you want to read.
size 660x200
node a 10,44 118x64 "DEBUG" ivory "details"
node b 140,44 118x64 "INFO" sky "normal life"
node c 270,44 118x64 "WARN" yellow "strange"
node d 400,44 118x64 "ERROR" orange "it failed"
node e 530,44 118x64 "FATAL" red "I give up"
path "M140 146H648" width=5
path "M140 134V158" width=5
text 394,184 "shown at the normal setting" anchor=middle bold
text 68,150 "hidden" anchor=middle mute
@end
Your node runs on a robot without a screen. When something goes wrong at night, all you have in the morning is what it wrote down. Logging is `print` for grown-ups: every line has a time, the name of the node and a level of importance.

Log lines go to three places at once: the terminal, a file in `~/.ros/log`, and the topic `/rosout`, so that you can read them from another computer.

@lab log
@try 1 python3 ~/talkative.py
Four levels. Which one is missing on the screen?
@see battery is low
@try 1 python3 ~/talkative.py --ros-args --log-level debug
Now ask for everything.
@see DEBUG
@try 1 python3 ~/talkative.py --ros-args --log-level error
Or only for the bad news.
@see motor does not answer
@try 2 ros2 topic echo /rosout --once
Every line is also a message. This is how the log view on the side works.
@see msg:
@end

@code 1 python3 ~/talkative.py
@see battery is low
```py ~/talkative.py
import rclpy
from rclpy.node import Node


class Talkative(Node):
    def __init__(self):
        super().__init__('talkative')
        self.create_timer(1.0, self.tick)

    def tick(self):
        log = self.get_logger()
        log.debug('raw value 1023')
        log.info('driving to shelf 3')
        log.warning('battery is low: 11 %')
        log.error('motor does not answer', throttle_duration_sec=5.0)


def main():
    rclpy.init()
    rclpy.spin(Talkative())


if __name__ == '__main__':
    main()
```
```cpp talkative.cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"

class Talkative : public rclcpp::Node
{
public:
  Talkative() : Node("talkative")
  {
    timer_ = create_timer(std::chrono::seconds(1), [this]() {
      RCLCPP_DEBUG(get_logger(), "raw value %d", 1023);
      RCLCPP_INFO(get_logger(), "driving to shelf %d", 3);
      RCLCPP_WARN(get_logger(), "battery is low: %d %%", 11);
      RCLCPP_ERROR_THROTTLE(get_logger(), *get_clock(), 5000, "motor does not answer");
    });
  }

private:
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Talkative>());
  rclcpp::shutdown();
}
```
@end

## Good log lines

- **Say what, where and how much.** "Lidar silent for 2.3 s on /dev/ttyUSB0" helps. "Error!" does not.
- **WARN means a person should look at it.** If you see a warning every day and ignore it, make it INFO.
- **Not in every round.** At 50 lines per second nobody finds anything. Use `throttle_duration_sec`, `once=True`, or `RCLCPP_WARN_THROTTLE`.

## Mistakes people make

- **`print()` in a node.** It has no time and no name, does not reach `/rosout`, and under `ros2 launch` it often appears late.
- **`warn()` in Python.** Lyrical has removed this short name, and the node stops with an `AttributeError`. `warning()` works in every version.
- **Debug lines do not appear.** The level is INFO. Start with `--log-level debug`, or only for one node: `--log-level talkative:=debug`.

@deep settings by variable, changing the level of a running node, and the price
- `RCUTILS_CONSOLE_OUTPUT_FORMAT` changes the look, for example `"[{severity}] {name}: {message}"`. `{file_name}:{line_number}` shows where a line comes from.
- `RCUTILS_COLORIZED_OUTPUT=1` forces colours, `0` removes them.
- `ROS_LOG_DIR` moves the files. On a robot with an SD card, point it to a RAM disk or clean up regularly. ROS never deletes old logs.
- Since Lyrical, `RCL_LOGGING_IMPLEMENTATION` chooses the backend without a rebuild. `rcl_logging_noop` writes no files at all.

A node created with `enable_logger_service=True` offers the services `get_logger_levels` and `set_logger_levels`. Then you can switch a running robot to DEBUG and back.

In C++, the `RCLCPP_*` macros do not even build the text when the level is off. In Python the text is built first, so `log.debug(f'{huge_list}')` costs time although nobody sees it. In real-time code, do not log at all: it takes locks and memory. Collect the numbers and let another thread write them.

Loggers have children: `get_logger().get_child('path')` makes `talkative.path`, with a level of its own.
@end
@ask Your node writes a warning 30 times per second because a sensor is missing. What is the best change?
- Remove the warning
- Turn it into DEBUG
+ Let it repeat only every few seconds
@why The fact is important, thirty copies of it are not. `throttle_duration_sec=5.0` keeps the message and saves the log.
@next debugging bags launch
@doc ROS-Framework/nodes/About-Logging/About-Logging | About logging

# bags
@pic The recorder listens like any other node. Later it speaks with the voices of all the others.
size 660x226
topic a 14,18 112 "/scan"
topic b 14,66 112 "/odom"
topic c 14,114 112 "/image"
icon disk 214,34 96 yellow id=bag
line a bag dots=2 time=1.5
line b bag dots=2 time=1.5
line c bag dots=2 time=1.5
text 262,158 "monday.mcap" mono bold anchor=middle
text 262,182 "in the field" anchor=middle mute
line 326,82 402,82 "play" dots=2 time=1.5
node n 416,44 226x76 "your new code" lime "gets the same data again"
text 529,182 "at your desk, a hundred times" anchor=middle mute
@end
The robot drove into a shelf at 16:12. Nobody saw it. Without a recording you can only guess. With one, you look at every laser reading and every command around 16:12, as slowly as you like.

A **bag** is a file with messages and their times. `ros2 bag record` listens to the topics and writes everything down. `ros2 bag play` sends it all again at the same pace. For your nodes there is no difference to the real robot. So you can also change your code and try it on yesterday's data, without a robot, without a battery, and without a broken shelf.

@lab robot
@bg ros2 run turtlesim turtlesim_node
@try 1 cd ~ && ros2 bag record -o trip --topics /turtle1/cmd_vel
Start recording. It runs until you stop it.
@see Recording
@try 2 ros2 topic pub -r 2 -t 12 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.4}}"
Drive for a few seconds.
@see publishing #6
@try 1 ros2 bag info ~/trip
This stops the recording and looks at the result.
@see /turtle1/cmd_vel
@try 2 ros2 service call /reset std_srvs/srv/Empty
Put the turtle back to the start.
@see response
@try 1 ros2 bag play ~/trip
Play it. The turtle repeats the trip, although nobody drives.
@see Playback
@end

## The commands

```sh
ros2 bag record -o trip --all            # everything
ros2 bag record -o trip --topics /scan /tf /tf_static /odom
ros2 bag info trip
ros2 bag play trip --clock --rate 0.5    # half speed, and be the clock
ros2 bag play trip --start-offset 60 --loop
```

@work bags

## Mistakes people make

- **`/tf_static` is missing.** Without it nobody knows where the laser sits, and the recording is almost useless. Record too much rather than too little.
- **Playing without simulated time.** The messages are from yesterday, your clock says today, and tf2 refuses. Play with `--clock` and start your nodes with `use_sim_time:=true`. See [Time](#concepts/time).
- **The disk is full.** A camera fills gigabytes per minute. Record compressed pictures, split the files, or limit their number.
- **Two sources.** You play a bag while the real driver is running. Both send `/scan`, and everything looks haunted.

@deep file formats, the black box, and reading a bag from code
Since Iron the standard format is **MCAP** (`.mcap`), before it was SQLite (`.db3`). `ros2 bag play` reads both, and `ros2 bag convert` turns one into the other. A bag is a folder with a `metadata.yaml` in it. The definitions of all types are inside, so tools such as Foxglove, Lichtblick or the [recording viewer](#tools/recording) here can read it without your packages.

**A black box.** With `--snapshot-mode` nothing is written to disk. The last seconds stay in memory until somebody calls the service `~/snapshot`, for example your node, when the bumper is hit. For long runs, `--max-bag-size` splits the files, and since Lyrical `--max-bag-files 5` deletes the oldest.

**Lost messages.** The recorder warns when it cannot keep up. A larger cache (`--max-cache-size`) and a fast disk help. Since Lyrical it also reports losses on the topic `events/rosbag2_messages_lost`.

**QoS.** The recorder adapts to each publisher. When playing, the old promise is used again. If your subscriber wants something else, `--qos-profile-overrides-path` takes a YAML file.

**From code**, `rosbag2_py.SequentialReader` reads messages one after the other, much faster than real time. There is a [short example](#concepts/howto). That is the way to test an algorithm on hours of data, or to turn a bag into a table.
@end
@ask You play a bag of a laser scanner, and RViz says "Message Filter dropping message: the timestamp on the message is earlier than all the data in the transform cache". What did you forget?
- To record in MCAP
+ `--clock` when playing, and `use_sim_time` for the nodes
- To press space
@why The messages carry the time of the recording. The nodes must live in that time too, so the bag has to provide the clock.
@next time debugging testing
@doc ROS-Framework/interfaces/Working-with-interfaces/Recording-And-Playing-Back-Data/Recording-And-Playing-Back-Data | Recording and playing back data

# testing
@pic The higher you go, the slower and the fewer. Find most mistakes at the bottom.
size 660x250
path "M330 14L456 86H204Z" fill=pink
text 330,72 "the real robot" anchor=middle bold color=#1a1712 size=15
path "M196 94H464L520 146H140Z" fill=orange
text 330,127 "whole system in the simulator" anchor=middle bold color=#1a1712 size=15
path "M132 154H528L584 200H76Z" fill=yellow
text 330,184 "one node with real messages" anchor=middle bold color=#1a1712 size=16
path "M68 208H592L640 246H20Z" fill=lime
text 330,234 "single functions: milliseconds, hundreds of them" anchor=middle bold color=#1a1712 size=16
@end
A test is a small program that calls your code with known values and checks the answer. You write it once, and it checks for you a thousand times. On a robot this matters more than elsewhere, because the other way to find the mistake is a crash that costs money.

**The trick is to separate thinking from talking.** Put the calculation into a plain function without any ROS in it. Then you can test it in a millisecond.

@lab none
@try 1 python3 -m pytest ~/test_safe.py
Run the tests below. One of them finds a real bug: a robot that sees nothing would drive at full speed.
@see !1 failed
@end

@code 1 python3 -m pytest ~/test_safe.py
@see !1 failed
```py ~/test_safe.py
import math

import pytest
from safe import safe_speed


def test_free_way():
    assert safe_speed(2.0) == pytest.approx(0.5)


def test_wall_in_front():
    assert safe_speed(0.2) == 0.0


def test_slows_down():
    assert 0.0 < safe_speed(0.6) < 0.5


def test_broken_sensor():
    assert safe_speed(math.nan) == 0.0
```
```py ~/safe.py
def safe_speed(distance):
    """How fast may the robot drive, with an obstacle this far away?"""
    if distance < 0.3:
        return 0.0
    return min(0.5, (distance - 0.3) * 0.8)
```
@end

A laser sends `nan` when it measures nothing. Every comparison with `nan` is false, so the first `if` does not catch it. A line `if math.isnan(distance): return 0.0` repairs it. Would you have thought of it without a test?

## In a package

```sh
colcon test --packages-select my_robot
colcon test-result --verbose
```

Python packages use `pytest` and the folder `test/`. C++ packages use GoogleTest with `ament_add_gtest` in `CMakeLists.txt`. {{h1}} shows it with a whole node.

@work testing

## Mistakes people make

- **"I test it on the robot."** Then you test it once, with the battery full and the floor clean.
- **Testing the code, not the promise.** A test should say *what* must come out, not repeat *how* it is calculated.
- **Tests that wait with `sleep`.** They fail on slow computers and waste time on fast ones. Wait for the thing itself, with a time limit.
- **Two test runs that hear each other.** Give them different domains, or use the isolation that ROS offers.

@deep testing nodes, launch tests, recorded data, and style checks
**A node in a test:** create it in the same process together with a helper node, publish to it, and spin both with a time limit. No launch file needed. This catches wrong names, types and QoS settings.

**`launch_testing`** starts real processes from a launch description and runs checks while they live and after they end, for example that all exit codes are 0. `WaitForTopics` from `launch_testing_ros` waits for first messages.

**Isolation:** nodes of two tests that run at the same time find each other. `ament_add_ros_isolated_gtest`, `ament_add_ros_isolated_pytest_test` and the launch action `EnableRmwIsolation` give each test its own small world.

**Recorded data** makes the best tests. Whenever the robot does something stupid, cut that part out of the [bag](#concepts/bags) and turn it into a test. After a year you have a collection of everything that ever went wrong.

**Style checks** (`ament_flake8`, `ament_cpplint`, `ament_uncrustify`) are part of every package made by `ros2 pkg create`. They feel petty and end all discussions about spaces.

For C++, run the tests once with the sanitizers: `-fsanitize=address,undefined` and, for nodes with several threads, `-fsanitize=thread`. {{x5}} and {{x7}} show what they find.
@end
@ask Which of these is easiest to test?
- A callback of 200 lines that reads three topics
+ A function that gets a list of distances and returns a speed
- The whole robot with its launch file
@why No node, no topic, no waiting: call it, compare, done. Move as much as you can into such functions.
@next debugging ci languages
@doc Developer-Tools/Debugging/Testing/Testing | Testing
@doc Developer-Tools/Debugging/Testing/Python | Tests in Python

# debugging
@pic Follow the message from its source. The fault sits between the last place where it is fine and the first where it is not.
size 660x190
node a 10,34 120x62 "Laser" lime "sends?"
topic t 176,48 90 "/scan"
node b 312,34 130x62 "Your node" lime "hears?"
topic u 488,48 100 "/cmd_vel" red
line a t dots=2
line t b dots=2
line b u dash
node c 488,118 100x58 "Wheels" white size=16
line u c dash
text 70,130 "1. running?" anchor=middle bold
text 221,130 "2. arriving?" anchor=middle bold
text 377,130 "3. deciding?" anchor=middle bold
@end
Something does not work, and there is no error message. That is the normal case in ROS 2, because nodes that do not find each other simply stay silent. Do not change code at random. Ask five questions, always in this order.

1. **Is it running?** `ros2 node list`
2. **Is it connected?** `ros2 topic info /scan --verbose` shows who sends and who listens, and whether their [QoS](#concepts/qos) fits.
3. **Does data flow?** `ros2 topic hz /scan`, then `ros2 topic echo /scan --once`.
4. **Is the data right?** Time, frame, units, sign. Look at it in [RViz](#concepts/rviz) or plot it.
5. **What does the node say?** Read its [log](#concepts/logging), with `--log-level debug` if needed.

@lab graph
@bg ros2 run demo_nodes_py talker
@bg ros2 run demo_nodes_py listener --ros-args -r chatter:=chater
A talker and a listener, and the listener hears nothing. Find out why.
@try 1 ros2 node list
Question 1: both are there.
@see /listener
@try 1 ros2 topic info /chatter
Question 2: one sender, no listener. So they never met.
@see Subscription count: 0
@try 1 ros2 node info /listener
Then where does the listener listen? Read the name slowly.
@see /chater
@try 2 ros2 run demo_nodes_py listener --ros-args -r __node:=listener_2
A second listener with the right name proves it.
@see I heard
@end

## When a node stops with an error

Then there is a message. It is long, because the error passes through `rclpy` on its way out:

```
Traceback (most recent call last):
  File "/home/kit/talk.py", line 22, in main
    rclpy.spin(Talk())
  ...
  File "/opt/ros/lyrical/lib/python3.14/site-packages/rclpy/executors.py", line 139, in await_or_execute
    return callback(*args)
  File "/home/kit/talk.py", line 16, in tick
    self.pub.publish(msg.text)
AttributeError: 'String' object has no attribute 'text'
```

1. Read the **last line**. It says what went wrong.
2. Go up to the lowest line with a file of **your own**, here `/home/kit/talk.py`, line 16. It says where.
3. Skip everything from `/opt/ros`. Those lines only show the way through `rclpy`.

The [error helper](#reference) explains many of these last lines.

## Tools for the job

| Tool | What it shows |
|---|---|
| `ros2 doctor --report` | Network, versions and everything that could be wrong with the installation |
| `rqt_graph` | The picture of all nodes and topics, like the one above |
| `ros2 run tf2_tools view_frames` | All frames and how old they are |
| `ros2 topic delay /scan` | The age of messages when they arrive |
| `ros2 bag record` | Everything, for later |

## Mistakes people make

- **Changing two things at once.** If it works afterwards, you do not know why. If not, you have two problems.
- **Trusting a guess.** "The laser works, I am sure." Look. It takes ten seconds.
- **Searching in the code first.** Most faults are in names, settings, sourcing and cables.

The [fault drills](#drills) train exactly this. Every one is a robot that somebody else broke.

@deep crashes, freezes, races and slow robots
**It crashes (C++).** Start it in a debugger: `ros2 run --prefix 'gdb -ex run --args' my_robot driver`. After the crash, type `backtrace` and read from the bottom up until you meet a file of yours. Build with `-DCMAKE_BUILD_TYPE=RelWithDebInfo`, or you will see no line numbers.

**It crashes sometimes.** Build with the address sanitizer (`-fsanitize=address`). It names the line that wrote outside its memory, not the line that crashed later.

**It hangs.** Press Ctrl+C in Python and read where it was. In C++, attach with `gdb -p <pid>` and type `thread apply all backtrace`. Two threads that wait for each other are easy to see there.

**It works until several callbacks run in parallel.** Use the thread sanitizer. See {{x5}}.

**It is slow.** Measure before you change anything: `top -H` for threads, `ros2 topic hz` and `delay` along the chain, then [tracing](#concepts/measuring).

**It works in the terminal and not after a reboot.** Compare the environments: `env` in the terminal against `systemctl show` or a log line that prints `ROS_DISTRO`, the domain and the RMW.

**It happened once, last week.** Then your next task is not to fix it but to catch it: a permanent recording in snapshot mode, and a check that triggers it.
@end
@ask `ros2 topic hz /scan` shows 10 Hz, but your node never receives a scan. What do you look at next?
- The battery
+ `ros2 topic info /scan --verbose`, to compare the QoS of both sides
- Reinstall ROS 2
@why Data flows, so the sender is fine. Your subscriber exists but does not match. The verbose output shows the reliability and durability of both.
@next logging bags measuring
@doc Developer-Tools/About-Debugging | About debugging
@doc ROS-Framework/client-libraries/Working-with-Client-Libraries/Getting-Started-With-Ros2doctor | Checking the system with ros2 doctor

# howto
@pic Questions with short answers.
size 660x170
node q 14,50 180x70 "How do I ...?" yellow "the question"
node a 250,14 390x40 "Python: recordings, callbacks, launch" white size=16
node b 250,64 390x40 "C++: messages and libraries" white size=16
node c 250,114 390x40 "Gazebo: move something" white size=16
line q a
line q b
line q c
@end
These are the things that people look up again and again. Each answer is short and can be copied. The pages behind the links explain why.

## Python

**Save the pictures of a recording as files.** `cv_bridge` turns each message into a picture of OpenCV:

```py
import cv2, rosbag2_py
from cv_bridge import CvBridge
from rclpy.serialization import deserialize_message
from sensor_msgs.msg import Image

reader = rosbag2_py.SequentialReader()
reader.open(rosbag2_py.StorageOptions(uri='trip', storage_id='mcap'),
            rosbag2_py.ConverterOptions('', ''))
n = 0
while reader.has_next():
    topic, data, *_ = reader.read_next_ext()   # Jazzy and older: read_next()
    if topic == '/camera/image_raw':
        picture = CvBridge().imgmsg_to_cv2(deserialize_message(data, Image), 'bgr8')
        cv2.imwrite(f'{n:05}.png', picture)
        n += 1
```

**Write a recording from your own program, and read it.** A bag needs the name and the type of every topic, and each message as bytes:

@code 1 python3 ~/my_bag.py && ros2 bag info best
@see 3 messages, 1\.5 at most
```py ~/my_bag.py
import rosbag2_py
from rclpy.serialization import deserialize_message, serialize_message
from std_msgs.msg import Float64

place = rosbag2_py.StorageOptions(uri='best', storage_id='mcap')
plain = rosbag2_py.ConverterOptions('', '')

writer = rosbag2_py.SequentialWriter()
writer.open(place, plain)
writer.create_topic(rosbag2_py.TopicMetadata(
    id=0, name='/speed', type='std_msgs/msg/Float64', serialization_format='cdr'))
for i, speed in enumerate([0.5, 1.5, 1.0]):
    writer.write('/speed', serialize_message(Float64(data=speed)), i * 100_000_000)   # nanoseconds
writer.close()                                 # Humble: del writer

reader = rosbag2_py.SequentialReader()
reader.open(place, plain)
speeds = []
while reader.has_next():
    topic, data, *_ = reader.read_next_ext()   # Jazzy and older: read_next()
    speeds.append(deserialize_message(data, Float64).data)
print(f'{len(speeds)} messages, {max(speeds)} at most')
```
@end

**Use two topics together**, for example the laser scan and the place where the robot was at that moment. The callback gets both when their time stamps are at most `slop` seconds apart:

@code 1 ros2 launch kit_sim world.launch.py world:=room & python3 ~/pair.py
@see to the nearest thing at x =
```py ~/pair.py
import rclpy
from message_filters import ApproximateTimeSynchronizer, Subscriber
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Pair(Node):
    def __init__(self):
        super().__init__('pair')
        scan = Subscriber(self, LaserScan, 'scan', qos_profile=qos_profile_sensor_data)
        odom = Subscriber(self, Odometry, 'odom')
        self.both = ApproximateTimeSynchronizer([scan, odom], 10, slop=0.05)
        self.both.registerCallback(self.on_pair)

    def on_pair(self, scan, odom):
        near = min(scan.ranges)
        x = odom.pose.pose.position.x
        self.get_logger().info(f'{near:.2f} m to the nearest thing at x = {x:.2f}')


rclpy.init()
try:
    rclpy.spin(Pair())
except KeyboardInterrupt:
    pass
```
@end

**Call a service inside a callback.** Never spin in a callback: that blocks the node. Make the callback `async`, wait with `await`, and give the client a callback group of its own. Otherwise the answer waits for the callback, and the callback for the answer:

@code 1 python3 ~/ask_inside.py
@see 2 \+ 3 = 5
```py ~/ask_inside.py
import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.callback_groups import ReentrantCallbackGroup
from rclpy.node import Node


class Ask(Node):
    def __init__(self):
        super().__init__('ask')
        own = ReentrantCallbackGroup()
        self.create_service(AddTwoInts, 'add', self.add, callback_group=own)
        self.client = self.create_client(AddTwoInts, 'add', callback_group=own)
        self.create_timer(1.0, self.on_timer)

    def add(self, request, response):
        response.sum = request.a + request.b
        return response

    async def on_timer(self):
        request = AddTwoInts.Request(a=2, b=3)
        answer = await self.client.call_async(request)
        self.get_logger().info(f'2 + 3 = {answer.sum}')


rclpy.init()
rclpy.spin(Ask())
```
@end

**Use code from another file of my package.** Name the package, also inside it: `from my_robot.wheels import speed_of`. The file is next to your node, in `src/my_robot/my_robot/wheels.py`.

**Stop listening to a topic.** `self.destroy_subscription(self.sub)`. With a new `create_subscription` you listen again.

**Wait with a fixed rhythm.** Use a timer. `time.sleep()` in a callback stops everything else in the node. `self.create_rate(10).sleep()` works only if another thread spins the node, otherwise it waits forever.

## Launch files

**Give values to another launch file.** In XML, write them inside `<include>`:

```xml
<include file="$(find-pkg-share my_robot)/launch/camera.launch.xml">
  <let name="fps" value="30"/>
</include>
```
In Python: `IncludeLaunchDescription(source, launch_arguments={'fps': '30'}.items())`. All values are texts.

**Join an argument with a string.** Put both into a list: `name=[LaunchConfiguration('robot'), '_camera']`. A `+` does not work, because the value is not known yet. For paths there is `PathJoinSubstitution`.

**Start one program after another has ended:**

```py
RegisterEventHandler(OnProcessExit(target_action=calibrate, on_exit=[driver]))
```

## Gazebo

**Move a thing from the terminal.** `shapes` is the name of the world, `box` that of the thing:

```bash
gz service -s /world/shapes/set_pose --reqtype gz.msgs.Pose --reptype gz.msgs.Boolean \
  --timeout 1000 --req 'name: "box", position: {x: 1, z: 0.5}'
```

@deep C++: own messages in another package, own libraries, OpenCV, tf2
**A message of your own, used in another package.** In its `CMakeLists.txt`, and with `<depend>my_interfaces</depend>` in `package.xml`:

```cmake
find_package(my_interfaces REQUIRED)
target_link_libraries(node PUBLIC rclcpp::rclcpp my_interfaces::my_interfaces)
```
In Jazzy and older: `${my_interfaces_TARGETS}` instead of the last name.

**A message of the same package:**

```cmake
rosidl_get_typesupport_target(msgs ${PROJECT_NAME} rosidl_typesupport_cpp)
target_link_libraries(node "${msgs}")
```

**A library that other packages can use:**

```cmake
add_library(wheels src/wheels.cpp)
target_include_directories(wheels PUBLIC
  "$<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>"
  "$<INSTALL_INTERFACE:include/${PROJECT_NAME}>")
install(DIRECTORY include/ DESTINATION include/${PROJECT_NAME})
install(TARGETS wheels EXPORT export_${PROJECT_NAME}
  ARCHIVE DESTINATION lib LIBRARY DESTINATION lib RUNTIME DESTINATION bin)
ament_export_targets(export_${PROJECT_NAME} HAS_LIBRARY_TARGET)
```
The other package then links `my_robot::wheels`.

**OpenCV.** `#include <cv_bridge/cv_bridge.hpp>`, and in the callback: `cv::Mat picture = cv_bridge::toCvShare(msg, "bgr8")->image;`

**A point in another frame.** Include `<tf2_geometry_msgs/tf2_geometry_msgs.hpp>`, or nothing links: `auto p = buffer.transform(point, "map");`. In Python, `import tf2_geometry_msgs` is needed for the same reason, although the name is never used.
@end
@ask In a callback you write `rclpy.spin_until_future_complete(self, future)`. What happens?
- The answer comes faster, because the node spins twice
+ The node hangs, because the callback waits for an answer that only the blocked spin could fetch
- Nothing, the line is ignored
@why While a callback runs, nobody fetches new messages, and nobody fetches the answer either. `await` gives the node back until the answer is here, if the client has a callback group of its own.
@next debugging callbacks launch
@doc ROS-Framework/interfaces/services/Working-with-services/Sync-Vs-Async | Synchronous and asynchronous calls
@doc Developer-Tools/Launch/Using-Event-Handlers | Event handlers in launch files

