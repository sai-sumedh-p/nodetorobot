// Runs the programs behind a challenge result once more: on a fresh simulated
// computer, out of sight, and as fast as this computer can. The first run gets
// the same random numbers as the original, the others get new ones.
import { createMachine } from '../engine/index.js';
import '../sim/index.js';
import { Session } from './session.js';
import { Trial } from './trial.js';

async function workers(sys) {
  const [{ PyClient }, { CppClient }, links] = await Promise.all([
    import('../py/client.js'),
    import('../cpp/client.js'),
    import('./links.js'),
  ]);
  sys.py = new PyClient(sys, links.python);
  sys.cpp = new CppClient(sys, links.cplusplus);
  await links.python.start();
}

export async function replay(
  def,
  proof,
  { seeds = [proof.seed, 101, 202], on = () => {}, stop = () => false, attach = workers } = {},
) {
  let made = null;
  const S = new Session({ id: `replay-${def.id}`, def, makeSys: (o) => (made = createMachine(o)) });
  await S.start();
  await attach(made);
  const { sys } = S;
  const out = [];
  // Lets lab time pass until something is over, without freezing the page.
  const until = async (ok, ms) => {
    const end = sys.sched.now + ms;
    let t = performance.now();
    while (!ok() && sys.sched.now < end && !stop()) {
      await sys.sched.run(100);
      if (performance.now() - t > 30) {
        await new Promise((r) => {
          setTimeout(r);
        });
        t = performance.now();
      }
    }
    return ok();
  };
  try {
    sys.fs.import(proof.files);
    if (Object.keys(proof.files).some((p) => /^\/home\/kit\/ros2_ws\/src\/.*package\.xml$/.test(p))) {
      on({ text: 'Building the packages…' });
      const t = sys.newTty({ cols: 120 });
      t.quiet = true;
      await t.boot();
      t.submit('cd ~/ros2_ws && colcon build');
      await until(() => t.busy, 2000);
      await until(() => !t.busy, 900000);
      if (t.log.at(-1)?.code) return [{ fail: 'The packages could not be built.' }];
    }
    const T = new Trial(S, def, def.judge);
    const built = Object.keys(proof.files).some((p) => p.startsWith('/home/kit/ros2_ws/src/'));
    T.run = proof.run.map((x) => ({
      ...x,
      c: built ? `[ -f ~/ros2_ws/install/setup.bash ] && . ~/ros2_ws/install/setup.bash; ${x.c}` : x.c,
    }));
    for (const [i, seed] of seeds.entries()) {
      T.start(seed);
      await until(() => T.state !== 'idle', 500);
      while (T.state !== 'idle' && !stop()) {
        await until(() => T.state === 'idle', 1000);
        on({ n: i + 1, of: seeds.length, text: T.live });
      }
      if (stop()) {
        T.cancel();
        return out;
      }
      out.push(T.last);
      on({ n: i + 1, of: seeds.length, last: T.last });
      await until(() => false, 300);
    }
    return out;
  } finally {
    S.dispose();
  }
}
