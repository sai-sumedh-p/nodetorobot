// One CodeMirror view, with independent document state and history per open file.
import { h, icon } from './dom.js';
import { basename, dirname } from '../engine/vfs.js';
import { TreeView } from './sysviews.js';
import { picture, preview } from './picture.js';
import { FileTabs } from './file-tabs.js';
import { FileActions, button, compare, sheet } from './file-actions.js';
let cm = null;
const load = () => (cm ??= import('../../vendor/codemirror.js'));

export class Files {
  constructor(el, sys, { onSave, onPick, tty, terminal, run, drafts } = {}) {
    Object.assign(this, { el, sys, onSave, onPick, tty, terminal, run });
    this.models = new Map();
    this.chosen = false;
    this.fs = sys.fs;
    this.actions = new FileActions(this);
    const side = h('div', { class: 'files-tree' });
    this.undo = button('Undo delete', () => this.actions.restore());
    this.undo.hidden = true;
    this.where = h('div', { class: 'file-location' });
    const target = () => this.tree.selected || this.open || this.fs.home;
    const create = (name) => this.actions.act(name, this.tree.selected || this.open || this.folder());
    const tools = h(
      'div',
      { class: 'file-tools' },
      button('New file', () => create('New file')),
      button('New folder', () => create('New folder')),
      button('Actions', () => this.actions.menu(target())),
      this.undo,
    );
    side.append(tools, this.where);
    this.tree = new TreeView(side, sys, {
      tty,
      select: (p, folder) => {
        if (folder) this.draw();
        else {
          this.show(p).then(() => this.onPick?.(p));
        }
      },
      action: (name, path) => this.actions.act(name, path),
      menu: (path) => {
        this.tree.selected = path;
        this.actions.menu(path);
      },
    });
    this.name = h('bdi', { dir: 'ltr' });
    this.state = h('span', { class: 'files-state', role: 'status' });
    this.host = h('div', { class: 'files-code', hidden: true });
    this.preview = h('div', { class: 'files-picture', hidden: true });
    this.none = h(
      'div',
      { class: 'files-none' },
      h('p', {}, 'Choose a file from the list or start writing in a new file.'),
      button('Create a file', () => create('New file')),
    );
    this.tabs = h('div', { class: 'file-tabs', role: 'group', 'aria-label': 'Open files' });
    this.runBtn = button(
      'Run',
      async () => {
        if (await this.prepare()) this.run?.(this.open, this.fs);
      },
      'mini go',
    );
    this.check = button('Compare', () => this.review());
    this.check.hidden = this.runBtn.hidden = true;
    this.toggle = h(
      'button',
      {
        class: 'icon-btn',
        type: 'button',
        'aria-label': 'Show or hide the file list',
        onclick: () => {
          this.chosen = !el.classList.contains('no-tree');
          this.fold(this.chosen);
        },
      },
      icon('folder', 18),
    );
    el.classList.add('files', 'workspace-files');
    el.append(
      side,
      h(
        'div',
        { class: 'files-main' },
        h(
          'div',
          { class: 'files-bar' },
          this.toggle,
          h('span', { class: 'files-name' }, this.name),
          this.state,
          this.check,
          this.runBtn,
        ),
        this.tabs,
        this.none,
        this.host,
        this.preview,
      ),
    );
    this.ro = new ResizeObserver(() => {
      if (!this.tab && el.clientWidth) this.fold(false);
      else if (el.clientWidth && this.narrow !== el.clientWidth < 600) {
        this.narrow = el.clientWidth < 600;
        this.fold(this.narrow || this.chosen);
      }
      this.view?.requestMeasure();
    });
    this.ro.observe(el);
    this.before = () => this.prepare();
    sys.beforeCommand = this.before;
    this.off = [
      sys.on('edit', (e) => this.show(e.path, null, e.fs)),
      sys.on('pycb', (e) => this.glow(e)),
      sys.on('colcon', () => this.status()),
    ];
    this.model(this.fs).restore(drafts);
    this.draw();
    if (this.model(this.fs).tabs.length) {
      this.select(this.model(this.fs).tabs[0]);
      this.review();
    }
  }
  get open() {
    return this.tab?.path || null;
  }
  // Suggest the most recent package until the learner chooses a folder.
  folder() {
    const { fs } = this;
    const manifest = fs.files(fs.home).findLast((p) => /\/src\/.*\/package\.xml$/.test(p));
    if (!manifest) return fs.home;
    const dir = dirname(manifest);
    const inner = dir + '/' + basename(dir);
    return fs.isDir(inner) ? inner : fs.isDir(dir + '/src') ? dir + '/src' : dir;
  }
  get dirty() {
    return this.tab?.dirty;
  }
  model(fs) {
    if (!this.models.has(fs)) {
      const m = new FileTabs(fs, (t, event) => this.changed(m, t, event));
      this.models.set(fs, m);
      this.off.push(fs.onChange(() => this.list()));
    }
    return this.models.get(fs);
  }
  fold(hide) {
    this.el.classList.toggle('no-tree', hide);
    this.toggle.setAttribute('aria-expanded', String(!hide));
  }
  list() {
    if (!this.t)
      this.t = setTimeout(() => {
        this.t = null;
        this.draw();
      }, 45);
  }
  draw() {
    const { shell } = this.tty?.() || {};
    this.where.textContent =
      (shell?.host === 'robot' ? 'Robot' : 'Home') +
      '  ' +
      (shell?.cwd || this.fs.home).replace(this.fs.home, '~');
    this.where.title = shell?.cwd || this.fs.home;
    this.tree.draw(this.fs, this.open);
    this.drawTabs();
  }
  frame() {
    const shell = this.tty?.()?.shell;
    if (!shell) return;
    const id = shell.host + shell.cwd;
    if (id === this.lastFolder) return;
    this.lastFolder = id;
    if (shell.fs.root !== this.fs.root) {
      this.fs = shell.fs;
      this.tree.selected = null;
      this.select(this.model(this.fs).tabs.at(-1));
    }
    this.draw();
  }
  drawTabs() {
    const m = this.model(this.fs);
    this.tabs.replaceChildren(
      ...m.tabs.map((t) => {
        const name = basename(t.path);
        return h(
          'span',
          { class: 'file-tab' + (t === this.tab ? ' current' : '') },
          h(
            'button',
            {
              type: 'button',
              title: t.path,
              'aria-pressed': String(t === this.tab),
              onclick: () => this.select(t),
            },
            t.dirty && h('i', { 'aria-label': t.conflict ? 'Conflict' : 'Unsaved' }),
            name,
          ),
          h(
            'button',
            {
              type: 'button',
              'aria-label': 'Close ' + name,
              onclick: async () => {
                if (await this.prepare()) m.close(t);
              },
            },
            icon('x', 14),
          ),
        );
      }),
    );
    this.tabs.querySelector('.current')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    this.status();
  }
  status() {
    const t = this.tab;
    this.name.textContent = this.open?.replace(this.fs.home, '~') || 'Files';
    this.check.hidden = !this.conflicted();
    this.runBtn.hidden = !this.run || !t || !/\.(py|cpp)$/.test(this.open);
    let s = t?.conflict ? 'Conflict' : t?.error ? 'Save failed' : t?.dirty ? 'Unsaved' : t ? 'Saved' : '';
    if (s === 'Saved') {
      const m = /^(.*)\/src\/(?:.*\/)?([\w]+)\/([\w]+)\/([\w./]+\.py)$/.exec(this.open);
      if (m) {
        const inst = m[1] + '/install/' + m[2] + '/lib/python3.14/site-packages/' + m[3] + '/' + m[4];
        if (this.fs.isFile(inst) && this.fs.read(inst) !== t.text) s = 'Saved · rebuild needed';
      }
    }
    this.state.textContent = s;
    this.state.classList.toggle('warn', !!t?.dirty);
  }
  error(text) {
    const d = sheet(
      'Check the file',
      h('p', {}, text),
      button('Close', () => d.close()),
    );
  }
  saved() {
    this.onSave?.();
    this.list();
  }
  changed(m, t, event) {
    if (event === 'reload') {
      if (t === this.tab && (picture(t.path) || picture(t.previous || ''))) {
        this.rendered = null;
        t.state = null;
        this.select(t);
      } else if (t === this.tab && t === this.rendered && this.view) {
        this.loading = true;
        this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: t.text } });
        this.loading = false;
      } else t.state = null;
    }
    if (event === 'close' && t === this.tab) this.select(m.tabs.at(-1));
    if (event === 'save') this.saved();
    if (event === 'error') this.error(t.error + '. Check permissions or download a copy.');
    if (event === 'conflict' && !this.reviewing)
      queueMicrotask(() => {
        if (!this.dead && this.conflicted()) this.review();
      });
    if (event !== 'edit' || this.lastDirty !== t.dirty) this.drawTabs();
    this.lastDirty = t.dirty;
  }
  conflicted() {
    for (const m of this.models.values()) if (m.tabs.some((t) => t.conflict)) return true;
    return false;
  }
  prepare() {
    let ready = true;
    for (const m of this.models.values()) if (!m.flush()) ready = false;
    return this.conflicted() ? this.review() : ready;
  }
  review() {
    if (!this.reviewing)
      this.reviewing = (async () => {
        for (const m of this.models.values())
          for (const t of [...m.tabs]) {
            if (t.conflict && !(await compare(m, t))) return false;
            if (this.dead) return false;
          }
        this.draw();
        return [...this.models.values()].every((m) => m.flush());
      })().finally(() => (this.reviewing = null));
    return this.reviewing;
  }
  save() {
    if (this.tab?.conflict) return this.review();
    if (this.tab) this.model(this.fs).save(this.tab);
  }
  async show(path, line, fs = this.fs) {
    if (!fs.isFile(path)) return;
    try {
      const t = this.model(fs).open(path);
      this.fs = fs;
      await this.select(t, line);
    } catch (e) {
      this.error(e.message + '. Check file permissions and try again.');
    }
  }
  async select(doc, line) {
    if (this.tab && this.tab === this.rendered && this.view) this.tab.state = this.view.state;
    this.tab = doc;
    this.none.hidden = !!doc;
    this.host.hidden = !doc || picture(doc.path);
    this.preview.hidden = !doc || !picture(doc.path);
    this.preview.replaceChildren();
    if (!doc) {
      this.fold(false);
      this.draw();
      return;
    }
    const path = doc.path;
    this.tree.reveal(path);
    this.fold((this.el.clientWidth > 0 && this.el.clientWidth < 600) || this.chosen);
    this.draw();
    if (picture(path)) return preview(this, doc);
    const M = await load();
    if (this.dead || doc !== this.tab) return;
    const text = doc.text;
    const ext = path.split('.').pop();
    const lang = {
      py: M.python,
      xml: M.xml,
      urdf: M.xml,
      xacro: M.xml,
      launch: M.xml,
      yaml: M.yaml,
      yml: M.yaml,
      cpp: M.cpp,
      hpp: M.cpp,
    }[ext];
    const t = M.tags;
    const { effect, field } = glowField(M);
    this.effect = effect;
    const style = M.HighlightStyle.define([
      { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#ffcf4a' },
      { tag: [t.string, t.special(t.string)], color: '#7fe3b8' },
      { tag: [t.comment, t.meta], color: '#9a9da3' },
      { tag: [t.number, t.bool, t.null], color: '#ffac7d' },
      { tag: [t.function(t.variableName), t.function(t.propertyName)], color: '#9db6ff' },
      { tag: [t.className, t.typeName, t.tagName, t.definition(t.variableName)], color: '#f7a8c6' },
      { tag: [t.attributeName, t.propertyName], color: '#8be2d8' },
      { tag: t.self, color: '#ffac7d' },
    ]);
    const state =
      doc.state ||
      M.EditorState.create({
        doc: text,
        extensions: [
          M.lineNumbers(),
          M.highlightActiveLine(),
          M.highlightActiveLineGutter(),
          M.history(),
          M.drawSelection(),
          M.indentOnInput(),
          M.bracketMatching(),
          M.closeBrackets(),
          M.highlightSelectionMatches(),
          M.indentUnit.of(ext === 'py' ? '    ' : '  '),
          M.EditorState.tabSize.of(4),
          M.syntaxHighlighting(style),
          M.keymap.of([
            ...M.closeBracketsKeymap,
            ...M.defaultKeymap,
            ...M.historyKeymap,
            ...M.searchKeymap,
            M.indentWithTab,
            {
              key: 'Mod-s',
              run: () => {
                this.save(true);
                return true;
              },
              preventDefault: true,
            },
          ]),
          ...(lang ? [lang()] : []),
          field,
          M.EditorView.updateListener.of((u) => {
            if (u.docChanged && !this.loading) {
              this.model(this.fs).edit(doc, u.state.doc.toString());
            }
          }),
          M.EditorView.contentAttributes.of({ 'aria-label': `Editor: ${basename(path)}`, tabindex: '0' }),
          M.EditorView.theme({ '&': { height: '100%' } }, { dark: true }),
        ],
      });
    if (this.view) this.view.setState(state);
    else this.view = new M.EditorView({ state, parent: this.host });
    this.rendered = doc;
    this.M = M;
    for (const ms of [60, 700]) setTimeout(() => this.view?.requestMeasure(), ms);
    if (line)
      this.view.dispatch({
        selection: { anchor: this.view.state.doc.line(Math.min(line, this.view.state.doc.lines)).from },
        scrollIntoView: true,
      });
    this.draw();
    this.status();
  }
  glow({ file, first, last }) {
    if (!this.view || !this.open || picture(this.open) || this.dirty || this.el.offsetParent === null) return;
    const same =
      file === this.open ||
      (basename(file) === basename(this.open) &&
        this.fs.isFile(file) &&
        this.fs.read(file) === this.fs.read(this.open));
    if (!same) {
      this.follow(file);
      return;
    }
    const now = performance.now();
    if (now - (this.lit || 0) < 90) return;
    this.lit = now;
    const d = this.view.state.doc;
    if (first > d.lines) return;
    this.view.dispatch({ effects: this.effect.of([first, Math.min(last, d.lines)]) });
    clearTimeout(this.gt);
    this.gt = setTimeout(() => this.view?.dispatch({ effects: this.effect.of(null) }), 160);
  }
  // Someone who just edited setup.py and starts the node wants to see the node.
  follow(file) {
    if (!/\/(setup\.(py|cfg)|package\.xml)$/.test(this.open) || this.followed === file) return;
    this.followed = file;
    const tail = file.split('/').slice(-2).join('/');
    const src = this.fs.files(this.fs.home).find((p) => p.includes('/src/') && p.endsWith(`/${tail}`));
    if (src) this.show(src);
  }
  destroy() {
    this.dead = true;
    if (this.sys.beforeCommand === this.before) delete this.sys.beforeCommand;
    clearTimeout(this.gt);
    clearTimeout(this.t);
    for (const m of this.models.values()) {
      m.flush();
      m.destroy();
    }
    this.ro.disconnect();
    this.off.forEach((f) => f());
    this.view?.destroy();
    this.view = null;
  }
}
let glowOnce = null;
function glowField(M) {
  if (glowOnce) return glowOnce;
  const effect = M.StateEffect.define();
  const deco = M.Decoration.line({ class: 'cm-lit' });
  const field = M.StateField.define({
    create: () => M.Decoration.none,
    update(v, tr) {
      v = v.map(tr.changes);
      for (const e of tr.effects)
        if (e.is(effect)) {
          if (!e.value) return M.Decoration.none;
          const b = new M.RangeSetBuilder();
          for (let i = e.value[0]; i <= e.value[1]; i++) {
            const l = tr.state.doc.line(i);
            b.add(l.from, l.from, deco);
          }
          return b.finish();
        }
      return v;
    },
    provide: (f) => M.EditorView.decorations.from(f),
  });
  return (glowOnce = { effect, field });
}
