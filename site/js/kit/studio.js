// One shared WebGL studio. It renders plastic parts and runners into ordinary
// canvases, so pages scroll smoothly and only moving pictures cost anything.
import * as T from '../../vendor/three.js';
import { TRACKS, trackOf } from '../content/tracks.js';
import { PARTS, makeParts, partGeometry, partMatrix } from './parts.js';

let gl = null;
let failed = false;
export function studio() {
  // The static page builder has a document but no WebGL context.
  if (gl || failed || typeof WebGL2RenderingContext === 'undefined') return gl;
  try {
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    r.toneMapping = T.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = T.VSMShadowMap;
    r.setClearColor(0, 0);
    const pm = new T.PMREMGenerator(r);
    const env = pm.fromScene(new T.RoomEnvironment(), 0.04).texture;
    pm.dispose();
    gl = { r, env };
  } catch {
    failed = true;
  }
  return gl;
}

const mats = new Map();
export function plastic(color, { ghost = false } = {}) {
  const key = `${color}${ghost}`;
  if (!mats.has(key))
    mats.set(
      key,
      ghost
        ? new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false })
        : new T.MeshPhysicalMaterial({
            color,
            roughness: 0.46,
            metalness: 0,
            clearcoat: 0.3,
            clearcoatRoughness: 0.3,
            envMapIntensity: 0.5,
          }),
    );
  return mats.get(key);
}

export function light(
  scene,
  { size = 8, dir = [-4, 9, 6], shadow = 2048, power = 3.0, fill = 0.35, env = 0.42 } = {},
) {
  scene.environment = studio().env;
  scene.environmentIntensity = env;
  const k = new T.DirectionalLight('#fffaf0', power);
  k.position.set(...dir);
  k.castShadow = true;
  k.shadow.mapSize.set(shadow, shadow);
  k.shadow.radius = 6;
  k.shadow.blurSamples = 16;
  k.shadow.bias = -0.0005;
  k.shadow.normalBias = 0.03;
  Object.assign(k.shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: 0.1, far: 60 });
  k.shadow.camera.updateProjectionMatrix();
  scene.add(k, k.target);
  const f = new T.HemisphereLight('#ffffff', '#b9b4a8', fill);
  scene.add(f);
  return k;
}

/** Lets the graphics card make its programs in the background, before the first picture of a scene. */
export const warmUp = (scene, camera, r = studio()?.r) =>
  Promise.race([
    r ? r.compileAsync(scene, camera).catch(() => {}) : null,
    new Promise((done) => {
      setTimeout(done, 4000);
    }),
  ]);

export const ratio = () => Math.min(2, globalThis.devicePixelRatio || 1);

// Renders and copies into a 2D canvas that belongs to the page.
export function shoot(scene, camera, canvas, w, h, dpr = ratio()) {
  const s = studio();
  if (!s) return false;
  const W = Math.max(1, Math.round(w * dpr));
  const H = Math.max(1, Math.round(h * dpr));
  s.r.setPixelRatio(1);
  s.r.setSize(W, H, false);
  s.r.render(scene, camera);
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const c = canvas.getContext('2d');
  c.clearRect(0, 0, W, H);
  c.drawImage(s.r.domElement, 0, 0);
  const g = s.r.getContext();
  if (ordered) g.deleteSync(ordered);
  ordered = g.fenceSync(g.SYNC_GPU_COMMANDS_COMPLETE, 0);
  g.flush();
  return true;
}
let ordered = null; // a mark behind the last picture in the queue of the graphics card
/**
 * Is the last picture still being painted? A computer without a graphics card needs half a second for each.
 * Whoever orders a new one 60 times a second gets a queue that breaks the page. So: wait while this is true.
 */
export function painting() {
  const g = gl?.r.getContext();
  if (!ordered || g.isContextLost()) return false;
  if (g.clientWaitSync(ordered, 0, 0) === g.TIMEOUT_EXPIRED) return true;
  g.deleteSync(ordered);
  ordered = null;
  return false;
}

/**
 * Joins all meshes of a group that have the same look and never move against each other. The graphics
 * card then gets a few large shapes and not a hundred small ones. keep: meshes that go on moving.
 */
export function fuse(group, keep = []) {
  const alike = new Map();
  for (const m of group.children) {
    if (!m.isMesh || m.children.length || keep.includes(m) || !m.visible || Array.isArray(m.material))
      continue;
    const key = `${m.material.uuid} ${m.castShadow} ${m.receiveShadow}`;
    alike.set(key, [...(alike.get(key) || []), m]);
  }
  const turned = new T.Matrix3();
  for (const list of alike.values()) {
    if (list.length < 2) continue;
    const corners = (g) => (g.index || g.attributes.position).count;
    const total = list.reduce((n, m) => n + corners(m.geometry), 0);
    const places = new Float32Array(total * 3);
    const normals = new Float32Array(total * 3);
    let at = 0;
    for (const m of list) {
      m.updateMatrix();
      const g = m.geometry;
      const a = m.matrix.elements;
      const b = turned.getNormalMatrix(m.matrix).elements;
      const index = g.index?.array;
      const p = g.attributes.position.array;
      const q = g.attributes.normal.array;
      const n = corners(g);
      // Written out, because this runs for some 200,000 corners.
      for (let k = 0; k < n; k++, at += 3) {
        const i = 3 * (index ? index[k] : k);
        const x = p[i];
        const y = p[i + 1];
        const z = p[i + 2];
        places[at] = a[0] * x + a[4] * y + a[8] * z + a[12];
        places[at + 1] = a[1] * x + a[5] * y + a[9] * z + a[13];
        places[at + 2] = a[2] * x + a[6] * y + a[10] * z + a[14];
        const u = b[0] * q[i] + b[3] * q[i + 1] + b[6] * q[i + 2];
        const v = b[1] * q[i] + b[4] * q[i + 1] + b[7] * q[i + 2];
        const w = b[2] * q[i] + b[5] * q[i + 1] + b[8] * q[i + 2];
        const l = 1 / (Math.sqrt(u * u + v * v + w * w) || 1);
        normals[at] = u * l;
        normals[at + 1] = v * l;
        normals[at + 2] = w * l;
      }
    }
    const one = new T.BufferGeometry();
    one.setAttribute('position', new T.BufferAttribute(places, 3));
    one.setAttribute('normal', new T.BufferAttribute(normals, 3));
    const mesh = new T.Mesh(one, list[0].material);
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = list[0].receiveShadow;
    for (const m of list) group.remove(m);
    group.add(mesh);
  }
}

// The assembled robot. `have` lists fitted parts; the rest can show as ghosts.
export class KitModel extends T.Group {
  constructor({ have = null, ghosts = false, shadow = true, dark = false } = {}) {
    super();
    this.parts = new Map();
    this.dark = dark;
    for (const r of TRACKS)
      r.parts.forEach((_, i) => {
        const id = `${r.id}${i + 1}`;
        const m = new T.Mesh(partGeometry(id), plastic(r.color));
        const at = partMatrix(id);
        m.position.copy(at.p);
        m.quaternion.copy(at.q);
        m.scale.copy(at.s);
        m.castShadow = m.receiveShadow = shadow;
        m.userData = { id, home: at };
        this.parts.set(id, m);
        this.add(m);
      });
    this.show(have, ghosts);
  }
  show(have, ghosts = false) {
    const set = have && new Set(have);
    for (const [id, m] of this.parts) {
      const on = !set || set.has(id);
      m.visible = on || ghosts;
      m.material = plastic(on ? trackOf(id).color : this.dark ? '#d8d7d1' : '#6b6a66', { ghost: !on });
      m.castShadow = on;
    }
  }
  // k from 0 (assembled) to 1 (pulled apart).
  explode(k) {
    for (const m of this.parts.values()) {
      const { p } = m.userData.home;
      const o = new T.Vector3(p.x * 0.75, (p.y - 2.4) * 0.62, p.z * 0.95);
      m.position.copy(p).addScaledVector(o, k);
    }
  }
}
export { T, PARTS, makeParts };
