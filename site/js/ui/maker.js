// Who made this site. The facts come from config.js.
import { h, icon } from './dom.js';
import { CONFIG } from '../../config.js';

const ICONS = {
  GitHub:
    'M10 1.6a8.4 8.4 0 00-2.7 16.4c.4.1.6-.2.6-.4v-1.5c-2.3.5-2.8-1-2.8-1-.4-1-.9-1.2-.9-1.2-.8-.5 0-.5 0-.5.8.1 1.3.9 1.3.9.7 1.3 2 .9 2.4.7.1-.5.3-.9.5-1.1-1.9-.2-3.8-.9-3.8-4.2 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.2 0 0 .7-.2 2.3.9a8 8 0 014.2 0c1.6-1.1 2.3-.9 2.3-.9.5 1.1.2 2 .1 2.2.5.6.9 1.4.9 2.3 0 3.3-2 4-3.9 4.2.3.3.6.8.6 1.6v2.3c0 .2.2.5.6.4A8.4 8.4 0 0010 1.6z',
  LinkedIn:
    'M4.3 2.5a1.9 1.9 0 110 3.8 1.9 1.9 0 010-3.8zM2.7 7.7h3.2v9.8H2.7zM8 7.7h3v1.4c.5-.9 1.6-1.7 3.1-1.7 3 0 3.6 2 3.6 4.6v5.5h-3.2v-4.9c0-1.2 0-2.7-1.6-2.7s-1.8 1.3-1.8 2.6v5H8z',
};
const mark = (label) =>
  ICONS[label]
    ? h(
        'svg',
        { viewBox: '0 0 20 20', width: 18, height: 18, 'aria-hidden': 'true', fill: 'currentColor' },
        h('path', { d: ICONS[label] }),
      )
    : icon('link', 18);

/** The card with the person behind the site. Null if config.js names nobody. */
export function makerCard() {
  const { name, role, links = [] } = CONFIG.developer || {};
  if (!name) return null;
  const good = links.filter((l) => Array.isArray(l) && l[1].startsWith('https://'));
  return h(
    'article',
    { class: 'maker' },
    h('p', { class: 'maker-label' }, 'Built by'),
    h('h3', {}, name),
    role && h('p', { class: 'maker-role' }, role),
    h(
      'p',
      {},
      'I wanted to learn ROS 2 and did not know where to begin. The documentation is huge, and nothing told me what to do first. So I made the place that I was looking for: you start in a minute, and a robot answers.',
    ),
    CONFIG.ai &&
      h(
        'p',
        { class: 'fine' },
        `The idea, the decisions and the direction are mine. The code and the texts were written by ${CONFIG.ai}.`,
      ),
    h(
      'div',
      { class: 'row' },
      good.map(([label, url]) =>
        h('a', { class: 'btn', href: url, rel: 'me noopener', target: '_blank' }, mark(label), label),
      ),
    ),
  );
}
