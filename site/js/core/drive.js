// Drives a simulated machine in real time while it is on screen.
export function drive(sys, { onFrame } = {}) {
  let raf = 0;
  let last = performance.now();
  let busy = false;
  let on = true;
  const tick = (t) => {
    if (!on) return;
    raf = requestAnimationFrame(tick);
    const dt = Math.min(120, t - last);
    last = t;
    if (!busy && !sys.sched.paused) {
      busy = true;
      sys.sched.run(dt * sys.sched.speed).then(
        () => {
          busy = false;
        },
        (e) => {
          busy = false;
          console.error(e);
        },
      );
    }
    onFrame?.(dt / 1000);
  };
  raf = requestAnimationFrame(tick);
  return {
    stop() {
      on = false;
      cancelAnimationFrame(raf);
    },
    start() {
      if (on) return;
      on = true;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    },
    get on() {
      return on;
    },
  };
}
// Runs a driven machine only while its element is on the screen.
export function watch(el, d) {
  const io = new IntersectionObserver(
    (es) => {
      const on = es.some((e) => e.isIntersecting);
      if (on) d.start();
      else d.stop();
    },
    { rootMargin: '80px' },
  );
  io.observe(el);
  const hide = () => {
    if (document.hidden) d.stop();
  };
  document.addEventListener('visibilitychange', hide);
  return () => {
    io.disconnect();
    document.removeEventListener('visibilitychange', hide);
    d.stop();
  };
}
// Types a command into a terminal, key by key, as a person would.
export async function type(tty, text, ok, ms) {
  for (const c of text) {
    if (!ok() || tty.busy) return;
    tty.input(c);
    await new Promise((r) => {
      setTimeout(r, ms);
    });
  }
  if (ok()) tty.input('\r');
}
