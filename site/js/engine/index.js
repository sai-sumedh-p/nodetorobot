// Puts a complete simulated ROS 2 computer together.
import { Machine, PREFIX } from './machine.js';
import { installPackages } from './packages.js';
import { ros2 } from './ros2cli.js';
import { bagFromPython } from './cli2.js';
import { colcon } from './colcon.js';
import { complete } from './complete.js';

export const extensions = []; // robot simulation and others add themselves here

export function createMachine(opts = {}) {
  const sys = new Machine(opts);
  sys.bin.ros2 = { ros: true, run: ros2 };
  sys.bin.colcon = { run: colcon };
  sys.completers.push(complete);
  sys.answers = { rosbag: bagFromPython };
  installPackages(sys);
  for (const f of ['setup.bash', 'local_setup.bash'])
    sys.fs.put(`${PREFIX}/${f}`, '# Adds this ROS 2 installation to the environment of the current shell.\n');
  for (const ext of extensions) ext(sys);
  sys.fs.put(
    '/home/kit/.bashrc',
    opts.sourced === false
      ? '# ~/.bashrc runs every time a new terminal opens.\n'
      : `# ~/.bashrc runs every time a new terminal opens.\nsource ${PREFIX}/setup.bash\n`,
  );
  sys.fs.defaultStartup = sys.fs.read(sys.fs.home + '/.bashrc');
  return sys;
}

export { PREFIX };
