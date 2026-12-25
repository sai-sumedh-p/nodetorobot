// What people download from the site, written into folders as if they had unpacked it.
// node tests/real/home.mjs OUT py|cpp|tracks lyrical|jazzy
import '../dom.mjs';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TRACKS } from '../../site/js/content/tracks.js';
import { trackHome } from '../../site/js/core/trackhome.js';
import { makeProject } from '../../site/js/data/project.js';
import { unzip, zip } from '../../site/js/data/zip.js';
import { loadLevel } from '../play.mjs';

const [, , out, what, distro] = process.argv;
const all = [];
if (what === 'tracks')
  for (const t of TRACKS) {
    const r = await trackHome(t.id, {
      distro,
      pc: 'linux',
      site: 'https://nodetorobot.github.io/',
      load: loadLevel,
    });
    all.push(r.files);
    console.log(r.name);
  }
else {
  all.push(makeProject({ name: 'my_robot', lang: what, distro, pc: 'linux' }));
  console.log('my_robot');
}
// Through the ZIP file, because this is how it reaches them.
for (const files of all) {
  const back = await unzip(zip(files));
  for (const [i, f] of back.entries()) {
    const p = join(out, f.name);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, f.data);
    if (files[i].exec) chmodSync(p, 0o755);
  }
}
process.exit(0);
