// Exercises solved in C++. The programs are in tests/data/cpp, and everything else comes from the
// solution in Python: the types, the launch file, the commands.
import { readFileSync, readdirSync } from 'node:fs';
import { cmakeCpp } from '../site/js/content/ws.js';
import { exercise } from '../site/js/content/exercises/index.js';

const dir = new URL('data/cpp/', import.meta.url);
export const SOLVED = ['three-2', 'ask-1', 'job-1', 'hard-1'];
const EXTRA = { 'job-1': ['rclcpp_action'], 'hard-1': [] };
const MORE = { 'hard-1': '\ninstall(DIRECTORY launch config DESTINATION share/${PROJECT_NAME})\n' };

/** The solution of a question with its Python programs replaced by the ones in tests/data/cpp. */
export function inCpp(id) {
  const d = exercise(id);
  d.cpp = true;
  const [step] = d.steps;
  const names = readdirSync(new URL(`${id}/`, dir)).map((f) => f.replace('.cpp', ''));
  const make = step.seq.find((x) => /--build-type ament_python/.test(x.c || ''));
  const [, pkg, , uses] = /create (\w+) --build-type (\w+) --dependencies (.*)/.exec(make.c);
  const deps = [...uses.replace('rclpy', 'rclcpp').split(' '), ...(EXTRA[id] || [])];
  const src = step.seq.find((x) => x.put?.includes(`/${pkg}/${pkg}/`)).put.split(`/${pkg}/${pkg}/`)[0];
  const at = `${src}/${pkg}`;
  const seq = step.seq.flatMap((x) => {
    if (x === make)
      return [
        { ...x, c: `ros2 pkg create ${pkg} --build-type ament_cmake --dependencies ${deps.join(' ')}` },
      ];
    return x.put?.startsWith(`${at}/${pkg}/`) || x.edit === `${at}/setup.py` ? [] : [x];
  });
  const files = names.map((n) => ({
    put: `${at}/src/${n}.cpp`,
    text: readFileSync(new URL(`${id}/${n}.cpp`, dir), 'utf8'),
    shown: false,
  }));
  const cmake = {
    put: `${at}/CMakeLists.txt`,
    text: cmakeCpp(pkg, deps, Object.fromEntries(names.map((n) => [n, `src/${n}.cpp`])), MORE[id]),
    shown: false,
  };
  const i = seq.findIndex((x) => x.c === `cd ${src.replace('/src', '')}`);
  return {
    d,
    step,
    seq,
    i,
    files,
    cmake,
    at,
    pkg,
    all: [...seq.slice(0, i), ...files, cmake, ...seq.slice(i)],
  };
}
