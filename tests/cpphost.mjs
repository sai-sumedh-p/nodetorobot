// The C++ compiler and host for tests in Node. Node 24 needs the flag
// --experimental-wasm-jspi for programs to run.
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { gunzipSync } from 'node:zlib';
import { Toolchain } from '../site/js/cpp/toolchain.js';
import { CppHost } from '../site/js/cpp/host.js';
import { CppClient, CppDirect } from '../site/js/cpp/client.js';
import { settle } from '../site/js/engine/sched.js';

const at = (f) => new URL(`../site/vendor/clang/${f}`, import.meta.url);
// The same input always gives the same program, so results are kept in the
// temporary folder. A new compiler or library starts afresh. NOCACHE=1 skips it.
const dir = join(tmpdir(), 'n2r-cpp-tests');
let version = null;
class Remembering extends Toolchain {
  async run(tool, args, files) {
    if (process.env.NOCACHE) return super.run(tool, args, files);
    version ??= (async () => {
      const h = createHash('sha1');
      for (const f of [
        'bundle.js',
        'llvm.core.wasm.gz',
        'llvm-resources.tar.gz',
        'rclcpp.json.gz',
        'rclcpp.pch.gz',
      ])
        h.update(await readFile(at(f)));
      await mkdir(dir, { recursive: true });
      return h.digest('hex');
    })();
    const file = join(
      dir,
      createHash('sha1')
        .update(serialize([await version, tool, args, files]))
        .digest('hex'),
    );
    try {
      return deserialize(await readFile(file));
    } catch {
      /* not yet */
    }
    const r = await super.run(tool, args, files);
    const tmp = `${file}.${process.pid}`;
    await writeFile(tmp, serialize(r));
    await rename(tmp, file).catch(() => {});
    return r;
  }
}
let tc = null;
export function attachCpp(sys, opts) {
  tc ??= new Remembering({
    load: async () => (await import(at('bundle.js'))).commands,
    pack: async () => JSON.parse(gunzipSync(await readFile(at('rclcpp.json.gz')))),
    pch: async () => new Uint8Array(gunzipSync(await readFile(at('rclcpp.pch.gz')))),
  });
  const link = new CppDirect(tc, CppHost, opts);
  sys.cpp = new CppClient(sys, link);
  const old = sys.sched.barrier;
  sys.sched.barrier = async () => {
    await old?.();
    const h = link.host;
    for (;;) {
      if (link.busy || h.starting)
        await new Promise((r) => {
          setTimeout(r, 5);
        });
      else if (h.touched || h.busy) {
        h.touched = false;
        await settle();
      } else return;
    }
  };
  return sys.cpp;
}
