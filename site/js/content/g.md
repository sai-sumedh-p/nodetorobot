# g1

Wheels were the easy part. An arm has several motors that must move together, hundreds of times a second. ROS 2 has a framework for that, called **ros2_control**. It sits between your program and the motors.

## Wake the arm

This starts the arm's hardware driver and the **controller manager**, which decides who may move what.

@do Launch the arm in terminal 1.
@run 1 ros2 launch kit_arm arm.launch.py

## See the wires

The hardware offers two kinds of connections. A **command interface** is something you can set. A **state interface** is something you can read.

@do List the hardware interfaces in terminal 2.
@run 2 ros2 control list_hardware_interfaces

## Read the list

@ask The elbow shows elbow_joint/position under command interfaces, and elbow_joint/position and elbow_joint/velocity under state interfaces. What can you do?
- Set the elbow's speed
+ Set its position, and read its position and speed
- Only read it
- Set its torque
@why You can command only what appears under command interfaces. This arm takes positions. Others take velocities or torques, and the same controllers can often work with either.

## Start the first controller

Nothing publishes the arm's angles yet. The `joint_state_broadcaster` reads all state interfaces and publishes them on `/joint_states`. Controllers are started with a tool called `spawner`.

@do Start the joint_state_broadcaster, then read one message from /joint_states.
@run 2 ros2 run controller_manager spawner joint_state_broadcaster
@run 2 ros2 topic echo /joint_states --once

## Load without starting

A controller can be loaded and prepared without taking over. It is then **inactive**, just like a lifecycle node.

@do Load arm_controller with --inactive, look at the list, then activate it.
@run 2 ros2 run controller_manager spawner arm_controller --inactive
@run 2 ros2 control list_controllers
@key 2 ros2 control set_controller_state arm_controller active
@hint The command is: ros2 control set_controller_state <name> active

## Meet the rule

There is another controller, `jog_controller`, for moving the arm by hand. It needs the same three joints.

@do Try to start jog_controller while arm_controller is active, and read what happens.
@run 2 ros2 run controller_manager spawner jog_controller
@deep
Look at terminal 1 as well. The controller manager says exactly which interface is taken, and by whom. Only one controller may command an interface at a time. This is not a limitation, it is the point: two programs fighting over one motor is how arms break things.
@end

## Hand over properly

To change controllers, stop one and start the other in a single step. Then the arm is never without control.

@do Switch from arm_controller to jog_controller.
@key 2 ros2 control switch_controllers --deactivate arm_controller --activate jog_controller
@hint ros2 control switch_controllers takes --activate <name> and --deactivate <name>.

@recap
- ros2_control separates the hardware from the controllers
- Command interfaces can be set, state interfaces can be read
- `spawner <name>` loads, configures and activates a controller
- Only one active controller per command interface
- `switch_controllers` hands over in one step
@end

# g2

You could send an arm new angles a hundred times a second yourself. Nobody does. You describe the whole movement once, as a **trajectory**, and the controller takes care of the rest.

## Send one point

The arm is running with `arm_controller` active. A trajectory names the joints and lists points. Each point has one position for each joint, in radians, and the time at which to be there.

@do Raise the arm: send it to 0.0, 0.0, 0.0 within two seconds.
@run 2 ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.0, 0.0, 0.0], time_from_start: {sec: 2}}]}}"

## Ask for the impossible

Every motor has a top speed. What if you ask for a big move in a tenth of a second?

@do Send the arm to 2.0, 1.0, 1.0 in 0.1 seconds and read the result.
@run 2 ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [-2.4, 1.6, -2.0], time_from_start: {nanosec: 100000000}}]}}"
@deep
The controller did not simply move as fast as it could and call it a success. It noticed that the arm was not where it should be at that time and **aborted**, with an error code. Your program can react to that. A robot that quietly misses its target is far more dangerous than one that says "I could not do it".
@end

## String points together

With several points the arm flows through them. The times count from the start and must always increase.

@do Make the arm wave: at least three points in one trajectory.
@key 2 ros2 action send_goal /arm_controller/follow_joint_trajectory control_msgs/action/FollowJointTrajectory "{trajectory: {joint_names: [shoulder_pan_joint, shoulder_lift_joint, elbow_joint], points: [{positions: [0.0, 0.2, 0.8], time_from_start: {sec: 2}}, {positions: [0.0, 0.2, -0.8], time_from_start: {sec: 3}}, {positions: [0.0, 0.2, 0.8], time_from_start: {sec: 4}}]}}"
@hint Points are separated by commas inside the square brackets. Give them the times 2, 3 and 4 seconds.

## Do it from Python

Typing trajectories is no way to live. `arm.py` has a class with a method `move(positions, seconds)`. Fill in the goal:

```py
point = JointTrajectoryPoint()
point.positions = positions
point.time_from_start = Duration(seconds=seconds).to_msg()
goal = FollowJointTrajectory.Goal()
goal.trajectory.joint_names = JOINTS
goal.trajectory.points = [point]
```

@do Finish move() in arm.py.
@file ~/ros2_ws/src/kit_py/kit_py/arm.py
```py
import rclpy
from control_msgs.action import FollowJointTrajectory
from rclpy.action import ActionClient
from rclpy.duration import Duration
from rclpy.node import Node
from trajectory_msgs.msg import JointTrajectoryPoint

JOINTS = ['shoulder_pan_joint', 'shoulder_lift_joint', 'elbow_joint']


class Arm(Node):
    def __init__(self):
        super().__init__('arm')
        self.client = ActionClient(self, FollowJointTrajectory, '/arm_controller/follow_joint_trajectory')
        self.client.wait_for_server()

    def move(self, positions, seconds):
        point = JointTrajectoryPoint()
        point.positions = positions
        point.time_from_start = Duration(seconds=seconds).to_msg()
        goal = FollowJointTrajectory.Goal()
        goal.trajectory.joint_names = JOINTS
        goal.trajectory.points = [point]

        future = self.client.send_goal_async(goal)
        rclpy.spin_until_future_complete(self, future)
        result = future.result().get_result_async()
        rclpy.spin_until_future_complete(self, result)
        ok = result.result().result.error_code == 0
        self.get_logger().info(f'{positions}: {"done" if ok else "failed"}')
        return ok


def main():
    rclpy.init()
    arm = Arm()
    arm.move([1.2, 0.3, 0.6], 2.0)
    arm.move([-1.2, 0.3, 0.6], 2.0)
    arm.move([0.0, -0.9, 1.8], 2.0)
```
@hint Everything you need is in the five lines above. They go where the comment is.

## Run the show

@do Build and run arm. It visits three poses, one after the other.
@run 2 colcon build --symlink-install && ros2 run kit_py arm
@solve wait 6500

## Think like a controller

@ask You want the arm to pass smoothly through a point without stopping there. What do you send?
- Two separate goals, quickly one after the other
+ One trajectory with that point in the middle
- The same point twice
- A point with time 0
@why Within one trajectory the controller knows what comes next and can keep moving. With two goals it has to stop in between, or the second one cuts the first one off.

@recap
- A trajectory is a list of points: positions plus `time_from_start`
- The controller interpolates, checks the timing and aborts if it cannot keep up
- Times count from the start and must increase
- In Python: `ActionClient`, `send_goal_async`, `get_result_async`
@end

# g3

@report
**The cube is still on the stand.** It should be in the blue bin. The night shift was moving the arm by hand and left it like that. Since then the pick program fails, and the gripper does not answer at all.

From the data sheet, as pan, lift and elbow, in radians:

- White stand: **0.6, 0.9, 1.0**
- Blue bin: **-0.8, 0.9, 1.0**
- Gripper open: **0.04**. Closed: **0.0**.
- Always lift to **0.4** before you turn. The stands are solid.
@end

## Get the cube into the bin

The arm's hardware node runs in terminal 1 with the settings in `~/controllers.yaml`. You may restart it. The arm's action is `/arm_controller/follow_joint_trajectory`, the gripper's is `/gripper_controller/gripper_cmd` with the type `control_msgs/action/ParallelGripperCommand`.

You can do it all from the terminal. `kit_py arm`, the program from the last level, is there if you prefer Python.

@goal arm_controller is in charge of the arm
@goal The gripper controller is active
@goal The cube has been picked up
@goal The cube is in the bin
@hint See who is in charge: ros2 control list_controllers. The night shift's controller still holds the joints.
@hint Hand over with: ros2 control switch_controllers --deactivate jog_controller --activate arm_controller
@hint Try to spawn gripper_controller and read terminal 1. It lists the types that exist. Compare them with ~/controllers.yaml.
@hint The type must be parallel_gripper_action_controller/GripperActionController. Fix the file, restart terminal 1, then spawn joint_state_broadcaster, arm_controller and gripper_controller.
@hint The goal for the gripper names the joint: "{command: {name: [gripper_joint], position: [0.0]}}" closes it.
@hint Order of moves: above the stand (lift 0.4), down (lift 0.9), close, up, turn, down, open. Give each move 2 seconds.
@solve sub ~/controllers.yaml parallel_gripper_action_controller/GripperController => parallel_gripper_action_controller/GripperActionController
@solve stop 1
@key 1 ros2 run controller_manager ros2_control_node --ros-args --params-file ~/controllers.yaml
@key 2 ros2 run controller_manager spawner joint_state_broadcaster arm_controller gripper_controller
@solve do pick

@debrief
Two causes, in two different places.

**The joints were taken.** `jog_controller` was still active, so `arm_controller` could not claim them. That is the rule from {{g1}}, and `ros2 control list_controllers` shows it in one line.

**The gripper's type was misspelled.** `parallel_gripper_action_controller/GripperController` does not exist. The controller manager could not load it and printed the list of valid types into *its own* terminal, not into the one where you typed the command. With ros2_control, always read both.

And the movement itself: lift, turn, lower. Most real collisions of arms happen because someone moved straight from A to B. This is what MoveIt, the motion planning framework, automates: it finds a path that touches nothing.
@end
