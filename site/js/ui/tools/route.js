// The route planner: a robot looks for its own way, and for a new one when something stands in it.
import { copy, fill, h, icon, toast } from '../dom.js';
import { bytesOf, pickFiles, seg } from '../tools.js';
import { clock, floorplan } from '../lab/floorplan.js';
import { mini, slider } from '../lab/parts.js';
import { FLEETS, Fleet, NAMES, SCENES, fits, mapOf, readMap } from '../../labs/routes.js';
import { pack, unpack } from '../../core/pack.js';
import { pathOf } from '../../core/routes.js';
import { fix } from '../../labs/floor.js';
import { save } from '../../data/zip.js';

const EDIT = {
  box: ['Put a box', 'Click on the floor. You can also do it while the robot drives.'],
  goal: ['Add a stop', 'Click where the robot shall go next.'],
  erase: ['Take away', 'Click on a box, or on a stop that the robot has not reached yet.'],
};

export default function route(root, rest, actions) {
  const floors = { ...SCENES, ...FLEETS };
  let id = floors[rest] ? rest : 'shelves';
  let start = structuredClone(floors[id]); // how the map looked before the robot went
  let margin = 0.1;
  let speed = 1;
  let rule = true; // several robots: does one of them have the right of way?
  // Somebody has sent a floor of their own.
  if (rest.startsWith('floor-'))
    try {
      const x = unpack(rest.slice(6));
      start = readMap(x);
      rule = x.rule !== 0;
      id = null;
    } catch {
      toast('This link to a floor is not complete', 'bad');
    }
  let tool = null;
  let shown = -1; // the picture of the recording that is on the screen, or -1 for now
  let seen = true;
  let view = null; // the floor in 3D
  let deep = false;
  let tour = new Fleet(structuredClone(start), margin, rule);

  const plan = floorplan('The floor from above: click to change it');
  const canvas = h('canvas', {
    class: 'lab-3d',
    hidden: true,
    'aria-label': 'The floor in 3D. Drag to turn it.',
  });
  const read = h('dl', { class: 'lab-read' });
  const say = h('p', { class: 'bl-say', role: 'status' });
  /** The words for several robots. */
  const many = () => {
    const n = tour.tours.length;
    const waiting = NAMES.filter((_, k) => (tour.tours[k]?.waits ?? null) !== null);
    return {
      ready: ['', `${n} robots, and their ways cross. Press Drive.`],
      driving: [
        'yes',
        waiting.length
          ? `${waiting.join(' and ')} ${waiting.length > 1 ? 'wait' : 'waits'} for a free way`
          : `${tour.home} of ${n} have arrived`,
      ],
      paused: ['', 'They wait.'],
      blocked: ['no', 'One of the robots finds no way. Take a box away.'],
      bump: [
        'no',
        tour.crash
          ? `${NAMES[tour.crash[0]]} and ${NAMES[tour.crash[1]]} crashed.${tour.rule ? '' : ' Each way was right for one robot alone. Switch on the right of way.'}`
          : 'One of them bumped into something. Start again.',
      ],
      done: ['yes', `All ${n} arrived after ${tour.time.toFixed(1)} s, and nobody was hit.`],
    }[tour.state];
  };
  const words = () => {
    if (tour.mates.length) return many();
    const n = tour.map.goals.length;
    return {
      ready: [
        '',
        `The way is ${tour.length.toFixed(1)} m long. The search looked at ${tour.seen.length} places.`,
      ],
      driving: ['yes', n > 1 ? `On the way to stop ${tour.leg + 1} of ${n}` : 'On the way'],
      paused: ['', 'It waits.'],
      blocked: ['no', 'No way leads there. Take a box away, or let the robot go nearer to the boxes.'],
      bump: ['no', 'It bumped into something. Start again.'],
      done: ['yes', `Arrived after ${tour.robot.time.toFixed(1)} s and ${tour.robot.distance.toFixed(1)} m.`],
    }[tour.state];
  };
  const draw = () => {
    const now = tour.robot;
    const s = shown < 0 ? now : now.frames[Math.min(shown, now.frames.length - 1)];
    const trace = shown < 0 ? now.trace : now.trace.filter((p) => p.time <= s.time);
    const done = tour.state === 'done';
    const mates = tour.tours.slice(1).map((t) => {
      const { robot: r } = t;
      const f = shown < 0 ? r : r.frames[Math.min(shown, r.frames.length - 1)];
      return {
        s: f,
        trace: shown < 0 ? r.trace : r.trace.filter((p) => p.time <= f.time),
        paths: t.state === 'done' ? [] : t.paths,
        goal: t.map.goals[0],
      };
    });
    if (deep) view.draw(s, { trace, mates });
    else
      plan.draw(s, {
        trace,
        mates,
        paths: done ? [] : tour.paths,
        goals: tour.map.goals,
        done: shown < 0 ? tour.leg : s.target,
        seen: seen && !done ? tour.seen : [],
      });
    fill(
      read,
      (mates.length
        ? [
            ['Arrived', `${tour.home} of ${mates.length + 1}`],
            ['Time', `${Math.max(s.time, ...mates.map((x) => x.s.time)).toFixed(1)} s`],
            ['Waited', `${tour.waited.toFixed(1)} s`],
            ['New ways', String(tour.detours)],
          ]
        : [
            ['Stops', `${shown < 0 ? tour.leg : s.target} of ${tour.map.goals.length}`],
            ['Driven', `${s.distance.toFixed(1)} m`],
            ['Time', `${s.time.toFixed(1)} s`],
            ['New ways', String(tour.detours)],
          ]
      ).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))),
    );
  };
  let state = '';
  /** What depends on the state only, and not on every picture. */
  const status = (force = false) => {
    const now = tour.state + tour.leg + tour.home + tour.tours.map((t) => t.waits ?? '-').join('');
    if (!force && state === now) return;
    state = now;
    const [kind, text] = words();
    if (tool && tour.state !== 'blocked') {
      say.className = 'bl-say';
      say.textContent = EDIT[tool][1];
    } else {
      say.className = `bl-say ${kind}`;
      say.textContent = text;
    }
    const going = tour.state === 'driving';
    fill(play, icon(going ? 'pause' : 'play', 17), going ? 'Pause' : 'Drive');
    right.hidden = !tour.mates.length;
    play.disabled = ['done', 'blocked', 'bump'].includes(tour.state);
    film.hidden = tour.state !== 'done';
    if (tour.state === 'done' && shown < 0) film.querySelector('input').value = 1e6;
    for (const b of tools.children) b.disabled = tour.state === 'done';
  };
  const time = clock(
    () => tour.tick(speed),
    () => {
      draw();
      status();
      if (tour.state !== 'driving') time.go(false);
    },
  );
  const rate = seg(
    '',
    [
      [1, '1×'],
      [2, '2×'],
      [4, '4×'],
    ],
    1,
    (v) => {
      time.rate = v;
    },
  );
  const drive = (on) => {
    shown = -1;
    if (on && ['ready', 'paused'].includes(tour.state)) tour.state = 'driving';
    else if (!on && tour.state === 'driving') tour.state = 'paused';
    time.go(tour.state === 'driving');
    draw();
    status();
  };
  const play = h('button', {
    type: 'button',
    class: 'btn run',
    onclick: () => drive(tour.state !== 'driving'),
  });
  const lay = () => {
    plan.map(tour.map);
    view?.map(tour.map);
    draw();
    status(true);
  };
  const again = (map = start) => {
    time.go(false);
    shown = -1;
    tour = new Fleet(structuredClone(map), margin, rule);
    lay();
  };
  /** The same map with everything that was changed, and the robot at its start. */
  const back = () => again(tour.whole);
  const right = h(
    'label',
    { class: 'lab-check' },
    h('input', {
      type: 'checkbox',
      checked: rule,
      onchange: (e) => {
        rule = e.target.checked;
        back();
      },
    }),
    'One robot has the right of way',
  );

  const film = h(
    'div',
    { class: 'lab-film', hidden: true },
    slider(
      'See it again',
      { lo: 0, hi: 1, value: 1, step: 0.002, show: (x) => `${(x * tour.time).toFixed(1)} s` },
      (x) => {
        shown = Math.round(x * (tour.frames - 1));
        draw();
      },
    ),
  );

  plan.el.addEventListener('click', (e) => {
    if (!tool || tour.state === 'done') return;
    const [x, y] = plan.where(e).map((v) => fix(v, 1));
    const { map: m } = tour;
    const no = (text) => {
      say.className = 'bl-say no';
      say.textContent = text;
    };
    if (tool === 'erase') {
      const i = m.boxes.findIndex(([a, b, w, d]) => Math.abs(a - x) <= w / 2 && Math.abs(b - y) <= d / 2);
      const k = m.goals.findIndex(([a, b], j) => j >= tour.leg && Math.hypot(a - x, b - y) < 0.4);
      if (i >= 0) m.boxes.splice(i, 1);
      else if (k >= 0 && m.goals.length > tour.leg + 1) m.goals.splice(k, 1);
      else return no(k >= 0 ? 'The last stop has to stay.' : 'Nothing is there.');
    } else {
      const why = fits(tour, tool, x, y);
      if (why) return no(why);
      if (tool === 'box') m.boxes.push([x, y, 0.7, 0.7, 0.86]);
      else m.goals.push([x, y]);
    }
    const was = tour.state;
    if (tour.time) tour.detours++;
    tour.replan();
    if (was === 'driving' && tour.state === 'driving') time.go(true);
    return lay();
  });
  const tools = h(
    'div',
    { class: 'row lab-edit', role: 'group', 'aria-label': 'Change the floor' },
    Object.entries(EDIT).map(([k, [name]]) =>
      mini({ box: 'plus', goal: 'flag', erase: 'x' }[k], name, (e) => {
        tool = tool === k ? null : k;
        if (deep) flat();
        for (const b of tools.children)
          b.setAttribute('aria-pressed', String(b === e.currentTarget && !!tool));
        plan.el.classList.toggle('edit', !!tool);
        status(true);
      }),
    ),
  );

  const scenes = seg(
    '',
    Object.entries(floors).map(([k, x]) => [k, x.name]),
    id,
    (k) => {
      id = k;
      start = structuredClone(floors[k]);
      again();
    },
  );
  const flat = () => {
    deep = false;
    canvas.hidden = true;
    plan.el.toggleAttribute('hidden', false);
    in3d.querySelector('span').textContent = 'See it in 3D';
    draw();
  };
  const in3d = mini('layers', 'See it in 3D', async () => {
    if (deep) return flat();
    in3d.disabled = true;
    const { floorView } = await import('../../kit/floorview.js');
    view ??= await floorView(canvas);
    in3d.disabled = false;
    if (!view) return toast('This browser has no 3D');
    deep = true;
    canvas.hidden = false;
    plan.el.toggleAttribute('hidden', true);
    in3d.querySelector('span').textContent = 'See it from above';
    view.map(tour.map);
    requestAnimationFrame(draw);
    return null;
  });
  addEventListener('resize', draw);

  actions.append(
    in3d,
    mini('save', 'Save the map', () =>
      save('map.json', JSON.stringify(mapOf(tour.whole), null, 1), 'application/json'),
    ),
    mini('link', 'Copy a link', () =>
      copy(
        new URL(
          pathOf(`#tools/route/floor-${pack({ ...mapOf(tour.whole), ...(rule ? {} : { rule: 0 }) })}`),
          location.origin,
        ).href,
      ),
    ),
    pickFiles(
      'Open a map',
      async ([file]) => {
        try {
          const text = new TextDecoder().decode(await bytesOf(file));
          start = readMap(JSON.parse(text));
          scenes.set(null);
          again();
        } catch {
          toast('This is not a map of the route planner', 'bad');
        }
      },
      { accept: '.json', many: false },
    ),
  );
  actions.lastChild.querySelector('button').className = 'mini';
  root.append(
    h('div', { class: 'row bl-start' }, h('span', {}, 'Floor'), scenes),
    h(
      'div',
      { class: 'lab2 wide' },
      h(
        'section',
        { 'aria-label': 'The floor' },
        h('div', { class: 'lab-floor' }, plan.el, canvas, read),
        say,
        film,
      ),
      h(
        'section',
        { class: 'lab-side', 'aria-label': 'Settings' },
        h('div', { class: 'row' }, play, mini('reset', 'Start again', back), rate),
        right,
        h('h2', {}, 'Change the floor'),
        tools,
        h('h2', {}, 'The robot'),
        slider(
          'Highest speed',
          { lo: 0.3, hi: 1.2, value: 1, step: 0.1, show: (x) => `${x.toFixed(1)} m/s` },
          (v) => {
            speed = v;
          },
        ),
        slider(
          'Distance to the boxes',
          { lo: 0.05, hi: 0.45, value: margin, step: 0.05, show: (x) => `${Math.round(x * 100)} cm` },
          (v) => {
            margin = v;
            tour.margin = v;
            if (tour.state === 'done') return;
            tour.replan();
            draw();
            status(true);
          },
        ),
        h(
          'label',
          { class: 'lab-check' },
          h('input', {
            type: 'checkbox',
            checked: true,
            onchange: (e) => {
              seen = e.target.checked;
              draw();
            },
          }),
          'Show where the search has looked',
        ),
        mini('reset', 'The floor as it was', () => again()),
      ),
    ),
  );
  lay();
  return () => {
    time.stop();
    removeEventListener('resize', draw);
    view?.free();
  };
}
