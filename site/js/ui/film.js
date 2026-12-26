// The film about the site: 54 seconds, and what one sees in it, with the way to
// the page where it can be tried.
import { h } from './dom.js';
import { CONFIG } from '../../config.js';

/** Second, what the film says, where it leads. */
const SCENES = [
  [0, 'Want to learn ROS 2? First, install Ubuntu. Then fix this. And this.', null],
  [4, 'Or open a browser.', ['#start', 'Start here']],
  [6, '70 levels. One robot.', ['#levels', 'All levels']],
  [14, 'Type real commands. A robot answers.', ['#sandbox', 'The simulator']],
  [19, 'Real Python.', ['#levels', 'Write your own nodes']],
  [22, 'Real C++.', ['#track-x', 'The track about C++']],
  [
    26,
    'Real physics, in a browser tab. Your moves become a ROS 2 program.',
    ['#tools/physics', 'Physics lab'],
  ],
  [34, '126 broken robots. Find the fault.', ['#drills', 'Fault drills']],
  [36, 'One level at a time.', null],
  [38, 'Break things. It costs nothing.', ['#practice', 'Practice']],
  [
    40,
    'SO-101, Franka Panda, Unitree Go2, Shadow Hand, WidowX 250. And yours.',
    ['#tools/model', 'Robot model viewer'],
  ],
  [46, 'Free. For everybody. Forever.', ['#about/copy', 'What you may do with it']],
];
export const LENGTH = 54;

export function film(root) {
  const video = h(
    'video',
    {
      controls: '',
      playsinline: '',
      preload: 'none',
      poster: '/pics/film/poster.jpg',
      width: 1920,
      height: 1080,
      'aria-label': 'The film about NodeToRobot, 54 seconds',
    },
    h('source', { src: '/pics/film/nodetorobot.mp4', type: 'video/mp4' }),
  );
  const jump = (s) => {
    video.currentTime = s;
    video.play();
    video.scrollIntoView({ block: 'center' });
  };
  root.append(
    h(
      'article',
      { class: 'wrap film' },
      h('h1', {}, 'NodeToRobot in 54 seconds'),
      h('div', { class: 'film-box' }, video),
      h(
        'p',
        { class: 'lede' },
        'The robots are the models from this site, and the pages are the real pages. You can try all of it, right now.',
      ),
      h('h2', {}, 'What the film shows'),
      h(
        'ol',
        { class: 'film-list' },
        SCENES.map(([s, text, link]) =>
          h(
            'li',
            {},
            h(
              'button',
              { type: 'button', onclick: () => jump(s), 'aria-label': `Play from second ${s}` },
              `0:${String(s).padStart(2, '0')}`,
            ),
            h('span', {}, text),
            link && h('a', { href: link[0] }, link[1]),
          ),
        ),
      ),
      h('h2', {}, 'Show it to others'),
      h(
        'p',
        {},
        'You may show the film in class, at your club or at a fair, and share it as it is. It is also ',
        h('a', { href: 'https://www.youtube.com/watch?v=y-K6blNPgmk', rel: 'noopener' }, 'on YouTube'),
        '. ',
        CONFIG.source
          ? [
              'For a large screen there is a ',
              h(
                'a',
                { href: `${CONFIG.source}/releases/latest`, rel: 'noopener' },
                'version in 4K, and an upright one for phones',
              ),
              '.',
            ]
          : '',
      ),
    ),
  );
}
