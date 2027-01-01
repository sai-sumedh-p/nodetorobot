// Suggestions for a conversation only. No scores are written to the database.
export function quick(result) {
  const elapsed = Date.parse(result?.finished_at) - Date.parse(result?.started_at);
  const limit = result?.task.startsWith('read/') ? 30 : 5;
  return elapsed >= 0 && elapsed < limit * 1000 ? limit : 0;
}

const tokens = (source) => source.replace(/^# \/home\/[^\n]+$/gm, '').match(/[\p{L}\p{N}_]+|[^\s]/gu) || [];
function groups(text) {
  const words = tokens(text);
  const set = new Set();
  for (let i = 4; i < words.length; i++) set.add(words.slice(i - 4, i + 1).join(' '));
  return set;
}
// Compare overlapping groups of five tokens. Ignore shared starter code and very short snippets.
export async function similar({ programs, starter }) {
  const base = groups(starter.map((f) => f.text).join('\n'));
  const seen = [],
    pairs = [];
  let last = performance.now();
  for (const { id, program } of programs) {
    const keys = groups(program);
    for (const key of base) keys.delete(key);
    if (keys.size < 30) continue;
    let best = 0,
      match;
    for (const prev of seen) {
      if (performance.now() - last > 35) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        last = performance.now();
      }
      if (Math.min(keys.size, prev.keys.size) < 0.8 * Math.max(keys.size, prev.keys.size)) continue;
      let hits = 0;
      for (const k of keys) if (prev.keys.has(k)) hits++;
      const fraction = hits / Math.max(keys.size, prev.keys.size);
      if (fraction > best) {
        best = fraction;
        match = prev.id;
      }
    }
    if (best >= 0.8) pairs.push({ a: match, b: id, percent: Math.round(best * 100) });
    seen.push({ id, keys });
  }
  return pairs;
}
