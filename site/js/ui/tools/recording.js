// Recording viewer: opens .mcap and .db3 files and shows them on a timeline.
import { h, icon, toast, fill } from '../dom.js';
import { createMachine } from '../../engine/index.js';
import '../../sim/index.js';
import { Node } from '../../engine/graph.js';
import { isPrim } from '../../engine/types.js';
import { quatRpy } from '../../engine/util.js';
import { drive } from '../../core/drive.js';
import { handoff } from '../../core/notes.js';
import { exportRecording, openRecording } from '../../data/bagfile.js';
import { save } from '../../data/zip.js';
import { RobotView } from '../views.js';
import { nameOf } from '../../data/gather.js';
import { bytesOf, drop, pickFiles, pickFolder } from '../tools.js';
import { go as navigate } from '../../core/go.js';

const BAG = /\.(mcap|db3)(\.zstd)?$|\.bag$/i;

const COLORS = ['#ffcf4a', '#5fd0c4', '#f58db5', '#9db6ff', '#ffac7d', '#b6e36a'];
const KIND = { view: '3D view', plot: 'Plot', msg: 'Message', image: 'Picture', log: 'Log', state: 'States' };
const clock = (ms) => {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`;
};
const TO3D = {
  'sensor_msgs/msg/LaserScan': '/scan',
  'nav_msgs/msg/OccupancyGrid': '/map',
  'nav_msgs/msg/Path': '/plan',
  'sensor_msgs/msg/PointCloud2': '/points',
  'tf2_msgs/msg/TFMessage': '/tf',
};

// "/odom.pose.pose.position.x", "/scan.ranges[180]", "/odom.pose.pose.orientation@yaw"
export function valuePath(text) {
  const at = text.search(/[.@]/);
  const topic = at < 0 ? text : text.slice(0, at);
  const [p, ...ops] = (at < 0 ? '' : text.slice(at)).split('@');
  const keys = [...p.matchAll(/\.(\w+)|\[(-?\d+)\]/g)].map((m) => m[1] ?? Number(m[2]));
  return { topic, keys, ops };
}
export function valueOf(msg, { keys, ops }) {
  let v = msg;
  for (const k of keys) v = typeof k === 'number' && k < 0 ? v?.[v.length + k] : v?.[k];
  for (const o of ops) {
    if (['roll', 'pitch', 'yaw'].includes(o) && v && typeof v === 'object')
      v = quatRpy(v)[{ roll: 0, pitch: 1, yaw: 2 }[o]];
    else if (o === 'deg') v = (v * 180) / Math.PI;
    else if (o === 'abs') v = Math.abs(v);
    else if (o === 'length' && v) v = v.length ?? Math.hypot(v.x || 0, v.y || 0, v.z || 0);
  }
  return typeof v === 'boolean' ? Number(v) : v;
}
function numbers(T, type, pre = '', depth = 0) {
  const out = [];
  if (!T.has(type) || depth > 4) return out;
  for (const f of T.get(type).fields) {
    const p = `${pre}.${f.name}`;
    if (f.arr) {
      if (isPrim(f.type) && !['string', 'wstring'].includes(f.type)) out.push(`${p}[0]`);
      continue;
    }
    if (isPrim(f.type)) {
      if (!['string', 'wstring'].includes(f.type) && !/sec$/.test(f.name)) out.push(p);
    } else if (f.type === 'geometry_msgs/msg/Quaternion')
      out.push(`${p}@yaw`, ...numbers(T, f.type, p, depth + 1));
    else if (!/Time$|Header$/.test(f.type)) out.push(...numbers(T, f.type, p, depth + 1));
  }
  return out;
}

export default async function recording(root) {
  let rec = null;
  let now = 0;
  let playing = false;
  let speed = 1;
  let panels = [];
  let off = null;
  const start = h(
    'div',
    { class: 'rec-start' },
    h('p', {}, 'Drop a file anywhere on this page.'),
    h(
      'div',
      { class: 'row' },
      pickFiles('Open a recording', open, { accept: '.mcap,.db3,.zstd,.bag' }),
      pickFolder('Open a folder', open),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => example() }, 'Show me an example'),
    ),
    h(
      'p',
      { class: 'fine', role: 'status' },
      'ros2 bag record makes a folder. Open that folder, or the .mcap or .db3 file inside it.',
    ),
  );
  const state = start.lastChild;
  const main = h('div', { class: 'rec', hidden: true });
  root.append(start, main);
  drop(root, open, BAG);
  // A long recording comes in several files: trip_0.mcap, trip_1.mcap and so on.
  async function open(list) {
    const all = list.filter((f) => BAG.test(f.name));
    if (!all.length) {
      if (list.length)
        state.textContent =
          'No recording found. Open the folder made by ros2 bag record or choose its .mcap or .db3 file.';
      return;
    }
    const stem = (f) => (f.rel || f.webkitRelativePath || f.name).replace(/_\d+(?=\.\w+(\.zstd)?$)/, '');
    const mine = all
      .filter((f) => stem(f) === stem(all[0]))
      .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const size = mine.reduce((n, f) => n + f.size, 0);
    const name = mine.length > 1 ? `${nameOf(stem(all[0]))} (${mine.length} files)` : all[0].name;
    if (size > 1.5e9) {
      state.textContent = `${name} has ${(size / 1e9).toFixed(1)} GB. That is too much for a browser. Cut out a part first: ros2 bag convert.`;
      return;
    }
    state.textContent = `Reading ${name} (${(size / 1e6).toFixed(1)} MB)…`;
    try {
      load(await openRecording(name, await Promise.all(mine.map(bytesOf))));
      if (all.length > mine.length) toast(`There are ${all.length} recordings here. This is the first one.`);
    } catch (e) {
      state.textContent =
        name + ' could not open. ' + e.message + ' Choose the original recording or open the whole folder.';
    }
  }
  // Lets the simulated robot drive for half a minute and records it.
  async function example() {
    state.textContent = 'A robot is driving through the depot for 30 seconds, just for you…';
    await new Promise((r) => {
      setTimeout(r, 30);
    });
    const sys = createMachine();
    const run = async (c, ms) => {
      const t = sys.newTty({ cols: 120 });
      await t.boot();
      t.submit(c);
      for (let i = 0; i < ms; i += 200) {
        await sys.sched.run(200);
        if (i % 2000 === 0)
          await new Promise((r) => {
            setTimeout(r);
          });
      }
      return t;
    };
    await run('ros2 launch kit_sim world.launch.py', 1600);
    await run('ros2 launch slam_toolbox online_async_launch.py', 2500);
    const r = await run('ros2 bag record -o trip --all', 800);
    const d = await run(
      'ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.35}, angular: {z: 0.0}}"',
      6000,
    );
    d.interrupt();
    await sys.sched.run(300);
    const e = await run(
      'ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.25}, angular: {z: 0.55}}"',
      9000,
    );
    e.interrupt();
    await sys.sched.run(300);
    const g = await run(
      'ros2 topic pub -r 10 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.35}, angular: {z: -0.2}}"',
      11000,
    );
    g.interrupt();
    await sys.sched.run(1500);
    r.interrupt();
    await sys.sched.run(800);
    const plays = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    load(
      await openRecording('trip_through_the_depot.mcap', exportRecording(sys, [...sys.bags.values()][0])),
      plays,
    );
    sys.dispose?.();
  }
  function load(r, plays = false) {
    off?.();
    rec = r;
    now = r.start;
    playing = false;
    start.hidden = true;
    main.hidden = false;
    const len = r.end - r.start;
    const play = h(
      'button',
      { type: 'button', class: 'btn', 'aria-label': 'Play', onclick: () => toggle() },
      icon('play'),
    );
    const time = h('output', { class: 'rec-time' });
    const seek = h('input', {
      type: 'range',
      min: '0',
      max: String(Math.max(1, len)),
      step: '1',
      value: '0',
      'aria-label': 'Time',
      oninput: () => {
        go(r.start + Number(seek.value));
      },
    });
    const toggle = () => {
      playing = !playing;
      if (playing && now >= r.end - 1) go(r.start);
      play.replaceChildren(icon(playing ? 'pause' : 'play'));
      play.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    };
    const box = h('div', { class: 'rec-panels' });
    const empty = h(
      'div',
      { class: 'fine' },
      h('p', {}, 'Choose a topic to read its messages or add a window.'),
      h('button', { class: 'mini', type: 'button', onclick: () => add('msg') }, 'Show messages'),
    );
    const add = (kind, arg) => {
      empty.remove();
      const p = new PANELS[kind](
        {
          rec: r,
          get now() {
            return now;
          },
          go,
          close: () => {
            panels = panels.filter((x) => x !== p);
            p.destroy?.();
            p.el.remove();
            if (!panels.length) box.append(empty);
          },
        },
        arg,
      );
      panels.push(p);
      box.append(p.el);
      p.seek?.(now, true);
    };
    const first = (re) => r.topics.find((t) => re.test(t.type) && t.ok)?.name;
    const rows = r.topics
      .map((t, i) => [t, i])
      .sort((a, b) => (a[0].name < b[0].name ? -1 : 1))
      .map(([t, i]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'rec-topic',
            disabled: !t.ok,
            title: t.ok ? 'Show its messages' : 'This type cannot be decoded',
            onclick: () => add(/Image$/.test(t.type) ? 'image' : 'msg', t.name),
          },
          h('b', {}, t.name),
          h(
            'small',
            {},
            `${t.type.split('/').pop()}, ${t.count} ${t.count === 1 ? 'message' : 'messages'}${t.count > 2 && len ? `, ${hz(r, i)} Hz` : ''}`,
          ),
        ),
      );
    fill(
      main,
      h(
        'div',
        { class: 'rec-top' },
        h(
          'div',
          {},
          h('b', {}, r.name),
          h(
            'span',
            {},
            `${clock(len)}, ${r.msgs.length.toLocaleString('en')} messages, ${(r.bytes / 1e6).toFixed(1)} MB, recorded ${new Date(r.start).toLocaleString()}`,
          ),
        ),
        h('span', { class: 'gap' }),
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              handoff.recording = r;
              navigate('#sandbox');
            },
          },
          icon('term', 16),
          'Play it in the simulator',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              off?.();
              off = null;
              main.hidden = true;
              start.hidden = false;
              state.textContent = '';
            },
          },
          icon('x', 16),
          'Close',
        ),
      ),
      (r.cut || r.notes.length > 0) &&
        h(
          'p',
          { class: 'rec-warn' },
          r.cut
            ? 'The end of this file is missing, probably because the recording was not stopped properly. Everything before it is shown. '
            : '',
          r.notes.slice(0, 3).join(' '),
        ),
      h(
        'div',
        { class: 'rec-main' },
        h('aside', { class: 'rec-side' }, h('h2', {}, `${r.topics.length} topics`), rows),
        h(
          'div',
          { class: 'rec-stage' },
          box,
          h(
            'div',
            { class: 'rec-add' },
            h('span', {}, 'Add a window:'),
            Object.entries(KIND).map(([k, t]) =>
              h('button', { type: 'button', class: 'mini', onclick: () => add(k) }, icon('plus', 15), t),
            ),
          ),
        ),
      ),
      h(
        'div',
        { class: 'rec-bar' },
        play,
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: (e) => {
              speed = { 0.25: 0.5, 0.5: 1, 1: 2, 2: 5, 5: 0.25 }[speed];
              e.currentTarget.textContent = `${speed}×`;
            },
          },
          '1×',
        ),
        seek,
        time,
      ),
    );
    function go(t) {
      now = Math.min(r.end, Math.max(r.start, t));
      seek.value = String(now - r.start);
      time.textContent = `${clock(now - r.start)} / ${clock(len)}`;
      for (const p of panels) p.seek?.(now, true);
    }
    if (first(/TFMessage|LaserScan|OccupancyGrid|PointCloud2/)) add('view');
    const plot =
      [
        'nav_msgs/msg/Odometry',
        'geometry_msgs/msg/Twist',
        'geometry_msgs/msg/TwistStamped',
        'sensor_msgs/msg/Imu',
        'std_msgs/msg/Float64',
        'std_msgs/msg/Float32',
      ]
        .map((t) => r.topics.find((x) => x.type === t && x.count > 1))
        .find(Boolean) || r.topics.find((t) => t.ok && t.count > 1 && numbers(r.types, t.type).length);
    if (plot)
      add(
        'plot',
        numbers(r.types, plot.type)
          .slice(0, plot.type.endsWith('Odometry') ? 2 : 1)
          .map((x) => plot.name + x),
      );
    if (first(/\/Image$|CompressedImage$/)) add('image', first(/\/Image$|CompressedImage$/));
    add('msg', plot?.name || r.topics.find((t) => t.ok)?.name);
    if (first(/interfaces\/msg\/Log$/)) add('log');
    const key = (e) => {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
      if (e.key === ' ' && e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        toggle();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        if (e.target.type === 'range') return;
        e.preventDefault();
        go(now + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 1000 : 100));
      }
    };
    addEventListener('keydown', key);
    let raf = 0;
    let last = performance.now();
    const tick = (t) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(200, t - last);
      last = t;
      if (playing) {
        now = Math.min(r.end, now + dt * speed);
        seek.value = String(now - r.start);
        time.textContent = `${clock(now - r.start)} / ${clock(len)}`;
        for (const p of panels) p.seek?.(now, false);
        if (now >= r.end) toggle();
      }
      for (const p of panels) p.frame?.(dt / 1000);
    };
    raf = requestAnimationFrame(tick);
    go(r.start);
    if (plays) toggle();
    off = () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', key);
      for (const p of panels) p.destroy?.();
      panels = [];
    };
  }
  if (handoff.show) {
    const f = handoff.show;
    handoff.show = null;
    state.textContent = 'Reading your recording…';
    openRecording(f.name, f.bytes).then(load, (e) => {
      state.textContent = e.message + ' Open the recording again or choose Show me an example.';
    });
  }
  return () => off?.();
}
const hz = (r, i) => {
  const a = r.by[i];
  const d = r.msgs[a.at(-1)].t - r.msgs[a[0]].t;
  const f = d ? ((a.length - 1) * 1000) / d : 0;
  return f >= 10 ? Math.round(f) : f.toFixed(1);
};

class Panel {
  constructor(ctx, kind, ...head) {
    this.ctx = ctx;
    this.body = h('div', { class: 'rec-body' });
    this.el = h(
      'section',
      { class: `rec-panel p-${kind}`, 'aria-label': KIND[kind] },
      h(
        'header',
        {},
        h('b', {}, KIND[kind]),
        head,
        h('span', { class: 'gap' }),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn',
            'aria-label': 'Close this window',
            onclick: () => ctx.close(),
          },
          icon('x', 16),
        ),
      ),
      this.body,
    );
  }
  topicPick(want, value, on) {
    const s = h(
      'select',
      { 'aria-label': 'Topic', onchange: () => on(s.value) },
      this.ctx.rec.topics
        .filter((t) => t.ok && want(t))
        .map((t) => h('option', { value: t.name, selected: t.name === value }, t.name)),
    );
    return s;
  }
  index(name) {
    return this.ctx.rec.topics.findIndex((t) => t.name === name);
  }
}

// ---- 3D: the recorded messages go through a small simulated computer ----
class View3 extends Panel {
  constructor(ctx) {
    super(ctx, 'view');
    this.make();
  }
  make() {
    const { rec } = this.ctx;
    this.off?.();
    this.view?.destroy();
    this.body.replaceChildren();
    const sys = (this.sys = createMachine());
    sys.recording = true;
    sys.trip = true; // the picture grows with what the robot sees on its way
    const host = h('div', { class: 'view' });
    this.body.append(host);
    this.view = new RobotView(host, sys, {
      layers: { map: true, tf: false },
      camera: { yaw: -0.6, pitch: 0.85, dist: 7, follow: false },
    });
    const n = new Node(sys, { name: 'recording' });
    this.pubs = new Map();
    const used = new Set();
    rec.topics.forEach((t, i) => {
      if (!t.ok) return;
      const to =
        t.name === '/tf_static'
          ? '/tf_static'
          : t.type === 'std_msgs/msg/String' && /robot_description$/.test(t.name)
            ? '/robot_description'
            : /costmap/.test(t.name) && /OccupancyGrid/.test(t.type)
              ? '/global_costmap/costmap'
              : TO3D[t.type];
      if (!to || (used.has(to) && to !== '/tf')) return;
      used.add(to);
      this.pubs.set(
        i,
        n.pub(to, t.type, ['/tf_static', '/robot_description', '/map'].includes(to) ? 'latched' : 10),
      );
    });
    this.view.onStage = (s) => {
      this.stage = s;
      this.seek(this.ctx.now, true);
    };
    this.d = drive(sys, { onFrame: () => {} });
    this.off = () => this.d.stop();
  }
  seek(t, jump) {
    const { rec } = this.ctx;
    const s = this.stage;
    if (!s) return;
    if (jump || t < this.at) {
      s.rebuild();
      for (const [i, p] of this.pubs) {
        const k = rec.by[i];
        const upto = rec.before(i, t);
        if (upto < 0) continue;
        const from = k.indexOf(upto);
        const many = /TFMessage/.test(rec.topics[i].type) ? 400 : 1;
        for (let j = Math.max(0, from - many + 1); j <= from; j++) this.send(p, k[j]);
      }
    } else
      for (const [i, p] of this.pubs) {
        const k = rec.by[i];
        this.next ??= new Map();
        let j = this.next.get(i) ?? 0;
        while (j < k.length && rec.msgs[k[j]].t <= this.at) j++;
        while (j < k.length && rec.msgs[k[j]].t <= t) this.send(p, k[j++]);
        this.next.set(i, j);
      }
    if (jump) this.next = null;
    this.at = t;
  }
  send(p, i) {
    const m = this.ctx.rec.get(i);
    if (m.error) return;
    p.publish(m);
    if (p.topic?.name === '/scan' || p.name === '/scan') this.stage.scanAt = 1e15;
  }
  frame(dt) {
    if (this.stage) {
      this.stage.scanAt = this.sys.sched.now;
      this.stage.pathAt = this.sys.sched.now;
    }
    this.view.frame(dt);
  }
  destroy() {
    this.off?.();
    this.view?.destroy();
  }
}

// ---- plot: any number over the whole recording ----
class Plot extends Panel {
  constructor(ctx, paths = []) {
    const list = `v${Math.floor(performance.now() * 1000)}`;
    const inp = h('input', {
      type: 'text',
      list,
      placeholder: '/odom.pose.pose.position.x',
      'aria-label': 'Add a value',
      onkeydown: (e) => {
        if (e.key === 'Enter') {
          this.add(inp.value);
          inp.value = '';
        }
      },
      onchange: () => {
        if (inp.value) {
          this.add(inp.value);
          inp.value = '';
        }
      },
    });
    super(
      ctx,
      'plot',
      inp,
      h('button', { type: 'button', class: 'mini', onclick: () => this.csv() }, 'Save as CSV'),
    );
    this.legend = h('div', { class: 'plot-legend' });
    this.cv = h('canvas', { role: 'img', 'aria-label': 'Values over time' });
    this.wrap = h('div', { class: 'plot-box' }, this.cv);
    const options = ctx.rec.topics
      .filter((t) => t.ok)
      .flatMap((t) =>
        numbers(ctx.rec.types, t.type)
          .slice(0, 40)
          .map((p) => t.name + p),
      );
    this.body.append(
      this.legend,
      this.wrap,
      h(
        'datalist',
        { id: list },
        options.map((o) => h('option', { value: o })),
      ),
    );
    this.lines = [];
    this.range = null;
    for (const p of paths) this.add(p);
    this.cv.addEventListener('click', (e) => {
      const b = this.cv.getBoundingClientRect();
      ctx.go(this.t0 + ((e.clientX - b.left - 52) / (b.width - 64)) * (this.t1 - this.t0));
    });
    this.cv.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const b = this.cv.getBoundingClientRect();
        const k = Math.exp(e.deltaY * 0.0015);
        const c = this.t0 + ((e.clientX - b.left - 52) / (b.width - 64)) * (this.t1 - this.t0);
        const a = Math.max(ctx.rec.start, c - (c - this.t0) * k);
        const z = Math.min(ctx.rec.end, c + (this.t1 - c) * k);
        this.range = z - a > 50 ? [a, z] : this.range;
        this.dirty = true;
      },
      { passive: false },
    );
    this.ro = new ResizeObserver(() => {
      this.dirty = true;
    });
    this.ro.observe(this.wrap);
  }
  add(text) {
    const p = valuePath(text.trim());
    const i = this.index(p.topic);
    if (i < 0) {
      toast(`There is no topic ${p.topic}`);
      return;
    }
    if (this.lines.length === COLORS.length) this.lines.shift();
    const { rec } = this.ctx;
    const d = [];
    let old = null;
    for (const k of rec.by[i]) {
      let v = valueOf(rec.get(k), p);
      const t = rec.msgs[k].t;
      if (p.ops.includes('derivative')) {
        const w = v;
        v = old && t > old[0] ? ((w - old[1]) * 1000) / (t - old[0]) : NaN;
        old = [t, w];
      }
      if (typeof v === 'number') d.push([t, v]);
    }
    if (!d.length) {
      toast('That is not a number');
      return;
    }
    const c = COLORS.find((x) => !this.lines.some((l) => l.c === x));
    this.lines.push({ text, d, c });
    this.names();
    this.dirty = true;
  }
  names() {
    this.legend.replaceChildren(
      ...this.lines.map((l) => {
        l.val = h('b');
        return h(
          'button',
          {
            type: 'button',
            title: 'Remove',
            style: { '--c': l.c },
            onclick: () => {
              this.lines = this.lines.filter((x) => x !== l);
              this.names();
              this.dirty = true;
            },
          },
          `${l.text} `,
          l.val,
          icon('x', 14),
        );
      }),
    );
  }
  seek(t) {
    this.at = t;
    this.dirty = true;
  }
  csv() {
    const rows = this.lines.flatMap((l) => l.d.map(([t, v]) => [t, l.text, v])).sort((a, b) => a[0] - b[0]);
    save(
      'values.csv',
      `time_s,name,value\n${rows.map(([t, n, v]) => `${((t - this.ctx.rec.start) / 1000).toFixed(4)},${n},${v}`).join('\n')}\n`,
      'text/csv',
    );
  }
  frame() {
    if (!this.dirty) return;
    const b = this.wrap.getBoundingClientRect();
    if (!b.width || !b.height) return;
    this.dirty = false;
    const { rec } = this.ctx;
    const q = Math.min(2, devicePixelRatio || 1);
    const W = b.width;
    const H = b.height;
    this.cv.width = W * q;
    this.cv.height = H * q;
    const c = this.cv.getContext('2d');
    c.setTransform(q, 0, 0, q, 0, 0);
    const [t0, t1] = this.range || [rec.start, Math.max(rec.end, rec.start + 1)];
    this.t0 = t0;
    this.t1 = t1;
    let lo = Infinity;
    let hi = -Infinity;
    for (const l of this.lines)
      for (const [t, v] of l.d)
        if (t >= t0 && t <= t1 && Number.isFinite(v)) {
          lo = Math.min(lo, v);
          hi = Math.max(hi, v);
        }
    c.font = '500 13px "M PLUS 1", system-ui';
    if (lo === Infinity) {
      c.fillStyle = '#b1b3b8';
      c.textAlign = 'center';
      c.fillText('Type or choose a value above.', W / 2, H / 2);
      return;
    }
    if (hi - lo < 1e-9) {
      lo -= 0.5;
      hi += 0.5;
    }
    const m = (hi - lo) * 0.07;
    lo -= m;
    hi += m;
    const X = (t) => 52 + ((t - t0) / (t1 - t0)) * (W - 64);
    const Y = (v) => 8 + ((hi - v) / (hi - lo)) * (H - 34);
    const nice = (r) => {
      const g = 10 ** Math.floor(Math.log10(r));
      return [1, 2, 5, 10].map((x) => x * g).find((x) => x >= r);
    };
    const sy = nice((hi - lo) / Math.max(2, H / 44));
    c.textAlign = 'right';
    for (let v = Math.ceil(lo / sy) * sy; v <= hi; v += sy) {
      c.strokeStyle = Math.abs(v) < sy / 1e3 ? '#6a6e75' : '#34373c';
      c.beginPath();
      c.moveTo(52, Y(v));
      c.lineTo(W - 12, Y(v));
      c.stroke();
      c.fillStyle = '#b1b3b8';
      c.fillText(String(Number(v.toPrecision(4))), 45, Y(v) + 4);
    }
    const sx = nice((t1 - t0) / 1000 / Math.max(2, W / 90));
    c.textAlign = 'center';
    for (let s = Math.ceil((t0 - rec.start) / 1000 / sx) * sx; s <= (t1 - rec.start) / 1000; s += sx)
      c.fillText(`${Number(s.toPrecision(5))} s`, Math.min(W - 24, X(rec.start + s * 1000)), H - 8);
    c.lineWidth = 2;
    c.lineJoin = 'round';
    for (const l of this.lines) {
      c.strokeStyle = l.c;
      c.beginPath();
      let on = false;
      const step = Math.max(1, Math.floor(l.d.length / (W * 4)));
      for (let i = 0; i < l.d.length; i += step) {
        const [t, v] = l.d[i];
        if (t < t0 - 1e4 || t > t1 + 1e4 || !Number.isFinite(v)) {
          on = false;
          continue;
        }
        if (on) c.lineTo(X(t), Y(v));
        else c.moveTo(X(t), Y(v));
        on = true;
      }
      c.stroke();
      let lo2 = 0;
      let hi2 = l.d.length;
      while (lo2 < hi2) {
        const k = (lo2 + hi2) >> 1;
        if (l.d[k][0] <= this.at) lo2 = k + 1;
        else hi2 = k;
      }
      l.val.textContent = lo2 ? Number(l.d[lo2 - 1][1].toPrecision(5)) : '';
    }
    c.strokeStyle = '#ffffff';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(X(this.at), 4);
    c.lineTo(X(this.at), H - 26);
    c.stroke();
  }
  destroy() {
    this.ro.disconnect();
  }
}

// ---- one message, as text ----
class Message extends Panel {
  constructor(ctx, topic) {
    super(ctx, 'msg');
    this.pick = this.topicPick(
      () => true,
      topic,
      (v) => {
        this.topic = v;
        this.last = -2;
        this.seek(ctx.now, true);
      },
    );
    this.topic = topic || this.pick.value;
    this.el.querySelector('header b').after(this.pick);
    this.pre = h('pre', { tabindex: 0 });
    this.note = h('p', { class: 'fine' });
    this.body.append(this.note, this.pre);
    this.last = -2;
  }
  seek(t) {
    const { rec } = this.ctx;
    const index = this.index(this.topic);
    const i = index < 0 ? -1 : rec.before(index, t);
    if (i === this.last) {
      if (i >= 0) this.age(t, i);
      return;
    }
    this.last = i;
    if (i < 0) {
      const at = rec.by[index]?.[0];
      if (at !== undefined)
        fill(
          this.note,
          'This topic starts later. ',
          h(
            'button',
            { type: 'button', class: 'mini', onclick: () => this.ctx.go(rec.msgs[at].t) },
            'Go to first message',
          ),
        );
      else fill(this.note, missingPanel(this.ctx, 'No messages on this topic.'));
      this.pre.textContent = '';
      return;
    }
    const T = rec.types;
    const type = rec.topics[rec.msgs[i].topic].type;
    const m = rec.get(i);
    this.pre.textContent = m.error
      ? `This message cannot be decoded: ${m.error}`
      : T.toYaml(type, m, { maxArr: 24 });
    this.age(t, i);
  }
  age(t, i) {
    const { rec } = this.ctx;
    const k = rec.msgs[i].topic;
    this.note.textContent = `Number ${rec.by[k].indexOf(i) + 1} of ${rec.by[k].length}, ${((t - rec.msgs[i].t) / 1000).toFixed(2)} s old, ${rec.msgs[i].b.length} bytes`;
  }
}

function missingPanel(ctx, reason) {
  return h(
    'span',
    {},
    reason + ' Choose another topic or window. ',
    h('button', { type: 'button', class: 'mini', onclick: () => ctx.close() }, 'Close window'),
  );
}

// ---- pictures ----
class Picture extends Panel {
  constructor(ctx, topic) {
    super(ctx, 'image');
    this.pick = this.topicPick(
      (t) => /\/(Compressed)?Image$/.test(t.type),
      topic,
      (v) => {
        this.topic = v;
        this.last = -2;
        this.seek(ctx.now);
      },
    );
    this.topic = topic || this.pick.value;
    this.el.querySelector('header b').after(this.pick);
    this.cv = h('canvas', { role: 'img', 'aria-label': 'Picture' });
    this.note = h('p', { class: 'fine' });
    this.body.append(this.cv, this.note);
    if (!this.topic) {
      this.cv.hidden = true;
      this.note.append(missingPanel(ctx, 'There are no pictures in this recording.'));
    }
    this.last = -2;
  }
  async seek(t) {
    if (!this.topic) return;
    const { rec } = this.ctx;
    const k = this.index(this.topic);
    const i = rec.before(k, t);
    if (i === this.last || i < 0) return;
    this.last = i;
    const m = rec.get(i);
    if (m.error) {
      this.note.textContent = m.error;
      return;
    }
    if (m.format !== undefined) {
      try {
        const b = await createImageBitmap(new Blob([Uint8Array.from(m.data)]));
        this.cv.width = b.width;
        this.cv.height = b.height;
        this.cv.getContext('2d').drawImage(b, 0, 0);
        this.note.textContent = `${b.width} × ${b.height}, ${m.format}`;
      } catch {
        this.note.textContent = `The browser cannot draw the format '${m.format}'. Choose a topic with PNG or JPEG pictures.`;
      }
      return;
    }
    const d = toRgba(m);
    if (!d) {
      this.note.textContent = `The encoding '${m.encoding}' is not supported here.`;
      return;
    }
    this.cv.width = m.width;
    this.cv.height = m.height;
    this.cv.getContext('2d').putImageData(new ImageData(d, m.width, m.height), 0, 0);
    this.note.textContent = `${m.width} × ${m.height}, ${m.encoding}`;
  }
}
export function toRgba(m) {
  const { width: w, height: hh, step, encoding: e } = m;
  const b = m.data instanceof Uint8Array ? m.data : Uint8Array.from(m.data);
  const o = new Uint8ClampedArray(w * hh * 4);
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const C = {
    rgb8: [3, 0, 1, 2],
    bgr8: [3, 2, 1, 0],
    rgba8: [4, 0, 1, 2],
    bgra8: [4, 2, 1, 0],
    mono8: [1, 0, 0, 0],
    '8UC1': [1, 0, 0, 0],
    '8UC3': [3, 2, 1, 0],
  }[e];
  const deep = {
    '16UC1': [2, (i) => v.getUint16(i, !m.is_bigendian) / 1000],
    mono16: [2, (i) => v.getUint16(i, !m.is_bigendian) / 8192],
    '32FC1': [4, (i) => v.getFloat32(i, !m.is_bigendian)],
  }[e];
  if (!C && !deep) return null;
  for (let y = 0; y < hh; y++)
    for (let x = 0; x < w; x++) {
      const q = (y * w + x) * 4;
      if (C) {
        const i = y * step + x * C[0];
        o[q] = b[i + C[1]];
        o[q + 1] = b[i + C[2]];
        o[q + 2] = b[i + C[3]];
      } else {
        const z = deep[1](y * step + x * deep[0]);
        const g = Number.isFinite(z) && z > 0 ? 255 - Math.min(1, z / 6) * 215 : 0;
        o[q] = o[q + 1] = o[q + 2] = g;
      }
      o[q + 3] = 255;
    }
  return o;
}

// ---- the log ----
class Log extends Panel {
  constructor(ctx) {
    super(ctx, 'log');
    this.list = h('div', { class: 'log-body', role: 'log', tabindex: 0 });
    this.body.append(this.list);
    const names = { 10: 'debug', 20: 'info', 30: 'warn', 40: 'error', 50: 'fatal' };
    const { rec } = ctx;
    const i = rec.topics.findIndex((t) => /interfaces\/msg\/Log$/.test(t.type));
    this.rows =
      i < 0
        ? []
        : rec.by[i].slice(-3000).map((k) => {
            const m = rec.get(k);
            const t = rec.msgs[k].t;
            const el = h(
              'button',
              { type: 'button', class: `log-row ${names[m.level] || 'info'}`, onclick: () => ctx.go(t) },
              h('span', {}, clock(t - rec.start)),
              h('b', {}, m.name),
              h('p', {}, m.msg),
            );
            return [t, el];
          });
    this.list.append(
      ...(this.rows.length
        ? this.rows.map((r) => r[1])
        : [missingPanel(ctx, 'The topic /rosout was not recorded.')]),
    );
  }
  seek(t) {
    let last = null;
    for (const [at, el] of this.rows) {
      const on = at <= t;
      el.classList.toggle('later', !on);
      if (on) last = el;
    }
    if (last && last !== this.last) {
      this.last = last;
      const b = this.list;
      if (last.offsetTop < b.scrollTop || last.offsetTop > b.scrollTop + b.clientHeight - 40)
        b.scrollTop = last.offsetTop - b.clientHeight / 2;
    }
  }
}

// ---- texts and switches over time ----
class States extends Panel {
  constructor(ctx, text) {
    const list = `s${Math.floor(performance.now() * 1000)}`;
    const { rec } = ctx;
    const fields = (type, pre = '', d = 0) => {
      const out = [];
      if (!rec.types.has(type) || d > 3) return out;
      for (const f of rec.types.get(type).fields) {
        if (f.arr) continue;
        if (['string', 'bool', 'int8', 'uint8', 'byte'].includes(f.type)) out.push(`${pre}.${f.name}`);
        else if (!isPrim(f.type) && !/Time$|Header$/.test(f.type))
          out.push(...fields(f.type, `${pre}.${f.name}`, d + 1));
      }
      return out;
    };
    const options = rec.topics
      .filter((t) => t.ok && !/Log$/.test(t.type))
      .flatMap((t) => fields(t.type).map((p) => t.name + p));
    const inp = h('input', {
      type: 'text',
      list,
      value: text || '',
      placeholder: options[0] || '/state.data',
      'aria-label': 'Value',
      onchange: () => this.set(inp.value),
    });
    super(ctx, 'state', inp);
    this.strip = h('div', { class: 'state-strip' });
    this.body.append(
      this.strip,
      h(
        'datalist',
        { id: list },
        options.map((o) => h('option', { value: o })),
      ),
    );
    if (text || options[0]) {
      inp.value = text || options[0];
      this.set(inp.value);
    } else this.strip.append(missingPanel(ctx, 'There are no texts or switches in this recording.'));
  }
  set(text) {
    const { rec } = this.ctx;
    const p = valuePath(text);
    const i = this.index(p.topic);
    if (i < 0) return;
    const runs = [];
    for (const k of rec.by[i]) {
      let v = rec.get(k);
      for (const x of p.keys) v = v?.[x];
      const s = String(v);
      if (runs.at(-1)?.s !== s) runs.push({ s, t: rec.msgs[k].t });
    }
    const kinds = [...new Set(runs.map((r) => r.s))];
    const len = Math.max(1, rec.end - rec.start);
    this.cur = h('i', { class: 'state-now' });
    this.strip.replaceChildren(
      ...runs.slice(0, 2000).map((r, n) =>
        h(
          'button',
          {
            type: 'button',
            title: r.s,
            style: {
              left: `${((r.t - rec.start) / len) * 100}%`,
              width: `${(((runs[n + 1]?.t ?? rec.end) - r.t) / len) * 100}%`,
              background: COLORS[kinds.indexOf(r.s) % COLORS.length],
            },
            onclick: () => this.ctx.go(r.t),
          },
          r.s,
        ),
      ),
      this.cur,
    );
    this.seek(this.ctx.now);
  }
  seek(t) {
    const { rec } = this.ctx;
    if (this.cur) this.cur.style.left = `${((t - rec.start) / Math.max(1, rec.end - rec.start)) * 100}%`;
  }
}
const PANELS = { view: View3, plot: Plot, msg: Message, image: Picture, log: Log, state: States };
