// The simulated computer: clock, files, processes, ROS graph and packages.
import { Sched } from './sched.js';
import { Types } from './types.js';
import { Graph, Node, NameError, ParamError, toParam } from './graph.js';
import { Vfs } from './vfs.js';
import { Emitter } from './util.js';
import { parseYaml, YamlError, YFloat } from './yaml.js';
import { Tty } from './tty.js';
import { bin, builtins } from './coreutils.js';
import { aptOf } from './sysutils.js';
import './git.js';
import { Interrupt } from './proc.js';
import { developPath } from './startscript.js';

export const DISTRO = 'lyrical';
export const PREFIX = `/opt/ros/${DISTRO}`;
export const PYVER = 'python3.14';

export class Machine extends Emitter {
  constructor({ epoch } = {}) {
    super();
    this.sched = new Sched(epoch);
    this.types = new Types();
    this.graph = new Graph(this);
    this.fs = new Vfs(this.sched);
    this.hosts = { laptop: { fs: this.fs } };
    this.procs = new Map();
    this.ttys = [];
    this.bin = Object.create(null);
    Object.assign(this.bin, bin);
    this.builtins = builtins;
    this.pkgs = new Map();
    // What apt can install and nobody has yet: programs, and modules of Python (py:name).
    this.missing = new Set(['laptop', 'robot'].flatMap((h) => [`${h}:cowsay`, `${h}:py:serial`]));
    this.aptOf = aptOf;
    this.web = new Map(); // what curl finds
    this.net = { up: true };
    this.turtles = new Set(); // open turtlesim windows
    this.robot = null;
    this.bags = new Map();
    this.windows = new Set(); // rviz2, rqt_graph and friends, shown by the page
    this.completers = [];
    this.py = null;
    this.cpp = null; // compiles and runs C++, see js/cpp/client.js
    for (const ev of ['pub', 'change', 'call', 'reply', 'action', 'log', 'param'])
      this.graph.on(ev, (a) => this.emit(ev, a));
  }

  addHost(name) {
    const fs = new Vfs(this.sched);
    this.hosts[name] = { fs };
    for (const [, pk] of this.pkgs) this.writeShare(fs, pk);
    for (const f of ['setup.bash', 'local_setup.bash'])
      fs.put(`${PREFIX}/${f}`, '# Adds this ROS 2 installation to the environment of the current shell.\n');
    fs.put('/home/kit/.bashrc', `source ${PREFIX}/setup.bash\n`);
    fs.defaultStartup = fs.read(fs.home + '/.bashrc');
    return fs;
  }

  linked(a, b) {
    return (
      a === b ||
      (this.net.up && a in this.hosts && b in this.hosts && !this.hosts[a].down && !this.hosts[b].down)
    );
  }
  systemProc(host, pid) {
    return pid === 1 || (pid > 300 && pid < 2000);
  }

  // Zenoh nodes find each other through a router on each machine.
  zenohReady(a, b) {
    const up = (h) => [...this.procs.values()].some((p) => p.host === h && p.label?.endsWith('rmw_zenohd'));
    return up(a) && (a === b || up(b));
  }

  // ---- packages ----
  addPackage(pk) {
    const full = {
      version: '1.0.0',
      desc: '',
      execs: {},
      launch: {},
      share: {},
      comps: {},
      type: 'ament_cmake',
      ...this.pkgs.get(pk.name),
      ...pk,
    };
    this.pkgs.set(pk.name, full);
    for (const h of Object.values(this.hosts)) this.writeShare(h.fs, full);
  }

  writeShare(fs, pk) {
    const base = `${PREFIX}/share/${pk.name}`;
    fs.put(`${base}/package.xml`, packageXml(pk));
    fs.put(`${PREFIX}/share/ament_index/resource_index/packages/${pk.name}`, '');
    for (const n of Object.keys(pk.execs)) fs.put(`${PREFIX}/lib/${pk.name}/${n}`, '\x7fELF', { exec: true });
    for (const [f, l] of Object.entries(pk.launch))
      fs.put(`${base}/launch/${f}`, l.text || '# See ros2 launch --show-args\n');
    for (const [f, t] of Object.entries(pk.share)) fs.put(`${base}/${f}`, t);
  }

  prefixes(env) {
    return (env.AMENT_PREFIX_PATH || '').split(':').filter(Boolean);
  }

  // The first match wins, which is how a workspace overlays the system install.
  findPackage(env, name, fs = this.fs) {
    for (const prefix of this.prefixes(env)) {
      if (prefix === PREFIX) {
        const pk = this.pkgs.get(name);
        if (pk) return { name, prefix, native: pk, share: `${PREFIX}/share/${name}` };
      } else if (fs.exists(`${prefix}/share/ament_index/resource_index/packages/${name}`))
        return { name, prefix, native: null, share: `${prefix}/share/${name}` };
    }
    return null;
  }

  listPackages(env, fs = this.fs) {
    const out = new Set();
    for (const prefix of this.prefixes(env)) {
      if (prefix === PREFIX) for (const n of this.pkgs.keys()) out.add(n);
      const d = `${prefix}/share/ament_index/resource_index/packages`;
      if (prefix !== PREFIX && fs.isDir(d)) for (const n of fs.ls(d)) out.add(n);
    }
    return [...out].sort();
  }

  executables(pkg, fs = this.fs) {
    if (pkg.native) return Object.keys(pkg.native.execs).sort();
    const d = `${pkg.prefix}/lib/${pkg.name}`;
    return fs.isDir(d) ? fs.ls(d) : [];
  }

  // Program for `ros2 run pkg exe`, or null.
  executable(pkg, exe, fs = this.fs) {
    if (pkg.native)
      return pkg.native.execs[exe]
        ? (p) => {
            p.label = `${PREFIX}/lib/${pkg.name}/${exe}`;
            p.name = exe;
            return pkg.native.execs[exe](p).catch((e) => {
              throw abort(e);
            });
          }
        : null;
    const path = `${pkg.prefix}/lib/${pkg.name}/${exe}`;
    if (!fs.isFile(path)) return null;
    const native = this.native?.(fs.node(path), path);
    if (native)
      return (p) => {
        p.label = path;
        p.name = exe;
        return native(p);
      };
    return (p) => {
      p.label = path;
      p.name = exe;
      return this.runPython(p, path, p.argv.slice(1));
    };
  }

  // Sourcing setup files changes the shell's environment and nothing else.
  setupFile(sh, path, p) {
    if (path === `${PREFIX}/setup.bash` || path === `${PREFIX}/local_setup.bash`) {
      this.sourceRos(sh.env);
      return 0;
    }
    const m = /^(.*)\/install\/(?:local_)?setup\.(bash|sh)$/.exec(path);
    if (!m) {
      const one = /^(.*\/install\/[^/]+)\/share\/([^/]+)\/(?:local_setup|package)\.bash$/.exec(path);
      if (one) {
        this.addPrefix(sh.env, one[1], sh.fs);
        return 0;
      }
      return /\.(zsh|ps1|fish)$/.test(path)
        ? (p.err(`bash: ${path}: this is not a bash script\n`), 1)
        : undefined;
    }
    const inst = `${m[1]}/install`;
    if (!path.includes('local_')) this.sourceRos(sh.env);
    for (const n of sh.fs.ls(inst))
      if (sh.fs.exists(`${inst}/${n}/share/ament_index`)) this.addPrefix(sh.env, `${inst}/${n}`, sh.fs);
    this.emit('sourced', { path: inst, sh });
    return 0;
  }

  sourceRos(env) {
    this.addPrefix(env, PREFIX);
    Object.assign(env, {
      ROS_VERSION: '2',
      ROS_PYTHON_VERSION: '3',
      ROS_DISTRO: DISTRO,
      ROS_AUTOMATIC_DISCOVERY_RANGE: env.ROS_AUTOMATIC_DISCOVERY_RANGE || 'SUBNET',
    });
    if (!env.PATH.includes(`${PREFIX}/bin`)) env.PATH = `${PREFIX}/bin:${env.PATH}`;
  }

  addPrefix(env, prefix, fs = null) {
    const all = this.prefixes(env).filter((x) => x !== prefix);
    env.AMENT_PREFIX_PATH = (prefix === PREFIX ? [...all, prefix] : [prefix, ...all]).join(':');
    const site = `${prefix}/lib/${PYVER}/site-packages`;
    const linked = fs && developPath(fs, prefix, prefix.split('/').pop());
    const mine = linked ? [linked, site] : [site];
    const py = (env.PYTHONPATH || '').split(':').filter((x) => x && !mine.includes(x));
    env.PYTHONPATH = (prefix === PREFIX ? [...py, site] : [...mine, ...py]).join(':');
  }

  netOf(p) {
    const e = p.env;
    const n = Number(e.ROS_DOMAIN_ID || 0);
    const range =
      e.ROS_LOCALHOST_ONLY === '1'
        ? 'LOCALHOST'
        : (e.ROS_AUTOMATIC_DISCOVERY_RANGE || 'SUBNET').toUpperCase();
    return {
      host: p.host,
      domain: Number.isInteger(n) ? n : 0,
      range: range === 'SYSTEM_DEFAULT' ? 'SUBNET' : range,
      rmw: e.RMW_IMPLEMENTATION === 'rmw_zenoh_cpp' ? 'zenoh' : 'dds',
      secure: e.ROS_SECURITY_ENABLE === 'true' ? e.ROS_SECURITY_KEYSTORE || 'none' : null,
    };
  }

  runPython(p, path, args, code) {
    if (!this.py) {
      p.err('Python is not available in this session.\n');
      return Promise.resolve(1);
    }
    return this.py.run(p, path, args, code);
  }

  newTty(opts) {
    return new Tty(this, opts);
  }

  complete(shell, line) {
    for (const c of this.completers) {
      const r = c(this, shell, line);
      if (r) return r;
    }
    return null;
  }

  // The settled log time printed by helper tools.
  tstamp() {
    const s = this.sched.stamp();
    return `${s.sec}.${String(s.nanosec).padStart(9, '0')}`;
  }
}

export function packageXml(pk) {
  return `<?xml version="1.0"?>
<?xml-model href="http://download.ros.org/schema/package_format3.xsd" schematypens="http://www.w3.org/2001/XMLSchema"?>
<package format="3">
  <name>${pk.name}</name>
  <version>${pk.version}</version>
  <description>${pk.desc}</description>
  <maintainer email="maintainer@example.com">ROS 2 maintainers</maintainer>
  <license>Apache-2.0</license>

  <buildtool_depend>${pk.type}</buildtool_depend>

  <export>
    <build_type>${pk.type}</build_type>
  </export>
</package>
`;
}

// ---- command-line ROS arguments ----
export function parseRosArgs(argv) {
  const r = { args: [], remaps: [], params: [], files: [], level: null, enclave: null };
  let ros = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--ros-args') {
      ros = true;
      continue;
    }
    if (a === '--') {
      ros = false;
      continue;
    }
    if (!ros) {
      r.args.push(a);
      continue;
    }
    const need = () => {
      const v = argv[++i];
      if (v === undefined)
        throw rclError(
          `Couldn't parse trailing ${a} flag. ${a === '-p' || a === '--param' ? 'No parameter override rule found.' : a === '-r' || a === '--remap' ? 'No remap rule found.' : 'No value found.'}`,
          './src/rcl/arguments.c:356',
        );
      return v;
    };
    if (a === '-r' || a === '--remap') r.remaps.push(remapRule(need()));
    else if (a === '-p' || a === '--param') r.params.push(paramRule(need()));
    else if (a === '--params-file') r.files.push(need());
    else if (a === '--log-level') {
      const v = need();
      r.level = v.includes(':=') ? v.split(':=')[1].toLowerCase() : v.toLowerCase();
    } else if (a === '-e' || a === '--enclave') r.enclave = need();
    else if (a.startsWith('--')) {
      /* logging switches have no effect here */
    } else throw friendly(`[ERROR] [rcl]: Failed to parse global arguments\n\nunknown ROS argument: '${a}'`);
  }
  return r;
}

export const friendly = (m, code = 1) => Object.assign(new Error(m), { friendly: true, code });

/** What a program says when somebody presses Ctrl+C. */
export const signalLine = (p) => `[INFO] [${p.sys.tstamp()}] [rclcpp]: signal_handler(signum=2)\n`;
export const isCpp = (p) => [...p.nodes].some((n) => n.lang !== 'py' && !n.name.startsWith('_ros2cli'));

/** What a C++ program prints when it does not understand its ROS arguments. */
let clock = () => `${(Date.now() / 1000).toFixed(9)}`;
const rclError = (what, where) =>
  friendly(
    `[ERROR] [${clock()}] [rcl]: Failed to parse global arguments\nterminate called after throwing an instance of 'rclcpp::exceptions::RCLInvalidROSArgsError'\n  what():  failed to initialize rcl: ${what}, at ${where}\n[ros2run]: Aborted`,
    250,
  );

export function remapRule(s) {
  const i = s.indexOf(':=');
  if (i < 0) throw friendly(`[ERROR] [rcl]: Failed to parse remap rule: '${s}'. Use from:=to`);
  let from = s.slice(0, i);
  let node = null;
  const c = from.indexOf(':');
  if (c > 0 && !from.startsWith('rostopic')) {
    node = from.slice(0, c);
    from = from.slice(c + 1);
  }
  return { node, from, to: s.slice(i + 2) };
}

export function paramRule(s) {
  const i = s.indexOf(':=');
  if (i < 0)
    throw friendly(`[ERROR] [rcl]: Failed to parse parameter override rule: '${s}'. Use name:=value`);
  let name = s.slice(0, i);
  let node = null;
  const c = name.indexOf(':');
  if (c > 0) {
    node = name.slice(0, c);
    name = name.slice(c + 1);
  }
  let v;
  try {
    v = parseYaml(s.slice(i + 2), { typed: true });
  } catch {
    v = s.slice(i + 2);
  }
  return { node, name, value: toParam(v) };
}

// Flattens a parameter YAML file into { node, name, value } rules.
export function paramsFromFile(text, file = 'file') {
  let doc;
  try {
    doc = parseYaml(text, { typed: true });
  } catch (e) {
    throw rclError(
      `Couldn't parse params file: '--params-file ${file}'. Error: Error parsing a event near line ${/line (\d+)/.exec(e.message)?.[1] ?? 1}: ${e.message}`,
      './src/parse.c:1003, at ./src/rcl/arguments.c:415',
    );
  }
  const out = [];
  const isMap = (x) => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof YFloat);
  const flat = (node, pre, m) => {
    for (const [k, v] of Object.entries(m)) {
      if (isMap(v)) flat(node, `${pre}${k}.`, v);
      else out.push({ node, name: pre + k, value: toParam(v) });
    }
  };
  const walk = (path, m) => {
    if (!isMap(m)) return;
    for (const [k, v] of Object.entries(m)) {
      if (k === 'ros__parameters') {
        if (v) flat(path.startsWith('/') ? path : `/${path}`, '', v);
      } else walk(path ? `${path}/${k}`.replace(/\/+/g, '/') : k, v);
    }
  };
  walk('', doc);
  if (!out.length && doc)
    throw rclError(
      `Couldn't parse params file: '--params-file ${file}'. Error: Cannot have a value before ros__parameters`,
      './src/parse.c:795, at ./src/rcl/arguments.c:415',
    );
  return out;
}

// Gives a native executable its nodes, with remaps and parameters applied.
export function rosContext(p) {
  const { sys } = p;
  clock = () => sys.tstamp();
  const ra = parseRosArgs(p.argv.slice(1));
  for (const { from, to } of ra.remaps)
    if (/^__(node|name)$/.test(from) && /[^A-Za-z0-9_]/.test(to))
      throw rclError(
        `Couldn't parse remap rule: '-r ${from}:=${to}'. Error: Expected lexeme type (1) not found, search ended at index ${from.length + 2 + to.search(/[^A-Za-z0-9_]/)}`,
        './src/rcl/lexer_lookahead.c:238, at ./src/rcl/arguments.c:380',
      );
  const overrides = [];
  for (const f of ra.files) {
    const path = p.fs.abs(f, p.cwd);
    if (!p.fs.isFile(path))
      throw rclError(
        `Couldn't parse params file: '--params-file ${f}'. Error: Error opening YAML file`,
        './src/parser.c:271, at ./src/rcl/arguments.c:415',
      );
    overrides.push(...paramsFromFile(p.fs.read(path), f));
  }
  overrides.push(...ra.params);
  const net = sys.netOf(p);
  if (net.secure) checkEnclave(p, net, ra);
  return {
    p,
    sys,
    args: ra.args,
    ra,
    overrides,
    net,
    node(name, o = {}) {
      try {
        const n = new Node(sys, {
          name,
          proc: p,
          remaps: ra.remaps,
          overrides,
          net,
          logLevel: ra.level || 'info',
          ...o,
        });
        p.nodes.add(n);
        return n;
      } catch (e) {
        throw abort(e);
      }
    },
  };
}

// C++ nodes die with an uncaught exception when a parameter has the wrong type.
export function abort(e) {
  if (e instanceof ParamError)
    return friendly(
      `terminate called after throwing an instance of 'rclcpp::exceptions::InvalidParameterTypeException'\n  what():  ${e.message}\n[ros2run]: Aborted`,
      250,
    );
  if (e instanceof NameError)
    return friendly(
      `terminate called after throwing an instance of 'rclcpp::exceptions::RCLInvalidNodeNameError'\n  what():  ${e.message}`,
      250,
    );
  return e;
}

export function checkEnclave(p, net, ra) {
  const enclave = ra.enclave || '/';
  const dir = `${net.secure}/enclaves${enclave === '/' ? '' : enclave}`;
  if (p.env.ROS_SECURITY_STRATEGY !== 'Enforce') {
    if (!p.fs.isFile(`${dir}/key.pem`)) net.secure = null;
    return;
  }
  if (!p.fs.isFile(`${dir}/key.pem`))
    throw friendly(
      `[ERROR] [rcl]: Error getting security directory: SECURITY ERROR: unable to find a folder matching the name '${enclave}' in '${net.secure}/enclaves'. (enclave override)`,
    );
}

export { Node, Interrupt, YamlError };
