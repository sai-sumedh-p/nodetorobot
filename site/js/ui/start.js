// "Start here": for people who do not know yet what ROS 2 is or where to begin.
import { h, inline } from './dom.js';
import { CONCEPTS, GROUPS } from '../content/concepts.js';
import { hoursOf } from '../content/levels.js';
import { TRACKS, skin, trackNo } from '../content/tracks.js';
import { picture } from './pics.js';
import { ROBOT_PIC } from './home.js';

// Who somebody is, and what to do then: [track, who, then, link, label].
const BEGIN = [
  [
    'l',
    'I have never used Linux, or never written code.',
    'Start with track 1. You type your first command in a minute, and meet ROS 2 after about three hours.',
    '#l1',
    'Start with 1.1',
  ],
  [
    'a',
    'I can use a terminal and write a little Python.',
    'Start with track 3. You drive a robot in the first five minutes.',
    '#a1',
    'Start with 3.1',
  ],
  [
    'b',
    'I have tried some ROS 2 tutorials.',
    'Try the last level of track 3, a robot with a fault. If you can repair it, go on with track 4. If not, begin with 3.1.',
    '#a6',
    'Test myself with 3.6',
  ],
  [
    'c',
    'I have a lab exam soon.',
    'Say on which day. You get a plan until then, nine programs to write from an empty file, and 78 questions of the viva.',
    '#exam',
    'Make my plan',
  ],
  [
    'e',
    'I want to write my own nodes.',
    'Say what your node should do. You get a package that works, with every line explained. Then practise with whole systems, as many as you like.',
    '#write',
    'Write a node',
  ],
  [
    'f',
    'I work with ROS 2.',
    'Go to the broken robots, or to tracks 6, 11 and 12: C++ with real-time rules, MoveIt 2 and security.',
    '#practice',
    'Show me the hard part',
  ],
];

const HOW = [
  'Read a short text on the left. It never needs more than a minute.',
  'Type the command on the right, or press Run. The robot and the terminal react at once.',
  'The step ticks itself off when the work is really done. If you are stuck, press Hint or Show me. You lose nothing.',
  'At the end you get a part for your own robot, and a short list of what you know now.',
];
const LABEL =
  'Four programs on a robot. The laser and camera programs send what they see to a program that decides where to go, and that one tells the wheels what to do.';
const part = (title, lede, ...kids) =>
  h('section', { class: 'con-map' }, h('h2', {}, title), lede && h('p', { class: 'lede' }, lede), ...kids);
/** The same, closed: for later. */
const later = (title, lede, ...kids) =>
  h(
    'details',
    { class: 'fold con-fold' },
    h('summary', {}, h('h2', {}, title)),
    h('p', { class: 'lede' }, lede),
    ...kids,
  );

export function start(root) {
  const rows = BEGIN.map(([t, who, then, href, label]) => {
    const r = TRACKS.find((x) => x.id === t);
    return h(
      'a',
      { class: 'begin-row', href, style: { '--run': r.color, '--run-ink': r.ink } },
      h('b', {}, `“${who}”`),
      h('span', {}, then),
      h('strong', {}, label),
    );
  });
  const road = TRACKS.map((r) =>
    h(
      'a',
      { class: 'con-row', href: `#${r.id}1`, style: skin(r) },
      h('b', {}, `${trackNo(r)}. ${r.name}`),
      h('span', {}, `${r.can} About ${Math.max(0.5, Math.round(hoursOf(r) * 2) / 2)} h.`),
    ),
  );
  const words = GROUPS[0].items.map(([id]) => {
    const c = CONCEPTS.get(id);
    return h(
      'a',
      { class: 'con-row', href: `#concepts/${id}` },
      h('b', {}, c.name),
      h('span', { html: inline(c.one) }),
    );
  });
  root.append(
    h(
      'div',
      { class: 'wrap con' },
      h(
        'header',
        { class: 'con-top' },
        h('h1', {}, 'Start here'),
        h(
          'p',
          { class: 'lede' },
          'You want to learn ROS 2 and do not know where to begin. Read this page once. It takes three minutes, and nothing has to be installed.',
        ),
      ),
      part(
        'What ROS 2 is',
        'A robot is many small programs at once. ROS 2 is the free software that lets them talk to each other and work together. Learning ROS 2 means: start such programs, see what they say, write your own, and find the one that is wrong.',
        h('figure', { class: 'con-pic' }, picture(ROBOT_PIC, LABEL)),
        h('p', {}, h('a', { href: '#concepts/ros2' }, 'Read more about it'), ', or begin right away.'),
      ),
      part(
        'Where are you now?',
        null,
        h('div', { class: 'begin-list' }, rows),
        h(
          'p',
          { class: 'start-check' },
          h('a', { class: 'btn', href: '#check' }, 'I am not sure. Ask me 12 questions'),
          ' Three minutes, and you know where to begin.',
        ),
        h(
          'p',
          {},
          'Do you teach a class or lead a club? ',
          h('a', { href: '#teach' }, 'This page is for you'),
          '.',
        ),
      ),
      part(
        'How a level works',
        null,
        h(
          'div',
          { class: 'prose' },
          h(
            'ol',
            {},
            HOW.map((t) => h('li', {}, t)),
          ),
        ),
      ),
      later(
        'The whole road',
        'Take the tracks in this order. The times are for people who have done something similar before. Plan twice as long if everything is new.',
        h('div', { class: 'con-rows' }, road),
      ),
      later(
        'The nine words to know',
        'You do not have to learn them by heart. Come back when a level uses one that you have forgotten.',
        h('div', { class: 'con-rows' }, words),
      ),
    ),
  );
}
