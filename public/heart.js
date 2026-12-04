'use strict';

const gaussian = (value, center, width) => Math.exp(-(((value - center) / width) ** 2));

class AsciiOrganEffect {
  constructor(reducedMotion, image) {
    this.sprite = new Image();
    this.sprite.src = new URL(image, document.baseURI).href;
    this.body = document.createElement('canvas');
    this.bodyContext = this.body.getContext('2d');
    this.sample = document.createElement('canvas');
    this.sampler = this.sample.getContext('2d', { willReadFrequently: true });
    this.atlas = document.createElement('canvas');
    this.interference = new AsciiInterference();
    this.ramp = reducedMotion ? ASCII_SOFT : ASCII_RAW;
    this.reducedMotion = reducedMotion;
    this.cue('steady', 0, true);
  }

  cue(name, since, entering) {
    const profile = this.profileFor(name);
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
    this.cellWidth = Math.max(4, Math.round(width / 216));
    this.cellHeight = Math.round(this.cellWidth * 1.48);
    this.rows = Math.ceil(height / this.cellHeight);
    this.columns = Math.ceil(width / this.cellWidth);
    this.sample.width = this.columns;
    this.sample.height = this.rows;
    this.sampler.imageSmoothingQuality = 'high';
    const scale = Math.min(height * this.heightRatio / this.sprite.height, width * .77 / this.sprite.width);
    const subjectHeight = this.sprite.height * scale;
    const subjectWidth = this.sprite.width * scale * this.widthRatio;
    this.body.height = Math.max(1, Math.round(Math.min(650, subjectHeight)));
    this.body.width = Math.max(1, Math.round(this.body.height * subjectWidth / subjectHeight));
    this.subjectWidth = subjectWidth / this.cellWidth;
    this.subjectHeight = subjectHeight / this.cellHeight;
    this.inkField = new Float32Array(this.rows * this.columns);
    this.grain = new Float32Array(this.inkField.length);
    buildAsciiAtlas(this.atlas, this.cellWidth, this.cellHeight, Math.round(this.cellHeight * 1.08),
      this.ramp, ASCII_ACCENT, this.reducedMotion);

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.columns; x++) {
        const i = y * this.columns + x;
        const horizontal = x / this.columns;
        const vertical = y / this.rows;
        const streaks = asciiCloud(x / 29 + y / 16, y / 5.2, 8);
        const stipple = asciiCloud(x / 7.6, y / 3.3, 5);
        const edge = Math.max(
          gaussian(horizontal, .20, .22) * gaussian(vertical, .83, .25),
          gaussian(horizontal, .76, .23) * gaussian(vertical, .19, .23),
        );
        this.grain[i] = asciiHash(x, y, 2);
        this.inkField[i] = edge * (streaks * .58 + stipple * .30 + this.grain[i] * .12);
      }
    }
  }

  sampleBody(rotation, verticalShift, depth) {
    const body = this.body;
    const grid = this.sampler;
    grid.clearRect(0, 0, this.columns, this.rows);
    grid.save();
    const aspect = this.cellWidth / this.cellHeight;
    grid.translate(this.columns * .50, this.rows * .53 + verticalShift);
    grid.scale(1 / aspect, 1);
    grid.rotate(rotation);
    grid.scale(aspect, 1);
    grid.scale(depth, depth);
    grid.drawImage(body, -this.subjectWidth / 2, -this.subjectHeight * .54, this.subjectWidth, this.subjectHeight);
    grid.restore();
    return grid.getImageData(0, 0, this.columns, this.rows).data;
  }

  draw(ctx, width, height, now) {
    ctx.fillStyle = '#030304';
    ctx.fillRect(0, 0, width, height);
    if (!this.sprite.complete || !this.sprite.naturalWidth) return;
    if (this.width !== width || this.height !== height) this.resize(width, height);

    const motion = this.motionAt(Math.max(0, now - this.start) / 1000);
    const mix = clampHeart((now - this.transition) / 245, 0, 1);
    if (mix < 1 && this.previous) {
      for (const key of Object.keys(motion)) motion[key] = this.previous[key] * (1 - mix) + motion[key] * mix;
    }
    this.motion = motion;

    const age = Math.max(0, now - this.transition);
    const visibility = this.appearing ? .20 + .80 * clampHeart(age / 380, 0, 1) : 1;
    const pixels = this.drawBody(motion);
    const { cellWidth, cellHeight, columns, rows, inkField, grain } = this;
    const maxGlyph = this.ramp.length - 1;
    const exposure = (this.reducedMotion ? (motion.exposure + this.profile.exposure) / 2 : motion.exposure);
    const gain = .69 + .60 * exposure;
    const step = ASCII_LEVELS - 1;

    ctx.imageSmoothingEnabled = false;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const idx = y * columns + x;
        const p = idx * 4;
        const alpha = pixels[p + 3] / 255;
        const noise = grain[idx] - .5;
        let density;
        let palette;
        if (alpha < .19) {
          const field = inkField[idx] + noise * .12;
          if (field < .245) continue;
          density = clampHeart((field - .24) * (1.25 + exposure) + .09, 0, .72);
          palette = field > .50 && grain[idx] > .15
            ? Math.round(step * clampHeart(.20 + density, 0, .87))
            : ASCII_LEVELS + Math.round(step * density * .62);
        } else {
          const red = pixels[p], green = pixels[p + 1], blue = pixels[p + 2];
          const light = (.39 * red + .48 * green + .13 * blue) / 255;
          const softWhite = clampHeart((light - .125) / .45, 0, 1);
          const cut = grain[idx] > .968 && light < .42 ? .52 : 1;
          const line = (y % 5 === 1 ? .94 : 1) * cut;
          density = clampHeart((.15 + .77 * softWhite ** .84 + noise * .18) * alpha * gain * line, 0, 1);
          if (light > .355 || (light > .255 && grain[idx] > .64)) {
            const chalk = clampHeart(.31 + .78 * softWhite * gain + noise * .13, 0, 1);
            palette = Math.round(step * chalk);
          } else if (light > .225 && red - green < 93) {
            palette = ASCII_LEVELS * 2 + Math.round(step * clampHeart(softWhite * gain, 0, .77));
          } else {
            palette = ASCII_LEVELS + Math.round(step * clampHeart(.35 + softWhite * gain, 0, .93));
          }
        }
        const glyph = Math.floor(density * visibility * maxGlyph);
        if (glyph < 2) continue;
        ctx.drawImage(this.atlas, glyph * cellWidth, palette * cellHeight, cellWidth, cellHeight,
          x * cellWidth, y * cellHeight, cellWidth, cellHeight);
      }
    }

    if (!this.reducedMotion) {
      const wake = this.appearing && this.profile.length > 0 ? heartEnvelope(age, 97, 90, 113) * .54 : 0;
      const surge = this.distortion(motion);
      this.interference.draw(ctx, width, height, Math.max(wake, surge), Math.floor(now / 70), cellHeight);
    }
  }
}

class HeartEffect extends AsciiOrganEffect {
  constructor(reducedMotion = false) {
    super(reducedMotion, 'heart.webp');
    this.heightRatio = 1.05;
    this.widthRatio = 1.21;
  }
  profileFor(name) { return heartProfile(name); }
  motionAt(time) { return heartMotion(this.profile, time); }
  distortion(motion) { return clampHeart((motion.impulse - .47) * 1.55, 0, .94); }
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


    const depth = 1 + .057 * motion.impulse * motion.tension * amount;
    return this.sampleBody(-.207 + motion.torque * .071 * amount, -motion.left * .58 * amount, depth);
  }
}
