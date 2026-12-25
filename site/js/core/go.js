// Going to another page from code. The router in main.js listens.
import { pathOf } from './routes.js';

/** go('#tools/recording') does the same as a click on such a link. */
export function go(name) {
  const path = pathOf(name) || name;
  globalThis.dispatchEvent(new CustomEvent('go', { detail: path }));
}
