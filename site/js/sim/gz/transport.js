// Gazebo Transport: the topics and services inside Gazebo. They know nothing of ROS 2, and ROS 2 nothing of
// them. Messages are plain objects with the field names of gz-msgs 12 (Jetty).
import { Emitter } from '../../engine/util.js';

// Each message: its fields in the order of the .proto file. A star is a list.
const SHAPES = {
  Time: 'sec:int64 nsec:int32',
  'Header.Map': 'key:string value*:string',
  Header: 'stamp:Time data*:Header.Map',
  Vector3d: 'header:Header x:double y:double z:double',
  Quaternion: 'header:Header x:double y:double z:double w:double',
  Pose: 'header:Header name:string id:uint32 position:Vector3d orientation:Quaternion',
  Pose_V: 'header:Header pose*:Pose',
  Twist: 'header:Header linear:Vector3d angular:Vector3d',
  Clock: 'header:Header system:Time real:Time sim:Time',
  LaserScan:
    'header:Header frame:string world_pose:Pose angle_min:double angle_max:double angle_step:double range_min:double range_max:double count:uint32 vertical_angle_min:double vertical_angle_max:double vertical_angle_step:double vertical_count:uint32 ranges*:double intensities*:double',
  Odometry: 'header:Header pose:Pose twist:Twist',
  Float_V: 'header:Header data*:float',
  IMU: 'header:Header entity_name:string orientation:Quaternion orientation_covariance:Float_V angular_velocity:Vector3d angular_velocity_covariance:Float_V linear_acceleration:Vector3d linear_acceleration_covariance:Float_V',
  Axis: 'header:Header xyz:Vector3d limit_lower:double limit_upper:double limit_effort:double limit_velocity:double damping:double friction:double position:double velocity:double force:double acceleration:double xyz_expressed_in:string',
  Joint:
    'header:Header name:string id:uint32 type:Joint.Type parent:string parent_id:uint32 child:string child_id:uint32 pose:Pose axis1:Axis axis2:Axis',
  Model: 'header:Header name:string id:uint32 is_static:bool pose:Pose joint*:Joint model*:Model',
  Image: 'header:Header width:uint32 height:uint32 step:uint32 data:bytes pixel_format_type:PixelFormatType',
  'PointCloudPacked.Field': 'name:string offset:uint32 datatype:uint32 count:uint32',
  PointCloudPacked:
    'header:Header field*:PointCloudPacked.Field height:uint32 width:uint32 is_bigendian:bool point_step:uint32 row_step:uint32 data:bytes is_dense:bool',
  WorldStatistics:
    'header:Header sim_time:Time pause_time:Time real_time:Time paused:bool iterations:uint64 model_count:int32 real_time_factor:double step_size:Time stepping:bool',
  WorldReset: 'header:Header all:bool time_only:bool model_only:bool',
  WorldControl:
    'header:Header pause:bool step:bool multi_step:uint32 reset:WorldReset seed:uint32 run_to_sim_time:Time',
  Boolean: 'header:Header data:bool',
  StringMsg: 'header:Header data:string',
  StringMsg_V: 'header:Header data*:string',
  Empty: 'unused:bool',
  Double: 'header:Header data:double',
  Float: 'header:Header data:float',
  Int32: 'header:Header data:int32',
  Entity: 'header:Header id:uint64 name:string type:Entity.Type',
  EntityFactory:
    'header:Header sdf:string sdf_filename:string clone_name:string pose:Pose name:string allow_renaming:bool relative_to:string',
  Scene: 'header:Header name:string model*:Model',
  SerializedStepMap: 'header:Header',
  Param_V: 'header:Header',
  GUICamera: 'header:Header name:string',
  CameraTrack: 'header:Header',
  CameraInfo: 'header:Header width:uint32 height:uint32',
  Light: 'header:Header name:string',
  MaterialColor: 'header:Header entity:Entity',
  UInt32_V: 'header:Header data*:uint32',
};
const ENUMS = {
  'Entity.Type': 'NONE LIGHT MODEL LINK VISUAL COLLISION SENSOR JOINT ACTOR WORLD'.split(' '),
  'Joint.Type': 'REVOLUTE REVOLUTE2 PRISMATIC UNIVERSAL BALL SCREW GEARBOX FIXED CONTINUOUS'.split(' '),
  PixelFormatType: 'UNKNOWN_PIXEL_FORMAT L_INT8 L_INT16 RGB_INT8 RGBA_INT8'.split(' '),
};
export const PROTO = new Map(
  Object.entries(SHAPES).map(([k, v]) => [
    k,
    v.split(' ').map((f) => {
      const [name, type] = f.split(':');
      return { name: name.replace('*', ''), many: name.endsWith('*'), type };
    }),
  ]),
);
/** The short name of a type such as gz.msgs.Twist, or null when Gazebo has no such message. */
export const typeOf = (t) => {
  const k = /^gz\.msgs\.(\w+)$/.exec(t || '')?.[1];
  return k && PROTO.has(k) ? k : null;
};

// ---- the text form, as gz topic -e prints it and -p takes it ----
const quote = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
const bytes = (b) =>
  Array.from(b, (c) =>
    c === 10
      ? '\\n'
      : c === 34
        ? '\\"'
        : c === 92
          ? '\\\\'
          : c > 31 && c < 127
            ? String.fromCharCode(c)
            : `\\${c.toString(8).padStart(3, '0')}`,
  ).join('');
const number = (v, type) => {
  if (v === Infinity) return 'inf';
  if (v === -Infinity) return '-inf';
  if (Number.isNaN(v)) return 'nan';
  if (type === 'float') return String(Number(Math.fround(v).toPrecision(8)));
  const s = String(v);
  return /e[+-]\d$/.test(s) ? s.replace(/(e[+-])(\d)$/, '$10$2') : s;
};
export function toText(msg, type, pad = '') {
  let out = '';
  for (const f of PROTO.get(type) || []) {
    const v = msg?.[f.name];
    if (v === undefined || v === null) continue;
    for (const x of f.many ? v : [v]) {
      if (PROTO.has(f.type)) {
        const inner = toText(x, f.type, `${pad}  `);
        if (inner || f.many || x.shown) out += `${pad}${f.name} {\n${inner}${pad}}\n`;
      } else if (f.type === 'string') {
        if (x !== '' || f.many) out += `${pad}${f.name}: ${quote(x)}\n`;
      } else if (f.type === 'bytes') {
        if (x.length) out += `${pad}${f.name}: "${bytes(x)}"\n`;
      } else if (f.type === 'bool') {
        if (x) out += `${pad}${f.name}: true\n`;
      } else if (ENUMS[f.type]) {
        if (x) out += `${pad}${f.name}: ${ENUMS[f.type][x] ?? x}\n`;
      } else if (x || f.many) out += `${pad}${f.name}: ${number(x, f.type)}\n`;
    }
  }
  return out;
}

export class TextError extends Error {}
/** Reads the text form. Commas and semicolons between fields are allowed, colons before { } are not needed. */
export function fromText(text, type) {
  const re = /\s*(?:#[^\n]*\n\s*)*([{}[\]<>:;,]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s{}[\]<>:;,"']+)/y;
  const words = [];
  let end = 0;
  for (;;) {
    re.lastIndex = end;
    const m = re.exec(text);
    if (!m) break;
    end = re.lastIndex;
    words.push({ w: m[1], at: end - m[1].length });
  }
  const where = (k) => `1:${(words[k]?.at ?? text.length) + 1}`;
  const fail = (k, m) => {
    throw new TextError(`Error parsing text-format gz.msgs.${type}: ${where(k)}: ${m}`);
  };
  let i = 0;
  const scalar = (t) => {
    const k = i;
    const { w } = words[i++] || {};
    if (w === undefined) fail(k, 'Expected identifier, got: ');
    if (t === 'string' || t === 'bytes') {
      if (!/^["']/.test(w)) fail(k, `Expected string, got: ${w}`);
      return w.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c));
    }
    if (t === 'bool') {
      if (!/^(true|false|0|1|t|f)$/i.test(w))
        fail(k, `Invalid value for boolean field "data". Value: "${w}".`);
      return /^(true|1|t)$/i.test(w);
    }
    if (ENUMS[t]) {
      const n = ENUMS[t].indexOf(w);
      if (n < 0 && !/^\d+$/.test(w)) fail(k, `Unknown enumeration value of "${w}" for field "type".`);
      return n < 0 ? Number(w) : n;
    }
    if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(w) && !/^-?(inf|nan)$/i.test(w))
      fail(k, `Expected ${/int/.test(t) ? 'integer' : 'double'}, got: ${w}`);
    return /inf/i.test(w) ? (w.startsWith('-') ? -Infinity : Infinity) : Number(w);
  };
  const body = (t, close) => {
    const out = {};
    for (;;) {
      while (words[i] && /^[,;]$/.test(words[i].w)) i++;
      if (i >= words.length) {
        if (close) fail(i, `Expected "${close}".`);
        return out;
      }
      if (words[i].w === close) {
        i++;
        return out;
      }
      const k = i;
      const name = words[i++].w;
      const f = PROTO.get(t).find((x) => x.name === name);
      if (!f) fail(k + 1, `Message type "gz.msgs.${t}" has no field named "${name}".`);
      const sub = PROTO.has(f.type);
      if (words[i]?.w === ':') i++;
      else if (!sub) fail(i, `Expected ":", found "${words[i]?.w ?? ''}".`);
      const one = () => {
        if (!sub) return scalar(f.type);
        const open = words[i]?.w;
        if (open !== '{' && open !== '<') fail(i, `Expected "{", found "${open ?? ''}".`);
        i++;
        const v = body(f.type, open === '{' ? '}' : '>');
        v.shown = true;
        return v;
      };
      if (f.many && words[i]?.w === '[') {
        i++;
        out[name] ||= [];
        while (words[i] && words[i].w !== ']') {
          if (words[i].w === ',') i++;
          else out[name].push(one());
        }
        i++;
      } else if (f.many) (out[name] ||= []).push(one());
      else out[name] = one();
    }
  };
  return body(type, null);
}
/** The definition of a message, as gz msg -i shows it. */
export const definition = (t) =>
  `Name: gz.msgs.${t}\nFile: gz/msgs/${t.toLowerCase()}.proto\n\nmessage ${t} {\n${PROTO.get(t)
    .map(
      (f, i) =>
        `  ${f.many ? 'repeated ' : ''}${PROTO.has(f.type) || ENUMS[f.type] ? `.gz.msgs.${f.type}` : f.type} ${f.name} = ${i + 1};\n`,
    )
    .join('')}}\n`;

// ---- the network ----
let port = 40000;
const uuid = (r) => Math.floor(r() * 2 ** 40).toString(16);
export class Transport extends Emitter {
  constructor(sys) {
    super();
    this.sys = sys;
    this.topics = new Map();
    this.services = new Map();
  }
  topic(name) {
    if (!this.topics.has(name)) this.topics.set(name, { name, pubs: new Set(), subs: new Set() });
    return this.topics.get(name);
  }
  tidy(t) {
    if (!t.pubs.size && !t.subs.size) this.topics.delete(t.name);
  }
  /** Offers a topic. Returns an object with publish(message) and stop(). */
  advertise(name, type, by = '') {
    const t = this.topic(name);
    const e = { type, by, address: `tcp://172.17.0.1:${(port += 7)}`, count: 0 };
    t.pubs.add(e);
    e.heard = () => [...t.subs].some((s) => !s.type || s.type === type);
    e.publish = (m) => {
      e.count++;
      e.last = m;
      for (const s of [...t.subs]) if (!s.type || s.type === type) s.cb(m, type);
    };
    e.stop = () => {
      t.pubs.delete(e);
      this.tidy(t);
    };
    return e;
  }
  /** Listens. Without a type, every type is welcome. */
  subscribe(name, type, cb, by = '') {
    const t = this.topic(name);
    const s = { type, cb, by, address: `tcp://172.17.0.1:${(port += 7)}` };
    t.subs.add(s);
    return () => {
      t.subs.delete(s);
      this.tidy(t);
    };
  }
  serve(name, req, rep, run) {
    this.services.set(name, { name, req, rep, run, address: `tcp://172.17.0.1:${(port += 7)}` });
    return () => this.services.delete(name);
  }
  id() {
    return uuid(this.sys.graph.rand);
  }
}
/** Every computer has a network of its own, and every GZ_PARTITION, too. */
export function transportOf(p) {
  const { sys } = p;
  sys.gzNets ??= new Map();
  const key = `${p.host}:${p.env?.GZ_PARTITION || ''}`;
  if (!sys.gzNets.has(key)) sys.gzNets.set(key, new Transport(sys));
  return sys.gzNets.get(key);
}
/** Topic names may come without the slash at the beginning. */
export const full = (name) => (name.startsWith('/') ? name : `/${name}`);
