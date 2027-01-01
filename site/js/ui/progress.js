import { CONFIG } from '../../config.js';
// What you have learned and repaired so far, and the certificate for it.
import { h } from './dom.js';
import { PART_COUNT, TRACKS, skin, trackNo } from '../content/tracks.js';
import { BOSSES, code, titleOf } from '../content/levels.js';
import { FAULT_IDS } from '../content/drills.js';
import { store } from '../core/store.js';
import { challenges } from '../content/challenges.js';
import { show } from '../core/trial.js';
import { medal } from './medal.js';
import { accountBox, fileBox } from './account.js';
import { makeReport, reportPage } from '../core/report.js';
import { go } from '../core/go.js';
import { began, dayPart } from './today.js';

export async function progress(root, where) {
  if (CONFIG.classes && where === 'class') return (await import('./classes.js')).classes(root, 'today');
  const acc = accountBox();
  const d = store.data;
  const list = [...(await challenges()).values()];
  const won = list.filter((c) => d.best[c.id]?.medal);
  const fit = store.fitted();
  const rank = store.rank();
  const streak = store.streak();
  const clean = Object.values(d.done).filter((x) => x.clean).length;
  const bosses = BOSSES.filter((id) => fit.has(id)).length;
  const kinds = Object.keys(d.drills).length;
  const next = store.next();
  const share = rank.next ? (rank.xp - rank.from) / (rank.at - rank.from) : 1;
  const cv = h('canvas', { class: 'mine-canvas', 'aria-label': `Your robot with ${fit.size} parts` });
  const facts = [
    [`${fit.size} of ${PART_COUNT}`, 'levels done'],
    [`${bosses} of ${BOSSES.length}`, 'broken robots repaired'],
    [String(clean), clean === 1 ? 'level without a hint' : 'levels without a hint'],
    [`${kinds} of ${FAULT_IDS.length}`, 'kinds of faults fixed'],
    [`${won.length} of ${list.length}`, 'challenges with a medal'],
    [String(streak), streak === 1 ? 'day in a row' : 'days in a row'],
  ];
  const name = h('input', {
    id: 'cert-name',
    type: 'text',
    placeholder: 'Your name',
    maxlength: 40,
    autocomplete: 'name',
  });
  const pic = h('div', { class: 'cert-pic', 'aria-live': 'polite' });
  root.append(
    h(
      'div',
      { class: 'wrap prog' },
      h(
        'div',
        { class: 'prog-top' },
        h('div', { class: 'prog-robot' }, cv),
        h(
          'div',
          { class: 'prog-text' },
          h('h1', {}, rank.name),
          CONFIG.classes && h('a', { href: '#progress/class' }, 'My class'),
          h(
            'p',
            { class: 'lede' },
            rank.next
              ? `${rank.xp} XP. ${rank.at - rank.xp} more and you are ${/^[AEIOU]/.test(rank.next) ? 'an' : 'a'} ${rank.next}.`
              : `${rank.xp} XP. There is no higher rank.`,
          ),
          h(
            'div',
            {
              class: 'xp',
              role: 'progressbar',
              'aria-valuenow': Math.round(share * 100),
              'aria-valuemin': 0,
              'aria-valuemax': 100,
              'aria-label': 'Progress to the next rank',
            },
            h('i', { style: { width: `${share * 100}%` } }),
          ),
          h(
            'dl',
            { class: 'facts' },
            facts.map(([n, t]) => h('div', {}, h('dt', {}, t), h('dd', {}, n))),
          ),
          next
            ? h('a', { class: 'btn big', href: `#${next}` }, `Continue with ${code(next)} ${titleOf(next)}`)
            : h('a', { class: 'btn big', href: '#practice' }, 'Go on with the challenges'),
        ),
      ),
      began() ? dayPart() : null,
      h(
        'section',
        { class: 'prog-tracks' },
        h('h2', {}, 'Track by track'),
        TRACKS.map((r) =>
          h(
            'div',
            { class: 'prog-row', style: skin(r) },
            h('b', {}, `${trackNo(r)}. ${r.name}`),
            h(
              'div',
              { class: 'pips' },
              r.parts.map((_, i) => {
                const id = `${r.id}${i + 1}`;
                const x = d.done[id];
                return h(
                  'a',
                  {
                    href: `#${id}`,
                    class: x ? (x.clean ? 'ok clean' : 'ok') : '',
                    title: `${code(id)} ${titleOf(id)}${x ? (x.clean ? ', done without hints' : ', done') : ''}`,
                    'aria-label': `${code(id)} ${titleOf(id)}${x ? ', done' : ', open'}`,
                  },
                  code(id),
                );
              }),
            ),
          ),
        ),
      ),
      h(
        'section',
        { class: 'prog-ch' },
        h('h2', {}, 'Challenges'),
        h(
          'ul',
          {},
          list.map((c) => {
            const b = d.best[c.id];
            return h(
              'li',
              {},
              h(
                'a',
                { href: `#challenge-${c.id}`, class: b?.medal ? 'ok' : '' },
                medal(b?.medal, 30),
                h('span', {}, c.title),
                h('b', {}, b ? show(c, b.score) : ''),
              ),
            );
          }),
        ),
      ),
      h(
        'section',
        { class: 'cert' },
        h(
          'div',
          {},
          h('h2', {}, fit.size === PART_COUNT ? 'Your certificate' : 'A certificate, so far'),
          h(
            'p',
            {},
            'It says what you did, not that you were there: which levels you finished, which broken robots you repaired, and how many faults you fixed.',
          ),
          h(
            'form',
            {
              class: 'row',
              onsubmit: (e) => {
                e.preventDefault();
                certificate(pic, name.value.trim() || 'A robot builder', {
                  fit,
                  clean,
                  bosses,
                  kinds,
                  rank,
                  faults: Object.values(d.drills).reduce((n, x) => n + x.n, 0),
                });
              },
            },
            h('label', { for: 'cert-name', class: 'sr' }, 'Name on the certificate'),
            name,
            h('button', { class: 'btn', type: 'submit' }, 'Draw it'),
          ),
        ),
        pic,
      ),
      h(
        'section',
        { class: 'rep', id: 'report' },
        h('h2', {}, 'A report to hand in'),
        h(
          'p',
          {},
          'For a teacher, a team or an employer: one file with the levels you have finished, the robots you have repaired, and the programs you wrote for the challenges. Whoever gets it can read it like a web page, and can ',
          h('a', { href: '#verify' }, 'run your programs again'),
          ' to see that they work.',
        ),
        reportForm(),
      ),
      h(
        'section',
        { class: 'keep', id: 'keep' },
        h('h2', {}, 'Where your progress is kept'),
        h('div', { class: 'keep-two' }, acc.el, fileBox()),
      ),
      h(
        'section',
        { class: 'danger' },
        h('h2', {}, 'Start over'),
        h(
          'p',
          {},
          'This deletes your progress, records and saved files from this browser. It cannot be undone.',
        ),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => sure() }, 'Delete my progress'),
      ),
    ),
  );
  let stop = null;
  let gone = false;
  const { KitModel, T, light, makeParts, painting, shoot, studio } = await import('../kit/studio.js');
  if (studio()) {
    const { mine } = await import('./levels.js');
    makeParts().then(() => {
      if (!gone) stop = mine(cv, fit, { KitModel, T, light, painting, shoot });
    });
  }
  if (where === 'keep' || where === 'report') document.getElementById(where)?.scrollIntoView();
  return () => {
    gone = true;
    stop?.();
    acc.stop();
  };
}

function reportForm() {
  const who = h('input', {
    id: 'rep-name',
    type: 'text',
    placeholder: 'Your name',
    maxlength: 80,
    autocomplete: 'name',
  });
  const say = h('p', { class: 'keep-say', role: 'status' });
  return h(
    'div',
    {},
    h(
      'form',
      {
        class: 'row',
        onsubmit: async (e) => {
          e.preventDefault();
          const button = e.currentTarget.querySelector('button[type=submit]');
          button.disabled = true;
          say.textContent = 'Preparing your report…';
          try {
            const r = await makeReport(who.value, store.data);
            const { save } = await import('../data/zip.js');
            save(
              `ros2-report-${
                (who.value.trim() || 'me')
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, '') || 'me'
              }.html`,
              await reportPage(r, `${location.origin}${location.pathname}`),
              'text/html',
            );
            const n = Object.keys(r.work).length;
            say.textContent = `Saved. ${n ? `It contains your programs for ${n} ${n === 1 ? 'challenge' : 'challenges'}.` : 'It has no programs yet. They come from challenges with a medal.'} Open it once yourself before you send it.`;
          } catch {
            say.textContent =
              'The browser could not prepare your report. Check your connection or local server and try Save my report again. You can also save your progress as a file below.';
          } finally {
            button.disabled = false;
          }
        },
      },
      globalThis.isSecureContext === false &&
        h(
          'p',
          { class: 'fine' },
          'This network address cannot sign reports. Save an unsigned report here or use a local copy from the start. ',
          h('a', { href: '#offline' }, 'Use it without internet'),
        ),
      h('label', { for: 'rep-name', class: 'sr' }, 'Name in the report'),
      who,
      h('button', { class: 'btn', type: 'submit' }, 'Save my report'),
    ),
    say,
  );
}

function sure() {
  const d = h(
    'dialog',
    { class: 'sheet' },
    h('h2', {}, 'Delete all progress?'),
    h('p', {}, `${store.fitted().size} parts, ${store.data.xp} XP and your saved files will be gone.`),
    h(
      'div',
      { class: 'row' },
      h(
        'button',
        {
          class: 'btn',
          type: 'button',
          onclick: () => {
            store.reset();
            d.close();
            go('#levels');
          },
        },
        'Delete',
      ),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Keep it'),
    ),
  );
  document.body.append(d);
  d.addEventListener('close', () => d.remove());
  d.showModal();
}

async function certificate(box, name, s) {
  const W = 1600;
  const H = 1130;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d');
  await Promise.all([
    document.fonts.load('80px "Dela Gothic One"'),
    document.fonts.load('600 30px "M PLUS 1"'),
  ]);
  x.fillStyle = '#ffc21a';
  x.fillRect(0, 0, W, H);
  const { KitModel, T, light, shoot, studio } = await import('../kit/studio.js');
  if (studio()) {
    const sc = new T.Scene();
    light(sc, { size: 6.4, dir: [3.4, 10, 6], power: 3 });
    const k = new KitModel({ have: [...s.fit], ghosts: true });
    k.rotation.y = -0.5;
    const f = new T.Mesh(new T.PlaneGeometry(30, 30), new T.ShadowMaterial({ opacity: 0.3 }));
    f.rotation.x = -Math.PI / 2;
    f.position.y = -0.38;
    f.receiveShadow = true;
    sc.add(k, f);
    const cam = new T.PerspectiveCamera(27, 620 / 960, 0.1, 100);
    cam.position.set(0, 4.9, 25);
    cam.lookAt(0, 2.7, 0);
    const p = document.createElement('canvas');
    shoot(sc, cam, p, 620, 960, 1);
    x.drawImage(p, 940, 90);
  }
  x.strokeStyle = '#1a1712';
  x.lineWidth = 9;
  x.beginPath();
  x.roundRect(44, 44, W - 88, H - 88, 46);
  x.stroke();
  x.fillStyle = '#1a1712';
  x.textBaseline = 'alphabetic';
  x.font = '44px "Dela Gothic One"';
  x.fillText('NodeToRobot', 110, 156);
  let size = 92;
  do {
    x.font = `${size}px "Dela Gothic One"`;
    size -= 4;
  } while (x.measureText(name).width > 850 && size > 30);
  x.fillText(name, 110, 330);
  x.font = '600 34px "M PLUS 1"';
  const full = s.fit.size === PART_COUNT;
  x.fillText(
    full ? 'has built, commissioned and repaired a ROS 2 robot.' : 'is building a ROS 2 robot, part by part.',
    110,
    396,
  );
  const rows = [
    [`${s.fit.size} of ${PART_COUNT}`, 'levels'],
    [`${s.bosses} of ${BOSSES.length}`, 'broken robots repaired as bosses'],
    [String(s.clean), 'levels finished without a hint'],
    [String(s.faults), `faults fixed in drills, ${s.kinds} of ${FAULT_IDS.length} kinds`],
  ];
  rows.forEach(([n, t], i) => {
    const y = 520 + i * 84;
    x.font = '46px "Dela Gothic One"';
    x.fillText(n, 110, y);
    x.font = '600 29px "M PLUS 1"';
    x.fillText(t, 370, y - 4);
  });
  TRACKS.forEach((r, i) => {
    const got = r.parts.filter((_, k) => s.fit.has(`${r.id}${k + 1}`)).length;
    const X = 110 + i * 68;
    x.fillStyle = got ? r.color : '#e9b016';
    x.beginPath();
    x.roundRect(X, 888, 58, 62, 13);
    x.fill();
    x.lineWidth = got === r.parts.length ? 7 : 3;
    x.strokeStyle = '#1a1712';
    if (got) x.stroke();
    x.fillStyle = got ? r.ink : '#8a6a10';
    x.font = '26px "Dela Gothic One"';
    x.textAlign = 'center';
    x.fillText(String(i + 1), X + 29, 929);
    x.textAlign = 'left';
  });
  x.fillStyle = '#1a1712';
  x.font = '600 25px "M PLUS 1"';
  x.fillText(
    `${s.rank.name}. ${new Date().toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    110,
    1018,
  );
  const img = h('img', {
    src: c.toDataURL('image/png'),
    alt: `Certificate for ${name}: ${s.fit.size} of ${PART_COUNT} levels, ${s.bosses} of ${BOSSES.length} bosses, faults fixed in drills: ${s.faults}`,
    width: W,
    height: H,
  });
  box.replaceChildren(
    img,
    h(
      'p',
      { class: 'fine' },
      'To keep it, right-click the picture and choose Save image. On a phone, press and hold.',
    ),
  );
}
