// Medals in the style of the kit: flat plastic discs with a thick outline.
import { h } from './dom.js';
const COLOR = {
  gold: ['#ffc21a', '#ffe08a'],
  silver: ['#c3c8ce', '#e8ebee'],
  bronze: ['#d98a4b', '#f0bd94'],
};
export function medal(kind, size = 40) {
  const el = h('span', { class: `medal${kind ? '' : ' none'}`, 'aria-hidden': 'true' });
  const [a, b] = COLOR[kind] || ['none', 'none'];
  const ink = 'var(--ink)';
  el.innerHTML = kind
    ? `<svg viewBox="0 0 48 56" width="${size}" height="${(size * 56) / 48}"><path d="M14 2h20l-5 17H19z" fill="#3d6bf0" stroke="${ink}" stroke-width="3" stroke-linejoin="round"/><circle cx="24" cy="35" r="18" fill="${a}" stroke="${ink}" stroke-width="3"/><circle cx="24" cy="35" r="11.5" fill="${b}" stroke="${ink}" stroke-width="2"/><path d="M24 27.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2-3.8-3.6 5.2-.7z" fill="${ink}"/></svg>`
    : `<svg viewBox="0 0 48 56" width="${size}" height="${(size * 56) / 48}"><circle cx="24" cy="35" r="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-dasharray="5 5"/></svg>`;
  return el;
}
