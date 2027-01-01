// The left side of the workbench in a challenge: rules, medals, the official
// run and its result, hints, one solution, and what it was all about.
import { h, icon, inline, md, sound } from './dom.js';
import { MEDALS, Trial, better, show } from '../core/trial.js';
import { store } from '../core/store.js';
import { medal } from './medal.js';
import { workFiles } from '../core/report.js';

const NAMES = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };
const goal = (d, m) => `${show(d, d[m])} or ${d.less ? 'less' : 'more'}`;

export class TrialPane {
  constructor(bench) {
    this.b = bench;
    this.d = bench.def;
    this.id = this.d.id;
    this.T = new Trial(bench.S, this.d, this.d.judge);
    this.T.on('state', () => this.state());
    this.T.on('result', (r) => this.result(r));
  }
  get best() {
    return store.data.best[this.id] || null;
  }

  render(L) {
    const { d } = this;
    this.inputs = this.T.run.map((x) =>
      h('input', {
        type: 'text',
        value: x.c,
        spellcheck: 'false',
        autocapitalize: 'off',
        autocomplete: 'off',
        'aria-label': `Command in terminal ${x.t}`,
        onchange: (e) => {
          x.c = e.target.value.trim() || x.c;
          e.target.value = x.c;
        },
      }),
    );
    this.medals = h('ul', { class: 'medals', 'aria-label': 'Medals' });
    this.go = h('button', { type: 'button', class: 'btn big run', onclick: () => this.toggle() });
    this.live = h('p', { class: 'run-live' });
    this.res = h('div', { class: 'run-res', role: 'status' });
    this.after = h('div', {});
    this.box = h(
      'section',
      { class: 'run-box', 'aria-label': 'The official run' },
      h(
        'div',
        { class: 'run-cmds' },
        this.T.run.map((x, i) => h('label', {}, h('span', {}, `Terminal ${x.t}`), this.inputs[i])),
      ),
      this.go,
      this.live,
      this.res,
    );
    L.append(h('div', { class: 'prose', html: md(d.rules) }), this.medals, this.box, this.help(), this.after);
    this.draw();
    this.state();
    if (this.best?.medal) this.reveal();
  }
  draw() {
    const { d, best } = this;
    this.medals.replaceChildren(
      ...MEDALS.map((m) => {
        const have = best?.medal && MEDALS.indexOf(best.medal) <= MEDALS.indexOf(m);
        return h(
          'li',
          { class: have ? 'have' : '' },
          medal(m, 30),
          h('b', {}, NAMES[m]),
          h('span', {}, goal(d, m)),
        );
      }),
      h(
        'li',
        { class: 'best' },
        best
          ? h('span', {}, 'Your best: ', h('b', {}, show(d, best.score)))
          : h('span', {}, 'Choose Start the run to get your first result.'),
      ),
    );
  }
  state() {
    const on = this.T.state !== 'idle';
    this.go.replaceChildren(
      icon(on ? 'stop' : 'play', 18),
      on ? 'Stop the run' : this.T.n ? 'Run again' : 'Start the run',
    );
    this.go.classList.toggle('ghost', on);
    for (const i of this.inputs) i.disabled = on;
    this.box.classList.toggle('on', on);
    if (on) {
      this.res.replaceChildren();
      this.b.pane?.(innerWidth <= 900 ? 'views' : 'lesson');
    }
    this.tick();
  }
  tick() {
    const t =
      this.T.state === 'idle'
        ? this.T.last
          ? ''
          : 'The referee sets the scene, starts your program in the terminal, and measures.'
        : this.T.live;
    if (this.live.textContent !== t) this.live.textContent = t;
  }
  toggle() {
    if (this.T.state !== 'idle') {
      this.T.cancel();
      return;
    }
    if (this.b.sys.sched.paused) this.b.playBtn.click();
    this.b.views.get('files')?.view.save?.();
    this.T.start();
  }

  result(r) {
    this.b.classEvent(r.medal ? 'finish' : 'retry');
    const { d } = this;
    if (r.fail) {
      this.res.replaceChildren(h('p', { class: 'run-fail' }, r.fail));
      if (r.fail !== 'You stopped the run.') sound('no', store.data.set.sound);
      return;
    }
    const old = this.best;
    const gain = store.trial(this.id, r.score, r.medal, d.less);
    const record = !old || better(d, r.score, old.score);
    if (r.medal && (gain || record || !store.data.proof[this.id]))
      store.proof(this.id, {
        score: r.score,
        medal: r.medal,
        seed: r.seed,
        at: new Date().toISOString().slice(0, 10),
        run: this.T.run.map((x) => ({ t: x.t, c: x.c })),
        files: workFiles(this.b.sys.fs),
      });
    const next = MEDALS[(r.medal ? MEDALS.indexOf(r.medal) : 3) - 1];
    sound(r.medal ? 'snap' : 'tick', store.data.set.sound);
    this.draw();
    this.res.replaceChildren(
      ...[
        h(
          'div',
          { class: 'run-score' },
          medal(r.medal, 58),
          h(
            'div',
            {},
            h('strong', {}, show(d, r.score)),
            h(
              'span',
              {},
              `${r.medal ? NAMES[r.medal] : 'No medal yet'}${record && old ? '. Your best so far!' : ''}${gain ? ` +${gain} XP` : ''}`,
            ),
          ),
        ),
        h(
          'dl',
          {},
          (r.lines || []).map(([a, b]) => h('div', {}, h('dt', {}, a), h('dd', {}, b))),
        ),
        next && h('p', {}, `${NAMES[next]} needs ${goal(d, next)}.`),
        this.T.n === 1 &&
          h(
            'p',
            { class: 'fine' },
            'The run is over, so the referee has stopped your program with Ctrl+C. That is the message in the terminal.',
          ),
      ].filter(Boolean),
    );
    if (r.medal) this.reveal();
  }

  help() {
    const { d } = this;
    let n = 0;
    const out = h('div', { class: 'help-out', 'aria-live': 'polite' });
    const hint = h(
      'button',
      {
        type: 'button',
        class: 'mini',
        onclick: () => {
          this.b.classEvent('hint');
          if (n < d.hints.length) out.append(h('p', { class: 'hint', html: inline(d.hints[n++]) }));
          hint.lastChild.textContent = n < d.hints.length ? 'Another hint' : 'No more hints';
          hint.disabled = n >= d.hints.length;
        },
      },
      icon('bulb', 17),
      h('span', {}, 'Hint'),
    );
    const sol = h(
      'button',
      {
        type: 'button',
        class: 'mini',
        onclick: () => {
          this.b.classEvent('hint');
          sol.remove();
          out.append(
            h('p', {}, 'One way to do it. It wins gold, but it is not the best there is.'),
            ...d.solution.map((f) => this.b.file(f)),
          );
          this.reveal();
        },
      },
      icon('eye', 17),
      'Show one solution',
    );
    return h('div', { class: 'help' }, h('div', { class: 'help-row' }, hint, sol), out);
  }
  reveal() {
    if (this.after.childElementCount || !this.d.after) return;
    this.after.append(h('div', { class: 'prose', html: `<h2>What this was about</h2>${md(this.d.after)}` }));
  }
}
