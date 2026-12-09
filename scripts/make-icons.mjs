// Generates the extension icons (no dependencies). Usage: node scripts/make-icons.mjs
// Also writes a 512px preview to scripts/icon-preview.png (not shipped).
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

// Shapes in unit coordinates (0..1). Later layers paint over earlier ones.
const roundRect = (x0, y0, x1, y1, r) => (u, v) => {
  const cx = Math.min(Math.max(u, x0 + r), x1 - r);
  const cy = Math.min(Math.max(v, y0 + r), y1 - r);
  return u >= x0 && u <= x1 && v >= y0 && v <= y1 && Math.hypot(u - cx, v - cy) <= r;
};
const segDist = (u, v, [ax, ay], [bx, by]) => {
  const t = Math.max(
    0,
    Math.min(1, ((u - ax) * (bx - ax) + (v - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)),
  );
  return Math.hypot(u - (ax + t * (bx - ax)), v - (ay + t * (by - ay)));
};
const polyline = (pts, w) => (u, v) =>
  pts.slice(1).some((p, i) => segDist(u, v, pts[i], p) <= w / 2);

const mix = (a, b, t) => a.map((x, i) => Math.round(x + (b[i] - x) * t));

/**
 * The icon: an indigo tile, a white page with two lines of text, and the lower half of the
 * page hidden under a yellow cover card with a check mark (cover it, recall it, check it).
 * Small sizes drop the text lines so the shape stays clear.
 */
function layers(size) {
  const small = size < 32;
  const L = [
    { shape: roundRect(0, 0, 1, 1, 0.22), color: (u, v) => mix([99, 102, 241], [67, 56, 202], v) },
    { shape: roundRect(0.24, 0.14, 0.76, 0.86, 0.06), color: () => [255, 255, 255] },
  ];
  if (!small) {
    L.push(
      { shape: roundRect(0.32, 0.26, 0.68, 0.32, 0.03), color: () => [165, 180, 252] },
      { shape: roundRect(0.32, 0.38, 0.6, 0.44, 0.03), color: () => [165, 180, 252] },
    );
  }
  L.push(
    { shape: roundRect(0.18, small ? 0.46 : 0.5, 0.82, 0.86, 0.06), color: () => [251, 191, 36] },
    {
      shape: polyline(
        small
          ? [
              [0.33, 0.66],
              [0.46, 0.77],
              [0.68, 0.55],
            ]
          : [
              [0.36, 0.69],
              [0.47, 0.78],
              [0.65, 0.6],
            ],
        small ? 0.11 : 0.075,
      ),
      color: () => [55, 48, 163],
    },
  );
  return L;
}

/** `pad`: transparent margin as a fraction of the size (Web Store icon: 16/128). */
function png(size, pad = 0) {
  const L = layers(size * (1 - 2 * pad));
  const SS = 4; // 4x4 samples per pixel for smooth edges
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x + (sx + 0.5) / SS) / size - pad) / (1 - 2 * pad);
          const v = ((y + (sy + 0.5) / SS) / size - pad) / (1 - 2 * pad);
          let c = null;
          for (const l of L) if (l.shape(u, v)) c = l.color(u, v);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a += 1;
          }
        }
      }
      // Un-premultiply: average colour of the covered samples, alpha = coverage.
      row.push(
        a ? Math.round(r / a) : 0,
        a ? Math.round(g / a) : 0,
        a ? Math.round(b / a) : 0,
        Math.round((255 * a) / (SS * SS)),
      );
    }
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('public/icon', { recursive: true });
for (const s of [16, 32, 48, 128]) writeFileSync(`public/icon/${s}.png`, png(s));
writeFileSync('scripts/icon-preview.png', png(512));
mkdirSync('store', { recursive: true });
writeFileSync('store/icon-128.png', png(128, 16 / 128));
console.log('icons written');
