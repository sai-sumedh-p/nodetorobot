// Fixed QR version 6, byte mode, level L, mask 0. Two equal blocks.
// No third-party encoding service sees the classroom link.
export function matrix(text) {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 134) throw Error('Link too long for this QR code. Share the text link instead.');
  const data = [64 | (bytes.length >> 4)];
  let low = bytes.length << 4;
  for (const b of bytes) {
    data.push((low & 255) | (b >> 4));
    low = b << 4;
  }
  data.push(low & 255);
  for (let i = 0; data.length < 136; i++) data.push(i % 2 ? 17 : 236);
  function times(a, b) {
    let x = 0;
    while (b) {
      if (b & 1) x ^= a;
      b >>= 1;
      a = (a << 1) ^ (a & 128 ? 285 : 0);
    }
    return x;
  }
  const poly = [1];
  for (let i = 0, root = 1; i < 18; i++, root = times(root, 2)) {
    poly.push(0);
    for (let j = i + 1; j > 0; j--) poly[j] ^= times(poly[j - 1], root);
  }
  function block(row) {
    const rest = Array(18).fill(0);
    for (const b of row) {
      const lead = b ^ rest.shift();
      rest.push(0);
      for (let j = 0; j < 18; j++) rest[j] ^= times(poly[j + 1], lead);
    }
    return row.concat(rest);
  }
  const a = block(data.slice(0, 68)),
    b = block(data.slice(68));
  const payload = a.flatMap((x, i) => [x, b[i]]);
  const grid = Array.from({ length: 41 }, () => Array(41).fill(null));
  for (let i = 0; i < 41; i++) grid[6][i] = grid[i][6] = 1 - (i % 2);
  for (const [x, y] of [
    [3, 3],
    [37, 3],
    [3, 37],
    [34, 34],
  ]) {
    const align = x === 34,
      r = align ? 2 : 4;
    for (let j = -r; j <= r; j++)
      for (let i = -r; i <= r; i++) {
        const d = Math.max(Math.abs(i), Math.abs(j));
        if (grid[y + j] && grid[y + j][x + i] !== undefined)
          grid[y + j][x + i] = +(align ? d !== 1 : d !== 2 && d !== 4);
      }
  }
  for (let i = 0; i < 15; i++) {
    const bit = (0x77c4 >> i) & 1;
    if (i < 8) grid[i + (i >= 6)][8] = grid[8][40 - i] = bit;
    else grid[8][14 - i + (i === 8)] = grid[26 + i][8] = bit;
  }
  grid[33][8] = 1;
  let n = 0,
    up = true;
  for (let right = 40; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let i = 0; i < 41; i++) {
      const y = up ? 40 - i : i;
      for (let x = right; x >= right - 1; x--)
        if (grid[y][x] === null) {
          grid[y][x] = ((payload[n >> 3] >> (7 - (n % 8))) & 1) ^ +((x + y) % 2 === 0);
          n++;
        }
    }
    up = !up;
  }
  return grid;
}
