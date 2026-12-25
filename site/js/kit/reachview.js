// Draws what surrounds the arm "Reach": the real things on the table, what
// MoveIt believes about them (see-through green), and the planned movement.
import * as T from '../../vendor/three.js';
import { plastic } from './studio.js';
import { fk, links } from '../sim/reach.js';

const Q = (q) => new T.Quaternion(q.x, q.y, q.z, q.w);
const shape = (b, grow = 0) =>
  b.kind === 'box'
    ? new T.BoxGeometry(b.d[0] + grow, b.d[1] + grow, b.d[2] + grow)
    : b.kind === 'cylinder'
      ? new T.CylinderGeometry(b.d[1] + grow / 2, b.d[1] + grow / 2, b.d[0] + grow, 40).rotateX(Math.PI / 2)
      : new T.SphereGeometry(b.d[0] + grow / 2, 32, 20);
const drop = (g) =>
  g.traverse((m) => {
    m.geometry?.dispose();
    if (m.material && !m.material.keep) m.material.dispose();
  });

export class ReachView {
  constructor(stage) {
    this.s = stage;
    this.real = new T.Group();
    this.belief = new T.Group();
    this.ghost = new T.Group();
    stage.ros.add(this.real, this.belief, this.ghost);
    this.meshes = new Map();
    this.key = '';
    this.plan = null;
    this.goal = null;
  }
  // The things that are really there.
  buildReal(bench) {
    drop(this.real);
    this.real.clear();
    this.meshes.clear();
    this.bench = bench;
    this.sig = this.sign(bench);
    const put = (m, b) => {
      m.position.copy(b.tf.t);
      m.quaternion.copy(Q(b.tf.q));
      m.castShadow = m.receiveShadow = true;
      this.real.add(m);
      return m;
    };
    for (const b of bench.solids)
      put(
        new T.Mesh(
          b.kind === 'box'
            ? new T.RoundedBoxGeometry(...b.d, 3, Math.min(0.006, Math.min(...b.d) * 0.3))
            : shape(b),
          plastic(b.color || '#c99a63'),
        ),
        b,
      );
    for (const m of bench.marks || []) {
      const r = new T.Mesh(
        new T.RingGeometry(m.r * 0.72, m.r, 48),
        new T.MeshBasicMaterial({
          color: m.color || '#ffc21a',
          transparent: true,
          opacity: 0.9,
          side: T.DoubleSide,
        }),
      );
      r.position.set(m.x, m.y, (m.z || 0) + 0.002);
      if (m.ball) {
        const s = new T.Mesh(new T.SphereGeometry(m.r, 40, 24), plastic(m.color || '#ee5f97'));
        s.position.set(m.x, m.y, m.z);
        s.castShadow = true;
        this.real.add(s);
      } else this.real.add(r);
    }
    for (const t of bench.things) {
      const g = new T.Group();
      const body = new T.Mesh(shape(t), plastic(t.color));
      body.castShadow = body.receiveShadow = true;
      g.add(body);
      if (t.kind === 'cylinder')
        for (const s of [-1, 1]) {
          const rim = new T.Mesh(
            new T.CylinderGeometry(t.d[1] * 0.94, t.d[1] * 1.02, 0.006, 40).rotateX((Math.PI / 2) * s),
            plastic('#f3efe6'),
          );
          rim.position.z = s * (t.d[0] / 2 + 0.001);
          g.add(rim);
        }
      this.real.add(g);
      this.meshes.set(t.id, g);
    }
  }
  sign(b) {
    return [b.solids.map((x) => [x.id, x.d, x.tf.t]), b.things.map((x) => x.id), b.marks]
      .map((x) => JSON.stringify(x))
      .join('|');
  }
  buildBelief(scene, q) {
    drop(this.belief);
    this.belief.clear();
    const tool = fk(q);
    const add = (b, color, tf) => {
      const g = new T.Group();
      const geo = shape(b, 0.006);
      const m = new T.Mesh(
        geo,
        new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false }),
      );
      const e = new T.LineSegments(
        new T.EdgesGeometry(geo, 30),
        new T.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }),
      );
      g.add(m, e);
      if (tf) {
        g.position.copy(
          new T.Vector3().copy(tf.t).applyQuaternion(Q(tool.q)).add(new T.Vector3().copy(tool.t)),
        );
        g.quaternion.copy(Q(tool.q).multiply(Q(tf.q)));
      } else {
        g.position.copy(b.tf.t);
        g.quaternion.copy(Q(b.tf.q));
      }
      this.belief.add(g);
    };
    for (const w of scene.world.values()) for (const b of w.bodies) add(b, '#22c76b');
    for (const h of scene.held.values()) for (const b of h.bodies) add(b, '#a45cff', b.tf);
  }
  // A see-through copy of the arm, for the goal and for the planned way.
  buildGhost() {
    drop(this.ghost);
    this.ghost.clear();
    this.parts = new Map();
    const { parsed } = this.s;
    if (!parsed) return;
    this.mat = new T.MeshBasicMaterial({
      color: '#ff9a3d',
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    for (const l of parsed.links.values()) {
      const g = new T.Group();
      for (const v of l.visuals) {
        const s = v.shape;
        const m = new T.Mesh(
          s.type === 'box'
            ? new T.BoxGeometry(...s.size)
            : s.type === 'cylinder'
              ? new T.CylinderGeometry(s.r, s.r, s.h, 28).rotateX(Math.PI / 2)
              : new T.SphereGeometry(s.r || 0.02, 20, 14),
          this.mat,
        );
        m.position.copy(v.origin.t);
        m.quaternion.copy(Q(v.origin.q));
        g.add(m);
      }
      this.ghost.add(g);
      this.parts.set(l.name, g);
    }
    this.made = parsed;
    this.lost = new T.Mesh(
      new T.SphereGeometry(0.03, 28, 18),
      new T.MeshBasicMaterial({ color: '#ff3b2f', transparent: true, opacity: 0.75, depthTest: false }),
    );
    this.lost.visible = false;
    this.ghost.add(this.lost);
  }
  pose(q) {
    const L = links(q);
    for (const [n, g] of this.parts) {
      const f = L[n];
      g.visible = !!f && n !== 'base_link';
      if (f) {
        g.position.copy(f.t);
        g.quaternion.copy(Q(f.q));
      }
    }
  }
  frame() {
    const { sys } = this.s;
    const { bench, arm } = sys;
    if (
      bench &&
      (this.bench !== bench || ((this.n = (this.n || 0) + 1) % 30 === 0 && this.sign(bench) !== this.sig))
    )
      this.buildReal(bench);
    if (bench)
      for (const t of bench.things) {
        const m = this.meshes.get(t.id);
        if (m) {
          m.position.copy(t.tf.t);
          m.quaternion.copy(Q(t.tf.q));
        }
      }
    const b = this.s.belief;
    const q = arm?.reach ? arm.pos : null;
    const on = b && q && (b.scene.world.size || b.scene.held.size);
    this.belief.visible = !!on;
    if (on && (b.at !== this.seen || b.scene.held.size)) {
      this.seen = b.at;
      this.buildBelief(b.scene, q);
    }
    if (!q) {
      this.ghost.visible = false;
      return;
    }
    if (this.s.parsed && this.made !== this.s.parsed) this.buildGhost();
    if (!this.parts) return;
    const now = sys.sched.now;
    let show = null;
    this.lost.visible = false;
    const p = this.plan;
    if (p) {
      const end = p.points.at(-1).t;
      const t = (now - p.at) / 1000;
      if (
        t > end + 6 ||
        (t > 0.3 && Math.max(...p.points.at(-1).q.map((x, i) => Math.abs(x - q[i]))) < 0.004)
      )
        this.plan = null;
      else {
        const u = Math.min(end, t % (end + 1.2));
        let i = p.points.findIndex((x) => x.t >= u);
        if (i < 0) i = p.points.length - 1;
        show = [...p.points[i].q, q[6]];
        this.mat.color.set('#ff9a3d');
      }
    }
    if (!show && this.goal) {
      if (this.goal.q) {
        show = [...this.goal.q, q[6]];
        this.mat.color.set(this.goal.bad ? '#ff3b2f' : '#ff9a3d');
      } else {
        this.lost.visible = true;
        this.lost.position.set(this.goal.x, this.goal.y, this.goal.z);
      }
    }
    this.ghost.visible = !!show || this.lost.visible;
    for (const g of this.parts.values()) g.visible = false;
    if (show) this.pose(show);
  }
  dispose() {
    for (const g of [this.real, this.belief, this.ghost]) {
      drop(g);
      this.s.ros.remove(g);
    }
  }
}
