// Commands of a lesson are written for a certain folder, and a learner may be in another one. This
// finds out which folder a command is meant for, how to get there, and where a file is that somebody
// looks for in the wrong place.

/** "~/bags/../old" from the folder /home/kit is "/home/kit/old". */
const walk = (from, to, home) => {
  const parts = (to.startsWith('~') ? home + to.slice(1) : to.startsWith('/') ? to : `${from}/${to}`).split(
    '/',
  );
  const out = [];
  for (const p of parts)
    if (p === '..') out.pop();
    else if (p && p !== '.') out.push(p);
  return `/${out.join('/')}`;
};
/** A folder as people write it. */
export const short = (dir, home) =>
  dir === home ? '~' : dir.startsWith(`${home}/`) ? `~${dir.slice(home.length)}` : dir;

/** Where a terminal is after a command, or null if nobody can know. */
function after(cmd, from, home, was) {
  let now = from;
  // What stands in quotes or in brackets does not move the terminal.
  const plain = cmd
    .replace(/'[^']*'|"[^"]*"/g, (q) => (/^.[\w./~-]+.$/.test(q) ? q.slice(1, -1) : '_'))
    .replace(/\([^)]*\)/g, '_');
  for (const part of plain.split(/&&|;|\n/)) {
    const [name, to] = part.trim().split(/\s+/);
    if (name === 'ssh' || name === 'su' || name === 'docker') return null;
    if (name !== 'cd' && name !== 'pushd') continue;
    if (to?.includes('$')) return null;
    const next = to === '-' ? was : walk(now, to || '~', home);
    was = now;
    now = next;
  }
  return now;
}
/** For every command in the steps of a level: the folder in which it belongs. start: where terminals open. */
export function foldersOf(steps, start, home) {
  const out = new Map();
  const at = new Map();
  const was = new Map();
  for (const step of steps)
    for (const x of step.seq || []) {
      if (!x.c || !x.t) continue;
      const here = at.has(x.t) ? at.get(x.t) : start;
      out.set(x, here);
      if (here === null) {
        if (/^(exit|logout)\b/.test(x.c)) at.set(x.t, start);
        continue;
      }
      const next = after(x.c, here, home, was.get(x.t) || start);
      if (next !== here) was.set(x.t, here);
      at.set(x.t, next);
    }
  return out;
}
/** Commands that do the same in every folder. All others get their folder first; that never hurts. */
const ANYWHERE =
  /^(clear|exit|logout|date|whoami|hostname|uname|env|printenv|export|alias|history|jobs|fg|bg|ps|top|htop|kill|pkill|killall|man|which|type|ssh|ping|curl|free|df|uptime|rqt\w*|rviz2|cd( *$| +[~/])|sudo (apt|systemctl|dmesg)|apt|systemctl|journalctl|ros2 (topic|node|service|action|interface|lifecycle|component|control|doctor|wtf|daemon|multicast)|ros2 pkg (list|prefix|executables|xml)|ros2 param (list|get|set|describe))\b(?!.*[<>]).*$/;
export const anywhere = (cmd) => ANYWHERE.test(cmd) && !/&&|;|\.(ya?ml|py|txt|sh|xml|urdf)\b/.test(cmd);

/**
 * Somebody looks for a file, and it is not there. Is it in another folder? Returns
 * { name, here, there } with `there` null if it is nowhere, or null if the message is another one.
 */
export function strayed(text, { fs, cwd, first = null }) {
  const { home } = fs;
  const m =
    /cannot (?:remove|stat|access|open|move|overwrite|copy)[^'‘]*['‘]([^'’\n]+)['’][^\n]*: No such file or directory/.exec(
      text,
    ) ||
    /can't open file '([^'\n]+)': \[Errno 2\] No such file or directory/.exec(text) ||
    /^(?:bash: )?(?:line \d+: )?(?:[\w.-]+: )?([^\s:'"][^:\n'"]*): No such file or directory$/m.exec(text);
  if (!m) return null;
  let name = m[1].replace(/\/$/, '');
  if (name.startsWith(`${cwd}/`)) name = name.slice(cwd.length + 1);
  name = name.replace(/^\.\//, '');
  if (!name || /^[/~]|\.\./.test(name)) return null;
  const parts = name.split('/');
  const last = parts.pop();
  const re = new RegExp(
    `^${last
      .replace(/[.+^$()|{}[\]\\]/g, '\\$&')
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.')}$`,
  );
  const has = (dir) => {
    const d = [dir, ...parts].join('/');
    return fs.isDir(d) && fs.ls(d).some((f) => re.test(f));
  };
  // First where the lesson is, then the folders above, then everything that the learner has.
  const places = [first, home];
  for (let d = cwd; d.startsWith(home); d = d.slice(0, d.lastIndexOf('/'))) places.push(d);
  const all = [];
  fs.walk(home, (p, n, depth) => {
    if (!n.c || depth > 5 || (depth && /\/(\.[^/]*|build|install|log)$/.test(p))) return false;
    all.push([depth, p]);
    return true;
  });
  all.sort((a, b) => a[0] - b[0]).forEach(([, p]) => places.push(p));
  const there = places.find((p) => p && p !== cwd && fs.isDir(p) && has(p));
  return { name, here: short(cwd, home), there: there ? short(there, home) : null };
}
