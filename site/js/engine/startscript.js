// The small script that `ros2 run` starts for a Python program. For each line in console_scripts,
// setuptools writes one, and the line itself goes into entry_points.txt beside the package.
import { PYVER } from './machine.js';

const dist = (pkg) => pkg.replace(/_/g, '-');
/** version: null for a package that is only linked (--symlink-install). */
export const startScript = (pkg, version, name) => {
  const spec = version === null ? dist(pkg) : `${dist(pkg)}==${version}`;
  return `#!/usr/bin/python3
# EASY-INSTALL-ENTRY-SCRIPT: '${spec}','console_scripts','${name}'
import re
import sys

# for compatibility with easy_install; see #2198
__requires__ = '${spec}'

try:
    from importlib.metadata import distribution
except ImportError:
    try:
        from importlib_metadata import distribution
    except ImportError:
        from pkg_resources import load_entry_point


def importlib_load_entry_point(spec, group, name):
    dist_name, _, _ = spec.partition('==')
    matches = (
        entry_point
        for entry_point in distribution(dist_name).entry_points
        if entry_point.group == group and entry_point.name == name
    )
    return next(matches).load()


globals().setdefault('load_entry_point', importlib_load_entry_point)


if __name__ == '__main__':
    sys.argv[0] = re.sub(r'(-script\\.pyw?|\\.exe)?$', '', sys.argv[0])
    sys.exit(load_entry_point('${spec}', 'console_scripts', '${name}')())
`;
};
/** The folder with the facts about a package, and the files in it. entries: [[command, 'package.file:function']] */
export function eggInfo(pkg, version, entries, linked = false) {
  const dir = linked ? `${pkg}.egg-info` : `${pkg}-${version}-${PYVER.replace('python', 'py')}.egg-info`;
  return {
    [`${dir}/PKG-INFO`]: `Metadata-Version: 2.4\nName: ${dist(pkg)}\nVersion: ${version}\n`,
    [`${dir}/entry_points.txt`]: `[console_scripts]\n${entries.map(([n, to]) => `${n} = ${to}\n`).join('')}`,
    [`${dir}/top_level.txt`]: `${pkg}\n`,
    [`${dir}/zip-safe`]: '\n',
  };
}
/**
 * What `colcon build --symlink-install` leaves for a Python package. The files stay in src, and
 * build/PACKAGE leads to them. Python finds that folder only in a terminal that sources the workspace
 * afterwards, because a hook adds it to PYTHONPATH. link(from, to) and put(file, text, exec) write.
 */
export function linkedPackage({ base, src, pkg, version, entries, packages, scripts, link, put }) {
  const inst = `${base}/install/${pkg}`;
  const build = `${base}/build/${pkg}`;
  for (const n of packages) link(`${src}/${n}`, `${build}/${n}`);
  for (const f of ['setup.py', 'setup.cfg', 'package.xml', 'resource']) link(`${src}/${f}`, `${build}/${f}`);
  for (const [f, t] of Object.entries(eggInfo(pkg, version, entries, true))) put(`${build}/${f}`, t);
  put(`${inst}/lib/${PYVER}/site-packages/${dist(pkg)}.egg-link`, `${build}\n.`);
  put(
    `${inst}/share/${pkg}/hook/pythonpath_develop.sh`,
    `# generated from colcon_core/shell/template/hook_prepend_value.sh.em\n\n_colcon_prepend_unique_value PYTHONPATH "${build}"\n`,
  );
  for (const [n] of entries) put(`${inst}/${scripts}/${n}`, startScript(pkg, null, n), true);
}
/** The folder that this hook adds, or null. */
export function developPath(fs, prefix, pkg) {
  const f = `${prefix}/share/${pkg}/hook/pythonpath_develop.sh`;
  return fs.isFile(f) ? /PYTHONPATH "([^"]+)"/.exec(fs.read(f))?.[1] : null;
}
/** What Python says when a start script finds no facts about its package. */
export const notFound = (path, spec, name) => {
  const call = `load_entry_point('${spec}', 'console_scripts', '${name}')`;
  const lib = '/usr/lib/python3.14/importlib/metadata/__init__.py';
  return `Traceback (most recent call last):
  File "${lib}", line 407, in from_name
    return next(iter(cls.discover(name=name)))
StopIteration

During handling of the above exception, another exception occurred:

Traceback (most recent call last):
  File "${path}", line 33, in <module>
    sys.exit(${call}())
             ${'~'.repeat(16)}${'^'.repeat(call.length - 16)}
  File "${path}", line 22, in importlib_load_entry_point
    for entry_point in distribution(dist_name).entry_points
                       ~~~~~~~~~~~~^^^^^^^^^^^
  File "${lib}", line 960, in distribution
    return Distribution.from_name(distribution_name)
           ~~~~~~~~~~~~~~~~~~~~~~^^^^^^^^^^^^^^^^^^^
  File "${lib}", line 409, in from_name
    raise PackageNotFoundError(name)
importlib.metadata.PackageNotFoundError: No package metadata was found for ${spec.split('==')[0]}
`;
};
/**
 * Which program a start script starts: { spec, name, module, attr }. Without a module if the facts
 * about its package are nowhere in `paths`. null for any other file.
 */
export function startOf(fs, text, paths) {
  const m = /^# EASY-INSTALL-ENTRY-SCRIPT: '([^']+)','console_scripts','([^']+)'$/m.exec(text);
  if (!m) return null;
  const pkg = m[1].split('==')[0].replace(/-/g, '_');
  const facts = new RegExp(`^${pkg}(-[\\w.-]+)?\\.egg-info$`);
  for (const d of paths) {
    if (!fs.isDir(d)) continue;
    for (const f of fs.ls(d)) {
      const file = `${d}/${f}/entry_points.txt`;
      if (!facts.test(f) || !fs.isFile(file)) continue;
      for (const l of fs.read(file).split('\n')) {
        const e = /^([\w.-]+)\s*=\s*([\w.]+)\s*:\s*([\w.]+)/.exec(l);
        if (e?.[1] === m[2]) return { spec: m[1], name: m[2], module: e[2], attr: e[3] };
      }
    }
  }
  return { spec: m[1], name: m[2] };
}
