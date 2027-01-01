// Steps through a Python file line by line and shows every variable.
import { h, icon, paint, fill } from './dom.js';
import { basename } from '../engine/vfs.js';

export class StepView {
  constructor(el, sys, { path, openFiles }) {
    this.filesButton = h('button', { type: 'button', class: 'mini', onclick: openFiles }, 'Open Files');
    this.el = el;
    this.sys = sys;
    this.path = path;
    this.at = 0;
    this.data = null;
    this.cur = null;
    this.off = sys.fs.onChange((p) => {
      if (this.cur && p.endsWith('.py')) this.old = performance.now();
    });
    const b = (label, ic, on) =>
      h(
        'button',
        { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: on },
        icon(ic, 19),
      );
    this.playBtn = b('Play', 'play', () => this.play());
    this.range = h('input', {
      type: 'range',
      min: 0,
      max: 0,
      value: 0,
      'aria-label': 'Step',
      oninput: () => {
        this.stop();
        this.go(Number(this.range.value));
      },
    });
    this.label = h('span', { class: 'st-n', role: 'status' });
    this.code = h('div', { class: 'st-code', tabindex: 0 });
    this.vars = h('div', { class: 'st-vars' });
    this.out = h('pre', { class: 'st-out', 'aria-label': 'Printed so far' });
    this.name = h('b', {});
    this.msg = h('p', { class: 'st-msg', hidden: true });
    el.classList.add('steps-view');
    el.append(
      h(
        'div',
        { class: 'st-bar' },
        this.name,
        b('To the first step', 'reset', () => {
          this.stop();
          this.go(0);
        }),
        b('One step back', 'left', () => {
          this.stop();
          this.go(this.at - 1);
        }),
        this.playBtn,
        b('One step on', 'right', () => {
          this.stop();
          this.go(this.at + 1);
        }),
        this.range,
        this.label,
      ),
      this.msg,
      h(
        'div',
        { class: 'st-main' },
        this.code,
        h(
          'div',
          { class: 'st-side' },
          h('h3', {}, 'Variables now'),
          this.vars,
          h('h3', {}, 'Printed so far'),
          this.out,
        ),
      ),
    );
    el.addEventListener('keydown', (e) => {
      const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (d && e.target !== this.range) {
        e.preventDefault();
        this.stop();
        this.go(this.at + d);
      }
    });
  }
  // Loads the file that is open in the editor, and again after a change.
  frame() {
    const p = this.path();
    if (!p?.endsWith('.py')) {
      if (!this.cur && this.msg.hidden) {
        this.say('Choose a Python file to step through it line by line. ');
        this.msg.append(this.filesButton);
      }
      return;
    }
    if (p !== this.cur || (this.old && performance.now() - this.old > 700)) {
      this.old = 0;
      this.cur = p;
      this.load(p);
    }
  }
  say(t) {
    this.msg.hidden = !t;
    this.msg.textContent = t || '';
  }
  async load(p) {
    const my = (this.my = (this.my || 0) + 1);
    this.name.textContent = basename(p);
    if (!this.data) this.say('Python is getting ready…');
    const r = await this.sys.py
      .trace(p, this.sys.fs)
      .catch((e) => ({ error: e.message, steps: [], texts: {} }));
    if (my !== this.my || this.dead) return;
    this.data = r;
    const text = this.sys.fs.isFile(p) ? this.sys.fs.read(p) : '';
    r.texts[p] ??= text;
    this.shown = null;
    if (!r.steps.length) {
      this.say(
        r.error?.trim()
          ? r.error.trim() + ' Check the code in Files and save your changes to try again. '
          : 'This file has no steps yet. Add a line such as print(42) in Files. ',
      );
      this.msg.append(this.filesButton);
      this.draw(p, 0);
      this.vars.replaceChildren();
      this.out.textContent = '';
      this.range.max = 0;
      this.label.textContent = '';
      return;
    }
    this.say('');
    this.range.max = r.steps.length - 1;
    this.go(0);
  }
  play() {
    if (this.timer) {
      this.stop();
      return;
    }
    if (!this.data?.steps.length) return;
    if (this.at >= this.data.steps.length - 1) this.go(0);
    this.playBtn.replaceChildren(icon('pause', 19));
    this.timer = setInterval(() => {
      if (this.at >= this.data.steps.length - 1) this.stop();
      else this.go(this.at + 1);
    }, 520);
  }
  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.playBtn.replaceChildren(icon('play', 19));
  }
  draw(file, line) {
    if (this.shown !== file) {
      this.shown = file;
      this.name.textContent = basename(file);
      this.code.replaceChildren(
        ...paint('py', this.data.texts[file] || '')
          .split('\n')
          .map((l, i) => h('div', {}, h('i', {}, String(i + 1)), h('span', { html: l || ' ' }))),
      );
    }
    this.code.querySelector('.on')?.classList.remove('on');
    const row = this.code.children[line - 1];
    if (row) {
      row.classList.add('on');
      const a = row.offsetTop;
      const { scrollTop, clientHeight } = this.code;
      if (a < scrollTop + 20 || a > scrollTop + clientHeight - 50) this.code.scrollTop = a - clientHeight / 2;
    }
  }
  go(i) {
    const { steps, out, error } = this.data || {};
    if (!steps?.length) return;
    this.at = Math.max(0, Math.min(steps.length - 1, i));
    const s = steps[this.at];
    const was = steps[this.at - 1];
    this.range.value = this.at;
    this.label.textContent = `Step ${this.at + 1} of ${steps.length}`;
    this.draw(s.file, s.line);
    const last = this.at === steps.length - 1;
    const rows = Object.entries(s.vars);
    const same = was && was.func === s.func && was.file === s.file;
    fill(
      this.vars,
      s.func ? h('p', { class: 'st-in' }, 'inside ', h('code', {}, `${s.func}()`)) : null,
      rows.length
        ? h(
            'dl',
            {},
            rows.map(([k, v]) =>
              h('div', { class: same && was.vars[k] !== v ? 'new' : '' }, h('dt', {}, k), h('dd', {}, v)),
            ),
          )
        : h('p', { class: 'nil' }, 'none yet'),
      s.back != null ? h('p', { class: 'st-back' }, 'returns ', h('code', {}, s.back)) : null,
    );
    for (const k of [...this.vars.childNodes]) if (k.nodeType === 3) k.remove();
    this.out.textContent = out.slice(0, last ? undefined : s.out) || ' ';
    this.say(last && error ? error.trim().split('\n').at(-1) : '');
  }
  destroy() {
    this.dead = true;
    this.stop();
    this.off();
  }
}
