// The level cells of a track, used by the landing page and the level list.
import { h } from './dom.js';
import { code, goalOf, isBoss, minutesOf, nickOf, titleOf } from '../content/levels.js';

// Spreads n cells over rows of at most `cols`, so that no row ends in a hole.
// The numbers are widths in twelfths.
export const spans = (n, cols) => {
  const rows = Math.ceil(n / cols);
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0)).flatMap((c) =>
    Array(c).fill(12 / c),
  );
};

export function cells(r, { fitted = new Set(), next = null } = {}) {
  const n = r.parts.length;
  const wide = spans(n, 4);
  const mid = spans(n, 3);
  const slim = spans(n, 2);
  return h(
    'div',
    { class: 'cells', 'data-bar': 'top' },
    r.parts.map((part, i) => {
      const id = `${r.id}${i + 1}`;
      const done = fitted.has(id);
      return h(
        'a',
        {
          class: `cell${isBoss(id) ? ' boss' : ''}${done ? ' done' : ''}${id === next ? ' next' : ''}`,
          href: `#${id}`,
          'data-part': id,
          style: { '--d': wide[i], '--t': mid[i], '--m': slim[i] },
        },
        h('span', { 'data-spot': '' }),
        h('b', {}, h('i', {}, `${code(id)} `), titleOf(id)),
        h('small', {}, goalOf(id)),
        h(
          'span',
          { class: 'cell-foot' },
          done ? `${part} fitted` : `“${nickOf(id)}”, ${minutesOf(id)}\u00a0min`,
        ),
      );
    }),
  );
}
