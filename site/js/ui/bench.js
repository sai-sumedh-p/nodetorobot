import { connectTerminal } from './view-help.js';
// The workbench: lesson on one side, robot, graph, code and terminals on the other.
import { clearSearch, $, copy, h, icon, inline, md, paint, sound, toast, fill } from './dom.js';
import { createMachine } from '../engine/index.js';
import '../sim/index.js';
import { PyClient } from '../py/client.js';
import { CppClient } from '../cpp/client.js';
import { runtimeLabel } from '../core/download.js';
import { cplusplus as cpp, python as link } from '../core/links.js';
import { handoff } from '../core/notes.js';
import { Session } from '../core/session.js';
import { drive } from '../core/drive.js';
import { store } from '../core/store.js';
import { divide, separator, enlarge } from './panes.js';
import { available, windows, simulatorButton, receiveDemo } from './terminal-actions.js';
import { mountTerminal } from './terminal.js';
import { FramesView, Graph, LogView, PlotView, RobotView } from './views.js';
import { diagnostic, quoted, runFile } from '../core/file-run.js';
import { sheet as fileSheet, button as fileButton } from './file-actions.js';
import { Files } from './editor.js';
import { StepView } from './stepview.js';
import { GitView, ProcView } from './sysviews.js';
import { SIM_FAQ } from '../content/simfaq.js';
import { ALL_IDS, TRACKS, partName, trackOf, skin } from '../content/tracks.js';
import { code, goalOf, minutesOf, nickOf, titleOf } from '../content/levels.js';
import { level } from '../content/index.js';
import { anyQuestion } from '../content/exerciselist.js';
import { decodeAll } from '../content/errors.js';
import { explain } from '../content/why.js';
import { foldersOf, short, strayed } from '../core/folders.js';
import { TrialPane } from './trialpane.js';
import { sheet, table } from './worksheet.js';
import { CONCEPTS, conceptsOf } from '../content/concepts.js';
import { go } from '../core/go.js';
import { pathOf } from '../core/routes.js';
import { dare } from './today.js';

const VIEWS = {
  robot: ['Robot', 'robot'],
  graph: ['Graph', 'graph'],
  frames: ['Frames', 'frames'],
  plot: ['Plot', 'plot'],
  log: ['Log', 'log'],
  files: ['Files', 'folder'],
  procs: ['Programs', 'bars'],
  git: ['History', 'branch'],
  steps: ['Step by step', 'play'],
};
const MORE = { procs: ProcView, git: GitView, steps: StepView };
const ROS = ['robot', 'graph', 'plot', 'log', 'files', 'frames'];
const TABS = {
  l: ['files'],
  p: ['files', 'steps'],
  a: ['robot', 'graph'],
  b: ['robot', 'graph', 'plot', 'log'],
  c: ['robot', 'graph', 'plot', 'log', 'files'],
  x: ['files', 'graph', 'log'],
};
const tabsFor = (id) => [...((/^[a-z]\d$/.test(id) && TABS[id[0]]) || ROS)];
const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

export async function bench(root, id, given, rest = '') {
  const mode =
    id === 'sandbox'
      ? 'sandbox'
      : id.startsWith('drill')
        ? 'drill'
        : id.startsWith('challenge-')
          ? 'challenge'
          : id.startsWith('exam-')
            ? 'exam'
            : id.startsWith('exercise-')
              ? 'exercise'
              : 'level';
  const def =
    given ||
    (mode === 'level'
      ? await level(id)
      : mode === 'sandbox'
        ? await sandbox(rest)
        : mode === 'challenge'
          ? await (await import('../content/challenges.js')).challenge(id.slice(10))
          : mode === 'exam'
            ? await (await import('../content/exam.js')).examTask(id.slice(5))
            : mode === 'exercise'
              ? (await import('../content/exercises/index.js')).exercise(id.slice(9))
              : await (await import('../content/drills.js')).drill(id.slice(6)));
  const B = new Bench(root, id, mode, def);
  await B.open();
  return () => B.close();
}

/** The computer without a task. It may come with a node that somebody has made on the page "Write". */
async function sandbox(rest) {
  const def = (await import('../content/sandbox.js')).default;
  const [what, packed, way, where] = rest.split('/');
  if (what === 'blocks') return fromBlocks(def, packed, way, where === 'gazebo');
  if (what !== 'make') return def;
  const [{ unpackSpec }, { define, make }] = await Promise.all([
    import('../core/nodespec.js'),
    import('../content/nodemaker.js'),
  ]);
  const spec = unpackSpec(packed);
  if (!spec) return def;
  for (const o of spec.own) define(o.type, o.text);
  const made = make(spec);
  if (made.problems.length) return def;
  return {
    ...def,
    made,
    back: `#write/${packed}`,
    title: `Your node: ${made.node}`,
    goal: 'Go from step to step, or let all of them run, and read the explanations afterwards. Then change the program in Files.',
    views: ['files', 'graph'],
    cpp: made.lang === 'cpp',
  };
}

/** The same with a program from the block editor. */
async function fromBlocks(def, packed, way, gazebo) {
  const [{ check, clean }, { madeOf }, { unpack }] = await Promise.all([
    import('../labs/blocks.js'),
    import('../labs/blockswork.js'),
    import('../core/pack.js'),
  ]);
  const flow = clean(unpack(packed));
  const { chain } = flow ? check(flow) : {};
  if (!chain) return def;
  return {
    ...def,
    made: madeOf(chain, way, { floor: flow.floor, gazebo }),
    back: `#tools/blocks/${packed}`,
    title: 'Your blocks as a program',
    goal: 'Let all steps run, or go from one to the next. Then the robot does what your blocks say, and you can change the program in Files.',
    terms: 3,
    views: ['robot', 'graph'],
    cpp: way === 'cpp',
  };
}

/** The exercise that fits, for the levels after which one can be solved. */
const EXERCISE_AFTER = { a6: 'inspect', c3: 'decide', c4: 'repair', c5: 'report', c7: 'three', e6: 'hard' };
const AFTER_WORDS = { inspect: 'Examine a running robot', repair: 'Repair somebody’s program' };
/** Does this command go on until somebody stops it? */
const stays = (c) =>
  !/\btimeout\b|--once\b|\s-(1|t \d+)\b/.test(c) &&
  /\bros2 (run|launch|bag (record|play)|topic (echo|hz|bw|delay|pub)|component standalone)\b|\b(python3?|rviz2|rqt\w*|top|less|nano|vim?|ssh|sleep|watch)\b|\b(tail|journalctl)\b.* -f|(^|&& *)\.\//.test(
    c,
  );

/**
 * The fix of a broken robot as somebody does it by hand: also what to stop first, and which key to press.
 * Without that, the command waits in front of a terminal that is busy.
 */
function order(seq) {
  const out = [];
  const say = (why) => out.at(-1)?.why !== why && out.push({ only: true, why });
  for (const x of seq) {
    if (x.c || x.put || x.add) out.push(x);
    else if (x.stop) say(`Stop the program in terminal ${x.stop}: click into it and press \`Ctrl+C\`.`);
    else if (x.keys?.every((k) => /^[a-z,.]$/i.test(k)))
      say(
        `Then press ${[...new Set(x.keys)].map((k) => `\`${k}\``).join(' and ')} in terminal ${x.t} a few times.`,
      );
  }
  return out;
}

class Bench {
  constructor(root, id, mode, def) {
    this.root = root;
    this.id = id;
    this.mode = mode;
    this.def = def;
    this.views = new Map();
    this.shown = [];
    this.terms = new Map();
    this.turns = new Map(); // what waits for a terminal, in the order in which it was pressed
    this.pressed = []; // builds and programs that were pressed and are not typed yet: { t, done }
    this.boss = mode === 'drill' || !!def.boss;
    /** A program to write, from an empty file: for a lab exam, or as an exercise. */
    this.task = mode === 'exam' || mode === 'exercise';
    const r =
      mode === 'level'
        ? trackOf(id)
        : TRACKS.find(
            (x) => x.id === ({ drill: 'b', challenge: 'm', exam: 'c', exercise: 'c' }[mode] || 'a'),
          );
    this.color = r;
  }

  // ---- layout ----
  async open() {
    const { color } = this;
    this.tabs = [
      ...new Set([...(this.def.tabs || tabsFor(this.id)), 'files'].map((t) => (t === 'tree' ? 'files' : t))),
    ].filter((t) => this.may(t));
    const saved = this.def.storage?.load() || (!this.def.custom && store.files(this.id));
    this.el = h('div', {
      class: `bench${this.boss ? ' is-boss' : ''}`,
      'data-pane': 'lesson',
      style: skin(color),
    });
    this.el.bench = this;
    this.lesson = h('section', { class: 'lesson', 'aria-label': 'Lesson', tabindex: -1 });
    this.sandbox = this.mode === 'sandbox';
    this.lesson.id = 'side-text';
    this.fold = h(
      'button',
      {
        type: 'button',
        class: 'mini side-toggle',
        'aria-controls': 'side-text',
        onclick: () => this.panel(!this.panelOpen),
      },
      icon('layers', 17),
      this.sandbox ? 'Samples' : 'Lesson',
    );
    this.zone = h('div', { class: 'view-zone' });
    this.viewTabs = h('div', { class: 'strip', role: 'toolbar', 'aria-label': 'Views' });
    this.panes = h('div', { class: 'view-panes' });
    this.zone.append(this.viewTabs, this.panes, this.driveKeys());
    this.termZone = h('div', { class: 'term-zone' });
    this.termTabs = h('div', { class: 'strip dark', role: 'toolbar', 'aria-label': 'Terminals' });
    this.termBox = h('div', { class: 'term-grid' });
    this.termZone.append(this.termTabs, this.termBox, this.touchKeys());
    this.right = h('div', { class: 'bench-right' }, this.zone, this.splitter('h'), this.termZone);
    this.el.append(
      this.bar(),
      h('div', { class: 'bench-main' }, this.lesson, this.splitter('v'), this.right),
      this.mobileNav(),
    );
    this.root.append(this.el);
    this.panel(!this.sandbox || !!this.def.made || !!store.data.set.samples, false);
    if (this.sandbox && !store.data.set.benchHint && !this.def.made) {
      const tip = h(
        'div',
        { class: 'bench-hint' },
        icon('bulb', 18),
        h(
          'span',
          {},
          'Open ',
          h('b', {}, 'Samples'),
          ' for commands. Write code in ',
          h('b', {}, 'Files'),
          '.',
        ),
        h(
          'button',
          { type: 'button', class: 'icon-btn', 'aria-label': 'Dismiss tip', onclick: () => tip.remove() },
          icon('x', 16),
        ),
      );
      this.el.querySelector('.bench-bar').after(tip);
      store.set('benchHint', true);
    }
    link.onState = (s, x, bytes) => this.loading('Python', s, bytes);
    cpp.onState = (s, x, bytes) => this.loading('C++', s, bytes);
    link.onState(link.state, link.part, link.bytes);
    cpp.onState(cpp.state, 0, cpp.bytes);
    this.ro = new ResizeObserver(() => this.fitViews());
    this.ro.observe(this.panes);
    await this.begin(saved);
    this.key = (e) => this.shortcut(e);
    addEventListener('keydown', this.key);
    this.beat = setInterval(() => this.tick(), 160);
    this.flush = () => {
      const view = this.views.get('files')?.view;
      if (view) for (const m of view.models.values()) m.flush();
      this.persist();
    };
    addEventListener('pagehide', this.flush);
    this.saver = setInterval(() => this.persist(), 4000);
  }

  async begin(saved) {
    this.judged = 0;
    this.S = new Session({
      id: this.id,
      def: this.def,
      makeSys: (o) => {
        const sys = createMachine(o);
        sys.py = new PyClient(sys, link);
        sys.cpp = new CppClient(sys, cpp);
        return sys;
      },
    });
    const { S } = this;
    S.on('term', (t) => this.addTerm(t));
    S.on('step', (i) => this.stepDone(i));
    S.on('finish', () => this.finish());
    S.on('wrong', () => {
      sound('no', store.data.set.sound);
      this.classEvent('retry');
    });
    S.on('tell', (t) => this.tell(t));
    S.on('part', () => {
      if (this.strict) return;
      this.renderGoals();
      this.sheet?.update();
      sound('tick', store.data.set.sound);
    });
    // An exam goes on when the page was closed: the clock on the wall does not wait either.
    this.paper = this.def.exam ? saved?.paper || { from: Date.now(), done: null } : null;
    S.hold = this.strict;
    await S.start({
      files: saved?.files || null,
      at: this.mode === 'level' && saved?.at && saved.at < this.def.steps.length ? saved.at : 0,
    });
    const { sys } = S;
    this.sys = sys;
    this.drafts = saved?.drafts;
    for (const { fs } of Object.values(sys.hosts))
      fs.onChange((path, e) => {
        if (
          e?.kind !== 'create' ||
          !path.startsWith(fs.home + '/') ||
          /\/(build|install|log|\.git|\.ros)\//.test(path)
        )
          return;
        this.touched = true;
        if (
          S.ttys.some((t) => t.busy) ||
          !this.shown.includes('files') ||
          (innerWidth <= 900 && this.el.dataset.pane !== 'files')
        ) {
          this.el.classList.add('new-files');
          this.fileNotice.textContent = 'New file ' + path.split('/').pop() + '. Open Files to edit.';
        }
      });
    if (this.def.made)
      S.places = foldersOf(
        this.def.made.steps.map((s) => ({ seq: s.items })),
        S.ttys[0].shell.cwd,
        sys.fs.home,
      );
    if (this.def.py || this.def.made?.lang === 'py') link.start().catch(() => {});
    if (this.def.cpp && cpp.can) cpp.start().catch(() => {});
    sys.on('done', (e) => this.coach(e));
    sys.on('command', ({ tty }) => this.terms.get(tty)?.note.replaceChildren());
    sys.on('mapsaved', ({ tty, path, fs }) => {
      this.terms.get(tty)?.note.replaceChildren(
        fileButton(
          'See the map',
          () => {
            if (!fs.isFile(path + '.pgm')) return toast('The map moved. Look for the .pgm file in Files.');
            this.active = tty;
            this.show('files', true);
            this.pane('files');
            this.views.get('files').view.show(path + '.pgm', null, tty.shell.fs);
          },
          'mini go',
        ),
      );
    });
    this.offWindows = windows(sys, (name) => {
      this.show(name, true);
      if (this.may(name) && innerWidth <= 900) this.pane('views');
    });
    sys.on('edit', (e) => {
      const first = !this.views.has('files');
      this.show('files', true);
      if (first) this.views.get('files').view.show(e.path, null, e.fs);
    });
    sys.on('bag', (b) => this.offerBag(b));
    sys.on('ttyclose', () => {});
    S.on('terms', () => this.drawTerms());
    this.drawTabs();
    const want = S.step?.views || this.def.views || ['robot'];
    for (const v of want) this.show(v, true, true);
    if (this.drafts?.length) this.show('files', true);
    else if (this.def.open)
      (this.views.get('files')?.view || this.make('files')).show(this.def.open.replace('~', sys.fs.home));
    if (S.at && S.step) this.openFor(S.step);
    this.d = drive(sys, {
      onFrame: (dt) => {
        for (const v of this.shown) this.views.get(v)?.view.frame?.(dt);
        this.judge();
      },
    });
    this.t0 = performance.now();
    // The phone shows one terminal at a time. Start with the first one.
    if (S.ttys.length > 1) {
      [this.active] = S.ttys;
      this.drawTerms();
    }
    this.renderLesson();
    this.takeRecording();
    receiveDemo(this);
    if (this.mode === 'level' && saved?.at)
      this.note(
        `Welcome back. Your files are here, and you are at step ${S.at + 1}. Programs that were running have stopped, so start them again.`,
      );
    setTimeout(() => {
      if (document.activeElement === document.body) this.terms.get(S.ttys[0])?.ui?.focus();
    }, 300);
  }

  // The learner's own packages as a project for a real computer.
  async takeHome() {
    const { takeHome } = await import('../data/project.js');
    const files = takeHome(this.sys.fs, {
      name:
        this.mode === 'sandbox'
          ? 'my_ros2_ws'
          : this.mode === 'exam'
            ? 'lab_exam'
            : this.mode === 'exercise'
              ? this.id.replace(/-/g, '_')
              : `level_${code(this.id).replace('.', '_')}`,
    });
    if (!files) {
      toast('There is no package to download. Create one with ros2 pkg create, then try again.');
      return;
    }
    const { save, zip } = await import('../data/zip.js');
    save(`${files[0].name.split('/')[0]}.zip`, zip(files), 'application/zip');
  }
  /** In an exam that has not been handed in yet: no help, and no word about what is right. */
  get strict() {
    return !!this.paper && !this.paper.done;
  }
  get hasPackages() {
    const { fs } = this.sys;
    return fs.files(fs.home).some((p) => /\/src\/.*\/package\.xml$/.test(p));
  }

  // A recording was made: look at it, or take it along as a real file.
  offerBag({ dir, bag }) {
    if (!bag.msgs.length) return;
    this.bagNote?.remove();
    const name = dir.split('/').pop();
    const get = async () => {
      const { exportRecording } = await import('../data/bagfile.js');
      return exportRecording(this.sys, bag);
    };
    const el = (this.bagNote = h(
      'div',
      { class: 'bag-note', role: 'status' },
      h('p', {}, h('b', {}, name), ` is recorded: ${bag.msgs.length} messages.`),
      h(
        'button',
        {
          type: 'button',
          class: 'mini',
          onclick: async () => {
            handoff.show = { name: `${name}.mcap`, bytes: await get() };
            el.remove();
            go('#tools/recording');
          },
        },
        'Open it in the viewer',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mini',
          onclick: async () => {
            const { save } = await import('../data/zip.js');
            save(`${name}.mcap`, await get());
          },
        },
        'Save as .mcap',
      ),
      h(
        'button',
        { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: () => el.remove() },
        icon('x', 16),
      ),
    ));
    this.termZone.prepend(el);
  }
  // Brings a file from the recording viewer into the sandbox.
  async takeRecording() {
    const rec = handoff.recording;
    if (!rec || this.mode !== 'sandbox') return;
    handoff.recording = null;
    const { importRecording } = await import('../data/bagfile.js');
    const { saveBag } = await import('../engine/cli2.js');
    const name = rec.name.replace(/\.(mcap|db3)$/, '').replace(/\W+/g, '_') || 'recording';
    const base = this.sys.fs.home + '/' + name;
    let dir = base;
    for (let n = 2; this.sys.fs.exists(dir); n++) dir = base + '_' + n;
    saveBag(this.sys, this.sys.fs, dir, importRecording(this.sys, rec));
    toast('Playing your recording from ~/' + dir.split('/').pop());
    this.runIn(1, `ros2 bag play ~/${dir.split('/').pop()} --clock`);
  }

  close() {
    this.closed = true;
    this.offWindows?.();
    removeEventListener('pagehide', this.flush);
    this.flush?.();
    clearInterval(this.beat);
    clearInterval(this.saver);
    removeEventListener('keydown', this.key);
    this.ro.disconnect();
    this.d?.stop();
    for (const v of this.views.values()) v.view.destroy?.();
    for (const t of this.terms.values()) t.ui?.dispose();
    this.S?.dispose();
    link.onState = null;
    cpp.onState = null;
    this.dlg?.remove();
  }
  async restart() {
    this.saveWorkspace(null);
    this.d.stop();
    for (const v of this.views.values()) {
      v.view.destroy?.();
      v.el.remove();
    }
    this.offWindows?.();
    this.views.clear();
    this.shown = [];
    this.lastSave = null;
    this.large = null;
    this.el.dataset.zoom = '';
    for (const t of this.terms.values()) {
      t.ui?.dispose();
      t.el.remove();
    }
    this.terms.clear();
    this.S.dispose();
    this.decoded = null;
    await this.begin(null);
    toast(
      this.mode === 'challenge'
        ? 'The original files are back'
        : this.task
          ? 'You begin again'
          : 'The level starts from the beginning',
    );
  }
  saveWorkspace(data) {
    return this.def.storage ? this.def.storage.save(data) : store.saveFiles(this.id, data);
  }
  persist() {
    if (!(this.def.keep || this.mode === 'sandbox') || !this.S || this.S.over) return;
    const files = this.sys.fs.export();
    for (const k of Object.keys(files))
      if (
        (!this.sandbox && (/\/(build|log|\.ros)\//.test(k) || k.endsWith('.mcap'))) ||
        (this.mode === 'level' && k.includes('/install/'))
      )
        delete files[k];
    const drafts = this.views.get('files')?.view.models.get(this.sys.fs)?.recovery() || [];
    let key = JSON.stringify([files, drafts]);
    // Prefer the learner's source if generated files put a workspace over the limit.
    let partial = false;
    if (this.sandbox && key.length > 900000) {
      for (const k of Object.keys(files)) {
        if (/\/(build|log|\.ros)\//.test(k) || k.endsWith('.mcap')) {
          delete files[k];
          partial = true;
        }
      }
      key = JSON.stringify([files, drafts]);
    }
    const at = this.strict ? 'exam' : this.S.at;
    if (key === this.lastSave && this.lastAt === at && this.partialSave === partial && !this.saveFailed)
      return;
    if (!(this.S.at || this.sandbox || this.def.custom || this.touched || this.paper || drafts.length))
      return;
    if (
      key.length > 900000 ||
      !this.saveWorkspace({
        at,
        files,
        ...(drafts.length && { drafts }),
        ...(this.paper && { paper: this.paper }),
      })
    ) {
      this.saveFailed = true;
      this.storageWarning.textContent =
        'Browser storage is full or unavailable. Download your files before leaving.';
      this.storageWarning.hidden = false;
      return;
    }
    this.saveFailed = false;
    this.partialSave = partial;
    this.storageWarning.hidden = !partial;
    if (partial)
      this.storageWarning.textContent =
        'Workspace too large. Download build, log, .ros and recording files before leaving. They will not reload.';
    this.lastSave = key;
    this.lastAt = at;
  }

  bar() {
    const b = (label, ic, on, extra = {}) =>
      h(
        'button',
        { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: on, ...extra },
        icon(ic),
      );
    this.fileNotice = h('span', { class: 'file-notice', role: 'status' });
    this.storageWarning = h(
      'span',
      { class: 'save-warning', hidden: true, role: 'alert' },
      'Browser storage is full or unavailable. Download your files before leaving.',
    );
    this.dots = h('ol', { class: 'dots', 'aria-hidden': 'true' });
    this.timer = h('span', { class: 'timer' });
    this.pyChip = h('span', { class: 'py-chip', hidden: true, role: 'status' });
    this.playBtn = b('Pause the simulation', 'pause', () => {
      const s = this.sys.sched;
      s.paused = !s.paused;
      this.playBtn.replaceChildren(icon(s.paused ? 'play' : 'pause'));
      const t = s.paused ? 'Continue the simulation' : 'Pause the simulation';
      this.playBtn.title = t;
      this.playBtn.setAttribute('aria-label', t);
    });
    this.speedBtn = h(
      'button',
      {
        type: 'button',
        class: 'speed',
        title: 'Simulation speed',
        'aria-label': 'Simulation speed, 1 times',
        onclick: () => {
          const s = this.sys.sched;
          s.speed = { 1: 2, 2: 4, 4: 1 }[s.speed];
          this.speedBtn.textContent = `${s.speed}×`;
          this.speedBtn.setAttribute('aria-label', `Simulation speed, ${s.speed} times`);
          if (link.state === 'ready') link.w.postMessage({ t: 'speed', speed: s.speed });
        },
      },
      '1×',
    );
    const mute = b('Sound', store.data.set.sound ? 'sound' : 'mute', () => {
      store.set('sound', !store.data.set.sound);
      mute.replaceChildren(icon(store.data.set.sound ? 'sound' : 'mute'));
      sound('tick', store.data.set.sound);
    });
    const theme = b('Light or dark', 'theme', () => {
      const dark =
        getComputedStyle(document.body).colorScheme.includes('dark') &&
        matchMedia('(prefers-color-scheme: dark)').matches;
      const now =
        store.data.set.theme === 'auto'
          ? dark || matchMedia('(prefers-color-scheme: dark)').matches
            ? 'dark'
            : 'light'
          : store.data.set.theme;
      store.set('theme', now === 'dark' ? 'light' : 'dark');
    });
    const t =
      this.mode === 'level'
        ? [h('span', { class: 'code-tag' }, code(this.id)), h('b', {}, titleOf(this.id))]
        : [h('b', {}, this.mode === 'sandbox' ? 'Simulator' : this.def.title)];
    return h(
      'header',
      { class: 'bench-bar' },
      h(
        'a',
        {
          class: 'back',
          href:
            {
              drill: '#drills',
              challenge: '#practice',
              sandbox: '#practice',
              exam: '#exam',
              exercise: '#exercises',
            }[this.mode] || '#levels',
          'aria-label':
            {
              drill: 'All drills',
              challenge: 'Back to practice',
              sandbox: 'Back to practice',
              exam: 'Back to the lab exam',
              exercise: 'All exercises',
            }[this.mode] || 'All levels',
        },
        icon('left'),
        h(
          'span',
          {},
          {
            drill: 'Drills',
            challenge: 'Practice',
            sandbox: 'Practice',
            exam: 'Lab exam',
            exercise: 'Exercises',
          }[this.mode] || 'Levels',
        ),
      ),
      this.fold,
      this.fileNotice,
      this.storageWarning,
      h('div', { class: 'bench-title' }, t),
      this.dots,
      this.pyChip,
      this.timer,
      h(
        'div',
        { class: 'bench-tools' },
        this.playBtn,
        this.speedBtn,
        this.mode === 'sandbox' &&
          b('Save my packages as a project for my own computer', 'save', () => this.takeHome()),
        b(
          this.mode === 'sandbox'
            ? 'Delete my files here'
            : this.mode === 'challenge'
              ? 'Bring back the original files'
              : this.task
                ? 'Begin again'
                : 'Restart this level',
          'reset',
          () => this.confirmReset(),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'icon-btn wordy',
            title: 'Report a problem',
            'aria-label': 'Report a problem',
            onclick: () => this.report(),
          },
          icon('flag'),
          h('span', {}, 'Report'),
        ),
        mute,
        theme,
      ),
    );
  }
  // Where the person is, and the last lines of the terminal, go with the report.
  report() {
    const t = this.active;
    const screen = (t?.log || [])
      .slice(-3)
      .map((e) => `$ ${e.line}\n${e.out.slice(-1500)}`)
      .join('\n')
      .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
      .replace(/[\x00-\x08\x0b-\x1f]/g, '');
    const n = this.def.steps?.length;
    import('./feedback.js').then((m) =>
      m.feedback({
        about: this.mode === 'level' && n ? `step ${Math.min(n, this.S.at + 1)} of ${n}` : '',
        screen,
      }),
    );
  }
  confirmReset() {
    const d = h(
      'dialog',
      { class: 'sheet' },
      h(
        'h2',
        {},
        this.mode === 'sandbox'
          ? 'Delete your files here?'
          : this.mode === 'challenge'
            ? 'Bring back the original files?'
            : this.task
              ? 'Begin again?'
              : 'Start this level again?',
      ),
      h(
        'p',
        {},
        this.mode === 'sandbox'
          ? 'This stops every program and deletes the files you made here. It cannot be undone.'
          : this.task
            ? 'This stops every program and deletes what you have written here.'
            : `This stops every program and brings back the original files. Changes you made here are lost.${this.mode === 'challenge' ? ' Your medals stay.' : ''}`,
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn',
            type: 'button',
            onclick: () => {
              d.close();
              this.restart();
            },
          },
          this.mode === 'sandbox' ? 'Delete my files' : 'Start again',
        ),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => d.close() }, 'Keep working'),
      ),
    );
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }
  // Says in the bar what is still on its way: Python, or the C++ compiler.
  loading(what, s, bytes) {
    const t = runtimeLabel(what, s, bytes);
    const w = (this.waits ??= {});
    if (t) w[what] = t;
    else delete w[what];
    const all = Object.values(w);
    this.pyChip.hidden = !all.length;
    const text = all.join(' · ');
    if (this.pyChip.textContent !== text) this.pyChip.textContent = text;
  }

  panel(open, remember = true) {
    if (this.large) this.zoom(null);
    this.panelOpen = open;
    this.el.classList.toggle('panel-closed', !open);
    this.fold.setAttribute('aria-expanded', String(open));
    this.lesson.setAttribute('aria-label', this.sandbox ? 'Samples' : 'Lesson');
    if (this.sandbox && remember) store.set('samples', open);
    if (!remember || matchMedia('(max-width:900px)').matches) this.pane(open ? 'lesson' : 'term');
    if (open && remember) this.lesson.querySelector('input[type=search]')?.focus();
  }
  splitter(dir) {
    const v = dir === 'v';
    let value = v ? 36 : 57;
    return separator(
      v ? (this.sandbox ? 'Resize Samples' : 'Resize the lesson') : 'Resize the terminals',
      v,
      () => value,
      (n) => {
        value = n;
        this.el.style.setProperty(v ? '--lesson' : '--views', n + '%');
      },
      () => (v ? this.el.querySelector('.bench-main') : this.right).getBoundingClientRect(),
      v ? 22 : 16,
      v ? 62 : 82,
    );
  }
  zoom(item) {
    this.large = this.large === item ? null : item;
    this.el.dataset.zoom = this.large ? (typeof this.large === 'string' ? 'view' : 'term') : '';
    this.layoutViews();
    this.drawTerms();
  }

  // ---- views ----
  make(name) {
    const el = h('div', { class: `view v-${name}`, role: 'region', 'aria-label': VIEWS[name][0] });
    this.panes.append(el);
    if (name === 'robot' && this.sandbox && !this.def.made)
      connectTerminal(
        el,
        () => {
          this.panel(true);
          const search = this.lesson.querySelector('.sample-search');
          if (search) {
            search.value = 'turtlesim_node';
            search.dispatchEvent(new Event('input'));
            search.focus();
          }
        },
        'Find the turtle in Samples',
      );
    else
      connectTerminal(el, () => {
        if (this.large) this.zoom(null);
        this.pane('term');
        this.terms.get(this.active)?.ui?.focus();
      });
    const { sys } = this;
    const o = this.def.stage || {};
    const view =
      name === 'robot'
        ? new RobotView(el, sys, o)
        : name === 'graph'
          ? new Graph(el, sys, {
              onPick: (v) => this.inspect(v),
              // Where finding the fault is the task, the picture does not give it away.
              explain: !this.def.boss && !this.task,
            })
          : name === 'frames'
            ? new FramesView(el, sys)
            : name === 'plot'
              ? new PlotView(el, sys)
              : name === 'log'
                ? new LogView(el, sys)
                : MORE[name]
                  ? new MORE[name](el, sys, {
                      tty: () => this.active || this.S.ttys[0],
                      path: () => this.views.get('files')?.view.open,
                      openFiles: () => this.show('files', true),
                    })
                  : new Files(el, sys, {
                      drafts: this.drafts,
                      onPick: () => this.el.classList.remove('new-files'),
                      tty: () => this.active || this.S.ttys[0],
                      terminal: async (path, fs) => {
                        const t = await this.newTerminal(fs);
                        this.runIn(this.S.ttys.indexOf(t) + 1, 'cd ' + quoted(path));
                      },
                      run: (path, fs) => this.runSource(path, fs),
                      onSave: () => {
                        this.touched = true;
                      },
                    });
    this.views.set(name, { el, view });
    return view;
  }
  newTerminal(fs) {
    const host = Object.keys(this.sys.hosts).find((k) => this.sys.hosts[k].fs.root === fs.root);
    return this.S.addTerm({ host, fs });
  }
  async runSource(path, fs) {
    if (this.large) this.zoom(null);
    const same = (t) => t?.shell.fs.root === fs.root;
    const here = same(this.active) ? this.active : this.S.ttys.find(same) || (await this.newTerminal(fs));
    const tty = await available(here, 'Run ' + path, () => this.newTerminal(fs));
    if (!tty || this.closed) return;
    this.active = tty;
    this.pane('term');
    this.drawTerms();
    try {
      await runFile(
        tty,
        fs,
        path,
        (targets) =>
          new Promise((resolve) => {
            const d = fileSheet(
              'Choose a program',
              ...targets.map((cmd) => fileButton(cmd, () => d.close(cmd))),
            );
            d.onclose = () => {
              resolve(d.returnValue);
              d.remove();
            };
          }),
      );
    } catch (e) {
      this.views.get('files')?.view.error(e.message);
    }
  }
  get room() {
    return innerWidth > 900 && this.panes.clientWidth >= 720 ? 2 : 1;
  }
  /** Some exercises do without the picture of the messages (see drill() in drills.js). */
  may(name) {
    return name !== 'graph' || !this.def.plain;
  }
  show(name, keep = false, quiet = false) {
    if (name === 'tree') name = 'files';
    if (name === 'files') this.el.classList.remove('new-files');
    if (this.large && this.large !== name) this.zoom(null);
    if (!this.may(name)) {
      if (!quiet) toast('This robot has to be repaired without the picture of the messages.');
      return;
    }
    if (!this.tabs.includes(name)) this.tabs.push(name);
    if (!this.views.has(name)) this.make(name);
    if (this.shown.includes(name)) {
      if (!keep && this.shown.length > 1) this.shown = this.shown.filter((x) => x !== name);
    } else if (this.shown.length < this.room) this.shown.push(name);
    else this.shown[this.shown.length - 1] = name;
    this.layoutViews();
    if (!quiet && matchMedia('(max-width: 900px)').matches && this.el.dataset.pane !== 'lesson')
      this.pane(name === 'files' ? 'files' : 'views');
  }
  layoutViews() {
    const order = this.tabs;
    this.shown.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (this.shown.includes('files')) this.shown.sort((a, b) => (b === 'files') - (a === 'files'));
    for (const [n, v] of this.views) {
      v.el.hidden = !this.shown.includes(n);
      v.el.classList.toggle('expanded-pane', this.large === n);
    }
    this.panes.dataset.n = this.shown.length;
    divide(
      this.panes,
      this.shown.map((n) => this.views.get(n).el),
      'views',
      this.shown.includes('files') ? 62 : 50,
    );
    this.drawTabs();
  }
  fitViews() {
    if (!this.large && this.shown.length > this.room) {
      this.shown = this.shown.slice(0, this.room);
      this.layoutViews();
    }
  }
  drawTabs() {
    this.viewTabs.replaceChildren(
      ...this.tabs
        .flatMap((n) => [
          h(
            'button',
            {
              type: 'button',
              class: 'tab',
              'data-view': n,
              'aria-pressed': String(this.shown.includes(n)),
              onclick: () => this.show(n),
            },
            icon(VIEWS[n][1], 17),
            VIEWS[n][0],
          ),
          this.shown.includes(n) && enlarge(VIEWS[n][0], this.large === n, () => this.zoom(n)),
        ])
        .filter(Boolean),
    );
  }
  inspect(v) {
    const c = v.kind === 'node' ? `ros2 node info ${v.label}` : `ros2 topic info ${v.label} --verbose`;
    const t = this.S.ttys.find((x) => !x.busy);
    if (t) {
      this.runIn(this.S.ttys.indexOf(t) + 1, c);
    } else toast('Every terminal is busy. Open another one to look at this.');
  }

  // ---- terminals ----
  addTerm(t) {
    const el = h('div', { class: 'term' });
    const host = h('div', { class: 'term-host' });
    const note = h('div', { class: 'term-note', role: 'status' });
    el.append(host, note);
    this.termBox.append(el);
    const e = { el, t, note };
    this.terms.set(t, e);
    this.active = t;
    mountTerminal(host, t, {
      size: innerWidth < 500 ? 12.5 : 14,
      label: `Terminal ${this.S.ttys.length}`,
      findLink: (text) => diagnostic(text, t.shell),
      openLink: ({ path, line }) => {
        this.active = t;
        this.show('files', true);
        this.views.get('files').view.show(path, line, t.shell.fs);
      },
    }).then((ui) => {
      e.ui = ui;
      if (this.active === t && this.S?.at) ui.focus();
    });
    el.addEventListener('focusin', () => {
      this.active = t;
      this.drawTerms(true);
    });
    t.onClose = () => {
      if (this.S.ttys.length < 2) return false;
      this.closeTerm(t);
      return true;
    };
    this.drawTerms();
  }
  closeTerm(t) {
    if (this.large === t) this.zoom(null);
    const e = this.terms.get(t);
    e.ui?.dispose();
    e.el.remove();
    this.terms.delete(t);
    this.S.dropTerm(t);
    if (this.active === t) this.active = this.S.ttys.at(-1);
    this.drawTerms();
  }
  title(t) {
    if (!t.busy) return t.shell.host === 'robot' ? 'robot' : 'ready';
    const w = t.title
      .split(/\s*&&\s*/)
      .at(-1)
      .split(/\s+/);
    return w[0] === 'ros2'
      ? (w[1] === 'run' ? w[3] : w[1] === 'launch' ? w.at(2).split('/').pop() : `${w[1]} ${w[2] || ''}`) ||
          w[1]
      : w[0].split('/').pop();
  }
  drawTerms(light) {
    const list = this.S?.ttys || [];
    const split =
      innerWidth > 900 &&
      this.termBox.clientWidth >= 620 &&
      list.length > 1 &&
      list.length <= Math.floor(this.termBox.clientWidth / 330);
    this.termBox.dataset.split = String(split);
    this.termBox.style.setProperty('--n', split ? list.length : 1);
    for (const t of list) this.terms.get(t)?.el.classList.toggle('on', split || t === this.active);
    for (const [t, e] of this.terms) e.el.classList.toggle('expanded-pane', this.large === t);
    divide(
      this.termBox,
      (split ? list : [this.active]).map((t) => this.terms.get(t)?.el).filter(Boolean),
      'terminals',
    );
    const key = list.map((t) => `${this.title(t)}${t.busy}${t === this.active}`).join('|') + split;
    if (light && key === this.termKey) return;
    this.termKey = key;
    this.termTabs.replaceChildren(
      ...list.map((t, i) =>
        h(
          'span',
          { class: `term-tab${t === this.active ? ' on' : ''}` },
          h(
            'button',
            {
              type: 'button',
              class: 'tab',
              'aria-pressed': String(t === this.active),
              title: `Terminal ${i + 1} (Alt+${i + 1})`,
              onclick: () => {
                if (this.large) this.zoom(null);
                this.active = t;
                this.drawTerms();
                this.terms.get(t).ui?.focus();
              },
            },
            h('i', { class: t.busy ? 'busy' : '' }),
            `${i + 1}`,
            h('span', {}, this.title(t)),
          ),
          enlarge('terminal ' + (i + 1), this.large === t, () => {
            this.active = t;
            this.zoom(t);
          }),
          list.length > 1 &&
            h(
              'button',
              {
                type: 'button',
                class: 'x',
                'aria-label': `Close terminal ${i + 1}`,
                onclick: () => this.closeTerm(t),
              },
              icon('x', 14),
            ),
        ),
      ),
      ...(this.sandbox
        ? []
        : [
            simulatorButton(() =>
              [this.active, ...this.S.ttys.filter((t) => t !== this.active)].filter(Boolean),
            ),
          ]),
      h(
        'button',
        {
          type: 'button',
          class: 'tab add',
          'aria-label': 'Open another terminal',
          title: 'Open another terminal',
          onclick: () => this.S.addTerm(),
        },
        icon('plus', 17),
      ),
    );
    if (this.termTabs.scrollWidth > this.termTabs.clientWidth)
      this.termTabs.querySelector('.term-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /**
   * Waits until a terminal is free. A build or a list ends by itself, and what was pressed meanwhile
   * comes after it. A node, an echo or an editor does not end: then somebody has to stop it first.
   * Whatever talks to ROS also waits for a build in another terminal, and for the programs that were
   * pressed before it. So a quick finger does not ask for a node that is not there yet.
   */
  async free(t, n, cmd, before) {
    const pause = (ms) =>
      new Promise((r) => {
        setTimeout(r, ms);
      });
    const uses = /install\/|\bros2 (run|launch|param|topic|node|service|action|lifecycle)\b/.test(cmd);
    let left = 200; // twenty seconds. Then it goes on, whatever happens in the other terminal.
    let late = false;
    const others = () => {
      if (!uses) return false;
      if (this.S.ttys.some((x) => x !== t && x.busy && /\bcolcon build\b/.test(x.title))) return true;
      if (left-- <= 0 || before.every((e) => e.done)) return false;
      late = true;
      return true;
    };
    for (let i = 0; (t.busy || others()) && !this.closed; i++) {
      if (t.busy && (i >= 15 || (i > 2 && stays(t.title)))) {
        return available(t, cmd, () => this.newTerminal(t.shell.fs));
      }
      if (i === 15)
        toast(
          t.busy
            ? `Terminal ${n} is still at work. The next command starts right after it.`
            : 'The build is still running. This command starts right after it.',
        );
      await pause(100);
    }
    if (late) await pause(1500); // a program needs a moment to start
    return this.closed ? null : t;
  }
  /** Types a command into terminal n. x: the entry of the lesson, to find the folder it belongs in. */
  async runIn(n, cmd, x = null) {
    if (this.large) this.zoom(null);
    while (this.S.ttys.length < n) await this.S.addTerm();
    const t = this.S.ttys[n - 1];
    this.active = t;
    this.drawTerms();
    this.pane('term');
    const before = this.pressed.filter((e) => e.t !== t && !e.done);
    const me = { t, done: false };
    if (/\bcolcon build\b|\bros2 (run|launch)\b/.test(cmd)) this.pressed.push(me);
    const turn = (this.turns.get(t) || Promise.resolve()).then(async () => {
      try {
        const chosen = await this.free(t, n, cmd, before);
        if (!chosen || this.closed) return;
        if (chosen !== t) {
          this.active = chosen;
          this.drawTerms();
        }
        await this.typeIn(chosen, cmd, x);
        return chosen;
      } finally {
        me.done = true;
        this.pressed = this.pressed.filter((e) => !e.done);
      }
    });
    this.turns.set(
      t,
      turn.catch(() => {}),
    );
    const chosen = await turn;
    this.terms.get(chosen)?.ui?.focus();
    return chosen;
  }
  async typeIn(t, cmd, x) {
    const way = x && this.S.wayTo(x, t);
    if (way) {
      const from = short(t.shell.cwd, t.shell.fs.home);
      t.submit(way);
      for (let i = 0; i < 60 && t.busy; i++)
        await new Promise((r) => {
          setTimeout(r, 20);
        });
      this.advise(
        'Another folder',
        `You were in ${from}. This command is for ${way.slice(3)}, so the button went there first.`,
        way,
      );
    }
    t.submit(cmd);
  }
  touchKeys() {
    const k = (label, data) =>
      h(
        'button',
        {
          type: 'button',
          onclick: () => {
            const u = this.terms.get(this.active);
            this.active?.input(data);
            u?.ui?.focus();
          },
        },
        label,
      );
    return h(
      'div',
      { class: 'touch-keys', role: 'toolbar', 'aria-label': 'Terminal keys' },
      k('Tab', '\t'),
      k('Ctrl+C', '\x03'),
      k('↑', '\x1b[A'),
      k('↓', '\x1b[B'),
      k('←', '\x1b[D'),
      k('→', '\x1b[C'),
      k('/', '/'),
      k('-', '-'),
      k('"', '"'),
    );
  }
  /**
   * Buttons for driving under the picture of the robot, where there is no keyboard. They press the keys of the
   * program that drives the robot. A short press is one key. Whoever holds a button drives until they let go.
   */
  driveKeys() {
    const driver = () => this.S?.ttys.find((t) => t.busy && /teleop/.test(t.title));
    const k = (name, label, key) => {
      let again = 0;
      let long = false;
      const send = (x) => driver()?.input(x);
      const end = () => {
        clearInterval(again);
        if (long && !/turtle/.test(driver()?.title)) send('k');
        long = false;
      };
      return h(
        'button',
        {
          type: 'button',
          'aria-label': label,
          onpointerdown: (e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            send(key);
            clearInterval(again);
            const from = performance.now();
            again = setInterval(() => {
              if (performance.now() - from < 260) return;
              long = true;
              send(key);
            }, 120);
          },
          onpointerup: end,
          onpointercancel: end,
          oncontextmenu: (e) => e.preventDefault(), // a long press is no wish for a menu
          onkeydown: (e) => {
            if (e.key === 'Enter' || e.key === ' ') send(key);
          },
        },
        icon(name, 24),
      );
    };
    this.drive = h(
      'div',
      { class: 'drive-keys', role: 'toolbar', 'aria-label': 'Drive the robot', hidden: true },
      k('left', 'Turn left', '\x1b[D'),
      k('up', 'Forward', '\x1b[A'),
      k('down', 'Backward', '\x1b[B'),
      k('right', 'Turn right', '\x1b[C'),
      k('stop', 'Stop', 'k'),
    );
    this.drive.look = () => {
      const t = driver();
      this.drive.hidden = !t;
      this.drive.lastChild.hidden = /turtle/.test(t?.title); // a turtle stops by itself
    };
    return this.drive;
  }
  mobileNav() {
    const look = this.tabs.find((t) => t !== 'files');
    const b = (p, label, ic) =>
      h(
        'button',
        {
          type: 'button',
          'data-to': p,
          'aria-pressed': String(p === 'lesson'),
          onclick: () => {
            if (p === 'files') {
              if (!this.shown.includes('files')) {
                this.shown = [];
                this.show('files', true, true);
              }
            } else if (p === 'views' && this.shown[0] === 'files') {
              this.shown = [];
              this.show(look, true, true);
            }
            if (this.large) this.zoom(null);
            if (p === 'lesson') this.panel(this.el.dataset.pane !== 'lesson');
            else this.pane(p);
          },
        },
        icon(ic),
        label,
      );
    return (this.nav = h(
      'nav',
      { class: 'bench-nav', 'aria-label': 'Workbench' },
      b('lesson', this.sandbox ? 'Samples' : 'Lesson', 'layers'),
      b('term', 'Terminal', 'term'),
      look && b('views', ...VIEWS[look]),
      this.tabs.includes('files') && b('files', 'Files', 'folder'),
    ));
  }
  pane(p) {
    this.el.dataset.pane = p;
    if (p === 'files') this.el.classList.remove('new-files');
    for (const x of this.nav.querySelectorAll('button'))
      x.setAttribute('aria-pressed', String(x.dataset.to === p));
    if (p === 'term') this.terms.get(this.active)?.ui?.refit();
  }
  shortcut(e) {
    if (e.altKey && /^[1-6]$/.test(e.key)) {
      const t = this.S.ttys[Number(e.key) - 1];
      if (t) {
        e.preventDefault();
        this.active = t;
        this.drawTerms();
        this.terms.get(t).ui?.focus();
      }
    }
  }

  // ---- lesson ----
  renderLesson() {
    const { def, S, mode, id } = this;
    const L = this.lesson;
    const next = S.at;
    this.stepEls = [];
    this.dots.replaceChildren(
      ...(mode === 'level' && !def.boss
        ? def.steps.map((_, i) => h('li', { class: i < next ? 'done' : i === next ? 'now' : '' }))
        : []),
    );
    const head =
      mode === 'level'
        ? h(
            'header',
            { class: 'lesson-head' },
            h('h1', {}, titleOf(id)),
            h('p', { class: 'goal' }, goalOf(id)),
            h(
              'p',
              { class: 'meta' },
              `“${nickOf(id)}”, about ${minutesOf(id)} minutes. Your reward: the ${partName(id).toLowerCase()}.`,
            ),
            this.more(id),
          )
        : h(
            'header',
            { class: 'lesson-head' },
            h('h1', {}, def.title),
            def.goal && h('p', { class: 'goal' }, def.goal),
          );
    if (def.cpp && !cpp.can)
      head.append(
        h(
          'p',
          { class: 'old-browser' },
          h('b', {}, 'Your browser cannot run the C++ programs of this level. '),
          'It needs at least Chrome or Edge 137, Firefox 153 or Safari 27. You can read the level here, and come back with a newer browser.',
        ),
      );
    L.replaceChildren(head);
    if (def.custom) return def.mount(this, L);
    if (def.report) L.append(h('div', { class: 'ticket report', html: md(def.report) }));
    if (def.note) L.append(h('p', { class: 'fine' }, def.note));
    if (def.md) L.append(h('div', { class: 'prose', html: md(def.md) }));
    if (mode === 'sandbox') {
      const recipes = this.recipes();
      const search = h('input', {
        type: 'search',
        class: 'sample-search',
        placeholder: 'Search samples and commands',
        'aria-label': 'Search samples',
      });
      const none = h(
        'p',
        { class: 'fine', hidden: true, role: 'status' },
        'No samples match. Try a command like ros2 run. ',
        clearSearch(search),
      );
      const maker = def.made ? this.made(def.made) : this.offerMaker();
      if (!def.made) head.replaceChildren(h('h1', {}, 'Samples'));
      L.append(
        h('a', { href: '#cheatsheet', class: 'mini' }, icon('file', 17), 'Cheat sheets'),
        search,
        none,
        ...(def.made ? [maker, recipes] : [recipes, maker]),
      );
      search.oninput = () => {
        const q = search.value.toLowerCase().trim();
        let group,
          any = false;
        for (const el of recipes.children) {
          if (el.tagName === 'H2') {
            group = el;
            group.hidden = true;
            continue;
          }
          if (!q && el.wasOpen !== undefined) {
            el.open = el.wasOpen;
            delete el.wasOpen;
          }
          el.hidden =
            !!q &&
            ![
              group.textContent,
              el.textContent,
              ...Array.from(el.querySelectorAll('[title]'), (b) => b.title),
            ]
              .join(' ')
              .toLowerCase()
              .includes(q);
          if (!el.hidden) {
            group.hidden = false;
            any = true;
            if (q) {
              el.wasOpen ??= el.open;
              el.open = true;
            }
          }
        }
        maker.hidden = !!q;
        if (!def.made) L.lastChild.hidden = !!q;
        none.hidden = any;
      };
      if (!def.made)
        L.append(
          h(
            'div',
            { class: 'recipes' },
            h('h2', {}, 'Questions about this simulator'),
            SIM_FAQ.map(([q, a]) =>
              h('details', {}, h('summary', {}, q), h('div', { class: 'prose', html: md(a) })),
            ),
          ),
        );
      return;
    }
    if (mode === 'challenge') {
      (this.trial = new TrialPane(this)).render(L);
      return;
    }
    const list = h('ol', { class: `steps${def.boss || mode === 'drill' ? ' single' : ''}` });
    def.steps.forEach((s, i) => {
      const el = h('li', { class: 'step' });
      this.stepEls.push(el);
      list.append(el);
      this.renderStep(i);
    });
    L.append(
      list,
      (this.coachBox = h('div', { class: 'coach', hidden: true, role: 'status' })),
      h(
        'button',
        { type: 'button', class: 'report-it', onclick: () => this.report() },
        icon('flag', 16),
        h('span', {}, 'Stuck, or something is wrong? Report it'),
      ),
    );
  }

  // Explanations that belong to a level. They open beside it, so that nobody loses the place.
  more(id) {
    const l = conceptsOf(id)
      .slice(0, 4)
      .map((x) => CONCEPTS.get(x));
    return l.length
      ? h(
          'p',
          { class: 'read-more' },
          'To read: ',
          l.map((c, i) => [
            i ? ', ' : '',
            h('a', { href: `#concepts/${c.id}`, target: '_blank', rel: 'noopener' }, c.name),
          ]),
        )
      : null;
  }

  renderStep(i) {
    const { def, S } = this;
    const s = def.steps[i];
    const el = this.stepEls[i];
    const state = i < S.at ? 'done' : i === S.at ? 'now' : 'later';
    el.className = `step ${state}`;
    const single = def.boss || this.mode === 'drill';
    const num = single
      ? null
      : h(
          'span',
          { class: 'num', 'aria-hidden': 'true' },
          state === 'done' ? icon('check', 18) : String(i + 1),
        );
    const title = single ? null : h('h2', {}, s.t);
    if (state === 'later') {
      el.replaceChildren(num, title);
      return;
    }
    const body = h('div', { class: 'prose', html: md(s.md || '') });
    const kids = [num, title, body];
    const shown = s.seq.filter((x) => x.shown);
    if (shown.length)
      kids.push(
        h(
          'div',
          { class: 'cmds' },
          shown.map((x) => this.cmd(x)),
        ),
      );
    if (s.ask) kids.push(this.ask(s, state === 'done'));
    if (s.sheet) {
      this.sheet = sheet(S, s, state === 'done');
      kids.push(this.sheet.el);
    }
    if (s.table) kids.push(table(S, s, state === 'done'));
    if (s.do)
      kids.push(
        h(
          'p',
          { class: 'do' },
          icon(state === 'done' ? 'check' : 'right', 18),
          h('span', { html: inline(s.do) }),
        ),
      );
    if (s.goals?.length) kids.push((this.goalList = h('ul', { class: 'goals' })));
    if (state === 'now' && !s.ask) kids.push(this.strict ? this.examBox() : this.help(s));
    if (s.deep)
      kids.push(
        h(
          'details',
          { class: 'deep' },
          h('summary', {}, icon('layers', 18), 'Under the hood'),
          h('div', { class: 'prose', html: md(s.deep) }),
        ),
      );
    el.replaceChildren(...kids.filter(Boolean));
    if (s.goals?.length) {
      if (state === 'now') this.renderGoals();
      else
        this.goalList.replaceChildren(
          ...s.goals.map((g) =>
            h(
              'li',
              { class: 'ok' },
              h('span', { class: 'box' }, icon('check', 16)),
              h('span', { html: inline(g) }),
            ),
          ),
        );
    }
  }
  renderGoals() {
    const s = this.S.step;
    if (!s?.goals?.length || !this.goalList) return;
    const p = (!this.strict && this.S.passed) || new Set();
    this.goalList.replaceChildren(
      ...s.goals.map((g, i) =>
        h(
          'li',
          { class: p.has(i) ? 'ok' : '' },
          h('span', { class: 'box' }, p.has(i) && icon('check', 16)),
          h('span', { html: inline(g) }),
        ),
      ),
    );
  }
  cmd(x, sample = false) {
    return h(
      'div',
      { class: 'cmd' },
      h('span', { class: 'cmd-t' }, `Terminal ${x.t}`),
      h('code', { html: paint('sh', x.c) }),
      h(
        'button',
        { type: 'button', class: 'mini', 'aria-label': `Copy: ${x.c}`, onclick: () => copy(x.c) },
        icon('copy', 16),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mini go',
          onclick: () => (sample ? this.sample(x) : this.runIn(x.t, x.c, x)),
        },
        icon('play', 14),
        'Run',
      ),
    );
  }
  file(x) {
    return h(
      'div',
      { class: 'cmd filebox' },
      h('span', { class: 'cmd-t' }, x.put),
      h(
        'pre',
        { tabindex: 0 },
        h('code', {
          html: paint(
            {
              py: 'py',
              yaml: 'yaml',
              xml: 'xml',
              urdf: 'xml',
              xacro: 'xml',
              srdf: 'xml',
              cpp: 'cpp',
              hpp: 'cpp',
              txt: 'cmake',
              sh: 'sh',
            }[x.put.split('.').pop()] || '',
            x.text,
          ),
        }),
      ),
      h('button', { type: 'button', class: 'mini', onclick: () => copy(x.text) }, icon('copy', 16), 'Copy'),
      h(
        'button',
        {
          type: 'button',
          class: 'mini go',
          onclick: async () => {
            const p = x.put.replace('~', this.sys.fs.home);
            this.sys.fs.put(p, x.text, { sys: false });
            this.show('files', true);
            await this.views.get('files').view.show(p);
            toast(`Wrote ${x.put.split('/').pop()}`);
          },
        },
        icon('save', 16),
        'Put it in the file',
      ),
    );
  }
  // Lines that belong in a file that is there already.
  insert(x) {
    return h(
      'div',
      { class: 'cmd filebox' },
      h('span', { class: 'cmd-t' }, x.edit),
      h('p', { class: 'fine' }, 'Add below ', h('code', {}, x.from), ':'),
      h('pre', { tabindex: 0 }, h('code', { html: paint('py', x.add) })),
      h('button', { type: 'button', class: 'mini', onclick: () => copy(x.add) }, icon('copy', 16), 'Copy'),
      h(
        'button',
        {
          type: 'button',
          class: 'mini go',
          onclick: async () => {
            const { fs } = this.sys;
            const p = x.edit.replace('~', fs.home);
            if (!fs.isFile(p)) {
              toast('Make the package first');
              return;
            }
            const t = fs.read(p);
            if (t.includes(x.add.trim())) {
              toast('These lines are there already');
              return;
            }
            if (!t.includes(x.from)) {
              toast('The place was not found. Add the lines yourself.');
              return;
            }
            fs.write(
              p,
              t.replace(x.from, () => x.to),
            );
            this.show('files', true);
            await this.views.get('files').view.show(p);
            toast(`Added to ${p.split('/').pop()}`);
          },
        },
        icon('save', 16),
        'Put it in the file',
      ),
    );
  }
  help(s) {
    const box = h('div', { class: 'help' });
    const out = h('div', { class: 'help-out', 'aria-live': 'polite' });
    let n = 0;
    const hidden = s.seq.filter((x) => x.shown === false && (x.c || x.put || x.add));
    const hintBtn = s.hints.length
      ? h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              if (n < s.hints.length) {
                out.append(h('p', { class: 'hint', html: inline(s.hints[n]) }));
                n++;
                this.S.hints++;
                this.classEvent('hint');
                hintBtn.lastChild.textContent = n < s.hints.length ? 'Another hint' : 'No more hints';
                hintBtn.disabled = n >= s.hints.length;
              }
            },
          },
          icon('bulb', 17),
          h('span', {}, 'Hint'),
        )
      : null;
    const showBtn = hidden.length
      ? h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              this.S.shown++;
              this.classEvent('hint');
              out.append(
                h(
                  'div',
                  { class: 'cmds' },
                  (this.mode === 'exercise' ? explain(hidden) : this.boss ? order(s.seq) : hidden).flatMap(
                    (x) => [
                      x.why ? h('p', { class: 'why', html: inline(x.why) }) : null,
                      x.only ? null : x.c ? this.cmd(x) : x.add ? this.insert(x) : this.file(x),
                    ],
                  ),
                ),
              );
              showBtn.remove();
            },
          },
          icon('eye', 17),
          this.task ? 'Show me a solution' : this.boss ? 'Show me the fix' : 'Show me',
        )
      : null; // Looks at the work so far and names the first thing that is missing.
    const says = h('p', { class: 'hint look', hidden: true });
    const lookBtn = s.look
      ? h(
          'button',
          {
            type: 'button',
            class: 'mini',
            onclick: () => {
              this.S.hints++;
              this.classEvent('hint');
              this.coachBox.hidden = true; // it would lie on top of the answer
              let t;
              try {
                t = s.look(this.S.ctx);
              } catch (e) {
                console.error(e);
                t = 'I cannot tell from here. Look at the goals that are still open.';
              }
              says.hidden = false;
              says.innerHTML = inline(t);
              says.classList.remove('again');
              requestAnimationFrame(() => says.classList.add('again'));
            },
          },
          icon('search', 17),
          'What is missing?',
        )
      : null;
    if (hintBtn || showBtn) box.append(h('div', { class: 'help-row' }, lookBtn, hintBtn, showBtn));
    box.append(says, out);
    return box;
  }
  // ---- as in an exam ----
  get left() {
    return Math.max(0, this.paper.from + this.def.exam * 60000 - Date.now());
  }
  examTick() {
    const { left } = this;
    this.timer.textContent = clock(left);
    this.timer.classList.toggle('low', left < 300000);
    if (!left) this.handIn(true);
  }
  examBox() {
    return h(
      'div',
      { class: 'exam-box' },
      h(
        'p',
        {},
        `As in an exam: ${this.def.exam} minutes, no hints, and the goals stay empty until you hand in. The clock also runs while this page is closed.`,
      ),
      h('button', { type: 'button', class: 'btn run', onclick: () => this.askHandIn() }, 'Hand in'),
    );
  }
  askHandIn() {
    const d = h(
      'dialog',
      { class: 'sheet ask-exam', 'aria-labelledby': 'ask-t' },
      h('h2', { id: 'ask-t' }, 'Hand in now?'),
      h(
        'p',
        {},
        `You have ${Math.ceil(this.left / 60000)} minutes left. Afterwards you see which goals are reached, and the help is there again.`,
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            type: 'button',
            class: 'btn run',
            onclick: () => {
              d.close();
              this.handIn();
            },
          },
          'Hand in',
        ),
        h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Go on working'),
      ),
    );
    this.dialog(d);
  }
  dialog(d) {
    this.dlg = d;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }
  handIn(late = false) {
    if (!this.strict) return;
    this.dlg?.close();
    const { S, def } = this;
    const { got, of } = S.handIn();
    const ms = def.exam * 60000 - this.left;
    this.paper.done = { got, of, ms };
    store.paper(def.kind, { no: def.no, got, of, ms });
    this.timer.textContent = '';
    this.timer.classList.remove('low');
    this.persist();
    this.renderStep(S.at);
    this.sheet?.update();
    sound(got === of ? 'snap' : 'tick', store.data.set.sound);
    const all = got === of;
    const what = def.steps[S.at].sheet ? 'answers' : 'goals';
    const d = h(
      'dialog',
      { class: 'sheet ask-exam', 'aria-labelledby': 'ask-t' },
      h('h2', { id: 'ask-t' }, `${got} of ${of} ${what}`),
      h(
        'p',
        {},
        `${late ? 'The time is over.' : `Handed in after ${clock(ms)} of ${def.exam}:00.`} ${
          all
            ? 'Everything is right. That is what a full mark looks like.'
            : 'The goals that are still open are the best thing to learn from. There is no clock any more, and the button “What is missing?” is back.'
        }`,
      ),
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          { type: 'button', class: 'btn run', onclick: () => d.close() },
          all ? 'Go on with the table' : 'Show me what is open',
        ),
        h(
          'a',
          {
            class: 'btn ghost',
            href: `#exercise-${anyQuestion(def.kind, def.no)}-exam`,
            onclick: () => d.close(),
          },
          'Another question',
        ),
      ),
    );
    this.dialog(d);
  }
  ask(s, done) {
    const wrong = this.S.answers.get(s) || this.S.answers.set(s, new Set()).get(s);
    const box = h('fieldset', { class: 'ask' }, h('legend', {}, h('span', { html: inline(s.ask.q) })));
    s.ask.a.forEach((a, i) => {
      const b = h(
        'button',
        {
          type: 'button',
          class: `${done && i === s.ask.ok ? 'right' : wrong.has(i) ? 'wrong' : ''}`,
          disabled: done || wrong.has(i),
          onclick: () => {
            if (!this.S.answer(i)) {
              wrong.add(i);
              b.classList.add('wrong');
              b.disabled = true;
              why.hidden = false;
              why.textContent = 'Not that one. Look again.';
            }
          },
        },
        h('span', { html: inline(a) }),
      );
      box.append(b);
    });
    const why = h('p', { class: 'why', hidden: !done, 'aria-live': 'polite' });
    if (done) why.innerHTML = inline(s.ask.why);
    box.append(why);
    return box;
  }

  stepDone(i) {
    if (this.def.custom) return;
    const { def, S } = this;
    sound('tick', store.data.set.sound);
    if ((this.mode !== 'level' && this.mode !== 'exercise') || def.boss) {
      this.renderStep(i);
      return;
    }
    this.renderStep(i);
    if (S.at < def.steps.length) {
      this.renderStep(S.at);
      const el = this.stepEls[S.at];
      const v = S.step.views;
      if (v) for (const x of v) this.show(x, true, true);
      this.openFor(S.step);
      setTimeout(() => {
        const box = this.lesson.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        this.lesson.scrollBy({
          top: r.top - box.top - 90,
          behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
        });
      }, 240);
    }
    this.dots.querySelectorAll('li').forEach((d, k) => {
      d.className = k < S.at ? 'done' : k === S.at ? 'now' : '';
    });
    this.coachBox.hidden = true;
    this.persist();
  }
  /** Opens the file that a step is about, if it is there already, and nobody is typing in another one. */
  openFor(s) {
    const { fs } = this.S.sys;
    const x = s.seq.find((y) => y.put || y.edit);
    const path = (x?.put || x?.edit)?.replace('~', fs.home);
    const files = this.views.get('files')?.view;
    if (this.mode === 'level' && files && path && fs.isFile(path) && !files.view?.hasFocus) files.show(path);
  }
  // Coming back to a level: say so at the current step and scroll to it.
  note(text) {
    const el = this.stepEls[this.S.at];
    if (!el) return;
    el.querySelector('h2')?.after(h('p', { class: 'note' }, text));
    requestAnimationFrame(() => {
      this.lesson.scrollTop = Math.max(0, el.offsetTop - this.lesson.offsetTop - 24);
    });
  }

  // ---- while running ----
  // Looks at the work ten times per second of lab time, at any speed.
  judge() {
    const { S } = this;
    const { now, paused } = S.sys.sched;
    if (paused || S.over || now - (this.judged || 0) < 100) return;
    this.judged = now;
    S.tick();
  }
  explainInput(e) {
    const note = this.terms.get(e.tty)?.note;
    if (!note || e.code === 130) return;
    let help = '';
    if (e.out.includes('Failed to spin map subscription'))
      help = 'No map arrived. Start the robot and mapping in Draw a map, then save again.';
    if (e.code === null && this.sys.sched.now - e.t > 3000) {
      const sending = (name) => [...(this.sys.graph.topics.get(name)?.pubs || [])].some((p) => p.count);
      if (/\b(nav2_bringup|kit_navigation)\b/.test(e.line) && !sending('/scan'))
        help = 'Navigation needs laser scans. Start Kit in the depot first.';
      if (/\brviz2\b/.test(e.line) && !['/scan', '/map', '/robot_description', '/tf'].some(sending))
        help = 'RViz has no robot data to show. Start Kit in the depot first.';
      if (/\btf2_echo\b/.test(e.line) && !e.out.includes('Translation'))
        help = 'No transform connects those frames yet. Start the robot and check the frame names.';
    }
    if ((help || note.firstChild?.nodeType === 3) && note.textContent !== help) note.textContent = help;
  }
  tick() {
    const { S } = this;
    if (!S?.sys) return;
    this.drawTerms(true);
    this.drive.look();
    this.trial?.tick();
    if (this.boss && !S.over) this.timer.textContent = clock(S.sys.sched.now - S.t0);
    if (this.strict) this.examTick();
    for (const t of S.ttys) {
      const e = t.log.at(-1);
      if (this.sandbox && e?.code === null) this.explainInput(e);
      if (e && e.code === null && e.out.length !== e.seen) {
        e.seen = e.out.length;
        this.coach(e);
      }
    }
  }
  coach(e) {
    if (this.sandbox) this.explainInput(e);
    if ((!this.coachBox && !this.sandbox) || !this.S.ttys.includes(e.tty) || e.told || !e.out) return;
    if (e.code === 130) return;
    // The drill typed this command itself. Its message is the riddle.
    if (e.line === this.def.begin && !this.began) {
      this.began = true;
      e.told = true;
      return;
    }
    this.told = e.tty;
    if (this.astray(e)) return;
    // A remark that asks for nothing is no reason to speak up.
    const d = decodeAll(e.out.slice(-3000)).find((x) => x.fix !== 'Nothing');
    if (!d || (this.boss && (e.code === null || e.code === 0))) return;
    e.told = true;
    if (this.decoded === d.id && performance.now() - this.decodedAt < 15000) return;
    this.decoded = d.id;
    this.decodedAt = performance.now();
    this.advise('About that message', d.why, d.fix, d.note, d.page);
  }
  /** A file was not found. If it is only in another folder, this says where. */
  astray(e) {
    const { shell, stack } = e.tty;
    if (!e.code || stack.length || !/No such file or directory/.test(e.out)) return false;
    const seq = this.S.step?.seq || [];
    const first = seq.map((x) => this.S.places?.get(x)).find(Boolean);
    const x = strayed(e.out.slice(-1200), { fs: shell.fs, cwd: shell.cwd, first });
    if (!x) return false;
    if (x.there) {
      this.advise(
        'Another folder',
        `${x.name} is not in this folder. You are in ${x.here}, and it is in ${x.there}. Go there first:`,
        `cd ${x.there}`,
      );
    } else if (/^\s*(sudo )?rm\b/.test(e.line)) {
      this.advise(
        'Nothing to delete',
        `Nothing is called ${x.name} any more. If you deleted it before, this part is done. What is still there?`,
        'ls',
      );
    } else return false;
    e.told = true;
    return true;
  }
  /** Shows something in the box below the lesson: a title, why, and a command that helps. */
  advise(title, why, fix, note, page) {
    // The simulator has its lesson column closed. There, the words belong under the terminal.
    const under = this.sandbox && this.terms.get(this.told || this.active)?.note;
    if (under) {
      under.querySelector('.term-why')?.remove();
      under.append(
        h(
          'details',
          { class: 'term-why' },
          h('summary', {}, h('b', {}, `${title}: `), h('code', {}, fix), h('span', {}, ' Why?')),
          h('p', {}, why, note ? ` ${note}` : ''),
          page && h('a', { href: `/errors/${page}`, target: '_blank' }, 'All steps'),
        ),
      );
      return;
    }
    if (!this.coachBox) return;
    this.coachBox.hidden = false;
    fill(
      this.coachBox,
      h(
        'button',
        {
          type: 'button',
          class: 'icon-btn',
          'aria-label': 'Close',
          onclick: () => {
            this.coachBox.hidden = true;
          },
        },
        icon('x', 17),
      ),
      h('h3', {}, icon('wrench', 18), title),
      h('p', {}, why),
      h('p', { class: 'coach-fix' }, h('code', {}, fix)),
      note && h('p', {}, note),
      // In a tab of its own, so that the work here goes on.
      page && h('p', {}, h('a', { href: `/errors/${page}`, target: '_blank' }, 'All steps for this message')),
    );
  }

  // A program that is right for the visible values only gets an explanation.
  tell(text) {
    if (!this.coachBox) return;
    this.coachBox.hidden = false;
    this.coachBox.replaceChildren(
      h(
        'button',
        {
          type: 'button',
          class: 'icon-btn',
          'aria-label': 'Close',
          onclick: () => {
            this.coachBox.hidden = true;
          },
        },
        icon('x', 17),
      ),
      h('h3', {}, icon('search', 18), 'Not quite there yet'),
      h('p', { html: inline(text) }),
    );
  }

  classEvent(kind) {
    if (this.classTask)
      globalThis.dispatchEvent?.(new CustomEvent('class-task', { detail: { kind, S: this.S } }));
  }
  // ---- finished ----
  async finish() {
    const { S, def, id, mode } = this;
    clearInterval(this.beat);
    const clean = S.helped === 0;
    if (mode === 'sandbox') return;
    if (def.custom) {
      def.complete(this);
      return;
    }
    this.classEvent('finish');
    store.saveFiles(id, null);
    const first = !store.isDone(id);
    if (mode === 'drill')
      store.solved({
        id,
        ms: Math.round(S.ms),
        clean,
        at: new Date().toISOString(),
        cmds: S.ttys
          .flatMap((t) => t.log)
          .filter((e) => e.line)
          .sort((a, b) => a.t - b.t)
          .slice(-80)
          .map((e) => e.line.slice(0, 300)),
      });
    const gain =
      mode === 'exam'
        ? store.examDone(id.slice(5), { clean, ms: S.ms })
        : mode === 'exercise'
          ? store.exercise(def.kind, S.ms, clean)
          : mode === 'drill'
            ? store.drill(def.kind, S.ms, clean)
            : store.finish(id, { clean, ms: S.ms, xp: def.boss ? 250 : 100 });
    // A repair with help comes back tomorrow, one without help says that it is learned.
    const back =
      mode === 'drill'
        ? store.look(`drill-${def.kind}`, clean)
        : mode === 'level' && def.boss
          ? store.look(id, clean)
          : null;
    this.timer.textContent = this.boss ? clock(S.ms) : '';
    await new Promise((r) => {
      setTimeout(r, mode === 'drill' ? 400 : 650);
    });
    if (this.closed) return;
    const next = mode === 'level' ? ALL_IDS[ALL_IDS.indexOf(id) + 1] : null;
    const cv = h('canvas', { class: 'fit-canvas', 'aria-hidden': 'true' });
    const text = def.debrief || def.recap;
    // In some levels something is built, and nothing was wrong.
    const built = /^You (have )?built/.test(text?.trim());
    const heading = this.task
      ? 'What somebody may ask you now'
      : !def.debrief
        ? 'What you know now'
        : built
          ? 'What you have built'
          : 'What was wrong';
    const d = (this.dlg = h(
      'dialog',
      {
        class: 'fit',
        'aria-labelledby': 'fit-t',
        style: { ...skin(this.color), '--tint': this.color.color },
      },
      this.classFinish?.(),
      h('div', { class: 'fit-pic' }, cv),
      h(
        'div',
        { class: 'fit-text' },
        h(
          'h2',
          { id: 'fit-t' },
          mode === 'drill'
            ? `Fixed in ${clock(S.ms)}`
            : this.task
              ? `Solved in ${clock(S.ms)}`
              : `${partName(id)} fitted`,
        ),
        h(
          'p',
          { class: 'fit-meta' },
          clean
            ? h(
                'strong',
                { class: 'clean' },
                mode === 'drill' ? 'Clean fix' : this.task ? 'Without help' : 'Clean build',
              )
            : null,
          mode === 'level' ? ` ${store.fitted().size} of ${ALL_IDS.length} levels done. ` : ' ',
          gain ? `+${gain} XP` : first || this.task ? '' : 'You had done this level before.',
        ),
        clean && h('p', { class: 'fine' }, 'You did it without hints.'),
        back &&
          h(
            'p',
            { class: 'fine' },
            !clean
              ? 'It comes back tomorrow, so that you can do it without help.'
              : back.due
                ? 'It comes back once more, in three days.'
                : 'You can do this one now. It does not come back.',
          ),
        text &&
          h('div', {
            class: 'prose',
            html: `<h3>${heading}</h3>${md(text)}`,
          }),
        h(
          'div',
          { class: 'row' },
          this.classFinish
            ? h('a', { class: 'link', href: '#progress/class', onclick: () => d.close() }, 'Back to Today')
            : mode === 'drill'
              ? h(
                  'a',
                  {
                    class: 'btn big run',
                    href: `#drill-${(await import('../content/drills.js')).anyFault(def.kind)}`,
                    onclick: () => d.close(),
                  },
                  'Next fault',
                )
              : mode === 'exam'
                ? h(
                    'a',
                    { class: 'btn big run', href: '#exam', onclick: () => d.close() },
                    'Back to the plan',
                  )
                : mode === 'exercise'
                  ? h(
                      'a',
                      {
                        class: 'btn big run',
                        href: `#exercise-${anyQuestion(def.kind, def.no)}`,
                        onclick: () => d.close(),
                      },
                      'Another question',
                    )
                  : next
                    ? h(
                        'a',
                        { class: 'btn big run', href: `#${next}`, onclick: () => d.close() },
                        `Next: ${code(next)} ${titleOf(next)}`,
                      )
                    : h(
                        'a',
                        { class: 'btn big run', href: '#progress', onclick: () => d.close() },
                        'See your certificate',
                      ),
          // After these levels, everything is known that a whole system needs.
          mode === 'level' &&
            EXERCISE_AFTER[id] &&
            h(
              'a',
              {
                class: 'btn big ghost',
                href: `#exercise-${anyQuestion(EXERCISE_AFTER[id])}`,
                onclick: () => d.close(),
              },
              AFTER_WORDS[EXERCISE_AFTER[id]] || 'Write one from an empty folder',
            ),
          mode === 'drill' &&
            h(
              'button',
              {
                class: 'btn big ghost',
                type: 'button',
                onclick: async () => {
                  const { todays } = await import('../content/drills.js');
                  const the = id === 'drill-today' ? `drill-${todays()}` : id;
                  copy(dare(the, S.ms, clean, new URL(pathOf(`#${the}`), location.origin).href));
                },
              },
              icon('link', 18),
              'Send it to a friend',
            ),
          h('button', { class: 'btn big ghost', type: 'button', onclick: () => d.close() }, 'Stay here'),
        ),
        (mode === 'level' || this.task) &&
          this.hasPackages &&
          h(
            'div',
            { class: 'take-home' },
            h(
              'div',
              {},
              h('b', {}, 'Run it on a real robot'),
              h(
                'p',
                {},
                'Your packages as a workspace for the real ROS 2: with package.xml, a Dockerfile, VS Code settings and a page that says how to start.',
              ),
            ),
            h(
              'button',
              { type: 'button', class: 'btn', onclick: () => this.takeHome() },
              icon('save', 18),
              'Save the workspace',
            ),
          ),
      ),
    ));
    document.body.append(d);
    d.addEventListener('close', () => {
      stop?.();
      d.remove();
    });
    d.showModal();
    let stop = null;
    const { KitModel, T, light, makeParts, painting, shoot, studio } = await import('../kit/studio.js');
    if (!studio()) {
      cv.parentElement.remove();
      sound('snap', store.data.set.sound);
      return;
    }
    const { mine } = await import('./levels.js');
    await makeParts();
    if (!d.open) return; // closed in the meantime
    cv.addEventListener('landed', () => {
      sound('snap', store.data.set.sound);
      d.classList.add('landed');
    });
    stop = mine(
      cv,
      store.fitted(),
      { KitModel, T, light, painting, shoot },
      { drop: mode === 'level' ? id : null, zoom: 1.02 },
    );
  }

  offerMaker() {
    return h(
      'section',
      { class: 'made-offer' },
      h('h2', {}, 'Write a node of your own'),
      h(
        'p',
        {},
        'Say what it should do. You get a package that works, every line explained, and it is built and started here.',
      ),
      h('a', { class: 'btn', href: '#write' }, icon('plus', 17), 'Make a node'),
    );
  }
  /** A node from the page "Write your own nodes", step by step. */
  made(x) {
    const items = (l) =>
      h(
        'div',
        { class: 'cmds' },
        l.map((i) => (i.c ? this.cmd(i) : i.add ? this.insert(i) : this.file(i))),
      );
    const all = h(
      'button',
      { type: 'button', class: 'btn', onclick: () => this.doAll(x, all, note) },
      icon('play', 16),
      h('span', {}, 'Do all steps for me'),
    );
    const note = h('p', { class: 'fine', role: 'status' });
    const box = h(
      'section',
      { class: 'made' },
      h(
        'div',
        { class: 'row' },
        all,
        h('a', { class: 'btn ghost', href: this.def.back }, 'Change what it does'),
      ),
      note,
      h(
        'ol',
        { class: 'made-steps' },
        x.steps.map((s) =>
          h(
            'li',
            {},
            h('h3', {}, s.t),
            h('p', { html: inline(s.md) }),
            s.program &&
              h(
                'details',
                {},
                h('summary', {}, 'What every part of it does'),
                x.program.map((c) =>
                  h(
                    'div',
                    { class: 'made-piece' },
                    h('pre', { tabindex: 0 }, h('code', { html: paint(x.lang, c.code.replace(/^\n+/, '')) })),
                    h('p', { html: inline(c.note) }),
                  ),
                ),
              ),
            items(s.items),
          ),
        ),
      ),
    );
    return box;
  }
  /** Types all commands and writes all files, one after the other, as a person would. */
  async doAll(x, button, note) {
    button.disabled = true;
    let kept = '';
    try {
      if (this.sys.beforeCommand && !(await this.sys.beforeCommand())) return;
      const { fs } = this.sys;
      const at = (p) => p.replace('~', fs.home);
      const say = (t) => {
        note.textContent = t + (kept ? ` Previous program saved in ${kept}.` : '');
      };
      const free = async (t, seconds) => {
        for (let i = 0; i < seconds * 10 && t.busy && !this.closed; i++)
          await new Promise((r) => {
            setTimeout(r, 100);
          });
        return !t.busy;
      };
      // Blocks are changed and tried again and again, so their package is brought up to date. It keeps the
      // program from before, in case somebody has worked on it.
      const again = fs.isDir(at(`~/ros2_ws/src/${x.pkg}`));

      if (again && x.renew) {
        const p = at(`~/ros2_ws/src/${x.path}`);
        const old = fs.isFile(p) ? fs.read(p) : x.text;
        if (old !== x.text) {
          const ext = x.path.split('.').pop();
          let index = 1,
            file;
          do {
            file = `~/${x.node}_before${index === 1 ? '' : '_' + index}.${ext}`;
            index++;
          } while (fs.exists(at(file)));
          fs.put(at(file), old, { sys: false });
          kept = file;
        }
      } else if (again) {
        say(`There is a package ${x.pkg} already. Delete it first with: rm -r ~/ros2_ws/src/${x.pkg}`);

        return;
      }
      for (const s of x.steps) {
        say(`${s.t} …`);
        for (const i of s.items) {
          if (this.closed) return;
          if (again && /^ros2 pkg create /.test(i.c || '')) continue;
          if (i.put) fs.put(at(i.put), i.text, { sys: false });
          else if (i.add) {
            const p = at(i.edit);
            const old = fs.isFile(p) ? fs.read(p) : '';
            if (again && old.includes(i.to)) continue;
            if (!old.includes(i.from)) {
              say('A file is not as expected. Go on by hand from here.');

              return;
            }
            fs.write(
              p,
              old.replace(i.from, () => i.to),
            );
          } else {
            while (this.S.ttys.length < i.t) await this.S.addTerm();
            const t = this.S.ttys[i.t - 1];
            if (!(await free(t, 20))) {
              say(`Terminal ${i.t} is busy. Stop what runs there with Ctrl+C, and press the button again.`);

              return;
            }
            const ran = await this.runIn(i.t, i.c, i);
            if (!ran || this.closed) return;
            // A node runs on. Everything else has to be finished before the next line.
            const node = /^ros2 (run|launch) /.test(i.c);
            await new Promise((r) => {
              setTimeout(r, node ? 2500 : 250);
            });
            if (!node && !(await free(ran, x.lang === 'cpp' ? 300 : 90))) {
              say(`Still waiting for ${i.c}. Check terminal ${i.t} before trying again.`);
              return;
            }
            const entry = ran.log.at(-1);
            if (entry?.line !== i.c || (entry.code !== null && entry.code !== 0)) {
              say(`Stopped at ${i.c}. Check terminal ${i.t}, fix the error and try again.`);
              return;
            }
          }
        }
        if (s.program) await this.views.get('files')?.view.show(at(`~/ros2_ws/src/${x.path}`));
      }
      say(`Done. Your node runs in terminal 1. Change the program, build again, and start it again.`);
    } catch (e) {
      note.textContent =
        `Could not finish the project. ${e.message}. Check Files and try again.` +
        (kept ? ` Previous program saved in ${kept}.` : '');
    } finally {
      button.disabled = false;
    }
  }
  // Serialize quick presses, including requests made while a launch is starting.
  sample(x) {
    const session = this.S;
    const run = async () => {
      if (this.closed || this.S !== session) return;
      const terms = session.ttys;
      const ready = (step) => step.ready?.(this.sys, terms[step.t - 1]);
      const active = (step) => terms.find((t) => t.busy && t.title === step.c);
      const ask = (question, action, detail) =>
        new Promise((resolve) => {
          const d = fileSheet(
            question,
            h('p', {}, detail),
            h(
              'div',
              { class: 'row' },
              fileButton(action, () => d.close('yes'), 'btn'),
              fileButton('Cancel', () => d.close()),
            ),
          );
          d.addEventListener('close', () => resolve(d.returnValue === 'yes'), { once: true });
        });
      if (x.record) {
        const rec = active(x.record);
        if (rec) {
          if (
            !(await ask(
              'Stop recording?',
              'Stop and show info',
              'The recording needs to finish before you can read it.',
            ))
          )
            return;
          rec.interrupt();
        } else if (
          !this.sys.fs.isFile(this.sys.fs.abs('my_drive/metadata.yaml', terms[x.t - 1]?.shell.cwd))
        ) {
          if (
            await ask(
              'This needs a recording. Start it for you?',
              'Start recording',
              'Run this step again when you want to stop.',
            )
          )
            this.sample(x.record);
          return;
        }
      }
      const missing = this.def.missingSteps(x, this.sys, terms);
      const start = missing.filter((dep) => !active(dep));
      if (
        start.length &&
        !(await ask(
          'This needs ' + start[0].label + '. Start it for you?',
          'Start it',
          start.map((dep) => 'Terminal ' + dep.t + ' · ' + dep.c).join('\n'),
        ))
      )
        return;
      for (const dep of missing) {
        if (this.closed || this.S !== session) return;
        if (ready(dep)) continue;
        if (!active(dep) && !(await this.runIn(dep.t, dep.c))) return;
        const t = active(dep) || terms[dep.t - 1];
        if (t?.busy && t.title !== dep.c) return;
        const until = performance.now() + 120000;
        while (!ready(dep) && t?.busy && performance.now() < until) {
          if (this.closed || this.S !== session) return;
          await new Promise((resolve) => setTimeout(resolve, 80));
        }
        if (!ready(dep)) {
          toast('Still waiting for ' + dep.label + '. Check terminal ' + dep.t + ' and try again.');
          return;
        }
      }
      if (this.closed || this.S !== session) return;
      await this.runIn(x.t, x.c, x);
    };
    this.sampleQueue = (this.sampleQueue || Promise.resolve())
      .then(run)
      .catch((e) =>
        toast('This sample stopped. ' + e.message + ' Check the terminal before running it again.'),
      );
  }
  recipes() {
    const one = (r) =>
      h(
        'details',
        { open: r.open },
        h('summary', {}, r.t),
        h('div', { class: 'prose', html: md(r.md) }),
        h(
          'div',
          { class: 'cmds' },
          r.cmds.map((x, i) => [r.labels && h('b', {}, i + 1 + '. ' + r.labels[i]), this.cmd(x, true)]),
        ),
      );
    // What is installed is asked from the computer itself, when somebody looks.
    const all = h(
      'details',
      {
        ontoggle: () => {
          if (!all.open || all.childElementCount > 1) return;
          const own = [...this.sys.pkgs.values()]
            .map((k) => [k, Object.keys(k.execs || {}), Object.keys(k.launch || {})])
            .filter(([, a, b]) => a.length || b.length)
            .sort((a, b) => a[0].name.localeCompare(b[0].name));
          const start = (c) =>
            h(
              'button',
              {
                type: 'button',
                class: 'mini',
                title: c,
                onclick: () => {
                  const free = this.S.ttys.findIndex((t) => !t.busy);
                  this.runIn(free < 0 ? this.S.ttys.length + 1 : free + 1, c);
                },
              },
              icon('play', 13),
              c.split(' ').pop(),
            );
          all.append(
            h(
              'p',
              {},
              `${this.sys.pkgs.size} packages are installed. These have programs that you can start. For what they need, read their page in the ROS documentation.`,
            ),
            h(
              'ul',
              { class: 'installed' },
              own.map(([k, ex, la]) =>
                h(
                  'li',
                  {},
                  h('b', {}, k.name),
                  h('span', {}, k.desc),
                  h(
                    'div',
                    {},
                    ex.map((x) => start(`ros2 run ${k.name} ${x}`)),
                    la.map((x) => start(`ros2 launch ${k.name} ${x}`)),
                  ),
                ),
              ),
            ),
          );
        },
      },
      h('summary', {}, 'Everything that is installed'),
    );
    return h(
      'div',
      { class: 'recipes' },
      this.def.groups.map((g) => [h('h2', {}, g.t), g.recipes.map(one)]),
      h('h2', {}, 'All programs'),
      all,
    );
  }
}
export { $ };
