// A small XML reader for launch files, URDF and package manifests.
export class XmlError extends Error {}

export function parseXml(src) {
  let i = 0;
  const line = (k = i) => src.slice(0, k).split('\n').length;
  const err = (m, k) =>
    new XmlError(`${m}: line ${line(k)}, column ${(k ?? i) - src.lastIndexOf('\n', (k ?? i) - 1) - 1}`);
  const root = { tag: '#doc', attrs: {}, children: [], text: '' };
  const stack = [root];
  while (i < src.length) {
    if (src[i] !== '<') {
      const j = src.indexOf('<', i);
      const t = src.slice(i, j < 0 ? src.length : j);
      if (stack.length > 1) stack.at(-1).text += decode(t);
      else if (t.trim()) throw err('syntax error');
      i = j < 0 ? src.length : j;
      continue;
    }
    if (src.startsWith('<!--', i)) {
      const j = src.indexOf('-->', i);
      if (j < 0) throw err('unclosed comment');
      i = j + 3;
      continue;
    }
    if (src.startsWith('<?', i)) {
      const j = src.indexOf('?>', i);
      if (j < 0) throw err('unclosed token');
      i = j + 2;
      continue;
    }
    if (src.startsWith('<!', i)) {
      i = src.indexOf('>', i) + 1;
      continue;
    }
    if (src[i + 1] === '/') {
      const j = src.indexOf('>', i);
      const name = src.slice(i + 2, j).trim();
      if (stack.length < 2 || stack.at(-1).tag !== name) throw err('mismatched tag', i + 2);
      stack.pop();
      i = j + 1;
      continue;
    }
    const start = i;
    const m = /^<([A-Za-z_][\w.:-]*)/.exec(src.slice(i));
    if (!m) throw err('not well-formed (invalid token)');
    i += m[0].length;
    const el = { tag: m[1], attrs: {}, children: [], text: '', line: line(start) };
    for (;;) {
      const ws = /^\s*/.exec(src.slice(i))[0];
      i += ws.length;
      if (src.startsWith('/>', i)) {
        i += 2;
        stack.at(-1).children.push(el);
        break;
      }
      if (src[i] === '>') {
        i++;
        stack.at(-1).children.push(el);
        stack.push(el);
        break;
      }
      if (i >= src.length) throw err('unclosed token', start);
      const a = /^([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')/.exec(src.slice(i));
      if (!a) throw err('not well-formed (invalid token)');
      el.attrs[a[1]] = decode(a[3] ?? a[4]);
      i += a[0].length;
    }
  }
  if (stack.length > 1) throw err('no element found');
  if (!root.children.length) throw err('no element found');
  return root.children[0];
}

const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
export const kids = (el, tag) => el.children.filter((c) => c.tag === tag);
export const kid = (el, tag) => el.children.find((c) => c.tag === tag);
