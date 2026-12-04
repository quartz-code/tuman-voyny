'use strict';

const HEART_PROFILES = {
  steady:    { beats: [[.88, .70], [.85, .75], [.91, .69], [.87, .73]], exposure: .73, tension: .12 },
  panic:     { beats: [[.49, 1.14], [.42, 1.37], [.43, 1.20], [.52, 1.43], [.40, 1.30]], exposure: .57, tension: .91 },
  rising:    { beats: [[1.03, .61], [.98, .64], [.91, .68], [.85, .73], [.78, .81], [.69, .89], [.61, .98], [.55, 1.07], [.50, 1.18], [.45, 1.24]], exposure: .73, tension: .12, then: 'panic' },
  weak:      { beats: [[1.44, .31], [1.73, .37], [1.60, .27]], exposure: .46, tension: .25 },
  irregular: { beats: [[.79, .78], [.35, .39], [1.66, .34], [.68, 1.34], [.81, .78], [.37, .44], [1.47, .33], [.71, 1.24]], exposure: .51, tension: .65 },
  last:      { beats: [[.85, .80], [1.18, .49], [1.48, .24]], exposure: .62, tension: .31, once: true },
  stopped:   { beats: [], exposure: .31, tension: 0, once: true },
};

for (const profile of Object.values(HEART_PROFILES)) {
  profile.length = profile.beats.reduce((length, [interval]) => length + interval, 0);
}

const clampHeart = (value, low, high) => Math.min(high, Math.max(low, value));
const heartProfile = name => Object.hasOwn(HEART_PROFILES, name) ? HEART_PROFILES[name] : HEART_PROFILES.steady;

function heartBeatAt(profile, time) {
  let track = profile;
  let offset = 0;
  if (profile.then && time >= profile.length) {
    offset = profile.length;
    track = HEART_PROFILES[profile.then];
  }
  if (!track.length || (track.once && time - offset >= track.length)) return null;
  let from = offset + Math.floor((time - offset) / track.length) * track.length;
  for (const [interval, strength] of track.beats) {
    const end = from + interval;
    if (time < end) {
      const width = Math.min(interval, .75);
      const rising = profile.then && offset === 0;
      const progress = rising ? clampHeart(time / profile.length, 0, 1) : 0;
      return {
        from, end, width, strength,
        tension: track.tension + progress * .79,
        exposure: track.exposure - progress * .16,
        close: from + .31 * width,
        release: from + .63 * width,
      };
    }
    from = end;
  }
  return null;
}

function heartEnvelope(time, center, attack, release) {
  const phase = (time - center) / (time < center ? attack : release);
  if (Math.abs(phase) >= 1) return 0;
  const cosine = .5 + .5 * Math.cos(Math.PI * phase);
  return cosine * cosine;
}

function heartMotion(profile, time) {
  const beat = heartBeatAt(profile, time);
  if (!beat) {
    const fade = profile.length ? clampHeart((time - profile.length) / 1.05, 0, 1) : 1;
    return {
      left: 0, right: 0, atria: 0, recoil: 0, torque: 0, tension: 0,
      exposure: profile.exposure + (.31 - profile.exposure) * fade, impulse: 0,
    };
  }
  const { from, width, strength, tension, exposure } = beat;
  const phase = (time - from) / width;
  const atria = strength * heartEnvelope(phase, .15, .12, .17);
  const right = strength * heartEnvelope(phase, .37, .17 - tension * .05, .29);
  const left = strength * heartEnvelope(phase, .46, .18 - tension * .045, .34);
  const recoil = strength * heartEnvelope(phase, .69, .16, .29);
  const torque = left - right * .42 - recoil * .52;
  const impulse = Math.max(left, right) * (.44 + .56 * tension);
  const silence = clampHeart((time - from - width) / .86, 0, 1);
  return {
    left, right, atria, recoil, torque, tension, impulse,
    exposure: exposure + .30 * impulse - silence * (.10 + .14 * tension),
  };
}
