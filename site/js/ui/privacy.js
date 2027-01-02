// What is kept about a visitor, where, and how to get rid of it. The text
// follows the settings in config.js.
import { h } from './dom.js';
import { CONFIG } from '../../config.js';
import { available, ways } from '../core/account.js';
import { counterUrl } from '../core/visits.js';

// A copy at home or in a classroom does not come from the host in the settings.
const isNear = () =>
  !location.hostname.includes('.') ||
  /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|\.local$/.test(location.hostname);

const p = (...text) => h('p', {}, ...text);
const list = (...items) =>
  h(
    'ul',
    {},
    items.filter(Boolean).map((x) => h('li', {}, x)),
  );
const away = (url, text) => h('a', { href: url, rel: 'noopener' }, text);

function accounts() {
  const [google, github] = ['google', 'github'].map((x) => ways.providers.includes(x));
  return [
    h('h2', {}, 'If you make an account'),
    p(
      'An account is optional: every level, drill and tool works without one. If you make one with a user name, we keep:',
    ),
    list(
      'the user name that you choose. We do not ask for your real name or your email address',
      'your password and your rescue key, but only as a hash: a fingerprint from which nobody can read them, not even us',
      'your progress: which levels you have finished and when, your best times, medals, points, how much you did on which day, which repairs you will do again, and which pages you have read',
      'when you made the account and when you last signed in',
    ),
    p(
      'So that nobody makes thousands of accounts, the server counts how often one network asks for a new account. It keeps a fingerprint of your network address for that, not the address itself, and deletes it after one day.',
    ),
    google &&
      p(
        h('b', {}, 'If you sign in with Google'),
        ', we get your email address from there and a number that stands for you. We do not get your name, your picture or your password, and we cannot see anything in your Google account.',
      ),
    github &&
      p(
        h('b', {}, 'If you sign in with GitHub'),
        ', we get your email address, your user name, and the name and the address of the picture in your profile. We cannot see or change anything in your GitHub account.',
      ),
    (google || github) &&
      p(
        `${[google && 'Google', github && 'GitHub'].filter(Boolean).join(' and ')} learn${google && github ? '' : 's'} that you use this site only when you press the button. Our pages load nothing from there. You can take the permission back at any time: `,
        google && away('https://myaccount.google.com/connections', 'in your Google account'),
        google && github && ' or ',
        github && away('https://github.com/settings/applications', 'in your GitHub settings'),
        '.',
      ),
    p(
      CONFIG.classes
        ? 'Your personal files stay on this device. See below for class hand-ins. We do not sell your data or send you emails.'
        : 'The files you write are not part of the account. We do not show your data to other people, do not sell it, and do not send you emails.',
    ),
    p(
      'The data is stored by ',
      away('https://supabase.com/privacy', 'Supabase'),
      '. While you are signed in, your browser keeps a sign-in key in its storage. If you are under 16, please ask your parents before you make an account, and do not use your real name as your user name.',
    ),
    h('h2', {}, 'How to delete your account'),
    p(
      'On the page ',
      h('a', { href: '#progress/keep' }, 'Your progress'),
      ', choose “Delete my account”. If you own classes, remove them first. Deletion removes your account and personal progress. There, you can also save all your data to a file.',
    ),
  ];
}

function reports() {
  return [
    h('h2', {}, 'If you report a problem'),
    p(
      'Nothing is sent before you press “Send”. The window shows what goes with your text: the page, the name of your browser, the size of the window, and the last lines of the terminal in the level. If you want an answer, you can add an address, and it is used only for that.',
    ),
    p(
      'Only the people who run this site can read reports. They are deleted after one year at the latest. If you want yours deleted earlier, tell us its number. So that nobody can send thousands, a fingerprint of your network address is kept for one day, not the address itself.',
    ),
  ];
}

function counting() {
  return [
    h('h2', {}, 'How we count visits'),
    p(
      'We want to know how many people use this site and which pages help them. When you open a page, your browser sends three things to ',
      away('https://www.goatcounter.com/help/privacy', 'GoatCounter'),
      ', a small counter: the address of the page without the part behind “#”, the name of the website that you came from, and a random number that keeps the request fresh. Your name, your account, your class and your work are not sent.',
    ),
    p(
      'Like every web server, GoatCounter also sees your IP address, your browser and your language. From these it adds up totals, such as “4 visits from India”. To count a visit only once, it remembers your IP address and your browser in its memory for up to eight hours. It does not store the IP address, and it puts nothing in your browser. Its servers are in Finland and Germany.',
    ),
    p(
      'You do not want to be counted? Switch on “Do Not Track” or “Global Privacy Control” in your browser, and nothing is sent.',
    ),
  ];
}

function between() {
  const host = !isNear() && CONFIG.host?.name;
  return [
    h('h2', {}, 'The computers in between'),
    host
      ? p(
          'Like every web server, the ones that send you these pages see your IP address and which files you ask for. They belong to ',
          away(CONFIG.host.privacy, host),
          ', which keeps your IP address for its security.',
        )
      : p(
          'Like every web server, the one that sends you these pages sees your IP address and which files you ask for. The people who run it may keep such records, for example to stop attacks.',
        ),
    p(
      `All libraries, fonts and pictures come from this site. ${counterUrl() ? 'Apart from the count of visits, nothing goes to other companies' : 'Nothing is loaded from other companies'} unless you ask for it: `,
      h('code', {}, 'git clone'),
      ' in the terminal and most of the real robots in the tools come from GitHub',
      available ? ', and signing in needs Supabase.' : '.',
    ),
    p('Links to other websites, such as the ROS 2 documentation, lead to places with rules of their own.'),
  ];
}

export async function privacy(root) {
  const { contact, developer, home } = CONFIG;
  const isMail = /^[^@:\s]+@[^@\s]+$/.test(contact || '');
  root.append(
    h(
      'article',
      { class: 'wrap privacy prose' },
      h('h1', {}, 'Privacy'),
      h(
        'p',
        { class: 'lede' },
        available
          ? 'Without an account, what you do here stays in your browser. With an account, we keep your progress under a name that you choose. If you report a problem, we keep your report. ' +
              (counterUrl()
                ? 'We count visits, but not who you are. No cookies, no advertising.'
                : 'No cookies, no tracking, no advertising.')
          : 'What you do here stays in your browser. There are no accounts, no cookies, no advertising' +
              (counterUrl() ? '. We count visits, but not who you are.' : ' and no tracking.'),
      ),
      h('h2', {}, 'What stays in your browser'),
      p(
        CONFIG.classes
          ? 'Your personal work stays in this browser. Signing in can sync progress. Class tasks share the work described below. Delete local progress on the page '
          : 'Your progress, your settings, the files you write and your answers to “How was it?” are kept in the storage of this browser. Programs that you run, recordings that you open and robots that you connect by USB stay on your computer as well: they are not uploaded. You can delete everything at any time on the page ',
        h('a', { href: '#progress' }, 'Your progress'),
        ', or by deleting the data of this website in the settings of your browser.',
      ),
      available && accounts(),
      CONFIG.classes && [
        h('h2', {}, 'If you join a class'),
        p(
          'Classes require sign-in. Your teacher sees your account ID, name, roll number and request. With the code you usually join straight away. Some teachers use a list or approve each request. You can correct or cancel a waiting request on Today. Some classes check your verified Google college domain. Other students cannot see your results.',
        ),
        p(
          'When you open a task from Today, your teacher sees when work reaches us, completion, active minutes, hints and tries. Solve tasks also send files, commands and any written answer from that task. Your teacher can mark an answer or ask for a revision. Drafts may stay in this browser. On a shared computer, use a separate browser profile and remove it when all work has been sent. Keep secrets out of your work. Results come from your browser. Important marks need work done in the room.',
        ),
        p(
          'Your teacher can compare programs, see short completion times and replay submitted work in the simulator. These are clues for a conversation. They cannot prove who did the work.',
        ),
        p(
          'If your teacher starts a room check, we keep your check-in and a count of attempts for the current number. The projector shows a total without names. Stopping the check deletes these records. Expired checks are removed at cleanup.',
        ),
        p(
          'If the connection drops, results wait in this browser. Sign back in with the same account to send them. Check Today before clearing this browser. On a shared computer, sign out and delete local work after sending it.',
        ),
        p(
          'Your teacher chooses one to twelve months after the last session to keep the class. The default is six. After expiry, access stops and the next cleanup deletes the records. Waiting and refused requests expire after seven days. Leaving stops access immediately. Your membership and results are due for deletion after seven days.',
        ),
        p(
          'Teachers can download results and class backups. An original file can restore a separate class and read-only history until its expiry. The server keeps a file fingerprint and teacher ID until then. Ask your teacher to remove your name from pasted lists, older copies and downloaded files. Deleting your account does not erase those copies. Teachers must delete their own classes or wait for cleanup before deleting their account.',
        ),
      ],
      available && reports(),
      counterUrl() && counting(),
      between(),
      h('h2', {}, 'Who to ask'),
      p(
        developer?.name ? `NodeToRobot is run by ${developer.name}. ` : '',
        contact ? ['Write to ', isMail ? away(`mailto:${contact}`, contact) : contact, '. '] : '',
        !contact && CONFIG.source
          ? ['Questions and requests: ', away(`${CONFIG.source}/issues`, 'on GitHub'), '. ']
          : '',
        'You have the right to know what is stored about you, to correct it, and to have it deleted.',
      ),
      home &&
        h(
          'p',
          { class: 'fine' },
          `This page describes the website ${new URL(home).hostname}. Last changed on 2 January 2027.`,
        ),
    ),
  );
}
