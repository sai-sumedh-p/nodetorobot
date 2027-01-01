import { emptyView } from './view-help.js';
// Views for the Linux levels: the folder map with "you are here", the running
// programs, and the history of a Git repository.
import { h, icon } from './dom.js';
import { basename } from '../engine/vfs.js';
import { Repo } from '../engine/git.js';

const every = (ms, fn) => {
  let at = 0;
  return (dt) => {
    at += dt * 1000;
    if (at < ms) return;
    at = 0;
    fn();
  };
};

// Use the active terminal's host and cwd, including a shell on the robot.
export class TreeView {
  constructor(el, sys, { tty, select, action, menu }) {
    Object.assign(this, { el, sys, tty, select, action, menu });
    this.collapsed = new Map();
    this.seen = new Map();
    this.box = h('div', { class: 'file-rows', role: 'tree', 'aria-label': 'Files and folders' });
    el.append(this.box);
  }
  reveal(path) {
    let p = path;
    while (p.includes('/')) {
      p = p.slice(0, p.lastIndexOf('/'));
      this.collapsed.set(p, false);
    }
    this.selected = path;
  }
  draw(fs, open) {
    const { cwd = fs.home, host = 'laptop' } = this.tty?.()?.shell || {};
    const rows = [];
    const home = fs.home;
    const focus = this.box.contains(document.activeElement);
    const original = document.activeElement?.dataset.path;
    const add = (p, n, d) => {
      const folder = !!n.c;
      const muted = /\/(build|install|log|\.git|\.ros)(\/|$)/.test(p);
      const closed = folder && (this.collapsed.get(p) ?? muted);
      const name = p === home ? '~' : basename(p) || '/';
      const here = cwd === p;
      const stamp = n.t + '|' + n.size + '|' + n.m;
      const fresh = this.seen.has(host + p) && stamp !== this.seen.get(host + p);
      this.seen.set(host + p, stamp);
      let timer,
        held = false;
      const clear = () => clearTimeout(timer);
      const item = h(
        'button',
        {
          type: 'button',
          role: 'treeitem',
          'data-path': p,
          'aria-level': d + 1,
          'aria-selected': String(p === this.selected),
          'aria-expanded': folder ? String(!closed) : undefined,
          class: ['file-row', muted ? 'muted' : '', p === open ? 'on' : '', fresh ? 'fresh' : ''].join(' '),
          title: p,
          style: { '--d': d },
          onclick: () => {
            if (held) {
              held = false;
              return;
            }
            this.selected = p;
            if (folder) this.collapsed.set(p, !closed);
            this.select(p, folder);
          },
          oncontextmenu: (e) => {
            e.preventDefault();
            clear();
            if (!held) this.menu(p);
          },
          onpointerdown: (e) => {
            held = false;
            if (e.pointerType === 'touch')
              timer = setTimeout(() => {
                held = true;
                this.menu(p);
              }, 550);
          },
          onpointerup: clear,
          onpointercancel: clear,
          onpointermove: (e) => {
            if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) clear();
          },
          onkeydown: (e) => {
            const k = e.key;
            const i = rows.indexOf(item);
            if (k === 'F2' || k === 'Delete') this.action(k === 'F2' ? 'Rename' : 'Delete', p);
            else if (k === 'ContextMenu' || (e.shiftKey && k === 'F10')) this.menu(p);
            else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(k)) {
              const next = rows[{ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[k]];
              next?.focus();
            } else if (folder && ((k === 'ArrowRight' && closed) || (k === 'ArrowLeft' && !closed)))
              item.click();
            else return;
            e.preventDefault();
          },
        },
        folder ? icon(closed ? 'right' : 'down', 12) : h('span', { class: 'file-indent' }),
        icon(folder ? 'folder' : 'file', 15),
        h('span', { class: 'file-label' }, name),
        here && h('span', { class: 'here-tag' }, 'here'),
      );
      rows.push(item);
      return !closed && (!folder || fs.can(n, 'r'));
    };
    fs.walk(home, add);
    if (!cwd.startsWith(home + '/') && cwd !== home) {
      if (cwd === '/') add('/', fs.node('/'), 0);
      const parts = cwd.split('/').filter(Boolean);
      let p = '';
      for (const [i, name] of parts.entries()) {
        p += '/' + name;
        if (fs.node(p)) add(p, fs.node(p), i);
      }
      if (fs.isDir(cwd) && fs.can(fs.node(cwd), 'r'))
        for (const name of fs.ls(cwd)) {
          const path = fs.abs(name, cwd);
          if (fs.node(path)) add(path, fs.node(path), parts.length);
        }
    }
    this.box.replaceChildren(...rows);
    if (focus) (rows.find((r) => r.dataset.path === original) || rows[0])?.focus({ preventScroll: true });
  }
}

// Programs with the share of the processor each of them takes.
export class ProcView {
  constructor(el, sys, { tty }) {
    this.el = el;
    this.sys = sys;
    this.tty = tty;
    el.classList.add('v-scroll');
    this.box = h('div', { class: 'procs' });
    el.append(this.box);
    this.frame = every(300, () => this.draw());
    this.draw();
  }
  load(p) {
    const s = (this.m ??= new WeakMap());
    const now = this.sys.sched.now;
    const o = s.get(p) || { t: p.started, b: 0, v: 0 };
    if (now - o.t > 300) {
      o.v = Math.min(100, ((p.busy - o.b) / (now - o.t)) * 100);
      o.t = now;
      o.b = p.busy;
    }
    s.set(p, o);
    return o.v;
  }
  draw() {
    const hosts = Object.keys(this.sys.hosts);
    const all = [...this.sys.procs.values()].filter((p) => p.name !== 'bash' || p.loop || p.script);
    const rows = hosts.flatMap((host) => {
      const l = all
        .filter((p) => p.host === host)
        .map((p) => [p, this.load(p)])
        .sort((a, b) => b[1] - a[1]);
      return [
        h(
          'p',
          { class: 'tree-host' },
          icon(host === 'robot' ? 'robot' : 'term', 17),
          host === 'robot' ? 'The robot’s computer' : 'Your computer',
        ),
        ...(l.length
          ? l.map(([p, v]) =>
              h(
                'div',
                { class: `proc${p.held ? ' held' : ''}${v > 60 ? ' hot' : ''}` },
                h('code', {}, String(p.pid)),
                h('b', {}, p.name),
                h(
                  'span',
                  { class: 'bar', role: 'img', 'aria-label': `${Math.round(v)} percent of a processor` },
                  h('i', { style: { width: `${Math.max(2, v)}%` } }),
                ),
                h('span', { class: 'pc' }, p.held ? 'stopped' : `${Math.round(v)} %`),
              ),
            )
          : [h('p', { class: 'files-none' }, 'No program of yours is running.')]),
      ];
    });
    this.box.replaceChildren(...rows);
  }
  destroy() {}
}

// Changed files, chosen files, and the commits with their branches.
export class GitView {
  constructor(el, sys, { tty }) {
    this.el = el;
    this.sys = sys;
    this.tty = tty;
    el.classList.add('v-scroll');
    this.box = h('div', { class: 'gitv' });
    el.append(this.box);
    this.frame = every(200, () => this.draw());
    this.draw();
  }
  draw() {
    const t = this.tty();
    if (!t) return;
    const { fs, cwd } = t.shell;
    let r = Repo.find(fs, cwd);
    if (!r) {
      const d = fs
        .ls(fs.home)
        .map((k) => `${fs.home}/${k}`)
        .find((p) => fs.isDir(`${p}/.git`));
      if (d) r = new Repo(fs, d);
    }
    if (!r) {
      if (this.key !== 'none')
        this.box.replaceChildren(
          emptyView(this.el, 'No repository yet. In your project folder, run git init to start a history.'),
        );
      this.key = 'none';
      return;
    }
    const s = r.status();
    const ids = r
      .log(
        [
          ...r.list('heads').map((b) => r.ref(`refs/heads/${b}`)),
          ...r.list('remotes').map((b) => r.ref(`refs/remotes/${b}`)),
          r.head,
        ].filter(Boolean),
      )
      .slice(0, 40);
    const key = JSON.stringify([
      s,
      ids,
      r.branch,
      r.list('heads').map((b) => [b, r.ref(`refs/heads/${b}`)]),
      r.list('remotes').map((b) => [b, r.ref(`refs/remotes/${b}`)]),
    ]);
    if (key === this.key) return;
    this.key = key;
    const W = { 'new file': 'new', modified: 'changed', deleted: 'deleted' };
    const col = (title, cmd, list, cls) =>
      h(
        'section',
        { class: cls },
        h('h3', {}, title),
        cmd && h('p', {}, h('code', {}, cmd)),
        list.length
          ? h(
              'ul',
              {},
              list.map(([w, k]) => h('li', {}, h('i', {}, w), k)),
            )
          : h(
              'p',
              { class: 'nil' },
              cls === 'w'
                ? 'No changes here. Edit a file in Files.'
                : 'Nothing chosen. Use git add with a file name.',
            ),
      );
    const work = [
      ...s.conf.map((k) => ['conflict', k]),
      ...s.changed.map(([w, k]) => [W[w], k]),
      ...s.loose.slice(0, 12).map((k) => ['new', k]),
    ];
    // Each commit gets a lane; branches that split off move to the right.
    const lanes = [];
    const at = new Map();
    ids.forEach((id, i) => {
      let l = lanes.indexOf(id);
      if (l < 0) {
        l = lanes.indexOf(null);
        if (l < 0) l = lanes.push(null) - 1;
      }
      lanes.forEach((x, k) => {
        if (x === id && k !== l) lanes[k] = null;
      });
      at.set(id, [l, i]);
      const [a, b] = r.objs[id].parents;
      lanes[l] = a && !lanes.includes(a) ? a : null;
      if (a && lanes[l] === null && lanes.includes(a)) {
        /* joins the lane of its parent */
      }
      if (b && !lanes.includes(b)) {
        const f = lanes.indexOf(null);
        if (f < 0) lanes.push(b);
        else lanes[f] = b;
      }
    });
    const X = (l) => 16 + l * 22;
    const Y = (i) => 20 + i * 40;
    const C = ['#ffc21a', '#45b0ee', '#ee5f97', '#a9d62f', '#ff6a0f'];
    const n = Math.max(1, ...[...at.values()].map(([l]) => l + 1));
    const lines = ids.flatMap((id) =>
      r.objs[id].parents
        .filter((q) => at.has(q))
        .map((q) => {
          const [l, i] = at.get(id);
          const [m, j] = at.get(q);
          return h('path', {
            d:
              l === m
                ? `M${X(l)} ${Y(i)}V${Y(j)}`
                : `M${X(l)} ${Y(i)}C${X(l)} ${Y(i) + 26} ${X(m)} ${Y(j) - 26} ${X(m)} ${Y(j)}`,
            fill: 'none',
            stroke: C[Math.max(l, m) % 5],
            'stroke-width': 4,
          });
        }),
    );
    this.box.replaceChildren(
      h(
        'div',
        { class: 'git-now' },
        col('Your files', 'git add', work, 'w'),
        col(
          'Chosen for the next commit',
          'git commit',
          s.staged.map(([w, k]) => [W[w], k]),
          's',
        ),
      ),
      h('h3', { class: 'git-h' }, 'Commits'),
      ids.length
        ? h(
            'div',
            { class: 'git-log', style: { height: `${ids.length * 40 + 8}px` } },
            h(
              'svg',
              { width: X(n) + 4, height: ids.length * 40 + 8, 'aria-hidden': 'true' },
              lines,
              ids.map((id) => {
                const [l, i] = at.get(id);
                return h('circle', {
                  cx: X(l),
                  cy: Y(i),
                  r: 8,
                  fill: C[l % 5],
                  stroke: '#17181a',
                  'stroke-width': 3,
                });
              }),
            ),
            h(
              'ol',
              { style: { left: `${X(n) + 8}px` } },
              ids.map((id) =>
                h(
                  'li',
                  {},
                  r
                    .list('heads')
                    .filter((b) => r.ref(`refs/heads/${b}`) === id)
                    .map((b) => h('span', { class: `br${b === r.branch ? ' on' : ''}` }, b)),
                  r
                    .list('remotes')
                    .filter((b) => r.ref(`refs/remotes/${b}`) === id)
                    .map((b) => h('span', { class: 'br far' }, b)),
                  h('code', {}, id.slice(0, 7)),
                  h('span', { class: 'msg' }, r.objs[id].msg.split('\n')[0]),
                ),
              ),
            ),
          )
        : emptyView(this.el, 'No commits yet. Use git status to see which files you can add.'),
    );
  }
  destroy() {}
}
