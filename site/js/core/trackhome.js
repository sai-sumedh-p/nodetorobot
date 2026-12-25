// A whole track for your own computer: a container with the real ROS 2, the
// files that the levels start with, our solutions, and a sheet with everything
// to do once more. Levels that use Kit, the robot of the website, are marked.
import { createMachine } from '../engine/index.js';
import '../sim/index.js';
import { code, goalOf, titleOf } from '../content/levels.js';
import { TRACKS, trackNo } from '../content/tracks.js';
import { around } from '../data/project.js';
import { workFiles } from './report.js';
import { Session } from './session.js';

// What to do on the real system where the website has robots of its own. The
// commands are from the official pages and packages of Nav2, ros2_control and
// MoveIt, and exist for Lyrical and Jazzy.
const REAL = {
  f: [
    'Nav2 with a simulated TurtleBot',
    'Nav2 brings a robot, a small world for Gazebo and a map. The settings, the topics and the actions are the ones from the levels.',
    [
      'sudo apt update && sudo apt install -y ros-$ROS_DISTRO-nav2-bringup',
      'ros2 launch nav2_bringup tb3_simulation_launch.py headless:=False',
    ],
    'In RViz, press "2D Pose Estimate" and show where the robot stands. Then press "Nav2 Goal". Afterwards, try the commands of the levels in a second terminal: `ros2 topic list -t`, `ros2 action list -t`, `ros2 lifecycle get /planner_server`.',
    'https://docs.nav2.org/',
  ],
  g: [
    'The examples of ros2_control',
    'They have simulated motors, so nothing can break.',
    [
      'git clone https://github.com/ros-controls/ros2_control_demos src/ros2_control_demos',
      'rosdep install --from-paths src --ignore-src -r -y',
      'colcon build --symlink-install && source install/setup.bash',
      'ros2 launch ros2_control_demo_example_1 rrbot.launch.py',
    ],
    'In a second terminal: `ros2 control list_hardware_interfaces` and `ros2 control list_controllers`, as in the levels.',
    'https://control.ros.org/',
  ],
  m: [
    'MoveIt with the arm Panda',
    'MoveIt comes with a ready arm for practice.',
    [
      'sudo apt update && sudo apt install -y ros-$ROS_DISTRO-moveit ros-$ROS_DISTRO-moveit-resources-panda-moveit-config',
      'ros2 launch moveit_resources_panda_moveit_config demo.launch.py',
    ],
    'In RViz, pull the hand to another place and press "Plan & Execute". Then put a box into the way, as in level 11.4.',
    'https://moveit.picknik.ai/',
  ],
};
const plain = (s) => s.replace(/\*\*/g, '').trim();

// The beginning of a level: its files, what runs in the background, whether it needs something that
// only the website has, and the packages that `ros2 pkg create` makes in it.
async function begin(id, def) {
  let sys;
  const S = new Session({ id: `home-${id}`, def, makeSys: (o) => (sys = createMachine(o)) });
  try {
    await S.start();
    const now = () =>
      Object.fromEntries(
        Object.entries(workFiles(sys.fs))
          .map(([p, v]) => [p.replace(`${sys.fs.home}/`, ''), typeof v === 'string' ? v : v.d])
          .filter(([n]) => !/^\.|\.keep$/.test(n)),
      );
    const files = now();
    const back = [...(S.ctx.s.hidden || []).map((t) => [0, t]), ...S.ttys.map((t, i) => [i + 1, t])].flatMap(
      ([n, t]) => t.log.filter((e) => e.line).map((e) => ({ t: n, c: e.line })),
    );
    const cmds = def.steps
      .flatMap((s) => s.seq || [])
      .filter((x) => x.c)
      .map((x) => x.c);
    const made = {};
    for (const c of cmds) {
      const make = /\bros2 pkg create\b[^&;|]*/.exec(c)?.[0];
      if (!make) continue;
      await S.ctx.background(`mkdir -p ~/ros2_ws/src && cd ~/ros2_ws/src && ${make}`, { wait: 1500 });
    }
    for (const [n, t] of Object.entries(now())) if (!(n in files)) made[n] = t;
    const site = [...sys.pkgs.keys()].filter((n) => /^kit_/.test(n));
    const uses = new RegExp(`\\b(${site.join('|')})\\b|\\bssh robot\\b`);
    return {
      files,
      made,
      back,
      only:
        Boolean(S.ctx.robot || S.ctx.arm || def.robot) ||
        [...back.map((b) => b.c), ...cmds].some((c) => uses.test(c)),
    };
  } finally {
    S.dispose();
  }
}

export async function trackHome(id, { distro = 'lyrical', pc = 'linux', site = '', issues = '', load } = {}) {
  const get = load || (await import('../content/index.js')).level;
  const t = TRACKS.find((x) => x.id === id);
  const no = trackNo(t);
  const name = `track_${no}_${t.name
    .toLowerCase()
    .replace(/c\+\+/g, 'cpp')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')}`;
  const out = [];
  const put = (n, data, exec) => out.push({ name: `${name}/${n}`, data, exec });
  // The same commands, for this version and for the folder of the container.
  const here = (c, folder = false) => {
    let x = folder ? c.replace(/~(?=\/|\s|$)/g, '.') : c;
    x = x.replaceAll('~/ros2_ws', '/ws').replaceAll('/opt/ros/lyrical', `/opt/ros/${distro}`);
    if (distro === 'jazzy') x = x.replaceAll('turtlesim_msgs/', 'turtlesim/');
    return x;
  };
  const sheet = [];
  const answers = [];
  let any = 0;
  let repeat = 0;
  for (let i = 0; i < t.parts.length; i++) {
    const lid = `${id}${i + 1}`;
    const n = code(lid);
    const def = await get(lid);
    const { files, made, back, only } = await begin(lid, def);
    const names = Object.keys(files);
    const sols = def.steps.flatMap((s) => s.seq || []).filter((x) => x.put);
    any += names.length;
    for (const [f, data] of Object.entries(files)) put(`levels/${n}/${f}`, data, /\.sh$/.test(f));
    for (const s of sols) {
      const f = `solutions/${n}/${s.put.replace(/^~\//, '')}`;
      const old = out.find((x) => x.name === `${name}/${f}`);
      if (old) old.data = s.text;
      else put(f, s.text, /\.sh$/.test(f));
    }
    // A solution for a new package is a whole package, so it can be built as it is.
    const mine = new Set(sols.map((s) => /^~\/(ros2_ws\/src\/[^/]+\/)/.exec(s.put)?.[1]).filter(Boolean));
    for (const [f, data] of Object.entries(made)) {
      const path = `solutions/${n}/${f}`;
      if ([...mine].some((d) => f.startsWith(d)) && !out.some((x) => x.name === `${name}/${path}`))
        put(path, data);
    }
    const own = names.some((f) => f.startsWith('ros2_ws/src/'));
    const L = [`## ${n} ${titleOf(lid)}`, '', goalOf(lid), ''];
    if (only)
      L.push(
        `**Only on the website.** This level uses things that exist only there.${site ? ` [Do it there](${site}#${lid}).` : ''}${sols.some((s) => /\.(py|cpp)$/.test(s.put)) ? ` Our program is in \`solutions/${n}\`. It works with every robot that has the same topics.` : ''}`,
        '',
      );
    else {
      const local = names.length > 0 && !own;
      repeat++;
      if (names.length)
        L.push(
          own
            ? `This level starts with a package. Copy it into your workspace:\n\n\`\`\`sh\ncp -r levels/${n}/ros2_ws/src/. src/\n\`\`\``
            : `This level starts with files. Work in their folder: \`cd /ws/levels/${n}\`. (On the website, this is \`~\`.)`,
          '',
        );
      if (back.length)
        L.push(
          'Start this first:',
          '',
          ...back.flatMap((b) => [
            `   ${b.t ? `terminal ${b.t}` : 'another terminal'}: \`${here(b.c, local)}\``,
            '',
          ]),
        );
      let k = 0;
      const keys = [];
      for (const s of def.steps) {
        if (s.ask) continue;
        const secret = (s.seq || []).filter((x) => x.c && !x.shown && !x.silent);
        const cmds = (s.seq || []).filter((x) => x.c && x.shown);
        if (!s.do && !cmds.length) continue;
        k++;
        if (secret.length)
          keys.push(
            `${k}. ${plain(s.t)}`,
            '',
            ...secret.flatMap((x) => [`   terminal ${x.t}: \`${here(x.c, local)}\``, '']),
          );
        L.push(
          `${k}. **${plain(s.t)}${/[.?!]$/.test(plain(s.t)) ? '' : '.'}** ${s.do ? here(s.do).trim() : ''}${cmds.length ? `\n\n${cmds.map((x) => `   terminal ${x.t}: \`${here(x.c, local)}\``).join('\n\n')}` : ''}`,
          '',
        );
      }
      if (keys.length) answers.push(`## ${n} ${titleOf(lid)}`, '', ...keys);
      if (sols.length) L.push(`Our files are in \`solutions/${n}\`. Try it without first.`, '');
      else if (keys.length) L.push('Stuck? The commands are in `solutions/commands.md`.', '');
    }
    sheet.push(L.join('\n'));
  }
  const real = REAL[id];
  const extra = real
    ? `## On the real system: ${real[0]}\n\n${real[1]}\n\n\`\`\`sh\n${real[2].join('\n')}\n\`\`\`\n\n${real[3]} More: <${real[4]}>\n`
    : '';
  put(
    'PRACTICE.md',
    `# ${t.name}, on your own computer\n\nEverything from track ${no}, once more, with the real ROS 2 ${distro === 'jazzy' ? 'Jazzy' : 'Lyrical'}. The commands are the same as on the website.\n\n- \`README.md\` says how to start the container. "Terminal 1" and "terminal 2" are two terminals in it. Every terminal there knows ROS 2 already.${pc === 'mac' ? ' Windows, such as the one of turtlesim, appear in your browser: <http://localhost:6080/vnc_auto.html>' : ''}\n- ${any ? '`levels` has the files that the levels start with, `solutions` has ours.' : 'You need nothing but terminals. If you are stuck, `solutions/commands.md` has the commands.'}\n- ${repeat === t.parts.length ? 'All levels can be done here.' : repeat ? `${repeat} of ${t.parts.length} levels can be done here. ${t.parts.length - repeat === 1 ? 'The other one needs' : 'The others need'} Kit, the robot of the website.` : 'The levels of this track use robots that exist only on the website. Below you find what to do instead.'}\n- **Does something look different from the website?** Then the website is probably wrong, and we want to know it.${issues ? ` [Tell us](${issues}) what you typed and what came out.` : ''} This helps everybody who learns after you.\n\n${extra && !repeat ? `${extra}\n` : ''}${sheet.join('\n')}${extra && repeat ? `\n${extra}` : ''}`,
  );
  if (answers.length)
    put('solutions/commands.md', `# The commands that the sheet does not show\n\n${answers.join('\n')}`);
  put('src/.gitkeep', '');
  if (any) put('levels/COLCON_IGNORE', '');
  if (out.some((f) => f.name.startsWith(`${name}/solutions/`))) put('solutions/COLCON_IGNORE', '');
  return {
    name,
    repeat,
    of: t.parts.length,
    files: [
      ...around({
        name,
        distro,
        pc,
        launch: null,
        docker: true,
        ci: false,
        about: `Track ${no} of NodeToRobot, "${t.name}", to do once more on your own computer.\n\n**Open PRACTICE.md** when the container is running. It has all the steps.`,
      }),
      ...out,
    ],
  };
}
