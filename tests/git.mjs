// node tests/git.mjs   Runs the same Git sessions in the lab and in the real
// Git of this computer, if there is one, and compares what they print.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMachine } from '../site/js/engine/index.js';

const START = 'git init -b main .\ngit config user.name Kit\ngit config user.email kit@example.com\n';
const TWO = `${START}printf 'max: 0.5\\nmin: 0.1\\nkp: 2\\n' > limits.yaml\ngit add limits.yaml\ngit commit -m 'Add limits'\n`;
const CASES = {
  'first commit': `${START}git status\necho hi > a.txt\ngit status\ngit add a.txt\ngit status\ngit commit -m 'First'\ngit status\ngit log --oneline | cut -c9-`,
  changes: `${TWO}sed -i 's/0.5/0.8/' limits.yaml\ngit status\ngit diff\ngit add .\ngit diff\ngit diff --staged\ngit status -s\ngit commit -m 'Faster'\ngit show --stat | tail -n 2`,
  undo: `${TWO}echo junk >> limits.yaml\ngit restore limits.yaml\ncat limits.yaml\necho more >> limits.yaml\ngit add limits.yaml\ngit restore --staged limits.yaml\ngit status -s\ngit commit -am 'Oops'\ngit revert --no-edit HEAD\ncat limits.yaml\ngit log --oneline | wc -l`,
  ignore: `${START}mkdir build src\necho x > build/o.bin\necho y > src/n.py\necho z > src/n.pyc\nprintf 'build/\\n*.pyc\\n' > .gitignore\ngit status\ngit add .\ngit status -s`,
  'branch and fast-forward': `${TWO}git switch -c faster\nsed -i 's/kp: 2/kp: 3/' limits.yaml\ngit commit -am 'More gain'\ngit switch main\ngrep kp limits.yaml\ngit branch\ngit merge faster\ngrep kp limits.yaml\ngit branch -d faster`,
  'merge without conflict': `${TWO}git switch -c a\necho one > one.txt\ngit add .\ngit commit -m 'One'\ngit switch main\necho two > two.txt\ngit add .\ngit commit -m 'Two'\ngit merge a -m 'Join'\nls\ngit log --oneline | wc -l`,
  conflict: `${TWO}git switch -c a\nsed -i 's/0.5/0.3/' limits.yaml\ngit commit -am 'Slower'\ngit switch main\nsed -i 's/0.5/0.9/' limits.yaml\ngit commit -am 'Faster'\ngit merge a\ncat limits.yaml\ngit status\nprintf 'max: 0.6\\nmin: 0.1\\nkp: 2\\n' > limits.yaml\ngit add limits.yaml\ngit commit -m 'Agree on 0.6'\ngit status`,
  stash: `${TWO}echo wip >> limits.yaml\ngit stash\ngit status\ngit stash list\ngit stash pop\ncat limits.yaml`,
  'dirty switch': `${TWO}git switch -c a\nsed -i 's/kp: 2/kp: 5/' limits.yaml\ngit commit -am 'Five'\ngit switch main\nsed -i 's/kp: 2/kp: 7/' limits.yaml\ngit switch a`,
  reset: `${TWO}echo b > b.txt\ngit add .\ngit commit -m 'B'\ngit reset --soft HEAD~1\ngit status -s\ngit commit -m 'B again'\ngit reset --hard HEAD~1\nls`,
  'delete and rename': `${TWO}git rm limits.yaml\ngit status -s\ngit commit -m 'Gone'\nls`,
  'merge keeps other work': `${TWO}echo r > README\ngit add .\ngit commit -m 'Readme'\ngit switch -c fast\nsed -i 's/kp: 2/kp: 9/' limits.yaml\ngit commit -am 'Nine'\ngit switch main\necho more >> README\ngit add README\necho x > new.txt\ngit merge fast\ngit status -s\ncat README limits.yaml\ngit switch fast\ngit status -s`,
  errors: `git status\n${START}git add nothing.txt\ngit commit -m 'Empty'\ngit switch nowhere\ngit log`,
  folders: `${START}mkdir -p src/pkg\necho a > src/pkg/a.py\necho b > src/b.py\ngit status\ngit add src\ngit commit -m 'Two files'\ncd src\necho c >> b.py\ngit status -s\ngit add .\ngit commit -m 'C'`,
  'clean merge of one file': `${START}seq 1 12 > n.txt\ngit add .\ngit commit -m 'Numbers'\ngit switch -c a\nsed -i 's/^2$/two/' n.txt\ngit commit -am 'two'\ngit switch main\nsed -i 's/^11$/eleven/' n.txt\ngit commit -am 'eleven'\ngit merge a -m 'Both'\ncat n.txt`,
};
const have = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;
if (!have) {
  console.log('No Git here to compare with. Skipped.');
  process.exit(0);
}
const bash =
  process.env.REAL_BASH || (process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash');
const mask = (s, d) =>
  s
    .replace(/\r/g, '')
    .replaceAll(d, 'HERE')
    .replace(/\b[0-9a-f]{7,40}\b/g, 'ID')
    .replace(/^hint: .*\n/gm, '')
    .replace(/^warning: .*(CRLF|LF).*\n/gm, '')
    .replace(/^ Date: .*\n/gm, '')
    .replace(/[ \t]+$/gm, '');
function real(script) {
  const dir = mkdtempSync(join(tmpdir(), 'n2r-git-'));
  const r = spawnSync(bash, ['--noprofile', '--norc', '-c', `exec 2>&1\n${script}`], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CEILING_DIRECTORIES: tmpdir(),
      LC_ALL: 'C',
      GIT_EDITOR: 'true',
    },
  });
  const here = spawnSync(
    bash,
    ['-c', 'cd "$1" && git rev-parse --show-toplevel 2>/dev/null || pwd -W', 'x', dir],
    { encoding: 'utf8' },
  ).stdout.trim();
  rmSync(dir, { recursive: true, force: true });
  return mask(r.stdout, here);
}
async function mine(script) {
  const sys = createMachine({ epoch: 1798087304204 });
  const t = sys.newTty({ cols: 200 });
  await t.boot();
  let out = '';
  sys.fs.mkdir('/home/kit/w');
  const sh = t.shell.fork();
  sh.cwd = '/home/kit/w';
  let done = false;
  const put = (s) => {
    out += s.replace(/\x1b\[[\d;]*m/g, '');
  };
  sh.run(script, { out: put, err: put }).then(
    () => {
      done = true;
    },
    (e) => {
      done = true;
      out += `!! ${e.stack}`;
    },
  );
  for (let i = 0; i < 400 && !done; i++) await sys.sched.run(50);
  return mask(out, '/home/kit/w');
}
let bad = 0;
for (const [name, script] of Object.entries(CASES)) {
  const a = real(script);
  const b = await mine(script);
  if (a === b) continue;
  bad++;
  console.log(`DIFFERENT: ${name}`);
  const A = a.split('\n');
  const B = b.split('\n');
  let shown = 0;
  for (let i = 0; i < Math.max(A.length, B.length) && shown < 8; i++)
    if (A[i] !== B[i]) {
      console.log(`  ${i}  git: ${A[i]}\n  ${i}  lab: ${B[i]}`);
      shown++;
    }
}
const n = Object.keys(CASES).length;
console.log(`\n${n - bad} of ${n} Git sessions print the same as Git`);
process.exit(bad ? 1 : 0);
