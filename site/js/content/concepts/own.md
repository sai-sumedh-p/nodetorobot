# versions
@pic Every May a new one appears. The even years are supported for five years. Take one of those.
size 660x212
path "M20 172H640" width=5 arrow
text 60,200 "2022" anchor=middle
text 176,200 "2024" anchor=middle
text 292,200 "2026" anchor=middle
text 408,200 "2028" anchor=middle
text 524,200 "2030" anchor=middle
box 84,20 290x34 ivory
text 98,43 "Humble, until May 2027" bold color=#1a1712 size=15.5
box 200,68 290x34 sky
text 214,91 "Jazzy, until May 2029" bold color=#1a1712 size=15.5
box 316,116 290x34 yellow
text 330,139 "Lyrical, until May 2031" bold color=#1a1712 size=15.5
path "M352 8V166" color=red width=4
text 362,16 "today" color=red bold size=15
@end
ROS 2 comes in versions, called *distributions* or "distros". Each has a name with a rising first letter and a turtle: Humble Hawksbill, Iron Irwini, Jazzy Jalisco, Kilted Kaiju, Lyrical Luth. A new one appears every year on World Turtle Day, in May.

The versions of **even years** are supported for five years (LTS, *long-term support*). Those of odd years only for a year and a half. For learning and for projects, take the newest long-term version that fits your Ubuntu.

@play which

| Version | From | Until | Ubuntu |
|---|---|---|---|
| **Lyrical** | May 2026 | May 2031 | 26.04 |
| Kilted | May 2025 | November 2026, over | 24.04 |
| **Jazzy** | May 2024 | May 2029 | 24.04 |
| Humble | May 2022 | May 2027 | 22.04 |
| Rolling | always changing | never ends | the newest |

This site teaches **Lyrical**. Where Jazzy differs, the lessons say so. The ideas are the same in all of them, and nine out of ten commands are too.

@lab none
@try 1 echo $ROS_DISTRO
Which version is active in this terminal?
@see lyrical
@try 1 ls /opt/ros
Which ones are installed on this computer?
@see lyrical
@end

## What changed for you between Jazzy and Lyrical

- turtlesim's messages moved: `turtlesim/msg/Pose` in Jazzy is `turtlesim_msgs/msg/Pose` today.
- C++ needs C++20, and `ament_target_dependencies` is gone. Use `target_link_libraries`.
- The demo nodes talk with `example_interfaces/msg/String` instead of `std_msgs/msg/String`.
- Gazebo Harmonic became Gazebo Jetty.

## Mistakes people make

- **A tutorial for another version.** The version is in the address of every official page: `docs.ros.org/en/lyrical/`. There is a switch for it at the top.
- **The newest Ubuntu with an old ROS.** Each version has packages for one Ubuntu only. If they do not match, `apt` finds nothing.
- **Laptop with Jazzy, robot with Humble.** Messages may differ between versions. It often works, and then suddenly not. Use the same everywhere.

@deep moving to a new version, platform tiers, and Rolling
**When to move?** Not in May. Give the packages you need three to six months. Look them up on [index.ros.org](https://index.ros.org) before you decide. A robot in daily use may skip one long-term version, but not two.

**How to move:** set up the new version in a [container](#concepts/docker) beside the old one, build your workspace there, read the release notes under "Changes since", run your tests, then switch the robot. Keep the old image.

**Tiers.** *Tier 1*: finished packages, tested every night. For Lyrical that is Ubuntu 26.04 on normal PCs and ARM, and Windows 11. *Tier 2*: Red Hat 10. *Tier 3*: the community tries (Ubuntu 24.04, Debian 13, macOS), and you build it yourself. The list is in REP 2000.

**Two versions on one computer** do not disturb each other as long as you never source both in one terminal. Usually they need different Ubuntus anyway.

**Rolling** is where development happens. Packages change without a warning. It is right for people who write drivers or libraries for others.

The letters go on: after Lyrical comes M. Names are chosen by the community.
@end
@ask Your laptop has Ubuntu 24.04, and you begin a two-year project. Which version is the easiest?
- Lyrical, because it is the newest
+ Jazzy
- Rolling
@why Jazzy has finished packages for 24.04 and is supported until May 2029. For Lyrical you would first upgrade to Ubuntu 26.04 or use a container.
@next install windows docker
@doc Releases | All distributions with dates

# install
@pic Three things: tell Ubuntu where to look, install, and source.
size 660x176
node a 12,46 190x80 "Add the shop" ivory "where ROS packages live"
node b 236,46 190x80 "apt install" yellow "about 10 minutes"
node c 460,46 190x80 "source" lime "every new terminal"
line a b
line b c
@end
You can learn everything on this site without installing anything. But sooner or later you want ROS 2 on your own computer. On Ubuntu it is six commands.

**Before you start:** which Ubuntu do you have? Type `lsb_release -a`. For *Lyrical* you need **26.04**, for *Jazzy* **24.04**. Otherwise read [Which version](#concepts/versions).

## The commands

**1. Add the ROS package source.** This downloads one small package that contains the address and the key of the ROS servers.

```sh
sudo apt update && sudo apt install -y curl software-properties-common
sudo add-apt-repository universe
export V=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/ros-infrastructure/ros-apt-source/releases/latest | awk -F/ '{print $NF}')
curl -L -o /tmp/ros2.deb "https://github.com/ros-infrastructure/ros-apt-source/releases/download/${V}/ros2-apt-source_${V}.$(. /etc/os-release && echo $VERSION_CODENAME)_all.deb"
sudo dpkg -i /tmp/ros2.deb
```

**2. Install ROS 2** with all graphical tools, and the tools for building:

```sh
sudo apt update && sudo apt upgrade
sudo apt install ros-lyrical-desktop ros-dev-tools
```

**3. Let every new terminal know about it:**

```sh
echo "source /opt/ros/lyrical/setup.bash" >> ~/.bashrc
source ~/.bashrc
```

**4. Prepare rosdep**, once per computer. It will install what packages need:

```sh
sudo rosdep init
rosdep update
```

## Does it work?

Open two terminals:

```sh
ros2 run demo_nodes_cpp talker
```

```sh
ros2 run demo_nodes_py listener
```

If the second one says "I heard", everything is fine: C++, Python and the connection between them.

@lab graph
The same test, here:
@try 1 ros2 run demo_nodes_cpp talker
Terminal 1.
@see Publishing
@try 2 ros2 run demo_nodes_py listener
Terminal 2.
@see I heard
@try 3 ros2 doctor
And a check of the whole installation.
@see checks passed
@end

## Three lines I would add to `~/.bashrc`

```sh
export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST   # only this computer, while learning
export ROS_PYTHON_CHECK_FIELDS=1                 # Python names wrong message fields
source /usr/share/colcon_argcomplete/hook/colcon-argcomplete.bash   # Tab completes colcon
```

## Mistakes people make

- **`Unable to locate package ros-lyrical-desktop`.** This Ubuntu does not fit the ROS version, or step 1 failed. Look at `cat /etc/os-release`.
- **`ros2: command not found`.** Step 3 is missing in this terminal. See [Sourcing](#concepts/sourcing).
- **Following a video from 2021.** The way to add the package source has changed. Trust the official page.
- **Installing it in a virtual machine and wondering why Gazebo crawls.** 3D needs a real graphics card. See [Windows](#concepts/windows).

@deep smaller installations, from source, and removing it
`ros-lyrical-ros-base` has no windows: for robots and servers, a fraction of the size. `ros-lyrical-ros-core` is the bare minimum. `ros-lyrical-perception` adds image processing. REP 2001 lists what is in which.

**From source** you build ROS itself, in one to three hours. You need it only on systems without packages, or to change ROS itself. For changing *one* package, put just this one into your [workspace](#concepts/workspaces).

**Without root rights**, for example at university: RoboStack installs ROS 2 with conda or pixi into your home folder, or unpack the binary archive.

**Updates** come with the normal `apt upgrade`, usually every few weeks as one large *sync*. Rebuild your workspace afterwards. If a C++ node suddenly crashes after an update, delete `build` and `install` first.

**Remove it:** `sudo apt remove '~nros-lyrical-*' && sudo apt autoremove`, then take the line out of `~/.bashrc`.

A server without a screen needs a UTF-8 language setting (`locale` must show it), or some tools fail with odd characters.
@end
@ask After the installation, `ros2` works in the terminal where you installed it, but not in a new one. What did you forget?
- To restart the computer
+ The line in `~/.bashrc`
- To pay for it
@why `source` works only for the terminal in which you type it. The line in `~/.bashrc` does it for every new one.
@next sourcing editor workspaces
@doc Get-Started/Installation/Ubuntu-Install-Debs | Installing on Ubuntu
@doc Get-Started/Installation/Installation-Troubleshooting | When the installation fails

# windows
@pic Ubuntu lives inside Windows. Files, windows and the network are shared.
size 660x206
box 14,14 632x178 sky alpha=0.35
text 36,46 "Windows 11" bold size=18
box 214,34 410x138 orange alpha=0.55
text 236,66 "WSL: Ubuntu 26.04" bold color=#1a1712 size=18
node r 236,86 160x66 "ROS 2" white
node g 440,86 160x66 "RViz, Gazebo" white
line r g dots=1
icon laptop 60,72 104 ivory
@end
ROS 2 is at home on Ubuntu. On Windows, **WSL** (*Windows Subsystem for Linux*) gives you a real Ubuntu that runs next to your normal programs. No second hard disk, no restart to change over. For learning, for programming and for simulation it is all you need.

## Install

**1.** Open *PowerShell* as administrator and type:

```sh PowerShell
wsl --install Ubuntu-26.04
```

Restart if you are asked to. Then Ubuntu opens and wants a user name and a password for itself.

**2.** Now you are in Ubuntu. Go on exactly as in [Install ROS 2 on Ubuntu](#concepts/install).

That is all. Graphical programs work at once: `rviz2` opens a normal window on your desktop.

## Good to know

- **Your files:** in Windows Explorer, type `\\wsl$` into the address line. From Ubuntu, `C:` is `/mnt/c`. Keep your workspace *inside* Ubuntu (`~/ros2_ws`). Under `/mnt/c`, building is many times slower.
- **VS Code:** install the extension *WSL*, then type `code .` in the Ubuntu terminal.
- **Copy and paste** in the terminal: Ctrl+Shift+C and Ctrl+Shift+V.

## USB: an Arduino or a lidar

USB devices belong to Windows at first. The free program *usbipd* hands them over:

```sh PowerShell as administrator
winget install usbipd
usbipd list
usbipd bind --busid 2-4
usbipd attach --wsl --busid 2-4
```

After that the device is in Ubuntu as `/dev/ttyUSB0` or `/dev/ttyACM0`. After you unplug it, attach it again.

## A real robot in the Wi-Fi

By default, Ubuntu sits behind Windows as if behind a router, and [discovery](#concepts/discovery) does not get through. Write this into the file `C:\Users\<you>\.wslconfig`, then `wsl --shutdown`:

```ini .wslconfig
[wsl2]
networkingMode=mirrored
```

Allow the connection in the Windows firewall too. If the robot stays invisible, name its address in `ROS_STATIC_PEERS`, or use [Zenoh](#concepts/middleware).

## Mistakes people make

- **`wsl` opens something without `apt`.** Another Linux is the default, often one from Docker. `wsl --set-default Ubuntu-26.04`.
- **Everything is slow.** The workspace is under `/mnt/c`, or WSL has too little memory. In `.wslconfig` you can set `memory=8GB`.
- **Gazebo flickers or stays black.** Update the graphics driver *in Windows*. If it does not help: `export LIBGL_ALWAYS_SOFTWARE=1`.

@deep ROS 2 directly on Windows, Docker, and dual boot
**Native.** Windows 11 is a Tier 1 platform for Lyrical: there is a zip file with finished programs, and `pixi` installs what it needs. It is meant for people whose software must run on Windows. Only the base packages are included. Nav2, MoveIt and most drivers are not. For learning, WSL is the better way.

**RoboStack** offers many more packages for native Windows, through conda.

**Docker Desktop** uses WSL as well. If you already work with containers, `osrf/ros:lyrical-desktop` in WSL 2 is a good alternative.

**Dual boot** (Ubuntu beside Windows on the same computer) is worth it when you need the graphics card fully, camera latency matters, or you work with real robots every day. An external SSD does it too, without risk for your Windows.

**Virtual machines** (VirtualBox, VMware) work for the command line. 3D is slow, and USB is often shaky.

The Ubuntu in WSL uses `systemd`, so services and `snap` work. Its clock can lag behind after the computer slept: `sudo hwclock -s` or a restart of WSL. tf2 errors after lunch often have this reason.
@end
@ask Where should your workspace be, when you work with WSL?
- On the desktop of Windows, `/mnt/c/Users/...`
+ In the home folder of Ubuntu, `~/ros2_ws`
- On a USB stick
@why Every access to `/mnt/c` has to pass between two systems. A build with thousands of small files then takes many times longer.
@next install editor robot-network
@doc https://learn.microsoft.com/windows/wsl/install | Installing WSL (Microsoft)
@doc Get-Started/Installation/Windows-Install-Binary | ROS 2 directly on Windows

# mac
@pic A Mac cannot run ROS 2 from a package list. Two good ways around it.
size 660x196
icon laptop 14,40 116 ivory
node a 210,14 210x70 "Virtual machine" yellow "a whole Ubuntu in a window"
node b 210,112 210x70 "Container" sky "Docker, no windows"
line 138,86 204,54
line 138,104 204,142
text 440,44 "easiest to begin with"
text 440,66 "RViz works" mute
text 440,142 "quick and light"
text 440,164 "look with a browser tool" mute
@end
There are no finished ROS 2 packages for macOS. Apple's own system is Tier 3: possible, but you build it yourself, and few people do. So use a small Ubuntu inside your Mac.

**For the first weeks** you need none of this. Everything on this site works in the browser of a Mac.

## Way 1: a virtual machine

1. Install **UTM**, which is free. (Parallels costs money and has faster graphics.)
2. Download **Ubuntu 26.04 for ARM** if you have an Apple chip (M1 or later), the normal one for an Intel Mac.
3. Make a new virtual machine, *Virtualize*, with half of your memory and 60 GB of disk.
4. In it, follow [Install ROS 2 on Ubuntu](#concepts/install). The packages for ARM have the same names.

RViz and turtlesim run well. Gazebo runs, but slowly.

## Way 2: a container

With Docker Desktop, OrbStack or Colima:

```sh
docker run -it --name ros -v ~/ros2_ws:/ros2_ws -p 8765:8765 ros:lyrical
```

Your code stays on the Mac in `~/ros2_ws`, and is built inside. Containers have no windows. The container from our [project starter](#tools/container) therefore comes with a small desktop that you open in the browser. Or start the bridge inside, and look with Foxglove:

```sh Inside the container
apt update && apt install -y ros-lyrical-foxglove-bridge
ros2 launch foxglove_bridge foxglove_bridge_launch.xml
```

Then open Foxglove or Lichtblick and connect to `ws://localhost:8765`.

## Mistakes people make

- **The wrong Ubuntu.** A PC image on an Apple chip is *emulated*, ten times slower. Take ARM64.
- **`--network host` in Docker on a Mac.** It does not mean your Mac but a hidden virtual machine. Discovery to a robot does not work like this. Use the virtual machine with *bridged* networking, or Zenoh.
- **USB in a container.** Docker on a Mac cannot pass on USB devices. UTM can.

@deep RoboStack, Nix, real robots, and a computer in the cloud
**RoboStack** builds ROS 2 for conda, also for Apple chips. With pixi you get a folder with everything in it, without a virtual machine:

```sh
pixi init robot && cd robot
pixi workspace channel add robostack-jazzy conda-forge
pixi add ros-jazzy-desktop
pixi run rviz2
```

Look at [robostack.github.io](https://robostack.github.io) to see which version is ready. RViz and turtlesim run natively. Not every package exists, and some need patience.

**Asahi Linux** runs directly on M1 and M2 Macs. Fast, but its Linux is Fedora, so ROS runs in a container.

**A robot on the network.** In UTM choose *Bridged* so that the virtual machine gets an address of its own on your Wi-Fi. Then discovery works as with any other computer.

**A computer elsewhere.** A small old PC with Ubuntu on the shelf, used through VS Code *Remote SSH*, is often the most pleasant solution of all, and it can become the robot's brain later.
@end
@ask You have a Mac with an M3 chip and make a virtual machine. Which Ubuntu do you download?
- The normal one for PCs (AMD64)
+ The one for ARM64
- It does not matter
@why Apple chips are ARM. With the ARM version the virtual machine runs at almost full speed, and ROS has finished packages for it.
@next install docker editor
@doc Get-Started/Installation | All ways to install

# raspberry-pi
@pic The laptop is for writing and looking. The Pi is for driving. They talk over Wi-Fi.
size 660x190
icon laptop 14,30 124 ivory
text 76,182 "RViz, VS Code" anchor=middle bold
line 146,86 300,86 "ssh and ROS 2" both dots=1 dy=-14
node p 316,40 170x96 "Raspberry Pi" lime "no screen, no mouse"
icon lidar 536,8 74 steel
icon wheel 540,104 68 orange
line p 532,52
line p 536,134
@end
A Raspberry Pi is a complete computer, as small as a bank card. It is quick enough for drivers, maps and navigation of an indoor robot. It is too slow for large neural networks and for RViz. Those stay on your laptop.

**Which one?** A Pi 5 or a Pi 4, with 4 GB of memory or more. Memory has become expensive in 2026, so compare prices, including those of other small boards and used mini PCs. A Pi 3 or a Zero is too weak for navigation, but fine for a camera or as a bridge to the motors.

## Set it up

1. On your laptop, install the *Raspberry Pi Imager*. Choose **Other general-purpose OS → Ubuntu → Ubuntu Server 26.04 LTS (64-bit)**.
2. **Before writing, press "Edit settings":** a name for the Pi (`robot`), user and password, your Wi-Fi, and switch on SSH. Now you never need a screen for it.
3. Put in the card, switch it on, wait two minutes, and log in from your laptop:

```sh
ssh kit@robot.local
```

4. [Install ROS 2](#concepts/install) as on a laptop, but the small version, without windows:

```sh
sudo apt install ros-lyrical-ros-base ros-dev-tools
```

Now start a talker on the Pi and a listener on the laptop. If they hear each other, the hardest part is done. If not, see [Connect laptop and robot](#concepts/robot-network).

## Heat, power, card

- **Power.** A Pi 5 wants 5 V and up to 5 A. A cheap converter lets the voltage sag, and the Pi slows down or restarts when the motors start. `vcgencmd get_throttled` must say `0x0`.
- **Heat.** Under load it needs a small fan.
- **The card dies.** SD cards do not like being written all day and being switched off hard. Use an SSD for anything serious, and always shut down with `sudo poweroff`.

## Mistakes people make

- **Raspberry Pi OS and then `apt install ros-...`.** There are no ROS packages for it. Take Ubuntu, or use a [container](#concepts/docker).
- **Building Nav2 on the Pi.** It takes hours or runs out of memory. Install finished packages. For your own large ones: `colcon build --parallel-workers 1` and a swap file.
- **RViz over the network from the Pi.** Start RViz on the laptop. It gets the topics directly.

@deep pins, cameras, Jetson, and an image for ten robots
**Pins (GPIO).** On Ubuntu use `lgpio` or `gpiozero` with it. The old `RPi.GPIO` does not work on a Pi 5. Speed control and encoder counting do not belong here anyway, but on a [microcontroller](#concepts/microcontrollers): Linux is not punctual enough.

**The serial port on the pins** is `/dev/ttyAMA0` on a Pi 5 and often `/dev/ttyS0` on older ones. Switch off the login console on it first. Simpler: use USB.

**Camera.** `camera_ros` works with the official cameras through libcamera. On Ubuntu, some newer sensors need a libcamera from the Raspberry Pi repository. USB webcams with `usb_cam` always work.

**Discovery on a small computer:** fifty nodes on the network cost the Pi noticeable work. Keep laptop tools few, or use Zenoh.

**NVIDIA Jetson.** For neural networks. It uses NVIDIA's own Ubuntu (JetPack), usually one version behind, so you run ROS in a container. NVIDIA's Isaac ROS images are made for this.

**Ten identical robots.** Do not set up ten cards by hand. Write a script or use *cloud-init* in the image, give every robot its name and `ROS_DOMAIN_ID` from one file, and put your software into a container.

**A robot without internet** has no correct time after switching on. Add a small clock (the Pi 5 has a connector for its battery), or let it ask your laptop with `chrony`.
@end
@ask The Pi restarts whenever the robot begins to drive. What is the most likely reason?
- A bug in ROS 2
+ The motors pull the voltage down
- The Wi-Fi is too slow
@why Starting motors need a lot of current for a moment. Give the Pi its own good 5 V converter, straight from the battery.
@next robot-network parts microcontrollers
@doc Get-Started/Installation/Installing-on-Raspberry-Pi | Installing on a Raspberry Pi

# editor
@pic Start the editor from a terminal that knows ROS. Then the editor knows it too.
size 660x180
node a 12,54 200x72 "Terminal" dark "source setup.bash"
node b 250,54 160x72 "code ." yellow
node c 450,54 198x72 "VS Code" sky "finds rclpy and your code"
line a b
line b c
@end
You can write ROS 2 programs with any editor. Most people use **Visual Studio Code**: it is free, runs everywhere, and can also work on a robot or in a container.

## Five steps

1. Install VS Code. On [Windows with WSL](#concepts/windows), install it in Windows, plus the extension *WSL*.
2. Install the extensions **Python**, **C/C++** (or *clangd*), **CMake**, **XML** and **YAML**. The *Robotics Developer Environment* pack (`ranch-hand-robotics.rde-pack`) adds commands for ROS: start launch files, look at URDF, attach a debugger.
3. **Always start it from a sourced terminal:**

```sh
cd ~/ros2_ws
source install/setup.bash
code .
```

Then it finds `rclpy` and all your messages. If you start it with the mouse, everything is underlined in red.

4. Build with `--symlink-install`, so that breakpoints in Python sit in the right file.
5. For C++, let the compiler tell the editor how each file is built:

```sh
colcon build --symlink-install --cmake-args -DCMAKE_EXPORT_COMPILE_COMMANDS=ON
ln -s build/compile_commands.json .
```

## The robot as if it were here

With the extension *Remote - SSH* your editor opens a folder **on the robot**. You type on the laptop, the files are on the Pi, and the terminal below is the Pi's. No copying back and forth.

@lab none
@try 1 ros2 pkg prefix rclpy
Is this terminal ready? If this prints a path, start `code .` here.
@see /opt/ros
@end

## Mistakes people make

- **`import rclpy` is red, but the program runs.** The editor was started without sourcing. Close it completely and start it from the terminal.
- **Your own messages are red.** Build and source once, then restart the editor.
- **Opening `~/ros2_ws/src/my_package`.** Open the workspace folder. Otherwise search and settings do not see the other packages.

@deep debugging in Python and C++, tasks, formatting, and other editors
**Debug a Python node.** Install `python3-debugpy`, then start

```sh
ros2 run --prefix 'python3 -m debugpy --listen 5678 --wait-for-client' my_robot driver
```

and in VS Code choose *Python: Remote Attach* with port 5678. The node waits until you are connected.

**Debug a C++ node.** Build with `-DCMAKE_BUILD_TYPE=Debug`. Configure `cppdbg` with the program `install/my_robot/lib/my_robot/driver`, or attach to a running process.

**Tasks.** A file `.vscode/tasks.json` with one entry for `colcon build` makes Ctrl+Shift+B build your workspace and lists the compiler's errors with a click to the line.

**Formatting.** The ROS code style is checked by `ament_flake8` and `ament_uncrustify`. For C++, many projects use `clang-format` with the file from Nav2 or MoveIt. Format on save, and never discuss it again.

**A complete environment as a file.** A folder `.devcontainer` describes the container in which VS Code should work: same Ubuntu, same ROS, same extensions for everybody in the team. The [project starter](#tools/container) makes one for you.

**Others:** CLion can open the `compile_commands.json` of a workspace. PyCharm works when it is started from a sourced terminal. In vim, emacs and similar editors, `clangd` and `pyright` give the same help.
@end
@ask In VS Code every `import rclpy` is underlined, but `ros2 run` works. What do you do?
- Install rclpy with pip
+ Close VS Code and start it with `code .` from a sourced terminal
- Ignore it forever
@why The editor inherits the variables of the terminal that started it. `pip install rclpy` would not give you ROS 2.
@next workspaces debugging docker
@doc Developer-Tools/Debugging/ROS-2-IDEs | Editors and ROS 2

# ideas
@pic Begin on the left. Most robots on the right began there, too.
size 660x186
icon laptop 44,6 92 lime
text 90,122 "Only a laptop" bold anchor=middle size=18
text 90,147 "costs nothing" anchor=middle size=16 mute
icon robot 206,6 92 yellow
text 252,122 "A small robot" bold anchor=middle size=18
text 252,147 "from about $50" anchor=middle size=16 mute
icon arm 364,6 92 orange
text 410,122 "An arm" bold anchor=middle size=18
text 410,147 "a few hundred" anchor=middle size=16 mute
icon person 524,6 92 sky
text 570,122 "A team" bold anchor=middle size=18
text 570,147 "and one year" anchor=middle size=16 mute
path "M150 52H196M310 52H354M468 52H514" width=4
@end
You learn most from something of your own. It does not have to be new. It has to be something that **you** want to see working, because there will be an evening when nothing works, and then only that helps.

## With nothing but a laptop

All of these run in a simulator. You can begin with them on this site today.

| Idea | What is hard about it | Begin with |
|---|---|---|
| **Robot vacuum.** Drives over the whole floor | to know where it has been | the program below, then {{f2}} |
| **Explorer.** Enters an unknown building and comes back with a map | to decide where to look next | [Explore](#challenge-explore) |
| **Delivery robot.** Three rooms, one battery | the best order, and charging in time | [Courier](#challenge-courier) |
| **Sorting arm.** Puts things where they belong | to grip without knocking anything over | [Pick and place](#challenge-pick) |
| **Balancing robot.** Stands on two wheels | to correct 200 times per second | the [physics lab](#tools/physics) |
| **"Go to the kitchen."** Understands sentences | words have to become a goal | [actions](#concepts/actions), {{f4}} |

About the last one: a language model may choose the goal, but only from a list that you wrote. It never gets to send speeds to `/cmd_vel`.

## With a small robot

[Andino](https://github.com/Ekumen-OS/andino), [linorobot2](https://linorobot.github.io/linorobot2/) and [MARPY](https://github.com/LevinTamir/MARPY) are open designs with a parts list, wiring and code for ROS 2. The parts of MARPY cost less than $50, says its maker. Or build [your own](#concepts/first-robot).

| Idea | What is hard about it | Begin with |
|---|---|---|
| **Night watch.** Drives a round, and sends a photo when something has changed | the same room looks different at night | [Nav2](#concepts/navigation), [cameras](#concepts/cameras) |
| **Follow me.** Stays one metre behind you | to lose nobody and to hit nobody | [lidar](#concepts/lidar), [recognising things](#concepts/perception) |
| **Waiter.** Comes when somebody presses a button | two people press at once | [topic, service or action?](#concepts/choosing) |
| **Plant doctor.** Measures and waters, and does not drive at all | to run three months without you | [ESP32](#concepts/microcontrollers), [running without you](#concepts/deploy) |

## With an arm

The [SO-101](https://so101-ros2.readthedocs.io/latest/) is an open arm made with a 3D printer. There are several ROS 2 packages for it.

| Idea | What is hard about it | Begin with |
|---|---|---|
| **Chess partner.** Sees your move and makes its own | camera and arm must agree to a few millimetres | [frames](#concepts/frames), [MoveIt](#concepts/moveit) |
| **Show it once.** You guide the arm by hand, and it learns to do the same | "once" is really fifty good recordings | [LeRobot](https://huggingface.co/docs/lerobot/index), see below |

## With a team and a year

| Idea | What is hard about it | Begin with |
|---|---|---|
| **Race car.** [RoboRacer](https://roboracer.ai/), formerly known as F1TENTH, has a free course, a simulator and real races | to brake late, and to brake | {{c4}}, [control loops](#concepts/pid) |
| **Drone.** [PX4](https://docs.px4.io/main/en/ros2/user_guide.html) flies it, and shares its data with ROS 2 | it cannot stop and think, it falls | their simulator, and the law on flying |
| **Field robot.** Weeds, measures or carries, outdoors | mud, rain, and a GPS that is metres off | [sensor fusion](#concepts/fusion) |
| **Car.** [Autoware](https://docs.autoware.org/) is a complete self-driving system made of ROS 2 nodes | its size. One part of it is a good thesis | their simulator |
| **Two robots carry one table** | to move as one | [Formation](#challenge-formation), [several robots](#concepts/fleets) |

@lab robot
@bg ros2 launch kit_sim world.launch.py world:=room
The robot vacuum, first version. Fifty lines, no map, no plan. That is how the first ones you could buy worked.
@try 1 python3 ~/vacuum.py
It drives until something is near, turns in a random direction, and goes on. Switch on *Trail* in the view, and let it run for two minutes. Which corner does it never reach?
@see square metres
@end

@code 1 python3 ~/vacuum.py
@see square metres
```py ~/vacuum.py
import math
import random

import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Vacuum(Node):
    def __init__(self):
        super().__init__('vacuum')
        self.turn_until = 0.0
        self.side = 1.0
        self.clean = set()                      # squares of 10 cm that it has passed
        self.drive = self.create_publisher(Twist, 'cmd_vel', 10)
        self.create_subscription(LaserScan, 'scan', self.on_scan, qos_profile_sensor_data)
        self.create_subscription(Odometry, 'odom', self.on_odom, 10)
        self.create_timer(5.0, self.report)

    def on_scan(self, scan):
        now = self.get_clock().now().nanoseconds / 1e9
        near = 9.0
        for i, r in enumerate(scan.ranges):     # only what lies in front counts
            angle = math.remainder(scan.angle_min + i * scan.angle_increment, math.tau)
            if abs(angle) < 0.7 and scan.range_min < r < scan.range_max:
                near = min(near, r)
        if near < 0.35 and now > self.turn_until:
            self.turn_until = now + random.uniform(0.6, 2.0)
            self.side = random.choice([-1.0, 1.0])
        go = Twist()
        if now < self.turn_until:
            go.angular.z = 1.5 * self.side
        else:
            go.linear.x = 0.3
        self.drive.publish(go)

    def on_odom(self, odom):
        p = odom.pose.pose.position
        for dx in (-1, 0, 1):                   # the brush is 30 cm wide
            for dy in (-1, 0, 1):
                self.clean.add((round(p.x * 10) + dx, round(p.y * 10) + dy))

    def report(self):
        self.get_logger().info(f'{len(self.clean) / 100:.1f} square metres are clean')


def main():
    rclpy.init()
    rclpy.spin(Vacuum())


if __name__ == '__main__':
    main()
```
@end

**Now make it yours.** Write down how much is clean after two minutes. Then replace chance with a plan: straight lanes, one next to the other. How much better is it? That is a complete small project, with a question, a program and a number at the end.

## From an idea to a project

1. **One sentence with a number.** "Finds the red ball in a room in under a minute, nine times out of ten." Without the number, you will never know that you are done.
2. **Two weeks to the first run**, in a simulator, in the ugliest way that works.
3. **Look at what exists.** [index.ros.org](https://index.ros.org) lists the packages for ROS 2. A driver that somebody has written saves you a month.
4. **Buy last.** When the program runs in the simulator, you know which robot you need.
5. **Show it.** One minute of video, and a README with which somebody else can start it. This says more about you than a certificate.

@deep robots that learn, and why they still need plain code
There are two common ways to a robot that learns. In **imitation learning**, you guide the robot through a task many times and record cameras and joints. A network then learns to turn pictures into movements. In **reinforcement learning**, a robot tries things thousands of times in a simulator and gets points. Walking robots are made this way, because nobody can write down how to walk.

In ROS 2, a trained network is a node like any other: `/image_raw` and `/joint_states` go in, commands for the joints come out, 10 to 50 times per second. That has a pleasant result. You can [record](#concepts/bags) its input, replace it by plain code, and test everything around it without the network.

**What stays plain code:** the limits. A network has no idea what it has never seen. Between it and the motors belongs a small node that you can read in one minute: joint limits, top speed, "stop when nothing new has come for 0.2 s". [ros2_control](#concepts/control) does a part of this for you.

**What you need:** for imitation, an arm, two cameras, an evening of recordings and a graphics card. For reinforcement learning, a fast [simulator](#concepts/simulation) and patience: what works there often fails on the real robot at first. People then change friction, weight and delays at random during training, so that the real robot is only one more variation.
@end
@ask Your idea: "a robot that brings drinks". What do you build first?
- The gripper, because it is the hardest part
- Nothing yet. First you save money for the robot
+ A simulated robot that drives to a fixed point and back, with a pretend gripper
@why After two weeks the whole thing runs, badly. From then on you make it better, piece by piece, and always have something to show.
@next first-robot project parts simulation
@doc https://index.ros.org | All packages for ROS, with a search
@doc https://github.com/Ekumen-OS/andino | Andino, a small open robot for learning

# parts
@pic Everything a first robot needs. Nothing here is exotic.
size 660x250
icon chip 16,14 78 sky
text 55,116 "computer" anchor=middle bold
icon chip 132,14 78 yellow
text 171,116 "ESP32" anchor=middle bold
icon box 248,14 78 red
text 287,116 "motor driver" anchor=middle bold
icon wheel 364,14 78 orange
text 403,116 "2 motors" anchor=middle bold
text 403,138 "with encoders" anchor=middle mute
icon lidar 480,14 78 steel
text 519,116 "lidar" anchor=middle bold
node b 96,170 210x62 "Battery" lime "and a 5 V converter"
node r 356,170 210x62 "Red button" red "cuts the motors off"
line b r
@end
Do not buy anything yet. Finish the tracks up to navigation in the simulator first. By then you know what you want, and you will not buy the wrong thing.

Then this list builds a robot that maps your flat and drives through it alone.

| Part | What to look for | About |
|---|---|---|
| Computer | Raspberry Pi 5 or 4 with 4 GB or more, or a used mini PC | $80 to 180 |
| Microcontroller | ESP32 board with USB | $8 |
| 2 motors with gears and **encoders** | 6 or 12 V, 100 to 200 rpm, 300 or more ticks per turn of the wheel | $30 |
| Motor driver | for the current that a motor takes *when it is stuck* | $10 |
| Wheels, a caster, a plate | 6 to 8 cm wheels; plywood is fine | $15 |
| Lidar, 2D | 8 m or more, 5 to 10 turns per second, a driver for ROS 2 | $70 to 100 |
| Battery with charger | 3 cells Li-ion or a power tool battery, with a protection circuit | $30 |
| 5 V converter | 5 A, for the computer alone | $10 |
| Fuse, switch, red button | | $10 |

(Seen in shops in 2026. The price of small computers has jumped because memory became expensive, so look around, and use what you have.)

@play speed

@play power

## Three sizes

- **Almost nothing (about $60).** ESP32, two motors, driver, battery. Your laptop is the brain, connected by a USB cable or Wi-Fi. No lidar. You learn odometry, control and drivers.
- **The list above (about $300).** Maps and navigation. This is the size that most people should build.
- **Finished robots ($500 and more).** TurtleBot 3 and 4, or kits from several makers. More expensive, and you save weeks. Make sure that they support your ROS version *today*, not only an old one.

## Mistakes people make

- **Motors without encoders.** The robot then never knows how far it went. No odometry, no navigation. The $5 saved are the most expensive of the whole project.
- **One converter for everything.** Motors make the voltage jump, and the computer restarts. Give the computer its own.
- **The motor driver is too weak.** A motor that is stuck takes five to ten times its normal current. The well-known L298N is old, gets hot and loses 2 V. Take a newer one with MOSFETs.
- **A lidar without a driver for ROS 2.** Look for its package *before* you buy.
- **Li-ion cells without protection.** They can burn. Buy a pack with a protection circuit and the right charger, and do not charge it unattended.

@deep choosing motors by numbers, cables, and parts for bigger robots
**Torque.** A robot of 3 kg on wheels with 3.5 cm radius, driving up a ramp of 10 degrees with an acceleration of 0.5 m/s²: force = 3 · (9.81 · sin 10° + 0.5) ≈ 6.6 N. Two motors share it: 3.3 N · 0.035 m ≈ 0.12 Nm each. Take twice that, about 0.25 Nm (2.5 kg·cm).

**Ticks.** An encoder with 11 pulses on the motor shaft, counted fourfold, behind a gear of 1:56 gives 11 · 4 · 56 = 2464 ticks per turn of the wheel. With 7 cm wheels, one tick is 0.09 mm. More than enough. Below 300 ticks, slow driving gets jerky.

**Battery.** 3S Li-ion is 11.1 V. Capacity in Wh = V · Ah. A cell that is rated for 2 A will not feed motors that want 8 A for a second.

**Cables.** 1 mm² for motors up to 5 A. Twist the two motor wires, and keep them away from the USB cable. Screw or crimp everything: plugs that slip are the most common "software bug" of mobile robots.

**Bigger robots** use motors with field-oriented control (ODrive, VESC, moteus), 24 or 48 V, CAN instead of USB, and an industrial PC. From about 10 kg or 1 m/s you need a serious safety concept, not only a red button.

**A depth camera** (RealSense, OAK, Orbbec) is a good next purchase after the lidar: it sees table tops and steps. **An IMU** for a few dollars makes the odometry much better, see [sensor fusion](#concepts/fusion).
@end
@ask Which saving hurts most on a robot that should navigate?
- Plywood instead of aluminium
+ Motors without encoders
- A smaller battery
@why Without encoders there is no odometry, and mapping and navigation are built on it. Everything else can be exchanged later.
@next first-robot microcontrollers raspberry-pi
@doc Capabilities | What robots can do with ROS 2

# first-robot
@pic Eight steps. After each one you have something that works.
size 660x222
box 14,170 72x36 ivory
box 92,150 72x56 lime
box 170,130 72x76 yellow
box 248,110 72x96 orange
box 326,90 72x116 red
box 404,70 72x136 pink
box 482,50 72x156 sky
box 560,30 72x176 teal
text 50,196 "1" bold anchor=middle size=20 color=#1a1712
text 128,196 "2" bold anchor=middle size=20 color=#1a1712
text 206,196 "3" bold anchor=middle size=20 color=#1a1712
text 284,196 "4" bold anchor=middle size=20 color=#1a1712
text 362,196 "5" bold anchor=middle size=20 color=white
text 440,196 "6" bold anchor=middle size=20 color=#1a1712
text 518,196 "7" bold anchor=middle size=20 color=#1a1712
text 596,196 "8" bold anchor=middle size=20 color=#1a1712
text 14,130 "a wheel turns" size=15
text 640,20 "it finds its own way" anchor=end size=15 bold
@end
Most first robots end as a box of parts, because everything was built at once and then nothing worked. This plan goes in stages. **Do not begin the next one before the test of this one passes.** Count on some weekends, not on one.

## 1. One wheel turns

ESP32, motor driver, one motor, battery. A tiny program: forward one second, stop, backward.
**Test:** the motor stops at once when you press the red button.

## 2. It knows how far it has turned

Read the encoder and print the ticks.
**Test:** turn the wheel exactly ten times by hand. Is the number ten times the ticks per turn, each time?

## 3. It keeps its speed

A [PID](#concepts/pid) on the ESP32, 50 times per second. The laptop sends `M 0.2 0.2` over USB.
**Test:** brake the wheel with your finger. The motor pushes harder and keeps the speed. Pull out the USB cable: it stops within half a second.

## 4. It becomes a robot in ROS

Mount both motors, the caster and the computer. Write the [bridge node](#concepts/microcontrollers): `/cmd_vel` in, `/odom` and tf out.
**Test:** drive with `teleop_twist_keyboard`. Drive 2 m along a tape measure: does `/odom` say 2 m, within 5 cm? Turn ten times on the spot: within 20 degrees?

## 5. It has a model

Write the [URDF](#concepts/urdf): base, wheels, laser. Start everything with one [launch file](#concepts/launch).
**Test:** in RViz the robot looks right and drives as it does in reality.

## 6. It sees

Mount the lidar and start its driver.
**Test:** in RViz, with the fixed frame `odom`, turn the robot on the spot. The walls stand still. If they turn with it, the laser frame or the odometry is wrong. **Go no further before this works.**

## 7. It draws a map

`slam_toolbox`, and drive slowly through all rooms. Save the map.
**Test:** walls are thin and straight, and the start and the end of a loop fit together.

## 8. It drives alone

[Nav2](#concepts/navigation), beginning with the default settings, your robot's size and low speeds.
**Test:** ten goals in different rooms, ten times without help.

@lab robot
@bg ros2 launch kit_sim world.launch.py world:=room
Practise the test of step 6 here, before your hardware arrives.
@try 1 ros2 topic pub -r 10 -t 60 /cmd_vel geometry_msgs/msg/Twist "{angular: {z: 1.0}}"
Turn on the spot, with *Scan* switched on in the view. The red points should stay on the walls.
@see publishing
@try 1 ros2 topic echo /odom --once --field pose.pose
And how far does the robot think it has turned?
@see orientation
@end

## Mistakes people make

- **Building the housing first.** It will be wrong. Use a plate with holes and cable ties until step 7.
- **Everything new at once.** If the map is bad, you do not want to search in the wiring, the firmware, the odometry, the model and the parameters at the same time.
- **No notes.** Write down which test passed with which numbers, and take a photo of the wiring. In three weeks you will have forgotten.

@deep numbers to aim for, when it does not work, and what comes after
**Good values** for a robot with two wheels of 7 cm: odometry 2 % over distance, 3 % over angle without a gyro, below 1 % with one. `/odom` 30 to 50 Hz, `/scan` 5 to 10 Hz, age of a scan when it reaches Nav2 below 100 ms. Speed 0.25 m/s at first.

**When a step fails, go one back**, and repeat its test. A bad map in step 7 is almost always a problem of step 4 or 6.

**Order of repair for navigation:** measure the real top speed and acceleration and enter them; robot radius; inflation; then the controller. Never begin with the behavior tree.

**What next?** A gyro and an [EKF](#concepts/fusion). [Start on boot](#concepts/deploy). A charging station with an AprilTag and Nav2's docking server. A depth camera for table tops. Replace the bridge with [ros2_control](#concepts/control). Tell others about it: a build report with photos helps the next person, and you learn most when you explain.

**A team** can work in parallel from day one: one person on steps 1 to 4, one on the model and the simulator (5 to 8 with a simulated robot), one on the application above. They meet at two agreed topics: `/cmd_vel` and `/odom`.
@end
@ask In step 6 the walls in RViz rotate together with the robot. What now?
- Go on, SLAM will repair it
+ Stop and correct the laser frame or the odometry
- Buy a better lidar
@why SLAM needs roughly correct input. With this mistake, no map will ever be good, and you would search in the wrong place.
@next parts project microcontrollers
@doc https://docs.nav2.org | Nav2, with first-time robot setup guides

# project
@pic Agree on the lines first. Then everybody can work on their own box.
size 660x226
node a 14,20 150x62 "Drivers" yellow "Ana"
node b 14,140 150x62 "Vision" pink "Ravi"
node c 256,80 160x62 "Decisions" blue "Mei"
node d 500,20 146x62 "Navigation" sky "Nav2, ready"
node e 500,140 146x62 "Arm" orange "MoveIt, ready"
line a c "/battery" dy=-14
line b c "/detections" dy=30 dx=22
line c d "action" dy=-12
line c e "action" dy=26
@end
A big robot project does not fail because of a difficult algorithm. It fails because in the last month ten parts that worked alone do not work together. The cure is boring, and it works: **decide first how the parts talk, then build them.**

## Seven steps

**1. Write one page.** What should the robot do, where, how fast, and how do we see that it works? "Brings a cup from the kitchen to desk 4 in under three minutes, eight times out of ten." Without such a sentence you will never be finished.

**2. Draw the boxes.** Nodes as boxes, [topics, services and actions](#concepts/choosing) as lines. One job per box. Next to each line, write the type of the message and how often it comes.

**3. Mark what exists already.** Navigation, arm planning, drivers. You build only the rest, and the rest is usually a third.

**4. Create the interfaces package.** `my_robot_interfaces` with your own messages. Everybody depends on it, so it comes first and changes rarely.

**5. Fill every box with a fake.** A vision node that always says "cup at 1, 0". An arm that waits two seconds and reports success. In the first week the whole robot runs, and everything in it is a lie.

**6. Replace the fakes one after the other.** After each one, the whole robot still runs. If not, you know who it was.

**7. Put everything together once a week**, on the real robot, from the first month. Not at the end.

## Folders that prove themselves

```text
ros2_ws/src/my_robot/            one Git repository
  my_robot_interfaces/           messages, services, actions
  my_robot_description/          URDF, meshes
  my_robot_drivers/              nodes next to the hardware
  my_robot_perception/           vision
  my_robot_behavior/             what to do when
  my_robot_bringup/              launch files, all YAML files
  my_robot_simulation/           worlds, simulated robot
  README.md                      how to start it in ten minutes
```

@lab graph
@bg python3 ~/fakes.py
Step 5 in action: the vision and the drive are fakes, and the decision node can already be written and tested.
@try 1 python3 ~/decide.py
The real node. It does not know that nobody is there.
@see goal reached
@try 2 ros2 node list
Later you replace one fake at a time, and nothing else changes.
@see /fakes
@end

@code 1 python3 ~/decide.py
@see goal reached
```py ~/decide.py
import rclpy
from geometry_msgs.msg import PointStamped
from rclpy.node import Node
from std_msgs.msg import String


class Decide(Node):
    def __init__(self):
        super().__init__('decide')
        self.busy = False
        self.go = self.create_publisher(PointStamped, 'drive_to', 10)
        self.create_subscription(PointStamped, 'cup', self.on_cup, 10)
        self.create_subscription(String, 'drive_state', self.on_state, 10)

    def on_cup(self, cup):
        if not self.busy:
            self.busy = True
            self.get_logger().info(f'cup at {cup.point.x:.1f}, {cup.point.y:.1f}, going there')
            self.go.publish(cup)

    def on_state(self, state):
        if state.data == 'arrived':
            self.busy = False
            self.get_logger().info('goal reached')


def main():
    rclpy.init()
    rclpy.spin(Decide())


if __name__ == '__main__':
    main()
```
```py ~/fakes.py
import rclpy
from geometry_msgs.msg import PointStamped
from std_msgs.msg import String

rclpy.init()
node = rclpy.create_node('fakes')
cup = node.create_publisher(PointStamped, 'cup', 10)
state = node.create_publisher(String, 'drive_state', 10)


def see():                                   # a camera that always sees the same cup
    msg = PointStamped()
    msg.header.frame_id = 'map'
    msg.point.x = 1.0
    cup.publish(msg)


def drive(msg):                              # a robot that needs two seconds for any way
    timer = None

    def done():
        timer.cancel()
        state.publish(String(data='arrived'))
    timer = node.create_timer(2.0, done)


node.create_timer(1.0, see)
node.create_subscription(PointStamped, 'drive_to', drive, 10)
rclpy.spin(node)
```
@end

## Mistakes people make

- **Starting with the difficult part.** Three months of neural network, and then the battery does not hold. First let the simplest possible version run from end to end.
- **"We will connect it at the end."** See above.
- **Numbers in the code.** Speeds, heights and thresholds belong in [parameter files](#concepts/parameters), in the bringup package, in Git.
- **Only one person can start the robot.** The README must be enough. Test it with somebody who has never seen it.
- **Nobody records anything.** Let a [bag](#concepts/bags) run at every test. The one test without a recording is the one with the interesting fault.

@deep repositories, versions, reviews, and planning with uncertainty
**One repository or many?** One per team is simplest. Split off only what others use alone, such as a driver. Then a `.repos` file lists all parts with their versions.

**Branches.** `main` always works on the robot. New things come as pull requests, with a green [CI](#concepts/ci) and one other pair of eyes. Tag what was shown at a demonstration (`demo-2027-03`), so that you can always go back to it.

**Write down decisions.** Half a page each: what we chose, what else there was, why. In a year, "why do we use this message?" is answered in one minute.

**Time.** Things you have done before: estimate and double. Things nobody in the team has done before: try them for two days first, then estimate. Hardware with a delivery time of eight weeks belongs on the first page of the plan.

**Risks first.** Which assumption would kill the project if it were wrong? ("The gripper can hold a wet cup.") Test this one in the first week, by hand, with tape and string if necessary.

**A demonstration day** needs: charged spare batteries, a second computer, your own router, the known-good version, a checklist on paper, and a video in case everything fails.

**For a thesis,** decide early what you will measure, against what you compare, and how often you repeat it. Collect the data automatically, with a launch file that starts the robot, a recording and the script that evaluates it.
@end
@ask It is week 1 of a project with four people. What is the best goal for Friday?
- The neural network recognises 90 % of the cups
+ All nodes exist as fakes and talk to each other through agreed messages
- The robot's housing is printed
@why From then on everybody can work alone and test at any time against the whole. All later weeks benefit from it.
@next packages choosing testing
@doc Developer-Tools/Launch/Using-ROS2-Launch-For-Large-Projects | Launch files for large projects

# robot-network
@pic Laptop and robot need the same three things: network, number, version.
size 660x206
icon laptop 20,34 118 ivory
icon robot 516,34 118 sky
line 146,92 506,92 both dots=2 "Wi-Fi" dy=-14
node a 170,130 100x50 "same|network" white size=15
node b 282,130 100x50 "same|domain" white size=15
node c 394,130 100x50 "same|ROS" white size=15
@end
The robot drives, the laptop watches. Between them is Wi-Fi. When both run ROS 2, are on the same network and have the same `ROS_DOMAIN_ID`, they find each other without any setting. When not, go through this list from top to bottom. Do not skip a line.

## 1. Can they reach each other?

```sh
ping robot.local          # the name you gave the robot
ssh kit@robot.local       # log in
```

`robot.local` works in most home networks. If not, find the address with `ip a` on the robot, or in the list of your router.

## 2. Same number, same version, same middleware?

On both, in a terminal:

```sh
echo $ROS_DISTRO $ROS_DOMAIN_ID $RMW_IMPLEMENTATION $ROS_AUTOMATIC_DISCOVERY_RANGE
```

`LOCALHOST` on one side is a frequent culprit.

## 3. Does multicast pass?

```sh
ros2 multicast receive    # on the laptop
ros2 multicast send       # on the robot
```

If nothing arrives, the router blocks it. Use your own router, or tell both sides the address of the other:

```sh
export ROS_STATIC_PEERS=192.168.1.42
```

## 4. The firewall

On Ubuntu: `sudo ufw status`. To allow your own network: `sudo ufw allow from 192.168.1.0/24`.

@lab none
A robot is connected to this demo too.
@try 1 ssh kit@robot hostname
Run one command on the robot. (In this demo it lets you in without a password.)
@see robot
@try 1 ros2 multicast send
Send a test packet to the network.
@see Sending
@end

## No more passwords

```sh
ssh-keygen -t ed25519            # once, press Enter three times
ssh-copy-id kit@robot.local      # once per robot
```

From then on, `ssh kit@robot.local` simply works. Put the robot into `~/.ssh/config`, and `ssh robot` is enough:

```text ~/.ssh/config
Host robot
    HostName robot.local
    User kit
```

## The best network for a robot is its own

A small travel router on the robot or beside it, for about $30. No login page, no guest rules, no neighbours, the same address everywhere. At a fair or an exam this is worth its weight in gold.

## Mistakes people make

- **Starting nodes over ssh and closing the laptop.** They die with the connection. Use `tmux`, or let them [start on boot](#concepts/deploy).
- **University Wi-Fi.** With a login page and isolated devices it will not work, whatever you set.
- **A camera at full size over Wi-Fi.** Then the drive commands arrive late as well. See [Cameras](#concepts/cameras).

@deep access point on the Pi, two networks, copying files, and bad connections
**The robot as an access point**, without a router: `nmcli device wifi hotspot ssid kit password 12345678`. The robot then has no internet, unless it gets it through a cable or a second Wi-Fi stick.

**Two network cards** (cable and Wi-Fi) confuse DDS: it announces both addresses, and large messages go the slow way. Limit it to one, in the XML file of [Fast DDS or Cyclone](#concepts/middleware).

**Copying your workspace:** `rsync -av --delete ~/ros2_ws/src/ robot:ros2_ws/src/`. It sends only what changed. Build on the robot, because laptop and Pi have different processors. Or use Git on both sides, which is cleaner.

**When Wi-Fi is bad:** move the decisions onto the robot, so that it does not need the laptop. Then only watching suffers. For the watching, `foxglove_bridge` or Zenoh send over one TCP connection and cope with gaps much better than DDS.

**Measure:** `ping -i 0.2 robot.local` for a minute while you walk with it. Jumps above 100 ms explain many "bugs". `iw dev wlan0 link` shows the strength of the signal. Below -70 dBm it gets unpleasant. Switch off power saving on the Pi: `sudo iw dev wlan0 set power_save off`.

**Different clocks** between the two make tf2 fail. See [Time](#concepts/time).
@end
@ask `ping robot.local` works, ssh works, but `ros2 topic list` on the laptop shows nothing from the robot. What do you check next?
- The battery of the robot
+ Domain, version and discovery range on both sides, then multicast
- The USB cable
@why The network itself is fine, so it is about how ROS nodes find each other. Compare the four variables first, it takes ten seconds.
@next discovery deploy raspberry-pi
@doc Developer-Tools/Launch/Improved-Dynamic-Discovery | Discovery range and static peers

# docker
@pic The image is the recipe with all ingredients. A container is one cooked meal.
size 660x196
icon file 14,36 92 ivory
text 60,158 "Dockerfile" bold anchor=middle
line 112,82 186,82 "build" dy=-12
node i 194,44 166x78 "Image" yellow "Ubuntu + ROS + you"
line i 440,50
line i 440,118
node a 452,16 190x62 "Container" sky "on your laptop"
node b 452,104 190x62 "Container" lime "on ten robots"
@end
"It works on my computer." With containers this is no longer an excuse, because you ship the computer as well. A **container** is a closed box with a complete small Ubuntu, ROS 2 and your program in it. It starts in a second, disturbs nothing outside, and runs the same on your laptop, on the robot and on the computer of the examiner.

Use it to try another ROS version, to give everybody in a team the same tools, or to bring software onto robots.

## Try it

[Install Docker](https://docs.docker.com/engine/install/ubuntu/), then:

```sh
docker run -it --rm --network host ros:lyrical
```

You are now inside another Ubuntu with ROS 2. Type `exit`, and it is gone.

| Image | Contains |
|---|---|
| `ros:lyrical` | ROS without windows, and the tools for building |
| `osrf/ros:lyrical-desktop` | with RViz and the demos, only for Intel and AMD processors |
| `ros:jazzy`, `osrf/ros:jazzy-desktop` | the same for Jazzy |

## Your own image

```docker Dockerfile
FROM ros:lyrical

WORKDIR /ws
COPY src src
RUN apt-get update && rosdep update \
 && rosdep install --from-paths src --ignore-src -y \
 && rm -rf /var/lib/apt/lists/*
RUN . /opt/ros/lyrical/setup.sh && colcon build

COPY entrypoint.sh /
ENTRYPOINT ["/entrypoint.sh"]
CMD ["ros2", "launch", "my_robot_bringup", "robot.launch.py"]
```

```sh entrypoint.sh
#!/bin/bash
source /ws/install/setup.bash
exec "$@"
```

```sh
docker build -t my_robot .
docker run --rm --network host --ipc host --device /dev/ttyUSB0 my_robot
```

The [project starter](#tools/container) writes all of these files for you, together with the settings for VS Code.

## Mistakes people make

- **Nodes in two containers do not hear each other.** Add `--network host` **and** `--ipc host` to both. Without the second, Fast DDS tries shared memory and fails silently.
- **The work of an afternoon is gone.** What you change inside a container dies with it. Keep your code outside and mount it: `-v ~/ros2_ws:/ws`.
- **The serial port is missing.** Devices must be passed in with `--device`.
- **Files belong to root.** Build with a normal user, as the starter does.

@deep small and fast images, windows, graphics cards, other processors, and compose
**Order matters.** Docker keeps each step. Copy first only the `package.xml` files, install the dependencies, and copy the code after that. Then a changed line of code does not install everything again.

**Two stages.** Build in a large image, and copy only `install/` into a small one (`ros:lyrical-ros-core`). The robot then has no compiler on it. Install what is needed at run time with `rosdep install --dependency-types=exec`.

**Pin it.** `ros:lyrical` is something else every month. For a robot in use, write the digest: `FROM ros:lyrical@sha256:...`.

**Windows** from inside: `-e DISPLAY -v /tmp/.X11-unix:/tmp/.X11-unix`, and `--device /dev/dri` for the graphics card. On NVIDIA, install the *container toolkit* and add `--gpus all`. Or avoid it: run RViz outside, everything else inside.

**For the Pi, on a PC:** `docker buildx build --platform linux/arm64`. It is emulated and slow for C++. Building on an ARM machine or in CI is quicker.

**Compose.** With several containers, a `compose.yaml` starts all of them, with `network_mode: host`, `ipc: host` and `restart: unless-stopped`. That is already half of a [deployment](#concepts/deploy).

**Real-time** works in containers too: `--cap-add sys_nice --ulimit rtprio=98 --ulimit memlock=-1`.
@end
@ask Two containers on one computer both show `/chatter` in `ros2 topic list`, but no message arrives. What is missing?
- A second network card
+ `--ipc host`, so that shared memory works between them
- The same name for both containers
@why They find each other over the network, then Fast DDS sees "same computer" and uses shared memory, which the two do not share.
@next deploy ci dependencies
@doc Developer-Tools/Build/Run-2-nodes-in-single-or-separate-docker-containers | Nodes in Docker containers
@doc Developer-Tools/Build/Setup-ROS-2-with-VSCode-and-Docker-Container | VS Code with a container

# ci
@pic You save. A few minutes later you know whether you broke something.
size 660x176
node a 10,48 142x72 "git push" ivory
node b 192,48 142x72 "Build" yellow "colcon build"
node c 374,48 142x72 "Test" sky "colcon test"
line a b
line b c
line c 560,56
line c 560,112
disc 588,52 22 lime
path "M578 52l8 9 14-17" width=5
disc 588,120 22 red
path "M579 111l18 18M597 111l-18 18" color=white width=5
@end
You change one line, everything works for you, you upload it. Your colleague downloads it, and nothing builds any more. You had forgotten to add a file.

**Continuous integration** (CI) prevents that. Each time you upload to GitHub, a fresh, empty computer downloads your code, installs what `package.xml` asks for, builds, and runs the tests. If something fails, you get a red cross and an email, before anybody else notices. For public projects it is free.

## The file

Put this into your repository as `.github/workflows/ci.yml`. Nothing else is needed:

```yaml .github/workflows/ci.yml
name: CI
on: [push, pull_request]

jobs:
  build-and-test:
    runs-on: ubuntu-latest
    container: ros:lyrical              # or ros:jazzy
    defaults:
      run:
        shell: bash
    steps:
      - uses: actions/checkout@v4
        with:
          path: src/my_robot
      - name: Install what package.xml asks for
        run: |
          apt-get update
          rosdep update
          rosdep install --from-paths src --ignore-src -y
      - name: Build
        run: |
          source /opt/ros/lyrical/setup.bash
          colcon build
      - name: Test
        run: |
          source install/setup.bash
          colcon test
          colcon test-result --verbose
```

@lab none
The same three commands, by hand. This is what the computer does for you.
@try 1 mkdir -p ~/ci/src && cd ~/ci/src && ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name hi my_robot && cd ..
A fresh workspace with one package.
@see creating
@try 1 cd ~/ci && colcon build
Build.
@see 1 package finished
@try 1 cd ~/ci && colcon test && colcon test-result --all
Test. The new package comes with three small tests, about style and licence.
@see tests
@end

## Mistakes people make

- **It works at home and fails in CI.** Then CI is right. Something is missing in `package.xml` or in Git.
- **Tests that fail every fifth time.** After two weeks nobody looks at red any more. Repair or delete such a test the same day.
- **CI that takes 40 minutes.** Nobody waits for it. Keep the cache of the compiler, and move long simulations into the night.

@deep faster builds, several versions, simulation, and checks without a robot
**Cache.** `ccache` with `actions/cache` makes C++ builds many times faster. Put slow installations into an image of your own and use that as the `container`.

**Several versions** with a matrix: `strategy: matrix: distro: [jazzy, lyrical]` and `container: ros:${{ matrix.distro }}`.

**Finished helpers:** `industrial_ci` runs with a single line and tests several setups. `ros-tooling/setup-ros` and `action-ros-ci` are common, too. Check that they know your ROS version: support for a new one often takes a few months.

**Simulation in CI.** Start Gazebo without a window, or Nav2's loopback simulator, send a goal through `launch_testing`, and check the result with a time limit. Save the [bag](#concepts/bags) as an artifact, so that you can look at a failure at home.

**Hardware in the loop.** A computer beside a real robot can be a *self-hosted runner*. Never allow that for pull requests from strangers.

**More checks:** `ament_lint_auto`, `clang-tidy`, the sanitizers, `ros2 launch --print` for every launch file, `check_urdf` for the model, and that every YAML file can be read. These cost seconds and find a surprising amount.

**The official build farm** builds released packages for all platforms. With a *pull request job* for your repository it does so before a release, too.
@end
@ask CI says "package 'tf_transformations' not found", but at home it works. What do you do?
- Switch off the test
+ Add `<exec_depend>tf_transformations</exec_depend>` to `package.xml`
- Install it on your computer once more
@why You have it installed by chance. The fresh computer, like every other person, only gets what the label names.
@next testing docker help
@doc Developer-Tools/Debugging/About-testing | About testing

# deploy
@pic Switch it on, and it works. Nobody has to log in.
size 660x172
node a 10,44 138x72 "Power on" lime
node b 184,44 138x72 "Linux" ivory "systemd"
node c 358,44 138x72 "Launch file" yellow "all nodes"
node d 532,44 118x72 "Ready" sky
line a b
line b c
line c d
line c b bend=70 color=red "crashed? again!" dy=26
@end
As long as you start the robot by hand, it is an experiment. A finished robot starts by itself, comes back after a crash, and can be updated without a screwdriver. Linux has all of it built in: **systemd** starts programs at boot and watches over them.

## Three steps

**1. A script** that prepares the environment, because at boot nobody reads your `~/.bashrc`:

```sh /home/kit/start_robot.sh
#!/bin/bash
source /opt/ros/lyrical/setup.bash
source /home/kit/ros2_ws/install/setup.bash
export ROS_DOMAIN_ID=7
exec ros2 launch my_robot_bringup robot.launch.py
```

**2. A service file:**

```ini /etc/systemd/system/robot.service
[Unit]
Description=My robot
After=network-online.target
Wants=network-online.target

[Service]
User=kit
ExecStart=/home/kit/start_robot.sh
Restart=on-failure
RestartSec=3
KillSignal=SIGINT

[Install]
WantedBy=multi-user.target
```

**3. Switch it on:**

```sh
chmod +x ~/start_robot.sh
sudo systemctl daemon-reload
sudo systemctl enable --now robot
systemctl status robot
journalctl -u robot -f          # what does it say?
```

{{h3}} does this step by step on a robot that you can restart without fear.

@lab none
@try 1 systemctl status ssh
A service that every robot already has.
@see active
@try 1 journalctl -u ssh -n 3
And its last lines.
@end

## Updating without tears

1. **Never build on the robot in use.** Build elsewhere, test, then copy: a [container image](#concepts/docker), or at least a tagged version from Git.
2. **Keep the old one.** Two folders, and a link that points to the active one. Going back is then one command.
3. **First one robot, then the others.**
4. **Let the robot say which version it runs**, as a log line or a topic at the start.

## Mistakes people make

- **It works by hand but not at boot.** Something from `~/.bashrc` is missing, or the USB device is not there yet. Look in `journalctl`.
- **The disk is full after three months.** Logs, bags, old images. Limit all of them from the first day.
- **`Restart=always` hides a crash.** The robot limps on for weeks. Count the restarts and report them.
- **Nobody knows that it stands still.** A lamp, a sound or a message when something is wrong saves hours.

@deep udev, read-only disks, watchdogs, diagnostics, and fleets of updates
**Fixed names for devices.** A file `/etc/udev/rules.d/99-robot.rules`:

```text
SUBSYSTEM=="tty", ATTRS{idVendor}=="10c4", ATTRS{serial}=="0001", SYMLINK+="lidar", TAG+="systemd"
```

Now the lidar is always `/dev/lidar`, and the service can wait for it: `After=dev-lidar.device`, `Requires=dev-lidar.device`.

**Power cuts.** People pull plugs. Mount the system read-only with an overlay, and write logs and maps to a separate partition. SD cards then live for years.

**Watchdogs in layers.** The microcontroller stops the motors without commands. systemd restarts a crashed launch. `respawn=True` restarts a single node. The hardware watchdog of the Pi (`RuntimeWatchdogSec=15` in `system.conf`) restarts a frozen Linux.

**Diagnostics.** Publish `diagnostic_msgs/DiagnosticArray` (temperature, voltage, rates). `diagnostic_aggregator` sorts them, and `rqt_robot_monitor` shows a traffic light for each part.

**Logs.** `SystemMaxUse=500M` for journald, a weekly job that deletes `~/.ros/log` older than 14 days, bags with `--max-bag-files`.

**Updates for many:** Debian packages of your own, container registries with `docker compose pull`, Ubuntu snaps, or tools such as Mender, balena and RAUC, which write to a second system partition and go back by themselves if the new one does not start.

Think about [security](#concepts/security): ssh with keys only, updates for the system, no open ports.
@end
@ask The service fails at boot with "package 'my_robot_bringup' not found". By hand it works. Why?
- systemd is too fast
+ The script does not source your workspace
- The launch file must be in `/etc`
@why At boot there is no terminal and no `~/.bashrc`. Everything the program needs must be in the script itself.
@next docker robot-network security
@doc Developer-Tools/Build/Deployment-Guidelines/Deployment-Guidelines | Deployment guidelines

# fleets
@pic Everybody has their own names. Only a few things are said to all.
size 660x206
box 10,14 196x126 yellow alpha=0.35
text 26,40 "/robot1" mono bold
icon robot 70,52 76 yellow
box 232,14 196x126 lime alpha=0.4
text 248,40 "/robot2" mono bold
icon robot 292,52 76 lime
box 454,14 196x126 pink alpha=0.4
text 470,40 "/robot3" mono bold
icon robot 514,52 76 pink
node f 180,158 300x40 "Fleet manager" dark size=17
line 108,142 210,162 both
line 330,142 330,156 both
line 552,142 450,162 both
@end
One robot works. Now a second one arrives, and suddenly both drive when you press a key. Several robots need three things: their own names, a network that does not drown, and somebody who says who may pass first.

@play resolve

@lab robot graph
@try 1 ros2 launch ~/two.launch.py
Two turtles from one launch file, each in its own namespace.
@see Spawning turtle
@try 2 ros2 topic list | grep cmd_vel
Every robot has its own channel.
@see /robot2/turtle1/cmd_vel
@try 2 ros2 topic pub -r 2 -t 20 /robot2/turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.5}}"
Only the second one moves.
@see publishing
@end

@code 1 ros2 launch ~/two.launch.py
@see Spawning turtle
```py ~/two.launch.py
from launch import LaunchDescription
from launch.actions import GroupAction
from launch_ros.actions import Node, PushRosNamespace


def robot(name):
    # everything in this group gets the namespace in front
    return GroupAction([
        PushRosNamespace(name),
        Node(package='turtlesim', executable='turtlesim_node'),
    ])


def generate_launch_description():
    return LaunchDescription([robot('robot1'), robot('robot2')])
```
@end

## Two ways to separate them

| | Namespaces | Different domains |
|---|---|---|
| How | `/robot1/scan`, `/robot2/scan` | `ROS_DOMAIN_ID` 1, 2, 3 |
| All see each other | yes | no |
| Good for | two to five robots, simulation, a common view | many robots, bad Wi-Fi |
| Watch out | frames need a prefix too | a bridge for the common topics |

## Who may go first?

Two robots meet in a narrow corridor. Each has [Nav2](#concepts/navigation), each sees the other as an obstacle, and both wait forever. Somebody must plan for all of them.

**Open-RMF** is a free collection for this: it knows the building with its lifts and doors, gives out jobs, and plans the paths of all robots in time as well as in space. It also works with robots of different makers. For two robots at home, a rule is enough: the one with the smaller number goes first.

## Mistakes people make

- **Everything on one network.** Ten robots with laser, camera and tf on one Wi-Fi, all visible to all: discovery and pictures eat it up. Let out only position, battery and jobs.
- **The same frame `base_link` ten times.** One of them wins, and all others jump. Use a prefix, or a `/tf` topic per robot.
- **The laptop as the brain.** If it closes, all robots stop. Each robot must be able to stand alone safely.

@deep bridges, coordinates, traffic, and testing with fifty
**Bridges.** `domain_bridge` copies chosen topics between domains. With [Zenoh](#concepts/middleware) each robot has a router, and rules decide what leaves it. That is the cleanest solution for many robots today, also across several networks.

**One map for all.** All robots load the same map file and localise in it. If the maps are different, you need the transform between them, measured with three common points.

**Traffic.** *Prioritised planning*: robots plan one after the other, the later ones around the earlier. Simple and good up to about ten. *Reservations*: the building is divided into lanes and crossings, and only one robot may be in each. *Conflict-based search* finds better solutions for many robots and costs more. Always leave time buffers, because real robots are late.

**Who gets which job?** An auction works surprisingly well: every robot says how long it would need, the cheapest wins.

**VDA 5050** is the interface over MQTT that industry uses between fleet managers and vehicles. Adapters for ROS 2 exist.

**Swarms** go another way: no manager, only simple rules between neighbours. Beautiful for research, rare in warehouses.

**Test in the simulator** with fifty robots as points that simply follow their path, without physics. Deadlocks appear there within minutes. Then two real ones, then five.
@end
@ask Two robots, one network, namespaces `/robot1` and `/robot2`. In RViz, one robot model jumps back and forth between two places. Why?
- The Wi-Fi is too slow
+ Both publish the frame `base_link`
- They have different batteries
@why Namespaces rename topics, not the frame names inside the messages. Give each robot a frame prefix.
@next names discovery navigation
@doc https://www.open-rmf.org | Open-RMF

# help
@pic A good question contains three things. Then somebody can answer it.
size 660x186
node a 10,34 200x92 "What I did" yellow "the exact commands"
node b 230,34 200x92 "What happened" red "the whole message"
node c 450,34 200x92 "What I expected" lime "in one sentence"
text 330,164 "and your versions: ros2 doctor --report" anchor=middle bold
@end
Everybody gets stuck, even people with ten years of experience. The difference is that they know where to look and how to ask.

## First, ten minutes alone

1. Read the message, slowly, **the last line first**. Paste it into the [error decoder](#reference) here.
2. Go through the five questions of [Finding a fault](#concepts/debugging).
3. Search for the message with the name of the package. Leave out paths and numbers.
4. Say aloud, to a friend or a rubber duck, what should happen step by step. Very often you notice it yourself.

## Then ask

| Where | For |
|---|---|
| [Robotics Stack Exchange](https://robotics.stackexchange.com) | questions with an answer: "why does this not work?" Add the tags `ros2` and your version |
| GitHub issues of a package | faults in this package, with a way to repeat them |
| [Open Robotics Discourse](https://discourse.openrobotics.org) | news, ideas, discussions, no support questions |
| [Zulip chat](https://openrobotics.zulipchat.com) | talking with others in real time |
| Your university or a local group | everything with cables |

## A question that gets an answer

```text
Title: Nav2 does not start: "Timed out waiting for transform from base_link to map"

I use Lyrical on Ubuntu 26.04, a TurtleBot-like robot, Nav2 from apt.

What I did:       ros2 launch nav2_bringup bringup_launch.py map:=home.yaml
What happened:    (full log, as text, not as a photo)
What I expected:  Nav2 becomes active.
What I tried:     view_frames shows odom -> base_link, but no map frame.
                  AMCL is running. I have not set an initial pose.
```

Whoever writes this often finds the answer in the last line.

@lab none
@try 1 ros2 doctor --report | head -30
Attach this. It answers the first five questions that anybody would ask you.
@see NETWORK CONFIGURATION
@end

## Give something back

You do not have to be an expert. As a beginner you see things that experts no longer notice:

- a step in a tutorial that is missing or wrong (every official page has an *Edit on GitHub* link)
- an answer to a question that you had yourself last month
- a small package, a build report, a translation
- a mistake on this site: tell us on GitHub

@deep reading source code, reporting faults, first pull requests, and where the community meets
**The source is the best documentation.** On [index.ros.org](https://index.ros.org) find the package, then its repository, then the branch with the name of your version. Search for the exact words of the message. Ten lines above it, you find the condition under which it appears.

**A good issue** has a *minimal example*: the smallest package or launch file that shows the fault. Making it small finds half of all faults. Name versions, say whether it worked before, and be friendly. People do this in their free time.

**Your first pull request.** Look for labels such as *good first issue*. Documentation is the easiest start. Commits need a *sign-off* (`git commit -s`). Expect questions in the review. They are normal and well meant.

**Working groups** for navigation, control, manipulation, security and others hold open video meetings, listed in the community calendar on Discourse. You can simply listen.

**ROSCon** happens once a year, with smaller ones in many countries and regions. All talks are online for free, and they are a treasure: search for the topic of your project and "ROSCon".

**AI assistants** help with explanations and first drafts. They like to mix ROS 1 with ROS 2, and old versions with new ones. Always name your version, and test what they write in the simulator first.
@end
@ask Which of these questions will be answered soonest?
- "Help!!! Navigation not working, urgent"
- "Can somebody send me the code for a robot?"
+ "Nav2 on Lyrical: 'Timed out waiting for transform' after this command, full log below"
@why It says what, where and with which version, and shows the evidence. Someone who knows Nav2 can answer in two minutes.
@next debugging versions project
@doc Contact | Contact and support
@doc The-ROS2-Project/Contributing/Making-a-PR | Making a pull request
