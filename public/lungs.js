'use strict';

class LungEffect extends AsciiOrganEffect {
  constructor(reducedMotion = false) {
    super(reducedMotion, 'lungs.webp');
    this.heightRatio = .93;
    this.widthRatio = 1;
  }
  profileFor(name) { return breathProfile(name); }
  motionAt(time) { return lungMotion(this.profile, time); }
  distortion(motion) { return clampHeart((motion.impulse - .39) * 1.12, 0, .54); }

  drawBody(motion) {
    const { body, bodyContext: ctx, sprite } = this;
    const { width, height } = body;
    const amount = this.reducedMotion ? .28 : 1;
    const rows = 38;
    const divisions = 5;
    const sourceHeight = sprite.height / rows;
    const sourceWidth = sprite.width / (divisions * 2);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;

    for (let side = 0; side < 2; side++) {
      const volume = (side === 0 ? motion.right : motion.left) * amount;
      const direction = side === 0 ? -1 : 1;
      for (let row = 0; row < rows; row++) {
        const y = row / rows;
        const next = (row + 1) / rows;
        const diaphragm = .076 * volume;
        const from = (y + diaphragm * y ** 3.2) * height;
        const to = (next + diaphragm * next ** 3.2) * height;
        const spread = gaussian(y, .65, .34) * volume * .076;
        for (let column = 0; column < divisions; column++) {
          const index = side * divisions + column;
          const x = index / (divisions * 2);
          const edge = (index + 1) / (divisions * 2);
          // Both sides widen from the sternum as the base descends. The tracheal axis stays fixed.
          const left = (x + direction * spread * Math.abs(x * 2 - 1) ** 1.3) * width;
          const right = (edge + direction * spread * Math.abs(edge * 2 - 1) ** 1.3) * width;
          ctx.drawImage(sprite, index * sourceWidth, row * sourceHeight, sourceWidth, sourceHeight,
            left, from, right - left + .45, to - from + .45);
        }
      }
    }

    return this.sampleBody(.025, -.65, 1);
  }
}
