// node tests/visits.mjs   The counter: what it sends, and when it sends nothing.
import assert from 'node:assert/strict';
import { CONFIG } from '../site/config.js';
import { countVisit, counterUrl } from '../site/js/core/visits.js';
import { runtimePolicy } from '../tools/site/runtime-policy.mjs';

const sent = [];
const at = (url, nav = {}, referrer = '') => {
  const set = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true });
  set('location', new URL(url));
  set('document', { referrer });
  set('navigator', { sendBeacon: (u) => sent.push(new URL(u)), ...nav });
  countVisit();
};
const home = CONFIG.home;

CONFIG.counter = '';
at(home);
assert.equal(sent.length, 0, 'without a code, nothing is sent');
CONFIG.counter = 'test-code';
at('http://localhost:8080/');
at(home, { webdriver: true });
at(home, { doNotTrack: '1' });
at(home, { globalPrivacyControl: true });
at(home + 'reports');
assert.equal(sent.length, 0, 'not for copies, robots, people who do not want it, and the owner');

at(home + 'teachers?x=1#join/SECRET.123', {}, 'https://www.linkedin.com/feed/private?id=7');
assert.equal(sent[0].origin + sent[0].pathname, 'https://test-code.goatcounter.com/count');
assert.deepEqual([...sent[0].searchParams.keys()], ['p', 'r', 'rnd']);
assert.equal(sent[0].searchParams.get('p'), '/teachers');
assert.equal(sent[0].searchParams.get('r'), 'www.linkedin.com');
at(home + 'teachers#other');
assert.equal(sent.length, 1, 'another place on the same page is no new visit');
at(home + 'learn', {}, 'https://www.linkedin.com/');
assert.equal(sent[1].searchParams.get('r'), '', 'where somebody came from counts once');

assert.equal(counterUrl({ counter: 'a', offline: true }), '');
assert.equal(counterUrl({ counter: 'evil.example/;x' }), '');
const rules = "script-src 'self'; connect-src 'self' https://x.test";
assert.equal(runtimePolicy(rules, { counter: '' }), rules);
assert.equal(
  runtimePolicy(rules, { counter: 'ab' }),
  "script-src 'self'; connect-src 'self' https://ab.goatcounter.com/count https://x.test",
);
console.log('The counter sends the page and the website before it, and nothing else.');
