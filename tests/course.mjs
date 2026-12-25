// node tests/course.mjs   Courses: the ready-made ones, links, and bad input.
import { COURSES } from '../site/js/content/courses.js';
import { cleanCourse, isItem, pack, toCourseFile, unpack } from '../site/js/core/course.js';
import { scorm } from '../site/js/core/scorm.js';
import { unzip } from '../site/js/data/zip.js';
import { parseXml } from '../site/js/engine/xml.js';

let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${more ? `  (${more})` : ''}`);
};
for (const c of COURSES) {
  const notes = [];
  const x = cleanCourse(c.course, notes);
  check(
    `${c.name}: everything in it exists`,
    !notes.length && x.parts.length === c.course.parts.length,
    notes.join(' '),
  );
  const s = await pack(x);
  const y = await unpack(s);
  check(
    `${c.name}: the link gives back the same`,
    JSON.stringify(y) === JSON.stringify(x),
    `${s.length} characters`,
  );
  check(
    `${c.name}: and so does the file`,
    JSON.stringify(cleanCourse(JSON.parse(toCourseFile(x)))) === JSON.stringify(x),
  );
}
{
  // The package for learning platforms: complete, and safe with any title.
  const z = await unzip(
    scorm({ title: 'ROS 2 & "robots" <week 1>' }, 'https://nodetorobot.github.io/course#abc-_1'),
  );
  const text = (n) => new TextDecoder().decode(z.find?.((f) => f.name === n)?.data ?? z.get?.(n));
  const m = parseXml(text('imsmanifest.xml'));
  check('the list of the SCORM package can be read', /manifest/.test(JSON.stringify(m).slice(0, 200)));
  check(
    'the title keeps its signs',
    /ROS 2 &amp; &quot;robots&quot; &lt;week 1&gt;/.test(text('index.html')),
  );
  check(
    'it shows the course',
    text('index.html').includes('src="https://nodetorobot.github.io/course#abc-_1"'),
  );
  check('it only listens to us', /HOME = "https:\/\/nodetorobot\.github\.io"/.test(text('platform.js')));
}
const odd = [];
const o = cleanCourse(
  {
    title: '  a\nb ',
    text: 5,
    parts: [
      {
        items: [
          'a1',
          '#a2',
          'zz9',
          'drill-names-12',
          'drill-nope-1',
          { link: 'javascript:alert(1)', title: 'x' },
          { link: 'https://docs.ros.org/en/lyrical/', title: '<b>docs</b>' },
          7,
          null,
        ],
      },
      null,
      { title: 'x'.repeat(500), items: 'a1' },
    ],
  },
  odd,
);
check(
  'bad input is left out, good input stays',
  o.title === 'a b' &&
    JSON.stringify(o.parts[0].items) ===
      JSON.stringify([
        'a1',
        'a2',
        'drill-names-12',
        { link: 'https://docs.ros.org/en/lyrical/', title: '<b>docs</b>' },
      ]) &&
    o.parts.length === 3 &&
    o.parts[2].title.length === 90,
  `${odd.length} notes`,
);
for (const [x, re] of [
  [null, /not a course/],
  [[], /not a course/],
  [{ kind: 'other', parts: [] }, /something else/],
  [{ title: 'x' }, /parts/],
]) {
  let m = '';
  try {
    cleanCourse(x);
  } catch (e) {
    m = e.message;
  }
  check('nonsense is explained', re.test(m), m);
}
for (const s of ['', 'abc', '!!!', (await pack(COURSES[0].course)).slice(0, 80)]) {
  let m = '';
  try {
    await unpack(s);
  } catch (e) {
    m = e.message;
  }
  check('a broken link is explained', /not complete/.test(m));
}
check('unknown ids are unknown', !isItem('toString') && !isItem('__proto__') && isItem('concepts/qos'));
console.log(bad ? `${bad} problems` : 'Courses work');
process.exit(bad ? 1 : 0);
