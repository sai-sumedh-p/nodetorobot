// Loads one track's lessons when a level from it is opened.
import { asset } from '../core/where.js';
import { combine, parseLessons } from './parse.js';

const got = new Map();
export async function level(id) {
  const r = id[0];
  if (!got.has(r))
    got.set(
      r,
      Promise.all([
        fetch(asset(`js/content/${r}.md`)).then((x) => {
          if (!x.ok) throw new Error(`lesson file ${r}.md: ${x.status}`);
          return x.text();
        }),
        import(`./${r}.js`),
      ]),
    );
  try {
    const [text, logic] = await got.get(r);
    const t = parseLessons(text)[id];
    if (!t) throw new Error(`level ${id} is missing from ${r}.md`);
    return combine(t, logic.default[id] || {});
  } catch (e) {
    got.delete(r);
    throw e;
  }
}
