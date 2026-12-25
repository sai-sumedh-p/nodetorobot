// Virtual-time scheduler. Everything in the simulated world runs on this clock,
// so the browser can drive it in real time and the tests can fast-forward it.

export class Sched {
  constructor(epochMs = Date.now()) {
    this.epoch = epochMs;
    this.now = 0;
    this.speed = 1;
    this.paused = false;
    this.heap = [];
    this.seq = 0;
    this.woke = false;
    this.barrier = null; // waits for programs beside the page: Python and C++
  }

  at(t, fn) {
    const e = { t: Math.max(t, this.now), seq: this.seq++, fn, dead: false };
    const h = this.heap;
    let i = h.push(e) - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (less(h[p], e)) break;
      h[i] = h[p];
      i = p;
    }
    h[i] = e;
    return e;
  }

  after(ms, fn) {
    return this.at(this.now + Math.max(0, ms), fn);
  }

  cancel(e) {
    if (e) e.dead = true;
  }

  every(ms, fn, first = ms) {
    let next = this.now + first;
    const h = {
      dead: false,
      period: ms,
      cancel() {
        h.dead = true;
        if (h.e) h.e.dead = true;
      },
    };
    const tick = () => {
      if (h.dead) return;
      next += h.period;
      h.e = this.at(next, tick);
      fn();
    };
    h.e = this.at(next, tick);
    return h;
  }

  sleep(ms) {
    return new Promise((resolve) =>
      this.after(ms, () => {
        this.woke = true;
        resolve();
      }),
    );
  }

  pop() {
    const h = this.heap;
    const top = h[0];
    const last = h.pop();
    if (h.length) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= h.length) break;
        if (c + 1 < h.length && less(h[c + 1], h[c])) c++;
        if (less(last, h[c])) break;
        h[i] = h[c];
        i = c;
      }
      h[i] = last;
    }
    return top;
  }

  // Runs every task that falls due in the next `ms`. Promise chains woken by a
  // task are allowed to settle before the clock moves on.
  async run(ms) {
    const end = this.now + ms;
    await settle();
    while (this.heap.length && this.heap[0].t <= end) {
      const e = this.pop();
      if (e.dead) continue;
      this.now = e.t;
      e.fn();
      if (this.woke) {
        this.woke = false;
        await settle();
      }
      const w = this.barrier?.();
      if (w) await w;
    }
    this.now = end;
  }

  get wallMs() {
    return this.epoch + this.now;
  }

  stamp(tMs = this.wallMs) {
    const sec = Math.floor(tMs / 1000);
    return { sec, nanosec: Math.round((tMs - sec * 1000) * 1e6) };
  }
}

const less = (a, b) => a.t < b.t || (a.t === b.t && a.seq < b.seq);

// Waits until every promise that can go on has gone on: the browser and Node
// run them all before the next message is delivered.
let queue = [];
const turn = () => {
  const q = queue;
  queue = [];
  for (const f of q) f();
};
const post =
  typeof setImmediate === 'function'
    ? () => setImmediate(turn)
    : (() => {
        const c = new MessageChannel();
        c.port1.onmessage = turn;
        return () => c.port2.postMessage(0);
      })();
export function settle() {
  return new Promise((r) => {
    queue.push(r);
    if (queue.length === 1) post();
  });
}

// A program that runs in a worker gets a moment to answer before the clock moves
// on, so that thinking takes it no simulated time, as in the tests. One that
// needs longer gets no more patience until it has caught up.
export class Lockstep {
  constructor(patience = 40) {
    this.patience = patience;
    this.asked = 0;
    this.slow = false;
    this.free = null;
  }
  ask() {
    this.asked++;
  }
  answer(n = 1) {
    this.asked = Math.max(0, this.asked - n);
    if (!this.asked) {
      this.slow = false;
      this.free?.();
    }
  }
  clear() {
    this.answer(this.asked);
  }
  wait() {
    if (!this.asked || this.slow) return null;
    return new Promise((r) => {
      const t = setTimeout(() => {
        this.slow = true;
        this.free();
      }, this.patience);
      this.free = () => {
        clearTimeout(t);
        this.free = null;
        r();
      };
    });
  }
  // Adds this one to whatever the clock already waits for.
  join(sched) {
    const old = sched.barrier;
    sched.barrier = () => {
      const a = old?.();
      const b = this.wait();
      return a && b ? Promise.all([a, b]) : a || b;
    };
  }
}

export const stampMs = (s) => s.sec * 1000 + s.nanosec / 1e6;
