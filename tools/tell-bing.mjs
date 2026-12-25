// node tools/tell-bing.mjs [ADDRESS...]
//
// Tells Bing, Yandex, Seznam, Naver and others (https://www.indexnow.org) that
// pages are new or changed. Without addresses, it hands in all pages of the
// sitemap that is online. Google does not take part: it reads the sitemap.
import { readdir } from 'node:fs/promises';
import { CONFIG } from '../site/config.js';

const { host, origin } = new URL(CONFIG.home);
const files = await readdir(new URL('./site/root/', import.meta.url));
const key = files.find((f) => /^[0-9a-f]{32}\.txt$/.test(f))?.slice(0, -4);
if (!key) throw new Error('no key file in tools/site/root');

let urlList = process.argv.slice(2).map((a) => new URL(a, origin).href);
if (!urlList.length) {
  const map = await (await fetch(`${origin}/sitemap.xml`)).text();
  urlList = [...map.matchAll(/<loc>([^<]+)/g)].map((m) => m[1]);
}
const r = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host, key, keyLocation: `${origin}/${key}.txt`, urlList }),
});
console.log(`${urlList.length} addresses handed in: ${r.status} ${r.statusText} ${await r.text()}`);
if (!r.ok) process.exitCode = 1;
