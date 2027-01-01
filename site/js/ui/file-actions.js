import { h } from './dom.js';
import { dirname, basename } from '../engine/vfs.js';
import { destination, inside } from './file-tabs.js';
import { readUpload, contents } from './picture.js';
import { pickFiles } from './tools.js';
import { save, zip } from '../data/zip.js';

export function sheet(title, ...parts) {
  const d = h(
    'dialog',
    { class: 'sheet file-sheet', 'aria-label': title, onclose: () => d.remove() },
    h('h2', {}, title),
    ...parts,
  );
  document.body.append(d);
  d.showModal();
  return d;
}
export const button = (name, click, cls = 'mini') =>
  h('button', { type: 'button', class: cls, onclick: click }, name);
export function compare(model, t) {
  let snapshot = model.snapshot(t);
  return new Promise((resolve) => {
    const side = (name, text) => h('div', {}, h('b', {}, name), h('pre', { tabindex: 0 }, text));
    const message = h('p', { role: 'alert', class: 'file-error' });
    const choose = (key) => {
      try {
        if (!model.resolve(t, snapshot, key)) {
          if (t.error) {
            message.textContent = t.error + '. Save both or download your draft.';
            return;
          }
          d.close('refresh');
        } else d.close('resolved');
      } catch (e) {
        message.textContent = e.message + ' Choose Decide later and download your draft before trying again.';
      }
    };
    const d = sheet(
      'Which version do you want?',
      h('p', {}, t.previous ? 'Moved from ' + t.previous + ' to ' + t.path : t.path),
      h(
        'div',
        { class: 'file-compare' },
        side('Your draft', t.text),
        side('Terminal version', snapshot.disk ?? 'File removed or unreadable.'),
      ),
      message,
      h(
        'div',
        { class: 'row' },
        button('Keep my draft', () => choose('draft'), 'btn'),
        button('Use terminal version', () => choose('terminal'), 'btn ghost'),
      ),
      h(
        'div',
        { class: 'row' },
        button('Save both', () => choose('both')),
        button('Decide later', () => d.close()),
      ),
    );
    d.classList.add('versions');
    // Redirection may truncate first, then write several chunks. Keep both
    // panes current even while the learner has the dialog open.
    const opened = performance.now();
    t.refresh = () => {
      const next = model.snapshot(t);
      if (next.disk === snapshot.disk && next.path === snapshot.path && next.file === snapshot.file) return;
      snapshot = next;
      d.querySelector('p').textContent = t.path;
      d.querySelectorAll('pre')[1].textContent = next.disk ?? 'File removed or unreadable.';
      if (performance.now() - opened > 250)
        message.textContent = 'The terminal version changed again. Check it before choosing.';
    };
    d.addEventListener(
      'close',
      () => {
        delete t.refresh;
        resolve(d.returnValue === 'refresh' ? compare(model, t) : d.returnValue === 'resolved');
      },
      { once: true },
    );
  });
}

export class FileActions {
  constructor(files) {
    this.files = files;
  }
  menu(path) {
    const { fs, terminal } = this.files;
    const folder = fs.isDir(path);
    const dir = folder ? path : dirname(path);
    const actions = [
      'New file',
      'New folder',
      ...(folder && terminal ? ['Open a terminal here'] : []),
      ...(path !== fs.home ? ['Rename', 'Move', 'Copy'] : []),
      'Download',
      ...(path !== fs.home ? ['Delete'] : []),
    ];
    const pick = pickFiles('Upload', (list) => {
      d.close();
      this.upload(list, dir, fs);
    });
    pick.querySelector('button').className = 'mini';
    const d = sheet(
      'File actions',
      h('p', {}, path.replace(fs.home, '~')),
      h(
        'div',
        { class: 'file-options' },
        actions.map((name) =>
          button(name, () => {
            d.close();
            this.act(name, path);
          }),
        ),
        pick,
      ),
      button('Cancel', () => d.close()),
    );
  }
  async upload(list, dir, fs) {
    try {
      for (const f of list) {
        if (f.size > 800000) throw Error('Choose a file under 800 kB.');
        const text = await readUpload(f);
        const path = destination(fs, f.name, dir);
        fs.write(path, text);
        await this.files.show(path, null, fs);
      }
      this.files.saved();
    } catch (e) {
      this.files.error(e.message);
    }
  }
  async act(name, path) {
    const f = this.files;
    const fs = f.fs;
    const dir = fs.isDir(path) ? path : dirname(path);
    if (!(await f.prepare())) return;
    if (name === 'Open a terminal here') return f.terminal(path, fs);
    if (name === 'Download') {
      try {
        if (fs.isFile(path)) save(basename(path), contents(path, fs.read(path)));
        else {
          const items = [];
          fs.walk(path, (p, n) => {
            if (n.c && !fs.can(n, 'r')) throw Error('You cannot read ' + p + '. Choose a readable folder.');
            if (!n.c)
              items.push({
                name: p.slice(dirname(path).length + 1),
                data: contents(p, fs.read(p)),
                exec: n.x,
              });
          });
          save(basename(path) + '.zip', zip(items), 'application/zip');
        }
      } catch (e) {
        f.error(e.message);
      }
      return;
    }
    if (path === fs.home && !name.startsWith('New'))
      return f.error('Choose a file or folder inside your home folder.');
    const remove = name === 'Delete';
    const original = fs.node(path);
    const create = name.startsWith('New');
    const start = name === 'Rename' ? basename(path) : create ? '' : path.replace(fs.home, '~');
    const box = h('input', {
      type: 'text',
      value: start,
      'aria-label': create ? 'Name' : 'New path',
      autocomplete: 'off',
      spellcheck: false,
      required: true,
    });
    const note = h('p', { role: 'alert', class: 'file-error' });
    const go = async (e) => {
      e.preventDefault();
      if (!(await f.prepare())) return;
      try {
        if (remove) {
          // Keep the actual subtree, including permissions and links, for Undo.
          const node = fs.node(path);
          if (!node || node !== original) throw Error('The item changed while this question was open.');
          fs.rm(path, { recursive: true });
          this.undo = { fs, node, path };
          f.undo.hidden = false;
          f.tree.selected = dirname(path);
        } else {
          const base = create ? dir : dirname(path);
          if (name === 'Rename' && box.value.includes('/'))
            throw Error('Enter just a name. Use Move to change folders.');
          const to = destination(fs, box.value, base);
          if (!create && inside(to, path)) throw Error('Choose a destination outside this folder.');
          if (create) {
            if (name === 'New folder') fs.mkdir(to, { parents: true });
            else {
              fs.mkdir(dirname(to), { parents: true });
              fs.write(to, '');
            }
          } else if (name === 'Copy') fs.copy(path, to);
          else fs.move(path, to);
          f.tree.reveal(to);
          if (fs.isFile(to)) await f.show(to, null, fs);
        }
        d.close();
        f.saved();
        f.draw();
        if (!remove && name !== 'New folder') f.view?.focus();
      } catch (err) {
        note.textContent = err.message + ' Check the path and try again.';
      }
    };
    const d = sheet(
      name,
      h(
        'form',
        { onsubmit: go },
        h(
          'p',
          {},
          remove
            ? 'Delete ' + path + ' and everything inside it? You can undo the last deletion.'
            : create
              ? 'In ' + dir
              : 'From ' + path,
        ),
        !remove &&
          h(
            'label',
            {},
            create ? 'Name' : name === 'Rename' ? 'New name' : 'New path, including the name',
            box,
          ),
        note,
        h(
          'div',
          { class: 'row' },
          h('button', { type: 'submit', class: 'btn' }, name),
          button('Cancel', () => d.close()),
        ),
      ),
    );
    if (!remove) {
      box.select();
      box.focus();
    }
  }
  restore() {
    if (!this.undo) return;
    const { fs, node, path } = this.undo;
    try {
      fs.restore(path, node);
      this.files.undo.hidden = true;
      this.undo = null;
      this.files.tree.reveal(path);
      this.files.draw();
      this.files.saved();
    } catch (e) {
      this.files.error(e.message + '. Check the original folder and free the name before undoing.');
    }
  }
}
