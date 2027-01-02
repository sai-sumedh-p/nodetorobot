// node tests/cpp.mjs [names]   Compiles C++ programs with the lab's compiler
// and drives them from the simulated command line. Needs Node 24 or newer.
import { fork } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const me = fileURLToPath(import.meta.url);
const src = (f) => readFile(new URL(`./cpp/${f}`, import.meta.url), 'utf8');
const CASES = {
  async services({ L, t, start, say, want }) {
    await L.pkg('all', await src('all.cpp'));
    await start(2, 'ros2 run all worker --ros-args -p speed:=0.75');
    await L.wait(400);
    want(await say('ros2 service call /add example_interfaces/srv/AddTwoInts "{a: 5, b: 7}"'), /sum=12/);
    want(t(2), /add 5 7 at speed 0\.75/);
    want(await say('ros2 param get /worker speed'), /Double value is: 0\.75/);
    want(await say('ros2 param set /worker speed 1.5'), /not this speed/);
    want(await say('ros2 param set /worker speed 9.0'), /range/);
    want(await say('ros2 param set /worker speed 1.25'), /successful/);
    want(await say('ros2 param set /worker speed true'), /[Ww]rong parameter type/);
    await say('ros2 service call /add example_interfaces/srv/AddTwoInts "{a: 1, b: 1}"');
    want(t(2), /at speed 1\.25/);
    want(await say('ros2 topic echo /info --once'), /data: left\+right/);
    await say(
      'ros2 topic pub --once /scan sensor_msgs/msg/LaserScan "{header: {frame_id: laser}, ranges: [1.0, 2.5, 3.0]}"',
    );
    want(t(2), /scan 3 2\.5 laser/);
    want(await say('ros2 topic info /scan --verbose'), /BEST_EFFORT/);
    want(
      await say('ros2 run all worker clients'),
      /sum 42[\s\S]*result 4 last 8 after 5 steps[\s\S]*second canceled[\s\S]*third rejected/,
    );
    want(t(2), /goal 6[\s\S]*goal 15[\s\S]*canceled/);
    await L.stop(2);
    want(t(2), /bye/);
  },
  async frames({ L, say, want }) {
    await L.pkg('all', await src('all.cpp'));
    want(
      await say('ros2 run all worker frames'),
      /"moon" passed to lookupTransform argument source_frame does not exist[\s\S]*laser at 2\.10, point at 2\.10 1\.00 in map/,
    );
  },
  async lifecycle({ L, t, start, say, want }) {
    await L.pkg('life', await src('life.cpp'), ['rclcpp', 'rclcpp_lifecycle', 'std_msgs']);
    await start(2, 'ros2 run life worker');
    await L.wait(300);
    want(await say('ros2 lifecycle get /lamp'), /unconfigured/);
    want(await say('ros2 lifecycle set /lamp configure'), /successful/);
    want(t(2), /configure from unconfigured/);
    await L.wait(600);
    want(t(2), /publisher is not activated/);
    want(await say('ros2 lifecycle set /lamp activate'), /successful/);
    want(await say('ros2 topic echo /light --once'), /data: 'on'|data: "on"|data: on/);
    want(await say('ros2 lifecycle get /lamp'), /active/);
  },
  async threads({ L, say, want }) {
    const text = await src('threads.cpp');
    await L.pkg('th', text, ['rclcpp', 'std_msgs']);
    want(await say('timeout 2 ros2 run th worker'), /lost some/);
    await say('colcon build --cmake-args -DCMAKE_CXX_FLAGS="-fsanitize=thread"');
    const r = await say('timeout 2 ros2 run th worker');
    want(
      r,
      /WARNING: ThreadSanitizer: data race[\s\S]*(Read|Write) of size 4[\s\S]*#0 Counter::add\(\) .*worker\.cpp:2[2-5][\s\S]*Previous (read|write) of size 4[\s\S]*Counter::add\(\)/,
    );
    await L.pkg(
      'th',
      `#define LOCKED\n${text}`,
      ['rclcpp', 'std_msgs'],
      ' --cmake-args -DCMAKE_CXX_FLAGS="-fsanitize=thread"',
    );
    const ok = await say('timeout 2 ros2 run th worker');
    want(ok, /lost none/);
    if (/ThreadSanitizer/.test(ok)) throw new Error(`a lock is not seen:\n${ok.slice(0, 900)}`);
  },
  async bugs({ L, say, want }) {
    L.sys.fs.put('/home/kit/b.cpp', await src('bugs.cpp'));
    await say('cd ~; g++ b.cpp -o b; g++ -g -fsanitize=address b.cpp -o a');
    want(await say('./b; echo $?'), /^end\n0/m);
    want(await say('./b null; echo $?'), /Segmentation fault \(core dumped\)\n139/);
    want(
      await say('./b range; echo $?'),
      /Assertion '__n < size\(\)' failed[\s\S]*Aborted \(core dumped\)\n134/,
    );
    want(
      await say('./b throw; echo $?'),
      /terminate called after throwing an instance of 'std::invalid_argument'\n  what\(\):  no such port\nAborted \(core dumped\)\n134/,
    );
    want(await say('./b at'), /caught vector[\s\S]*end/);
    want(await say('./a null'), /AddressSanitizer: SEGV[\s\S]*read_port\(\) .*b\.cpp:8/);
    want(await say('./a freed'), /heap-use-after-free[\s\S]*main.*b\.cpp:15/);
    want(await say('./a beyond'), /heap-buffer-overflow[\s\S]*b\.cpp:16/);
    want(await say('./a'), /^end$/m);
  },
  async gtest({ L, say, want }) {
    await L.pkg(
      'gt',
      'int main() {}\n',
      ['rclcpp'],
      '',
      `if(BUILD_TESTING)\n  find_package(ament_cmake_gtest REQUIRED)\n  ament_add_gtest(test_math test/test_math.cpp)\nendif()\n`,
      { 'test/test_math.cpp': await src('test_math.cpp') },
    );
    // The command guide's CTest filter must skip the non-matching test_math suite.
    await say('colcon test --ctest-args -R speed');
    if (L.sys.testResults.gt.length) throw Error('CTest ran an unrelated test');
    want(await say('colcon test'), /package had test failures: gt/);
    const r = await say('colcon test-result --verbose');
    want(r, /3 tests, 0 errors, 1 failure/);
    want(r, /Expected equality of these values:\n\s+twice\(4\)\n\s+Which is: 8\n\s+9\n\s*on purpose/);
  },
  async tools({ L, say, want }) {
    const f = L.sys.fs;
    f.put(
      '/home/kit/h.cpp',
      '#include <iostream>\n#include <string>\nint main()\n{\n  std::string name;\n  std::getline(std::cin, name);\n  int unused = 3;\n  std::cout << "Hello " << name << std::endl;\n  return 4;\n}\n',
    );
    f.put('/home/kit/bad.cpp', 'int main() {\n  int speed = "fast";\n}\n');
    f.put('/home/kit/nomain.cpp', 'int g() { return 1; }\n');
    f.put('/home/kit/undef.cpp', 'int f();\nint main() { return f(); }\n');
    await say('cd ~');
    want(await say('g++ -Wall h.cpp -o hello'), /h\.cpp:7:7: warning: unused variable 'unused'/);
    want(await say('echo Kit | ./hello; echo $?'), /Hello Kit\n4/);
    want(await say('g++ bad.cpp'), /bad\.cpp:2:7: error: cannot initialize/);
    want(await say('g++ nomain.cpp'), /undefined reference to `main'/);
    want(await say('g++ undef.cpp'), /undefined reference to `f\(\)'/);
    want(await say('ls -l hello'), /-rwxr-xr-x .* hello/);
  },
};
const CM = (name, deps, extra) =>
  `cmake_minimum_required(VERSION 3.20)\nproject(${name})\nif(NOT CMAKE_CXX_STANDARD)\n  set(CMAKE_CXX_STANDARD 20)\nendif()\nif(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")\n  add_compile_options(-Wall -Wextra -Wpedantic)\nendif()\nfind_package(ament_cmake REQUIRED)\n${deps.map((d) => `find_package(${d} REQUIRED)\n`).join('')}add_executable(worker src/worker.cpp)\ntarget_link_libraries(worker PUBLIC ${deps.map((d) => `\${${d}_TARGETS}`).join(' ')})\ninstall(TARGETS worker DESTINATION lib/\${PROJECT_NAME})\n${extra}ament_package()\n`;
const ALL = [
  'rclcpp',
  'rclcpp_action',
  'std_msgs',
  'sensor_msgs',
  'geometry_msgs',
  'example_interfaces',
  'tf2',
  'tf2_ros',
  'tf2_geometry_msgs',
];

if (process.env.CASE) {
  const { Lab } = await import('./lab.mjs');
  const { attachCpp } = await import('./cpphost.mjs');
  const name = process.env.CASE;
  const t0 = performance.now();
  let error = null;
  try {
    const L = new Lab();
    attachCpp(L.sys, { local: !!process.env.LOCAL });
    const T = [await L.term(), await L.term()];
    const W = '/home/kit/ros2_ws';
    L.sys.fs.put(`${W}/src/.keep`, '');
    await L.run(T[0], `cd ${W}`);
    const text = (n) =>
      T[n - 1].log
        .map((e) => e.out)
        .join('')
        .replace(/\x1b\[[\d;]*m/g, '');
    const say = (c) => L.run(T[0], c, 12000);
    const stop = L.stop.bind(L);
    L.stop = (n) => stop(T[n - 1]);
    L.pkg = async (n, cpp, deps = ALL, args = '', extra = '', more = {}) => {
      const d = `${W}/src/${n}`;
      const { packageXmlPy } = await import('../site/js/content/ws.js');
      for (const [k, v] of Object.entries({
        'src/worker.cpp': cpp,
        'CMakeLists.txt': CM(n, deps, extra),
        'package.xml': packageXmlPy(n, deps).replace('ament_python', 'ament_cmake'),
        ...more,
      }))
        L.sys.fs.put(`${d}/${k}`, v);
      const out = await say(`colcon build${args}`);
      if (/Failed/.test(out)) throw new Error(`does not build:\n${out.slice(0, 5000)}`);
      if (/warning:/.test(out)) throw new Error(`warnings:\n${out.slice(0, 3000)}`);
      for (const t of T) await L.run(t, `source ${W}/install/setup.bash`);
    };
    const want = (s, re) => {
      if (!re.test(s)) throw new Error(`expected ${re}\n--- got ---\n${s.slice(-1800)}`);
    };
    await CASES[name]({
      L,
      t: text,
      say,
      want,
      start: async (n, c) => {
        T[n - 1].submit(c);
        await L.wait(300);
      },
    });
    if (L.faults.length) throw L.faults[0];
  } catch (e) {
    error = e.stack || String(e);
  }
  process.send({ name, error, ms: performance.now() - t0 });
  process.exit(0);
}
if (Number(process.versions.node.split('.')[0]) < 24) {
  console.log('C++ tests need Node 24. Skipped.');
  process.exit(0);
}
const list = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CASES);
const todo = [...list];
const res = [];
const t0 = performance.now();
await Promise.all(
  Array.from({ length: Math.min(4, list.length) }, async () => {
    while (todo.length) {
      const name = todo.shift();
      await new Promise((done) => {
        const c = fork(me, [], {
          env: { ...process.env, CASE: name },
          execArgv: ['--experimental-wasm-jspi'],
          stdio: ['ignore', 'inherit', 'ignore', 'ipc'],
        });
        let got = false;
        const over = setTimeout(() => {
          res.push({ name, error: 'took longer than 100 seconds' });
          got = true;
          c.kill();
        }, 100000);
        c.on('message', (m) => {
          got = true;
          res.push(m);
        });
        c.on('exit', (code) => {
          clearTimeout(over);
          if (!got) res.push({ name, error: `the test process ended with code ${code}` });
          done();
        });
      });
    }
  }),
);
let bad = 0;
for (const r of res) {
  if (r.error) {
    bad++;
    console.log(`FAIL ${r.name}\n  ${r.error.replace(/\n/g, '\n  ')}`);
  } else console.log(`ok   ${r.name}  ${(r.ms / 1000).toFixed(1)} s`);
}
console.log(
  `\n${res.length - bad} of ${res.length} C++ tests pass (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(bad ? 1 : 0);
