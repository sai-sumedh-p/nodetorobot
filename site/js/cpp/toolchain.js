// The C++ compiler of the lab: Clang and LLD, compiled to WebAssembly.
// Runs in a worker in the browser and directly in the tests.
// The learner's code calls our runtime before each access to memory, the way
// AddressSanitizer does it. That finds bad pointers and races, moves the clock,
// and lets other threads in between two instructions.
const WATCH = [
  '-Xclang',
  '-fsanitize=address',
  ...[
    'instrumentation-with-call-threshold=0',
    'stack=0',
    'globals=0',
    'opt=0',
    'constructor-kind=none',
    'use-after-return=never',
  ].flatMap((x) => ['-mllvm', `-asan-${x}`]),
];
export const FLAGS = [
  '--target=wasm32-wasip1',
  '-fwasm-exceptions',
  '-D_LIBCPP_HARDENING_MODE=_LIBCPP_HARDENING_MODE_FAST',
  '-gline-tables-only',
  '-fno-delete-null-pointer-checks',
  ...WATCH,
  '-fshow-overloads=best',
  '-Wno-unknown-warning-option',
  '-Wno-unused-command-line-argument',
];
const WRAP = [
  'malloc',
  'free',
  'calloc',
  'realloc',
  'clock_gettime',
  'nanosleep',
  'clock_nanosleep',
  'usleep',
  'sleep',
  'abort',
  '__main_void',
];
export const LINK = [
  '--target=wasm32-wasip1',
  '-fwasm-exceptions',
  ...WRAP.map((f) => `-Wl,--wrap=${f}`),
  '-Wl,--export=__stack_pointer',
  '-Wl,-z,stack-size=262144',
  '-Wl,--initial-memory=2097152',
];

export class Toolchain {
  // load(): the compiler's commands. pack(): the headers and the library.
  // pch(): rclcpp.hpp, already compiled, which saves seconds on each file.
  constructor({ load, pack, pch }) {
    this.load = load;
    this.pack = pack;
    this.pch = pch;
  }
  ready() {
    return (this.boot ??= Promise.all([this.load(), this.pack()]).then(([commands, pack]) => {
      this.commands = commands;
      this.lib = Uint8Array.from(atob(pack.lib), (c) => c.charCodeAt(0));
      this.gtest = Uint8Array.from(atob(pack.gtest), (c) => c.charCodeAt(0));
      this.headers = tree(pack.headers);
    }));
  }

  // Runs a tool on files given as { path: text or bytes }. Paths are absolute.
  async run(tool, args, files) {
    await this.ready();
    let err = '';
    const dec = new TextDecoder();
    const put = (b) => {
      if (b) err += dec.decode(b, { stream: true });
    };
    const t0 = performance.now();
    const fs = tree(files);
    fs.n2r = { include: this.headers.include, 'libn2r.a': this.lib, 'gtest_main.o': this.gtest };
    if (args.includes('/n2r/rclcpp.pch')) fs.n2r['rclcpp.pch'] = await (this.pchFile ??= this.pch());
    try {
      const out = await this.commands[tool](args, fs, { stdout: put, stderr: put, fetchProgress: () => {} });
      return { ok: true, out: flat(out, files), err, ms: performance.now() - t0 };
    } catch (e) {
      if (e.code === undefined) throw e;
      return { ok: false, code: e.code, err, out: {}, ms: performance.now() - t0 };
    }
  }
}
export const tree = (files) => {
  const t = {};
  for (const [p, v] of Object.entries(files)) {
    const seg = p.split('/').filter(Boolean);
    let d = t;
    for (const s of seg.slice(0, -1)) d = d[s] ??= {};
    d[seg.at(-1)] = v;
  }
  return t;
};
// Only files that the tool has made or changed.
function flat(t, old, pre = '', out = {}) {
  for (const [k, v] of Object.entries(t)) {
    const p = `${pre}/${k}`;
    if (p === '/n2r') continue;
    if (v instanceof Uint8Array || typeof v === 'string') {
      if (!(p in old) && !(p.slice(1) in old)) out[p] = v;
    } else flat(v, old, p, out);
  }
  return out;
}
