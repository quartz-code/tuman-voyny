'use strict';

const BREATH_PROFILES = {
  steady:    { cycles: [[1.52, .26, 1.90, .38, .92, .05], [1.66, .18, 1.94, .46, .83, .06]], exposure: .72 },
  panic:     { cycles: [[.43, .06, .52, .08, .68, .90], [.38, .04, .40, .12, .63, .85], [.66, .16, .43, .28, .96, 1], [.28, .05, .34, .10, .54, .82]], exposure: .68 },
  weak:      { cycles: [[1.20, .52, 1.48, 1.10, .32, .16], [.96, .44, 1.61, 1.52, .24, .12]], exposure: .50 },
  irregular: { cycles: [[.71, .12, .83, .23, .62, .53], [.33, .07, .48, 1.90, .41, .70], [.86, .32, 1.49, .60, 1.05, .9]], exposure: .61 },
  last:      { cycles: [[.68, .26, 1.12, .54, .57, .66], [.44, .10, 1.48, .30, .27, .45]], exposure: .55, once: true },
  stopped:   { cycles: [], exposure: .34, once: true },
};

for (const profile of Object.values(BREATH_PROFILES)) {
  profile.length = profile.cycles.reduce((total, [inward, hold, outward, rest]) => total + inward + hold + outward + rest, 0);
}

const breathProfile = name => Object.hasOwn(BREATH_PROFILES, name) ? BREATH_PROFILES[name] : BREATH_PROFILES.steady;
const breathEase = t => t * t * (3 - 2 * t);

function breathAt(profile, time) {
  if (!profile.length || (profile.once && time >= profile.length)) return null;
  let from = Math.floor(time / profile.length) * profile.length;
  for (const [inward, hold, outward, rest, depth, strain] of profile.cycles) {
    const crest = from + inward;
    const exhale = crest + hold;
    const release = exhale + outward;
    const end = release + rest;
    if (time < end) return { from, crest, exhale, release, end, inward, outward, depth, strain };
    from = end;
  }
  return null;
}

function breathVolume(cycle, time) {
  if (!cycle || time < cycle.from) return 0;
  if (time < cycle.crest) {
    const phase = (time - cycle.from) / cycle.inward;
    const tremor = cycle.strain * .105 * Math.sin(phase * 16) * Math.sin(Math.PI * phase);
    return cycle.depth * clampHeart(breathEase(phase) + tremor, 0, 1.05);
  }
  if (time < cycle.exhale) return cycle.depth;
  if (time >= cycle.release) return 0;
  return cycle.depth * (1 - breathEase((time - cycle.exhale) / cycle.outward));
}

function lungMotion(profile, time) {
  const cycle = breathAt(profile, time);
  if (!cycle) {
    const fade = profile.length ? clampHeart((time - profile.length) / .95, 0, 1) : 1;
    return { left: 0, right: 0, impulse: 0, exposure: profile.exposure + (.34 - profile.exposure) * fade };
  }
  const left = breathVolume(breathAt(profile, Math.max(0, time - .082)), time - .082);
  const right = breathVolume(cycle, time);
  const intake = clampHeart((time - cycle.from) / cycle.inward, 0, 1);
  const obstruction = Math.sin(Math.PI * intake) ** 2 * cycle.strain * cycle.depth;
  const pause = clampHeart((time - cycle.release) / 1.35, 0, 1);
  return { left, right, impulse: obstruction, exposure: profile.exposure + .10 * Math.max(left, right) - .22 * pause };
}
