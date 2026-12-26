// What people ask about the simulator. It stands below the recipes on the page, and in the text that
// search engines read.
import { MEASURED } from './measured.js';

const { commands, odd } = MEASURED;
export const SIM_FAQ = [
  [
    'Can I run ROS 2 in a browser?',
    'Not the original: it is made for Ubuntu and for robots. This page runs a simulation of ROS 2 that was written for the browser. The commands, message types, QoS rules and error messages are those of ROS 2 Lyrical. Your Python runs in real CPython, and your C++ goes through a real compiler.',
  ],
  [
    'Is this the real ROS 2, or is it simulated?',
    `It is simulated. So we gave the same ${commands} commands to this page and to the real ROS 2, and compared the answers line by line. ${commands - odd.length} of them are the same. [How it was checked](#about/checked)`,
  ],
  [
    'How do I practise ROS 2 on Windows without dual booting?',
    'Open this page. There is nothing to install. When you need the original, WSL gives you an Ubuntu inside of Windows, without a second partition. [Seven ways without Ubuntu](/guides/ros2-without-ubuntu)',
  ],
  [
    'Does it work on a Mac, on a Chromebook, or on a computer at school?',
    'Yes, in an up-to-date Chrome, Edge, Firefox or Safari. You need no administrator, because nothing is installed. C++ needs at least Chrome or Edge 137, Firefox 153 or Safari 27.',
  ],
  [
    'What can it not do?',
    'It does not reach your hardware, and it does not install packages from the internet. Maps, navigation and robot arms are simplified. What you write here also runs on a robot, and you can download your packages as a project for the real ROS 2.',
  ],
  ['Does it cost anything?', 'No. There is no payment, no advertising, and you need no account.'],
];
