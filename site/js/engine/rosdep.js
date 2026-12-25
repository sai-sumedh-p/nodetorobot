// rosdep: reads what the packages below a folder need (package.xml), translates the names into packages
// of Ubuntu, and lets apt install what is missing. The names come from the official list, see
// rosdepdb.js. It never looks into the code, and neither does the real one.
import { NONE, OTHER, PIP, ROS, SAME } from './rosdepdb.js';
import { kid, kids, parseXml } from './xml.js';

const words = (t) => new Set(t.split(' '));
const pairs = (t) => new Map(t.split(';').map((x) => x.split('=')));
const names = { ros: words(ROS), same: words(SAME), none: words(NONE), other: pairs(OTHER), pip: pairs(PIP) };
/** What is on a computer with ROS 2 Desktop, besides the packages that the lab can run. */
const DESKTOP =
  /^(ament_|rosidl|launch|rcl|rcutils|rcpputils|rmw|rti_|ros2|rosbag2|ros_|rosgraph|rpyutils|rqt|rviz|tf2|urdf|xacro|sros2|std_|sensor_msgs|geometry_msgs|nav_msgs|shape_msgs|stereo_msgs|trajectory_msgs|visualization_msgs|diagnostic_msgs|actionlib_msgs|action_|builtin_|composition|lifecycle|demo_|example|cv_bridge|image_|class_loader|pluginlib|message_filters|interactive_markers|laser_geometry|kdl_parser|orocos|eigen3|angles|resource_retriever|turtlesim|teleop_twist|tlsf|unique_id|yaml_cpp|spdlog|domain|keyboard|libyaml|mimick|osrf|performance|point_cloud|pendulum|python_|dummy_|intra|joy|logging|robot_state|joint_state|quality|topic_|console_bridge|cyclonedds|fast|foonathan|iceoryx|gmock|gtest|google|uncrustify|depthimage|pcl_|gz_)/;
const THERE = new Set(
  'build-essential cmake git curl pkg-config libeigen3-dev libopencv-dev python3-opencv python3-numpy python3-yaml python3-pytest python3-setuptools python3-packaging python3-psutil python3-matplotlib python3-pil python3-lxml python3-empy python3-lark python3-docutils python3-colcon-common-extensions python3-rosdep python3-argcomplete python3-pygments python3-netifaces python3-pygraphviz python3-pydot python3-catkin-pkg-modules python3-rospkg-modules python3-dev python3 libyaml-cpp-dev libtinyxml2-dev liborocos-kdl-dev libassimp-dev libbullet-dev libboost-all-dev libboost-dev libcurl4-openssl-dev libssl-dev libasio-dev libspdlog-dev libfmt-dev qtbase5-dev libxml2-utils'.split(
    ' ',
  ),
);
const DEPS = [
  'depend',
  'build_depend',
  'buildtool_depend',
  'build_export_depend',
  'buildtool_export_depend',
  'exec_depend',
  'run_depend',
  'test_depend',
  'doc_depend',
];

/** What rosdep prints below such a message: where it has looked. */
const WHERE = (key) =>
  `\n\trosdep key : ${key}\n\tOS name    : ubuntu\n\tOS version : resolute\n\tData:\n<no data>`;
/** [installer, packages], or a text that says why not. */
function resolve(key) {
  if (names.ros.has(key)) return ['apt', [`ros-lyrical-${key.replace(/_/g, '-')}`]];
  if (names.same.has(key)) return ['apt', [key]];
  if (names.other.has(key)) return ['apt', names.other.get(key).split(' ')];
  if (names.pip.has(key)) return ['pip', names.pip.get(key).split(' ')];
  if (names.none.has(key)) return `No definition of [${key}] for OS version [resolute]${WHERE(key)}`;
  return `Cannot locate rosdep definition for [${key}]${WHERE(key)}`;
}
/** The packages below some folders: [{ name, keys }]. */
function find(p, paths) {
  const out = [];
  for (const from of paths)
    p.fs.walk(p.fs.abs(from, p.cwd), (path, n) => {
      if (!n.c) return true;
      if (['COLCON_IGNORE', 'AMENT_IGNORE', 'CATKIN_IGNORE'].some((f) => p.fs.exists(`${path}/${f}`)))
        return false;
      if (!p.fs.isFile(`${path}/package.xml`)) return true;
      try {
        const x = parseXml(p.fs.read(`${path}/package.xml`));
        const keys = DEPS.flatMap((t) => kids(x, t).map((k) => k.text.trim())).filter(Boolean);
        out.push({ name: kid(x, 'name')?.text.trim(), keys: [...new Set(keys)] });
      } catch {
        /* a broken package.xml is a matter for colcon */
      }
      return false;
    });
  return out;
}
/** Is this package of Ubuntu on the computer? miss(name) knows those that the lab can install. */
function installed(p, name, miss) {
  const known = miss(name);
  if (known !== null) return !known;
  const ros = /^ros-lyrical-(.+)$/.exec(name)?.[1].replace(/-/g, '_');
  return ros ? p.sys.pkgs.has(ros) || DESKTOP.test(ros) : THERE.has(name);
}

const USAGE = `Usage: rosdep [options] <command> <args>

Commands:

rosdep check <stacks-and-packages>...
  check if the dependencies of package(s) have been met.

rosdep install <stacks-and-packages>...
  download and install the dependencies of a given package or packages.

rosdep keys <stacks-and-packages>...
  list the rosdep keys that the packages depend on.

rosdep resolve <rosdeps>
  resolve <rosdeps> to system dependencies

rosdep update
  update the local rosdep database based on the rosdep sources.
`;
const SOURCES = 'https://raw.githubusercontent.com/ros/rosdistro/master';

/** run(argv) starts a program and waits for it. */
export async function rosdep(p, { miss, run, root }) {
  const o = { from: [], skip: new Set() };
  const args = [];
  const a = p.argv.slice(1);
  for (let i = 0; i < a.length; i++) {
    const [flag, value] = a[i].startsWith('--') ? a[i].split(/=(.*)/s) : [a[i]];
    const list = () => {
      const l = value !== undefined ? [value] : [];
      while (value === undefined && a[i + 1] && !a[i + 1].startsWith('-')) l.push(a[++i]);
      return l;
    };
    if (flag === '--from-paths') o.from.push(...list());
    else if (flag === '--skip-keys') list().forEach((x) => x.split(/\s+/).forEach((k) => o.skip.add(k)));
    else if (flag === '--rosdistro' || flag === '--os') list();
    else if (flag === '--ignore-src' || flag === '-i') o.src = true;
    else if (flag === '--default-yes') o.yes = true;
    else if (flag === '--simulate') o.dry = true;
    else if (flag === '--reinstall') o.again = true;
    else if (flag === '--version') o.version = true;
    else if (flag === '--help') o.help = true;
    else if (/^-[a-z]+$/.test(flag)) {
      for (const c of flag.slice(1))
        if (c === 'y') o.yes = true;
        else if (c === 'r') o.robust = true;
        else if (c === 's') o.dry = true;
        else if (c === 'i') o.src = true;
        else if (c === 'a') o.all = true;
        else if (c === 'h') o.help = true;
        else if (!/[vnq]/.test(c)) {
          p.err(`${USAGE}\nrosdep: error: no such option: -${c}\n`);
          return 2;
        }
    } else if (flag.startsWith('-')) {
      p.err(`${USAGE}\nrosdep: error: no such option: ${flag}\n`);
      return 2;
    } else args.push(flag);
  }
  if (o.version) {
    p.line('0.27.0');
    return 0;
  }
  if (o.help) {
    p.line(USAGE);
    return 0;
  }
  const verb = args.shift();
  if (!verb) {
    p.err(`${USAGE}\nrosdep: error: Please enter a command\n`);
    return 2;
  }
  await p.sleep(350);
  if (verb === 'update') {
    p.line('reading in sources list data from /etc/ros/rosdep/sources.list.d');
    for (const f of ['base', 'python', 'ruby']) {
      await p.sleep(120);
      p.line(`Hit ${SOURCES}/rosdep/${f}.yaml`);
    }
    p.line(`Query rosdistro index ${SOURCES}/index-v4.yaml`);
    for (const d of ['humble', 'jazzy', 'kilted', 'lyrical', 'rolling']) p.line(`Add distro "${d}"`);
    p.line('updated cache in /home/kit/.ros/rosdep/sources.cache');
    return 0;
  }
  if (verb === 'init') {
    if (!root) {
      p.err(
        'ERROR: cannot create /etc/ros/rosdep/sources.list.d:\n\t[Errno 13] Permission denied\nPerhaps you need to run "sudo rosdep init" instead\n',
      );
      return 1;
    }
    p.err(
      'ERROR: default sources list file already exists:\n\t/etc/ros/rosdep/sources.list.d/20-default.list\nPlease delete if you wish to re-initialize\n',
    );
    return 1;
  }
  if (verb === 'resolve') {
    let bad = 0;
    for (const key of args) {
      const r = resolve(key);
      if (args.length > 1) p.line(`#ROSDEP[${key}]`);
      if (typeof r === 'string') {
        p.err(names.none.has(key) ? `ERROR: ${r}\n` : `ERROR: no rosdep rule for '${key}'\n`);
        bad = 1;
      } else p.line(`#${r[0]}\n${r[1].join(' ')}`);
    }
    return bad;
  }
  if (!['check', 'install', 'keys'].includes(verb)) {
    p.err(`${USAGE}\nrosdep: error: Unsupported command ${verb}.\n`);
    return 2;
  }

  // ---- everything about packages ----
  if (!o.from.length && !args.length) {
    p.err(`${USAGE}\nrosdep: error: no packages or stacks specified\n`);
    return 2;
  }
  for (const f of o.from)
    if (!p.fs.exists(p.fs.abs(f, p.cwd))) {
      p.err(`given path '${f}' does not exist\n`);
      return 1;
    }
  let all = find(p, o.from);
  if (args.length) {
    const near = find(p, ['.']);
    for (const n of args) {
      const x = near.find((y) => y.name === n);
      if (x) all.push(x);
      else if (names.ros.has(n)) all.push({ name: n, keys: [] });
      else {
        p.err(
          `ERROR: Rosdep cannot find all required resources to answer your query\nMissing resource ${n}\nROS path [0]=/opt/ros/lyrical/share\n`,
        );
        return 1;
      }
    }
  }
  const inSrc = new Set(all.map((x) => x.name));
  if (o.src) for (const n of p.sys.listPackages(p.env, p.fs)) if (!p.sys.pkgs.has(n)) inSrc.add(n);
  all = all.map((x) => ({
    ...x,
    keys: x.keys.filter((k) => !o.skip.has(k) && !(o.src && inSrc.has(k))),
  }));
  if (verb === 'keys') {
    [...new Set(all.flatMap((x) => x.keys))].sort().forEach((k) => p.line(k));
    return 0;
  }
  const errors = new Map();
  const wanted = { apt: [], pip: [] };
  for (const x of all)
    for (const k of x.keys) {
      const r = resolve(k);
      if (typeof r === 'string') errors.set(x.name, r);
      else for (const n of r[1]) if (!wanted[r[0]].includes(n)) wanted[r[0]].push(n);
    }
  const need = {
    apt: wanted.apt.filter((n) => o.again || !installed(p, n, miss)),
    pip: wanted.pip,
  };
  const lacking = Object.entries(need).flatMap(([how, l]) => l.map((n) => [how, n]));
  if (verb === 'check') {
    if (lacking.length) {
      p.line('System dependencies have not been satisfied:');
      lacking.forEach(([how, n]) => p.line(`${how}\t${n}`));
    } else p.line('All system dependencies have been satisfied');
    for (const [n, e] of errors) p.err(`ERROR[${n}]: ${e}\n`);
    return lacking.length ? 1 : 0;
  }
  if (errors.size) {
    p.err(
      `ERROR: the following packages/stacks could not have their rosdep keys resolved\nto system dependencies:\n${[...errors].map(([n, e]) => `${n}: ${e}`).join('\n')}\n`,
    );
    if (!o.robust) return 1;
    p.line('Continuing to install resolvable dependencies...');
  }
  if (o.dry) {
    if (lacking.length)
      p.line(
        `#[apt] Installation commands:\n${need.apt.map((n) => `  sudo -H apt-get install ${o.yes ? '-y ' : ''}${n}`).join('\n')}`,
      );
    return 0;
  }
  const failed = [];
  for (const n of need.apt) {
    const cmd = ['sudo', '-H', 'apt-get', 'install', ...(o.yes ? ['-y'] : []), n];
    p.line(`executing command [${cmd.join(' ')}]`);
    if (await run(['sudo', ...cmd.slice(2)])) failed.push(`apt: command [${cmd.join(' ')}] failed`);
  }
  for (const n of need.pip) failed.push(`pip: ${n}: this lab cannot download packages of Python`);
  if (failed.length) {
    p.err(`ERROR: the following rosdeps failed to install\n${failed.map((x) => `  ${x}`).join('\n')}\n`);
    return 1;
  }
  p.line('#All required rosdeps installed successfully');
  return 0;
}
