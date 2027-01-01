// The floor of the labs from above: boxes, stops, the way, the beams of the lidar, and Kit.
import { h } from '../dom.js';
import { TAU, ray } from '../../labs/floor.js';

const M = 60; // pixels of the picture for a metre
const at = (x, y) => `${(x * M).toFixed(1)},${(-y * M).toFixed(1)}`;
const dots = (list) => list.map((p) => at(p.x ?? p[0], p.y ?? p[1])).join(' ');

/** Kit from above, looking to the right. */
const kit = (cls = '') =>
  h(
    'g',
    { class: `fp-kit ${cls}` },
    h('rect', { x: -13, y: -20, width: 20, height: 7, rx: 3, class: 'wheel' }),
    h('rect', { x: -13, y: 13, width: 20, height: 7, rx: 3, class: 'wheel' }),
    h('rect', { x: -19, y: -13, width: 34, height: 26, rx: 7, class: 'body' }),
    h('rect', { x: -8, y: -11, width: 21, height: 22, rx: 8, class: 'head' }),
    h('circle', { cx: 7, cy: -5, r: 3.4, class: 'eye' }),
    h('circle', { cx: 7, cy: 5, r: 3.4, class: 'eye' }),
    h('path', { d: 'M20 -5L27 0L20 5', class: 'nose' }),
  );

export function floorplan(label) {
  const cells = h('g', { class: 'fp-seen' });
  const boxes = h('g');
  const ways = h('g');
  const beams = h('path', { class: 'fp-beams' });
  const trail = h('polyline', { class: 'fp-trail' });
  const other = h('g', { hidden: true }, h('polyline', { class: 'fp-trail other' }), kit('other'));
  const mates = h('g');
  const stops = h('g');
  const flag = h(
    'g',
    { class: 'fp-flag', hidden: true },
    h('circle', { r: 12 }),
    h('path', { d: 'M0 0V-38', class: 'pole' }),
    h('path', { d: 'M1 -38L27 -29L1 -20Z', class: 'cloth' }),
  );
  const robot = kit();
  const svg = h(
    'svg',
    { class: 'floorplan', role: 'img', 'aria-label': label },
    h('rect', { class: 'fp-floor' }),
    h('path', { class: 'fp-grid' }),
    cells,
    boxes,
    beams,
    other,
    ways,
    trail,
    mates,
    stops,
    flag,
    robot,
  );
  let m = null;
  const put = (g, s) =>
    g.setAttribute('transform', `translate(${at(s.x, s.y)}) rotate(${((-s.t * 360) / TAU).toFixed(1)})`);
  return {
    el: svg,
    /** The place of a click, in metres. */
    where(e) {
      const r = svg.getBoundingClientRect();
      const [W, H] = [m.w * M, m.h * M];
      const k = Math.min(r.width / W, r.height / H); // the picture may have a border
      return [(e.clientX - r.left - r.width / 2) / k / M, -(e.clientY - r.top - r.height / 2) / k / M];
    },
    /** Another map, or the same one after a change. */
    map(map) {
      m = map;
      const [W, H] = [m.w * M, m.h * M];
      svg.setAttribute('viewBox', `${-W / 2} ${-H / 2} ${W} ${H}`);
      for (const [k, v] of Object.entries({ x: -W / 2, y: -H / 2, width: W, height: H }))
        svg.firstChild.setAttribute(k, v);
      const lines = [];
      for (let x = Math.ceil(-m.w / 2); x <= m.w / 2; x++) lines.push(`M${x * M} ${-H / 2}V${H / 2}`);
      for (let y = Math.ceil(-m.h / 2); y <= m.h / 2; y++) lines.push(`M${-W / 2} ${y * M}H${W / 2}`);
      svg.querySelector('.fp-grid').setAttribute('d', lines.join(''));
      boxes.replaceChildren(
        ...m.boxes.map(([x, y, w, d, , cone]) => {
          const [X, Y, a, b] = [(x - w / 2) * M, (-y - d / 2) * M, w * M, d * M];
          return cone
            ? h(
                'g',
                { class: 'fp-cone' },
                h('rect', { x: X, y: Y, width: a, height: b, rx: 5 }),
                h('circle', { cx: x * M, cy: -y * M, r: a * 0.36 }),
                h('circle', { cx: x * M, cy: -y * M, r: a * 0.16, class: 'top' }),
              )
            : h(
                'g',
                { class: 'fp-box' },
                h('rect', { x: X, y: Y, width: a, height: b, rx: 5 }),
                h('path', {
                  d: `M${X + 7} ${Y + 7}L${X + a - 7} ${Y + b - 7}M${X + 7} ${Y + b - 7}L${X + a - 7} ${Y + 7}`,
                }),
              );
        }),
      );
    },
    /**
     * s: the robot, or one of its frames. trace: where it was. paths: the way that it wants to go. goals, done:
     * the stops, and how many were reached. seen: the cells that the search looked at. rays: show the lidar.
     * flag: a place [x, y] to go to, and there: is the robot at it?
     * second: { s, trace } of a robot to compare with. others: { s, trace, paths, goal } of robots on the same floor.
     */
    draw(
      s,
      {
        trace = [],
        paths = [],
        goals = [],
        done = 0,
        seen = [],
        rays = false,
        flag: to = null,
        there = false,
        second = null,
        mates: others = [],
      } = {},
    ) {
      put(robot, s);
      flag.toggleAttribute('hidden', !to);
      if (to) {
        flag.setAttribute('transform', `translate(${at(...to)})`);
        flag.classList.toggle('there', there);
      }
      if (mates.childElementCount !== others.length)
        mates.replaceChildren(
          ...others.map((_, i) =>
            h(
              'g',
              { class: `fp-mate m${i}` },
              h('polyline', { class: 'fp-way' }),
              h('polyline', { class: 'fp-trail' }),
              h('circle', { r: 17, class: 'fp-dock' }),
              kit(),
            ),
          ),
        );
      others.forEach((o, i) => {
        const [way, been, dock, body] = mates.children[i].children;
        way.setAttribute('points', o.paths.map(dots).join(' '));
        been.setAttribute('points', dots(o.trace));
        dock.setAttribute('transform', `translate(${at(...o.goal)})`);
        put(body, o.s);
      });
      trail.setAttribute('points', dots(trace));
      ways.replaceChildren(
        ...paths.map((p, i) => h('polyline', { class: `fp-way${i ? ' later' : ''}`, points: dots(p) })),
      );
      if (stops.dataset.now !== `${JSON.stringify(goals)}${done}`) {
        stops.dataset.now = `${JSON.stringify(goals)}${done}`;
        stops.replaceChildren(
          ...goals.map(([x, y], i) =>
            h(
              'g',
              { class: `fp-stop${i < done ? ' done' : ''}`, transform: `translate(${at(x, y)})` },
              h('circle', { r: 17 }),
              h('text', { y: 6, 'text-anchor': 'middle' }, String(i + 1)),
            ),
          ),
        );
      }
      if (cells.of !== seen) {
        cells.of = seen;
        cells.replaceChildren(...seen.map(([x, y]) => h('circle', { cx: x * M, cy: -y * M, r: 3 })));
      }
      beams.setAttribute(
        'd',
        rays
          ? Array.from({ length: 36 }, (_, i) => {
              const a = s.t + (i * TAU) / 36;
              const r = ray(m, s.x, s.y, a);
              return `M${at(s.x, s.y)}L${at(s.x + r * Math.cos(a), s.y + r * Math.sin(a))}`;
            }).join('')
          : '',
      );
      other.toggleAttribute('hidden', !second);
      if (second) {
        put(other.lastChild, second.s);
        other.firstChild.setAttribute('points', dots(second.trace));
      }
    },
  };
}

/**
 * Calls step() every 20 ms of its time while the page can be seen, and draw() for every picture.
 * Returns { go(on), rate, stop }.
 */
export function clock(step, draw) {
  let raf = 0;
  let last = 0;
  let rest = 0;
  const c = {
    on: false,
    rate: 1,
    go(on) {
      if (c.on === on) return;
      c.on = on;
      last = performance.now();
      rest = 0;
      if (on) raf = requestAnimationFrame(tick);
      else cancelAnimationFrame(raf);
    },
    stop() {
      c.go(false);
    },
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    rest += Math.min(120, now - last) * c.rate;
    last = now;
    while (rest >= 20 && c.on) {
      rest -= 20;
      step();
    }
    draw();
  };
  return c;
}
