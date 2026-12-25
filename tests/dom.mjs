// A very small stand-in for the browser's document. It is enough to draw the
// pictures and pages as text: for tests, and for the static copies of pages.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const VOID = new Set(['input', 'br', 'img', 'hr', 'meta', 'link']);
export class El {
  constructor(tag) {
    this.tagName = tag;
    this.nodeType = 1;
    this.attrs = new Map();
    this.kids = [];
    this.on = {};
    this.style = new Proxy(
      {},
      {
        set: (t, k, v) => {
          t[k] = v;
          return true;
        },
        get: (t, k) =>
          k === 'setProperty'
            ? (a, b) => {
                t[a] = b;
              }
            : t[k],
      },
    );
    this.classList = {
      add: (c) => this.setAttribute('class', `${this.getAttribute('class') || ''} ${c}`.trim()),
      remove() {},
      toggle() {},
      contains: (c) => (this.getAttribute('class') || '').split(' ').includes(c),
    };
  }
  setAttribute(k, v) {
    this.attrs.set(k, String(v));
  }
  getAttribute(k) {
    return this.attrs.get(k) ?? null;
  }
  removeAttribute(k) {
    this.attrs.delete(k);
  }
  append(...k) {
    for (const x of k) this.kids.push(x?.nodeType ? x : { nodeType: 3, text: String(x) });
  }
  replaceChildren(...k) {
    this.kids = [];
    this.append(...k);
  }
  addEventListener(n, f) {
    (this.on[n] ??= []).push(f);
  }
  fire(n, e = {}) {
    for (const f of this.on[n] || []) f({ target: this, currentTarget: this, preventDefault() {}, ...e });
  }
  set innerHTML(v) {
    this.kids = [{ nodeType: 3, raw: String(v) }];
  }
  get innerHTML() {
    return this.kids.map(html).join('');
  }
  set textContent(v) {
    this.kids = [{ nodeType: 3, text: String(v) }];
  }
  get textContent() {
    return this.kids
      .map((k) => (k.nodeType === 3 ? (k.text ?? k.raw.replace(/<[^>]+>/g, '')) : k.textContent))
      .join('');
  }
  get outerHTML() {
    return html(this);
  }
  get children() {
    return this.kids.filter((k) => k.nodeType === 1);
  }
  *all() {
    for (const k of this.children) {
      yield k;
      yield* k.all();
    }
  }
}
function html(n) {
  if (n.nodeType === 3) return n.raw ?? esc(n.text);
  const st = Object.entries(n.style)
    .map(([k, v]) => `${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${v}`)
    .join(';');
  const a = [...n.attrs, ...(st ? [['style', st]] : [])]
    .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${esc(v).replace(/"/g, '&quot;')}"`))
    .join('');
  return `<${n.tagName}${a}>${VOID.has(n.tagName) ? '' : `${n.kids.map(html).join('')}</${n.tagName}>`}`;
}
globalThis.document ??= {
  createElement: (t) => new El(t),
  createElementNS: (_, t) => new El(t),
  createTextNode: (t) => ({ nodeType: 3, text: String(t) }),
  querySelector: () => null,
  addEventListener() {},
};
globalThis.SVGElement ??= class {};
globalThis.matchMedia ??= () => ({ matches: true });
globalThis.location ??= { href: 'https://example.org/', hash: '' };
