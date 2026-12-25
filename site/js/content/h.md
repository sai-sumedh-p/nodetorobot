# h1

A test is a small program that checks another one. Robots need them more than websites do, because trying things out costs time, and sometimes a gripper.

## Run what is there

`kit_py` has a function `limit_speed` in `limits.py`, and a test for it in the folder `test`. `colcon test` runs all tests of a workspace. `colcon test-result` tells you how it went.

@do Run the tests, then show the result.
@run 1 colcon test --packages-select kit_py
@run 1 colcon test-result --all
@deep
A test is any function whose name starts with `test_`, in a file whose name starts with `test_`. It uses `assert`: if the claim behind it is false, the test fails. The tool behind this is called pytest, and nothing about it is special to ROS.
@end

## Read a bug report

All tests pass. And yet the workshop reports: *"In reverse, Kit drives much faster than the limit."*

@ask All tests pass, and there is a bug. What does that tell you?
- The report must be wrong
+ No test covers driving backwards
- The tests are broken
- pytest skipped some tests
@why Tests only prove what they check. A bug report is a free test case: write the test first, see it fail, then fix the code. That way you know that the test really catches it.

## Write a failing test

Open `test/test_limits.py` and add a test for reverse:

```py
def test_backwards_is_limited():
    assert limit_speed(-2.0, 0.4) == -0.4
```

@do Add the test and run it. It has to fail.
@file ~/ros2_ws/src/kit_py/test/test_limits.py
```py
from kit_py.limits import limit_speed


def test_slow_speed_is_unchanged():
    assert limit_speed(0.2, 0.4) == 0.2


def test_fast_speed_is_limited():
    assert limit_speed(2.0, 0.4) == 0.4


def test_backwards_is_limited():
    assert limit_speed(-2.0, 0.4) == -0.4
```
@key 1 colcon test --packages-select kit_py
@key 1 colcon test-result --verbose
@hint Add it at the end of the file. The name must start with test_.

## Fix the code

Now, and only now, touch `limits.py`.

@do Fix limit_speed so that every test passes. Build, test and check the result.
@file ~/ros2_ws/src/kit_py/kit_py/limits.py
```py
def limit_speed(speed, max_speed):
    """Keep a speed between -max_speed and +max_speed."""
    return max(-max_speed, min(speed, max_speed))
```
@key 1 colcon build --symlink-install
@key 1 colcon test --packages-select kit_py
@key 1 colcon test-result --all
@hint max(-max_speed, min(speed, max_speed)) limits both sides.
@hint The tests use the installed code, so build before you test.

## Test a whole node

Functions are easy to test, so put as much logic as you can into functions. But the wiring matters as well: does the node listen to the right topic and answer on the right one?

`test_node.py` is ready. It starts the limiter node, sends it a fast command and waits for the answer.

@do Look at test/test_node.py, then run it directly with pytest.
@run 1 python3 -m pytest src/kit_py/test/test_node.py

## Choose what to test

@ask You have time for one more test. Which one is worth the most?
- That rclpy can create a publisher
+ What the limiter does when max_speed is negative by mistake
- That 0.4 equals 0.4
- That the log message has no typo
@why Test your own decisions, especially at the edges: zero, negative, missing, too late. You do not need to test ROS itself. Thousands of people do that for you.

@recap
- `colcon test`, then `colcon test-result --all` or `--verbose`
- From a bug report: write a failing test, then fix the code
- Put logic into plain functions, they are easy to test
- One or two tests for the wiring of each node
@end

# h2

So far there was one computer. A real robot has its own, and you sit at another one. They find each other by themselves, which is wonderful in your lab and terrible on a trade fair.

## Two computers, no setup

The robot's computer is called `robot`. Log in to it from terminal 1 and start a talker there. Then listen on your own computer in terminal 2.

@do Run the talker on the robot and the listener on your computer.
@run 1 ssh robot
@run 1 ros2 run demo_nodes_cpp talker
@run 2 ros2 run demo_nodes_cpp listener
@solve wait 2500
@deep
Nobody told them each other's address. When a node starts, it announces itself to the whole local network with a *multicast* message, and matching nodes answer. If two computers do not see each other, the usual reasons are: different networks, a firewall, or a Wi-Fi router that blocks multicast. `ros2 multicast receive` and `ros2 multicast send` test exactly that.
@end

## Unwanted guests

Look closely at the listener. It hears *two* talkers. One is yours. The other belongs to the robot in the lab next door, on the same network.

@ask The neighbour's robot listens to /cmd_vel, like yours. What happens when you press "forward"?
- Only your robot moves
+ Both robots move
- ROS asks you which one
- Nothing, the messages cancel each other out
@why To ROS, everything it can see is one system. That has really happened, with bigger robots than Kit. The next step is not optional.

## Take your own domain

A **domain** is a number from 0 to 101. Nodes only see nodes with the same number. It is an environment variable, so it has to be set in every terminal, and on every computer:

```sh
export ROS_DOMAIN_ID=42
```

@do Move your talker and your listener to domain 42. The neighbour must be gone.
@solve stop 1
@solve stop 2
@key 1 export ROS_DOMAIN_ID=42
@key 1 ros2 run demo_nodes_cpp talker
@key 2 export ROS_DOMAIN_ID=42
@key 2 ros2 run demo_nodes_cpp listener
@solve wait 2500
@hint Stop both programs first. Terminal 1 is still logged in to the robot, and needs the line too.

## Stay at home

While you develop, you may not want to talk to any other computer at all.

`ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST` limits a terminal to its own machine.

@do Restart the listener with that setting. It should hear nothing.
@solve stop 2
@key 2 export ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST
@key 2 ros2 run demo_nodes_cpp listener
@solve wait 2500

## A number is not a lock

@ask Does a domain ID protect a robot from an attacker on the same network?
- Yes, nobody can guess it
- Yes, the messages are encrypted
+ No, anyone can choose the same number and send commands
- Only for topics, not for services
@why There are only about a hundred domains, and messages travel unencrypted. Domains prevent accidents. For protection you need keys, and ROS 2 has them.

## Make keys

**SROS2** gives each program an identity, called an *enclave*, and encrypts everything. All keys live in a folder, the keystore.

@do In terminal 3, create a keystore in ~/keys with the enclaves /talker and /listener.
@run 3 ros2 security create_keystore ~/keys
@run 3 ros2 security create_enclave ~/keys /talker
@run 3 ros2 security create_enclave ~/keys /listener

## Lock the door

Three variables switch security on. After that, a program without a key does not start at all.

```sh
export ROS_SECURITY_KEYSTORE=~/keys
export ROS_SECURITY_ENABLE=true
export ROS_SECURITY_STRATEGY=Enforce
```

@do Switch security on in terminal 3 and start the talker there as --enclave /talker.
@key 3 export ROS_SECURITY_KEYSTORE=~/keys ROS_SECURITY_ENABLE=true ROS_SECURITY_STRATEGY=Enforce
@key 3 ros2 run demo_nodes_cpp talker --ros-args --enclave /talker
@hint Without --ros-args --enclave /talker you get a SECURITY ERROR. Try it, it is instructive.
@deep
The talker is now invisible to every terminal without keys: `ros2 node list` in terminal 2 does not show it. The key files must be copied to each computer that takes part, and never into a git repository. In production you also restrict *what* each enclave may publish. `ros2 security generate_policy` writes a first draft from the running system.
@end

@recap
- Nodes on the same network find each other by themselves
- `ROS_DOMAIN_ID` separates robots, on every terminal and computer
- `ROS_AUTOMATIC_DISCOVERY_RANGE=LOCALHOST` keeps you on your own machine
- Domains prevent accidents, SROS2 prevents attacks
@end

# h3

So far you started every program yourself. A robot in a warehouse has no keyboard, and nobody to log in every morning. It has to come up by itself after switching on, and get up again after a fall.

## Close the laptop

You log in to the robot with `ssh`, start everything with `ros2 launch`, and it drives. Then you close the laptop and go to lunch.

@ask What happens to the programs on the robot?
- They keep running until the battery is empty
+ They end together with the connection
- They pause, and go on when you come back
- Only the launch file ends, the nodes keep running
@why Programs that you start in a terminal belong to that terminal. When it goes away, they get a signal to stop. For anything that should live longer, Linux has **systemd**: it starts programs without anybody being logged in.

## One script that starts everything

systemd does not read your `~/.bashrc`. So nobody has sourced ROS when it starts a program. A small script does both. `exec` replaces the script with the launch, so that signals reach it directly.

```sh
#!/bin/bash
source /opt/ros/lyrical/setup.bash
exec ros2 launch /home/kit/robot/robot.launch.xml
```

The folder `~/robot` on the laptop has the launch file, and the script, still without its last two lines.

@do Complete start.sh and make it executable. Then copy the whole folder to the robot.
@file ~/robot/start.sh
```sh
#!/bin/bash
# Starts everything that Kit needs.
source /opt/ros/lyrical/setup.bash
exec ros2 launch /home/kit/robot/robot.launch.xml
```
@key 1 chmod +x ~/robot/start.sh
@run 1 scp -r ~/robot robot:
@hint Two lines: source /opt/ros/lyrical/setup.bash and exec ros2 launch /home/kit/robot/robot.launch.xml
@hint chmod +x ~/robot/start.sh makes it executable. Copy the folder again after every change.

## Try it by hand first

Never hand something to systemd that you have not seen running.

@do Log in to the robot and run ~/robot/start.sh. Look from terminal 2 whether /kit_status arrives. Then stop it with Ctrl+C.
@run 1 ssh robot
@run 1 ~/robot/start.sh
@run 2 ros2 topic echo /kit_status --once
@solve wait 1600
@solve stop 1
@hint Terminal 1 is on the robot after ssh robot. Terminal 2 stays on the laptop.

## Describe the service

A **unit file** tells systemd what to start, as whom, and when. Open `robot.service`:

| Line | Meaning |
|---|---|
| `After=network-online.target` | wait for the network first |
| `User=kit` | run as kit, not as root |
| `ExecStart=` | the program, with its full path |
| `Restart=on-failure` | start it again when it crashes |
| `RestartSec=2` | but wait 2 seconds |
| `WantedBy=multi-user.target` | belongs to a normal start of the computer |

Two lines are missing in `[Service]`.

@do Add ExecStart and Restart to robot.service, and copy it to the robot.
@file ~/robot/robot.service
```txt
[Unit]
Description=Everything that Kit needs
After=network-online.target
Wants=network-online.target

[Service]
User=kit
ExecStart=/home/kit/robot/start.sh
Restart=on-failure
RestartSec=2

[Install]
WantedBy=multi-user.target
```
@key 2 scp ~/robot/robot.service robot:robot/
@hint ExecStart=/home/kit/robot/start.sh. A path with ~ does not work here, systemd does not know whose home is meant.
@hint Copy it from the laptop: scp ~/robot/robot.service robot:robot/

## Install and start it

Unit files live in `/etc/systemd/system`. After each change, systemd wants to be told: `daemon-reload`.

@do On the robot: put the file into place, reload, start the service, and look at its status.
@run 1 sudo cp ~/robot/robot.service /etc/systemd/system/
@run 1 sudo systemctl daemon-reload
@run 1 sudo systemctl start robot
@run 1 systemctl status robot
@hint If the status says failed, read the reason: journalctl -u robot -n 20
@deep
`status=203/EXEC` means that systemd could not start the program at all: the path is wrong, the file is not executable, or the first line `#!/bin/bash` is missing.
@end

## Where did the output go?

Nobody sees a terminal any more. systemd collects everything the service prints. `journalctl -u robot` shows it, `-f` follows it live, `-n 20` shows the last 20 lines.

@do Follow the log of the service for a moment, then stop with Ctrl+C.
@run 1 journalctl -u robot -f
@solve wait 2500
@solve stop 1

## Pull the plug

`start` is for now. `enable` is for every start of the computer. Prove it the hard way.

@do Enable the service, then restart the robot. Wait until /kit_status is back, without logging in.
@run 1 sudo systemctl enable robot
@run 1 sudo reboot
@run 2 ros2 topic echo /kit_status
@solve wait 9000

## When only one node dies

`Restart=on-failure` starts the launch again when the **launch** ends with an error. Now a single node inside it crashes, and the launch keeps running.

@ask What do you add, so that this one node comes back?
- Nothing, systemd sees it
+ `respawn="true"` for that node in the launch file
- A second service for the launch file
- `Restart=always` in the unit file
@why systemd only watches the program it has started, and that is the launch. The launch watches its nodes. So each of the two gets its own rule: `respawn` for a node, `Restart` for the whole.

@recap
- Programs in a terminal end with it. systemd keeps them alive
- A script sources ROS and ends with `exec ros2 launch ...`
- Unit file: `ExecStart`, `User`, `Restart`, `WantedBy`
- `daemon-reload`, `start`, `status`, `enable`
- `journalctl -u name -f` shows what the service prints
@end

# h4

@report
**Kit leaves the workshop today.** This is the acceptance test. The robot is assembled, the software is installed, and nobody has tried it all together yet.

Everything is in the folder `~/robot`. Terminal 1 runs `robot.launch.xml`, which starts the drivers, the speed limiter and the obstacle monitor. `nav2.yaml` holds the navigation settings, `limits.yaml` the speed limits. The lidar faces forward. Kit's radius is 0.18 m. The highest speed allowed is 0.4 m/s.

Sign off only if every line of the checklist is true.
@end

## The checklist

No steps, no hints about how many faults there are. You have met every one of them before.

To start the navigation, use this. Remember that this is a real robot, not the simulator:

```sh
ros2 launch kit_navigation navigation.launch.py use_sim_time:=false params_file:=$HOME/robot/nav2.yaml
```

@goal Commands on /cmd_vel reach the motors through the limiter
@goal The speed limit is 0.4 m/s, also after a restart
@goal The scan lies on the walls
@goal The obstacle monitor reports on /nearest
@goal Kit has driven itself to shelf B at (6.8, 2.8)
@goal Kit is back at the dock and has touched nothing
@hint Commands: follow the chain /cmd_vel, limiter, motors. Look at ros2 node info /speed_limiter and ros2 node info /base_driver, and compare the topic names letter by letter.
@hint Speed: compare limits.yaml with the 0.4 in the report.
@hint Scan: look at the arguments of the static transform in robot.launch.xml. The lidar faces forward, so its yaw is 0.
@hint Monitor: compare QoS with ros2 topic info /scan --verbose, and ask for its lifecycle state.
@hint Navigation: use_sim_time must be false here, and the global costmap needs the right robot_radius.
@solve do fixall
@solve stop 1
@key 1 ros2 launch ~/robot/robot.launch.xml
@solve wait 800
@key 2 ros2 lifecycle set /obstacle_monitor configure
@key 2 ros2 lifecycle set /obstacle_monitor activate
@key 2 ros2 launch kit_navigation navigation.launch.py use_sim_time:=false params_file:=$HOME/robot/nav2.yaml
@solve wait 3000
@key 3 ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"
@solve wait 1500
@key 3 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}}"
@solve wait 20000
@key 3 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 0.0, y: 0.0}, orientation: {w: 1.0}}}}"

@debrief
Six faults, from every corner of ROS 2:

- **A typo in a topic name.** The limiter published on `cmd_vel_safe`, the motors listened to `cmd_vel_save`.
- **A misplaced decimal point.** The limit was 0.04, so Kit would have crept along.
- **A wrong mounting angle.** The transform had the lidar facing backwards.
- **A QoS mismatch.** The monitor asked for reliable scans from a best-effort lidar.
- **A node that was never activated.**
- **A costmap that thought Kit was half a metre in radius.**

None of them produced an error that names the cause. You found them by going along the chain: does it exist, is it connected, does it carry data, is the data right?

That is what the job is. The robot in front of you will have different parts and different names. The questions stay the same.

Kit is complete. So is your kit.

**What now?** [Install ROS 2](#concepts/install) on your own computer, if you have not done it yet. Choose [a project](#concepts/ideas). Or find out how good you are in [the challenges](#practice).
@end
