// node tests/xacro.mjs [XACRO]   Checks the Xacro processor. With the folder
// of ros/xacro as argument, every case is also run by the original program.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { xacro } from '../site/js/sim/xacro.js';

const N = 'xmlns:xacro="http://www.ros.org/wiki/xacro"';
const R = (s) => `<robot name="r" ${N}>\n${s}\n</robot>\n`;
const CASES = {
  numbers: R(
    '<xacro:property name="r" value="0.05"/><xacro:property name="n" value="3"/>\n<a x="${r}" y="${2*r}" z="${n}" w="${n/2}" v="${n//2} ${n%2} ${2**n}" u="${r*n}"/>',
  ),
  strings: R(
    '<xacro:property name="side" value="left"/><xacro:property name="q" value="5"/>\n<link name="${side}_wheel"/><b x="${side + \'_\' + str(q)}" y="$${side}" z="$$${side}" p="${len(side)}"/>',
  ),
  math: R(
    '<a x="${pi}" y="${pi/2}" z="${sin(radians(30))}" w="${sqrt(2)}" v="${math.cos(0)}" u="${atan2(1, 1)}" t="${floor(2.7)}" s="${round(2.567, 2)}" r="${max(1, 2.5)}" q="${1e-3*2}"/>',
  ),
  lazy: R(
    '<xacro:property name="b" value="${a*2}"/><xacro:property name="a" value="4"/><c v="${b}"/><xacro:property name="a" value="5"/><c v="${b} ${a}"/>',
  ),
  macro: R(
    '<!-- a wheel -->\n<xacro:macro name="wheel" params="name x y:=0.1 *origin color:=\'dark red\'">\n  <link name="${name}"><visual><xacro:insert_block name="origin"/><color c="${color}"/></visual></link>\n  <joint name="${name}_joint" x="${x}" y="${y}"/>\n</xacro:macro>\n<!-- the left one -->\n<xacro:wheel name="left" x="1"><origin xyz="0 ${1+1} 0"/></xacro:wheel>\n<xacro:wheel name="right" x="${-1}" y="0.2" color="blue"><origin xyz="1 1 1"/></xacro:wheel>',
  ),
  blocks: R(
    '<xacro:macro name="m" params="*a **b"><one><xacro:insert_block name="a"/></one><many><xacro:insert_block name="b"/></many></xacro:macro>\n<xacro:m><x k="1"/><rest><y/><z/></rest></xacro:m>\n<xacro:property name="common"><p/><q r="${2+3}"/></xacro:property><s><xacro:insert_block name="common"/></s>',
  ),
  forward: R(
    '<xacro:property name="mass" value="7"/><xacro:macro name="m" params="mass:=^ size:=^|0.3 k:=${1+1}"><a m="${mass}" s="${size}" k="${k}"/></xacro:macro><xacro:m/><xacro:m mass="2" size="9"/>',
  ),
  conditions: R(
    '<xacro:arg name="sim" default="false"/><xacro:property name="n" value="2"/>\n<xacro:if value="$(arg sim)"><sim/></xacro:if><xacro:unless value="$(arg sim)"><real/></xacro:unless>\n<xacro:if value="${n > 1 and n &lt; 5}"><mid/></xacro:if><xacro:if value="${n == 3}"><three/></xacro:if><xacro:if value="1"><one/></xacro:if><xacro:unless value="0.0"><zero/></xacro:unless>',
  ),
  loop: R(
    '<xacro:macro name="legs" params="i n"><xacro:if value="${i &lt; n}"><leg id="${i}" a="${i*360/n}"/><xacro:legs i="${i+1}" n="${n}"/></xacro:if></xacro:macro><xacro:legs i="0" n="4"/>',
  ),
  include: {
    'robot.xacro': R(
      '<!-- parts -->\n<xacro:include filename="parts/wheel.xacro"/>\n<xacro:include filename="missing.xacro" optional="true"/>\n<xacro:w n="${size}"/>',
    ),
    'parts/wheel.xacro': `<robot ${N}>\n<xacro:property name="size" value="12"/>\n<xacro:include filename="hub.xacro"/>\n<xacro:macro name="w" params="n"><wheel n="\${n}" h="\${hub}"/></xacro:macro>\n<!-- kept -->\n<extra/></robot>`,
    'parts/hub.xacro': `<robot ${N}><xacro:property name="hub" value="0.5"/></robot>`,
  },
  spaces: {
    'robot.xacro': R(
      '<xacro:include filename="a.xacro" ns="A"/><xacro:include filename="b.xacro" ns="B"/><c x="${A.v}" y="${B.v}"/><xacro:A.m/><xacro:B.m/>',
    ),
    'a.xacro': `<r ${N}><xacro:property name="v" value="1"/><xacro:macro name="m"><from_a v="\${v}"/></xacro:macro></r>`,
    'b.xacro': `<r ${N}><xacro:property name="v" value="2"/><xacro:macro name="m"><from_b v="\${v}"/></xacro:macro></r>`,
  },
  scopes: R(
    '<xacro:property name="x" value="1"/><xacro:macro name="m"><xacro:property name="x" value="2"/><xacro:property name="g" value="${x+1}" scope="global"/><xacro:property name="p" value="${x+2}" scope="parent"/><in x="${x}"/></xacro:macro><xacro:m/><out x="${x}" g="${g}" p="${p}"/>',
  ),
  dynamic: R(
    '<xacro:macro name="one"><a/></xacro:macro><xacro:property name="which" value="one"/><xacro:call macro="${which}"/><xacro:element xacro:name="${which}_tag" k="1"><xacro:attribute name="made_${which}" value="${1+2}"/></xacro:element>',
  ),
  dicts: R(
    '<xacro:property name="d" value="${dict(a=1, b=2.5)}"/><xacro:property name="l" value="${[1, 2, 3]}"/><a x="${d[\'a\']}" y="${l[1]}" z="${l[-1]}" w="${sum(l) if False else 0}"/>',
  ),
  comments: R(
    '<!-- keep me -->\n\n<!-- goes with the property -->\n<xacro:property name="x" value="1"/>\n<!-- stays ${x} -->\n<a/>\n<!-- xacro:eval-comments -->\n<!-- shown ${x} -->\n<b/>\n<!-- as it is ${x} -->',
  ),
  escapes: R(
    '<a t="a &amp; b &lt; &quot;c&quot;" n="${\'x\' + \'&amp;\'}"/><b>text &amp; ${1+1}</b><c>  </c><d>\n  many\n  lines\n</d>',
  ),
  args: {
    'robot.xacro': R(
      '<xacro:arg name="name" default="kit"/><xacro:arg name="len" default="0.3"/><xacro:property name="len" value="$(arg len)"/><a n="$(arg name)" l="${len*2}" b="${xacro.arg(\'name\')}"/>',
    ),
    args: { name: 'leo', len: '1' },
  },
  // mistakes
  'quoted number': R(
    '<xacro:property name="side" value="left"/><xacro:property name="q" value="\'5\'"/>\n<b x="${side + \'_\' + q}"/>',
  ),
  'less than': R('<xacro:if value="${1 < 2}"><a/></xacro:if>'),
  'odd attribute': R(
    '<xacro:property name="a" value="1" colour="2"/><a x="${a}"/><xacro:property name="e" value="3"/><b e="${e}"/>',
  ),
  'no name': R('<a x="${foo + 1}"/>'),
  'no macro': R('<xacro:foo/>'),
  'missing param': R('<xacro:macro name="m" params="a b"/><xacro:m a="1"/>'),
  'extra param': R('<xacro:macro name="m" params="a"/><xacro:m a="1" c="2"/>'),
  'no block': R('<xacro:macro name="m" params="*o"><xacro:insert_block name="o"/></xacro:macro><xacro:m/>'),
  'too many blocks': R('<xacro:macro name="m" params="*o"/><xacro:m><a/><b/></xacro:m>'),
  'bad condition': R('<xacro:if value="${\'maybe\'}"><a/></xacro:if>'),
  circular: R('<xacro:property name="a" value="${b}"/><xacro:property name="b" value="${a}"/><c x="${a}"/>'),
  'bad name': R('<xacro:property name="my-size" value="1"/>'),
  'no arg': R('<a x="$(arg nope)"/>'),
  'no file': R('<xacro:include filename="nope.xacro"/>'),
  'not closed': `<robot ${N}><a></robot>`,
  'no prefix': '<robot name="r"><xacro:property name="a" value="1"/></robot>',
  'divide by zero': R('<a x="${1/0}"/>'),
  types: R('<xacro:property name="s" value="abc"/><a x="${s * 1.5}"/>'),
  'no attribute': R('<xacro:property value="1"/>'),
  'inside a macro': R(
    '<xacro:macro name="m" params="a"><b x="${a.nope}"/></xacro:macro><xacro:m a="${dict(x=1)}"/>',
  ),
};
const real = process.argv[2];
const base = mkdtempSync(join(tmpdir(), 'xacro-'));
let bad = 0;
const jobs = [];
for (const [name, c] of Object.entries(CASES)) {
  const files =
    typeof c === 'string'
      ? { 'robot.xacro': c }
      : Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'args'));
  const dir = join(base, name.replace(/ /g, '_'));
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), t);
  }
  jobs.push({ name, files, dir, args: c.args || {} });
}
if (real) {
  const py = `import sys, json, os, io, contextlib\nsys.path.insert(0, sys.argv[1])\nimport xacro\nout = []\nfor d, a in json.load(sys.stdin):\n    os.chdir(d)\n    o, e = io.StringIO(), io.StringIO()\n    code = 0\n    xacro.verbosity = 1\n    xacro.macrostack = []\n    with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):\n        try:\n            xacro._process('robot.xacro', dict(output=None, just_deps=False, verbosity=1, mappings=dict(a)))\n        except SystemExit as x:\n            code = x.code\n    out.append([o.getvalue(), e.getvalue(), code])\nprint(json.dumps(out))\n`;
  const r = spawnSync('python', ['-c', py, real], {
    input: JSON.stringify(jobs.map((j) => [j.dir, j.args])),
    env: { ...process.env, PYTHONUTF8: '1' },
  });
  if (r.status) {
    console.log(r.stderr.toString());
    process.exit(1);
  }
  JSON.parse(r.stdout).forEach((x, i) => {
    jobs[i].real = x;
  });
}
for (const j of jobs) {
  let out = '';
  let err = '';
  try {
    out = xacro('robot.xacro', {
      read: (f) => j.files[f.replace(/^\.\//, '').replace(/^\//, '')] ?? null,
      cwd: '/',
      args: j.args,
      warn: (m) => {
        err += `${m}\n`;
      },
    }).xml;
  } catch (e) {
    if (!e.where) {
      console.log(`FAIL ${j.name}: ${e.stack}`);
      bad++;
      continue;
    }
    err += `${/^XML/.test(e.message) ? '' : 'error: '}${e.message}\n${e.where}\n`;
  }
  if (j.real) {
    const [ro, re, code] = j.real;
    const strip = (s) =>
      s
        .replace(/\x1b\[[\d;]*m/g, '')
        .replace(/^\n/, '')
        .replace(/\n\nCheck that:[\s\S]*/, '\n')
        .replace(/\\/g, '/')
        .replace(/\/\/+/g, '/')
        .replace(/\.\//g, '')
        .replace(/\r/g, '');
    if (ro.replace(/\r/g, '') !== out || strip(re) !== strip(err)) {
      bad++;
      console.log(
        `DIFFERENT ${j.name}\n--- lab\n${out.split('\n').slice(5).join('\n')}${err}--- original (${code})\n${ro.replace(/\r/g, '').split('\n').slice(5).join('\n')}${strip(re)}`,
      );
    }
  } else if (
    /^[a-z]+$/.test(j.name)
      ? !(out && (!err || /^warning/.test(err))) && !['circular', 'types'].includes(j.name)
      : !err
  ) {
    bad++;
    console.log(`FAIL ${j.name}: ${err || out}`);
  }
}
console.log(
  `${jobs.length - bad} of ${jobs.length} Xacro cases ${real ? 'print the same as the original' : 'pass'}`,
);
process.exit(bad ? 1 : 0);
void readFileSync;
