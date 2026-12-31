// `ros2 pkg create` and `colcon`: workspaces that really have to be built and
// sourced, with the errors people meet in practice.
import { cmake, lineOf, notFound } from './cmake.js';
import { Proc, runProgram } from './proc.js';
import { friendly, PYVER } from './machine.js';
import { FsError, basename, dirname } from './vfs.js';
import { kid, kids, parseXml } from './xml.js';
import { TypeError2 } from './types.js';
import { cmp } from './graph.js';
import {
  afterPackage,
  badFile,
  mistake,
  noSuchFile,
  noSuchType,
  notFoundBefore,
  notInGroup,
} from './rosidl.js';
import { eggInfo, linkedPackage, startScript } from './startscript.js';

const LICENSES = [
  'Apache-2.0',
  'BSL-1.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'GPL-3.0-only',
  'LGPL-3.0-only',
  'MIT',
  'MIT-0',
];

export async function createPackage(p, argv) {
  const o = {
    deps: [],
    type: 'ament_cmake',
    license: 'TODO: License declaration',
    desc: 'TODO: Package description',
    dir: p.cwd,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined) throw friendly(`ros2 pkg create: error: argument ${a}: expected one argument`, 2);
      return v;
    };
    if (a === '--build-type') o.type = val();
    else if (a === '--node-name') o.node = val();
    else if (a === '--library-name') o.lib = val();
    else if (a === '--license') o.license = val();
    else if (a === '--description') o.desc = val();
    else if (a === '--maintainer-name') o.who = val();
    else if (a === '--maintainer-email') o.mail = val();
    else if (a === '--destination-directory') o.dir = p.fs.abs(val(), p.cwd);
    else if (a === '--package-format') val();
    else if (a === '--dependencies') {
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) o.deps.push(argv[++i]);
    } else if (a === '--') {
      // What comes after two dashes is no option any more.
      if (argv[i + 1]) o.name = argv[++i];
    } else if (a === '-h' || a === '--help') {
      p.line(
        'usage: ros2 pkg create [-h] [--build-type {cmake,ament_cmake,ament_python}] [--dependencies DEPS [DEPS ...]]\n                       [--node-name NODE_NAME] [--license LICENSE] package_name',
      );
      return 0;
    } else if (a.startsWith('-')) throw friendly(`ros2 pkg create: error: unrecognized arguments: ${a}`, 2);
    else o.name = a;
  }
  // The name can be swallowed by --dependencies, as on a real machine.
  if (!o.name)
    throw friendly(
      'usage: ros2 pkg create [-h] ... package_name\nros2 pkg create: error: the following arguments are required: package_name',
      2,
    );
  if (!['ament_cmake', 'ament_python', 'cmake'].includes(o.type))
    throw friendly(
      `ros2 pkg create: error: argument --build-type: invalid choice: '${o.type}' (choose from cmake, ament_cmake, ament_python)`,
      2,
    );
  if (!/^[A-Za-z][\w-]*$/.test(o.name))
    throw friendly(
      `Aborted!\nThe package name '${o.name}' cannot be used: a name begins with a letter and has letters, digits and underscores.`,
      1,
    );
  if (o.node && o.node === o.name && o.type === 'ament_python') {
    /* allowed */
  }
  const base = `${o.dir}/${o.name}`;
  if (p.fs.exists(base)) {
    p.err(
      `\nAborted!\nThe directory already exists: ./${o.name}\nEither remove the directory or choose a different destination directory or package name\n`,
    );
    return 1;
  }
  await p.sleep(250);
  p.line(`going to create a new package
package name: ${o.name}
destination directory: ${o.dir}
package format: 3
version: 0.0.0
description: ${o.desc}
maintainer: ['kit <kit@todo.todo>']
licenses: ['${o.license}']
build type: ${o.type}
dependencies: [${o.deps.map((d) => `'${d}'`).join(', ')}]`);
  if (o.node) p.line(`node_name: ${o.node}`);
  const say = (s) => p.line(`creating ${s}`);
  const mk = (d) => {
    p.fs.mkdir(`${base}${d}`, { parents: true });
    say(`folder ./${o.name}${d}`);
  };
  const wr = (f, t) => {
    p.fs.mkdir(`${base}/${f}`.replace(/\/[^/]*$/, ''), { parents: true });
    p.fs.write(`${base}/${f}`, t);
    say(`./${o.name}/${f}`);
  };
  mk('');
  wr('package.xml', manifest(o));
  if (o.type === 'ament_python') {
    say('source folder');
    mk(`/${o.name}`);
    wr('setup.py', setupPy(o));
    wr(
      'setup.cfg',
      `[develop]\nscript_dir=$base/lib/${o.name}\n[install]\ninstall_scripts=$base/lib/${o.name}\n`,
    );
    mk('/resource');
    wr(`resource/${o.name}`, '');
    wr(`${o.name}/__init__.py`, '');
    wr(`${o.name}/py.typed`, '');
    mk('/test');
    wr('test/test_copyright.py', lintTest('copyright'));
    wr('test/test_flake8.py', lintTest('flake8'));
    wr('test/test_mypy.py', lintTest('mypy'));
    wr('test/test_pep257.py', lintTest('pep257'));
    wr('test/test_xmllint.py', lintTest('xmllint'));
    if (o.node)
      wr(
        `${o.name}/${o.node}.py`,
        `def main() -> None:\n    print('Hi from ${o.name}.')\n\n\nif __name__ == '__main__':\n    main()\n`,
      );
  } else {
    say('source and include folder');
    mk('/src');
    mk(`/include/${o.name}`);
    wr('CMakeLists.txt', cmakeLists(o));
    if (o.node) wr(`src/${o.node}.cpp`, cppMain(o.name));
  }
  if (LICENSES.includes(o.license)) p.fs.write(`${base}/LICENSE`, `${o.license}\n`);
  else
    p.line(
      `\n[WARNING]: Unknown license '${o.license}'.  This has been set in the package.xml, but no LICENSE file has been created.\nIt is recommended to use one of the ament license identifiers:\n${LICENSES.join('\n')}`,
    );
  p.sys.emit('pkgcreate', { name: o.name, path: base });
  return 0;
}

const manifest = (o) => `<?xml version="1.0"?>
<?xml-model href="http://download.ros.org/schema/package_format3.xsd" schematypens="http://www.w3.org/2001/XMLSchema"?>
<package format="3">
  <name>${o.name}</name>
  <version>0.0.0</version>
  <description>${o.desc}</description>
  <maintainer email="kit@todo.todo">kit</maintainer>
  <license>${o.license}</license>

${o.type === 'ament_cmake' ? '  <buildtool_depend>ament_cmake</buildtool_depend>\n\n' : ''}${o.deps.map((d) => `  <depend>${d}</depend>\n`).join('')}${o.deps.length ? '\n' : ''}${o.type === 'ament_python' ? '  <test_depend>ament_copyright</test_depend>\n  <test_depend>ament_flake8</test_depend>\n  <test_depend>ament_mypy</test_depend>\n  <test_depend>ament_pep257</test_depend>\n  <test_depend>ament_xmllint</test_depend>\n  <test_depend>python3-pytest</test_depend>' : '  <test_depend>ament_lint_auto</test_depend>\n  <test_depend>ament_lint_common</test_depend>'}

  <export>
    <build_type>${o.type}</build_type>
  </export>
</package>
`;

const setupPy = (o) => `from setuptools import find_packages, setup

package_name = '${o.name}'

setup(
    name=package_name,
    version='0.0.0',
    packages=find_packages(exclude=['test']),
    data_files=[
        ('share/ament_index/resource_index/packages',
            ['resource/' + package_name]),
        ('share/' + package_name, ['package.xml']),
    ],
    package_data={'': ['py.typed']},
    install_requires=['setuptools'],
    zip_safe=True,
    maintainer='kit',
    maintainer_email='kit@todo.todo',
    description='${o.desc}',
    license='${o.license}',
    extras_require={
        'test': [
            'pytest',
        ],
    },
    entry_points={
        'console_scripts': [${o.node ? `\n            '${o.node} = ${o.name}.${o.node}:main'` : ''}
        ],
    },
)
`;

const lintTest = (k) => `# Style check that comes with every new package.
import pytest


@pytest.mark.skip(reason='Linters are not part of this lab.')
@pytest.mark.linter
def test_${k}():
    pass
`;

const cmakeLists = (o) => `cmake_minimum_required(VERSION 3.20)
project(${o.name})

if(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

# find dependencies
find_package(ament_cmake REQUIRED)
${o.deps.length ? o.deps.map((d) => `find_package(${d} REQUIRED)`).join('\n') : '# uncomment the following section in order to fill in\n# further dependencies manually.\n# find_package(<dependency> REQUIRED)'}
${
  o.node
    ? `
add_executable(${o.node} src/${o.node}.cpp)
target_include_directories(${o.node} PUBLIC
  $<BUILD_INTERFACE:\${CMAKE_CURRENT_SOURCE_DIR}/include>
  $<INSTALL_INTERFACE:include/\${PROJECT_NAME}>)
target_compile_features(${o.node} PUBLIC c_std_17 cxx_std_20)  # Require C17 and C++20
${
  o.deps.length
    ? `target_link_libraries(
  ${o.node} PUBLIC
${o.deps.map((d) => `  \${${d}_TARGETS}`).join('\n')}
)
`
    : ''
}

install(TARGETS ${o.node}
  DESTINATION lib/\${PROJECT_NAME})
`
    : ''
}
if(BUILD_TESTING)
  find_package(ament_lint_auto REQUIRED)
  # the following line skips the linter which checks for copyrights
  # comment the line when a copyright and license is added to all source files
  set(ament_cmake_copyright_FOUND TRUE)
  # the following line skips cpplint (only works in a git repo)
  # comment the line when this package is in a git repo and when
  # a copyright and license is added to all source files
  set(ament_cmake_cpplint_FOUND TRUE)
  ament_lint_auto_find_test_dependencies()
endif()

ament_package()
`;
const cppMain = (n) =>
  `#include <cstdio>\n\nint main([[maybe_unused]] int argc, [[maybe_unused]] char ** argv)\n{\n  printf("hello world ${n} package\\n");\n}\n`;

// ---- colcon ----
export async function colcon(p) {
  const [verb, ...rest] = p.argv.slice(1);
  if (!verb || rest.concat(verb).some((x) => x === '-h' || x === '--help')) {
    const { HELP } = await import('./helptexts.js');
    p.line(HELP[`colcon ${verb}`] || HELP.colcon);
    return 0;
  }
  const o = { select: null, upTo: null, symlink: false };
  for (let i = 0; i < rest.length; i++) {
    const list = () => {
      const l = [];
      while (rest[i + 1] && !rest[i + 1].startsWith('-')) l.push(rest[++i]);
      return l;
    };
    if (rest[i] === '--packages-select') o.select = list();
    else if (rest[i] === '--packages-up-to') o.upTo = list();
    else if (rest[i] === '--packages-skip') o.skip = list();
    else if (rest[i] === '--symlink-install') o.symlink = true;
    else if (rest[i] === '--verbose') o.verbose = true;
    else if (rest[i] === '--all') o.all = true;
    else if (rest[i] === '--continue-on-error') o.goOn = true;
    else if (rest[i] === '--cmake-args') {
      o.cmake = [];
      while (rest[i + 1] && (rest[i + 1].startsWith('-D') || !rest[i + 1].startsWith('--')))
        o.cmake.push(rest[++i]);
    } else if (rest[i] === '--pytest-args' || rest[i] === '--ctest-args') {
      // Everything up to the next option of colcon goes to pytest or ctest.
      const key = rest[i].slice(2, -5);
      o[key] = [];
      while (rest[i + 1] && !rest[i + 1].startsWith('--')) o[key].push(rest[++i]);
    } else if (
      [
        '--event-handlers',
        '--parallel-workers',
        '--executor',
        '--base-paths',
        '--mixin',
        '--return-code-on-test-failure',
        '--merge-install',
      ].includes(rest[i])
    )
      list();
    else {
      p.err(`usage: colcon [-h] ...\ncolcon: error: unrecognized arguments: ${rest[i]}\n`);
      return 2;
    }
  }
  let pk = discover(p);
  const odd = (n) =>
    `WARNING: Package name "${n}" does not follow the naming conventions. It should start with a lower case letter and only contain lower case letters, digits, underscores, and dashes.`;
  for (const x of pk) if (!/^[a-z][a-z0-9_-]*$/.test(x.name)) p.err(`${odd(x.name)}\n`);
  if (verb === 'list') {
    pk.forEach((x) => p.line(`${x.name}\t${x.rel}\t(${x.plain ? '' : 'ros.'}${x.type})`));
    return 0;
  }
  if (verb === 'graph') {
    // A row and a column for every package: "+" is the package itself, "*" a package that needs
    // it, "." one that needs it only by way of others.
    const by = new Map(pk.map((x) => [x.name, x]));
    const needs = (x, name, seen = new Set()) =>
      x.deps.some((d) => {
        if (d === name) return true;
        if (!by.has(d) || seen.has(d)) return false;
        seen.add(d);
        return needs(by.get(d), name, seen);
      });
    const w = Math.max(0, ...pk.map((x) => x.name.length)) + 2;
    for (const x of pk)
      p.line(
        x.name.padEnd(w) +
          pk
            .map((y) => (y === x ? '+' : y.deps.includes(x.name) ? '*' : needs(y, x.name) ? '.' : ' '))
            .join(''),
      );
    return 0;
  }
  if (verb === 'test-result') return testResult(p, o);
  if (verb !== 'build' && verb !== 'test') {
    p.err(
      `colcon: error: argument verb_name: invalid choice: '${verb}' (choose from build, graph, list, test, test-result)\n`,
    );
    return 2;
  }

  if (o.upTo) {
    const want = new Set();
    const add = (n) => {
      const x = pk.find((y) => y.name === n);
      if (x && !want.has(n)) {
        want.add(n);
        x.deps.forEach(add);
      }
    };
    o.upTo.forEach(add);
    pk = pk.filter((x) => want.has(x.name));
  }
  if (o.select) {
    for (const n of o.select)
      if (!pk.some((x) => x.name === n))
        p.err(
          `[0.312s] WARNING:colcon.colcon_core.package_selection:ignoring unknown package '${n}' in --packages-select\n`,
        );
    pk = pk.filter((x) => o.select.includes(x.name));
  }
  if (o.skip) pk = pk.filter((x) => !o.skip.includes(x.name));
  const t0 = p.sys.sched.now;
  const secs = (t) => `${((p.sys.sched.now - t) / 1000).toFixed(2)}s`;
  await p.sleep(180);
  if (verb === 'build')
    for (const d of ['build', 'install', 'log']) {
      p.fs.mkdir(`${p.cwd}/${d}`, { parents: true });
      p.fs.write(`${p.cwd}/${d}/COLCON_IGNORE`, '');
    }
  let done = 0;
  const failed = [];
  let code = 0;
  const noisy = [];
  const testFail = [];
  // Packages that do not need each other are built at the same time. One that fails stops all others.
  const left = [...pk];
  const running = [];
  const aborted = [];
  const waits = (x) =>
    x.deps.some((d) => d !== x.name && left.concat(running.map((j) => j.x)).some((y) => y.name === d));
  while (left.length || running.length) {
    for (const x of [...left]) {
      if (running.length >= 8 || waits(x)) continue;
      left.splice(left.indexOf(x), 1);
      p.line(`Starting >>> ${x.name}`);
      const wrong = verb === 'build' ? configure(p, x, o).fail : null;
      const ms = wrong ? 520 : 420 + 60 * x.name.length + (!PYTHON.has(x.type) && verb === 'build' ? 700 : 0);
      running.push({ x, wrong, from: p.sys.sched.now, until: p.sys.sched.now + ms });
    }
    if (!running.length) break; // packages that need each other in a circle
    running.sort((a, b) => a.until - b.until);
    const j = running.shift();
    const { x } = j;
    await p.sleep(Math.max(0, j.until - p.sys.sched.now));
    let r;
    try {
      r = j.wrong ? { fail: j.wrong } : verb === 'build' ? await buildOne(p, x, o) : await testOne(p, x, o);
    } catch (e) {
      if (e instanceof FsError) r = { fail: `${e.message}: ${e.path}` };
      else throw e;
    }
    if (!/^[a-z][a-z0-9_-]*$/.test(x.name)) r.stderr = [r.stderr, odd(x.name)].filter(Boolean).join('\n');
    if (r.stderr || r.fail) {
      noisy.push(x.name);
      // What CMake says ends with two empty lines.
      const end = (all) => (all.length > 1 ? '\n\n\n' : '\n');
      p.err(`--- stderr: ${x.name}\n${(r.stderr || r.fail).replace(/\n*$/, end)}---\n`);
    }
    if (r.fail) {
      failed.push(x.name);
      code ||= r.code || 1;
      p.line(`\x1b[31mFailed   <<< ${x.name} [${secs(j.from)}, exited with code ${r.code || 1}]\x1b[0m`);
      if (o.goOn) continue;
      for (const y of running.splice(0)) {
        aborted.push(y.x.name);
        p.line(`Aborted  <<< ${y.x.name} [${secs(y.from)}]`);
      }
      break;
    }
    done++;
    if (r.testFail) testFail.push(x.name);
    p.line(`Finished <<< ${x.name} [${secs(j.from)}]${r.testFail ? '\t[ with test failures ]' : ''}`);
  }
  if (verb === 'build') writeSetup(p, done || pk.length ? p.cwd : null);
  p.line(`\nSummary: ${done} package${done === 1 ? '' : 's'} finished [${secs(t0)}]`);
  if (failed.length)
    p.line(`  ${failed.length} package${failed.length > 1 ? 's' : ''} failed: ${failed.join(' ')}`);
  if (aborted.length)
    p.line(`  ${aborted.length} package${aborted.length > 1 ? 's' : ''} aborted: ${aborted.join(' ')}`);
  if (noisy.length)
    p.line(`  ${noisy.length} package${noisy.length > 1 ? 's' : ''} had stderr output: ${noisy.join(' ')}`);
  if (testFail.length)
    p.line(
      `  ${testFail.length} package${testFail.length > 1 ? 's' : ''} had test failures: ${testFail.join(' ')}`,
    );
  if (left.length) p.line(`  ${left.length} package${left.length > 1 ? 's' : ''} not processed`);
  p.sys.emit('colcon', { verb, ok: !failed.length, names: pk.map((x) => x.name), cwd: p.cwd });
  return code;
}

const PYTHON = new Set(['ament_python', 'python']);
/**
 * A folder without package.xml is no package of ROS. colcon takes it all the same if it has a
 * setup.py or a CMakeLists.txt, as an ordinary project of Python or CMake.
 */
function plain(p, path) {
  const at = { path, rel: path.slice(p.cwd.length + 1) || '.', plain: true, xml: { children: [] } };
  if (p.fs.isFile(`${path}/setup.py`)) {
    const text = p.fs.read(`${path}/setup.py`);
    const name =
      /\bname\s*=\s*['"]([\w.-]+)['"]/.exec(text) || /\bpackage_name\s*=\s*['"]([\w.-]+)['"]/.exec(text);
    if (/\bsetup\s*\(/.test(text))
      return { ...at, name: name?.[1] || basename(path), type: 'python', deps: [] };
  }
  if (p.fs.isFile(`${path}/CMakeLists.txt`)) {
    const text = p.fs.read(`${path}/CMakeLists.txt`).replace(/#.*/g, '');
    const name = /\bproject\s*\(\s*([\w.-]+)/i.exec(text)?.[1] || basename(path);
    const deps = [...text.matchAll(/\bfind_package\s*\(\s*([\w.-]+)/gi)].map((m) => m[1]);
    return { ...at, name, type: 'cmake', deps: deps.filter((d) => d !== name) };
  }
  return null;
}

function discover(p) {
  const found = [];
  p.fs.walk(p.cwd, (path, n, d) => {
    if (!n.c) return true;
    if (d && (p.fs.exists(`${path}/COLCON_IGNORE`) || basename(path).startsWith('.'))) return false;
    if (d === 1 && ['build', 'install', 'log'].includes(basename(path))) return false;
    if (!p.fs.isFile(`${path}/package.xml`)) {
      const x = plain(p, path);
      if (x) found.push(x);
      return !x;
    }
    try {
      const x = parseXml(p.fs.read(`${path}/package.xml`));
      const type = kid(kid(x, 'export') || { children: [] }, 'build_type')?.text.trim() || 'ament_cmake';
      const deps = ['depend', 'build_depend', 'exec_depend', 'buildtool_depend', 'run_depend'].flatMap((t) =>
        kids(x, t).map((k) => k.text.trim()),
      );
      found.push({
        name: kid(x, 'name')?.text.trim(),
        path,
        rel: path.slice(p.cwd.length + 1) || '.',
        type,
        deps,
        xml: x,
      });
    } catch (e) {
      p.err(
        `[0.241s] ERROR:colcon.colcon_core.package_identification:Exception in package identification extension 'ros' in '${path.slice(p.cwd.length + 1)}': Error(s) in package '${path}/package.xml':\nThe manifest contains invalid XML: ${e.message}\n`,
      );
    }
    return false;
  });
  const dup = found.find((x, i) => found.findIndex((y) => y.name === x.name) !== i);
  if (dup)
    throw friendly(
      `[0.402s] ERROR:colcon:colcon build: Duplicate package names not supported:\n- ${dup.name}:\n${found
        .filter((x) => x.name === dup.name)
        .map((x) => `  - ${x.rel}`)
        .join('\n')}`,
    );
  const out = [];
  const seen = new Set();
  const visit = (x) => {
    if (seen.has(x)) return;
    seen.add(x);
    for (const d of x.deps) {
      const y = found.find((z) => z.name === d);
      if (y) visit(y);
    }
    out.push(x);
  };
  found.sort((a, b) => (a.name < b.name ? -1 : 1)).forEach(visit);
  for (const x of found) x.all = found;
  return out;
}

const clear = (p, d) => {
  if (p.fs.exists(d)) p.fs.rm(d, { recursive: true });
  p.fs.mkdir(d, { parents: true });
};
const put = (p, f, t, exec) => {
  p.fs.mkdir(f.replace(/\/[^/]*$/, ''), { parents: true });
  p.fs.write(f, t, { exec });
};

async function buildOne(p, x, o) {
  const inst = `${p.cwd}/install/${x.name}`;
  p.fs.mkdir(`${p.cwd}/build/${x.name}`, { parents: true });
  if (PYTHON.has(x.type)) return buildPython(p, x, inst, o);
  return buildCmake(p, x, inst, o);
}

async function buildPython(p, x, inst, o) {
  if (!p.fs.isFile(`${x.path}/setup.py`)) return { fail: `error: no 'setup.py' in ${x.path}` };
  const r = await p.wait(p.sys.py.setup(x.path, p));
  if (r.error) return { fail: r.error };
  const s = r.setup;
  // setup.cfg says where the commands go. Without it they land in bin, where ros2 run does not look.
  const cfg = p.fs.isFile(`${x.path}/setup.cfg`) ? p.fs.read(`${x.path}/setup.cfg`) : '';
  const scripts = /^\s*install[-_]scripts\s*=\s*\$base\/(\S+)/m.exec(cfg)?.[1] || 'bin';
  clear(p, inst);
  const site = `${inst}/lib/${PYVER}/site-packages`;
  p.fs.mkdir(site, { parents: true });
  const place = (from, to) => {
    if (o.symlink) p.fs.link(from, to);
    else put(p, to, p.fs.read(from), p.fs.node(from).x);
  };
  if (!o.symlink)
    for (const pk of s.packages)
      for (const f of p.fs.ls(`${x.path}/${pk.replace(/\./g, '/')}`)) {
        const from = `${x.path}/${pk.replace(/\./g, '/')}/${f}`;
        if (p.fs.isFile(from)) put(p, `${site}/${pk.replace(/\./g, '/')}/${f}`, p.fs.read(from));
      }
  for (const [dir, files] of s.data_files) {
    for (const f of files) {
      const from = `${x.path}/${f}`;
      if (!p.fs.isFile(from))
        return { fail: `error: can't copy '${f}': doesn't exist or not a regular file` };
      place(from, `${inst}/${dir}/${basename(f)}`);
    }
  }
  const entries = [];
  for (const e of s.scripts) {
    const m = /^\s*([\w.-]+)\s*=\s*([\w.]+)\s*(?::\s*([\w.]+))?\s*$/.exec(e);
    if (!m || !m[3])
      return {
        fail: `error in ${x.name} setup command: ("EntryPoint must be in 'name=module:attrs [extras]' format", '${e}')`,
      };
    entries.push([m[1], `${m[2]}:${m[3]}`]);
  }
  const build = `${p.cwd}/build/${x.name}`;
  if (p.fs.exists(build)) p.fs.rm(build, { recursive: true });
  p.fs.mkdir(build, { parents: true });
  if (o.symlink)
    linkedPackage({
      base: p.cwd,
      src: x.path,
      pkg: x.name,
      version: s.version,
      entries,
      packages: [...new Set(s.packages.map((n) => n.split('.')[0]))],
      scripts,
      link: (from, to) => p.fs.exists(from) && p.fs.link(from, to),
      put: (f, text, exec) => put(p, f, text, exec),
    });
  else {
    for (const [n] of entries) put(p, `${inst}/${scripts}/${n}`, startScript(x.name, s.version, n), true);
    for (const [f, text] of Object.entries(eggInfo(x.name, s.version, entries))) put(p, `${site}/${f}`, text);
  }
  hooks(p, x, inst);
  if (scripts === 'lib/' + x.name)
    for (const [target, entry] of entries) {
      const source = x.path + '/' + entry.split(':')[0].replaceAll('.', '/') + '.py';
      p.sys.emit('installed', { tty: p.tty, source, pkg: x.name, target });
    }
  return { stderr: r.warn };
}

/**
 * All packages that package.xml names, directly or through another package of the workspace. For the
 * build of a package, colcon makes only these visible.
 */
function names(x, seen = new Set()) {
  for (const d of x.deps)
    if (!seen.has(d)) {
      seen.add(d);
      const y = x.all?.find((z) => z.name === d);
      if (y) names(y, seen);
    }
  return seen;
}
const own = (p, x) => (n) =>
  [
    'ament_cmake',
    'ament_cmake_ros',
    'ament_cmake_gtest',
    'ament_cmake_gmock',
    'ament_cmake_pytest',
    'ament_cmake_python',
    'rosidl_default_generators',
    'ament_lint_auto',
    'ament_lint_common',
    'Threads',
  ].includes(n) ||
  !!p.sys.findPackage(p.env, n, p.fs) ||
  (n !== x.name && names(x).has(n) && p.fs.exists(`${p.cwd}/install/${n}/share/${n}`)) ||
  CPP_ONLY.has(n);
const CPP_ONLY = new Set([
  'rclcpp',
  'rclcpp_action',
  'rclcpp_lifecycle',
  'rclcpp_components',
  'tf2',
  'tf2_ros',
  'tf2_geometry_msgs',
  'ament_index_cpp',
  'action_msgs',
  'unique_identifier_msgs',
]);
// What linking to a package brings along.
const BRINGS = {
  rclcpp: ['builtin_interfaces', 'rcl_interfaces', 'rosgraph_msgs'],
  rclcpp_action: ['rclcpp', 'action_msgs', 'unique_identifier_msgs', 'builtin_interfaces'],
  rclcpp_lifecycle: ['rclcpp', 'lifecycle_msgs'],
  rclcpp_components: ['rclcpp', 'composition_interfaces'],
  tf2_ros: ['rclcpp', 'tf2', 'tf2_msgs', 'geometry_msgs', 'std_msgs', 'builtin_interfaces', 'rcl_interfaces'],
  tf2_geometry_msgs: ['tf2', 'tf2_ros', 'geometry_msgs', 'std_msgs', 'builtin_interfaces', 'rclcpp'],
  tf2: ['geometry_msgs', 'builtin_interfaces', 'std_msgs'],
};

/** Reads CMakeLists.txt as CMake does before it compiles anything. Changes nothing on the disk. */
function configure(p, x, o) {
  if (PYTHON.has(x.type)) return {};
  const f = `${x.path}/CMakeLists.txt`;
  if (!p.fs.isFile(f))
    return {
      fail: `CMake Error: The source directory "${x.path}" does not appear to contain CMakeLists.txt.`,
    };
  if (!(p.env.AMENT_PREFIX_PATH || '').includes('/opt/ros'))
    return {
      fail: notFound('ament_cmake', lineOf(p.fs.read(f), 'find_package')),
    };
  let c;
  try {
    c = cmake(p.fs.read(f), {
      name: x.name,
      dir: x.path,
      has: own(p, x),
      isFile: (q) => p.fs.isFile(q),
      isDir: (q) => p.fs.isDir(q),
      vars: Object.fromEntries(
        (o.cmake || [])
          .filter((d) => d.startsWith('-D'))
          .map((d) => {
            const [k, v] = d.slice(2).split('=');
            return [k.split(':')[0], v ?? '1'];
          }),
      ),
    });
  } catch (e) {
    if (!e.text) throw e;
    return { fail: `${e.text}` };
  }
  if (x.plain && c.done)
    return { fail: `CMake Error: File ${f.replace(/CMakeLists\.txt$/, 'package.xml')} does not exist.` };
  if (!c.done && !x.plain)
    return { fail: 'CMake Error: ament_package() must be called at the end of CMakeLists.txt' };
  if (c.mismatch)
    c.warnings += `CMake Warning: the project is called '${c.mismatch}' in CMakeLists.txt, but '${x.name}' in package.xml.\n`;
  return { c };
}
async function buildCmake(p, x, inst, o) {
  const { fail, c } = configure(p, x, o);
  if (fail) return { fail };
  clear(p, inst);
  let stderr = c.warnings;
  if (c.interfaces) {
    // The order of the real generator: the files, what is in them, the packages, and only then the build.
    if (c.interfaces.late) return { fail: afterPackage(p, x) };
    const list = c.interfaces.files;
    const missing = list.find((n) => !p.fs.isFile(`${x.path}/${n}`));
    if (missing) return { fail: noSuchFile(p, x, missing) };
    for (const n of list) {
      const wrong = mistake(x.name, n, p.fs.read(`${x.path}/${n}`));
      if (wrong) return { fail: badFile(p, x, wrong) };
    }
    if (c.interfaces.unknown) return { fail: notFoundBefore(p, x, c.interfaces.unknown) };
    if (!kids(x.xml, 'member_of_group').some((k) => k.text.trim() === 'rosidl_interface_packages'))
      return { fail: notInGroup(p, x) };
    const allowed = [x.name, 'builtin_interfaces', ...c.interfaces.deps];
    for (const n of list) {
      const full = `${x.name}/${n.replace(/\.\w+$/, '')}`;
      const text = p.fs.read(`${x.path}/${n}`);
      p.sys.types.unregister(full);
      const d = p.sys.types.register(full, text);
      const named = (d.parts ? Object.values(d.parts) : [d])
        .flatMap((part) => part.fields.map((f) => f.type))
        .filter((type) => type.split('/').length === 3);
      const own = (type) => list.includes(`msg/${type.split('/')[2]}.msg`);
      const lost = named.find(
        (type) =>
          !allowed.includes(type.split('/')[0]) ||
          (type.startsWith(`${x.name}/`) ? !own(type) : !p.sys.types.has(type)),
      );
      if (lost) {
        p.sys.types.unregister(full);
        return { fail: noSuchType(p, x, list[0], lost, allowed.includes(lost.split('/')[0])), code: 2 };
      }
      put(p, `${inst}/share/${x.name}/${n}`, text);
    }
  }
  const built = new Map();
  const wanted = [...c.execs.values()];
  for (const t of wanted) {
    const r = await compileTarget(p, x, c, t, o);
    stderr += r.err;
    if (!r.ok)
      return {
        fail: `${stderr}gmake[2]: *** [CMakeFiles/${t.name}.dir/build.make:${r.link ? 120 : 76}: ${r.link ? t.name : `CMakeFiles/${t.name}.dir/${(r.file || '').replace(`${x.path}/`, '')}.o`}] Error 1\ngmake[1]: *** [CMakeFiles/Makefile2:137: CMakeFiles/${t.name}.dir/all] Error 2\ngmake: *** [Makefile:146: all] Error 2`,
        code: 2,
      };
    built.set(t.name, r.path);
  }
  for (const i of c.installs) {
    const to = `${inst}/${(i.dest || '').replace(/\/$/, '')}`;
    if (i.kind === 'TARGETS') {
      for (const t of i.items)
        if (built.has(t) && i.dest) {
          const dst = `${to}/${t}`;
          p.fs.mkdir(to, { parents: true });
          p.fs.copy(built.get(t), dst);
          if (to === inst + '/lib/' + x.name)
            for (const file of c.execs.get(t).sources) {
              p.sys.emit('installed', { tty: p.tty, source: p.fs.abs(file, x.path), pkg: x.name, target: t });
            }
        }
    } else if (i.kind === 'DIRECTORY') {
      for (const d of i.items) {
        const from = `${x.path}/${d.replace(/\/$/, '')}`;
        if (!p.fs.isDir(from))
          return {
            fail: `${stderr}CMake Error at cmake_install.cmake:46 (file):\n  file INSTALL cannot find "${from}": No such file or directory.`,
          };
        const dst = `${to}${d.endsWith('/') ? '' : `/${basename(d)}`}`;
        p.fs.mkdir(dst, { parents: true });
        p.fs.copy(from, dst);
      }
    } else if (i.kind === 'FILES' || i.kind === 'PROGRAMS')
      for (const q of i.items) {
        const from = `${x.path}/${q}`;
        if (!p.fs.isFile(from))
          return {
            fail: `${stderr}CMake Error at cmake_install.cmake:46 (file):\n  file INSTALL cannot find "${from}": No such file or directory.`,
          };
        put(p, `${to}/${basename(q)}`, p.fs.read(from), i.kind === 'PROGRAMS');
      }
  }
  x.cmakeTests = c.tests.map((t) => [t, built.get(t)]);
  (p.sys.cmakeTests ??= new Map()).set(x.name, x.cmakeTests);
  put(p, `${inst}/share/ament_index/resource_index/packages/${x.name}`, '');
  put(p, `${inst}/share/${x.name}/package.xml`, p.fs.read(`${x.path}/package.xml`));
  hooks(p, x, inst);
  p.sys.py?.typesChanged?.();
  return { stderr };
}

// Compiles one executable with everything it is linked to.
async function compileTarget(p, x, c, t, o) {
  const dirs = [...t.include];
  const sources = [...t.sources];
  const defines = [...t.defines];
  const allowed = new Set(['n2r']);
  const seen = new Set();
  const link = (l) => {
    if (seen.has(l)) return;
    seen.add(l);
    const lib = c.libs.get(l) || c.libs.get(l.replace(/^.*::/, ''));
    if (lib) {
      sources.push(...lib.sources);
      dirs.push(...lib.include);
      defines.push(...lib.defines);
      lib.links.forEach(link);
      return;
    }
    const n = /^(\w+)::/.exec(l)?.[1] || (/^[a-z]\w+$/.test(l) && c.found.includes(l) ? l : null);
    if (n) bring(n);
  };
  const bring = (n) => {
    if (allowed.has(n)) return;
    allowed.add(n);
    (BRINGS[n] || []).forEach(bring);
    const k = p.sys.findPackage(p.env, n, p.fs);
    const inc = k && !k.native ? `${k.prefix}/include/${n}` : `${p.cwd}/install/${n}/include/${n}`;
    if (p.fs.isDir(inc)) dirs.push(inc);
    for (const d of p.sys.pkgs.get(n)?.deps || []) bring(d);
    for (const f of [...p.sys.types.map.values()])
      if (f.pkg === n && f.fields)
        for (const q of f.fields) if (q.type.includes('/')) bring(q.type.split('/')[0]);
  };
  t.links.forEach(link);
  // A header of a package that the target is not linked to cannot be found.
  const known = new Set([
    ...p.sys.pkgs.keys(),
    ...CPP_ONLY,
    ...[...p.sys.types.map.values()].map((d) => d.pkg),
    'gtest',
  ]);
  const visit = new Set();
  const check = (file) => {
    if (visit.has(file) || !p.fs.isFile(file)) return null;
    visit.add(file);
    const L = p.fs.read(file).split('\n');
    for (const [i, l] of L.entries()) {
      const m = /^(\s*#\s*include\s*)([<"])([\w./-]+)[>"]/.exec(l);
      if (!m) continue;
      const near = `${dirname(file)}/${m[3]}`;
      const mine = [near, ...dirs.map((d) => `${d}/${m[3]}`)].find((q) => p.fs.isFile(q));
      if (mine) {
        const r = check(mine);
        if (r) return r;
        continue;
      }
      const pkg = m[3].includes('/') ? m[3].split('/')[0] : null;
      if (pkg && known.has(pkg) && !allowed.has(pkg))
        return `${file}:${i + 1}:${m[1].length + 1}: fatal error: ${m[3]}: No such file or directory\n${String(i + 1).padStart(5)} | ${l}\n      | ${' '.repeat(m[1].length)}^${'~'.repeat(m[3].length + 1)}\ncompilation terminated.\n`;
    }
    return null;
  };
  for (const s of sources) {
    const e = check(s);
    if (e) return { ok: false, err: e, file: s };
  }
  if (!p.sys.cpp) return { ok: false, err: 'C++ is not available in this session.\n' };
  const san = [...(t.options || []), ...(o.cmake || [])].join(' ');
  const path = `${p.cwd}/build/${x.name}/${t.name}`;
  const r = await p.sys.cpp.build(p, {
    sources: [...new Set(sources)],
    out: path,
    cwd: x.path,
    include: [...new Set(dirs)],
    defines: [...defines, ...(t.options || []).filter((q) => q.startsWith('-D')).map((q) => q.slice(2))],
    extra: (t.options || []).filter((q) => /^-W/.test(q)),
    sanitize: /-fsanitize=thread/.test(san) ? 'thread' : /-fsanitize=address/.test(san) ? 'address' : null,
    test: t.test,
  });
  return {
    ok: r.ok,
    err: r.err.replace(/^\d+ (warnings?|errors?)( and \d+ errors?)? generated\.\n/gm, ''),
    file: r.failed && r.failed !== 'link' ? r.failed : null,
    link: r.failed === 'link',
    path,
  };
}

const hooks = (p, x, inst) =>
  put(p, `${inst}/share/${x.name}/package.bash`, `# Adds ${x.name} to AMENT_PREFIX_PATH and PYTHONPATH.\n`);

function writeSetup(p, dir) {
  if (!dir) return;
  p.fs.write(
    `${dir}/install/setup.bash`,
    '# generated from colcon_bash/shell/template/prefix_chain.bash.em\n# Sources the underlay in /opt/ros/lyrical, then this workspace.\n',
  );
  p.fs.write(
    `${dir}/install/local_setup.bash`,
    '# generated from colcon_bash/shell/template/prefix.bash.em\n# Sources only this workspace.\n',
  );
}

async function testOne(p, x, o = {}) {
  if (!p.fs.isDir(`${p.cwd}/install/${x.name}`))
    return { fail: `Package '${x.name}' has not been built yet. Run colcon build first.` };
  if (!PYTHON.has(x.type)) return gtests(p, x, o);
  // colcon takes pytest only if setup.py asks for it. Otherwise it is unittest, which finds no such tests.
  const setup = p.fs.isFile(`${x.path}/setup.py`) ? p.fs.read(`${x.path}/setup.py`) : '';
  if (!/(tests_require|extras_require)[^)]*pytest/.test(setup))
    return {
      fail: `\n${'-'.repeat(70)}\nRan 0 tests in 0.000s\n\nNO TESTS RAN`,
      code: 5,
    };
  const files = p.fs.isDir(`${x.path}/test`)
    ? p.fs.ls(`${x.path}/test`).filter((f) => /^test_.*\.py$/.test(f))
    : [];
  if (!files.length) {
    p.sys.testResults = { ...p.sys.testResults, [x.name]: [] };
    return {};
  }
  const r = await p.wait(
    p.sys.py.test(
      x.path,
      files.map((f) => `test/${f}`),
      p,
    ),
  );
  // -k WORD takes only the tests with this word in the name of the file or of the function.
  const word = o.pytest?.[o.pytest.indexOf('-k') + 1];
  if (o.pytest?.includes('-k') && word) r.tests = r.tests.filter((t) => t.name.includes(word));
  const file = `build/${x.name}/pytest.xml`;
  r.tests.forEach((t) => {
    t.file = file;
  });
  report(p, file, 'pytest', r.tests);
  p.sys.testResults = { ...p.sys.testResults, [x.name]: r.tests };
  const bad = r.tests.filter((t) => t.outcome !== 'passed' && t.outcome !== 'skipped');
  return bad.length
    ? {
        testFail: true,
        stderr: `\n${bad.map((t) => `=================================== ${t.outcome === 'error' ? 'ERRORS' : 'FAILURES'} ===================================\n${t.name}\n${t.text}`).join('\n')}\n${r.tests.length - bad.length} passed, ${bad.length} failed`,
      }
    : {};
}

// The files that `colcon test` leaves behind, for test-result and other tools.
const xesc = (t) =>
  String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function report(p, file, suite, tests) {
  const n = (k) => tests.filter((t) => t.outcome === k).length;
  put(
    p,
    `${p.cwd}/${file}`,
    `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites tests="${tests.length}" failures="${n('failed')}" errors="${n('error')}">\n  <testsuite name="${suite}" tests="${tests.length}" failures="${n('failed')}" errors="${n('error')}" skipped="${n('skipped')}">\n${tests.map((t) => `    <testcase name="${xesc(t.name)}"${t.outcome === 'passed' ? '/>' : `>\n      <${t.outcome === 'skipped' ? 'skipped' : t.outcome === 'error' ? 'error' : 'failure'}>${xesc(t.text || '')}</${t.outcome === 'skipped' ? 'skipped' : t.outcome === 'error' ? 'error' : 'failure'}>\n    </testcase>`}`).join('\n')}\n  </testsuite>\n</testsuites>\n`,
  );
}

async function gtests(p, x, o = {}) {
  // -R PATTERN takes only the tests whose name fits.
  const only = o.ctest?.includes('-R') && o.ctest[o.ctest.indexOf('-R') + 1];
  const list = (p.sys.cmakeTests?.get(x.name) || []).filter(([n]) => !only || new RegExp(only).test(n));
  const tests = [];
  let text = '';
  for (const [name, path] of list) {
    let out = '';
    const from = tests.length;
    const q = new Proc(p.sys, {
      argv: [name],
      env: p.env,
      cwd: `${p.cwd}/build/${x.name}`,
      tty: null,
      fs: p.fs,
      host: p.host,
      out: (s) => {
        out += s;
      },
    });
    const code = await p.wait(runProgram(p.sys, p.sys.native(p.fs.node(path)), q));
    const seen = [...out.matchAll(/^\[\s+(OK|FAILED)\s+\] (\S+) \(\d+ ms\)$/gm)];
    for (const m of seen) {
      const t = out
        .slice(out.indexOf(`[ RUN      ] ${m[2]}\n`))
        .split('\n')
        .slice(1);
      tests.push({
        name: `${name}.${m[2]}`,
        outcome: m[1] === 'OK' ? 'passed' : 'failed',
        text: t
          .slice(
            0,
            t.findIndex((l) => /^\[\s+(OK|FAILED)/.test(l)),
          )
          .join('\n'),
      });
    }
    if (code && !seen.some((m) => m[1] === 'FAILED'))
      tests.push({
        name,
        outcome: 'error',
        text: out.slice(-600) || `the test program ended with code ${code}`,
      });
    if (code) text += out;
    const own = tests.slice(from);
    const file = `build/${x.name}/test_results/${x.name}/${name}.gtest.xml`;
    own.forEach((t) => {
      t.file = file;
    });
    report(p, file, name, own);
  }
  p.sys.testResults = { ...p.sys.testResults, [x.name]: tests };
  return tests.some((t) => t.outcome !== 'passed')
    ? { testFail: true, stderr: `Errors while running CTest\n${text}` }
    : {};
}

function testResult(p, o) {
  // Only what is still on disk counts: without build/ there are no results.
  const files = new Map();
  for (const [name, ts] of Object.entries(p.sys.testResults || {}))
    for (const t of ts)
      if (p.fs.isFile(`${p.cwd}/${t.file}`)) {
        if (!files.has(t.file)) files.set(t.file, { name, ts: [] });
        files.get(t.file).ts.push(t);
      }
  const say = (ts) => {
    const c = (k) => ts.filter((t) => t.outcome === k).length;
    const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return [
      c('error') + c('failed'),
      `${s(ts.length, 'test')}, ${s(c('error'), 'error')}, ${s(c('failed'), 'failure')}, ${c('skipped')} skipped`,
    ];
  };
  let shown = 0;
  for (const [file, { name, ts }] of [...files].sort((a, b) => cmp(a[0], b[0]))) {
    const [bad, text] = say(ts);
    if (!bad && !o.all) continue;
    shown++;
    p.line(`${file}: ${text}`);
    if (o.verbose)
      for (const t of ts.filter((y) => y.outcome === 'failed' || y.outcome === 'error'))
        p.line(`- ${name}.${t.name}\n  <<< failure message\n${t.text.replace(/^/gm, '    ')}\n  >>>`);
  }
  const [bad, text] = say([...files.values()].flatMap((f) => f.ts));
  p.line(`${shown ? '\n' : ''}Summary: ${text}`);
  return bad ? 1 : 0;
}
