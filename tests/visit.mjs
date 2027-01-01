// node tests/visit.mjs [ADDRESS]   Uses the front page, the lab and the viewers as a visitor does: makes a
// mistake in a model, repairs it, drives, pushes, clicks too fast, and looks whether everything stays in
// the picture. Each step was broken until 26 December 2026, and no other test had noticed it.
// It needs Playwright and a browser, like tests/look.mjs, and takes the same variables.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(`${process.env.PW || process.cwd()}/x.js`)('playwright');
const PORT = 4398;
let home = process.argv[2];
let server = null;
const sleep = (ms) =>
  new Promise((r) => {
    setTimeout(r, ms);
  });
if (!home) {
  server = spawn(process.execPath, ['serve.mjs', String(PORT)], { stdio: 'ignore' });
  home = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) {
    const up = await fetch(home).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    await sleep(100);
  }
}
const b = await chromium.launch({
  channel: process.env.CHANNEL,
  args: process.env.GPU
    ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
const WAIT = 60000;

/** Opens a tool. slow: requests that match arrive late. pages: where it is written down, to close it later. */
async function visit(pages, tool, id, { slow = null, fake = null, press = '', wait = '' } = {}) {
  const p = await (await b.newContext({ viewport: { width: 1100, height: 720 } })).newPage();
  pages.push(p);
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  if (slow)
    await p.route(slow, async (r) => {
      await sleep(2500);
      await r.continue();
    });
  if (fake) await p.route(/api\.github\.com/, (r) => r.fulfill({ json: fake }));
  await p.goto(`${home}/tools/${tool}#${id}`, { waitUntil: 'load' });
  // The stage tells where it is, so that the test can look at the numbers behind the picture.
  await p.evaluate(async () => {
    const m = await import('/js/kit/stage.js');
    const P = Object.values(m).find((x) => x?.prototype?.clearFloor).prototype;
    const f = P.clearFloor;
    P.clearFloor = function (...a) {
      window.stage = this;
      return f.apply(this, a);
    };
  });
  if (press) await p.locator('button', { hasText: press }).click();
  if (wait) await p.waitForSelector(wait, { timeout: WAIT });
  else await p.waitForFunction(() => window.stage?.content?.()?.isEmpty() === false, null, { timeout: WAIT });
  p.tab = (t) => p.locator('.side-tabs button', { hasText: t }).click();
  p.press = (t) => p.locator(`button:visible:has-text("${t}"), button[aria-label="${t}"]`).first().click();
  p.say = (q) =>
    p.evaluate((s) => [...document.querySelectorAll(s)].find((x) => x.offsetParent)?.innerText || '', q);
  return p;
}
/** How far everything is inside the picture, in pixels. Less than 0: something is cut off. */
const margin = (p) =>
  p.evaluate(async () => {
    const T = await import('/vendor/three.js');
    const s = window.stage;
    const box = s.content();
    const c = s.canvas.getBoundingClientRect();
    const q = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      s.toScreen(
        new T.Vector3(
          box[i & 1 ? 'max' : 'min'].x,
          box[i & 2 ? 'max' : 'min'].y,
          box[i & 4 ? 'max' : 'min'].z,
        ),
      ),
    );
    return Math.round(Math.min(...q.flatMap(([x, y]) => [x - c.left, c.right - x, y - c.top, c.bottom - y])));
  });
/** Waits until the camera stands still, then says how far everything is inside. */
async function calm(p) {
  for (let i = 0; i < 60; i++) {
    await sleep(200);
    const still = await p.evaluate(() => {
      const { view, want } = window.stage;
      return Math.abs(view.dist - want.dist) < 0.01 * want.dist && Math.abs(view.pitch - want.pitch) < 0.01;
    });
    if (still) break;
  }
  return margin(p);
}
const slide = async (p, i, f) => {
  const x = await p.locator('.side-panel:not([hidden]) .play-slide input').nth(i).boundingBox();
  await p.mouse.click(x.x + x.width * f, x.y + x.height / 2);
};
const first = (p) =>
  p.evaluate(() => document.querySelectorAll('.side-panel:not([hidden]) output')[1]?.textContent);

/** Scrolls through the section with the robot that grows, as somebody with two finished levels. */
async function road(pages, reducedMotion) {
  const name = `front page, motion ${reducedMotion}`;
  const p = await (await b.newContext({ viewport: { width: 1366, height: 650 }, reducedMotion })).newPage();
  pages.push(p);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(home, { waitUntil: 'load' });
  await p.evaluate(async () => {
    const { store } = await import('/js/core/store.js');
    for (const id of ['l1', 'l2']) store.finish(id, { clean: true, ms: 60000, xp: 100 });
  });
  await p.reload({ waitUntil: 'load' });
  /** Goes to a place on the way through the section, from 0 to 1, and says what is there. */
  const go = (f) =>
    p.evaluate(async (k) => {
      const s = document.querySelector('#road');
      const { top, height } = s.getBoundingClientRect();
      const long = height - s.firstElementChild.offsetHeight;
      scrollTo({ top: scrollY + top - 64 + long * Math.min(k, 0.999), behavior: 'instant' });
      await new Promise((r) => {
        requestAnimationFrame(() => requestAnimationFrame(r));
      });
      const below = document.querySelector('#home-tools').getBoundingClientRect().top + scrollY;
      const box = (q) => document.querySelector(q).getBoundingClientRect();
      const [text, more, list] = [
        box('.road-text'),
        box('#road-list .on .road-more'),
        box('#road-list button'),
      ];
      return [
        document.querySelector('#road-list .on').dataset.track,
        Math.round(below),
        Math.round(more.top), // where the words about a track begin
        text.top >= 64 && text.bottom <= innerHeight && more.bottom <= list.top + 1,
        Math.round(long / 12),
      ];
    }, f);
  await p.waitForFunction(() => document.querySelector('#road-list .on'), null, { timeout: WAIT });
  // The parts above it load late and move it, so this looks for it until the robot is there.
  for (let i = 0; i < 100; i++) {
    await go(0);
    if (await p.evaluate(() => document.querySelector('#road-canvas').width > 320)) break;
    await sleep(600);
  }
  await go(0);
  const seen = [];
  for (let i = 0; i <= 44; i++) seen.push(await go(i / 44));
  const all = await p.evaluate(() =>
    [...document.querySelectorAll('#road-list > li')].map((x) => x.dataset.track),
  );
  const ways = seen.map((x) => x[0]).filter((x, i, a) => x !== a[i - 1]);
  check(`${name}: every track opens on the way down`, ways.join() === all.join(), ways.join(' '));
  const places = [...new Set(seen.map((x) => x[1]))];
  check(`${name}: nothing below it jumps`, places.length === 1, places.join(', '));
  // In December 2026, one turn of the mouse wheel went over three tracks, and nobody could read them.
  const still = [...new Set(seen.map((x) => x[2]))];
  check(`${name}: the words of every track are at the same place`, still.length === 1, still.join(', '));
  check(
    `${name}: and none of them is cut off`,
    seen.every((x) => x[3]),
  );
  check(
    `${name}: every track has more than two turns of the mouse wheel`,
    seen[0][4] >= 220,
    `${seen[0][4]} px`,
  );
  /** How much of the canvas is covered, and whether something is cut off at its edges. */
  const look = () =>
    p.evaluate(() => {
      const c = document.querySelector('#road-canvas');
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let [full, edge] = [0, 0];
      for (let i = 3, x = 0; i < data.length; i += 4, x = (x + 1) % c.width)
        if (data[i] > 250) {
          full++;
          if (!x || x === c.width - 1) edge++;
        }
      return [full / (c.width * c.height), edge];
    });
  // One look only: without a graphics card, reading the picture back takes seconds.
  const settled = async () => {
    await sleep(process.env.GPU ? 2500 : 9000);
    return look();
  };
  const whole = await settled();
  await go(0);
  const bench = await settled();
  check(
    `${name}: the robot grows, and none of it is cut off`,
    whole[0] > 1.6 * bench[0] && !whole[1] && !bench[1],
    `${(100 * bench[0]).toFixed(0)} % of the picture, then ${(100 * whole[0]).toFixed(0)} %`,
  );
  check(`${name}: no error`, !errors.length, errors.join(' | '));
}

const PARTS = {
  // The robot on the front page that grows while somebody scrolls. It once did that only for visitors
  // without progress, and nobody noticed until the owner had finished two levels.
  async 'the road on the front page'(open, pages) {
    await road(pages, 'no-preference');
  },
  // Many computers have animations switched off. The effect was gone there, and the owner's was one of them.
  async 'the road with less motion'(open, pages) {
    await road(pages, 'reduce');
  },
  async 'the block editor'(open) {
    const p = await open('ros2-block-editor', '', { wait: '.bl-node' });
    await p.press('An empty board');
    for (const t of ['Lidar', 'Go around', 'Wheels'])
      await p.locator('.bl-add button', { hasText: t }).click();
    const jack = (name, way) => p.locator(`.bl-node.${name} .bl-jack.${way}`);
    // One line pulled with the mouse, the other one with two clicks.
    const [a, z] = [
      await jack('laser', 'out').boundingBox(),
      await p.locator('.bl-node.avoid').boundingBox(),
    ];
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await p.mouse.down();
    await p.mouse.move(z.x + 20, z.y + 30, { steps: 6 });
    await p.mouse.up();
    await jack('avoid', 'out').click();
    await jack('base', 'in').click();
    check('blocks: connected', /^Connected/.test(await p.say('.bl-say')), await p.say('.bl-say'));
    await p
      .waitForFunction(() => /0\.60 m\/s/.test(document.querySelector('.lab-read').textContent), null, {
        timeout: WAIT,
      })
      .catch(() => {});
    check('blocks: the robot drives', /0\.60 m\/s/.test(await p.say('.lab-read')), await p.say('.lab-read'));
    await p.press('Try it on three floors');
    check('blocks: three floors without a bump', (await p.locator('.bl-tries .good').count()) === 3);
    await sleep(600); // it writes the address when nobody has changed anything for a moment
    const address = p.url();
    await p.reload({ waitUntil: 'load' });
    await p.waitForSelector('.bl-node');
    const blocks = await p.locator('.bl-node').count();
    check(
      'blocks: the address keeps them',
      p.url() === address && blocks === 3,
      `${blocks} blocks, ${p.url() === address ? 'the same address' : 'another address'}`,
    );
    await p.press('Run it with ROS 2');
    await p.waitForSelector('.made-steps', { timeout: WAIT });
    check('blocks: the simulator has the program', /Start the robot/.test(await p.say('.made-steps')));
    /** Lets all steps run, and says how fast the robot turns or drives then. */
    const all = async () => {
      await p.press('Do all steps for me');
      await p.waitForFunction(
        () => /^Done/.test(document.querySelector('.made [role="status"]').textContent),
        null,
        { timeout: WAIT },
      );
      return p.evaluate(() => {
        const r = document.querySelector('.bench').bench.S.sys.robot;
        return Math.abs(r.v) + Math.abs(r.w);
      });
    };
    check('blocks: all steps run, and the robot moves', (await all()) > 0.3);
    // Back to the blocks, another number, and the same again: the package is there already.
    await p.locator('a', { hasText: 'Change what it does' }).click();
    await p.waitForSelector('.bl-node');
    await p.locator('.bl-node.avoid').click({ position: { x: 40, y: 20 } });
    await p.locator('.bl-set input[type="range"]').nth(1).fill('0.3');
    await sleep(500);
    await p.press('Run it with ROS 2');
    await p.waitForSelector('.made-steps', { timeout: WAIT });
    check('blocks: a second time with other numbers', (await all()) > 0.2);
    check(
      'blocks: the program is the new one',
      /v, w = 0\.3, 0\.0/.test(
        await p.evaluate(() => {
          const { sys } = document.querySelector('.bench').bench.S;
          return sys.fs.read(`${sys.fs.home}/ros2_ws/src/my_blocks/my_blocks/pilot.py`);
        }),
      ),
    );
    // The flag: Kit drives to it, and a press on the floor moves it.
    await p.locator('a', { hasText: 'Change what it does' }).click();
    await p.waitForSelector('.bl-node');
    await p.press('Drive to a flag, around the boxes');
    const far = async () => Number(/Flag\s*([\d.]+) m/.exec(await p.say('.lab-read'))?.[1]);
    // Until Kit is there, not for a fixed time: a slow computer without a graphics card needs longer.
    const from = await far();
    const began = Date.now();
    let then = from;
    while (then > 0.4 && Date.now() - began < 90000) {
      await sleep(500);
      then = await far();
    }
    check(
      'blocks: Kit drives all the way to the flag',
      from > 7 && then <= 0.4,
      `${from} m, then ${then} m after ${((Date.now() - began) / 1000).toFixed(0)} s`,
    );
    const plan = await p.locator('.lab-floor .floorplan').boundingBox();
    await p.mouse.click(plan.x + plan.width * 0.1, plan.y + plan.height * 0.3);
    await sleep(900);
    const now = await p.locator('.bl-set input[type="range"]').first().inputValue();
    check('blocks: a press on the floor moves the flag', Math.abs(Number(now)) < 1, `${now} m ahead`);
    check('blocks: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'the route planner'(open) {
    const p = await open('path-planning-simulator', 'open', { wait: '.floorplan' });
    await p.press('Drive');
    await sleep(1200);
    await p.press('Put a box');
    const f = await p.locator('.floorplan').boundingBox();
    await p.mouse.click(f.x + f.width / 2, f.y + f.height / 2);
    check('route: a box is in the way', (await p.locator('.fp-box').count()) === 1, await p.say('.bl-say'));
    await p.press('4×');
    await p
      // The words of the button "Put a box" stay until it is switched off, so the numbers have to say it.
      .waitForFunction(() => /1 of 1/.test(document.querySelector('.lab-read').innerText), null, {
        timeout: 20000,
        polling: 200,
      })
      .catch(() => {});
    await p.press('See it in 3D').catch(() => {});
    await sleep(1500);
    const read = await p.say('.lab-read');
    check('route: it goes around the box and arrives', /1 of 1/.test(read) && /ways\s+1/.test(read), read);
    check('route: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'the dynamics lab'(open) {
    const p = await open('robot-dynamics-simulator', '', { wait: '.lab-verdict' });
    await p.press('Brake');
    check(
      'dynamics: a slippery floor needs more way',
      /0\.763 m for your robot, 0\.21 m/.test(await p.say('.lab-verdict')),
      await p.say('.lab-verdict'),
    );
    await p.press('All normal');
    check('dynamics: normal is normal', /the same for both/.test(await p.say('.lab-verdict')));
    await p.press('Try 24 robots');
    check('dynamics: 24 robots', (await p.locator('.lab-many rect').count()) === 24);
    check('dynamics: no error', !p.errors.length, p.errors.join(' | '));
  },
  // On a phone there are no arrow keys.
  async 'driving on a phone'(open, pages) {
    const c = await b.newContext({ viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true });
    const p = await c.newPage();
    pages.push(p);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${home}/simulator`, { waitUntil: 'load' });
    await p.waitForSelector('.bench-nav', { timeout: WAIT });
    await p.waitForFunction(() => document.querySelector('.bench')?.bench?.S?.ttys?.length, null, {
      timeout: WAIT,
    });
    const T = (i, cmd) =>
      p.evaluate(([k, x]) => document.querySelector('.bench').bench.S.ttys[k].submit(x), [i, cmd]);
    await T(0, 'ros2 launch kit_sim world.launch.py world:=room');
    await sleep(1500);
    await T(1, 'ros2 run teleop_twist_keyboard teleop_twist_keyboard');
    await p.locator('.bench-nav button', { hasText: 'Robot' }).tap();
    await p.waitForSelector('.drive-keys:not([hidden])', { timeout: WAIT });
    const pose = () =>
      p.evaluate(() => {
        const r = document.querySelector('.bench').bench.S.sys.robot;
        return [r.x, r.y, r.th ?? r.a ?? 0, r.w];
      });
    await p.waitForFunction(() => document.querySelector('.bench').bench.S.sys.robot, null, {
      timeout: WAIT,
    });
    await sleep(500);
    const was = await pose();
    const f = await p.locator('.drive-keys button[aria-label="Turn left"]').boundingBox();
    await p.mouse.move(f.x + 20, f.y + 20);
    await p.mouse.down();
    await sleep(1500);
    const during = await pose();
    await p.mouse.up();
    // With a graphics card, it has to stand within 1.2 seconds. Without one, the simulator itself runs in
    // slow motion, and braking takes longer. In both cases it must not start to move again.
    const letGo = Date.now();
    const limit = process.env.GPU ? 1200 : 10000;
    let after = await pose();
    while (Math.abs(after[3]) >= 0.05 && Date.now() - letGo < limit) {
      await sleep(100);
      after = await pose();
    }
    const took = Date.now() - letGo;
    await sleep(700);
    const later = await pose();
    check(
      'phone: the robot turns while a button is held',
      Math.abs(during[3]) > 0.5,
      JSON.stringify([was, during]),
    );
    check(
      'phone: and stops when it is let go',
      Math.abs(after[3]) < 0.05 && Math.abs(later[3]) < 0.05,
      `after ${took} ms, ${JSON.stringify([after, later])}`,
    );
    check('phone: no error', !errors.length, errors.join(' | '));
  },
  async 'a mistake in a model'(open) {
    const p = await open('mujoco-online', 'own');
    await p.press('Edit the model');
    await p.locator('.cm-content').click();
    await p.keyboard.press('Control+End');
    await p.keyboard.type('<oops');
    await p.waitForFunction(() => /line \d+/.test(document.querySelector('.code-wrong')?.textContent), null, {
      timeout: WAIT,
    });
    const text = await p.say('.cm-content');
    check('own model: the mistake is named, and the text is still there', /<\/mujoco>/.test(text));
    check('own model: the last one that worked goes on', await p.evaluate(() => !!window.stage.sys.physics));
    for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
    await p.waitForFunction(() => document.querySelector('.code-wrong')?.hidden, null, { timeout: WAIT });
    await p.waitForFunction(() => window.stage.sys.physics?.time > 0.3, null, { timeout: WAIT });
    await sleep(1500);
    check('own model: it is all in the picture', (await calm(p)) >= 0, `${await margin(p)} px`);
    check('own model: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'arms and their sliders'(open) {
    const p = await open('mujoco-online', 'panda');
    await p.waitForSelector('#panel-control .play-slide');
    const was = await first(p);
    // Waits for the slider, at most as long as a computer without a graphics card needs.
    const until = (f) =>
      p
        .waitForFunction(
          ([same, w]) =>
            (document.querySelectorAll('.side-panel:not([hidden]) output')[1]?.textContent === w) === same,
          [f, was],
          { timeout: 20000 },
        )
        .catch(() => {});
    await slide(p, 1, 0.8);
    await until(false);
    const moved = await first(p);
    await p.press('Start again');
    await until(true);
    check(
      'Panda: "Start again" also sets the sliders back',
      moved !== was && (await first(p)) === was,
      `${was}, ${moved}`,
    );
    await p.press('Move them all');
    let least = 999;
    for (let i = 0; i < 8; i++) {
      await sleep(500);
      if (i > 2) least = Math.min(least, await margin(p));
    }
    check('Panda: it stays in the picture while it moves', least > -40, `${least} px`);
    await p.tab('Curves');
    const names = await p.evaluate(() =>
      [...document.querySelectorAll('.curve-picks select')].map((x) => x.value),
    );
    check('Panda: the curves show something', names.every(Boolean), names.join(', '));
    check('Panda: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'a dog'(open) {
    const p = await open('mujoco-online', 'go2');
    await p.waitForSelector('.pad');
    const x = () => p.evaluate(() => window.stage.sys.physics.d.qpos[0]);
    const was = await x();
    await p.locator('.app-view canvas').hover();
    await p.keyboard.down('w');
    await p
      .waitForFunction((a) => window.stage.sys.physics.d.qpos[0] > a + 0.8, was, { timeout: WAIT })
      .catch(() => {});
    await p.keyboard.up('w');
    check('Go2: walks with the key W', (await x()) > was + 0.5, `${((await x()) - was).toFixed(2)} m`);
    await p.press('Start again');
    await sleep(700);
    check(
      'Go2: stands after "Start again"',
      await p.evaluate(() => window.stage.sys.physics.d.qpos[2] > 0.24),
    );
    // On its back it cannot get up by itself.
    await p.evaluate(() => window.stage.sys.physics.d.qpos.set([0, 1, 0, 0], 3));
    await p.waitForSelector('.lab-fell:not([hidden])', { timeout: WAIT });
    await p.press('Stand it up');
    await p.waitForSelector('.lab-fell', { state: 'hidden', timeout: WAIT });
    check('Go2: somebody helps it up', await p.evaluate(() => window.stage.sys.physics.d.qpos[2] > 0.2));
    check('Go2: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'what falls'(open) {
    const p = await open('mujoco-online', 'dominoes');
    const tabs = await p.evaluate(() =>
      [...document.querySelectorAll('.side-tabs button')]
        .filter((x) => x.offsetParent)
        .map((x) => x.textContent),
    );
    check('Dominoes: no empty tab', tabs.join() === 'Control,World,Curves', tabs.join());
    check('Dominoes: everything is in the picture', (await calm(p)) >= 0, `${await margin(p)} px`);
    await p.press('Top');
    await sleep(500);
    check('Dominoes: also from above', (await calm(p)) >= -20, `${await margin(p)} px`);
    check('Dominoes: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'clicks that are too fast'(open) {
    const [l, v] = await Promise.all([
      open('mujoco-online', 'tower', { slow: /physics-panda|robotfiles/ }),
      open('urdf-viewer', 'table', { slow: /model-fr3|robotfiles/ }),
    ]);
    const two = async (p, a, c) => {
      const click = (t) => p.locator('.gal-item', { hasText: t }).evaluate((x) => x.click());
      await click(a);
      await sleep(400);
      await click(c);
      await sleep(7000);
    };
    await Promise.all([two(l, 'Franka Panda', 'Dominoes'), two(v, 'Franka FR3', 'Desk lamp')]);
    check('lab: the last click counts', /ball rolls/.test(await l.say('.lab-say')), await l.say('.lab-say'));
    const name = await v.evaluate(() => window.stage.parsed.name);
    check('viewer: the last click counts', name === 'lamp', name);
  },
  async 'the text of a robot'(open) {
    const p = await open('urdf-viewer', 'lamp');
    await p.tab('Code');
    check('lamp: no field for arguments that it does not have', !(await p.say('.code-top .field')));
    await p.locator('.cm-content').click();
    await p.keyboard.press('Control+End');
    await p.keyboard.type('<oops');
    await p.waitForSelector('.code-wrong:not([hidden])', { timeout: WAIT });
    const mark = await p.evaluate(() => document.querySelector('#tab-check i:not([hidden])')?.className);
    check(
      'lamp: a mistake is shown beside the text and at "Check"',
      mark === 'error',
      await p.say('.code-wrong'),
    );
    for (let i = 0; i < 5; i++) await p.keyboard.press('Backspace');
    await p.waitForSelector('.code-wrong', { state: 'hidden', timeout: WAIT });
    check('lamp: and goes away when it is repaired', true);
  },
  async 'a recording'(open) {
    const p = await open('rosbag-viewer', '', { press: 'Show me an example' });
    await p.waitForFunction(() => window.stage.mapMesh?.visible, null, { timeout: WAIT });
    check(
      'recording: the example plays by itself',
      !!(await p.locator('button[aria-label="Pause"]').count()),
    );
    await p.press('Pause');
    const ways = [];
    for (const t of ['Top', 'Fit']) {
      await p.press(t);
      await sleep(400);
      ways.push([t, await calm(p), await p.evaluate(() => window.stage.want.dist)]);
    }
    check(
      'recording: "Top" and "Fit" show the whole map, not only the robot',
      ways.every((x) => x[1] >= 0 && x[2] > 4),
      ways.map(([a, m, d]) => `${a}: ${m} px, ${d.toFixed(1)} m away`).join(', '),
    );
    check('recording: no error', !p.errors.length, p.errors.join(' | '));
  },
  async 'a project without a robot'(open) {
    const p = await open('urdf-viewer', 'lamp', { fake: { tree: [{ type: 'blob', path: 'README.md' }] } });
    await p.press('Your robot');
    await p.locator('.hub input').fill('https://github.com/somebody/empty');
    await p.locator('.hub button').click();
    await p.waitForSelector('.lab-wait:not([hidden])', { timeout: WAIT });
    const text = await p.say('.lab-wait');
    check(
      'an empty project: the page says why there is nothing to see',
      /no \.urdf and no \.xacro/.test(text),
    );
    check('and shows no sliders of the robot before', !(await p.say('.joint-list .play-slide')));
  },
  async 'views of a robot'(open) {
    const p = await open('urdf-viewer', 'so101');
    await p.waitForSelector('.tool-load', { state: 'hidden', timeout: WAIT });
    const far = () => p.evaluate(() => window.stage.want.dist);
    await sleep(1500);
    await calm(p);
    const start = await far();
    const ways = [];
    for (const t of ['Top', 'Fit']) {
      await p.press(t);
      await sleep(400);
      ways.push([t, await calm(p)]);
    }
    const size = await far();
    check(
      'SO-101: the first view is the one that "Fit" brings back',
      Math.abs(start / size - 1) < 0.02,
      `${start.toFixed(2)} m, ${size.toFixed(2)} m`,
    );
    check(
      'SO-101: "Top" and "Fit" show all of it, and not from far away',
      ways.every((x) => x[1] >= 0) && size < 2.5,
      `${ways.join(' ')}, ${size.toFixed(1)} m away`,
    );
    await p.press('Frames');
    await p.waitForFunction(() => document.querySelectorAll('.tags span:not([hidden])').length > 2, null, {
      timeout: WAIT,
    });
    await sleep(500);
    const over = await p.evaluate(() => {
      const r = [...document.querySelectorAll('.tags span:not([hidden])')].map((x) =>
        x.getBoundingClientRect(),
      );
      let k = 0;
      r.forEach((a, i) =>
        r.slice(i + 1).forEach((c) => {
          if (a.left < c.right - 2 && c.left < a.right - 2 && a.top < c.bottom - 2 && c.top < a.bottom - 2)
            k++;
        }),
      );
      return [r.length, k];
    });
    check(
      'SO-101: the names of the frames do not cover each other',
      over[0] > 2 && over[1] === 0,
      `${over[0]} names, ${over[1]} on top of others`,
    );
    await p.press('Move all');
    let least = 999;
    for (let i = 0; i < 10; i++) {
      await sleep(400);
      if (i > 2) least = Math.min(least, await margin(p));
    }
    check('SO-101: "Move all" stays in the picture', least >= 0, `${least} px`);
    check('SO-101: no error', !p.errors.length, p.errors.join(' | '));
  },
};
const want = process.argv.slice(3);
const jobs = Object.entries(PARTS).filter(([k]) => !want.length || want.some((w) => k.includes(w)));
await Promise.all(
  Array.from({ length: 3 }, async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()) {
      const pages = [];
      await j[1]((...a) => visit(pages, ...a), pages).catch((e) =>
        check(j[0], false, e.message.split('\n')[0]),
      );
      // Without a graphics card, a scene that goes on would take the time of all the others.
      await Promise.all(pages.map((p) => p.context().close()));
    }
  }),
);
await b.close();
server?.kill();
console.log(bad ? `${bad} of ${n} steps went wrong` : `A visit: ${n} steps, everything works`);
process.exit(bad ? 1 : 0);
