// Opens a robot out of a Source (see data/gather.js): one URDF, or a Xacro file
// that is spread over many others, or a MuJoCo model with its shapes. Each file
// is fetched when it is asked for the first time, so a project with a thousand
// files costs no more than the twelve that one robot needs.
import { TIDY, dirOf, findFile, join, nameOf } from '../data/gather.js';
import { MESH, readMesh, writeStl } from '../data/meshes.js';
import { xacro } from './xacro.js';

// keep: path -> text, all files that were read, and what somebody edited.
// lab: the file system of the lab, for packages that are installed there.
export async function openText(src, main, { args = {}, keep = new Map(), lab = null } = {}) {
  const get = async (p) => {
    if (!keep.has(p)) keep.set(p, await src.text(p));
    return keep.get(p);
  };
  const text = await get(main);
  if (!/\.xacro$/i.test(main) && !/xmlns:xacro/.test(text)) return { text, warns: [] };
  const packs = await src.packages();
  // Packages of other projects that are not here. Often only a small part comes from there, and
  // then the robot can be shown without it.
  const without = new Set();
  let firstError = null;
  for (let round = 0; round < 300; round++) {
    let want = null;
    const warns = [];
    const lost = [];
    const read = (f) => {
      if (f.startsWith('/not-here/')) return '<robot xmlns:xacro="http://www.ros.org/wiki/xacro"/>';
      const p = TIDY(f);
      if (keep.has(p)) return keep.get(p);
      if (src.has(p)) {
        want = p;
        return null;
      }
      if (lab?.isFile(f)) return lab.read(f);
      lost.push(p);
      return null;
    };
    const find = (n) => {
      if (packs.has(n)) return `/${packs.get(n)}`;
      const d =
        src.paths.map(dirOf).find((x) => nameOf(x) === n) ??
        src.paths
          .map((x) => x.split('/'))
          .find((x) => x.includes(n))
          ?.join('/')
          .split(`${n}/`)[0]
          .concat(n);
      if (d) return `/${d}`;
      const l = `/opt/ros/lyrical/share/${n}`;
      if (lab?.isDir(l)) return l;
      if (without.has(n)) return `/not-here/${n}`;
      lost.push(`${n}/`);
      return null;
    };
    const list = (g) => {
      const d = dirOf(TIDY(g));
      const re = new RegExp(
        `^${nameOf(g)
          .replace(/[.+^$()|{}\\]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.')}$`,
      );
      return src.paths
        .filter((p) => dirOf(p) === d && re.test(nameOf(p)))
        .sort()
        .map((p) => `/${p}`);
    };
    let out = null;
    let bad = null;
    try {
      out = xacro(`/${main}`, {
        read,
        find,
        list,
        env: {},
        cwd: `/${dirOf(main)}`,
        args,
        warn: (w) => warns.push(w),
      });
    } catch (e) {
      bad = e;
    }
    if (want) {
      await get(want);
      continue;
    }
    if (bad) {
      firstError ??= Object.assign(bad, { lost: lost.at(-1) || null });
      const pack = lost.at(-1)?.endsWith('/') ? lost.at(-1).slice(0, -1) : null;
      if (!pack || without.has(pack)) throw firstError;
      without.add(pack);
      continue;
    }
    // Nothing of the robot is left: then the missing package is what counts.
    if (without.size && !/<link\b/.test(out.xml)) throw firstError;
    for (const n of without)
      warns.push(
        `The package '${n}' is not in this project, so everything from it is missing in the picture. To add it, open its folder or its address on GitHub.`,
      );
    return { text: out.xml, warns, without: [...without] };
  }
  throw new Error('This model includes itself again and again.');
}

// The shapes that a URDF names: [{ file, path }], path is null if it is not here.
export function shapesOf(model, src, main = '') {
  const all = new Map();
  for (const l of model.links.values())
    for (const v of [...l.visuals, ...l.collisions])
      if (v.shape.type === 'mesh' && v.shape.file && !all.has(v.shape.file)) {
        const f = v.shape.file;
        let p = findFile(src.paths, f);
        if (!p && src.extra && !/^\w+:\/\//.test(f)) {
          p = join(dirOf(main), f);
          src.extra(p);
        }
        all.set(f, p);
      }
  return [...all].map(([file, path]) => ({ file, path }));
}

export async function readShape(src, path) {
  const b = await src.bytes(path);
  let mtl = '';
  if (/\.obj$/i.test(path)) {
    const n = /^\s*mtllib\s+(.+?)\s*$/m.exec(new TextDecoder().decode(b.subarray(0, 4000)))?.[1];
    const p = n && [join(dirOf(path), n), findFile(src.paths, n)].find((x) => x && src.has(x));
    if (p) mtl = await src.text(p).catch(() => '');
  }
  return readMesh(nameOf(path), b, mtl);
}

// Reads many shapes, eight at a time. on(done, all) reports how far it is.
export async function readShapes(src, paths, { have = new Map(), on = () => {} } = {}) {
  const want = paths.filter((p) => !have.has(p));
  const all = want.length;
  let done = 0;
  const bad = [];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let p = want.shift(); p; p = want.shift()) {
        try {
          have.set(p, await readShape(src, p));
        } catch (e) {
          bad.push(
            `${nameOf(p)}: ${e.message.replace(new RegExp(`^${nameOf(p).replace(/[.+]/g, '\\$&')}: `), '')}`,
          );
        }
        on(++done, all);
      }
    }),
  );
  return bad;
}

// A MuJoCo model or URDF with everything that it names, for the file system of
// the physics engine: Map from path to bytes, and the names of what is missing.
// keep: path -> text, all texts that were read, and what somebody edited.
// have: path -> bytes, shapes that were read before.
export async function gatherPhysics(src, main, { on = () => {}, keep = new Map(), have = new Map() } = {}) {
  const out = new Map();
  const missing = new Set();
  const enc = new TextEncoder();
  const near = dirOf(main);
  const later = [];
  const seen = new Set();
  let dirs = { mesh: '', texture: '' };
  const visit = async (p) => {
    if (seen.has(p)) return;
    seen.add(p);
    if (!keep.has(p)) keep.set(p, await src.text(p));
    const t = keep.get(p);
    out.set(p, enc.encode(t));
    const plain = t.replace(/<!--[\s\S]*?-->/g, '');
    const c = /<compiler\b[^>]*>/g;
    for (const m of plain.matchAll(c)) {
      const a = (k) => new RegExp(`\\b${k}\\s*=\\s*["']([^"']*)["']`).exec(m[0])?.[1];
      const as = a('assetdir');
      dirs = { mesh: a('meshdir') ?? as ?? dirs.mesh, texture: a('texturedir') ?? as ?? dirs.texture };
    }
    for (const m of plain.matchAll(/<(include|model|mesh|hfield|skin|flexcomp|texture)\b[^>]*>/g))
      for (const x of m[0].matchAll(/\b(file\w*)\s*=\s*["']([^"']+)["']/g)) {
        if (m[1] === 'include' || m[1] === 'model') {
          const q = [join(near, x[2]), join(dirOf(p), x[2])].find((y) => src.has(y));
          if (q) await visit(q);
          else missing.add(x[2]);
        } else later.push([m[1] === 'texture' ? 'texture' : 'mesh', x[2]]);
      }
  };
  await visit(main);
  let own = keep.get(main);
  const robot = /<robot\b/.test(own);
  const jobs = [];
  for (const [k, f] of later) {
    const at =
      [join(near, dirs[k], f), join(near, f)].find((x) => src.has(x)) ||
      (robot || /^\w+:\/\//.test(f)
        ? findFile(src.paths, f)
        : findFile(
            src.paths.filter((x) => x.startsWith(near)),
            f,
          ));
    if (!at) {
      missing.add(f);
      continue;
    }
    // The engine knows neither package:// nor Collada. Such a shape gets a plain name, and an STL copy.
    const odd = /^\w+:\/\//.test(f) || /\.(dae|glb)$/i.test(f);
    const as = odd ? `shapes/${jobs.length}_${nameOf(f).replace(/\.(dae|glb)$/i, '.stl')}` : f;
    if (odd) own = own.split(`"${f}"`).join(`"${as}"`).split(`'${f}'`).join(`'${as}'`);
    jobs.push([join(near, odd ? '' : dirs[k], as), at]);
  }
  out.set(main, enc.encode(own));
  const all = jobs.length;
  let done = 0;
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let j = jobs.shift(); j; j = jobs.shift()) {
        if (!out.has(j[0])) {
          out.set(j[0], null);
          try {
            if (!have.has(j[1])) {
              const b = await src.bytes(j[1]);
              have.set(j[1], /\.(dae|glb)$/i.test(j[1]) ? writeStl(readMesh(nameOf(j[1]), b)) : b);
            }
            out.set(j[0], have.get(j[1]));
          } catch {
            out.delete(j[0]);
            missing.add(nameOf(j[1]));
          }
        }
        on(++done, all);
      }
    }),
  );
  return { files: out, missing: [...missing] };
}
export { MESH };
