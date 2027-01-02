// Draws the world of the small Gazebo: what the files of world and robot say, no more. And it lets a hand
// put things into the world, move them and take them out again.
import * as T from '../../vendor/three.js';
import { fuse, plastic } from './studio.js';
import { create } from '../sim/gz/cli.js';
import { thing } from '../sim/gz/files.js';

const Q = (q) => new T.Quaternion(q.x, q.y, q.z, q.w);
const SIZES = { box: [0.4, 0.4, 0.4], cylinder: [0.2, 0.5], sphere: [0.2] };
const COLORS = { box: '0.85 0.55 0.2 1', cylinder: '0.15 0.45 0.75 1', sphere: '0.85 0.2 0.25 1' };

export class GzView {
  constructor(stage) {
    this.stage = stage;
    this.group = new T.Group();
    stage.ros.add(this.group);
    this.drawn = new Map();
    this.rays = this.makeRays();
    this.ring = new T.Mesh(
      new T.RingGeometry(0.94, 1, 64),
      new T.MeshBasicMaterial({ color: '#ffc21a', side: T.DoubleSide, transparent: true, depthWrite: false }),
    );
    this.ring.renderOrder = 4;
    this.ring.visible = false;
    this.group.add(this.ring);
  }
  makeRays() {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(2048 * 6), 3));
    const m = new T.LineSegments(
      g,
      new T.LineBasicMaterial({ color: '#39a0ff', transparent: true, opacity: 0.32, depthWrite: false }),
    );
    m.frustumCulled = false;
    m.visible = false;
    this.group.add(m);
    return m;
  }
  geometry(s) {
    if (s.type === 'box')
      return new T.RoundedBoxGeometry(...s.size, 3, Math.min(0.02, Math.min(...s.size) * 0.12));
    if (s.type === 'cylinder') return new T.CylinderGeometry(s.r, s.r, s.h, 48).rotateX(Math.PI / 2);
    if (s.type === 'capsule') return new T.CapsuleGeometry(s.r, s.h, 12, 32).rotateX(Math.PI / 2);
    if (s.type === 'sphere') return new T.SphereGeometry(s.r, 48, 28);
    return s.type === 'mesh' ? this.stage.meshOf(s.file) : null;
  }
  build(body) {
    const all = new T.Group();
    all.userData.body = body;
    const links = new Map();
    for (const l of body.model.links) {
      const g = new T.Group();
      g.position.copy(l.at.t);
      g.quaternion.copy(Q(l.at.q));
      for (const v of l.visuals) {
        const geo = v.shape && this.geometry(v.shape);
        if (!geo) continue;
        const c = v.color || [0.7, 0.7, 0.7, 1];
        const m = new T.Mesh(
          geo,
          plastic(`#${new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace).getHexString()}`),
        );
        if (c[3] < 1) Object.assign(m.material, { transparent: true, opacity: c[3] });
        if (v.shape.scale) m.scale.set(...v.shape.scale);
        m.position.copy(v.pose.t);
        m.quaternion.copy(Q(v.pose.q));
        m.castShadow = m.receiveShadow = true;
        g.add(m);
      }
      links.set(l.name, g);
      all.add(g);
    }
    if (body.fixed) fuse(all);
    this.group.add(all);
    const turning = body.model.joints
      .filter((j) => j.type !== 'fixed' && links.has(j.child))
      .map((j) => ({
        name: j.name,
        part: links.get(j.child),
        home: links.get(j.child).quaternion.clone(),
        axis: new T.Vector3(...j.axis).normalize(),
      }));
    return { all, turning };
  }
  drop(body) {
    const d = this.drawn.get(body);
    this.group.remove(d.all);
    d.all.traverse((x) => {
      if (x.geometry && !x.geometry.userData.shared) x.geometry.dispose();
      x.material?.dispose?.();
    });
    this.drawn.delete(body);
    if (this.chosen === body) this.choose(null);
  }
  /** Draws the world as it is now. Without a world, nothing is left. */
  frame() {
    const w = this.stage.sys.gz;
    const bodies = w?.gui ? [...w.bodies.values()] : [];
    if (w !== this.world || w?.version !== this.version) {
      this.world = w;
      this.version = w?.version;
      for (const b of [...this.drawn.keys()]) if (!bodies.includes(b)) this.drop(b);
      for (const b of bodies) if (!this.drawn.has(b)) this.drawn.set(b, this.build(b));
    }
    for (const [b, { all, turning }] of this.drawn) {
      all.position.set(b.at.x, b.at.y, b.at.z);
      all.quaternion.copy(Q(b.q));
      for (const t of turning)
        t.part.quaternion
          .copy(t.home)
          .multiply(new T.Quaternion().setFromAxisAngle(t.axis, b.joints?.get(t.name)?.pos || 0));
    }
    const c = this.chosen;
    this.ring.visible = !!c;
    if (c) {
      const r =
        Math.max(
          0.12,
          ...c.solids.map((s) =>
            s.round
              ? Math.hypot(s.round.x, s.round.y) + s.round.r
              : Math.max(...s.pts.map(([x, y]) => Math.hypot(x, y))),
          ),
        ) + 0.05;
      this.ring.scale.set(r, r, 1);
      this.ring.position.set(c.at.x, c.at.y, 0.008);
    }
    this.drawRays(bodies);
  }
  drawRays(bodies) {
    const s = this.stage.layers.rays ? bodies.flatMap((b) => b.sensors).find((x) => x.last) : null;
    this.rays.visible = !!s;
    if (!s || s.last === this.rayed) return;
    this.rayed = s.last;
    const { eye, ranges } = s.last;
    const p = this.rays.geometry.attributes.position;
    const every = Math.ceil(ranges.length / 360);
    let n = 0;
    for (let i = 0; i < ranges.length; i += every) {
      const r = ranges[i] === Infinity ? s.far : ranges[i];
      if (!(r > 0)) continue;
      const a = eye.yaw + eye.flip * (s.a0 + i * s.step);
      const [dx, dy] = [Math.cos(a), Math.sin(a)];
      p.setXYZ(n++, eye.x + dx * s.near, eye.y + dy * s.near, eye.z);
      p.setXYZ(n++, eye.x + dx * r, eye.y + dy * r, eye.z);
    }
    p.needsUpdate = true;
    this.rays.geometry.setDrawRange(0, n);
  }

  // ---- the hand of the person ----
  choose(body) {
    if (body === this.chosen) return;
    this.chosen = body;
    this.onChoose?.(body);
  }
  under(e) {
    const hit = this.stage.ray(e).intersectObjects(
      [...this.drawn.values()].map((d) => d.all),
      true,
    )[0];
    let o = hit?.object;
    while (o && !o.userData.body) o = o.parent;
    return o?.userData.body || null;
  }
  placeAt(x, y) {
    const made = insert(this.stage.sys.gz, this.placing, x, y);
    this.placing = null;
    this.onPlaced?.(made);
    if (made) this.frame();
    this.choose(made);
    return made;
  }
  grab(e) {
    const w = this.stage.sys.gz;
    if (!w?.gui) return false;
    const g = this.stage.ground(e);
    if (this.placing && g) {
      const made = this.placeAt(g.x, g.y);
      return !!made && this.hold(made, g);
    }
    const body = this.under(e);
    this.choose(body);
    return !!body && !body.fixed && !!g && this.hold(body, g);
  }
  hold(body, g) {
    this.held = { body, dx: body.at.x - g.x, dy: body.at.y - g.y };
    body.held = true;
    return true;
  }
  pull(e) {
    const g = this.stage.ground(e);
    if (!g || !this.held) return;
    const { body, dx, dy } = this.held;
    const [x0, y0, x1, y1] = this.stage.sys.gz.bounds;
    body.moveTo(Math.min(x1, Math.max(x0, g.x + dx)), Math.min(y1, Math.max(y0, g.y + dy)));
  }
  let() {
    if (this.held) this.held.body.held = false;
    this.held = null;
  }
  dispose() {
    this.let();
    for (const b of [...this.drawn.keys()]) this.drop(b);
    this.stage.ros.remove(this.group);
    this.rays.geometry.dispose();
  }
}

/** Puts one thing into the world, by the same way as the command ros2 run ros_gz_sim create. */
export function insert(w, kind, x, y) {
  const name = w.free(kind);
  const sdf = `<?xml version="1.0"?>\n<sdf version="1.10">\n${thing(kind, kind, [0, 0], SIZES[kind], { color: COLORS[kind] })}</sdf>`;
  const z = kind === 'box' ? SIZES.box[2] / 2 : kind === 'cylinder' ? SIZES.cylinder[1] / 2 : SIZES.sphere[0];
  create(w.proc, w, { sdf, name, pose: { position: { x, y, z } } }, w.say);
  return w.bodies.get(name) || null;
}
