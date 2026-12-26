// A service with a type of our own: a server that calculates an answer, and a client that asks from
// the command line.
import { decode } from '../errors.js';
import { alive, first, gap } from '../tutor.js';
import { program } from './code.js';
import { bare, build, code, key, makePackages, start, writePrograms, writeTypes } from './common.js';
import { dependsGap, dependsOk, typeGap, typeOk } from './watch.js';

const near = (a, b) =>
  typeof b === 'number' ? Math.abs(Number(a) - b) <= Math.max(0.01, Math.abs(b) * 0.001) : a === b;

export const ROBOTS = [
  {
    id: 'parcels',
    title: 'The parcel sorter',
    story:
      'A robot in a post office puts parcels on shelves. It does not know the shelves itself. It asks another program where a parcel belongs.',
    srv: 'FindShelf',
    ask: ['float64 weight_kg', 'bool fragile'],
    answer: ['int32 shelf', 'string reason'],
    path: 'find_shelf',
    server: 'shelf_server',
    client: 'ask_shelf',
    rules: `- A fragile parcel always goes to shelf 1.
- Other parcels go to shelf 2 up to 5 kg, to shelf 3 up to 20 kg, and to shelf 4 if they are heavier.
- \`reason\` is a few words of your own, for example \`fragile\` or \`heavy\`.`,
    solve: ({ weight_kg: w, fragile }) => ({ shelf: fragile ? 1 : w <= 5 ? 2 : w <= 20 ? 3 : 4 }),
    filled: ['reason'],
    py: [
      'if request.fragile:',
      "    response.shelf, response.reason = 1, 'fragile'",
      'elif request.weight_kg <= 5.0:',
      "    response.shelf, response.reason = 2, 'light'",
      'elif request.weight_kg <= 20.0:',
      "    response.shelf, response.reason = 3, 'medium'",
      'else:',
      "    response.shelf, response.reason = 4, 'heavy'",
    ],
    probes: [
      { weight_kg: 5, fragile: false },
      { weight_kg: 12, fragile: false },
      { weight_kg: 20.5, fragile: false },
      { weight_kg: 30, fragile: true },
    ],
    args: 'the weight and the word `yes` or `no` for fragile',
    example: '12.5 no',
    read: ([w, f]) => ({ weight_kg: Number(w), fragile: f === 'yes' }),
    fill: ['request.weight_kg = float(sys.argv[1])', "request.fragile = sys.argv[2] == 'yes'"],
    print: "f'shelf {answer.shelf}: {answer.reason}'",
    says: ({ shelf }) => [shelf],
  },
  {
    id: 'scooter',
    title: 'The range of a scooter',
    story:
      'A company rents out scooters that drive to the customer by themselves. Before a trip begins, a program asks how far the scooter can go with this battery and this load.',
    srv: 'EstimateRange',
    ask: ['float64 charge', 'float64 load_kg'],
    answer: ['float64 range_km', 'bool enough'],
    path: 'estimate_range',
    server: 'range_server',
    client: 'ask_range',
    rules: `- \`charge\` is between 0.0 (empty) and 1.0 (full).
- The range in km is \`charge * (40 - load_kg / 5)\`. It is never below 0.
- \`enough\` is true if the range is at least 10 km.`,
    solve({ charge, load_kg: l }) {
      const range_km = Math.max(0, charge * (40 - l / 5));
      return { range_km, enough: range_km >= 10 };
    },
    py: [
      'range_km = request.charge * (40.0 - request.load_kg / 5.0)',
      'response.range_km = max(0.0, range_km)',
      'response.enough = response.range_km >= 10.0',
    ],
    probes: [
      { charge: 1, load_kg: 0 },
      { charge: 0.5, load_kg: 100 },
      { charge: 0.45, load_kg: 80 },
      { charge: 0.9, load_kg: 250 },
    ],
    args: 'the charge and the load',
    example: '0.8 60',
    read: ([c, l]) => ({ charge: Number(c), load_kg: Number(l) }),
    fill: ['request.charge = float(sys.argv[1])', 'request.load_kg = float(sys.argv[2])'],
    print: "f'{answer.range_km:.1f} km, enough: {answer.enough}'",
    says: ({ range_km: r }) => [r],
  },
  {
    id: 'harbour',
    title: 'The way to the charger',
    story:
      'Small transport robots drive through a harbour. When a battery is low, the robot asks how far it is to a charging station, and in which direction it has to turn.',
    srv: 'WayTo',
    ask: ['geometry_msgs/Point robot', 'geometry_msgs/Point station'],
    answer: ['float64 distance', 'float64 direction'],
    deps: ['geometry_msgs'],
    path: 'way_to',
    server: 'way_server',
    client: 'ask_way',
    rules: `- \`distance\` is the length of the straight line on the ground, in metres. The height \`z\` does not count.
- \`direction\` is the angle of this line in radians: \`atan2(y, x)\` of the way from the robot to the station.`,
    solve({ robot: a, station: b }) {
      const [x, y] = [b.x - a.x, b.y - a.y];
      return { distance: Math.hypot(x, y), direction: Math.atan2(y, x) };
    },
    imports: ['import math'],
    py: [
      'x = request.station.x - request.robot.x',
      'y = request.station.y - request.robot.y',
      'response.distance = math.hypot(x, y)',
      'response.direction = math.atan2(y, x)',
    ],
    probes: [
      { robot: { x: 0, y: 0 }, station: { x: 3, y: 4 } },
      { robot: { x: 2, y: 1, z: 5 }, station: { x: 2, y: -4 } },
      { robot: { x: 1, y: 1 }, station: { x: -2, y: 5 } },
    ],
    args: 'x and y of the robot, then x and y of the station',
    example: '0 0 3 4',
    read: ([a, b, c, d]) => ({ robot: { x: +a, y: +b }, station: { x: +c, y: +d } }),
    fill: [
      'request.robot.x, request.robot.y = float(sys.argv[1]), float(sys.argv[2])',
      'request.station.x, request.station.y = float(sys.argv[3]), float(sys.argv[4])',
    ],
    print: "f'{answer.distance:.2f} m, direction {answer.direction:.2f} rad'",
    says: ({ distance, direction }) => [distance, direction],
  },
  {
    id: 'gripper',
    title: 'The force of the gripper',
    story:
      'A robot arm packs very different things into boxes. If the gripper presses too little, they fall down. If it presses too hard, they break. Before every grip, the arm asks how strong it should be.',
    srv: 'GripForce',
    ask: ['string material', 'float64 mass_kg'],
    answer: ['bool possible', 'float64 force'],
    path: 'grip_force',
    server: 'grip_server',
    client: 'ask_grip',
    rules: `- The force in newtons is \`mass_kg * 9.81 / (2 * friction)\`. The friction is 0.8 for \`rubber\`, 0.4 for \`wood\` and 0.2 for \`glass\`.
- The gripper can press with 60 newtons at most. If it needs more, or if the material is unknown, \`possible\` is false and \`force\` is 0.0.`,
    solve({ material, mass_kg: m }) {
      const mu = { rubber: 0.8, wood: 0.4, glass: 0.2 }[material];
      const force = mu ? (m * 9.81) / (2 * mu) : Infinity;
      return force <= 60 ? { possible: true, force } : { possible: false, force: 0 };
    },
    top: "FRICTION = {'rubber': 0.8, 'wood': 0.4, 'glass': 0.2}",
    py: [
      'friction = FRICTION.get(request.material)',
      'response.possible = False',
      'response.force = 0.0',
      'if friction is not None:',
      '    force = request.mass_kg * 9.81 / (2.0 * friction)',
      '    if force <= 60.0:',
      '        response.possible = True',
      '        response.force = force',
    ],
    probes: [
      { material: 'rubber', mass_kg: 2 },
      { material: 'glass', mass_kg: 1.5 },
      { material: 'glass', mass_kg: 4 },
      { material: 'soap', mass_kg: 1 },
    ],
    args: 'the material and the mass',
    example: 'wood 1.5',
    read: ([a, b]) => ({ material: a, mass_kg: Number(b) }),
    fill: ['request.material = sys.argv[1]', 'request.mass_kg = float(sys.argv[2])'],
    print: "f'possible: {answer.possible}, force {answer.force:.1f} N'",
    says: ({ force }) => [force],
  },
];
const yaml = (v) =>
  v && typeof v === 'object'
    ? `{${Object.entries(v)
        .map(([k, x]) => `${k}: ${yaml(x)}`)
        .join(', ')}}`
    : typeof v === 'number' && Number.isInteger(v)
      ? `${v}.0`
      : String(v);

/** A server and its client: their names, their programs, and how to see whether they are right. */
export function service({ pick, r }, folder = null) {
  const c = pick(ROBOTS);
  const x = {
    c,
    ws: folder || `~/${c.id}_ws`,
    pkg: `${c.id}_office`,
    faces: `${c.id}_interfaces`,
    file: `srv/${c.srv}.srv`,
    lines: [...c.ask, '---', ...c.answer],
    deps: c.deps || [],
    kind: 'service',
  };
  const { pkg, faces } = x;
  const { server, client } = c;
  x.uses = ['rclpy', faces];
  const name = `/${c.id}/${c.path}`;
  const type = `${faces}/srv/${c.srv}`;
  const call = (q) => `ros2 service call ${name} ${type} "${yaml(q)}"`;
  const mine = r.pick(c.probes);
  /** Every answer of the server is compared with the right one. */
  const listen = (s) => {
    s.s.asked = [];
    s.g.on('reply', ({ server: e, req, res }) => {
      if (e.name !== name) return;
      const want = c.solve(req);
      const wrong = Object.entries(want).find(([k, v]) => !near(res[k], v));
      const empty = (c.filled || []).find((k) => !res[k]);
      s.s.asked.push({ req, res, want, wrong: wrong?.[0] || empty || null, empty });
    });
  };
  const offered = (s) =>
    [...(s.g.services.get(name)?.servers || [])].find((e) => e.node.fq === `/${server}` && e.type === type);
  const asked = (s, re) => s.progs({ all: true }).filter((e) => re.test(e.line));
  /** Somebody has asked, and got an answer. Before that, nobody shall see the server fail by itself. */
  const known = (s) =>
    asked(s, /^ros2 (service call|run)\b/).some(
      (e) =>
        (e.line.includes(name.slice(1)) && /response:/.test(e.out)) ||
        (e.line.includes(` ${client} `) && e.code === 0 && e.out),
    );
  /** Difficult questions, asked out of sight. */
  const tested = (s) => {
    const e = known(s) && offered(s);
    if (!e) return null;
    const out = c.probes.map((q, i) => s.probe(`${e.node.proc?.pid}-${i}`, call(q)));
    return out.every((o) => o !== null) ? s.s.asked.slice(-40) : null;
  };
  const answersOk = (s) => {
    const l = tested(s);
    return !!l && l.length >= c.probes.length && l.slice(-c.probes.length).every((e) => !e.wrong);
  };
  const clientOk = (s) =>
    asked(s, new RegExp(`ros2 run ${pkg} ${client} `)).some((e) => {
      const args = e.line.split(`${client} `)[1].trim().split(/\s+/);
      const want = c.says(c.solve(c.read(args)));
      const got = (e.out.replace(/\[[\d.]+\]/g, '').match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
      return e.code === 0 && want.every((w) => got.some((g) => Math.abs(g - w) <= 0.051));
    });
  const gaps = {
    offer: (s) => {
      if (offered(s)) return null;
      const e = [...s.g.services.values()]
        .flatMap((v) => [...v.servers].map((q) => [v.name || q.name, q]))
        .find(([n, q]) => q.node.fq === `/${server}` && !/parameter|type_description/.test(n));
      return !e
        ? `\`${server}\` runs, but it offers no service. That is \`self.create_service(${c.srv}, '${name}', self.on_request)\`.`
        : e[1].type !== type
          ? `The service has the type \`${e[1].type}\`. The question asks for \`${type}\`.`
          : `The service is called \`${e[0]}\`. The question asks for \`${name}\`.`;
    },
    answers: (s) => {
      const e = (tested(s) || s.s.asked).findLast((q) => q.wrong);
      if (!e) return null;
      return e.empty
        ? `For \`${yaml(e.req)}\`, the field \`${e.empty}\` is empty.`
        : `For \`${yaml(e.req)}\`, \`${e.wrong}\` should be ${yaml(e.want[e.wrong])}. Your server says ${yaml(e.res[e.wrong] ?? 'nothing')}.`;
    },
    call: (s) =>
      asked(s, /^ros2 service call\b/).some((e) => e.line.includes(name))
        ? null
        : `The server is ready. Ask it from a second terminal: \`${call(mine)}\`.`,
    client: (s) => {
      if (clientOk(s)) return null;
      const e = asked(s, new RegExp(`ros2 run ${pkg} ${client}\\b`)).at(-1);
      const why = e?.code > 0 && decode(e.out.slice(-3000));
      return !e
        ? `Now run the client: \`ros2 run ${pkg} ${client} ${c.example}\`.`
        : e.code === null
          ? /Waiting for the server/.test(e.out) && offered(s)
            ? `\`${client}\` waits, although the server is there. Does it ask for \`${name}\`, letter by letter?`
            : `\`${client}\` is still running. It should end after the answer. \`rclpy.spin_until_future_complete(node, future)\` waits for one answer, \`rclpy.spin(node)\` waits forever.`
          : e.code > 0
            ? `\`${client}\` has stopped with an error. Read its last line. ${why ? why.why : `Did you give it all values, as in \`${client} ${c.example}\`?`}`
            : `\`${client}\` has ended, but the right numbers are not in its output.`;
    },
  };
  const programs = {
    [server]: program({
      name: server,
      imports: [...(c.imports || []), `from ${faces}.srv import ${c.srv}`],
      top: c.top,
      init: [`self.create_service(${c.srv}, '${name}', self.on_request)`],
      methods: [
        [
          'on_request(self, request, response)',
          [...c.py, "self.get_logger().info(f'{request} -> {response}')", 'return response'],
        ],
      ],
    }),
    [client]: `import sys

import rclpy
from ${faces}.srv import ${c.srv}


def main():
    rclpy.init()
    node = rclpy.create_node('${client}')
    client = node.create_client(${c.srv}, '${name}')
    while not client.wait_for_service(timeout_sec=1.0):
        node.get_logger().info('Waiting for the server')

    request = ${c.srv}.Request()
${c.fill.map((l) => `    ${l}`).join('\n')}
    future = client.call_async(request)
    rclpy.spin_until_future_complete(node, future)

    answer = future.result()
    node.get_logger().info(${c.print})


if __name__ == '__main__':
    main()
`,
  };
  const text = `${x.lines.join('\n')}\n`;
  return {
    ...{ c, x, name, type, text, programs, gaps, listen, offered, asked, answersOk, clientOk },
    question: call(mine),
  };
}

export function ask(o) {
  const v = service(o);
  const { c, x, name, type, text, gaps, asked } = v;
  const { ws, pkg, faces } = x;
  const { server, client } = c;
  const has = { ws, both: true };
  return {
    title: c.title,
    terms: 2,
    views: ['files', 'log'],
    report: `${c.story} Write both programs, in the workspace \`${ws}\`.

The package \`${faces}\` defines the service type \`${c.srv}\`:

${code('', text)}

The package \`${pkg}\` has two programs:

1. **\`${server}\`** offers the service \`${name}\`. These are the rules:

${c.rules}

2. **\`${client}\`** asks it. It takes ${c.args} from the command line, waits for the server, prints the answer, and ends. For example: \`ros2 run ${pkg} ${client} ${c.example}\`.`,
    setup: bare,
    steps: [
      {
        t: 'Build both programs',
        md: 'You begin with an empty home folder. When the server runs, ask it with `ros2 service call`, before you write the client.',
        begin: v.listen,
        goals: [
          `ROS knows the type \`${type}\``,
          `\`${server}\` offers \`${name}\``,
          'You have asked it with `ros2 service call`',
          'Its answers are right, even for difficult questions',
          `\`${client}\` prints the right answer, and ends`,
          `\`package.xml\` of \`${pkg}\` names every package that your programs use`,
        ],
        checks: [
          { ok: (s) => typeOk(s, x) },
          { ok: (s) => !!v.offered(s) },
          {
            ok: (s) =>
              asked(s, /^ros2 service call\b/).some((e) => e.line.includes(name) && /response:/.test(e.out)),
          },
          { ok: (s) => v.answersOk(s) },
          { ok: (s) => v.clientOk(s) },
          { ok: (s) => dependsOk(s, pkg) && !!v.offered(s) },
        ],
        look: (s) =>
          first(
            () => typeGap(s, x),
            () => gap(s, pkg, [server], has),
            () => alive(s, pkg, server),
            () => gaps.offer(s),
            () => gaps.answers(s),
            () => gaps.call(s),
            () => gap(s, pkg, [client], has),
            () => gaps.client(s),
            () => dependsGap(s, pkg),
            'Everything looks right. Give it a few seconds.',
          ),
        hints: [
          `Two packages, made in \`${ws}/src\`: \`ros2 pkg create ${faces} --build-type ament_cmake\`, and \`ros2 pkg create ${pkg} --build-type ament_python --dependencies ${x.uses.join(' ')}\`.`,
          `The file \`${x.file}\` has the question above the three dashes, and the answer below. \`CMakeLists.txt\` and \`package.xml\` need the same lines as for a message.${x.deps.length ? ' The type uses `geometry_msgs`, so both files have to name that, too.' : ''}`,
          `The server: \`self.create_service(${c.srv}, '${name}', self.on_request)\`. The function gets \`request\` and \`response\`. It fills the response and returns it.`,
          `The client: \`create_client\`, \`wait_for_service\`, \`call_async\`, \`spin_until_future_complete\`, \`future.result()\`. The words of the command line are in \`sys.argv\`.`,
        ],
        seq: [
          ...makePackages(x),
          ...writeTypes(x, { [x.file]: text }),
          ...writePrograms(x, v.programs),
          ...build(x),
          key(1, `ros2 interface show ${type}`),
          ...start(x, [server]),
          key(2, `source ${ws}/install/setup.bash`),
          key(2, v.question),
          key(2, `ros2 run ${pkg} ${client} ${c.example}`),
        ],
      },
    ],
    debrief: `**Why a service, and not a topic?** One question, one answer. Nobody needs the answer again and again, and only the one who asks gets it.

**What does \`call_async\` give back?** A *future*: a box in which the answer will be. \`spin_until_future_complete\` lets ROS work until it is there.

**Why does the client wait for the server first?** The server may start later. A question that nobody hears gets lost.

**May the server take ten seconds?** Better not. While its callback works, it answers nobody else, and the one who asks does not know what is going on. For long jobs, there are actions.

**Where is the type defined?** In \`${faces}\`. Both programs import it from there, so they can never disagree about the fields.`,
  };
}
