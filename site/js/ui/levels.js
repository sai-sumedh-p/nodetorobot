// The level list: every track with its levels, and your robot so far.
import { h, icon } from './dom.js';
import { PART_COUNT, TRACKS, skin, trackNo, trackOf } from '../content/tracks.js';
import { code, hoursOf, titleOf } from '../content/levels.js';
import { store } from '../core/store.js';
import { cells } from './path.js';
import { unpack } from '../core/course.js';
import { look } from './course.js';
import { seg } from './tools.js';
import { CONFIG } from '../../config.js';

export async function levels(root) {
  const fitted = store.fitted();
  const next = store.next();
  const rank = store.rank();
  const off = [];
  const nr = next && trackOf(next);
  const doneIn = (r) => r.parts.filter((_, i) => fitted.has(`${r.id}${i + 1}`)).length;
  const cv = h('canvas', {
    class: 'mine-canvas',
    'aria-label': `Your robot: ${fitted.size} of ${PART_COUNT} parts fitted`,
  });
  const jump = (id) => (e) => {
    e.preventDefault();
    document.getElementById(`rack-${id}`).scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  };
  root.append(
    h(
      'div',
      { class: 'levels' },
      h(
        'aside',
        { class: 'mine' },
        cv,
        h(
          'div',
          { class: 'mine-text' },
          h(
            'p',
            { class: 'mine-count' },
            h('strong', {}, String(fitted.size)),
            ` of ${PART_COUNT} levels done`,
          ),
          next
            ? h(
                'a',
                { class: 'btn big run', href: `#${next}`, style: skin(nr) },
                `${fitted.size ? 'Continue' : 'Start'}: ${code(next)} ${titleOf(next)}`,
              )
            : h('a', { class: 'btn big run', href: '#practice' }, 'All levels done. Go to the challenges'),
          h(
            'p',
            { class: 'mine-meta' },
            `${rank.name}, ${rank.xp} XP`,
            rank.next ? `. ${rank.at - rank.xp} XP to ${rank.next}.` : '.',
          ),
        ),
      ),
      h(
        'div',
        { class: 'racks' },
        h('h1', {}, 'All levels'),
        h(
          'p',
          { class: 'lede' },
          'Take them in order, or begin with the track you need. Every level you finish adds its part to your robot. ',
          !fitted.size && h('a', { href: '#start' }, 'Not sure where to begin?'),
        ),
        await mineCourse(),
        h(
          'nav',
          { class: 'rack-jump', 'aria-label': 'Tracks' },
          TRACKS.map((r) =>
            h(
              'a',
              { href: `#levels`, onclick: jump(r.id), style: skin(r) },
              h('i', {}, String(trackNo(r))),
              r.name,
              doneIn(r) === r.parts.length && h('span', { class: 'sr' }, ', complete'),
            ),
          ),
        ),
        TRACKS.map((r) => {
          const n = doneIn(r);
          return h(
            'section',
            { class: 'rack', id: `rack-${r.id}`, style: { '--run': r.color, '--run-ink': r.ink } },
            h(
              'div',
              { class: 'rack-frame' },
              h(
                'header',
                {},
                h('h2', {}, `${trackNo(r)}. ${r.name}`),
                h(
                  'span',
                  { class: 'rack-n' },
                  n === r.parts.length
                    ? 'Complete'
                    : n
                      ? `${n} of ${r.parts.length} done`
                      : `${r.parts.length} levels, ${hours(r)}`,
                ),
                h('p', {}, r.line),
                h(
                  'p',
                  { class: 'rack-can' },
                  h('strong', {}, 'After this: '),
                  r.can,
                  h(
                    'span',
                    { class: 'rack-needs' },
                    ` Needs: ${r.needs.charAt(0).toLowerCase()}${r.needs.slice(1)}.`,
                  ),
                ),
                h(
                  'button',
                  { type: 'button', class: 'rack-home', onclick: () => takeHome(r) },
                  icon('save', 18),
                  'Do this track on your own computer',
                ),
              ),
              cells(r, { fitted, next }),
            ),
          );
        }),
      ),
    ),
  );
  const [{ Runner }, { KitModel, T, light, makeParts, painting, shoot, studio }] = await Promise.all([
    import('../kit/runner.js'),
    import('../kit/studio.js'),
  ]);
  let gone = false;
  // The page is ready without its robot. The parts are made in the meantime.
  makeParts().then(() => {
    if (gone) return;
    root.querySelectorAll('.rack-frame').forEach((f, i) => {
      const r = new Runner(f, { color: TRACKS[i].color, fitted, shade: TRACKS[i].id === 'f' ? 0.5 : 0.3 });
      off.push(() => r.destroy());
    });
    if (studio()) off.push(mine(cv, fitted, { KitModel, T, light, painting, shoot }));
  });
  return () => {
    gone = true;
    off.forEach((f) => f());
  };
}
// A track as a ZIP file: a container with the real ROS 2, and a practice sheet.
function takeHome(r) {
  const o = { distro: 'lyrical', pc: 'linux' };
  const say = h('p', { class: 'fine', role: 'status' });
  const go = h(
    'button',
    {
      type: 'button',
      class: 'btn run',
      style: skin(r),
      onclick: async () => {
        go.disabled = true;
        say.textContent = 'Putting it together…';
        try {
          const [{ trackHome }, { save, zip }] = await Promise.all([
            import('../core/trackhome.js'),
            import('../data/zip.js'),
          ]);
          const x = await trackHome(r.id, {
            ...o,
            site: `${location.origin}${location.pathname}`,
            issues: CONFIG.source ? `${CONFIG.source.replace(/\/$/, '')}/issues` : '',
          });
          save(`${x.name}.zip`, zip(x.files), 'application/zip');
          say.textContent = 'Saved. Unpack it, and open README.md first.';
        } catch (e) {
          say.textContent = `That did not work: ${e.message}`;
        }
        go.disabled = false;
      },
    },
    'Download',
  );
  const d = h(
    'dialog',
    { class: 'sheet', 'aria-labelledby': 'th-t' },
    h('h2', { id: 'th-t' }, `Track ${trackNo(r)} on your own computer`),
    h(
      'p',
      {},
      'Do it once more, with the real ROS 2. You get one ZIP file with a container that has everything installed, the files of the levels, our solutions, and a sheet with all steps.',
    ),
    seg(
      'Version of ROS 2',
      [
        ['lyrical', 'Lyrical'],
        ['jazzy', 'Jazzy'],
      ],
      o.distro,
      (v) => {
        o.distro = v;
      },
    ),
    seg(
      'Your computer',
      [
        ['linux', 'Ubuntu, or Windows with WSL'],
        ['mac', 'Mac'],
      ],
      o.pc,
      (v) => {
        o.pc = v;
      },
    ),
    h(
      'p',
      { class: 'fine' },
      'You need Docker and VS Code, or Ubuntu with ROS 2. ',
      h('a', { href: '#concepts/docker', onclick: () => d.close() }, 'What is a container?'),
    ),
    h(
      'div',
      { class: 'row' },
      go,
      h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Close'),
    ),
    say,
  );
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
}
// The course of a teacher, if the learner has kept one.
async function mineCourse() {
  const { course } = store.data;
  if (!course) return null;
  try {
    const c = await unpack(course);
    const x = await look(c);
    return h(
      'div',
      { class: 'my-course' },
      h('div', {}, h('b', {}, c.title), h('span', {}, `Your course: ${x.done} of ${x.count} done`)),
      x.next && h('a', { class: 'btn', href: x.next.href }, `Go on: ${x.next.title}`),
      h('a', { class: 'btn ghost', href: `#course/${course}` }, 'Open the course'),
    );
  } catch {
    return null;
  }
}
const hours = (r) => {
  const x = hoursOf(r);
  return x < 0.9 ? `about ${Math.round((x * 60) / 5) * 5} min` : `about ${Math.round(x * 2) / 2} h`;
};

// The learner's robot on a turntable. Drag to turn it.
export function mine(cv, fitted, { KitModel, T, light, painting, shoot }, { zoom = 1, drop = null } = {}) {
  const s = new T.Scene();
  light(s, { size: 6.4, dir: [-4, 9, 7], power: 3 });
  const dark = !cv.closest('.fit-pic') && Number(/\d+/.exec(getComputedStyle(cv).color)[0]) > 140;
  const kit = new KitModel({ have: [...fitted], ghosts: true, dark });
  s.add(kit);
  const floor = new T.Mesh(new T.PlaneGeometry(30, 30), new T.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.38;
  floor.receiveShadow = true;
  s.add(floor);
  const cam = new T.PerspectiveCamera(27, 1, 0.1, 100);
  let yaw = -0.55;
  let to = yaw;
  let raf = 0;
  let on = true;
  const t0 = performance.now();
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const draw = (now) => {
    raf = 0;
    if (!on) return;
    if (painting()) {
      ask();
      return;
    }
    const b = cv.getBoundingClientRect();
    if (!b.width) return;
    yaw += (to - yaw) * 0.16;
    kit.rotation.y = yaw;
    let busy = Math.abs(to - yaw) > 0.002;
    if (drop) {
      const m = kit.parts.get(drop);
      const t = still ? 1 : Math.min(1, Math.max(0, (now - t0 - 500) / 900));
      const e = t < 1 ? 1 - (1 - t) ** 4 : 1;
      const { p, q } = m.userData.home;
      m.position.set(p.x * (1 + (1 - e) * 0.5), p.y + (1 - e) * 4.2, p.z + (1 - e) * 3.4);
      m.quaternion
        .copy(q)
        .multiply(new T.Quaternion().setFromEuler(new T.Euler((1 - e) * 2.4, (1 - e) * 3, 0)));
      if (t < 1) busy = true;
      else if (!m.userData.landed) {
        m.userData.landed = true;
        cv.dispatchEvent(new Event('landed'));
      }
      if (!still) {
        to = -0.55 + (now - t0) * 0.00022;
        busy = true;
      }
    }
    cam.aspect = b.width / b.height;
    cam.position.set(0, 4.9, (cam.aspect < 0.94 ? 17.2 / cam.aspect : 18.2) / zoom);
    cam.lookAt(0, 2.7, 0);
    cam.updateProjectionMatrix();
    shoot(s, cam, cv, b.width, b.height);
    if (busy) ask();
  };
  const ask = () => {
    raf ||= requestAnimationFrame(draw);
  };
  const ro = new ResizeObserver(ask);
  ro.observe(cv);
  let px = null;
  cv.addEventListener('pointerdown', (e) => {
    px = e.clientX;
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (px === null) return;
    to += (e.clientX - px) * 0.01;
    px = e.clientX;
    ask();
  });
  cv.addEventListener('pointerup', () => {
    px = null;
  });
  ask();
  return () => {
    on = false;
    ro.disconnect();
    cancelAnimationFrame(raf);
  };
}
