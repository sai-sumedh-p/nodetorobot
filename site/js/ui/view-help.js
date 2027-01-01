// The same view can appear in a lesson, a lab, or a standalone file viewer.
// Only offer a terminal when the enclosing page provides one.
import { h } from './dom.js';
const actions = new WeakMap();
export const connectTerminal = (el, onclick, label = 'Go to terminal') => actions.set(el, { onclick, label });
export function emptyView(el, text) {
  const action = actions.get(el);
  return h(
    'div',
    { class: 'view-guide' },
    h('p', {}, text),
    action && h('button', { type: 'button', class: 'mini', onclick: action.onclick }, action.label),
  );
}
