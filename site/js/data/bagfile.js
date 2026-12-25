// Opens a ROS 2 recording (.mcap or .db3) and decodes its messages with the
// type definitions that are stored inside it.
import { Types } from '../engine/types.js';
import { decode, encode } from '../engine/cdr.js';
import { isMcap, readMcap, writeMcap } from './mcap.js';
import { isSqlite, openSqlite } from './sqlite.js';

const fullName = (n) => (/^\w+\/\w+$/.test(n) ? n.replace('/', '/msg/') : n);
// "MSG: pkg/Name" blocks under lines of equal signs.
function learn(T, name, text) {
  const parts = text.replace(/\r/g, '').split(/^=+\n/m);
  const list = [
    [fullName(name), parts[0]],
    ...parts
      .slice(1)
      .map((p) => {
        const m = /^MSG: (\S+)\n?/.exec(p);
        return m && [fullName(m[1]), p.slice(m[0].length)];
      })
      .filter(Boolean),
  ];
  for (const [n, t] of list.reverse()) if (/^\w+\/\w+\/\w+$/.test(n)) T.register(n, t);
}

const ZSTD = (b) => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
const unzstd = async (b) => (await import('../../vendor/fzstd.js')).decompress(b);
// bytes: one file, or a list of files that belong to one long recording.
export async function openRecording(name, bytes) {
  const T = new Types();
  const topics = [];
  const msgs = [];
  let cut = false;
  const notes = [];
  const known = new Map();
  const parts = Array.isArray(bytes) ? bytes : [bytes];
  let size = 0;
  const topic = (n, type, ok, qos) => {
    const k = `${n}|${type}`;
    if (!known.has(k)) {
      known.set(k, topics.length);
      topics.push({ name: n, type, ok, qos, count: 0 });
    }
    return known.get(k);
  };
  for (let part of parts) {
    size += part.length;
    if (ZSTD(part)) part = await unzstd(part);
    if (isMcap(part)) {
      const f = await readMcap(part);
      cut ||= f.cut;
      const at = new Map();
      for (const c of f.chans.values()) {
        const s = f.schemas.get(c.schema);
        const type = fullName(s?.name || 'unknown');
        let ok = c.encoding === 'cdr';
        if (ok && s?.encoding === 'ros2msg') {
          try {
            learn(T, type, s.text);
          } catch (e) {
            notes.push(`${type}: ${e.message}`);
          }
        }
        if (!ok || !T.has(type)) {
          ok = false;
          notes.push(
            `The type ${type} is stored as '${s?.encoding || 'nothing'}' and cannot be decoded here.`,
          );
        }
        at.set(c.id, topic(c.topic, type, ok, c.meta.offered_qos_profiles || ''));
      }
      for (const m of f.msgs) {
        const i = at.get(m.ch);
        if (i === undefined) continue;
        topics[i].count++;
        msgs.push({ topic: i, t: m.t, b: m.b });
      }
    } else if (isSqlite(part)) {
      const db = openSqlite(part);
      const at = new Map();
      for (const d of db.all('message_definitions'))
        if (d.encoding === 'ros2msg' && d.encoded_message_definition) {
          try {
            learn(T, d.topic_type, d.encoded_message_definition);
          } catch (e) {
            notes.push(`${d.topic_type}: ${e.message}`);
          }
        }
      for (const t of db.all('topics')) {
        const type = fullName(t.type);
        const ok = T.has(type);
        if (!ok)
          notes.push(
            `This file does not contain the definition of ${type}, and it is not one of the usual types.`,
          );
        at.set(t.id, topic(t.name, type, ok, t.offered_qos_profiles || ''));
      }
      for (const m of db.all('messages')) {
        const i = at.get(m.topic_id);
        if (i === undefined || !m.data) continue;
        topics[i].count++;
        msgs.push({ topic: i, t: m.timestamp / 1e6, b: ZSTD(m.data) ? await unzstd(m.data) : m.data });
      }
    } else if (new TextDecoder().decode(part.subarray(0, 9)) === '#ROSBAG V')
      throw new Error(
        'This is a recording of ROS 1. Convert it on your computer first: `pip install rosbags`, then `rosbags-convert --src old.bag --dst new_folder`.',
      );
    else throw new Error('This file is neither an MCAP file (.mcap) nor an SQLite recording (.db3).');
  }
  msgs.sort((a, b) => a.t - b.t);
  const start = msgs[0]?.t ?? 0;
  const end = msgs.at(-1)?.t ?? 0;
  const by = topics.map(() => []);
  msgs.forEach((m, i) => by[m.topic].push(i));
  const cache = new Map();
  const get = (i) => {
    if (cache.has(i)) return cache.get(i);
    const m = msgs[i];
    let x;
    try {
      x = decode(T, topics[m.topic].type, m.b);
    } catch (e) {
      x = { error: e.message };
    }
    if (cache.size > 4000) cache.delete(cache.keys().next().value);
    cache.set(i, x);
    return x;
  };
  // The last message of a topic at or before a time.
  const before = (topic, t) => {
    const a = by[topic];
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (msgs[a[m]].t <= t) lo = m + 1;
      else hi = m;
    }
    return lo ? a[lo - 1] : -1;
  };
  return {
    name,
    types: T,
    topics,
    msgs,
    by,
    start,
    end,
    bytes: size,
    cut,
    notes: [...new Set(notes)],
    get,
    before,
  };
}

// The other way: a recording made in the simulated computer as a real file.
export function exportRecording(sys, bag) {
  const names = [...bag.topics.keys()];
  const T = sys.types;
  return writeMcap(
    T,
    names.map((n) => {
      const t = bag.topics.get(n);
      return { name: n, type: t.type, qos: t.qos, hash: T.hash(t.type) };
    }),
    bag.msgs.map((m) => ({
      topic: names.indexOf(m.topic),
      t: m.t,
      b: encode(T, bag.topics.get(m.topic).type, m.msg),
    })),
  );
}
// And a real file as a recording that `ros2 bag play` in the lab can play.
export function importRecording(sys, rec) {
  const topics = new Map();
  const msgs = [];
  for (const t of rec.topics)
    if (t.ok) {
      if (!sys.types.has(t.type)) {
        const known = new Set();
        const add = (n) => {
          if (known.has(n) || sys.types.has(n)) return;
          known.add(n);
          for (const f of rec.types.get(n).fields) if (f.type.includes('/')) add(f.type);
          sys.types.register(n, rec.types.get(n).text);
        };
        add(t.type);
      }
      topics.set(t.name, {
        type: t.type,
        qos: {
          reliability: /best_effort|reliability: 2/.test(t.qos) ? 'best_effort' : 'reliable',
          durability: /transient_local|durability: 1/.test(t.qos) ? 'transient_local' : 'volatile',
        },
      });
    }
  rec.msgs.forEach((m, i) => {
    const t = rec.topics[m.topic];
    if (!t.ok) return;
    const msg = rec.get(i);
    if (!msg.error) msgs.push({ topic: t.name, t: m.t, msg, size: m.b.length });
  });
  return { topics, msgs, at: rec.start };
}
