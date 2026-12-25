// Which function does a line of C++ belong to? Read from the source itself: the
// names in a compiled program are hard to read when code was inlined.
export function functionAt(text, line) {
  const open = [];
  let head = '';
  let ln = 1;
  let best = null;
  let i = 0;
  const n = text.length;
  const named = (h) => {
    const t = h
      .replace(/\[\[.*?\]\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    let m;
    if (/^(namespace|extern|enum|union)\b/.test(t)) return { kind: 'space' };
    if (
      (m = /\b(?:class|struct)\s+(?:\w+\s+)*?(\w+)(?:\s+final)?\s*(?::[^:].*)?$/.exec(t)) &&
      !/\)\s*(const|override|noexcept|final)?\s*$/.test(t)
    )
      return { kind: 'class', name: m[1] };
    if (
      /\[[^\[\]]*\]\s*(\([^()]*(\([^()]*\)[^()]*)*\))?\s*(mutable|noexcept|constexpr)?\s*(->\s*[\w:<>*& ]+)?$/.test(
        t,
      )
    )
      return { kind: 'lambda' };
    const r = /((?:~?\w+\s*::\s*)*~?\w+)\s*\(/.exec(t.replace(/^(template\s*<[^>]*>\s*)/, ''));
    if (r && !/^(if|for|while|switch|catch|return|sizeof|do|else)$/.test(r[1].trim()) && !/=\s*$/.test(t))
      return { kind: 'function', name: r[1].replace(/\s/g, '') };
    return { kind: 'block' };
  };
  const now = () => {
    const cls = open.filter((x) => x.kind === 'class').map((x) => x.name);
    const at = open.findLastIndex((x) => x.kind === 'function' || x.kind === 'lambda');
    if (at < 0) return null;
    const f = open.findLast((x) => x.kind === 'function');
    const name = f ? `${f.name.includes('::') ? '' : cls.map((c) => `${c}::`).join('')}${f.name}()` : '';
    return open[at].kind === 'lambda' ? `lambda${name ? ` in ${name}` : ''}` : name;
  };
  while (i < n) {
    const c = text[i];
    const two = text.slice(i, i + 2);
    if (two === '//') {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (two === '/*') {
      const e = text.indexOf('*/', i + 2);
      const s = text.slice(i, e < 0 ? n : e + 2);
      ln += s.split('\n').length - 1;
      i += s.length;
      continue;
    }
    if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < n && text[k] !== c && text[k] !== '\n') k += text[k] === '\\' ? 2 : 1;
      head += c + c;
      i = k + 1;
      continue;
    }
    if (c === '#' && /(^|\n)[ \t]*$/.test(text.slice(0, i))) {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (c === '{') {
      open.push({ ...named(head), line: ln });
      head = '';
      if (ln === line) best = now() || best;
    } else if (c === '}') {
      if (ln === line) best ??= now();
      open.pop();
      head = '';
    } else if (c === ';') {
      if (!/\(/.test(head) || (head.match(/\(/g) || []).length === (head.match(/\)/g) || []).length)
        head = '';
    } else head += c === '\n' ? ' ' : c;
    if (c === '\n') {
      if (ln === line) return best ?? now();
      ln++;
      if (ln === line) best = now();
    }
    i++;
  }
  return ln === line ? (best ?? now()) : null;
}
