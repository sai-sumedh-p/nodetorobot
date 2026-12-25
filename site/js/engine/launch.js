// The launch system. Python, XML and YAML launch files all become the same
// list of actions, which this module runs as supervised processes.
import { Proc, Interrupt, runProgram } from './proc.js';
import { friendly, isCpp, Node, PREFIX, paramsFromFile, rosContext, signalLine } from './machine.js';
import { parseXml, XmlError } from './xml.js';
import { dumpYaml, parseYaml, YamlError, YFloat } from './yaml.js';
import { basename, dirname } from './vfs.js';

export async function launch(p, argv) {
  const debug = argv.includes('-d') || argv.includes('--debug');
  const a = argv.filter((x) => !['-d', '--debug', '-p', '--print', '-n', '--noninteractive'].includes(x));
  const show = a.includes('-s') || a.includes('--show-args');
  const print = argv.includes('-p') || argv.includes('--print');
  const pos = a.filter((x) => !x.startsWith('-') && !x.includes(':='));
  const given = {};
  for (const x of a) {
    const i = x.indexOf(':=');
    if (i > 0 && !x.startsWith('-')) given[x.slice(0, i)] = x.slice(i + 2);
  }
  let file;
  if (pos.length === 1) {
    file = p.fs.abs(pos[0], p.cwd);
    if (!p.fs.isFile(file)) {
      p.err(
        /\.(py|xml|yaml|yml)$/.test(pos[0])
          ? noSuchPackage(pos[0])
          : 'launch_file_name is required when a package name is given\n',
      );
      return 1;
    }
  } else {
    const pk = p.sys.findPackage(p.env, pos[0], p.fs);
    if (!pk) {
      p.err(
        `Package '${pos[0]}' not found: "package '${pos[0]}' not found, searching: [${p.sys
          .prefixes(p.env)
          .map((x) => `'${x}'`)
          .join(', ')}]"\n`,
      );
      return 1;
    }
    const hits = p.fs.files(pk.share).filter((f) => basename(f) === basename(pos[1]) && f.endsWith(pos[1]));
    const sorted = hits.length ? hits : [];
    if (!sorted.length) {
      p.err(
        `file '${pos[1]}' was not found in the share directory of package '${pos[0]}' which is at '${pk.share}'\n`,
      );
      return 1;
    }
    file = sorted[0];
  }
  p.launchFile = file;
  const L = new Launcher(p);
  try {
    if (!show && !print) {
      const d = new Date(p.sys.sched.wallMs);
      const z = (n, w = 2) => String(n).padStart(w, '0');
      const dir = `${p.fs.home}/.ros/log/${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}-${z(d.getMilliseconds() * 1000, 6)}-${p.host}-${p.pid}`;
      L.info(`All log files can be found below ${dir}`);
      L.info(`Default logging verbosity is set to ${debug ? 'DEBUG' : 'INFO'}`);
    }
    const actions = await L.load(file, given, pos.length === 1 ? pos[0] : file);
    if (show) return showArgs(p, actions);
    if (print) return printActions(p, actions);
    return await L.go(actions, given);
  } catch (e) {
    if (e instanceof Interrupt) throw e;
    if (!e.friendly && !(e instanceof XmlError)) throw e;
    L.stopAll();
    if (debug && e.trace) p.err(`[DEBUG] [launch]: ${e.trace.trimEnd()}\n`);
    p.err(
      `\x1b[31m[ERROR] [launch]: Caught exception in launch (see debug for traceback): ${e.message}\x1b[0m\n`,
    );
    return 1;
  }
}

/** ros2 launch takes a single name for a package, and then this comes out. */
const noSuchPackage = (name) => `Traceback (most recent call last):
  File "/opt/ros/lyrical/bin/ros2", line 33, in <module>
    sys.exit(load_entry_point('ros2cli==0.40.9', 'console_scripts', 'ros2')())
             ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~^^
  File "/opt/ros/lyrical/lib/python3.14/site-packages/ros2cli/cli.py", line 91, in main
    rc = extension.main(parser=parser, args=args)
  File "/opt/ros/lyrical/lib/python3.14/site-packages/ros2launch/command/launch.py", line 152, in main
    path = get_share_file_path_from_package(
        package_name=args.package_name,
        file_name=args.launch_file_name)
  File "/opt/ros/lyrical/lib/python3.14/site-packages/ros2launch/api/api.py", line 47, in get_share_file_path_from_package
    package_share_directory = get_package_share_directory(package_name)
  File "/opt/ros/lyrical/lib/python3.14/site-packages/ament_index_python/packages.py", line 82, in get_package_share_directory
    path = os.path.join(get_package_prefix(package_name), 'share', package_name)
                        ~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^
  File "/opt/ros/lyrical/lib/python3.14/site-packages/ament_index_python/packages.py", line 57, in get_package_prefix
    raise ValueError(
        "'{}' is not a valid package name".format(package_name))
ValueError: '${name}' is not a valid package name
`;

/** ros2 launch --print: what the file asks for, without starting it. */
function printActions(p, actions) {
  const id = () =>
    `0x7${Math.floor(p.sys.graph.rand() * 2 ** 44)
      .toString(16)
      .padStart(11, '0')}`;
  const line = (a) =>
    a.type === 'arg'
      ? `Action('<launch.actions.declare_launch_argument.DeclareLaunchArgument object at ${id()}>')`
      : a.type === 'node'
        ? `ExecuteProcess(cmd=[ExecInPkg(pkg='${a.pkg}', exec='${a.exec}'), '--ros-args'${a.name ? ", '-r', LocalVar('node name')" : ''}], cwd=None, env=None, shell=False)`
        : `Action('<launch.actions.${a.type} object at ${id()}>')`;
  p.line(`<launch.launch_description.LaunchDescription object at ${id()}>`);
  actions.forEach((a, i) => p.line(`${i === actions.length - 1 ? '└──' : '├──'} ${line(a)}`));
  return 0;
}

function showArgs(p, actions) {
  const args = actions.filter((x) => x.type === 'arg');
  p.line("Arguments (pass arguments as '<name>:=<value>'):");
  if (!args.length) p.line('\n  No arguments.');
  for (const x of args)
    p.line(
      `\n    '${x.name}':\n        ${x.desc || 'no description given'}\n        ${x.default === undefined || x.default === null ? '(required)' : `(default: ${typeof x.default === 'string' ? `'${x.default}'` : JSON.stringify(x.default)})`}`,
    );
  return 0;
}

/** A mistake in a launch file, with the name that Python gives to it. */
const wrong = (kind, m, trace) => Object.assign(friendly(m), { kind, trace });
/** The launch system tries every format that it knows, and lists what each one said. */
const caught = (format, ...list) =>
  `Caught multiple exceptions when trying to load file of format [${format}]:${list.map((x) => `\n - ${x}`).join('')}`;

class Launcher {
  constructor(p) {
    this.p = p;
    this.sys = p.sys;
    this.children = new Map();
    this.count = 0;
    this.stopping = false;
    this.waiting = 0;
    this.watch = [];
    this.names = new Map();
  }

  info(s) {
    this.p.err(`[INFO] [launch]: ${s}\n`);
  }

  /** `said` is the file as the learner wrote it. The launch system repeats it like that. */
  async load(file, given, said = file) {
    const { p } = this;
    const native = this.native(file);
    if (native) return typeof native === 'function' ? native(given) : native;
    const text = p.fs.read(file);
    if (/\.(xml|ya?ml)$/.test(file)) return this.loadMarkup(file, text);
    const r = await p.wait(this.sys.py.launch(file, p, given));
    if (r.actions) return r.actions;
    if (r.none)
      throw friendly(
        `'${r.none}' object has no attribute 'get_launch_arguments_with_include_launch_description_actions'`,
      );
    let first;
    if (r.missing)
      first = `InvalidPythonLaunchFileError: launch file at '${said}' does not contain the required function 'generate_launch_description()'`;
    else {
      const last = r.error.trim().split('\n').at(-1);
      const line = /line (\d+)/.exec(r.error)?.[1];
      first = /^(SyntaxError|IndentationError|TabError)/.test(last)
        ? `${last} (${basename(file)}, line ${line})`
        : last.replace(/^[\w.]+\.(?=\w+(:|$))/, '');
    }
    // Python code is no YAML either, unless it happens to look like one key with a value.
    let one = false;
    try {
      const y = parseYaml(text);
      one = y && typeof y === 'object' && !Array.isArray(y) && Object.keys(y).length === 1;
    } catch {
      // It is not.
    }
    throw wrong(
      'InvalidLaunchFileError',
      caught(
        'py',
        first,
        one
          ? "RuntimeError: Expected 'launch' as root tag"
          : 'InvalidFrontendLaunchFileError: The launch file may have a syntax error, or its format is unknown',
      ),
      r.error,
    );
  }

  loadMarkup(file, text) {
    const xml = /\.xml$/.test(file);
    const format = file.split('.').at(-1);
    const front = (...l) => `InvalidFrontendLaunchFileError: ${caught(format, ...l)}`;
    let first;
    try {
      if (xml) return fromXml(parseXml(text));
      const doc = parseYaml(text, { typed: true });
      const n = doc && typeof doc === 'object' ? Object.keys(doc).length : 0;
      if (n === 1) return fromYaml(doc);
      first = front('RuntimeError: Expected only one root', 'ParseError: syntax error: line 1, column 0');
    } catch (e) {
      if (e instanceof XmlError)
        first = front(`ParseError: ${e.message}`, 'RuntimeError: Expected only one root');
      else if (e instanceof YamlError)
        first = front(`YAMLError: ${e.message}`, 'ParseError: syntax error: line 1, column 0');
      else if (e.friendly) first = `${e.kind || 'RuntimeError'}: ${e.message}`;
      else throw e;
    }
    const line = text.split('\n').findIndex((l) => l.trim() && !/^\s*#/.test(l)) + 1;
    throw friendly(caught(format, first, `SyntaxError: invalid syntax (${basename(file)}, line ${line})`));
  }

  native(file) {
    const m = new RegExp(`^${PREFIX}/share/([^/]+)/launch/(.+)$`).exec(file);
    return m && this.sys.pkgs.get(m[1])?.launch[m[2]]?.ir;
  }

  // Resolves text that may contain substitutions.
  async text(v, s) {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) {
      let out = '';
      for (const x of v) out += await this.text(x, s);
      return out;
    }
    if (v instanceof YFloat) return String(v.v % 1 ? v.v : v.v.toFixed(1));
    if (typeof v !== 'object') return typeof v === 'boolean' ? (v ? 'True' : 'False') : String(v);
    switch (v.s) {
      case 'config': {
        if (!(v.name in s.vars)) {
          if (v.default !== undefined && v.default !== null) return this.text(v.default, s);
          throw friendly(`launch configuration '${v.name}' does not exist`);
        }
        return s.vars[v.name];
      }
      case 'share': {
        const name = await this.text(v.pkg, s);
        const k = this.sys.findPackage(s.env, name, this.p.fs);
        if (!k)
          throw friendly(
            `"package '${name}' not found, searching: [${this.sys
              .prefixes(s.env)
              .map((x) => `'${x}'`)
              .join(', ')}]"`,
          );
        return k.share;
      }
      case 'path': {
        const out = [];
        for (const x of v.parts) out.push(await this.text(x, s));
        return out.join('/').replace(/\/+/g, '/');
      }
      case 'env': {
        const n = await this.text(v.name, s);
        if (n in s.env) return s.env[n];
        if (v.default !== undefined) return this.text(v.default, s);
        throw friendly(`environment variable '${n}' does not exist`);
      }
      case 'dirname':
        return dirname(s.file);
      case 'command': {
        const cmd = await this.text(v.cmd, s);
        return this.command(cmd, s);
      }
      case 'eq':
        return (await this.text(v.a, s)) === (await this.text(v.b, s)) ? 'true' : 'false';
      case 'not':
        return truthy(await this.text(v.x, s)) ? 'false' : 'true';
      case 'python': {
        const e = await this.text(v.expr, s);
        return pyExpr(e);
      }
      default:
        return String(v);
    }
  }

  async command(cmd, s) {
    let out = '';
    let err = '';
    const sh = this.p.shell.fork();
    sh.env = { ...s.env };
    sh.cwd = this.p.cwd;
    const code = await sh.run(cmd, {
      out: (x) => {
        out += x;
      },
      err: (x) => {
        err += x;
      },
    });
    if (code) throw friendly(`executed command failed. Command: ${cmd}\nCaptured stderr output: ${err}`);
    return out;
  }

  async go(actions, given) {
    const { p } = this;
    const scope = {
      vars: { ...given },
      env: { ...p.env },
      ns: '',
      params: [],
      remaps: [],
      file: p.launchFile,
    };
    p.onSignal = (sig) => {
      if (sig !== 'SIGINT' && sig !== 'SIGTERM') return false;
      if (this.stopping) {
        this.stopAll('SIGTERM');
        return true;
      }
      p.err(
        `${sig === 'SIGINT' ? '\n' : ''}\x1b[33m[WARNING] [launch]: user interrupted with ctrl-c (SIGINT)\x1b[0m\n`,
      );
      this.stopAll();
      return true;
    };
    const all = new Promise((resolve) => {
      this.finish = () => {
        this.sys.sched.woke = true;
        resolve();
      };
    });
    this.waiting++;
    await this.runList(actions, scope);
    this.waiting--;
    this.check();
    await p.wait(all);
    return this.stopping ? 130 : 0;
  }

  check() {
    if (!this.children.size && !this.waiting) this.finish?.();
  }

  stopAll(sig = 'SIGINT') {
    this.stopping = true;
    for (const c of this.children.values()) {
      if (sig === 'SIGINT' && isCpp(c)) c.err(signalLine(c));
      c.signal(sig);
    }
    this.p.sys.sched.after(5000, () => {
      for (const c of this.children.values()) c.signal('SIGKILL');
    });
    this.check();
  }

  async runList(list, scope) {
    for (const a of list) {
      if (this.stopping) return;
      await this.act(a, scope);
    }
  }

  async act(a, s) {
    if (a.cond !== undefined && a.cond !== null && !truthy(await this.text(a.cond, s))) return;
    switch (a.type) {
      case 'arg':
        if (!(a.name in s.vars)) {
          if (a.default === undefined || a.default === null)
            throw friendly(
              `Included launch description missing required argument '${a.name}' (description: '${a.desc || 'no description given'}'), given: [${Object.keys(s.vars).join(', ')}]`,
            );
          s.vars[a.name] = await this.text(a.default, s);
        }
        return;
      case 'let':
        s.vars[a.name] = await this.text(a.value, s);
        return;
      case 'set_env':
        s.env[a.name] = await this.text(a.value, s);
        return;
      case 'set_param':
        s.params = [...s.params, { [a.name]: a.value }];
        return;
      case 'set_remap':
        s.remaps = [...s.remaps, [a.from, a.to]];
        return;
      case 'push_ns': {
        const n = await this.text(a.ns, s);
        s.ns = n.startsWith('/') ? n : n ? `${s.ns}/${n}` : s.ns;
        return;
      }
      case 'log':
        this.p.err(`[INFO] [launch.user]: ${await this.text(a.msg, s)}\n`);
        return;
      case 'group':
        await this.runList(
          a.actions,
          a.scoped === false ? s : { ...s, vars: { ...s.vars }, env: { ...s.env } },
        );
        return;
      case 'include': {
        const file = await this.text(a.file, s);
        if (!this.p.fs.isFile(file) && !this.native(file))
          throw friendly(`[Errno 2] No such file or directory: '${file}'`);
        const vars = { ...s.vars };
        for (const [k, v] of Object.entries(a.args || {})) vars[k] = await this.text(v, s);
        const sub = await this.load(file, vars);
        const inner = { ...s, vars, env: s.env, file };
        await this.runList(sub, inner);
        return;
      }
      case 'timer': {
        this.waiting++;
        const ms = Number(await this.text(a.period, s)) * 1000;
        this.sys.sched.after(ms, async () => {
          if (!this.stopping && this.p.alive) {
            try {
              await this.runList(a.actions, s);
            } catch (e) {
              if (!e.friendly) throw e;
              this.p.err(`[ERROR] [launch]: ${e.message}\n`);
            }
          }
          this.waiting--;
          this.check();
        });
        return;
      }
      case 'on_exit':
        this.watch.push({ ref: a.ref, actions: a.actions, s, when: 'exit' });
        return;
      case 'on_start':
        this.watch.push({ ref: a.ref, actions: a.actions, s, when: 'start' });
        return;
      case 'on_state':
        this.watch.push({
          ref: a.ref,
          actions: a.actions,
          s,
          when: 'state',
          from: a.from,
          to: a.to,
          by: a.by,
        });
        return;
      case 'transition': {
        const names = [];
        for (const x of a.names || []) {
          const t = await this.text(x, s);
          names.push(t.startsWith('/') ? t : `${s.ns}/${t}`);
        }
        if (a.target !== undefined && this.names.has(a.target)) names.push(this.names.get(a.target));
        const ids = [];
        for (const x of a.ids) ids.push(Number(await this.text(x, s)));
        for (const n of names) this.transition(n, ids);
        return;
      }
      case 'shutdown':
        this.stopAll();
        return;
      case 'exec':
        await this.exec(a, s);
        return;
      case 'node':
        await this.node(a, s);
        return;
      case 'container':
        await this.container(a, s);
        return;
      default:
        throw friendly(`Unsupported launch action '${a.type}'`);
    }
  }

  async params(list, s) {
    const out = [];
    for (const x of list) {
      if (x && typeof x === 'object' && !Array.isArray(x) && !x.s) {
        const flat = {};
        const walk = async (pre, o) => {
          for (const [k, v] of Object.entries(o)) {
            if (v && typeof v === 'object' && !Array.isArray(v) && !v.s && !(v instanceof YFloat))
              await walk(`${pre}${k}.`, v);
            else flat[pre + k] = await this.value(v, s);
          }
        };
        await walk('', x);
        out.push(flat);
      } else out.push(await this.text(x, s));
    }
    return out;
  }

  async value(v, s) {
    if (v && typeof v === 'object' && v.s === 'value') {
      const t = await this.text(v.v, s);
      return v.t === 'str' ? t : parseYaml(t, { typed: true });
    }
    if (v && typeof v === 'object' && v.s === 'float') return new YFloat(v.v);
    if (v && typeof v === 'object' && v.s) {
      const t = await this.text(v, s);
      try {
        return parseYaml(t, { typed: true });
      } catch {
        return t;
      }
    }
    if (Array.isArray(v)) {
      if (v.some((x) => x && typeof x === 'object' && x.s && x.s !== 'float')) {
        const t = await this.text(v, s);
        try {
          return parseYaml(t, { typed: true });
        } catch {
          return t;
        }
      }
      return v.map((x) => (x?.s === 'float' ? new YFloat(x.v) : x));
    }
    return v;
  }

  async node(a, s) {
    const pkg = await this.text(a.pkg, s);
    const exec = await this.text(a.exec, s);
    const k = this.sys.findPackage(s.env, pkg, this.p.fs);
    if (!k)
      throw friendly(
        `"package '${pkg}' not found, searching: [${this.sys
          .prefixes(s.env)
          .map((x) => `'${x}'`)
          .join(', ')}]"`,
      );
    const prog = this.sys.executable(k, exec, this.p.fs);
    if (!prog)
      throw friendly(`executable '${exec}' not found on the libexec directory '${k.prefix}/lib/${pkg}' `);
    const args = [];
    for (const x of a.args || [])
      args.push(...(await this.text(x, s)).split(/\s+(?![^"]*"[^"]*$)/).filter(Boolean));
    args.push('--ros-args');
    const name = a.name ? await this.text(a.name, s) : null;
    if (name) args.push('-r', `__node:=${name}`);
    const own = a.ns ? await this.text(a.ns, s) : '';
    const ns = own.startsWith('/') ? own : own ? `${s.ns}/${own}` : s.ns;
    if (ns) args.push('-r', `__ns:=${ns.startsWith('/') ? ns : `/${ns}`}`);
    const plist = await this.params([...s.params, ...(a.params || [])], s);
    let n = 0;
    for (const x of plist) {
      if (typeof x === 'string') {
        if (!this.p.fs.isFile(x))
          this.p.err(
            `\x1b[33m[WARNING] [launch_ros.actions.node]: Parameter file path is not a file: ${x}\x1b[0m\n`,
          );
        args.push('--params-file', x);
      } else {
        const f = `/tmp/launch_params_${this.p.pid}_${this.count}_${n++}`;
        this.p.fs.write(f, dumpYaml({ '/**': { ros__parameters: x } }));
        args.push('--params-file', f);
      }
    }
    for (const [from, to] of [...s.remaps, ...(a.remaps || [])])
      args.push('-r', `${await this.text(from, s)}:=${await this.text(to, s)}`);
    const fq = `${ns ? (ns.startsWith('/') ? ns : `/${ns}`) : ''}/${name || exec}`.replace(/\/+/g, '/');
    if (a.ref !== undefined) this.names.set(a.ref, fq);
    if (a.managed) this.listen(fq, a.ref);
    this.spawn(prog, [exec, ...args], exec, a, s, {
      pkg,
      exe: exec,
      label: `${k.prefix}/lib/${pkg}/${exec}`,
    });
    if (a.managed && a.autostart && truthy(await this.text(a.autostart, s))) this.transition(fq, [1, 3]);
  }

  // Managed nodes: reports of a change of state start the actions that wait
  // for them, and transitions are asked for one after the other.
  listen(fq, ref) {
    const off = this.sys.graph.tap(`${fq}/transition_event`, (m) => {
      for (const w of this.watch)
        if (
          w.when === 'state' &&
          (w.ref === ref || w.ref === null) &&
          (!w.to || w.to === m.goal_state.label) &&
          (!w.from || w.from === m.start_state.label) &&
          (!w.by || w.by === m.transition.label)
        ) {
          this.waiting++;
          this.runList(w.actions, w.s).finally(() => {
            this.waiting--;
            this.check();
          });
        }
    });
    this.p.defer(off);
  }
  async transition(fq, ids) {
    const { p } = this;
    this.asker ??= new Node(this.sys, {
      name: `launch_ros_${p.pid}`,
      proc: p,
      net: rosContext(p).net,
      lang: 'py',
    });
    p.nodes?.add(this.asker);
    const cl = this.asker.client(`${fq}/change_state`, 'lifecycle_msgs/srv/ChangeState');
    for (const id of ids) {
      while (!cl.ready()) {
        await this.sys.sched.sleep(100);
        if (this.stopping || !p.alive) return;
      }
      await this.sys.sched.sleep(20);
      const r = await cl.call({ transition: { id, label: '' } });
      if (this.stopping || !p.alive) return;
      if (!r?.success) {
        p.err(
          `\x1b[31m[ERROR] [launch_ros.utilities.lifecycle_event_manager]: Failed to make transition 'TRANSITION_${STEPS[id] || id}' for LifecycleNode '${fq}'\x1b[0m\n`,
        );
        return;
      }
    }
  }

  async exec(a, s) {
    const words = [];
    for (const x of a.cmd) words.push(await this.text(x, s));
    const line =
      a.shell || words.length === 1
        ? words.join(' ')
        : words.map((w) => (/[^\w@%+=:,./-]/.test(w) ? `'${w.replace(/'/g, "'\\''")}'` : w)).join(' ');
    const run = (p) => {
      const sh = this.p.shell.fork();
      sh.env = { ...s.env };
      sh.cwd = this.p.cwd;
      const io = { out: (x) => p.out(x), err: (x) => p.err(x) };
      p.onSignal = (sig) => {
        for (const q of sh.fg?.procs || []) q.signal(sig);
        return true;
      };
      return sh.run(line, io);
    };
    this.spawn(
      run,
      words,
      a.name || basename(words[0].split(' ')[0]),
      { ...a, output: a.output || 'screen' },
      s,
      {},
    );
  }

  async container(a, s) {
    await this.node({ ...a, type: 'node', exec: a.exec || 'component_container' }, s);
    const cname = await this.text(a.name, s);
    const ns = a.ns ? await this.text(a.ns, s) : s.ns;
    const fq = `${ns && ns !== '/' ? (ns.startsWith('/') ? ns : `/${ns}`) : ''}/${cname}`;
    this.waiting++;
    this.sys.sched.after(400, async () => {
      for (const c of a.comps || [])
        await this.sys.loadComponent?.(
          this.p,
          fq,
          {
            pkg: await this.text(c.pkg, s),
            plugin: await this.text(c.plugin, s),
            name: c.name ? await this.text(c.name, s) : null,
            params: c.params,
            remaps: c.remaps,
          },
          (m) => this.p.err(`[INFO] [launch_ros.actions.load_composable_nodes]: ${m}\n`),
        );
      this.waiting--;
      this.check();
    });
  }

  spawn(prog, argv, name, a, s, extra) {
    const id = `${name}-${++this.count}`;
    const parent = this.p;
    const emit = (text) => {
      for (const l of text.replace(/\n$/, '').split('\n')) parent.err(`[${id}] ${l}\n`);
    };
    const q = new Proc(this.sys, {
      argv,
      env: { ...s.env },
      cwd: a.cwd || parent.cwd,
      tty: null,
      fs: parent.fs,
      host: parent.host,
      out: (t) => {
        if (a.output === 'screen' || a.output === 'both') emit(t);
      },
      err: emit,
    });
    Object.assign(q, extra);
    q.shell = parent.shell;
    q.tty = parent.tty;
    q.fromLaunch = id;
    this.children.set(id, q);
    parent.err(`[INFO] [${id}]: process started with pid [${q.pid}]\n`);
    this.fire(a.ref, 'start');
    runProgram(this.sys, prog, q).then((code) => {
      this.children.delete(id);
      if (!parent.alive) return;
      if (code === 0 || code === 130 || code === 143)
        parent.err(`[INFO] [${id}]: process has finished cleanly [pid ${q.pid}]\n`);
      else
        parent.err(
          `\x1b[31m[ERROR] [${id}]: process has died [pid ${q.pid}, exit code ${code > 128 ? 128 - code : code}, cmd '${extra.label || argv[0]} ${argv.slice(1).join(' ')}'].\x1b[0m\n`,
        );
      if (a.respawn && !this.stopping) {
        this.waiting++;
        this.sys.sched.after((a.respawn_delay || 0) * 1000 + 50, () => {
          this.waiting--;
          if (!this.stopping) this.spawn(prog, argv, name, a, s, extra);
        });
      }
      this.fire(a.ref, 'exit');
      if (a.shutdown && !this.stopping) this.stopAll();
      this.check();
    });
  }

  fire(ref, when) {
    if (ref === undefined) return;
    for (const w of this.watch)
      if (w.when === when && (w.ref === ref || w.ref === null)) {
        this.waiting++;
        this.runList(w.actions, w.s).finally(() => {
          this.waiting--;
          this.check();
        });
      }
  }
}

const STEPS = {
  1: 'CONFIGURE',
  2: 'CLEANUP',
  3: 'ACTIVATE',
  4: 'DEACTIVATE',
  5: 'UNCONFIGURED_SHUTDOWN',
  6: 'INACTIVE_SHUTDOWN',
  7: 'ACTIVE_SHUTDOWN',
};
const truthy = (t) => {
  const s = String(t).trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(s)) return true;
  if (['false', '0', 'no', 'off', ''].includes(s)) return false;
  throw friendly(`Expected "true" or "false" (case insensitive), but got "${t}"`);
};

function pyExpr(e) {
  const m = /^\s*(.+?)\s*(==|!=|>=|<=|>|<|\+|-|\*|\/|\band\b|\bor\b)\s*(.+?)\s*$/.exec(e);
  const v = (x) => {
    const t = x.trim();
    if (/^(["']).*\1$/.test(t)) return t.slice(1, -1);
    if (/^(true|false)$/i.test(t)) return /true/i.test(t);
    const n = Number(t);
    return Number.isNaN(n) ? t : n;
  };
  if (!m) return String(v(e));
  const [a, b] = [v(m[1]), v(m[3])];
  const r = {
    '==': a === b,
    '!=': a !== b,
    '>': a > b,
    '<': a < b,
    '>=': a >= b,
    '<=': a <= b,
    '+': a + b,
    '-': a - b,
    '*': a * b,
    '/': a / b,
    and: a && b,
    or: a || b,
  }[m[2]];
  return typeof r === 'boolean' ? (r ? 'true' : 'false') : String(r);
}

// ---- XML and YAML front ends ----
function sub(str) {
  if (typeof str !== 'string') return str;
  const out = [];
  let i = 0;
  while (i < str.length) {
    const j = str.indexOf('$(', i);
    if (j < 0) {
      out.push(str.slice(i));
      break;
    }
    if (j > i) out.push(str.slice(i, j));
    let d = 0;
    let k = j + 1;
    for (; k < str.length; k++) {
      if (str[k] === '(') d++;
      else if (str[k] === ')' && --d === 0) break;
    }
    if (d) throw friendly(`Unterminated substitution in '${str}'`);
    const body = str.slice(j + 2, k);
    const [name, ...rest] = body.trim().split(/\s+/);
    const arg = body
      .trim()
      .slice(name.length)
      .trim()
      .replace(/^(["'])(.*)\1$/, '$2');
    if (name === 'var') out.push({ s: 'config', name: rest[0] });
    else if (name === 'find-pkg-share') out.push({ s: 'share', pkg: sub(arg) });
    else if (name === 'env') out.push({ s: 'env', name: rest[0], default: rest[1] });
    else if (name === 'optenv') out.push({ s: 'env', name: rest[0], default: rest.slice(1).join(' ') });
    else if (name === 'dirname') out.push({ s: 'dirname' });
    else if (name === 'eval') out.push({ s: 'python', expr: sub(arg) });
    else if (name === 'command') out.push({ s: 'command', cmd: sub(arg) });
    else if (name === 'not') out.push({ s: 'not', x: sub(arg) });
    else throw friendly(`Unknown substitution: ${name}`);
    i = k + 1;
  }
  return out.length === 1 ? out[0] : out;
}

function common(o, get) {
  const c = {};
  if (get('if') !== undefined) c.cond = sub(get('if'));
  if (get('unless') !== undefined) c.cond = { s: 'not', x: sub(get('unless')) };
  return Object.assign(o, c);
}

/** What a tag may have: attributes / tags inside. Whatever else stands there is an error. */
const PROCESS =
  'cwd name on_exit launch-prefix output respawn respawn_max_retries respawn_delay sigkill_timeout sigterm_timeout shell emulate_tty';
const NODE = `pkg exec args ros_args exec_name namespace ${PROCESS}`;
const KNOWN = {
  node: [NODE, 'param remap env'],
  lifecycle_node: [`${NODE} autostart`, 'param remap env'],
  node_container: [NODE, 'param remap env composable_node composable_lifecycle_node'],
  executable: [`cmd ${PROCESS}`, 'env'],
  arg: ['name default description', 'choice'],
  let: ['name value', ''],
  include: ['file', 'arg let'],
  group: ['scoped forwarding', null],
  timer: ['period cancel_on_shutdown', null],
  push_ros_namespace: ['namespace', ''],
  'push-ros-namespace': ['namespace', ''],
  set_env: ['name value', ''],
  set_parameter: ['name value', ''],
  set_remap: ['from to', ''],
  log: ['level message', ''],
  log_info: ['message', ''],
  log_warning: ['message', ''],
  log_error: ['message', ''],
};
const strangers = (list, known) => [
  ...new Set(list.filter((x) => !known.split(' ').includes(x) && !/^(if|unless|.*-sep)$/.test(x))),
];
const inBraces = (l) => `{${l.map((x) => `'${x}'`).join(', ')}}`;

function fromXml(el) {
  if (el.tag !== 'launch') throw wrong('RuntimeError', "Expected 'launch' as root tag");
  const many = (e) => e.children.map(one);
  const param = (c) =>
    c.attrs.from
      ? sub(c.attrs.from)
      : {
          [c.attrs.name]: c.children.length
            ? Object.assign({}, ...c.children.map(param))
            : { s: 'value', v: sub(c.attrs.value ?? ''), t: c.attrs.type },
        };
  const one = (e) => {
    const out = read(e);
    const [attributes, tags] = KNOWN[e.tag] || [];
    if (tags !== null && tags !== undefined) {
      const more = strangers(
        e.children.map((c) => c.tag),
        tags,
      );
      if (more.length)
        throw wrong('ValueError', `Unexpected nested tag(s) found in \`${e.tag}\`: ${inBraces(more)}`);
    }
    const more = attributes ? strangers(Object.keys(e.attrs), attributes) : [];
    if (more.length)
      throw wrong('ValueError', `Unexpected attribute(s) found in \`${e.tag}\`: ${inBraces(more)}`);
    return out;
  };
  function read(e) {
    const A = e.attrs;
    const get = (k) => A[k];
    const need = (k) => {
      if (A[k] === undefined)
        throw wrong(
          'AttributeError',
          `Attribute '${k}' of type '<class 'str'>' not found in Entity '${e.tag}'`,
        );
      return sub(A[k]);
    };
    switch (e.tag) {
      case 'arg':
        return {
          type: 'arg',
          name: A.name,
          default: A.default === undefined ? null : sub(A.default),
          desc: A.description,
        };
      case 'let':
        return common({ type: 'let', name: A.name, value: need('value') }, get);
      case 'node':
      case 'lifecycle_node':
        return common(
          {
            ...(e.tag === 'node'
              ? {}
              : { managed: true, autostart: sub(A.autostart), named: [need('name'), need('namespace')] }),
            type: 'node',
            pkg: need('pkg'),
            exec: need('exec'),
            name: sub(A.name),
            ns: sub(A.namespace),
            args: A.args ? [sub(A.args)] : [],
            output: A.output,
            respawn: A.respawn === 'true',
            respawn_delay: Number(A.respawn_delay || 0),
            params: e.children.filter((c) => c.tag === 'param').map(param),
            remaps: e.children
              .filter((c) => c.tag === 'remap')
              .map((c) => [sub(c.attrs.from), sub(c.attrs.to)]),
          },
          get,
        );
      case 'include':
        return common(
          {
            type: 'include',
            file: need('file'),
            args: Object.fromEntries(
              e.children
                .filter((c) => c.tag === 'arg' || c.tag === 'let')
                .map((c) => [c.attrs.name, sub(c.attrs.value)]),
            ),
          },
          get,
        );
      case 'group':
        return common({ type: 'group', actions: many(e), scoped: A.scoped !== 'false' }, get);
      case 'push-ros-namespace':
      case 'push_ros_namespace':
        return common({ type: 'push_ns', ns: need('namespace') }, get);
      case 'set_env':
        return common({ type: 'set_env', name: A.name, value: need('value') }, get);
      case 'set_parameter':
        return common({ type: 'set_param', name: A.name, value: { s: 'value', v: need('value') } }, get);
      case 'set_remap':
        return common({ type: 'set_remap', from: need('from'), to: need('to') }, get);
      case 'executable':
        return common({ type: 'exec', cmd: [need('cmd')], shell: true, output: A.output }, get);
      case 'timer':
        return common({ type: 'timer', period: need('period'), actions: many(e) }, get);
      case 'log':
      case 'log_info':
      case 'log_warning':
      case 'log_error':
        return common({ type: 'log', msg: need('message') }, get);
      case 'node_container':
        return common(
          {
            type: 'container',
            pkg: need('pkg'),
            exec: need('exec'),
            name: need('name'),
            ns: sub(A.namespace),
            args: A.args ? [sub(A.args)] : [],
            comps: e.children
              .filter((c) => c.tag === 'composable_node')
              .map((c) => ({ pkg: sub(c.attrs.pkg), plugin: sub(c.attrs.plugin), name: sub(c.attrs.name) })),
          },
          get,
        );
      default:
        throw friendly(`Unrecognized entity of the type: ${e.tag}`);
    }
  }
  return many(el);
}

function fromYaml(doc) {
  if (!('launch' in doc)) throw wrong('RuntimeError', "Expected 'launch' as root tag");
  if (!Array.isArray(doc.launch))
    throw wrong(
      'ValueError',
      'Expected entity `launch` to have children entities.That can be a list of subentities or a dictionary with a `children` list element',
    );
  const one = (it) => {
    const [tag, v] = Object.entries(it)[0];
    const out = read(tag, v);
    const [keys, lists] = KNOWN[tag] || [];
    const more = keys && v && !Array.isArray(v) ? strangers(Object.keys(v), `${keys} ${lists || ''}`) : [];
    if (more.length) throw wrong('ValueError', `Unexpected key(s) found in \`${tag}\`: ${inBraces(more)}`);
    return out;
  };
  const read = (tag, v) => {
    const get = (k) => (v?.[k] === undefined ? undefined : String(v[k]));
    const need = (k) => {
      if (v?.[k] === undefined)
        throw wrong('AttributeError', `Can not find attribute '${k}' in Entity '${tag}'`);
      return sub(typeof v[k] === 'string' ? v[k] : String(v[k]));
    };
    switch (tag) {
      case 'arg':
        return {
          type: 'arg',
          name: v.name,
          default: v.default === undefined ? null : sub(String(v.default)),
          desc: v.description,
        };
      case 'let':
        return common({ type: 'let', name: v.name, value: need('value') }, get);
      case 'node':
      case 'lifecycle_node':
        return common(
          {
            ...(tag === 'node'
              ? {}
              : {
                  managed: true,
                  autostart: v.autostart === undefined ? undefined : String(v.autostart),
                  named: [need('name'), need('namespace')],
                }),
            type: 'node',
            pkg: need('pkg'),
            exec: need('exec'),
            name: v.name && sub(v.name),
            ns: v.namespace && sub(v.namespace),
            args: v.args ? [sub(String(v.args))] : [],
            output: v.output,
            respawn: String(v.respawn) === 'true',
            respawn_delay: Number(v.respawn_delay || 0),
            params: (v.param || []).map((x) =>
              x.from
                ? sub(x.from)
                : { [x.name]: typeof x.value === 'string' ? { s: 'value', v: sub(x.value) } : x.value },
            ),
            remaps: (v.remap || []).map((x) => [sub(x.from), sub(x.to)]),
          },
          get,
        );
      case 'include':
        return common(
          {
            type: 'include',
            file: need('file'),
            args: Object.fromEntries((v.arg || v.let || []).map((x) => [x.name, sub(String(x.value))])),
          },
          get,
        );
      case 'group':
        return { type: 'group', actions: v.map(one) };
      case 'push_ros_namespace':
      case 'push-ros-namespace':
        return { type: 'push_ns', ns: need('namespace') };
      case 'set_env':
        return { type: 'set_env', name: v.name, value: need('value') };
      case 'executable':
        return { type: 'exec', cmd: [need('cmd')], shell: true };
      default:
        throw friendly(`Unrecognized entity of the type: ${tag}`);
    }
  };
  return doc.launch.map(one);
}

export { paramsFromFile };
