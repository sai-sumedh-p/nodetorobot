// The tutor of the programs that people write themselves. It looks at the work in the order in
// which the work is done, and names the first thing that is missing: the package, the file, the line
// in setup.py, the build, the start, the name of the topic. Every sentence says what to do next.
import { decode } from './errors.js';

const PY = 'lib/python3.14/site-packages';

export const base = (p) => p.split('/').pop();
export const up = (p) => p.split('/').slice(0, -1).join('/');
export const packageOf = (s, pkg) => {
  const f = s.fs
    .files(s.fs.home)
    .find((p) => p.endsWith(`/${pkg}/package.xml`) && !/\/(install|build)\//.test(p));
  if (!f) return null;
  const dir = up(f);
  return { dir, ws: dir.includes('/src/') ? dir.split('/src/')[0] : up(dir), xml: s.fs.read(f) };
};
export const built = (s, pkg, exe) => {
  const k = packageOf(s, pkg);
  return !!k && s.fs.isFile(`${k.ws}/install/${pkg}/lib/${pkg}/${exe}`);
};
export const running = (s, pkg, exe) =>
  [...s.sys.procs.values()].find((p) => p.pkg === pkg && p.exe === exe && p.alive);
export const nodeOf = (s, pkg, exe) => {
  const p = running(s, pkg, exe);
  return p ? [...p.nodes].find((n) => !n.hidden) || null : null;
};
export const py = (s, fq) => s.python(fq);
export const T = (p, s) => p.replace(s.fs.home, '~');

/** Is this package built with CMake? */
export const inCpp = (s, pkg) => /<build_type>\s*ament_cmake/.test(packageOf(s, pkg)?.xml || '');

// The tutor. It goes the way that the work goes, and stops at the first gap.
// cpp: the task asks for C++. both: the learner may choose between Python and C++.
export function gap(s, pkg, exes, { cpp = false, both = false, ws: want = '~/ros2_ws' } = {}) {
  const { fs } = s;
  const k = packageOf(s, pkg);
  if (!k) {
    if (!fs.isDir(want.replace('~', fs.home)) && !fs.files(fs.home).some((p) => /\/package\.xml$/.test(p)))
      return `There is no workspace yet. Make one with \`mkdir -p ${want}/src\`, and go into it with \`cd ${want}/src\`.`;
    return `There is no package called \`${pkg}\` yet. Go to \`${want}/src\` and run \`ros2 pkg create ${pkg} --build-type ${cpp ? 'ament_cmake' : 'ament_python'}\`.`;
  }
  const { dir, ws } = k;
  const show = T(dir, s);
  if (both && inCpp(s, pkg) && !fs.files(dir).some((p) => /\.py$/.test(p) && !/launch/.test(p)))
    return cppGap(s, k, pkg, exes);
  if (!cpp && /<build_type>ament_cmake/.test(k.xml))
    return `\`${pkg}\` is a package for C++, because \`--build-type ament_python\` was missing. Delete it with \`rm -r ${show}\` and make it again.`;
  if (cpp) return buildGap(s, k, pkg, null);
  const setup = fs.isFile(`${dir}/setup.py`) ? fs.read(`${dir}/setup.py`).replace(/#.*$/gm, '') : '';
  const mine = fs.files(`${dir}/${pkg}`).filter((p) => p.endsWith('.py') && base(p) !== '__init__.py');
  for (const exe of exes) {
    const m = new RegExp(`['"]\\s*${exe}\\s*=\\s*([\\w.]+)\\s*:\\s*(\\w+)\\s*['"]`).exec(setup);
    const lost =
      !mine.some((p) => base(p) === `${exe}.py`) &&
      fs.files(`${ws}`).find((p) => base(p) === `${exe}.py` && !/\/(install|build|log|test)\//.test(p));
    if (lost)
      return `\`${T(lost, s)}\` is in the wrong folder. Programs belong in the inner one: \`${show}/${pkg}/\`.`;
    if (!m) {
      return mine.some((p) => base(p) === `${exe}.py`)
        ? `\`setup.py\` does not know \`${exe}\` yet. Add the line \`'${exe} = ${pkg}.${exe}:main',\` to the list \`console_scripts\`.`
        : `The program \`${exe}\` is not written yet. Make the file \`${show}/${pkg}/${exe}.py\`.`;
    }
    if (/['"][ \t]*\n\s*['"][\w-]+\s*=/.test(setup.slice(setup.indexOf('console_scripts'))))
      return 'In `console_scripts` a comma is missing at the end of a line. Python then joins two lines into one.';
    const file = `${dir}/${m[1].replaceAll('.', '/')}.py`;
    if (!fs.isFile(file))
      return `\`setup.py\` says that \`${exe}\` is in \`${m[1].replaceAll('.', '/')}.py\`, but there is no such file.${mine.length ? ` There is: ${mine.map((p) => `\`${base(p)}\``).join(', ')}.` : ''}`;
    if (!new RegExp(`^def ${m[2]}\\(`, 'm').test(fs.read(file)))
      return `\`${base(file)}\` has no function \`${m[2]}()\`, but \`setup.py\` wants to start it.`;
    const b = buildGap(s, k, pkg, exe, file);
    if (b) return b;
  }
  return null;
}
/** The same way for programs in C++: the file, CMakeLists.txt, the build. */
function cppGap(s, k, pkg, exes) {
  const { fs } = s;
  const { dir, ws } = k;
  const show = T(dir, s);
  const src = fs.files(dir).filter((p) => /\.(cpp|cc|cxx)$/.test(p));
  const cm = fs.isFile(`${dir}/CMakeLists.txt`) ? fs.read(`${dir}/CMakeLists.txt`).replace(/#.*$/gm, '') : '';
  // Whoever writes loops in CMake knows what they do. Then only the build counts.
  const loops = /\b(foreach|function|macro)\s*\(/.test(cm);
  for (const exe of exes) {
    const made = new RegExp(`add_executable\\s*\\(\\s*${exe}\\s+([^)]*)\\)`).exec(cm);
    const files = made ? made[1].trim().split(/\s+/) : [`src/${exe}.cpp`];
    if (!made && !loops)
      return src.some((p) => base(p) === `${exe}.cpp`)
        ? `\`CMakeLists.txt\` does not know \`${exe}\` yet. Above \`ament_package()\`, it needs three commands: \`add_executable(${exe} src/${exe}.cpp)\`, then \`target_link_libraries(${exe} PUBLIC rclcpp::rclcpp)\` with every package that the program uses, and \`install(TARGETS ${exe} DESTINATION lib/\${PROJECT_NAME})\`.`
        : `The program \`${exe}\` is not written yet. In C++, make the file \`${show}/src/${exe}.cpp\`.${src.length ? '' : ` If you want to write it in Python, delete the package with \`rm -r ${show}\`, and make it again with \`--build-type ament_python\`.`}`;
    const lost = files.find((f) => !fs.isFile(`${dir}/${f}`) && !f.includes('$'));
    if (made && lost)
      return `\`CMakeLists.txt\` says that \`${exe}\` is made from \`${lost}\`, but there is no such file.${src.length ? ` There is: ${src.map((p) => `\`${p.slice(dir.length + 1)}\``).join(', ')}.` : ''}`;
    if (!loops && !new RegExp(`install\\s*\\(\\s*TARGETS\\b[^)]*\\b${exe}\\b`).test(cm))
      return `\`CMakeLists.txt\` builds \`${exe}\`, but does not install it, and \`ros2 run\` only finds what is installed: \`install(TARGETS ${exe} DESTINATION lib/\${PROJECT_NAME})\`.`;
    const b = buildGap(s, k, pkg, exe);
    if (b) return b;
    const then = fs.node(`${ws}/install/${pkg}/lib/${pkg}/${exe}`).t;
    const late = files.find((f) => fs.isFile(`${dir}/${f}`) && fs.node(`${dir}/${f}`).t > then);
    if (late)
      return `You have changed \`${base(late)}\` since the last build. Build again, and start the program again.`;
  }
  return null;
}
/** What the tutor says about Python, for people who write C++. */
const CPP = [
  [/`self\.declare_parameter\('(\w+)', ([^`]*)\)`/g, '`declare_parameter("$1", $2)`'],
  [/`self\.(create_publisher|create_subscription)\(\.\.\.\)`/g, '`$1<...>(...)`'],
  [/`self\.create_service\((\w+), '([^']+)', self\.\w+\)`/g, '`create_service<$1>("$2", ...)`'],
  [/, with `Trigger` from `std_srvs\.srv`/g, ', with the type `std_srvs::srv::Trigger`'],
  [/`self\.get_logger\(\)\.info\(\.\.\.\)`/g, '`RCLCPP_INFO(get_logger(), ...)`'],
  [/`msg\.header\.stamp = self\.get_clock\(\)\.now\(\)\.to_msg\(\)`/g, '`msg.header.stamp = now()`'],
  [
    /A node is made by `super\(\)\.__init__\('(\w+)'\)`, or by `rclpy\.create_node\('\w+'\)`/g,
    'A class for a node builds on `rclcpp::Node`, and its constructor says `Node("$1")`',
  ],
  [
    /The name is set in `super\(\)\.__init__\(\.\.\.\)`/g,
    'The name is set where the constructor says `Node("...")`',
  ],
  [
    /`ActionServer\(self, (\w+), '([^']+)', self\.\w+\)`/g,
    '`rclcpp_action::create_server<$1>(this, "$2", ...)`',
  ],
  [
    /a `goal_callback` that returns `GoalResponse\.REJECT`/g,
    'a function for new goals that returns `rclcpp_action::GoalResponse::REJECT`',
  ],
  [
    /It needs a `cancel_callback` that returns `CancelResponse\.ACCEPT`\. .*$/g,
    'The function for cancelling has to return `rclcpp_action::CancelResponse::ACCEPT`. The work needs a thread of its own, so that the node can listen while it goes on.',
  ],
  [/`goal\.is_cancel_requested`/g, '`goal->is_canceling()`'],
  [/`goal\.canceled\(\)`/g, '`goal->canceled(result)`'],
  [
    /Use `qos_profile_sensor_data` for the subscription/g,
    'Use `rclcpp::SensorDataQoS()` for the subscription',
  ],
  [
    /`QoSProfile\(depth=1, durability=DurabilityPolicy\.TRANSIENT_LOCAL\)`/g,
    '`rclcpp::QoS(1).transient_local()`',
  ],
  [/The subscription needs `TRANSIENT_LOCAL`, too/g, 'The subscription needs `transient_local()`, too'],
  [/remember it in `self\.status`/g, 'remember it in a member of your class'],
  [/`rclpy\.(\w+)\(([^`]*)\)`/g, '`rclcpp::$1($2)`'],
  [/in `__init__`/g, 'in the constructor'],
  [/although your programs import/g, 'although your programs include'],
];
/** Has the learner written C++ in this home folder? */
const writesCpp = (s) =>
  s.fs.files(s.fs.home).some((p) => /\.(cpp|cc|cxx)$/.test(p) && !/\/(install|build|log)\//.test(p));
export const inTheirLanguage = (s, text) =>
  text && writesCpp(s) ? CPP.reduce((t, [a, b]) => t.replace(a, b), text) : text;

export function buildGap(s, { dir, ws }, pkg, exe, file) {
  const { fs } = s;
  const log = [...s.log].sort((a, b) => a.t - b.t);
  // Only the build itself counts, also if more commands were typed in the same line.
  const last = log.flatMap((e) => (e.progs || []).filter((r) => /^colcon build\b/.test(r.line))).at(-1);
  if (last && last.code > 0) {
    const d = decode(last.out.slice(-3000));
    return `The last \`colcon build\` stopped with an error. Read it from the top.${d ? ` ${d.why}` : ''}`;
  }
  if (exe ? !fs.isFile(`${ws}/install/${pkg}/lib/${pkg}/${exe}`) : !fs.isDir(`${ws}/install/${pkg}`))
    return fs.isDir(`${ws}/src/install`)
      ? `You have built inside \`src\`. Delete the three folders there with \`cd ${T(ws, s)}/src && rm -r build install log\`. Then go up with \`cd ${T(ws, s)}\` and build again.`
      : `The package is not built, or not since your last change. Go to \`${T(ws, s)}\` and run \`colcon build\`.`;
  if (!file) return null;
  const copy = `${ws}/install/${pkg}/${PY}/${file.slice(dir.length + 1)}`;
  return fs.isFile(copy) && fs.read(copy) !== fs.read(file)
    ? `You have changed \`${base(file)}\` since the last build. Build again, and start the program again.`
    : null;
}
// Is the program running, and does the node have the right name?
export function alive(s, pkg, exe, name = exe) {
  const p = running(s, pkg, exe);
  const k = packageOf(s, pkg);
  if (!p) {
    const r = [...s.log]
      .filter((e) => new RegExp(`ros2 run ${pkg} ${exe}\\b`).test(e.line))
      .sort((a, b) => a.t - b.t)
      .at(-1);
    if (!r)
      return `\`${exe}\` does not run yet. In a terminal: \`source ${T(k?.ws || `${s.fs.home}/ros2_ws`, s)}/install/setup.bash\`, then \`ros2 run ${pkg} ${exe}\`.`;
    if (r.code > 0 && r.code !== 130) {
      const d = decode(r.out.slice(-3000));
      const lines = r.out
        .replace(/\x1b\[[0-9;]*m/g, '')
        .trim()
        .split('\n')
        .filter((x) => !/^\[ros2run\]/.test(x));
      // Some errors go on for several lines. The first of them has the name. In C++, the name and the reason are on two lines.
      const thrown = /throwing an instance of '([^']+)'(?:\s+what\(\):\s+(.*))?/.exec(r.out);
      const l = thrown
        ? `${thrown[1]}: ${thrown[2] || ''}`
        : lines.findLast((x) => /^[\w.]*(Error|Exception)\b/.test(x)) || lines.at(-1) || '';
      return `\`${exe}\` has stopped with an error: \`${l.slice(0, 140).replaceAll('`', "'")}\`.${d ? ` ${d.why}` : ''}`;
    }
    return r.code === 0
      ? `\`${exe}\` ended at once. Does \`main()\` call \`rclpy.spin(...)\`? Without it, a node has nothing to wait for.`
      : `\`${exe}\` is not running any more. Start it again with \`ros2 run ${pkg} ${exe}\`.`;
  }
  // Files carry the time of the day, programs the time since the start.
  const began = p.started + s.sys.sched.wallMs - s.now;
  const site = `${k.ws}/install/${pkg}/${PY}/${pkg}`;
  const bin = `${k.ws}/install/${pkg}/lib/${pkg}/${exe}`;
  if (
    s.fs.isDir(site)
      ? s.fs.files(site).some((f) => s.fs.node(f).t > began + 50)
      : s.fs.isFile(bin) && s.fs.node(bin).t > began + 50
  )
    return `\`${exe}\` still runs as it was before the last build. Stop it with Ctrl+C and start it again.`;
  const n = nodeOf(s, pkg, exe);
  return !n
    ? `\`${exe}\` runs, but it has made no node. A node is made by \`super().__init__('${name}')\`, or by \`rclpy.create_node('${name}')\`.`
    : n.fq !== `/${name}`
      ? `Your node is called \`${n.fq}\`. The task asks for \`/${name}\`. The name is set in \`super().__init__(...)\`.`
      : null;
}
// Which topics a node really uses, for a name that is spelled wrong.
export const wrongTopic = (s, fq, topic, kind) => {
  const n = s.node(fq);
  if (!n) return null;
  const l = [...n[kind]].filter((e) => !/^\/(rosout|parameter_events)$/.test(e.topic));
  if (l.some((e) => e.topic === topic)) return null;
  const word =
    kind === 'pubs'
      ? ['sends to', 'publisher', 'create_publisher']
      : ['listens to', 'subscription', 'create_subscription'];
  return l.length
    ? `\`${fq}\` ${word[0]} \`${l[0].topic}\`. The task asks for \`${topic}\`.`
    : `\`${fq}\` has no ${word[1]} yet: \`self.${word[2]}(...)\` belongs in \`__init__\`.`;
};

/** The first of these that has something to say. */
export const first = (...l) => {
  for (const f of l) {
    const x = typeof f === 'function' ? f() : f;
    if (x) return x;
  }
  return null;
};
