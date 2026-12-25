// node tests/tools.mjs   The tools for your own robot: recordings, QoS rules,
// serial lines, model check, angles, meshes and ZIP files. The two recordings
// in tests/data were written by the official Python library (mcap 1.7).
import './dom.mjs';
import { readFile } from 'node:fs/promises';
import { deflateRawSync } from 'node:zlib';
import { Lab } from './lab.mjs';
import { exportRecording, importRecording, openRecording } from '../site/js/data/bagfile.js';
import { PRESETS, checkQos, codeFor, readInfo } from '../site/js/data/qos.js';
import { readMesh, sizeOf } from '../site/js/data/meshes.js';
import { unzip, zip } from '../site/js/data/zip.js';
import { checkModel } from '../site/js/sim/modelcheck.js';
import { qrot, quatRpy, rpyQuat, tfInv, tfMul } from '../site/js/engine/util.js';
import { saveBag } from '../site/js/engine/cli2.js';
import { strip } from '../site/js/engine/shell.js';
import { valueOf, valuePath } from '../site/js/ui/tools/recording.js';
import { parseLine } from '../site/js/ui/tools/serial.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name}${more && !ok ? `\n${typeof more === 'string' ? more : JSON.stringify(more)}` : ''}`,
  );
};
const near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- recordings ----
for (const how of ['lz4', 'zstd']) {
  const r = await openRecording(
    how,
    new Uint8Array(await readFile(new URL(`data/${how}.mcap`, import.meta.url))),
  );
  const [cmd, odd] = r.topics;
  const a = r.get(r.by[0][250]);
  const o = r.get(r.by[1][29]);
  check(
    `${how}: all messages of the official library`,
    cmd.count === 300 && odd.count === 30 && near(a.linear.x, 2.5) && near(a.angular.z, -125),
    r.topics,
  );
  check(
    `${how}: a type of one's own, with lists and long numbers`,
    o.label === 'nr 290 ä' &&
      o.data.length === 90 &&
      same(o.fixed, [1.5, 2.5, 290]) &&
      o.things[3].a === -3 &&
      o.things[3].name === 'xxx' &&
      String(o.big) === String(-(2 ** 40) - 290),
    o,
  );
}
{
  // a recording of the older kind, made by the real SQLite
  let sql = null;
  try {
    const w = process.emitWarning;
    process.emitWarning = () => {};
    sql = await import('node:sqlite');
    process.emitWarning = w;
  } catch {
    console.log('     (this Node has no SQLite, .db3 is not tested)');
  }
  if (sql) {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const dir = mkdtempSync(join(tmpdir(), 'ntr-'));
    const db = new sql.DatabaseSync(join(dir, 'a.db3'));
    db.exec(
      'CREATE TABLE schema(schema_version INTEGER PRIMARY KEY,ros_distro TEXT NOT NULL);CREATE TABLE topics(id INTEGER PRIMARY KEY,name TEXT NOT NULL,type TEXT NOT NULL,serialization_format TEXT NOT NULL,offered_qos_profiles TEXT NOT NULL,type_description_hash TEXT NOT NULL);CREATE TABLE messages(id INTEGER PRIMARY KEY,topic_id INTEGER NOT NULL,timestamp INTEGER NOT NULL,data BLOB NOT NULL);BEGIN',
    );
    db.exec(
      "INSERT INTO schema VALUES(4,'lyrical');INSERT INTO topics VALUES(1,'/text','std_msgs/msg/String','cdr','','');INSERT INTO topics VALUES(2,'/big','std_msgs/msg/UInt8MultiArray','cdr','','')",
    );
    const put = db.prepare('INSERT INTO messages(topic_id,timestamp,data) VALUES(?,?,?)');
    const cdr = (...b) => Buffer.concat([Buffer.from([0, 1, 0, 0]), ...b]);
    const u32 = (...n) => {
      const b = Buffer.alloc(n.length * 4);
      n.forEach((x, i) => b.writeUInt32LE(x, i * 4));
      return b;
    };
    for (let i = 0; i < 1500; i++) {
      const s = Buffer.from(`line ${i}\0`);
      const t = 1700000000000000000n + BigInt(i) * 1000000n;
      put.run(1, t, cdr(u32(s.length), s));
      if (i % 500 === 0)
        put.run(
          2,
          t + 5n,
          cdr(u32(0, 0, 30000), Buffer.from(Array.from({ length: 30000 }, (_, k) => (k * 7 + i) % 256))),
        );
    }
    db.exec('COMMIT');
    db.close();
    const r = await openRecording('a.db3', new Uint8Array(await readFile(join(dir, 'a.db3'))));
    rmSync(dir, { recursive: true });
    const big = r.get(r.by[1][2]).data;
    check(
      '.db3: many pages, and messages larger than a page',
      r.topics[0].count === 1500 &&
        r.get(r.by[0][1499]).data === 'line 1499' &&
        big.length === 30000 &&
        big[29999] === (29999 * 7 + 1000) % 256,
      r.topics,
    );
  }
}
{
  // out of the lab as a file, and back into another one
  const l = new Lab();
  const [a, b, c] = [await l.term(), await l.term(), await l.term()];
  a.submit('ros2 run turtlesim turtlesim_node');
  await l.wait(500);
  b.submit('ros2 bag record -o trip --topics /turtle1/cmd_vel /turtle1/pose');
  await l.wait(800);
  await l.run(
    c,
    'ros2 topic pub -r 2 -t 6 /turtle1/cmd_vel geometry_msgs/msg/Twist "{linear: {x: 2.0}, angular: {z: 1.4}}"',
    9000,
  );
  await l.wait(1500);
  await l.stop(b);
  await l.run(c, 'ros2 topic echo --once /turtle1/pose', 2000);
  const pose = (t) => {
    const o = strip(t.log.at(-1).out);
    return ['x', 'y', 'theta'].map((k) => Number(new RegExp(`^${k}: (\\S+)`, 'm').exec(o)?.[1]));
  };
  const r = await openRecording('trip', exportRecording(l.sys, [...l.sys.bags.values()][0]));
  const last = r.get(r.by[r.topics.findIndex((t) => t.name === '/turtle1/pose')].at(-1));
  const live = pose(c);
  check(
    'a recording of the lab is a real file, and ends where the turtle stands',
    r.topics.some((t) => t.name === '/turtle1/cmd_vel' && t.count === 6) &&
      near(last.x, live[0], 1e-3) &&
      near(last.y, live[1], 1e-3) &&
      near(last.theta, live[2], 1e-3),
    [last, live],
  );
  const m = new Lab();
  const [d, e] = [await m.term(), await m.term()];
  d.submit('ros2 run turtlesim turtlesim_node');
  await m.wait(500);
  saveBag(m.sys, m.sys.fs, `${m.sys.fs.home}/trip`, importRecording(m.sys, r));
  await m.run(e, 'ros2 bag play ~/trip --topics /turtle1/cmd_vel', 12000);
  await m.wait(1500);
  await m.run(e, 'ros2 topic echo --once /turtle1/pose', 2000);
  const there = pose(e);
  check(
    'another computer plays it, and its turtle ends at the same place',
    live.every((x, k) => near(x, there[k], 0.06)),
    [live, there],
  );
}
{
  let e = '';
  try {
    await openRecording('x', new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]));
  } catch (x) {
    e = x.message;
  }
  check('another kind of file is named as such', /neither an MCAP file/.test(e), e);
}
{
  // values out of messages, as they are typed into the plot
  const m = {
    pose: { pose: { position: { x: 1.5, y: -2, z: 0 }, orientation: rpyQuat(0, 0, 0.5) } },
    ranges: [1, 2, 3, 4],
    ok: true,
  };
  const v = (t) => valueOf(m, valuePath(t));
  check(
    'plot: fields, lists and angles',
    valuePath('/odom.pose.pose.position.x').topic === '/odom' &&
      v('/odom.pose.pose.position.x') === 1.5 &&
      v('/scan.ranges[1]') === 2 &&
      v('/scan.ranges[-1]') === 4 &&
      near(v('/odom.pose.pose.orientation@yaw'), 0.5) &&
      near(v('/odom.pose.pose.orientation@yaw@deg'), (0.5 * 180) / Math.PI) &&
      v('/odom.pose.pose.position@length') === 2.5 &&
      v('/odom.pose.pose.position.y@abs') === 2 &&
      v('/a.ok') === 1,
  );
}

// ---- QoS: every pair of the usual profiles, compared with the lab itself ----
{
  const l = new Lab();
  const names = {
    rel: { reliable: 'reliable', best_effort: 'best_effort' },
    dur: { volatile: 'volatile', transient_local: 'transient_local' },
  };
  let odd = '';
  let n = 0;
  for (const pr of Object.keys(names.rel))
    for (const pd of Object.keys(names.dur))
      for (const sr of Object.keys(names.rel))
        for (const sd of Object.keys(names.dur)) {
          const [a, b] = [await l.term(), await l.term()];
          const T = `/q${n++}`;
          a.submit(
            `ros2 topic pub -r 5 ${T} std_msgs/msg/String "{data: hi}" --qos-reliability ${pr} --qos-durability ${pd}`,
          );
          await l.wait(200);
          b.submit(`ros2 topic echo ${T} std_msgs/msg/String --qos-reliability ${sr} --qos-durability ${sd}`);
          await l.wait(1200);
          await l.stop(a);
          await l.stop(b);
          const heard = /data: hi/.test(strip(b.log.at(-1).out));
          const said = checkQos(
            { rel: pr, dur: pd, hist: 'keep_last', depth: 10 },
            { rel: sr, dur: sd, hist: 'keep_last', depth: 10 },
          ).ok;
          if (heard !== said) odd += `${pr} ${pd} -> ${sr} ${sd}: lab ${heard}, tool ${said}\n`;
        }
  check('QoS: the tool says the same as the lab, 16 pairs', !odd, odd);
  const q = PRESETS.sensor[1];
  check(
    'QoS: deadline and lease',
    !checkQos({ ...q, deadline: 200 }, { ...q, deadline: 100 }).ok &&
      checkQos({ ...q, deadline: 100 }, { ...q, deadline: 200 }).ok &&
      !checkQos({ ...q, live: 'automatic' }, { ...q, live: 'manual_by_topic' }).ok &&
      !checkQos(q, { ...q, lease: 500 }).ok,
  );
  const t = await l.term();
  const s = await l.term();
  s.submit('ros2 run demo_nodes_cpp listener');
  await l.wait(400);
  const { out } = await l.run(t, 'ros2 topic info /chatter --verbose', 3000);
  const i = readInfo(strip(out ?? t.log.at(-1).out));
  check(
    'QoS: reads the output of ros2 topic info',
    i.length === 1 &&
      i[0].node === '/listener' &&
      i[0].kind === 'sub' &&
      i[0].rel === 'reliable' &&
      i[0].dur === 'volatile',
    i,
  );
  const c = codeFor(PRESETS.latched[1], 'pub');
  check(
    'QoS: writes code',
    /reliability=ReliabilityPolicy\.RELIABLE/.test(c.py) &&
      /transient_local\(\)/.test(c.cpp) &&
      /--qos-durability transient_local/.test(c.cli),
    c,
  );
}

// ---- lines from a microcontroller ----
for (const [line, want] of [
  [
    'left:0.21 right:0.24',
    [
      ['left', 0.21],
      ['right', 0.24],
    ],
  ],
  [
    'speed=0.52, goal=0.50',
    [
      ['speed', 0.52],
      ['goal', 0.5],
    ],
  ],
  ['E 1204 1198', 2],
  ['23.5', 1],
  ['1,2,-3e2', 3],
  ['hello world', 0],
  ['', 0],
  ['booting v1.2 ...', 0],
]) {
  const r = parseLine(line);
  check(`serial: '${line}'`, Array.isArray(want) ? same(r, want) : r.length === want, r);
}

// ---- models ----
{
  const link = (n, more = '') =>
    `<link name="${n}"><visual><geometry><box size="0.2 0.1 0.05"/></geometry></visual><collision><geometry><box size="0.2 0.1 0.05"/></geometry></collision>${more}</link>`;
  const inert = (m, i) =>
    `<inertial><mass value="${m}"/><inertia ixx="${i[0]}" ixy="0" ixz="0" iyy="${i[1]}" iyz="0" izz="${i[2]}"/></inertial>`;
  const joint = (more) =>
    `<joint name="j" type="revolute"><parent link="base_link"/><child link="arm"/>${more}</joint>`;
  const wrap = (x) => `<robot name="r">${x}</robot>`;
  const good = inert(1, [0.00104, 0.00354, 0.00417]);
  const lim = '<limit lower="-1" upper="1" effort="5" velocity="1"/>';
  const say = (x, re, level = 'error') => {
    const { notes } = checkModel(wrap(x));
    return notes.some((n) => n.level === level && re.test(n.what));
  };
  const clean = checkModel(wrap(link('base_link') + link('arm', good) + joint(`<axis xyz="0 0 1"/>${lim}`)));
  check(
    'model: a good one has no errors',
    clean.model && !clean.notes.some((n) => n.level === 'error'),
    clean.notes,
  );
  check(
    'model: limits the wrong way round',
    say(
      link('base_link') +
        link('arm', good) +
        joint('<axis xyz="0 0 1"/><limit lower="1" upper="-1" effort="5" velocity="1"/>'),
      /leave no room/,
    ),
  );
  check(
    'model: limits in degrees',
    say(
      link('base_link') +
        link('arm', good) +
        joint('<axis xyz="0 0 1"/><limit lower="-90" upper="90" effort="5" velocity="1"/>'),
      /degrees/,
      'warn',
    ),
  );
  check(
    'model: impossible inertia',
    say(
      link('base_link') + link('arm', inert(1, [0.001, 0.001, 0.009])) + joint(`<axis xyz="0 0 1"/>${lim}`),
      /no real body/,
    ),
  );
  check(
    'model: no mass',
    say(
      link('base_link') + link('arm', inert(0, [1, 1, 1])) + joint(`<axis xyz="0 0 1"/>${lim}`),
      /mass of 'arm' is 0/,
    ),
  );
  check(
    'model: an axis that points nowhere',
    say(link('base_link') + link('arm', good) + joint(`<axis xyz="0 0 0"/>${lim}`), /0 0 0/),
  );
  check(
    'model: broken XML gives one clear note',
    checkModel('<robot name="r"><link name="a"></robot>').model === null,
  );
  const tri = Float32Array.from([0, 0, 0, 200, 0, 0, 0, 90, 40]);
  check(
    'model: a mesh in millimetres',
    checkModel(
      wrap(
        '<link name="base_link"><visual><geometry><mesh filename="package://p/a.stl"/></geometry></visual></link>',
      ),
      { meshes: new Map([['a.stl', sizeOf(tri)]]) },
    ).notes.some((n) => /200 m large/.test(n.what)),
  );
}

// ---- angles ----
{
  let worst = 0;
  for (let r = -3; r <= 3; r += 0.7)
    for (let p = -1.5; p <= 1.5; p += 0.5)
      for (let y = -3; y <= 3; y += 0.7) {
        const e = quatRpy(rpyQuat(r, p, y));
        worst = Math.max(worst, Math.abs(e[0] - r), Math.abs(e[1] - p), Math.abs(e[2] - y));
      }
  check('angles: there and back', worst < 1e-9, String(worst));
  const q = rpyQuat(0, 0, Math.PI / 2);
  const v = qrot(q, { x: 1, y: 0, z: 0 });
  check(
    'angles: a quarter turn left',
    near(q.z, Math.SQRT1_2) && near(q.w, Math.SQRT1_2) && near(v.x, 0) && near(v.y, 1),
  );
  const t = { t: { x: 2, y: 1, z: 0.3 }, q: rpyQuat(0.1, -0.4, 2) };
  const one = tfMul(t, tfInv(t));
  check(
    'angles: a transform and its opposite cancel out',
    near(one.t.x, 0) && near(one.t.y, 0) && near(one.t.z, 0) && near(Math.abs(one.q.w), 1),
  );
}

// ---- meshes and ZIP files ----
{
  const bin = Buffer.alloc(134);
  bin.write('solid but binary', 0);
  bin.writeUInt32LE(1, 80);
  [0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 3, 0].forEach((x, i) => bin.writeFloatLE(x, 84 + i * 4));
  const text = Buffer.from(
    'solid a\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 2 0 0\nvertex 0 3 0\nendloop\nendfacet\nendsolid a',
  );
  const obj = Buffer.from('v 0 0 0\nv 2 0 0\nv 2 3 0\nv 0 3 0\nf 1/1/1 2/2/1 3/3/1 4/4/1\n');
  check(
    'meshes: STL in both forms, and OBJ',
    same(sizeOf(readMesh('a.stl', bin)), [2, 3, 0]) &&
      same(sizeOf(readMesh('a.STL', text)), [2, 3, 0]) &&
      readMesh('a.obj', obj).length === 18,
  );
  const z = await unzip(
    zip([
      { name: 'a/run.sh', data: '#!/bin/sh\n', exec: true },
      { name: 'ä.txt', data: 'grüße' },
    ]),
  );
  const dec = new TextDecoder();
  check(
    'ZIP: there and back',
    z.length === 2 && z[1].name === 'ä.txt' && dec.decode(z[1].data) === 'grüße',
    z,
  );
  const body = Buffer.from('hello '.repeat(200));
  const pack = deflateRawSync(body);
  const h = Buffer.alloc(30);
  h.writeUInt32LE(0x04034b50, 0);
  h.writeUInt16LE(8, 8);
  h.writeUInt32LE(pack.length, 18);
  h.writeUInt32LE(body.length, 22);
  h.writeUInt16LE(1, 26);
  const d = Buffer.alloc(46);
  d.writeUInt32LE(0x02014b50, 0);
  d.writeUInt16LE(8, 10);
  d.writeUInt32LE(pack.length, 20);
  d.writeUInt32LE(body.length, 24);
  d.writeUInt16LE(1, 28);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(1, 8);
  e.writeUInt16LE(1, 10);
  e.writeUInt32LE(47, 12);
  e.writeUInt32LE(31 + pack.length, 16);
  const u = await unzip(new Uint8Array(Buffer.concat([h, Buffer.from('x'), pack, d, Buffer.from('x'), e])));
  check('ZIP: compressed files of other programs', dec.decode(u[0].data) === body.toString());
}
console.log(bad ? `${bad} problems` : 'The tools work');
process.exit(bad ? 1 : 0);
