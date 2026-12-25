// The compiler in a worker of its own, so that the page stays quick.
import { Toolchain } from './toolchain.js';
import { sturdy } from '../core/download.js';
import { asset } from '../core/where.js';
self.fetch = sturdy(self.fetch.bind(self));
const at = (f) => asset(`vendor/clang/${f}`);
const unzip = async (f, how) => {
  const r = await fetch(at(f));
  if (!r.ok) throw new Error(`${f}: ${r.status}`);
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip')))[how]();
};
const tc = new Toolchain({
  load: async () => {
    const m = await import(at('bundle.js'));
    m.progress.tell = ({ done, total }) => postMessage({ progress: total ? done / total : 0 });
    return m.commands;
  },
  pack: () => unzip('rclcpp.json.gz', 'json'),
  pch: async () => new Uint8Array(await unzip('rclcpp.pch.gz', 'arrayBuffer')),
});
onmessage = async ({ data: { id, tool, args, files } }) => {
  try {
    const r = tool ? await tc.run(tool, args, files) : (await tc.ready(), { ok: true });
    postMessage({ id, r });
  } catch (e) {
    postMessage({ id, failed: e.message || String(e) });
  }
};
