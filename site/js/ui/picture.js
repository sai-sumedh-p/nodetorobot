import { h } from './dom.js';
import { basename } from '../engine/vfs.js';
import { save } from '../data/zip.js';

export const picture = (path) => /\.(?:pgm|png|jpe?g|webp|gif|bmp)$/i.test(path);

// The simulated filesystem uses one character per byte for binary files,
// including map_saver's P5 pictures. Never pass them through UTF-8.
export function contents(path, text) {
  return picture(path) ? Uint8Array.from(text, (c) => c.charCodeAt(0)) : text;
}
export async function readUpload(file) {
  if (!picture(file.name)) {
    const text = await file.text();
    if (text.includes('\0')) throw Error('Choose a text file or a supported picture.');
    return text;
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let n = 0; n < bytes.length; n += 8192) text += String.fromCharCode(...bytes.subarray(n, n + 8192));
  return text;
}

export function pgm(text) {
  let i = 0;
  const invalid = () => {
    throw Error('Invalid PGM');
  };
  const token = () => {
    while (i < text.length) {
      if (text[i] === '#') {
        while (i < text.length && text[i] !== '\n') i++;
      } else if (/\s/.test(text[i])) i++;
      else break;
    }
    const start = i;
    while (i < text.length && !/[\s#]/.test(text[i])) i++;
    return text.slice(start, i);
  };
  const number = () => {
    const t = token();
    if (!/^\d+$/.test(t)) invalid();
    return Number(t);
  };
  const type = token(),
    width = number(),
    height = number(),
    max = number();
  if (!['P2', 'P5'].includes(type) || !width || !height || width * height > 4000000 || max < 1 || max > 255)
    invalid();
  if (type === 'P5') {
    if (!/\s/.test(text[i])) invalid();
    i += text.startsWith('\r\n', i) ? 2 : 1;
    if (text.length - i < width * height) invalid();
  }
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let n = 0; n < pixels.length; n += 4) {
    const v = type === 'P5' ? text.charCodeAt(i++) : number();
    if (v > max) invalid();
    pixels[n] = pixels[n + 1] = pixels[n + 2] = (v * 255) / max;
    pixels[n + 3] = 255;
  }
  return { width, height, pixels };
}

export async function preview(files, doc) {
  const { path, text } = doc;
  const host = files.preview;
  const canvas = h('canvas', { role: 'img', 'aria-label': basename(path) });
  host.replaceChildren(h('p', {}, 'Opening picture…'));
  const current = () => files.tab === doc && doc.text === text && doc.path === path && !files.dead;
  try {
    const ctx = canvas.getContext('2d');
    const isMap = /\.pgm$/i.test(path);
    if (isMap) {
      const { width, height, pixels } = pgm(text);
      canvas.width = width;
      canvas.height = height;
      ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
    } else {
      const img = await createImageBitmap(new Blob([contents(path, text)]));
      try {
        if (img.width * img.height > 16000000) throw Error('Size');
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.drawImage(img, 0, 0);
      } finally {
        img.close();
      }
    }
    if (!current()) return;
    const button = (label, click) => h('button', { type: 'button', class: 'mini', onclick: click }, label);
    const viewport = h('div', { class: 'picture-view', tabindex: 0 }, canvas);
    let zoom = 1;
    const scale = (n) => {
      zoom = Math.max(1, Math.min(8, n));
      canvas.style.width = canvas.style.height = zoom * 100 + '%';
    };
    const yaml = path.replace(/\.pgm$/i, '.yaml');
    const info = [canvas.width + ' × ' + canvas.height];
    if (isMap && files.fs.isFile(yaml)) {
      try {
        const res = /^resolution:\s*([\d.]+)/m.exec(files.fs.read(yaml))?.[1];
        if (res) info.push(res + ' m/px');
      } catch {
        /* the picture can be readable even when the metadata is private */
      }
      info.push(button(basename(yaml), () => files.show(yaml)));
    }
    host.replaceChildren(
      h(
        'div',
        { class: 'picture-tools' },
        info.map((item) => (typeof item === 'string' ? h('span', {}, item) : item)),
        button('Zoom in', () => scale(zoom * 2)),
        button('Zoom out', () => scale(zoom / 2)),
        button('Download PNG', () =>
          canvas.toBlob((blob) => save(basename(path).replace(/\.[^.]+$/, '.png'), blob, 'image/png')),
        ),
      ),
      viewport,
    );
  } catch {
    if (current())
      host.replaceChildren(
        h('p', {}, 'Cannot read this picture. Check the file type and size, or save the map again.'),
      );
  }
}
