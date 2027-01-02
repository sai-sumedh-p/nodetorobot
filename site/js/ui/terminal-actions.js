// Events belong to a simulated machine, never to the browser as a whole.
import { h, toast } from './dom.js';
import { go } from '../core/go.js';
import { handoff } from '../core/notes.js';
import { nearest } from '../engine/util.js';
import { PREFIX } from '../engine/machine.js';
import { quoted } from '../core/file-run.js';

const targets = {
  rviz: 'robot',
  joints: 'robot',
  graph: 'graph',
  plot: 'plot',
  log: 'log',
  frames: 'frames',
  gazebo: 'robot',
};
export function windows(sys, show) {
  let count = sys.turtles.size;
  const off = [
    sys.on('world', () => {
      if (sys.turtles.size > count) show('robot', 'turtle');
      count = sys.turtles.size;
    }),
    sys.on('window', ({ kind }) => {
      if (targets[kind]) show(targets[kind], kind);
    }),
  ];
  return () => off.forEach((f) => f());
}

// Small terminals have no view toolbar. Overlay the existing picture area,
// keeping the terminal visible and returning to the original view on close.
export function inlineWindows(sys, host, { existing = () => false, visible = () => {} } = {}) {
  let view,
    panel,
    turn = 0;
  function close() {
    turn++;
    view?.destroy?.();
    panel?.remove();
    view = panel = null;
    visible(false);
  }
  const off = windows(sys, async (name) => {
    if (panel?.dataset.tool === name) return;
    close();
    if (existing(name)) return;
    const token = turn;
    visible(true);
    const el = h('div', { class: 'view v-' + name, role: 'region', 'aria-label': name });
    panel = h(
      'div',
      { class: 'inline-window', 'data-tool': name },
      h(
        'div',
        { class: 'inline-head' },
        h('b', {}, name === 'robot' ? 'Robot' : name[0].toUpperCase() + name.slice(1)),
        button('Hide view', close),
      ),
      el,
    );
    host.append(panel);
    const { RobotView, Graph, PlotView, FramesView, LogView } = await import('./views.js');
    if (token !== turn) return;
    const View = { robot: RobotView, graph: Graph, plot: PlotView, frames: FramesView, log: LogView }[name];
    view = new View(el, sys);
    view.frame?.(0);
  });
  const check = () => {
    const name = panel?.dataset.tool;
    if (!name || (name === 'robot' && sys.turtles.size)) return;
    if (![...sys.windows].some((kind) => targets[kind] === name)) close();
  };
  const offClose = sys.on('windowclose', check);
  const offWorld = sys.on('world', check);
  return {
    frame: (dt) => view?.frame?.(dt),
    destroy() {
      off();
      offClose();
      offWorld();
      close();
    },
  };
}

const button = (name, onclick, cls = 'mini') => h('button', { class: cls, type: 'button', onclick }, name);
function ask(title, body, choices) {
  return new Promise((resolve) => {
    const d = h(
      'dialog',
      { class: 'sheet file-sheet terminal-question', 'aria-label': title },
      h('h2', {}, title),
      body,
      h(
        'div',
        { class: 'row' },
        choices.map(([name, value], i) => button(name, () => d.close(value), i ? 'mini' : 'btn')),
        button('Cancel', () => d.close()),
      ),
    );
    document.body.append(d);
    d.onclose = () => {
      d.remove();
      resolve(d.returnValue);
    };
    d.showModal();
  });
}
export async function available(tty, cmd, another) {
  if (!tty.busy) return tty;
  const current = tty.current;
  const choice = await ask(
    'This terminal is busy',
    h('div', {}, h('p', {}, 'Running'), h('pre', {}, tty.title), h('p', {}, 'You chose'), h('pre', {}, cmd)),
    [
      ['Stop it and run', 'stop'],
      ['Use another terminal', 'new'],
    ],
  );
  if (choice === 'new') {
    const next = await another();
    if (!next) return;
    if (next.shell.fs.root === tty.shell.fs.root) {
      next.shell.cwd = tty.shell.cwd;
      Object.assign(next.shell.env, tty.shell.env);
    }
    return next;
  }
  if (choice !== 'stop') return;
  if (tty.busy && tty.current === current) tty.interrupt();
  for (let i = 0; i < 60 && tty.busy && tty.current === current; i++)
    await new Promise((r) => setTimeout(r, 50));
  if (tty.busy) {
    toast('The terminal is still busy. Choose another terminal and try again.');
    return;
  }
  return tty;
}

export function simulatorButton(get, setup = () => []) {
  return button(
    'Open in the simulator',
    async () => {
      const terms = await get();
      if (!terms?.length) return;
      const sys = terms[0].sys;
      if (sys.beforeCommand && !(await sys.beforeCommand())) return;
      const fs = terms[0].shell.fs;
      const files = fs.export();
      // Include build output, Git history and recordings. Never activate an imported startup file.
      const startup = fs.home + '/.bashrc';
      if (files[startup] === fs.defaultStartup) delete files[startup];
      const background = setup();
      const programs = [...background, ...terms]
        .filter((t) => t.shell.fs.root === fs.root && t.busy && t.current)
        .map((t) => ({ line: t.current.line, cwd: t.shell.cwd, background: background.includes(t) }));
      handoff.demo = { files, programs, home: fs.home };
      go('#sandbox');
    },
    'mini sim-open',
  );
}

export async function receiveDemo(bench) {
  const data = handoff.demo;
  if (!data || !bench.sandbox) return;
  delete handoff.demo;
  const { files, home, programs } = data;
  const fs = bench.sys.fs;
  let dest = fs.home;
  const entries = Object.entries(files);
  const conflicts = entries.filter(([path, v]) => {
    if (path === home + '/.bashrc') return true;
    const parts = path.split('/');
    while (parts.length > 2) {
      parts.pop();
      if (fs.isFile(parts.join('/'))) return true;
    }
    if (path.endsWith('/')) return fs.isFile(path);
    if (!fs.exists(path)) return false;
    if (!fs.isFile(path)) return true;
    const node = fs.node(path);
    return node.data !== (typeof v === 'string' ? v : v.d) || node.m !== (v?.m ?? 0o644);
  });
  const remap = (p) => (p === home || p.startsWith(home + '/') ? dest + p.slice(home.length) : p);
  if (conflicts.length) {
    let i = 1;
    while (fs.exists((dest = fs.home + '/demo-' + i))) i++;
    const choice = await ask(
      files[home + '/.bashrc'] !== undefined ? 'Keep startup commands separate' : 'Some names are taken',
      h(
        'div',
        {},
        files[home + '/.bashrc'] !== undefined &&
          h(
            'p',
            {},
            'Your .bashrc will be copied into a folder. Its commands will not run when a terminal starts.',
          ),
        h('pre', {}, conflicts.map(([p]) => p).join('\n')),
        h('p', {}, 'Open the incoming files in ' + dest + ' and keep the originals?'),
      ),
      [['Keep both', 'copy']],
    );
    if (!choice) return;
  }
  if (bench.closed) return;
  try {
    for (const [p, v] of entries) {
      const to = remap(p);
      if (fs.exists(to)) continue;
      if (to.endsWith('/')) fs.mkdir(to, { parents: true });
      else {
        fs.mkdir(to.slice(0, to.lastIndexOf('/')), { parents: true });
        fs.write(to, typeof v === 'string' ? v : v.d);
        if (Number.isInteger(v?.m)) fs.node(to).m = v.m;
      }
    }
    if (entries.length) {
      bench.touched = true;
      bench.persist();
      bench.show('files', true);
      toast(
        'Your files are in ' +
          dest +
          '.' +
          (entries.some(([p]) => p.includes('/install/'))
            ? ' Rebuild and source the package before running it.'
            : ''),
      );
    }
  } catch (e) {
    toast('Could not copy all files. ' + e.message + '. Check Files.');
    return;
  }
  if (!programs.length) return;
  const commands = programs.map(({ line, cwd }) => {
    const dir = remap(cwd);
    return (dir !== fs.home && fs.isDir(dir) ? 'cd ' + quoted(dir) + ' && ' : '') + line;
  });
  const answer = await ask(
    'Start the programs again?',
    h(
      'div',
      {},
      h('p', {}, 'Each command starts in its own terminal.'),
      commands.map((c) => h('pre', {}, c)),
    ),
    [
      ['Start programs', 'start'],
      ['Keep stopped', 'skip'],
    ],
  );
  if (answer !== 'start') return;
  for (const [i, cmd] of commands.entries()) {
    if (bench.closed) return;
    const tty = await bench.runIn(i + 1, cmd);
    // Give hidden publishers the same discovery time as prepareLab before echo or hz starts.
    if (programs[i].background && tty && i + 1 < commands.length) {
      const until = bench.sys.sched.now + 900;
      while (!bench.closed && tty.busy && bench.sys.sched.now < until)
        await new Promise((resolve) => setTimeout(resolve, 30));
    }
  }
}

// Keep the simulated shell output intact. Put guidance in the surrounding UI.
export function unsupported(entry) {
  const { line, out, code, tty } = entry;
  if (
    !code ||
    !/(command not found|not found, did you mean|invalid choice:|not implemented|not simulated|not available in this simulator)/i.test(
      out,
    )
  )
    return;
  const word = line.trim().split(/\s+/)[0];
  if (tty.sys.bin[word]?.ros && !tty.shell.env.PATH?.includes('/opt/ros'))
    return 'ROS 2 is not loaded in this terminal. Run source ' + PREFIX + '/setup.bash first.';
  const choices = out.match(/choose from ([^)]+)/i)?.[1].match(/[\w-]+/g);
  const bad = out.match(/invalid choice: ['"]?([\w-]+)/i)?.[1];
  const alt =
    choices && bad
      ? nearest(bad, choices, 64)
      : out.match(/did you mean:\s*command '([^']+)'/)?.[1] ||
        {
          gazebo: 'ros2 launch kit_sim world.launch.py',
          roscore: 'ros2 node list',
          roslaunch: 'ros2 launch',
          rostopic: 'ros2 topic list',
          rosnode: 'ros2 node list',
          rosparam: 'ros2 param list',
          rosservice: 'ros2 service list',
          rosbag: 'ros2 bag --help',
          rosmsg: 'ros2 interface list',
          rosrun: 'ros2 run --help',
          catkin_make: 'colcon build',
          rviz: 'rviz2',
          vim: 'nano',
          vi: 'nano',
          code: 'nano',
          gedit: 'nano',
        }[word] ||
        nearest(word.slice(0, 64), Object.keys(tty.sys.bin), 3);
  const verb = choices && bad && line.includes(bad) ? line.slice(0, line.indexOf(bad)).trim() : '';
  return 'This command is unavailable here. Try ' + (verb ? verb + ' ' : '') + (alt || 'ros2 --help') + '.';
}
