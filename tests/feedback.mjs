// node tests/feedback.mjs   "Report a problem": what is shown is what is sent, nothing leaves before
// "Send", and a text is never lost.
import { El } from './dom.mjs';

// What a window and its fields can do in a browser.
Object.assign(El.prototype, {
  value: '',
  disabled: false,
  showModal() {},
  focus() {},
  remove() {},
  close() {
    this.fire('close');
  },
  click() {
    if (!this.disabled) this.fire('click');
  },
  querySelector(what) {
    return [...this.all()].find((e) =>
      what.startsWith('.') ? e.classList.contains(what.slice(1)) : e.tagName === what,
    );
  },
});
let shown = null;
document.body = { append: (d) => (shown = d) };
Object.assign(globalThis, { innerWidth: 1440, innerHeight: 771 });
Object.assign(location, { pathname: '/levels/1-2-make-copy-and-delete-files' });

const { feedback } = await import('../site/js/ui/feedback.js');
const { CONFIG } = await import('../site/config.js');
let bad = 0;
let n = 0;
const check = (name, ok, more = '') => {
  n++;
  if (ok) return;
  bad++;
  console.log(`FAIL ${name}  ${more}`);
};
const sent = [];
let answer = () => Response.json({ number: 12 });
globalThis.fetch = async (url, o) => {
  sent.push({ url: String(url), ...o, body: JSON.parse(o.body) });
  return answer();
};
const wait = () =>
  new Promise((r) => {
    setTimeout(r, 5);
  });
const open = (o) => {
  feedback(o);
  const d = shown;
  const send = [...d.all()].find((b) => b.tagName === 'button' && b.textContent === 'Send');
  return { d, text: d.querySelector('textarea'), back: d.querySelector('input'), send };
};
document.title = 'Make, copy and delete files · NodeToRobot';
let w = open({
  about: 'step 9 of 9',
  screen: "$ rm -r old\nrm: cannot remove 'old': No such file or directory\n/home/sai/secret.txt",
});
check('there is a button "Send"', w.send);
check('nothing is sent when the window opens', sent.length === 0);
w.send.click();
await wait();
check('an empty report is not sent', sent.length === 0 && /in a few words/.test(w.d.textContent));
w.text.value = 'The last step does not go on.';
w.back.value = 'me@example.com';
w.send.click();
await wait();
const r = sent[0];
check(
  'it goes to our own server',
  r?.url === `${CONFIG.supabase.url}/functions/v1/report` && r.method === 'POST',
);
check(
  'the text, the place and the address go with it',
  r?.body.text === 'The last step does not go on.' &&
    /step 9 of 9/.test(r.body.page) &&
    r.body.answer === 'me@example.com',
  JSON.stringify(r?.body),
);
check(
  'and the terminal, without the name of a real person',
  /cannot remove 'old'/.test(r?.body.facts) && !/home\/sai/.test(r.body.facts),
  r?.body.facts,
);
check(
  'nothing that was not shown',
  JSON.stringify(Object.keys(r?.body || {})) === '["text","page","facts","answer"]',
);
check(
  'it says that the report has arrived, and its number',
  /It has arrived/.test(w.d.textContent) && /number 12/.test(w.d.textContent),
);
// ---- when it goes wrong ----
w = open();
w.text.value = 'My long text that I do not want to write again.';
answer = () =>
  Response.json(
    { message: 'Too many reports in the last hour. Please send it a little later.' },
    { status: 429 },
  );
w.send.click();
await wait();
check('the reason is shown', /Too many reports/.test(w.d.textContent));
check(
  'the text is still there, and can be sent again',
  w.text.value.startsWith('My long') && !w.send.disabled && w.send.textContent === 'Send',
);
answer = () => {
  throw new TypeError('Failed to fetch');
};
w.send.click();
await wait();
check(
  'without a connection, too',
  /no connection/.test(w.d.textContent) && w.text.value.startsWith('My long') && !w.send.disabled,
);
check(
  'GitHub and copying are still possible',
  /open it on GitHub/.test(w.d.textContent) && /copy the text/.test(w.d.textContent),
);
console.log(bad ? `${bad} of ${n} failed` : `${n} checks: reports arrive, and nothing goes without a click`);
process.exit(bad ? 1 : 0);
