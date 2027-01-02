// Background programs share the simulated machine, without occupying a visible terminal.
export async function prepareLab(sys, commands) {
  const temporary = [];
  const background = [];
  for (const step of commands) {
    const { command, duration = 900, interrupt } = typeof step === 'string' ? { command: step } : step;
    const t = sys.newTty({ cols: 120 });
    await t.boot();
    t.submit(command);
    await sys.sched.run(duration);
    // Build and test can be waiting for a worker to finish loading. Yield to the
    // worker between clock advances instead of assuming a fixed load time.
    if (step.finish) {
      const deadline = performance.now() + 90000;
      while (t.busy && performance.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 10));
        await sys.sched.run(200);
      }
      if (t.busy || t.log.at(-1)?.code !== 0)
        throw new Error('Could not finish ' + command + '. Start again to retry.');
    }
    if (interrupt) {
      t.interrupt();
      for (let i = 0; i < 100 && t.busy; i++) await sys.sched.run(20);
    }
    if (step.temporary) temporary.push(t);
    else if (t.busy && !interrupt) background.push(t);
    sys.ttys = sys.ttys.filter((x) => x !== t);
  }
  for (const t of temporary) {
    t.interrupt();
    await sys.sched.run(500);
  }
  return background;
}
