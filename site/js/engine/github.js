// "git clone" from the real GitHub: the newest version of a public project
// comes into the lab as one commit. The years of history before it stay where
// they are, as with "git clone --depth 1". Pictures and other binary files are
// only noted by name. The shapes of robots are read when a robot is drawn.
import { MESH, readMesh } from '../data/meshes.js';

export const GITHUB =
  /^(?:https?:\/\/(?:www\.)?|git@|ssh:\/\/git@)github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/;
const MANY = 2500;
const ALL = 12e6;
const ONE = 1.5e6;
const BINARY =
  /\.(png|jpe?g|gif|webp|ico|pdf|zip|t?gz|bz2|xz|tar|7z|bag|db3|mcap|so|a|o|bin|dll|exe|whl|onnx|pt|pth|npy|npz|mp[34]|avi|mov|webm|wav|ttf|otf|woff2?|gltf|fbx|blend|step|stp|sldprt|sldasm|3ds|3mf|hdr|exr|tiff?|pgm|psd|jar|class)$/i;
const kb = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1000))} kB`);

export async function fromGitHub(url, { branch = null, step = () => {}, get = globalThis.fetch } = {}) {
  const m = GITHUB.exec(url);
  if (!m) return null;
  const [, owner, repo] = m;
  const stop = (t) => {
    throw Object.assign(new Error(t), { git: true });
  };
  const base = `https://api.github.com/repos/${owner}/${repo}`;
  const api = async (path) => {
    let r;
    try {
      r = await get(`${base}${path}`, { headers: { accept: 'application/vnd.github+json' } });
    } catch {
      stop(`unable to access '${url}': Could not resolve host: github.com`);
    }
    if (r.status === 404 || r.status === 422) return null;
    if (r.status === 403 || r.status === 429)
      stop(
        `unable to access '${url}': GitHub allows 60 requests per hour without an account, and they are used up. Try again later.`,
      );
    if (!r.ok) stop(`unable to access '${url}': The requested URL returned error: ${r.status}`);
    return r.json();
  };
  const info = await api('');
  if (!info) stop(`repository '${url}' not found`);
  const b = branch || info.default_branch;
  const head = await api(`/commits/${encodeURIComponent(b)}`);
  if (!head?.sha)
    stop(branch ? `Remote branch ${branch} not found in upstream origin` : `repository '${url}' is empty`);
  const tree = await api(`/git/trees/${head.commit.tree.sha}?recursive=1`);
  const blobs = tree.tree.filter((x) => x.type === 'blob');
  const text = blobs.filter((x) => !BINARY.test(x.path) && !MESH.test(x.path) && x.size <= ONE);
  const mesh = blobs.filter((x) => MESH.test(x.path));
  const size = text.reduce((n, x) => n + x.size, 0);
  if (tree.truncated || text.length > MANY || size > ALL)
    stop(
      `'${owner}/${repo}' is too large for this lab (${text.length} text files, ${kb(size)}). The limit is ${MANY} text files and ${kb(ALL)}. Clone it on your own computer.`,
    );
  const files = {};
  const meshes = new Map();
  let done = 0;
  const want = [...text];
  const raw = (x) =>
    `https://raw.githubusercontent.com/${owner}/${repo}/${head.sha}/${x.path.split('/').map(encodeURIComponent).join('/')}`;
  await Promise.all(
    Array.from({ length: 12 }, async () => {
      for (let x = want.shift(); x; x = want.shift()) {
        let r = null;
        for (let k = 0; k < 3 && !r?.ok; k++) {
          try {
            r = await get(raw(x));
          } catch {
            r = null;
          }
        }
        if (!r?.ok) stop(`unable to access '${url}': the connection was lost while receiving ${x.path}`);
        const t = await r.text();
        files[x.path] = {
          t: t.includes('\0') ? `(${kb(x.size)} of binary data, not in the lab)\n` : t.replace(/\r\n/g, '\n'),
          x: x.mode === '100755',
        };
        step(++done, text.length);
      }
    }),
  );
  for (const x of mesh) {
    files[x.path] = { t: `(${kb(x.size)} of 3D data, drawn by the lab)\n`, x: false };
    meshes.set(`${repo}/${x.path}`, {
      load: async () => {
        const r = await get(raw(x));
        if (!r.ok) throw new Error(`${x.path}: ${r.status}`);
        return readMesh(x.path, new Uint8Array(await r.arrayBuffer()));
      },
    });
  }
  const left = blobs.filter((x) => !files[x.path]);
  for (const x of left) files[x.path] = { t: `(${kb(x.size)}, not in the lab)\n`, x: false };
  return {
    branch: b,
    sha: head.sha,
    msg: head.commit.message,
    who: `${head.commit.author?.name || owner} <${head.commit.author?.email || 'noreply@github.com'}>`,
    t: Date.parse(head.commit.author?.date) || Date.now(),
    files,
    meshes,
    left: left.length,
    total: blobs.length,
  };
}
