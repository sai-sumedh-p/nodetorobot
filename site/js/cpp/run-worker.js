// Runs the C++ programs of a lab, away from the page.
import { CppHost } from './host.js';
let batch = [];
let done = 0;
let soon = false;
// Everything a message led to goes back at once, with the count of messages
// that are dealt with: the page's clock waits for it.
const flush = () => {
  soon = false;
  const m = {};
  if (batch.length) m.ops = batch;
  if (done) m.done = done;
  batch = [];
  done = 0;
  if (m.ops || m.done) postMessage(m);
};
const later = () => {
  if (!soon) {
    soon = true;
    queueMicrotask(flush);
  }
};
const host = new CppHost(
  (o) => {
    batch.push(o);
    later();
  },
  { local: true },
);
host.onDone = () => {
  done++;
  later();
};
onmessage = ({ data }) => {
  if (data.t === 'reset') {
    for (const p of [...host.progs.values()]) {
      p.dead = true;
    }
    host.progs.clear();
    host.waits.clear();
    host.heap.length = 0;
    host.mail.length = 0;
    host.now = 0;
    done = 0;
    host.rest();
    return;
  }
  host.handle(data);
};
