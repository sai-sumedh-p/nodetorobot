// When a learning platform shows a course in a frame (see scorm.js), it hears how
// much of the course is done: two numbers, and nothing about the person.
import { nameAt } from './routes.js';
import { store } from './store.js';

const KEY = 'n2r-framed';
const keep = (v) => {
  try {
    if (v) sessionStorage.setItem(KEY, v);
    return sessionStorage.getItem(KEY);
  } catch {
    return v || null;
  }
};
export async function tell() {
  const [page, own] = (nameAt(location.pathname, location.hash) || '').split('/');
  const packed = keep(page === 'course' ? own : null);
  if (!packed) return;
  const [{ unpack }, { look }] = await Promise.all([import('./course.js'), import('../ui/course.js')]);
  const x = await look(await unpack(packed));
  parent.postMessage({ kind: 'nodetorobot-course', done: x.done, of: x.count }, '*');
}
const quietly = () => tell().catch(() => {});
store.on(quietly);
quietly();
