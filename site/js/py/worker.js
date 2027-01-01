// The Python worker. If learner code hangs it, the page replaces it.
import { LOST, meter, sturdy } from '../core/download.js';
import { createHost } from './host.js';
import { asset } from '../core/where.js';

// The size of the files that the start needs, for the progress in percent.
const SIZE = 13393701;
const bootBytes = meter((bytes) => postMessage({ progress: Math.min(1, bytes / SIZE), bytes }));
let extra;
self.fetch = sturdy(self.fetch.bind(self), {
  tell: (n) => (extra || bootBytes)(n),
  lost: () => {
    if (!host) postMessage({ failed: LOST });
  },
});

let host = null;
const queue = [];
let busy = false;

self.onmessage = (e) => {
  queue.push(e.data);
  pump();
};

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const m = queue.shift();
    try {
      if (m.t === 'boot') {
        // Fetched first, so that import() finds it in the browser's store.
        await (await fetch(`${m.base}pyodide.asm.mjs`)).arrayBuffer();
        const { loadPyodide } = await import(`${m.base}pyodide.mjs`);
        const shim = await (await fetch(asset('js/py/shim.py'))).text();
        host = await createHost({
          loadPyodide,
          indexURL: m.base,
          shim,
          onStage: (s) => postMessage({ stage: s }),
          wheel: (n) => hasWheel(m.base, n),
        });
        postMessage({ ready: host.version });
      } else if (m.t === 'speed') host.setSpeed(m.speed);
      else if (m.t === 'special') {
        await prepare(m);
        postMessage({ reply: m.id, value: host.special(m) });
      } else {
        if (m.t === 'spawn') await prepare(m);
        postMessage({ ops: host.handle(m, m.now), ep: m.ep });
      }
    } catch (err) {
      postMessage({ failed: String(err?.message || err), id: m.id, ep: m.ep });
    }
  }
  busy = false;
}

// Optional packages load after boot. Keep the worker ready during this fetch.
async function prepare(m) {
  let reported = false;
  extra = meter((bytes) => {
    reported = true;
    postMessage({ packageBytes: bytes });
  });
  try {
    await host.prepare(m);
  } finally {
    extra = null;
    if (reported) postMessage({ packageBytes: 0 });
  }
}

// Is this package's file on our own server?
async function hasWheel(base, name) {
  try {
    const lock = await (await fetch(`${base}pyodide-lock.json`)).json();
    return (await fetch(`${base}${lock.packages[name].file_name}`, { method: 'HEAD' })).ok;
  } catch {
    return false;
  }
}
