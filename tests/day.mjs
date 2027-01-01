// node tests/day.mjs [ADDRESS]   In a browser: a first visit, somebody who comes back, a repair with help that
// returns the next day, the teacher page, and three robots that share a floor. Needs Playwright, see look.mjs.
import { createRequire } from 'node:module';

const { chromium } = createRequire(`${process.env.PW || process.cwd()}/x.js`)('playwright');
const home = process.argv[2] || 'http://localhost:4377';
const b = await chromium.launch({
  channel: process.env.CHANNEL,
  args: process.env.GPU ? ['--use-angle=d3d11', '--enable-gpu'] : [],
});
let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (!ok) bad++;
  if (!ok || process.env.ALL) console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}  ${more}`);
};
const day = (k) => {
  const d = new Date();
  d.setDate(d.getDate() - k);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/** A browser of its own, with progress or without. */
async function visitor(progress, opts = {}) {
  const c = await b.newContext({ viewport: { width: 1440, height: 900 }, ...opts });
  await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: home }).catch(() => {});
  if (progress)
    await c.addInitScript(
      (s) => localStorage.getItem('nodetorobot.v1') || localStorage.setItem('nodetorobot.v1', s),
      JSON.stringify(progress),
    );
  const p = await c.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  return p;
}
const some = {
  v: 1,
  xp: 950,
  at: 'a6',
  days: [day(3), day(1)],
  done: Object.fromEntries(
    ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((k) => [k, { at: day(1), clean: true, ms: 9e4 }]),
  ),
  drills: { names: { n: 1, best: 90000 } },
  miss: { 'drill-names': { n: 1, stage: 0, due: day(0), at: day(1) } },
};
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('nodetorobot.v1')));

const jobs = {
  async first() {
    const p = await visitor(null);
    await p.goto(home);
    await p.waitForSelector('html.panels', { state: 'attached' });
    check('first visit: the page says what it is', /Learn ROS/.test(await p.locator('.hero h1').innerText()));
    check('first visit: six entries in the menu', (await p.locator('.top nav a').count()) === 6);
    const open = () =>
      p.evaluate(() =>
        ['proof', 'own', 'build', 'broken', 'measured']
          .filter((i) => !document.getElementById(i).hidden)
          .join(),
      );
    check('first visit: one panel is open', (await open()) === 'proof', await open());
    await p.locator('#tab-broken').click();
    check('first visit: another one opens', (await open()) === 'broken', await open());
    await p.locator('#tab-broken').press('ArrowRight');
    check('first visit: also with the keys', (await open()) === 'measured', await open());
    await p.goto(`${home}/#broken`);
    await p.waitForFunction(() => document.getElementById('proof').hidden);
    check('an old link to a panel opens it', (await open()) === 'broken', await open());
    check('first visit: no error', !p.errors.length, p.errors.join(' | '));
  },
  /** Only one robot on the front page, also when somebody looks along the floor. */
  async twin() {
    for (const o of [{}, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
      const p = await visitor(null, o);
      await p.goto(home);
      check('front page: a picture is there at once', await p.locator('.hero-stage img').isVisible());
      await p.locator('.hero-stage canvas').scrollIntoViewIfNeeded();
      await p.waitForSelector('.hero-stage.alive', { timeout: 30000 });
      check('front page: and gone when the robot lives', !(await p.locator('.hero-stage img').isVisible()));
      check('one robot: no error', !p.errors.length, p.errors.join(' | '));
    }
  },
  /** The robot of the road grows while somebody scrolls. */
  async road() {
    for (const [w, h] of [
      [1920, 1080],
      [2560, 1440],
      [390, 844],
    ]) {
      const p = await visitor(null, { viewport: { width: w, height: h } });
      await p.goto(home);
      await p.waitForSelector('#road-list button, #road-list a');
      await p.waitForTimeout(1500); // the pictures above it arrive and move it
      const seen = [];
      for (const part of [0.1, 0.5, 0.9]) {
        await p.evaluate((x) => {
          const r = document.querySelector('#road').getBoundingClientRect();
          scrollTo({ top: scrollY + r.top + (r.height - innerHeight) * x, behavior: 'instant' });
        }, part);
        await p.waitForTimeout(500);
        seen.push(
          await p.evaluate(() => {
            const s = document.querySelector('#road');
            const t = document.querySelector('.road-text').getBoundingClientRect();
            return `${getComputedStyle(s).getPropertyValue('--run')} ${t.top >= 0 && t.top < innerHeight}`;
          }),
        );
      }
      check(
        `road at ${w}: three places, three tracks, always in the window`,
        new Set(seen).size === 3 && seen.every((x) => /true/.test(x)),
        seen.join(' / '),
      );
      check(`road at ${w}: no error`, !p.errors.length, p.errors.join(' | '));
    }
  },
  async back() {
    for (const o of [{}, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
      const p = await visitor(some, o);
      await p.goto(home);
      await p.waitForSelector('.day-list li');
      const text = await p.locator('.day-list').innerText();
      check(
        'back: once more, a level, and the robot of the day',
        (await p.locator('.day-list li').count()) === 3 && /4\.1/.test(text),
        text,
      );
      check(
        'back: nothing sticks out',
        (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
      );
      const sim = p.locator('.hero-copy').getByRole('link', { name: 'Open the simulator' });
      check(
        'back: the simulator is one click away',
        (await sim.isVisible()) && /\/simulator$/.test(await sim.evaluate((x) => x.href)),
      );
      await p.goto(`${home}/progress`);
      await p.waitForSelector('.cal i[data-n="3"]');
      check(
        'progress: what comes back',
        /These come back[\s\S]*Commands go nowhere/.test(await p.locator('.prog-day').innerText()),
      );
      check('back: no error', !p.errors.length, p.errors.join(' | '));
    }
  },
  /** A repair with the button "Show me" comes back tomorrow. */
  async help() {
    const p = await visitor({ ...some, miss: {} });
    await p.goto(`${home}/drills/names-1`);
    await p.getByRole('button', { name: 'Show me the fix' }).click({ timeout: 20000 });
    const how = await p.locator('.steps .cmds').innerText();
    check('help: also what to stop, and which key', /Ctrl\+C[\s\S]*ros2 run[\s\S]*press i/.test(how), how);
    await p.locator('.xterm').first().click();
    await p.keyboard.press('Control+c');
    await p.waitForTimeout(500);
    await p.locator('.steps').getByRole('button', { name: 'Run', exact: true }).first().click();
    await p.waitForTimeout(2500);
    await p.locator('.xterm').first().click();
    for (let i = 0; i < 40 && !(await p.locator('dialog.fit').count()); i++) {
      await p.keyboard.type('iii');
      await p.waitForTimeout(400);
    }
    await p.waitForSelector('dialog.fit', { timeout: 5000 });
    const text = await p.locator('dialog.fit').innerText();
    check('help: it says that it comes back', /comes back tomorrow/.test(text), text.slice(0, 200));
    const d = await saved(p);
    check(
      'help: and it is kept',
      d.miss['drill-names']?.stage === 0 && d.log[day(0)] === 1,
      JSON.stringify([d.miss, d.log]),
    );
    await p.getByRole('button', { name: 'Send it to a friend' }).click();
    await p.waitForTimeout(500);
    const t = await p.evaluate(() => navigator.clipboard.readText()).catch(() => 'not allowed');
    check('help: a friend gets the same robot', /drills\/names#1$/.test(t) && !/without a hint/.test(t), t);
    await p.goto(`${home}/progress`);
    await p.getByText('What you learned today').waitFor();
    check(
      'progress: the idea behind the repair',
      /What you learned today[\s\S]*The driver listened/.test(await p.locator('.prog-day').innerText()),
    );
    check('help: no error', !p.errors.length, p.errors.join(' | '));
  },
  async teach() {
    const p = await visitor(null);
    if (['localhost', '127.0.0.1'].includes(new URL(home).hostname))
      await p
        .context()
        .route('**/*', (r) =>
          new URL(r.request().url()).origin === new URL(home).origin ? r.continue() : r.abort(),
        );
    await p.goto(`${home}/teachers#lecture`);
    await p.waitForSelector('.teach-lecture li');
    // The text is there at once. The buttons work when the living page has taken its place.
    await p.waitForFunction(() => {
      const v = document.getElementById('view');
      return !v.dataset.ready && v.children.length === 1 && !v.firstElementChild.hidden;
    });
    const links = await p.locator('.teach-lecture a.btn').evaluateAll((l) => l.map((a) => a.href));
    check('teachers: five things for a lecture', links.length === 5);
    check('teachers: the builder is closed', !(await p.locator('#builder').count()));
    await p.locator('.teach-back').click();
    await p.locator('.teach-index a').filter({ hasText: 'Ready-made courses' }).click();
    await p.getByRole('button', { name: 'Change it' }).nth(1).click();
    await p.locator('.tb-part').first().waitFor();
    check(
      'teachers: and opens with a course',
      (await p.locator('#builder').isVisible()) && (await p.locator('.tb-part').count()) > 5,
    );
    await p.goBack();
    await p.getByRole('button', { name: 'Look at it' }).nth(1).click();
    await p.waitForSelector('.course-part');
    check(
      'teachers: a semester can be printed',
      await p.getByRole('button', { name: 'Print the plan' }).isVisible(),
    );
    for (const l of links) {
      await p.goto(l);
      await p.waitForTimeout(900);
      check(`teachers: ${l.replace(home, '')} opens`, !(await p.getByText('This page did not load').count()));
    }
    check('teachers: no error', !p.errors.length, p.errors.join(' | '));
  },
  async sheet() {
    for (const o of [{}, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]) {
      const p = await visitor(null, o);
      await p.goto(`${home}/reference`);
      await p.waitForFunction(() => !document.getElementById('view').dataset.ready);
      await p.getByRole('link', { name: 'Cheat sheet to print' }).click();
      // The first sheet is folded away below the sheets for each topic.
      await p.getByText('Original cheat sheet and PDF').click();
      await p.waitForSelector('.cs-part li');
      check('cheat sheet: found from the reference', /\/cheat-sheet$/.test(p.url()), p.url());
      check(
        'cheat sheet: nothing sticks out',
        (await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)) <= 0,
      );
      await p.getByRole('button', { name: 'Copy: ros2 node list', exact: true }).click();
      await p.waitForTimeout(400);
      const got = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      check('cheat sheet: a command can be copied', got === 'ros2 node list', got);
      const wait = p.waitForEvent('download');
      await p.getByRole('link', { name: 'Download the PDF' }).click();
      const { size } = await (await import('node:fs/promises')).stat(await (await wait).path());
      check('cheat sheet: the PDF arrives', size > 50000, String(size));
      check('cheat sheet: no error', !p.errors.length, p.errors.join(' | '));
    }
  },
  async fleet() {
    const p = await visitor(null);
    const ends = () =>
      p
        .waitForFunction(
          () => /arrived after|Arrived after|crashed/.test(document.querySelector('.bl-say').textContent),
          null,
          { timeout: 25000 },
        )
        .then(() => p.locator('.bl-say').innerText());
    await p.goto(`${home}/tools/path-planning-simulator#crossing`);
    await p.waitForSelector('.fp-mate');
    await p.getByRole('button', { name: '4×' }).click();
    await p.getByRole('button', { name: 'Drive' }).click();
    check('fleet: with the right of way', /All 3 arrived/.test(await ends()));
    await p.getByLabel('One robot has the right of way').uncheck();
    await p.getByRole('button', { name: 'Drive' }).click();
    check('fleet: without it', /Kit and Pip crashed/.test(await ends()));
    await p.getByRole('button', { name: 'Copy a link' }).click();
    const u = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    await p.goto('about:blank');
    await p.goto(u);
    await p.waitForSelector('.fp-mate');
    check(
      'fleet: the link has the floor and the rule',
      !(await p.getByLabel('One robot has the right of way').isChecked()),
    );
    await p.getByRole('button', { name: 'Three shelves' }).click();
    await p.getByRole('button', { name: '4×' }).click();
    await p.getByRole('button', { name: 'Drive' }).click();
    check(
      'fleet: one robot alone, as before',
      /Arrived after/.test(await ends()) && (await p.locator('.fp-mate').count()) === 0,
    );
    check('fleet: no error', !p.errors.length, p.errors.join(' | '));
  },
};
const only = process.argv.slice(3);
await Promise.all(
  Object.entries(jobs)
    .filter(([k]) => !only.length || only.includes(k))
    .map(([k, f]) =>
      f().catch((e) => check(`${k} runs to the end`, false, e.message.split('\n').slice(0, 2).join(' '))),
    ),
);
await b.close();
console.log(bad ? `${bad} of ${n} checks failed` : `A day on the site works: ${n} checks`);
process.exit(bad ? 1 : 0);
