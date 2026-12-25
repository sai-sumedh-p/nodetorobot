// Angles, quaternions and transforms: type in one form, read all the others.
import { copy, h, icon, inline } from '../dom.js';
import { qrot, quatRpy, rpyQuat, tfInv, tfMul } from '../../engine/util.js';
import { seg } from '../tools.js';

const D = 180 / Math.PI;
const f = (x, n = 4) => {
  const v = Number(x.toFixed(n));
  return String(Object.is(v, -0) ? 0 : v);
};
// q and -q are the same rotation. Tools print the one with a positive w.
const pos = (q) => (q.w < -1e-12 ? { x: -q.x, y: -q.y, z: -q.z, w: -q.w } : q);
const matrix = ({ x, y, z, w }) => [
  [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
];
const num = (label, get, set, step = 'any') => {
  const i = h('input', {
    type: 'number',
    step,
    'aria-label': label,
    oninput: () => {
      if (i.value !== '' && Number.isFinite(Number(i.value))) set(Number(i.value));
    },
  });
  const el = h('label', { class: 'field small' }, h('span', {}, label), i);
  el.show = () => {
    if (document.activeElement !== i) i.value = get();
  };
  return el;
};
export default async function angles(root) {
  // ---- one rotation ----
  let q = rpyQuat(0, 0, Math.PI / 2);
  let unit = 'deg';
  const all = [];
  const note = h('p', { class: 'tool-state', role: 'status' });
  const show = () => {
    for (const e of all) e.show();
    cube();
  };
  const rpy = () => quatRpy(q);
  const setR = (i) => (v) => {
    const a = rpy();
    a[i] = unit === 'deg' ? v / D : v;
    q = pos(rpyQuat(...a));
    note.textContent = '';
    show();
  };
  const R = ['Roll (x)', 'Pitch (y)', 'Yaw (z)'].map((t, i) =>
    num(t, () => f(rpy()[i] * (unit === 'deg' ? D : 1), unit === 'deg' ? 2 : 4), setR(i)),
  );
  const raw = { ...q };
  const Q = ['x', 'y', 'z', 'w'].map((k) =>
    num(
      k,
      () => f(q[k], 5),
      (v) => {
        Object.assign(raw, q, { [k]: v });
        const n = Math.hypot(raw.x, raw.y, raw.z, raw.w);
        if (n < 1e-9) {
          note.textContent =
            'All four numbers are zero. That is no rotation at all, not even "none". "No rotation" is 0, 0, 0, 1.';
          return;
        }
        note.textContent =
          Math.abs(n - 1) > 0.001
            ? `The length of these four numbers is ${f(n, 3)}, it must be 1. I have corrected it.`
            : raw.w < 0
              ? 'The last number is negative. That is fine: with all four signs the other way round, it is the same rotation.'
              : '';
        q = { x: raw.x / n, y: raw.y / n, z: raw.z / n, w: raw.w / n };
        for (const e of all) if (!Q.includes(e)) e.show();
        cube();
      },
    ),
  );
  const mat = h('pre', {});
  mat.show = () => {
    mat.textContent = matrix(q)
      .map((r) => r.map((x) => f(x, 3).padStart(7)).join(' '))
      .join('\n');
  };
  const axis = h('p', {});
  axis.show = () => {
    const a = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    const s = Math.sin(a / 2) * Math.sign(q.w || 1);
    axis.innerHTML = inline(
      a < 1e-6
        ? 'No rotation.'
        : `One turn of **${f(a * D, 1)}°** around the axis (${[q.x, q.y, q.z].map((v) => f(v / s, 2)).join(', ')}).`,
    );
  };
  const text = h('div', { class: 'ang-out' });
  text.show = () => {
    const [r, p, y] = rpy();
    const L = [
      ['In a message', `orientation: {x: ${f(q.x, 5)}, y: ${f(q.y, 5)}, z: ${f(q.z, 5)}, w: ${f(q.w, 5)}}`],
      ['In a URDF', `rpy="${f(r)} ${f(p)} ${f(y)}"`],
      ['Python (SciPy)', `Rotation.from_quat([${[q.x, q.y, q.z, q.w].map((v) => f(v, 5)).join(', ')}])`],
      ['C++ (tf2)', `tf2::Quaternion q; q.setRPY(${f(r)}, ${f(p)}, ${f(y)});`],
    ];
    text.replaceChildren(
      ...L.map(([t, s]) =>
        h(
          'div',
          { class: 'ref-ex' },
          h('span', {}, t),
          h('code', {}, s),
          h(
            'button',
            { type: 'button', class: 'mini', 'aria-label': `Copy: ${t}`, onclick: () => copy(s) },
            icon('copy', 16),
          ),
        ),
      ),
    );
  };
  // Three axes of the turned frame, seen from the front left above.
  const pic = h('div', { class: 'ang-pic' });
  const cube = () => {
    const P = (v) => {
      const a = 0.62;
      const x = v.x * Math.sin(a) - v.y * Math.cos(a);
      const y = v.x * Math.cos(a) + v.y * Math.sin(a);
      return [130 - x * 84 * -1, 134 + y * 40 - v.z * 92];
    };
    const line = (v, c, w, dash) => {
      const [x, y] = P(v);
      return h('path', {
        d: `M130 134L${x.toFixed(1)} ${y.toFixed(1)}`,
        stroke: c,
        'stroke-width': w,
        'stroke-dasharray': dash ? '3 8' : null,
      });
    };
    const E = [
      [{ x: 1, y: 0, z: 0 }, '#e03018', 'x'],
      [{ x: 0, y: 1, z: 0 }, '#12a05a', 'y'],
      [{ x: 0, y: 0, z: 1 }, '#3f6bf0', 'z'],
    ];
    pic.replaceChildren(
      h(
        'svg',
        {
          viewBox: '0 0 260 250',
          class: 'pic',
          role: 'img',
          'aria-label': 'The three axes before and after the rotation',
          'stroke-linecap': 'round',
        },
        E.map(([v, c]) => line(v, c, 3, true)),
        E.map(([v, c, t]) => {
          const r = qrot(q, v);
          const [x, y] = P({ x: r.x * 1.18, y: r.y * 1.18, z: r.z * 1.18 });
          return [
            line(r, c, 8),
            h(
              'text',
              { x, y: y + 5, 'text-anchor': 'middle', 'font-size': 17, class: 'bold', stroke: 'none' },
              t,
            ),
          ];
        }),
      ),
    );
  };
  all.push(...R, ...Q, mat, axis, text);
  // ---- a chain of transforms ----
  const chain = [
    { a: 'map', b: 'base_link', v: [2, 1, 0, 0, 0, 90] },
    { a: 'base_link', b: 'laser', v: [0.2, 0, 0.15, 0, 0, 180] },
  ];
  const rows = h('div', { class: 'chain' });
  const res = h('div', { class: 'ang-out' });
  const tfOf = (c) => ({
    t: { x: c.v[0], y: c.v[1], z: c.v[2] },
    q: rpyQuat(c.v[3] / D, c.v[4] / D, c.v[5] / D),
  });
  const pt = [1, 0, 0];
  const total = () => {
    let t = { t: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } };
    for (const c of chain) t = tfMul(t, tfOf(c));
    const a = chain[0].a;
    const b = chain.at(-1).b;
    const say = (t0, p, c) => {
      const t2 = { t: t0.t, q: pos(t0.q) };
      const e = quatRpy(t2.q);
      return [
        [
          `${c} seen from ${p}`,
          `x ${f(t2.t.x, 3)}  y ${f(t2.t.y, 3)}  z ${f(t2.t.z, 3)}   roll ${f(e[0] * D, 1)}°  pitch ${f(e[1] * D, 1)}°  yaw ${f(e[2] * D, 1)}°`,
        ],
        [
          'As a command',
          `ros2 run tf2_ros static_transform_publisher --x ${f(t2.t.x)} --y ${f(t2.t.y)} --z ${f(t2.t.z)} --qx ${f(t2.q.x, 5)} --qy ${f(t2.q.y, 5)} --qz ${f(t2.q.z, 5)} --qw ${f(t2.q.w, 5)} --frame-id ${p} --child-frame-id ${c}`,
        ],
      ];
    };
    const r = qrot(t.q, { x: pt[0], y: pt[1], z: pt[2] });
    const L = [
      ...say(t, a, b),
      ...say(tfInv(t), b, a).slice(0, 1),
      [
        `The point (${pt.join(', ')}) in ${b} is in ${a}`,
        `x ${f(r.x + t.t.x, 3)}  y ${f(r.y + t.t.y, 3)}  z ${f(r.z + t.t.z, 3)}`,
      ],
    ];
    res.replaceChildren(
      ...L.map(([k, s]) =>
        h(
          'div',
          { class: 'ref-ex' },
          h('span', {}, k),
          h('code', {}, s),
          h(
            'button',
            { type: 'button', class: 'mini', 'aria-label': `Copy: ${k}`, onclick: () => copy(s) },
            icon('copy', 16),
          ),
        ),
      ),
    );
  };
  const drawChain = () => {
    rows.replaceChildren(
      ...chain.map((c, i) =>
        h(
          'div',
          { class: 'chain-row' },
          h('b', {}, `${c.a} → `),
          h('input', {
            type: 'text',
            value: c.b,
            'aria-label': 'Name of the frame',
            onchange: (e) => {
              c.b = e.target.value || `frame_${i + 1}`;
              if (chain[i + 1]) chain[i + 1].a = c.b;
              drawChain();
            },
          }),
          ['x (m)', 'y (m)', 'z (m)', 'roll °', 'pitch °', 'yaw °'].map((t, k) =>
            h(
              'label',
              { class: 'field small' },
              h('span', {}, t),
              h('input', {
                type: 'number',
                step: 'any',
                value: String(c.v[k]),
                oninput: (e) => {
                  c.v[k] = Number(e.target.value) || 0;
                  total();
                },
              }),
            ),
          ),
          chain.length > 1 &&
            h(
              'button',
              {
                type: 'button',
                class: 'icon-btn',
                'aria-label': 'Remove this step',
                onclick: () => {
                  chain.splice(i, 1);
                  chain.forEach((x, k) => {
                    if (k) x.a = chain[k - 1].b;
                  });
                  drawChain();
                },
              },
              icon('x', 16),
            ),
        ),
      ),
    );
    total();
  };
  root.append(
    h(
      'section',
      { class: 'ang' },
      h(
        'header',
        { class: 'row' },
        h('h2', {}, 'One rotation, in every form'),
        seg(
          '',
          [
            ['deg', 'degrees'],
            ['rad', 'radians'],
          ],
          'deg',
          (v) => {
            unit = v;
            show();
          },
        ),
      ),
      h(
        'div',
        { class: 'ang-main' },
        h(
          'div',
          { class: 'ang-forms' },
          h('div', { class: 'row' }, R),
          h('div', { class: 'row' }, Q),
          note,
          axis,
          h(
            'div',
            { class: 'row' },
            [
              ['none', [0, 0, 0]],
              ['left', [0, 0, 90]],
              ['right', [0, 0, -90]],
              ['back', [0, 0, 180]],
              ['down', [0, 90, 0]],
              ['camera, looking forward', [-90, 0, -90]],
            ].map(([t, a]) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'mini',
                  onclick: () => {
                    q = rpyQuat(...a.map((x) => x / D));
                    note.textContent = '';
                    show();
                  },
                },
                t,
              ),
            ),
          ),
        ),
        pic,
        h('div', {}, h('h3', {}, 'As a matrix'), mat),
      ),
      text,
    ),
    h(
      'section',
      { class: 'ang' },
      h('h2', {}, 'A chain of frames'),
      h('p', {}, 'Where is the last frame, seen from the first? This is what tf2 calculates.'),
      rows,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              chain.push({ a: chain.at(-1).b, b: `frame_${chain.length + 1}`, v: [0, 0, 0, 0, 0, 0] });
              drawChain();
            },
          },
          icon('plus', 16),
          'Add a frame',
        ),
        h('span', {}, 'A point in the last frame:'),
        pt.map((_, i) =>
          h('input', {
            type: 'number',
            step: 'any',
            class: 'tiny',
            value: String(pt[i]),
            'aria-label': `Point ${'xyz'[i]}`,
            oninput: (e) => {
              pt[i] = Number(e.target.value) || 0;
              total();
            },
          }),
        ),
      ),
      res,
    ),
  );
  show();
  drawChain();
  return null;
}
