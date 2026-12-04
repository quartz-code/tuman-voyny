'use strict';

const ASCII_RAW = " .'\x60^,:;i!l><~+-_?][}{1)(|/tfjrxnvczXJCLQ0OZmwq*#MW&8%B@$";
const ASCII_SOFT = ' .·:-=+*#%@';
const ASCII_LEVELS = 16;
const ASCII_ACCENT = [0.62, 0.08, 0.10];

function buildAsciiAtlas(canvas, cellWidth, cellHeight, fontSize, ramp, accent, soft) {
  canvas.width = ramp.length * cellWidth;
  canvas.height = ASCII_LEVELS * 3 * cellHeight;
  const ctx = canvas.getContext('2d');
  ctx.font = `${soft ? '' : 'bold '}${fontSize}px Consolas, "Courier New", monospace`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';

  const [red, green, blue] = accent;
  const dim = soft ? .78 : 1;
  for (let i = 0; i < ASCII_LEVELS; i++) {
    const t = i / (ASCII_LEVELS - 1);
    const gray = (.16 + .78 * t) * dim;
    const ink = (.14 + .88 * t) * (soft ? .86 : 1);
    const colors = [
      [.95 * gray, .96 * gray, .99 * gray],
      [red * ink, (green + .015) * ink, (blue + .020) * ink],
      [(red * .94 * (1 - t) + .88 * t) * dim,
        ((green + .02) * (1 - t) + .89 * t) * dim,
        ((blue + .025) * (1 - t) + .92 * t) * dim],
    ];
    for (let shade = 0; shade < colors.length; shade++) {
      ctx.fillStyle = `rgb(${colors[shade].map(c => Math.min(255, Math.floor(255 * c))).join(',')})`;
      const y = (shade * ASCII_LEVELS + i) * cellHeight;
      for (let g = 1; g < ramp.length; g++) ctx.fillText(ramp[g], g * cellWidth, y);
    }
  }
}

function asciiHash(x, y, seed = 0) {
  let n = Math.imul(x + seed * 541, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function asciiCloud(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const a = x - xi, b = y - yi;
  const dx = a * a * (3 - 2 * a), dy = b * b * (3 - 2 * b);
  const top = asciiHash(xi, yi, seed) * (1 - dx) + asciiHash(xi + 1, yi, seed) * dx;
  const bottom = asciiHash(xi, yi + 1, seed) * (1 - dx) + asciiHash(xi + 1, yi + 1, seed) * dx;
  return top * (1 - dy) + bottom * dy;
}

class AsciiInterference {
  constructor() {
    this.snapshot = document.createElement('canvas');
    this.band = document.createElement('canvas');
  }

  draw(ctx, width, height, strength, seed, rowHeight) {
    if (strength < .07) return;
    if (this.snapshot.width !== width || this.snapshot.height !== height) {
      this.snapshot.width = width;
      this.snapshot.height = height;
      this.band.width = width;
      this.band.height = rowHeight * 4;
    }
    const source = this.snapshot.getContext('2d', { alpha: false });
    const ink = this.band.getContext('2d', { alpha: false });
    source.drawImage(ctx.canvas, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ink.imageSmoothingEnabled = false;
    const count = 4 + Math.floor(strength * 7);
    for (let i = 0; i < count; i++) {
      const row = Math.floor((.10 + .80 * asciiHash(i, seed, 3)) * height / rowHeight) * rowHeight;
      const thick = Math.min(rowHeight * (1 + Math.floor(asciiHash(i, seed, 4) * 3)), height - row);
      const shift = Math.round((asciiHash(i, seed, 5) - .5) * width * (.018 + .044 * strength));
      const split = Math.max(2, Math.round(width * (.002 + strength * .007)));
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#030304';
      ctx.fillRect(0, row, width, thick);
      for (const [tint, side] of [['#ef1728', -1], ['#36e8e2', 1]]) {
        ink.globalCompositeOperation = 'source-over';
        ink.drawImage(this.snapshot, 0, row, width, thick, 0, 0, width, thick);
        ink.globalCompositeOperation = 'multiply';
        ink.fillStyle = tint;
        ink.fillRect(0, 0, width, thick);
        ctx.globalCompositeOperation = 'screen';
        ctx.drawImage(this.band, 0, 0, width, thick, shift + side * split, row, width, thick);
      }
    }
    ctx.restore();
  }
}
