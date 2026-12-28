// The floor of the labs in 3D: Kit between crates and cones. It began as code that ChatGPT (Codex) wrote for
// this site, and uses the same studio as every other picture of Kit.
import { KitModel, T, fuse, light, makeParts, painting, plastic, shoot, studio } from './studio.js';
import { TRACKS } from '../content/tracks.js';
import { TAU, clamp, ray } from '../labs/floor.js';

const [WOOD, DARK_WOOD, INK, ORANGE, WHITE] = ['#f0b566', '#c98540', '#22252b', '#ff6a1f', '#fbf6ea'];
const mesh = (parent, geometry, color, x, y, z) => {
  const m = new T.Mesh(geometry, plastic(color));
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  parent.add(m);
  return m;
};
const block = (p, c, x, y, z, w, h, d, r = 0.015) =>
  mesh(p, new T.RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), c, x, y, z);

function crate(p, x, z, w, h, d) {
  const g = new T.Group();
  g.position.set(x, 0, z);
  p.add(g);
  block(g, DARK_WOOD, 0, h / 2, 0, w * 0.96, h * 0.96, d * 0.96);
  for (const k of [-1, 1]) {
    for (const j of [-1, 1]) {
      block(g, WOOD, k * (w / 2 - 0.05), h / 2, j * (d / 2 - 0.05), 0.11, h, 0.11);
      block(g, WOOD, 0, h / 2 + j * (h / 2 - 0.06), k * (d / 2 - 0.02), w, 0.11, 0.05);
      block(g, WOOD, k * (w / 2 - 0.02), h / 2 + j * (h / 2 - 0.06), 0, 0.05, 0.11, d);
    }
    const [a, b] = [w - 0.16, h - 0.2];
    block(g, WOOD, 0, h / 2, k * (d / 2 - 0.01), Math.hypot(a, b), 0.09, 0.04).rotation.z = Math.atan2(b, a);
    const c = d - 0.16;
    block(g, WOOD, k * (w / 2 - 0.01), h / 2, 0, 0.04, 0.09, Math.hypot(c, b)).rotation.x = Math.atan2(b, c);
  }
  fuse(g);
}
function cone(p, x, z, w, h) {
  const g = new T.Group();
  g.position.set(x, 0, z);
  g.rotation.y = 0.25;
  p.add(g);
  block(g, INK, 0, 0.04, 0, w, 0.08, w, 0.02);
  for (let i = 0; i < 5; i++)
    mesh(
      g,
      new T.CylinderGeometry(w * (0.4 - (i + 1) * 0.062), w * (0.4 - i * 0.062), (h - 0.1) / 5, 28),
      i % 2 ? WHITE : ORANGE,
      0,
      0.09 + ((i + 0.5) * (h - 0.1)) / 5,
      0,
    );
  fuse(g);
}
function ground(p, m) {
  block(p, '#1c6a58', 0, -0.06, 0, m.w + 0.12, 0.12, m.h + 0.12, 0.05);
  const lines = [];
  for (let x = Math.ceil(-m.w / 2); x <= m.w / 2; x++) lines.push(x, 0.004, -m.h / 2, x, 0.004, m.h / 2);
  for (let z = Math.ceil(-m.h / 2); z <= m.h / 2; z++) lines.push(-m.w / 2, 0.004, z, m.w / 2, 0.004, z);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(lines, 3));
  p.add(
    new T.LineSegments(g, new T.LineBasicMaterial({ color: '#7fc3ad', transparent: true, opacity: 0.55 })),
  );
  for (const side of [1, -1]) {
    block(p, WHITE, 0, 0.07, (side * (m.h + 0.07)) / 2, m.w + 0.14, 0.16, 0.07);
    block(p, WHITE, (side * (m.w + 0.07)) / 2, 0.07, 0, 0.07, 0.16, m.h);
  }
  for (const [x, y, w, d, h, kind] of m.boxes) (kind ? cone : crate)(p, x, -y, w, h, d);
}
const drop = (g) => {
  g.traverse((o) => o.geometry?.dispose());
  g.removeFromParent();
};

/** Kit without its workbench. Its wheels can turn. */
function robot(ghost, paint) {
  const bench = /^[lp]/;
  const have = TRACKS.flatMap((r) => r.parts.map((_, i) => `${r.id}${i + 1}`)).filter(
    (id) => !bench.test(id),
  );
  const kit = new KitModel({ have });
  const wheels = ['a1', 'a2'].map((id) => kit.parts.get(id));
  for (const [id, m] of kit.parts) if (bench.test(id)) kit.remove(m);
  if (ghost)
    for (const m of kit.parts.values()) {
      m.material = plastic('#9ff0dc', { ghost: true });
      m.castShadow = false;
    }
  // Other robots on the same floor get a coat of one colour, only the wheels stay as they are.
  if (paint) for (const m of kit.parts.values()) if (!wheels.includes(m)) m.material = plastic(paint);
  fuse(kit, wheels);
  kit.scale.setScalar(0.173);
  const g = new T.Group();
  g.add(kit);
  return { g, wheels };
}
/** A line that gets new points for every picture. */
function thread(parent, most, color, pairs = false) {
  const g = new T.BufferGeometry();
  const all = new Float32Array(most * 3);
  g.setAttribute('position', new T.BufferAttribute(all, 3));
  const l = new (pairs ? T.LineSegments : T.Line)(
    g,
    new T.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }),
  );
  l.frustumCulled = false;
  parent.add(l);
  return (points) => {
    all.set(points.slice(0, most * 3));
    g.setDrawRange(0, Math.min(most, points.length / 3));
    g.attributes.position.needsUpdate = true;
  };
}

/**
 * A view of the floor. Returns null without 3D. draw(s, options) takes the same as the floor plan.
 * Drag to turn it.
 */
export async function floorView(canvas) {
  if (!studio()) return null;
  await makeParts();
  const scene = new T.Scene();
  light(scene, { size: 7, dir: [-4, 9, 5], power: 3 });
  const cam = new T.OrthographicCamera(-5, 5, 4, -4, 0.1, 60);
  const kit = robot(false);
  const other = robot(true);
  scene.add(kit.g, other.g);
  const beams = thread(scene, 72, '#9ff0dc', true);
  const trail = thread(scene, 660, '#ffd23c');
  const trail2 = thread(scene, 660, '#9ff0dc');
  const fleet = []; // more robots on the same floor, made when they are needed
  let floor = null;
  let m = null;
  let [turn, tilt] = [0.42, 0.72];
  let drag = null;
  let again = null;
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', (e) => {
    drag = [e.clientX, e.clientY, turn, tilt];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    turn = drag[2] - (e.clientX - drag[0]) * 0.01;
    tilt = clamp(drag[3] + (e.clientY - drag[1]) * 0.008, 0.25, 1.5);
    again?.();
  });
  for (const n of ['pointerup', 'lostpointercapture', 'pointercancel'])
    canvas.addEventListener(n, () => {
      drag = null;
    });
  const put = ({ g, wheels }, s) => {
    g.position.set(s.x, 0, -s.y);
    g.rotation.y = s.t + Math.PI / 2;
    [wheels[0].rotation.x, wheels[1].rotation.x] = [s.left, s.right];
  };
  const flat = (trace) => trace.flatMap((p) => [p.x, 0.02, -p.y]);
  const view = {
    map(map) {
      m = map;
      if (floor) drop(floor);
      floor = new T.Group();
      ground(floor, m);
      scene.add(floor);
    },
    draw(s, { trace = [], rays = false, second = null, mates = [] } = {}) {
      again = () => view.draw(s, { trace, rays, second, mates });
      const { clientWidth: w, clientHeight: h } = canvas;
      if (!w || !h || painting()) return;
      put(kit, s);
      other.g.visible = !!second;
      if (second) put(other, second.s);
      mates.forEach((o, i) => {
        if (!fleet[i]) {
          const color = ['#2f6bff', '#ff6a1f'][i % 2];
          fleet[i] = { ...robot(false, color), line: thread(scene, 660, color) };
          scene.add(fleet[i].g);
        }
        put(fleet[i], o.s);
        fleet[i].line(flat(o.trace));
      });
      fleet.forEach((x, i) => {
        x.g.visible = i < mates.length;
        if (i >= mates.length) x.line([]);
      });
      trail(flat(trace));
      trail2(second ? flat(second.trace) : []);
      const pts = [];
      if (rays)
        for (let i = 0; i < 36; i++) {
          const a = s.t + (i * TAU) / 36;
          const r = ray(m, s.x, s.y, a);
          pts.push(s.x, 0.3, -s.y, s.x + Math.cos(a) * r, 0.3, -s.y - Math.sin(a) * r);
        }
      beams(pts);
      cam.position.set(
        Math.sin(turn) * Math.cos(tilt) * 16,
        Math.sin(tilt) * 16,
        Math.cos(turn) * Math.cos(tilt) * 16,
      );
      cam.lookAt(0, 0.2, 0);
      const [c, n] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
      const wide = m.w * c + m.h * n + 0.6;
      const high = (m.h * c + m.w * n) * Math.sin(tilt) + 1.5 * Math.cos(tilt) + 0.5;
      const height = Math.max((wide * h) / w, high);
      [cam.top, cam.bottom] = [height / 2, -height / 2];
      [cam.right, cam.left] = [(height * w) / h / 2, (-height * w) / h / 2];
      cam.updateProjectionMatrix();
      shoot(scene, cam, canvas, w, h);
    },
    free: () => drop(scene),
  };
  return view;
}
