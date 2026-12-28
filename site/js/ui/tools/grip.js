// The dynamics lab: the same try with two robots, one as it should be, and one with your settings.
import { fill, h, icon, toast } from '../dom.js';
import { seg } from '../tools.js';
import { clock, floorplan } from '../lab/floorplan.js';
import { mini, slider } from '../lab/parts.js';
import { NORMAL, SETTINGS } from '../../labs/dynamics.js';
import { MEASURE, TRIALS, manyTrials, trial } from '../../labs/trials.js';
import { fix } from '../../labs/floor.js';
import { save } from '../../data/zip.js';

const SETUPS = {
  'Slippery floor': { grip: 0.08 },
  'Heavy load': { cargo: 15 },
  'Worn wheel': { skew: -4 },
  'Weak battery': { charge: 12, torque: 1.25 },
  'All normal': {},
};
const CURVES = {
  v: ['Speed', 'm/s'],
  slip: ['Slip of the tyres', 'm/s'],
  drift: ['Error of the odometry', 'm'],
  w: ['Turn', 'rad/s'],
  watts: ['Power', 'W'],
  ax: ['Acceleration', 'm/s²'],
};
const ROWS = [
  ['speed', 'Highest speed', 'm/s'],
  ['brake', 'Braking distance', 'm', 'brake'],
  ['delay', 'Time to stop', 's', 'brake'],
  ['impact', 'Speed of the bump', 'm/s', 'impact'],
  ['drift', 'Error of the odometry', 'm'],
  ['slip', 'Most slip', 'm/s'],
  ['energy', 'Energy', 'J'],
];

export default function grip(root, rest, actions) {
  let kind = TRIALS[rest] ? rest : 'brake';
  let mine = { ...NORMAL, ...SETUPS['Slippery floor'] };
  let normal = { ...NORMAL };
  let curve = 'v';
  let a = null; // the robot to compare with
  let b = null; // yours
  let at = 0;
  let view = null;

  const canvas = h('canvas', {
    class: 'lab-3d',
    'aria-label': 'Both robots in 3D. Drag to turn the picture.',
  });
  const plan = floorplan('Both robots from above');
  plan.el.toggleAttribute('hidden', true);
  const read = h('dl', { class: 'lab-read' });
  const say = h('p', { class: 'fine' });
  const chart = h('div', { class: 'lab-chart' });
  const table = h('table', { class: 'lab-table' });
  const verdict = h('p', { class: 'lab-verdict', role: 'status' });
  const many = h('div', { class: 'lab-many' });
  const last = 70; // pictures of a try: seven seconds, ten each

  const value = (f, k) => (k === 'drift' ? Math.hypot(f.odomX - f.x, f.odomY - f.y) : f[k]);
  const draw = () => {
    const i = Math.min(last, Math.floor(at));
    const [f, g] = [b.s.frames[i], a.s.frames[i]];
    const upTo = (s, x) => s.trace.filter((p) => p.time <= x.time);
    const o = { trace: upTo(b.s, f), second: { s: g, trace: upTo(a.s, g) } };
    if (view) view.draw(f, o);
    else plan.draw(f, o);
    fill(
      read,
      [
        ['The program asks', `${f.commandV.toFixed(2)} m/s`],
        ['Speed', `${f.v.toFixed(2)} m/s`],
        ['Slip', `${f.slip.toFixed(2)} m/s`],
        ['Driven', `${f.distance.toFixed(2)} m`],
      ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))),
    );
    const mark = chart.querySelector('.now');
    if (mark) mark.setAttribute('transform', `translate(${40 + i * 8} 0)`);
    film.set(i / 10);
  };
  const time = clock(
    () => {
      at += 0.2;
      if (at >= last) {
        at = last;
        playing(false);
      }
    },
    () => draw(),
  );
  const playing = (on) => {
    if (on && at >= last) at = 0;
    time.go(on);
    fill(play, icon(on ? 'pause' : 'play', 17), on ? 'Pause' : 'Play');
  };
  const play = h('button', { type: 'button', class: 'btn run', onclick: () => playing(!time.on) });
  const film = slider(
    'Time',
    { lo: 0, hi: 7, value: 0, step: 0.1, show: (x) => `${x.toFixed(1)} s` },
    (x) => {
      playing(false);
      at = Math.round(x * 10);
      draw();
    },
  );

  const drawChart = () => {
    const [name, unit] = CURVES[curve];
    const rows = [a, b].map(({ s }) => s.frames.map((f) => value(f, curve)));
    const low = Math.min(0, ...rows.flat());
    const high = Math.max(0.01, ...rows.flat());
    const y = (v) => 150 - (130 * (v - low)) / (high - low);
    const line = (r) => r.map((v, i) => `${40 + i * 8},${y(v).toFixed(1)}`).join(' ');
    fill(
      chart,
      h(
        'svg',
        { viewBox: '0 0 622 180', role: 'img', 'aria-label': `${name} of both robots over seven seconds` },
        [0, 1, 2, 3, 4, 5, 6, 7].map((t) => [
          h('path', { class: 'grid', d: `M${40 + t * 80} 14V156` }),
          h('text', { x: 40 + t * 80, y: 174, 'text-anchor': 'middle' }, `${t} s`),
        ]),
        h('path', { class: 'zero', d: `M40 ${y(0)}H600` }),
        h('text', { x: 34, y: 24, 'text-anchor': 'end' }, fix(high, 1)),
        h('text', { x: 34, y: 154, 'text-anchor': 'end' }, fix(low, 1)),
        h('polyline', { class: 'other', points: line(rows[0]) }),
        h('polyline', { class: 'mine', points: line(rows[1]) }),
        h('path', { class: 'now', d: 'M0 10V156' }),
      ),
      h(
        'p',
        { class: 'lab-key' },
        h('i', { class: 'mine' }),
        'your robot',
        h('i', { class: 'other' }),
        'to compare',
        h('span', {}, unit),
      ),
    );
  };
  const drawTable = () => {
    const [key, name, unit] = MEASURE[kind];
    const [x, y] = [a.stats[key], b.stats[key]];
    verdict.textContent =
      Math.abs(x - y) < 0.004
        ? `${name}: ${y} ${unit}, the same for both robots.`
        : `${name}: ${y} ${unit} for your robot, ${x} ${unit} for ${
            Object.keys(NORMAL).every((k) => normal[k] === NORMAL[k]) ? 'a normal one' : 'the other one'
          }.`;
    fill(
      table,
      h(
        'thead',
        {},
        h('tr', {}, h('th', {}, 'After seven seconds'), h('th', {}, 'Yours'), h('th', {}, 'To compare')),
      ),
      h(
        'tbody',
        {},
        ROWS.filter((r) => !r[3] || r[3] === kind).map(([k, n, u]) =>
          h(
            'tr',
            {},
            h('td', {}, n),
            [b, a].map((t) => h('td', {}, t.stats[k] === null ? 'not yet' : `${t.stats[k]} ${u}`)),
          ),
        ),
      ),
    );
  };
  /** Both tries again, with new settings. from: the picture to go on with. */
  const run = (from = at) => {
    a = trial(normal, kind);
    b = trial(mine, kind);
    at = from;
    say.textContent = TRIALS[kind][1];
    drawChart();
    drawTable();
    draw();
    many.classList.toggle('old', !!many.firstChild);
  };

  const sliders = {};
  const side = h(
    'section',
    { class: 'lab-side', 'aria-label': 'Settings' },
    h('h2', {}, 'Your robot'),
    h(
      'div',
      { class: 'row' },
      Object.entries(SETUPS).map(([name, x]) =>
        mini(null, name, () => {
          mine = { ...NORMAL, ...x };
          for (const [k, s] of Object.entries(sliders)) s.set(mine[k]);
          run(0);
          playing(true);
        }),
      ),
    ),
    SETTINGS.filter(([k]) => k !== 'noise').map(([k, name, unit, lo, hi, step]) => {
      sliders[k] = slider(
        name,
        { lo, hi, value: mine[k], step, show: (x) => `${fix(x, 2)} ${unit}` },
        (v) => {
          mine = { ...mine, [k]: v };
          run();
        },
      );
      return sliders[k];
    }),
    h(
      'div',
      { class: 'row' },
      mini(null, 'Compare with this one from now on', () => {
        normal = { ...mine };
        run();
        toast('The green robot has these settings now');
      }),
      mini('reset', 'Compare with a normal robot', () => {
        normal = { ...NORMAL };
        run();
      }),
    ),
  );

  const try24 = () => {
    const r = manyTrials(mine, kind);
    const [, name, unit] = MEASURE[kind];
    const most = Math.max(0.001, r.worst);
    many.classList.remove('old');
    fill(
      many,
      h(
        'p',
        {},
        h('b', {}, `${name}: `),
        `half of the robots stay below ${r.middle} ${unit}, the worst one has ${r.worst} ${unit}. A good program works with the worst one, too.`,
      ),
      h(
        'svg',
        { viewBox: '0 0 610 170', role: 'img', 'aria-label': `${name} of 24 robots` },
        r.runs.map((x, i) => {
          const v = x.stats[r.key];
          const high = Math.max(2, (150 * v) / most);
          return h(
            'rect',
            {
              x: 6 + i * 25,
              y: 160 - high,
              width: 18,
              height: high,
              rx: 4,
              class: v === r.worst ? 'worst' : '',
            },
            h('title', {}, `${v} ${unit}, grip ${fix(x.setup.grip, 2)}, load ${fix(x.setup.cargo, 1)} kg`),
          );
        }),
        h('path', { class: 'zero', d: `M0 ${160 - (150 * r.middle) / most}H610` }),
      ),
    );
  };

  actions.append(
    mini('save', 'Save the numbers', () => {
      const keys = [
        'time',
        'x',
        'y',
        't',
        'commandV',
        'v',
        'commandW',
        'w',
        'slip',
        'watts',
        'odomX',
        'odomY',
        'odomT',
      ];
      const rows = [
        ['to compare', a],
        ['yours', b],
      ].flatMap(([n, { s }]) => s.frames.map((f) => [n, ...keys.map((k) => fix(f[k], 5))].join(',')));
      save('dynamics.csv', [`robot,${keys.join(',')}`, ...rows].join('\n'), 'text/csv');
    }),
  );
  root.append(
    h(
      'div',
      { class: 'row bl-start' },
      seg(
        '',
        Object.entries(TRIALS).map(([k, [name]]) => [k, name]),
        kind,
        (k) => {
          kind = k;
          many.replaceChildren();
          run(0);
          playing(true);
        },
      ),
      say,
    ),
    h(
      'div',
      { class: 'lab2 wide' },
      h(
        'section',
        { 'aria-label': 'The try' },
        h('div', { class: 'lab-floor' }, canvas, plan.el, read),
        h('div', { class: 'row lab-time' }, play, film),
        verdict,
        seg(
          '',
          Object.entries(CURVES).map(([k, [n]]) => [k, n]),
          curve,
          (k) => {
            curve = k;
            drawChart();
            draw();
          },
        ),
        chart,
        table,
      ),
      side,
    ),
    h(
      'section',
      { class: 'lab-24' },
      h('h2', {}, 'One try says little'),
      h(
        'p',
        {},
        'No two robots are the same: the tyres, the load and the motors differ a little. Try your settings with 24 of them.',
      ),
      h('button', { type: 'button', class: 'btn', onclick: try24 }, 'Try 24 robots'),
      many,
    ),
  );
  run(0);
  plan.map(b.s.m);
  plan.el.toggleAttribute('hidden', false);
  canvas.hidden = true;
  draw();
  let gone = false;
  import('../../kit/floorview.js')
    .then(({ floorView }) => floorView(canvas))
    .then((v) => {
      if (!v || gone) return v?.free();
      view = v;
      canvas.hidden = false;
      plan.el.toggleAttribute('hidden', true);
      v.map(b.s.m);
      requestAnimationFrame(draw);
      return null;
    })
    .catch(() => {});
  playing(!matchMedia('(prefers-reduced-motion: reduce)').matches);
  addEventListener('resize', draw);
  return () => {
    gone = true;
    time.stop();
    removeEventListener('resize', draw);
    view?.free();
  };
}
