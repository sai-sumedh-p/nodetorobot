# How NodeToRobot works

Everything runs in the browser of the learner. There is no server that executes
anything, and no build of ROS 2 for the web. What answers in the terminal is a model of
ROS 2 that was written for learning. Python, C++ and the physics are the real programs.

![The parts of NodeToRobot](pictures/architecture.svg)

## Decisions, and why

**Simulate what a learner sees, instead of porting ROS 2.** A port exists
([ROS2WASM](https://arxiv.org/abs/2409.09941)) and is impressive. For teaching we wanted
other things: a clock that can be stopped, every message visible, faults that can be
placed on purpose and repeated exactly, and a first command after 0.8 MB instead of a
container image of 1.8 GB. The price is that we have to prove how close the model is.
[FIDELITY.md](FIDELITY.md) does that.

**One deterministic scheduler.** `site/js/engine/sched.js` holds virtual time. Timers,
network delays, sleeping programs and the physics all wait there. The same commands give the
same result on every computer, so the tests can play a level in milliseconds, and
a broken robot is broken in the same way for everybody.

**A graph with the rules of the original.** `engine/graph.js` matches publishers and
subscribers by name, type and quality of service, keeps messages for late subscribers if
both sides ask for that, and separates domains, namespaces and computers.

**Programs of the learner are real programs.**

| | Compiler or interpreter | How it reaches the graph | How it waits |
|---|---|---|---|
| Python | CPython, by [Pyodide](https://pyodide.org) | our `rclpy` in `py/shim.py`, with `tf2_ros`, `message_filters`, `rosbag2_py`, `sensor_msgs_py` and `yaml` | calls that block, such as `spin()` or `time.sleep()`, become suspension points when the file is loaded |
| C++ | Clang and lld, compiled to WebAssembly | our headers for `rclcpp` | JavaScript Promise Integration: the machine code stops in the middle of a function |

Both live in web workers, so an endless loop never freezes the page.

**Commands read the state, they never print a stored answer.** `ros2 topic hz` really
subscribes and counts. The help texts are the exception: they are the original ones, word for word.

**A step is done when the state is right.** The checks in the `.js` files next to the lessons
ask the graph, the files and the robot, not the text that was typed. The tests play
every step twice: once properly, and once by only printing the right words. The second way must
fail.

**Nothing is painted twice.** A 3D view writes down where everything is and what it looks like. If no number has changed by
more than 0.2 mm since the last picture, that picture stays. A robot that stands still costs almost no battery. In the
physics lab, parts that lie still are not calculated either, until something touches them.

**A balance needs the clock of the physics.** The dogs and the drones of the lab have two controllers, as real ones do: a slow one that
decides where the feet go, and a reflex in every step of the physics that keeps the joints there. Legs and
propellers are found by reading the model, so a robot that nobody has prepared can also walk or fly.

**No framework.** Pages are ES modules that build their elements with a small function,
`h()`. `node serve.mjs` runs the folder `site/` as it is. For the public site, `npm run build`
bundles it with esbuild and writes a complete HTML file for every page, so that search
engines and people with slow connections see the text at once.

**Accounts are optional.** Progress stays in the browser. Whoever wants it on two computers makes an
account with a user name and a password. With a user name we never learn an email address. The rules
in `supabase/schema.sql` let everybody see only their own row, and `tests/database.mjs` tries to
break them.

## Where to find things

| Folder | What is in it |
|---|---|
| `site/js/engine/` | The simulated computer: scheduler, file system, shell, Git, `ros2`, `colcon`, launch files, message graph, transforms |
| `site/js/sim/` | turtlesim, the robot and its lidar, SLAM, Nav2, ros2_control, MoveIt 2, Xacro, the bridge to MuJoCo |
| `site/js/py/`, `site/js/cpp/` | Python and C++ in web workers, with `rclpy` and `rclcpp` |
| `site/js/data/` | Recordings (MCAP, SQLite), robot shapes, ZIP files, the project starter |
| `site/js/content/` | Lessons: texts in `.md`, checks in the `.js` file with the same name. Explanations, faults, challenges, error messages |
| `site/js/content/exercises/` | Exercises with whole systems. A question is made from its number, and the checks calculate the right answer themselves |
| `site/js/content/nodemaker.js` | The node maker: from a short description to a package in Python or C++, with an explanation for every part |
| `site/js/core/` | Addresses, progress, accounts, courses, reports |
| `site/js/labs/` | the block editor, the route planner and the dynamics lab without their pages: a simple robot on a flat floor, and the program that blocks become. `tests/labs.mjs` compares that program with the blocks |
| `site/js/kit/`, `site/js/ui/` | 3D models, pages, the workbench |
| `tools/` | The build, and scripts that prepare robots and message definitions |
| `tests/` | Everything is played with its own solution. `tests/real/` holds the comparison with the real ROS 2, `tests/visit.mjs` uses the lab and the viewers in a browser as a visitor does |
| `supabase/` | The database, and the functions that make accounts and receive reports |

## Numbers

A visit to the front page loads 16 files with 65 kB before the page is ready. The 3D models come after
that, together 0.8 MB. The first `ros2` command needs 0.8 MB. The big programs (Python 6.5 MB, C++ 40 MB,
physics 3.4 MB) are only loaded when somebody uses them, and stay in the browser afterwards.
