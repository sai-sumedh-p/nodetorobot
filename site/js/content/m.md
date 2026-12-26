# m1

A robot arm repeats itself: link, joint, link, joint. In plain URDF you would copy the same twenty lines again and again. **Xacro** is URDF with variables, arithmetic and reusable blocks.

## See it first

`arm.urdf.xacro` describes a small arm with two parts. This launch file shows it, with a slider for each joint:

```sh
ros2 launch kit_reach view.launch.py model:=/home/kit/arm/arm.urdf.xacro
```

@do Start it and move both sliders.
@run 1 ros2 launch kit_reach view.launch.py model:=/home/kit/arm/arm.urdf.xacro
@solve do sliders

## One length, three places

The upper arm is 0.30 m long. That number is hidden in three places: in the box, in the middle of the box (0.15), and in the elbow, which sits at its end. Change one, forget another, and the arm falls apart.

Write the number down once, and let Xacro do the arithmetic:

```xml
<xacro:property name="upper" value="0.30"/>
...
<origin xyz="0 0 ${upper/2}"/>
<box size="0.05 0.05 ${upper}"/>
```

@do Use a property called upper in all three places. Then make the upper arm 0.20 long, by changing only one number.
@hint The three places: the origin and the box in upper_link, and the origin of lower_joint.
@hint The property has to come before its first use. Right below the materials is a good place.
@solve do property

## What the others see

No ROS program understands Xacro. Before anything else happens, `xacro` turns the file into plain URDF.

@do Run xacro on the file and find your numbers in the result.
@run 2 xacro arm.urdf.xacro
@deep
The launch file does the same with `Command(['xacro ', model])`. It puts the finished text into the parameter `robot_description`. If a robot model does not load, run `xacro` by hand first: its error message says which line is wrong.
@end

## A block with a name

The upper arm and the lower arm differ only in a few words. A **macro** is a block with parameters:

```xml
<xacro:macro name="segment" params="name parent at length color">
  <joint name="${name}_joint" type="revolute">
    <parent link="${parent}_link"/>
    <child link="${name}_link"/>
    <origin xyz="0 0 ${at}"/>
    <axis xyz="0 1 0"/>
    <limit lower="-1.9" upper="1.9" effort="20" velocity="2"/>
  </joint>
  <link name="${name}_link">
    <visual>
      <origin xyz="0 0 ${length/2}"/>
      <geometry><box size="0.05 0.05 ${length}"/></geometry>
      <material name="${color}"/>
    </visual>
  </link>
</xacro:macro>
```

And this is how it is used:

```xml
<xacro:segment name="upper" parent="base" at="0.08" length="0.20" color="blue"/>
```

@do Put the macro into the file, and replace both joints and both links with two calls to it. The lower arm is 0.25 long, sits at 0.20 and is ivory.
@hint First the macro, then <xacro:segment name="upper" .../> and <xacro:segment name="lower" parent="upper" .../>.
@hint The base_link stays as it is.
@solve do macro

## Grow a wrist

Now a third part costs one line.

@do Add a segment called wrist: parent lower, at 0.25, 0.10 long, blue. Then start the view again and move the new joint.
@solve do wrist
@solve stop 1
@key 1 ros2 launch kit_reach view.launch.py model:=/home/kit/arm/arm.urdf.xacro
@solve do sliders
@hint <xacro:segment name="wrist" parent="lower" at="0.25" length="0.10" color="blue"/>
@hint The view reads the file only when it starts. Stop it with Ctrl+C first.

## Two robots in one file

Some arms of this kind carry a gripper, others do not. An **argument** is a property that can be set from outside, and `xacro:if` keeps a block only when it is true:

```xml
<xacro:arg name="gripper" default="false"/>
<xacro:if value="$(arg gripper)">
  <xacro:segment name="gripper" parent="wrist" at="0.10" length="0.04" color="ivory"/>
</xacro:if>
```

@do Add this, and check it in terminal 2: with gripper:=true the gripper is there, without it is not.
@solve do gripper
@run 2 xacro arm.urdf.xacro gripper:=true | grep gripper
@hint Put it at the end of the file, before </robot>.

@recap
- `<xacro:property name="a" value="0.3"/>` and `${a/2}`
- `<xacro:macro name="m" params="x y:=1">` and `<xacro:m x="5"/>`
- `<xacro:arg>`, `$(arg name)` and `<xacro:if value="...">`
- `xacro file.urdf.xacro name:=value` prints the finished URDF
@end

# m2

The motors know angles. You think in positions: "the cup on the left". Between the two is a little geometry. You will write it yourself once, and then never have to be afraid of it again.

## From angles to a place

Look at the arm from the side. Both angles are 0 when it points straight up. The first part is `L1` long, the second, with the hand, `L2`:

```py
x = L1 * sin(q1) + L2 * sin(q1 + q2)
z = L1 * cos(q1) + L2 * cos(q1 + q2)
```

The elbow turns the second part **further**, so its direction is the sum of both angles. This is called **forward kinematics**.

@do Complete forward() in planar.py. Then run the test: pytest test_forward.py
@file ~/arm/planar.py
```py
from math import acos, atan2, cos, sin

L1 = 0.30  # shoulder to elbow, in metres
L2 = 0.39  # elbow to the tip of the hand


def forward(q1, q2):
    """Where is the tip, seen from the shoulder? Returns (x, z)."""
    x = L1 * sin(q1) + L2 * sin(q1 + q2)
    z = L1 * cos(q1) + L2 * cos(q1 + q2)
    return x, z


def inverse(x, z):
    """Which angles bring the tip to (x, z)? Returns (q1, q2), or None."""
```
@key 2 pytest test_forward.py
@hint Copy the two lines from above, and return x, z.

## Ask tf2

The real arm runs in the background. Its shoulder and elbow are at 0.3 and 1.2 now, all other joints at 0. Its shoulder is 0.16 m above the table.

@do Let tf2 tell you where the hand is, and compare it with your formula.
@run 2 python3 -c "from planar import forward; print(forward(0.3, 1.2))"
@run 1 ros2 run tf2_ros tf2_echo world tool_link
@solve wait 1500
@solve stop 1

@deep
For six joints nobody writes out the sines. Each joint is a small transform, and tf2 multiplies them one after the other. `robot_state_publisher` does nothing else: joint angles and URDF in, transforms out.
@end

## How many ways lead there?

Now the other way round: the ball hangs at x = 0.45, z = 0.26. Which angles do we need?

@ask For a point in the middle of the arm's reach, how many pairs of angles are there?
- Exactly one
+ Two: elbow up, or elbow down
- Infinitely many
- None
@why Hold your hand still on the table and move your elbow. This is why it is harder than the forward direction: there can be two answers, or eight with six joints, or none at all.

## From a place to angles

The shoulder, the elbow and the tip form a triangle. Two sides are known, and the third is the distance to the point. The law of cosines gives the angle at the elbow:

```py
d2 = x**2 + z**2
c = (d2 - L1**2 - L2**2) / (2 * L1 * L2)
if abs(c) > 1:
    return None      # too far away, or too close
q2 = acos(c)
q1 = atan2(x, z) - atan2(L2 * sin(q2), L1 + L2 * cos(q2))
return q1, q2
```

`-q2` would be the other solution, with the elbow on the other side.

@do Complete inverse() and run the test: pytest test_inverse.py
@hint Copy the block. It belongs below the docstring of inverse(), indented by four spaces.
@solve do inverse
@key 2 pytest test_inverse.py

## Touch the ball

`touch.py` uses your function. It works out the angles and sends them to the arm. The pink ball hangs at x = 0.45, z = 0.42 above the table.

@do Fill in the gap in touch.py: get q1 and q2 from inverse(). The shoulder is 0.16 above the table! Then run it.
@hint inverse() counts from the shoulder. So z is 0.42 - 0.16.
@solve sub ~/arm/touch.py q1, q2 = 0.0, 0.0  # Use inverse() here. => q1, q2 = inverse(BALL_X, BALL_Z - SHOULDER)
@key 2 python3 touch.py

## Fully stretched

@ask The arm is nearly straight, and you want to move the tip 1 cm further out. What happens to the joints?
- They hardly move
+ They have to turn a lot for this one centimetre
- They jump to elbow down
- Nothing, the arm cannot move in this pose
@why This is a **singularity**. Near it, small steps of the hand need huge speeds in the joints. Planners avoid these places, and so should you: put the work in the middle of the reach, not at its edge.

@recap
- Forward: angles to position. One answer, always
- Inverse: position to angles. Several answers, or none
- Always handle "none"
- Near a stretched arm, small movements get expensive
- tf2 does the forward part, MoveIt the inverse one
@end

# m3

You can bring the hand to a point. But **how** does it get there? Six joints, limits, its own body in the way, and obstacles. This is called motion planning, and the program for it is **MoveIt 2**.

## Start the whole thing

@do Start the arm with MoveIt. Wait until it says: You can start planning now!
@run 1 ros2 launch kit_reach_moveit demo.launch.py

## Plan, then execute

On the right side of the robot view, there is a small version of the panel that you find in RViz. **Plan** only thinks: the orange shadow shows what would happen. **Execute** moves the arm.

@do Choose the goal ready, press Plan, watch the shadow, and press Execute.
@solve do panel
@hint If the panel covers the arm, drag the 3D view to turn it.

## Who does what?

| Program | Its job |
|---|---|
| `move_group` | knows the arm and its surroundings, and searches for a path |
| `arm_controller` | makes the motors follow this path (you know it from {{g2}}) |
| `robot_state_publisher` | tells everybody where each part is |

@ask Plan says "found a way", but Execute fails: "Action client not connected to action server". Where do you look?
- In the planner, the path must be wrong
+ At the controllers: ros2 control list_controllers
- In the URDF
- Nowhere, just try again
@why MoveIt has done its part. It hands the finished path to `arm_controller` as an action. If that controller is not active, nobody takes it.

## The same in Python

Open `reach.py`. The first lines load the settings of this arm: its model, its limits, its controllers. Every MoveIt program begins like this. Then come four steps, always the same:

```py
arm.set_start_state_to_current_state()
arm.set_goal_state(configuration_name='up')
plan = arm.plan()
if plan:
    moveit.execute(plan.trajectory, controllers=[])
```

`up`, `ready` and `home` are names for fixed poses. They are defined in the SRDF, a second file next to the URDF.

@do Add the four steps to reach.py and run it. The arm has to go to up.
@hint They go below the comment, at the same indentation.
@solve do up
@key 2 python3 reach.py

## A point in space

A goal can also be a **pose**: a position, and a direction for the hand. `tool_link` is the point between the fingers.

```py
goal = PoseStamped()
goal.header.frame_id = 'world'
goal.pose.position.x = 0.40
goal.pose.position.y = 0.25
goal.pose.position.z = 0.40
goal.pose.orientation.y = 0.7071  # the hand points forward
goal.pose.orientation.w = 0.7071
arm.set_goal_state(pose_stamped_msg=goal, pose_link='tool_link')
```

@do Change reach.py so that the hand goes to this pose, and run it.
@hint Put the block in place of the line with configuration_name, and keep the other steps.
@solve do pose
@key 2 python3 reach.py
@deep
An orientation without any numbers is `0, 0, 0, 0`, and that is not a direction at all. MoveIt then takes "not turned", and here that means: the hand points up. If your arm twists itself into a knot, look at the orientation first.
@end

## No plan

@do Ask for a point the arm cannot reach: x = 2.0. Run it and read what MoveIt says.
@solve sub ~/reach/reach.py position.x = 0.40 => position.x = 2.0
@key 2 python3 reach.py
@hint Only change position.x.

## Always check

@ask Why does every example say `if plan:` before execute?
- It is only a habit
+ There may be no plan, and then there is no trajectory to execute
- To give the arm time to stop
- Because plan() returns a list
@why `plan()` never raises an error. It answers with an object that is true or false. Out of reach, in collision, no way found: in all these cases your program has to know what to do next.

@recap
- `move_group` plans, `arm_controller` moves
- Start state, goal state, plan, execute
- A goal is a name or a pose with position **and** orientation
- `pose_link` says which part of the arm should get there
- No plan is a normal answer. Handle it
@end

# m4

MoveIt avoids everything it knows about. The sentence has a second half: it knows only what you tell it.

## Crash

There is a shelf in front of the arm. `reach_in.py` first moves the hand above it, and then to a place on the lower floor. The motors run in the background. Nobody has told MoveIt about the shelf.

@do Run reach_in.py and watch.
@run 2 python3 reach_in.py

## Why did it do that?

@ask The plan was "found", and yet the arm hit the shelf. What went wrong?
- The planner has made a mistake
+ In MoveIt's world there is no shelf
- The controller was too fast
- The shelf is in the wrong place
@why The planner did its job perfectly, in an empty world. A real robot fills this gap with a depth camera, or you describe the fixed things yourself. We will do that now.

## Describe the shelf

The shelf consists of boxes. For MoveIt, a box is a `CollisionObject`: a name, a shape, and a place.

```py
o = CollisionObject()
o.header.frame_id = 'world'
o.id = name
o.primitives.append(SolidPrimitive(type=SolidPrimitive.BOX, dimensions=size))
pose = Pose()
pose.position.x, pose.position.y, pose.position.z = center
pose.orientation.w = 1.0
o.primitive_poses.append(pose)
o.operation = CollisionObject.ADD
with moveit.get_planning_scene_monitor().read_write() as scene:
    scene.apply_collision_object(o)
```

`shelf.py` has a list with the name, center and size of each board.

@do Complete add_box() in reach_in.py with this block. Run it: the hand has to get in without touching the shelf.
@hint add_box() is already called for every board. Only its body is missing.
@hint Everything in the block belongs in the function, indented by four spaces.
@solve do box
@key 2 python3 reach_in.py

## Look at MoveIt's world

What the robot sees and what it believes are two different things. In the 3D view, MoveIt's boxes are drawn in green around the real shelf.

@ask In the view, one green box is next to the board that it should cover. What does that mean?
- Nothing, it is only a drawing
+ MoveIt has a wrong idea of the shelf and will bump into the real one
- The board has been moved by the arm
- The camera angle is misleading
@why Always compare the two. A sign mistake or a mixed-up order of x and y is easy to make, and the picture shows it at once.

## A centimetre of caution

No measurement is exact. The shelf is a few millimetres off, the arm bends a little.

@do Make every box 2 cm bigger in each direction, inside add_box(). Run it again.
@hint size is a list of three numbers: [s + 0.02 for s in size]
@solve do padding
@key 2 python3 reach_in.py
@deep
MoveIt can do this for the robot instead of the obstacles: `default_robot_padding` makes each link thicker. Too much of it, and the arm no longer fits through any door. One to three centimetres are common.
@end

## Ask before you move

Before a movement you can ask whether a pose would touch something at all. For one of the two points in `ask.py`, the answer is yes.

```py
with moveit.get_planning_scene_monitor().read_only() as scene:
    state = scene.current_state
    if state.set_from_ik('arm', pose, 'tool_link'):
        print(name, scene.is_state_colliding(state, 'arm', True))
```

@do Run ask.py and find out which point is bad, and what the arm would touch there.
@run 2 python3 ask.py

@recap
- MoveIt avoids only what is in its planning scene
- `CollisionObject`: id, primitives, primitive_poses, ADD or REMOVE
- `read_write()` to change the scene, `read_only()` to ask
- Compare the green boxes with the real things
- A little bigger than real is safer than exact
@end

# m5

Reaching is half the work. Now the arm takes hold of something, and for a moment it has a new part: the thing in its hand.

## A few tools

`arm_tools.py` has everything from the last two levels in one class, so that your program stays short:

| Call | What it does |
|---|---|
| `reach.named('ready')` | goes to a named pose |
| `reach.go(x, y, z, hand='forward')` | plans a way to a point |
| `reach.gripper('open')` | opens or closes the fingers |
| `reach.add_box(...)`, `reach.add_can(...)` | tells MoveIt about things |

All of them return `True` or `False`.

@do Read through arm_tools.py. Then complete the first step in pick.py: open the gripper, and go to 12 cm in front of the can. Run it.
@hint The can stands at x = 0.45, y = 0.15, z = 0.17. 12 cm in front of it means x = 0.33.
@hint reach.gripper('open') and then reach.go(X - 0.12, Y, Z)
@solve do before
@key 2 python3 pick.py

## The last centimetres

The planner may take any way it likes, in a curve, from the side. For the last centimetres that would knock over the can. Here you want a **straight line**. A second planner, Pilz, does that:

```py
line = PlanRequestParameters(moveit, 'pilz_lin')
plan = arm.plan(single_plan_parameters=line)
```

In our tools this is `reach.go(x, y, z, straight=True)`.

@do Add the second step: straight to the can, so that it stands between the fingers.
@hint reach.go(X, Y, Z, straight=True)
@solve do line
@key 2 python3 pick.py

## Take it

Close the gripper now, and MoveIt refuses: the fingers would touch the can. That is right in general, and wrong here. So you first tell MoveIt that the can now belongs to the hand, and that the fingers may touch it:

```py
a = AttachedCollisionObject()
a.link_name = 'hand_link'
a.object.id = 'can'
a.object.operation = CollisionObject.ADD
a.touch_links = ['left_finger_link', 'right_finger_link', 'hand_link']
scene.process_attached_collision_object(a)
```

`reach.attach('can')` does this. From now on, the can is a part of the arm, and MoveIt keeps it away from everything, too.

@do Add the third step: attach the can, close the gripper, and lift the can straight up by 12 cm.
@hint reach.attach('can'), reach.gripper('closed'), reach.go(X, Y, Z + 0.12, straight=True)
@solve do take
@key 2 python3 pick.py

## What the robot believes

@ask You forget attach() and only close the real gripper. What does MoveIt do on the way to the shelf?
- It drops the can
+ It plans as if the hand were empty, and hits the shelf with the can
- It refuses to plan
- It notices the can by its weight
@why MoveIt does not feel anything. In its world the can still stands where it was, and the hand is empty.

## Put it down

@do Finish the job: carry the can to the yellow ring at x = 0.10, y = -0.45, and put it down. Lower it straight, open, detach, and go straight back.
@deep
**Do you really have it?** On a real arm, do not believe it, measure it. The result of the action `GripperCommand` contains the `position` of the fingers, and `stalled`: they were stopped by something. If they closed all the way, there is nothing between them. This check is two lines long and catches most failures. Do it again after lifting.

**Who chooses where to grip?** Here you did: from the front, in the middle. For things that lie around anywhere, a program proposes many hand positions, throws away those that would collide or cannot be reached, and tries the rest in order of how good they look. **MoveIt Task Constructor** is made for this. You describe the job as stages: open, approach, grip, lift, carry, put down, retreat. It searches for a combination in which all of them work, because the best grip is useless if the arm cannot put the thing down with it.

**How hard?** `max_effort` limits the force. Too little, and the thing slips. Too much, and a paper cup is flat. Many robots start low, lift by a centimetre, and grip harder only if something moves.
@end
@hint The ring is on the right side of the arm, so use hand='right'. A can that stands on the table has its middle at z = 0.05.
@hint First to z = 0.17 above the ring, then straight down to 0.05, then gripper('open'), detach('can'), and 12 cm straight back: y = -0.33.
@hint Straight lines need the same hand direction as before: add hand='right' to all of them.
@solve do place
@key 2 python3 pick.py

@recap
- Approach with a normal plan, the last part in a straight line
- Attach first, then close. Open first, then detach
- `touch_links` are the parts that may touch the object
- Lift before you turn, lower before you let go
- Check each step. If one fails, stop
@end

# m6

@report
**The shelf has to be empty by tonight.** Three cans stand on the lower floor: red, green and blue. They belong on the three yellow rings on the table, one can on each. It does not matter which one goes where.

The night shift tried it by hand and gave up: the shelf is narrow, and the cans stand 14 cm apart. Whoever knocks one over has to clean up.

`arm_tools.py` and `shelf.py` are in `~/reach`, and `clear.py` is waiting for you. All positions are in `shelf.py`. The motors run in the background.
@end

## Clear the shelf

@goal All three cans stand upright on the rings
@goal No can was knocked over or dropped
@goal The arm never touched the shelf
@goal MoveIt knows all boards of the shelf
@hint Write a function pick(can) and a function place(ring), test them with one can, and only then loop over all three.
@hint Tell MoveIt about the boards and all three cans before the first movement. Then it stays clear of the neighbours, too.
@hint For each can: open, 14 cm in front of it, straight in, attach, close, lift by 2 cm, straight back out by 16 cm.
@hint The rings are on the left side of the arm: hand='left'. Above the ring at z = 0.17, straight down to 0.05, open, detach, straight back by 12 cm.
@hint If a step returns False, the next one starts from the wrong place. Stop there: if not reach.go(...): raise SystemExit('stuck').
@hint If you want to start again, use Restart in the bar above. It puts the cans back.
@solve do clear
@key 2 python3 clear.py

@debrief
You have built what most pick-and-place robots in the world do all day:

1. **Tell the robot about its world**, a little bigger than it is.
2. **Plan freely** to a point in front of the object.
3. **Move straight** for the last centimetres, and straight back out.
4. **Attach** what you hold, so that it takes part in every collision check.
5. **Check every step.**

What comes next on real robots: a camera that finds the cans by itself, and the *MoveIt Task Constructor*, which tries many combinations of such steps and picks the best. The ideas are the same.
@end
