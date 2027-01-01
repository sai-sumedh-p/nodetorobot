// An assignment uses the normal workbench, workers, Files, session and outbox.
import { h, fill } from './dom.js';
import { account } from '../core/account.js';
import { draftKeys } from '../core/class-work.js';
import { workFiles } from '../core/report.js';
import { assignment, instruction } from '../content/exercises/assignment.js';

export async function attempt(root, id, bench) {
  await account.start();
  const trial = id === 'try';
  const saved = JSON.parse(
    sessionStorage.getItem(trial ? 'nodetorobot.preview' : 'nodetorobot.assignment') || 'null',
  );
  if (!account.user || saved?.owner !== account.user.id || (!trial && saved?.data?.item !== 'solve/' + id)) {
    root.append(
      h(
        'div',
        { class: 'wrap classrooms' },
        h('h1', {}, 'Open the assignment from your class'),
        h('p', {}, 'Sign in and choose the task again so the right class receives your work.'),
        h(
          'a',
          { class: 'btn run', href: trial ? '#teach' : '#progress/class' },
          trial ? 'My classes' : 'My class',
        ),
      ),
    );
    return;
  }
  if (!document.querySelector('link[data-classes]'))
    document.head.append(h('link', { rel: 'stylesheet', href: '/css/classes.css', 'data-classes': '' }));
  const q = trial ? JSON.parse(sessionStorage.getItem(saved.key)) : saved.question;
  const def = assignment(q);
  def.py = q.files.some((f) => f.path.endsWith('.py'));
  const manual = q.checks.find((c) => c.kind === 'answer');
  const robot = q.checks.some((c) => c.target === 'robot');
  if (robot) {
    def.ready = (s) => s.background('ros2 launch kit_sim world.launch.py');
    def.views = ['robot', 'files'];
  }
  const [key, legacy] = trial ? [] : draftKeys(saved.owner, saved.data);
  const initial = trial
    ? null
    : JSON.parse(localStorage.getItem(key) ?? localStorage.getItem(legacy) ?? 'null');
  def.storage = {
    load: () => initial,
    save(value) {
      if (trial) return true;
      if (account.user?.id !== saved.owner) return false;
      try {
        if (value) {
          localStorage.setItem(key, JSON.stringify(value));
        } else {
          localStorage.removeItem(legacy + '.words');
          localStorage.removeItem(key);
          localStorage.removeItem(key + '.words');
        }
        localStorage.removeItem(legacy);
        return true;
      } catch {
        return false;
      }
    },
  };
  const goal = def.steps[0].check;
  let banner, answer, submit, original;
  def.mount = (b, L) => {
    const S = b.S,
      back = b.el.querySelector('.back');
    const link = h(
      'a',
      { href: trial ? saved.route : '#progress/class' },
      trial ? 'Edit assignment' : 'My class',
    );
    back.href = link.href;
    back.setAttribute('aria-label', link.textContent);
    back.querySelector('span')?.replaceChildren(link.textContent);
    original = JSON.stringify(workFiles(b.sys.fs));
    banner = h('p', { role: 'status', class: 'own-status' });
    const rows = q.checks.map((c) => h('li', {}, h('strong', {}, 'To do'), h('span', {}, instruction(c))));
    let last = '';
    S.onChecks = (flags) => {
      const stamp = flags.join();
      if (stamp === last) return;
      last = stamp;
      flags.forEach((ok, i) => {
        rows[i].firstChild.textContent = ok
          ? q.checks[i].kind === 'answer'
            ? 'For review'
            : 'Passed'
          : 'To do';
        rows[i].classList.toggle('cl-check', ok);
      });
      const ready = flags.every((ok, i) => ok || q.checks[i].kind === 'answer');
      if (manual) submit.disabled = !ready || !answer.value.trim();
      banner.textContent = flags.filter(Boolean).length + ' of ' + rows.length + ' checks met';
    };
    const handIn = () => {
      if (!answer.value.trim()) return;
      S.shortAnswer = answer.value.trim();
      if (!S.tick()) {
        S.shortAnswer = '';
        return;
      }
      answer.readOnly = true;
      submit.disabled = true;
    };
    if (manual) {
      submit = h(
        'button',
        { type: 'button', class: 'btn run', disabled: true, onclick: handIn },
        trial ? 'Try sending answer' : 'Send answer',
      );
      answer = h('textarea', {
        rows: 5,
        maxLength: 1000,
        'aria-label': 'Your answer',
        oninput: () => {
          last = '';
          if (!trial && account.user?.id === saved.owner)
            try {
              localStorage.setItem(key + '.words', answer.value);
              localStorage.removeItem(legacy + '.words');
            } catch {
              b.storageWarning.hidden = false;
            }
        },
      });
    }
    if (manual && !trial)
      answer.value =
        localStorage.getItem(key + '.words') ??
        localStorage.getItem(legacy + '.words') ??
        saved.previousAnswer ??
        '';
    const trouble = h('p', { role: 'alert', class: 'cl-status', hidden: true });
    const retry = h(
      'button',
      {
        type: 'button',
        class: 'btn',
        hidden: true,
        onclick: () => {
          retry.hidden = true;
          trouble.hidden = true;
          S.tick();
        },
      },
      'Try sending again',
    );
    const initialFiles = q.files.map((f) => h('li', {}, f.path));
    L.append(
      h(
        'section',
        { class: 'own-work' },
        trial && h('div', { class: 'row' }, h('strong', {}, 'Teacher preview'), link),
        h('p', { class: 'cl-question-text' }, q.task),
        robot && h('p', {}, 'The robot starts at (0, 0).'),
        initialFiles.length > 0 && [h('strong', {}, 'Open in Files'), h('ul', {}, initialFiles)],
        h('h2', {}, 'Checks'),
        banner,
        trouble,
        retry,
        h('ul', { class: 'own-checks' }, rows),
        manual && [
          h('label', {}, 'Your answer', answer),
          h(
            'p',
            { class: 'fine' },
            q.checks.length > 1
              ? 'Your teacher will mark this answer. Complete the other checks first.'
              : 'Your teacher will mark this answer.',
          ),
          submit,
        ],
      ),
    );
    def.steps[0].check = (ctx) => {
      if (!goal(ctx) || !retry.hidden) return false;
      if (trial) return true;
      if (!b.queueAssignment) return false;
      b.persist();
      const error = b.queueAssignment(S);
      trouble.hidden = !error;
      trouble.textContent = error;
      retry.hidden = manual || !error;
      if (error && innerWidth <= 900) b.pane('lesson');
      return !error;
    };
    if (!trial && saved.data.done) {
      S.over = true;
      banner.textContent = manual ? 'Answer already handed in.' : 'Already handed in.';
      for (const row of rows) row.firstChild.textContent = 'Submitted';
      if (manual) {
        answer.readOnly = true;
        answer.value = saved.data.answer;
        submit.disabled = true;
      }
    }
  };
  def.complete = (b) => {
    if (trial) {
      const unchanged = JSON.stringify(workFiles(b.sys.fs)) === original;
      const warn = !manual && unchanged && (q.files.length || !b.S.ctx.cmds().length);
      const message = warn
        ? 'These checks already pass with the starting files. Change the files or tighten the checks before sharing.'
        : manual
          ? 'Ready for teacher review. No answer was sent.'
          : 'All checks passed. No result was sent.';
      if (warn) sessionStorage.setItem(saved.key + '.warning', message);
      banner.classList.toggle('cl-status', !!warn);
      banner.textContent = message;
    } else {
      banner.textContent = manual
        ? 'Answer ready for teacher review. Check the bar for delivery.'
        : 'All checks passed.';
    }
    if (innerWidth <= 900) b.pane('lesson');
    banner.scrollIntoView({ block: 'nearest' });
  };
  return bench(root, 'exercise-own', def);
}
