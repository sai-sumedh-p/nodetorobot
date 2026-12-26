// Drives a machine from Node, in virtual time.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createMachine } from '../site/js/engine/index.js';
import '../site/js/sim/index.js';
import { settle } from '../site/js/engine/sched.js';
import { strip } from '../site/js/engine/shell.js';
import { createHost } from '../site/js/py/host.js';
import { DirectLink, PyClient } from '../site/js/py/client.js';

let hostOnce = null;
export function pythonHost() {
  hostOnce ??= (async () => {
    const dir = fileURLToPath(new URL('../site/vendor/pyodide/', import.meta.url));
    const { loadPyodide } = await import(new URL('../site/vendor/pyodide/pyodide.mjs', import.meta.url).href);
    const shim = await readFile(new URL('../site/js/py/shim.py', import.meta.url), 'utf8');
    return createHost({ loadPyodide, indexURL: dir, shim, speed: 0, wheel: async () => true });
  })();
  return hostOnce;
}

export class Lab {
  constructor(opts = {}) {
    this.sys = createMachine({ epoch: 1798087304204, ...opts });
    this.faults = [];
    this.sys.on('fault', (e) => this.faults.push(e));
  }
  static async withPython(opts) {
    const l = new Lab(opts);
    l.sys.py = new PyClient(l.sys, new DirectLink(await pythonHost()));
    return l;
  }
  async term(opts = {}) {
    const t = this.sys.newTty({ cols: 110, rows: 40, ...opts });
    await t.boot();
    await settle();
    return t;
  }
  async wait(ms) {
    await this.sys.sched.run(ms);
  }
  // Runs a line and waits for it to finish, or for `ms` if it keeps running.
  async run(t, line, ms = 8000) {
    if (t.busy) throw new Error(`terminal busy with '${t.title}' when running '${line}'`);
    t.submit(line);
    await settle(40);
    const e = t.log.at(-1);
    for (let i = 0; i < ms / 20 && t.busy; i++) {
      await this.wait(20);
      if (i % 50 === 0)
        await new Promise((r) => {
          setImmediate(r);
        });
    }
    return e ? strip(e.out) : '';
  }
  async stop(t) {
    t.interrupt();
    for (let i = 0; i < 150 && t.busy; i++) await this.wait(20);
    return strip(t.log.at(-1).out);
  }
}
