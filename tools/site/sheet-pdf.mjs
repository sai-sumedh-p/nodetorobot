// Static print output for both builds. The three standard PDF fonts and the
// existing QR encoder keep the build usable without a browser or network.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { deflateSync } from 'node:zlib';
import { matrix } from '../../site/js/core/class-qr.js';
import { code } from '../../site/js/content/levels.js';
import { pathOf } from '../../site/js/core/routes.js';
import { CONFIG } from '../../site/config.js';
import { makeSheets } from '../../site/js/content/lab-sheets.js';
import { pdfName } from '../../site/js/content/sheets.js';

const w = 595.28,
  h = 841.89,
  left = 29,
  width = w - left * 2;
const fmt = (x) => +x.toFixed(2);
function sizeOf(s, pt, font) {
  if (font === 'M') return s.length * 0.6 * pt;
  let n = 0;
  for (const c of s) {
    if (" il.,:!|'/".includes(c)) n += 0.29;
    else if ('ftjr()[]-'.includes(c)) n += 0.4;
    else if ('MW@mw%'.includes(c)) n += 0.96;
    else if (/[A-Z]/.test(c)) n += 0.75;
    else n += 0.58;
  }
  return n * pt * (font === 'B' ? 1.09 : 1);
}
function wrap(text, space, pt, font = 'R') {
  const out = [];
  for (let line of text.split('\n')) {
    while (sizeOf(line, pt, font) > space) {
      let i = line.length;
      while (i && sizeOf(line.slice(0, i), pt, font) > space) i--;
      const cut = line.lastIndexOf(' ', i);
      if (cut > i * 0.4) i = cut;
      if (i <= 0) throw Error('No space for ' + text);
      out.push(line.slice(0, i));
      line = line.slice(i).trimStart();
    }
    out.push(line);
  }
  return out;
}
function canvas() {
  const ops = [];
  const rect = (x, y, b, d, g = 0) => ops.push(`${g} g ${fmt(x)} ${fmt(h - y - d)} ${fmt(b)} ${fmt(d)} re f`);
  function text(x, y, s, pt = 10, font = 'R', grey = 0) {
    if (
      pt < 9 ||
      x < left - 1 ||
      x + sizeOf(s, pt, font) > w - left + 1 ||
      y > h - 20 ||
      y < 20 ||
      /[^\x20-\x7e·]/.test(s)
    )
      throw Error('Unsafe print bounds ' + [x, y, s, pt]);
    const literal = s.replace(/[\\()]/g, '\\$&');
    ops.push(`BT /${font} ${pt} Tf ${grey} g ${fmt(x)} ${fmt(h - y)} Td (${literal}) Tj ET`);
  }
  function lines(x, y, b, s, pt, font = 'R', step = pt + 2) {
    for (const l of wrap(s, b, pt, font)) {
      text(x, y, l, pt, font);
      y += step;
    }
    return y;
  }
  function flow(s, y) {
    const bw = (width - 64) / 3;
    s.flow.forEach((label, i) => {
      const x = left + i * (bw + 32);
      rect(x, y, bw, 24, 0.91);
      text(x + 9, y + 15.6, label, 10, 'M');
      if (i < 2) {
        const dir = s.id === 'tf' && i === 0 ? -1 : 1;
        rect(x + bw + 5, y + 12, 22, 1);
        for (let k = 0; k < 5; k++) rect(x + bw + 16 + dir * (10 - k), y + 12 - k, 1, k * 2 + 1);
      }
    });
  }
  function header(s, side) {
    rect(left, 26, 13, 13);
    rect(left + 3, 30, 2, 3, 1);
    rect(left + 8, 30, 2, 3, 1);
    text(left + 20, 36.5, 'NodeToRobot', 11, 'B');
    text(left + 118, 36.5, 'ROS 2 LYRICAL    /    LAB SHEET ' + s.number, 9.5, 'B');
    text(459, 36.5, side ? 'SIDE ' + side + ' OF 2' : 'A4   /   1 OF 1', 9, 'M');
    rect(left, 46, width, 1.4);
    text(left, 76, s.title, 21, 'B');
    return lines(left, 95, width, s.purpose, 10.5) + 3;
  }
  function footer(s) {
    const url = new URL(pathOf(s.level), CONFIG.home).href;
    const cells = matrix(url),
      unit = 1.52;
    rect(left, 720, width, 1.1);
    text(left, 738, 'Three mistakes to avoid', 11, 'B');
    let y = 754;
    s.mistakes.forEach((m, i) => {
      text(left, y, String(i + 1), 9.5, 'B');
      y = lines(left + 16, y, 426, m, 9.5) + 1;
    });
    if (y > 799) throw Error('Long notes ' + s.id);
    y = lines(left, 804, 450, s.note, 9);
    if (y > 828) throw Error('Long version ' + s.id);
    const edge = w - left - 70;
    cells.forEach((row, j) =>
      row.forEach((v, i) => {
        if (v) rect(edge + i * unit, 733 + j * unit, unit + 0.02, unit + 0.02);
      }),
    );
    text(edge, 811, 'Level ' + code(s.level), 9.5, 'B');
    return { ops, url };
  }
  return { rect, text, lines, header, footer, flow };
}
function topic(s) {
  const { rect, text, lines, header, footer, flow } = canvas();
  let y = header(s);
  const dense = ['cpp', 'tf'].includes(s.id);
  const sparse = ['linux', 'qos', 'daily', 'workspace'].includes(s.id);
  const gap = dense ? 3 : s.id === 'qos' ? 15 : s.id === 'linux' ? 13 : sparse ? 9 : 5;
  const pt = dense ? 9 : s.id === 'linux' || s.id === 'qos' ? 12 : sparse ? 10.5 : 9.5;
  const col = s.id === 'cpp' ? 322 : 300;
  for (const [group, rows] of s.groups) {
    y += gap + 5;
    text(left, y, group, dense ? 10 : 12, 'B');
    y += gap + 10;
    for (const [cmd, meaning] of rows) {
      const a = lines(left, y, col - 9, cmd, pt, 'M', pt + 1);
      const b = lines(left + col, y, width - col, meaning, pt, 'R', pt + 1);
      y = Math.max(a, b) + gap;
      rect(left, y - gap / 2 - pt, width, 0.35, 0.82);
    }
  }
  const two = ['cpp', 'python'].includes(s.id);
  if (s.files.length) {
    const codeTop = y + 6;
    for (const [i, [name, body]] of s.files.entries()) {
      const x = left + (two ? i * 275 : 0),
        b = two ? 262 : width;
      const top = two ? codeTop : y + 6;
      rect(x, top - 11, b, 16, 0.9);
      text(x + 4, top, name, 9.5, 'B');
      if (two && body.split('\n').some((l) => l.length > 48))
        throw Error('Reflow ' + name + ' in the source');
      const code = body
        .split('\n')
        .filter((l) => !dense || l.trim())
        .join('\n');
      const end = lines(x, top + 17, b, code, two || dense ? 9 : 9.5, 'M', dense ? 10.35 : 11.6);
      y = Math.max(y, end);
    }
  }
  if (s.faults) {
    text(left, y + 9, 'Ten messages and what to try', 12, 'B');
    y += 27;
    for (const [msg, help] of s.faults) {
      y = Math.max(lines(left, y, 244, msg, 9.25, 'M'), lines(left + 255, y, width - 255, help, 10)) + 7;
    }
  }
  if (s.table) {
    text(left, y + 18, s.table.title, 12, 'B');
    for (const [k, row] of s.table.rows.entries()) {
      rect(left, y + 31 + k * 22, width, 21, k === 0 ? 0.86 : 0.96);
      row.forEach((label, i) => text(left + 8 + i * 181, y + 45 + k * 22, label, 10, k === 0 ? 'B' : 'R'));
    }
    y += 105;
  }
  if (y > 681) throw Error('Content too tall for ' + s.id + ' at ' + y);
  const diagram = Math.min(y + 18, 682);
  flow(s, diagram);
  if (diagram < 603) {
    text(left, diagram + 57, 'Check yourself', 11, 'B');
    text(left, diagram + 74, s.question.ask, 10);
    rect(left, diagram + 94, width, 0.45, 0.5);
  }
  return footer(s);
}

// Split only between entries. Keep a group title with its first command.
function index(s) {
  const output = [];
  let side = 0,
    x,
    y,
    draw;
  const b = 260;
  function next() {
    if (x === left) {
      x = left + 277;
      y = top;
      return;
    }
    if (draw) {
      output.push(draw.footer(s));
    }
    draw = canvas();
    x = left;
    top = draw.header(s, ++side);
    y = top;
  }
  let top;
  next();
  for (const [group, rows] of s.groups) {
    let first = true;
    for (const [cmd, what] of rows) {
      const code = wrap(cmd, b, 9, 'M'),
        hint = wrap(what, b, 9);
      const inline = code.length === 1 && sizeOf(cmd, 9, 'M') + 12 + sizeOf(what, 9, 'R') <= b;
      const height = 9.6 * (code.length + (inline ? 0 : hint.length)) + 1.8;
      if (y + height + (first ? 21 : 0) > 678) {
        next();
        first = true;
      }
      if (first) {
        draw.rect(x, y - 5, b, 15, 0.89);
        draw.text(x + 4, y + 6, group, 9.5, 'B');
        y += 19;
        first = false;
      }
      if (inline) draw.text(x + sizeOf(cmd, 9, 'M') + 12, y, what, 9, 'R', 0.2);
      for (const line of code) {
        draw.text(x, y, line, 9, 'M');
        y += 9.6;
      }
      if (!inline)
        for (const line of hint) {
          draw.text(x, y, line, 9, 'R', 0.2);
          y += 9.6;
        }
      y += 1.8;
    }
  }
  if (y > 665) throw Error('No space for the index diagram ' + y);
  draw.flow(s, 683);
  output.push(draw.footer(s));
  if (output.length !== 2) throw Error('Command index overflow ' + side + ' ' + y);
  return output;
}

// Offsets are byte offsets. Streams use Latin-1 text and Flate compression.
export function pdf(pages) {
  const objects = ['', '<< /Type /Catalog /Pages 2 0 R >>', ''];
  const put = (s) => objects.push(s) - 1;
  for (const f of ['Helvetica', 'Helvetica-Bold', 'Courier'])
    put('<< /Type /Font /Subtype /Type1 /BaseFont /' + f + ' /Encoding /WinAnsiEncoding >>');
  const refs = pages.map(({ ops, url }) => {
    const z = deflateSync(Buffer.from(ops.join('\n'), 'latin1'));
    const stream = put(
      '<< /Filter /FlateDecode /Length ' + z.length + ' >>\nstream\n' + z.toString('latin1') + '\nendstream',
    );
    const link = put(
      `<< /Type /Annot /Subtype /Link /Rect [490 23 570 117] /Border [0 0 0] /A << /S /URI /URI (${url}) >> >>`,
    );
    return (
      put(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /R 3 0 R /B 4 0 R /M 5 0 R >> >> /Contents ${stream} 0 R /Annots [${link} 0 R] >>`,
      ) + ' 0 R'
    );
  });
  objects[2] = `<< /Type /Pages /Count ${refs.length} /Kids [${refs.join(' ')}] >>`;
  let doc = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = ['0000000000 65535 f '];
  for (let i = 1; i < objects.length; i++) {
    offsets.push(String(doc.length).padStart(10, '0') + ' 00000 n ');
    doc += i + ' 0 obj\n' + objects[i] + '\nendobj\n';
  }
  return Buffer.from(
    doc +
      `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${doc.length}\n%%EOF\n`,
    'latin1',
  );
}
export async function writeSheets(dir) {
  const data = await makeSheets((f) =>
    readFile(new URL('../../site/js/content/' + f, import.meta.url), 'utf8'),
  );
  await mkdir(dir, { recursive: true });
  const pages = [];
  for (const s of data) {
    const paper = s.id === 'all' ? index(s) : [topic(s)];
    await writeFile(new URL(pdfName(s.id), dir), pdf(paper));
    pages.push(...paper);
  }
  await writeFile(new URL(pdfName('lab-sheets'), dir), pdf(pages));
  return pages;
}
