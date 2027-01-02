// The start of the app: shows the right page for the address in the browser,
// and keeps the header up to date. Every page is a module of its own that is
// loaded when somebody opens it. Python and the 3D view survive a change of
// page, because the site is loaded only once.
import { CONFIG } from '../config.js';
import { LEVELS, code } from './content/levels.js';
import { PART_COUNT } from './content/tracks.js';
import { account, available, justCame, remembered } from './core/account.js';
import { faults } from './core/notes.js';
import { HOME_PARTS, linkTo, nameAt, pathOf } from './core/routes.js';
import { store } from './core/store.js';
import { countVisit } from './core/visits.js';
import { $, $$, h, icon, toast } from './ui/dom.js';

const view = $('#view');
const home = $('#home-view'); // only the file of the front page has it
const homeTitle = document.title;

/**
 * What this page needs next, all at once and not one after the other. The list comes from the build. A
 * browser fetches it only after the first picture, so that the text does not have to wait.
 */
function fetchNext() {
  for (const href of JSON.parse($('#later')?.textContent || '[]'))
    document.head.append(
      href.endsWith('.css')
        ? h('link', { rel: 'preload', as: 'style', href })
        : h('link', { rel: 'modulepreload', href }),
    );
}
setTimeout(fetchNext, 30);

/** What a page returns when it is shown: a function that cleans up, or nothing. */
let leave = null;
/** Counts the visits, so that a slow page cannot replace a newer one. */
let visit = 0;

// ---- the pages ----

// name: [title, how to load the function that draws it, kind]
const PAGES = {
  start: ['Start here', () => import('./ui/start.js').then((m) => m.start)],
  check: ['Find your level', () => import('./ui/check.js').then((m) => m.check)],
  levels: ['Levels', () => import('./ui/levels.js').then((m) => m.levels)],
  concepts: ['Concepts', () => import('./ui/concepts.js').then((m) => m.concepts)],
  practice: ['Practice', () => import('./ui/practice.js').then((m) => m.practice)],
  drills: ['Fault drills', () => import('./ui/drills.js').then((m) => m.drills)],
  write: ['Write your own nodes', () => import('./ui/write.js').then((m) => m.write)],
  exercises: ['Exercises', () => import('./ui/exercises.js').then((m) => m.exercises)],
  exam: ['Practise for a lab exam', () => import('./ui/exam.js').then((m) => m.exam)],
  tools: ['Tools', () => import('./ui/tools.js').then((m) => m.tools)],
  commands: ['Command', () => import('./ui/commands.js').then((m) => m.commands)],
  reference: ['Reference', () => import('./ui/reference.js').then((m) => m.reference)],
  cheatsheet: ['Cheat sheet', () => import('./ui/cheatsheet.js').then((m) => m.cheatsheet)],
  progress: ['Your progress', () => import('./ui/progress.js').then((m) => m.progress)],
  course: ['Course', () => import('./ui/course.js').then((m) => m.course)],
  teach: ['For teachers and clubs', () => import('./ui/teach.js').then((m) => m.teach)],
  verify: ['Check a report', () => import('./ui/verify.js').then((m) => m.verify)],
  survey: ['How was it?', () => import('./ui/survey.js').then((m) => m.survey)],
  reports: ['Reports', () => import('./ui/reports.js').then((m) => m.reports)],
  about: ['About this site', () => import('./ui/about.js').then((m) => m.about)],
  offline: ['Use it without internet', () => import('./ui/offline.js').then((m) => m.offline)],
  privacy: ['Privacy', () => import('./ui/privacy.js').then((m) => m.privacy)],
  film: ['The film', () => import('./ui/film.js').then((m) => m.film)],
};

/** Pages with terminals: levels, drills, challenges, programs and the sandbox. */
const atBench = (id, title) => [
  title,
  () =>
    import('./ui/bench.js').then((m) => async (root, rest) => {
      if (CONFIG.classes && id === 'sandbox' && rest === 'review')
        return (await import('./ui/class-replay.js')).replayWork(root, m.bench);
      if (CONFIG.classes && id === 'sandbox' && rest.startsWith('own/'))
        return (await import('./ui/attempt.js')).attempt(root, rest.slice(4), m.bench);
      return m.bench(root, id, null, rest);
    }),
  'bench',
];

/** Where "back" leads from a page that did not load. */
const UP = [
  [/^drill/, '#drills', 'See all drills'],
  [/^challenge/, '#practice', 'See all challenges'],
  [/^exam/, '#exam', 'Back to the lab exam'],
  [/^exercise/, '#exercises', 'See all exercises'],
  [/./, '#levels', 'See all levels'],
];

function pageFor(id) {
  if (id in LEVELS) return atBench(id, `${code(id)} ${LEVELS[id][0]}`);
  if (id === 'sandbox') return atBench(id, 'Simulator');
  if (id.startsWith('drill-')) return atBench(id, 'Fault drill');
  if (id.startsWith('challenge-')) return atBench(id, 'Challenge');
  if (id.startsWith('exam-')) return atBench(id, 'Lab exam');
  if (id.startsWith('exercise-')) return atBench(id, 'Exercise');
  return PAGES[id];
}

const message = (title, text, ...buttons) =>
  h(
    'div',
    { class: 'wrap lost' },
    h('h1', {}, title),
    h('p', { class: 'lede' }, text),
    h('div', { class: 'row' }, buttons),
  );

// ---- showing a page ----

/** Shows the page of the current address. y: how far down it was, when somebody comes back. */
async function show(y = 0) {
  if (
    CONFIG.classes &&
    location.pathname === '/' &&
    /^#class-signup=[A-Z]{6}\.[0-9a-f-]{36}$/.test(location.hash)
  )
    history.replaceState(history.state, '', '/teachers#join/' + location.hash.slice(14));
  const name = nameAt(location.pathname, location.hash);
  // Guides, example programs and error messages are complete as they came.
  if (name === null && document.body.hasAttribute('data-plain')) {
    if (visit)
      location.reload(); // somebody came back to it from a page of the app
    else countVisit();
    return;
  }
  const [first, ...rest] = (name ?? '').split('/');
  const id = first.toLowerCase();

  // Addresses from before the pages had their own, such as /#concepts/topics.
  if (location.pathname === '/' && !HOME_PARTS.has(id) && pathOf(name)) {
    history.replaceState(history.state, '', pathOf(name));
    show(y);
    return;
  }

  const mine = ++visit;
  if (name !== null) countVisit();
  closeMenu();
  leave?.();
  leave = null;

  if (HOME_PARTS.has(id)) {
    showHome(id, y);
    return;
  }

  const page = pageFor(id);
  if (!page && freshStart(name)) return;
  const [title, load, kind] = page || ['Not found', async () => notFound];
  const bench = kind === 'bench';
  document.body.className = bench ? 'at-bench' : 'at-page';
  document.body.removeAttribute('data-plain');
  view.removeAttribute('data-bench');
  if (home) home.hidden = true;
  view.hidden = false;
  $('#foot').hidden = bench;
  setTitle(title, name);
  markMenu(id);

  // A page that came with its text keeps showing it until the living one is ready.
  const box = h('div', { class: 'page' });
  const ready =
    view.dataset.ready === name.split('/').slice(0, view.dataset.ready?.split('/').length).join('/') &&
    !bench;
  if (ready) {
    box.hidden = true;
    view.append(box);
  } else {
    box.append(h('p', { class: 'loading', role: 'status' }, bench ? 'Setting up the bench…' : 'Loading…'));
    view.replaceChildren(box);
    scrollTo(0, 0);
  }

  // Keep feedback visible while an asynchronous page draws or replaces its static text.
  const waiting = h('span', { class: 'route-wait', role: 'status' });
  const timer = setTimeout(() => {
    if (mine !== visit) return;
    const note = box.querySelector(':scope > .loading') || waiting;
    if (note === waiting) view.append(waiting);
    note.textContent = 'Opening ' + title + '…';
  }, 650);
  try {
    const draw = await load();
    if (mine !== visit) return;
    box.replaceChildren();
    delete view.dataset.ready;
    const show = () => {
      if (!box.hidden) return;
      view.replaceChildren(box);
      box.hidden = false;
    };
    const drawn = draw(box, rest.join('/'), (t) => mine === visit && setTitle(t, name));
    // Tools have much to load. Their frame is there at once, so they show up now, the rest when it is complete.
    if (id === 'tools') show();
    const stop = await drawn;
    let release;
    if (CONFIG.classes && mine === visit && sessionStorage.getItem('nodetorobot.assignment'))
      release = await (await import('./core/class-work.js')).track(name, box);
    if (mine === visit) {
      leave = release
        ? () => {
            release();
            stop?.();
          }
        : stop;
      show();
    } else {
      release?.();
      stop?.();
    }
    if (y && mine === visit) scrollTo(0, y);
  } catch (e) {
    console.error(e);
    if (mine !== visit) return;
    const [, up, label] = UP.find(([re]) => re.test(id));
    box.replaceChildren(
      message(
        'This page did not load',
        'The browser could not open part of this page. Check your connection or local server, then reload the page.',
        h('button', { class: 'btn big', type: 'button', onclick: () => location.reload() }, 'Reload page'),
        h('a', { class: 'btn big ghost', href: up }, label),
      ),
    );
    view.replaceChildren(box);
    box.hidden = false;
  } finally {
    clearTimeout(timer);
    waiting.remove();
  }
}

function notFound(root) {
  root.append(
    message(
      'That part is not in this kit',
      'The link points to a page that does not exist.',
      h('a', { class: 'btn big', href: '#levels' }, 'See all levels'),
      h('a', { class: 'btn big ghost', href: '#concepts' }, 'See all explanations'),
    ),
  );
}

async function showHome(part, y) {
  if (!home) {
    location.assign(location.href); // the front page has a file of its own
    return;
  }
  view.hidden = true;
  view.replaceChildren();
  home.hidden = false;
  $('#foot').hidden = false;
  document.body.className = 'at-home';
  document.title = homeTitle;
  markMenu(null);
  const { mountHome } = await import('./ui/home.js');
  mountHome(part);
  if (part === 'home') scrollTo(0, y);
  else if (!part.startsWith('track-'))
    requestAnimationFrame(() => document.getElementById(part)?.scrollIntoView());
}

/**
 * A tab that was open since before an update does not know new pages. It loads
 * the site again, once. If the page is still unknown then, it does not exist.
 */
function freshStart(name) {
  try {
    if (sessionStorage.getItem('n2r-fresh') === name) return false;
    sessionStorage.setItem('n2r-fresh', name);
  } catch {
    return false; // without storage it could go on forever
  }
  location.reload();
  return true;
}

/** The title in the tab, and the address that people share. */
function setTitle(title, name) {
  document.title = `${title} · NodeToRobot`;
  import('./core/meta.js').then(async ({ metaOf }) => {
    const meta = await metaOf(name);
    if (meta && nameAt(location.pathname, location.hash) === name)
      document.title = `${meta.title} · NodeToRobot`;
  });
  const link = $('link[rel="canonical"]');
  if (link && CONFIG.home) link.href = new URL(location.pathname, CONFIG.home).href;
}

// ---- going to another page ----

/** Remembers how far down this page is, for the way back. */
const remember = () => history.replaceState({ y: Math.round(scrollY) }, '');

function goTo(path) {
  if (path !== location.pathname + location.hash) {
    remember();
    history.pushState({}, '', path);
  }
  show();
}

history.scrollRestoration = 'manual';
addEventListener('pagehide', remember);
addEventListener('popstate', (e) => show(e.state?.y));
addEventListener('go', (e) => goTo(e.detail));
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.('a[href]');
  if (!a || a.target || a.hasAttribute('download') || a.origin !== location.origin) return;
  if (a.classList.contains('skip')) {
    e.preventDefault();
    $('#main').focus();
    return;
  }
  const name = nameAt(a.pathname, a.hash);
  if (name === null || (a.pathname === '/' && !home && HOME_PARTS.has(name))) return; // the browser loads it
  e.preventDefault();
  goTo(a.pathname + a.hash);
});

// ---- the header ----

/** Which entry of the main menu a page belongs to. */
const BELONGS = {
  check: 'levels',
  start: 'levels',
  reference: 'concepts',
  commands: 'concepts',
  cheatsheet: 'concepts',
  exam: 'practice',
  exercises: 'practice',
  write: 'practice',
  drills: 'practice',
  verify: 'progress',
  course: 'levels',
};

function markMenu(id) {
  const entry = !id
    ? null
    : id in LEVELS
      ? 'levels'
      : /^(drill|challenge|exam|exercise)-/.test(id)
        ? 'practice'
        : BELONGS[id] || id;
  const path = entry && linkTo(`#${entry}`);
  for (const a of $$('.top nav a'))
    if (a.pathname === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
}

function closeMenu() {
  $('#menu').hidden = true;
  $('#menu-btn').setAttribute('aria-expanded', 'false');
}

function showProgress() {
  const n = store.fitted().size;
  const chip = $('#top-progress');
  chip.hidden = !n;
  chip.textContent = `${n} of ${PART_COUNT} levels`;
  chip.setAttribute('aria-label', `Your progress: ${n} of ${PART_COUNT} levels done`);
  const next = store.next();
  const button = $('#top-cta');
  button.textContent = n ? 'Continue' : 'Start here';
  button.href = linkTo(!n ? '#start' : next ? `#${next}` : '#practice');
}

function showTheme() {
  const { theme } = store.data.set;
  if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = theme;
}

const classLink = CONFIG.classes && h('a', { href: '#progress/class', hidden: true }, 'My class');
if (classLink) $('#menu a[href="/progress"]').before(classLink);
function showAccount() {
  if (classLink) classLink.hidden = !account.user || !account.classMember || window !== window.parent;
  const { user } = account;
  for (const b of $$('[data-account]')) {
    // In the frame of another page, nobody should be led to click on something in an account.
    b.hidden = !available || window !== window.parent;
    b.replaceChildren(
      ...(user
        ? [
            h('span', { class: 'who', 'aria-hidden': 'true' }, user.name[0].toUpperCase()),
            h('span', {}, user.name),
          ]
        : ['Sign in']),
    );
    b.setAttribute('aria-label', user ? `Your account: ${user.name}` : 'Sign in');
  }
}

$('#menu-btn').append(icon('menu', 24));
$('#menu-btn').onclick = () => {
  const menu = $('#menu');
  menu.hidden = !menu.hidden;
  $('#menu-btn').setAttribute('aria-expanded', String(!menu.hidden));
};
for (const b of $$('[data-account]'))
  b.onclick = async () => {
    closeMenu();
    if (account.user) goTo(pathOf('#progress/keep'));
    else (await import('./ui/signin.js')).signIn();
  };
for (const a of $$('[data-source]')) {
  a.hidden = !CONFIG.source;
  a.href = CONFIG.source || '/';
}
store.on(() => {
  showProgress();
  showTheme();
});
showProgress();
if (store.data.set.theme !== 'auto') showTheme();
if (remembered()) account.start();
account.on(showAccount);
if (CONFIG.classes)
  account.on(() => {
    if (
      account.user &&
      Object.keys(localStorage).some((k) => k.startsWith('nodetorobot.class.' + account.user.id + '.'))
    )
      setTimeout(() => import('./core/class-work.js').then((m) => m.flush()), 0);
  });
account.on(() => {
  const way = justCame();
  if (way) toast(`Signed in with ${way} as ${account.user.name}`, 'good');
});
showAccount();

if (CONFIG.offline) {
  const stayHere = (e) => {
    const a = e.target.closest?.('a[href]');
    if (a && /^(https?:|mailto:)/.test(a.protocol) && a.origin !== location.origin) {
      e.preventDefault();
      e.stopImmediatePropagation();
      toast('This link needs internet. Use the online site to open it.');
    }
  };
  document.addEventListener('click', stayHere, true);
  document.addEventListener('auxclick', stayHere, true);
}

// ---- search: the button, "/" anywhere, and Ctrl+K outside terminal and editor ----

const search = () => import('./ui/search.js').then((m) => m.openSearch());
$('#find-btn').append(icon('search', 20), h('kbd', { 'aria-hidden': 'true' }, '/'));
$('#find-btn').onclick = search;
addEventListener('keydown', (e) => {
  const inCode = e.target.closest?.('.xterm, .cm-editor');
  const typing =
    inCode ||
    e.target.closest?.('input, textarea, select, [contenteditable="true"]') ||
    $('dialog[open]:not(.search)');
  const slash = e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey;
  const ctrlK = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k' && !inCode;
  if (!slash && !ctrlK) return;
  e.preventDefault();
  search();
});

// ---- when something goes wrong ----

/** Faults of the page are remembered, and go into "Report a problem". */
function note(x) {
  const text = String(x?.stack || x?.message || x)
    .replaceAll(location.origin, '')
    .slice(0, 400);
  if (text && faults.at(-1) !== text) faults.push(text);
  if (faults.length > 12) faults.shift();
}
addEventListener('error', (e) => note(e.error || e.message));
addEventListener('unhandledrejection', (e) => note(e.reason));
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-feedback]')) return;
  e.preventDefault();
  import('./ui/feedback.js').then((m) => m.feedback());
});

/**
 * A copy at a foreign address leads people to the original. One's own computer,
 * a computer in the classroom and test addresses of the original are no copies.
 */
function isForeignCopy() {
  if (!CONFIG.home) return false;
  const at = location.hostname;
  const near =
    !at.includes('.') ||
    /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|\.(local|localhost|test|lan|home|internal)$|^\[/.test(at);
  const own = new URL(CONFIG.home).hostname.split('.').slice(-3).join('.');
  return !near && at !== own && !at.endsWith(`.${own}`);
}
if (isForeignCopy())
  document.body.prepend(
    h(
      'p',
      { class: 'early' },
      'This is a copy. The original is free and always up to date: ',
      h('a', { href: CONFIG.home + location.pathname.slice(1) + location.hash }, 'NodeToRobot'),
    ),
  );

// A learning platform shows a course in a frame, and wants to know what is done.
if (window !== window.parent) import('./core/framed.js');
// Somebody comes from the old address, with the progress that was kept there.
if (location.hash.startsWith('#moved=')) await import('./core/moved.js').then((m) => m.takeOver());
show(history.state?.y);
