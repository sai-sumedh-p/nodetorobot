// node tests/look.mjs [ADDRESS]   Looks at the robots of the viewer as a person would: is every
// piece of the robot visible, or does the floor hide some of it? Is the whole robot in the picture,
// above the buttons? It needs Playwright and a browser, so it is not part of "npm test":
//   npm i --no-save playwright && npx playwright install chromium && node tests/look.mjs
// PW=folder names another place where Playwright is, CHANNEL=msedge an installed browser.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';

const { chromium } = createRequire(`${process.env.PW || process.cwd()}/x.js`)('playwright');
const PORT = 4397;
let home = process.argv[2];
let server = null;
if (!home) {
  server = spawn(process.execPath, ['serve.mjs', String(PORT)], { stdio: 'ignore' });
  home = `http://localhost:${PORT}`;
  for (let i = 0; i < 50; i++) {
    if (
      await fetch(home).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await new Promise((r) => {
      setTimeout(r, 100);
    });
  }
}
const ROBOTS = [
  'TurtleBot3',
  'TurtleBot 4',
  'Franka FR3',
  'Kinova Gen3',
  'Unitree Go2',
  'Desk lamp',
  'Table',
  'Reach',
  'SO-101',
];
const SIZES = [
  [1000, 640],
  [390, 800],
];
const b = await chromium.launch({
  channel: process.env.CHANNEL,
  args: process.env.GPU
    ? ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let bad = 0;

/** Runs in the page. How much of the robot does the floor hide, and where is it in the picture? */
async function look() {
  const s = window.stage;
  if (!s?.model) return null;
  const T = await import('/vendor/three.js');
  const parts = s.model.children.flatMap((g) => g.children);
  const size = s.r.getDrawingBufferSize(new T.Vector2());
  const target = new T.WebGLRenderTarget(size.x, size.y);
  const white = new T.MeshBasicMaterial({ color: '#ffffff', side: T.DoubleSide });
  const black = new T.MeshBasicMaterial({ color: '#000000', side: T.DoubleSide });
  const mine = new Set(parts);
  const was = [];
  s.scene.traverse((o) => {
    was.push([o, o.material, o.visible]);
    if (!o.material) return;
    if (o.isMesh) o.material = mine.has(o) ? white : black;
    else o.visible = false;
  });
  const back = s.scene.background;
  s.scene.background = new T.Color('#000000');
  const count = () => {
    s.r.setRenderTarget(target);
    s.r.render(s.scene, s.cam);
    const px = new Uint8Array(size.x * size.y * 4);
    s.r.readRenderTargetPixels(target, 0, 0, size.x, size.y, px);
    let n = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 127) n++;
    return n;
  };
  const seen = count();
  s.world.visible = false;
  const all = count();
  for (const [o, m, v] of was) {
    if (m) o.material = m;
    o.visible = v;
  }
  s.scene.background = back;
  s.r.setRenderTarget(null);
  target.dispose();
  const box = new T.Box3().setFromObject(s.model);
  const c = s.canvas.getBoundingClientRect();
  const q = [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
    s.toScreen(
      new T.Vector3(box[i & 1 ? 'max' : 'min'].x, box[i & 2 ? 'max' : 'min'].y, box[i & 4 ? 'max' : 'min'].z),
    ),
  );
  const bar = [...document.querySelectorAll('.layers, .layer-bar')]
    .map((x) => x.getBoundingClientRect())
    .find((r) => r.height);
  return {
    name: s.parsed.name,
    lost: parts.filter((m) => m.material.wireframe).length,
    still: Math.abs(s.view.dist - s.want.dist) < 0.01 && s.view.target.distanceTo(s.want.target) < 0.01,
    // What still moves: the camera and the floor.
    pose: [s.want.dist, ...s.want.target.toArray(), s.world.position.z].map((x) => x.toFixed(3)).join(' '),
    hidden: all ? 1 - seen / all : 1,
    all,
    out: Math.min(
      ...q.map((x) => x[0] - c.left),
      ...q.map((x) => c.right - x[0]),
      ...q.map((x) => x[1] - c.top),
    ),
    under: (bar ? bar.top : c.bottom) - Math.max(...q.map((x) => x[1])),
  };
}

await Promise.all(
  SIZES.map(async ([width, height]) => {
    const p = await b.newPage({ viewport: { width, height } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(`${home}/tools/urdf-viewer`, { waitUntil: 'load' });
    await p.evaluate(async () => {
      const m = await import('/js/kit/stage.js');
      const P = Object.values(m).find((x) => x?.prototype?.clearFloor).prototype;
      const f = P.clearFloor;
      P.clearFloor = function (...a) {
        window.stage = this;
        return f.apply(this, a);
      };
    });
    for (const name of ROBOTS) {
      const was = (await p.evaluate(() => window.stage?.parsed?.name)) || '';
      await p.locator('button, a').filter({ hasText: name }).first().click();
      let r = null;
      for (let i = 0; i < 60; i++) {
        await p.waitForTimeout(250);
        const [now, lost] = await p.evaluate(() => [
          window.stage?.parsed?.name,
          window.stage?.model?.children.flatMap((g) => g.children).filter((m) => m.material.wireframe).length,
        ]);
        if (now && now !== was && !lost) break;
      }
      // Without a graphics card everything moves slowly, so wait until nothing moves any more.
      let calm = 0;
      let pose = '';
      for (let i = 0; i < 60 && calm < 4; i++) {
        await p.waitForTimeout(250);
        r = await p.evaluate(look);
        calm = r?.still && r.pose === pose ? calm + 1 : 0;
        pose = r?.pose;
      }
      const why = [];
      if (!r?.all) why.push('nothing of it is visible');
      else {
        if (r.lost) why.push(`${r.lost} shapes are missing`);
        if (r.hidden > 0.004) why.push(`the floor hides ${(r.hidden * 100).toFixed(0)} % of it`);
        if (r.out < 0) why.push('it does not fit into the picture');
        if (r.under < 0) why.push('the buttons cover it');
      }
      why.push(...errors.splice(0));
      if (why.length) bad++;
      console.log(
        `${why.length ? 'FAIL' : 'ok  '} ${`${width} wide`.padEnd(10)} ${name.padEnd(12)} ${why.join(', ')}`,
      );
    }
    await p.close();
  }),
);
await b.close();
server?.kill();
console.log(bad ? `${bad} pictures are wrong` : 'Every robot is completely visible.');
process.exit(bad ? 1 : 0);
