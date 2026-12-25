// Processes, signals and pipes.
export class Interrupt extends Error {
  constructor(code = 130) {
    super('interrupted');
    this.code = code;
  }
}

let nextPid = 4200;

export class Proc {
  constructor(
    sys,
    { argv, env, cwd, tty = null, fs, host = 'laptop', out, err, stdin = null, name, inner = false },
  ) {
    this.sys = sys;
    this.pid = inner ? nextPid : (nextPid += 1 + (nextPid % 3)); // built-in commands get no number of their own
    this.argv = argv;
    this.name = name || argv[0];
    this.env = env;
    this.cwd = cwd;
    this.fs = fs || sys.fs;
    this.host = host;
    this.tty = tty;
    this.stdin = stdin;
    this.sink = out;
    this.errSink = err || out;
    this.nodes = new Set();
    this.cleanups = [];
    this.alive = true;
    this.dead = new Promise((_, rej) => {
      this.reject = rej;
    });
    this.dead.catch(() => {});
    this.onSignal = null;
    this.held = null; // a promise while the process is stopped with Ctrl+Z
    this.busy = 0; // milliseconds of processor time, for ps and top
    this.user = 'kit';
    this.started = sys.sched.now;
  }

  out(s) {
    if (this.alive) this.sink(s, this);
  }
  err(s) {
    if (this.alive) this.errSink(s, this);
  }
  line(s = '') {
    this.out(`${s}\n`);
  }

  wait(promise) {
    return Promise.race([promise, this.dead]);
  }
  sleep(ms) {
    const s = this.wait(this.sys.sched.sleep(ms));
    return this.held === null && !this.tty ? s : s.then(() => (this.held ? this.wait(this.held) : undefined));
  }
  forever() {
    return this.dead;
  }
  every(ms, fn) {
    const h = this.sys.sched.every(ms, () => {
      if (this.alive && !this.held) {
        this.busy += 0.12;
        fn();
      }
    });
    this.cleanups.push(() => h.cancel());
    return h;
  }
  defer(fn) {
    this.cleanups.push(fn);
  }
  // Everything that arrives through a pipe, or is typed until Ctrl+D.
  async stdinText() {
    let s = '';
    for (;;) {
      const l = await this.wait(this.stdin ? this.stdin.readLine() : this.tty.readLine());
      if (l === null) return s;
      s += `${l}\n`;
    }
  }

  signal(sig = 'SIGINT') {
    if (!this.alive) return;
    if (sig === 'SIGSTOP' || sig === 'SIGTSTP') {
      if (!this.held) {
        this.held = new Promise((r) => {
          this.go = r;
        });
      }
      return;
    }
    if (this.held) {
      const { go } = this;
      this.held = null;
      this.sys.sched.woke = true;
      go();
      this.onResume?.();
    }
    if (sig === 'SIGCONT') return;
    if (sig !== 'SIGKILL' && this.onSignal && this.onSignal(sig) !== false) return;
    this.die({ SIGINT: 130, SIGTERM: 143, SIGKILL: 137, SIGPIPE: 141, SIGHUP: 129 }[sig] ?? 143);
  }

  die(code) {
    this.sys.sched.woke = true;
    this.reject(new Interrupt(code));
  }

  finish(code) {
    if (!this.alive) return;
    for (const fn of this.cleanups.splice(0)) fn();
    for (const n of [...this.nodes]) n.destroy();
    this.alive = false;
    this.code = code;
    this.sys.procs.delete(this.pid);
    this.sys.emit('exit', this);
  }
}

// Runs a program to completion and tidies up after it.
export async function runProgram(sys, program, p) {
  sys.procs.set(p.pid, p);
  sys.emit('spawn', p);
  let code = 0;
  try {
    code = (await program(p)) ?? 0;
  } catch (e) {
    if (e instanceof Interrupt) code = e.code;
    else {
      p.err(`${e.stack && !e.friendly ? `internal error: ${e.message}` : e.message}\n`);
      if (!e.friendly) sys.emit('fault', e);
      code = e.friendly && Number.isInteger(e.code) ? e.code : 1;
    }
  }
  p.finish(code);
  sys.sched.woke = true;
  return code;
}

export class Pipe {
  constructor(sys) {
    this.sys = sys;
    this.buf = '';
    this.closed = false;
    this.broken = false;
    this.wake = null;
  }
  write(s, p) {
    if (this.broken) {
      p?.signal('SIGPIPE');
      return;
    }
    this.buf += s;
    this.poke();
  }
  poke() {
    if (this.wake) {
      const w = this.wake;
      this.wake = null;
      this.sys.sched.woke = true;
      w();
    }
  }
  close() {
    this.closed = true;
    this.poke();
  }
  hangup() {
    this.broken = true;
  }
  // Next line without its newline, or null at the end of the stream.
  async readLine() {
    for (;;) {
      const i = this.buf.indexOf('\n');
      if (i >= 0) {
        const l = this.buf.slice(0, i);
        this.buf = this.buf.slice(i + 1);
        return l;
      }
      if (this.closed) {
        if (!this.buf) return null;
        const l = this.buf;
        this.buf = '';
        return l;
      }
      await new Promise((r) => {
        this.wake = r;
      });
    }
  }
}
