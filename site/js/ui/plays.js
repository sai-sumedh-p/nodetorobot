// Pictures to play with: move a slider and see what changes. Each one is a
// plain function from its settings to a picture and a sentence, so it can be
// tested without a browser and shared as a link with its settings.
//   ctl: [key, label, min, max, step, start, unit]   a slider
//        [key, label, [choices], start]              a choice
//        [key, label]                                a button; press(s, key)
import { h, icon, inline, copy } from './dom.js';
import { COLORS as C } from './pics.js';

const INK = 'var(--pic-ink)';
const D = 180 / Math.PI;
const f1 = (x) => x.toFixed(1);
const f2 = (x) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(2);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const T = (x, y, s, o = {}) =>
  h(
    'text',
    {
      x,
      y,
      'text-anchor': o.a || 'start',
      'font-size': o.z || 15,
      class: `${o.mono ? 'mono' : ''}${o.b ? ' bold' : ''}${o.mute ? ' mute' : ''}`,
      stroke: 'none',
      fill: o.fill || null,
    },
    s,
  );
const R = (x, y, w, hh, fill, o = {}) =>
  h('rect', {
    x,
    y,
    width: Math.max(0, w),
    height: Math.max(0, hh),
    rx: o.r ?? 8,
    fill: C[fill] || fill || 'none',
    stroke: o.line === 0 ? 'none' : o.stroke || null,
    'stroke-dasharray': o.dash ? '3 8' : null,
    opacity: o.alpha,
  });
const O = (x, y, r, fill, o = {}) =>
  h('circle', {
    cx: x,
    cy: y,
    r,
    fill: C[fill] || fill || 'none',
    stroke: o.line === 0 ? 'none' : null,
    'stroke-width': o.w,
    opacity: o.alpha,
  });
const P = (d, o = {}) =>
  h('path', {
    d,
    fill: C[o.fill] || o.fill || 'none',
    stroke: C[o.c] || o.c || (o.line === 0 ? 'none' : null),
    'stroke-width': o.w,
    'stroke-dasharray': o.dash ? '3 8' : null,
    opacity: o.alpha,
  });
const path = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
const arrow = (x0, y0, x1, y1, o = {}) => {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const q = (d) => `${(x1 - 11 * Math.cos(a - d)).toFixed(1)} ${(y1 - 11 * Math.sin(a - d)).toFixed(1)}`;
  return P(`M${x0} ${y0}L${x1} ${y1}M${q(0.5)}L${x1} ${y1}L${q(-0.5)}`, o);
};
// A robot from above, looking to the right when a is 0.
const bot = (x, y, a, fill = 'yellow', z = 1) =>
  h(
    'g',
    { transform: `translate(${x} ${y}) rotate(${(-a * D).toFixed(1)}) scale(${z})` },
    R(-20, -24, 26, 9, 'dark', { r: 4 }),
    R(-20, 15, 26, 9, 'dark', { r: 4 }),
    R(-26, -17, 50, 34, fill, { r: 11 }),
    O(13, 0, 4.5, 'dark', { line: 0 }),
  );
const rnd = (seed) => {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

export const PLAYS = {
  // ---- how programs talk ----
  resolve: {
    title: 'What is the full name?',
    size: [660, 150],
    ctl: [
      ['name', 'Name in the code', ['scan', '/scan', '~/status'], 'scan'],
      ['ns', 'Namespace of the node', ['none', '/left'], '/left'],
      ['map', 'Remapping at the start', ['none', 'scan:=front_scan'], 'none'],
    ],
    draw(s) {
      const ns = s.ns === 'none' ? '' : s.ns;
      const full =
        s.name[0] === '~' ? `${ns}/driver${s.name.slice(1)}` : s.name[0] === '/' ? s.name : `${ns}/${s.name}`;
      const hit = s.map !== 'none' && full === `${ns}/scan`;
      const end = hit ? `${ns}/front_scan` : full;
      const box = (x, t, v, c) => [
        R(x, 34, 196, 74, c, { r: 12 }),
        T(x + 98, 62, t, { a: 'middle', z: 14, fill: '#1a1712' }),
        T(x + 98, 90, v, { a: 'middle', mono: 1, b: 1, z: v.length > 18 ? 14 : 16, fill: '#1a1712' }),
      ];
      return {
        pic: [
          box(4, 'in the code', s.name, 'ivory'),
          arrow(204, 71, 228, 71),
          box(232, 'complete name', full, 'yellow'),
          arrow(432, 71, 456, 71),
          box(460, 'what is used', end, 'lime'),
        ],
        say: `${s.name[0] === '/' ? 'The slash in front means "complete already". The namespace has no effect.' : s.name[0] === '~' ? 'The `~` stands for the name of the node itself.' : ns ? 'A name without a slash gets the namespace in front.' : 'Without a namespace, only a slash is added.'}${s.map === 'none' ? '' : hit ? ' Then the remapping fits and changes it.' : ` The remapping looks for \`${ns}/scan\` and does not find it, so nothing changes.`}`,
      };
    },
  },
  match: {
    title: 'Do they connect?',
    size: [660, 190],
    ctl: [
      ['pr', 'Sender: delivery', ['reliable', 'best effort'], 'best effort'],
      ['pd', 'Sender: old messages', ['forgets', 'keeps the last'], 'forgets'],
      ['sr', 'Listener: delivery', ['reliable', 'best effort'], 'reliable'],
      ['sd', 'Listener: old messages', ['forgets', 'keeps the last'], 'forgets'],
    ],
    draw(s) {
      const r = s.sr === 'reliable' && s.pr === 'best effort';
      const d = s.sd === 'keeps the last' && s.pd === 'forgets';
      const ok = !r && !d;
      const late = s.sd === 'keeps the last' && s.pd === s.sd;
      return {
        pic: [
          R(8, 44, 196, 100, 'yellow', { r: 14 }),
          T(106, 74, 'Sender', { a: 'middle', b: 1, z: 18, fill: '#1a1712' }),
          T(106, 100, s.pr, { a: 'middle', fill: '#1a1712' }),
          T(106, 122, s.pd === 'forgets' ? 'volatile' : 'transient local', { a: 'middle', fill: '#1a1712' }),
          R(456, 44, 196, 100, ok ? 'lime' : 'white', { r: 14 }),
          T(554, 74, 'Listener', { a: 'middle', b: 1, z: 18, fill: '#1a1712' }),
          T(554, 100, s.sr, { a: 'middle', fill: '#1a1712' }),
          T(554, 122, s.sd === 'forgets' ? 'volatile' : 'transient local', { a: 'middle', fill: '#1a1712' }),
          ok
            ? [arrow(212, 94, 446, 94), [0.25, 0.5, 0.75].map((k) => O(212 + 234 * k, 94, 7, 'yellow'))]
            : [
                P('M212 94H300M360 94H446', { dash: 1 }),
                P('M314 78l32 32M346 78l-32 32', { c: 'red', w: 7 }),
              ],
        ],
        say: ok
          ? `They connect.${late ? ' And a listener that starts later gets the last message at once.' : s.pd === 'keeps the last' && s.sd === 'forgets' ? ' But the listener did not ask for old messages, so a late start misses them.' : ''}`
          : `They do not connect, and no message arrives. ${r ? 'The listener demands *reliable*, but the sender only offers *best effort*.' : ''}${r && d ? ' And the' : d ? 'The' : ''}${d ? ' listener wants the last message from before it started, and the sender keeps none.' : ''}`,
      };
    },
  },
  // ---- moving ----
  turn: {
    title: 'One direction, three ways to write it',
    size: [660, 230],
    ctl: [['yaw', 'Turn the robot', -180, 180, 5, 90, '°']],
    draw(s) {
      const a = s.yaw / D;
      const z = Math.sin(a / 2);
      const w = Math.cos(a / 2);
      const cx = 128;
      const cy = 118;
      const arc = Array.from({ length: 25 }, (_, i) => [
        cx + 78 * Math.cos((a * i) / 24),
        cy - 78 * Math.sin((a * i) / 24),
      ]);
      const row = (y, t, v) => [T(300, y, t, { z: 16 }), T(470, y, v, { mono: 1, b: 1, z: 17 })];
      return {
        pic: [
          P(`M${cx} ${cy}H${cx + 104}`, { dash: 1 }),
          T(cx + 110, cy + 5, '0°', { mute: 1 }),
          P(path(arc), { c: 'red', w: 5 }),
          arrow(cx, cy, cx + 96 * Math.cos(a), cy - 96 * Math.sin(a)),
          bot(cx, cy, a),
          row(70, 'degrees', `${s.yaw}°`),
          row(104, 'radians', a.toFixed(3)),
          row(138, 'quaternion x, y', '0, 0'),
          row(172, 'quaternion z, w', `${z.toFixed(3)}, ${w.toFixed(3)}`),
        ],
        say: `${s.yaw === 0 ? 'Not turned at all: `w` is 1 and the rest is 0. Forgetting this 1 is a classic mistake.' : `${s.yaw > 0 ? 'Left (counter-clockwise) is positive.' : 'Right (clockwise) is negative.'} \`z = sin(${s.yaw}°/2)\` and \`w = cos(${s.yaw}°/2)\`. ${Math.abs(s.yaw) === 180 ? 'Half a turn left and half a turn right are the same direction.' : ''}`}`,
      };
    },
  },
  wheels: {
    title: 'Two wheels, one path',
    size: [660, 280],
    ctl: [
      ['l', 'Left wheel', -0.5, 0.5, 0.05, 0.2, 'm/s'],
      ['r', 'Right wheel', -0.5, 0.5, 0.05, 0.4, 'm/s'],
    ],
    draw(s) {
      const W = 0.3;
      const v = (s.l + s.r) / 2;
      const om = (s.r - s.l) / W;
      const pts = [];
      let x = 0;
      let y = 0;
      let a = 0;
      for (let i = 0; i <= 120; i++) {
        pts.push([x, y]);
        x += v * Math.cos(a) * 0.03;
        y += v * Math.sin(a) * 0.03;
        a += om * 0.03;
      }
      const k = 105;
      const X = 330;
      const Y = 140;
      const S = pts.map(([p, q]) => [clamp(X + p * k, 20, 640), clamp(Y - q * k, 16, 264)]);
      const rad = Math.abs(om) > 1e-6 ? Math.abs(v / om) : Infinity;
      return {
        pic: [
          P(path(S), { c: 'blue', w: 5, dash: 1 }),
          bot(X, Y, 0, 'ivory'),
          Math.hypot(x, y) > 0.05 || Math.abs(a) > 0.05 ? bot(...S.at(-1), a, 'yellow') : null,
          T(18, 28, `linear.x = ${f2(v)} m/s`, { mono: 1, b: 1 }),
          T(18, 52, `angular.z = ${f2(om)} rad/s`, { mono: 1, b: 1 }),
        ],
        say:
          !v && !om
            ? 'Both wheels stand still.'
            : !v
              ? 'The wheels turn against each other: the robot spins on the spot.'
              : !om
                ? `Both wheels are equally fast: straight ${v > 0 ? 'ahead' : 'back'}.`
                : `A circle with a radius of ${f2(rad)} m, to the ${om * v > 0 ? 'left' : 'right'}. A message \`Twist\` holds just these two numbers, and the driver works out the wheels.`,
      };
    },
  },
  drift: {
    title: 'A small mistake grows',
    size: [660, 290],
    ctl: [
      ['e', 'Error in the size of the left wheel', -5, 5, 0.5, 2, '%'],
      ['n', 'Rounds', 1, 4, 1, 1, ''],
    ],
    draw(s) {
      const W = 0.3;
      const leg = 2;
      const run = (err) => {
        const pts = [[0, 0]];
        let x = 0;
        let y = 0;
        let a = 0;
        const go = (l, r, n) => {
          for (let i = 0; i < n; i++) {
            const dl = (l / n) * (1 + err / 100);
            const dr = r / n;
            const d = (dl + dr) / 2;
            a += (dr - dl) / W;
            x += d * Math.cos(a);
            y += d * Math.sin(a);
            pts.push([x, y]);
          }
        };
        const q = (Math.PI / 4) * W;
        for (let i = 0; i < 4 * s.n; i++) {
          go(leg, leg, 20);
          go(-q, q, 6);
        }
        return pts;
      };
      const A = run(0);
      const B = run(s.e);
      const all = [...A, ...B];
      const x0 = Math.min(...all.map((p) => p[0]));
      const x1 = Math.max(...all.map((p) => p[0]));
      const y0 = Math.min(...all.map((p) => p[1]));
      const y1 = Math.max(...all.map((p) => p[1]));
      const k = Math.min(300 / (x1 - x0), 236 / (y1 - y0));
      const M = ([p, q]) => [330 + (p - (x0 + x1) / 2) * k, 146 - (q - (y0 + y1) / 2) * k];
      const e = Math.hypot(B.at(-1)[0] - A.at(-1)[0], B.at(-1)[1] - A.at(-1)[1]);
      return {
        pic: [
          P(path(A.map(M)), { c: 'teal', w: 6 }),
          P(path(B.map(M)), { c: 'red', w: 4, dash: 1 }),
          O(...M(A.at(-1)), 9, 'teal'),
          O(...M(B.at(-1)), 9, 'red'),
          O(20, 26, 7, 'teal'),
          T(36, 31, 'where it really is'),
          O(20, 52, 7, 'red'),
          T(36, 57, 'where it thinks it is'),
        ],
        say: s.e
          ? `After ${8 * s.n} metres the robot is wrong by **${f2(e)} m**. The angle does most of the damage: every later metre goes in a wrong direction.`
          : 'With perfect wheels both paths are the same. No real robot has perfect wheels.',
      };
    },
  },
  fuse: {
    title: 'Whom do you trust?',
    size: [660, 270],
    ctl: [['k', 'Trust in the gyro', 0, 100, 1, 50, '%']],
    draw(s) {
      const r = rnd(7);
      const N = 240;
      const tau = 10 ** (s.k / 28 - 1.6);
      const al = s.k >= 100 ? 1 : tau / (tau + 0.05);
      const truth = [];
      const gyro = [];
      const acc = [];
      const est = [];
      let g = 0;
      let e = 0;
      for (let i = 0; i < N; i++) {
        const t = i * 0.05;
        const tr = 20 * Math.sin(t * 0.9) + 8 * Math.sin(t * 2.3);
        const rate = 18 * Math.cos(t * 0.9) + 18.4 * Math.cos(t * 2.3) + 2.6;
        const a = tr + gauss(r) * 7;
        g += rate * 0.05;
        e = i ? al * (e + rate * 0.05) + (1 - al) * a : a;
        truth.push(tr);
        gyro.push(g);
        acc.push(a);
        est.push(e);
      }
      const err = est.reduce((n, x, i) => n + Math.abs(x - truth[i]), 0) / N;
      const L = (v) => path(v.map((y, i) => [14 + (i / N) * 632, 140 - clamp(y, -48, 52) * 2.3]));
      return {
        pic: [
          P(L(acc), { c: 'pink', w: 1.6 }),
          P(L(gyro), { c: 'orange', w: 3, dash: 1 }),
          P(L(truth), { c: 'steel', w: 9, alpha: 0.5 }),
          P(L(est), { c: 'blue', w: 4 }),
          ...[
            ['steel', 'truth', 20],
            ['pink', 'accelerometer', 130],
            ['orange', 'gyro alone', 312],
            ['blue', 'both together', 468],
          ].flatMap(([c, t, x]) => [O(x, 254, 7, c), T(x + 14, 259, t)]),
        ],
        say: `Average error: **${f1(err)}°**. ${s.k < 25 ? 'The accelerometer shakes with every bump.' : s.k > 88 ? 'The gyro is smooth, but slowly runs away, and nobody corrects it.' : 'The gyro gives the quick movements, the accelerometer pulls it back over time.'}`,
      };
    },
  },
  pid: {
    title: 'Tune a controller',
    size: [660, 280],
    ctl: [
      ['p', 'P: pull towards the goal', 0, 40, 0.5, 6, ''],
      ['i', 'I: add up what is left', 0, 30, 0.5, 0, ''],
      ['d', 'D: brake', 0, 12, 0.25, 0.5, ''],
      ['w', 'Weight that pulls back', 0, 5, 0.5, 2, ''],
    ],
    draw(s) {
      let x = 0;
      let v = 0;
      let I = 0;
      const pts = [];
      const dt = 0.005;
      let peak = 0;
      let last = 0;
      for (let k = 0; k <= 1200; k++) {
        const e = 1 - x;
        I = clamp(I + e * dt, -3, 3);
        const u = clamp(s.p * e + s.i * I - s.d * v, -30, 30) - s.w;
        v += (u - 0.6 * v) * dt;
        x += v * dt;
        peak = Math.max(peak, x);
        if (Math.abs(1 - x) > 0.03) last = k * dt;
        if (k % 6 === 0) pts.push([44 + (k / 1200) * 600, 214 - clamp(x, -0.55, 1.95) * 104]);
      }
      const wild = last > 5.9 && Math.abs(v) > 0.25;
      const miss = 1 - x;
      return {
        pic: [
          P('M44 110H644', { c: 'teal', dash: 1 }),
          T(48, 101, 'goal', { fill: C.teal, b: 1 }),
          P('M44 20V262M44 214H644', { w: 2 }),
          T(640, 234, '6 seconds', { a: 'end', mute: 1 }),
          P(path(pts), { c: 'blue', w: 5 }),
        ],
        say:
          !s.p && !s.i
            ? 'Without P and I nothing pulls, and the weight wins.'
            : wild
              ? 'It swings and never settles. More D, or less P and I.'
              : last > 5.9
                ? `It stops **${f2(miss)}** short of the goal: P alone cannot hold the weight. A little I adds up the rest.`
                : `Settled after **${f1(last)} s**, ${peak > 1.03 ? `${Math.round((peak - 1) * 100)} % past the goal first` : 'without going past the goal'}.`,
      };
    },
  },
  frames: {
    title: 'One obstacle, three addresses',
    size: [660, 300],
    ctl: [
      ['x', 'Drive the robot', 0, 2, 0.05, 0.6, 'm'],
      ['yaw', 'Turn the robot', -90, 90, 5, 25, '°'],
      ['m', 'Move the laser on the robot', 0, 0.3, 0.05, 0.2, 'm'],
    ],
    draw(s) {
      const k = 170;
      const X = 60;
      const Y = 246;
      const ob = [2.7, 1.0];
      const a = s.yaw / D;
      const rx = s.x;
      const ry = 0.35;
      const to = (px, py, qa) => [
        (ob[0] - px) * Math.cos(qa) + (ob[1] - py) * Math.sin(qa),
        -(ob[0] - px) * Math.sin(qa) + (ob[1] - py) * Math.cos(qa),
      ];
      const b = to(rx, ry, a);
      const lx = rx + s.m * Math.cos(a);
      const ly = ry + s.m * Math.sin(a);
      const l = to(lx, ly, a);
      const S = (x, y) => [X + x * k, Y - y * k];
      const ax = (x, y, q, L = 44) => {
        const [p, r2] = S(x, y);
        return [
          P(`M${p} ${r2}l${L * Math.cos(q)} ${-L * Math.sin(q)}`, { c: 'red', w: 6 }),
          P(`M${p} ${r2}l${-L * Math.sin(q)} ${-L * Math.cos(q)}`, { c: '#12a05a', w: 6 }),
        ];
      };
      const [ox, oy] = S(...ob);
      const pr = ([p, q]) => `x ${f2(p)}, y ${f2(q)}`;
      return {
        pic: [
          ax(0, 0, 0, 56),
          T(X - 4, Y + 28, 'map', { mono: 1, b: 1 }),
          bot(...S(rx, ry), a, 'yellow', 1.15),
          ax(rx, ry, a),
          O(...S(lx, ly), 9, 'dark'),
          P(path([S(lx, ly), S(...ob)]), { dash: 1 }),
          R(ox - 14, oy - 14, 28, 28, 'red', { r: 5 }),
          [
            ['in map', ob],
            ['in base_link', b],
            ['in laser', l],
          ].map(([t, v], i) => [
            T(16, 28 + i * 24, t, { mono: 1, b: 1 }),
            T(136, 28 + i * 24, pr(v), { mono: 1, b: 1 }),
          ]),
        ],
        say: 'The obstacle never moves, and its address in `map` stays the same. Seen from the robot and from the laser it changes with every movement. tf2 does this arithmetic for you.',
      };
    },
  },
  // ---- seeing ----
  scan: {
    title: 'Which number is which direction?',
    size: [660, 290],
    ctl: [['i', 'Number in the list', 0, 35, 1, 22, '']],
    draw(s) {
      const cx = 330;
      const cy = 150;
      const box = [
        [110, 26],
        [560, 26],
        [560, 268],
        [430, 268],
        [430, 220],
        [110, 220],
      ];
      const cast = (a) => {
        let best = 1e9;
        box.forEach((p, i) => {
          const q = box[(i + 1) % box.length];
          const dx = Math.cos(a);
          const dy = -Math.sin(a);
          const ex = q[0] - p[0];
          const ey = q[1] - p[1];
          const den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-9) return;
          const t = ((p[0] - cx) * ey - (p[1] - cy) * ex) / den;
          const u = ((p[0] - cx) * dy - (p[1] - cy) * dx) / den;
          if (t > 0 && u >= 0 && u <= 1) best = Math.min(best, t);
        });
        return best;
      };
      const ang = (i) => -Math.PI + i * (Math.PI / 18);
      const beams = Array.from({ length: 36 }, (_, i) => {
        const a = ang(i);
        const d = cast(a);
        return P(`M${cx} ${cy}L${(cx + Math.cos(a) * d).toFixed(1)} ${(cy - Math.sin(a) * d).toFixed(1)}`, {
          c: i === s.i ? 'red' : 'steel',
          w: i === s.i ? 6 : 1.6,
          alpha: i === s.i ? 1 : 0.6,
        });
      });
      const deg = Math.round(ang(s.i) * D);
      const d = cast(ang(s.i)) / 80;
      return {
        pic: [
          P(`${path(box)}Z`, { w: 5 }),
          beams,
          bot(cx, cy, 0, 'yellow', 0.8),
          T(576, 154, 'front', { b: 1 }),
          arrow(376, 150, 404, 150),
        ],
        say: `\`ranges[${s.i}]\` = **${f2(d)} m**. Its direction is \`angle_min + ${s.i} × angle_increment\` = -180° + ${s.i} × 10° = **${deg}°**. ${deg === 0 ? 'That is straight ahead.' : deg > 0 && deg < 180 ? 'Left is positive.' : Math.abs(deg) === 180 ? 'That is behind the robot.' : 'Right is negative.'}`,
      };
    },
  },
  camera: {
    title: 'How much data is a camera?',
    size: [660, 220],
    ctl: [
      ['size', 'Picture', ['640×480', '1280×720', '1920×1080'], '1280×720'],
      ['fps', 'Pictures per second', 5, 60, 5, 30, ''],
      ['zip', 'Sent as', ['raw', 'JPEG'], 'raw'],
    ],
    draw(s) {
      const [w, hh] = s.size.split('×').map(Number);
      const mb = (w * hh * 3 * s.fps) / 1e6 / (s.zip === 'JPEG' ? 15 : 1);
      const max = 400;
      const X = (v) => 20 + Math.min(1, Math.log10(1 + v) / Math.log10(1 + max)) * 620;
      const mark = (v, t, y) => [
        P(`M${X(v)} 60V${y - 16}`, { dash: 1, w: 2.5 }),
        T(clamp(X(v), 70, 590), y, t, { a: 'middle', z: 14.5 }),
      ];
      return {
        pic: [
          R(20, 60, 620, 52, 'ivory'),
          R(20, 60, X(mb) - 20, 52, mb > 118 ? 'red' : mb > 20 ? 'orange' : 'lime'),
          T(20, 40, `${mb < 10 ? f1(mb) : Math.round(mb)} MB per second`, { b: 1, z: 22 }),
          mark(20, 'good Wi-Fi', 142),
          mark(118, 'gigabit cable', 168),
          mark(380, 'USB 3', 142),
        ],
        say: `One minute of this fills **${f1((mb * 60) / 1000)} GB** of disk. ${mb > 118 ? 'Too much for a network cable. Compress it, or make it smaller.' : mb > 20 ? 'Fine inside one computer and over a cable, too much for Wi-Fi.' : 'That even works over good Wi-Fi.'}`,
      };
    },
  },
  pixel: {
    title: 'From a pixel to a point in space',
    size: [660, 290],
    ctl: [
      ['u', 'Column of the pixel', 0, 640, 10, 480, ''],
      ['z', 'Depth', 0.5, 4, 0.1, 2.5, 'm'],
    ],
    draw(s) {
      const fx = 525;
      const x = ((s.u - 320) * s.z) / fx;
      const k = 62;
      const cx = 330;
      const cy = 262;
      const X = (v) => cx + v * k;
      const Y = (v) => cy - v * k;
      return {
        pic: [
          P(`M${cx} ${cy}L${X(-2.6)} ${Y(4.2)}M${cx} ${cy}L${X(2.6)} ${Y(4.2)}`, { dash: 1 }),
          P(`M${X(-0.61)} ${Y(1)}H${X(0.61)}`, { w: 5, c: 'steel' }),
          T(X(0.61) + 10, Y(1) + 5, 'picture, 640 columns', { mute: 1, z: 14 }),
          P(`M${cx} ${cy}L${X(x)} ${Y(s.z)}`, { c: 'red', w: 4 }),
          O(X((s.u - 320) / fx), Y(1), 7, 'yellow'),
          O(X(x), Y(s.z), 11, 'red'),
          R(cx - 20, cy - 12, 40, 26, 'dark'),
          T(20, 34, `x = ${f2(x)} m`, { mono: 1, b: 1, z: 17 }),
          T(20, 60, `z = ${f2(s.z)} m`, { mono: 1, b: 1, z: 17 }),
        ],
        say: `\`x = (u - cx) · z / fx\` = (${s.u} - 320) · ${f1(s.z)} / 525 = **${f2(x)} m**. The numbers \`cx\` and \`fx\` belong to the lens and come from the calibration. Do this for every pixel, and you have a point cloud.`,
      };
    },
  },
  boxes: {
    title: 'How sure is sure enough?',
    size: [660, 260],
    ctl: [['t', 'Smallest score that counts', 0.1, 0.95, 0.05, 0.5, '']],
    draw(s) {
      const list = [
        [40, 96, 84, 96, 0.94, 1],
        [166, 70, 70, 122, 0.81, 1],
        [282, 104, 76, 88, 0.62, 1],
        [392, 128, 84, 64, 0.55, 0],
        [498, 48, 64, 70, 0.38, 0],
        [560, 122, 74, 70, 0.31, 1],
      ];
      const on = list.filter((b) => b[4] >= s.t - 1e-9);
      const good = on.filter((b) => b[5]).length;
      const bad = on.length - good;
      const cup = (x, y, w, hh) => [
        P(`M${x + 14} ${y + 16}h${w - 38}l-6 ${hh - 26}h${-(w - 50)}z`, { fill: 'ivory' }),
        P(`M${x + w - 24} ${y + 28}c22 0 20 ${hh / 2.6} -4 ${hh / 2.6}`, {}),
      ];
      return {
        pic: [
          P('M10 194H650', { w: 5 }),
          cup(40, 96, 84, 96),
          R(182, 78, 40, 114, 'sky', { r: 12 }),
          cup(282, 104, 76, 88),
          P('M398 190q38 -74 76 0z', { fill: 'steel' }),
          P('M516 116q14 -76 30 0M508 116h46l-8 0', {}),
          R(512, 92, 38, 26, 'orange', { r: 4 }),
          cup(560, 122, 74, 70),
          R(590, 112, 62, 82, 'dark', { r: 6 }),
          on.map((b) => [
            R(b[0], b[1], b[2], b[3], 'none', { stroke: b[5] ? '#12a05a' : C.red, r: 4 }),
            T(b[0] + 2, b[1] - 8, b[4].toFixed(2), { mono: 1, b: 1, z: 14, fill: b[5] ? '#12a05a' : C.red }),
          ]),
          T(20, 236, `found ${good} of 4`, { b: 1, z: 17 }),
          T(200, 236, `${bad} false alarm${bad === 1 ? '' : 's'}`, { b: 1, z: 17 }),
        ],
        say: `${good === 4 ? 'Everything is found, also the cup half behind the box.' : bad === 0 ? `No false alarm, but ${4 - good} thing${good === 3 ? ' is' : 's are'} missed.` : 'Some of both.'} There is no perfect number. A robot that grasps wants few false alarms. A robot that must not run over anybody wants to miss nothing.`,
      };
    },
  },
  loop: {
    title: 'The moment a map snaps together',
    size: [660, 280],
    ctl: [
      ['e', 'Error in every turn', -6, 6, 1, 4, '°'],
      ['close', 'The robot recognises the start', ['not yet', 'yes'], 'not yet'],
    ],
    draw(s) {
      const legs = [
        [0, 3],
        [1, 1.6],
        [2, 3],
        [3, 1.6],
      ];
      const pts = [[0, 0]];
      let a = 0;
      for (const [i, len] of legs) {
        for (let k = 0; k < 8; k++) {
          const p = pts.at(-1);
          pts.push([p[0] + (len / 8) * Math.cos(a), p[1] + (len / 8) * Math.sin(a)]);
        }
        a += Math.PI / 2 + s.e / D;
        void i;
      }
      const end = pts.at(-1);
      const gap = Math.hypot(...end);
      const Q =
        s.close === 'yes'
          ? pts.map((p, i) => [
              p[0] - (end[0] * i) / (pts.length - 1),
              p[1] - (end[1] * i) / (pts.length - 1),
            ])
          : pts;
      const M = ([x, y]) => [150 + x * 118, 228 - y * 112];
      const wall = (d) =>
        path(
          Q.map((p, i) => {
            const q = Q[Math.min(Q.length - 1, i + 1)];
            const o = Q[Math.max(0, i - 1)];
            const b = Math.atan2(q[1] - o[1], q[0] - o[0]);
            return M([p[0] - Math.sin(b) * d, p[1] + Math.cos(b) * d]);
          }),
        );
      return {
        pic: [
          P(wall(0.17), { w: 5 }),
          P(wall(-0.17), { w: 5 }),
          P(path(Q.map(M)), { c: 'blue', dash: 1 }),
          O(...M(Q[0]), 10, 'lime'),
          O(...M(Q.at(-1)), 10, 'red'),
          T(520, 60, 'start', { b: 1 }),
          O(502, 55, 8, 'lime'),
          O(502, 85, 8, 'red'),
          T(520, 90, 'end', { b: 1 }),
        ],
        say:
          s.close === 'yes'
            ? 'The robot sees that this is the place where it began. The gap is shared out over the whole way, and the corridors fit. This is called *loop closure*.'
            : gap > 0.02
              ? `The robot is back at the start, but its map says it is **${f2(gap)} m** away. The corridor would be drawn twice.`
              : 'No error, no gap. That happens only in books.',
      };
    },
  },
  corridor: {
    title: 'Where am I in this corridor?',
    size: [660, 230],
    ctl: [
      ['go', 'Drive one step'],
      ['look', 'Look at the wall'],
      ['new', 'Start again'],
    ],
    init: (s) => {
      const r = rnd((s.seed = (s.seed || 3) + 1));
      Object.assign(s, { r, at: 2.2, n: 0, p: Array.from({ length: 160 }, () => r() * 20) });
    },
    press(s, k) {
      if (k === 'new') {
        this.init(s);
        return;
      }
      if (k === 'go') {
        s.at = (s.at + 1) % 20;
        s.p = s.p.map((x) => (x + 1 + gauss(s.r) * 0.14 + 20) % 20);
        s.n++;
        s.last = 'go';
        return;
      }
      const door = (x) => [2, 5, 14].some((d) => Math.abs(x - d) < 0.85);
      const sees = door(s.at);
      const w = s.p.map((x) => (door(x) === sees ? 0.9 : 0.06));
      const sum = w.reduce((a, b) => a + b, 0);
      const out = [];
      let c = w[0];
      let i = 0;
      const u0 = s.r() / s.p.length;
      for (let m = 0; m < s.p.length; m++) {
        const u = (u0 + m / s.p.length) * sum;
        while (u > c && i < w.length - 1) c += w[++i];
        out.push((s.p[i] + gauss(s.r) * 0.1 + 20) % 20);
      }
      s.p = out;
      s.last = sees ? 'door' : 'wall';
    },
    draw(s) {
      const X = (x) => 20 + x * 31;
      const bins = new Array(40).fill(0);
      for (const x of s.p) bins[Math.min(39, Math.floor(x * 2))]++;
      const groups = bins.reduce((n, b, i) => n + (b >= 7 && !(bins[i - 1] >= 7) ? 1 : 0), 0);
      const near = s.p.filter((x) => Math.abs(x - s.at) < 0.8).length / s.p.length;
      return {
        pic: [
          P('M20 60H640', { w: 5 }),
          [2, 5, 14].map((d) => R(X(d) - 26, 14, 52, 46, 'orange', { r: 4 })),
          bot(X(s.at), 92, 0, 'yellow', 0.72),
          bins.map(
            (b, i) =>
              b &&
              R(20 + i * 15.5 + 1.5, 204 - Math.min(76, b * 2), 12.5, Math.min(76, b * 2), 'blue', {
                r: 3,
                line: 0,
              }),
          ),
          P('M20 206H640', { w: 2.5 }),
          T(20, 226, 'where the robot thinks it is', { z: 14, mute: 1 }),
        ],
        say: `${s.last === 'door' ? 'It sees a door. Guesses that are not next to a door die out.' : s.last === 'wall' ? 'It sees a plain wall. Guesses next to a door die out.' : s.last === 'go' ? 'All guesses move along, and spread a little, because no wheel is perfect.' : 'It has no idea yet: 160 guesses, spread everywhere.'} ${near > 0.75 ? '**Now it knows where it is.** This is how AMCL works.' : groups > 1 && s.n ? 'Several places are still possible. Drive on and look again.' : s.n || s.last ? '' : 'Look, drive, look again.'}`,
      };
    },
  },
  grid: {
    title: 'Find the way',
    size: [660, 372],
    ctl: [
      ['r', 'Distance to keep from walls', 0, 2, 1, 1, 'cells'],
      ['clear', 'Remove all walls'],
    ],
    init: (s) => {
      s.w = new Set(['5,1', '5,2', '5,3', '5,4', '5,5', '10,3', '10,4', '10,5', '10,6', '10,7', '10,8']);
    },
    press(s) {
      s.w = new Set();
    },
    tap(s, x, y, first) {
      const c = `${Math.floor((x - 10) / 40)},${Math.floor((y - 6) / 40)}`;
      const [i, j] = c.split(',').map(Number);
      if (i < 0 || j < 0 || i > 15 || j > 8 || c === '1,4' || c === '14,4') return;
      if (first) s.pen = !s.w.has(c);
      if (s.pen) s.w.add(c);
      else s.w.delete(c);
    },
    draw(s) {
      const W = 16;
      const H = 9;
      const key = (i, j) => `${i},${j}`;
      const near = (i, j) => {
        let m = 9;
        for (const c of s.w) {
          const [a, b] = c.split(',').map(Number);
          m = Math.min(m, Math.max(Math.abs(a - i), Math.abs(b - j)));
        }
        return m;
      };
      const cost = (i, j) => {
        const d = near(i, j);
        return d === 0 ? Infinity : d <= s.r ? 1 + 9 / d : 1;
      };
      const start = [1, 4];
      const goal = [14, 4];
      const best = new Map([[key(...start), 0]]);
      const from = new Map();
      const open = [[0, ...start]];
      let seen = 0;
      const done = new Set();
      while (open.length) {
        open.sort((a, b) => a[0] - b[0]);
        const [, i, j] = open.shift();
        if (done.has(key(i, j))) continue;
        done.add(key(i, j));
        seen++;
        if (i === goal[0] && j === goal[1]) break;
        for (const [a, b] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
          [1, 1],
          [1, -1],
          [-1, 1],
          [-1, -1],
        ]) {
          const p = i + a;
          const q = j + b;
          if (
            p < 0 ||
            q < 0 ||
            p >= W ||
            q >= H ||
            cost(p, q) === Infinity ||
            (a && b && (cost(p, j) === Infinity || cost(i, q) === Infinity))
          )
            continue;
          const g = best.get(key(i, j)) + Math.hypot(a, b) * cost(p, q);
          if (g < (best.get(key(p, q)) ?? Infinity)) {
            best.set(key(p, q), g);
            from.set(key(p, q), [i, j]);
            open.push([g + Math.hypot(goal[0] - p, goal[1] - q), p, q]);
          }
        }
      }
      const way = [];
      if (best.has(key(...goal))) for (let c = goal; c; c = from.get(key(...c))) way.unshift(c);
      const Z = ([i, j]) => [30 + i * 40, 26 + j * 40];
      const cells = [];
      for (let i = 0; i < W; i++)
        for (let j = 0; j < H; j++) {
          const d = near(i, j);
          cells.push(
            R(
              11.5 + i * 40,
              7.5 + j * 40,
              37,
              37,
              d === 0 ? '#33363c' : d <= s.r ? '#ffd9b0' : done.has(key(i, j)) ? '#e2ecff' : 'white',
              { r: 5, line: 0 },
            ),
          );
        }
      return {
        pic: [
          R(8, 4, 644, 364, 'ivory', { r: 8 }),
          cells,
          way.length > 1 && P(path(way.map(Z)), { c: 'blue', w: 7 }),
          O(...Z(start), 12, 'yellow'),
          O(...Z(goal), 12, 'lime'),
        ],
        say: `${way.length ? `A way of **${f1(way.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]), 0))} cells**. The planner looked at ${seen} cells (light blue) to find it.` : 'There is no way through.'} Draw or erase walls with the mouse. Orange cells are close to a wall and count more, so the way keeps its distance.`,
      };
    },
  },
  arm: {
    title: 'Where must the joints be?',
    size: [660, 320],
    ctl: [['e', 'Elbow', ['up', 'down'], 'up']],
    init: (s) => {
      s.x = 440;
      s.y = 130;
    },
    tap(s, x, y) {
      s.x = clamp(x, 20, 640);
      s.y = clamp(y, 14, 296);
    },
    draw(s) {
      const L1 = 130;
      const L2 = 110;
      const X = 330;
      const Y = 270;
      const dx = s.x - X;
      const dy = Y - s.y;
      const d = Math.hypot(dx, dy);
      const c = (d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2);
      const ok = Math.abs(c) <= 1;
      const cc = clamp(c, -1, 1);
      const q2 = Math.acos(cc) * (s.e === 'up' ? -1 : 1) * (dx < 0 ? -1 : 1);
      const q1 = Math.atan2(dy, dx) - Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2));
      const e = [X + L1 * Math.cos(q1), Y - L1 * Math.sin(q1)];
      const t = [e[0] + L2 * Math.cos(q1 + q2), e[1] - L2 * Math.sin(q1 + q2)];
      const bar = (a, b, col) => [P(path([a, b]), { w: 24 }), P(path([a, b]), { w: 18, c: col })];
      return {
        pic: [
          P(`M${X - L1 - L2} ${Y}A${L1 + L2} ${L1 + L2} 0 0 1 ${X + L1 + L2} ${Y}`, { dash: 1, w: 2.5 }),
          P('M20 300H640', { w: 5 }),
          R(X - 30, Y + 4, 60, 28, 'dark'),
          bar([X, Y], e, C.sky),
          bar(e, t, C.ivory),
          O(X, Y, 10, 'white'),
          O(...e, 9, 'white'),
          P(`M${s.x - 11} ${s.y}h22M${s.x} ${s.y - 11}v22`, { c: 'red', w: 5 }),
          O(s.x, s.y, 17, 'none'),
        ],
        say: ok
          ? `Shoulder **${Math.round(q1 * D)}°**, elbow **${Math.round(q2 * D)}°**. Most points can be reached in two ways: switch the elbow and look. Drag the target.`
          : `Too ${d > L1 ? 'far away' : 'close'}. There is no answer, and a good program says so instead of guessing.`,
      };
    },
  },
  tree: {
    title: 'What does the robot do now?',
    size: [660, 300],
    ctl: [
      ['plan', 'Is there a way?', ['yes', 'no'], 'yes'],
      ['follow', 'Does following it work?', ['yes', 'no'], 'yes'],
      ['clear', 'Does clearing the map help?', ['yes', 'no'], 'yes'],
    ],
    draw(s) {
      const st = {};
      const steps = [];
      const tick = (id, ok) => {
        st[id] = ok ? 'ok' : 'bad';
        steps.push(id);
        return ok;
      };
      const nav = () => {
        const r = tick('plan', s.plan === 'yes') && tick('follow', s.follow === 'yes');
        st.seq = r ? 'ok' : 'bad';
        return r;
      };
      let r = nav();
      if (!r) {
        if (tick('clear', s.clear === 'yes')) {
          r = true;
          st.again = 1;
        }
      }
      st.root = r ? 'ok' : 'bad';
      const col = (id) => (st[id] === 'ok' ? 'lime' : st[id] === 'bad' ? 'red' : 'white');
      const box = (id, x, y, w, t, sub) => [
        R(x, y, w, 54, col(id), { r: id === 'root' || id === 'seq' ? 12 : 27 }),
        T(x + w / 2, y + (sub ? 25 : 33), t, {
          a: 'middle',
          b: 1,
          z: 16,
          fill: st[id] === 'bad' ? '#fff' : '#1a1712',
        }),
        sub && T(x + w / 2, y + 43, sub, { a: 'middle', z: 13, fill: st[id] === 'bad' ? '#fff' : '#1a1712' }),
        steps.includes(id) && [
          O(x + 4, y + 4, 13, 'dark'),
          T(x + 4, y + 9, String(steps.indexOf(id) + 1), { a: 'middle', b: 1, z: 14, fill: '#fff' }),
        ],
      ];
      return {
        pic: [
          P('M330 66V88H200V108M330 88H550V214', {}),
          P('M200 162V186H100V214M200 186H310V214', {}),
          box('root', 220, 12, 220, 'Recovery', 'if the left fails, do the right'),
          box('seq', 100, 108, 200, 'Sequence', 'one after the other'),
          box('plan', 14, 214, 172, 'Find a way'),
          box('follow', 224, 214, 172, 'Follow it'),
          box('clear', 464, 214, 176, 'Clear the map'),
        ],
        say: r
          ? st.again
            ? 'Something failed, so the tree went to the right side: it clears the map and then **tries the left side again**.'
            : 'Both steps worked. The right side was never needed.'
          : 'Nothing helped. The tree reports **failure** to whoever asked, for example your program.',
      };
    },
  },
  // ---- under the hood ----
  threads: {
    title: 'Who has to wait?',
    size: [660, 230],
    ctl: [
      ['ex', 'Executor', ['one thread', 'two threads'], 'one thread'],
      ['g', 'Callback groups', ['the same', 'one each'], 'the same'],
      ['ms', 'The slow callback takes', 50, 900, 50, 500, 'ms'],
    ],
    draw(s) {
      const N = s.ex === 'one thread' ? 1 : 2;
      const same = s.g === 'the same';
      const busy = new Array(N).fill(0);
      let next = 0;
      const slow = [130, 1130];
      const out = [];
      let lock = 0;
      let late = 0;
      for (let t = 0; t < 2000; t += 5) {
        for (let q = 0; q < N; q++) {
          if (busy[q] > t || (same && lock > t)) continue;
          if (slow.length && slow[0] <= t && !out.some((o) => o.k && o.t + o.d > t)) {
            out.push({ k: 1, t, d: s.ms, q });
            slow.shift();
            busy[q] = t + s.ms;
            lock = Math.max(lock, same ? t + s.ms : 0);
          } else if (next <= t) {
            late = Math.max(late, t - next);
            out.push({ t, d: 30, q });
            busy[q] = t + 30;
            if (same) lock = t + 30;
            next = (Math.floor(t / 200) + 1) * 200;
          }
        }
      }
      const X = (t) => 92 + (t / 2000) * 552;
      return {
        pic: [
          Array.from({ length: N }, (_, q) => [
            T(6, 78 + q * 62, `Thread ${q + 1}`, { b: 1 }),
            P(`M92 ${98 + q * 62}H648`, { w: 2 }),
          ]),
          out.map((o) =>
            R(X(o.t), 54 + o.q * 62, Math.min((o.d / 2000) * 552, 648 - X(o.t)), 42, o.k ? 'red' : 'yellow', {
              r: 5,
            }),
          ),
          Array.from({ length: 11 }, (_, i) => P(`M${X(i * 200)} 28V40`, { w: 2.5 })),
          T(92, 20, 'the timer should run at each mark', { z: 14, mute: 1 }),
          O(110, 206, 8, 'yellow'),
          T(126, 211, 'timer, every 200 ms'),
          O(330, 206, 8, 'red'),
          T(346, 211, 'slow callback'),
        ],
        say:
          late > 60
            ? `The timer is up to **${late} ms late**. ${N === 1 ? 'There is only one thread, so everything waits in line.' : 'Two threads, but both callbacks are in the same group, and a group lets only one in at a time.'}`
            : `The timer runs on time. ${N === 2 && !same ? 'The slow work sits in its own thread and its own group.' : 'The slow callback is short enough to hide between two ticks.'}`,
      };
    },
  },
  offset: {
    title: 'Two clocks that disagree',
    size: [660, 200],
    ctl: [['o', 'The laptop clock is ahead by', -1.5, 1.5, 0.1, 0.6, 's']],
    draw(s) {
      const X = (t) => 560 + t * 52;
      const st = -s.o;
      const ok = st <= 0.02 && st >= -10;
      return {
        pic: [
          P('M20 116H640', { w: 2.5 }),
          R(X(-10), 60, X(0) - X(-10), 40, 'teal', { r: 6 }),
          T((X(-10) + X(0)) / 2, 86, 'positions known to tf2: the last 10 s', {
            a: 'middle',
            b: 1,
            fill: '#1a1712',
          }),
          P(`M${X(-s.o * -1)} 26V146`, { c: ok && s.o <= 0 ? '#12a05a' : 'red', w: 5 }),
          T(clamp(X(s.o), 90, 590), 170, `scan, stamped ${s.o > 0 ? '+' : ''}${f1(s.o)} s`, {
            a: 'middle',
            b: 1,
          }),
          T(X(0), 192, 'now, on the robot', { a: 'middle', mute: 1, z: 14 }),
        ],
        say:
          s.o > 0.02
            ? `The laptop stamps its message **${f1(s.o)} s in the future**. tf2 does not know the robot's position for that moment: \`Lookup would require extrapolation into the future\`.`
            : s.o < -0.02
              ? `The stamp is ${f1(-s.o)} s old. tf2 finds a position for it, but the wrong one: where the robot *was*. No error appears, and obstacles sit in the wrong place.`
              : 'Both clocks agree. Everything fits.',
      };
    },
  },
  states: {
    title: 'Press the buttons in the right order',
    size: [660, 240],
    ctl: [
      ['configure', 'configure'],
      ['activate', 'activate'],
      ['deactivate', 'deactivate'],
      ['cleanup', 'cleanup'],
      ['shutdown', 'shutdown'],
      ['new', 'Start again'],
    ],
    init: (s) => {
      s.st = 'unconfigured';
      s.no = null;
    },
    press(s, k) {
      if (k === 'new') {
        this.init(s);
        return;
      }
      const to = {
        configure: ['unconfigured', 'inactive'],
        activate: ['inactive', 'active'],
        deactivate: ['active', 'inactive'],
        cleanup: ['inactive', 'unconfigured'],
      }[k];
      s.no = null;
      if (k === 'shutdown' && s.st !== 'finalized') s.st = 'finalized';
      else if (to && to[0] === s.st) s.st = to[1];
      else s.no = k;
    },
    draw(s) {
      const B = {
        unconfigured: [10, 80, 176, 'Unconfigured'],
        inactive: [262, 80, 136, 'Inactive'],
        active: [474, 80, 136, 'Active'],
        finalized: [262, 178, 136, 'Finalized'],
      };
      const say = {
        unconfigured: 'The program runs, but has done nothing yet. No topic, no hardware.',
        inactive:
          'Everything is prepared: settings read, camera opened, memory reserved. But it does not work yet and sends nothing.',
        active: 'Now it works: it publishes and reacts.',
        finalized: 'The end. Only destroying the node is left.',
      }[s.st];
      return {
        pic: [
          P('M190 98H254M254 118H190', { w: 2.5 }),
          arrow(190, 98, 256, 98),
          arrow(258, 118, 192, 118),
          arrow(402, 98, 468, 98),
          arrow(470, 118, 404, 118),
          T(223, 88, 'configure', { a: 'middle', z: 13 }),
          T(223, 138, 'cleanup', { a: 'middle', z: 13 }),
          T(435, 88, 'activate', { a: 'middle', z: 13 }),
          T(435, 138, 'deactivate', { a: 'middle', z: 13 }),
          arrow(330, 138, 330, 174),
          Object.entries(B).map(([k, [x, y, w, t]]) => [
            R(x, y, w, 54, k === s.st ? 'yellow' : 'white', { r: 14 }),
            T(x + w / 2, y + 33, t, { a: 'middle', b: 1, z: 17, fill: '#1a1712' }),
          ]),
        ],
        say: `${s.no ? `\`${s.no}\` is not possible from here. ` : ''}${say}`,
      };
    },
  },
  copies: {
    title: 'What does one picture cost?',
    size: [660, 230],
    ctl: [
      ['how', 'The nodes run', ['as separate programs', 'in one container'], 'as separate programs'],
      ['mb', 'Size of a message', 0.5, 8, 0.5, 6, 'MB'],
      ['n', 'Listeners', 1, 5, 1, 3, ''],
    ],
    draw(s) {
      const one = s.how === 'in one container';
      const c = one ? 0 : 1 + s.n;
      const total = c * s.mb * 30;
      const ys = Array.from({ length: s.n }, (_, i) => 24 + i * (182 / Math.max(1, s.n)));
      return {
        pic: [
          one && R(6, 6, 648, 216, 'none', { dash: 1, r: 18 }),
          R(24, 82, 140, 64, 'yellow', { r: 14 }),
          T(94, 120, 'Camera', { a: 'middle', b: 1, z: 18, fill: '#1a1712' }),
          ys.map((y, i) => [
            P(`M170 114C300 114 320 ${y + 16} 470 ${y + 16}`, {
              w: one ? 2.5 : Math.min(16, 2 + s.mb * 1.6),
              c: one ? null : 'orange',
              dash: one,
            }),
            R(476, y, 150, 32, 'white', { r: 10 }),
            T(551, y + 22, `Listener ${i + 1}`, { a: 'middle', b: 1, fill: '#1a1712' }),
          ]),
        ],
        say: one
          ? 'No copy at all. The listeners get a pointer to the same memory. This works when they only read, and when the sender lets go of the message.'
          : `Written once and read ${s.n} time${s.n > 1 ? 's' : ''}: ${c} copies of ${s.mb} MB, 30 times per second. That moves **${total >= 1000 ? `${f1(total / 1000)} GB` : `${Math.round(total)} MB`} per second** through the memory.`,
      };
    },
  },
  late: {
    title: 'How late does the loop start?',
    size: [660, 240],
    ctl: [
      ['load', 'The computer is', ['calm', 'busy'], 'busy'],
      ['prio', 'The loop has', ['normal priority', 'real-time priority'], 'normal priority'],
      ['mem', 'Inside the loop', ['asks for memory', 'never asks for memory'], 'asks for memory'],
    ],
    draw(s) {
      const r = rnd(11);
      const rt = s.prio === 'real-time priority';
      const ms = Array.from({ length: 150 }, () => {
        let x = rt ? 0.02 + r() * 0.05 : 0.06 + r() * 0.12;
        const q = r();
        if (!rt)
          x +=
            s.load === 'busy'
              ? (q < 0.3 ? r() * 4.2 : 0) + (q < 0.05 ? 3.5 * r() : 0)
              : q < 0.05
                ? r() * 1.1
                : 0;
        if (s.mem === 'asks for memory' && r() < 0.05) x += 0.4 + r() * (s.load === 'busy' ? 2.2 : 0.8);
        return x;
      });
      const max = Math.max(...ms);
      const miss = ms.filter((x) => x > 1).length;
      const Y = (v) => 196 - Math.min(1, v / 8) * 170;
      return {
        pic: [
          P('M44 14V198H648', { w: 2.5 }),
          P(`M44 ${Y(1)}H648`, { c: 'red', dash: 1 }),
          T(646, Y(1) - 8, 'too late', { a: 'end', b: 1, fill: C.red }),
          [0, 4, 8].map((v) => T(36, Y(v) + 5, String(v), { a: 'end', z: 13.5, mute: 1 })),
          T(52, 26, 'ms', { z: 13.5, mute: 1 }),
          ms.map((x, i) =>
            P(`M${50 + i * 3.97} 196V${Math.min(194, Y(x)).toFixed(1)}`, { c: x > 1 ? 'red' : 'blue', w: 3 }),
          ),
          T(44, 226, '150 rounds of a loop that should start every 5 ms', { z: 14, mute: 1 }),
        ],
        say: `Worst case **${f1(max)} ms**, too late ${miss} time${miss === 1 ? '' : 's'}. ${miss ? 'The average looks fine, and the arm still jerks. In real-time only the worst round counts.' : 'Boring, and that is the goal.'} (An example to show the idea, not a measurement.)`,
      };
    },
  },
  // ---- your own robot ----
  which: {
    title: 'Which one for me?',
    size: [660, 120],
    ctl: [
      [
        'pc',
        'My computer',
        ['Ubuntu 26.04', 'Ubuntu 24.04', 'Ubuntu 22.04', 'Windows 11', 'Mac', 'Raspberry Pi 4 or 5'],
        'Windows 11',
      ],
      ['why', 'I want to', ['learn', 'use a robot that runs Humble', 'help to develop ROS 2'], 'learn'],
    ],
    draw(s) {
      const [d, how] =
        s.why === 'use a robot that runs Humble'
          ? [
              'Humble',
              'Use the same version as the robot, in a container if your Ubuntu is newer. Humble ends in May 2027, so plan the move.',
            ]
          : s.why === 'help to develop ROS 2'
            ? ['Rolling', 'Rolling changes every week. Take it only when you work on ROS 2 itself.']
            : {
                'Ubuntu 26.04': [
                  'Lyrical',
                  'The newest long-term version, straight from the package list. Supported until May 2031.',
                ],
                'Ubuntu 24.04': [
                  'Jazzy',
                  'It has ready packages for your Ubuntu and is supported until May 2029. Lyrical would need Ubuntu 26.04 or a container.',
                ],
                'Ubuntu 22.04': [
                  'a newer Ubuntu first',
                  'Only Humble has packages for 22.04, and it ends in May 2027. Move to Ubuntu 26.04 and take Lyrical.',
                ],
                'Windows 11': [
                  'Lyrical in WSL',
                  'WSL gives you Ubuntu 26.04 inside Windows. Everything in the courses works there.',
                ],
                Mac: [
                  'Lyrical in a container',
                  'There are no finished packages for macOS. A virtual machine with Ubuntu 26.04 works as well.',
                ],
                'Raspberry Pi 4 or 5': [
                  'Lyrical',
                  'Put the 64-bit Ubuntu 26.04 Server on the card. If your camera or board needs Raspberry Pi OS, use a container.',
                ],
              }[s.pc];
      return {
        pic: [
          R(6, 14, 648, 90, 'yellow', { r: 18 }),
          T(330, 70, d, { a: 'middle', b: 1, z: 34, fill: '#1a1712' }),
        ],
        say: how,
      };
    },
  },
  power: {
    title: 'How long does the battery last?',
    size: [660, 200],
    ctl: [
      ['wh', 'Battery', 10, 200, 5, 55, 'Wh'],
      ['pc', 'Computer', ['microcontroller', 'Raspberry Pi 5', 'Jetson or mini PC'], 'Raspberry Pi 5'],
      ['m', 'Motors, on average', 1, 60, 1, 10, 'W'],
    ],
    draw(s) {
      const pc = { microcontroller: 1, 'Raspberry Pi 5': 8, 'Jetson or mini PC': 20 }[s.pc];
      const sum = pc + s.m + 3;
      const t = (s.wh * 0.8) / sum;
      const W = (v) => (v / sum) * 480;
      let x = 24;
      const seg = (v, c, l) => {
        const r = [
          R(x, 92, W(v), 52, c, { r: 4 }),
          W(v) > 46 && T(x + W(v) / 2, 124, `${v} W`, { a: 'middle', b: 1, fill: '#1a1712' }),
          O(24 + ['a', 'b', 'c'].indexOf(l[0]) * 210 + 8, 176, 8, c),
          T(24 + ['a', 'b', 'c'].indexOf(l[0]) * 210 + 24, 181, l[1]),
        ];
        x += W(v);
        return r;
      };
      return {
        pic: [
          T(24, 56, `${t >= 1 ? `${f1(t)} hours` : `${Math.round(t * 60)} minutes`}`, { b: 1, z: 38 }),
          seg(pc, 'sky', ['a', 'computer']),
          seg(s.m, 'orange', ['b', 'motors']),
          seg(3, 'pink', ['c', 'laser and sensors']),
        ],
        say: `${s.wh} Wh × 0.8 (do not empty it completely) ÷ ${sum} W. ${t < 0.75 ? 'Too short for a day of testing. A bigger battery, or a second one to swap.' : t > 6 ? 'Plenty. A smaller battery would make the robot lighter.' : 'Good for a first robot.'} The computer runs all the time, also when the wheels stand still. (Rough values for planning.)`,
      };
    },
  },
  speed: {
    title: 'Which motor?',
    size: [660, 150],
    ctl: [
      ['d', 'Wheel diameter', 4, 20, 0.5, 7, 'cm'],
      ['n', 'Motor speed with gear', 20, 600, 10, 150, 'rpm'],
    ],
    draw(s) {
      const v = (Math.PI * (s.d / 100) * s.n) / 60;
      const w = clamp(v / 2, 0, 1) * 560;
      return {
        pic: [
          P('M40 112H620', { w: 4 }),
          arrow(40, 112, 40 + w, 112, { c: 'red', w: 7 }),
          O(40, 112 - s.d * 2.2, s.d * 2.2, 'orange'),
          O(40, 112 - s.d * 2.2, 5, 'white'),
          T(620, 40, `${f2(v)} m/s`, { a: 'end', b: 1, z: 30 }),
        ],
        say: `π × ${s.d} cm × ${s.n} ÷ 60. ${v < 0.15 ? 'Very slow. Fine for a table, tiring in a corridor.' : v < 0.8 ? 'A good speed for learning. You walk at about 1.3 m/s.' : v < 1.4 ? 'Walking pace. It needs good brakes and a good laser range.' : 'Faster than you walk. Not for a first robot in a room with people.'} Pick a motor that is about 30 % faster than you need, so it is never at its limit.`,
      };
    },
  },
};

export const startOf = (p) => {
  const s = {};
  for (const c of p.ctl) if (c.length > 2) s[c[0]] = Array.isArray(c[2]) ? c[3] : c[5];
  p.init?.(s);
  return s;
};
const unit = (v, c) =>
  `${Number(v.toFixed(3))}${c[6] ? (c[6] === '°' || c[6] === '%' ? c[6] : ` ${c[6]}`) : ''}`;

// Puts one on the page. `given` holds settings from a shared link: p=2,d=0.5
export function play(name, given = '', where = '') {
  const p = PLAYS[name];
  if (!p) throw new Error(`there is no picture called ${name}`);
  const s = startOf(p);
  for (const kv of decodeURIComponent(given).split(',').filter(Boolean)) {
    const [k, v] = [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)];
    const c = p.ctl.find((x) => x[0] === k);
    if (c && c.length > 2) {
      if (Array.isArray(c[2])) {
        if (c[2].includes(v)) s[k] = v;
      } else if (Number.isFinite(Number(v))) s[k] = clamp(Number(v), c[2], c[3]);
    }
  }
  const pic = h('div', { class: 'play-pic' });
  const say = h('p', { class: 'play-say', 'aria-live': 'polite' });
  const outs = {};
  let svg = null;
  const draw = () => {
    const r = p.draw(s);
    svg = h(
      'svg',
      {
        viewBox: `0 0 ${p.size[0]} ${p.size[1]}`,
        class: `pic${p.tap ? ' can-draw' : ''}`,
        role: 'img',
        'aria-label': r.say.replace(/[*`]/g, ''),
        stroke: INK,
        'stroke-width': 3,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      },
      r.pic.flat(9),
    );
    pic.replaceChildren(svg);
    say.innerHTML = inline(r.say);
    for (const c of p.ctl) if (outs[c[0]]) outs[c[0]]();
  };
  const controls = p.ctl.map((c) => {
    const [k, label] = c;
    if (c.length === 2)
      return h(
        'button',
        {
          type: 'button',
          class: 'mini',
          onclick: () => {
            p.press(s, k);
            draw();
          },
        },
        label,
      );
    if (Array.isArray(c[2])) {
      const bs = c[2].map((v) =>
        h(
          'button',
          {
            type: 'button',
            onclick: () => {
              s[k] = v;
              draw();
            },
          },
          v,
        ),
      );
      outs[k] = () => bs.forEach((b, i) => b.setAttribute('aria-pressed', String(c[2][i] === s[k])));
      return h(
        'div',
        { class: 'play-pick', role: 'group', 'aria-label': label },
        h('span', {}, label),
        h('div', { class: 'play-opts' }, bs),
      );
    }
    const v = h('output', {});
    const inp = h('input', {
      type: 'range',
      min: String(c[2]),
      max: String(c[3]),
      step: String(c[4]),
      value: String(s[k]),
      'aria-label': label,
      oninput: () => {
        s[k] = Number(inp.value);
        draw();
      },
    });
    outs[k] = () => {
      v.textContent = unit(s[k], c);
      inp.setAttribute('aria-valuetext', unit(s[k], c));
    };
    return h('label', { class: 'play-slide' }, h('span', {}, label), v, inp);
  });
  if (p.tap) {
    let on = false;
    const at = (e, first) => {
      const b = svg.getBoundingClientRect();
      p.tap(
        s,
        ((e.clientX - b.left) / b.width) * p.size[0],
        ((e.clientY - b.top) / b.height) * p.size[1],
        first,
      );
      draw();
    };
    pic.addEventListener('pointerdown', (e) => {
      on = true;
      pic.setPointerCapture(e.pointerId);
      at(e, true);
    });
    pic.addEventListener('pointermove', (e) => {
      if (on) at(e, false);
    });
    for (const n of ['pointerup', 'pointercancel'])
      pic.addEventListener(n, () => {
        on = false;
      });
  }
  draw();
  const link = () =>
    `${location.href.split('#')[0]}#${where}/${p.ctl
      .filter((c) => c.length > 2)
      .map((c) => `${c[0]}=${encodeURIComponent(s[c[0]])}`)
      .join(',')}`;
  return h(
    'section',
    { class: 'play', 'aria-label': p.title },
    h(
      'header',
      {},
      h('h2', {}, p.title),
      where && p.ctl.some((c) => c.length > 2)
        ? h(
            'button',
            {
              type: 'button',
              class: 'mini',
              title: 'Copy a link that opens this page with your settings',
              onclick: () => copy(link()),
            },
            icon('link', 16),
            'Copy link',
          )
        : null,
    ),
    pic,
    h('div', { class: 'play-ctl' }, controls),
    say,
  );
}
