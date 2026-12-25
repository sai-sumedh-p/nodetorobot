// Puts an engine terminal on screen with xterm.js.
import { toClipboard } from './dom.js';
let lib = null;
export function loadXterm() {
  lib ??= (async () => {
    const [x, f] = await Promise.all([
      import('../../vendor/xterm/xterm.mjs'),
      import('../../vendor/xterm/addon-fit.mjs'),
    ]);
    if (!document.querySelector('link[data-xterm]')) {
      const l = document.createElement('link');
      l.rel = 'stylesheet';
      l.href = new URL('../../vendor/xterm/xterm.css', import.meta.url).href;
      l.dataset.xterm = '';
      document.head.append(l);
      await new Promise((r) => {
        l.onload = l.onerror = r;
      });
    }
    return { Terminal: x.Terminal, FitAddon: f.FitAddon };
  })();
  return lib;
}
export const TERM_THEME = {
  background: '#17181a',
  foreground: '#ecebe6',
  cursor: '#ffc21a',
  cursorAccent: '#17181a',
  selectionBackground: '#ffc21a55',
  black: '#17181a',
  red: '#ff7d6b',
  green: '#5ad6a0',
  yellow: '#ffcf4a',
  blue: '#8fb0ff',
  magenta: '#f58db5',
  cyan: '#5fd0c4',
  white: '#ecebe6',
  brightBlack: '#8b8d92',
  brightRed: '#ff9c8d',
  brightGreen: '#7fe3b8',
  brightYellow: '#ffdc7d',
  brightBlue: '#afc6ff',
  brightMagenta: '#ffaccb',
  brightCyan: '#8be2d8',
  brightWhite: '#ffffff',
};

export async function mountTerminal(el, tty, { size = 14.5, label = 'Terminal' } = {}) {
  const { Terminal, FitAddon } = await loadXterm();
  if (document.fonts)
    await Promise.race([
      document.fonts.load(`${size}px "M PLUS 1 Code"`),
      new Promise((r) => {
        setTimeout(r, 1200);
      }),
    ]);
  const t = new Terminal({
    fontFamily: '"M PLUS 1 Code", ui-monospace, Menlo, monospace',
    fontSize: size,
    lineHeight: 1.22,
    letterSpacing: 0,
    theme: TERM_THEME,
    cursorBlink: true,
    scrollback: 3000,
    allowProposedApi: true,
    screenReaderMode: false,
    macOptionIsMeta: true,
  });
  const fit = new FitAddon();
  t.loadAddon(fit);
  t.open(el);
  t.textarea?.setAttribute('aria-label', label);
  // Stay at the last line unless the reader has scrolled up on purpose.
  let follow = true;
  let dead = false;
  const end = () => {
    if (follow && !dead) t.scrollToBottom();
  };
  const look = () =>
    setTimeout(() => {
      if (dead) return;
      const b = t.buffer.active;
      follow = b.viewportY >= b.baseY;
    }, 80);
  for (const n of ['wheel', 'touchmove', 'pointerup']) el.addEventListener(n, look, { passive: true });
  const refit = () => {
    if (!el.clientWidth || !el.clientHeight) return;
    fit.fit();
    tty.resize(t.cols, t.rows);
    end();
  };
  refit();
  if (tty.transcript) t.write(tty.transcript, end);
  tty.onData = (s) => t.write(s, end);
  t.onData((d) => {
    follow = true;
    tty.input(d);
  });
  // Copy and paste with Ctrl+Shift+C / V, and Ctrl+C when text is selected.
  t.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    if (/^Page(Up|Down)$|^(Home|End)$/.test(e.key)) look();
    const c = e.ctrlKey || e.metaKey;
    if (c && e.key.toLowerCase() === 'c' && t.hasSelection()) {
      toClipboard(t.getSelection());
      t.clearSelection();
      return false;
    }
    if (c && e.shiftKey && e.key.toLowerCase() === 'v') return false;
    if (c && ['k', 'p'].includes(e.key.toLowerCase()) && e.shiftKey) return false;
    return true;
  });
  const ro = new ResizeObserver(refit);
  ro.observe(el);
  return {
    term: t,
    refit,
    focus: () => t.focus(), // xterm still finishes work it has queued, so it is taken apart a little later.
    dispose() {
      dead = true;
      ro.disconnect();
      tty.onData = null;
      setTimeout(() => t.dispose(), 600);
    },
  };
}
