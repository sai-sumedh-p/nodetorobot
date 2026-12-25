// QoS checker: choose the settings of both sides, or paste what a real
// system says, and see who connects with whom, and why not.
import { copy, h, icon, inline, paint, fill } from '../dom.js';
import { PRESETS, checkQos, codeFor, readInfo } from '../../data/qos.js';
import { seg } from '../tools.js';

const FIELDS = [
  [
    'rel',
    'Delivery',
    [
      ['reliable', 'reliable'],
      ['best_effort', 'best effort'],
    ],
  ],
  [
    'dur',
    'Old messages',
    [
      ['volatile', 'volatile'],
      ['transient_local', 'transient local'],
    ],
  ],
  [
    'hist',
    'History',
    [
      ['keep_last', 'keep last'],
      ['keep_all', 'keep all'],
    ],
  ],
  [
    'live',
    'Sign of life',
    [
      ['automatic', 'automatic'],
      ['manual_by_topic', 'by the program'],
    ],
  ],
];
const TIMES = [
  ['deadline', 'Deadline'],
  ['lifespan', 'Lifespan'],
  ['lease', 'Lease of the sign of life'],
];
const EXAMPLE = `Type: sensor_msgs/msg/LaserScan\n\nPublisher count: 1\n\nNode name: lidar_driver\nNode namespace: /\nTopic type: sensor_msgs/msg/LaserScan\nEndpoint type: PUBLISHER\nQoS profile:\n  Reliability: BEST_EFFORT\n  History (Depth): KEEP_LAST (5)\n  Durability: VOLATILE\n  Lifespan: Infinite\n  Deadline: Infinite\n  Liveliness: AUTOMATIC\n  Liveliness lease duration: Infinite\n\nSubscription count: 2\n\nNode name: slam_toolbox\nNode namespace: /\nTopic type: sensor_msgs/msg/LaserScan\nEndpoint type: SUBSCRIPTION\nQoS profile:\n  Reliability: BEST_EFFORT\n  History (Depth): KEEP_LAST (5)\n  Durability: VOLATILE\n  Liveliness: AUTOMATIC\n\nNode name: my_node\nNode namespace: /\nTopic type: sensor_msgs/msg/LaserScan\nEndpoint type: SUBSCRIPTION\nQoS profile:\n  Reliability: RELIABLE\n  History (Depth): KEEP_LAST (10)\n  Durability: VOLATILE\n  Liveliness: AUTOMATIC\n`;
export default async function qos(root) {
  const S = {
    pub: { ...PRESETS.sensor[1], live: 'automatic' },
    sub: { ...PRESETS.default[1], live: 'automatic' },
  };
  let lang = 'py';
  const res = h('div', { class: 'qos-res', role: 'status' });
  const code = h('div', { class: 'qos-code' });
  const side = (k, title) => {
    const q = S[k];
    const segs = FIELDS.map(([f, t, o]) => {
      const s = seg(t, o, q[f], (v) => {
        q[f] = v;
        draw();
      });
      return [f, s];
    });
    const depth = h('input', {
      type: 'number',
      min: '1',
      max: '10000',
      value: String(q.depth),
      onchange: () => {
        q.depth = Math.max(1, Number(depth.value) || 1);
        draw();
      },
    });
    const times = TIMES.map(([f, t]) => {
      const i = h('input', {
        type: 'number',
        min: '1',
        placeholder: 'no limit',
        onchange: () => {
          q[f] = i.value ? Number(i.value) : undefined;
          draw();
        },
      });
      return [f, i, h('label', { class: 'field small' }, h('span', {}, `${t} (ms)`), i)];
    });
    const pick = h(
      'select',
      {
        'aria-label': `Preset for the ${title.toLowerCase()}`,
        onchange: () => {
          Object.assign(
            q,
            { live: 'automatic', deadline: undefined, lifespan: undefined, lease: undefined },
            PRESETS[pick.value][1],
          );
          for (const [f, s] of segs) s.set(q[f]);
          depth.value = String(q.depth);
          for (const [, i] of times) i.value = '';
          draw();
        },
      },
      Object.entries(PRESETS).map(([v, [t]]) =>
        h('option', { value: v, selected: v === (k === 'pub' ? 'sensor' : 'default') }, t),
      ),
    );
    return h(
      'section',
      { class: 'qos-side' },
      h('h2', {}, title),
      h('label', { class: 'field' }, h('span', {}, 'Start from'), pick),
      segs.map((s) => s[1]),
      h(
        'div',
        { class: 'row' },
        h('label', { class: 'field small' }, h('span', {}, 'Depth'), depth),
        times.map((t) => t[2]),
      ),
    );
  };
  const draw = () => {
    const r = checkQos(S.pub, S.sub);
    res.className = `qos-res ${r.ok ? 'ok' : 'no'}`;
    fill(
      res,
      h('h2', {}, r.ok ? 'They connect' : 'They do not connect'),
      ...(r.ok
        ? r.hint.map((t) => h('p', {}, t))
        : r.bad.map(([n, why, fix]) => h('p', {}, h('b', {}, `${n}: `), `${why} `, h('em', {}, fix)))),
      !r.ok &&
        h(
          'p',
          { class: 'fine' },
          `ROS writes a warning like: New publisher discovered on topic, offering incompatible QoS. Last incompatible policy: ${r.bad[0][0]}`,
        ),
    );
    const C = [codeFor(S.pub, 'pub'), codeFor(S.sub, 'sub')];
    fill(
      code,
      h(
        'header',
        { class: 'row' },
        h('h2', {}, 'As code'),
        seg(
          '',
          [
            ['py', 'Python'],
            ['cpp', 'C++'],
            ['cli', 'Command line'],
          ],
          lang,
          (v) => {
            lang = v;
            draw();
          },
        ),
      ),
      h(
        'div',
        { class: 'qos-two' },
        C.map((c) =>
          h(
            'div',
            { class: 'con-code' },
            h(
              'div',
              { class: 'code-bar' },
              h('span', { class: 'gap' }),
              h(
                'button',
                { type: 'button', class: 'mini', onclick: () => copy(c[lang]) },
                icon('copy', 16),
                'Copy',
              ),
            ),
            h('pre', { tabindex: 0 }, h('code', { html: paint(lang === 'cli' ? 'sh' : lang, c[lang]) })),
          ),
        ),
      ),
    );
  };
  const table = h('div', { class: 'qos-table', 'aria-live': 'polite' });
  const read = () => {
    const e = readInfo(area.value);
    const P = e.filter((x) => x.kind === 'pub');
    const Q = e.filter((x) => x.kind === 'sub');
    if (!area.value.trim()) {
      table.replaceChildren();
      return;
    }
    if (!P.length || !Q.length) {
      table.replaceChildren(
        h(
          'p',
          {},
          e.length
            ? `I found ${P.length} senders and ${Q.length} listeners. ${P.length ? 'Nobody listens on this topic.' : 'Nobody sends on this topic.'} Check the name with ros2 topic list.`
            : 'I cannot find any endpoints in this text. Copy the complete output of the command.',
        ),
      );
      return;
    }
    let no = 0;
    const rows = Q.flatMap((s) =>
      P.map((p) => {
        const other =
          s.type !== p.type
            ? [
                [
                  `TYPE`,
                  `Different message types: ${p.type} and ${s.type}.`,
                  'Both sides must use the same type.',
                ],
              ]
            : s.hash && p.hash && s.hash !== p.hash
              ? [
                  [
                    'TYPE HASH',
                    'The same name, but built from different versions of the message.',
                    'Rebuild both sides with the same definition.',
                  ],
                ]
              : [];
        const r = checkQos(p, s);
        const bad = [...other, ...r.bad];
        if (bad.length) no++;
        return h(
          'article',
          { class: `note-row ${bad.length ? 'error' : 'info'}` },
          h('i', {}, bad.length ? 'No' : 'Yes'),
          h(
            'div',
            {},
            h('b', {}, `${p.node} → ${s.node}`),
            bad.length
              ? bad.map((x) => h('p', { html: inline(`**${x[0]}:** ${x[1]} ${x[2]}`) }))
              : h('p', {}, r.hint[0] || 'They connect.'),
          ),
        );
      }),
    );
    table.replaceChildren(
      h(
        'p',
        { class: 'tool-state' },
        no
          ? `${no} of ${rows.length} connections ${no === 1 ? 'does' : 'do'} not work.`
          : 'All of them connect. If still nothing arrives, look at the publisher with ros2 topic hz.',
      ),
      ...rows,
    );
  };
  const area = h('textarea', {
    rows: 9,
    spellcheck: 'false',
    placeholder: 'ros2 topic info /scan --verbose',
    oninput: read,
  });
  root.append(
    h(
      'div',
      { class: 'qos-two sides' },
      side('pub', 'Sender (publisher)'),
      side('sub', 'Listener (subscriber)'),
    ),
    res,
    code,
    h(
      'section',
      { class: 'qos-paste' },
      h('h2', {}, 'From a real robot'),
      h(
        'p',
        {},
        'Paste the output of ',
        h('code', {}, 'ros2 topic info /your_topic --verbose'),
        '. The checker compares every sender with every listener.',
      ),
      h('div', { class: 'field' }, area),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              area.value = EXAMPLE;
              read();
            },
          },
          'Fill in an example',
        ),
      ),
      table,
    ),
  );
  draw();
  return null;
}
