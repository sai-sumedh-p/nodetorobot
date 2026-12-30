// "Report a problem": gathers what helps to repair it. The person sees all of it before anything is
// sent. The report goes to the owner of the site (supabase/functions/report), and nobody else can read
// it. Without that server, for example in a copy of the site, it can be copied or opened on GitHub.
import { copy, fill, h } from './dom.js';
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
const S = CONFIG.supabase;
/** Sends a report and returns its number. */
async function deliver(report) {
  const r = await fetch(`${S.url}/functions/v1/report`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: S.key },
    body: JSON.stringify(report),
  });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(answer.message || 'The report could not be sent.');
  return answer.number;
}

// about: where the person is, for example a level and its step.
// screen: the last lines of the terminal.
export function feedback({ about = '', screen = '' } = {}) {
  const page = `${document.title.replace(' · NodeToRobot', '')} (${location.pathname}${location.hash})${about ? `, ${about}` : ''}`;
  const facts = [
    `Page: ${page}`,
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
    maxlength: 4000,
    placeholder: 'What did you do? What happened? What did you expect?',
    'aria-label': 'What is wrong',
  });
  const back = h('input', {
    type: 'text',
    id: 'report-back',
    maxlength: 200,
    autocomplete: 'email',
    placeholder: 'Your email address, or leave it empty',
  });
  const note = h('p', { class: 'fine', role: 'status' });
  const text = () => `${box.value.trim() || '(nothing written)'}\n\n${facts}`;
  const title = () => (box.value.trim().split('\n')[0] || 'A problem').slice(0, 70);
  const say = (t, bad = false) => {
    note.textContent = t;
    note.classList.toggle('bad', bad);
  };
  const send = h(
    'button',
    {
      type: 'button',
      class: 'btn',
      onclick: async () => {
        if (box.value.trim().length < 3) {
          say('Please write in a few words what is wrong.', true);
          box.focus();
          return;
        }
        send.disabled = true;
        send.textContent = 'Sending…';
        try {
          const number = await deliver({ text: box.value, page, facts, answer: back.value });
          thanks(number);
        } catch (e) {
          say(
            /fetch|network|load failed/i.test(e.message)
              ? 'There is no connection. Your text is still here: try again, or copy it.'
              : e.message,
            true,
          );
          send.disabled = false;
          send.textContent = 'Send';
        }
      },
    },
    'Send',
  );
  const close = (label, kind = 'btn ghost') =>
    h('button', { type: 'button', class: kind, onclick: () => d.close() }, label);
  const github =
    !CONFIG.offline &&
    CONFIG.source &&
    h(
      'a',
      {
        href: `${CONFIG.source.replace(/\/$/, '')}/issues/new`,
        target: '_blank',
        rel: 'noopener',
        onclick: (e) => {
          e.currentTarget.href = `${CONFIG.source.replace(/\/$/, '')}/issues/new?title=${encodeURIComponent(title())}&body=${encodeURIComponent(text().slice(0, 5500))}`;
        },
      },
      S ? 'open it on GitHub' : 'Open it on GitHub',
    );
  const copying = h(
    'button',
    {
      type: 'button',
      class: S ? 'linklike' : 'btn',
      onclick: () => {
        copy(text());
        say('Copied.');
      },
    },
    S ? 'copy the text' : 'Copy the text',
  );
  const d = h(
    'dialog',
    { class: 'sheet feedback', 'aria-label': 'Report a problem' },
    h('h2', {}, 'Report a problem'),
    h(
      'p',
      {},
      CONFIG.offline
        ? 'Sending needs internet. Copy the text and send it later from the online site.'
        : 'A wrong sentence counts, too. Write it as you would say it.',
    ),
    box,
    S &&
      h('label', { class: 'report-back', for: 'report-back' }, h('span', {}, 'Do you want an answer?'), back),
    h('details', {}, h('summary', {}, 'This is sent with it'), h('pre', { tabindex: 0 }, facts)),
    h('div', { class: 'row' }, S && send, !S && github, !S && copying, close('Close')),
    note,
    S &&
      h(
        'p',
        { class: 'fine' },
        'Only the people who run this site can read it. You can also ',
        github,
        ' or ',
        copying,
        '.',
      ),
  );
  function thanks(number) {
    fill(
      d,
      h('h2', {}, 'It has arrived'),
      h('p', {}, `Thank you. It is report number ${number}, and a person will read it.`),
      h(
        'p',
        {},
        back.value.trim()
          ? `The answer goes to ${back.value.trim()}.`
          : 'You left no address, so we cannot answer you. But we read every report.',
      ),
      h('div', { class: 'row' }, close('Close', 'btn')),
    );
    d.querySelector('.btn').focus();
  }
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close();
  });
  document.body.append(d);
  d.showModal();
  box.focus();
}
