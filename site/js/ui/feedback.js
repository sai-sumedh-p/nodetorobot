// "Report a problem": gathers what helps to repair it. Nothing is sent from
// here. The person copies the text, or opens it on GitHub or in a mail.
import { copy, h, icon } from './dom.js';
import { CONFIG } from '../../config.js';
import { faults } from '../core/notes.js';

const browser = () => {
  const u = navigator.userAgent;
  const m =
    /(Edg|Firefox|OPR|SamsungBrowser)\/([\d.]+)/.exec(u) ||
    /(Chrome)\/([\d.]+)/.exec(u) ||
    /Version\/([\d.]+).*(Safari)/.exec(u);
  const name = m
    ? m[2] === 'Safari'
      ? `Safari ${m[1]}`
      : `${{ Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Samsung Internet' }[m[1]] || m[1]} ${m[2]}`
    : 'an unknown browser';
  const os = /Windows/.test(u)
    ? 'Windows'
    : /Android/.test(u)
      ? 'Android'
      : /iPhone|iPad/.test(u)
        ? 'iOS'
        : /Mac OS/.test(u)
          ? 'macOS'
          : /CrOS/.test(u)
            ? 'ChromeOS'
            : /Linux/.test(u)
              ? 'Linux'
              : 'an unknown system';
  return `${name.replace(/(\d+)\.[\d.]+/, '$1')} on ${os}`;
};

// about: where the person is, for example a level and its step.
// screen: the last lines of the terminal.
export function feedback({ about = '', screen = '' } = {}) {
  const facts = () =>
    [
      `Page: ${document.title.replace(' · NodeToRobot', '')} (${location.pathname}${location.hash})${about ? `, ${about}` : ''}`,
      `Browser: ${browser()}, window ${innerWidth} × ${innerHeight}`,
      ...(faults.length ? ['Faults of the page:', ...faults.slice(-4).map((f) => `  ${f}`)] : []),
      ...(screen
        ? [
            'Terminal:',
            ...screen
              .split('\n')
              .slice(-24)
              .map((l) => `  ${l}`),
          ]
        : []),
    ]
      .join('\n')
      .replace(/\/home\/[^/\s]+(?=\/)/g, (m) => (m === '/home/kit' ? m : '/home/...'));
  const box = h('textarea', {
    rows: 5,
    placeholder: 'What did you do? What happened? What did you expect?',
    'aria-label': 'What is wrong',
  });
  const added = h('pre', { tabindex: 0 }, facts());
  const done = h(
    'p',
    { class: 'fine', role: 'status' },
    'Nothing is sent by itself. You decide where this text goes.',
  );
  const text = () => `${box.value.trim() || '(nothing written)'}\n\n${added.textContent}`;
  const title = () => (box.value.trim().split('\n')[0] || 'A problem').slice(0, 70);
  const go = (url) => {
    const a = h('a', { href: url, target: '_blank', rel: 'noopener' });
    a.click();
  };
  const mail = /@/.test(CONFIG.contact || '') && !/^https?:/.test(CONFIG.contact);
  const d = h(
    'dialog',
    { class: 'sheet feedback', 'aria-label': 'Report a problem' },
    h('h2', {}, 'Report a problem'),
    h('p', {}, 'A wrong sentence counts, too. The shorter the way to repeat it, the faster it is repaired.'),
    box,
    h('details', {}, h('summary', {}, 'This is added to your text'), added),
    h(
      'div',
      { class: 'row' },
      CONFIG.source &&
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () =>
              go(
                `${CONFIG.source.replace(/\/$/, '')}/issues/new?title=${encodeURIComponent(title())}&body=${encodeURIComponent(text().slice(0, 5500))}`,
              ),
          },
          'Open it on GitHub',
        ),
      mail &&
        h(
          'button',
          {
            type: 'button',
            class: 'btn',
            onclick: () =>
              go(
                `mailto:${CONFIG.contact}?subject=${encodeURIComponent(`NodeToRobot: ${title()}`)}&body=${encodeURIComponent(text().slice(0, 1700))}`,
              ),
          },
          'Write a mail',
        ),
      h(
        'button',
        {
          type: 'button',
          class: CONFIG.source || mail ? 'btn ghost' : 'btn',
          onclick: () => {
            copy(text());
            done.textContent = 'Copied. Paste it into a message to the person who gave you this site.';
          },
        },
        icon('copy', 18),
        'Copy the text',
      ),
      h('button', { type: 'button', class: 'btn ghost', onclick: () => d.close() }, 'Close'),
    ),
    done,
  );
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  d.showModal();
  box.focus();
}
