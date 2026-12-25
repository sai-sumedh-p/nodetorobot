// Draws a MuJoCo model and lets a hand pull at its parts.
import * as T from '../../vendor/three.js';
import { plastic } from './studio.js';

const hex = (r, g, b) => `#${new T.Color().setRGB(r, g, b, T.SRGBColorSpace).getHexString()}`;
export class PhysicsView {
  constructor(stage) {
    this.s = stage;
    this.g = new T.Group();
    stage.ros.add(this.g);
    this.of = null;
  }
  build(ph) {
    this.of = ph;
    this.clear();
    const { m } = ph;
    this.items = [];
    const made = new Map();
    for (let i = 0; i < m.ngeom; i++) {
      const type = m.geom_type[i];
      const s = [0, 1, 2].map((k) => m.geom_size[3 * i + k]);
      if (type === 0 || m.geom_group[i] > 2 || m.geom_rgba[4 * i + 3] === 0) continue;
      let geo = null;
      if (type === 2) geo = new T.SphereGeometry(s[0], 32, 20);
      else if (type === 3) geo = new T.CapsuleGeometry(s[0], 2 * s[1], 10, 28).rotateX(Math.PI / 2);
      else if (type === 4) geo = new T.SphereGeometry(1, 32, 20).scale(...s);
      else if (type === 5) geo = new T.CylinderGeometry(s[0], s[0], 2 * s[1], 44).rotateX(Math.PI / 2);
      else if (type === 6)
        geo = new T.RoundedBoxGeometry(2 * s[0], 2 * s[1], 2 * s[2], 3, Math.min(...s) * 0.28);
      else if (type === 7 && made.has(m.geom_dataid[i])) geo = made.get(m.geom_dataid[i]);
      else if (type === 7) {
        const d = m.geom_dataid[i];
        const va = m.mesh_vertadr[d];
        const fa = m.mesh_faceadr[d];
        geo = new T.BufferGeometry();
        geo.setAttribute(
          'position',
          new T.BufferAttribute(
            Float32Array.from(m.mesh_vert.slice(3 * va, 3 * (va + m.mesh_vertnum[d]))),
            3,
          ),
        );
        geo.setIndex(Array.from(m.mesh_face.slice(3 * fa, 3 * (fa + m.mesh_facenum[d]))));
        geo = geo.toNonIndexed();
        geo.computeVertexNormals();
        made.set(d, geo);
      }
      if (!geo) continue;
      let c = Array.from(m.geom_rgba.slice(4 * i, 4 * i + 3));
      const mat = m.geom_matid[i];
      if (mat >= 0) c = Array.from(m.mat_rgba.slice(4 * mat, 4 * mat + 3));
      const k = new T.Mesh(geo, plastic(hex(...c)));
      k.castShadow = k.receiveShadow = true;
      k.matrixAutoUpdate = false;
      k.userData.body = m.geom_bodyid[i];
      this.g.add(k);
      this.items.push([i, k]);
    }
    this.band = new T.Line(
      new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
      new T.LineBasicMaterial({ color: '#ff2a1a', depthTest: false, transparent: true }),
    );
    this.band.renderOrder = 9;
    this.band.frustumCulled = false;
    this.band.visible = false;
    this.g.add(this.band);
  }
  clear() {
    this.g.traverse((x) => x.geometry?.dispose());
    this.g.clear();
    this.items = [];
  }
  frame() {
    const ph = this.s.sys.physics;
    if (!ph) {
      if (this.of) {
        this.clear();
        this.of = null;
      }
      return;
    }
    if (this.of !== ph) this.build(ph);
    const { d } = ph;
    const X = d.geom_xpos;
    const R = d.geom_xmat;
    for (const [i, k] of this.items) {
      const p = 3 * i;
      const r = 9 * i;
      k.matrix.set(
        R[r],
        R[r + 1],
        R[r + 2],
        X[p],
        R[r + 3],
        R[r + 4],
        R[r + 5],
        X[p + 1],
        R[r + 6],
        R[r + 7],
        R[r + 8],
        X[p + 2],
        0,
        0,
        0,
        1,
      );
    }
    this.band.visible = !!ph.drag;
    if (ph.drag) {
      const a = ph.point(ph.drag.body, ph.drag.at);
      const q = this.band.geometry.attributes.position;
      q.setXYZ(0, ...a);
      q.setXYZ(1, ...ph.drag.to);
      q.needsUpdate = true;
    }
  }
  // ---- the hand of the person ----

  /** What is under the pointer: { body, point } in robot coordinates, or null. */
  at(e) {
    const hit = this.s.ray(e).intersectObjects(
      this.items.map((x) => x[1]),
      false,
    )[0];
    if (!hit) return null;
    const p = this.s.ros.worldToLocal(hit.point.clone());
    return { body: hit.object.userData.body, point: [p.x, p.y, p.z], world: hit.point };
  }
  /** Takes hold of a part. The pull begins when the pointer moves. */
  grab(e) {
    const hit = this.of && this.at(e);
    if (!hit?.body) return false;
    const { d } = this.of;
    const v = [0, 1, 2].map((i) => hit.point[i] - d.xpos[3 * hit.body + i]);
    const R = 9 * hit.body;
    this.held = {
      body: hit.body,
      at: [0, 1, 2].map((i) => d.xmat[R + i] * v[0] + d.xmat[R + 3 + i] * v[1] + d.xmat[R + 6 + i] * v[2]),
      to: hit.point,
      from: [e.clientX, e.clientY],
    };
    this.plane = new T.Plane().setFromNormalAndCoplanarPoint(
      this.s.cam.getWorldDirection(new T.Vector3()),
      hit.world,
    );
    return true;
  }
  pull(e) {
    const { held, of } = this;
    if (!held || !of) return;
    if (!of.drag && Math.hypot(e.clientX - held.from[0], e.clientY - held.from[1]) < 5) return;
    of.drag ??= held;
    const p = this.s.ray(e).ray.intersectPlane(this.plane, new T.Vector3());
    if (!p) return;
    this.s.ros.worldToLocal(p);
    of.drag.to = [p.x, p.y, Math.max(0.005, p.z)];
  }
  let() {
    if (this.of) this.of.drag = null;
    this.held = null;
  }
  dispose() {
    this.clear();
    this.s.ros.remove(this.g);
  }
}
