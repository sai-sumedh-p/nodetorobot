// Reads CMakeLists.txt files of ROS 2 packages: variables, conditions, targets,
// dependencies and install rules. Errors read like the ones CMake prints.
export class CMakeError extends Error {
  constructor(msg, line, cmd) {
    super(msg);
    this.line = line;
    this.cmd = cmd;
  }
  get text() {
    return `CMake Error at CMakeLists.txt${this.line ? `:${this.line}` : ''}${this.cmd ? ` (${this.cmd})` : ''}:\n${this.message
      .split('\n')
      .map((l) => (l ? `  ${l}` : ''))
      .join('\n')}\n\n`;
  }
}
/** Breaks a text into lines as CMake does: 75 letters, and two spaces between sentences. */
export function wrap(text) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const two = line.endsWith('.');
    if (line && word.length < 75 - line.length - (two ? 1 : 0)) line += `${two ? '  ' : ' '}${word}`;
    else {
      if (line) out.push(line);
      line = word;
    }
  }
  return [...out, line].join('\n');
}
/** What find_package says when there is no such package. */
const noSuch = (n) =>
  [
    wrap(
      `By not providing "Find${n}.cmake" in CMAKE_MODULE_PATH this project has asked CMake to find a package configuration file provided by "${n}", but CMake did not find one.`,
    ),
    wrap(`Could not find a package configuration file provided by "${n}" with any of the following names:`),
    `  ${n}Config.cmake\n  ${n.toLowerCase()}-config.cmake`,
    wrap(
      `Add the installation prefix of "${n}" to CMAKE_PREFIX_PATH or set "${n}_DIR" to a directory containing one of the above files. If "${n}" provides a separate development package or SDK, be sure it has been installed.`,
    ),
  ].join('\n\n');
export const notFound = (n, line) => new CMakeError(noSuch(n), line, 'find_package').text;
/** The line of the first command with this name. */
export const lineOf = (src, cmd) => {
  const i = src.search(new RegExp(`^\\s*${cmd}\\s*\\(`, 'm'));
  return i < 0 ? 0 : src.slice(0, i).split('\n').length + (/^\n*/.exec(src.slice(i))?.[0].length || 0);
};
class Parse extends Error {
  constructor(msg, line) {
    super(msg);
    this.line = line;
  }
  get text() {
    return `CMake Error at CMakeLists.txt:${this.line}:\n  ${this.message}\n\n`;
  }
}

function lex(src) {
  const cmds = [];
  let i = 0;
  let line = 1;
  const skip = () => {
    for (;;) {
      const c = src[i];
      if (c === '\n') {
        line++;
        i++;
      } else if (/\s/.test(c || '')) i++;
      else if (c === '#') {
        if (src.startsWith('#[[', i)) {
          const e = src.indexOf(']]', i);
          line += src.slice(i, e).split('\n').length - 1;
          i = e < 0 ? src.length : e + 2;
        } else while (i < src.length && src[i] !== '\n') i++;
      } else return;
    }
  };
  while ((skip(), i < src.length)) {
    const m = /^[A-Za-z_]\w*/.exec(src.slice(i));
    if (!m)
      throw new Parse(
        `Parse error.  Expected a command name, got unquoted argument with text\n  "${src.slice(i).split(/\s/)[0]}".`,
        line,
      );
    const at = line;
    i += m[0].length;
    while (/[ \t]/.test(src[i] || '')) i++;
    if (src[i] !== '(')
      throw new Parse(
        `Parse error.  Expected "(", got ${src[i] === undefined ? 'end of file' : src[i] === '\n' ? 'newline' : 'identifier'} with text\n  "${(src.slice(i).split('\n')[0] || '\\n').slice(0, 30)}".`,
        line,
      );
    i++;
    const args = [];
    let depth = 1;
    for (;;) {
      skip();
      if (i >= src.length)
        throw new Parse('Parse error.  Function missing ending ")".  End of file reached.', at);
      const c = src[i];
      if (c === ')') {
        i++;
        if (--depth === 0) break;
        args.push({ v: ')', op: true });
        continue;
      }
      if (c === '(') {
        depth++;
        i++;
        args.push({ v: '(', op: true });
        continue;
      }
      if (c === '"') {
        let s = '';
        i++;
        while (i < src.length && src[i] !== '"') {
          if (src[i] === '\\') {
            s += src[i + 1] === 'n' ? '\n' : src[i + 1];
            i += 2;
          } else {
            if (src[i] === '\n') line++;
            s += src[i++];
          }
        }
        if (i >= src.length)
          throw new Parse(
            'Parse error.  Function missing ending ")".  Instead found unterminated string.',
            at,
          );
        i++;
        args.push({ v: s, q: true });
        continue;
      }
      const w = /^(?:\$<[^>]*>|[^\s()#"])+/.exec(src.slice(i));
      args.push({ v: w[0] });
      i += w[0].length;
    }
    cmds.push({ name: m[0].toLowerCase(), raw: m[0], args, line: at });
  }
  return cmds;
}

// `has(name)` says whether find_package can find a package.
export function cmake(src, { name, dir, has, isFile, isDir, exports: other = () => null, vars = {} }) {
  const V = {
    CMAKE_CXX_COMPILER_ID: 'GNU',
    CMAKE_COMPILER_IS_GNUCXX: '1',
    CMAKE_CXX_COMPILER_VERSION: '15.2.0',
    CMAKE_CURRENT_SOURCE_DIR: dir,
    CMAKE_SOURCE_DIR: dir,
    PROJECT_SOURCE_DIR: dir,
    UNIX: '1',
    BUILD_TESTING: 'ON',
    ROS_DISTRO: 'lyrical',
    ...vars,
  };
  const out = {
    found: [],
    execs: new Map(),
    libs: new Map(),
    tests: [],
    pytests: [],
    installs: [],
    targets: new Set(),
    interfaces: null,
    exported: [],
    warnings: '',
    options: [],
    done: false,
  };
  const cmds = lex(src);
  let at = null;
  const fail = (m) => {
    throw new CMakeError(m, at.line, at.raw);
  };
  const sub = (s) => {
    let t = s;
    for (let k = 0; k < 20 && /\$\{[^${}]*\}/.test(t); k++)
      t = t.replace(/\$\{([^${}]*)\}/g, (_, v) => {
        const m = /^(\w+)_TARGETS$/.exec(v);
        return V[v] ?? (m && out.found.includes(m[1]) ? `${m[1]}::${m[1]}` : '');
      });
    return t.replace(/\$ENV\{(\w+)\}/g, '');
  };
  const expand = (args) =>
    args.flatMap((a) => {
      const s = sub(a.v);
      if (a.q || a.op) return [{ ...a, v: s }];
      return s
        .split(';')
        .filter(Boolean)
        .map((v) => ({ v }));
    });
  const truth = (s) => {
    const t = (V[s] ?? s).toString();
    return (
      !/^(|0|off|no|false|n|ignore|notfound|.*-notfound)$/i.test(t) &&
      (s in V || /^(1|on|yes|true|y|\d+)$/i.test(t))
    );
  };
  const cond = (args) => {
    let i = 0;
    const T = args;
    const or = () => {
      let a = and();
      while (T[i]?.v === 'OR' && !T[i].q) {
        i++;
        const b = and();
        a = a || b;
      }
      return a;
    };
    const and = () => {
      let a = not();
      while (T[i]?.v === 'AND' && !T[i].q) {
        i++;
        const b = not();
        a = a && b;
      }
      return a;
    };
    const val = (x) => V[x.v] ?? x.v;
    const not = () => {
      if (T[i]?.v === 'NOT' && !T[i].q) {
        i++;
        return !not();
      }
      if (T[i]?.op && T[i].v === '(') {
        i++;
        const r = or();
        i++;
        return r;
      }
      const a = T[i++];
      if (!a) fail('given arguments:\n\n  Unknown arguments specified');
      if (/^(DEFINED|EXISTS|TARGET|IS_DIRECTORY)$/.test(a.v) && !a.q && T[i]) {
        const b = T[i++];
        return a.v === 'DEFINED'
          ? b.v in V
          : a.v === 'TARGET'
            ? out.targets.has(b.v)
            : a.v === 'IS_DIRECTORY'
              ? isDir(b.v)
              : isFile(b.v) || isDir(b.v);
      }
      const o = T[i]?.v;
      if (
        T[i] &&
        !T[i].q &&
        /^(STREQUAL|MATCHES|EQUAL|LESS|GREATER|LESS_EQUAL|GREATER_EQUAL|VERSION_\w+|IN_LIST)$/.test(o)
      ) {
        i++;
        const b = T[i++];
        const x = val(a);
        const y = b.q ? b.v : val(b);
        const n = (s) => String(s).split('.').map(Number);
        const c = (() => {
          const [p, q] = [n(x), n(y)];
          for (let k = 0; k < 4; k++) if ((p[k] || 0) !== (q[k] || 0)) return (p[k] || 0) - (q[k] || 0);
          return 0;
        })();
        switch (o) {
          case 'STREQUAL':
            return x === y;
          case 'MATCHES':
            return new RegExp(b.v).test(x);
          case 'IN_LIST':
            return String(V[b.v] || '')
              .split(';')
              .includes(x);
          case 'EQUAL':
          case 'VERSION_EQUAL':
            return c === 0;
          case 'LESS':
          case 'VERSION_LESS':
            return c < 0;
          case 'GREATER':
          case 'VERSION_GREATER':
            return c > 0;
          case 'LESS_EQUAL':
          case 'VERSION_LESS_EQUAL':
            return c <= 0;
          default:
            return c >= 0;
        }
      }
      return truth(a.v);
    };
    return or();
  };
  const target = (n) => out.execs.get(n) || out.libs.get(n);
  const abs = (f) => (f.startsWith('/') ? f : `${dir}/${f}`);
  const plain = (s) => {
    const m = /^\$<BUILD_INTERFACE:(.*)>$/.exec(s);
    return m ? m[1] : /^\$</.test(s) ? null : s;
  };
  const make = (map, a, isLib) => {
    const [n, ...rest] = a.map((x) => x.v);
    if (rest[0] === 'ALIAS') {
      out.targets.add(n);
      out.libs.set(n, target(rest[1]));
      return;
    }
    const files = rest.filter(
      (x) => !/^(STATIC|SHARED|MODULE|INTERFACE|OBJECT|EXCLUDE_FROM_ALL|WIN32)$/.test(x),
    );
    if (!n) fail(`${at.name} called with incorrect number of arguments`);
    if (out.targets.has(n))
      fail(
        `${at.name} cannot create target "${n}" because another target with the same name\nalready exists.  The existing target is an executable created in source directory\n"${dir}".  See documentation for policy CMP0002 for more details.`,
      );
    if (!files.length && !rest.includes('INTERFACE')) fail(`No SOURCES given to target: ${n}`);
    for (const f of files)
      if (!isFile(abs(f)))
        fail(
          `Cannot find source file:\n\n  ${f}\n\nTried extensions .c .C .c++ .cc .cpp .cxx .cu .mpp .m .M .mm .ixx .cppm\n.ccm .cxxm .c++m .h .hh .h++ .hm .hpp .hxx .in .txx .f .F .for .f77 .f90\n.f95 .f03 .hip .ispc`,
        );
    out.targets.add(n);
    map.set(n, {
      name: n,
      sources: files.map(abs),
      include: [...(V.INCLUDE_DIRS || [])],
      links: [],
      defines: [],
      options: [...out.options],
      lib: !!isLib,
      line: at.line,
    });
  };
  const need = (n) => {
    const t = target(n);
    if (!t)
      fail(
        `Cannot specify ${at.name.replace('target_', '').replace(/_/g, ' ')} for target "${n}" which is not built by this\nproject.`,
      );
    return t;
  };
  const KW = /^(PUBLIC|PRIVATE|INTERFACE|SYSTEM|BEFORE|AFTER)$/;
  const run = (from, to, active = true) => {
    for (let i = from; i < to; i++) {
      const c = cmds[i];
      at = c;
      const block = {
        if: 'endif',
        foreach: 'endforeach',
        function: 'endfunction',
        macro: 'endmacro',
        while: 'endwhile',
      }[c.name];
      if (block) {
        let d = 0;
        let e = i;
        for (; e < to; e++) {
          if (cmds[e].name === c.name) d++;
          if (cmds[e].name === block && --d === 0) break;
        }
        if (e >= to) throw new CMakeError(`Flow control statements are not properly nested.`, c.line, null);
        if (c.name === 'if') {
          let depth = 0;
          let s = i;
          let taken = false;
          for (let k = i + 1; k <= e; k++) {
            if (cmds[k].name === 'if') depth++;
            if (cmds[k].name === 'endif' && k !== e) {
              depth--;
              continue;
            }
            if (depth === 0 && /^(elseif|else|endif)$/.test(cmds[k].name)) {
              const h = cmds[s];
              at = h;
              const yes = !taken && (h.name === 'else' || cond(expandCond(h.args)));
              if (yes) {
                taken = true;
                run(s + 1, k);
              }
              s = k;
            }
          }
        } else if (c.name === 'foreach') {
          const a = expand(c.args).map((x) => x.v);
          const v = a.shift();
          if (a[0] === 'IN') a.shift();
          const items =
            a[0] === 'LISTS'
              ? a.slice(1).flatMap((n) =>
                  String(V[n] || '')
                    .split(';')
                    .filter(Boolean),
                )
              : a[0] === 'ITEMS'
                ? a.slice(1)
                : a;
          const old = V[v];
          for (const x of items) {
            V[v] = x;
            run(i + 1, e);
          }
          V[v] = old;
        } else if (c.name !== 'while')
          (out.functions ??= new Map()).set(c.args[0].v.toLowerCase(), {
            from: i + 1,
            to: e,
            params: c.args.slice(1).map((x) => x.v),
          });
        i = e;
        continue;
      }
      if (active) command(c);
    }
  };
  const expandCond = (args) => args.map((a) => (/\$\{/.test(a.v) ? { ...a, v: sub(a.v), q: a.q } : a));
  const command = (c) => {
    const a = expand(c.args);
    const w = a.map((x) => x.v);
    const f = out.functions?.get(c.name);
    if (f) {
      const old = { ...V };
      f.params.forEach((p, k) => {
        V[p] = w[k] ?? '';
      });
      V.ARGN = w.slice(f.params.length).join(';');
      run(f.from, f.to);
      for (const p of f.params) V[p] = old[p];
      return;
    }
    switch (c.name) {
      case 'cmake_minimum_required':
      case 'cmake_policy':
      case 'message':
      case 'include':
      case 'enable_testing':
      case 'set_target_properties':
      case 'target_compile_features':
      case 'ament_lint_auto_find_test_dependencies':
      case 'ament_export_include_directories':
      case 'ament_export_libraries':
      case 'pluginlib_export_plugin_description_file':
      case 'string':
      case 'option':
      case 'include_guard':
      case 'add_custom_target':
      case 'mark_as_advanced':
      case 'set_property':
      case 'ament_index_register_resource':
      case 'ament_environment_hooks':
      case 'ament_python_install_package':
        if (c.name === 'message' && /^(FATAL_ERROR|SEND_ERROR)$/.test(w[0])) fail(w.slice(1).join(''));
        if (c.name === 'message' && w[0] === 'WARNING')
          out.warnings += `CMake Warning at CMakeLists.txt:${c.line} (message):\n  ${w.slice(1).join('')}\n\n`;
        break;
      case 'project':
        V.PROJECT_NAME = w[0];
        V.CMAKE_PROJECT_NAME = w[0];
        out.project = w[0];
        if (w[0] !== name) out.mismatch = w[0];
        break;
      case 'set':
        if (w[0]) {
          const v = w.slice(1);
          const k = v.findIndex((x) => /^(CACHE|PARENT_SCOPE)$/.test(x));
          V[w[0]] = (k >= 0 ? v.slice(0, k) : v).join(';');
        }
        break;
      case 'unset':
        delete V[w[0]];
        break;
      case 'list':
        if (w[0] === 'APPEND') V[w[1]] = [V[w[1]], ...w.slice(2)].filter(Boolean).join(';');
        break;
      case 'file':
        if (/^GLOB/.test(w[0])) V[w[1]] = '';
        break;
      case 'find_package':
        if (!has(w[0])) {
          if (w.includes('REQUIRED')) fail(noSuch(w[0]));
          V[`${w[0]}_FOUND`] = '0';
        } else {
          out.found.push(w[0]);
          V[`${w[0]}_FOUND`] = '1';
        }
        break;
      case 'add_compile_options':
        out.options.push(...w.filter((x) => !/^\$</.test(x)));
        break;
      case 'add_definitions':
      case 'add_compile_definitions':
        out.options.push(...w.map((x) => (x.startsWith('-D') ? x : `-D${x}`)));
        break;
      case 'include_directories':
        V.INCLUDE_DIRS = [...(V.INCLUDE_DIRS || []), ...w.filter((x) => !KW.test(x)).map(abs)];
        break;
      case 'add_executable':
        make(out.execs, a);
        break;
      case 'add_library':
        make(out.libs, a, true);
        break;
      case 'target_include_directories': {
        const t = need(w[0]);
        t.include.push(
          ...w
            .slice(1)
            .filter((x) => !KW.test(x))
            .map(plain)
            .filter(Boolean)
            .map(abs),
        );
        break;
      }
      case 'target_compile_definitions':
        need(w[0]).defines.push(
          ...w
            .slice(1)
            .filter((x) => !KW.test(x))
            .map(plain)
            .filter(Boolean)
            .map((x) => x.replace(/^-D/, '')),
        );
        break;
      case 'target_compile_options':
        need(w[0]).options.push(...w.slice(1).filter((x) => !KW.test(x) && !/^\$</.test(x)));
        break;
      case 'target_link_options':
        break;
      case 'target_link_libraries': {
        const t = need(w[0]);
        for (const l of w.slice(1).filter((x) => !KW.test(x))) {
          const m = /^(\w+)::(\w+)$/.exec(l);
          if (m && !out.targets.has(l) && !out.found.includes(m[1]) && !['Threads'].includes(m[1]))
            fail(
              `Target "${w[0]}" links to:\n\n  ${l}\n\nbut the target was not found.  Possible reasons include:\n\n  * There is a typo in the target name.\n  * A find_package call is missing for an IMPORTED target.\n  * An ALIAS target is missing.\n`,
            );
          t.links.push(l);
        }
        break;
      }
      case 'ament_target_dependencies':
        fail('Unknown CMake command "ament_target_dependencies".');
      case 'rosidl_generate_interfaces': {
        if (!out.found.includes('rosidl_default_generators'))
          fail('Unknown CMake command "rosidl_generate_interfaces".');
        const k = w.indexOf('DEPENDENCIES');
        const files = w.slice(1, k < 0 ? undefined : k).filter((x) => /\.(msg|srv|action)$/.test(x));
        if (w[0] !== name)
          fail(`rosidl_generate_interfaces() the first argument must be the project name '${name}'`);
        const deps = k < 0 ? [] : w.slice(k + 1).filter((x) => /^[a-z]/.test(x));
        out.interfaces = {
          files,
          deps,
          late: !!out.done,
          unknown: deps.find((d) => !out.found.includes(d)) || null,
        };
        break;
      }
      case 'rosidl_get_typesupport_target':
        V[w[0]] = `${w[1]}::own`;
        out.targets.add(`${w[1]}::own`);
        break;
      case 'rosidl_target_interfaces':
        target(w[0])?.links.push(`${w[1]}::own`);
        break;
      case 'install': {
        const k = w.findIndex((x) => /DESTINATION$/.test(x));
        out.installs.push({
          kind: w[0],
          items: w.slice(
            1,
            w.findIndex(
              (x, n) =>
                n > 0 &&
                /^(DESTINATION|EXPORT|ARCHIVE|LIBRARY|RUNTIME|INCLUDES|PATTERN|FILES_MATCHING|RENAME)$/.test(
                  x,
                ),
            ) || undefined,
          ),
          dest: k >= 0 ? w[k + 1] : null,
          line: c.line,
        });
        if (w[0] === 'TARGETS')
          for (const t of out.installs.at(-1).items)
            if (!out.targets.has(t)) fail(`install TARGETS given target "${t}" which does not exist.`);
        break;
      }
      case 'ament_package':
        out.done = true;
        break;
      case 'ament_export_targets':
        break;
      case 'ament_export_dependencies':
        out.exported.push(...w);
        break;
      case 'ament_add_gtest':
      case 'ament_add_gmock': {
        if (!out.found.includes('ament_cmake_gtest') && !out.found.includes('ament_cmake'))
          fail(`Unknown CMake command "${c.raw}".`);
        make(out.execs, a);
        const t = out.execs.get(w[0]);
        t.links.push('gtest::gtest');
        t.test = true;
        out.tests.push(w[0]);
        break;
      }
      case 'ament_add_pytest_test':
        out.pytests.push(w[1]);
        break;
      case 'rclcpp_components_register_node': {
        if (!out.found.includes('rclcpp_components'))
          fail('Unknown CMake command "rclcpp_components_register_node".');
        const g = (k) => w[w.indexOf(k) + 1];
        const lib = out.libs.get(w[0]);
        if (lib && w.includes('EXECUTABLE')) {
          const n = g('EXECUTABLE');
          out.targets.add(n);
          out.execs.set(n, { ...lib, name: n, lib: false });
          out.installs.push({ kind: 'TARGETS', items: [n], dest: `lib/${name}` });
        }
        break;
      }
      case 'rclcpp_components_register_nodes':
        break;
      default:
        fail(`Unknown CMake command "${c.raw}".`);
    }
  };
  run(0, cmds.length);
  if (!V.PROJECT_NAME) throw new CMakeError('No project() command is present.', null, null);
  void other;
  return out;
}
