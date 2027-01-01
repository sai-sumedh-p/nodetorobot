// What the pages of the tools say about themselves: title and description for
// search engines, and the text below the tool. Everything here must be true:
// change it together with the tool.

export const TOOL_META = {
  model: {
    title: 'URDF viewer online: open a robot model in the browser',
    about:
      'Open a URDF or Xacro file with its meshes in the browser, turn the robot, move its joints and find mistakes in the model. Free, and your files stay on your computer.',
  },
  recording: {
    title: 'rosbag2 viewer online: open .mcap and .db3 files',
    about:
      'Read a ROS 2 recording in the browser: messages, plots, laser scans, images, frames and logs from .mcap and .db3 files. Free, without installing ROS, and the file stays on your computer.',
  },
  physics: {
    title: 'MuJoCo online: physics simulation of robots in the browser',
    about:
      'Run MuJoCo in the browser: let an SO-101 arm stack cubes, drive a robot dog, a balancing robot and a drone, load your own MJCF or URDF model, and control it with a ROS 2 node in Python. Free, nothing to install.',
  },
  qos: {
    title: 'ROS 2 QoS checker: will publisher and subscriber connect?',
    about:
      'Choose reliability, durability, deadline and liveliness of a ROS 2 publisher and a subscriber, and see if messages arrive and why not. Paste the output of a real robot, and get the code for Python and the command line.',
  },
  angles: {
    title: 'Quaternion to roll, pitch, yaw converter for ROS 2',
    about:
      'Turn quaternions into roll, pitch and yaw and back, in degrees and radians, with the order that ROS uses, and combine transforms. With a picture of the axes, and the code for Python and C++.',
  },
  serial: {
    title: 'Serial monitor and plotter in the browser (Arduino, ESP32, Pico)',
    about:
      'Read what an Arduino, ESP32 or Raspberry Pi Pico sends over USB, as text and as curves, in the browser. No Arduino IDE needed. Works in Chrome and Edge.',
  },
  container: {
    title: 'ROS 2 project generator with Docker, VS Code and tests',
    about:
      'Get a ready ROS 2 workspace as a ZIP file: a package in Python or C++, a launch file, tests, a container for Lyrical or Jazzy, VS Code settings and a workflow for GitHub.',
  },
  blocks: {
    title: 'ROS 2 block editor: visual programming with nodes and topics',
    about:
      'Connect a lidar, a controller and wheels with lines, watch the robot drive, and get the finished ROS 2 program in Python or C++, with every part explained. Free, in the browser, nothing to install.',
  },
  route: {
    title: 'Path planning simulator online: A* with a robot and obstacles',
    about:
      'See how a robot finds its way with A*: the places that the search looks at, the way that it chooses, and a new way when you put a box in front of it. Draw your own map. Free, in the browser.',
  },
  grip: {
    title: 'Robot dynamics simulator: braking, slip and odometry error',
    about:
      'Change grip, load, motors and battery of a robot with two driven wheels, and see its braking distance, the slip of its tyres and the error of its odometry next to a normal robot. Free, in the browser.',
  },
};

export const TOOL_TEXT = {
  blocks: `## How to use it

1. Begin with an example, or with an empty board.
2. Press the output of a block, on its right side, and then the input of the next one. Or pull the line with the mouse.
3. Watch the robot. The numbers on the lines are the messages that travel there at the moment.
4. Change a number, and the robot and the program change with it.
5. With *Drive to the flag*, press anywhere on the floor. The flag moves there, and Kit finds its way around the boxes.

Yellow lines carry a speed (\`geometry_msgs/msg/Twist\`), green ones the distances of a lidar (\`sensor_msgs/msg/LaserScan\`). Two ends fit together only if they have the same type. That is a rule of ROS 2, not of this page.

## What you learn with it

Every robot program is built like this: something **measures**, something **decides**, something **limits** what was decided, and something **moves**. In ROS 2, each of them can be a node of its own. Read more about [nodes](#concepts/nodes) and [topics](#concepts/topics).

## Is the program real?

Yes. It is a complete package for the real ROS 2, with the settings that a lidar needs. *Run it with ROS 2* builds and starts it in our [simulator](#sandbox), on the same floor. *Run it in Gazebo* does the same in our small [Gazebo](#concepts/gazebo), where the messages come through a bridge. We test that the blocks and the program do the same. Before you start it on a real robot, lift its wheels off the floor.

## How does it get to the flag?

It has no map. Ten times per second it looks in 72 directions and takes the free one that is nearest to the flag. That is enough for boxes. In a maze it can get lost, because it never sees more than the next metre. For that, a robot needs a map and a planner: [navigation with Nav2](#concepts/navigation), or the [route planner](#tools/route) to watch one think.

For nodes that do something else, use [the node maker](#write).`,

  route: `## Several robots on one floor

Choose **Crossing** or **One aisle**. Now three robots share the floor, and every one of them has a way that is right for a robot alone. With the right of way, a robot stops in front of the way of another one until it is free. Switch that off, and they crash. That is why a warehouse needs more than a good route planner: something has to decide who goes first. Free software such as [Open-RMF](https://www.open-rmf.org) lets several fleets share one building.

**Copy a link** puts the whole floor into an address, with your boxes and stops. Whoever opens it sees the same floor. Nothing is stored anywhere.

## What you see

- The **dots** are the places that the search has looked at, every 20 cm.
- The **yellow line** is the way to the next stop.
- The **green line** is where the robot really was.

## How it finds the way

The method is called **A\*** (say "A star"). It goes from place to place and always continues where the way so far, plus the straight line to the goal, is shortest. So it looks towards the goal first, and goes around only when it has to. In the end, it leaves out all corners that are not needed.

The robot is not a point: every place must have room for its whole body, and the distance that you choose. If that is too much, no way fits through a gap any more.

## What is easier here than in real life

This robot knows the whole map, and always knows where it is. A real one has to find out both. That is what **SLAM**, **AMCL** and **Nav2** do. You learn them in track 9: [make a map](#f3), [drive to a goal](#f4), and [tune the costmap](#f5). The page [navigation](#concepts/navigation) explains how the parts work together.`,

  grip: `## What you can find out

- **Why does a robot not stop at once?** On a slippery floor, the shortest possible way to stop is v² / (2 · μ · g). With 1.2 m/s and a grip of 0.08, that is almost a metre.
- **Why does it lose its way?** The wheels turn, the robot thinks that it drives, but the tyres slip. Compare the green line with the numbers of the odometry.
- **Why does it always pull to one side?** One worn wheel is enough.
- **What does a heavy load do?** Nothing changes on a good floor as long as the motors are strong enough. Then, suddenly, it does.

## How exact is it?

The model has motors with a highest torque, wheels with a mass, and tyres that slip as soon as they have to push too hard, forwards and sideways together. Its braking distance on a slippery floor agrees with the formula above. The numbers of the motors and tyres are examples, not those of a certain robot. The floor is flat, and the robot cannot tip over.

For arms, legs and things that fall, use the [physics lab](#tools/physics) with MuJoCo.

## What it means for your program

- Never trust the wheels alone. Most robots combine them with an IMU and a lidar.
- Limit the speed and the acceleration, above all with a load.
- Test with the worst case, not with the best one. The page [wheels, speed and odometry](#concepts/odometry) shows how the numbers come about.`,

  model: `## What it opens

- **URDF** and **Xacro**, even when the Xacro files include each other. Arguments such as \`prefix:=left_\` are possible.
- Shapes as **STL**, **OBJ**, **Collada (.dae)** and **glTF (.glb)**, with paths like \`package://my_robot/meshes/base.stl\`.
- A whole **folder** from your computer, files that you drop on the page, or the address of a project on **GitHub**.

Some known robots are one click away: the SO-101 arm of LeRobot, TurtleBot 3 and 4, UR5e, Franka FR3, Kinova Gen3 and the Unitree Go2.

A project on GitHub often holds many files. The viewer looks for the robot among them, and you can choose another one under *Code*. If a small part needs a package from somewhere else, the robot is shown without it, and *Check* says so.

## What it finds

- A link that is connected to nothing, or that has two parents.
- Joints without limits, with an axis of zero length, or with limits the wrong way round.
- Masses and inertias that no real part can have. Simulators react to them with shaking or explosions.
- Shapes that are a thousand times too large, because they were drawn in millimetres.
- Shape files that are missing, with their names.

## My robot looks like loose boxes. Why?

A URDF does not contain its shapes, it only names them. If you open only the \`.urdf\` file, a browser cannot see the folder next to it. Open the **whole folder** of the robot, or give the address on GitHub.

## Your files

They are not uploaded. Everything happens in your browser. Nobody else sees your robot.`,

  recording: `## What it opens

- **MCAP** (\`.mcap\`), the normal format since ROS 2 Iron.
- **SQLite** (\`.db3\`), the normal format up to Humble. Add the \`metadata.yaml\` if you have it.
- Recordings that are split into several files, or compressed with Zstandard.

A \`.bag\` file is a recording of ROS 1. The viewer tells you how to convert it.

## What you see

- All topics with their type, their number of messages and their rate.
- Every message, as text, at the time that you choose.
- Numbers as curves, several in one picture.
- Laser scans, maps, paths, point clouds and frames in 3D, and camera images.
- The log of all nodes, with their warnings.

You can save the numbers as a table (CSV), or play the recording in the simulator and work on it with the \`ros2\` commands.

## The first look at a recording

\`\`\`sh
ros2 bag info my_recording
\`\`\`

This is what you would type on a computer with ROS 2. It shows the topics and the counts. The viewer shows the same, and lets you look inside.

## Your files

The recording is not uploaded. It is read in your browser, and nobody else sees it.`,

  physics: `## What you can do in it

- **Arm and cubes:** click on a cube, and an SO-101 arm picks it up. Click on a place, and it puts it there. The site turns your moves into a ROS 2 program.
- **Robot dog, balancing robot, drone:** drive them with the arrow keys, push them, and see how the controller saves them.
- **Tower and dominoes:** knock them over, in slow motion or on the Moon.
- **Curves:** watch what each joint does while you change gravity, friction and gains.
- **Your own robot:** open an MJCF or URDF file from a folder or from GitHub, change it, and see the effect at once. After a mistake, the lab names the line, and the last version that worked goes on.
- **Known robots:** the Unitree Go2 walks and the tiny Crazyflie flies with the arrow keys. Franka Panda, WidowX 250 and the Shadow Hand move every joint.
- **Other robot dogs and drones:** open one from GitHub, for example Spot or ANYmal from the [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie). The lab finds the legs or the propellers by itself, and you can drive it.

Every scene has its program: a ROS 2 node in Python that you can change and start.

## Is that the real MuJoCo?

Yes. It is MuJoCo 4, compiled for the browser. The same model gives the same movement as on your computer. The part around it, the terminal with ROS 2, is a simulation for learning.

## What it is good for

- To find out if your model stands, falls or explodes, before you install anything.
- To learn what mass, friction, damping and gains do.
- To write your first controller for a robot arm without breaking one.

For training with thousands of robots at once, you need a computer with a graphics card.`,

  qos: `## The rule behind it

A subscriber may ask for **less** than the publisher offers, never for more.

| Setting | Publisher offers | Subscriber asks | Do they connect? |
|---|---|---|---|
| Reliability | reliable | best effort | yes |
| Reliability | best effort | reliable | **no** |
| Durability | transient local | volatile | yes |
| Durability | volatile | transient local | **no** |

The depth of the queue never prevents a connection. It only decides how much is kept.

## The two cases that nearly everybody meets

**A lidar or camera, and nothing arrives.** Sensors usually publish with *best effort*. A normal subscription asks for *reliable*. In Python, use the profile for sensors:

\`\`\`py
from rclpy.qos import qos_profile_sensor_data
self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)
\`\`\`

**A map that never appears in RViz.** A map is sent once and kept for those who come later. RViz has to ask for that: set the *Durability Policy* of the map to *Transient Local*.

## How to see it in a running system

\`\`\`sh
ros2 topic info /scan --verbose
\`\`\`

It prints the settings of every publisher and every subscriber. Paste all of it into the checker, and it tells you what does not fit.`,

  angles: `## The conventions of ROS

- Angles are in **radians**. 90 degrees are 1.5708.
- **x** points forward, **y** to the left, **z** up. A positive yaw turns to the left.
- A quaternion is written **x, y, z, w**. Some libraries put w first, and that is a very common mistake.
- Roll, pitch and yaw turn around the **fixed** axes x, y and z, one after the other.

## In Python

\`\`\`py
import math
from geometry_msgs.msg import Quaternion

def from_yaw(yaw):
    return Quaternion(z=math.sin(yaw / 2), w=math.cos(yaw / 2))

def to_yaw(q):
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))
\`\`\`

For a robot on a flat floor, that is all you need.

## Two traps

- **All four numbers are zero.** That is not "no rotation". It is not a rotation at all, and RViz and Nav2 refuse it. No rotation is x 0, y 0, z 0 and **w 1**.
- **179 and -179 degrees are neighbours.** If you calculate the difference between two angles, bring it back between -π and π: \`atan2(sin(d), cos(d))\`.

The page [rotations](#concepts/rotations) explains all of it with pictures that you can move.`,

  serial: `## What it does

- Shows every line that the board sends, with the time.
- Draws every number as a curve, with its name, if you print it like this:

\`\`\`cpp
Serial.print("left:");
Serial.print(left);
Serial.print(",right:");
Serial.println(right);
\`\`\`

- Sends text to the board.
- Saves everything as a table for Excel, LibreOffice or Python.

## What you need

- **Chrome** or **Edge** on a computer. Firefox and Safari do not let a page talk to USB devices.
- The right speed. The most common ones are 9600 and 115200. If you see strange characters, it is the wrong one.
- On Linux, your user must be in the group \`dialout\`: \`sudo usermod -a -G dialout $USER\`, then sign out and in again.

Only one program at a time can use a port. Close the Arduino IDE first.

## From the board to ROS 2

The page [Arduino, ESP32 and micro-ROS](#concepts/microcontrollers) shows how the numbers from your board become a topic.`,

  container: `## What is in it

- A package in Python or C++, with a node that works from the first minute.
- A launch file and a file with settings.
- Tests that \`colcon test\` runs.
- A **container** with ROS 2. You need Docker, but no Ubuntu.
- Settings for **VS Code**, which opens the project inside the container.
- A workflow for **GitHub**, which builds and tests after every change.

## How to start it

Unpack the ZIP file, open the folder in VS Code, and choose *Reopen in Container*. The first time takes some minutes, because the ROS 2 image is large. If you have Ubuntu with ROS 2, it also works without a container. The README in the ZIP file has every command.

## Why a container?

Your computer stays clean, everybody in your team has the same versions, and you can have Jazzy and Lyrical next to each other. The page [containers](#concepts/docker) explains it from the beginning.`,
};
