// Keep this small. The class picker only needs the titles and routes.
export const sheets = [
  ['linux', 'Linux terminal', 'l2'],
  ['daily', 'Everyday ROS 2 commands', 'a3'],
  ['workspace', 'Workspace, package and colcon', 'c1'],
  ['python', 'Python publisher and subscriber', 'c2'],
  ['cpp', 'C++ publisher and subscriber', 'x2'],
  ['services', 'Services, actions and a custom .srv', 'c5'],
  ['launch', 'Launch files and parameters', 'c6'],
  ['qos', 'Quality of service', 'e1'],
  ['tf', 'TF and URDF', 'd4'],
  ['errors', 'It does not work', 'a6'],
  ['all', 'All commands', 'a1'],
].map(([id, title, level], i) => ({ id, title, level, number: String(i + 1).padStart(2, '0') }));
export const pdfName = (id) => 'ros2-' + id + '.pdf';
export const sheetItems = () =>
  sheets.map(({ id, title }) => {
    const key = 'cheatsheet/' + id;
    return {
      id: key,
      k: 'concept',
      kind: 'Read',
      title: 'Cheat sheet · ' + title,
      href: '#' + key,
      words: ('cheat sheets ' + title + ' ' + id).toLowerCase(),
    };
  });
