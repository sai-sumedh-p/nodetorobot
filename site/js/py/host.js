/** Finds the import of a module in a program, also after a comma or a semicolon. */
export const imports = (name) =>
  new RegExp(`(?:^|;)[ \\t]*(?:from[ \\t]+${name}\\b|import[ \\t]+(?:[\\w. \\t]+,[ \\t]*)*${name}\\b)`, 'm');

// Runs inside the worker (or directly in Node for tests): starts CPython,
// installs the ROS modules and passes messages in and operations out.
export async function createHost({
  loadPyodide,
  indexURL,
  shim,
  speed = 1,
  onStage = () => {},
  wheel = null,
}) {
  onStage('runtime');
  const py = await loadPyodide({ indexURL, convertNullToNone: true, stdout: () => {}, stderr: () => {} });
  onStage('modules');
  const parts = shim.split(/^#=== (.+)$/m);
  for (let i = 1; i < parts.length; i += 2) {
    const path = `/lib/n2r/${parts[i].trim()}`;
    py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    py.FS.writeFile(path, parts[i + 1]);
  }
  py.FS.mkdirTree('/home/kit');
  py.FS.mkdirTree('/tmp');
  py.runPython(
    `import sys\nsys.path.insert(0, '/lib/n2r')\nsys.dont_write_bytecode = True\nimport n2r_rt\nn2r_rt.speed = ${speed}`,
  );
  const rt = py.pyimport('n2r_rt');
  const plain = { dict_converter: Object.fromEntries, create_pyproxies: false };
  const has = new Set();

  return {
    py,
    version: py.runPython('sys.version.split()[0]'),
    // numpy is optional: if its wheel lies next to Python, it is loaded the
    // first time a program imports it. See README.md for how to add it.
    async prepare(m) {
      const src = `${m.code || ''}${m.source || ''}`;
      if (has.has('numpy') || !wheel || !imports('numpy').test(src)) return;
      has.add('numpy');
      if (await wheel('numpy')) await py.loadPackage('numpy');
    },
    handle(m, now) {
      const arg = py.toPy(m);
      const res = rt.dispatch(arg, now);
      const ops = res.toJs(plain);
      res.destroy();
      arg.destroy?.();
      return ops;
    },
    special(m) {
      const arg = py.toPy(m);
      const res = rt.special(arg);
      const out = res.toJs(plain);
      res.destroy();
      arg.destroy?.();
      return out;
    },
    setSpeed(s) {
      rt.speed = s;
    },
  };
}
