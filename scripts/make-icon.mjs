/**
 * Builds build/icon.ico from code — no image dependencies.
 * ICO entries use 32-bit BMP DIBs, generated with 4x supersampling.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 24, 32, 48, 64, 128, 256];

function insideRoundedRect(x, y, r) {
  if (x < 0 || y < 0 || x > 1 || y > 1) return false;
  const dx = Math.max(r - x, x - (1 - r), 0);
  const dy = Math.max(r - y, y - (1 - r), 0);
  return dx * dx + dy * dy <= r * r || (x >= r && x <= 1 - r) || (y >= r && y <= 1 - r);
}

function colourAt(x, y) {
  // normalized coordinates, origin top-left
  const ink = [15, 22, 17, 255];
  const paper = [252, 252, 250, 255];
  const moss = [75, 94, 30, 255];

  const inBg = insideRoundedRect(x, y, 0.28);
  if (!inBg) return [0, 0, 0, 0];

  // P stem
  if (x >= 0.29 && x <= 0.4 && y >= 0.25 && y <= 0.76) return paper;
  // P bowl: outer rounded block
  if (x > 0.4 && x <= 0.65 && y >= 0.25 && y <= 0.56) {
    const cx = 0.53;
    const cy = 0.405;
    const dx = (x - cx) / 0.13;
    const dy = (y - cy) / 0.155;
    if (dx * dx + dy * dy <= 1 && x >= 0.4) {
      // inner counter
      const ix = (x - cx) / 0.062;
      const iy = (y - cy) / 0.075;
      if (ix * ix + iy * iy <= 1) return ink;
      return paper;
    }
  }
  // moss dot at bottom right
  const dx = (x - 0.7) / 0.1;
  const dy = (y - 0.7) / 0.1;
  if (dx * dx + dy * dy <= 1) return moss;
  return ink;
}

function render(size) {
  const SS = 4;
  const rows = [];
  for (let py = 0; py < size; py += 1) {
    const row = [];
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          const [cr, cg, cb, ca] = colourAt(x, y);
          const alpha = ca / 255;
          r += cr * alpha;
          g += cg * alpha;
          b += cb * alpha;
          a += alpha;
        }
      }
      const n = SS * SS;
      if (a === 0) row.push([0, 0, 0, 0]);
      else row.push([Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round((a / n) * 255)]);
    }
    rows.push(row);
  }
  return rows;
}

function bmpEntry(rows) {
  const size = rows.length;
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8); // XOR + AND
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(size * size * 4, 20);
  const pixels = Buffer.alloc(size * size * 4);
  let offset = 0;
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = rows[y][x];
      pixels[offset++] = b;
      pixels[offset++] = g;
      pixels[offset++] = r;
      pixels[offset++] = a;
    }
  }
  const maskRowBytes = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(maskRowBytes * size, 0);
  return Buffer.concat([header, pixels, mask]);
}

const images = SIZES.map((size) => ({ size, data: bmpEntry(render(size)) }));
const dir = Buffer.alloc(6 + images.length * 16);
dir.writeUInt16LE(0, 0);
dir.writeUInt16LE(1, 2);
dir.writeUInt16LE(images.length, 4);
let offset = dir.length;
images.forEach((image, index) => {
  const entry = 6 + index * 16;
  dir.writeUInt8(image.size === 256 ? 0 : image.size, entry);
  dir.writeUInt8(image.size === 256 ? 0 : image.size, entry + 1);
  dir.writeUInt8(0, entry + 2);
  dir.writeUInt8(0, entry + 3);
  dir.writeUInt16LE(1, entry + 4);
  dir.writeUInt16LE(32, entry + 6);
  dir.writeUInt32LE(image.data.length, entry + 8);
  dir.writeUInt32LE(offset, entry + 12);
  offset += image.data.length;
});

fs.mkdirSync(path.join(process.cwd(), 'build'), { recursive: true });
const out = path.join(process.cwd(), 'build', 'icon.ico');
fs.writeFileSync(out, Buffer.concat([dir, ...images.map((image) => image.data)]));
console.log(`wrote ${out} (${images.length} sizes)`);

// A PNG for the About screen / documentation.
const pngSize = 256;
const rows = render(pngSize);
const raw = Buffer.alloc((pngSize * 4 + 1) * pngSize);
let pos = 0;
for (const row of rows) {
  raw[pos++] = 0;
  for (const [r, g, b, a] of row) {
    raw[pos++] = r;
    raw[pos++] = g;
    raw[pos++] = b;
    raw[pos++] = a;
  }
}
function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(pngSize, 0);
ihdr.writeUInt32BE(pngSize, 4);
ihdr[8] = 8;
ihdr[9] = 6;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw)),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.writeFileSync(path.join(process.cwd(), 'build', 'icon.png'), png);
console.log('wrote build/icon.png');
