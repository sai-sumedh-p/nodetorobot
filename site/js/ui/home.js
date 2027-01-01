// The front page. draw() fills in everything that is text, so that it can also
// run when the site is built. mountHome() then brings it to life: the robot, the
// terminal, the road and the graph.
import { $, $$, fill, h, icon, inline, md, paint } from './dom.js';
import { makerCard } from './maker.js';
import { picture } from './pics.js';
import { MEASURED } from '../content/measured.js';
import { TOOLS } from '../content/tools.js';
import { PART_COUNT, TRACKS, trackNo } from '../content/tracks.js';
import { BOSSES, TOTAL_HOURS, code, hoursOf, titleOf } from '../content/levels.js';
import { account, available as accounts, ways } from '../core/account.js';
import { drive, type, watch } from '../core/drive.js';
import { store } from '../core/store.js';
import { began, welcome } from './today.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
/** The part of each track that stands for it in the bar at the top. */
const FACE = {
  l: 'l4',
  p: 'p7',
  a: 'a1',
  b: 'b1',
  c: 'c3',
  x: 'x6',
  d: 'd4',
  e: 'e1',
  f: 'f2',
  g: 'g1',
  m: 'm6',
  h: 'h4',
};
const hours = (n) => {
  const half = Math.max(0.5, Math.round(n * 2) / 2);
  return `${half} ${half > 1 ? 'hours' : 'hour'}`;
};

/** Everything that is text and pictures. Can be called again at any time. */
export function draw() {
  fill(
    $('#hero-parts'),
    TRACKS.map((r) =>
      h(
        'li',
        {},
        h(
          'a',
          { href: `#track-${r.id}`, 'data-part': FACE[r.id] },
          h('span', { 'data-spot': '' }),
          h('b', {}, h('i', {}, `${trackNo(r)} `), r.name),
        ),
      ),
    ),
  );
  $('#path-lede').textContent =
    `${TRACKS.length} tracks, ${PART_COUNT} levels, about ${TOTAL_HOURS} hours, or twice as long if everything is new to you. Every level adds a part to Kit.`;
  fill($('#road-list'), TRACKS.map(stop));
  if (chosen) unfold(chosen);
  what();
  doors();
  shelf();
  own();
  building();
  measured();
  tickets();
  fill($('#maker'), makerCard());
  fill(
    $('#faq-list'),
    FAQ.map(([q, a]) => h('details', {}, h('summary', {}, q), h('div', { html: md(a) }))),
  );
  fill(
    $('#proof-code'),
    paint('py', CODE)
      .split('\n')
      .map((l, i) => h('div', { 'data-n': i, html: l || ' ' })),
  );
}

/** Waits until the browser has nothing more urgent to do. */
const calm = () =>
  new Promise((r) => {
    if (globalThis.requestIdleCallback) requestIdleCallback(() => r(), { timeout: 1500 });
    else setTimeout(r, 200);
  });
/** Waits until an element is in the picture, or almost. */
const near = (el, rootMargin) =>
  new Promise((r) => {
    const io = new IntersectionObserver(
      (list) => {
        if (!list.some((e) => e.isIntersecting)) return;
        io.disconnect();
        r();
      },
      { rootMargin },
    );
    io.observe(el);
  });

/** The five panels under "What you do here". One can be seen at a time. */
const PANELS = ['proof', 'own', 'build', 'broken', 'measured'];
function openPanel(id) {
  for (const p of PANELS) {
    const on = p === id;
    $(`#${p}`).hidden = !on;
    const tab = $(`#tab-${p}`);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
  }
}
function panels() {
  for (const p of PANELS) {
    $(`#${p}`).setAttribute('role', 'tabpanel');
    $(`#${p}`).setAttribute('aria-labelledby', `tab-${p}`);
    $(`#tab-${p}`).onclick = () => openPanel(p);
  }
  $('#inside-tabs').onkeydown = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const i = PANELS.findIndex((p) => !$(`#${p}`).hidden);
    const to = PANELS[(i + step + PANELS.length) % PANELS.length];
    openPanel(to);
    $(`#tab-${to}`).focus();
  };
  openPanel(PANELS[0]);
  document.documentElement.classList.add('panels'); // from here on, the attribute "hidden" says it
}

let started = false;
/** Shows the front page. part: the place to scroll to, such as "faq" or "track-c". */
export function mountHome(part = 'home') {
  const copy = $('.hero-copy');
  if (began() || account.classMember) welcome(copy, account.classMember);
  if (!started) {
    let member = account.classMember;
    account.on(() => {
      if (member === account.classMember) return;
      member = account.classMember;
      welcome(copy, member);
    });
  }
  if (!started) {
    started = true;
    draw();
    panels();
    const failed = () =>
      fill(
        $('#hero-status'),
        'Kit could not start. Check the connection to the site. ',
        h('button', { type: 'button', class: 'mini', onclick: () => location.reload() }, 'Reload page'),
      );
    requestAnimationFrame(() => {
      async function prepare() {
        const [{ Runner }, { studio }] = await Promise.all([
          import('../kit/runner.js'),
          import('../kit/studio.js'),
        ]);
        await calm();
        if (!studio()) document.body.classList.add('no-3d');
        else new Runner($('#hero-frame'), { color: '#ffc21a', shade: 0.34, tints: true });
        // A picture of the robot is there already. The living one takes a while on a phone, so it comes
        // when somebody can see it, and when nothing else is going on.
        near($('.hero-demo'), '60px').then(calm).then(hero).catch(failed);
        near($('#proof'), '400px').then(calm).then(proof);
      }
      prepare().catch(failed);
    });
    road();
  }
  if (PANELS.includes(part)) openPanel(part);
  if (part.startsWith('track-')) requestAnimationFrame(() => visit(part.slice(6)));
}

// ---- hero: a real simulated computer with the robot running ----
async function hero() {
  const [{ createMachine }, , { Stage }, { smallTerminals }, { makeParts }] = await Promise.all([
    import('../engine/index.js'),
    import('../sim/index.js'),
    import('../kit/stage.js'),
    import('./terminal.js'),
    import('../kit/studio.js'),
  ]);
  await makeParts(); // the robot further down needs them, too
  // Whoever scrolls on at once shall not wait for something that is no longer in the window.
  const seen = () => near($('.hero-demo'), '60px').then(calm);
  await seen();
  const { inlineWindows, available } = await import('./terminal-actions.js');
  const sys = createMachine();
  const bg = sys.newTty({ cols: 100 });
  await bg.boot();
  bg.submit('ros2 launch kit_sim world.launch.py world:=room');
  const tty = sys.newTty({ cols: 80, rows: 9 });
  await tty.boot();
  await seen();
  const stage = new Stage($('#hero-canvas'), sys, {
    theme: 'green',
    layers: { scan: true, trail: true },
    camera: { yaw: 0.62, pitch: 0.42, dist: 1.5 },
  });
  stage.gentle = true;
  // Beyond the floor, the living picture is transparent. So the still one behind it goes away as soon as the
  // robot has been painted, and comes back if the graphics card gives up.
  const area = $('.hero-stage');
  let painted = 0;
  $('#hero-canvas').addEventListener('webglcontextlost', () => {
    painted = -Infinity;
    area.classList.remove('alive');
  });
  const tools = inlineWindows(sys, area);
  watch(
    area,
    drive(sys, {
      onFrame: (dt) => {
        stage.render(dt);
        tools.frame(dt);
        if (++painted === 3) area.classList.add('alive');
      },
    }),
  );
  const bar = $('#hero-term .term-hint');
  const status = $('#hero-status');
  const t = await smallTerminals($('#hero-xterm'), tty, bar, {
    size: innerWidth < 500 ? 12.5 : 14,
    label: 'Live ROS 2 terminal',
  });
  const T = 'geometry_msgs/msg/Twist';
  const chips = [
    [
      'Drive in a circle',
      `ros2 topic pub -r 10 -t 70 -p 35 /cmd_vel ${T} "{linear: {x: 0.35}, angular: {z: 0.9}}"`,
    ],
    ['Spin round', `ros2 topic pub -r 10 -t 32 -p 32 /cmd_vel ${T} "{angular: {z: 2.0}}"`],
    ['List topics', 'ros2 topic list'],
    ['Read the lidar', 'ros2 topic echo /scan --once --no-arr'],
    ['Drive with keys', 'ros2 run teleop_twist_keyboard teleop_twist_keyboard'],
  ];
  let touched = false;
  let auto = false; // the page is typing its own example
  let turn = 0; // only the button pressed last may type
  const clear = (tty) => {
    if (tty.pending || tty.search) tty.interrupt();
    tty.input('\x05\x15'); // to the end of the line, then delete all of it
  };
  // Whoever takes over the keyboard gets an empty line, not half of our example.
  const takeOver = () => {
    touched = true;
    if (auto && !tty.busy) clear(tty);
    auto = false;
  };
  const run = async (cmd) => {
    const mine = ++turn;
    takeOver();
    const target = await available(t.tty, cmd, () => t.add());
    if (!target || mine !== turn) return;
    if (!target.busy) clear(target);
    type(target, cmd, () => mine === turn, 6);
    t.focus();
  };
  status.textContent = 'Choose Drive in a circle to move Kit, or type a command.';
  $('#hero-chips').append(
    ...chips.map(([label, cmd]) => h('button', { type: 'button', onclick: () => run(cmd) }, label)),
  );
  $('#hero-xterm').addEventListener('pointerdown', takeOver);
  $('#hero-xterm').addEventListener('keydown', takeOver, true);
  if (!reduce.matches)
    setTimeout(() => {
      if (touched || tty.mode !== 'prompt') return;
      auto = true;
      type(tty, chips[0][1], () => !touched, 17).then(() => {
        auto = false;
      });
    }, 1500);
}

// ---- what ROS 2 is ----
export const ROBOT_PIC = `size 580x330
icon lidar 6,22 72 steel
node read 98,26 158x66 "Read the laser" yellow
icon camera 6,150 72 ivory
node see 98,152 158x66 "Read the camera" pink
node plan 380,84 172x74 "Decide|where to go" blue
node mot 380,246 172x66 "Turn the wheels" lime
icon wheel 288,242 74 orange
line read plan "/scan" dots=4 time=1.6 dx=-4 dy=-20
line see plan "/image" dots=2 time=2.4 dx=0 dy=30
line plan mot "/cmd_vel" dots=3 time=1.3 dx=48
text 8,290 "Each box is a program." bold
text 8,313 "ROS 2 calls it a node." mute`;
export const WAYS = [
  [
    'topics',
    'Topic',
    'Like a radio station. One program sends all the time, and everyone who is interested listens.',
    'Laser readings, camera pictures, drive commands',
    `size 260x130
node a 6,40 74x50 "Sender" yellow size=14
node b 180,6 74x42 "Listener" white size=14
node c 180,82 74x42 "Listener" white size=14
line a b dots=3 time=1.4
line a c dots=3 time=1.4`,
  ],
  [
    'services',
    'Service',
    'Like a question at a counter. You ask once and get one answer.',
    'Switch on a lamp, take a photo, save the map',
    `size 260x130
node a 6,40 84x50 "You ask" white size=14
node b 170,40 84x50 "It answers" red size=14
line a b bend=26 dots=1 time=2.6 "question" dy=-10 size=14
line b a bend=26 dots=1 time=2.6 dot=red "answer" dy=22 size=14`,
  ],
  [
    'actions',
    'Action',
    'Like ordering a pizza. It takes a while, you see how far it is, and you can cancel.',
    'Drive to the kitchen, pick up the box',
    `size 260x130
node a 6,40 84x50 "Your goal" white size=14
node b 170,40 84x50 "Long job" blue size=14
line a b dots=1 time=3 "goal" size=14 bend=26 dy=-10
line b a dots=4 time=1.6 dot=lime "progress, result" bend=26 dy=22 size=14`,
  ],
  [
    'parameters',
    'Parameter',
    'Like the knobs on an oven. Settings of one program that you can turn while it runs.',
    'Top speed, camera brightness, safety distance',
    `size 260x130
node a 84,20 92x90 "" teal
disc 112,62 15 white
path "M112 62L104 52" width=4
disc 148,62 15 white
path "M148 62L158 54" width=4
text 130,98 "settings" size=13 anchor=middle bold color=#1a1712`,
  ],
];
function what() {
  fill(
    $('#what-pic'),
    picture(
      ROBOT_PIC,
      'Four programs on a robot. The laser and camera programs send what they see to a program that decides where to go, and that one tells the wheels what to do.',
    ),
  );
  fill(
    $('#ways'),
    WAYS.map(([id, name, like, eg, pic]) =>
      h(
        'a',
        { class: 'way', href: `#concepts/${id}` },
        picture(pic, `${name}: ${like}`),
        h('b', {}, name),
        h('span', {}, like),
        h('small', {}, `For example: ${eg.charAt(0).toLowerCase()}${eg.slice(1)}.`),
      ),
    ),
  );
}

// ---- the road: twelve tracks, and a robot that grows with them ----

/** One track: a line in the list, and what it says about itself, which has its place above the list. */
function stop(r) {
  const id = r.id;
  const done = r.parts.filter((_, i) => store.fitted().has(`${id}${i + 1}`)).length;
  const all = r.parts.length;
  return h(
    'li',
    { id: `track-${id}`, 'data-track': id },
    h(
      'button',
      {
        type: 'button',
        'aria-expanded': 'false',
        'aria-controls': `road-${id}`,
        onclick: () => visit(id),
      },
      h('i', {}, String(trackNo(r))),
      h('b', {}, r.name),
      done === all && h('span', { class: 'road-done', title: 'Done' }, icon('check', 15)),
    ),
    h(
      'div',
      { class: 'road-more', id: `road-${id}`, hidden: true },
      h('h3', {}, h('i', {}, `${trackNo(r)} `), r.name),
      h(
        'p',
        { class: 'road-size' },
        `${done ? `${done} of ${all}` : all} levels${done ? ' done' : ''}, ${hours(hoursOf(r))}`,
      ),
      h('p', {}, h('strong', {}, 'After this: '), r.can),
      h(
        'p',
        { class: 'road-levels' },
        r.parts.map((_, i) => {
          const l = `${id}${i + 1}`;
          return h('a', { href: `#${l}` }, `${code(l)} ${titleOf(l)}`);
        }),
      ),
      h('a', { class: 'btn', href: `#${id}1` }, icon('play', 16), `Start track ${trackNo(r)}`),
    ),
  );
}

let chosen = null;
let robot = null; // moves the 3D robot to a track, when it has loaded
/** Shows the details of this track, and hides those of the others. */
function unfold(id) {
  for (const li of $$('#road-list > li')) {
    const on = li.dataset.track === id;
    li.classList.toggle('on', on);
    li.querySelector('button').setAttribute('aria-expanded', String(on));
    li.querySelector('.road-more').hidden = !on;
  }
}
/** Opens one track, in its colour. */
function choose(id) {
  if (chosen === id) return;
  chosen = id;
  const { color, ink } = TRACKS.find((x) => x.id === id);
  const section = $('#road');
  section.style.setProperty('--run', color);
  section.style.setProperty('--run-ink', ink);
  unfold(id);
}

const BAR = 64; // the height of the bar at the top of the page
const READY = 0.6; // the part of its way after which a track has all its parts, and only waits to be read
/**
 * The section stands still in the window while somebody scrolls through it, and every track gets the same
 * piece of that way. step: this piece in pixels, or 0 in a window that is too low for it.
 */
function way() {
  const section = $('#road');
  const { top, height } = section.getBoundingClientRect();
  const step = (height - section.firstElementChild.offsetHeight) / TRACKS.length;
  return { step: step > 50 ? step : 0, gone: BAR - top };
}
/** Goes to a track: to its place on the way, so that scrolling goes on from there. */
function visit(id) {
  const i = TRACKS.findIndex((x) => x.id === id);
  const { step, gone } = way();
  if (step) scrollBy({ top: (i + READY + 0.05) * step - gone, behavior: 'instant' });
  choose(id);
  robot?.(i + 1);
}
/** The place of the details is as high as the longest of them. Or the list below would jump. */
function reserve() {
  const list = $('#road-list');
  if (!list.offsetHeight) return;
  const heights = [...list.children].map((li) => {
    unfold(li.dataset.track);
    return li.querySelector('.road-more').offsetHeight;
  });
  unfold(chosen);
  list.style.setProperty('--more', `${Math.max(...heights)}px`);
}
/** Every part has its place on the way down. Scrolling builds the robot, and takes it apart again. */
function road() {
  const last = TRACKS.length;
  choose(TRACKS[0].id);
  /** Which track it is, and how much of the robot is there: 2.5 is the second track and half of the third. */
  const now = () => {
    const { step, gone } = way();
    if (!step) return TRACKS.findIndex((r) => r.id === chosen) + 1;
    const x = Math.min(last, Math.max(0, gone / step));
    const i = Math.min(last - 1, Math.floor(x));
    choose(TRACKS[i].id);
    return Math.max(1, i + Math.min(1, (x - i) / READY));
  };
  let asked = 0;
  const follow = () => {
    asked = 0;
    robot?.(now());
  };
  addEventListener(
    'scroll',
    () => {
      asked ||= requestAnimationFrame(() => {
        if (way().step) follow();
        else asked = 0;
      });
    },
    { passive: true },
  );
  // Nothing loads before somebody comes near.
  near($('#road'), '500px').then(async () => {
    await document.fonts?.ready;
    reserve();
    let size = `${innerWidth}`;
    let t = 0;
    addEventListener('resize', () => {
      if (`${innerWidth}` === size) return; // only the address bar of a phone
      size = `${innerWidth}`;
      clearTimeout(t);
      t = setTimeout(reserve, 150);
    });
    robot = await growingRobot($('#road-canvas'));
    robot?.(now(), true);
  });
}

/** It turns a little with every track. With less motion, it stands still, and its parts appear in their places. */
const turn = (at) => (reduce.matches ? -0.2 : -0.62 + at * 0.09);
/** Returns a function that shows the robot as it is after so many tracks. */
async function growingRobot(canvas) {
  const { T, KitModel, light, makeParts, painting, shoot, studio } = await import('../kit/studio.js');
  if (!studio()) return null;
  await makeParts();
  const scene = new T.Scene();
  light(scene, { size: 6.4, dir: [-4, 9, 7], power: 3 });
  const kit = new KitModel();
  scene.add(kit);
  const floor = new T.Mesh(
    new T.PlaneGeometry(30, 30),
    new T.ShadowMaterial({ opacity: 0.3, color: '#120d02' }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.38;
  floor.receiveShadow = true;
  scene.add(floor);
  const cam = new T.PerspectiveCamera(27, 1, 0.1, 100);
  // The camera goes as near as the bench allows, which is the widest part, in every form of window.
  const corners = [...kit.parts.values()].flatMap((m) => {
    m.frustumCulled = false; // everything is in the picture
    m.updateMatrix();
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    const { min, max } = m.geometry.boundingBox;
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) =>
      new T.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).applyMatrix4(
        m.matrix,
      ),
    );
  });
  const [HIGH, AIM] = [4.7, 2.7]; // where the camera is, and where it looks
  const farFor = (aspect) => {
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    const fits = (d, a) =>
      corners.every(({ x, y, z }) => {
        const l = Math.hypot(HIGH - AIM, d);
        const [up, away] = [y - HIGH, z * Math.cos(a) - x * Math.sin(a) - d];
        const deep = tan * (((AIM - HIGH) * up - d * away) / l);
        const [X, Y] = [x * Math.cos(a) + z * Math.sin(a), (d * up - (HIGH - AIM) * away) / l];
        return Math.abs(X) < 0.92 * deep * aspect && Math.abs(Y) < 0.96 * deep;
      });
    let d = 10;
    while (d < 80 && ![1, 6, 12].every((n) => fits(d, turn(n)))) d *= 1.015;
    return d;
  };
  let [far, form] = [0, 0];
  const parts = TRACKS.map((r) => r.parts.map((_, i) => `${r.id}${i + 1}`));
  let at = 0;
  let goal = 0;
  let raf = 0;

  const paintNow = () => {
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    parts.forEach((list, i) =>
      list.forEach((id, k) => {
        const m = kit.parts.get(id);
        // The parts of a track arrive one after the other.
        const t = Math.min(1, Math.max(0, (at - i - (k / list.length) * 0.5) / 0.5));
        const e = reduce.matches ? 1 : 1 - (1 - t) ** 3;
        const { p, q } = m.userData.home;
        m.visible = t > 0;
        if (!m.visible) return;
        m.position.lerpVectors(new T.Vector3(p.x * 1.7 - 4, p.y + 1.6, p.z * 1.5 + 2.6), p, e);
        m.quaternion.copy(q);
        if (e < 1)
          m.quaternion.multiply(
            new T.Quaternion().setFromEuler(new T.Euler((1 - e) * 1.6, (1 - e) * 2.2, 0)),
          );
      }),
    );
    kit.rotation.y = turn(at);
    cam.aspect = box.width / box.height;
    if (form !== cam.aspect) [far, form] = [farFor(cam.aspect), cam.aspect];
    cam.position.set(0, HIGH, far);
    cam.lookAt(0, AIM, 0);
    cam.updateProjectionMatrix();
    shoot(scene, cam, canvas, box.width, box.height);
  };
  let last = 0;
  const step = (now) => {
    if (painting()) {
      raf = requestAnimationFrame(step);
      return;
    }
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const left = goal - at;
    at =
      Math.abs(left) < 0.004
        ? goal
        : at + Math.sign(left) * Math.min(Math.abs(left), dt * Math.max(0.9, Math.abs(left) * 4));
    paintNow();
    raf = at === goal ? 0 : requestAnimationFrame(step);
  };
  addEventListener('resize', () => {
    if (!raf) paintNow();
  });
  return (n, jump = false) => {
    goal = n;
    if (jump || reduce.matches) at = n;
    if (raf) return;
    last = performance.now();
    raf = requestAnimationFrame(step);
  };
}

// ---- where to start ----

const DOORS = [
  [
    'l',
    'I have never used Linux or written code',
    'You type your first command in a minute, and meet ROS 2 after about three hours.',
    '#l1',
    'Start with 1.1',
  ],
  [
    'a',
    'I know a terminal and a little Python',
    'You drive a robot in the first five minutes.',
    '#a1',
    'Start with 3.1',
  ],
  [
    'b',
    'I have tried some tutorials',
    'Repair a robot that ignores its keyboard. If you can, go on with track 4.',
    '#a6',
    'Test myself with 3.6',
  ],
  [
    'f',
    'I work with ROS 2',
    'Broken robots, real-time C++, MoveIt 2, security, and tools for your own robot.',
    '#practice',
    'Show me the hard part',
  ],
];
function doors() {
  fill(
    $('#begin-list'),
    DOORS.map(([track, who, then, href, label]) => {
      const r = TRACKS.find((x) => x.id === track);
      return h(
        'a',
        { class: 'door', href, style: { '--run': r.color, '--run-ink': r.ink } },
        h('b', {}, `“${who}”`),
        h('span', {}, then),
        h('strong', {}, label),
      );
    }),
    h(
      'a',
      { class: 'door-wide', href: '#teach' },
      h('b', {}, 'Do you teach?'),
      h(
        'span',
        {},
        'A lesson or a whole semester is ready. One link for your students, and nothing to install.',
      ),
      h('strong', {}, 'For teachers'),
    ),
    h(
      'p',
      { class: 'fine' },
      'Not sure? ',
      h('a', { href: '#check' }, 'Twelve questions find your level'),
      '. A lab exam soon? ',
      h('a', { href: '#exam' }, 'Make a plan for it'),
      '. An idea of your own? ',
      h('a', { href: '#write' }, 'Write a node'),
      '.',
    ),
  );
}

// ---- the tools, the big ones with a picture ----

const PICTURED = {
  physics: [
    'lab',
    'An SO-101 arm stacks cubes. Click on a cube to take over, then turn your moves into a ROS 2 program.',
  ],
  model: [
    'viewer',
    'Open any robot from GitHub or from your computer. Move its joints with the mouse, and send a link to it.',
  ],
  recording: [
    'recording',
    'Read a recording of a robot without ROS: messages, plots, laser scans and logs from .mcap and .db3 files.',
  ],
};
const LABS = {
  blocks: ['blocks', 'Connect blocks with lines, and watch the robot do it. It is a real ROS 2 program.'],
  route: ['route', 'A robot looks for its way. Put a box in front of it, and it finds another one.'],
  grip: ['grip', 'Slippery floor, heavy load, weak battery: see why a robot does not stop in time.'],
};
function shelf() {
  const name = (id) => TOOLS.find((t) => t[0] === id)[1];
  const pic = (file) =>
    h('img', { src: `/pics/home/${file}.webp`, alt: '', loading: 'lazy', width: 1200, height: 750 });
  fill(
    $('#lab-list'),
    Object.entries(LABS).map(([id, [file, text]]) =>
      h('a', { href: `#tools/${id}` }, pic(file), h('b', {}, name(id)), h('span', {}, text)),
    ),
  );
  fill(
    $('#tool-list'),
    Object.entries(PICTURED).map(([id, [file, text]]) =>
      h(
        'a',
        { class: `shelf-big ${id}`, href: `#tools/${id}` },
        pic(file),
        h('b', {}, name(id)),
        h('span', {}, text),
      ),
    ),
    h(
      'div',
      { class: 'shelf-small' },
      TOOLS.filter(([id]) => !PICTURED[id] && !LABS[id]).map(([id, n, line]) =>
        h('a', { class: 'tool-row', href: `#tools/${id}` }, h('b', {}, n), h('span', {}, line)),
      ),
    ),
  );
}

// ---- proof: code that lights up as its callbacks run ----
const CODE = `class Talker(Node):
    def __init__(self):
        super().__init__('talker')
        self.pub = self.create_publisher(String, 'chatter', 10)
        self.create_timer(1.0, self.tick)

    def tick(self):
        msg = String(data='Hello from Kit')
        self.pub.publish(msg)

class Listener(Node):
    def __init__(self):
        super().__init__('listener')
        self.create_subscription(String, 'chatter', self.heard, 10)

    def heard(self, msg):
        self.get_logger().info(msg.data)`;
async function proof() {
  const [{ createMachine }, { GraphView }] = await Promise.all([
    import('../engine/index.js'),
    import('./graphview.js'),
  ]);
  const sys = createMachine();
  const a = sys.newTty();
  await a.boot();
  a.submit('ros2 run demo_nodes_py talker');
  const b = sys.newTty();
  await b.boot();
  b.submit('ros2 run demo_nodes_py listener');
  const c = sys.newTty();
  await c.boot();
  c.submit('ros2 run demo_nodes_cpp listener --ros-args -r __node:=logger');
  const g = new GraphView($('#proof-graph'), sys, { compact: true });
  const rows = $$('#proof-code div');
  const lit = (from, to) => {
    for (let i = from; i <= to; i++) {
      rows[i].classList.add('lit');
      setTimeout(() => rows[i].classList.remove('lit'), 170);
    }
  };
  sys.on('pub', (p) => {
    if (p.topic !== '/chatter') return;
    lit(6, 8);
    setTimeout(() => lit(15, 16), 620);
  });
  watch($('#proof'), drive(sys, { onFrame: () => g.frame() }));
}

// ---- how close the simulator is to the real ROS 2: a square for every command ----
function measured() {
  const { commands, odd, distros } = MEASURED;
  const map = (cols) => {
    const rows = Math.ceil(commands / cols);
    const at = (i) => `M${(i % cols) * 10} ${Math.floor(i / cols) * 10}h8v8h-8z`;
    return `<svg class="in-${cols}" viewBox="0 0 ${cols * 10 - 2} ${rows * 10 - 2}" aria-hidden="true"><defs><pattern id="sq${cols}" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M0 0h8v8h-8z"/></pattern></defs><path fill="url(#sq${cols})" d="M0 0H${cols * 10}V${rows * 10}H0z"/><path class="odd" d="${odd.map(at).join('')}"/></svg>`;
  };
  const name = distros[0].name;
  fill(
    $('#measured-map'),
    h('div', {
      role: 'img',
      'aria-label': `${commands} squares, one for each command. ${odd.length} of them are red.`,
      html: map(60) + map(30),
    }),
    h(
      'ul',
      {},
      h('li', {}, h('b', {}, commands - odd.length), ` get the same answer as in ROS 2 ${name}`),
      h('li', { class: 'odd' }, h('b', {}, odd.length), ' do not, mostly in small details'),
    ),
  );
  $('#measured-text').textContent =
    `A simulation that answers wrongly teaches mistakes. So the same ${commands} commands went to this site and to the real ROS 2, and a program compared the answers line by line. Every square is one command.`;
}

/** An exercise that is nearly done: the task, the program, and what the tutor says about it. */
const GUARD = `class ForceGuard(Node):
    def __init__(self):
        super().__init__('force_guard')
        self.declare_parameter('max_force', 35.0)
        self.create_subscription(
            ToolForce, '/polisher/forces', self.on_message, 10
        )
        self.pub = self.create_publisher(String, '/polisher/contact', 10)

    def on_message(self, msg):
        limit = self.get_parameter('max_force').value`;
function own() {
  fill(
    $('#own-panel'),
    h(
      'div',
      { class: 'own-task' },
      h('h3', {}, 'The polishing arm'),
      h(
        'p',
        {},
        'A robot arm polishes the doors of cars. If it presses too hard, it leaves a scratch. Write the software that keeps watch.',
      ),
      h(
        'ul',
        {},
        [
          ['ROS knows the type `ToolForce`', 1],
          ['`force_sensor` publishes five times a second', 1],
          ['`force_guard` judges every message correctly', 0],
          ['`force_logger` shows every message in one line', 0],
        ].map(([t, ok]) =>
          h(
            'li',
            { class: ok ? 'ok' : '' },
            h(
              'span',
              { class: 'box', role: 'img', 'aria-label': ok ? 'done' : 'still to do' },
              ok ? icon('check') : '',
            ),
            h('span', { html: inline(t) }),
          ),
        ),
      ),
    ),
    h(
      'div',
      { class: 'own-code' },
      h(
        'div',
        { class: 'proof-code', tabindex: 0, role: 'region', 'aria-label': 'The program of the learner' },
        paint('py', GUARD)
          .split('\n')
          .map((l) => h('div', { class: l.includes('/polisher/forces') ? 'odd' : '', html: l || ' ' })),
      ),
      h(
        'div',
        { class: 'own-tutor' },
        h('b', {}, 'What is missing?'),
        h('p', {
          html: inline('`force_guard` listens to `/polisher/forces`. The task asks for `/polisher/force`.'),
        }),
      ),
    ),
  );
}

/** A build without an error, and a program that is not found. The drill behind it is the same case. */
function building() {
  const at = () => h('i', {}, 'kit@laptop:~/ros2_ws$ ');
  fill(
    $('#building'),
    h(
      'pre',
      { tabindex: 0, role: 'region', 'aria-label': 'Example of a terminal' },
      at(),
      'colcon build\n',
      'Starting >>> kit_lights\nFinished <<< kit_lights [1.02s]\n\nSummary: 1 package finished [1.31s]\n',
      at(),
      'ros2 run kit_lights beacon\n',
      h('b', {}, "Package 'kit_lights' not found"),
    ),
    h(
      'p',
      {},
      h('span', {}, 'No error, and no program. Why?'),
      h('a', { class: 'btn', href: '#drill-source-2' }, 'Find out'),
    ),
  );
}

function tickets() {
  fill(
    $('#tickets'),
    [
      [
        'The robot will not move',
        'Teleop runs. The driver runs. Both look healthy. Nothing happens when you press a key.',
        '$ ros2 topic info /cmd_vel\nPublisher count: 1\nSubscription count: 0',
      ],
      [
        'The map is smeared',
        'Mapping worked yesterday. Today every wall is drawn twice, at an angle, and gets worse on each turn.',
        '$ ros2 run tf2_ros tf2_echo base_link laser\n- Rotation: in RPY (degree) [0, 0, 90]',
      ],
      [
        'The node starts, then hangs',
        'It prints one line and stops. No error, no crash, no CPU load. Restarting it changes nothing.',
        '[INFO] [planner]: asking for a route\n_',
      ],
    ].map(([t, p, c]) => h('article', { class: 'ticket' }, h('h3', {}, t), h('p', {}, p), h('code', {}, c))),
  );
}

export const FAQ = [
  [
    'What is NodeToRobot?',
    'NodeToRobot is a free website that teaches ROS 2, the software that many robots run on. You type real commands, write your own nodes in Python and C++, and repair broken robots, all in the browser and without installing Ubuntu. The name says what you do: you go from your first node to a working robot.\n\nIt was made by Sai Sumedh P, a robotics student, and its address is nodetorobot.github.io. It has nothing to do with Node.js, or with companies that have a similar name.',
  ],
  [
    'I have never used Linux or written code. Can I really learn this?',
    'Yes. Track 1 begins with the first command anybody types, and track 2 with the first line of Python. Every level tells you what to do, lets you try, and shows the solution when you ask for it. If you are stuck, no points are lost by looking.\n\nPlan about 30 hours for the whole road if everything is new. That is three weeks at an hour and a half a day.',
  ],
  [
    'What do I need?',
    'A laptop or desktop computer with an up-to-date Chrome, Edge, Firefox or Safari. The levels with C++ need at least Chrome or Edge 137, Firefox 153 or Safari 27. On a phone you can read everything, but typing commands on it is no fun.\n\nPython and C++ load when you need them. The download shows how many MB have arrived. Your browser can keep these files for next time.',
  ],
  [
    'Is this real ROS 2?',
    'The terminal runs a simulation of ROS 2 that was written for the browser. Commands, message types, QoS rules, error messages and the programming interfaces follow ROS 2 Lyrical Luth. Your Python runs in real CPython, and your C++ goes through a real compiler.\n\nIt does not install arbitrary packages and does not reach your hardware. What you type here is what you will type on a robot.',
  ],
  [
    'Which version of ROS 2 do I learn?',
    'Lyrical Luth, the long-term release supported until May 2031. The commands also work on Jazzy Jalisco. Where the two differ, the lesson says so. Your college has Humble, or even ROS 1? [This list](#exam) shows what is different there.',
  ],
  [
    'Do I learn colcon, package.xml and CMake, too?',
    'Yes, with your own hands. In tracks 5 and 6 you make packages, write `package.xml`, `setup.py` and `CMakeLists.txt`, build them with `colcon`, and source the result. Then there are [twelve kinds of broken workspaces](#drills/workspaces) to repair: a package that is not found, a program that is out of date, a build that fails on one computer only, a library that `rosdep` has to bring.\n\nThe `colcon` in the browser is part of the simulation, but it really reads your files. We broke and repaired the same workspaces with the real ROS 2, to compare. And at the end you take your workspace home and build it there once more.',
  ],
  [
    'Am I ready for a job after this?',
    'Not from the browser alone, and nobody should promise you that. After the levels you know how ROS 2 works, you can write nodes in Python and C++, and you find faults that stop others for days.\n\nWhat a simulation cannot give you: motors that get hot, cables that are loose, a network that drops messages, and a project that grows for months. So the last step is a real computer. Every track can be [taken home](#levels) with a container for the real ROS 2, and you do it once more there. After that, build [something small of your own](#concepts/ideas). That is what you show in an interview.',
  ],
  [
    'Do I need the official documentation as well?',
    'Not to learn. When you build your own robot you will want to look up details, and that is what the official documentation is good at. Every concept page here ends with the matching official page, so you never have to search for it.',
  ],
  [
    'I already use ROS 2 at work. Is there anything here for me?',
    `Yes. ${BOSSES.length} boss levels and the fault drills hand you a broken robot and no instructions. The challenges measure how fast, exact or economical your code is. Tracks 6, 8, 11 and 12 cover C++ and real-time rules, QoS and executors, MoveIt 2, and security. Every lesson has an "Under the hood" part for people who want the reason, not the recipe.`,
  ],
  [
    'How do I get from here to my own robot?',
    'The [concept pages](#concepts) have a part called "Your own computer and robot": installing ROS 2 on Ubuntu, Windows, a Mac or a Raspberry Pi, choosing parts, and planning a project. On the page [Levels](#levels), you can download every track with a container and a practice sheet, and do it once more with the real ROS 2. If you do not know what to build, there are [seventeen ideas](#concepts/ideas). The [project starter](#tools/container) gives you a folder that works from the first minute.',
  ],
  [
    'Can I use it in my course or club?',
    'Yes, and it costs nothing. Teachers can put together [their own track](#teach) and check the proof of work that students hand in. You may show it, link to it and use it with as many people as you like. What is not allowed is to copy the site and make another website or course of it. [What you may do](#about/copy)',
  ],
  [
    'Where is my progress kept?',
    !accounts
      ? 'In this browser. Save a file on [Your progress](#progress) to take it with you. Sign-in and sync need internet.'
      : `In this browser, and also in your account if you make one. Then you find it on every computer. ${ways.providers.length ? `Sign in with ${ways.providers.map((w) => ({ google: 'Google', github: 'GitHub' })[w]).join(' or ')}, or with a user name and a password: then we do not even learn your email address.` : 'An account needs only a user name and a password, no email address.'} You can save everything to a file, too.`,
  ],
];
