// A hand for robot models: whoever pulls at a link turns the joint above it,
// like the cursor in a CAD program. A click without a pull selects the link.
import * as T from '../../vendor/three.js';

const SMALL = 1e-4;

export class JointHand {
  /**
   * stage: the 3D view with the model.
   * model(): the parsed URDF. get(joint), set(joint, value): its position.
   * onPick(link): somebody clicked on a link, or on nothing (null).
   */
  constructor(stage, { model, get, set, onPick }) {
    Object.assign(this, { stage, model, get, set, onPick });
    this.held = null;
  }

  /** The link under the pointer, and the point that was hit. */
  at(e) {
    const groups = this.stage.linkGroups;
    if (!groups || !this.stage.model?.visible) return null;
    const hit = this.stage.ray(e).intersectObject(this.stage.model, true)[0];
    if (!hit) return null;
    for (const [name, g] of groups) {
      let o = hit.object;
      while (o && o !== g) o = o.parent;
      if (o) return { link: name, group: g, point: hit.point };
    }
    return null;
  }

  /** The next joint above a link that can move by itself. */
  jointAbove(link) {
    const m = this.model();
    for (let name = link, i = 0; i < 60; i++) {
      const j = m?.joints.find((x) => x.child === name);
      if (!j) return null;
      if (j.type !== 'fixed' && !j.mimic) return j;
      name = j.parent;
    }
    return null;
  }

  // ---- what the stage calls ----

  grab(e) {
    const hit = this.at(e);
    this.from = [e.clientX, e.clientY];
    this.moved = false;
    this.picked = hit?.link || null;
    if (!hit) return false;
    const joint = this.jointAbove(hit.link);
    this.held = { joint, group: hit.group, local: hit.group.worldToLocal(hit.point.clone()), to: this.from };
    return true;
  }

  pull(e) {
    if (!this.held) return;
    this.held.to = [e.clientX, e.clientY];
    if (Math.hypot(e.clientX - this.from[0], e.clientY - this.from[1]) > 4) this.moved = true;
  }

  let(e) {
    if (!this.from) return;
    if (Math.hypot(e.clientX - this.from[0], e.clientY - this.from[1]) > 4) this.moved = true;
    if (!this.moved) this.onPick?.(this.picked);
    this.held = null;
    this.from = null;
  }

  hover(e) {
    this.stage.highlight(this.at(e)?.link || null);
  }

  /** In every frame, the joint turns until the held point is under the pointer. */
  frame() {
    const { held, stage } = this;
    if (!held?.joint || !this.moved) return;
    const child = stage.linkGroups.get(held.joint.child);
    if (!child) return;
    const p = held.group.localToWorld(held.local.clone());
    const origin = child.getWorldPosition(new T.Vector3());
    const { x, y, z } = held.joint.axis;
    const axis = new T.Vector3(x, y, z)
      .normalize()
      .applyQuaternion(child.getWorldQuaternion(new T.Quaternion()));
    // How the held point would move on the screen if the joint moved a little.
    const way = held.joint.type === 'prismatic' ? axis : axis.clone().cross(p.clone().sub(origin));
    const here = stage.toScreen(p);
    const there = stage.toScreen(p.clone().addScaledVector(way, SMALL));
    const t = [(there[0] - here[0]) / SMALL, (there[1] - here[1]) / SMALL];
    const d = [held.to[0] - here[0], held.to[1] - here[1]];
    const size = t[0] * t[0] + t[1] * t[1];
    if (size < 25) return; // it moves straight towards the camera: the mouse says nothing
    const step = Math.max(-0.25, Math.min(0.25, ((d[0] * t[0] + d[1] * t[1]) / (size + 900)) * 0.7));
    if (Math.abs(step) > 1e-5) this.set(held.joint, this.get(held.joint) + step);
  }
}
