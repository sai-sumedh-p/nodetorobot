// Local outbox, isolated from personal progress. Never send an old revision as a new attempt.
import { account } from './account.js';
import { pathOf } from './routes.js';
import { go } from './go.js';
import { h, toast } from '../ui/dom.js';
import { workFiles } from './report.js';
const scope = () => 'nodetorobot.class.' + account.user?.id + '.';
const slot = 'nodetorobot.assignment';
const storageKey = (x) => scope() + [x.mid, x.sid, x.item, x.expected_revision].join(':');
const read = (k) => JSON.parse(localStorage.getItem(k) || 'null');
export function pending() {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(scope()))
    .map(read)
    .filter(Boolean);
}
export function draftKeys(owner, data) {
  const suffix = [data.mid, data.sid, data.item.slice('solve/'.length)].join('.');
  return ['nodetorobot.draft.' + owner + '.' + suffix, 'nodetorobot.own.' + suffix];
}
let timer, sending;
const schedule = (delay = 800 + Math.random() * 1900) => {
  if (!timer)
    timer = setTimeout(() => {
      timer = null;
      flush();
    }, delay);
};
export function flush() {
  if (sending) return sending;
  const owner = account.user?.id;
  if (!owner) return;
  const batch = pending()
    .filter((r) => !r.error)
    .slice(0, 8);
  if (!batch.length) return;
  const keys = batch.map(storageKey);
  sending = account
    .classroom('submit', { batch })
    .then((status) => {
      if (owner !== account.user?.id) return;
      batch.forEach((r, i) => {
        const k = keys[i];
        if (localStorage.getItem(k) !== JSON.stringify(r)) return;
        if (status[i] === 'saved') {
          localStorage.removeItem(k);
          if (r.done && r.item.startsWith('solve/own-')) {
            for (const draft of draftKeys(owner, r)) {
              localStorage.removeItem(draft + '.words');
              // A teacher may return written work for revision.
              if (!r.answer) localStorage.removeItem(draft);
            }
          }
        } else {
          localStorage.setItem(k, JSON.stringify({ ...r, error: status[i] || 'No confirmation' }));
          toast('Class work not saved. ' + status[i] + '. See Today for your copy.');
        }
      });
      dispatchEvent(new Event('class-sent'));
      if (pending().some((e) => !e.error)) schedule();
    })
    .catch(() => {
      schedule(15000 + Math.random() * 5000);
    })
    .finally(() => {
      sending = null;
    });
  return sending;
}
// A teacher can start a room check while a student is working offline.
export function retryRoom(mid, sid) {
  for (const job of pending()) {
    if (job.mid !== mid || job.sid !== sid || job.error !== 'Room check required') continue;
    delete job.error;
    localStorage.setItem(storageKey(job), JSON.stringify(job));
    schedule();
  }
}
export function forget(entry) {
  localStorage.removeItem(storageKey(entry));
}
addEventListener('online', () => {
  clearTimeout(timer);
  timer = null;
  schedule();
});
export async function startAssignment(m, s, item, route, journey, replace = false) {
  const question = item.startsWith('solve/own-')
    ? await account.classroom('question', { cid: journey.cid, item })
    : null;
  let previousAnswer;
  const prior = m.results.find((r) => r.session_id === s.id && r.task === item);
  const data = {
    mid: m.id,
    sid: s.id,
    item,
    expected_revision: prior?.revision || 0,
    seconds: prior?.active_seconds || 0,
    hints_used: prior?.hints || 0,
    attempts: prior?.tries || 0,
    source_text: '',
    lines: [],
    done: false,
  };
  if (prior && item.startsWith('solve/')) {
    const previous = await account.classroom('inspect', { mid: m.id, sid: s.id, item });
    previousAnswer = previous?.answer;
    if (previous?.program) data.source_text = previous.program;
    if (previous?.commands) data.lines = previous.commands;
  }
  const old = read(storageKey(data));
  if (old && !old.error) Object.assign(data, old);
  if (old?.done || old?.error) throw Error('This attempt is still in Today. Review its status first.');
  data.attempts++;
  localStorage.setItem(storageKey(data), JSON.stringify(data));
  sessionStorage.setItem(
    slot,
    JSON.stringify({ owner: account.user.id, data, route, journey, question, previousAnswer }),
  );
  schedule();
  if (replace) history.replaceState({}, '', pathOf(route));
  go('#' + route);
}
function evidence(data, S) {
  const own = data.item.startsWith('solve/own-');
  const files = Object.entries(workFiles(S.sys.fs, { sizeLimit: !own })).filter(([path]) =>
    /\.(py|cpp|hpp|h|c|msg|srv|action|xml|ya?ml|urdf|xacro|launch|md|txt)$/.test(path),
  );
  const commands = S.ttys
    .flatMap((t) => t.log)
    .filter((e) => e.line)
    .sort((a, b) => a.t - b.t)
    .map((e) => e.line);
  const enc = new TextEncoder();
  const lines = commands.slice(-80);
  const source = files.map(([p, v]) => '# ' + p + '\n' + (typeof v === 'string' ? v : v.d)).join('\n\n');
  const bytes = (x) => enc.encode(x).length;
  const budget = 20000 - bytes(data.answer || '');
  if (own && bytes(source) + 2 > budget)
    return (
      'Your files and answer exceed the 20 kB limit by ' +
      (bytes(source) + 2 - budget) +
      ' bytes. Download large files in Files, then shorten or remove them and try again. Nothing was sent.'
    );
  let shortened = commands.length > 80;
  while (
    lines.length &&
    bytes(JSON.stringify(lines)) > Math.min(6000, Math.max(own ? 2 : 512, budget - bytes(source)))
  ) {
    lines.shift();
    shortened = true;
  }
  const limit = budget - bytes(JSON.stringify(lines));
  let text = source;
  if (bytes(text) > limit) {
    text = new TextDecoder().decode(enc.encode(text).slice(0, limit - 4));
    shortened = true;
  }
  data.source_text = text;
  data.lines = lines;
  if (shortened)
    toast(
      own
        ? 'Only the most recent commands that fit were included. Your full program is included.'
        : 'The hand-in reached its limit. Only part of your program or commands fits. Keep a local copy.',
    );
}
export async function track(route, box) {
  const task = JSON.parse(sessionStorage.getItem(slot) || 'null');
  if (!task) return;
  if (
    task.route !== route &&
    (route.split('/')[0] !== 'sandbox' || route.startsWith('sandbox/own/') || route === 'sandbox/review')
  ) {
    sessionStorage.removeItem(slot);
    return;
  }
  await account.start();
  if (account.user?.id !== task.owner || !box.isConnected) return;
  const bench = box.querySelector('.bench')?.bench;
  if (bench) bench.classTask = true;
  const data = task.data,
    reading = data.item.startsWith('read/');
  const key = storageKey(data);
  let active = Date.now(),
    answered = false,
    used = false,
    ticks = 0;
  const { journey } = task;
  const steps = journey?.steps || [{ item: data.item, title: 'Task', route: task.route }];
  const index = steps.findIndex((x) => x.item === data.item);
  const step = steps[index];
  const next = steps
    .slice(index + 1)
    .concat(steps.slice(0, index))
    .find((x) => !x.done && !x.closed && x.route);
  const back = h('a', { href: '#progress/class' }, 'My class');
  const label = h('span', { role: 'status', class: 'cl-state' });
  const launch = async (event) => {
    const button = event.currentTarget;
    button.closest('dialog')?.close();
    if (button.disabled) return;
    button.disabled = true;
    try {
      if (!data.done && task.route === route) update();
      if (!next) {
        go('#progress/class');
        return;
      }
      step.done = data.done;
      step.prior = {
        task: data.item,
        session_id: data.sid,
        revision: data.expected_revision,
        active_seconds: data.seconds,
        hints: data.hints_used,
        tries: data.attempts,
      };
      await startAssignment(
        { id: data.mid, results: steps.map((x) => x.prior).filter(Boolean) },
        { id: data.sid },
        next.item,
        next.route,
        journey,
        true,
      );
    } catch (e) {
      toast(e.message);
    } finally {
      button.disabled = false;
    }
  };
  const action = () =>
    h(
      'button',
      { type: 'button', class: 'btn run', onclick: launch },
      next ? 'Next · ' + next.title : 'My class',
    );
  const forward = action();
  const banner = h(
    'nav',
    { class: 'cl-tracking', 'aria-label': 'Class task' },
    back,
    h('strong', { title: journey?.title }, journey?.title || 'Class task'),
    h('span', {}, 'Task ' + (index + 1) + ' of ' + steps.length),
    label,
    forward,
  );
  if (!document.querySelector('link[data-classes]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/css/classes.css', 'data-classes': '' }));
  document.getElementById('top').after(banner);
  const resize = () => box.style.setProperty('--task-height', banner.offsetHeight + 'px');
  const observer = new ResizeObserver(resize);
  observer.observe(banner);
  resize();
  const exit = box.querySelector('.back');
  if (exit) {
    exit.setAttribute('href', back.getAttribute('href'));
    exit.setAttribute('aria-label', 'Back to My class');
    exit.querySelector('span')?.replaceChildren('My class');
  }
  let dialogLabel;
  function paint() {
    if (!data.done) {
      forward.textContent = 'Next';
      forward.className = 'btn ghost small';
      return;
    }
    step.done = true;
    if (data.answer) step.waiting = true;
    forward.textContent = next ? 'Next · ' + next.title : 'My class';
    forward.className = 'btn run';
    const outstanding = pending().filter((r) => r.sid === data.sid && r.mid === data.mid);
    const all = steps.every((x) => x.done);
    const status = outstanding.some((x) => x.error)
      ? 'Check My class for a submission problem.'
      : outstanding.length
        ? 'Done · saved on this device'
        : data.answer
          ? 'Sent for teacher review'
          : all && steps.some((x) => x.waiting)
            ? 'Work sent. Waiting for teacher review.'
            : all
              ? 'All done. Your teacher can see it.'
              : 'Done';
    label.textContent = status;
    if (dialogLabel) dialogLabel.textContent = status;
  }
  if (bench)
    bench.classFinish = () => {
      dialogLabel = h('strong', { role: 'status' }, label.textContent);
      return h('div', { class: 'cl-finish' }, dialogLabel, action());
    };
  addEventListener('class-sent', paint);
  paint();
  const cleanup = () => {
    removeEventListener('class-sent', paint);
    observer.disconnect();
    banner.remove();
    if (bench) {
      bench.classFinish = null;
      bench.queueAssignment = null;
    }
    const current = JSON.parse(sessionStorage.getItem(slot) || 'null');
    if (
      current?.route === task.route &&
      location.pathname !== pathOf('sandbox') &&
      pathOf(task.route) !== location.pathname + location.hash
    )
      sessionStorage.removeItem(slot);
  };
  if (task.route !== route) {
    label.textContent = 'Simulator';
    banner.insertBefore(h('a', { href: '#' + task.route }, 'Resume task'), forward);
    return cleanup;
  }
  // A custom exercise must still be editable if its final hand-in cannot be stored.
  // Commit the tab snapshot first. Only the durable outbox can trigger a network send.
  if (bench && data.item.startsWith('solve/own-'))
    bench.queueAssignment = (S) => {
      if (account.user?.id !== task.owner || S !== bench.S || data.done)
        return 'Reopen this task from My class.';
      const result = { ...data, done: true };
      if (S.shortAnswer) result.answer = S.shortAnswer;
      const tooLarge = evidence(result, S);
      if (tooLarge) return tooLarge;
      try {
        const current = read(key);
        const previous = sessionStorage.getItem(slot);
        const snapshot = JSON.parse(previous);
        if (
          current?.error ||
          current?.done ||
          snapshot?.owner !== task.owner ||
          storageKey(snapshot.data) !== key
        )
          return 'This attempt changed. Check My class before sending again.';
        sessionStorage.setItem(slot, JSON.stringify({ ...task, data: result }));
        try {
          localStorage.setItem(key, JSON.stringify(result));
        } catch (error) {
          sessionStorage.setItem(slot, previous);
          throw error;
        }
      } catch {
        return 'Could not save your hand-in. Keep this page open, free browser space and try again.';
      }
      Object.assign(data, result);
      schedule();
      paint();
      return '';
    };
  function update() {
    if (account.user?.id !== task.owner) return;
    const current = read(key);
    if (current?.error) {
      label.textContent = current.error;
      return;
    }
    if (current?.done && !data.done) return;
    try {
      localStorage.setItem(key, JSON.stringify(data));
      if (JSON.parse(sessionStorage.getItem(slot) || 'null')?.route === route)
        sessionStorage.setItem(slot, JSON.stringify(task));
      schedule();
    } catch {
      toast('Browser storage is full. Keep this page open and save your work to a file.');
      return;
    }
    if (data.done) {
      paint();
      return;
    }
    label.textContent =
      route === 'sandbox'
        ? 'Start a ROS node'
        : reading
          ? 'Read for ' +
            Math.max(0, 30 - data.seconds) +
            ' more seconds' +
            (answered ? '' : ' and answer the question below')
          : 'In progress';
  }
  const activity = () => {
    used = true;
    active = Date.now();
  };
  const change = (e) => {
    if (data.done || task.owner !== account.user?.id) return;
    const { kind, S } = e.detail;
    if (S && S !== bench?.S) return;
    if (kind === 'hint') data.hints_used++;
    if (kind === 'retry') data.attempts++;
    if (kind === 'answer') answered = true;
    if (kind === 'finish' || (reading && answered && data.seconds >= 30)) {
      data.done = true;
      if (S?.shortAnswer) data.answer = S.shortAnswer;
      if (data.item.startsWith('solve/') && S) evidence(data, S);
    }
    update();
  };
  const events = ['pointerdown', 'keydown', 'scroll'];
  events.forEach((k) => document.addEventListener(k, activity, true));
  addEventListener('class-task', change);
  const tick = setInterval(() => {
    if (data.done || document.hidden || Date.now() - active > 60000 || task.owner !== account.user?.id)
      return;
    if (reading && !used) return;
    data.seconds++;
    if (route === 'sandbox' && bench?.sys.graph.nodes.size) {
      data.done = true;
      update();
      return;
    }
    if (reading && answered && data.seconds >= 30) {
      data.done = true;
      update();
    } else if (++ticks % 15 === 0) update();
    else if (reading)
      label.textContent =
        'Read for ' +
        Math.max(0, 30 - data.seconds) +
        ' more seconds' +
        (answered ? '' : ' and answer the question below');
  }, 1000);
  const save = () => {
    if (!data.done) update();
  };
  addEventListener('pagehide', save);
  if (!data.done) update();
  else paint();
  return () => {
    clearInterval(tick);
    save();
    removeEventListener('pagehide', save);
    removeEventListener('class-task', change);
    events.forEach((k) => document.removeEventListener(k, activity, true));
    cleanup();
  };
}
