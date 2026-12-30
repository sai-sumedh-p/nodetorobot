import { CONFIG } from '../../config.js';
import { h } from './dom.js';

// Made with npm run offline, and added to the releases on GitHub.
const ZIP = '/releases/download/offline/NodeToRobot-offline.zip';

export function offline(root) {
  const code = (s) => h('code', {}, s);
  root.append(
    h(
      'article',
      { class: 'wrap prose' },
      h('h1', {}, 'Use it without internet'),
      h(
        'p',
        { class: 'lede' },
        CONFIG.offline
          ? 'You are using the offline copy. Keep its terminal window open while you work.'
          : 'Bring one ZIP to the lab. Each computer runs its own copy in a browser.',
      ),
      !CONFIG.offline &&
        h(
          'p',
          {},
          h('a', { class: 'btn run', href: CONFIG.source + ZIP }, 'Download the ZIP'),
          ' 97 MB. Download it once and copy it to every computer. Tested on Windows, not yet on Ubuntu or Mac.',
        ),
      h('h2', {}, 'Start on a lab computer'),
      h(
        'ol',
        {},
        h('li', {}, 'Extract the whole ZIP into a folder you can open.'),
        h(
          'li',
          {},
          'On Windows, double-click ',
          code('Start on Windows.cmd'),
          '. On Ubuntu, open ',
          code('start.sh'),
          ' in a terminal. On Mac, open ',
          code('Start on Mac.command'),
          '. If the script opens as text, run ',
          code('sh start.sh'),
          ' in that folder. Ubuntu and Mac need Python 3.7 or later.',
        ),
        h(
          'li',
          {},
          'The browser opens at ',
          code('http://127.0.0.1:4318/'),
          '. If it stays closed, type that address. Use the same address and browser each time to keep your work.',
        ),
        h('li', {}, 'When you finish, save your work. Close the server window or press Ctrl+C there.'),
      ),
      h('h2', {}, 'Hand in your work'),
      h(
        'p',
        {},
        'Open ',
        h('a', { href: '#progress/report' }, 'Your progress'),
        ', enter your name and choose “Save my report”. Give the HTML file to your teacher later. On a shared computer, use your own browser profile.',
      ),
      h('a', { class: 'btn', href: '#progress/report' }, 'Save a report'),
      h('h2', {}, 'What needs internet?'),
      h(
        'p',
        {},
        'Sign-in, account sync, sending feedback, outside links and downloading GitHub projects need internet. Local Git commands still work. Python, C++, physics and the lessons are included.',
      ),
      h(
        'p',
        {},
        'Keep one copy on each computer. A plain HTTP classroom address can prevent report signing and clipboard access. The local address above avoids that problem.',
      ),
      h(
        'details',
        { class: 'fold' },
        h('summary', {}, 'Make a ZIP from the source'),
        h(
          'p',
          {},
          'On a connected computer with Git and Node.js 20 or later, run these commands. Only the computer making the ZIP needs Node.js.',
        ),
        h(
          'pre',
          { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } },
          code(
            ['git clone ' + CONFIG.source + '.git', 'cd nodetorobot', 'npm ci', 'npm run offline'].join('\n'),
          ),
        ),
        h('p', {}, 'Take ', code('out/NodeToRobot.zip'), ' to the lab. Keep the included licences with it.'),
      ),
    ),
  );
}
