import { FLOORS } from '../labs/floor.js';

// The depot: a workshop and a storage room joined by one narrow door.
// Boxes are [x0, y0, x1, y1, height, kind], in metres.
export const DEPOT = {
  name: 'depot',
  bounds: [-1.2, -1.2, 9.2, 6.2],
  boxes: [
    [-1.1, -1.1, 9.1, -1.0, 0.5, 'wall'],
    [-1.1, 6.0, 9.1, 6.1, 0.5, 'wall'],
    [-1.1, -1.0, -1.0, 6.0, 0.5, 'wall'],
    [9.0, -1.0, 9.1, 6.0, 0.5, 'wall'],
    [4.0, -1.0, 4.1, 2.0, 0.5, 'wall'],
    [4.0, 2.9, 4.1, 6.0, 0.5, 'wall'],
    [0.0, 4.9, 2.6, 5.6, 0.36, 'bench'],
    [2.4, -0.6, 3.0, 0.0, 0.34, 'crate'],
    [2.6, 3.6, 3.2, 4.2, 0.34, 'crate'],
    [1.2, 2.2, 1.5, 2.5, 0.5, 'post'],
    [5.5, -0.2, 8.0, 0.3, 0.7, 'shelf'],
    [5.5, 1.5, 8.0, 2.0, 0.7, 'shelf'],
    [5.5, 3.6, 8.0, 4.1, 0.7, 'shelf'],
  ],
  places: {
    dock: [0, 0, 0],
    bench: [1.3, 4.3, 1.57],
    door: [4.05, 2.45, 0],
    shelf_a: [6.8, 0.9, 0],
    shelf_b: [6.8, 2.8, 0],
    shelf_c: [6.8, 4.9, 0],
  },
};

export const ROOM = {
  name: 'room',
  bounds: [-3.2, -3.2, 3.2, 3.2],
  boxes: [
    [-3.1, -3.1, 3.1, -3.0, 0.5, 'wall'],
    [-3.1, 3.0, 3.1, 3.1, 0.5, 'wall'],
    [-3.1, -3.0, -3.0, 3.0, 0.5, 'wall'],
    [3.0, -3.0, 3.1, 3.0, 0.5, 'wall'],
    [1.4, -0.4, 1.9, 0.5, 0.34, 'crate'],
    [-1.8, 1.0, -1.2, 1.7, 0.34, 'crate'],
    [-0.6, -2.2, 0.4, -1.7, 0.36, 'bench'],
  ],
  places: { dock: [0, 0, 0] },
};

/** A floor of the block editor as a world, so that a program drives where its blocks have driven before. */
const fromFloor = (name, { w, h, boxes, start, flag }) => {
  const [x, y, d] = [w / 2, h / 2, 0.1];
  const r = (v) => Math.round(v * 1000) / 1000;
  return {
    name,
    bounds: [-x - 0.2, -y - 0.2, x + 0.2, y + 0.2].map(r),
    boxes: [
      [-x - d, -y - d, x + d, -y, 0.5, 'wall'],
      [-x - d, y, x + d, y + d, 0.5, 'wall'],
      [-x - d, -y, -x, y, 0.5, 'wall'],
      [x, -y, x + d, y, 0.5, 'wall'],
      ...boxes.map(([a, b, c, e, , cone]) => [
        ...[a - c / 2, b - e / 2, a + c / 2, b + e / 2].map(r),
        0.5,
        cone ? 'cone' : 'crate',
      ]),
    ],
    places: { dock: [...start], flag: [...flag, 0] },
  };
};
/** The names of the floors as worlds. There is a depot already, so the small one is called hall. */
export const WORLD_OF = { runway: 'runway', depot: 'hall', yard: 'yard', empty: 'plain' };

export const WORLDS = {
  depot: DEPOT,
  room: ROOM,
  ...Object.fromEntries(Object.entries(WORLD_OF).map(([f, w]) => [w, fromFloor(w, FLOORS[f])])),
};

// Distance along a ray to the nearest box, or Infinity.
export function raycast(boxes, x, y, a, max) {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  let best = Infinity;
  for (const b of boxes) {
    let t0 = 0;
    let t1 = max;
    for (let k = 0; k < 2; k++) {
      const o = k ? y : x;
      const d = k ? dy : dx;
      const lo = b[k];
      const hi = b[k + 2];
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) {
          t0 = 1;
          t1 = 0;
          break;
        }
      } else {
        let u = (lo - o) / d;
        let v = (hi - o) / d;
        if (u > v) [u, v] = [v, u];
        t0 = Math.max(t0, u);
        t1 = Math.min(t1, v);
        if (t0 > t1) break;
      }
    }
    if (t0 <= t1 && t0 < best) best = t0;
  }
  return best;
}

export const boxDist = (b, x, y) =>
  Math.hypot(Math.max(b[0] - x, 0, x - b[2]), Math.max(b[1] - y, 0, y - b[3]));
