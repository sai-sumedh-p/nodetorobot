// Generates the C++ headers of messages, services and actions, as
// rosidl_generator_cpp does.
import { isPrim } from '../engine/types.js';

const CPP = {
  bool: 'bool',
  byte: 'unsigned char',
  char: 'unsigned char',
  int8: 'int8_t',
  uint8: 'uint8_t',
  int16: 'int16_t',
  uint16: 'uint16_t',
  int32: 'int32_t',
  uint32: 'uint32_t',
  int64: 'int64_t',
  uint64: 'uint64_t',
  float32: 'float',
  float64: 'double',
  string: 'std::string',
  wstring: 'std::u16string',
};
export const snake = (s) =>
  s
    .replace(/(.)([A-Z][a-z]+)/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
const cls = (full) =>
  full
    .split('/')
    .join('::')
    .replace(/::msg::|::srv::|::action::/, (m) => m);
export const headerOf = (full) => {
  const [p, k, n] = full.split('/');
  return `${p}/${k}/${snake(n)}.hpp`;
};
const lit = (t, v) =>
  t === 'string'
    ? JSON.stringify(v)
    : t === 'bool'
      ? String(!!v)
      : t === 'float32'
        ? `${Number.isInteger(v) ? v.toFixed(1) : v}f`
        : t === 'float64'
          ? Number.isInteger(v)
            ? v.toFixed(1)
            : String(v)
          : t === 'int64'
            ? `${v}LL`
            : t === 'uint64'
              ? `${v}ULL`
              : t === 'uint32'
                ? `${v}u`
                : String(v);

function struct(d, name, inner = '') {
  const L = [
    `struct ${name}`,
    '{',
    `  using SharedPtr = std::shared_ptr<${name}>;`,
    `  using ConstSharedPtr = std::shared_ptr<const ${name}>;`,
    `  using UniquePtr = std::unique_ptr<${name}>;`,
    `  using ConstUniquePtr = std::unique_ptr<const ${name}>;`,
    `  using WeakPtr = std::weak_ptr<${name}>;`,
  ];
  for (const c of d.consts || [])
    L.push(
      c.type === 'string'
        ? `  static inline const std::string ${c.name} = ${lit('string', c.value)};`
        : `  static constexpr ${CPP[c.type]} ${c.name} = ${lit(c.type, c.value)};`,
    );
  for (const f of d.fields) {
    const t = isPrim(f.type) ? CPP[f.type] : cls(f.type);
    if (f.arr) {
      L.push(
        f.arr.fixed
          ? `  std::array<${t}, ${f.arr.n}> ${f.name}{${f.def ? f.def.map((x) => lit(f.type, x)).join(', ') : ''}};`
          : `  std::vector<${t}> ${f.name}{${f.def ? f.def.map((x) => lit(f.type, x)).join(', ') : ''}};`,
      );
      continue;
    }
    const v = f.def !== undefined && f.def !== null ? f.def : f.type === 'bool' ? false : 0;
    L.push(
      !isPrim(f.type)
        ? `  ${t} ${f.name}{};`
        : f.type === 'string'
          ? `  std::string ${f.name}${f.def ? ` = ${lit('string', f.def)}` : ''};`
          : f.type === 'wstring'
            ? `  std::u16string ${f.name};`
            : `  ${t} ${f.name} = ${lit(f.type, v)};`,
    );
  }
  if (!d.fields.length) L.push('  uint8_t structure_needs_at_least_one_member = 0;');
  L.push(
    inner,
    `  static constexpr const char * _type = "${d.full}";`,
    `  template<class A> static void _io(A & a, ${'auto &'} m) { ${(d.fields.length ? d.fields.map((f) => f.name) : ['structure_needs_at_least_one_member']).map((n) => `a(m.${n});`).join(' ')} }`,
    `  bool operator==(const ${name} &) const = default;`,
    '};',
  );
  return L.filter((x) => x !== '').join('\n');
}

// All headers that `full` needs, itself included, as { path: text }.
export function generate(types, full, out = {}) {
  const path = headerOf(full);
  if (out[path]) return out;
  const d = types.get(full);
  const [pkg, kind, name] = full.split('/');
  const parts = d.parts ? Object.entries(d.parts) : [[null, d]];
  const uses = [
    ...new Set(parts.flatMap(([, p]) => p.fields.filter((f) => !isPrim(f.type)).map((f) => f.type))),
  ];
  out[path] = '-';
  for (const u of uses) generate(types, u, out);
  const body = parts.map(([, p]) => struct(p, p.name));
  if (d.parts) {
    const f = Object.keys(d.parts);
    body.push(
      `struct ${name}\n{\n${f.map((n) => `  using ${n} = ${name}_${n};`).join('\n')}\n  static constexpr const char * _type = "${full}";\n};`,
    );
  }
  out[path] =
    `// generated from ${pkg}/${kind}/${name}.${kind}\n#pragma once\n#include <array>\n#include <cstdint>\n#include <memory>\n#include <string>\n#include <vector>\n\n#include "n2r/msg.hpp"\n${uses.map((u) => `#include "${headerOf(u)}"\n`).join('')}#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)\n\nnamespace ${pkg}::${kind}\n{\n${body.join('\n')}\n}  // namespace ${pkg}::${kind}\n#pragma clang attribute pop\n`;
  return out;
}
// Maps every header path to its type, to answer an #include.
export function index(types) {
  const m = new Map();
  for (const [full, d] of types.map)
    if (!/_(Request|Response|Goal|Result|Feedback)$/.test(full) || d.parts) m.set(headerOf(full), full);
  return m;
}
export function headersFor(types, sources) {
  const all = index(types);
  const out = {};
  const seen = new Set();
  const scan = (text) => {
    for (const m of text.matchAll(/^\s*#\s*include\s*[<"]([\w./]+)[>"]/gm))
      if (all.has(m[1]) && !seen.has(m[1])) {
        seen.add(m[1]);
        generate(types, all.get(m[1]), out);
      }
  };
  sources.forEach(scan);
  return out;
}
