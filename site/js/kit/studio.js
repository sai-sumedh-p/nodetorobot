// One shared WebGL studio. It renders plastic parts and runners into ordinary
// canvases, so pages scroll smoothly and only moving pictures cost anything.
import * as T from '../../vendor/three.js';
import { TRACKS, trackOf } from '../content/tracks.js';
import { PARTS, partGeometry, partMatrix } from './parts.js';

let gl = null;
let failed = false;
export function studio() {
  if (gl || failed) return gl;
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
  return true;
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
export { T, PARTS };
