// Counts which pages are opened, and nothing about who opened them. The counter is GoatCounter: no cookie,
// nothing kept in the browser, and no program from there is loaded. Settings: "counter" in config.js.
import { CONFIG } from '../../config.js';

/** Where the numbers go, or '' when this copy does not count. */
export const counterUrl = (config = CONFIG) =>
  !config.offline && /^[a-z0-9][a-z0-9-]*$/.test(config.counter || '')
    ? `https://${config.counter}.goatcounter.com/count`
    : '';

let last = '';

/** Counts the page of the current address once. What stands behind "#" can hold a class code: it is never sent. */
export function countVisit() {
  const url = counterUrl();
  const path = location.pathname;
  if (!url || path === last || path === '/reports') return;
  if (location.origin !== new URL(CONFIG.home).origin) return; // a copy, or a test on your own computer
  if (navigator.webdriver || navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  let from = '';
  try {
    const host = last ? '' : new URL(document.referrer).hostname; // only the name of the other website
    if (host !== location.hostname) from = host;
  } catch {
    // typed in, a bookmark or a QR code
  }
  last = path;
  const query = new URLSearchParams({ p: path, r: from, rnd: Math.random().toString(36).slice(2, 7) });
  navigator.sendBeacon?.(`${url}?${query}`);
}
