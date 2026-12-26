// Mistakes in .msg, .srv and .action files, and in the package around them.
// tests/data/rosidl.json has the answers of the real rosidl_adapter (branch lyrical, Python 3.14).
// node tests/messages.mjs
import { readFileSync } from 'node:fs';
import { decodeAll } from '../site/js/content/errors.js';
import { interfaces } from '../site/js/content/exercises/code.js';
import { mistake } from '../site/js/engine/rosidl.js';
import { Lab } from './lab.mjs';

let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${name}  ${more}`);
};

const HOME = '/opt/ros/lyrical/lib/python3.14/site-packages/rosidl_adapter';
for (const [file, text, real] of JSON.parse(readFileSync(new URL('data/rosidl.json', import.meta.url)))) {
  const ours = mistake('depot_interfaces', file, text).replaceAll(HOME, '@');
  const a = ours.split('\n');
  const i = real.split('\n').findIndex((l, k) => l !== a[k]);
  check(`${file} ${JSON.stringify(text)}`, ours === real, `line ${i + 1}: ${a[i]}`);
}
check(
  'a good file',
  mistake('p', 'msg/A.msg', '# hi\nstring<=5 name "Kit" # x\nint32[<=3] list [1, 2]\nuint8 RED=0x1F\n') ===
    '',
);

// The helper names each mistake, also when the terminal has broken the lines.
const GOOD = interfaces('depot_interfaces', { 'msg/Crate.msg': 'string name\ngeometry_msgs/Point at\n' }, [
  'geometry_msgs',
]);
const M = 'msg/Crate.msg';
const C = 'CMakeLists.txt';
const CASES = {
  'msg-three-parts': [M, 'geometry_msgs/Point', 'geometry_msgs/msg/Point'],
  'msg-bad-type': [M, 'string', 'string_'],
  'msg-bad-field': [M, 'name', 'robotName'],
  'msg-one-word': [M, 'string name', 'string'],
  'msg-constant': [M, 'string name', 'uint8 red=1'],
  'msg-value': [M, 'string name', 'uint8 count 300'],
  'msg-twice': [M, 'string name', 'string at'],
  'msg-list': [M, 'string name', 'string[n] name'],
  'msg-unknown': [M, 'geometry_msgs/Point', 'geometry_msgs/Pointt'],
  'msg-dependency': [C, / *DEPENDENCIES.*\n/, ''],
  'iface-file': [C, 'Crate.msg', 'Crates.msg'],
  'iface-find': [C, /find_package\(geometry_msgs.*\n/, ''],
  'iface-generators': [C, /find_package\(rosidl.*\n/, ''],
  'iface-after': [C, 'rosidl_generate_interfaces', 'ament_package()\nrosidl_generate_interfaces'],
  'iface-group': ['package.xml', /.*member_of_group.*\n/, ''],
};
for (const [id, [file, a, b]] of Object.entries(CASES)) {
  const L = new Lab();
  for (const [f, t] of Object.entries(GOOD)) {
    const at = `/home/kit/w/src/depot_interfaces/${f}`;
    L.sys.fs.mkdir(at.replace(/\/[^/]*$/, ''), { parents: true });
    L.sys.fs.write(at, f === file ? t.replace(a, b) : t);
  }
  const t = await L.term();
  const out = await L.run(t, 'source /opt/ros/lyrical/setup.bash; cd ~/w && colcon build');
  const ids = decodeAll(out).map((e) => e.id);
  check(`the helper knows ${id}`, ids[0] === id, `${ids.join(' ')}\n${out.slice(0, 1500)}`);
}
console.log(bad ? `${bad} of ${n} failed` : `All ${n} checks pass`);
process.exit(bad ? 1 : 0);
