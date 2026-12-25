// node tests/shell.mjs   Runs the same scripts in the lab's shell and in the
// real Bash of this computer, if there is one, and compares what they print.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMachine } from '../site/js/engine/index.js';

const CASES = [
  'echo hello world',
  'echo "a  b"   c',
  'echo \'single $HOME\' "double $((1+2))"',
  'x=5; echo $x "${x}cm" \'$x\'',
  'echo $((7/2)) $((7%3)) $((2**10)) $((-7/2))',
  'a=3; b=4; echo $((a*b+1)) $(( (a+b)*2 ))',
  'for i in 1 2 3; do echo "n $i"; done',
  'for f in {1..5}; do printf "%s," $f; done; echo',
  'echo {a,b}{1,2} pre{x,y}post {01..03}',
  'i=0; while [ $i -lt 3 ]; do echo $i; i=$((i+1)); done',
  'i=3; until [ $i -eq 0 ]; do echo $i; ((i--)); done',
  'if [ -d /tmp ]; then echo yes; else echo no; fi',
  'if false; then echo a; elif true; then echo b; else echo c; fi',
  '[ 3 -gt 2 ] && echo gt || echo le',
  '[[ abc == a* ]] && echo match',
  '[[ "abc" == "a*" ]] || echo literal',
  '[[ 12 -gt 3 && -n x ]] && echo both',
  '[[ file.txt =~ \\.txt$ ]] && echo regex',
  'case dog in cat|cow) echo no;; d*) echo dog;; *) echo other;; esac',
  'f() { echo "got $1 and $2, $# in all"; return 3; }; f a "b c"; echo $?',
  'f() { local x=1; x=2; echo $x; }; x=9; f; echo $x',
  'greet() { echo "hi $1"; }; for n in Ana Ben; do greet $n; done',
  'echo one; false; echo $?',
  'true && echo a && false && echo b; echo c',
  'false || echo rescued',
  '! false && echo negated',
  'echo a b c | tr a-z A-Z',
  "printf '3\\n1\\n2\\n' | sort | head -n 2",
  "printf 'b\\na\\nb\\n' | sort | uniq -c | sed 's/^ *//'",
  "printf 'x,y,z\\n1,2,3\\n' | cut -d, -f2",
  "printf '%5.2f|%-5s|%03d\\n' 3.14159 ab 7",
  'echo hi > out.txt; echo there >> out.txt; cat out.txt; wc -l < out.txt',
  'cat <<EOF\nline $((1+1))\n  kept\nEOF',
  "cat <<'EOF'\nraw $HOME\nEOF",
  'read a b <<< "one two three"; echo "$a|$b"',
  'x=$(echo nested $(echo deep)); echo "$x"',
  'echo `echo old style`',
  'v=robot.tar.gz; echo ${v%.gz} ${v%%.*} ${v#*.} ${v##*.} ${#v}',
  'v=hello; echo ${v/l/L} ${v//l/L} ${v:1:3} ${v^} ${v^^}',
  'echo ${nope:-default} ${nope:=set} $nope',
  'a=(one two three); echo ${a[1]} ${#a[@]} "${a[@]}"; for x in "${a[@]}"; do echo "-$x"; done',
  'a=(1 2); a+=(3); echo ${a[*]}',
  'set -- a "b c" d; echo $#; for x in "$@"; do echo "[$x]"; done; shift; echo $1',
  'echo "tab\\tno"; echo -e "tab\\tyes"',
  'mkdir -p d/e; touch d/a.txt d/b.txt d/c.md; ls d; echo d/*.txt; echo d/*.none; rm -r d',
  'touch "with space.txt"; for f in *.txt; do echo "<$f>"; done',
  '(cd /tmp; x=1); echo "${x:-unset}"',
  'n=0; for i in 1 2 3 4 5; do if [ $i -eq 2 ]; then continue; fi; if [ $i -eq 5 ]; then break; fi; n=$((n+i)); done; echo $n',
  'for ((i=0;i<3;i++)); do echo $i; done',
  '{ echo a; echo b; } | wc -l | tr -d " "',
  'echo $(( 5 > 3 )) $(( 5 == 3 )) $(( 1 ? 7 : 8 ))',
  'x=1; { x=2; }; echo $x',
  'echo a#b # comment',
  'echo a\\ b "c\\"d" \'e"f\'',
  'nosuchcommand_x 2>/dev/null; echo $?',
  'ls /nonexistent 2>/dev/null || echo missing',
  'printf "a\\nb\\nc\\n" | while read l; do echo "<$l>"; done',
  'printf "k=v\\nq=w\\n" | while IFS== read k v; do echo "$v-$k"; done',
  'seq 3 | xargs echo',
  'seq 1 3 | tail -n +2',
  'printf "a 1\\nb 2\\n" | grep -n b',
  'printf "one\\ntwo\\n" | grep -v one',
  'printf "aXb\\n" | sed -E "s/([a-z])X([a-z])/\\2-\\1/"',
  "printf '1\\n2\\n3\\n4\\n' | sed -n '2,3p'",
  "printf '1\\n2\\n3\\n' | sed '2d'",
  'cat > s.sh <<"E"\n#!/bin/bash\nset -e\necho "args: $1"\nfalse\necho never\nE\nbash s.sh z; echo "code $?"',
  'cat > t.sh <<"E"\nfor a in "$@"; do echo "$0 $a"; done\nexit 4\nE\nchmod +x t.sh; bash t.sh 1 2; echo $?',
  'echo "$(printf "x\\n\\n")|"',
  'a="1 2"; for i in $a; do echo $i; done; for i in "$a"; do echo $i; done',
  'x="*"; echo "$x"',
  "echo 'it'\\''s'",
  'echo "a" "b" > f; cat f; cat < f',
  'test -f f || echo gone',
  'echo done; exit 0; echo never',
  'printf "%s\\n" "$(basename /a/b.txt .txt) $(dirname /a/b.txt)"',
  'printf "5\\n10\\n9\\n" | sort -n | tail -n 1',
  'echo "a:b:c" | cut -d: -f1,3',
  'diff <(echo a) <(echo a) 2>/dev/null; echo ok',
  'A=1 B=2; echo $A$B',
  'export Q=7; bash -c \'echo "child $Q"\'',
  'x=abc; [ "$x" = abc ] && [ -n "$x" ] && echo same',
  'if [ "" ]; then echo t; else echo f; fi',
  'echo $((0x1F)) $((010))',
  'let "z = 3 * 4"; echo $z',
].filter((c) => !c.includes('<('));

const dir = mkdtempSync(join(tmpdir(), 'n2r-shell-'));
const bash =
  process.env.REAL_BASH || (process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash');
const have = spawnSync(bash, ['-c', 'echo ok'], { encoding: 'utf8' }).stdout === 'ok\n';
if (!have) {
  console.log('No Bash here to compare with. Skipped.');
  process.exit(0);
}
const real = (c) => {
  const r = spawnSync(bash, ['--noprofile', '--norc', '-c', `rm -rf ./* 2>/dev/null; ${c}`], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, HOME: '/home/kit', LC_ALL: 'C' },
  });
  return r.stdout;
};
async function mine(c) {
  const sys = createMachine({ epoch: 1798087304204 });
  const t = sys.newTty({ cols: 200 });
  await t.boot();
  let out = '';
  sys.fs.mkdir('/home/kit/w', { parents: true });
  const sh = t.shell.fork();
  sh.cwd = '/home/kit/w';
  t.current = { progs: [] };
  const run = sh.run(c, {
    out: (s) => {
      out += s;
    },
    err: () => {},
  });
  let done = false;
  run.then(
    () => {
      done = true;
    },
    (e) => {
      done = true;
      out += `!! ${e.stack}`;
    },
  );
  for (let i = 0; i < 400 && !done; i++) await sys.sched.run(25);
  return out;
}
let bad = 0;
const t0 = performance.now();
const reals = CASES.map(real);
for (const [i, c] of CASES.entries()) {
  const b = await mine(c);
  if (reals[i] !== b) {
    bad++;
    console.log(`DIFFERENT: ${c}\n  bash: ${JSON.stringify(reals[i])}\n  lab:  ${JSON.stringify(b)}`);
  }
}
rmSync(dir, { recursive: true, force: true });
console.log(
  `\n${CASES.length - bad} of ${CASES.length} scripts print the same as Bash (${((performance.now() - t0) / 1000).toFixed(1)} s)`,
);
process.exit(bad ? 1 : 0);
