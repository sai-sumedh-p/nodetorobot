// node tests/trackhome.mjs   The tracks as projects for your own computer: all
// levels are in them, nothing of the website is promised there, and the sheet
// of the first ROS 2 track really works, typed line by line.
import './dom.mjs';
import { Lab } from './lab.mjs';
import { loadLevel } from './play.mjs';
import { TRACKS } from '../site/js/content/tracks.js';
import { code } from '../site/js/content/levels.js';
import { trackHome } from '../site/js/core/trackhome.js';
import { unzip, zip } from '../site/js/data/zip.js';

let bad = 0;
const fail = (t) => {
  bad++;
  console.log(`FAIL ${t}`);
};
const strip = (s) => s.replace(/\x1b\[[\d;?]*[A-Za-z]/g, '');
for (const t of TRACKS)
  for (const distro of ['lyrical', 'jazzy']) {
    const r = await trackHome(t.id, {
      distro,
      pc: distro === 'jazzy' ? 'mac' : 'linux',
      site: 'https://learn.example/',
      issues: 'https://learn.example/issues',
      load: loadLevel,
    });
    const id = `${t.id} ${distro}`;
    const get = (n) => r.files.find((f) => f.name === `${r.name}/${n}`)?.data;
    const sheet = get('PRACTICE.md');
    if (!/^track_\d+_[a-z0-9_]+$/.test(r.name)) fail(`${id}: the name '${r.name}'`);
    if (new Set(r.files.map((f) => f.name)).size !== r.files.length) fail(`${id}: a file is there twice`);
    for (const f of r.files)
      if (typeof f.data !== 'string' || /\bundefined\b(?! reference)|\[object/.test(f.data))
        fail(`${id}: ${f.name} contains nonsense`);
    for (const i of t.parts.keys())
      if (!sheet.includes(`## ${code(`${t.id}${i + 1}`)} `))
        fail(`${id}: level ${i + 1} is missing in the sheet`);
    if (
      !get('.devcontainer/devcontainer.json') ||
      !get('.devcontainer/Dockerfile').includes(`FROM ros:${distro}\n`) ||
      !get('.devcontainer/Dockerfile').includes(`ros-${distro}-desktop`) ||
      get('src/.gitkeep') === undefined
    )
      fail(`${id}: the container is not complete`);
    for (const s of sheet.split(/^## /m).slice(1))
      if (!/Only on the website/.test(s) && /kit_(sim|bringup|navigation|reach|physics)|ssh robot/.test(s))
        fail(`${id}: ${s.split('\n')[0]} needs the website, but does not say so`);
    // Whoever copies a solution into the workspace has to be able to build it (level 5.7 once was not).
    const pkgs = new Set(
      r.files
        .map((f) => /\/(solutions\/[^/]+\/ros2_ws\/src\/([^/]+))\//.exec(f.name)?.slice(1, 3).join(' '))
        .filter(Boolean),
    );
    for (const x of pkgs) {
      const [dir, pkg] = x.split(' ');
      const level = dir.replace('solutions', 'levels');
      const has = (f) => get(`${dir}/${f}`) !== undefined || get(`${level}/${f}`) !== undefined;
      const need = has('setup.py')
        ? ['package.xml', 'setup.cfg', `resource/${pkg}`, `${pkg}/__init__.py`]
        : ['package.xml', 'CMakeLists.txt'];
      for (const f of need) if (!has(f)) fail(`${id}: ${dir} has no ${f}, so it cannot be built`);
    }
    if (distro === 'jazzy' && /lyrical|turtlesim_msgs/i.test(sheet))
      fail(`${id}: speaks of Lyrical: ${/.{30}(lyrical|turtlesim_msgs).{20}/i.exec(sheet)?.[0]}`);
    for (const d of ['levels', 'solutions'])
      if (
        r.files.some((f) => f.name.startsWith(`${r.name}/${d}/`)) &&
        get(`${d}/COLCON_IGNORE`) === undefined
      )
        fail(`${id}: colcon would build ${d}`);
    const back = await unzip(zip(r.files));
    if (back.length !== r.files.length) fail(`${id}: the ZIP file`);
    if (distro === 'lyrical')
      console.log(
        `     ${t.id}: ${r.repeat} of ${r.of} levels, ${r.files.length} files, ${Math.round(r.files.reduce((n, f) => n + f.data.length, 0) / 1000)} kB`,
      );
  }
{
  // Tracks 3 and 4, typed as the sheet says
  for (const id of ['a', 'b']) {
    const r = await trackHome(id, { load: loadLevel });
    const sheet = r.files.find((f) => f.name.endsWith('PRACTICE.md')).data;
    let n = 0;
    for (const s of sheet.split(/^## /m).slice(1)) {
      if (/Only on the website/.test(s)) continue;
      const l = new Lab();
      const terms = [await l.term(), await l.term(), await l.term(), await l.term()];
      for (const m of s.matchAll(/^ {3}(?:terminal (\d)|another terminal): `(.*)`$/gm)) {
        const t = m[1] ? terms[m[1] - 1] : await l.term();
        if (t.busy) await l.stop(t);
        t.submit(m[2]);
        n++;
        await l.wait(1500);
        const o = strip(t.log.at(-1).out);
        if (/command not found|Traceback|Unknown|not found|No such file|invalid choice/.test(o))
          fail(`${s.split('\n')[0]}: ${m[2]}\n      ${o.slice(-300)}`);
      }
      if (l.faults.length) fail(`${s.split('\n')[0]}: ${l.faults[0].message}`);
    }
    if (n < 10) fail(`track ${id}: only ${n} commands in the sheet`);
    console.log(`     ${id}: ${n} commands of the sheet typed`);
  }
}
console.log(bad ? `${bad} problems` : 'The tracks can go home');
process.exit(bad ? 1 : 0);
