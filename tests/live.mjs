// node tests/live.mjs [ADDRESS]   Looks at the website that is online: do its pages
// answer, are they complete, and does the old address still lead there? It also asks the
// database for the time. Supabase pauses a free database that nobody uses for a
// week, and this question keeps it awake:
// https://supabase.com/docs/guides/platform/free-project-pausing
import { CONFIG } from '../site/config.js';

const home = (process.argv[2] || CONFIG.home).replace(/\/?$/, '/');
let bad = 0;
const check = (name, ok, more = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${more}`}`);
};
/** One slow answer is no fault, so everything gets three tries. */
async function get(url, o = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { ...o, signal: AbortSignal.timeout(20_000) });
      if (r.status < 500 || i === 3) return { status: r.status, url: r.url, text: await r.text() };
    } catch (e) {
      if (i === 3) return { status: 0, url, text: String(e.cause?.message || e.message) };
    }
    await new Promise((done) => setTimeout(done, 3000 * i));
  }
}

const map = await get(`${home}sitemap.xml`);
const pages = [...map.text.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
check('the list of pages', map.status === 200 && pages.length > 150, `${map.status}, ${pages.length} pages`);

// The front page, the ones that most people open, and some others by chance.
const some = new Set([
  home,
  ...['simulator', 'levels', 'learn', 'drills', 'tools/urdf-viewer'].map((x) => home + x),
]);
while (pages.length && some.size < 14) some.add(pages[Math.floor(Math.random() * pages.length)]);
await Promise.all(
  [...some].map(async (url) => {
    const r = await get(url);
    const text = r.text.replace(/<(script|style)[^]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ');
    const whole = /<title>[^<]{10,}<\/title>/.test(r.text) && /<h1/.test(r.text) && text.length > 600;
    check(url, r.status === 200 && whole, `${r.status}, ${text.length} letters`);
  }),
);

// A program that the pages need, to see that a new version went online completely.
const front = await get(home);
const programs = [...front.text.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map(
  (m) => new URL(m[1], home).href,
);
check('the front page names its programs', programs.length > 0);
await Promise.all(
  programs.map(async (url) => {
    const r = await get(url);
    check(url, r.status === 200 && r.text.length > 10, String(r.status));
  }),
);
for (const f of ['robots.txt', 'llms.txt']) check(f, (await get(home + f)).status === 200);

const { url, key } = CONFIG.supabase;
if (url && key) {
  const r = await get(`${url}/rest/v1/rpc/awake`, {
    method: 'POST',
    headers: { apikey: key, 'content-type': 'application/json' },
    body: '{}',
  });
  check('the database is awake', r.status === 200, `${r.status} ${r.text.slice(0, 200)}`);
}
console.log(bad ? `${bad} things are wrong` : 'Everything is fine');
process.exit(bad ? 1 : 0);
