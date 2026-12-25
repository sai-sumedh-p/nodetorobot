// A document for Node, so that the functions of the app can draw their pages
// without a browser. Import this before anything from site/js.
import { readFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';

const file = new URL('../../site/index.html', import.meta.url);
/** The front page. It is also the frame for all other pages. */
export const indexHtml = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
export const parse = (html) => parseHTML(html).document;

const window = parseHTML(indexHtml);
for (const k of ['document', 'Element', 'HTMLElement', 'SVGElement', 'Node', 'Event', 'CustomEvent'])
  globalThis[k] = window[k];
class Nothing {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  location: new URL('https://nodetorobot.github.io/'),
  matchMedia: () => ({ matches: true, addEventListener() {} }),
  requestAnimationFrame: () => 0,
  addEventListener() {},
  scrollTo() {},
  IntersectionObserver: Nothing,
  ResizeObserver: Nothing,
});

// The app loads its texts with fetch(). Here they are files.
const web = globalThis.fetch;
globalThis.fetch = async (url, options) =>
  String(url).startsWith('file:') ? new Response(await readFile(new URL(url))) : web(url, options);
