// Drafts belong to an open editor, while the simulated filesystem belongs to
// every shell on this host. Nothing in this module needs a DOM.
import { dirname } from '../engine/vfs.js';

export const inside = (path, dir) => path === dir || path.startsWith(dir + '/');
export function destination(fs, input, base) {
  const path = fs.abs(input.trim(), base);
  if (!input.trim() || /[\0-\x1f]/.test(input) || !path.startsWith(fs.home + '/'))
    throw Error('Choose a name inside your home folder.');
  if (fs.exists(path)) throw Error('That name is taken. Choose another name.');
  return path;
}
export class FileTabs {
  constructor(fs, update = () => {}) {
    this.fs = fs;
    this.update = update;
    this.tabs = [];
    this.off = fs.onChange((p, e) => this.changed(p, e));
  }
  open(path) {
    const other = this.tabs.find((t) => t.path === path);
    if (other) return other;
    const text = this.fs.read(path);
    const tab = { path, text, base: text, file: this.fs.node(path), dirty: false, conflict: false };
    this.tabs.push(tab);
    return tab;
  }
  restore(list) {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      const { path, text } = item || {};
      if (
        typeof path !== 'string' ||
        typeof text !== 'string' ||
        this.fs.abs(path) !== path ||
        !inside(path, this.fs.home)
      )
        continue;
      this.tabs.push({ path, text, dirty: true, conflict: true });
    }
  }
  recovery() {
    return this.tabs.filter((t) => t.dirty).map(({ path, text }) => ({ path, text }));
  }
  edit(t, text) {
    clearTimeout(t.timer);
    t.text = text;
    t.dirty = t.conflict || text !== t.base;
    if (t.dirty && !t.conflict) t.timer = setTimeout(() => this.save(t), 350);
    this.update(t, 'edit');
  }
  current(t) {
    try {
      return this.fs.isFile(t.path) ? this.fs.read(t.path) : null;
    } catch {
      return null;
    }
  }
  changed(p, e) {
    if (e?.kind === 'move') {
      // A rename may replace another open file. Keep any unsaved destination
      // draft for comparison. A clean displaced tab can be closed safely.
      for (const t of [...this.tabs]) {
        if (!inside(t.path, e.to)) continue;
        const source = this.tabs.find((other) => other.path === e.from + t.path.slice(e.to.length));
        if (!source || source === t) continue;
        if (!t.dirty) this.close(t);
        else if (!source.dirty) this.close(source);
      }
    }
    for (const t of [...this.tabs]) {
      if (this.writing === t) continue;
      const moved = e?.kind === 'move' && inside(t.path, e.from);
      if (!moved && !inside(t.path, p) && this.fs.node(p) !== t.file) continue;
      if (moved) {
        t.previous = t.path;
        t.path = e.to + t.path.slice(e.from.length);
      }
      const text = this.current(t);
      if (t.dirty) {
        if (moved || t.conflict || text !== t.base || this.fs.node(t.path) !== t.file) this.conflict(t);
      } else if (text === null) this.close(t);
      else {
        const reload = text !== t.text || moved;
        t.file = this.fs.node(t.path);
        t.base = t.text = text;
        if (reload) this.update(t, 'reload');
      }
    }
  }
  conflict(t) {
    clearTimeout(t.timer);
    t.conflict = true;
    t.refresh?.();
    this.update(t, 'conflict');
    return false;
  }
  save(t) {
    clearTimeout(t.timer);
    if (!t.dirty) return true;
    if (t.conflict || t.file !== this.fs.node(t.path) || t.base !== this.current(t)) return this.conflict(t);
    return this.write(t);
  }
  write(t) {
    this.writing = t;
    try {
      this.fs.write(t.path, t.text);
      t.file = this.fs.node(t.path);
      t.base = t.text;
      t.dirty = t.conflict = false;
      t.error = null;
      this.update(t, 'save');
      return true;
    } catch (e) {
      t.error = e.message;
      this.update(t, 'error');
      return false;
    } finally {
      this.writing = null;
    }
  }
  flush() {
    let ok = true;
    for (const t of this.tabs) if (!t.conflict && !this.save(t)) ok = false;
    return ok && !this.tabs.some((t) => t.conflict);
  }
  snapshot(t) {
    return { path: t.path, file: this.fs.node(t.path), disk: this.current(t), draft: t.text };
  }
  resolve(t, snapshot, choice) {
    const now = this.snapshot(t);
    if (Object.keys(now).some((k) => snapshot[k] !== now[k])) return this.conflict(t);
    if (choice === 'draft') return this.write(t);
    if (choice === 'both') {
      const stem = t.path.replace(/(\.[^./]+)?$/, '.draft$1');
      let copy = stem;
      for (let i = 2; this.fs.exists(copy); i++) copy = stem.replace(/\.draft(?=\.|$)/, '.draft-' + i);
      if (!this.fs.isDir(dirname(copy))) copy = destination(this.fs, copy.split('/').pop(), this.fs.home);
      this.fs.write(copy, t.text);
      this.open(copy);
      this.update(t, 'save');
    }
    if (now.disk === null) this.close(t);
    else {
      t.dirty = t.conflict = false;
      t.text = t.base = now.disk;
      t.file = now.file;
      this.update(t, 'reload');
    }
    return true;
  }
  close(t) {
    clearTimeout(t.timer);
    this.tabs = this.tabs.filter((item) => item !== t);
    this.update(t, 'close');
  }
  destroy() {
    this.off();
    for (const t of this.tabs) clearTimeout(t.timer);
  }
}
