// Generates a 1024x1024 source PNG for `tauri icon` — a white key mark on an
// indigo field. No image libraries: PNG chunks are emitted by hand (Node's
// zlib.crc32 + deflate). Run once; the output feeds `tauri icon`.
import zlib from 'node:zlib';
import { writeFileSync } from 'node:fs';

const W = 1024;
const H = 1024;

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
// rest zero (compression/filter/interlace)

const BG = [0x4f, 0x46, 0xe5]; // indigo
const FG = [0xff, 0xff, 0xff]; // white

function inRing(x, y) {
  const dx = x - 512;
  const dy = y - 380;
  const d = Math.sqrt(dx * dx + dy * dy);
  return d <= 168 && d >= 96;
}
function inShaft(x, y) {
  return x >= 486 && x <= 538 && y >= 380 && y <= 768;
}
function inTooth(x, y) {
  // two teeth jutting right off the lower shaft
  return (x >= 538 && x <= 612 && y >= 612 && y <= 654) ||
    (x >= 538 && x <= 588 && y >= 700 && y <= 742);
}

const raw = Buffer.alloc(H * (1 + W * 4));
let p = 0;
for (let y = 0; y < H; y++) {
  raw[p++] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    const fg = inRing(x, y) || inShaft(x, y) || inTooth(x, y);
    const c = fg ? FG : BG;
    raw[p++] = c[0];
    raw[p++] = c[1];
    raw[p++] = c[2];
    raw[p++] = 0xff;
  }
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

writeFileSync(new URL('../source-icon.png', import.meta.url), png);
console.log('wrote source-icon.png', png.length, 'bytes');
