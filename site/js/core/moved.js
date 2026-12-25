// The site had another address before. The page there sends people here, with
// the progress that their browser had kept (see the folder "moved").
import { fromFile } from './merge.js';
import { store } from './store.js';

const BEFORE = 'https://learn.nodetorobot.workers.dev';

/** "#moved=PROGRESS;REST" as { file, rest }. */
export async function unpack(hash) {
  const [, packed, rest] = /^#moved=([\w-]*);?(.*)$/s.exec(hash) || [];
  if (packed === undefined) return null;
  const bytes = Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const text = new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')));
  return { file: fromFile(await text.text()), rest };
}

/** Anybody can make a link with progress in it, so it counts only from the old address. */
const fromBefore = () =>
  document.referrer
    ? new URL(document.referrer).origin === BEFORE
    : confirm('Take over the progress that this browser kept at the old address of NodeToRobot?');

export async function takeOver() {
  const { hash, pathname, search } = location;
  const back = hash.replace(/^#moved=[\w-]*;?/, '');
  history.replaceState(history.state, '', pathname + search + (back ? `#${back}` : ''));
  try {
    const { file } = await unpack(hash);
    if (!fromBefore()) return;
    store.take(file.progress);
    store.takeFiles(file.files, false);
  } catch (e) {
    console.warn('The progress from the old address could not be read.', e);
  }
}
