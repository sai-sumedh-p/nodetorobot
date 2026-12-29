// The cheat sheet. [command, what it does]. Test: tests/cheatsheet.mjs. PDF: docs/sheet/make.mjs
/** A whole program, tested as well: my_pkg/my_pkg/talker.py */
export const PROGRAM = `import rclpy
from rclpy.node import Node
from geometry_msgs.msg import Twist

class Talker(Node):
    def __init__(self):
        super().__init__('talker')
        self.pub = self.create_publisher(
            Twist, '/turtle1/cmd_vel', 10)
        self.create_timer(0.1, self.tick)

    def tick(self):
        msg = Twist()
        msg.linear.x = 1.0
        msg.angular.z = 0.5
        self.pub.publish(msg)

def main():
    rclpy.init()
    rclpy.spin(Talker())`;
export const PAGES = [
  {
    title: 'ROS 2 commands: every day',
    program: [
      'A program that drives the turtle',
      'Write this into ~/ros2_ws/src/my_pkg/my_pkg/talker.py. Then build, source and run.',
    ],
    parts: [
      [
        'Move around in Linux',
        [
          ['pwd', 'where am I?'],
          ['ls -la', 'show everything in this folder'],
          ['mkdir -p ~/ros2_ws/src', 'make a folder, and those above it'],
          ['cd ~/ros2_ws', 'go to a folder. cd .. goes up'],
          ['touch notes.txt', 'make an empty file'],
          ['nano notes.txt', 'edit. Ctrl+O saves, Ctrl+X leaves'],
          ['cat notes.txt', 'print a file'],
          ['cp notes.txt copy.txt', 'copy'],
          ['mv copy.txt old.txt', 'rename or move'],
          ['rm old.txt', 'delete. There is no way back'],
          ['grep -rn "talker" ~/ros2_ws/src', 'find words in all files'],
          ['chmod +x run.sh', 'allow a file to be started'],
        ],
      ],
      [
        'A new package, step by step',
        [
          [
            'source /opt/ros/lyrical/setup.bash',
            'tell the terminal where ROS 2 is. Use the name of your version',
          ],
          ['cd ~/ros2_ws/src', 'packages belong into src'],
          [
            'ros2 pkg create --build-type ament_python --node-name talker my_pkg',
            'new Python package with a first program',
          ],
          ['ros2 pkg create --build-type ament_cmake --node-name driver my_cpp', 'the same for C++'],
          ['cd ~/ros2_ws', 'build always from here, not from src'],
          ['rosdep install --from-paths src --ignore-src -y', 'install what the packages need'],
          ['colcon build', 'build everything'],
          ['colcon build --packages-select my_pkg', 'build one package'],
          ['colcon build --symlink-install', 'Python changes work without a new build'],
          ['source install/setup.bash', 'make your packages visible. In every new terminal'],
          ['ros2 run my_pkg talker', 'start your program'],
        ],
        "One more Python program? Add a line to entry_points in setup.py, build, and source again:\n'listener = my_pkg.listener:main',",
      ],
      [
        'Start programs',
        [
          ['ros2 run turtlesim turtlesim_node', 'one program: package, then program'],
          ['ros2 run turtlesim turtle_teleop_key', 'drive with the arrow keys'],
          ['ros2 pkg executables turtlesim', 'which programs are in a package?'],
          ['ros2 pkg list', 'all packages'],
          ['ros2 launch turtlesim multisim.launch.py', 'many programs at once: package, then launch file'],
          ['ros2 launch turtlesim multisim.launch.py --show-args', 'which settings does it take?'],
        ],
      ],
      [
        'Nodes',
        [
          ['ros2 node list', 'which programs are running?'],
          ['ros2 node info /turtlesim', 'what does it send, receive and offer?'],
        ],
      ],
      [
        'Topics',
        [
          ['ros2 topic list -t', 'all topics, with their types'],
          ['ros2 topic echo /turtle1/pose', 'print the messages. Ctrl+C stops'],
          ['ros2 topic echo /turtle1/pose --once', 'print one message'],
          ['ros2 topic info /turtle1/cmd_vel', 'how many send, how many listen?'],
          ['ros2 topic info /turtle1/cmd_vel --verbose', 'who exactly, and with which QoS'],
          ['ros2 topic hz /turtle1/pose', 'messages per second'],
          ['ros2 topic type /turtle1/cmd_vel', 'the message type'],
          [
            'ros2 topic pub --once /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}}"',
            'send one message: forward',
          ],
          [
            'ros2 topic pub --rate 10 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 1.0}, angular: {z: 1.0}}"',
            'send ten a second: a circle',
          ],
        ],
      ],
    ],
  },
  {
    title: 'ROS 2 commands: the next step',
    parts: [
      [
        'Message types',
        [
          ['ros2 interface show geometry_msgs/msg/Twist', 'which fields does it have?'],
          ['ros2 interface list', 'every message, service and action type'],
          ['ros2 interface package std_msgs', 'the types of one package'],
        ],
      ],
      [
        'Services: ask and get an answer',
        [
          ['ros2 service list -t', 'all services, with their types'],
          ['ros2 service type /spawn', 'the type of one service'],
          ['ros2 interface show turtlesim_msgs/srv/Spawn', 'first the question, then the answer'],
          [
            'ros2 service call /spawn turtlesim_msgs/srv/Spawn "{x: 2.0, y: 2.0, theta: 0.0, name: \'rosa\'}"',
            'a second turtle',
          ],
          ['ros2 service call /clear std_srvs/srv/Empty', 'a service without a question'],
        ],
      ],
      [
        'Actions: long jobs',
        [
          ['ros2 action list -t', 'all actions, with their types'],
          ['ros2 action info /turtle1/rotate_absolute', 'who offers it, who uses it?'],
          [
            'ros2 action send_goal /turtle1/rotate_absolute turtlesim_msgs/action/RotateAbsolute "{theta: 1.57}" --feedback',
            'start a job and follow it. Ctrl+C cancels',
          ],
        ],
      ],
      [
        'Parameters: settings of a node',
        [
          ['ros2 param list', 'the settings of all nodes'],
          ['ros2 param get /turtlesim background_r', 'read one'],
          ['ros2 param set /turtlesim background_r 200', 'change it while the node runs'],
          ['ros2 param dump /turtlesim > sim.yaml', 'save all in a file'],
          ['ros2 param load /turtlesim sim.yaml', 'load them again. Messages about "read-only" are normal'],
        ],
      ],
      [
        'Other names and settings at the start',
        [
          ['ros2 run turtlesim turtlesim_node --ros-args -r __ns:=/blue', 'put it into a namespace'],
          [
            'ros2 run turtlesim turtle_teleop_key --ros-args -r turtle1/cmd_vel:=/cmd_vel',
            'rename a topic: old:=new',
          ],
          ['ros2 run turtlesim turtlesim_node --ros-args -p background_r:=120', 'set one parameter'],
          ['ros2 run turtlesim turtlesim_node --ros-args --params-file sim.yaml', 'set many from a file'],
        ],
      ],
      [
        'Recordings',
        [
          [
            'ros2 bag record -o drive --topics /turtle1/cmd_vel',
            'record into the folder drive. Ctrl+C ends it',
          ],
          ['ros2 bag info drive', 'what is inside?'],
          ['ros2 bag play drive', 'send it all again'],
        ],
      ],
      [
        'Frames and robot models',
        [
          ['ros2 run tf2_ros tf2_echo odom base_link', 'where is one frame inside another?'],
          ['ros2 run tf2_tools view_frames', 'draw the tree of all frames'],
          ['check_urdf robot.urdf', 'find mistakes in a robot model'],
          ['xacro robot.urdf.xacro > robot.urdf', 'turn a Xacro file into URDF'],
        ],
      ],
      [
        'Look for the fault',
        [
          ['ros2 doctor', 'check the setup'],
          ['ros2 daemon stop', 'old nodes are still listed? Clears the memory'],
          ['echo $ROS_DOMAIN_ID', 'which channel am I on? Nothing means 0'],
          ['export ROS_DOMAIN_ID=42', 'a channel of your own, 0 to 101. Same number: same group'],
          ['colcon test --packages-select my_pkg', 'run the tests of a package'],
          ['colcon test-result --verbose', 'what failed?'],
        ],
      ],
    ],
    faults: [
      [
        'Package not found',
        'You did not source this terminal: `source install/setup.bash`. Or the build failed.',
      ],
      [
        'No executable found',
        'Python: the line in `entry_points` is missing. C++: `install(TARGETS ...)` is missing. Build again.',
      ],
      ['The old program still runs', 'Build again. Stop the old one with Ctrl+C first.'],
      [
        'The robot does not move',
        '`ros2 topic info` on the topic. Subscription count 0 means: the names differ.',
      ],
      [
        'echo shows nothing',
        '`ros2 topic info --verbose`. Reliable asked, best effort sent: they never connect.',
      ],
      ['I see the nodes of others', 'Everybody has the same ROS_DOMAIN_ID. Take a number of your own.'],
    ],
  },
];
