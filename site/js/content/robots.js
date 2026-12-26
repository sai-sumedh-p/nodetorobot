// Real robots for the tools. They are not part of this site: when somebody
// chooses one, the browser reads it from the project of its makers on GitHub.
const GH = 'https://github.com/';
// short, note: the words under its picture. names: how the model calls itself, to
// recognise a file that came without its shapes. stance: how its joints are at first, if zero is not possible.
export const ROBOTS = [
  {
    id: 'so101',
    short: 'SO-101',
    note: 'arm of LeRobot',
    name: 'SO-101, the arm of LeRobot',
    link: `${GH}TheRobotStudio/SO-ARM100/blob/HEAD/Simulation/SO101/so101_new_calib.urdf`,
    mb: 16,
    names: /^so101_/,
  },
  {
    id: 'burger',
    short: 'TurtleBot3',
    note: 'small mobile robot',
    name: 'TurtleBot3 Burger',
    link: `${GH}ROBOTIS-GIT/turtlebot3/blob/HEAD/turtlebot3_description/urdf/turtlebot3_burger.urdf`,
    mb: 8,
    names: /^turtlebot3_/,
  },
  {
    id: 'turtlebot4',
    short: 'TurtleBot 4',
    note: 'mobile robot',
    name: 'TurtleBot 4',
    link: `${GH}turtlebot/turtlebot4/blob/HEAD/turtlebot4_description/urdf/standard/turtlebot4.urdf.xacro`,
    more: [`${GH}iRobotEducation/create3_sim`],
    mb: 25,
  },
  {
    id: 'ur5e',
    short: 'UR5e',
    note: 'Universal Robots',
    name: 'Universal Robots UR5e',
    link: `${GH}UniversalRobots/Universal_Robots_ROS2_Description/blob/HEAD/urdf/ur.urdf.xacro`,
    args: 'name:=ur ur_type:=ur5e',
    mb: 10,
    names: /^ur$/,
  },
  {
    id: 'fr3',
    short: 'Franka FR3',
    note: '7 joints and a gripper',
    name: 'Franka FR3',
    link: `${GH}frankarobotics/franka_description/blob/HEAD/robots/fr3/fr3.urdf.xacro`,
    mb: 27,
    names: /^fr3/,
  },
  {
    id: 'gen3',
    short: 'Kinova Gen3',
    note: '7 joints',
    name: 'Kinova Gen3',
    link: `${GH}Kinovarobotics/ros2_kortex/blob/HEAD/kortex_description/robots/gen3.xacro`,
    args: 'name:=gen3 arm:=gen3 dof:=7 vision:=false gripper:=""',
    mb: 5,
    names: /^gen3/,
  },
  {
    id: 'go2',
    short: 'Unitree Go2',
    note: 'robot dog',
    name: 'Unitree Go2, a robot dog',
    link: `${GH}unitreerobotics/unitree_ros/blob/HEAD/robots/go2_description/urdf/go2_description.urdf`,
    mb: 26,
    names: /^go2/,
    stance: { thigh: 0.8, calf: -1.6 },
  },
];

// The same for the physics lab, from the collection of the makers of MuJoCo.
const MM = `${GH}google-deepmind/mujoco_menagerie/blob/HEAD/`;
export const PHYSICAL = [
  {
    id: 'panda',
    short: 'Franka Panda',
    note: '7 joints and a gripper',
    link: `${MM}franka_emika_panda/scene.xml`,
    mb: 34,
  },
  {
    id: 'go2',
    short: 'Unitree Go2',
    note: 'robot dog, 12 motors',
    link: `${MM}unitree_go2/scene.xml`,
    mb: 28,
  },
  { id: 'shadow', short: 'Shadow Hand', note: '24 joints', link: `${MM}shadow_hand/scene_right.xml`, mb: 3 },
  { id: 'wx250s', short: 'WidowX 250', note: 'small arm', link: `${MM}trossen_wx250s/scene.xml`, mb: 1 },
  {
    id: 'crazyflie',
    short: 'Crazyflie 2',
    note: 'tiny drone',
    link: `${MM}bitcraze_crazyflie_2/scene.xml`,
    mb: 1,
  },
  {
    id: 'so101',
    short: 'SO-101 alone',
    note: 'the arm of LeRobot',
    link: `${MM}robotstudio_so101/scene.xml`,
    mb: 17,
  },
];
