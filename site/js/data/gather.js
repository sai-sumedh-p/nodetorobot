// Files for the tools, from three places in one form: files or a folder of this
// computer, or a public project on GitHub. A model names many other files, and
// only those are read.
import { CONFIG } from '../../config.js';
const SKIP = /(^|\/)(\.git|\.svn|node_modules|__pycache__|build|install|log)\//;
const USE = /\.(urdf|xacro|xml|mjcf|srdf|ya?ml|stl|obj|mtl|dae|glb|msh|png|hdr|skn)$/i;
export const TIDY = (p) => {
  const out = [];
  for (const x of String(p).replace(/\\/g, '/').split('/'))
    if (x === '..') out.pop();
    else if (x && x !== '.') out.push(x);
  return out.join('/');
};
export const dirOf = (p) => p.slice(0, Math.max(0, p.lastIndexOf('/')));
export const nameOf = (p) => String(p).split('/').pop();
export const join = (...p) => TIDY(p.filter(Boolean).join('/'));

export class Source {
  constructor(files = new Map(), { name = '', path = '', extra = null } = {}) {
    this.files = files;
    this.name = name;
    this.path = path;
    this.extra = extra;
  }
  get paths() {
    return [...this.files.keys()];
  }
  has(p) {
    return this.files.has(p);
  }
  bytes(p) {
    return this.files.get(p)();
  }
  async text(p) {
    return new TextDecoder().decode(await this.bytes(p)).replace(/\r\n/g, '\n');
  }
  add(other) {
    for (const [k, v] of other.files) this.files.set(k, v);
    if (this.sizes || other.sizes) this.sizes = new Map([...(this.sizes || []), ...(other.sizes || [])]);
    return this;
  }
  // Folders of packages, by name. A package may have another name than its
  // folder, then package.xml says so.
  async packages() {
    if (!this.pack) {
      this.pack = new Map();
      const all = this.paths.filter((p) => nameOf(p) === 'package.xml').slice(0, 60);
      for (const p of all) this.pack.set(nameOf(dirOf(p)) || this.name, dirOf(p));
      await Promise.all(
        all.map(async (p) => {
          try {
            const n = /<name>\s*([\w-]+)\s*<\/name>/.exec(await this.text(p))?.[1];
            if (n) this.pack.set(n, dirOf(p));
          } catch {
            /* then only the folder name counts */
          }
        }),
      );
    }
    return this.pack;
  }
}

export const fromTexts = (texts, path = '') =>
  new Source(new Map(Object.entries(texts).map(([p, t]) => [p, async () => new TextEncoder().encode(t)])), {
    path,
  });
export function fromFiles(list) {
  const m = new Map();
  for (const f of list) {
    const p = TIDY(f.rel || f.webkitRelativePath || f.name);
    if (!SKIP.test(p)) m.set(p, async () => new Uint8Array(await f.arrayBuffer()));
  }
  return new Source(m);
}

// Everything in a drop, also inside folders. The first line must run before
// anything waits, because the browser empties the drop after the event.
export async function dropped(dt, use = USE) {
  const roots = [...(dt.items || [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const flat = [...dt.files];
  if (!roots.some((e) => e.isDirectory)) return flat;
  const out = [];
  const walk = async (e) => {
    const p = e.fullPath.replace(/^\//, '');
    if (SKIP.test(`${p}/`) || out.length > 6000) return;
    if (e.isFile) {
      if (!use.test(e.name)) return;
      const f = await new Promise((ok, no) => {
        e.file(ok, no);
      });
      f.rel = p;
      out.push(f);
      return;
    }
    const r = e.createReader();
    for (;;) {
      const l = await new Promise((ok, no) => {
        r.readEntries(ok, no);
      });
      if (!l.length) break;
      for (const x of l) await walk(x);
    }
  };
  for (const e of roots) await walk(e);
  return out;
}

// A model says package://my_robot/meshes/visual/base.stl, and the file here is
// called robots/my_robot/meshes/visual/base.stl. The longest common end wins.
export function findFile(paths, wanted) {
  const w = TIDY(
    String(wanted || '')
      .replace(/^\w+:\/\//, '')
      .replace(/^\$\(find ([\w-]+)\)/, '$1'),
  ).split('/');
  const low = w.at(-1).toLowerCase();
  let best = null;
  let most = 0;
  for (const p of paths) {
    const h = p.split('/');
    if (h.at(-1).toLowerCase() !== low) continue;
    let n = 0;
    while (n < h.length && n < w.length && h.at(-1 - n) === w.at(-1 - n)) n++;
    if (n + 0.1 > most) {
      best = p;
      most = n + 0.1;
    }
  }
  return best;
}

// ---- GitHub ----
const HUB =
  /^(?:https?:\/\/)?(?:www\.)?(github\.com|raw\.githubusercontent\.com)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/(.*?))?\/?$/i;
export const isHub = (s) =>
  HUB.test(
    String(s)
      .trim()
      .replace(/[?#].*$/, ''),
  );
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

// Shapes from GitHub stay in the browser for two weeks, so that a robot opens at
// once the next time. GitHub itself allows only five minutes. The mark is
// GitHub's number for this version of the file: a changed file is new again.
const BOX = 'n2r-shapes';
const KEEP = 14 * 864e5;
export async function kept(url, { mark, ...opt } = {}) {
  if (
    !globalThis.caches ||
    !/^https:\/\/(raw|media)\.githubusercontent\.com\/.*\.(stl|dae|obj|glb|png|jpe?g|msh)$/i.test(url)
  )
    return globalThis.fetch(url, opt);
  const key = mark ? `${url}?v=${mark}` : url;
  let box = null;
  const old = (x) => !(Date.now() - Number(x.headers.get('x-kept')) < KEEP);
  try {
    box = await caches.open(BOX);
    const hit = await box.match(key);
    if (hit && !old(hit)) return hit;
  } catch {
    return globalThis.fetch(url, opt);
  }
  const r = await globalThis.fetch(url, opt);
  if (!r.ok) return r;
  const headers = { 'x-kept': String(Date.now()) };
  const b = await r.arrayBuffer();
  box.put(key, new Response(b, { headers })).catch(() => {
    caches.delete(BOX).catch(() => {});
  });
  return new Response(b, { headers });
}

// list: the files of the project, if they are known. Then GitHub is not asked
// for them, and nothing is counted.
export async function fromHub(link, { get = kept, list = null } = {}) {
  if (CONFIG.offline && !list) throw new Error('GitHub needs internet. Open a folder from this computer.');
  const m = HUB.exec(
    String(link)
      .trim()
      .replace(/[?#].*$/, ''),
  );
  if (!m)
    throw new Error(
      'This is not the address of a project on github.com. It should look like https://github.com/owner/project',
    );
  const [, host, owner, repo, rest] = m;
  let w = (rest || '').split('/').filter(Boolean).map(decodeURIComponent);
  if (/^raw/i.test(host)) {
    if (w[0] === 'refs') w = w.slice(2);
  } else w = /^(blob|tree|raw|blame|edit)$/.test(w[0]) ? w.slice(1) : [];
  let ref = 'HEAD';
  let path = '';
  let tree = null;
  let full = false;
  // A branch may have "/" in its name, so the first part is not always all of it.
  if (list) {
    ref = w[0] || 'HEAD';
    path = w.slice(1).join('/');
    tree = { tree: list.map((p) => ({ type: 'blob', path: p.slice(repo.length + 1) })) };
  }
  for (let n = w.length ? 1 : 0; n <= Math.min(4, w.length) && !tree; n++) {
    const r = n ? w.slice(0, n).join('/') : 'HEAD';
    let a;
    try {
      a = await get(
        `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(r)}?recursive=1`,
        { headers: { accept: 'application/vnd.github+json' } },
      );
    } catch {
      throw new Error('GitHub cannot be reached. Is there an internet connection?');
    }
    if (a.status === 403 || a.status === 429) {
      full = true;
      ref = n ? w[0] : 'HEAD';
      path = w.slice(1).join('/');
      break;
    }
    if (a.ok) {
      tree = await a.json();
      ref = r;
      path = w.slice(n).join('/');
    } else if (a.status !== 404 && a.status !== 422)
      throw new Error(`GitHub answers with the error ${a.status}. Try again later.`);
    if (!n) break;
  }
  if (!tree && !full)
    throw new Error(
      `GitHub does not know ${owner}/${repo}${w.length ? `, or not the part ${w.join('/')}` : ''}. The project must be public.`,
    );
  if (full && !/\.\w+$/.test(path))
    throw new Error(
      'GitHub allows 60 requests per hour for one internet connection, and they are used up. In a classroom, everybody shares them. Try again later, or give the address of the file itself.',
    );
  const mark = new Map((tree?.tree || []).filter((x) => x.sha).map((x) => [x.path, x.sha]));
  const raw = async (p) => {
    if (CONFIG.offline) throw new Error('This part needs internet. Open the full robot folder instead.');
    for (let k = 0; ; k++) {
      let r;
      try {
        r = await get(`https://raw.githubusercontent.com/${owner}/${repo}/${enc(ref)}/${enc(p)}`, {
          mark: mark.get(p),
        });
      } catch {
        if (k < 2) continue;
        throw new Error(`The connection was lost while reading ${nameOf(p)}.`);
      }
      if (r.status === 404) throw new Error(`${p} is not in this project.`);
      if (!r.ok) {
        if (k < 2) continue;
        throw new Error(`GitHub answers with the error ${r.status} for ${nameOf(p)}.`);
      }
      const b = new Uint8Array(await r.arrayBuffer());
      // Large files can live in another store. Then this is only a note about them.
      if (b.length < 300 && new TextDecoder().decode(b).startsWith('version https://git-lfs')) {
        const l = await get(
          `https://media.githubusercontent.com/media/${owner}/${repo}/${enc(ref)}/${enc(p)}`,
        );
        if (!l.ok)
          throw new Error(`${nameOf(p)} is kept in GitHub's store for large files, which did not answer.`);
        return new Uint8Array(await l.arrayBuffer());
      }
      return b;
    }
  };
  // As after "git clone", everything lies in a folder with the name of the project.
  const files = new Map();
  const sizes = new Map();
  const at = (p) => `${repo}/${p}`;
  for (const x of tree?.tree || [])
    if (x.type === 'blob' && USE.test(x.path) && !SKIP.test(x.path)) {
      files.set(at(x.path), () => raw(x.path));
      if (x.size) sizes.set(at(x.path), x.size);
    }
  if (path && /\.\w+$/.test(path) && !files.has(at(path))) files.set(at(path), () => raw(path));
  const s = new Source(files, {
    name: repo,
    path: at(path),
    extra: full
      ? (p) => {
          files.set(p, () => raw(p.slice(repo.length + 1)));
        }
      : null,
  });
  s.sizes = sizes;
  s.link = `https://github.com/${owner}/${repo}`;
  return s;
}

// The models in a source, the likely ones first. Files that only hold parts of
// a model, such as macros and colours, come last.
const PART =
  /(macro|common|material|color|colour|inertia|gazebo|ros2?_control|transmission|sensor|utils?|const|propert|include|parts?|mimic|joint_limits|accessor|decoration|attachment|mount)[\w-]*\.xacro$/i;
/** husky_description becomes husky, and turtlebot4.urdf.xacro becomes turtlebot4. */
const stem = (n) =>
  n
    .toLowerCase()
    .replace(/(\.urdf)?(\.xacro|\.urdf)$/, '')
    .replace(
      /[-_]?(ros2?|description|desc|support|robot|model|urdf|simulation|sim|common|pkg)(?=[-_]|$)/g,
      '',
    )
    .replace(/^[-_]+|[-_]+$/g, '');
export function models(src, { kinds = /\.(urdf|xacro)$/i, under = '' } = {}) {
  const at = under && !/\.\w+$/.test(under) ? `${TIDY(under)}/` : '';
  const rank = (p) => {
    const kind = PART.test(p)
      ? 3
      : /\.urdf\.xacro$/i.test(p)
        ? 0
        : /\.urdf$/i.test(p)
          ? 1
          : /\.xacro$/i.test(p)
            ? 2
            : 3;
    return kind + (/(^|\/)(inc|include|includes|common|test|tests|mjcf|config)\//i.test(p) ? 2 : 0);
  };
  // The robot of a project often has the name of the project, or of its package.
  const fits = (p) => {
    const me = stem(nameOf(p));
    // Only the folders above urdf/ count: what is below may be the name of one part.
    const dirs = p.split('/').slice(0, -1);
    const k = dirs.findLastIndex((x) => /^(urdf|xacro|robots?|models?|description)$/i.test(x));
    const names = dirs
      .slice(0, k > 0 ? k : undefined)
      .map(stem)
      .filter((x) => x.length > 2);
    if (names.includes(me)) return 0;
    if (/dual|double|multi|two_|with_|world|scene|obstacle/i.test(nameOf(p))) return 3;
    return names.some((n) => me.startsWith(n) || (me.length > 2 && n.startsWith(me))) ? 1 : 2;
  };
  return src.paths
    .filter((p) => kinds.test(p) && p.startsWith(at))
    .map((p) => [p, rank(p), fits(p), p.split('/').length])
    .sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[3] - b[3] || (a[0] < b[0] ? -1 : 1))
    .map((x) => x[0]);
}
