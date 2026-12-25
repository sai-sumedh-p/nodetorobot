// node tools/official-msgs.mjs DIR   Writes site/js/engine/msgdefs.js from the
// official definitions. DIR holds unpacked copies of ros2/common_interfaces,
// rcl_interfaces, example_interfaces, unique_identifier_msgs, geometry2,
// ros/ros_tutorials, ros-controls/control_msgs and ros2_control,
// ros-navigation/navigation2 and moveit/moveit_msgs, in folders of any name.
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';

const KEEP = [
  'builtin_interfaces',
  'std_msgs',
  'geometry_msgs',
  'sensor_msgs',
  'nav_msgs',
  'std_srvs',
  'shape_msgs',
  'trajectory_msgs',
  'visualization_msgs',
  'diagnostic_msgs',
  'unique_identifier_msgs',
  'action_msgs',
  'rcl_interfaces',
  'lifecycle_msgs',
  'composition_interfaces',
  'rosgraph_msgs',
  'service_msgs',
  'example_interfaces',
  'tf2_msgs',
  'turtlesim_msgs',
  'control_msgs',
  'controller_manager_msgs',
  'nav2_msgs',
  'moveit_msgs',
];
// Two small packages that moveit_msgs needs.
const EXTRA = {
  'octomap_msgs/msg/Octomap':
    '# A 3D map in binary format, as Octree\nstd_msgs/Header header\n\n# Flag to denote a binary (only free/occupied) or full occupancy octree (.bt/.ot file)\nbool binary\n\n# Class id of the contained octree\nstring id\n\n# Resolution (in m) of the smallest octree nodes\nfloat64 resolution\n\n# binary serialization of octree, use conversions.h to read and write octrees\nint8[] data',
  'octomap_msgs/msg/OctomapWithPose':
    '# A 3D map in binary format, as Octree\nstd_msgs/Header header\n\n# The pose of the octree with respect to the header frame\ngeometry_msgs/Pose origin\n\n# The actual octree msg\noctomap_msgs/Octomap octomap',
  'object_recognition_msgs/msg/ObjectType':
    '# The type of the object, as used in object recognition\n# The key that is used to identify the found object in the object db.\nstring key\n\n# The db parameters stored as a JSON/compressed YAML string.\nstring db',
};
const found = new Map(Object.entries(EXTRA));
const pkgOf = new Map();
const owner = (dir) => {
  for (let d = dir; dirname(d) !== d; d = dirname(d)) {
    if (pkgOf.has(d)) return pkgOf.get(d);
    const f = join(d, 'package.xml');
    if (existsSync(f)) {
      const n = /<name>\s*([\w-]+)\s*<\/name>/.exec(readFileSync(f, 'utf8'))?.[1];
      pkgOf.set(d, n);
      return n;
    }
  }
  return null;
};
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    if (f === '.git' || f === 'test') continue;
    const p = join(dir, f);
    if (statSync(p).isDirectory()) {
      walk(p);
      continue;
    }
    const m = /^(\w+)\.(msg|srv|action)$/.exec(f);
    if (!m || basename(dir) !== m[2]) continue;
    const pkg = owner(dir);
    if (KEEP.includes(pkg))
      found.set(
        `${pkg}/${m[2]}/${m[1]}`,
        readFileSync(p, 'utf8')
          .replace(/\r/g, '')
          .replace(/[ \t]+$/gm, '')
          .trim(),
      );
  }
};
walk(process.argv[2]);
// Leave out types that need a package we do not ship.
const PRIM = /^(bool|byte|char|u?int(8|16|32|64)|float(32|64)|w?string)\b/;
const uses = (full, text) =>
  text
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter((l) => l && l !== '---' && !PRIM.test(l))
    .map((l) => {
      const t = l.split(/[\s[<]/)[0];
      const p = t.split('/');
      return p.length === 1 ? `${full.split('/')[0]}/msg/${p[0]}` : `${p[0]}/msg/${p.at(-1)}`;
    });
for (let again = true; again;) {
  again = false;
  for (const [k, v] of found) {
    const miss = uses(k, v).filter((u) => !found.has(u));
    if (miss.length) {
      console.log(`left out ${k}: needs ${miss.join(', ')}`);
      found.delete(k);
      again = true;
    }
  }
}
const order = (k) => {
  const i = KEEP.indexOf(k.split('/')[0]);
  return `${String(i < 0 ? 99 : i).padStart(2, '0')}${k}`;
};
const keys = [...found.keys()].sort((a, b) => (order(a) < order(b) ? -1 : 1));
const old = readFileSync('site/js/engine/msgdefs.js', 'utf8');
const tail = old.slice(old.indexOf('// Hashes that are public'));
const body = keys
  .map((k) => `== ${k}\n${found.get(k)}`)
  .join('\n')
  .replace(/\\/g, '\\\\')
  .replace(/`/g, '\\`')
  .replace(/\$\{/g, '\\${');
writeFileSync(
  'site/js/engine/msgdefs.js',
  `// Interface definitions, word for word from the official ROS 2 packages.\n// Written by tools/official-msgs.mjs. Licences: see vendor/LICENSES.txt.\nexport const DEFS = \`\n${body}\n\`;\n\n${tail}`,
);
console.log(`${keys.length} definitions, ${(body.length / 1024).toFixed(0)} KB`);
