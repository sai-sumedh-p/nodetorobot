// Reads lesson files. The format is Markdown plus lines that start with @:
//   # a1                      a level
//   ## Title                  a step
//   @do text                  what the learner has to do
//   @run 1 command            a command shown with a Run button, for terminal 1
//   @key 1 command            the same, but hidden until asked for
//   @file path + code fence   a solution file, hidden until asked for
//   @add path after text      + code fence: lines to put into a file, below that text
//   @hint text                one hint; repeat for more
//   @deep ... @end            the "Under the hood" part
//   @ask, then "- wrong" / "+ right" lines, @why text
//   @report ... @end          a boss's symptom; @goal text  one line per check
//   @recap / @debrief ... @end
//   @solve ...                extra steps used only by the tests
export function parseLessons(src) {
  const out = {};
  let L = null;
  let S = null;
  let block = null;
  let fence = null;
  const lines = src.replace(/\r/g, '').split('\n');
  const close = () => {
    if (!block) return;
    const text = block.lines.join('\n').replace(/^\n+|\s+$/g, '');
    const code = text.replace(/^```\w*\n/, '').replace(/\n```$/, '\n');
    if (block.after)
      S.seq.push({
        edit: block.path,
        from: block.after,
        to: `${block.after}\n${code.trimEnd()}`,
        add: code,
        shown: false,
      });
    else if (block.to === 'file') S.seq.push({ put: block.path, text: code, shown: false });
    else (block.level ? L : S)[block.to] = text;
    block = null;
  };
  const step = () => {
    if (S) S.md = S.lines.join('\n').replace(/^\n+|\s+$/g, '');
  };
  for (const line of lines) {
    if (block) {
      if (block.to === 'file') {
        block.lines.push(line);
        if (/^```$/.test(line) && block.lines.filter((x) => /^```/.test(x)).length === 2) close();
        continue;
      }
      if (line === '@end') close();
      else block.lines.push(line);
      continue;
    }
    if (/^```/.test(line)) fence = fence === null ? '' : null;
    let m;
    if (fence === null && (m = /^# ([a-z]\d|[a-z][\w-]+)$/.exec(line))) {
      step();
      S = null;
      L = out[m[1]] = { id: m[1], lines: [], steps: [] };
      continue;
    }
    if (!L) continue;
    if (fence === null && (m = /^## (.*)$/.exec(line))) {
      step();
      S = { t: m[1], lines: [], seq: [], hints: [], goals: [] };
      L.steps.push(S);
      continue;
    }
    if (fence === null && (m = /^@(\w+)\s*(.*)$/.exec(line))) {
      const [, k, v] = m;
      if (k === 'do') S.do = v;
      else if (k === 'hint') S.hints.push(v);
      else if (k === 'goal') S.goals.push(v);
      else if (k === 'why') S.ask.why = v;
      else if (k === 'ask') S.ask = { q: v, a: [], ok: -1 };
      else if (k === 'run' || k === 'key') {
        const c = /^(\d) (.*)$/.exec(v);
        S.seq.push({ t: Number(c[1]), c: c[2], shown: k === 'run' });
      } else if (k === 'file') block = { to: 'file', path: v, lines: [] };
      else if (k === 'add') {
        const a = /^(\S+) after (.+)$/.exec(v);
        block = { to: 'file', path: a[1], after: a[2], lines: [] };
      } else if (k === 'solve') S.seq.push(solve(v));
      else if (k === 'deep') block = { to: 'deep', lines: [] };
      else if (k === 'report') block = { to: 'report', level: true, lines: [] };
      else if (k === 'recap' || k === 'debrief') block = { to: k, level: true, lines: [] };
      else throw new Error(`Unknown lesson line @${k}`);
      continue;
    }
    if (S?.ask && !S.ask.why && (m = /^([-+]) (.*)$/.exec(line))) {
      if (m[1] === '+') S.ask.ok = S.ask.a.length;
      S.ask.a.push(m[2]);
      continue;
    }
    (S || L).lines.push(line);
  }
  close();
  step();
  for (const l of Object.values(out)) {
    l.md = l.lines.join('\n').trim();
    delete l.lines;
    for (const s of l.steps) delete s.lines;
  }
  return out;
}
const KEY = {
  ENTER: '\r',
  CTRLC: '\x03',
  CTRLZ: '\x1a',
  CTRLD: '\x04',
  TAB: '\t',
  SPACE: ' ',
  UP: '\x1b[A',
  DOWN: '\x1b[B',
  LEFT: '\x1b[D',
  RIGHT: '\x1b[C',
};
function solve(v) {
  const [k, ...r] = v.split(' ');
  if (k === 'wait') return { wait: Number(r[0]) };
  if (k === 'stop') return { stop: Number(r[0]) };
  if (k === 'open') return { open: Number(r[0]) };
  if (k === 'keys') return { t: Number(r[0]), keys: r.slice(1).map((x) => KEY[x] || x) };
  if (k === 'run') return { t: Number(r[0]), c: r.slice(1).join(' '), silent: true };
  if (k === 'sub') {
    const m = /^(\S+) (.+?) => (.*)$/.exec(r.join(' '));
    return { edit: m[1], from: m[2].replace(/\\n/g, '\n'), to: m[3].replace(/\\n/g, '\n') };
  }
  if (k === 'do') return { act: r.join(' ') };
  throw new Error(`Unknown @solve ${v}`);
}

// Joins a level's text with its logic.
export function combine(text, logic) {
  return { ...text, ...logic, steps: text.steps.map((s, i) => ({ ...s, ...(logic.steps?.[i] || {}) })) };
}
