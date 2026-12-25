// Runs compiled C++ programs. Every thread of a program is a fiber: when it
// has to wait, WebAssembly suspends it, and another one goes on. Exactly one
// fiber runs at a time, but they can be switched at almost any instruction.
import { lineTable, place } from './dwarf.js';
import { functionAt } from './names.js';

const STACK = 262144;
const dec = new TextDecoder();
const enc = new TextEncoder();
const NEVER = new Promise(() => {});
const KIND = {
  msg: 1,
  srv_req: 2,
  srv_res: 3,
  goal: 4,
  cancel: 5,
  accepted: 6,
  feedback: 7,
  result: 8,
  canceled: 9,
  param_set: 10,
  lc: 11,
  signal: 12,
  graph: 13,
};
export const supported = () =>
  typeof WebAssembly === 'object' &&
  typeof WebAssembly.Suspending === 'function' &&
  typeof WebAssembly.promising === 'function';

export class CppHost {
  // With `local`, the host keeps its own list of timers and the page only says
  // what time it is, a few hundred times per second. Without it every pause is
  // a timer of the page, which is slower but exact to the last event.
  constructor(post, { local = false } = {}) {
    this.post = post;
    this.local = local;
    this.progs = new Map();
    this.waits = new Map();
    this.id = 0;
    this.now = 0;
    this.modules = new Map();
    this.starting = 0;
    this.heap = [];
    this.mail = [];
    this.touched = false;
  }
  // Handles one message from the page.
  handle(m) {
    if (!this.local) {
      this.touched = true;
      this.deliver(m);
      return;
    }
    this.mail.push(m);
    this.run();
  }
  async run() {
    if (this.busy) return;
    this.busy = true;
    while (this.mail.length) {
      const m = this.mail.shift();
      await this.advance(m.now ?? this.now);
      if (m.t !== 'tick') {
        this.deliver(m);
        await this.quiet();
      }
      this.onDone?.();
    }
    this.busy = false;
  }
  // Lets time pass, and everything that falls due on the way happen in order.
  async advance(to) {
    const h = this.heap;
    while (h.length && h[0].t <= to) {
      const e = h.shift();
      this.now = Math.max(this.now, e.t);
      const f = this.waits.get(e.id);
      this.waits.delete(e.id);
      f?.();
      await this.quiet();
    }
    this.now = Math.max(this.now, to);
  }
  timer(ms, f) {
    const id = this.after(ms, f);
    if (!this.local) {
      this.post({ op: 'sleep', id, ms });
      return;
    }
    const e = { t: this.now + ms, id };
    const h = this.heap;
    let lo = 0;
    let hi = h.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (h[m].t <= e.t) lo = m + 1;
      else hi = m;
    }
    h.splice(lo, 0, e);
  }
  // Waits until every thread of every program is waiting for something.
  quiet() {
    if (![...this.progs.values()].some((p) => p.cur || p.ready.length || p.asked)) return null;
    return new Promise((r) => {
      (this.idle ??= []).push(r);
    });
  }
  rest() {
    if (!this.idle || [...this.progs.values()].some((p) => p.cur || p.ready.length || p.asked)) return;
    const l = this.idle;
    this.idle = null;
    for (const f of l) f();
  }
  deliver(m) {
    if (m.now !== undefined) this.now = Math.max(this.now, m.now);
    const p = this.progs.get(m.pid);
    if (m.t === 'spawn') {
      const q = new Program(this, m);
      this.progs.set(m.pid, q);
      q.start();
    } else if (m.t === 'wake') {
      const f = this.waits.get(m.id);
      this.waits.delete(m.id);
      f?.(m.value);
    } else if (m.t === 'kill') {
      if (p) {
        p.dead = true;
        this.progs.delete(m.pid);
        this.rest();
      }
    } else if (m.t === 'signal') p?.signal(m.sig);
    else p?.event(m);
  }
  after(ms, f) {
    const id = ++this.id;
    this.waits.set(id, f);
    return id;
  }
}

class Program {
  constructor(host, m) {
    this.host = host;
    this.m = m;
    this.pid = m.pid;
    this.ready = [];
    this.at = new Map();
    this.next = 1;
    this.now = null;
    this.dead = false;
    this.gids = new Map();
    this.gidOf = new Map();
    this.inbox = [];
  }
  post(op) {
    if (!this.dead) this.host.post({ ...op, pid: this.pid });
  }
  sleepOp(ms, f) {
    this.host.timer(ms, f);
  }

  async start() {
    this.host.starting++;
    try {
      const { wasm } = this.m;
      let mod = this.host.modules.get(wasm);
      if (!mod) {
        mod = await WebAssembly.compile(wasm);
        this.host.modules.set(wasm, mod);
        if (this.host.modules.size > 24) this.host.modules.delete(this.host.modules.keys().next().value);
      }
      if (this.dead) return;
      this.mod = mod;
      const inst = await WebAssembly.instantiate(mod, {
        n2r: this.imports(),
        wasi_snapshot_preview1: this.wasi(),
      });
      if (this.dead) return;
      const ex = (this.ex = inst.exports);
      this.main = { id: 1, sp: ex.__stack_pointer.value, eh: [0, 0], run: () => ex._start };
      this.next = 2;
      this.early = true;
      this.ehAt = ex.n2r_eh();
      this.side = ex.n2r_alloc(65536) + 65520;
      ex.n2r_watch(this.m.threads ? 1 : 0, this.m.memory ? 1 : 0);
      this.give(enc.encode(`epoch\t${BigInt(this.m.epoch || 0) * 1000000n}\n${this.m.setup || ''}`), (p, n) =>
        ex.n2r_setup(p, n),
      );
      this.ready.push(this.main);
      this.pump();
      for (const e of this.inbox.splice(0)) this.event(e);
    } catch (e) {
      this.crash(e);
    } finally {
      this.host.starting--;
    }
  }
  get u32() {
    return new Uint32Array(this.ex.memory.buffer);
  }
  text(p, n) {
    return dec.decode(new Uint8Array(this.ex.memory.buffer, p, n));
  }
  // Lends bytes to the program for the length of one call.
  give(bytes, fn) {
    const { ex } = this;
    const p = ex.n2r_alloc(bytes.length + 1);
    new Uint8Array(ex.memory.buffer).set(bytes, p);
    fn(p, bytes.length);
    ex.n2r_release(p);
  }

  // ---- fibers ----
  pump() {
    if (this.cur) return;
    if (this.dead || !this.ready.length) {
      this.host.rest();
      return;
    }
    const f = this.ready.shift();
    this.cur = f;
    this.ex.__stack_pointer.value = f.sp;
    this.u32.set(f.eh, this.ehAt >> 2);
    if (f.run) {
      const go = f.run();
      f.run = null;
      WebAssembly.promising(go)(f.arg).then(
        () => this.ended(f),
        (e) => this.crash(e),
      );
    } else {
      const { go } = f;
      f.go = null;
      go(f.value);
    }
  }
  soon() {
    if (this.asked) return;
    this.asked = true;
    queueMicrotask(() => {
      this.asked = false;
      this.pump();
    });
  }
  ended(f) {
    if (this.dead) return;
    this.cur = null;
    if (f === this.main) {
      this.exit(0);
      return;
    }
    if (f.block) this.free(f.block);
    this.pump();
  }
  free(block) {
    const keep = this.ex.__stack_pointer.value;
    this.ex.__stack_pointer.value = this.side;
    this.ex.n2r_release(block);
    this.ex.__stack_pointer.value = keep;
  }
  // Suspends the fiber that is running. `plan` says what will wake it.
  block(plan) {
    const f = this.cur;
    f.sp = this.ex.__stack_pointer.value;
    f.eh = [...this.u32.subarray(this.ehAt >> 2, (this.ehAt >> 2) + 2)];
    this.cur = null;
    const p = new Promise((r) => {
      f.go = r;
    });
    plan(f);
    this.soon();
    return p;
  }
  wake(f, value) {
    if (!f.go || f.queued) return;
    f.queued = true;
    f.value = value;
    const go = f.go;
    f.go = (v) => {
      f.queued = false;
      go(v);
    };
    this.ready.push(f);
    this.soon();
  }

  imports() {
    const S = (fn) => new WebAssembly.Suspending(fn);
    return {
      op: (p, n) => this.op(JSON.parse(this.text(p, n))),
      send: (kind, a, b, p, n) => {
        const data = new Uint8Array(this.ex.memory.buffer).slice(p, p + n);
        const k = kind % 10;
        const gid = () => this.gidOf.get(b);
        if (k === 1) this.post({ op: 'publish', e: a, data });
        else if (k === 2) this.post({ op: 'request', e: a, rid: b, data });
        else if (k === 3) this.post({ op: 'srv_res', rid: b, data });
        else if (k === 4) this.post({ op: 'send_goal', e: a, rid: b, data });
        else if (k === 5) this.post({ op: 'feedback', gid: gid(), data });
        else if (k === 6) this.post({ op: 'result', gid: gid(), status: Math.floor(kind / 10), data });
      },
      now: () => this.host.now,
      fiber: () => this.cur?.id ?? 0,
      sleep: S((ms) => this.block((f) => this.sleepOp(Math.max(0, ms), () => this.wake(f, undefined)))),
      wait: S((at, ms) =>
        this.block((f) => {
          const l = this.at.get(at) || [];
          l.push(f);
          this.at.set(at, l);
          if (ms >= 0) {
            const turn = (f.turn = (f.turn || 0) + 1);
            this.sleepOp(ms, () => {
              if (f.turn !== turn || !l.includes(f)) return;
              l.splice(l.indexOf(f), 1);
              this.wake(f, 0);
            });
          }
        }),
      ),
      wake: (at, n) => {
        const l = this.at.get(at);
        if (!l) return;
        for (const f of l.splice(0, n)) {
          f.turn = (f.turn || 0) + 1;
          this.wake(f, 1);
        }
        if (!l.length) this.at.delete(at);
      },
      spawn: (arg) => {
        const block = this.ex.n2r_alloc(STACK);
        this.ready.push({
          id: this.next++,
          sp: (block + STACK - 16) & ~15,
          block,
          eh: [0, 0],
          arg,
          run: () => this.ex.n2r_run,
        });
        this.soon();
      },
      fault: S((kind, at, size, p, n) => this.fault(kind, at, size, this.text(p, n), n)),
    };
  }
  op(o) {
    if (o.op === 'watch_graph') {
      this.watching = o.e;
      this.post({ op: 'watch_graph' });
      return;
    }
    if (o.op === 'init') {
      this.ros = true;
      return;
    }
    if (o.gid !== undefined) o.gid = this.gidOf.get(o.gid);
    if (o.op === 'node') this.ros = true;
    this.post(o);
  }
  // Goals have names in the graph and small numbers in C++.
  num(gid) {
    if (!this.gids.has(gid)) {
      const n = this.gids.size + 1;
      this.gids.set(gid, n);
      this.gidOf.set(n, gid);
    }
    return this.gids.get(gid);
  }

  event(m) {
    if (!this.ex || !this.side) {
      this.inbox.push(m);
      return;
    }
    if (this.dead) return;
    const { ex } = this;
    const keep = ex.__stack_pointer.value;
    const eh = [...this.u32.subarray(this.ehAt >> 2, (this.ehAt >> 2) + 2)];
    ex.__stack_pointer.value = this.side;
    const [a, b] = {
      msg: [0, 0],
      srv_req: [m.rid, 0],
      srv_res: [m.rid, 0],
      goal: [m.gid && this.num(m.gid), 0],
      cancel: [m.gid && this.num(m.gid), 0],
      accepted: [m.rid, m.ok ? this.num(m.gid) : 0],
      feedback: [m.gid && this.num(m.gid), 0],
      result: [m.gid && this.num(m.gid), m.status],
      canceled: [m.gid && this.num(m.gid), m.ok ? 1 : 0],
      param_set: [m.rid, 0],
      lc: [m.rid, 0],
      graph: [0, 0],
      signal: [0, 0],
    }[m.t] || [0, 0];
    const id = m.t === 'graph' ? this.watching : (m.e ?? 0);
    if (m.t !== 'graph' || this.watching)
      try {
        this.give(m.data || (m.text ? enc.encode(m.text) : new Uint8Array(0)), (p, n) =>
          ex.n2r_event(id, KIND[m.t], a || 0, b || 0, p, n),
        );
      } catch (e) {
        this.crash(e);
      }
    if (this.ex) {
      ex.__stack_pointer.value = keep;
      this.u32.set(eh, this.ehAt >> 2);
    }
    this.soon();
  }
  signal(sig) {
    if (sig === 'SIGKILL') {
      this.exit(137);
      return;
    }
    if (!this.ros || this.asked2) {
      this.exit(sig === 'SIGTERM' ? 143 : 130);
      return;
    }
    this.asked2 = true;
    this.event({ t: 'signal' });
  }

  // ---- the end ----
  exit(code) {
    if (this.dead) return;
    for (const r of this.raced?.values() || []) this.tellRace(r);
    if (this.races) {
      this.say(`ThreadSanitizer: reported ${this.races} warnings\n`);
      if (!code) code = 66;
    }
    this.post({ op: 'exit', code });
    this.dead = true;
    this.cur = null;
    this.ready = [];
    this.host.progs.delete(this.pid);
    this.host.rest();
  }
  say(s) {
    this.post({ op: 'out', s, err: true });
  }
  crash(e) {
    if (this.dead) return;
    if (e instanceof WebAssembly.RuntimeError || e instanceof RangeError) {
      const m = String(e.message);
      if (/unreachable/.test(m)) {
        this.exit(134);
        return;
      }
      if (e instanceof RangeError || /stack|out of bounds/.test(m)) {
        this.say(e instanceof RangeError ? '' : '');
        this.trace(e.stack);
        this.exit(139);
        return;
      }
      this.say(`${m}\n`);
      this.trace(e.stack);
      this.exit(136);
      return;
    }
    this.say(`internal error of the lab: ${e?.stack || e}\n`);
    this.exit(1);
  }
  // Where in the learner's files are we? One line for each call.
  frames(stack) {
    this.table ??= lineTable(this.mod, this.m.wasm);
    const out = [];
    for (const l of (stack || '').split('\n')) {
      const m =
        /^\s*(?:at (?:async )?)?(.*?)\s*[(@]?\s*wasm:\/\/\S*?wasm-function\[(\d+)\]:0x([0-9a-f]+)/.exec(l);
      if (!m) continue;
      const at = place(this.table, parseInt(m[3], 16));
      const own = at && this.m.sources?.[at.file];
      out.push({
        fn:
          (own && functionAt(own, at.line)) ||
          (m[1] || '')
            .replace(/^(a\.out|<anonymous>)\./, '')
            .replace(/^wasm-function.*/, '')
            .replace(/std::__2::/g, 'std::'),
        file: at?.file,
        line: at?.line,
      });
    }
    return out;
  }
  mine(fr) {
    return fr.filter(
      (f) =>
        f.file && !/\/n2r\/|\/usr\/|^<|rclcpp|c\+\+/.test(f.file) && !/^(__sanitizer|n2r_|__wrap)/.test(f.fn),
    );
  }
  trace(stack) {
    this.frames0 = this.mine(this.frames(stack));
    if (this.m.debug)
      for (const [i, f] of this.frames0.entries())
        this.say(`#${i}  ${f.fn || '??'} at ${f.file}:${f.line}\n`);
  }
  fault(kind, at, size, text, n) {
    const all = this.frames(new Error().stack);
    const fr = this.mine(all);
    const hex = (x) => `0x${(0x7b0000000000 + x).toString(16)}`;
    const where = (l = fr, k = 0) =>
      l
        .slice(0, 6)
        .map((f, i) => `    #${i + k} ${f.fn || '??'} ${f.file}:${f.line}`)
        .join('\n');
    const rw = size < 0 ? 'WRITE' : 'READ';
    const who = (id) => (id === 1 ? 'main thread' : `thread T${id - 1}`);
    if (kind === 1) {
      if (this.m.memory)
        this.say(
          `=================================================================\n==${this.pid}==ERROR: AddressSanitizer: SEGV on unknown address 0x${at.toString(16).padStart(12, '0')}\n==${this.pid}==The signal is caused by a ${rw} memory access.\n==${this.pid}==Hint: address points to the zero page.\n${where()}\n\nSUMMARY: AddressSanitizer: SEGV ${fr[0] ? `${fr[0].file}:${fr[0].line} in ${fr[0].fn}` : ''}\n==${this.pid}==ABORTING\n`,
        );
      else if (this.m.debug) this.say(`\nProgram received signal SIGSEGV, Segmentation fault.\n${where()}\n`);
      this.exit(this.m.memory ? 1 : 139);
      return NEVER;
    }
    // A race is told when both sides are known, or when the program ends.
    // std::atomic and shared_ptr's counters are plain memory here, but no race.
    if (
      kind === 2 &&
      /\/(__atomic\/|atomic$|__memory\/shared_)/.test(
        all.find((f) => f.file && !/^(__asan|n2r)/.test(f.fn))?.file,
      )
    )
      return undefined;
    if (kind === 2) {
      (this.raced ??= new Map()).set(at, {
        at: hex(at),
        rw: size < 0 ? 'Write' : 'Read',
        size: Math.abs(size),
        who: who(this.cur?.id),
        fr,
        where: where(),
        other: who(n),
      });
      this.races = (this.races || 0) + 1;
      return undefined;
    }
    if (kind === 7) {
      const r = this.raced?.get(at);
      if (r) {
        this.raced.delete(at);
        this.tellRace(r, {
          rw: size < 0 ? 'write' : 'read',
          size: Math.abs(size),
          who: who(this.cur?.id),
          where: where(),
        });
      }
      return undefined;
    }
    if (kind === 6) {
      this.exit(134);
      return NEVER;
    }
    const what = { 3: 'heap-use-after-free', 4: 'heap-buffer-overflow', 5: 'attempting double-free' }[kind];
    this.say(
      `=================================================================\n==${this.pid}==ERROR: AddressSanitizer: ${what} on address ${hex(at)}\n${kind === 5 ? '' : `${rw} of size ${Math.abs(size)} at ${hex(at)} thread T${Math.max(0, (this.cur?.id || 1) - 1)}\n`}${where()}\n\nSUMMARY: AddressSanitizer: ${what} ${fr[0] ? `${fr[0].file}:${fr[0].line} in ${fr[0].fn}` : ''}\n==${this.pid}==ABORTING\n`,
    );
    this.exit(1);
    return NEVER;
  }

  tellRace(r, o) {
    this.say(
      `==================\nWARNING: ThreadSanitizer: data race (pid=${this.pid})\n  ${r.rw} of size ${r.size} at ${r.at} by ${r.who}:\n${r.where}\n\n  ${o ? `Previous ${o.rw} of size ${o.size} at ${r.at} by ${o.who}:\n${o.where}` : `Previous access by ${r.other}`}\n\nSUMMARY: ThreadSanitizer: data race ${r.fr[0] ? `${r.fr[0].file}:${r.fr[0].line} in ${r.fr[0].fn}` : ''}\n==================\n`,
    );
  }

  // ---- the few system calls that C and C++ programs make ----
  wasi() {
    const mem = () => new DataView(this.ex.memory.buffer);
    const S = (fn) => new WebAssembly.Suspending(fn);
    const list = (items) => ({
      sizes: (a, b) => {
        mem().setUint32(a, items.length, true);
        mem().setUint32(
          b,
          items.reduce((n, s) => n + enc.encode(s).length + 1, 0),
          true,
        );
        return 0;
      },
      get: (ptrs, buf) => {
        let p = buf;
        items.forEach((s, i) => {
          const b = enc.encode(`${s}\0`);
          mem().setUint32(ptrs + i * 4, p, true);
          new Uint8Array(this.ex.memory.buffer).set(b, p);
          p += b.length;
        });
        return 0;
      },
    });
    const args = list(this.m.argv);
    const env = list(Object.entries(this.m.env || {}).map(([k, v]) => `${k}=${v}`));
    const base = {
      args_sizes_get: args.sizes,
      args_get: args.get,
      environ_sizes_get: env.sizes,
      environ_get: env.get,
      clock_time_get: (_, __, p) => {
        mem().setBigUint64(
          p,
          BigInt(this.m.epoch || 0) * 1000000n + BigInt(Math.round(this.host.now * 1e6)),
          true,
        );
        return 0;
      },
      clock_res_get: (_, p) => {
        mem().setBigUint64(p, 1n, true);
        return 0;
      },
      fd_write: (fd, iovs, n, ret) => {
        const v = mem();
        let c = 0;
        let s = '';
        for (let i = 0; i < n; i++) {
          const p = v.getUint32(iovs + i * 8, true);
          const l = v.getUint32(iovs + i * 8 + 4, true);
          s += this.text(p, l);
          c += l;
        }
        v.setUint32(ret, c, true);
        if (s) this.post({ op: 'out', s, err: fd === 2 });
        return 0;
      },
      fd_read: S((fd, iovs, n, ret) => {
        const v = mem();
        if (fd !== 0) return 8;
        const p = v.getUint32(iovs, true);
        const l = v.getUint32(iovs + 4, true);
        const put = (b) => {
          const k = Math.min(l, b.length);
          new Uint8Array(this.ex.memory.buffer).set(b.subarray(0, k), p);
          mem().setUint32(ret, k, true);
          this.rest = b.subarray(k);
          return 0;
        };
        if (this.rest?.length) return put(this.rest);
        return this.block((f) => {
          const id = this.host.after(0, (line) => {
            this.line = line;
            this.wake(f, 0);
          });
          this.host.post({ op: 'input', id, pid: this.pid });
        }).then(() =>
          put(
            this.line === null || this.line === undefined ? new Uint8Array(0) : enc.encode(`${this.line}\n`),
          ),
        );
      }),
      fd_fdstat_get: (fd, p) => {
        if (fd > 2) return 8;
        const v = mem();
        v.setUint8(p, 2);
        v.setUint16(p + 2, 0, true);
        v.setBigUint64(p + 8, 0xffffffffn, true);
        v.setBigUint64(p + 16, 0n, true);
        return 0;
      },
      fd_close: () => 0,
      fd_seek: () => 70,
      fd_prestat_get: () => 8,
      fd_prestat_dir_name: () => 8,
      path_open: () => 44,
      sched_yield: () => 0,
      random_get: (p, n) => {
        const b = new Uint8Array(this.ex.memory.buffer, p, n);
        for (let i = 0; i < n; i++) b[i] = Math.floor(Math.random() * 256);
        return 0;
      },
      proc_exit: S((code) => {
        this.exit(code);
        return NEVER;
      }),
      poll_oneoff: S((ins, outs, n, ret) => {
        const v = mem();
        let ms = 0;
        for (let i = 0; i < n; i++)
          if (v.getUint8(ins + i * 48 + 8) === 0) {
            const t = Number(v.getBigUint64(ins + i * 48 + 24, true)) / 1e6;
            ms = v.getUint16(ins + i * 48 + 40, true) & 1 ? t - (this.m.epoch || 0) - this.host.now : t;
          }
        const user = v.getBigUint64(ins, true);
        return this.block((f) => this.sleepOp(Math.max(0, ms), () => this.wake(f, 0))).then(() => {
          const w = mem();
          w.setBigUint64(outs, user, true);
          w.setUint16(outs + 8, 0, true);
          w.setUint8(outs + 10, 0);
          w.setUint32(ret, 1, true);
          return 0;
        });
      }),
    };
    return new Proxy(base, { get: (t, k) => t[k] || (() => 52) });
  }
}
