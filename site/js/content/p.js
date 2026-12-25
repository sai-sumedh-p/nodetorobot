const HOME = '/home/kit/code';
const near = (a, b, d = 0.002) => Math.abs(a - b) <= d;
const put = (s, files) => {
  for (const [n, t] of Object.entries(files)) s.write(`~/code/${n}`, t);
  s.write('~/.bashrc', 'cd ~/code\n');
};
const code = (s, n) => s.file(`~/code/${n}`) || '';
// Did the learner run this file, and did it print what it should?
const ran = (s, n, re, ok = 0) =>
  s
    .progs()
    .some((r) => /^python3?$/.test(r.argv[0]) && r.argv[1]?.endsWith(n) && r.code === ok && re.test(r.out));
const tested = (s, n, k) =>
  s
    .progs()
    .some(
      (r) =>
        /pytest/.test(r.line) &&
        r.code === 0 &&
        new RegExp(`(^|\\D)${k} passed`).test(r.out) &&
        (!/\w+\.py/.test(r.line) || r.line.includes(n)),
    );
// Runs the learner's file again with other values in it: a program that only
// prints the expected answer does not pass.
const quote = (t) => `'${t.replace(/'/g, "'\\''")}'`;
const last = (o) => o.trim().split('\n').at(-1)?.slice(0, 160) || 'nothing';
const again = (s, name, subs, want) => {
  const src = code(s, name);
  if (!src) return false;
  let t = src;
  const lines = [];
  for (const [a, b] of subs) {
    if (!a.test(t)) {
      s.tell(
        `We also run ${name} with other values, and could not find the line to change. Keep the first lines of the file as they were.`,
      );
      return false;
    }
    t = t.replace(a, b);
    lines.push(b);
  }
  const o = s.probe(`${name}${t}`, `cd ~/code; python3 -c ${quote(t)}`);
  if (o === null) return false;
  if (want(o)) return true;
  s.tell(
    `Right for these values. But we also ran ${name} with ${lines.map((l) => `\`${l}\``).join(' and ')}, and it printed \`${last(o)}\`. Let the program work it out from the variables.`,
  );
  return false;
};
const ask = (s, name, py, want) => {
  const o = s.probe(`${name}${code(s, name)}${py}`, `cd ~/code; python3 -c ${quote(py)}`);
  if (o === null) return false;
  if (want(o)) return true;
  s.tell(
    `The visible tests pass, but we also tried ${name} with other values, and there it failed: \`${last(o)}\`. Look at the task again: does your code do that for every value?`,
  );
  return false;
};

const CLAMP_T =
  'from tools import clamp\n\n\ndef test_inside():\n    assert clamp(0.3, 0.0, 0.5) == 0.3\n\n\ndef test_too_low():\n    assert clamp(-1.0, 0.0, 0.5) == 0.0\n\n\ndef test_too_high():\n    assert clamp(2.0, 0.0, 0.5) == 0.5\n';
const WHEEL_T =
  'import pytest\nfrom tools import wheel_speeds\n\n\ndef test_straight():\n    assert wheel_speeds(0.3, 0.0) == pytest.approx((0.3, 0.3))\n\n\ndef test_turn_left():\n    left, right = wheel_speeds(0.0, 1.0)\n    assert left == pytest.approx(-0.08)\n    assert right == pytest.approx(0.08)\n\n\ndef test_wider_robot():\n    left, right = wheel_speeds(0.2, 1.0, base=0.4)\n    assert left == pytest.approx(0.0)\n    assert right == pytest.approx(0.4)\n';
const TOOLS =
  'def clamp(value, low, high):\n    """Keeps value between low and high."""\n    # Write this one now.\n\n\ndef wheel_speeds(v, w, base=0.16):\n    """Turns forward speed v and turning speed w into (left, right)."""\n    # Write this one in the third step.\n';
// A room with a chair at 57 degrees and something nearer to the front.
const RANGES = Array.from({ length: 360 }, (_, i) => {
  const a = (i * Math.PI) / 180;
  const wall = Math.min(
    2.4 / Math.max(1e-6, Math.abs(Math.cos(a))),
    1.9 / Math.max(1e-6, Math.abs(Math.sin(a))),
  );
  let d = wall;
  if (i >= 53 && i <= 61) d = 0.31 + Math.abs(i - 57) * 0.012;
  if (i >= 350 || i <= 3) d = 0.82 + (((i + 10) % 360) % 7) * 0.013;
  if ([12, 13, 140, 141, 233].includes(i)) return '0.0';
  if ([100, 101, 300].includes(i)) return "float('inf')";
  return d.toFixed(2);
});
const SCAN = `# One scan of a lidar: 360 distances in metres, one for each degree.\n# Entry 0 looks straight ahead, and the index grows to the left.\nranges = [\n${Array.from({ length: 36 }, (_, k) => `    ${RANGES.slice(k * 10, k * 10 + 10).join(', ')},`).join('\n')}\n]\n`;
const num = (x) => (x.startsWith('f') ? Infinity : Number(x));
const good = (l) => l.map(num).filter((r) => r > 0.1 && r < 10);
const FRONT = Math.min(...good([...RANGES.slice(-20), ...RANGES.slice(0, 21)]));
// The same program with another scan next to it.
const ODD =
  'inf = float("inf")\nranges = [2.0] * 360\nranges[5] = 0.0\nranges[200] = inf\nranges[90] = 0.77\nranges[350] = 1.25\n';
const elsewhere = (s, name, want) => {
  const src = code(s, name);
  const o = s.probe(
    `odd ${name}${src}`,
    `mkdir -p /tmp/odd; cd /tmp/odd; echo ${quote(ODD)} > scan.py; python3 -c ${quote(src)}`,
  );
  if (o === null) return false;
  if (want(o)) return true;
  s.tell(
    `Right for this scan. With a different scan, ${name} printed \`${last(o)}\`, and that is not what we expected. Work it out from the list.`,
  );
  return false;
};
const BUS =
  '"""A tiny message system for practice."""\nlisteners = {}\n\n\ndef subscribe(topic, callback):\n    listeners.setdefault(topic, []).append(callback)\n\n\ndef publish(topic, message):\n    for callback in listeners.get(topic, []):\n        callback(message)\n\n\ndef play():\n    """Sends the positions of a short drive: forward, and a little back."""\n    for x in [0.0, 0.5, 1.0, 1.5, 1.25]:\n        publish(\'pose\', x)\n';
const FILTER =
  '"""Calms a jumpy distance sensor: the middle one of the last few readings."""\n\n\nclass DistanceFilter:\n    history = []\n\n    def __init__(self, size=5, max_range=10.0):\n        self.size = size\n        self.max_range = max_range\n        self.ignored = 0\n\n    def good(self, value):\n        return value > 0 and value <= self.max_range\n\n    def add(self, value):\n        """Takes a new reading and returns the filtered distance."""\n        if self.good(value):\n            self.history.append(value)\n        else:\n            self.ignored += 1\n        if len(self.history) > self.size + 1:\n            self.history.pop()\n        return self.value()\n\n    def value(self):\n        """The middle of the last readings, or None if there are none."""\n        middle = len(self.history) // 2\n        return self.history.sort()[middle]\n\n    def reset(self):\n        history = []\n';
const FILTER_T =
  "from filter import DistanceFilter\n\n\ndef test_one_reading():\n    assert DistanceFilter().add(2.0) == 2.0\n\n\ndef test_the_middle_one_wins():\n    f = DistanceFilter()\n    f.add(1.0)\n    f.add(9.0)  # a jump\n    assert f.add(2.0) == 2.0\n\n\ndef test_only_the_last_readings_count():\n    f = DistanceFilter(size=3)\n    for d in [1.0, 1.0, 1.0, 5.0, 5.0]:\n        result = f.add(d)\n    assert result == 5.0\n\n\ndef test_two_filters_do_not_share():\n    left = DistanceFilter()\n    right = DistanceFilter()\n    left.add(1.0)\n    assert right.add(4.0) == 4.0\n\n\ndef test_nonsense_is_ignored():\n    f = DistanceFilter()\n    f.add(2.0)\n    for bad in [None, float('nan'), float('inf'), 0.0, -1.0]:\n        assert f.add(bad) == 2.0\n    assert f.ignored == 5\n\n\ndef test_no_reading_yet():\n    assert DistanceFilter().value() is None\n\n\ndef test_reset():\n    f = DistanceFilter()\n    f.add(3.0)\n    f.reset()\n    assert f.value() is None\n    assert f.add(1.0) == 1.0\n";
const base = { terms: 1, py: true, sourced: false, keep: true, views: ['files'] };

export default {
  p1: {
    ...base,
    open: '~/code/wheel.py',
    setup(s) {
      put(s, {
        'wheel.py':
          'radius = 0.036  # of the wheel, in metres\nturns = 12      # how often it turned\n\n# Work out how far the robot drove. Call it distance and print it.\n',
        'sum.py': "reading = '41'  # the sensor sends text\nlimit = 5\n\nprint(reading + limit)\n",
      });
    },
    steps: [
      {
        check: (s) =>
          s
            .progs()
            .some(
              (r) =>
                /^python3?$/.test(r.argv[0]) && r.argv.length === 1 && /0\.226/.test(r.out) && r.code === 0,
            ),
      },
      {
        check: (s) =>
          ran(s, 'wheel.py', /2\.71/) &&
          again(
            s,
            'wheel.py',
            [
              [/^radius *= *[\d.]+/m, 'radius = 0.05'],
              [/^turns *= *\d+/m, 'turns = 10'],
            ],
            (o) => near(parseFloat(/3\.1\d*/.exec(o)?.[0] ?? 0), 3.1416, 0.01),
          ),
      },
      {
        check: (s) =>
          ran(s, 'wheel.py', /^Kit drove 2\.71 m$/m) &&
          again(
            s,
            'wheel.py',
            [
              [/^radius *= *[\d.]+/m, 'radius = 0.05'],
              [/^turns *= *\d+/m, 'turns = 10'],
            ],
            (o) => /^Kit drove 3\.14 m$/m.test(o),
          ),
      },
      {
        check: (s) =>
          ran(s, 'sum.py', /^46$/m) &&
          again(s, 'sum.py', [[/^reading *= *'41'/m, "reading = '7'"]], (o) => /^12$/m.test(o)),
      },
      {},
    ],
  },
  p2: {
    ...base,
    open: '~/code/battery.py',
    setup(s) {
      put(s, {
        'battery.py':
          'level = 18  # percent\n\n# Print "charge now" below 20, "ok" from 50 upwards, and "soon" in between.\n',
        'drain.py':
          'level = 100\nminutes = 0\n\n# Take 7 off level and add 10 to minutes, as long as level is above 20.\n\nprint(minutes)\n',
        'corners.py': "for i in range(4):\n    print('corner', i)\n",
        'close.py':
          'distances = [1.20, 0.48, 0.95, 0.31, 2.40, 0.44, 0.50]\ncount = 0\n\n# Count the distances that are smaller than 0.5.\n\nprint(count)\n',
        'broken.py': "for i in range(3):\nprint('forward')\n    print('stop')\n",
        'forever.py': "import time\n\nwhile True:\n    print('looking around')\n    time.sleep(0.5)\n",
      });
    },
    steps: [
      {
        check: (s) =>
          ran(s, 'battery.py', /charge now|soon|ok/) &&
          [
            [18, 'charge now'],
            [19, 'charge now'],
            [20, 'soon'],
            [49, 'soon'],
            [50, 'ok'],
            [90, 'ok'],
          ]
            .map(([v, w]) =>
              again(s, 'battery.py', [[/^level *= *\d+/m, `level = ${v}`]], (o) => o.trim() === w),
            )
            .every(Boolean),
      },
      {
        views: ['files'],
        check: (s) =>
          ran(s, 'drain.py', /^120$/m) &&
          again(s, 'drain.py', [[/^level *= *\d+/m, 'level = 60']], (o) => /^60$/m.test(o)),
      },
      { check: (s) => ran(s, 'corners.py', /corner 3/) },
      {},
      {
        check: (s) =>
          ran(s, 'close.py', /^3$/m) &&
          again(
            s,
            'close.py',
            [[/^distances *= *\[[^\]]*\]/m, 'distances = [0.1, 0.2, 9.0, 0.49, 0.5, 0.3, 0.0]']],
            (o) => /^5$/m.test(o),
          ),
      },
      { check: (s) => ran(s, 'broken.py', /^forward\nforward\nforward\nstop\n*$/) },
      {
        check: (s) =>
          ran(s, 'forever.py', /looking around/, 130) ||
          s
            .progs()
            .some(
              (r) =>
                /forever\.py/.test(r.line) &&
                r.code !== null &&
                /looking around[\s\S]*KeyboardInterrupt/.test(r.out),
            ),
      },
    ],
  },
  p3: {
    ...base,
    open: '~/code/tools.py',
    setup(s) {
      put(s, {
        'tools.py': TOOLS,
        'test_clamp.py': CLAMP_T,
        'test_wheels.py': WHEEL_T,
        'drive.py':
          "from tools import clamp\n\nspeed = 0.9\nclamp(speed, 0.0, 0.4)\nprint('driving at', speed)\n",
      });
    },
    steps: [
      {
        check: (s) =>
          tested(s, 'test_clamp.py', 3) &&
          ask(
            s,
            'tools.py',
            'from tools import clamp\nprint(clamp(7, -3, 5), clamp(-9, -3, 5), clamp(1.5, -3, 5), clamp(5, -3, 5))',
            (o) => /^5 -3 1\.5 5$/m.test(o),
          ),
      },
      {},
      {
        check: (s) =>
          tested(s, 'test_wheels.py', 3) &&
          ask(
            s,
            'tools.py',
            "from tools import wheel_speeds\na, b = wheel_speeds(0.5, -2.0, 0.3)\nprint(f'{a:.3f} {b:.3f}')",
            (o) => /^0\.800 0\.200$/m.test(o),
          ),
      },
      {
        check: (s) =>
          ran(s, 'drive.py', /^driving at 0\.4$/m) &&
          again(s, 'drive.py', [[/^speed *= *0\.9/m, 'speed = 0.25']], (o) => /^driving at 0\.25$/m.test(o)),
      },
      {},
    ],
  },
  p4: {
    ...base,
    open: '~/code/look.py',
    setup(s) {
      put(s, {
        'scan.py': SCAN,
        'look.py':
          'from scan import ranges\n\nprint(len(ranges))   # how many entries\nprint(ranges[0])     # straight ahead\n',
        'nearest.py': '# Print the smallest distance and its index, like: 0.31 at 57\n',
        'front.py':
          'from scan import ranges\n\n# Print the smallest good distance within 20 degrees of straight ahead.\n',
        'settings.py':
          "settings = {'name': 'Kit', 'max_speed': 0.4, 'wheels': 2}\n\n# Set max_speed to 0.3 and add lidar with the value True.\n# Then print each setting on its own line, like: name: Kit\n",
      });
    },
    steps: [
      { check: (s) => ran(s, 'look.py', /^360$/m) },
      {},
      { check: (s) => ran(s, 'nearest.py', /0\.0 at 12\b/) },
      {
        check: (s) =>
          ran(s, 'nearest.py', /0\.31 at 57\b/) && elsewhere(s, 'nearest.py', (o) => /0\.77 at 90\b/.test(o)),
      },
      {
        check: (s) =>
          ran(s, 'front.py', new RegExp(`^${FRONT}`, 'm')) &&
          elsewhere(s, 'front.py', (o) => /1\.25/.test(o) && !/0\.77/.test(o)),
      },
      {
        check: (s) =>
          ran(s, 'settings.py', /^name: Kit\nmax_speed: 0\.3\nwheels: 2\nlidar: True$/m) &&
          again(s, 'settings.py', [[/'wheels': 2/, "'wheels': 4, 'camera': 1"]], (o) =>
            /^wheels: 4\ncamera: 1\nlidar: True$/m.test(o),
          ),
      },
      {},
    ],
  },
  p5: {
    ...base,
    open: '~/code/battery.py',
    setup(s) {
      put(s, {
        'battery.py':
          'class Battery:\n    def __init__(self, capacity):\n        self.capacity = capacity\n        self.charge = capacity\n\n    def use(self, amount):\n        pass  # Take amount off self.charge, but never go below 0.\n\n    def percent(self):\n        pass  # Return the charge in percent of the capacity.\n',
        'test_battery.py':
          'from battery import Battery\n\n\ndef test_full():\n    assert Battery(50).percent() == 100\n\n\ndef test_half():\n    b = Battery(50)\n    b.use(25)\n    assert b.percent() == 50\n\n\ndef test_never_below_zero():\n    b = Battery(10)\n    b.use(99)\n    assert b.charge == 0\n\n\ndef test_two_batteries():\n    a = Battery(10)\n    b = Battery(10)\n    a.use(5)\n    assert b.percent() == 100\n',
        'arm.py':
          "class Gripper:\n    def open():\n        print('open')\n\n\ngripper = Gripper()\ngripper.open()\n",
        'robot.py':
          'class Robot:\n    def __init__(self, name):\n        self.name = name\n        self.x = 0.0\n\n    def drive(self, metres):\n        self.x += metres\n',
        'kit.py':
          'from robot import Robot\n\n\nclass Kit(Robot):\n    # Write __init__ and wave here.\n    pass\n',
        'test_kit.py':
          "from kit import Kit\nfrom robot import Robot\n\n\ndef test_has_a_name():\n    assert Kit().name == 'kit'\n\n\ndef test_drives_like_a_robot():\n    k = Kit()\n    k.drive(2.0)\n    assert k.x == 2.0\n    assert isinstance(k, Robot)\n\n\ndef test_waves():\n    k = Kit()\n    assert k.arm == 'folded'\n    k.wave()\n    assert k.arm == 'up'\n",
      });
    },
    steps: [
      {},
      {
        check: (s) =>
          tested(s, 'test_battery.py', 4) &&
          ask(
            s,
            'battery.py',
            'from battery import Battery\nb = Battery(80)\nb.use(20)\nb.use(40)\nprint(b.percent(), b.charge)\nb.use(21)\nprint(b.percent())',
            (o) => /^25(\.0)? 20\n0(\.0)?$/m.test(o),
          ),
      },
      { check: (s) => ran(s, 'arm.py', /^open$/m) },
      {
        check: (s) =>
          tested(s, 'test_kit.py', 3) &&
          ask(
            s,
            'kit.py',
            'import robot\nrobot.Robot.battery = 7\nold = robot.Robot.__init__\ndef init(self, name):\n    old(self, name)\n    self.seen = name.upper()\nrobot.Robot.__init__ = init\nfrom kit import Kit\nk = Kit()\nprint(k.battery, k.seen, k.arm)',
            (o) => /^7 KIT folded$/m.test(o),
          ),
      },
      {},
    ],
  },
  p6: {
    ...base,
    open: '~/code/listen.py',
    setup(s) {
      put(s, {
        'bus.py': BUS,
        'listen.py':
          "import bus\n\n# Write on_pose(x) here, and subscribe it to 'pose'.\n\nbus.play()  # sends the messages of a short test drive\n",
        'trip.py':
          "import bus\n\n\nclass Trip:\n    def __init__(self):\n        self.last = None\n        self.distance = 0.0\n        bus.subscribe('pose', self.on_pose)\n\n    def on_pose(self, x):\n        pass  # Add the way since the last position to self.distance.\n\n\nif __name__ == '__main__':\n    trip = Trip()\n    bus.play()\n    print(f'{trip.distance:.2f} m')\n",
        'test_trip.py':
          "import bus\nimport pytest\nfrom trip import Trip\n\n\ndef test_nothing_yet():\n    assert Trip().distance == 0.0\n\n\ndef test_first_message_is_no_way():\n    t = Trip()\n    t.on_pose(3.0)\n    assert t.distance == 0.0\n\n\ndef test_there_and_back():\n    t = Trip()\n    for x in [0.0, 2.0, 1.0]:\n        bus.publish('pose', x)\n    assert t.distance == pytest.approx(3.0)\n",
        'readings.txt': '1.50\n1.52\nn/a\n1.48\n\n1.49\nerror 7\n1.51\n',
        'average.py':
          "total = 0.0\ncount = 0\n\nfor line in open('readings.txt'):\n    value = float(line)\n    total += value\n    count += 1\n\nprint(f'{total / count:.2f}')\n",
        'crash.py':
          "def speed(metres, seconds):\n    return metres / seconds\n\n\ndef report(trips):\n    for metres, seconds in trips:\n        print(f'{speed(metres, seconds):.2f} m/s')\n\n\nreport([(1.0, 2.0), (0.5, 1.0), (0.3, 0.0)])\n",
        'lamp.py':
          "def switch(on):\n    return 'lamp is on' if on else 'lamp is off'\n\n\nprint('testing the lamp')\n",
        'use.py': 'from lamp import switch\n\nprint(switch(True))\n',
      });
    },
    steps: [
      {
        check: (s) =>
          ran(s, 'listen.py', /at 0\.0\nat 0\.5\nat 1\.0\nat 1\.5\nat 1\.25/) &&
          ask(
            s,
            'listen.py',
            "import bus\nold = bus.play\nbus.play = lambda: [bus.publish('pose', v) for v in (7.5, 8.5)]\nexec(open('listen.py').read())",
            (o) => /at 7\.5\nat 8\.5/.test(o),
          ),
      },
      {},
      {
        views: ['files'],
        check: (s) =>
          tested(s, 'test_trip.py', 3) &&
          ask(
            s,
            'trip.py',
            "import bus\nfrom trip import Trip\nt = Trip()\nfor x in (1.0, 4.0, -1.0):\n    bus.publish('pose', x)\nprint(t.distance)",
            (o) => /^8\.0$/m.test(o),
          ),
      },
      {
        check: (s) =>
          ran(s, 'average.py', /^1\.50$/m) &&
          s
            .probe(
              `avg${code(s, 'average.py')}`,
              `mkdir -p /tmp/a; cd /tmp/a; printf '4\\nx\\n2\\n\\n6\\n' > readings.txt; python3 -c ${quote(code(s, 'average.py'))}`,
            )
            ?.match(/^4\.00$/m) != null,
      },
      { check: (s) => s.progs().some((r) => /crash\.py/.test(r.line) && /ZeroDivisionError/.test(r.out)) },
      {},
      {
        check: (s) =>
          ran(s, 'use.py', /^lamp is on\n*$/) &&
          ask(s, 'lamp.py', "import runpy\nrunpy.run_path('lamp.py', run_name='__main__')", (o) =>
            /testing the lamp/.test(o),
          ),
      },
    ],
  },
  p7: {
    ...base,
    boss: true,
    open: '~/code/filter.py',
    setup(s) {
      put(s, { 'filter.py': FILTER, 'test_filter.py': FILTER_T });
    },
    steps: [
      {
        checks: [
          { ok: (s) => tested(s, 'test_filter.py', 7) && code(s, 'test_filter.py') === FILTER_T },
          {
            ok: (s) =>
              code(s, 'filter.py') !== FILTER &&
              s.progs({ all: true }).some((r) => /pytest/.test(r.line)) &&
              ask(
                s,
                'filter.py',
                'from filter import DistanceFilter as F\nf = F(size=4, max_range=3.0)\nr = [f.add(x) for x in (2.0, 2.2, 3.5, 2.1, None, 3.0, 0.4, 0.5, 0.6)]\ng = F()\ng.add(1.0)\ng.reset()\nh = F(size=1)\nh.add(5.0)\nprint(f.ignored, sorted(f.history), r[3], r[4], g.value(), h.add(6.0), len(h.history))',
                (o) => /^2 \[0\.4, 0\.5, 0\.6, 3\.0\] 2\.1 2\.1 None 6\.0 1$/m.test(o),
              ),
          },
        ],
      },
    ],
  },
};
