// The block editor: draw the way of the messages from the lidar to the wheels, and see the robot do it.
import { copy, fill, h, icon, md, toast } from '../dom.js';
import { seg } from '../tools.js';
import { clock, floorplan } from '../lab/floorplan.js';
import { mini, slider } from '../lab/parts.js';
import { explained, saveMade } from '../write.js';
import { go } from '../../core/go.js';
import { pack, unpack } from '../../core/pack.js';
import { pathOf } from '../../core/routes.js';
import { FLOORS, FloorRobot, clamp, collision, fix } from '../../labs/floor.js';
import {
  EXAMPLES,
  KINDS,
  MOST,
  PARAMS,
  TYPES,
  WAYS,
  block,
  check,
  clean,
  example,
  flagOf,
  pass,
  place,
  tryOut,
} from '../../labs/blocks.js';
import { madeOf } from '../../labs/blockswork.js';

const KEEP = 'nodetorobot.blocks';
const kept = () => {
  try {
    return clean(JSON.parse(localStorage.getItem(KEEP)));
  } catch {
    return null;
  }
};
const WIDE = 34; // a block, in percent of the board
const HIGH = 19;

export default function blocks(root, rest, actions) {
  let f = clean(unpack(rest)) || kept() || example('flag');
  let chosen = f.nodes[1]?.id ?? null;
  let from = null; // the block whose output was pressed
  let before = [];
  let way = 'py';
  let floor = f.floor || 'runway';
  let memory = new Map(); // what the blocks remember while the robot drives
  let result = check(f);
  let lines = [];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const node = (id) => f.nodes.find((n) => n.id === id);

  // ---- the robot ----
  let robot = new FloorRobot(FLOORS[floor]);
  const plan = floorplan('The floor from above, with Kit and the boxes');
  const read = h('dl', { class: 'lab-read' });
  /** The block with the flag, and where the flag stands on this floor. */
  const goal = () => f.nodes.find((n) => n.type === 'goal');
  const flag = () => {
    const [n, [x, y]] = [goal(), FLOORS[floor].start];
    return n ? [x + n.ahead, y + n.left] : null;
  };
  const draw = () => {
    const to = flag();
    const far = to && Math.hypot(to[0] - robot.x, to[1] - robot.y);
    plan.draw(robot, {
      trace: robot.trace,
      rays: result.chain?.[0].type === 'laser',
      flag: to,
      there: !!to && far < 0.25,
    });
    fill(
      read,
      [
        ['Speed', `${robot.v.toFixed(2)} m/s`],
        to ? ['Flag', `${far.toFixed(2)} m`] : ['Turn', `${robot.w.toFixed(2)} rad/s`],
        ['Ahead', `${robot.front.toFixed(2)} m`],
        ['Bumps', String(robot.hits)],
      ].map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))),
    );
    tellLines();
  };
  const time = clock(() => {
    if (robot.steps % 5 === 0) {
      if (result.chain) {
        const out = pass(result.chain, robot.scan, robot.pose, memory);
        lines = out.lines;
        robot.command(out.v, out.w);
      } else {
        lines = [];
        robot.run = null;
      }
    }
    robot.tick();
  }, draw);
  const again = () => {
    robot = new FloorRobot(FLOORS[floor]);
    memory = new Map();
    plan.map(FLOORS[floor]);
    lines = result.chain ? pass(result.chain, robot.scan, robot.pose).lines : [];
    draw();
  };
  const playing = (on) => {
    time.go(on);
    play.replaceChildren(icon(on ? 'pause' : 'play', 17), on ? 'Pause' : 'Drive');
  };
  const play = h('button', { type: 'button', class: 'btn run', onclick: () => playing(!time.on) });
  const floors = seg(
    '',
    Object.entries(FLOORS).map(([id, x]) => [id, x.name]),
    floor,
    (id) => {
      if (floor === id) return;
      remember();
      floor = id;
      f.floor = id;
      if (goal()) Object.assign(goal(), flagOf(id)); // every floor has a flag of its own
      changed();
      again();
    },
  );
  // A press on the floor puts the flag there, and Kit turns to it at once.
  const tip = h(
    'p',
    { class: 'fine' },
    'Press anywhere on the floor. The flag moves there, and Kit follows.',
  );
  plan.el.addEventListener('click', (e) => {
    const n = goal();
    if (!n) return;
    const m = FLOORS[floor];
    const [x, y] = plan.where(e);
    if (collision(m, x, y, 0.42)) {
      tell('Kit does not fit there. Choose a place with more room.');
      return;
    }
    remember();
    const at = { ahead: x - m.start[0], left: y - m.start[1] };
    for (const [k, , lo, hi] of PARAMS.goal) if (k in at) n[k] = fix(clamp(at[k], lo, hi), 1);
    chosen = n.id;
    memory.delete(n.id);
    changed();
    if (result.chain) playing(true);
  });

  // ---- the board ----
  const wires = h('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const nodes = h('div', { class: 'bl-nodes' });
  const tags = h('div', { class: 'bl-tags', 'aria-hidden': 'true' });
  const board = h('div', { class: 'bl-board' }, wires, tags, nodes);
  const say = h('p', { class: 'bl-say', role: 'status' });
  const settings = h('div', { class: 'bl-set' });
  const undo = mini('reset', 'Undo', () => {
    f = before.pop();
    floor = f.floor || 'runway';
    floors.set(floor);
    again();
    chosen = null;
    from = null;
    changed();
  });

  const remember = () => {
    before = [...before.slice(-30), structuredClone(f)];
  };
  /** The line from one block to the next, and the place in its middle. */
  const wire = ([a, b]) => {
    const [n, m] = [node(a), node(b)];
    const [x, y, X, Y] = [n.x + WIDE, n.y + HIGH / 2, m.x, m.y + HIGH / 2];
    if (X >= x) {
      const bend = Math.max(4, (X - x) / 2);
      return [`M${x} ${y}C${x + bend} ${y} ${X - bend} ${Y} ${X} ${Y}`, (x + X) / 2, (y + Y) / 2];
    }
    const mid = Math.abs(y - Y) < HIGH ? Math.max(y, Y) + (Math.max(y, Y) > 75 ? -16 : 16) : (y + Y) / 2;
    const [r, l] = [Math.min(99, x + 4), Math.max(1, X - 4)];
    return [`M${x} ${y}H${r}V${mid}H${l}V${Y}H${X}`, (r + l) / 2, mid];
  };
  const drawWires = (loose = null) => {
    wires.replaceChildren(
      ...f.edges.map((e) =>
        h('path', { d: wire(e)[0], class: KINDS[node(e[0]).type][3], 'vector-effect': 'non-scaling-stroke' }),
      ),
      ...(loose ? [h('path', { d: loose, class: 'loose', 'vector-effect': 'non-scaling-stroke' })] : []),
    );
    tags.replaceChildren(
      ...f.edges.map((e) => {
        const [, x, y] = wire(e);
        return h('span', { 'data-from': e[0], style: { left: `${x}%`, top: `${y}%` } });
      }),
    );
    tellLines();
  };
  /** What is on the lines at the moment. */
  const tellLines = () => {
    for (const t of tags.children) {
      const l = lines[result.chain?.findIndex((n) => n.id === Number(t.dataset.from)) ?? -1];
      t.hidden = !l;
      if (l) t.textContent = 'front' in l ? `${l.front.toFixed(1)} m` : `${l.v.toFixed(2)} m/s`;
    }
  };

  const connect = (a, b) => {
    from = null;
    const [n, m] = [node(a), node(b)];
    if (!n || !m || a === b) return drawBoard();
    if (KINDS[n.type][3] !== KINDS[m.type][2]) {
      drawBoard();
      say.className = 'bl-say no';
      say.textContent =
        KINDS[n.type][3] === 'scan'
          ? `The lidar sends distances, and "${KINDS[m.type][0]}" wants a speed. Put "Drive to the flag", "Go around" or "Stop in front" between them.`
          : `"${KINDS[n.type][0]}" sends a speed, and "${KINDS[m.type][0]}" wants the distances of a lidar.`;
      return null;
    }
    remember();
    // The last block before the wheels has to send where the wheels listen.
    if (m.type === 'base' && n.topic === `/step_${a}`) n.topic = m.topic;
    else if (m.type !== 'base' && n.topic === '/cmd_vel') n.topic = `/step_${a}`;
    f.edges = [...f.edges.filter((e) => e[0] !== a && e[1] !== b), [a, b]];
    return changed();
  };
  const spot = (e) => {
    const r = board.getBoundingClientRect();
    return [(100 * (e.clientX - r.left)) / r.width, (100 * (e.clientY - r.top)) / r.height];
  };

  function jack(n, out) {
    const type = KINDS[n.type][out ? 3 : 2];
    if (!type) return null;
    return h(
      'button',
      {
        type: 'button',
        class: `bl-jack ${out ? 'out' : 'in'} ${type}`,
        'data-in': out ? null : n.id,
        'aria-pressed': out ? String(from === n.id) : null,
        'aria-label': out
          ? `Output of ${KINDS[n.type][0]}, ${TYPES[type]}`
          : `Input of ${KINDS[n.type][0]}, ${TYPES[type]}`,
        title: TYPES[type],
        onpointerdown: (e) => {
          e.stopPropagation();
          if (!out) return;
          const el = e.currentTarget;
          let moved = false;
          el.setPointerCapture(e.pointerId);
          const move = (v) => {
            const [x, y] = spot(v);
            if (!moved && Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) < 6) return;
            moved = true;
            drawWires(`M${n.x + WIDE} ${n.y + HIGH / 2}L${x} ${y}`);
          };
          const up = (v) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            if (!moved) return;
            el.dragged = true;
            const over = document.elementFromPoint(v.clientX, v.clientY)?.closest('.bl-node');
            if (over) connect(n.id, Number(over.dataset.id));
            else drawWires();
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
        },
        onclick: (e) => {
          if (e.currentTarget.dragged) return;
          if (out) {
            from = from === n.id ? null : n.id;
            drawBoard();
          } else if (from) connect(from, n.id);
          else tell('Press the output of a block first, on its right side. Then press this input.');
        },
      },
      icon('right', 15),
    );
  }

  function drawBoard() {
    board.classList.toggle('tall', f.nodes.length > 4);
    nodes.replaceChildren(
      ...f.nodes.map((n) => {
        const move = (dx, dy) => {
          n.x = Math.min(100 - WIDE, Math.max(0, n.x + dx));
          n.y = Math.min(100 - HIGH, Math.max(0, n.y + dy));
          el.style.left = `${n.x}%`;
          el.style.top = `${n.y}%`;
          drawWires();
        };
        const el = h(
          'div',
          {
            class: `bl-node ${n.type}${n.id === chosen ? ' on' : ''}${result.at === n.id ? ' no' : ''}`,
            'data-id': n.id,
            role: 'group',
            tabindex: 0,
            'aria-label': `${KINDS[n.type][0]}, ${n.topic}`,
            style: { left: `${n.x}%`, top: `${n.y}%` },
            onfocus: () => pick(n.id),
            onkeydown: (e) => {
              if (e.target !== el) return;
              const way4 = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[
                e.key
              ];
              if (way4) {
                e.preventDefault();
                if (!e.repeat) remember();
                move(...way4);
                undo.disabled = false;
                save();
              } else if (e.key === 'Delete') remove(n.id);
            },
            onpointerdown: (e) => {
              pick(n.id);
              const [x, y] = spot(e);
              const old = structuredClone(f);
              let [px, py] = [x, y];
              let moved = false;
              el.setPointerCapture(e.pointerId);
              el.onpointermove = (v) => {
                const [nx, ny] = spot(v);
                if (!moved && Math.hypot(nx - x, ny - y) < 1) return;
                moved = true;
                move(nx - px, ny - py);
                [px, py] = [nx, ny];
              };
              el.onpointerup = () => {
                el.onpointermove = null;
                el.onpointerup = null;
                if (!moved) return;
                before = [...before.slice(-30), old];
                undo.disabled = false;
                save();
              };
            },
          },
          jack(n, false),
          h('b', {}, KINDS[n.type][0]),
          h('code', {}, n.topic),
          jack(n, true),
        );
        return el;
      }),
    );
    drawWires();
    undo.disabled = !before.length;
    say.className = `bl-say ${result.chain ? 'yes' : 'no'}`;
    say.textContent = from
      ? 'Now press the input of the next block, on its left side.'
      : result.error || `Connected: ${result.chain.map((n) => KINDS[n.type][0]).join(' → ')}`;
  }
  const tell = (text) => {
    say.className = 'bl-say';
    say.textContent = text;
  };
  const pick = (id) => {
    if (chosen === id) return;
    chosen = id;
    for (const el of nodes.children) el.classList.toggle('on', Number(el.dataset.id) === id);
    drawSettings();
  };
  const remove = (id) => {
    remember();
    f.nodes = f.nodes.filter((n) => n.id !== id);
    f.edges = f.edges.filter((e) => !e.includes(id));
    chosen = null;
    changed();
  };
  const add = (type) => {
    if (f.nodes.length >= MOST) return tell(`${MOST} blocks are the most that fit here.`);
    remember();
    const id = Math.max(0, ...f.nodes.map((n) => n.id)) + 1;
    // The first place where nothing is yet.
    const spots = Array.from({ length: 8 }, (_, i) => place(i, f.nodes.length >= 4 ? 8 : 4));
    const free = spots.find(
      (p) => !f.nodes.some((n) => Math.abs(n.x - p.x) < 30 && Math.abs(n.y - p.y) < 18),
    );
    const { x, y } = free || spots[0];
    f.nodes.push({ ...block(type, id, x, y), ...(type === 'goal' && flagOf(floor)) });
    chosen = id;
    return changed();
  };

  function drawSettings() {
    const n = node(chosen);
    if (!n) {
      fill(settings, h('p', { class: 'fine' }, 'Click on a block to change its numbers.'));
      return;
    }
    const text = (label, key) => {
      const input = h('input', {
        type: 'text',
        value: n[key],
        maxlength: 48,
        spellcheck: 'false',
        autocomplete: 'off',
        autocapitalize: 'off',
        onfocus: remember,
        oninput: () => {
          n[key] = input.value.trim();
          changed(false);
        },
      });
      return h('label', { class: 'field small' }, h('span', {}, label), input);
    };
    fill(
      settings,
      h('h2', {}, KINDS[n.type][0]),
      h('p', {}, `${KINDS[n.type][1]}.`),
      PARAMS[n.type].map(([k, label, lo, hi]) =>
        slider(label, { lo, hi, value: n[k], step: 0.05 }, (v) => {
          n[k] = v;
          changed(false);
        }),
      ),
      h(
        'details',
        {},
        h('summary', {}, 'Names in ROS 2'),
        h(
          'div',
          { class: 'bl-names' },
          text('Node', 'name'),
          text(n.type === 'base' ? 'Listens to' : 'Sends on', 'topic'),
        ),
      ),
      h(
        'div',
        { class: 'row' },
        mini('x', 'Remove', () => remove(n.id)),
        mini(null, 'Cut its lines', () => {
          remember();
          f.edges = f.edges.filter((e) => !e.includes(n.id));
          changed();
        }),
      ),
    );
  }

  // ---- three floors at once ----
  const tries = h('div', { class: 'bl-tries', 'aria-live': 'polite' });
  const tryAll = h(
    'button',
    {
      type: 'button',
      class: 'btn ghost',
      onclick: () => {
        fill(
          tries,
          tryOut(result.chain).map((r) => {
            const p = floorplan(`${FLOORS[r.id].name}: ${r.says}`);
            p.map(FLOORS[r.id]);
            const last = r.trace.at(-1);
            const old = r.trace.at(-2) || last;
            p.draw(
              { ...last, t: Math.atan2(last.y - old.y, last.x - old.x) },
              { trace: r.trace, flag: r.flag, there: r.good },
            );
            return h(
              'figure',
              { class: r.good ? 'good' : 'bad' },
              p.el,
              h(
                'figcaption',
                {},
                h('b', {}, `${FLOORS[r.id].name}: ${r.says}`),
                h('span', {}, `${r.travel} m driven, nothing nearer than ${r.nearest} m`),
              ),
            );
          }),
        );
      },
    },
    'Try it on three floors',
  );

  // ---- the program ----
  const code = h('div', { class: 'bl-out' });
  const drawCode = () => {
    if (!result.chain) {
      fill(code, h('p', { class: 'fine' }, 'Connect the blocks or choose an example to see the program.'));
      return;
    }
    const made = madeOf(result.chain, way, { floor });
    fill(
      code,
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'btn big run', onclick: () => go(`#sandbox/blocks/${pack(f)}/${way}`) },
          icon('play', 18),
          'Run it with ROS 2',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn big ghost',
            onclick: () => go(`#sandbox/blocks/${pack(f)}/${way}/gazebo`),
          },
          icon('cube', 18),
          'Run it in Gazebo',
        ),
        h(
          'button',
          { type: 'button', class: 'btn big ghost', onclick: () => saveMade(made) },
          icon('save', 18),
          'Save the package',
        ),
        h(
          'button',
          { type: 'button', class: 'btn big ghost', onclick: () => copy(made.text) },
          icon('copy', 18),
          'Copy the program',
        ),
      ),
      explained(made),
    );
  };

  const address = () => `${pathOf('#tools/blocks')}#${pack(f)}`;
  const save = () => {
    history.replaceState(history.state, '', address());
    try {
      localStorage.setItem(KEEP, JSON.stringify(f));
    } catch {
      // The storage is full or switched off. The address still has everything.
    }
  };
  /** Something is different now. all: also the settings, which somebody may be using at the moment. */
  function changed(all = true) {
    const could = !!result.chain;
    result = check(f);
    lines = result.chain ? pass(result.chain, robot.scan, robot.pose).lines : [];
    plan.el.classList.toggle('pick', !!goal());
    tip.hidden = !goal();
    // The last line is drawn: now something can happen.
    if (!could && result.chain && !calm) {
      again();
      playing(true);
    }
    drawBoard();
    if (all) drawSettings();
    fill(tries);
    tryAll.disabled = !result.chain;
    // Keep the share link, saved board and copy/download actions on the same edit.
    save();
    drawCode();
  }
  const open = (next, on = null) => {
    remember();
    f = next;
    chosen = f.nodes[1]?.id ?? null;
    from = null;
    if (on) {
      floor = on;
      floors.set(on);
    }
    f.floor = floor;
    changed();
    again();
    playing(!!result.chain);
  };

  actions.append(
    mini('link', 'Copy the link', async () => {
      save();
      await copy(new URL(address(), location.href).href);
      toast('Whoever opens the link sees your blocks');
    }),
  );
  root.append(
    h(
      'div',
      { class: 'row bl-start' },
      h('span', {}, 'Begin with'),
      Object.entries(EXAMPLES).map(([id, [name, , on]]) => mini(null, name, () => open(example(id), on))),
      mini(null, 'An empty board', () => open({ nodes: [], edges: [] })),
      undo,
    ),
    h(
      'div',
      { class: 'lab2 bl' },
      h(
        'section',
        { 'aria-label': 'Blocks' },
        h(
          'div',
          { class: 'bl-add', role: 'group', 'aria-label': 'Add a block' },
          Object.entries(KINDS).map(([type, [name, what]]) =>
            h(
              'button',
              { type: 'button', class: type, title: what, onclick: () => add(type) },
              icon('plus', 14),
              name,
            ),
          ),
        ),
        board,
        say,
        settings,
      ),
      h(
        'section',
        { 'aria-label': 'The robot' },
        h('div', { class: 'lab-floor' }, plan.el, read),
        tip,
        h('div', { class: 'row' }, play, mini('reset', 'Start again', again), floors),
        tryAll,
        tries,
      ),
    ),
    h(
      'section',
      { class: 'bl-code' },
      h('h2', {}, 'Your blocks are a real program'),
      h('div', {
        html: md(
          'Every block is a ROS 2 **node**, and every line is a **topic**. Change a block, and the program changes with it.',
        ),
      }),
      seg('', Object.entries(WAYS), way, (v) => {
        way = v;
        drawCode();
      }),
      code,
    ),
  );
  f.floor = floor;
  plan.map(FLOORS[floor]);
  plan.el.classList.toggle('pick', !!goal());
  tip.hidden = !goal();
  drawBoard();
  drawSettings();
  drawCode();
  draw();
  tryAll.disabled = !result.chain;
  playing(!!result.chain && !calm);
  return () => {
    time.stop();
  };
}
