import { h, inline } from './dom.js';

// One question at the end: did it land?
export function question(q) {
  const why = h('p', { class: 'why', hidden: true, 'aria-live': 'polite' });
  const bs = q.a.map((a, i) =>
    h(
      'button',
      {
        type: 'button',
        onclick: () => {
          globalThis.dispatchEvent?.(
            new CustomEvent('class-task', { detail: { kind: i === q.ok ? 'answer' : 'retry' } }),
          );
          why.hidden = false;
          if (i === q.ok) {
            bs.forEach((b) => {
              b.disabled = true;
            });
            bs[i].classList.add('right');
            why.innerHTML = inline(q.why);
          } else {
            bs[i].classList.add('wrong');
            bs[i].disabled = true;
            why.textContent = 'Not that one. Look again.';
          }
        },
      },
      h('span', { html: inline(a) }),
    ),
  );
  return h(
    'fieldset',
    { class: 'ask con-ask' },
    h('legend', {}, h('strong', {}, 'One question to check. '), h('span', { html: inline(q.q) })),
    bs,
    why,
  );
}
