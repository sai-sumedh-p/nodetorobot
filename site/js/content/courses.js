// Ready-made courses for teachers. Each one can be taken as it is or changed.
export const COURSES = [
  {
    id: 'lesson',
    name: 'One lesson',
    time: '40 minutes',
    who: 'For a class that has never heard of ROS. No programming needed.',
    course: {
      title: 'Our first robot programs',
      by: '',
      text: 'In this lesson you start two programs that talk to each other, listen to what they say, and drive a turtle around. You need a browser and nothing else.',
      parts: [
        {
          title: 'The idea (5 minutes, together)',
          text: 'What does a robot have to do at the same time? See, drive, listen, stop. In ROS 2, each of these jobs is a small program of its own, called a node. Nodes talk by sending messages to topics, like people in a group chat.',
          items: [],
        },
        {
          title: 'Start two nodes (10 minutes)',
          text: 'Work in pairs: one types, the other reads aloud what the page says. Then swap.',
          items: ['a1'],
        },
        {
          title: 'Who talks to whom? (15 minutes)',
          text: 'Keep the graph open. When you are done, draw it on paper: circles are nodes, arrows are topics.',
          items: ['a2', 'a3'],
        },
        {
          title: 'Drive the turtle with a message (8 minutes)',
          text: 'Who makes the nicest circle? If you are fast, go on with your own ideas in the simulator.',
          items: ['a4', 'sandbox'],
        },
        {
          title: 'Say it in one sentence (2 minutes, together)',
          text: 'What is a node? What is a topic? Why is it good that the keyboard and the turtle are two programs, and not one?',
          items: ['concepts/nodes', 'concepts/topics'],
        },
      ],
    },
  },
  {
    id: 'pilot',
    name: 'A test with a group',
    time: '90 minutes',
    who: 'For finding out how well this site works: with classmates, a club or a class. It has fifteen questions before and after, and ends with a questionnaire and a report.',
    course: {
      title: 'Help to test NodeToRobot',
      by: '',
      text: 'You are not being tested, the website is. Say aloud what you think while you work. If you are stuck for more than three minutes, use the hint, then write down where it was. Something looks wrong? The button “Report” at the top right sends us a message.',
      parts: [
        {
          title: 'What do you know now? (7 minutes)',
          text: 'Fifteen questions. If you do not know something, say so and do not guess. Nobody expects you to know it.',
          items: ['exam/before'],
        },
        {
          title: 'Warm up (10 minutes)',
          text: 'Never used a terminal? Do this one. If you know the Linux terminal well, skip it.',
          items: ['l1'],
        },
        {
          title: 'Nodes and topics (30 minutes)',
          text: 'Alone, at your own pace.',
          items: ['a1', 'a2', 'a3', 'a4'],
        },
        {
          title: 'The robot ignores you (12 minutes)',
          text: 'Something is wrong, and nobody tells you what. Use what you have just learned.',
          items: ['a6'],
        },
        {
          title: 'Two more broken robots (13 minutes)',
          text: 'Everybody gets the same two. It does not matter if you do not manage both.',
          items: ['drill-names-21', 'drill-rival-21'],
        },
        {
          title: 'And what do you know now? (6 minutes)',
          text: 'Fifteen other questions about the same things.',
          items: ['exam/after'],
        },
        {
          title: 'How was it? (10 minutes)',
          text: 'Answer the questions. Then save your report, with your number instead of your name, and hand in the file.',
          items: ['survey', 'progress'],
        },
      ],
    },
  },
  // Two halves with the same four robots each. Group A has the picture of the messages in the
  // first half, group B in the second one. So everybody is compared with themselves.
  ...[
    ['a', 'with', 'without', '', 'p'],
    ['b', 'without', 'with', 'p', ''],
  ].map(([group, first, second, p, q]) => ({
    id: `study-${group}`,
    name: `A study, group ${group.toUpperCase()}`,
    time: '110 minutes',
    who: `For research: does it help to see the messages? The first half is done ${first} the picture, the second ${second} it. Put people into group A or group B at random, half and half.`,
    course: {
      title: `Finding faults (group ${group.toUpperCase()})`,
      by: '',
      text: 'You are not being tested, the website is. Work alone. For each robot you have eight minutes. If the time is over, go on with the next one. Do not use the solution.',
      parts: [
        {
          title: 'What do you know now? (7 minutes)',
          text: 'Fifteen questions. If you do not know something, say so and do not guess.',
          items: ['exam/before'],
        },
        {
          title: 'Get to know the tools (20 minutes)',
          text: 'Start two programs, listen to a message, and look at the picture in the tab Graph.',
          items: ['a1', 'a2', 'a3'],
        },
        {
          title: `First half: four robots ${first} the picture (32 minutes)`,
          text: 'Eight minutes for each. Write down the time if you do not find the fault.',
          items: ['names', 'missing', 'rival', 'promise'].map((k) => `drill-${k}-41${p}`),
        },
        {
          title: `Second half: four robots ${second} the picture (32 minutes)`,
          text: 'The same rules.',
          items: ['promise', 'rival', 'missing', 'names'].map((k) => `drill-${k}-42${q}`),
        },
        {
          title: 'And what do you know now? (7 minutes)',
          text: 'Fifteen other questions about the same things.',
          items: ['exam/after'],
        },
        {
          title: 'How was it? (10 minutes)',
          text: 'Answer the questions. Then save your report, with your number instead of your name, and hand in the file.',
          items: ['survey', 'progress'],
        },
      ],
    },
  })),
  {
    id: 'exam',
    name: 'Before a lab exam',
    time: 'about 14 hours',
    who: 'For students with a practical exam in ROS 2. It has the programs that are asked again and again, and the questions of the viva.',
    course: {
      title: 'Ready for the lab exam',
      by: '',
      text: 'First understand it, then write it from an empty file, then say it aloud. If you have a date for your exam, the page "Practise for a lab exam" makes a plan for every day.',
      parts: [
        { title: 'What do you know now?', text: '', items: ['exam/before'] },
        {
          title: 'How programs talk',
          text: '',
          items: ['a1', 'a2', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4', 'exam-commands'],
        },
        {
          title: 'Your own package',
          text: 'Learn the shape of each program by heart, then write it.',
          items: [
            'c1',
            'c2',
            'c3',
            'exam/code/talker',
            'exam/code/listener',
            'exam-talker',
            'exam/code/circle',
            'exam-circle',
          ],
        },
        {
          title: 'Services and launch files',
          text: '',
          items: [
            'c5',
            'exam/code/add_server',
            'exam/code/add_client',
            'exam-adder',
            'c6',
            'exam/code/twins',
            'exam-launch',
          ],
        },
        {
          title: 'The harder ones',
          text: '',
          items: [
            'c4',
            'exam-square',
            'd4',
            'exam-base',
            'exam-interface',
            'exam/code/fibonacci_server',
            'exam-fibonacci',
          ],
        },
        {
          title: 'The viva, and the last evening',
          text: 'Say every answer aloud before you look.',
          items: ['exam/viva', 'exam/sheet', 'exam/after'],
        },
      ],
    },
  },
  {
    id: 'club',
    name: 'Before you touch the robot',
    time: 'about 5 hours, at home',
    who: 'For robotics clubs and labs with many new members. They learn the basics by themselves, and send you a report. Then your time with the real robot goes to the robot.',
    course: {
      title: 'Before you touch the robot',
      by: '',
      text: 'Welcome to the team! Our robot runs ROS 2. Do these levels at home, before you work on it. You need a browser and nothing else. Nothing can break here, so try everything.',
      parts: [
        {
          title: 'The terminal',
          text: 'You work on a robot through a terminal, without a mouse. If you know Linux well, skip this part.',
          items: ['l1', 'l2', 'l4', 'l6'],
        },
        {
          title: 'Look into a running robot',
          text: 'Which programs run, what do they say, and why does nothing arrive?',
          items: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'],
        },
        {
          title: 'Questions, settings and recordings',
          text: '',
          items: ['b1', 'b2', 'b4'],
        },
        {
          title: 'Your own package',
          text: 'Most time is lost with packages that are not found. Here you learn why, once and for all.',
          items: ['c1', 'c2', 'c3', 'c6', 'drill-source-3', 'drill-stale-4'],
        },
        {
          title: 'Show that you are ready',
          text: 'Find the fault in a robot, look into a system that you do not know, and write a node from a page of text.',
          items: ['drill-names-7', 'exercise-inspect-7', 'exercise-decide-7'],
        },
        {
          title: 'Send us your report',
          text: 'Save your report with your name, and send us the file. After that, you get the robot.',
          items: ['progress'],
        },
      ],
    },
  },
  {
    id: 'weekend',
    name: 'A weekend workshop',
    time: 'two days, 5 hours each',
    who: 'For people who know a little Python. At the end, everybody has a robot that drives by itself.',
    course: {
      title: 'Robots in a weekend',
      by: '',
      text: 'On Saturday you learn how the programs of a robot talk, and you write your own. On Sunday your robot learns to see and to find its way.',
      parts: [
        {
          title: 'Saturday morning: nodes and topics',
          text: '',
          items: ['concepts/ros2', 'a1', 'a2', 'a3', 'a4', 'a5'],
        },
        {
          title: 'Saturday noon: repair a robot',
          text: 'In pairs. The robot is broken, and nobody tells you why.',
          items: ['a6', 'drill-names'],
        },
        {
          title: 'Saturday afternoon: your own nodes',
          text: '',
          items: ['b1', 'b2', 'c1', 'c2', 'c3', 'c4'],
        },
        { title: 'Sunday morning: the robot sees', text: '', items: ['concepts/frames', 'd1', 'f1', 'f2'] },
        { title: 'Sunday noon: maps and goals', text: '', items: ['f3', 'f4'] },
        {
          title: 'Sunday afternoon: a little competition',
          text: 'Everybody gets the same task. The best result at four o’clock wins.',
          items: ['challenge-stop', 'challenge-race'],
        },
      ],
    },
  },
  {
    id: 'semester',
    name: 'A semester',
    time: '12 weeks, 90 minutes each',
    who: 'For a university or technical school. Students need a little programming in any language.',
    course: {
      title: 'Robot programming with ROS 2',
      by: '',
      text: 'Every week has explanations to read beforehand, levels to do in class, and something to practise at home.',
      parts: [
        {
          title: 'Week 1: the terminal',
          text: 'Read beforehand: what ROS 2 is.',
          items: ['concepts/ros2', 'l1', 'l2', 'l3', 'l4', 'l5', 'l6'],
        },
        {
          title: 'Week 2: nodes and topics',
          text: '',
          items: ['concepts/nodes', 'concepts/topics', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6'],
        },
        {
          title: 'Week 3: services, parameters, actions',
          text: '',
          items: ['concepts/choosing', 'b1', 'b2', 'b3', 'b4', 'b5', 'drill-limit'],
        },
        {
          title: 'Week 4: your own nodes',
          text: '',
          items: ['concepts/callbacks', 'concepts/workspaces', 'c1', 'c2', 'c3', 'c4', 'l7'],
        },
        {
          title: 'Week 5: interfaces and launch files',
          text: '',
          items: ['concepts/launch', 'c5', 'c6', 'c7'],
        },
        {
          title: 'Week 6: where things are',
          text: '',
          items: ['concepts/frames', 'concepts/urdf', 'd1', 'd2', 'd3', 'd4', 'd5'],
        },
        {
          title: 'Week 7: when no message arrives',
          text: 'The first test: everybody repairs a robot against the clock.',
          items: ['concepts/qos', 'e1', 'e2', 'e3', 'e4', 'e6', 'drill-promise', 'drill-asleep'],
        },
        { title: 'Week 8: maps', text: '', items: ['concepts/lidar', 'concepts/slam', 'f1', 'f2', 'f3'] },
        {
          title: 'Week 9: navigation',
          text: '',
          items: ['concepts/navigation', 'f4', 'f5', 'f6', 'drill-door'],
        },
        {
          title: 'Week 10: motors and arms',
          text: '',
          items: ['concepts/control', 'g1', 'g2', 'g3', 'concepts/moveit'],
        },
        {
          title: 'Week 11: on a real robot',
          text: '',
          items: ['concepts/testing', 'concepts/security', 'h1', 'h2', 'h3', 'tools/container'],
        },
        {
          title: 'Week 12: the final robot',
          text: 'The last level is the exam. The challenges are for the ambitious. And if you want to go on with a project of your own, there are ideas for it.',
          items: ['h4', 'challenge-courier', 'challenge-explore', 'concepts/ideas', 'concepts/project'],
        },
      ],
    },
  },
  {
    id: 'fast',
    name: 'The fast way',
    time: 'about 6 hours',
    who: 'For people who know Linux and Python and need ROS 2 at work next week.',
    course: {
      title: 'ROS 2 for people in a hurry',
      by: '',
      text: 'Only what you need to read other people’s code and to write your own.',
      parts: [
        {
          title: 'How it fits together',
          text: '',
          items: ['concepts/ros2', 'a2', 'a3', 'a5', 'concepts/choosing', 'b2', 'b3'],
        },
        { title: 'Write nodes', text: '', items: ['c1', 'c2', 'c3', 'c5', 'c6'] },
        {
          title: 'What goes wrong in practice',
          text: '',
          items: ['concepts/qos', 'e1', 'e2', 'e3', 'concepts/debugging', 'drill-domain', 'drill-clocks'],
        },
        { title: 'Frames and navigation', text: '', items: ['d1', 'd3', 'f3', 'f4', 'f5'] },
        { title: 'Take it to your computer', text: '', items: ['tools/container', 'h1', 'h2'] },
      ],
    },
  },
  {
    id: 'ros1',
    name: 'From ROS 1 to ROS 2',
    time: 'about 4 hours',
    who: 'For people who have used ROS 1 and want to know what is different.',
    course: {
      title: 'Coming from ROS 1',
      by: '',
      text: 'Nodes, topics, services and tf are still here. This is what has changed.',
      parts: [
        {
          title: 'No more roscore',
          text: 'Nodes find each other by themselves. That is comfortable, until two robots share a network.',
          items: ['concepts/discovery', 'concepts/middleware', 'concepts/robot-network', 'drill-domain'],
        },
        {
          title: 'Quality of service',
          text: 'The most common reason why no message arrives.',
          items: ['concepts/qos', 'e1', 'e2', 'tools/qos'],
        },
        {
          title: 'colcon, packages and launch files',
          text: 'catkin is gone. Launch files can be Python, XML or YAML.',
          items: ['concepts/workspaces', 'c1', 'c6'],
        },
        {
          title: 'New ideas',
          text: '',
          items: [
            'concepts/parameters',
            'b3',
            'concepts/lifecycle',
            'e4',
            'concepts/composition',
            'e5',
            'concepts/executors',
            'e3',
          ],
        },
        { title: 'C++', text: '', items: ['x2', 'x3', 'x5'] },
        {
          title: 'Security and moving over',
          text: '',
          items: ['concepts/security', 'h2', 'concepts/versions'],
        },
      ],
    },
  },
  {
    id: 'ready',
    name: 'Ready for the interview',
    time: 'about 5 hours',
    who: 'For people who want to prove what they can do: to an employer, a team or themselves.',
    course: {
      title: 'Show what you can do',
      by: '',
      text: 'Broken robots and open tasks, from many areas. Afterwards, save your report on the progress page.',
      parts: [
        {
          title: 'Find the fault, against the clock',
          text: '',
          items: [
            'a6',
            'b5',
            'drill-rival',
            'drill-type',
            'drill-promise',
            'drill-twist',
            'drill-clocks',
            'drill-claim',
            'e6',
          ],
        },
        {
          title: 'Questions that are often asked',
          text: 'Read them until you can explain them to somebody else.',
          items: [
            'concepts/choosing',
            'concepts/qos',
            'concepts/executors',
            'concepts/frames',
            'concepts/lifecycle',
            'concepts/realtime',
            'concepts/navigation',
          ],
        },
        {
          title: 'Open tasks with a score',
          text: 'Choose two. A gold medal says more than a certificate.',
          items: [
            'challenge-estimate',
            'challenge-chaos',
            'challenge-courier',
            'challenge-formation',
            'challenge-radio',
          ],
        },
      ],
    },
  },
];
