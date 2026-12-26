// What somebody wants a node to do, packed into the address of a page. So it survives a reload, can be
// sent to others, and finds its way from the page "Write your own nodes" into the simulator.
import { HZ, KINDS } from '../content/nodemaker.js';

const text = (x, n) => (typeof x === 'string' || typeof x === 'number' ? String(x).slice(0, n) : '');
/** What somebody sees first: a node that can already do something. */
export const FIRST = {
  lang: 'py',
  pkg: 'my_package',
  node: 'my_node',
  parts: [{ kind: 'pub', name: '/status', type: 'std_msgs/msg/String', hz: 2 }],
  own: [],
};
/** Takes over only what makes sense: an address may contain anything. */
export function cleanSpec(x) {
  const d = x && typeof x === 'object' ? x : {};
  return {
    lang: d.lang === 'cpp' ? 'cpp' : 'py',
    pkg: text(d.pkg, 60) || FIRST.pkg,
    node: text(d.node, 60) || FIRST.node,
    parts: (Array.isArray(d.parts) ? d.parts : [])
      .filter((p) => p && KINDS[p.kind])
      .slice(0, 12)
      .map((p) =>
        p.kind === 'param'
          ? { kind: p.kind, name: text(p.name, 60), value: text(p.value, 80) }
          : {
              kind: p.kind,
              name: text(p.name, 120),
              type: text(p.type, 160),
              ...(p.kind === 'pub' ? { hz: HZ.includes(p.hz) ? p.hz : 2 } : {}),
            },
      ),
    own: (Array.isArray(d.own) ? d.own : [])
      .filter((o) => /^[a-z]\w*\/(msg|srv|action)\/[A-Z]\w*$/.test(o?.type || ''))
      .slice(0, 6)
      .map((o) => ({ type: text(o.type, 120), text: text(o.text, 2000) })),
  };
}
export const packSpec = (spec) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(cleanSpec(spec)))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export function unpackSpec(s) {
  try {
    const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return cleanSpec(JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, (c) => c.charCodeAt(0)))));
  } catch {
    return null;
  }
}
