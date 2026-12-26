# basics The idea of ROS 2

## ros: What is ROS 2?
A set of free libraries and tools for robot software. It lets many small programs, called nodes, exchange messages, and it brings finished parts for maps, driving and robot arms. The name says "operating system", but it is not one: it runs on top of one, usually Ubuntu Linux.
@more ros2

## why: Why do you use ROS, and not one big program?
A robot does many things at the same time. With separate programs you can write, test, replace and restart each part alone, in Python or in C++. You can use parts that others have written. And if one program stops, the others go on.
@more ros2

## node: What is a node?
A program that does one job, for example reading the lidar. Every node has a name. It talks to other nodes through topics, services and actions, and it has its own parameters. One process can also hold several nodes.
@more nodes

## graph: What is the ROS graph?
All nodes that run right now, and the connections between them. `rqt_graph` draws it. `ros2 node list` and `ros2 topic list` print it.
@more nodes

## languages: In which languages can you write nodes?
Mostly in Python with the library `rclpy`, and in C++ with `rclcpp`. Both build on the same core, called `rcl`. That is why a Python node and a C++ node can talk to each other.
@more languages

## distro: What is a ROS distribution?
A version of ROS whose packages fit together. It has a name, and it belongs to a version of Ubuntu: Humble to 22.04, Jazzy to 24.04, Lyrical to 26.04. The versions of even years are supported for five years.
@more versions

## dds: What is DDS?
An industry standard for exchanging data, which ROS 2 uses underneath. It finds the other programs on the network and delivers the messages. There are several implementations. Fast DDS is the usual one, and the variable `RMW_IMPLEMENTATION` chooses another.
@more middleware

## discovery: How do two nodes find each other without a server?
Every program announces itself on the network, and says which topics it has. If the name, the type and the QoS fit, publisher and subscriber connect directly.
@more discovery

## domain: What is ROS_DOMAIN_ID?
A number that separates groups on the same network. Only nodes with the same number see each other. Without it, the number is 0. In a classroom, every team takes a number of its own, from 0 to 101.
@more discovery

# old ROS 1 and ROS 2

## differences: What are the main differences between ROS 1 and ROS 2?
ROS 2 has no master: nodes find each other by themselves. It uses DDS, with quality of service for bad networks. It is built with colcon instead of catkin, and launch files can be written in Python. It is made for several robots, for real-time work and for security.
@more ros2

## roscore: Why is there no roscore in ROS 2?
In ROS 1, every node had to ask the master for the others. If the master stopped, no new connection was possible. ROS 2 leaves this to DDS, so there is no single program on which everything depends.
@more discovery

## noetic: Is ROS 1 still supported?
No. The support for its last version, Noetic, ended in May 2025. New projects use ROS 2.
@more versions

## translate: What are roscore, rosrun, rostopic, roslaunch and catkin_make in ROS 2?
`roscore` does not exist any more. `rosrun` is `ros2 run`, `rostopic list` is `ros2 topic list`, `roslaunch` is `ros2 launch`, and `catkin_make` is `colcon build`.
@more ros2

## bridge: How can a ROS 1 robot work together with ROS 2?
With `ros1_bridge`. It is a program that is connected to both sides, and passes the messages on.

# topics Topics and messages

## topic: What is a topic?
A named channel for messages, for example `/cmd_vel`. Publishers send to it, subscribers receive from it. The sender does not know who is listening, and nobody answers.
@more topics

## many: How many publishers and subscribers can a topic have?
As many as you like, or none. All of them must use the same message type. Careful: if two nodes send to `/cmd_vel`, the robot gets both, mixed. That is a typical fault.
@more topics

## message: What is a message type?
The description of the fields of a message and their types. It is written in an `.msg` file. A full name has three parts, as in `geometry_msgs/msg/Twist`. `ros2 interface show` prints what is inside.
@more messages

## twist: What is in a Twist message?
Two vectors, `linear` and `angular`, each with x, y and z. A robot on two wheels uses `linear.x`, forward in metres per second, and `angular.z`, turning in radians per second. Left is positive. Newer robots often use `TwistStamped`, which is the same with a time stamp.
@more messages

## stdmsgs: Which message packages do you know?
`std_msgs` for simple values, `geometry_msgs` for places and movement, `sensor_msgs` for lasers, cameras and joints, and `nav_msgs` for maps, paths and odometry.
@more messages

## qos: What is QoS?
Quality of service: the rules of delivery for a topic. The most important ones are reliability, durability and the depth of the queue. Publisher and subscriber each state their own. If they do not fit together, no message arrives.
@more qos

## reliable: What is the difference between reliable and best effort?
*Reliable* sends a lost message again. It is for commands and maps. *Best effort* sends it once. It is for sensors, where the next value comes anyway. A subscriber that wants reliable gets nothing from a publisher that offers only best effort.
@more qos

## depth: What does the 10 in create_publisher(String, 'chatter', 10) mean?
The depth of the queue: up to 10 messages are kept if the other side is slow. After that, the oldest one is thrown away. Everything else stays at the usual settings: reliable, and nothing is kept for late listeners.
@more qos

## latched: What does the durability "transient local" do?
The publisher keeps its last message for those who come later. Maps and robot models are sent like this. The normal setting is *volatile*: whoever comes too late gets nothing old.
@more qos

## silent: A subscriber receives nothing. What do you check?
Does the publisher run? `ros2 node list`. Are the name and the type the same, and does the QoS fit? `ros2 topic info /name --verbose`. Does data come at all? `ros2 topic echo` and `ros2 topic hz`. On two computers: is `ROS_DOMAIN_ID` the same?
@more debugging

## rate: How do you measure how often messages come?
`ros2 topic hz /scan` shows the rate, and `ros2 topic bw /scan` the amount of data per second.
@more topics

# talk Services, actions, parameters

## service: What is a service?
One question and one answer: a client sends a request, a server sends back a response. It is for short things that happen now and then, for example resetting a simulation or switching on a light.
@more services

## topicservice: What is the difference between a topic and a service?
A topic goes on and on, from many to many, and nobody answers. A service is one question with one answer. The values of a sensor belong on a topic. "Take a picture now" is a service.
@more choosing

## action: What is an action?
Something for jobs that take time. The client sends a goal, gets feedback on the way and one result at the end, and it can cancel. Driving to a place and moving an arm are actions.
@more actions

## inside: What is an action made of inside?
Of three services and two topics. The services send the goal, cancel it and fetch the result. The topics carry the feedback and the status.
@more actions

## srvfile: What does a .srv file look like?
First the fields of the request, then a line with three dashes, then the fields of the response. An `.action` file has two such lines: goal, result, feedback.
@more messages

## parameter: What is a parameter?
A setting of a node, such as a speed or a port. It belongs to that node and has a fixed type. `ros2 param set` changes it while the node runs. At the start you set it with `--ros-args -p speed:=0.5`, or with a YAML file.
@more parameters

## declare: How does a Python node use a parameter?
First it declares it: `self.declare_parameter('speed', 1.0)`. Then it reads it: `self.get_parameter('speed').value`. If you read it inside the callback, a change takes effect at once.
@more parameters

## paramfile: What does a parameter file look like?
It is YAML: the name of the node, then `ros__parameters:` with **two** underscores, then the settings. You load it with `--ros-args --params-file my.yaml`.
@more parameters

## choose: Topic, service or action: the battery level, "save the map", "drive to the kitchen"?
The battery level is a topic, because it comes again and again. "Save the map" is a service: one question, one answer. "Drive to the kitchen" is an action, because it takes time, and somebody may want to stop it.
@more choosing

## deadlock: Why can a node hang if it calls a service in a callback and waits?
A normal node has one thread. While the callback waits, nobody is left to receive the answer. That is a deadlock. Use `call_async()` without waiting, or a second thread with a callback group of its own.
@more executors

# build Workspaces and packages

## workspace: What is a workspace?
A folder for your own packages. The sources are in `src`. After `colcon build` there are also the folders `build`, `install` and `log`.
@more workspaces

## folders: What is in build, install and log?
`build` has the half-finished files of the build. `install` has the finished programs, and that is what ROS runs. `log` has the messages of the builds. You can delete all three and build again.
@more workspaces

## package: What is a package, and which files does it need?
The smallest unit that is built and passed on: programs, launch files, settings. `package.xml` is always there, with the name, the version, the licence and the dependencies. A Python package also has `setup.py`, a C++ package has `CMakeLists.txt`.
@more packages

## create: How do you make a new package?
In the folder `src`: `ros2 pkg create my_pkg --build-type ament_python --dependencies rclpy std_msgs`. For C++ the build type is `ament_cmake`, and that is also what you get if you say nothing.
@more packages

## colcon: What is colcon, and what is ament?
colcon is the tool that builds all packages of a workspace in the right order. ament is the build system inside each package: `ament_python` or `ament_cmake`.
@more workspaces

## source: What does "source install/setup.bash" do?
It tells this one terminal where your packages are, by setting environment variables. Without it you read "Package not found". Every new terminal needs it. That is why many people write the line into `~/.bashrc`.
@more workspaces

## overlay: What are the underlay and the overlay?
The installation in `/opt/ros` is the underlay. Your workspace lies on top of it as the overlay. If both have a package with the same name, yours wins.
@more workspaces

## noexec: Why do you get "No executable found"?
The program is not in `setup.py` under `console_scripts`, or the package was not built since you added it. The line looks like this: `'talker = my_pkg.talker:main'`.
@more packages

## symlink: What does colcon build --symlink-install do?
It installs links instead of copies. After a change in a Python file you do not have to build again, only to start the program again. New files and changes in `setup.py` still need a build.
@more workspaces

## rosdep: What is rosdep for?
It reads the dependencies in `package.xml` and installs what is missing on your computer: `rosdep install --from-paths src --ignore-src -y`.
@more dependencies

## ownmsg: What do you need for a message type of your own?
A package with `ament_cmake`. The file in the folder `msg`, `srv` or `action`. `rosidl_generate_interfaces()` in `CMakeLists.txt`. And in `package.xml` the generator, the runtime and the group `rosidl_interface_packages`.
@more messages

# code The code of a node

## steps: What are the steps of a node in Python?
`rclpy.init()`, make the node, `rclpy.spin(node)`, and at the end `rclpy.try_shutdown()`. Most programs also catch `KeyboardInterrupt`, so that Ctrl+C ends them quietly. The node is a class that builds on `Node`. In `__init__` it makes its publishers, subscriptions and timers.
@more nodes

## spin: What does rclpy.spin() do?
It keeps the program alive, and calls your functions when something happens: a message, a timer, a question to a service. Without it, the program reaches its end and stops.
@more callbacks

## callback: What is a callback?
A function that you hand over, and that somebody else calls later. ROS calls it for every message that arrives. You write the name without brackets, `self.on_msg`, because you do not want to call it now.
@more callbacks

## timer: Why a timer, and not a loop with sleep()?
A loop with `sleep()` blocks the node. In that time, no message and no service is handled. A timer calls your function regularly, and in between the node is free.
@more callbacks

## self: Why is a node written as a class, with self?
A callback has to remember things until it is called again: the publisher, a counter, the last position. What you store in `self` stays there as long as the node lives.
@more callbacks

## executor: What is an executor?
The part that decides which callback runs next, and in which thread. `rclpy.spin()` uses one with a single thread. A `MultiThreadedExecutor` can run several at the same time, if their callback groups allow it.
@more executors

## logger: Why get_logger().info() instead of print()?
It adds the time, the level and the name of the node. It also sends the text to the topic `/rosout`, where other tools can show and filter it.
@more logging

## lifecycle: What is a lifecycle node?
A node with fixed states: unconfigured, inactive, active and finalized. A manager can start it step by step, for example the camera before the program that needs it. Nav2 is built from such nodes.
@more lifecycle

# tools Launch files and tools

## launch: What is a launch file?
A file that starts many programs with one command, each with its name, its parameters and its remappings. In Python, the function `generate_launch_description()` returns the list. XML and YAML work too.
@more launch

## remap: What is a namespace, and what is a remapping?
A namespace is a name in front of all names of a node, such as `/robot1`. A remapping changes one single name: `--ros-args -r cmd_vel:=/robot1/cmd_vel`. With them, the same program can work for several robots.
@more names

## rviz: What is the difference between RViz and Gazebo?
RViz shows what the robot knows: sensor values, the map, the frames, the model. Gazebo simulates the world itself, with gravity, contacts and sensors. RViz also works with a real robot, without any simulation.
@more rviz

## bag: What is a bag?
A recording of topics, with the time of every message. `ros2 bag record -o test --topics /scan /odom` records, `ros2 bag play test` plays it back. It is good for finding faults, and for testing without the robot.
@more bags

## rqt: What do you use rqt_graph for?
It draws all nodes and topics, and shows who is connected with whom. It is the first thing to look at when messages do not arrive.
@more rviz

## notmoving: The robot does not move. How do you search for the fault?
From the outside to the inside. Do all nodes run? Is anything published on `/cmd_vel`, and are the values different from zero? Who listens to it? Are the name and the type the same, and does the QoS fit? Then the driver of the motors, and the power.
@more debugging

# model Robot models and frames

## urdf: What is a URDF?
An XML file that describes a robot. *Links* are the rigid parts, *joints* are the connections between them. RViz, simulators and MoveIt read it.
@more urdf

## joints: Which types of joints are there?
`fixed` does not move, `revolute` turns between two limits, `continuous` turns without end, like a wheel, and `prismatic` slides. The rare ones are `floating` and `planar`.
@more urdf

## xacro: What is Xacro?
A way to write a URDF shorter: with variables, calculations and macros, for example one macro for all wheels. The program `xacro` turns it into a normal URDF.
@more xacro

## rsp: What does robot_state_publisher do?
It reads the URDF and the angles of the joints from `/joint_states`. From these it calculates where every link is, and publishes that as frames for tf2.
@more urdf

## tf: What is tf2?
The part of ROS that knows where every coordinate frame is compared to the others, and at which time. You can ask it: where is this point of the laser on the map?
@more frames

## frames: What are map, odom and base_link?
`base_link` is the robot itself. `odom` to `base_link` comes from the wheels: smooth, but it drifts away with time. `map` to `odom` comes from the localization and corrects the drift. Together they give the place of the robot on the map.
@more frames

## odometry: What is odometry?
The robot's own guess of how far it has moved, usually from the turning of its wheels. Wheels slip, and the small errors add up. That is why a robot also needs a map or another sensor.
@more odometry

# robots Maps, driving, arms

## slam: What is SLAM?
*Simultaneous localization and mapping*: the robot draws a map, and at the same time finds out where it is on this map. For a flat laser, the usual package in ROS 2 is `slam_toolbox`.
@more slam

## grid: What is an occupancy grid?
A map made of small squares. Every square has a number: from 0 for free to 100 for occupied, and -1 for unknown. The message type is `nav_msgs/msg/OccupancyGrid`.
@more slam

## nav2: What is Nav2?
The navigation system of ROS 2. It plans a way through the map, follows it, avoids obstacles, and tries to free itself when it is stuck. You send the goal with the action `NavigateToPose`.
@more navigation

## amcl: What does AMCL do?
It finds the place of the robot on a map that is there already, by comparing the laser with the map. It works with many guesses at once, called particles.
@more localization

## costmap: What is a costmap?
A map that says how bad it is to drive somewhere. Around every obstacle there is an extra border, called inflation. The global one is for the whole way, the local one for what is near.
@more navigation

## scan: What is in a LaserScan message?
The list `ranges` with the distances, the angle of the first beam, the angle between two beams, and the smallest and the largest distance that counts.
@more lidar

## kinematics: What is the difference between forward and inverse kinematics?
*Forward*: you know the angles of the joints, and calculate where the hand is. There is exactly one answer. *Inverse*: you know where the hand should be, and look for the angles. There can be several answers, or none.
@more moveit

## dof: What are degrees of freedom?
The number of independent movements. An arm needs six of them to bring its hand to any place in any direction. The small arm SO-101 has five, plus the gripper.
@more moveit

## moveit: What is MoveIt 2?
The software for robot arms in ROS 2. It calculates the angles for a goal, plans a movement that hits nothing, and sends it to the controllers.
@more moveit

## control: What is ros2_control?
The layer between the controllers and the motors. The hardware part offers values such as position and speed. Controllers such as `diff_drive_controller` or `joint_trajectory_controller` read and write them.
@more control

## pid: What does a PID controller do?
It compares what you want with what is measured. P reacts to the error of now, I to what has added up over time, and D to how fast the error changes.
@more pid
