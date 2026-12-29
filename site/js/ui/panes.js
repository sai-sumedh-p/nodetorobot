import { h } from './dom.js';

// One keyboard and pointer implementation for all grid boundaries.
export function separator(label, vertical, read, change, bounds, min = 16, max = 84) {
  const bar = h('div', {
    role: 'separator',
    class: 'split ' + (vertical ? 'v' : 'h'),
    tabindex: 0,
    'aria-label': label,
    'aria-orientation': vertical ? 'vertical' : 'horizontal',
    'aria-valuemin': min,
    'aria-valuemax': max,
  });
  const set = (n) => {
    const v = Math.min(max, Math.max(min, n));
    bar.setAttribute('aria-valuenow', String(Math.round(v)));
    change(v);
  };
  bar.setAttribute('aria-valuenow', String(Math.round(read())));
  bar.onpointerdown = (e) => {
    bar.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging');
  };
  bar.onpointermove = (e) => {
    if (!bar.hasPointerCapture(e.pointerId)) return;
    const b = bounds();
    set(100 * (vertical ? (e.clientX - b.left) / b.width : (e.clientY - b.top) / b.height));
  };
  bar.onlostpointercapture = () => document.body.classList.remove('dragging');
  bar.onkeydown = (e) => {
    const d = { ArrowLeft: -3, ArrowRight: 3, ArrowDown: 3, ArrowUp: -3 }[e.key];
    if (!d && !['Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    set(d ? read() + d : e.key === 'Home' ? min : max);
  };
  return bar;
}

// Keep the proportions of other panes when moving a single divider.
export function divide(grid, panes, label, initial = 50) {
  if (grid.divided?.length === panes.length && panes.every((el, i) => el === grid.divided[i])) return;
  grid.divided = panes;
  for (const s of grid.querySelectorAll(':scope > .split')) s.remove();
  grid.style.gridTemplateColumns = '';
  panes.forEach((el, i) => (el.style.order = 2 * i));
  if (panes.length < 2) return;
  const sizes = panes.length === 2 ? [initial, 100 - initial] : panes.map(() => 100 / panes.length);
  const layout = () => {
    grid.style.gridTemplateColumns = sizes.map((v) => 'minmax(0,' + v + 'fr)').join(' 9px ');
  };
  layout();
  panes.slice(1).forEach((right, i) => {
    const left = panes[i];
    const total = () => sizes[i] + sizes[i + 1];
    const bar = separator(
      'Resize ' + label + ' ' + (i + 1) + ' and ' + (i + 2),
      true,
      () => (100 * sizes[i]) / total(),
      (v) => {
        const both = total();
        sizes[i] = (both * v) / 100;
        sizes[i + 1] = both - sizes[i];
        layout();
      },
      () => ({
        left: left.getBoundingClientRect().left,
        width: right.getBoundingClientRect().right - left.getBoundingClientRect().left,
      }),
      20,
      80,
    );
    bar.style.order = 2 * i + 1;
    grid.append(bar);
  });
}

export function enlarge(label, active, click) {
  const title = active ? 'Restore panes' : 'Enlarge ' + label;
  return h(
    'button',
    { type: 'button', class: 'pane-size', title, 'aria-label': title, onclick: click },
    h(
      'svg',
      {
        width: 16,
        height: 16,
        viewBox: '0 0 20 20',
        'aria-hidden': 'true',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
      h('path', {
        d: active ? 'M3 7h4V3m6 0v4h4m0 6h-4v4m-6 0v-4H3' : 'M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5',
      }),
    ),
    active ? 'Restore' : '',
  );
}
