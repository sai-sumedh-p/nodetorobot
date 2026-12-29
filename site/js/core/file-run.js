import { dirname, basename } from '../engine/vfs.js';

export function quoted(s) {
  if (/[\r\n\0]/.test(s)) throw Error('Rename this file without line breaks.');
  return /^[\w./-]+$/.test(s) ? s : "'" + s.replaceAll("'", "'\\''") + "'";
}
export function commands(fs, path) {
  let root = dirname(path);
  while (root !== '/' && !fs.isFile(root + '/package.xml')) root = dirname(root);
  if (root !== '/') {
    let src = dirname(root);
    while (src !== '/' && basename(src) !== 'src') src = dirname(src);
    const workspace = src === '/' ? dirname(root) : dirname(src);
    return {
      build: true,
      root,
      line: 'cd ' + quoted(workspace) + ' && colcon build && source install/setup.bash',
    };
  }
  if (path.endsWith('.py')) return { line: 'python3 ' + quoted(path) };
  const out = quoted('/tmp/n2r-program');
  return { line: 'g++ ' + quoted(path) + ' -o ' + out + ' && ' + out };
}

// Read the mappings produced by the real setup.py and CMake build. Never guess
// the executable from the filename or reuse metadata from an earlier build.
export async function runFile(tty, fs, path, choose) {
  const { sys } = tty;
  const { line, build, root } = commands(fs, path);
  if (!build) {
    tty.submit(line);
    return;
  }
  if (sys.beforeCommand && !(await sys.beforeCommand())) return;
  const before = fs.read(path);
  let changed = false;
  const unwatch = fs.onChange((p, op) => {
    if (op && (p === root || p.startsWith(root + '/'))) changed = true;
  });
  const targets = new Set();
  const stop = sys.on('installed', (e) => {
    if (e.tty === tty && e.source === path) targets.add('ros2 run ' + quoted(e.pkg) + ' ' + quoted(e.target));
  });
  try {
    const ok = await new Promise((resolve) => {
      const off = sys.on('done', (e) => {
        if (e.tty !== tty || e.line !== line) return;
        off();
        resolve(e.code === 0);
      });
      if (!tty.submit(line)) {
        off();
        resolve(false);
      }
    });
    if (!ok) return;
    if (!targets.size)
      throw Error(
        path.endsWith('.py')
          ? 'Add a console_scripts entry for this file in setup.py and check setup.cfg.'
          : 'Add an executable for this file and install its target in CMakeLists.txt.',
      );
    const cmd = targets.size === 1 ? [...targets][0] : await choose([...targets]);
    if (!cmd) return;
    if (sys.beforeCommand && !(await sys.beforeCommand())) return;
    if (changed || tty.busy || !fs.isFile(path) || fs.read(path) !== before)
      throw Error('The file or terminal changed during the build. Press Run again.');
    tty.submit(cmd);
  } finally {
    unwatch();
    stop();
  }
}

export function diagnostic(text, shell) {
  const match = /File "([^"]+)", line (\d+)|([^\s:"']+\.(?:py|cpp|hpp|h|c|xml|yaml|txt)):(\d+)/.exec(text);
  if (!match) return;
  const name = match[1] || match[3];
  const { fs, cwd } = shell;
  let path = fs.abs(name, cwd);
  if (!fs.isFile(path) || path.includes('/install/')) {
    const tail = name.split('/site-packages/').at(-1).replace(/^\.\//, '');
    const sources = fs
      .files(fs.home)
      .filter((p) => !p.match(/\/(build|install|log|\.git)\//) && p.endsWith('/' + tail));
    if (sources.length === 1) path = sources[0];
  }
  if (!fs.isFile(path) || !path.startsWith(fs.home + '/')) return;
  return { path, line: Math.max(1, Number(match[2] || match[4])), text: match[0], index: match.index };
}
