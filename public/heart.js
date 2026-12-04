'use strict';

const HEART_GLYPHS = ' .,:;i+o*x%#@';
const gaussian = (value, center, width) => Math.exp(-(((value - center) / width) ** 2));

class HeartEffect {
  constructor(reducedMotion = false) {
    this.sprite = new Image();
    this.sprite.src = new URL('heart.webp', document.baseURI).href;
    this.body = document.createElement('canvas');
    this.bodyContext = this.body.getContext('2d');
    this.sample = document.createElement('canvas');
    this.sampler = this.sample.getContext('2d', { willReadFrequently: true });
    this.atlas = document.createElement('canvas');
    this.ink = this.atlas.getContext('2d');
    this.background = document.createElement('canvas');
    this.reducedMotion = reducedMotion;
    this.cue('steady', 0, true);
  }

  cue(name, since, entering) {
    const profile = heartProfile(name);
    if (!entering && profile === this.profile && since === this.since) return;
    this.previous = entering ? null : this.motion;
    this.profile = profile;
    this.since = since;
    this.start = performance.now() - (since > 0 ? Math.max(0, Date.now() - since) : 0);
    this.transition = performance.now();
    this.appearing = entering;
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.cellHeight = Math.max(5, Math.round(height / 126));
    this.cellWidth = Math.ceil(this.cellHeight * .64);
    const size = Math.min(height * .96, width * .88 * this.sprite.height / this.sprite.width);
    this.rows = Math.max(1, Math.floor(size / this.cellHeight));
    this.columns = Math.max(1, Math.floor(size * this.sprite.width / this.sprite.height / this.cellWidth));
    this.sample.width = this.columns;
    this.sample.height = this.rows;
    this.sampler.imageSmoothingQuality = 'high';
    this.left = Math.round((width - this.columns * this.cellWidth) / 2);
    this.top = Math.round((height - this.rows * this.cellHeight) / 2);
    this.drawWidth = this.columns * this.cellWidth;
    this.drawHeight = this.rows * this.cellHeight;
    this.body.height = Math.min(780, this.drawHeight);
    this.body.width = Math.max(1, Math.round(this.body.height * this.drawWidth / this.drawHeight));

    this.atlas.width = this.cellWidth * HEART_GLYPHS.length;
    this.atlas.height = this.cellHeight * 24;
    this.ink.font = `bold ${this.cellHeight}px Consolas, "Courier New", monospace`;
    this.ink.textBaseline = 'middle';
    this.ink.textAlign = 'center';
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      this.ink.fillStyle = `rgb(${Math.round(43 + 186 * t)}, ${Math.round(12 + 174 * t ** 2.45)}, ${Math.round(17 + 151 * t ** 2)})`;
      for (let j = 1; j < HEART_GLYPHS.length; j++) {
        this.ink.fillText(HEART_GLYPHS[j], this.cellWidth * (j + .5), this.cellHeight * (i + .52));
      }
    }
    this.drawBackground(width, height);
  }

  drawBackground(width, height) {
    this.background.width = width;
    this.background.height = height;
    const bg = this.background.getContext('2d', { alpha: false });
    const radius = Math.max(width, height) * .66;
    const falloff = bg.createRadialGradient(width * .50, height * .44, 0, width * .50, height * .44, radius);
    falloff.addColorStop(0, '#170c0e');
    falloff.addColorStop(.38, '#0f080a');
    falloff.addColorStop(.75, '#060405');
    falloff.addColorStop(1, '#050203');
    bg.fillStyle = falloff;
    bg.fillRect(0, 0, width, height);
    let seed = 39607;
    for (let i = 0; i < 3200; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const x = seed / 4294967296 * width;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const y = seed / 4294967296 * height;
      bg.fillStyle = i % 4 === 0 ? '#3d262821' : '#936f7813';
      bg.fillRect(x, y, i % 11 === 0 ? 2 : 1, 1);
    }
  }

  drawBody(motion) {
    const { body, bodyContext: ctx, sprite } = this;
    const { width, height } = body;
    const amount = this.reducedMotion ? .28 : 1;
    const slices = 42;
    const divisions = 5;
    const sliceHeight = sprite.height / slices;
    const cellWidth = sprite.width / divisions;
    const lift = height * amount * (.044 * motion.left + .017 * motion.right);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;

    for (let row = 0; row < slices; row++) {
      const y = row / slices;
      const next = (row + 1) / slices;
      const lower = gaussian(y, .70, .29);
      const atria = gaussian(y, .34, .18);
      const base = y < .24 ? y / .24 : 1;
      const from = y * height - lift * y ** 2.55;
      const to = next * height - lift * next ** 2.55;

      // Surface regions pull towards different centers. The vessel roots remain nearly fixed.
      const bend = x => {
        const right = motion.right * gaussian(x, .35, .23) * gaussian(y, .57, .25);
        const left = motion.left * gaussian(x, .67, .28) * lower;
        const tighten = (.38 - x) * .23 * right + (.59 - x) * .29 * left;
        const release = (x - .5) * .063 * motion.recoil * lower;
        return width * (x + amount * (tighten + release + base * motion.torque * (y - .26) * .034
          + (.5 - x) * .067 * motion.atria * atria));
      };
      let previous = bend(0);
      for (let column = 0; column < divisions; column++) {
        const end = bend((column + 1) / divisions);
        ctx.drawImage(sprite, column * cellWidth, row * sliceHeight, cellWidth, sliceHeight,
          previous, from, end - previous + .38, to - from + .38);
        previous = end;
      }
    }

    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    const lightX = width * (.27 + motion.torque * .15 * amount);
    const lightY = height * (.32 - motion.left * .065 * amount);
    const shadow = ctx.createRadialGradient(lightX, lightY, 8, lightX, lightY, height * .80);
    shadow.addColorStop(0, 'rgba(23, 9, 13, .04)');
    shadow.addColorStop(.52, 'rgba(12, 3, 5, .15)');
    shadow.addColorStop(1, 'rgba(7, 2, 4, .68)');
    ctx.fillStyle = shadow;
    ctx.fillRect(0, 0, width, height);

    const reflected = ctx.createRadialGradient(width * .70, height * .52, 5 * amount,
      width * .70, height * .52, height * .34);
    reflected.addColorStop(0, `rgba(238, 120, 97, ${.05 + motion.impulse * .21 * amount})`);
    reflected.addColorStop(1, 'rgba(238, 120, 97, 0)');
    ctx.fillStyle = reflected;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    this.sampler.clearRect(0, 0, this.columns, this.rows);
    this.sampler.drawImage(body, 0, 0, this.columns, this.rows);
    return this.sampler.getImageData(0, 0, this.columns, this.rows).data;
  }

  draw(ctx, width, height, now) {
    ctx.fillStyle = '#050203';
    ctx.fillRect(0, 0, width, height);
    if (!this.sprite.complete || !this.sprite.naturalWidth) return;
    if (this.width !== width || this.height !== height) this.resize(width, height);

    const motion = heartMotion(this.profile, Math.max(0, now - this.start) / 1000);
    const mix = clampHeart((now - this.transition) / 260, 0, 1);
    if (mix < 1 && this.previous) {
      for (const key of Object.keys(motion)) motion[key] = this.previous[key] * (1 - mix) + motion[key] * mix;
    }
    this.motion = motion;

    const visibility = this.appearing ? .20 + .80 * clampHeart((now - this.transition) / 540, 0, 1) : 1;
    const movement = this.reducedMotion ? .24 : 1;
    const exposure = this.reducedMotion ? (motion.exposure + this.profile.exposure) / 2 : motion.exposure;
    const pixels = this.drawBody(motion);
    const { cellWidth, cellHeight, columns, rows, left, top } = this;
    const centerX = left + this.drawWidth / 2;
    const centerY = top + this.drawHeight * .38;

    ctx.drawImage(this.background, 0, 0);
    ctx.save();
    ctx.translate(centerX, centerY - motion.left * height * .005 * movement);
    ctx.rotate((motion.torque * .037 - motion.recoil * .012) * movement);
    const zoom = 1 + .014 * motion.impulse * motion.tension * movement;
    ctx.scale(zoom, zoom);
    ctx.translate(-centerX, -centerY);

    ctx.globalAlpha = visibility * (.28 + exposure * .36);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.body, left, top, this.drawWidth, this.drawHeight);

    ctx.globalAlpha = visibility * (.50 + .23 * motion.tension);
    const maxGlyph = HEART_GLYPHS.length - 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const i = 4 * (y * columns + x);
        const alpha = pixels[i + 3] / 255;
        if (alpha < .19) continue;
        const light = (.42 * pixels[i] + .44 * pixels[i + 1] + .14 * pixels[i + 2]) / 255;
        const value = clampHeart(light ** .69 * (.58 + .53 * alpha) * (exposure + .26), 0, 1);
        const grain = (((x * 93 + y * 151) % 97) / 97 - .5) * .065;
        const glyph = clampHeart(Math.round((value + grain) * maxGlyph), 0, maxGlyph);
        if (!glyph) continue;
        const color = Math.round((value ** .81) * 23);
        ctx.drawImage(this.atlas, glyph * cellWidth, color * cellHeight, cellWidth, cellHeight,
          left + x * cellWidth, top + y * cellHeight, cellWidth, cellHeight);
      }
    }
    ctx.restore();
  }
}
