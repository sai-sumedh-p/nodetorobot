// What the first page has to load, by module. Used by tools/build.mjs --weigh.
export function weigh(metafile, entry) {
  const all = new Set();
  const visit = (name) => {
    if (all.has(name)) return;
    all.add(name);
    for (const i of metafile.outputs[name]?.imports || []) if (i.kind === 'import-statement') visit(i.path);
  };
  visit(entry);
  const parts = new Map();
  for (const out of all)
    for (const [input, { bytesInOutput }] of Object.entries(metafile.outputs[out]?.inputs || {}))
      parts.set(input, (parts.get(input) || 0) + bytesInOutput);
  return [...parts].sort((a, b) => b[1] - a[1]);
}
