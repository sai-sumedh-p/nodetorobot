// Tells how much two answers have in common. Values that change with every run
// (times, process numbers, addresses of objects) are masked on both sides first.

/** What is different in every run, on any computer. */
const mask = (s) =>
  s
    .replace(/\r/g, '')
    .replace(/\[\d{10}\.\d{6,9}\]/g, '[TIME]')
    .replace(/\d{4}[-_]\d\d[-_]\d\d[-_ ]+\d\d[-_:]\d\d[-_:]\d\d(\.\d+)?([-\w]*-\d+)?/g, 'DATE')
    .replace(/(sec|nanosec): \d+/g, '$1: T')
    .replace(/\bpid \[\d+\]/g, 'pid [P]')
    .replace(/GID: [\w.]+/g, 'GID: G')
    .replace(/goal accepted with ID: \w+/gi, 'Goal accepted with ID: I')
    .replace(/goal ID: \[[\d ]+\]/gi, 'goal ID: [I]')
    // colcon 0.21 counts from the wrong clock in its own error messages: [-1798229774429109760.000s]
    .replace(/\[-?\d+\.\d+s\]/g, '[S]')
    .replace(/\[\d+\.\d+s, exited/g, '[S, exited')
    .replace(/^\[\d+\.\d+s\]/gm, '[S]')
    .replace(/\/opt\/ros\/(humble|jazzy|lyrical)/g, '/opt/ros/D')
    .replace(/0x[0-9a-f]+/g, '0xA')
    .replace(/\{(\w+(?:,\w+)+)\}/g, (m, l) => `{${l.split(',').sort().join(',')}}`)
    .replace(/^\^C/gm, '')
    // Says the shell and not the program, and only if it has something else to do afterwards.
    .replace(/^(bash: line 1: +\d+ )?Aborted +\(core dumped\).*/gm, '')
    .replace(/^bash: line 1: +\d+ (\w+) +\(core dumped\).*/gm, '$1 (core dumped)')
    .replace(
      /(static_transform_publisher|rosbag2_recorder|rosbag2_player|ros2cli|launch_ros)_[A-Za-z0-9]+/g,
      '$1_X',
    );
/** Python breaks the usage where the terminal ends, and terminals are not equally wide. */
const joinUsage = (s) => s.replace(/^usage: .*(?:\n {8,}.*)+/gm, (u) => u.replace(/\n +/g, ' '));
/**
 * After Ctrl+C, ros2 run and the program write at the same time, so their words
 * about the signal come in any order, sometimes in the middle of a line.
 */
const SIGNAL = /signal_handler\(|^\[ros2run\]: (Received signal|\[INFO)|^ ?Received signal|^ ?Interrupt$/;
/** ls fills the space between its columns with tabs or with blanks. On the screen it is the same. */
const untab = (s) =>
  s.replace(/^[^\n]*\t[^\n]*$/gm, (l) => {
    let out = '';
    for (const c of l) out += c === '\t' ? ' '.repeat(8 - (out.length % 8)) : c;
    return out;
  });
/** Packages that are built at the same time finish in any order: sorted, for both sides. */
const anyOrder = (l) => {
  const out = [];
  for (let i = 0; i < l.length;) {
    let j = i;
    while (/^(Starting >>>|Finished <<<) /.test(l[j] || '')) j++;
    if (j > i) out.push(...l.slice(i, j).sort());
    else out.push(l[j++]);
    i = j;
  }
  return out;
};
const lines = (s) => anyOrder(linesOf(s));
const linesOf = (s) =>
  mask(joinUsage(untab(s)))
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l !== '' && !/^(\^C|Terminated|\[ros2run\]: Interrupt)/.test(l) && !SIGNAL.test(l));
export const shape = (l) => l.replace(/-?\d+(\.\d+)?(e[-+]?\d+)?/g, 'N');

/** The last line of an answer, which says what went wrong. Numbers and the place of Python do not count. */
export const lastLine = (out) =>
  shape(
    linesOf(out)
      .filter((l) => !/^\s+[~^]+\s*$/.test(l))
      .at(-1) || '',
  ).replace(/\/opt\/ros\/D\/(local\/)?lib\/pythonN\/(site|dist)-packages/, 'PYTHON');

/** How many lines stand in both, in the same order. */
function common(a, b) {
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  return L[0][0];
}
/**
 * Compares two files of answers. Every pair of answers gets one of four marks:
 *   same      every line is the same
 *   numbers   only measured numbers differ
 *   partly    some lines differ
 *   different no line is the same
 * rounds: of a program that was stopped, count lines that repeat with other numbers only once. How often
 * a timer has printed its line until then is chance.
 */
export function judge(sim, real, { rounds = false } = {}) {
  const OLD = ['humble', 'iron', 'jazzy', 'kilted'].includes(real.distro);
  const rows = [];
  for (const s of real.scenes) {
    const mine = sim.scenes.find((x) => x.id === s.id);
    if (!mine) continue;
    let next = 0;
    for (const r of s.answers) {
      // The same command can stand in a scene twice, so they are matched in their order.
      const i = mine.answers.findIndex((x, k) => k >= next && x.c === r.c);
      if (i < 0) continue;
      next = i + 1;
      const m = mine.answers[i];
      let a = lines(m.out);
      let b = lines(r.out);
      if (OLD) a = a.map((l) => l.replaceAll('turtlesim_msgs', 'turtlesim'));
      // Python prints sets in any order.
      if (/^ros2 interface package /.test(r.c)) [a, b] = [a.sort(), b.sort()];
      // A program that runs until it is stopped has no fixed number of lines.
      if (m.stopped && r.stopped) {
        if (rounds) [a, b] = [a, b].map((l) => l.filter((x, k) => !k || shape(x) !== shape(l[k - 1])));
        const n = Math.min(a.length, b.length);
        a = a.slice(0, n);
        b = b.slice(0, n);
      }
      const same = common(a, b);
      const like = common(a.map(shape), b.map(shape));
      const most = Math.max(a.length, b.length);
      const mark = same === most ? 'same' : like === most ? 'numbers' : like > 0 ? 'partly' : 'different';
      rows.push({ scene: s.id, c: r.c, mark, same, like, sim: a, real: b, stopped: [m.stopped, r.stopped] });
    }
  }
  return rows;
}
