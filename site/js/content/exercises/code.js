// The solutions of the exercises: Python programs and packages, written as a careful person would.

/** Numbers for Python: a parameter with the value 2 would be a whole number, 2.0 is not. */
export const F = (n) => (Number.isInteger(n) ? `${n}.0` : String(n));
/** tip_guard becomes TipGuard. */
export const cls = (name) =>
  name
    .split('_')
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join('');
const STANDARD = /^(import (math|sys|time)|from (functools|collections) )/;

/** A program with one node. imports: whole lines. methods: [head, lines] in their order. */
export function program({ name, imports = [], init = [], methods = [], main = null, top = '' }) {
  const all = [...new Set([...imports, 'import rclpy', 'from rclpy.node import Node'])];
  const std = all.filter((l) => STANDARD.test(l)).sort();
  const ros = all.filter((l) => !STANDARD.test(l));
  // "import x" first, then "from x import y", each in the order of the alphabet: the style of ROS.
  const sorted = [
    ...ros.filter((l) => l.startsWith('import ')).sort(),
    ...ros
      .filter((l) => l.startsWith('from '))
      .sort((a, b) => a.split(' ')[1].localeCompare(b.split(' ')[1])),
  ];
  const body = (l) => l.map((x) => (x ? `        ${x}` : '')).join('\n');
  return `${std.length ? `${std.join('\n')}\n\n` : ''}${sorted.join('\n')}
${top ? `\n${top}\n` : ''}

class ${cls(name)}(Node):
    def __init__(self):
        super().__init__('${name}')
${body(init)}
${methods.map(([head, l]) => `\n    def ${head}:\n${body(l)}\n`).join('')}

${main || `def main():\n    rclpy.init()\n    rclpy.spin(${cls(name)}())`}


if __name__ == '__main__':
    main()
`;
}
/** Lines of setup.py for these programs. */
export const entries = (pkg, exes) => exes.map((e) => `            '${e} = ${pkg}.${e}:main',\n`).join('');

/** The three files of a package with types of its own. files: { 'msg/State.msg': text }. */
export function interfaces(name, files, deps = []) {
  return {
    ...files,
    'CMakeLists.txt': `cmake_minimum_required(VERSION 3.20)
project(${name})

find_package(ament_cmake REQUIRED)
${deps.map((d) => `find_package(${d} REQUIRED)\n`).join('')}find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(\${PROJECT_NAME}
${Object.keys(files)
  .map((f) => `  "${f}"\n`)
  .join('')}${deps.length ? `  DEPENDENCIES ${deps.join(' ')}\n` : ''})

ament_package()
`,
    'package.xml': `<?xml version="1.0"?>
<package format="3">
  <name>${name}</name>
  <version>0.0.0</version>
  <description>Types of our own</description>
  <maintainer email="kit@todo.todo">kit</maintainer>
  <license>Apache-2.0</license>

  <buildtool_depend>ament_cmake</buildtool_depend>
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
${deps.map((d) => `  <depend>${d}</depend>\n`).join('')}  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>

  <export>
    <build_type>ament_cmake</build_type>
  </export>
</package>
`,
  };
}
