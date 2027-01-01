// node tests/real/gazebo.mjs FOLDER   Writes the package kit_gazebo of the site as ordinary files, for gazebo.py.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { check, example, programOf, textOf } from '../../site/js/labs/blocks.js';
import { startOf } from '../../site/js/labs/blockswork.js';
import { DRAW_MAP, GO_TO_POINT, NAV2_A_TO_B } from '../../site/js/sim/navprograms.js';
import { BRIDGE, GZ_WORLDS, KIT_WORLDS, KIT_XACRO, SIM_LAUNCH } from '../../site/js/sim/gz/files.js';

const files = {
  'config/bridge.yaml': BRIDGE,
  'urdf/kit.urdf.xacro': KIT_XACRO,
  'launch/sim.launch.py': SIM_LAUNCH,
  'package.xml': `<?xml version="1.0"?>
<package format="3">
  <name>kit_gazebo</name><version>1.0.0</version><description>Kit in Gazebo</description>
  <maintainer email="nobody@example.com">nobody</maintainer><license>MIT</license>
  <buildtool_depend>ament_cmake</buildtool_depend>
  <export><build_type>ament_cmake</build_type></export>
</package>
`,
  'CMakeLists.txt': `cmake_minimum_required(VERSION 3.20)
project(kit_gazebo)
find_package(ament_cmake REQUIRED)
install(DIRECTORY config urdf launch worlds examples DESTINATION share/\${PROJECT_NAME})
ament_package()
`,
};
for (const [f, t] of Object.entries({ ...GZ_WORLDS, ...KIT_WORLDS })) files[`worlds/${f}`] = t;
// Programs that have to work with the real physics, too: three of the samples, and two from the block editor.
Object.assign(files, {
  'examples/go_to_point.py': GO_TO_POINT,
  'examples/draw_map.py': DRAW_MAP,
  'examples/nav2_a_to_b.py': NAV2_A_TO_B,
  'examples/blocks_flag.py': textOf(programOf(check(example('flag')).chain, 'py')),
  'examples/blocks_around.py': textOf(programOf(check(example('around')).chain, 'nodes')),
  'examples/yard.txt': startOf('yard', true),
});
for (const [f, t] of Object.entries(files)) {
  const path = `${process.argv[2]}/src/kit_gazebo/${f}`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, t);
}
console.log(`${Object.keys(files).length} files`);
