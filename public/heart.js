'use strict';

const HEART_PROFILES = {
  steady:    { beats: [[.83, .91], [.79, .93], [.86, .86], [.81, .92]], tone: 1 },
  panic:     { beats: [[.45, 1.24], [.40, 1.38], [.48, 1.18], [.41, 1.34], [.44, 1.27]], tone: 1.11, strain: .12 },
  weak:      { beats: [[1.38, .32], [1.50, .40], [1.63, .28]], tone: .80 },
  irregular: { beats: [[.84, .83], [.42, .56], [1.23, .42], [.70, 1.29], [.79, .84], [.39, .48], [1.49, .72]], tone: .94 },
  last:      { beats: [[.72, .87], [.94, .64], [1.24, .33]], tone: .89, once: true },
  stopped:   { beats: [], tone: .70, once: true },
};

for (const profile of Object.values(HEART_PROFILES)) {
  profile.length = profile.beats.reduce((length, [interval]) => length + interval, 0);
}

const HEART_GLYPHS = ' .,:;i+o*x%#@';
const clampHeart = (value, low, high) => Math.min(high, Math.max(low, value));

// Each contraction has a small atrial lead-in, a forceful ventricular stroke and a short recoil.
function heartEnvelope(time, center, width) {
  const phase = Math.abs((time - center) / width);
  if (phase >= 1) return 0;
  const cosine = .5 + .5 * Math.cos(Math.PI * phase);
  return cosine * cosine;
}

function heartMotion(profile, time) {
  if (!profile.length || (profile.once && time >= profile.length)) {
    const fade = profile.length ? clampHeart((time - profile.length) / .95, 0, 1) : 1;
    return { squeeze: 0, atria: 0, recoil: 0, torque: 0, glow: profile.tone + (.70 - profile.tone) * fade };
  }
  let phase = time % profile.length;
  for (const [interval, strength] of profile.beats) {
    if (phase >= interval) {
      phase -= interval;
      continue;
    }
    const width = Math.min(interval, .75);
    const atria = strength * heartEnvelope(phase, .13 * width, .13 * width);
    const squeeze = strength * heartEnvelope(phase, .39 * width, .24 * width);
    const recoil = strength * heartEnvelope(phase, .67 * width, .19 * width);
    const torque = .75 * squeeze - .38 * recoil + (profile.strain ?? 0) * Math.sin(phase * 52) * squeeze;
    return { squeeze, atria, recoil, torque, glow: profile.tone + .19 * squeeze - .035 * recoil };
  }
  return { squeeze: 0, atria: 0, recoil: 0, torque: 0, glow: profile.tone };
}

class HeartEffect {
  constructor(reducedMotion = false) {
    this.sprite = new Image();
    this.sprite.src = new URL('heart.webp', document.baseURI).href;
    this.sample = document.createElement('canvas');
    this.sampler = this.sample.getContext('2d', { willReadFrequently: true });
    this.atlas = document.createElement('canvas');
    this.ink = this.atlas.getContext('2d');
    this.reducedMotion = reducedMotion;
    this.cue('steady', 0, true);
  }

  cue(name, since, entering) {
    const profile = Object.hasOwn(HEART_PROFILES, name) ? HEART_PROFILES[name] : HEART_PROFILES.steady;
    if (!entering && profile === this.profile && since === this.since) return;
    this.previous = entering ? null : this.motion;
    this.profile = profile;
    this.since = since;
    this.start = performance.now() - (since > 0 ? Math.max(0, Date.now() - since) : 0);
    this.transition = performance.now();
  }

  resize(width, height) {
    this.width = width;
    this.height = height;
    this.cellHeight = Math.max(5, Math.round(height / 128));
    this.cellWidth = Math.ceil(this.cellHeight * .64);
    const size = Math.min(height * .96, width * .88 * this.sprite.height / this.sprite.width);
    this.rows = Math.max(1, Math.floor(size / this.cellHeight));
    this.columns = Math.max(1, Math.floor(size * this.sprite.width / this.sprite.height / this.cellWidth));
    this.sample.width = this.columns;
    this.sample.height = this.rows;
    this.sampler.imageSmoothingQuality = 'high';
    this.left = Math.round((width - this.columns * this.cellWidth) / 2);
    this.top = Math.round((height - this.rows * this.cellHeight) / 2);

    this.atlas.width = this.cellWidth * HEART_GLYPHS.length;
    this.atlas.height = this.cellHeight * 24;
    this.ink.font = `bold ${this.cellHeight}px Consolas, "Courier New", monospace`;
    this.ink.textBaseline = 'middle';
    this.ink.textAlign = 'center';
    for (let i = 0; i < 24; i++) {
      const t = i / 23;
      this.ink.fillStyle = `rgb(${Math.round(54 + 200 * t)}, ${Math.round(9 + 215 * t ** 2.45)}, ${Math.round(21 + 192 * t ** 2)})`;
      for (let j = 1; j < HEART_GLYPHS.length; j++) {
        this.ink.fillText(HEART_GLYPHS[j], this.cellWidth * (j + .5), this.cellHeight * (i + .52));
      }
    }
  }

  sampleHeart(motion) {
    const { sampler, rows, columns, sprite, reducedMotion } = this;
    const strength = reducedMotion ? .32 : 1;
    const slices = 44;
    sampler.clearRect(0, 0, columns, rows);
    const lift = rows * strength * motion.squeeze * .056;
    for (let slice = 0; slice < slices; slice++) {
      const y = slice / slices;
      const lobe = Math.exp(-(((y - .64) / .27) ** 2));
      const base = Math.exp(-(((y - .31) / .17) ** 2));
      // The apex lifts and twists while the base and the great vessels have smaller delayed motion.
      const shrink = strength * (motion.squeeze * .13 * lobe + motion.atria * .050 * base - motion.recoil * .032 * lobe);
      const shift = columns * strength * (motion.torque * .032 * (y - .26) + motion.atria * .006 * base);
      const next = (slice + 1) / slices;
      const from = y * rows - lift * y ** 2.8;
      const to = next * rows - lift * next ** 2.8;
      sampler.drawImage(sprite, 0, y * sprite.height, sprite.width, sprite.height / slices,
        columns * shrink * .52 + shift, from, columns * (1 - shrink), to - from + .30);
    }
    return sampler.getImageData(0, 0, columns, rows).data;
  }

  draw(ctx, width, height, now) {
    ctx.fillStyle = '#050203';
    ctx.fillRect(0, 0, width, height);
    if (!this.sprite.complete || !this.sprite.naturalWidth) return;
    if (this.width !== width || this.height !== height) this.resize(width, height);

    const motion = heartMotion(this.profile, Math.max(0, now - this.start) / 1000);
    const mix = clampHeart((now - this.transition) / 175, 0, 1);
    if (mix < 1 && this.previous) {
      for (const key of Object.keys(motion)) motion[key] = this.previous[key] * (1 - mix) + motion[key] * mix;
    }
    this.motion = motion;

    const pixels = this.sampleHeart(motion);
    const { cellWidth, cellHeight, columns, rows, left, top } = this;

    ctx.save();
    ctx.globalAlpha = .26;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.sample, left, top, columns * cellWidth, rows * cellHeight);
    ctx.restore();

    const glow = this.reducedMotion ? this.profile.tone : motion.glow;
    const maxGlyph = HEART_GLYPHS.length - 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        const i = 4 * (y * columns + x);
        const alpha = pixels[i + 3] / 255;
        if (alpha < .13) continue;
        const light = (.48 * pixels[i] + .42 * pixels[i + 1] + .10 * pixels[i + 2]) / 255;
        const value = clampHeart(Math.sqrt(light) * (.56 + .48 * alpha) * glow, 0, 1);
        const grain = (((x * 93 + y * 151) % 97) / 97 - .5) * .065;
        const glyph = clampHeart(Math.round((value + grain) * maxGlyph), 0, maxGlyph);
        if (!glyph) continue;
        const color = Math.round((value ** .80) * 23);
        ctx.drawImage(this.atlas, glyph * cellWidth, color * cellHeight, cellWidth, cellHeight,
          left + x * cellWidth, top + y * cellHeight, cellWidth, cellHeight);
      }
    }
  }
}
