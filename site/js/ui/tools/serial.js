// Serial monitor and plotter: talks to an Arduino, ESP32 or Pico over USB.
import { h, icon, toast } from '../dom.js';
import { save } from '../../data/zip.js';
import { seg } from '../tools.js';

const COLORS = ['#ffcf4a', '#5fd0c4', '#f58db5', '#9db6ff', '#ffac7d', '#b6e36a'];
const RATES = [9600, 19200, 38400, 57600, 74880, 115200, 230400, 460800, 921600];
// "a:1 b:2", "a=1,b=2", "1 2 3", "E 120 118": every number gets a name.
export function parseLine(line) {
  const out = [];
  const named = [...line.matchAll(/([A-Za-z_][\w.\- ]*?)\s*[:=]\s*(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)/g)];
  if (named.length) {
    for (const m of named) out.push([m[1].trim(), Number(m[2])]);
    return out;
  }
  const w = line.trim().split(/[\s,;]+/);
  const head = w.length > 1 && !/^-?[\d.]/.test(w[0]) ? `${w.shift()} ` : '';
  if (!w.length || !w.every((x) => /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(x))) return [];
  w.forEach((x, i) => out.push([`${head}${w.length > 1 || head ? i + 1 : 'value'}`.trim(), Number(x)]));
  return out;
}

export default async function serial(root) {
  const can = 'serial' in navigator;
  let port = null;
  let reader = null;
  let demo = 0;
  let on = false;
  let rate = 115200;
  let end = '\n';
  let buf = '';
  let pause = false;
  const lines = [];
  const series = new Map();
  const t0 = performance.now();
  let n = 0;
  let bytes = 0;
  const status = h(
    'p',
    { class: 'tool-state', role: 'status' },
    can
      ? 'Plug in your board, then press Connect and choose it in the list.'
      : globalThis.isSecureContext === false
        ? 'Browsers allow USB devices only on pages with https, or on localhost. This page has neither. You can still try the pretend board.'
        : 'This browser cannot reach USB devices. On a computer, Chrome, Edge, Opera and Firefox 151 or newer can. You can still try the pretend board.',
  );
  const out = h('div', { class: 'ser-log', role: 'log', tabindex: 0, 'aria-label': 'What the board sends' });
  const cv = h('canvas', { role: 'img', 'aria-label': 'Numbers over the last 20 seconds' });
  const legend = h('div', { class: 'plot-legend' });
  const inp = h('input', {
    type: 'text',
    'aria-label': 'Send a line',
    placeholder: 'Type and press Enter, for example: M 0.2 0.2',
    onkeydown: (e) => {
      if (e.key === 'Enter') {
        send(inp.value);
        inp.value = '';
      }
    },
  });
  const con = h(
    'button',
    { type: 'button', class: 'btn', disabled: !can, onclick: () => (on ? stop() : connect()) },
    'Connect',
  );
  const dtr = h(
    'button',
    {
      type: 'button',
      class: 'mini',
      onclick: async () => {
        if (!port) return;
        await port.setSignals({ dataTerminalReady: false, requestToSend: true });
        await new Promise((r) => {
          setTimeout(r, 120);
        });
        await port.setSignals({ dataTerminalReady: true, requestToSend: false });
        add('(board restarted)', 'me');
      },
    },
    icon('reset', 16),
    'Restart the board',
  );
  root.append(
    h(
      'div',
      { class: 'tool-bar' },
      con,
      h(
        'label',
        { class: 'field' },
        h('span', {}, 'Speed (baud)'),
        h(
          'select',
          {
            onchange: (e) => {
              rate = Number(e.target.value);
              if (on && port) toast('Disconnect and connect again to use the new speed');
            },
          },
          RATES.map((r) => h('option', { value: String(r), selected: r === rate }, String(r))),
        ),
      ),
      seg(
        'Line end when sending',
        [
          ['\n', 'LF'],
          ['\r\n', 'CR LF'],
          ['', 'none'],
        ],
        end,
        (v) => {
          end = v;
        },
      ),
      h('span', { class: 'gap' }),
      h(
        'button',
        { type: 'button', class: 'mini', onclick: () => (demo ? stop() : pretend()) },
        'Try a pretend board',
      ),
      dtr,
    ),
    status,
    h(
      'div',
      { class: 'ser' },
      h(
        'div',
        { class: 'ser-top' },
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: (e) => {
              pause = !pause;
              e.currentTarget.lastChild.textContent = pause ? 'Go on' : 'Hold';
            },
          },
          icon('pause', 15),
          h('span', {}, 'Hold'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              lines.length = 0;
              out.replaceChildren();
              series.clear();
            },
          },
          'Clear',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () =>
              save(
                'serial.txt',
                `${lines.map((l) => `${l[0].toFixed(3)}\t${l[1]}`).join('\n')}\n`,
                'text/plain',
              ),
          },
          icon('save', 15),
          'Save the text',
        ),
        h(
          'button',
          { type: 'button', class: 'mini', onclick: () => save('serial.csv', csv(), 'text/csv') },
          icon('save', 15),
          'Save the numbers',
        ),
        legend,
      ),
      h(
        'div',
        { class: 'ser-split' },
        h('div', { class: 'plot-box' }, cv),
        h(
          'div',
          { class: 'ser-text' },
          out,
          h(
            'div',
            { class: 'ser-send' },
            inp,
            h(
              'button',
              {
                type: 'button',
                class: 'mini go',
                onclick: () => {
                  send(inp.value);
                  inp.value = '';
                },
              },
              'Send',
            ),
          ),
        ),
      ),
    ),
    h(
      'details',
      { class: 'deep con-deep' },
      h('summary', {}, icon('layers', 20), h('span', {}, 'How your board should send its numbers')),
      h('div', {
        class: 'prose',
        html: '<p>Any of these lines is drawn as curves. The name in front becomes the name of the curve.</p><div class="code"><pre><code>left:0.21 right:0.24\nspeed=0.52, goal=0.50\nE 1204 1198\n23.5</code></pre></div><p>In an Arduino sketch: <code>Serial.print("left:"); Serial.println(speedLeft);</code></p><p>Only one program can use the port at a time. Close the Arduino IDE, and stop your ROS node, or connecting fails.</p>',
      }),
    ),
  );
  function add(text, cls = '') {
    const t = (performance.now() - t0) / 1000;
    if (!cls) {
      lines.push([t, text]);
      if (lines.length > 50000) lines.shift();
      for (const [k, v] of parseLine(text)) {
        let s = series.get(k);
        if (!s) {
          if (series.size >= COLORS.length) continue;
          s = { c: COLORS[series.size], d: [] };
          series.set(k, s);
        }
        s.d.push([t, v]);
        if (s.d.length > 20000) s.d.shift();
      }
    }
    if (pause) return;
    const end2 = out.scrollTop + out.clientHeight > out.scrollHeight - 30;
    out.append(h('div', { class: cls }, text || ' '));
    if (++n > 600) out.firstChild.remove();
    if (end2) out.scrollTop = 1e9;
  }
  const take = (s) => {
    buf += s;
    const parts = buf.split(/\r?\n/);
    buf = parts.pop();
    for (const l of parts) add(l);
    if (buf.length > 4000) {
      add(buf);
      buf = '';
    }
  };
  const csv = () =>
    `time_s,name,value\n${[...series]
      .flatMap(([k, s]) => s.d.map(([t, v]) => [t, k, v]))
      .sort((a, b) => a[0] - b[0])
      .map((r) => `${r[0].toFixed(3)},${r[1]},${r[2]}`)
      .join('\n')}\n`;
  async function connect() {
    try {
      port = await navigator.serial.requestPort();
    } catch {
      return;
    }
    try {
      await port.open({ baudRate: rate });
    } catch (e) {
      status.textContent = `The port could not be opened: ${/busy|open/i.test(e.message) ? 'another program is using it. Close the Arduino IDE and stop your ROS nodes.' : e.message} On Linux, your user must be in the group dialout.`;
      port = null;
      return;
    }
    on = true;
    con.textContent = 'Disconnect';
    const i = port.getInfo();
    status.textContent = `Connected with ${rate} baud${i.usbVendorId ? `, USB ${i.usbVendorId.toString(16).padStart(4, '0')}:${(i.usbProductId || 0).toString(16).padStart(4, '0')}` : ''}. Strange characters mean that the speed is wrong.`;
    const dec = new TextDecoder();
    const lost = () => {
      status.textContent = 'The board was unplugged.';
      stop(true);
    };
    port.addEventListener?.('disconnect', lost);
    while (on && port?.readable) {
      reader = port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          bytes += value.length;
          take(dec.decode(value, { stream: true }));
        }
      } catch (e) {
        if (on) add(`(${e.message})`, 'me');
      } finally {
        reader.releaseLock();
      }
    }
  }
  async function send(text) {
    if (demo) {
      add(`> ${text}`, 'me');
      board.hear(text);
      return;
    }
    if (!port?.writable) {
      toast('Connect a board first');
      return;
    }
    add(`> ${text}`, 'me');
    const w = port.writable.getWriter();
    try {
      await w.write(new TextEncoder().encode(text + end));
    } catch (e) {
      add(`(${e.message})`, 'me');
    } finally {
      w.releaseLock();
    }
  }
  async function stop(gone) {
    on = false;
    con.textContent = 'Connect';
    clearInterval(demo);
    demo = 0;
    try {
      await reader?.cancel();
    } catch {
      /* the board is gone */
    }
    try {
      if (!gone) await port?.close();
    } catch {
      /* already closed */
    }
    port = null;
    if (!gone) status.textContent = 'Disconnected.';
  }
  // Two motors with a speed controller, as in the page about microcontrollers.
  const board = {
    goal: [0, 0],
    v: [0, 0],
    heard: 0,
    hear(t) {
      const m = /^M\s+(-?[\d.]+)\s+(-?[\d.]+)/.exec(t);
      if (m) {
        this.goal = [Number(m[1]), Number(m[2])];
        this.heard = performance.now();
      } else take(`unknown command: ${t}\n`);
    },
  };
  function pretend() {
    status.textContent =
      'This is a pretend board with two motors. Send it "M 0.3 0.2". After five seconds without a command it stops by itself.';
    take('motor board ready\n');
    demo = setInterval(() => {
      if (performance.now() - board.heard > 5000) board.goal = [0, 0];
      board.v = board.v.map((v, i) => v + (board.goal[i] - v) * 0.12);
      take(
        `left:${(board.v[0] + (Math.random() - 0.5) * 0.012 * (Math.abs(board.v[0]) > 0.01)).toFixed(3)} right:${(board.v[1] + (Math.random() - 0.5) * 0.012 * (Math.abs(board.v[1]) > 0.01)).toFixed(3)} battery:${(11.8 - Math.abs(board.v[0] + board.v[1]) * 0.6).toFixed(2)}\n`,
      );
    }, 50);
  }
  let raf = 0;
  const draw = () => {
    raf = requestAnimationFrame(draw);
    if (pause) return;
    const b = cv.parentElement.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const q = Math.min(2, devicePixelRatio || 1);
    const W = b.width;
    const H = b.height;
    if (cv.width !== Math.round(W * q) || cv.height !== Math.round(H * q)) {
      cv.width = Math.round(W * q);
      cv.height = Math.round(H * q);
    }
    const c = cv.getContext('2d');
    c.setTransform(q, 0, 0, q, 0, 0);
    c.clearRect(0, 0, W, H);
    const now = (performance.now() - t0) / 1000;
    let lo = Infinity;
    let hi = -Infinity;
    for (const s of series.values())
      if (!s.off)
        for (const [t, v] of s.d)
          if (t > now - 20) {
            lo = Math.min(lo, v);
            hi = Math.max(hi, v);
          }
    c.font = '500 13px "M PLUS 1", system-ui';
    c.fillStyle = '#b1b3b8';
    if (lo === Infinity) {
      c.textAlign = 'center';
      c.fillText('Numbers appear here as curves.', W / 2, H / 2);
      return;
    }
    if (hi - lo < 1e-9) {
      lo -= 0.5;
      hi += 0.5;
    }
    const m = (hi - lo) * 0.08;
    lo -= m;
    hi += m;
    const X = (t) => 50 + ((t - now + 20) / 20) * (W - 62);
    const Y = (v) => 8 + ((hi - v) / (hi - lo)) * (H - 32);
    const g = 10 ** Math.floor(Math.log10((hi - lo) / 4));
    const st = [1, 2, 5, 10].map((x) => x * g).find((x) => (hi - lo) / x < 6) || g * 10;
    c.textAlign = 'right';
    for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) {
      c.strokeStyle = '#34373c';
      c.beginPath();
      c.moveTo(50, Y(v));
      c.lineTo(W - 12, Y(v));
      c.stroke();
      c.fillText(String(Number(v.toPrecision(4))), 44, Y(v) + 4);
    }
    c.textAlign = 'center';
    for (let s = 20; s >= 0; s -= 5) c.fillText(s ? `-${s} s` : 'now', Math.min(W - 24, X(now - s)), H - 6);
    c.lineWidth = 2;
    for (const s of series.values()) {
      if (s.off) continue;
      c.strokeStyle = s.c;
      c.beginPath();
      let go = false;
      for (const [t, v] of s.d) {
        if (t < now - 20) continue;
        if (go) c.lineTo(X(t), Y(v));
        else c.moveTo(X(t), Y(v));
        go = true;
      }
      c.stroke();
    }
    const key = [...series.keys()].join('|');
    if (legend.key !== key) {
      legend.key = key;
      legend.replaceChildren(
        ...[...series].map(([k, s]) => {
          s.val = h('b');
          return h(
            'button',
            {
              type: 'button',
              style: { '--c': s.c },
              title: 'Show or hide',
              onclick: () => {
                s.off = !s.off;
              },
            },
            `${k} `,
            s.val,
          );
        }),
      );
    }
    for (const s of series.values())
      if (s.val) s.val.textContent = s.off ? 'hidden' : String(s.d.at(-1)?.[1] ?? '');
  };
  raf = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(raf);
    stop();
  };
}
