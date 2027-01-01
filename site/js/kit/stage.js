// The live 3D stage: the cutting mat, the world, the robot and everything the
// robot believes (scan, map, costmap, path, frames) drawn on top.
import * as T from '../../vendor/three.js';
import { KitModel, fuse, light, plastic, ratio, studio, warmUp } from './studio.js';
import { ALL_IDS } from '../content/tracks.js';
import { partGeometry, partMatrix } from './parts.js';
import { L1 } from '../sim/control.js';
import { TfBuffer } from '../engine/tf.js';
import { quatYaw, tfMul, yawQuat } from '../engine/util.js';
import { jointTf, parseUrdf } from '../sim/urdf.js';
import { floorUnder, stands } from '../sim/ground.js';
import { findFile } from '../data/gather.js';
import { PhysicsView } from './physicsview.js';
import { ReachView } from './reachview.js';
import { GzView } from './gzview.js';

const Q = (q) => new T.Quaternion(q.x, q.y, q.z, q.w);

function matTexture(theme) {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = theme.mat;
  x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i <= 40; i++) {
    const p = (i / 40) * 1024;
    const big = i % 20 === 0;
    const mid = i % 4 === 0;
    x.strokeStyle = big ? theme.line : theme.fine;
    x.globalAlpha = big ? 0.75 : mid ? 0.5 : 0.2;
    x.lineWidth = big ? 5 : mid ? 2.2 : 1.4;
    x.beginPath();
    x.moveTo(p, 0);
    x.lineTo(p, 1024);
    x.moveTo(0, p);
    x.lineTo(1024, p);
    x.stroke();
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
export const MATS = {
  green: { mat: '#1f5d4f', line: '#d9efe6', fine: '#9fd1bf' },
  dark: { mat: '#26302f', line: '#8fb3a8', fine: '#5d7d74' },
  gazebo: { mat: '#9ba0a5', line: '#e4e7ea', fine: '#c6cacf' },
};
const KIND = {
  wall: '#ece7dc',
  bench: '#c99a63',
  crate: '#d8a24a',
  post: '#c9c4b8',
  shelf: '#8c9aa6',
  cone: '#ee6a2c',
};

// An articulated version of Kit's arm for the control levels.
class ArmModel extends T.Group {
  constructor() {
    super();
    const o = plastic('#ff6a0f');
    const y = plastic('#ffc21a');
    const d = plastic('#33363c');
    const mesh = (g, m, p) => {
      const k = new T.Mesh(g, m);
      k.castShadow = k.receiveShadow = true;
      if (p) k.position.set(...p);
      return k;
    };
    const base = new T.Group();
    for (const id of ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']) {
      const at = partMatrix(id);
      const m = mesh(partGeometry(id), y);
      m.position.copy(at.p);
      m.quaternion.copy(at.q);
      base.add(m);
    }
    base.scale.setScalar(0.1);
    this.add(base);
    const R = (r, h) => new T.CylinderGeometry(r, r, h, 40);
    const B = (w, h, z) => new T.RoundedBoxGeometry(w, h, z, 4, 0.011);
    this.pan = new T.Group();
    this.pan.position.y = 0.125;
    this.add(this.pan);
    this.pan.add(mesh(R(0.046, 0.05), d, [0, 0.01, 0]), mesh(R(0.036, 0.05), o, [0, 0.045, 0]));
    this.lift = new T.Group();
    this.lift.position.y = 0.075;
    this.pan.add(this.lift);
    const j = (p) => {
      const m = mesh(R(0.027, 0.062), d, p);
      m.rotation.z = Math.PI / 2;
      return m;
    };
    this.lift.add(j([0, 0, 0]), mesh(B(0.036, L1, 0.042), o, [0, L1 / 2, 0]));
    this.elbow = new T.Group();
    this.elbow.position.y = L1;
    this.lift.add(this.elbow);
    this.elbow.add(
      j([0, 0, 0]),
      mesh(B(0.03, 0.13, 0.036), o, [0, 0.065, 0]),
      mesh(R(0.02, 0.03), d, [0, 0.14, 0]),
      mesh(B(0.085, 0.022, 0.034), d, [0, 0.16, 0]),
    );
    this.fingers = [-1, 1].map((s) => {
      const m = mesh(B(0.013, 0.06, 0.028), o, [s * 0.03, 0.195, 0]);
      this.elbow.add(m);
      return [m, s];
    });
  }
  pose(p) {
    this.pan.rotation.y = p[0];
    this.lift.rotation.x = p[1];
    this.elbow.rotation.x = p[2];
    for (const [m, s] of this.fingers) m.position.x = s * (0.011 + p[3] * 0.62);
  }
}

/** The part of a map that is known, as [lowest corner, highest corner]. */
function knownPart({ info, data }) {
  const { width: w, height: h, resolution: r, origin } = info;
  let [x0, x1, y0, y1] = [w, -1, h, -1];
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++)
      if (data[i] >= 0) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = y;
      }
  const { x, y } = origin.position;
  return x1 < 0
    ? null
    : [
        [x + x0 * r, y + y0 * r, 0],
        [x + (x1 + 1) * r, y + (y1 + 1) * r, 0],
      ];
}

export class Stage {
  constructor(canvas, sys, { theme = 'green', bg = null, layers = {}, orbit = true, camera } = {}) {
    this.canvas = canvas;
    this.sys = sys;
    this.theme = theme;
    this.layers = {
      world: true,
      scan: true,
      map: false,
      costmap: false,
      path: true,
      tf: false,
      trail: false,
      rays: false,
      ...layers,
    };
    this.tf = new TfBuffer();
    this.dead = false;
    const g = studio();
    if (!g) {
      this.dead = true;
      return;
    }
    this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.r.toneMapping = T.NeutralToneMapping;
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = T.PCFShadowMap;
    this.r.setClearColor(bg || 0, bg ? 1 : 0);
    const pm = new T.PMREMGenerator(this.r);
    this.env = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene = new T.Scene();
    this.key = light(this.scene, { size: 2.6, dir: [-2.4, 5, 3], power: 2.8 });
    this.scene.environment = this.env;
    // ROS frames have Z up; everything inside `ros` uses robot coordinates.
    this.ros = new T.Group();
    this.ros.rotation.x = -Math.PI / 2;
    this.scene.add(this.ros);
    this.cam = new T.PerspectiveCamera(34, 1, 0.02, 60);
    this.view = { yaw: -0.7, pitch: 0.72, dist: 3.2, target: new T.Vector3(), follow: true, ...camera };
    this.want = { ...this.view };
    this.first = { ...this.view, target: this.view.target.clone() };
    this.alone = !camera || sys.trip; // nobody has said where to look from
    this.wide = 0;
    this.off = [
      sys.on('world', () => {
        this.dirty = true;
        if (this.wide) this.overview(this.wide, true);
      }),
      sys.on('scene', (m) => {
        this.belief = m && { scene: m.scene, at: (this.tellings = (this.tellings || 0) + 1) };
      }),
      sys.on('planned', (p) => {
        if (this.reach && p.group !== 'hand') this.reach.plan = { ...p, at: sys.sched.now };
      }),
      ...this.taps(),
    ];
    this.dirty = true;
    this.frames = new Map();
    this.lowPitch = 0.12; // how flat somebody can look at the scene
    if (orbit) this.controls();
    canvas.addEventListener('webglcontextrestored', () => {
      this.painted = null;
    });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement);
    this.resize();
    if (camera?.overview) this.overview(camera.pitch || 1.25, true);
  }

  taps() {
    const g = this.sys.graph;
    return [
      g.tap('/tf', (m, p) => m.transforms.forEach((x) => this.tf.set(x, false, p.node.fq))),
      g.tap('/tf_static', (m, p) => m.transforms.forEach((x) => this.tf.set(x, true, p.node.fq))),
      g.tap('/scan', (m) => {
        this.scan = m;
        this.scanAt = this.sys.sched.now;
      }),
      g.tap('/points', (m) => {
        this.pointCloud = m;
        this.pointsDirty = true;
      }),
      g.tap('/map', (m) => {
        this.mapMsg = m;
        this.mapDirty = true;
      }),
      g.tap('/global_costmap/costmap', (m) => {
        this.costMsg = m;
        this.costDirty = true;
      }),
      g.tap('/plan', (m) => {
        this.path = m.poses.map((p) => [p.pose.position.x, p.pose.position.y]);
        this.pathDirty = true;
        this.pathAt = this.sys.sched.now;
      }),
      g.tap('/robot_description', (m) => {
        this.urdf = m.data;
        this.urdfDirty = true;
      }),
      g.tap('/particle_cloud', (m) => {
        this.cloud = m.poses;
      }),
      g.tap('/goal_pose', (m) => this.goal(m.pose.position, quatYaw(m.pose.orientation))),
    ];
  }

  /** The world of Gazebo, when it runs with a window. */
  get gazebo() {
    const w = this.sys.gz;
    return w?.gui && !this.sys.robot ? w : null;
  }
  /** Who drives here: Kit in its own simulator, or the robot in Gazebo. */
  get driver() {
    return this.sys.robot || this.gazebo?.robot || null;
  }

  resize() {
    const b = this.canvas.parentElement.getBoundingClientRect();
    if (!b.width || !b.height || this.dead) return;
    this.w = b.width;
    this.h = b.height;
    this.painted = null; // a new size empties the canvas
    this.r.setPixelRatio(ratio());
    this.r.setSize(b.width, b.height, false);
    this.cam.aspect = b.width / b.height;
    // A panel over the right side of the picture: the middle of the view moves into the free part.
    this.hides = Math.min(this.covered || 0, b.width * 0.62);
    if (this.hides) this.cam.setViewOffset(b.width, b.height, this.hides / 2, 0, b.width, b.height);
    else this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
    if (this.wide) this.overview(this.wide, true);
  }

  /** So many pixels at the right side lie under a panel. */
  cover(px) {
    if (Math.abs(px - (this.covered || 0)) < 2) return;
    this.covered = px;
    this.framed = null; // look again how everything fits
    this.resize();
  }

  /**
   * Without a camera of its own, the view finds one: a small robot alone would be a dot in the picture
   * of a whole room. It leaves that to the person as soon as they have zoomed or moved it.
   */
  frameAlone() {
    const { robot, arm, bench, physics, trip } = this.sys;
    if (trip) {
      this.frameTrip();
      return;
    }
    if (this.gazebo) {
      if (this.framed !== this.gazebo) this.overview(0.9);
      this.framed = this.gazebo;
      return;
    }
    const what = robot ? null : physics || bench || (arm && this.armModel) || this.model;
    if (what === this.framed) return;
    this.framed = what;
    if (!what) return;
    this.want.pitch = 0.42;
    if (what === physics) this.frameBox(this.content(), { pad: 0.26, follow: physics.loose });
    else if (what === this.model) this.frameModel({ pad: 0.16 });
    else {
      // The arm with its table, and the room in which it moves.
      const room =
        what === bench
          ? [
              [-0.2, -0.42, 0],
              [0.62, 0.42, 0.6],
            ]
          : [
              [-0.16, -0.2, 0],
              [0.36, 0.2, 0.46],
            ];
      this.frameBox(this.boxOf(room), { pad: 0.06 });
    }
  }
  /** A recording: the picture grows with everything that the robot has seen so far. */
  frameTrip() {
    const now = performance.now();
    if (now - (this.tripAt || 0) < 400) return;
    this.tripAt = now;
    const box = this.content();
    if (box.isEmpty() || this.framed?.containsBox(box)) return;
    if (this.framed) box.union(this.framed);
    // With a little air around it, so that the camera does not move for every new centimetre.
    this.framed = box.clone().expandByScalar(0.06 * box.getSize(new T.Vector3()).length());
    this.frameBox(this.framed, { pad: 0.03, bar: this.bar });
    const { x, z } = this.framed.getCenter(new T.Vector3());
    this.floorAt = [2 * Math.round(x / 2), 2 * Math.round(-z / 2), 0];
    this.world.position.set(...this.floorAt);
  }
  /** Back to the usual view. */
  usual() {
    this.touched = false;
    if (this.driver) this.look({ follow: true, pitch: 0.62, dist: 2.6 });
    else if (this.gazebo) this.overview(0.9);
    else {
      this.look({ ...this.first, target: this.first.target.clone() });
      this.framed = null;
      this.frameAlone();
    }
  }

  /**
   * Mouse and touch. A hand (this.phys or this.hand) may take what is under the
   * pointer; otherwise a drag turns the view, two fingers or Shift move and
   * zoom it.
   */
  controls() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const fingers = new Map();
    let holder = null;
    let last = null;
    let start = null; // of a press that may become a tap
    const middle = () => {
      const [a, b] = [...fingers.values()];
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, far: Math.hypot(a[0] - b[0], a[1] - b[1]) };
    };

    c.addEventListener('pointerdown', (e) => {
      if (this.tool) {
        this.toolDown(e);
        return;
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      c.setPointerCapture(e.pointerId);
      if (fingers.size === 2) {
        holder?.let();
        holder = null;
        this.holding = false;
        last = middle();
        return;
      }
      if (!e.button && !e.shiftKey)
        holder =
          [this.phys, this.hand].find((x) => x?.grab(e)) ||
          (this.gazebo && this.gz?.grab(e) ? this.gz : null);
      this.holding = !!holder;
      if (holder) c.style.cursor = 'grabbing';
      last = { x: e.clientX, y: e.clientY, pan: !!e.button || e.shiftKey };
      start = [e.clientX, e.clientY];
    });

    c.addEventListener('pointermove', (e) => {
      if (this.toolAt) {
        this.toolMove(e);
        return;
      }
      if (!fingers.has(e.pointerId)) {
        this.hand?.hover?.(e);
        return;
      }
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (holder) {
        holder.pull(e);
        return;
      }
      if (fingers.size === 2) {
        const now = middle();
        if (last.far && now.far) this.zoom(last.far / now.far);
        this.shift(now.x - last.x, now.y - last.y);
        last = now;
        return;
      }
      if (!last) return;
      const [dx, dy] = [e.clientX - last.x, e.clientY - last.y];
      last = { ...last, x: e.clientX, y: e.clientY };
      if (last.pan) this.shift(dx, dy);
      else {
        this.wide = 0;
        this.want.yaw -= dx * 0.007;
        this.want.pitch = Math.min(1.5, Math.max(this.lowPitch, this.want.pitch + dy * 0.006));
      }
    });

    const up = (e) => {
      if (this.toolAt) this.toolUp(e);
      fingers.delete(e.pointerId);
      if (start && e.type === 'pointerup' && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 5)
        this.onTap?.(e);
      start = null;
      if (holder) {
        holder.let(e);
        holder = null;
        c.style.cursor = '';
      } else this.hand?.let?.(e);
      this.holding = false;
      const [rest] = fingers.values();
      last = rest ? { x: rest[0], y: rest[1] } : null;
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('pointerleave', () => this.highlight(null));
    c.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && this.gentle) return;
        e.preventDefault();
        this.zoom(Math.exp(e.deltaY * 0.0012));
      },
      { passive: false },
    );
    c.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  /** Moves the view sideways, by so many pixels. */
  shift(dx, dy) {
    this.wide = 0;
    this.touched = true;
    this.want.follow = false;
    const k = this.view.dist * 0.0016;
    const s = Math.sin(this.view.yaw);
    const o = Math.cos(this.view.yaw);
    // Seen from the side, up and down moves the point of view up and down.
    const flat = Math.sin(this.view.pitch);
    this.want.target = this.want.target
      .clone()
      .add(new T.Vector3((-dx * o - dy * s * flat) * k, dy * (1 - flat) * k, (dx * s - dy * o * flat) * k));
  }
  zoom(k) {
    this.wide = 0;
    this.touched = true;
    this.want.dist = Math.min(18, Math.max(0.15, this.want.dist * k));
  }
  /**
   * Turns the camera to the whole robot. `pad` is the free part at each edge, and `bar` the height in
   * pixels of what lies over the lower edge of the picture, such as buttons.
   */
  frameModel(opts) {
    if (this.model) this.frameBox(this.modelBox(), opts);
  }
  modelBox() {
    this.scene.updateMatrixWorld(); // before the first picture, nothing has its place yet
    return new T.Box3().setFromObject(this.model);
  }
  /** A box in robot coordinates, [lowest corner, highest corner], as a box of the scene. */
  boxOf([lo, hi]) {
    return new T.Box3(new T.Vector3(lo[0], lo[2], -hi[1]), new T.Vector3(hi[0], hi[2], -lo[1]));
  }
  /** Everything that a camera should show: the model, or what the physics moves. */
  content() {
    const box = this.sys.physics?.box?.();
    if (box) return this.boxOf(box);
    if (this.sys.trip) return this.recorded();
    return this.model && !this.sys.robot ? this.modelBox() : null;
  }
  /** All that a recording shows at this moment: the robot, and what it knows about its surroundings. */
  recorded() {
    const box = new T.Box3();
    this.scene.updateMatrixWorld();
    if (this.model?.visible && this.model.children.length) box.setFromObject(this.model);
    if (this.mapMesh?.visible) {
      if (this.knownOf !== this.mapMsg) [this.knownOf, this.known] = [this.mapMsg, knownPart(this.mapMsg)];
      if (this.known) box.union(this.boxOf(this.known));
    }
    for (const m of [this.points, this.cloudMesh, this.pathMesh]) {
      if (!m?.visible) continue;
      const { attributes, drawRange } = m.geometry;
      const n = Math.min(attributes.position.count, drawRange.count);
      const v = new T.Vector3();
      for (let i = 0; i < n; i++)
        box.expandByPoint(m.localToWorld(v.fromBufferAttribute(attributes.position, i)));
    }
    // Only frames: then these are what somebody wants to see.
    const root = box.isEmpty() && this.root();
    if (root)
      for (const f of this.tf.names()) {
        const at = this.tf.try(root, f);
        if (at) box.union(this.boxOf([at.tf.t, at.tf.t].map((p) => [p.x, p.y, p.z])).expandByScalar(0.2));
      }
    return box;
  }
  /** Seen from above: one robot alone, or the whole room. */
  top(opts) {
    const box = this.content();
    if (!box || box.isEmpty()) {
      this.overview(1.5);
      return;
    }
    this.want.pitch = 1.5;
    this.want.yaw = 0;
    this.frameBox(box, opts);
  }
  frameBox(b, { pad = 0.1, bar = 0, follow = false } = {}) {
    if (b.isEmpty()) return;
    const across = b.getSize(new T.Vector3()).length();
    // The axes of the frames are as long as fits to the robot: 13 cm would hide a small arm.
    if (!this.sys.robot) this.axisSize = Math.min(1.6, Math.max(0.12, (across * 0.11) / 0.13));
    const { yaw, pitch } = this.want;
    const back = new T.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );
    const right = new T.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = back.clone().cross(right);
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (i) =>
        new T.Vector3(b[i & 1 ? 'max' : 'min'].x, b[i & 2 ? 'max' : 'min'].y, b[i & 4 ? 'max' : 'min'].z),
    );
    const tan = Math.tan((this.cam.fov * Math.PI) / 360);
    const wide = tan * this.cam.aspect * (1 - (this.hides || 0) / (this.w || 1));
    // The free part of the picture, where 1 is the upper edge and -1 the lower one.
    const low = -1 + pad + (2 * bar) / (this.canvas.clientHeight || 400);
    const [middle, half] = [(1 - pad + low) / 2, (1 - pad - low) / 2];
    const target = b.getCenter(new T.Vector3());
    let dist = 1;
    // Near corners look larger than far ones, so this closes in on the answer step by step.
    for (let i = 0; i < 24; i++) {
      const v = corners.map((c) => c.clone().sub(target));
      const deep = Math.max(...v.map((c) => c.dot(back)));
      dist = Math.max(dist, deep + 0.05);
      const xs = v.map((c) => c.dot(right) / ((dist - c.dot(back)) * wide));
      const ys = v.map((c) => c.dot(up) / ((dist - c.dot(back)) * tan));
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      target.addScaledVector(right, ((x0 + x1) / 2) * dist * wide);
      target.addScaledVector(up, ((y0 + y1) / 2 - middle) * dist * tan);
      dist *= Math.max((x1 - x0) / 2 / (1 - pad), (y1 - y0) / 2 / half);
    }
    this.look({ dist: Math.min(this.sys.trip ? 45 : 17, Math.max(0.15, dist)), follow, target });
  }
  look(o) {
    this.wide = 0;
    Object.assign(this.want, o);
    this.shadows(2.6);
  }
  shadows(r) {
    const c = this.key.shadow.camera;
    if (c.right === r) return;
    Object.assign(c, { left: -r, right: r, top: r, bottom: -r });
    c.updateProjectionMatrix();
  }
  // The whole room in view, from above (1.5) or at an angle.
  overview(pitch = 1.5, jump = false) {
    const b = this.sys.robot?.world.bounds || this.gazebo?.bounds || [-1, -1, 1, 1];
    const w = b[2] - b[0];
    const d = b[3] - b[1];
    const t = 2 * Math.tan((17 * Math.PI) / 180);
    const dist =
      (Math.max((d * Math.sin(pitch) + 0.9) / t, (w + 0.3) / (t * this.cam.aspect)) +
        (d / 2) * Math.cos(pitch)) *
      1.03;
    // A bar over the upper edge: the room moves down and a little away.
    const over = this.h ? Math.min(0.4, (this.above || 0) / this.h) : 0;
    const far = dist / (1 - over);
    this.look({
      pitch,
      yaw: 0,
      dist: far,
      follow: false,
      target: new T.Vector3((b[0] + b[2]) / 2, 0, -(b[1] + b[3]) / 2 + 0.3 - (over * far * t) / 2),
    });
    this.wide = pitch;
    this.shadows(Math.max(w, d) * 0.62);
    if (jump) this.view = { ...this.want, target: this.want.target.clone() };
  }

  // Click and drag sets a pose, like the goal tool in RViz.
  setTool(kind, done) {
    this.tool = kind;
    this.toolDone = done;
    this.canvas.style.cursor = kind ? 'crosshair' : '';
  }
  /** The ray from the eye through the pointer. */
  ray(e) {
    const b = this.canvas.getBoundingClientRect();
    const r = new T.Raycaster();
    r.setFromCamera(
      new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      this.cam,
    );
    return r;
  }
  /** Where a point of the scene is on the page, as [clientX, clientY]. */
  toScreen(v) {
    const b = this.canvas.getBoundingClientRect();
    const p = v.clone().project(this.cam);
    return [b.left + ((p.x + 1) / 2) * b.width, b.top + ((1 - p.y) / 2) * b.height];
  }
  /** Lets one link of the robot model glow. */
  highlight(link) {
    if (link === this.glowing) return;
    const paint = (name, on) =>
      this.linkGroups?.get(name)?.traverse((x) => {
        if (x.material?.emissive) x.material.emissive.set(on ? '#7a4d00' : '#000000');
      });
    if (this.glowing) paint(this.glowing, false);
    this.glowing = link;
    if (link) paint(link, true);
    if (!this.holding) this.canvas.style.cursor = link ? 'grab' : '';
  }
  ground(e) {
    const v = new T.Vector3();
    return this.ray(e).ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), v)
      ? { x: v.x, y: -v.z }
      : null;
  }
  toolDown(e) {
    this.toolAt = this.ground(e);
    if (this.toolAt) {
      this.canvas.setPointerCapture(e.pointerId);
      this.goal(this.toolAt, 0, this.tool === 'pose' ? '#12a594' : '#ee5f97');
    }
  }
  toolMove(e) {
    const g = this.ground(e);
    if (g) {
      this.toolYaw = Math.atan2(g.y - this.toolAt.y, g.x - this.toolAt.x);
      this.goal(this.toolAt, this.toolYaw, this.tool === 'pose' ? '#12a594' : '#ee5f97');
    }
  }
  toolUp() {
    const a = this.toolAt;
    this.toolAt = null;
    const k = this.tool;
    const done = this.toolDone;
    this.setTool(null);
    done?.(k, a.x, a.y, this.toolYaw || 0);
    this.toolYaw = 0;
  }
  goal(p, yaw, color = '#ee5f97') {
    if (!this.arrow) {
      this.arrow = new T.Group();
      const s = new T.Mesh(
        new T.CylinderGeometry(0.022, 0.022, 0.3, 16).rotateZ(-Math.PI / 2).translate(0.15, 0, 0),
        new T.MeshBasicMaterial(),
      );
      const h = new T.Mesh(
        new T.ConeGeometry(0.065, 0.14, 24).rotateZ(-Math.PI / 2).translate(0.36, 0, 0),
        s.material,
      );
      this.arrow.add(s, h);
      this.ros.add(this.arrow);
    }
    this.arrow.children[0].material.color.set(color);
    this.arrow.position.set(p.x, p.y, 0.05);
    this.arrow.rotation.z = yaw;
    this.arrow.visible = true;
  }

  // ---- scene ----
  rebuild() {
    this.dirty = false;
    if (this.world) this.ros.remove(this.world);
    this.world = new T.Group();
    this.world.position.set(...(this.floorAt || [0, 0, 0]));
    this.ros.add(this.world);
    const { robot, arm } = this.sys;
    const gz = this.gazebo;
    this.kit = null;
    this.armModel = null;
    this.dropModel();
    this.urdfDirty = !!this.urdf;
    const look = MATS[gz ? 'gazebo' : this.theme];
    const tex = matTexture(look);
    const wide = this.sys.physics || this.sys.recording;
    const b = robot?.world.bounds || gz?.bounds || (wide ? [-20, -20, 20, 20] : [-3.2, -3.2, 3.2, 3.2]);
    const [w, h] = arm && !robot ? [2, 2] : [b[2] - b[0], b[3] - b[1]];
    const [cx, cy] = arm && !robot ? [0, 0] : [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    tex.repeat.set(w / 2, h / 2);
    tex.offset.set((cx - w / 2) / 2, (cy - h / 2) / 2);
    const mat = new T.Mesh(
      new T.RoundedBoxGeometry(w + 0.3, h + 0.3, 0.05, 3, 0.024),
      new T.MeshStandardMaterial({ color: look.mat, roughness: 0.9 }),
    );
    mat.position.set(cx, cy, -0.027);
    mat.receiveShadow = true;
    const top = new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshStandardMaterial({ map: tex, roughness: 0.92 }),
    );
    top.position.set(cx, cy, 0.0006);
    top.receiveShadow = true;
    this.world.add(mat, top);
    this.floor = [mat, top];
    for (const [x0, y0, x1, y1, z, kind] of robot?.world.boxes || []) {
      const zz = kind === 'wall' ? 0.24 : z;
      const m = new T.Mesh(
        new T.RoundedBoxGeometry(x1 - x0, y1 - y0, zz, 3, Math.min(0.02, (x1 - x0) / 3, (y1 - y0) / 3)),
        plastic(KIND[kind] || '#bbbbbb'),
      );
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, zz / 2);
      m.castShadow = m.receiveShadow = true;
      this.world.add(m);
    }
    fuse(this.world, this.floor);
    if (robot) {
      this.kit = new KitModel(this.kitOptions || { have: ALL_IDS.filter((id) => !/^[lp]/.test(id)) }); // the workbench stays at home
      this.kit.scale.setScalar(0.1);
      this.kit.rotation.set(Math.PI / 2, Math.PI / 2, 0, 'XYZ');
      fuse(
        this.kit,
        ['a1', 'a2'].map((id) => this.kit.parts.get(id)), // the wheels turn
      );
      this.holder = new T.Group();
      this.holder.add(this.kit);
      this.world.add(this.holder);
    }
    if (arm && !arm.reach && !robot) {
      this.armModel = new ArmModel();
      const g = new T.Group();
      g.rotation.set(Math.PI / 2, Math.PI / 2, 0);
      g.add(this.armModel);
      this.world.add(g);
      const cube = new T.Mesh(new T.RoundedBoxGeometry(0.036, 0.036, 0.036, 3, 0.005), plastic('#ee5f97'));
      cube.castShadow = true;
      this.cube = cube;
      this.world.add(cube);
      const up = 0.2;
      const stand = (o, c) => {
        const m = new T.Mesh(
          new T.CylinderGeometry(0.055, 0.06, up + o.z - 0.02, 32).rotateX(Math.PI / 2),
          plastic(c),
        );
        m.position.set(o.x, o.y, (up + o.z - 0.02) / 2);
        m.castShadow = m.receiveShadow = true;
        this.world.add(m);
      };
      stand(arm.cube, '#ece7dc');
      stand(arm.bin, '#1f4fe0');
      this.armLift = up;
    }
    if (!robot && !gz) {
      this.scan = null;
      this.mapMsg = null;
      this.costMsg = null;
      this.path = null;
      this.tf = new TfBuffer();
      for (const p of this.sys.graph.topics.get('/tf_static')?.pubs || [])
        for (const m of p.kept) m.msg.transforms.forEach((x) => this.tf.set(x, true, p.node.fq));
      for (const k of ['mapMesh', 'costMesh', 'pathMesh', 'points', 'arrow'])
        if (this[k]) {
          this.ros.remove(this[k]);
          this[k] = null;
        }
    }
  }

  grid(key, msg, color, z) {
    let m = this[key];
    const { width: w, height: h, resolution: r, origin } = msg.info;
    const px = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) px.set(color(msg.data[i]), i * 4);
    if (m) {
      this.ros.remove(m);
      m.material.map.dispose();
      m.material.dispose();
      m.geometry.dispose();
    }
    const t = new T.DataTexture(px, w, h, T.RGBAFormat);
    t.magFilter = T.NearestFilter;
    t.colorSpace = T.SRGBColorSpace;
    t.needsUpdate = true;
    m = this[key] = new T.Mesh(
      new T.PlaneGeometry(w * r, h * r),
      new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }),
    );
    m.position.set(origin.position.x + (w * r) / 2, origin.position.y + (h * r) / 2, z);
    m.renderOrder = key === 'mapMesh' ? 1 : 2;
    this.ros.add(m);
  }

  // A shape file as a geometry, made once and shared by all parts that use it.
  // A file that is still on its way comes with .load, and is drawn when it is here.
  meshOf(file) {
    const store = this.sys.meshes;
    const k = store && findFile(store.keys(), file);
    let g = k ? store.get(k) : null;
    if (g?.load) {
      if (!g.busy) {
        g.busy = g.load().then(
          (p) => {
            store.set(k, p);
            this.urdfDirty = true;
          },
          () => {
            store.delete(k);
          },
        );
      }
      return null;
    }
    if (!(g instanceof Float32Array)) return g || null;
    const p = g;
    g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(p, 3));
    if (p.normals) g.setAttribute('normal', new T.BufferAttribute(p.normals, 3));
    else g.computeVertexNormals();
    if (p.colors) {
      const c = new T.Color();
      const out = new Float32Array(p.colors.length);
      let last = '';
      for (let i = 0; i < out.length; i += 3) {
        const key = `${p.colors[i]} ${p.colors[i + 1]} ${p.colors[i + 2]}`;
        if (key !== last) {
          c.setRGB(p.colors[i], p.colors[i + 1], p.colors[i + 2], T.SRGBColorSpace);
          last = key;
        }
        out[i] = c.r;
        out[i + 1] = c.g;
        out[i + 2] = c.b;
      }
      g.setAttribute('color', new T.BufferAttribute(out, 3));
    }
    g.userData.shared = true;
    store.set(k, g);
    return g;
  }

  dropModel() {
    if (!this.model) return;
    this.ros.remove(this.model);
    this.model.traverse((x) => {
      if (x.geometry && !x.geometry.userData.shared) x.geometry.dispose();
      x.material?.dispose();
    });
    this.model = null;
  }

  buildUrdf() {
    this.urdfDirty = false;
    this.dropModel();
    let m;
    try {
      m = parseUrdf(this.urdf);
    } catch {
      return;
    }
    this.parsed = m;
    this.model = new T.Group();
    this.linkGroups = new Map();
    for (const l of m.links.values()) {
      const g = new T.Group();
      for (const v of this.collisions ? l.collisions : l.visuals) {
        const s = v.shape;
        const own = s.type === 'mesh' ? this.meshOf(s.file) : null;
        const lost = s.type === 'mesh' && !own;
        const a = v.color[3] ?? 1;
        const geo =
          own ||
          (s.type === 'capsule'
            ? new T.CapsuleGeometry(s.r, s.h, 12, 32).rotateX(Math.PI / 2)
            : s.type === 'box'
              ? new T.RoundedBoxGeometry(...s.size, 3, Math.min(...s.size) * 0.12)
              : s.type === 'cylinder'
                ? new T.CylinderGeometry(s.r, s.r, s.h, 48).rotateX(Math.PI / 2)
                : s.type === 'sphere'
                  ? new T.SphereGeometry(s.r, 40, 24)
                  : new T.BoxGeometry(0.03, 0.03, 0.03));
        const tint = own?.attributes.color;
        const mat = lost
          ? new T.MeshBasicMaterial({ color: '#aab0b7', wireframe: true })
          : new T.MeshPhysicalMaterial({
              color: tint ? '#ffffff' : new T.Color().setRGB(...v.color.slice(0, 3), T.SRGBColorSpace),
              vertexColors: !!tint,
              roughness: 0.5,
              clearcoat: 0.25,
              side: own ? T.DoubleSide : T.FrontSide,
              transparent: a < 1,
              opacity: a,
            });
        const k = new T.Mesh(geo, mat);
        if (own) k.scale.set(...s.scale);
        k.position.copy(v.origin.t);
        k.quaternion.copy(Q(v.origin.q));
        k.castShadow = k.receiveShadow = !lost;
        g.add(k);
      }
      this.linkGroups.set(l.name, g);
      this.model.add(g);
    }
    this.ros.add(this.model);
  }

  // A PointCloud2, thinned out to 60,000 points, coloured by height.
  drawCloud(at) {
    const m = this.pointCloud;
    const f = at(m.header.frame_id);
    const F = Object.fromEntries(m.fields.map((x) => [x.name, x]));
    if (!f || !F.x || F.x.datatype !== 7) return;
    const data = m.data instanceof Uint8Array ? m.data : Uint8Array.from(m.data);
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const n = Math.floor(data.length / m.point_step);
    const step = Math.max(1, Math.ceil(n / 60000));
    const pos = [];
    const M = new T.Matrix4().compose(new T.Vector3().copy(f.tf.t), Q(f.tf.q), new T.Vector3(1, 1, 1));
    const p = new T.Vector3();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < n; i += step) {
      const o = i * m.point_step;
      p.set(
        v.getFloat32(o + F.x.offset, !m.is_bigendian),
        v.getFloat32(o + F.y.offset, !m.is_bigendian),
        v.getFloat32(o + F.z.offset, !m.is_bigendian),
      );
      if (!Number.isFinite(p.x + p.y + p.z)) continue;
      p.applyMatrix4(M);
      pos.push(p.x, p.y, p.z);
      lo = Math.min(lo, p.z);
      hi = Math.max(hi, p.z);
    }
    const c = new T.Color();
    const col = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 3) {
      c.setHSL(0.62 - 0.6 * ((pos[i + 2] - lo) / Math.max(0.01, hi - lo)), 0.9, 0.55);
      col.set([c.r, c.g, c.b], i);
    }
    if (this.cloudMesh) {
      this.ros.remove(this.cloudMesh);
      this.cloudMesh.geometry.dispose();
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.BufferAttribute(col, 3));
    this.cloudMesh = new T.Points(g, new T.PointsMaterial({ size: 0.02, vertexColors: true }));
    this.cloudMesh.frustumCulled = false;
    this.ros.add(this.cloudMesh);
  }

  axes(name) {
    let g = this.frames.get(name);
    if (!g) {
      g = new T.Group();
      [
        [1, 0, 0, '#ff2d2d'],
        [0, 1, 0, '#24c24a'],
        [0, 0, 1, '#2f6bff'],
      ].forEach(([x, y, z, c]) => {
        const m = new T.Mesh(
          new T.CylinderGeometry(0.0055, 0.0055, 0.13, 10).translate(0, 0.065, 0),
          new T.MeshBasicMaterial({ color: c, depthTest: false }),
        );
        m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), new T.Vector3(x, y, z));
        m.renderOrder = 9;
        g.add(m);
      });
      this.ros.add(g);
      this.frames.set(name, g);
    }
    return g;
  }
  root() {
    for (const f of ['map', 'odom', 'world']) if (this.tf.has(f)) return f;
    return this.parsed && !this.sys.robot && !this.gazebo ? this.parsed.root : this.tf.names()[0];
  }

  render(dt = 0.016) {
    if (this.dead || !this.w) return;
    if (this.dirty) this.rebuild();
    const { robot, arm } = this.sys;
    const root = this.root();
    const L = this.layers;
    // Odometry begins where the robot was put down, and that is not always the middle of the world.
    const home = root === 'odom' && (this.sys.robot?.start || this.gazebo?.robot?.first);
    const away = home && { t: { x: home.x, y: home.y, z: 0 }, q: yawQuat(home.yaw) };
    const at = (f) => {
      const k = root && this.tf.try(root, f);
      return k && away ? { ...k, tf: tfMul(away, k.tf) } : k;
    };
    this.atRoot = at;
    if (this.holder && robot) {
      this.holder.position.set(robot.x, robot.y, 0);
      this.holder.rotation.z = robot.yaw;
      const { parts } = this.kit;
      for (const [id, s, i] of [
        ['a1', -1, 0],
        ['a2', 1, 1],
      ]) {
        const m = parts.get(id);
        m.quaternion
          .copy(m.userData.home.q)
          .premultiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), robot.wheels[i]));
        void s;
      }
      this.world.visible = true;
      this.holder.visible = L.world;
    }
    if (this.armModel && arm) {
      this.armModel.pose(arm.pos);
      this.cube.position.set(arm.cube.x, arm.cube.y, Math.max(0.018, arm.cube.z + this.armLift));
    }
    if (this.sys.marks !== this.marked) this.markFloor();
    if (this.sys.physics || this.phys) {
      this.phys ??= new PhysicsView(this);
      this.phys.frame();
    }
    if ((this.sys.bench || arm?.reach) && !robot) {
      this.reach ??= new ReachView(this);
      this.reach.frame();
    }
    if (this.sys.gz || this.gz) {
      this.gz ??= new GzView(this);
      this.gz.frame();
    }
    if (this.urdfDirty && !this.armModel && !robot && !this.gazebo) this.buildUrdf();
    if (this.model) {
      this.model.visible = !robot && !this.gazebo;
      if (this.model.visible && this.parsed)
        for (const [n, g] of this.linkGroups) {
          const f = this.tf.try(this.parsed.root, n) || staticPose(this.parsed, n);
          g.visible = !!f;
          if (f) {
            g.position.copy(f.tf.t);
            g.quaternion.copy(Q(f.tf.q));
          }
        }
    }
    if (this.mapMsg && this.mapDirty && L.map) {
      this.mapDirty = false;
      this.grid(
        'mapMesh',
        this.mapMsg,
        (v) => (v < 0 ? [205, 205, 205, 90] : v > 50 ? [12, 12, 14, 255] : [254, 254, 254, 215]),
        0.004,
      );
    }
    if (this.mapMesh) this.mapMesh.visible = L.map && !!this.mapMsg;
    if (this.costMsg && this.costDirty && L.costmap) {
      this.costDirty = false;
      this.grid(
        'costMesh',
        this.costMsg,
        (v) =>
          v <= 0
            ? [0, 0, 0, 0]
            : v >= 100
              ? [236, 58, 34, 235]
              : v >= 99
                ? [255, 122, 31, 200]
                : [31, 79 + v, 224, 30 + v * 1.4],
        0.007,
      );
    }
    if (this.costMesh) this.costMesh.visible = L.costmap;
    const f = this.scan && L.scan && this.sys.sched.now - this.scanAt < 700 && at(this.scan.header.frame_id);
    if (!this.points) {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(3 * 720), 3));
      this.points = new T.Points(
        g,
        new T.PointsMaterial({
          color: '#ff2a1a',
          size: 0.042,
          sizeAttenuation: true,
          depthTest: false,
          transparent: true,
        }),
      );
      this.points.frustumCulled = false;
      this.points.renderOrder = 6;
      this.ros.add(this.points);
    }
    this.points.visible = !!f;
    this.points.material.size = 0.026 + this.view.dist * 0.0055;
    if (f) {
      const p = this.points.geometry.attributes.position;
      let n = 0;
      const s = this.scan;
      const m = new T.Matrix4().compose(new T.Vector3().copy(f.tf.t), Q(f.tf.q), new T.Vector3(1, 1, 1));
      const v = new T.Vector3();
      s.ranges.forEach((r, i) => {
        if (!Number.isFinite(r) || r > s.range_max) return;
        const a = s.angle_min + i * s.angle_increment;
        v.set(Math.cos(a) * r, Math.sin(a) * r, 0).applyMatrix4(m);
        p.setXYZ(n++, v.x, v.y, v.z);
      });
      p.needsUpdate = true;
      this.points.geometry.setDrawRange(0, n);
    }
    if (this.pointCloud && this.pointsDirty) {
      this.pointsDirty = false;
      this.drawCloud(at);
    }
    if (this.cloudMesh) this.cloudMesh.visible = L.scan;
    if (this.pathDirty && this.path?.length > 1) {
      this.pathDirty = false;
      if (this.pathMesh) {
        this.ros.remove(this.pathMesh);
        this.pathMesh.geometry.dispose();
      }
      const c = new T.CatmullRomCurve3(
        this.path
          .filter((_, i) => i % 3 === 0 || i === this.path.length - 1)
          .map(([x, y]) => new T.Vector3(x, y, 0.02)),
      );
      this.pathMesh = new T.Mesh(
        new T.TubeGeometry(c, Math.min(400, this.path.length * 2), 0.014, 8),
        new T.MeshBasicMaterial({ color: '#19c37d' }),
      );
      this.ros.add(this.pathMesh);
    }
    if (this.pathMesh) this.pathMesh.visible = L.path && this.sys.sched.now - this.pathAt < 2500;
    if (L.tf && root) {
      const names = this.tf.names();
      for (const n of names) {
        const k = at(n);
        const g = this.axes(n);
        g.visible = !!k;
        if (k) {
          g.position.copy(k.tf.t);
          g.quaternion.copy(Q(k.tf.q));
          g.scale.setScalar(this.axisSize || 1);
        }
      }
      for (const [n, g] of this.frames) if (!names.includes(n)) g.visible = false;
    } else for (const g of this.frames.values()) g.visible = false;
    const { driver } = this;
    const way = L.trail && driver?.trail.length > 1 ? driver.trail : null;
    if (this.trailMesh) this.trailMesh.visible = !!way;
    if (way && (way !== this.trailOf || way.length !== this.trailN)) {
      this.trailOf = way;
      this.trailN = way.length;
      if (this.trailMesh) this.ros.remove(this.trailMesh);
      this.trailMesh = new T.Line(
        new T.BufferGeometry().setFromPoints(way.map(([x, y]) => new T.Vector3(x, y, 0.012))),
        new T.LineBasicMaterial({ color: '#ffc21a' }),
      );
      this.ros.add(this.trailMesh);
    }
    if (this.alone && !this.touched) this.frameAlone();
    const v = this.view;
    const w = this.want;
    const k = Math.min(1, dt * 7);
    if (w.follow && this.sys.physics && !this.holding) {
      const P = this.sys.physics;
      const o = P.m.nq >= 7 && P.m.jnt_type[0] === 0 && !this.still ? P.pose : P.middle;
      // A little below the middle of the robot. For a tiny drone, that is only a few millimetres.
      const drop = Math.min(0.06, (P.size || 1) * 0.07);
      w.target = new T.Vector3(o.x, this.still ? o.z : Math.max(1.5 * drop, o.z - drop), -o.y);
      this.world.position.set(2 * Math.round(o.x / 2), 2 * Math.round(o.y / 2), 0);
    } else if (w.follow && this.gazebo?.robot) {
      const { x, y } = this.gazebo.robot.at;
      w.target = new T.Vector3(x, 0.16 + Math.max(0, 2.2 - w.dist) * 0.13, -y);
    } else if (w.follow && robot)
      w.target = new T.Vector3(robot.x, 0.16 + Math.max(0, 2.2 - w.dist) * 0.13, -robot.y);
    else if (w.follow && (arm || this.model))
      w.target =
        arm?.reach || this.sys.bench
          ? new T.Vector3(...(this.sys.bench?.look || [0.22, 0.26, 0]))
          : new T.Vector3(0, arm ? 0.2 : 0.12, 0);
    v.yaw += (w.yaw - v.yaw) * k;
    v.pitch += (w.pitch - v.pitch) * k;
    v.dist += (w.dist - v.dist) * k;
    v.target.lerp(w.target, Math.min(1, dt * (w.follow && this.sys.physics ? 9 : 5)));
    const cp = Math.cos(v.pitch);
    this.cam.position.set(
      v.target.x + Math.sin(v.yaw) * cp * v.dist,
      v.target.y + Math.sin(v.pitch) * v.dist,
      v.target.z + Math.cos(v.yaw) * cp * v.dist,
    );
    this.cam.lookAt(v.target);
    this.key.position.set(v.target.x - 2.4, 5, v.target.z + 3);
    this.key.target.position.copy(v.target);
    this.hand?.frame();
    this.clearFloor(dt);
    if (!this.warm) {
      this.warm = 1;
      warmUp(this.scene, this.cam, this.r).then(() => {
        this.warm = 2;
      });
    }
    if (this.warm < 2 && dt > 0) return;
    // Painting is the expensive part. If nothing has changed, the last picture is still right.
    if (dt > 0 && !this.changed()) return;
    this.pictures = (this.pictures || 0) + 1;
    this.r.render(this.scene, this.cam);
  }

  /**
   * Is something different from the last picture? All that can be seen is written down as numbers: where
   * everything is, and what it looks like. What has moved by less than 0.2 mm since then does not count.
   */
  changed() {
    this.facts ??= [new Float64Array(4096), new Float64Array(4096)];
    let [now, was] = this.facts;
    let n = 0;
    const add = (x) => {
      if (n === now.length) {
        const more = new Float64Array(n * 2);
        more.set(now);
        now = more;
      }
      now[n++] = x;
    };
    const paint = (m) => {
      add(m.id);
      add(m.opacity ?? 1);
      if (m.color) add(m.color.getHex());
      if (m.emissive) add(m.emissive.getHex());
      if (m.size) add(m.size);
    };
    const walk = (o) => {
      if (!o.visible) return;
      add(o.id);
      if (o.matrixAutoUpdate) {
        const { position: p, quaternion: q, scale: s } = o;
        add(p.x);
        add(p.y);
        add(p.z);
        add(q.x);
        add(q.y);
        add(q.z);
        add(q.w);
        add(s.x);
        add(s.y);
        add(s.z);
      } else for (const x of o.matrix.elements) add(x);
      if (Array.isArray(o.material)) o.material.forEach(paint);
      else if (o.material) paint(o.material);
      const g = o.geometry;
      if (g) {
        add(g.id);
        add(g.attributes?.position?.version || 0);
        add(Number.isFinite(g.drawRange?.count) ? g.drawRange.count : -1);
      }
      for (const c of o.children) walk(c);
    };
    walk(this.scene);
    const { position: p, quaternion: q, aspect } = this.cam;
    for (const x of [p.x, p.y, p.z, q.x, q.y, q.z, q.w, aspect, this.w, this.h, this.r.getPixelRatio()])
      add(x);
    let same = this.painted === n;
    for (let i = 0; same && i < n; i++) same = Math.abs(now[i] - was[i]) < 2e-4;
    if (same) {
      this.facts[0] = now;
      return false;
    }
    this.painted = n;
    this.facts = [was.length < now.length ? new Float64Array(now.length) : was, now];
    return true;
  }

  /** No robot stands in the floor: it goes down to the feet, or turns to glass under an arm. */
  clearFloor(dt) {
    if (!this.model || this.sys.robot || this.gazebo || !this.floor) return;
    const of = this.collisions ? 'collisions' : 'visuals';
    // The places come from this very frame. The matrices of the scene would be one frame too old.
    const at = new Map();
    for (const [n, g] of this.linkGroups) if (g.visible) at.set(n, { t: g.position, q: g.quaternion });
    if (this.standsFor !== this.model) {
      this.standsFor = this.model;
      this.stands = stands(this.parsed, at, this.pointsOf, of);
    }
    // Looking for the lowest corner of all shapes takes long, so only when a part has moved.
    const where = [...at.values()].flatMap(({ t, q }) => [t.x, t.y, t.z, q.x, q.y, q.z, q.w]);
    const same =
      this.under?.model === this.model &&
      this.under.of === of &&
      this.under.where.length === where.length &&
      this.under.where.every((x, i) => Math.abs(x - where[i]) < 1e-5);
    if (!same)
      this.under = {
        model: this.model,
        of,
        where,
        ...floorUnder(this.parsed, at, this.pointsOf, { on: this.stands, of }),
      };
    const { height, sunk } = this.under;
    const way = height - this.world.position.z;
    this.world.position.z += Math.abs(way) < 0.02 ? way : way * Math.min(1, dt * 9);
    const glass = sunk ? 0.28 : 1;
    for (const { material } of this.floor) {
      material.opacity += (glass - material.opacity) * Math.min(1, dt * 7);
      const clear = material.opacity < 0.99;
      if (material.transparent === clear) continue;
      material.transparent = clear;
      material.depthWrite = !clear;
      material.needsUpdate = true; // otherwise three.js goes on drawing it as before
    }
  }
  /** The corners of a shape file, or nothing while it is on its way. */
  pointsOf = (file) => this.meshOf(file)?.attributes.position.array;
  // Rings on the floor: gates, goals and places that count.
  markFloor() {
    if (this.rings) {
      this.ros.remove(this.rings);
      this.rings.traverse((x) => {
        x.geometry?.dispose();
        x.material?.dispose();
      });
      this.rings = null;
    }
    this.marked = this.sys.marks;
    if (!this.marked?.length) return;
    this.rings = new T.Group();
    for (const m of this.marked) {
      const r = new T.Mesh(
        new T.RingGeometry(m.r * 0.84, m.r, 56),
        new T.MeshBasicMaterial({
          color: m.color,
          side: T.DoubleSide,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
        }),
      );
      const f = new T.Mesh(
        new T.CircleGeometry(m.r * 0.84, 48),
        new T.MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.16, depthWrite: false }),
      );
      r.position.set(m.x, m.y, 0.006);
      f.position.set(m.x, m.y, 0.005);
      r.renderOrder = 3;
      this.rings.add(r, f);
    }
    this.ros.add(this.rings);
  }

  /**
   * Screen positions of frames, for labels drawn in HTML. Names that would lie on top of others are
   * left out. Links that move come first, because people look for those.
   */
  labels() {
    if (!this.layers.tf) return [];
    const root = this.root();
    const taken = [];
    const free = ({ n, x, y }) => {
      const [w, h] = [n.length * 7.9 + 14, 20];
      if (taken.some((t) => x < t.x + t.w && t.x < x + w && y < t.y + h && t.y < y + h)) return false;
      taken.push({ x, y, w });
      return true;
    };
    const still = new Set(this.parsed?.joints.filter((j) => j.type === 'fixed').map((j) => j.child));
    return this.tf
      .names()
      .sort((a, b) => still.has(a) - still.has(b))
      .map((n) => {
        const f = this.atRoot?.(n);
        if (!f) return null;
        const p = new T.Vector3().copy(f.tf.t).applyMatrix4(this.ros.matrixWorld).project(this.cam);
        return p.z < 1 ? { n, x: ((p.x + 1) / 2) * this.w, y: ((1 - p.y) / 2) * this.h } : null;
      })
      .filter((l) => l && free(l));
  }
  destroy() {
    this.reach?.dispose();
    this.phys?.dispose();
    this.gz?.dispose();
    this.off?.forEach((f) => f());
    this.ro?.disconnect();
    this.r?.dispose();
    this.r?.forceContextLoss?.();
    this.dead = true;
  }
}

function staticPose(m, link) {
  let tf = null;
  let n = link;
  for (let i = 0; i < 40 && n !== m.root; i++) {
    const j = m.joints.find((x) => x.child === n);
    if (!j) return null;
    const t = jointTf(j, 0);
    tf = tf ? mul(t, tf) : t;
    n = j.parent;
  }
  return { tf: tf || { t: { x: 0, y: 0, z: 0 }, q: { x: 0, y: 0, z: 0, w: 1 } } };
}
const mul = (a, b) => {
  const q = Q(a.q);
  const t = new T.Vector3().copy(b.t).applyQuaternion(q).add(new T.Vector3().copy(a.t));
  return { t, q: q.multiply(Q(b.q)) };
};
