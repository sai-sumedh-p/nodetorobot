# f1

Real robots are slow, expensive and break when they hit things. So most robot software is written against a **simulator**: a program that pretends to be the robot, with the same topics. Kit has one, with a depot to drive around in.

## Start the depot

@do Launch the simulated world in terminal 1.
@run 1 ros2 launch kit_sim world.launch.py

## See what a robot says

@do List the topics in terminal 2, with their types.
@run 2 ros2 topic list -t

## Sort the senses

@ask Which topic tells you how far away the shelves are?
- /odom
- /imu
+ /scan
- /joint_states
@why /scan is the lidar: distances in all directions, ten times a second. /odom is the estimated position from the wheels, /imu measures turning and shaking, /joint_states are the wheel angles.
@deep
This is a complete set for a mobile robot, and the names are the usual ones. Because everyone uses `/scan`, `/odom`, `/tf` and `/cmd_vel`, the mapping and navigation packages in the next levels work on Kit without a single change. That is the real treasure of ROS: agreement.
@end

## Drive

`teleop_twist_keyboard` drives any robot that listens to `/cmd_vel`. `i` is forward, `j` and `l` turn, `k` stops.

@do Drive Kit at least 2 metres.
@run 2 ros2 run teleop_twist_keyboard teleop_twist_keyboard
@solve do drive
@hint Click in terminal 2 first. Keep pressing i. Kit stops by itself when the commands stop.

## Trust the wheels, but not too much

Odometry adds up the turns of the wheels, a hundred small steps every second. It is smooth and quick, but every step has a tiny error, and the errors add up.

@ask Kit drives for ten minutes and returns to exactly where it started. What does /odom say?
- Exactly 0, 0
+ Close to 0, 0, but off, and more so the longer it drives
- Nothing, it was reset
- The position of the last wall
@why Wheels slip, and their size is never known exactly. Odometry is excellent over a few seconds and useless over an hour. Correcting it with the lidar and a map is what localization does, in {{f4}}.

## Mind the clock

A simulator has its own time, which starts at zero and can run fast or slow. It publishes it on `/clock`. Every node that works with the simulator must use that clock, by setting the parameter `use_sim_time`.

@do Ask all nodes for their use_sim_time in terminal 3.
@run 3 ros2 topic echo /clock --once
@run 3 ros2 param get use_sim_time
@deep
Mixing the clocks is a classic mistake. One node stamps its data with "December 2026", another believes it is second 42. tf2 then complains about *extrapolation*, and SLAM drops every scan with a message about a *Message Filter*. When data seems to be ignored in simulation, compare `use_sim_time` on every node first.
@end

@recap
- A simulator offers the same topics as the robot
- `/scan`, `/odom`, `/tf` and `/cmd_vel` are names everyone agrees on
- Odometry is smooth but drifts
- In simulation, every node needs `use_sim_time: true`
@end

# f2

The simplest useful behaviour of a robot is not to run into things. You will read the lidar and decide, ten times a second, whether to go on or to turn.

## Read a scan

A `LaserScan` is a list of distances. The first is at `angle_min`, and each next one is `angle_increment` further to the left. Kit's lidar has 180 of them, two degrees apart, and starts straight ahead.

@ask Which entry of ranges looks exactly to the left of Kit?
- ranges[0]
+ ranges[45]
- ranges[90]
- ranges[135]
@why Left is 90 degrees counter-clockwise. At two degrees per step that is step 45. ranges[90] looks backwards. Other lidars start at the back or have 1000 beams, so good code works with angles, not with fixed indexes.

## Write the behaviour

`avoid.py` already has a helper: `self.closest(msg, center, half)` returns the smallest distance in a sector, in radians. Finish `on_scan`:

1. `front`: the sector around 0, half a radian to each side
2. If something is closer than 0.6 in front, stop driving and turn towards the side with more room
3. Otherwise drive forward at 0.3

@do Finish avoid.py.
@deep
**What does `atan2(sin(a), cos(a))` do?** It brings an angle into the range from -180 to 180 degrees. Kit's lidar counts from 0 to 358 degrees, so 350 degrees really is 10 degrees to the right. Without this line, everything to the right of straight ahead would be ignored. `math.remainder(a, math.tau)` does the same.

**Why 0.6 metres?** Add up what happens before the robot stands still. The scan is up to 0.1 s old, and your code and the motors need another 0.05 s. At 0.3 m/s that is 5 cm. Then it brakes: speed squared, divided by twice the deceleration. With 0.5 m/s², that is 9 cm. So 14 cm would be enough here, plus the size of the robot. At 1 m/s, the same sum gives 1.15 metres. The way to stop grows with the square of the speed.

**What it cannot see.** This lidar looks along one plane, a hand above the floor. A table top, a glass door or the stairs going down are not in the list. Real robots have a second sensor for that, and a bumper for the rest.
@end
@hint Left is around +1.0 rad, right is around -1.0 rad. Compare self.closest(msg, 1.0, 0.5) with self.closest(msg, -1.0, 0.5).
@hint Changing your mind about the side on every scan makes Kit tremble in corners. Pick a side when you start turning and keep it until the front is free.
@file ~/ros2_ws/src/kit_py/kit_py/avoid.py
```py
import math

import rclpy
from geometry_msgs.msg import Twist
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import LaserScan


class Avoid(Node):
    def __init__(self):
        super().__init__('avoid')
        self.pub = self.create_publisher(Twist, '/cmd_vel', 10)
        self.create_subscription(LaserScan, '/scan', self.on_scan, qos_profile_sensor_data)
        self.turn = 0.0

    def closest(self, msg, center, half):
        best = math.inf
        for i, r in enumerate(msg.ranges):
            a = msg.angle_min + i * msg.angle_increment - center
            a = math.atan2(math.sin(a), math.cos(a))
            if abs(a) <= half and msg.range_min < r < best:
                best = r
        return best

    def on_scan(self, msg):
        front = self.closest(msg, 0.0, 0.5)
        cmd = Twist()
        if front < 0.6:
            if self.turn == 0.0:
                left = self.closest(msg, 1.0, 0.5)
                right = self.closest(msg, -1.0, 0.5)
                self.turn = 1.0 if left > right else -1.0
            cmd.angular.z = self.turn
        else:
            self.turn = 0.0
            cmd.linear.x = 0.3
        self.pub.publish(cmd)


def main():
    rclpy.init()
    rclpy.spin(Avoid())


if __name__ == '__main__':
    main()
```

## Let it loose

The depot is running. Your node takes over the wheel.

@do Build and run avoid. Kit must drive 5 metres without touching anything.
@run 1 colcon build --symlink-install
@run 1 ros2 run kit_py avoid
@solve wait 24000
@hint If Kit bumps into something, stop the node, fix it and run it again. The count starts over.
@hint Speed the simulation up with the 1× button at the top.

## What is still missing

@ask Kit drives around for an hour without a scratch. Why can it still not deliver a parcel?
- The lidar is too slow
- It drives too slowly
+ It reacts to what is near, but has no idea where it is or where to go
- Python is not suited for that
@why This is called reactive behaviour. It needs no map and no memory, which makes it robust. Real robots keep a layer like this as a safety net and add a map and a planner on top. Those come next.

@recap
- `ranges[i]` points at `angle_min + i * angle_increment`
- Work with angles, not with fixed indexes
- Use `qos_profile_sensor_data` for scans
- Reactive behaviour is a safety net, not a plan
@end

# f3

To go somewhere, a robot needs a map. To make a map, it needs to know where it is. Solving both at once is called **SLAM**, and there is a package for it.

## Start mapping

The depot is running in terminal 1. `slam_toolbox` listens to the scans and the odometry and draws.

@do Start slam_toolbox in terminal 2 and switch on the Map layer below the robot.
@run 2 ros2 launch slam_toolbox online_async_launch.py
@solve wait 3000

## Read the map

White means free, black means occupied, and grey means *never seen*. The last one matters: grey is not free.

@ask The lidar sees a wall 4 m away. What does the mapping learn from that single beam?
- One black cell
+ One black cell, and that everything on the way there is free
- Nothing until it is seen twice
- That everything behind the wall is occupied
@why The beam had to pass through the space in between. That is why driving around fills a map so quickly. Behind the wall it stays grey, because nothing is known.

## Explore

@do Drive through the door and map the storage room, until at least two thirds of the depot are known.
@run 3 ros2 run teleop_twist_keyboard teleop_twist_keyboard
@solve do tour
@hint i drives, j and l turn, q makes it faster. The door is on the right-hand side of the workshop. Use the Top button to see everything.
@hint Drive slowly in turns. Fast turns are the hardest thing for SLAM.

## Save it

The map only lives in memory. The map server's tool writes it to disk.

@do Save the map as depot in your home folder.
@key 4 ros2 run nav2_map_server map_saver_cli -f ~/depot
@hint The command is: ros2 run nav2_map_server map_saver_cli -f ~/depot

## Look at the files

@do Show what depot.yaml says.
@run 4 cat ~/depot.yaml
@deep
Two files belong together. `depot.pgm` is an ordinary picture, one pixel for every 5 cm. You can open it in a paint program and erase a person who walked through. `depot.yaml` says how large a pixel is and where the corner of the picture is in the world.
@end

@recap
- SLAM draws a map and finds the robot in it at the same time
- White is free, black is occupied, grey is unknown
- `slam_toolbox` needs `/scan`, `/odom` and the frames between them
- `map_saver_cli -f <name>` writes a `.pgm` picture and a `.yaml` file
@end

# f4

You have a map. Now Kit has to find itself on it and drive to places on its own. That is **Nav2**, the navigation system most ROS robots use.

## Start navigation

The depot is running in terminal 1. This starts about ten programs: one loads the map, one finds the robot, one plans paths, one follows them, and a manager brings them up in order.

@do Launch the navigation in terminal 2 and wait until it says that the nodes are active.
@run 2 ros2 launch kit_navigation navigation.launch.py
@solve wait 3000

## Tell Kit where it is

The program that finds the robot is called `amcl`. It compares the scan with the map. But it needs a first guess, and it says so in the log.

Kit stands at the dock: x 0, y 0, facing right. Use **Set pose** below the robot: press on the spot and drag in the direction it faces.

@do Set Kit's starting pose.
@key 3 ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"
@solve wait 1500
@hint Press Set pose, then press the mouse on Kit and drag towards the door before letting go.
@hint A rough guess is enough. amcl corrects up to about a metre.
@deep
amcl keeps hundreds of guesses, called *particles*. Each one is a possible position. When Kit moves, all particles move along. Those that do not match the scan die out, and the good ones multiply. That is a *particle filter*, and it is why the cloud shrinks once Kit starts driving.
@end

## Send it somewhere

@do Use Set goal to send Kit into the storage room, behind the wall.
@key 3 ros2 topic pub --once /goal_pose geometry_msgs/msg/PoseStamped "{header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}"
@solve wait 26000
@hint Press Set goal, then press on a free spot to the right of the wall and drag.

## Send it by command

The buttons are only for people. Programs use the action `/navigate_to_pose`, with exactly what you learned in {{b3}}: a goal, feedback and a result.

@do Send Kit back to the dock at x 0, y 0 with the action, and wait until it succeeds.
@key 3 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 0.0, y: 0.0}, orientation: {w: 1.0}}}}"
@hint The type is nav2_msgs/action/NavigateToPose. The goal has a pose, with a header (frame_id: map) and a pose inside.
@hint Copy the shape: "{pose: {header: {frame_id: map}, pose: {position: {x: 0.0, y: 0.0}, orientation: {w: 1.0}}}}"

## Know the parts

@ask Kit is well localized and the goal is free, but no green path appears. Which program should you look at first?
- amcl
- controller_server
+ planner_server
- map_server
@why The planner finds the path on the map. The controller follows it. amcl says where Kit is, and the map server only loads the picture. When something fails, first decide which of the four jobs did not happen.
@deep
**There is a path, and the controller is at work, but the robot does not move?** Then look at the message type with `ros2 topic info /cmd_vel`. Since Kilted, Nav2 sends `TwistStamped`, a `Twist` with a time stamp. Drivers that were written before want plain `Twist`, and the two do not connect. Kit's motors are of the old kind. That is why its settings, `nav2_params.yaml`, say `enable_stamped_cmd_vel: false` in three places.
@end

@recap
- Nav2: map server, amcl, planner, controller, and a manager that starts them
- `amcl` needs a first guess on `/initialpose`
- Goals go to the action `/navigate_to_pose`, in the frame `map`
- No path: look at the planner. Path but no motion: look at the controller.
@end

# f5

Navigation works, except for one door. Kit fits through it easily, but the planner says there is no way. The planner is not looking at the depot. It is looking at a **costmap**.

## See it fail

The depot and the navigation are running, and Kit knows where it is.

@do Send Kit into the storage room and read what the planner says in terminal 2.
@run 3 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}}"

## Look through the planner's eyes

Switch on the **Costmap** layer. Red cells are obstacles. Orange cells are places where Kit's *centre* must not go, because its body would touch something. Blue means "possible, but better not".

@ask What do you see at the door?
- It is free
+ The orange from both sides meets in the middle, so no gap is left
- The door is missing on the map
- There is a crate in the way
@why The planner treats Kit as a point and makes the obstacles fatter instead, by Kit's radius. If the radius is set too large, the walls swallow the door.

## Check the numbers

The door is 0.90 m wide. Kit's radius is 0.18 m.

@do Ask the global costmap for its robot_radius.
@key 3 ros2 param get /global_costmap/global_costmap robot_radius
@hint The node is called /global_costmap/global_costmap.

## Make Kit its real size

@do Set robot_radius to the right value and send Kit through the door.
@key 3 ros2 param set /global_costmap/global_costmap robot_radius 0.18
@key 3 ros2 action send_goal /navigate_to_pose nav2_msgs/action/NavigateToPose "{pose: {header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}}"

## Keep it for next time

@do Correct robot_radius for the global costmap in ~/nav2.yaml as well.
@solve do fixfile
@hint Open it with nano nav2.yaml. There are two robot_radius lines, one for each costmap. The one under global_costmap is wrong.

## Room to breathe

The blue area is the **inflation**. Its size is `inflation_radius`. It does not block anything, it only makes it more expensive to go near a wall.

@ask You set inflation_radius to the same value as robot_radius. What happens?
- Kit no longer moves
- The door closes again
+ Kit cuts corners and scrapes along walls, because close is as cheap as far
- Nothing at all
@why Without a gradient around obstacles, the shortest path hugs every wall. A real robot is never exactly where it thinks it is, so it will touch one. Inflation keeps a polite distance where there is room, and still lets Kit through a narrow door.
@deep
`cost_scaling_factor` decides how quickly the cost falls off with distance. A small value gives wide, gentle slopes, so Kit drives down the middle of corridors. A large value makes it hug walls. Tuning these two numbers fixes most complaints about how a robot drives.
@end

@recap
- The planner works on a costmap, not on the map
- `robot_radius` too large closes doors, too small causes scratches
- `inflation_radius` adds a comfortable distance without blocking
- Test with `ros2 param set`, then write the value into the file
@end

# f6

@report
**Three parcels, one night.** Kit has to visit **shelf A** (6.8, 0.9), **shelf B** (6.8, 2.8) and **shelf C** (6.8, 4.9), in any order, and be back at the **dock** (0, 0) before the morning shift.

The navigation was updated today. Since then it has not completed a single trip. The day shift left a note: *"It says it is fine, but Kit does not know where it is. And even when you help it, it won't go through the door."*
@end

## Make the deliveries

The depot runs in terminal 1. Start the navigation yourself, with the settings from today's update:

```sh
ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml
```

Fix what is broken in `~/nav2.yaml`. Then drive the tour: with the Set goal tool, with the action, or with a Python program. If Kit touches a wall, you have to explain it to the day shift.

@goal Kit knows where it is
@goal Shelf A
@goal Shelf B
@goal Shelf C
@goal Back at the dock
@hint Set the pose first and read the log of amcl. Which topic does it listen to for scans? Compare it with ros2 topic list.
@hint In nav2.yaml, amcl has scan_topic: laser. The lidar publishes on /scan. After changing the file, restart the navigation.
@hint The planner fails at the door for the reason you know from {{f5}}: robot_radius under global_costmap.
@hint /follow_waypoints takes a whole list of poses at once, with the type nav2_msgs/action/FollowWaypoints.
@solve do fixfile
@key 2 ros2 launch kit_navigation navigation.launch.py params_file:=$HOME/nav2.yaml
@solve wait 3000
@key 3 ros2 topic pub --once /initialpose geometry_msgs/msg/PoseWithCovarianceStamped "{header: {frame_id: map}, pose: {pose: {orientation: {w: 1.0}}}}"
@solve wait 1500
@key 3 ros2 action send_goal /follow_waypoints nav2_msgs/action/FollowWaypoints "{poses: [{header: {frame_id: map}, pose: {position: {x: 6.8, y: 0.9}, orientation: {w: 1.0}}}, {header: {frame_id: map}, pose: {position: {x: 6.8, y: 2.8}, orientation: {w: 1.0}}}, {header: {frame_id: map}, pose: {position: {x: 6.8, y: 4.9}, orientation: {w: 1.0}}}, {header: {frame_id: map}, pose: {position: {x: 0.0, y: 0.0}, orientation: {w: 1.0}}}]}"

@debrief
The update had two mistakes.

**amcl listened to the wrong topic.** It waited for scans on `laser`, while Kit publishes them on `scan`. A subscriber without a publisher is not an error in ROS, so amcl simply waited and Kit stayed lost. `ros2 node info /amcl` shows the topic, and `ros2 topic info` shows a publisher count of zero.

**The global costmap believed Kit was a metre wide.** With `robot_radius: 0.5` the door disappears from the costmap.

Notice the order. The second fault was invisible until the first was fixed, because without a position there is no plan at all. Fix one thing, test, then look again. Changing two settings at once is how small faults become long nights.
@end
