// node tests/sandbox.mjs [From|Gazebo|rest]   Runs every recipe of the sandbox on a fresh
// computer, and "git clone" against a pretend GitHub.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lab, pythonHost } from './lab.mjs';
import { attachCpp } from './cpphost.mjs';
import { settle } from '../site/js/engine/sched.js';
import { strip } from '../site/js/engine/shell.js';
import { loadMujoco } from '../site/js/sim/physics.js';
import sandbox from '../site/js/content/sandbox.js';

// Node 24 needs a flag for C++ programs.
if (!process.execArgv.includes('--experimental-wasm-jspi') && typeof WebAssembly.Suspending !== 'function')
  process.exit(
    spawnSync(
      process.execPath,
      ['--experimental-wasm-jspi', fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: 'inherit' },
    ).status ?? 1,
  );
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n${more}` : ''}`);
};
// ---- a small GitHub ----
const FILES = {
  'README.md': '# examples\n',
  'rclpy/pub/package.xml':
    '<?xml version="1.0"?>\n<package format="3">\n  <name>examples_rclpy_minimal_publisher</name>\n  <version>0.23.0</version>\n  <description>Examples</description>\n  <maintainer email="a@example.com">A</maintainer>\n  <license>Apache License 2.0</license>\n  <exec_depend>rclpy</exec_depend>\n  <exec_depend>std_msgs</exec_depend>\n  <export><build_type>ament_python</build_type></export>\n</package>\n',
  'rclpy/pub/setup.cfg':
    '[develop]\nscript_dir=$base/lib/examples_rclpy_minimal_publisher\n[install]\ninstall_scripts=$base/lib/examples_rclpy_minimal_publisher\n',
  'rclpy/pub/setup.py':
    "from setuptools import setup\n\npackage_name = 'examples_rclpy_minimal_publisher'\n\nsetup(\n    name=package_name,\n    version='0.23.0',\n    packages=[package_name],\n    data_files=[\n        ('share/ament_index/resource_index/packages', ['resource/' + package_name]),\n        ('share/' + package_name, ['package.xml']),\n    ],\n    install_requires=['setuptools'],\n    zip_safe=True,\n    entry_points={\n        'console_scripts': [\n            'publisher_member_function = examples_rclpy_minimal_publisher.publisher_member_function:main',\n        ],\n    },\n)\n",
  'rclpy/pub/resource/examples_rclpy_minimal_publisher': '',
  'rclpy/pub/examples_rclpy_minimal_publisher/__init__.py': '',
  'rclpy/pub/examples_rclpy_minimal_publisher/publisher_member_function.py':
    "import rclpy\nfrom rclpy.node import Node\nfrom std_msgs.msg import String\n\n\nclass MinimalPublisher(Node):\n    def __init__(self):\n        super().__init__('minimal_publisher')\n        self.publisher_ = self.create_publisher(String, 'topic', 10)\n        self.timer = self.create_timer(0.5, self.timer_callback)\n        self.i = 0\n\n    def timer_callback(self):\n        msg = String()\n        msg.data = 'Hello World: %d' % self.i\n        self.publisher_.publish(msg)\n        self.get_logger().info('Publishing: \"%s\"' % msg.data)\n        self.i += 1\n\n\ndef main(args=None):\n    rclpy.init(args=args)\n    rclpy.spin(MinimalPublisher())\n",
  'start.sh': '#!/bin/bash\necho hi\n',
  'logo.png': 'x',
  'meshes/box.stl':
    'solid b\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid b\n',
};
let asked = 0;
let limit = false;
const answer = (code, x, text) => ({
  ok: code < 400,
  status: code,
  json: async () => x,
  text: async () => text ?? JSON.stringify(x),
  arrayBuffer: async () => new TextEncoder().encode(text ?? '').buffer,
});
const real = globalThis.fetch;
globalThis.fetch = async (u) => {
  const s = String(u);
  if (!/github/.test(s)) return real(u);
  asked++;
  if (limit) return answer(403, {});
  const m = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)(.*)$/.exec(s);
  if (m) {
    if (m[1] !== 'ros2/examples') return answer(404, {});
    if (!m[2]) return answer(200, { default_branch: 'rolling' });
    if (m[2].startsWith('/commits/'))
      return m[2] === '/commits/rolling'
        ? answer(200, {
            sha: 'abc',
            commit: {
              message: '0.23.0\n',
              tree: { sha: 't1' },
              author: { name: 'Bot', email: 'b@example.com', date: '2026-10-01T10:00:00Z' },
            },
          })
        : answer(422, {});
    return answer(200, {
      truncated: false,
      tree: [
        ...Object.entries(FILES).map(([path, t]) => ({
          path,
          type: 'blob',
          mode: path.endsWith('.sh') ? '100755' : '100644',
          size: t.length,
        })),
        { path: 'rclpy', type: 'tree' },
      ],
    });
  }
  const r = /^https:\/\/raw\.githubusercontent\.com\/ros2\/examples\/abc\/(.*)$/.exec(s);
  return r && r[1] in FILES ? answer(200, null, FILES[decodeURIComponent(r[1])]) : answer(404, {});
};
const slow = async (l, t, ms) => {
  const t0 = performance.now();
  while (t.busy && performance.now() - t0 < ms) {
    await l.wait(40);
    await settle(4);
    await new Promise((r) => {
      setTimeout(r, 1);
    });
  }
};

const g = new Lab();
const t = await g.term({ cols: 160 });
const say = async (c) => {
  t.submit(c);
  await g.wait(20);
  await slow(g, t, 5000);
  return strip(t.log.at(-1).out);
};
const one = await say('git clone https://github.com/ros2/examples.git');
check(
  'git clone fetches a project',
  /Cloning into 'examples'/.test(one) && /branch rolling/.test(one) && /1 pictures/.test(one),
  one,
);
check(
  'and it is a clean repository on the right branch',
  /On branch rolling[\s\S]*up to date with 'origin\/rolling'[\s\S]*working tree clean/.test(
    await say('cd examples && git status'),
  ),
);
check('scripts can be run', (await say('./start.sh')).trim() === 'hi');
const box = [...(g.sys.meshes || [])].find(([k]) => /^examples\/.*box\.stl$/.test(k))?.[1];
check(
  'shapes come when the 3D view needs them',
  typeof box?.load === 'function' && (await box.load()).length === 9,
);
check('changes are seen', /modified: +README\.md/.test(await say('echo more >> README.md; git status')));
check(
  'an unknown project is explained',
  /repository 'https:\/\/github\.com\/a\/b' not found/.test(
    await say('cd ~; git clone https://github.com/a/b'),
  ),
);
check(
  'an unknown branch is explained',
  /Remote branch nope not found/.test(await say('git clone -b nope https://github.com/ros2/examples ex2')),
);
limit = true;
check(
  'the limit of GitHub is explained',
  /60 requests per hour/.test(await say('git clone https://github.com/ros2/examples ex3')),
);
limit = false;
const n = asked;
check(
  'other servers are not asked',
  /not found/.test(await say('git clone https://gitlab.com/a/b ex4')) && asked === n,
);

// ---- the recipes ----
await loadMujoco();
await (await pythonHost()).py.loadPackage('numpy');
const WANT = {
  Turtles: /Reading from keyboard/,
  'Draw a map': /Map saved successfully/,
  Navigate: /Managed nodes are active/,
  'An arm with MoveIt 2': /You can start planning now/,
  "Kit's small arm": /SUCCEEDED/,
  'A robot on two wheels': /publishing #/,
  'A package in Python': /Hi from my_package/,
  'A package in C++': /hello world my_cpp_package package/,
  'A project from GitHub': /Hello World: 1/,
  NumPy: /\[\[ 0\.6 -0\.2\]/,
  'Record and look at it later': /Messages: +\d+/,
  'Two robots that do not hear each other': /Publishing/,
  'Show me the frames of an arm': /Translation/,
  'Without a map': /Arrived at \(6\.\d+, 2\.\d+\)/,
  'Without a map, in Gazebo': /Arrived at \(6\.\d+, 2\.\d+\)/,
  'Kit draws the map by itself (SLAM)': /The map is ready[^]*Map saved successfully/,
  'Kit draws the map by itself (SLAM), in Gazebo': /The map is ready[^]*Map saved successfully/,
  'With a map (Nav2)': /Arrived at B[^]*Arrived at A/,
  'With a map (Nav2), in Gazebo': /Arrived at B[^]*Arrived at A/,
};
// Where a step says "or", the recipe is done twice: once without that step, and once with it instead.
const both = (r) => {
  const k = r.cmds.findIndex((c) => c.or);
  if (k < 0) return [r];
  return [
    { ...r, cmds: r.cmds.filter((c) => !c.or) },
    { ...r, t: `${r.t}, in Gazebo`, cmds: r.cmds.filter((_, i) => i !== k - 1) },
  ];
};
const only = process.argv[2];
for (const r of sandbox.groups
  .filter((g) => !only || (only === 'rest' ? !/^From A|^Gazebo/.test(g.t) : g.t.startsWith(only)))
  .flatMap((x) => x.recipes)
  .flatMap(both)) {
  const l = await Lab.withPython();
  if (/C\+\+/.test(r.t)) attachCpp(l.sys);
  const terms = [];
  const term = async (i) => {
    while (terms.length < i) terms.push(await l.term({ cols: 160 }));
    return terms[i - 1];
  };
  for (const c of r.cmds) {
    for (const dep of sandbox.missingSteps(c, l.sys, terms)) {
      (await term(dep.t)).submit(dep.c);
      await l.wait(1500);
    }
    const missing = sandbox.missingSteps(c, l.sys, terms);
    check('ready for ' + c.c.slice(0, 48), missing.length === 0, missing.map((x) => x.label).join(', '));
    const x = await term(c.t);
    if (x.busy) {
      x.interrupt();
      await l.wait(500);
    }
    x.submit(c.c);
    await l.wait(100);
    await slow(l, x, /colcon|git clone|a_to_b\/\w+\.py/.test(c.c) ? 90000 : 900);
    await l.wait(1500);
  }
  const all = terms.map((x) => x.log.map((e) => `$ ${e.line}\n${strip(e.out)}`).join('\n')).join('\n');
  const wrong = /not found|Traceback|internal error|unrecognized|\[ERROR\]/.exec(all);
  check(
    `recipe: ${r.t}`,
    !wrong && (!WANT[r.t] || WANT[r.t].test(all)) && !l.faults.length,
    `${wrong ? wrong[0] : 'something is missing'}\n${all.slice(-900)}\n${l.faults[0]?.stack || ''}`,
  );
  for (const x of terms) x.hangup();
}
console.log(bad ? `${bad} problems` : 'The sandbox works');
process.exit(bad ? 1 : 0);
