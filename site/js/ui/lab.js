import { prepareLab } from '../core/lab-setup.js';
import { connectTerminal } from './view-help.js';
// A live demo inside a page: a small simulated computer with a view, one or
// more terminals, and a list of things to try.
import { h, icon, inline, md, paint } from './dom.js';
import { createMachine } from '../engine/index.js';
import '../sim/index.js';
import { PyClient } from '../py/client.js';
import { CppClient } from '../cpp/client.js';
import { runtimeLabel } from '../core/download.js';
import { cplusplus, python } from '../core/links.js';
import { drive, watch } from '../core/drive.js';
import { available, inlineWindows, simulatorButton } from './terminal-actions.js';
import { mountTerminal } from './terminal.js';
import { FramesView, Graph, LogView, PlotView, RobotView } from './views.js';

const VIEWS = {
  robot: ['Robot', RobotView],
  graph: ['Graph', Graph],
  frames: ['Frames', FramesView],
  plot: ['Plot', PlotView],
  log: ['Log', LogView],
};

export class LiveLab {
  constructor(spec, files = []) {
    this.spec = spec;
    this.files = files;
    this.terms = [];
    this.views = [];
    this.n = Math.max(1, ...spec.tries.map((t) => t.t), ...files.map((f) => f.run?.t || 1));
    const names = spec.lab.filter((v) => VIEWS[v]);
    this.state = h('span', { class: 'py-chip', role: 'status', hidden: true });
    this.panes = h(
      'div',
      { class: 'view-panes', 'data-n': Math.min(2, names.length) },
      names.map((v) => {
        const el = h('div', { class: `view v-${v}`, role: 'region', 'aria-label': VIEWS[v][0] });
        connectTerminal(el, () => {
          if (this.terms[this.active]) {
            this.pick(this.active);
            this.boxes.scrollIntoView({ block: 'nearest' });
          }
        });
        this.views.push({ name: v, el });
        return el;
      }),
    );
    this.panes.hidden = !names.length;
    this.tabs = h('div', { class: 'strip dark', role: 'toolbar', 'aria-label': 'Terminals' });
    this.boxes = h('div', { class: 'lab-terms' });
    const restart = h(
      'button',
      { type: 'button', class: 'mini', onclick: () => this.restart() },
      icon('reset', 16),
      'Start again',
    );
    this.steps = h(
      'ol',
      { class: 'lab-steps' },
      spec.tries.map((t) => {
        const li = h(
          'li',
          {},
          h('div', { class: 'prose', html: md(t.md) }),
          h(
            'div',
            { class: 'cmd' },
            this.n > 1 && h('span', { class: 'cmd-t' }, `Terminal ${t.t}`),
            h('code', { html: paint('sh', t.c) }),
            spec.freshRun
              ? restart
              : h(
                  'button',
                  {
                    type: 'button',
                    class: 'mini go',
                    onclick: () => {
                      li.classList.add('did');
                      this.run(t.t, t.c);
                    },
                  },
                  icon('play', 14),
                  'Run',
                ),
          ),
        );
        return li;
      }),
    );
    this.el = h(
      'section',
      {
        class: `lab${['', '', ' two'][names.length] ?? ''}${names.length ? '' : ' no-view'}`,
        'aria-label': 'Live demo',
      },
      h(
        'header',
        { class: 'lab-head' },
        h('h2', {}, 'Try it here'),
        h('p', {
          html: inline(
            spec.intro || 'This is a complete simulated computer. Press Run, or type anything you like.',
          ),
        }),
        this.state,
        simulatorButton(
          async () => {
            await this.open();
            return this.terms.map((t) => t.tty);
          },
          () => this.background,
        ),
        !spec.freshRun && restart,
      ),
      h(
        'div',
        { class: 'lab-main' },
        this.steps,
        h('div', { class: 'lab-right' }, this.panes, h('div', { class: 'term-zone' }, this.tabs, this.boxes)),
      ),
    );
  }

  // Starts when the demo comes near the screen, so pages stay light.
  mount() {
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          io.disconnect();
          this.open();
        }
      },
      { rootMargin: '350px' },
    );
    io.observe(this.el);
    this.io = io;
    return this;
  }
  open() {
    return (this.opening ??= this.start());
  }

  async start() {
    this.background = [];
    const sys = (this.sys = createMachine());
    sys.py = new PyClient(sys, python);
    sys.cpp = new CppClient(sys, cplusplus);
    const labels = new Map();
    for (const [name, link] of [
      ['Python', python],
      ['C++', cplusplus],
    ]) {
      link.onState = (s, x, bytes) => {
        labels.set(name, runtimeLabel(name, s, bytes));
        const text = [...labels.values()].filter(Boolean).join(' · ');
        this.state.hidden = !text;
        this.state.textContent = text;
      };
      link.onState(link.state, 0, link.bytes);
    }
    for (const f of this.files)
      for (const c of f.code)
        if (c.file.startsWith('~/')) sys.fs.put(c.file.replace('~', sys.fs.home), c.text, { sys: false });
    for (const v of this.views) {
      v.el.replaceChildren();
      v.el.className = `view v-${v.name}`;
      v.view = new VIEWS[v.name][1](v.el, sys, v.name === 'robot' ? this.spec.stage || {} : {});
    }
    this.boxes.replaceChildren();
    this.terms = [];
    for (let i = 0; i < this.n; i++) {
      const tty = sys.newTty({ cols: 80, rows: 12 });
      const el = h('div', { class: `term${i ? '' : ' on'}` });
      const host = h('div', { class: 'term-host' });
      el.append(host);
      this.boxes.append(el);
      this.terms.push({ tty, el, host });
      await tty.boot();
    }
    this.active = 0;
    this.draw();
    try {
      const background = await prepareLab(sys, this.spec.bg);
      if (this.sys === sys) this.background = background;
    } catch (error) {
      if (this.sys === sys) {
        this.state.textContent = error.message;
        this.state.hidden = false;
      }
      return;
    }
    if (this.sys !== sys) return;
    this.tools = inlineWindows(sys, this.panes, {
      existing: (name) => this.views.some((v) => v.name === name && !v.el.hidden),
      visible: (on) => {
        this.panes.hidden = !on && !this.views.length;
        this.el.classList.toggle('no-view', this.panes.hidden);
      },
    });
    const d = drive(sys, {
      onFrame: (dt) => {
        for (const v of this.views) v.view.frame?.(dt);
        this.tools.frame(dt);
        this.draw();
      },
    });
    this.unwatch = watch(this.el, d);
    if (this.spec.autoRun) this.terms[0].tty.submit(this.spec.tries[0].c);
    for (const t of this.terms)
      mountTerminal(t.host, t.tty, {
        size: innerWidth < 500 ? 12.5 : 13.5,
        label: 'Terminal of the demo',
      }).then((ui) => {
        if (this.sys === sys) t.ui = ui;
        else ui.dispose();
      });
  }
  stop() {
    this.io?.disconnect();
    this.unwatch?.();
    this.tools?.destroy();
    for (const t of this.terms) t.ui?.dispose();
    for (const v of this.views) v.view?.destroy?.();
    if (this.sys) {
      this.sys.py?.dispose?.();
      this.sys.cpp?.dispose?.();
      python.onState = null;
      cplusplus.onState = null;
    }
    this.sys = null;
  }
  async restart() {
    this.stop();
    for (const li of this.steps.children) li.classList.remove('did');
    this.opening = this.start();
    await this.opening;
  }

  title(t) {
    if (!t.busy) return 'ready';
    const w = t.title.split(/\s+/);
    return (
      w[0] === 'ros2'
        ? w[1] === 'run'
          ? w[3]
          : w[1] === 'launch'
            ? w.at(2)?.split('/').pop()
            : `${w[1]} ${w[2] || ''}`
        : w.find((x, i) => i && x.endsWith('.py')) || w[0]
    )
      .split('/')
      .pop();
  }
  draw() {
    const key = this.terms.map(({ tty }) => this.title(tty) + tty.busy).join('|') + this.active;
    if (key === this.key && this.tabs.children.length) return;
    this.key = key;
    this.tabs.replaceChildren(
      ...this.terms.map(({ tty }, i) =>
        h(
          'span',
          { class: 'term-tab' },
          h(
            'button',
            {
              type: 'button',
              class: 'tab',
              'aria-pressed': String(i === this.active),
              onclick: () => this.pick(i),
            },
            h('i', { class: tty.busy ? 'busy' : '' }),
            `${i + 1}`,
            h('span', {}, this.title(tty)),
          ),
        ),
      ),
    );
  }
  pick(i, focus = true) {
    this.active = i;
    this.terms.forEach((t, k) => t.el.classList.toggle('on', k === i));
    this.terms[i].ui?.refit();
    if (focus) this.terms[i].ui?.term.focus({ preventScroll: true });
    this.key = '';
    this.draw();
  }

  async another() {
    const sys = this.sys;
    const tty = sys.newTty({ cols: 80, rows: 12 });
    await tty.boot();
    if (sys !== this.sys) return;
    const host = h('div', { class: 'term-host' });
    const el = h('div', { class: 'term' }, host);
    this.boxes.append(el);
    const item = { tty, host, el };
    this.terms.push(item);
    this.pick(this.terms.length - 1, false);
    item.ui = await mountTerminal(host, tty, { size: 13.5, label: 'Terminal of the demo' });
    if (sys !== this.sys) {
      item.ui.dispose();
      return;
    }
    this.pick(this.terms.length - 1);
    return tty;
  }
  async run(n, cmd) {
    await this.open();
    const { sys } = this;
    const right = this.el.querySelector('.lab-right');
    const r = right.getBoundingClientRect();
    if (r.top < 60 || r.bottom > innerHeight + 60)
      right.scrollIntoView({
        block: 'nearest',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    this.pick(n - 1);
    const tty = await available(this.terms[n - 1].tty, cmd, () => this.another());
    if (tty && this.sys === sys && !tty.busy) tty.submit(cmd);
  }
}
