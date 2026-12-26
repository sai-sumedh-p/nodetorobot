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

// The tutor. It goes the way that the work goes, and stops at the first gap.
export function gap(s, pkg, exes, { cpp = false, ws: want = '~/ros2_ws' } = {}) {
  const { fs } = s;
  const k = packageOf(s, pkg);
  if (!k) {
    if (!fs.isDir(want.replace('~', fs.home)) && !fs.files(fs.home).some((p) => /\/package\.xml$/.test(p)))
      return `There is no workspace yet. Make one with \`mkdir -p ${want}/src\`, and go into it with \`cd ${want}/src\`.`;
    return `There is no package called \`${pkg}\` yet. Go to \`${want}/src\` and run \`ros2 pkg create ${pkg} --build-type ${cpp ? 'ament_cmake' : 'ament_python'}\`.`;
  }
  const { dir, ws } = k;
  const show = T(dir, s);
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
      // Some errors go on for several lines. The first of them has the name.
      const l = lines.findLast((x) => /^[\w.]*(Error|Exception)\b/.test(x)) || lines.at(-1) || '';
      return `\`${exe}\` has stopped with an error: \`${l.slice(0, 140).replaceAll('`', "'")}\`.${d ? ` ${d.why}` : ''}`;
    }
    return r.code === 0
      ? `\`${exe}\` ended at once. Does \`main()\` call \`rclpy.spin(...)\`? Without it, a node has nothing to wait for.`
      : `\`${exe}\` is not running any more. Start it again with \`ros2 run ${pkg} ${exe}\`.`;
  }
  // Files carry the time of the day, programs the time since the start.
  const began = p.started + s.sys.sched.wallMs - s.now;
  const site = `${k.ws}/install/${pkg}/${PY}/${pkg}`;
  if (s.fs.isDir(site) && s.fs.files(site).some((f) => s.fs.node(f).t > began + 50))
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
