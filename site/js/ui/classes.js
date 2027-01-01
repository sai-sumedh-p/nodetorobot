import { clearSearch, h, fill, copy, toast } from './dom.js';
import { account, available, remembered } from '../core/account.js';
import { go } from '../core/go.js';
import { signIn } from './signin.js';
import { teachingItems } from './teach.js';
import { COURSES } from '../content/courses.js';
import { pending, forget, flush, startAssignment, retryRoom } from '../core/class-work.js';
import { sheetItems } from '../content/sheets.js';
import { matrix } from '../core/class-qr.js';
import { handoff } from '../core/notes.js';

const rpc = (name, args) => account.classroom(name, args);
const href = (part) => (part === 'today' ? '#progress/class' : part ? '#teach/' + part : '#teach');
const jump = (part) => go(href(part));
const link = (text, part, style = '') => h('a', { href: href(part), class: style }, text);
const row = (...kids) => h('div', { class: 'row' }, kids);
const note = (...kids) => h('p', { class: 'fine' }, kids);
const title = (text) => h('h1', { tabIndex: -1 }, text);
const field = (label, input) => {
  input.setAttribute('aria-label', label);
  return h('label', { class: 'cl-field' }, label, input);
};
const input = (placeholder = '', props = {}) => h('input', { placeholder, maxLength: 100, ...props });
const option = (label, value, selected = false) => h('option', { value, selected }, label);
const fold = (label, ...kids) => h('details', { class: 'cl-fold' }, h('summary', {}, label), kids);
const line = (...kids) => h('div', { class: 'cl-line' }, kids);
const strong = (text) => h('strong', {}, text);
const localDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const time = (t) => (t ? localDate.format(new Date(t)) : 'Not yet');
const sections = ['Read', 'Practise', 'Solve'];
const samples = [
  ['Topics', 'concepts/topics', 'a1', 'exam-talker'],
  ['Services', 'concepts/services', 'b1', 'exam-adder'],
  ['Nodes', 'concepts/nodes', 'a2', 'exam-commands'],
];
const warning =
  'Results come from the student’s browser. For important marks, have students do the work in the room.';
const dataFile = (filename, text, type = 'application/json') => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
};
let catalog;
async function items() {
  const all = [...(await teachingItems()), ...sheetItems()];
  return new Map(
    all
      .filter(
        (t) =>
          ['concept', 'level', 'drill', 'challenge', 'exercise'].includes(t.k) ||
          t.id.startsWith('exam-') ||
          t.id === 'sandbox',
      )
      .map((t) => {
        const group = t.k === 'concept' ? 0 : ['level', 'drill'].includes(t.k) || t.id === 'sandbox' ? 1 : 2;
        return [
          t.id,
          {
            ...t,
            title: t.id === 'sandbox' ? 'Simulator · Start a ROS node' : t.title,
            group,
            key: sections[group].toLowerCase() + '/' + t.id,
          },
        ];
      }),
  );
}
const sessionKey = (d, sid) => 'nodetorobot.session.' + account.user.id + '.' + d.id + '.' + (sid || '');
function questions(d) {
  for (const [key, title] of Object.entries(d.questions || {})) {
    const id = taskId(key);
    catalog.set(id, {
      id,
      title,
      group: 2,
      key,
      kind: 'Your assignment',
      words: title.toLowerCase(),
      href: '#sandbox/own/' + id,
      own: true,
    });
  }
}
const taskId = (t) => t.slice(t.indexOf('/') + 1);
const name = (t) => catalog.get(taskId(t))?.title || taskId(t);
const getBoard = async (cid, sid = null, last = null) => {
  const known = last?.tags || {};
  const { tag, meta, people } = await rpc('board', { cid, sid, known });
  if (
    last &&
    tag === known.meta &&
    people.length === last.members.length &&
    people.every((p) => p.tag === known[p.id])
  )
    return last;
  const tags = { meta: tag };
  const members = people.map((p) => {
    tags[p.id] = p.tag;
    return p.row || last.members.find((m) => m.id === p.id);
  });
  return { ...(meta || last), members, tags };
};

export async function classes(root, part) {
  if (!document.querySelector('link[data-classes]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/css/classes.css', 'data-classes': '' }));
  const [screen, cid, sid] = part.split('/');
  if (screen === 'join' && cid?.includes('.')) {
    part = 'join/' + cid.split('.')[0];
    history.replaceState(history.state, '', '/teachers#' + part);
  }
  if (screen === 'project' || (screen === 'example' && cid === 'project'))
    document.body.classList.add('cl-projecting');
  const content = h('div', { class: 'cl-body' });
  const status = h('p', { role: 'status', class: 'cl-status' }, 'Opening classes…');
  const wrap = h('div', { class: 'wrap classrooms' }, status, content);
  root.append(wrap);
  let alive = true,
    stop,
    off;
  function display(...kids) {
    fill(content, ...kids);
    status.textContent = '';
    requestAnimationFrame(() => {
      if (alive) content.querySelector('h1')?.focus({ preventScroll: true });
    });
  }
  function fail(e) {
    status.textContent =
      String(e?.message || e || 'Connection lost.') + ' Check your connection or class access and try again.';
    status.scrollIntoView({ block: 'nearest' });
  }
  async function run(node, fn) {
    if (node.disabled) return;
    node.disabled = true;
    status.textContent = 'Working…';
    try {
      await fn();
      status.textContent = '';
    } catch (e) {
      fail(e);
    } finally {
      node.disabled = false;
    }
  }
  const button = (text, fn, style = 'btn ghost') =>
    h('button', { type: 'button', class: style, onclick: (e) => run(e.currentTarget, fn) }, text);
  const form = (submit, fn, ...kids) => {
    const secondary = ['share', 'people'].includes(screen);
    const b = h('button', { type: 'submit', class: secondary ? 'btn ghost' : 'btn run' }, submit);
    return h(
      'form',
      {
        class: 'cl-form',
        onsubmit: (e) => {
          e.preventDefault();
          run(b, fn);
        },
      },
      kids,
      b,
    );
  };
  const refresh = () => jump(part);
  const back = (label = 'My classes', to = '') => link('‹  ' + label, to, 'cl-back');
  const onStop = (fn) => {
    if (!alive) {
      fn();
      return;
    }
    const previous = stop;
    stop = () => {
      previous?.();
      fn();
    };
  };
  const ctx = { button, form, display, refresh, back, onStop, fail, cid, sid, screen, content };
  async function draw() {
    if (remembered()) await account.start();
    if (!alive) return;
    const user = account.user?.id;
    off = account.on(() => {
      if (alive && user !== account.user?.id) {
        fill(content);
        refresh();
      }
    });
    if (screen === 'example') {
      catalog ??= await items();
      const d = example();
      if (cid === 'sessions' || cid === 'students') return tour(ctx, d);
      return results(ctx, d);
    }
    if (!screen) {
      const directory = user ? await rpc('directory') : null;
      return home(ctx, directory);
    }
    if (!user) {
      const join = screen === 'join';
      const [, token] = (cid || '').split('.');

      display(
        back(),
        title(join ? 'Join a class' : screen === 'new' ? 'Make a class' : 'My classes'),
        h(
          'p',
          {},
          available
            ? 'Sign in to keep your class work with your account.'
            : 'Classes need an account server. Ask the site owner to set it up.',
        ),
        available &&
          row(
            button('Sign in', () => signIn('in', token, join), 'btn run'),
            join && button('Create an account', () => signIn('join', token, true)),
          ),
      );
      return;
    }
    if (screen === 'new' || screen === 'restore') {
      const directory = await rpc('directory');
      if (!directory.teacher)
        return display(
          back(),
          title('Teacher access'),
          accessNote(),
          row(link('Join a class', 'join'), link('Look at an example', 'example')),
        );
      return screen === 'new' ? make(ctx) : restore(ctx);
    }
    if (screen === 'today' || screen === 'join') {
      try {
        return await student(ctx, await rpc('directory'));
      } catch (e) {
        if (!pending().length) throw e;
        display(
          back(),
          title('Today'),
          strong('Your unsent work is on this device.'),
          note('Reconnect to send your results and refresh your task list.'),
          row(
            button('Try again', refresh, 'btn run'),
            button('Download unsent work', () => dataFile('unsent-work.json', JSON.stringify(pending()))),
          ),
        );
        const retry = () => {
          if (alive) refresh();
        };
        addEventListener('online', retry);
        onStop(() => removeEventListener('online', retry));
        return;
      }
    }
    catalog ??= await items();
    if (!alive) return;
    const data = await getBoard(cid, screen === 'archive' ? null : sid || null);
    if (!alive) return;
    if (!data.teacher) return jump('today');
    questions(data);
    if (screen === 'question' && !data.closed)
      return (await import('./questions.js')).builder(ctx, data, sessionKey(data, sid));
    if (screen === 'copy') return copyLessons(ctx, data, sid ? (await rpc('directory')).owned : []);
    if (screen === 'session') return session(ctx, data);
    if (screen === 'share') {
      const door = data.closed ? null : await rpc('door', { cid });
      const roster = door?.listed ? await rpc('roster', { cid }) : {};
      if (alive) return share(ctx, data, door, roster);
      return;
    }
    if (screen === 'people')
      return people(ctx, data, await rpc('roster', { cid }), data.closed ? [] : await rpc('accept', { cid }));
    if (screen === 'results' || screen === 'project') return results(ctx, data);
    if (screen === 'archive') return archive(ctx, data);
    return overview(ctx, data);
  }
  draw().catch((e) => {
    if (alive) {
      display(back(), button('Try again', refresh));
      fail(e);
    }
  });
  return () => {
    alive = false;
    off?.();
    stop?.();
    document.body.classList.remove('cl-projecting');
  };
}
// The preview is a static slice of the same fictional class as the interactive example.
function previewTable() {
  const {
    sessions: [session],
    members,
  } = example();
  return h(
    'figure',
    { class: 'cl-sample' },
    h('figcaption', {}, 'Example results'),
    h(
      'table',
      { 'aria-label': 'Example results with fictional students' },
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          ['Student', ...sections].map((t) => h('th', { scope: 'col' }, t)),
        ),
      ),
      h(
        'tbody',
        {},
        members.slice(0, 3).map((m) =>
          h(
            'tr',
            {},
            h('th', { scope: 'row' }, m.full_name),
            session.tasks.map((t) => {
              const label = state(mark(m, session, t));
              return h('td', {}, h('span', { class: 'cl-' + label.split(' ')[0] }, label));
            }),
          ),
        ),
      ),
    ),
  );
}
function accessNote() {
  return h(
    'div',
    { class: 'cl-about' },
    strong('You don’t have teacher access yet.'),
    h(
      'p',
      {},
      'Ask the site owner for teacher access using the feedback form. Include your sign-in name and how to reach you. Never share your password or rescue key.',
    ),
    row(h('a', { class: 'btn run', href: '#about', 'data-feedback': '' }, 'Ask for teacher access')),
  );
}
function home({ display }, directory) {
  display(
    h(
      'div',
      { class: 'cl-home' },
      h(
        'div',
        { class: directory ? 'cl-intro' : 'cl-intro cl-visitor' },
        h(
          'div',
          { class: 'cl-about' },
          h('div', { class: 'cl-stripe', 'aria-hidden': 'true' }),
          title('My classes'),
          !directory &&
            h(
              'p',
              { class: 'lede' },
              'Choose what your students read, practise and solve, then see who finished each task.',
            ),
          directory && !directory.teacher && accessNote(),
          row(
            (!directory || directory.teacher) && link('Make a class', 'new', 'btn run big'),
            !directory?.teacher && link('Look at an example', 'example', 'btn ghost big'),
          ),
        ),
        !directory && previewTable(),
      ),
      directory?.owned.length > 0 &&
        h(
          'ul',
          { class: 'cl-list' },
          directory.owned.map((c) =>
            h('li', {}, link(c.title + (c.closed ? ' · Closed' : ''), 'class/' + c.id, 'cl-owned')),
          ),
        ),
      h(
        'nav',
        { class: 'row', 'aria-label': 'Teaching resources' },
        link('Teaching resources', 'resources'),
        // A student with only the code from the board has to find the way in, also before signing in.
        !directory?.teacher && link('Join a class', 'join'),
        directory && !directory.teacher && link('Today', 'today'),
      ),
    ),
  );
}
function make({ display, back, form }) {
  const label = input('Robot lab', { required: true, autoComplete: 'off' }),
    months = input('', { type: 'number', min: 1, max: 12, value: 6, required: true });
  const domain = input('lab.example.invalid', { maxLength: 253 });
  display(
    back(),
    title('Make a class'),
    form(
      'Make a class',
      async () => {
        const id = await rpc('create', {
          label: label.value.trim(),
          months: +months.value,
          domain_name: domain.value.trim() || null,
        });
        await rpc('door', { cid: id, minutes: -1 });
        jump('session/' + id);
      },
      field('Class name', label),
      fold(
        'Access and retention',
        field('Require a verified Google college domain (optional)', domain),
        note('Only people with a verified Google account at this domain can join.'),
        field('Months to keep work after the last session', months),
      ),
    ),
  );
}
function nav(d, page) {
  const tabs = [
    ['class', 'Sessions'],
    ['people', 'Students'],
    ['share', 'Share'],
  ];
  return h(
    'nav',
    { class: 'cl-nav row', 'aria-label': 'Class' },
    tabs.map(([to, label]) =>
      h('a', { href: href(to + '/' + d.id), 'aria-current': page === to ? 'page' : null }, label),
    ),
  );
}
function backupControls({ button }, d) {
  return [
    d.archived && link('View restored work', 'archive/' + d.id),
    fold(
      'Class backup',
      note(
        'This file includes names, account IDs, rolls, work and program text. Keep it private. Restore with the same teacher account before ' +
          time(d.expires) +
          '.',
      ),
      row(
        button('Download class file', async () => {
          const payload = await rpc('backup', { cid: d.id });
          dataFile('class-backup.json', payload);
        }),
        link('Restore a class', 'restore'),
      ),
    ),
  ];
}
function restore({ display, back, form }) {
  const upload = h('input', { type: 'file', required: true, accept: '.json' });
  const preview = h('p', { role: 'status' });
  let payload;
  upload.onchange = async () => {
    const file = upload.files[0];
    payload = null;
    if (!file || file.size > 64000000) {
      preview.textContent = 'Choose a class file under 64 MB.';
      return;
    }
    try {
      const text = await file.text(),
        x = JSON.parse(text);
      if (
        x.format !== 'nodetorobot.class.1' ||
        typeof x.settings.title !== 'string' ||
        !Array.isArray(x.members) ||
        !Array.isArray(x.sessions)
      )
        throw Error();
      if (file !== upload.files[0]) return;
      preview.textContent =
        x.settings.title +
        ' · ' +
        x.sessions.length +
        (x.sessions.length === 1 ? ' session · ' : ' sessions · ') +
        x.members.length +
        (x.members.length === 1 ? ' student record. ' : ' student records. ') +
        'The server will check the file.';
      payload = text;
    } catch {
      preview.textContent = 'This file cannot be read. Choose the original class backup.';
    }
  };
  display(
    back(),
    title('Restore a class'),
    h(
      'p',
      {},
      'Restore an unedited file from this account before its expiry. You get a separate copy with a fresh code. Students must join again. Previous results stay read only.',
    ),
    form(
      'Restore a copy',
      async () => {
        if (!payload) throw Error('Choose a valid file first.');
        const cid = await rpc('restore', { payload });
        jump('class/' + cid);
      },
      field('Class backup file', upload),
      preview,
    ),
  );
}
async function archive(ctx, d) {
  const list = await rpc('archive', { cid: d.id });
  const [, , n, session] = location.hash.split('/');
  const x = list[Number(n)];
  if (x && session) {
    const same = (r, a) => a.member_id === r.member_id && a.session_id === r.session_id && a.task === r.task;
    const members = x.members.map((m) => ({
      ...m,
      results: x.results
        .filter((r) => r.member_id === m.id)
        .map((r) => ({ ...r, history: x.history.filter((a) => same(r, a)) })),
    }));
    return results(
      { ...ctx, sid: session },
      { ...d, sessions: x.sessions, members, archive: true, specs: x.questions },
    );
  }
  ctx.display(
    ctx.back(d.title, 'class/' + d.id),
    title('Restored work'),
    note('These records are read only. A new student cannot see them.'),
    list.map((x, i) =>
      h(
        'section',
        {},
        h('h2', {}, x.settings.title),
        note('Original expiry · ' + time(x.settings.expires_at)),
        x.sessions.map((s) => line(s.title, link('View results', 'archive/' + d.id + '/' + i + '/' + s.id))),
        fold(
          'Student records',
          x.members.map((m) => line(m.full_name, m.roll, m.state)),
        ),
      ),
    ),
  );
}
function overview(ctx, d) {
  const { button, display, back } = ctx;
  const manage = async (action) => {
    if (
      confirm(
        action === 'close'
          ? 'Close this class to new work? This cannot be undone.'
          : 'Delete this class, all students and all results? This cannot be undone.',
      )
    ) {
      await rpc('manage', { cid: d.id, action });
      jump(action === 'close' ? 'class/' + d.id : '');
    }
  };
  display(
    back(),
    title(d.title),
    nav(d, 'class'),
    row(h('h2', {}, 'Sessions'), !d.closed && link('Make a session', 'session/' + d.id, 'btn run')),
    !d.sessions.length && note('Add a session to give students something to do.'),
    d.sessions.map((s) =>
      line(
        h(
          'div',
          {},
          strong(s.title),
          note(
            s.tasks.length + ' tasks · ' + time(s.opens_at) + (s.closes_at ? ' – ' + time(s.closes_at) : ''),
          ),
        ),
        row(
          link('Results', 'results/' + d.id + '/' + s.id, 'btn ghost small'),
          !d.closed && link('Copy', 'session/' + d.id + '/' + s.id),
          link('Copy to another class', 'copy/' + d.id + '/' + s.id),
        ),
      ),
    ),
    fold('Reuse these sessions', link('Copy class without students', 'copy/' + d.id)),
    ...backupControls(ctx, d),
    fold(
      'Class settings',
      note('Data expires ' + time(d.expires) + '. ' + (d.domain ? 'Google domain ' + d.domain : '')),
      row(
        !d.closed && button('Close class', () => manage('close')),
        button('Delete class', () => manage('delete')),
      ),
    ),
  );
}
function copyLessons({ display, back, form, sid }, d, owned) {
  const session = d.sessions.find((s) => s.id === sid);
  if (sid && !session) throw Error('Session unavailable.');
  const dest = owned.filter((c) => !c.closed && c.id !== d.id);
  const select = h(
    'select',
    { required: true },
    option('Choose a class', ''),
    dest.map((c) => option(c.title, c.id)),
  );
  const label = input('', { required: true, value: session?.title || d.title.slice(0, 93) + ' · Copy' });
  const opening = input('', { type: 'datetime-local' }),
    closing = input('', { type: 'datetime-local' });
  display(
    back(d.title, 'class/' + d.id),
    title(session ? 'Copy to another class' : 'Copy class without students'),
    session
      ? note('Copy the tasks and assignments. The destination class keeps its own access settings.')
      : note(
          'Copy sessions, assignments, access rules and retention. The copy gets a new code. No students, lists, results or old deadlines come along.',
        ),
    session && !dest.length
      ? [note('Make another class first.'), link('Make a class', 'new', 'btn run')]
      : form(
          session ? 'Copy session' : 'Make a copy',
          async () => {
            const id = await rpc('copy_lessons', {
              cid: d.id,
              sid: sid || null,
              target: session ? select.value : null,
              label: label.value.trim(),
              opening: opening.value ? new Date(opening.value).toISOString() : null,
              closing: closing.value ? new Date(closing.value).toISOString() : null,
            });
            // A new class is open for everybody with the code, and so is a copy.
            if (!session) await rpc('door', { cid: id, minutes: -1 });
            jump('class/' + id);
          },
          session && field('Destination class', select),
          field(session ? 'Session name' : 'New class name', label),
          fold(
            'Opening time',
            field(session ? 'Open at' : 'Open all sessions at', opening),
            session && field('Close at', closing),
          ),
          note('Leave the times blank to open immediately with no deadline.'),
        ),
  );
}
function session({ display, back, form, button, sid }, d) {
  const original = d.sessions.find((s) => s.id === sid);
  const key = sessionKey(d, sid);
  const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
  const chosen = new Set(draft?.items || original?.tasks || []);
  const label = input('Monday topics', { required: true, value: original?.title || '' });
  const opening = input('', { type: 'datetime-local' }),
    closing = input('', { type: 'datetime-local' });
  if (draft) {
    label.value = draft.label || '';
    opening.value = draft.opening || '';
    closing.value = draft.closing || '';
  }
  function writeQuestion() {
    sessionStorage.setItem(
      key,
      JSON.stringify({
        label: label.value,
        items: [...chosen],
        opening: opening.value,
        closing: closing.value,
      }),
    );
    jump('question/' + d.id + (sid ? '/' + sid : ''));
  }
  const stock = h(
    'select',
    {},
    option('Choose a starting point', ''),
    samples.map(([x], i) => option(x, 't' + i)),
    COURSES.map((c, i) => option(c.name, 'c' + i)),
  );
  const boxes = sections.map((group, i) => {
    const sel = h('select', { 'aria-label': 'Add ' + group + ' task' });
    const q = input('Search ' + group.toLowerCase(), { type: 'search', 'aria-label': 'Search ' + group });
    const list = h('div', { class: 'cl-picks' });
    const clear = clearSearch(q);
    function show() {
      const found = Array.from(catalog.values()).filter(
        (t) =>
          (!t.own || Object.hasOwn(d.questions || {}, t.key)) &&
          t.group === i &&
          t.words.includes(q.value.toLowerCase()) &&
          !chosen.has(t.key),
      );
      clear.hidden = found.length > 0;
      fill(
        sel,
        option(found.length ? 'Add a task…' : 'No match. Change the search.', ''),
        found.map((t) => option(t.kind + ' · ' + t.title, t.key)),
      );
      fill(
        list,
        [...chosen]
          .filter((t) => t.startsWith(group.toLowerCase() + '/'))
          .map((t) =>
            line(
              strong(name(t)),
              button(
                'Remove ' + name(t),
                () => {
                  chosen.delete(t);
                  show();
                },
                'cl-remove',
              ),
            ),
          ),
      );
    }
    q.oninput = show;
    sel.onchange = () => {
      if (sel.value) chosen.add(sel.value);
      show();
      sel.focus();
    };
    show();
    return {
      show,
      el: h(
        'section',
        {},
        h('h2', {}, group),
        i === 2 && button('Write an assignment', writeQuestion, 'link'),
        q,
        clear,
        sel,
        list,
      ),
    };
  });
  stock.onchange = () => {
    if (!stock.value) return;
    const n = +stock.value.slice(1);
    const [text, ...ids] = stock.value.startsWith('t')
      ? samples[n]
      : [COURSES[n].name, ...COURSES[n].course.parts.flatMap((p) => p.items)];
    if (!label.value) label.value = text;
    const valid = ids.filter((id) => catalog.has(id));
    for (const id of valid) if (chosen.size < 16) chosen.add(catalog.get(id).key);
    if (valid.length < ids.length || valid.length > 16)
      toast('Added up to 16 tasks with automatic checks. Review the list.');
    boxes.forEach((b) => b.show());
  };
  display(
    back(d.title, 'class/' + d.id),
    title(original ? 'Copy a session' : 'Make a session'),
    form(
      'Save and share',
      async () => {
        if (!chosen.size || chosen.size > 16) throw Error('Choose between one and 16 tasks.');
        const iso = (x) => (x.value ? new Date(x.value).toISOString() : null);
        const items = sections.flatMap((group) =>
          [...chosen].filter((t) => t.startsWith(group.toLowerCase() + '/')),
        );
        await rpc('session', {
          cid: d.id,
          label: label.value,
          items,
          opening: iso(opening),
          closing: iso(closing),
        });
        sessionStorage.removeItem(key);
        jump('share/' + d.id);
      },
      h(
        'div',
        { class: 'cl-duo' },
        field('Session name', label),
        field('Ready-made session or course', stock),
      ),
      h(
        'div',
        { class: 'cl-three' },
        boxes.map((b) => b.el),
      ),
      fold(
        'Opening and closing times',
        field('Open at (local time)', opening),
        field('Close at (local time)', closing),
        note('Leave both blank to start now without a deadline.'),
      ),
    ),
  );
}

function admission({ button, form, refresh, onStop }, d, door, roster) {
  const cid = d.id;
  const choice = h(
    'select',
    {},
    option('Anyone with the code', 'open', door.always),
    option('Anyone with the code for a short time', 'timed', door.seconds > 0),
    option('Students on my list', 'list', door.listed),
    option('Only students I approve', 'manual', !door.always && !door.listed && !door.seconds),
  );
  const detail = h('div', { class: 'cl-admit' });
  const expires = performance.now() + door.seconds * 1000;
  let active = true,
    timer;
  onStop(() => {
    active = false;
    clearInterval(timer);
  });
  function paint() {
    clearInterval(timer);
    if (door.seconds > 0) {
      const countdown = strong('');
      const tick = () => {
        const n = Math.max(0, Math.ceil((expires - performance.now()) / 1000));
        countdown.textContent =
          'Open · ' +
          Math.floor(n / 60) +
          ':' +
          String(n % 60).padStart(2, '0') +
          ' · ' +
          door.places +
          ' places left';
        if (!n) {
          clearInterval(timer);
          if (active) refresh();
        }
      };
      let busy = false;
      timer = setInterval(async () => {
        tick();
        if (busy || document.hidden || !active || performance.now() < door.next) return;
        busy = true;
        door.next = performance.now() + 15000;
        try {
          const latest = await rpc('door', { cid });
          if (!active) return;
          if (!latest.seconds || Math.abs(latest.seconds - (expires - performance.now()) / 1000) > 3)
            return refresh();
          door.places = latest.places;
        } catch {
          countdown.textContent = 'Connection lost. Refresh to check the remaining places.';
        } finally {
          busy = false;
        }
      }, 1000);
      tick();
      choice.disabled = true;
      fill(
        detail,
        row(
          countdown,
          button('Close now', async () => {
            await rpc('door', { cid, minutes: 0 });
            refresh();
          }),
        ),
        note('New requests wait for you once time or places run out.'),
      );
    } else if (door.listed && choice.value !== 'list') {
      fill(
        detail,
        note('Clear your list before changing who may join. Students already admitted stay in the class.'),
        button('Clear list', async () => {
          if (confirm('Clear this list and go back to manual approval?')) {
            await rpc('manage', { cid, action: 'clear roster' });
            refresh();
          }
        }),
      );
    } else if (choice.value === 'open') {
      fill(
        detail,
        door.always
          ? note('Students type the code, their name and roll number, and start.')
          : button('Let everyone with the code in', async () => {
              await rpc('door', { cid, minutes: -1 });
              refresh();
            }),
      );
    } else if (choice.value === 'list') {
      const pasted = h(
        'textarea',
        { rows: 4, maxLength: 80000, placeholder: 'R01, Orbit Finch' },
        Object.entries(roster)
          .map(([r, n]) => r + '\t' + n)
          .join('\n'),
      );
      fill(
        detail,
        form(
          'Save list',
          async () => {
            const n = await rpc('approve_list', { cid, pasted: pasted.value });
            toast('List saved. ' + n + ' approved.');
            refresh();
          },
          field('Roll number and name, one pair per line', pasted),
          note(
            'Matching students get in at once. Use a comma or tab between number and name. Others wait for you.',
          ),
        ),
      );
    } else if (choice.value === 'timed') {
      const minutes = h('select', {}, ...[10, 20, 30].map((x) => option(x + ' minutes', x)));
      const places = input('', {
        type: 'number',
        required: true,
        min: 1,
        max: door.available,
        value: Math.min(80, door.available),
      });
      fill(
        detail,
        door.available
          ? form(
              'Open class',
              async () => {
                await rpc('door', { cid, minutes: +minutes.value, places: +places.value });
                refresh();
              },
              h('div', { class: 'cl-duo' }, field('Open for', minutes), field('Places to admit', places)),
              note('Anyone with the code can join immediately. Share it only in the room.'),
            )
          : note('The class is full. Remove unused requests or students to make room.'),
      );
    } else
      fill(
        detail,
        note('Each new request waits for your approval in Students.'),
        door.always &&
          button('Approve each student myself', async () => {
            await rpc('door', { cid, minutes: 0 });
            refresh();
          }),
      );
  }
  choice.onchange = paint;
  paint();
  return h(
    'div',
    { class: 'cl-admit' },
    field('Who may join?', choice),
    d.domain && note('Every option requires a verified Google account at ' + d.domain + '.'),
    detail,
  );
}
function share(ctx, d, door, roster) {
  const { display, back, button, form } = ctx;
  if (!d.code) return display(back(), title('This class is closed'));
  const controls = admission(ctx, d, door, roster);
  const panel = h('div', { class: 'cl-share' });
  const places = input('', { type: 'number', min: 1, max: 100, value: 80, required: true });
  const minutes = h('select', {}, ...[10, 20, 30].map((x) => option(x + ' minutes', x)));
  function paint(path) {
    const url = new URL(path || '/teachers#join/' + d.code, location.origin).href;
    const canvas = h('canvas', {
      width: 490,
      height: 490,
      role: 'img',
      'aria-label': 'QR code for the class link',
    });
    const g = canvas.getContext('2d');
    g.fillStyle = 'white';
    g.fillRect(0, 0, 490, 490);
    g.fillStyle = 'black';
    try {
      matrix(url).forEach((r, y) =>
        r.forEach((v, x) => {
          if (v) g.fillRect(40 + 10 * x, 40 + 10 * y, 10, 10);
        }),
      );
    } catch (e) {
      canvas.hidden = true;
      toast('The QR code could not be drawn. ' + e.message + ' Share the link or class code instead.');
    }
    const text = input('', {
      value: url,
      readOnly: true,
      'aria-label': 'Class link',
      onfocus: (e) => e.target.select(),
    });
    fill(
      panel,
      h(
        'div',
        {},
        h('h2', {}, path ? 'Signup link' : 'Join code'),
        h('div', { class: 'cl-code' }, d.code),
        h(
          'p',
          {},
          path
            ? 'Account signup closes at ' +
                new Date(Date.now() + minutes.value * 60000).toLocaleTimeString(undefined, {
                  timeStyle: 'short',
                }) +
                '.'
            : 'Scan the code or open the link, sign in, and type your name and roll number.',
        ),
        text,
        row(
          button('Copy link', () => copy(url), 'btn run'),
          link('View requests', 'people/' + d.id),
        ),
        controls,
        !d.domain &&
          fold(
            'Your students have no accounts yet?',
            note('Share one temporary link so students can create accounts before joining the class.'),
            form(
              'Open signup',
              async () =>
                paint(await rpc('link', { cid: d.id, amount: +places.value, minutes_open: +minutes.value })),
              field('Places', places),
              field('Duration', minutes),
            ),
          ),
        !d.domain &&
          button(
            'Close signup now',
            async () => {
              await rpc('manage', { cid: d.id, action: 'close signup' });
              paint();
              toast('Signup closed. Signed-in students can still join.');
            },
            'link',
          ),
      ),
      canvas,
    );
  }
  paint();
  display(back(), title(d.title), nav(d, 'share'), panel);
}
function people(ctx, d, roster, ready) {
  const { display, button, form, back, refresh } = ctx,
    cid = d.id;
  const pasted = h(
    'textarea',
    { rows: 6, placeholder: 'R01, Orbit Finch', maxLength: 80000 },
    Object.entries(roster)
      .map(([r, n]) => r + '\t' + n)
      .join('\n'),
  );
  const manage = async (action, mid) => {
    await rpc('manage', { cid, action, mid });
    refresh();
  };
  const waiting = d.members.filter((m) => m.state === 'waiting');
  const entry = (m) => {
    const listed = roster[m.roll],
      different = listed && listed.toLowerCase() !== m.full_name.toLowerCase();
    const approve = async () => {
      if (different) {
        if (!confirm('Approve ' + m.full_name + ' for ' + listed + ' (' + m.roll + ')?')) return;
        await rpc('confirm_name', { cid, mid: m.id, listed });
        refresh();
      } else await manage('approve', m.id);
    };
    return line(
      h(
        'div',
        {},
        strong(m.full_name),
        note(m.roll + ' · ' + m.state),
        different && h('p', {}, 'Name on list · ', strong(listed)),
      ),
      m.state === 'waiting'
        ? row(
            Object.keys(roster).length && !listed
              ? note('Roll missing from list')
              : button(different ? 'Approve this spelling' : 'Approve', approve),
            button('Refuse', () => manage('refuse', m.id), 'link'),
          )
        : button(
            'Remove',
            () => confirm('Remove this student and erase their results?') && manage('remove', m.id),
            'link',
          ),
    );
  };
  display(
    back(),
    title(d.title),
    nav(d, 'people'),
    row(h('h2', {}, 'Requests · ' + waiting.length), button('Refresh', refresh, 'link')),
    ready.length > 0 &&
      button(
        'Accept all (' + ready.length + ')',
        async () => {
          if (!confirm('Accept all ' + ready.length + ' matching requests now?')) return;
          const accepted = await rpc('accept', { cid, requests: ready });
          toast(accepted.length + ' approved.');
          refresh();
        },
        'btn run',
      ),
    waiting.length > ready.length &&
      note('Check the remaining names, duplicate rolls or college accounts individually.'),
    !d.closed &&
      fold(
        'Paste roll numbers and names',
        form(
          'Approve matching requests',
          async () => {
            const n = await rpc('approve_list', { cid, pasted: pasted.value });
            toast(n + ' approved');
            refresh();
          },
          field('One roll and name per line, separated by a comma or tab', pasted),
          note('This replaces the list. Different spellings and duplicate matches wait for review.'),
        ),
        Object.keys(roster).length > 0 && button('Clear roster', () => manage('clear roster')),
      ),
    waiting.map(entry),
    !waiting.length && note('No requests waiting. ', !d.closed && link('Share the class', 'share/' + d.id)),
    h('h2', {}, 'Students'),
    d.members.filter((m) => m.state !== 'waiting').map(entry),
  );
}
const mark = (m, s, t) => m.results.find((r) => r.session_id === s.id && r.task === t);
const state = (r) =>
  r?.finished_at
    ? 'Done'
    : r?.review === 'waiting'
      ? 'Needs marking'
      : r?.review === 'revise'
        ? 'Revise'
        : r
          ? 'Working'
          : 'Not started';
const mins = (r) => Math.round((r?.active_seconds || 0) / 6) / 10;
function downloadTable(members, s) {
  // Quoting alone does not prevent spreadsheet formulas.
  const escape = (x) => {
    const v = String(x ?? '');
    return '"' + (/^[\s\u0000-\u001f]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"';
  };
  const lines = [
    [
      'Roll',
      'Name',
      ...s.tasks.flatMap((t) =>
        ['Status', 'Start', 'Finish', 'Minutes', 'Hints', 'Tries'].map((l) => name(t) + ' · ' + l),
      ),
    ],
    ...members.map((m) => [
      m.roll,
      m.full_name,
      ...s.tasks.flatMap((t) => {
        const r = mark(m, s, t);
        return [
          state(r),
          r?.started_at && time(r.started_at),
          r?.finished_at && time(r.finished_at),
          mins(r),
          r?.hints,
          r?.tries,
        ];
      }),
    ]),
  ];
  dataFile(
    'class-results.csv',
    '\ufeff' + lines.map((r) => r.map(escape).join(',')).join('\r\n'),
    'text/csv;charset=utf-8',
  );
}
function roomPanel({ button, onStop }, s) {
  const pin = h('strong', { class: 'cl-pin' });
  const label = h('div', {}, 'Room code');
  const status = note();
  const begin = button('Start room code', () => load('start'));
  const end = button('Stop room code', () => load('stop'));
  const info = note(
    'Students enter the number once in My class to send work. It changes every minute. The check ends when you stop it, the session closes or two hours pass.',
  );
  const box = h('section', { class: 'cl-room' }, label, pin, status, info, row(begin, end));
  let timer,
    stopped = false,
    serial = 0;
  async function load(action) {
    const request = ++serial;
    clearInterval(timer);
    pin.textContent = '';
    status.textContent = 'Checking room…';
    const start = performance.now();
    try {
      const state = await rpc('room', { sid: s.id, action });
      if (stopped || request !== serial) return;
      begin.hidden = !!state.pin;
      end.hidden = !state.pin;
      info.hidden = !!state.pin;
      status.textContent = '';
      if (!state.pin) return;
      pin.textContent = state.pin;
      const countdown = () => {
        const seconds = Math.ceil(state.seconds - (performance.now() - start) / 1000);
        if (seconds <= 0) {
          clearInterval(timer);
          pin.textContent = '';
          if (!document.hidden) load('read');
          return;
        }
        status.textContent =
          seconds +
          ' seconds left · ' +
          state.count +
          ' checked in at last update · ends ' +
          time(state.ends);
      };
      timer = setInterval(countdown, 500);
      countdown();
    } catch (e) {
      if (stopped || request !== serial) return;
      status.textContent = e.message + ' Refresh the projector to check the room.';
    }
  }
  const visible = () => {
    if (!document.hidden) load('read');
  };
  document.addEventListener('visibilitychange', visible);
  onStop(() => {
    stopped = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', visible);
  });
  begin.hidden = end.hidden = true;
  load('read');
  return box;
}
function hints(ctx, s, members, detail) {
  const list = h('div', { class: 'cl-hints' });
  const solve = s.tasks.filter((t) => t.startsWith('solve/'));
  const choose = h(
    'select',
    {},
    solve.map((t) => option(name(t), t)),
  );
  const show = (m, t) => ctx.button(m.full_name + ' · ' + m.roll, () => detail(m, t), 'link');
  const compare = ctx.button('Compare programs', async () => {
    const item = choose.value;
    fill(list, note('Comparing this task…'));
    const { similar } = await import('../core/class-review.js');
    const pairs = await similar(await rpc('programs', { sid: s.id, item }));
    const map = new Map(members().map((m) => [m.id, m]));
    const rows = pairs
      .filter(({ a, b }) => map.has(a) && map.has(b))
      .map(({ a, b, percent }) =>
        line(show(map.get(a), item), show(map.get(b), item), note(percent + '% of code groups match')),
      );
    fill(
      list,
      ...(rows.length
        ? rows
        : [note('No close matches in the available programs. Choose another task to compare.')]),
    );
  });
  choose.onchange = () => fill(list);
  const fast = h('div');
  const box = fold(
    'Review hints',
    note(
      'Similar solutions can be independent. Offline work can arrive all at once. Ask students to explain their approach before making a decision.',
    ),
    h('h3', {}, 'Short times'),
    fast,
    solve.length && [
      h('h3', {}, 'Similar programs'),
      note(
        'Compare one task in this browser. We skip short fragments and supplied starter code. A hint means at least 80% of groups of five code tokens match.',
      ),
      row(field('Task to compare', choose), compare),
      list,
    ],
  );
  box.ontoggle = async () => {
    fill(list);
    if (!box.open) return;
    const { quick } = await import('../core/class-review.js');
    const rows = members().flatMap((m) =>
      s.tasks.flatMap((t) => {
        const limit = quick(mark(m, s, t));
        return limit
          ? [line(show(m, t), note(name(t) + ' · under ' + limit + ' seconds between server updates'))]
          : [];
      }),
    );
    fill(fast, ...(rows.length ? rows : [note('No unusually short times in this session.')]));
  };
  return box;
}
function results(ctx, d) {
  const { screen, sid, button, back, display, onStop, refresh } = ctx;
  const project = screen === 'project' || (screen === 'example' && ctx.cid === 'project');
  const s = d.sessions.find((x) => x.id === sid) || d.sessions[0];
  if (!s)
    return display(back(), title('No session yet'), link('Make a session', 'session/' + d.id, 'btn run'));
  const route = d.demo ? 'example' : d.archive ? 'archive/' + d.id : 'results/' + d.id + '/' + s.id;
  const projector = d.demo ? 'example/project' : 'project/' + d.id + '/' + s.id;
  const panel = h('div', { class: 'cl-panel' });
  const sort = h(
    'select',
    { 'aria-label': 'Sort students' },
    option('Roll number', 'roll'),
    option('Name', 'full_name'),
    option('Fewest done', 'done'),
  );
  const filter = h('input', { type: 'checkbox' });
  const table = h('div', { class: 'cl-grid', tabIndex: 0, role: 'region', 'aria-label': 'Task results' });
  const progress = h('p', { class: 'cl-count', 'aria-live': 'polite' });
  const report = h('p', { role: 'status', class: 'fine' });
  const count = (m) => s.tasks.filter((t) => mark(m, s, t)?.finished_at).length;
  const members = () =>
    d.members
      .filter((m) => m.state === 'approved')
      .sort((a, b) =>
        sort.value === 'done'
          ? count(a) - count(b)
          : a[sort.value].localeCompare(b[sort.value], undefined, { numeric: true }),
      );
  const visible = () => members().filter((m) => !filter.checked || count(m) < s.tasks.length);
  const dialog = h('dialog', { class: 'sheet cl-detail', 'aria-labelledby': 'cl-person' });
  async function detail(m, t) {
    const r = d.demo || d.archive ? mark(m, s, t) : await rpc('inspect', { mid: m.id, sid: s.id, item: t });
    const q = t.startsWith('solve/own-')
      ? d.archive
        ? d.specs?.[t]
        : await rpc('question', { cid: d.id, item: t })
      : null;
    const markAnswer = async (accepted) => {
      await rpc('review', { mid: m.id, sid: s.id, item: t, version: r.revision, accepted });
      dialog.close();
      toast(accepted ? 'Marked done.' : 'Returned for revision.');
      refresh();
    };
    const reopen = async () => {
      await rpc('reopen', { mid: m.id, sid: s.id, item: t });
      dialog.close();
      toast('Reopened for this student.');
      refresh();
    };
    fill(
      dialog,
      row(
        h('h2', { id: 'cl-person' }, m.full_name),
        button('Close', () => dialog.close(), 'btn ghost small'),
      ),
      note(m.roll + ' · ' + name(t)),
      h('h3', {}, state(r)),
      q && [
        strong('Task'),
        h('p', { class: 'cl-question-text' }, q.task),
        q.checks.filter((c) => c.kind === 'answer').map((c) => strong(c.prompt)),
      ],
      r?.answer && [note('Submitted ' + time(r.submitted_at)), h('pre', { class: 'own-response' }, r.answer)],
      r?.review === 'waiting' &&
        !d.archive &&
        !d.demo &&
        row(
          button('Mark done', () => markAnswer(true), 'btn run'),
          button('Ask for revision', () => markAnswer(false)),
        ),
      r &&
        h(
          'dl',
          {},
          [
            ['Started', time(r.started_at)],
            ['Finished', time(r.finished_at)],
            ['Active minutes', mins(r)],
            ['Hints', r.hints],
            ['Tries', r.tries],
          ].map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]),
        ),
      r?.history?.map((a) =>
        note('Reopened ' + time(a.reopened_at) + ' · previous finish ' + time(a.prior_finish)),
      ),
      r?.program && [strong('Program'), h('pre', {}, r.program)],
      r?.commands?.length > 0 && [strong('Commands'), h('pre', {}, r.commands.join('\n'))],
      !d.demo &&
        (r?.commands?.length || r?.program) &&
        button('Replay in simulator', () => {
          handoff.classReplay = {
            owner: account.user.id,
            program: r.program || '',
            commands: r.commands || [],
            title: name(t),
            back: href(route),
          };
          dialog.close();
          go('#sandbox/review');
        }),
      r?.finished_at && !d.closed && !d.demo && !d.archive && button('Reopen task', reopen),
      note(warning),
    );
    dialog.showModal();
  }
  function paint() {
    const all = members(),
      rows = visible();
    const done = all.filter((m) => count(m) === s.tasks.length).length;
    const counts = s.tasks.map((t) => all.filter((m) => mark(m, s, t)?.finished_at).length);
    const busy = s.tasks.map((t) => all.filter((m) => state(mark(m, s, t)) === 'Working').length);
    const peak = Math.max(...busy);
    progress.textContent =
      done +
      ' of ' +
      all.length +
      ' finished.' +
      (!project && peak ? ' Most are still at: ' + name(s.tasks[busy.indexOf(peak)]) + '.' : '');
    if (project) {
      fill(
        panel,
        s.tasks.map((t, i) =>
          line(
            strong(name(t)),
            h(
              'span',
              {
                class: 'cl-bar',
                role: 'progressbar',
                'aria-label': name(t),
                'aria-valuenow': counts[i],
                'aria-valuemin': 0,
                'aria-valuemax': all.length || 1,
                'aria-valuetext': counts[i] + ' of ' + all.length + ' finished',
              },
              h('span', { style: { width: (100 * counts[i]) / (all.length || 1) + '%' } }),
            ),
            strong(counts[i] + ' / ' + all.length),
          ),
        ),
      );
      return;
    }
    const active = document.activeElement?.dataset?.cell;
    fill(
      table,
      rows.length
        ? h(
            'table',
            {},
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { scope: 'col' }, 'Student'),
                s.tasks.map((t) => h('th', { scope: 'col' }, h('small', {}, t.split('/')[0]), name(t))),
              ),
            ),
            h(
              'tbody',
              {},
              rows.map((m) =>
                h(
                  'tr',
                  {},
                  h('th', { scope: 'row' }, m.full_name, note(m.roll)),
                  s.tasks.map((t, i) => {
                    const status = state(mark(m, s, t));
                    const b = button(status, () => detail(m, t), 'cl-cell cl-' + status.split(' ')[0]);
                    b.setAttribute('aria-label', m.full_name + ' · ' + name(t) + ' · ' + status);
                    b.dataset.cell = m.id + '-' + i;
                    return h('td', {}, b);
                  }),
                ),
              ),
            ),
          )
        : all.length
          ? note(
              'Everyone has finished. ',
              button('Show all students', () => {
                filter.checked = false;
                paint();
                filter.focus();
              }),
            )
          : note('No approved students yet. ', !d.archive && link('Review requests', 'people/' + d.id)),
    );
    if (active)
      Array.from(table.querySelectorAll('button'))
        .find((b) => b.dataset.cell === active)
        ?.focus({ preventScroll: true });
  }
  filter.onchange = sort.onchange = paint;
  if (project) document.body.classList.add('cl-projecting');
  display(
    project ? link('Exit projector', route, 'cl-back') : d.demo ? back() : back(d.title, 'class/' + d.id),
    title(s.title),
    d.demo && !project && exampleTabs('results'),
    d.demo && !project && note('Select a result to see the student’s work.'),
    d.archive && note('Restored records · Read only'),
    progress,
    !project &&
      row(
        h('label', {}, filter, ' Who has not finished'),
        sort,
        button('Download CSV', () => downloadTable(visible(), s)),
        !d.archive && link('Projector', projector, 'btn run'),
      ),
    project && !d.demo && !d.closed && roomPanel(ctx, s),
    !project && !d.demo && !d.archive && hints(ctx, s, members, detail),
    project ? panel : table,
    report,
    !project && note(warning),
    dialog,
  );
  paint();
  let busy = false,
    alive = true;
  const timer =
    !d.demo &&
    !d.archive &&
    setInterval(async () => {
      if (document.hidden || busy || dialog.open) return;
      busy = true;
      try {
        const next = await getBoard(d.id, s.id, d);
        if (!alive) return;
        if (next !== d) {
          d = next;
          paint();
        }
        report.textContent = '';
      } catch {
        report.textContent = 'Showing the last update. Check your connection. Retrying in 20 seconds.';
      } finally {
        busy = false;
      }
    }, 20000);
  onStop(() => {
    alive = false;
    clearInterval(timer);
    document.body.classList.remove('cl-projecting');
    dialog.close();
  });
}
async function student(ctx, directory) {
  const { display, back, button, form, screen, cid, refresh, onStop } = ctx;
  const requests = directory.requests;
  const memberships = requests.filter((m) => m.state === 'approved');
  if (screen === 'join') {
    const code = input('ABCDEF', {
      required: true,
      value: (cid || '').split('.')[0],
      maxLength: 6,
      minLength: 6,
      autoCapitalize: 'characters',
    });
    const existing = requests.find((m) => m.state !== 'refused');
    const learner = input('', { required: true, value: existing?.full_name || '', autoComplete: 'name' });
    const roll = input('', { required: true, maxLength: 32, value: existing?.roll || '' });
    const msg = h('p', { role: 'alert' });
    display(
      back('Today', 'today'),
      title('Join a class'),
      form(
        'Join',
        async () => {
          const state = await rpc('join', {
            letters: code.value,
            learner: learner.value.trim(),
            number_text: roll.value,
          });
          const messages = {
            'wrong code':
              'That code is wrong or the class has closed. Check the six letters with your teacher.',
            wait: 'Too many requests. Wait ten minutes before trying again.',
            'invalid input':
              'Check your name and roll number. Use letters, numbers, dash, dot, slash or underscore for the roll.',
            'class full': 'This class is full. Ask your teacher for space.',
            'verified Google account required': 'Sign in with your verified college Google account.',
          };
          if (messages[state]) {
            msg.textContent = messages[state];
            return;
          }
          toast(
            state === 'approved'
              ? 'You are in. Start with the first task.'
              : 'Your teacher has to confirm this first.',
          );
          jump('today');
        },
        field('Class code', code),
        h('div', { class: 'cl-duo' }, field('Full name', learner), field('Roll number', roll)),
        h(
          'p',
          {},
          'Your teacher sees your name, roll number and account, and your work on the class tasks: when, how long, hints and tries. For Solve tasks also your programs, commands and written answers.',
        ),
        note(
          'Your teacher can see how many students checked in, compare programs and run submitted commands in the simulator. These checks cannot prove who did the work. Only join a class you know. Teachers can download records. ',
          h('a', { href: '#privacy' }, 'How your data is kept'),
        ),
        msg,
      ),
    );
    return;
  }
  const queue = h('div', { class: 'cl-queue' });
  const list = h('div', { class: 'cl-today' });
  const drawQueue = () => {
    const jobs = pending();
    fill(
      queue,
      jobs.length > 0 && [
        strong(jobs.length + ' saved on this device · waiting to send'),
        jobs.map((job) =>
          line(
            taskId(job.item),
            job.error || 'Waiting for a connection',
            job.error &&
              button(
                'Discard copy',
                () => {
                  if (confirm('Discard this local result?')) {
                    forget(job);
                    refresh();
                  }
                },
                'link',
              ),
          ),
        ),
        row(
          button('Try sending now', async () => {
            await flush();
            refresh();
          }),
          button('Download unsent work', () => dataFile('unsent-work.json', JSON.stringify(jobs))),
        ),
      ],
    );
  };
  const request = (m) => {
    const name = input('', { required: true, value: m.full_name }),
      number = input('', { required: true, value: m.roll, maxLength: 32 });
    const change = async (cancel = false) => {
      await rpc('request', {
        mid: m.id,
        learner: cancel ? null : name.value,
        number_text: cancel ? null : number.value,
      });
      refresh();
    };
    return h(
      'section',
      {},
      line(
        strong(m.full_name + ' · ' + m.roll),
        strong(m.state === 'waiting' ? 'Waiting for approval' : 'Request refused'),
      ),
      m.state === 'waiting'
        ? fold(
            'Correct or cancel request',
            form('Save correction', () => change(), field('Full name', name), field('Roll number', number)),
            button('Cancel request', () => change(true), 'link'),
          )
        : note('Ask your teacher to review your details before you try again.'),
    );
  };
  display(
    h('a', { class: 'cl-back', href: '#progress' }, '‹  Your progress'),
    row(title('Today'), button('Refresh', refresh, 'link')),
    queue,
    requests.filter((m) => m.state !== 'approved').map(request),
    list,
    !requests.length && note('Use your teacher’s six-letter code to get started.'),
    row(link('Join a class', 'join', requests.length ? '' : 'btn run')),
    note(warning),
  );
  drawQueue();
  let alive = true;
  const sent = () => {
    drawQueue();
    if (!pending().length) refresh();
  };
  addEventListener('class-sent', sent);
  const timer = setInterval(async () => {
    if (
      document.hidden ||
      document.activeElement?.matches('input,textarea,select') ||
      !requests.some((r) => r.state === 'waiting')
    )
      return;
    try {
      if (JSON.stringify((await rpc('directory')).requests) !== JSON.stringify(requests) && alive) refresh();
    } catch {}
  }, 20000);
  onStop(() => {
    alive = false;
    clearInterval(timer);
    removeEventListener('class-sent', sent);
  });
  if (pending().length) flush();
  if (!memberships.length) return;
  list.textContent = 'Checking your tasks…';
  catalog ??= await items();
  const boards = await Promise.all(memberships.map((m) => getBoard(m.class_id)));
  for (const d of boards) questions(d);
  const focus = { available: true };
  if (alive)
    fill(
      list,
      boards.map((d) => today(ctx, d, focus)),
    );
}
function today(ctx, d, focus) {
  const { button, refresh } = ctx;
  const m = d.members[0];
  const sessions = d.sessions.map((s) => {
    if (s.room && !s.checked) {
      const digits = input('Six digits', {
        required: true,
        inputMode: 'numeric',
        maxLength: 6,
        pattern: '[0-9]{6}',
        autocomplete: 'off',
      });
      const status = h('p', { role: 'status' });
      return h(
        'section',
        {},
        h('h3', {}, s.title),
        note('Enter the number on the projector once for this session.'),
        ctx.form(
          'Check in',
          async () => {
            const result = await rpc('checkin', { sid: s.id, digits: digits.value });
            if (result === 'ok' || result === 'closed') return refresh();
            status.textContent =
              result === 'wait'
                ? 'Too many tries. Wait for the next code.'
                : result === 'expired'
                  ? 'The code expired. Enter the new number.'
                  : 'Check the number on the projector and try again.';
            digits.select();
          },
          field('Room code', digits),
          status,
        ),
      );
    }
    retryRoom(m.id, s.id);
    const steps = s.tasks.map((item) => {
      const r = mark(m, s, item),
        it = catalog.get(taskId(item));
      const queued = pending().find(
        (x) =>
          x.mid === m.id && x.sid === s.id && x.item === item && x.expected_revision === (r?.revision || 0),
      );
      const closed =
        d.closed ||
        (s.closes_at &&
          Date.parse(s.closes_at) <= Date.now() &&
          !(Date.parse(r?.reopened_at) + 604800000 > Date.now()));
      return {
        item,
        route: it?.key === item ? it.href.slice(1) : null,
        title: name(item),
        closed: !!closed,
        waiting: r?.review === 'waiting' || !!queued?.answer,
        done: !!(r?.finished_at || queued?.done || r?.review === 'waiting'),
        prior: r,
      };
    });
    const remaining = steps.filter((t) => !t.done).length;
    const waiting = steps.filter((t) => t.waiting).length;
    const next = focus.available && steps.find((t) => !t.done && !t.closed && t.route);
    if (next) focus.available = false;
    const open = (t) => startAssignment(m, s, t.item, t.route, { title: s.title, cid: d.id, steps });
    return h(
      'section',
      {},
      h('h3', {}, s.title + ' · ' + remaining + ' left' + (waiting ? ' · ' + waiting + ' for review' : '')),
      s.checked && note('Checked in'),
      s.closes_at && note('Due ' + time(s.closes_at)),
      next && button('Next · ' + next.title, () => open(next), 'btn run big cl-priority'),
      sections.map((group) => {
        const tasks = s.tasks.filter((t) => t.startsWith(group.toLowerCase() + '/'));
        if (!tasks.length) return;
        return h(
          'div',
          {},
          h('h4', {}, group),
          tasks.map((t) => {
            const step = steps.find((x) => x.item === t),
              r = step.prior;
            return line(
              h(
                'div',
                {},
                strong(name(t)),
                r?.review === 'revise' && note('Your teacher asked for a revision.'),
              ),
              r?.review === 'waiting'
                ? h('span', { class: 'cl-pending' }, 'Waiting for teacher review')
                : r?.finished_at
                  ? h('span', { class: 'cl-check' }, '✓ Done')
                  : step.done
                    ? 'Waiting to send'
                    : step.closed
                      ? 'Closed'
                      : !step.route
                        ? 'Task unavailable'
                        : step === next
                          ? h('strong', {}, 'Up next')
                          : button(r ? 'Continue' : 'Start', () => open(step), 'btn ghost small'),
            );
          }),
        );
      }),
    );
  });
  return h(
    'section',
    {},
    h('h2', {}, d.title),
    sessions.length
      ? sessions
      : note(
          'No session has opened yet. Check again when your teacher starts one. ',
          button('Refresh sessions', refresh),
        ),
    fold(
      'Class details',
      note('Records expire ' + time(d.expires) + '. ' + m.full_name + ' · ' + m.roll),
      button('Leave class', async () => {
        if (confirm('Leave this class? Your results will be deleted after seven days.')) {
          await rpc('leave', { cid: d.id });
          refresh();
        }
      }),
    ),
  );
}
// The tour uses the same data as the preview and results. No membership or invitations.
function exampleTabs(active) {
  return [
    note('Example class · All names and work are made up.'),
    h(
      'nav',
      { class: 'cl-nav row', 'aria-label': 'Example class' },
      ['Sessions', 'Students', 'Results'].map((label) => {
        const page = label.toLowerCase();
        return h(
          'a',
          {
            href: href(page === 'results' ? 'example' : 'example/' + page),
            'aria-current': active === page ? 'page' : null,
          },
          label,
        );
      }),
    ),
  ];
}
function tour({ display, back, cid }, d) {
  const s = d.sessions[0];
  display(
    back(),
    title(s.title),
    exampleTabs(cid),
    cid === 'sessions'
      ? [
          h('h2', {}, 'Session tasks'),
          s.tasks.map((t, i) =>
            line(
              h('div', {}, note(sections[i]), strong(name(t))),
              h('a', { href: '#' + taskId(t) }, 'Open task'),
            ),
          ),
        ]
      : [
          h('h2', {}, 'Students · ' + d.members.length),
          d.members.map((m) =>
            line(
              h('div', {}, strong(m.full_name), note(m.roll)),
              m.results.filter((r) => r.finished_at).length + ' of ' + s.tasks.length + ' done',
            ),
          ),
        ],
    row(link('View results', 'example', 'btn run')),
  );
}
function example() {
  const tasks = ['read/concepts/topics', 'practise/a1', 'solve/exam-talker'];
  const learners = ['Orbit Finch', 'Rivet Blue', 'Comet Moss', 'Cobalt Kite', 'Echo Pine', 'Marble Ray'];
  const minutes = [8, 15, 27],
    session = { id: 'demo', title: 'Topics and messages', tasks };
  const members = learners.map((full_name, i) => {
    const results = [];
    for (let j = 0; j < 3; j++) {
      const progress = [3, 2.5, 1.5, 3, 0, 2][i];
      if (progress <= j) break;
      const start = Date.UTC(2026, 0, 12, 10, minutes[j] + i);
      results.push({
        session_id: session.id,
        task: tasks[j],
        started_at: new Date(start),
        finished_at: progress >= j + 1 ? new Date(start + 240000 + 1000 * i) : null,
        active_seconds: 204 + i * 8,
        hints: (i + j) % 3,
        tries: 1 + ((i + j) % 2),
        program:
          j === 2
            ? "from std_msgs.msg import String\n\ndef send(publisher):\n    publisher.publish(String(data='hello'))"
            : '',
        commands: j === 2 ? ['colcon build', 'source install/setup.bash'] : [],
      });
    }
    return { id: 'fiction' + i, full_name, state: 'approved', roll: 'R0' + (i + 1), results };
  });
  return { demo: true, sessions: [session], members };
}
