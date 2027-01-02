# navigation-py
## Give the robot a delivery stop
Where does the robot start? Where should it stop? Give Nav2 those two poses and watch the distance shrink. Your Python node waits for a result before it reports delivery.

**Status: the shared steps and the Jazzy ending ran on the real ROS 2 Jazzy on 2 January 2027.** Start with an empty workspace. Use the simulator here or ROS 2 Jazzy on Ubuntu with ROS sourced in each terminal. Follow just one of the two launch steps.

This uses the Python API from the [Nav2 Simple Commander example](https://github.com/ros-navigation/navigation2/blob/jazzy/nav2_simple_commander/nav2_simple_commander/example_nav_to_pose.py) (Apache-2.0). The code below is new.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 delivery_route --dependencies rclpy geometry_msgs
## Write the navigator
In Files, open the inner `delivery_route` folder. Make `deliver.py` there. Both positions use metres in the `map` frame. With only `w` set to 1, the robot faces along positive x.

@file ~/ros2_ws/src/delivery_route/delivery_route/deliver.py
```py
import rclpy
from geometry_msgs.msg import PoseStamped
from nav2_simple_commander.robot_navigator import BasicNavigator, TaskResult


def map_pose(robot, x, y):
    point = PoseStamped()
    point.header.frame_id = 'map'
    point.header.stamp = robot.get_clock().now().to_msg()
    point.pose.position.x = x
    point.pose.position.y = y
    point.pose.orientation.w = 1.0
    return point


def main():
    rclpy.init()
    robot = BasicNavigator()
    try:
        x = robot.declare_parameter('start_x', 0.0).value
        y = robot.declare_parameter('start_y', 0.0).value
        robot.setInitialPose(map_pose(robot, x, y))
        robot.waitUntilNav2Active()

        stop = map_pose(robot, x + 1.0, y)
        if not robot.goToPose(stop):
            print('Goal refused. Check the map and try another stop.')
            return

        print('Heading to the delivery stop')
        last = None
        while not robot.isTaskComplete():
            update = robot.getFeedback()
            if update is not None:
                metres = round(update.distance_remaining, 1)
                if metres != last:
                    print(f'{metres:.1f} m left')
                    last = metres

        if robot.getResult() == TaskResult.SUCCEEDED:
            print('Delivery stop reached')
        else:
            print('Delivery incomplete. Check the path in the map.')
    finally:
        robot.destroy_node()
        rclpy.shutdown()
```
A goal can be accepted even if a new obstacle later blocks the way. Only the final result tells you whether the robot reached the stop.
## Register the program
The package command already listed `rclpy` and `geometry_msgs` in `package.xml`. Add the library that talks to Nav2.
@add ~/ros2_ws/src/delivery_route/package.xml after <license>Apache-2.0</license>
```xml
  <exec_depend>nav2_simple_commander</exec_depend>
```
Give `ros2 run` a short name for the function in `deliver.py`.
@add ~/ros2_ws/src/delivery_route/setup.py after 'console_scripts': [
```py
            'deliver = delivery_route.deliver:main',
```
## Install dependencies and build
Run these in terminal 1. Keep that terminal for your program.
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select delivery_route
@see 1 package finished
@run 1 source install/setup.bash
## In the simulator only
Kit starts at (0, 0). Start Kit first, then start navigation with its map. Leave both running and use terminal 1 for the delivery.
@run 2 ros2 launch kit_sim world.launch.py
@run 3 ros2 launch kit_navigation navigation.launch.py
@see Please set the initial pose
This is the cue to start your node. Until it sends the starting pose, the map and robot frames have no link. You may also see a message about a missing map transform.
@run 1 ros2 run delivery_route deliver --ros-args -p use_sim_time:=true
@see Heading to the delivery stop
@see m left
@see Delivery stop reached
Watch Kit move towards (1, 0). Stop the two launch commands with Ctrl+C when you finish. You can skip the last step.
## On ROS 2 Jazzy only
The site does not provide the [Nav2 TurtleBot3 launch](https://github.com/ros-navigation/navigation2/blob/jazzy/nav2_bringup/launch/tb3_simulation_launch.py) (Apache-2.0). On Ubuntu with the ROS packages configured, install the demo and use its starting position of (-2, -0.5). This launches a simulated robot on your computer.
@real 2 sudo apt install -y ros-jazzy-navigation2 ros-jazzy-nav2-bringup ros-jazzy-nav2-minimal-tb3-sim
This terminal does not know the new packages yet. Load ROS again, or the launch cannot find Gazebo.
@real 2 source /opt/ros/jazzy/setup.bash
@real 2 ros2 launch nav2_bringup tb3_simulation_launch.py headless:=True
Lines with `Timed out waiting for transform` are normal here. Nav2 waits for the starting pose, which the next command sends.
Wait for the map in RViz. The program sets the initial pose for you.
@real 1 ros2 run delivery_route deliver --ros-args -p use_sim_time:=true -p start_x:=-2.0 -p start_y:=-0.5
@see Delivery stop reached
Look for a path towards (-1, -0.5). If the program waits for localization, check that the simulation clock is moving and the starting pose matches the robot. Stop the launch with Ctrl+C.
