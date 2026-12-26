// The code editor: a file list, a CodeMirror document, and lines that light up
// when the running node executes them.
import { h, icon } from './dom.js';
import { basename, dirname } from '../engine/vfs.js';

let cm = null;
const load = () => (cm ??= import('../../vendor/codemirror.js'));
// Files that would only be in the way. Whoever repairs a workspace sees more of them.
const LESS = /\/(\.ros|\.git)(\/|$)|\.(pgm|mcap)$|\/test\/test_(copyright|flake8|pep257)\.py$/;
const SKIP =
  /\/(build|log|\.ros|\.git)(\/|$)|\/install(\/|$)|\.(pgm|mcap)$|\/\.bashrc$|\/resource\/\w+$|\/test\/test_(copyright|flake8|pep257)\.py$/;

export class Files {
  constructor(el, sys, { onSave, onPick, all = false } = {}) {
    this.el = el;
    this.sys = sys;
    this.fs = sys.fs;
    this.onSave = onSave;
    this.onPick = onPick;
    this.all = all;
    this.open = null;
    this.tree = h('div', { class: 'files-tree', role: 'tree', 'aria-label': 'Files' });
    this.name = h('bdi', { dir: 'ltr' });
    this.state = h('span', { class: 'files-state', role: 'status' });
    this.host = h('div', { class: 'files-code' });
    this.none = h('p', { class: 'files-none' }, 'Pick a file on the left, or press New file.');
    el.classList.add('files');
    el.append(
      this.tree,
      h(
        'div',
        { class: 'files-main' },
        h(
          'div',
          { class: 'files-bar' },
          h(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              'aria-label': 'Show or hide the file list',
              onclick: () => {
                this.picked = true;
                el.classList.toggle('no-tree');
              },
            },
            icon('file', 18),
          ),
          h('span', { class: 'files-name' }, this.name),
          this.state,
        ),
        this.none,
        this.host,
      ),
    );
    this.host.hidden = true;
    this.newOne = h('div', { class: 'files-new' });
    this.offerNew();
    // In a narrow pane the code matters more than the list. The button brings it back.
    this.ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      if (w && !this.picked) el.classList.toggle('no-tree', w < 600 && !!this.open);
    });
    this.ro.observe(el);
    this.off = [
      this.fs.onChange((p) => {
        if (p === this.open && !this.writing) this.reload();
        this.list();
      }),
      sys.on('edit', (e) => {
        if (e.fs === this.fs) this.show(e.path);
      }),
      sys.on('pycb', (e) => this.glow(e)),
      sys.on('colcon', () => this.stale()),
    ];
    this.list();
  }
  list() {
    if (this.t) return;
    this.t = setTimeout(() => {
      this.t = 0;
      this.draw();
    }, 80);
  }
  draw() {
    const { el } = this;
    const rows = [];
    this.fs.walk(this.fs.home, (p, n, d) => {
      if (d && this.all && n.c && /\/(build|install|log)$/.test(p)) {
        rows.push([p, true, d]); // the folder is there, but nobody edits files in it
        return false;
      }
      if (d && (this.all ? LESS : SKIP).test(p)) return false;
      if (d && basename(p) !== '.keep') rows.push([p, !!n.c, d]);
      return true;
    });
    if (!rows.length) {
      this.tree.replaceChildren(this.newOne, h('p', { class: 'files-none' }, 'No files yet.'));
      return;
    }
    this.tree.replaceChildren(
      this.newOne,
      ...rows.map(([p, dir, d]) =>
        dir
          ? h('div', { class: 'dir', style: { '--d': d } }, `${basename(p)}/`)
          : h(
              'button',
              {
                type: 'button',
                role: 'treeitem',
                class: p === this.open ? 'on' : '',
                style: { '--d': d },
                title: p,
                onclick: () => {
                  this.show(p);
                  this.onPick?.(p);
                  if (el.clientWidth < 600) {
                    this.picked = false;
                    el.classList.add('no-tree');
                  }
                },
              },
              basename(p),
            ),
      ),
    );
  }
  offerNew() {
    this.newOne.replaceChildren(
      h(
        'button',
        { type: 'button', class: 'mini', onclick: () => this.askNew() },
        icon('plus', 15),
        'New file',
      ),
    );
  }
  /** Where a new file belongs, most probably: beside the open one, or where the programs of a package are. */
  folder() {
    const { fs } = this;
    if (this.open) return dirname(this.open);
    const k = fs.files(fs.home).findLast((p) => /\/src\/.*\/package\.xml$/.test(p));
    if (!k) return fs.home;
    const dir = dirname(k);
    const inner = `${dir}/${basename(dir)}`;
    return fs.isDir(inner) ? inner : fs.isDir(`${dir}/src`) ? `${dir}/src` : dir;
  }
  askNew() {
    const { fs } = this;
    const say = h('p', { class: 'fine', role: 'alert' });
    const box = h('input', {
      type: 'text',
      'aria-label': 'Folder and name of the new file',
      value: `${this.folder().replace(fs.home, '~')}/`,
      autocomplete: 'off',
      autocapitalize: 'off',
      spellcheck: false,
      onkeydown: (e) => {
        if (e.key === 'Escape') this.offerNew();
      },
    });
    const make = (e) => {
      e.preventDefault();
      const name = box.value.trim();
      const path = (
        name.startsWith('~') ? name.replace('~', fs.home) : name.startsWith('/') ? name : `${fs.home}/${name}`
      ).replace(/\/+/g, '/');
      if (path.endsWith('/') || /\s/.test(path) || !path.startsWith(`${fs.home}/`))
        say.textContent = 'Write a name at the end, without blanks.';
      else if (fs.exists(path)) say.textContent = 'There is a file with this name already.';
      else {
        fs.put(path, '', { sys: false });
        this.offerNew();
        this.onSave?.();
        this.show(path).then(() => this.view?.focus());
      }
    };
    this.newOne.replaceChildren(
      h(
        'form',
        { onsubmit: make },
        box,
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'submit', class: 'mini' }, 'Make it'),
          h('button', { type: 'button', class: 'mini', onclick: () => this.offerNew() }, 'Cancel'),
        ),
        say,
      ),
    );
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }
  async show(path, line) {
    if (!this.fs.isFile(path)) return;
    const M = await load();
    if (this.dirty) this.save(); // the last letters in the file before
    this.open = path;
    if (!this.picked && this.el.clientWidth && this.el.clientWidth < 600) this.el.classList.add('no-tree');
    this.none.hidden = true;
    this.host.hidden = false;
    this.name.textContent = path.replace(this.fs.home, '~');
    const ext = path.split('.').pop();
    const text = this.fs.read(path);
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
    const state = M.EditorState.create({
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
            this.dirty = true;
            this.state.textContent = 'Saving…';
            clearTimeout(this.st);
            this.st = setTimeout(() => this.save(), 350);
          }
        }),
        M.EditorView.contentAttributes.of({ 'aria-label': `Editor: ${basename(path)}`, tabindex: '0' }),
        M.EditorView.theme({ '&': { height: '100%' } }, { dark: true }),
      ],
    });
    if (this.view) this.view.setState(state);
    else this.view = new M.EditorView({ state, parent: this.host });
    this.M = M;
    for (const ms of [60, 700]) setTimeout(() => this.view?.requestMeasure(), ms);
    if (line)
      this.view.dispatch({
        selection: { anchor: this.view.state.doc.line(Math.min(line, this.view.state.doc.lines)).from },
        scrollIntoView: true,
      });
    this.draw();
    this.stale();
  }
  reload() {
    if (!this.view || !this.fs.isFile(this.open)) return;
    const t = this.fs.read(this.open);
    if (t === this.view.state.doc.toString()) return;
    this.loading = true;
    this.view.dispatch({ changes: { from: 0, to: this.view.state.doc.length, insert: t } });
    this.loading = false;
    this.stale();
  }
  save(now) {
    clearTimeout(this.st);
    this.dirty = false;
    if (!this.view || !this.open) return;
    const t = this.view.state.doc.toString();
    if (!this.fs.isDir(dirname(this.open))) return;
    this.writing = true;
    if (!this.fs.isFile(this.open) || this.fs.read(this.open) !== t) this.fs.write(this.open, t);
    this.writing = false;
    this.stale(now);
    this.onSave?.();
  }
  // Reminds people that a running node uses the last build, not this text.
  stale() {
    if (!this.open) return;
    const m = /^(.*)\/src\/(?:.*\/)?([\w]+)\/([\w]+)\/([\w./]+\.py)$/.exec(this.open);
    let s = 'Saved';
    if (m) {
      const inst = `${m[1]}/install/${m[2]}/lib/python3.14/site-packages/${m[3]}/${m[4]}`;
      if (this.fs.isFile(inst) && this.fs.read(inst) !== this.fs.read(this.open))
        s = 'Saved. Changed since the last build';
    }
    this.state.textContent = s;
    this.state.classList.toggle('warn', s !== 'Saved');
  }
  glow({ file, first, last }) {
    if (!this.view || !this.open || this.el.offsetParent === null) return;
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
    this.ro.disconnect();
    this.off.forEach((f) => f());
    clearTimeout(this.gt);
    if (this.dirty) this.save();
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
