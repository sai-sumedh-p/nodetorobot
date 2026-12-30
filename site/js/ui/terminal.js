// Puts an engine terminal on screen with xterm.js.
import { h, toClipboard } from './dom.js';
import { unsupported, simulatorButton } from './terminal-actions.js';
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

export async function mountTerminal(el, tty, { size = 14.5, label = 'Terminal', findLink, openLink } = {}) {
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
  const clear = () => el.querySelector('.terminal-advice')?.remove();
  const offStart = tty.sys.on('command', (e) => {
    if (e.tty === tty) clear();
  });
  const offDone = tty.sys.on('done', (e) => {
    if (e.tty !== tty) return;
    const text = unsupported(e);
    if (text) el.append(h('div', { class: 'terminal-advice', role: 'status' }, text));
  });
  let off;
  if (findLink) {
    t.registerLinkProvider({
      provideLinks(row, callback) {
        const buffer = t.buffer.active;
        let start = row - 1;
        while (start > 0 && buffer.getLine(start)?.isWrapped) start--;
        let text = buffer.getLine(start)?.translateToString(true) || '';
        for (let i = start + 1; buffer.getLine(i)?.isWrapped; i++)
          text += buffer.getLine(i).translateToString(true);
        const match = findLink(text);
        if (!match) return callback([]);
        const at = (i) => ({ x: 1 + (i % t.cols), y: 1 + start + Math.floor(i / t.cols) });
        callback([
          {
            text: match.text,
            range: { start: at(match.index), end: at(match.index + match.text.length - 1) },
            activate: () => openLink(match),
          },
        ]);
      },
    });
    // A focusable alternative to the mouse links, also for narrow touch screens.
    off = tty.sys.on('done', (entry) => {
      if (entry.tty !== tty) return;
      el.querySelector('.term-location')?.remove();
      if (!entry.code) return;
      const link = entry.out.split('\n').reverse().map(findLink).find(Boolean);
      if (link)
        el.append(
          h(
            'button',
            { type: 'button', class: 'mini term-location', onclick: () => openLink(link) },
            'Open ' + link.path.split('/').pop() + ' · line ' + link.line,
          ),
        );
    });
  }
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
    clear();
    follow = true;
    tty.input(d);
  });
  // Copy and paste with Ctrl+Shift+C / V, and Ctrl+C when text is selected.
  t.attachCustomKeyEventHandler((e) => {
    if (e.type !== 'keydown') return true;
    if (/^Page(Up|Down)$|^(Home|End)$/.test(e.key)) look();
    const c = e.ctrlKey || e.metaKey;
    if (c && e.key.toLowerCase() === 'c' && t.hasSelection()) {
      e.preventDefault(); // or the browser opens its own tools on Ctrl+Shift+C
      toClipboard(t.getSelection());
      t.clearSelection();
      return false;
    }
    if (c && e.shiftKey && e.key.toLowerCase() === 'c') {
      e.preventDefault(); // nothing is selected: then nothing happens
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
      off?.();
      offStart();
      offDone();
      ro.disconnect();
      tty.onData = null;
      setTimeout(() => t.dispose(), 600);
    },
  };
}

// The home and physics demos normally need only one shell. Add a switcher
// only after the learner chooses to leave a running program alone.
export async function smallTerminals(box, first, bar, options) {
  const terms = [];
  let current,
    disposed = false;
  const tabs = h('span', { class: 'small-tabs' });
  const choose = (row) => {
    current = row;
    for (const r of terms) {
      r.host.hidden = r !== row;
      r.button.setAttribute('aria-pressed', String(r === row));
    }
    row.ui?.refit();
  };
  const add = async (tty) => {
    if (!tty) {
      tty = first.sys.newTty();
      await tty.boot();
    }
    const row = { tty, host: h('div', { class: 'term-host' }) };
    row.button = h(
      'button',
      {
        type: 'button',
        class: 'mini',
        onclick: () => {
          choose(row);
          row.ui.focus();
        },
      },
      'T' + (terms.length + 1),
    );
    terms.push(row);
    tabs.append(row.button);
    tabs.hidden = terms.length === 1;
    box.append(row.host);
    choose(row);
    row.ui = await mountTerminal(row.host, tty, options);
    if (disposed) row.ui.dispose();
    return tty;
  };
  bar.append(
    tabs,
    simulatorButton(() => terms.map((row) => row.tty)),
  );
  await add(first);
  return {
    add,
    get tty() {
      return current.tty;
    },
    focus: () => current.ui.focus(),
    dispose() {
      disposed = true;
      for (const r of terms) r.ui?.dispose();
    },
  };
}
