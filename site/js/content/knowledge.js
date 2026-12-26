// A test of knowledge in two forms. Each line has two questions about the same
// thing, one for form a and one for form b. Somebody answers one form before
// learning and the other one after it. The first answer is the right one; the
// page shows them in another order.
export const PAIRS = [
  {
    about: 'What nodes and topics are',
    a: [
      'Two programs on a robot exchange messages through `/scan`. What is `/scan`?',
      ['A topic', 'A node', 'A package', 'A service'],
      'A named channel for messages is a topic.',
    ],
    b: [
      '`camera_driver` is running on a robot and sends pictures. What is such a running program called in ROS 2?',
      ['A node', 'A topic', 'A workspace', 'A message'],
      'A program that runs and talks to others is a node.',
    ],
  },
  {
    about: 'Look at what is running',
    a: [
      'Which command shows all topics that exist right now?',
      ['`ros2 topic list`', '`ros2 topic show`', '`ros2 list topics`', '`ros2 node topics`'],
      'First the thing, then what to do with it: `ros2 topic list`.',
    ],
    b: [
      'Which command shows all nodes that run right now?',
      ['`ros2 node list`', '`ros2 node show`', '`ros2 list nodes`', '`ros2 topic nodes`'],
      'First the thing, then what to do with it: `ros2 node list`.',
    ],
  },
  {
    about: 'Look at messages',
    a: [
      'You want to see the messages that arrive on `/odom`. What do you type?',
      ['`ros2 topic echo /odom`', '`ros2 topic info /odom`', '`ros2 node info /odom`', '`cat /odom`'],
      '`echo` prints the messages. `info` only counts who sends and who listens.',
    ],
    b: [
      'You want to know how many messages per second arrive on `/scan`. What do you type?',
      [
        '`ros2 topic hz /scan`',
        '`ros2 topic info /scan`',
        '`ros2 topic echo /scan`',
        '`ros2 topic rate /scan`',
      ],
      '`hz` measures the rate.',
    ],
  },
  {
    about: 'Movement commands',
    a: [
      'A robot on two wheels gets a `Twist` and should drive straight forward. Which field is not zero?',
      ['`linear.x`', '`linear.z`', '`angular.x`', '`angular.z`'],
      '`x` points forward, and `linear` is for driving straight.',
    ],
    b: [
      'A robot on two wheels gets a `Twist` and should turn to the left on the spot. Which field is not zero?',
      [
        '`angular.z`, more than zero',
        '`angular.z`, less than zero',
        '`linear.y`, more than zero',
        '`angular.x`, more than zero',
      ],
      'Turning is around the axis that points up, `z`, and left is positive.',
    ],
  },
  {
    about: 'When to use a service',
    a: [
      '"Switch the light on, and tell me if it worked." What do you use for that?',
      ['A service', 'A topic', 'An action', 'A parameter file'],
      'One question and one quick answer: a service.',
    ],
    b: [
      '"Set the counter back to zero, and tell me what it was before." What do you use for that?',
      ['A service', 'A topic', 'An action', 'A launch file'],
      'One question and one quick answer: a service.',
    ],
  },
  {
    about: 'When to use an action',
    a: [
      '"Drive to the next room." It takes a minute, you want to see how far it is, and you may want to stop it. What do you use?',
      ['An action', 'A service', 'A topic', 'A parameter'],
      'It takes time, reports on the way and can be cancelled: an action.',
    ],
    b: [
      '"Fold this towel." The arm needs two minutes, you want to see how far it is, and you may want to stop it. What do you use?',
      ['An action', 'A service', 'A topic', 'A parameter'],
      'It takes time, reports on the way and can be cancelled: an action.',
    ],
  },
  {
    about: 'Parameters',
    a: [
      'The node `/driver` has the parameter `speed` with the value 0.5. `ros2 param set /driver speed 1` is refused. Why?',
      [
        '`1` is a whole number, and this parameter is a decimal number',
        'Parameters cannot be changed while the node runs',
        '1 is too fast',
        'The name of the node must be written without a slash',
      ],
      'Types are strict. Write `1.0`.',
    ],
    b: [
      'A settings file begins with `driver:` and below it `ros_parameters:`. The node ignores all of it. Why?',
      [
        'It has to be `ros__parameters`, with two underscores',
        'Settings files must be written in XML',
        'The file must have the name of the node',
        'Parameters can only be set with `ros2 param set`',
      ],
      'Two underscores. With one, ROS says nothing and uses the normal values.',
    ],
  },
  {
    about: 'Quality of service',
    a: [
      'A lidar sends its scans with *best effort*. Your node subscribes with *reliable*. What happens?',
      [
        'Your node gets no message',
        'Your node gets every message, only later',
        'Some messages get lost',
        'The lidar changes to reliable',
      ],
      'The listener asks for more than the sender offers, so they do not connect.',
    ],
    b: [
      'A node publishes a map once, with the normal settings. You start RViz a minute later. What do you see?',
      [
        'No map, because old messages are not kept',
        'The map, because ROS keeps the last message of every topic',
        'The map, but only half of it',
        'An error message',
      ],
      'Only with *transient local* does the sender keep its last message for those who come later.',
    ],
  },
  {
    about: 'Building a workspace',
    a: [
      "You have built the workspace without an error. In a new terminal, `ros2 run my_pkg talker` says: Package 'my_pkg' not found. What is missing?",
      [
        '`source install/setup.bash` in this terminal',
        '`sudo` in front of the command',
        '`ros2 pkg create`',
        'A restart of the computer',
      ],
      'Every terminal has to be told where your packages are.',
    ],
    b: [
      'Your packages are in `~/ros2_ws/src`. In which folder do you run `colcon build`?',
      ['In `~/ros2_ws`', 'In `~/ros2_ws/src`', 'In the folder of the package', 'In `~/ros2_ws/install`'],
      'Always in the top folder of the workspace.',
    ],
  },
  {
    about: 'Making a program known',
    a: [
      '`ros2 run my_pkg talker` says: No executable found. The file `talker.py` is in the package. What is most likely missing?',
      [
        'A line in `console_scripts` in `setup.py`, and then a new build',
        'A line in `package.xml`',
        'The ending `.py` in the command',
        'A publisher in the program',
      ],
      '`console_scripts` connects the name of the program with a function.',
    ],
    b: [
      "`setup.py` has the line `'listener = my_pkg.hear:main'`. What does it mean?",
      [
        'The program `listener` starts the function `main()` in the file `hear.py`',
        'The program `main` starts the file `listener.py`',
        'The node must be called `hear`',
        '`hear.py` is a package of its own',
      ],
      'On the left is the name for `ros2 run`, on the right are the file and the function.',
    ],
  },
  {
    about: 'Publisher and subscriber in Python',
    a: [
      "What belongs in the gap?\n```py\nself.pub = self.____(String, 'chatter', 10)\n```",
      ['`create_publisher`', '`new_publisher`', '`advertise`', '`publish`'],
      'The node makes the publisher once. After that you call `self.pub.publish(msg)`.',
    ],
    b: [
      "What belongs in the gap?\n```py\nself.____(String, 'chatter', self.on_text, 10)\n```",
      ['`create_subscription`', '`create_subscriber`', '`subscribe`', '`listen`'],
      'The method is called `create_subscription`, and it gets the function that is called for every message.',
    ],
  },
  {
    about: 'spin and callbacks',
    a: [
      'A program makes a node with a timer. It starts and ends at once, without an error. What is missing in `main()`?',
      ['`rclpy.spin(node)`', '`node.start()`', '`time.sleep(1)`', '`rclpy.run()`'],
      'Without `spin()` nobody waits for the timer, and the program reaches its end.',
    ],
    b: [
      '`self.create_timer(0.5, self.tick())` stops with an error. What is wrong?',
      [
        'The brackets after `self.tick`',
        '0.5 is not a whole number',
        '`tick` is a reserved name',
        'A timer needs a topic',
      ],
      'You hand over the function itself. With brackets you call it right away.',
    ],
  },
  {
    about: 'Launch files',
    a: [
      'What must the function in a Python launch file be called?',
      ['`generate_launch_description`', '`main`', '`launch`', '`start_nodes`'],
      '`ros2 launch` looks for exactly this name.',
    ],
    b: [
      'Your package has the file `launch/start.launch.py`. After the build, `ros2 launch` does not find it. What is missing?',
      [
        'A line for the folder `launch` in `data_files` in `setup.py`',
        'The function `main()` in the launch file',
        'A line in `console_scripts`',
        'The file must be in `src`',
      ],
      'Launch files have to be installed, and `data_files` does that.',
    ],
  },
  {
    about: 'Robot models',
    a: [
      'What connects two links in a URDF?',
      ['A joint', 'A topic', 'A frame', 'A material'],
      'Links are the parts, joints connect them.',
    ],
    b: [
      'Which type of joint does a wheel have, if it can turn without end?',
      ['`continuous`', '`revolute`', '`fixed`', '`prismatic`'],
      '`revolute` has two limits, `continuous` has none.',
    ],
  },
  {
    about: 'Finding a fault',
    a: [
      'The robot stands still. `ros2 topic info /cmd_vel` says: Publisher count: 1, Subscription count: 0. What do you look for?',
      [
        'The program that should listen: it does not run, or it uses another name',
        'A wrong number in the message',
        'A faster rate of sending',
        'An error in the keyboard program',
      ],
      'Commands are sent, but nobody receives them.',
    ],
    b: [
      'A robot twitches and stops, again and again. `ros2 topic info /cmd_vel` says: Publisher count: 2. What is the reason?',
      [
        'Two programs send different commands, and the robot obeys the last one',
        'The battery is empty',
        'The topic has the wrong type',
        'Two robots are on the same network',
      ],
      'ROS has no priorities between publishers. One of the two probably sends zeros.',
    ],
  },
];
export const FORMS = ['a', 'b'];
// The same question always shows its answers in the same mixed order.
export const orderOf = (q) => {
  let s = 7;
  for (const c of q[0]) s = (s * 31 + c.charCodeAt(0)) % 9973;
  const l = q[1].map((_, i) => i);
  for (let i = l.length - 1; i > 0; i--) {
    s = (s * 137 + 29) % 9973;
    const k = s % (i + 1);
    [l[i], l[k]] = [l[k], l[i]];
  }
  return l;
};
