'use strict';

function makeHeartSamples(context) {
  const buffers = [];
  for (const [frequency, duration, weight] of [[54, .23, .95], [73, .15, .66]]) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const channel = buffer.getChannelData(0);
    let filtered = 0;
    let seed = 9137;
    for (let i = 0; i < channel.length; i++) {
      const t = i / context.sampleRate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      filtered += ((seed / 2147483648 - 1) - filtered) * .075;
      const attack = 1 - Math.exp(-t * 270);
      const decay = Math.exp(-t * (frequency === 54 ? 24 : 36));
      const phase = 2 * Math.PI * (frequency * t + .31 * (1 - Math.exp(-22 * t)));
      const thud = .61 * Math.sin(phase) + .21 * Math.sin(phase * 2.12) + .12 * filtered;
      channel[i] = attack * decay * thud * weight;
    }
    buffers.push(buffer);
  }
  return buffers;
}

function scheduleHeartSound(context, output, samples, beat, index, at) {
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = samples[index];
  source.playbackRate.value = .92 + .17 * beat.tension;
  gain.gain.value = Math.min(.60, beat.strength * (index ? .23 : .44));
  source.connect(gain).connect(output);
  source.start(at);
  return source;
}

function makeBreathSamples(context) {
  return [.94, 1.16].map((duration, side) => {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * duration), context.sampleRate);
    const channel = buffer.getChannelData(0);
    let seed = 58119 + side * 271;
    let low = 0, middle = 0, silk = 0;
    for (let i = 0; i < channel.length; i++) {
      const t = i / channel.length;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      low += (white - low) * .026;
      middle += (white - middle) * .14;
      silk += (white - silk) * .36;
      const envelope = Math.sin(Math.PI * t) ** (side === 0 ? 1.25 : 1.7);
      const flutter = .88 + .08 * Math.sin(t * 43) + .04 * Math.sin(t * 88);
      channel[i] = envelope * flutter * ((middle - low) * .89 + (silk - middle) * .21 + low * .50);
    }
    return buffer;
  });
}

function scheduleBreathSound(context, output, samples, cycle, index, at) {
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = samples[index];
  source.playbackRate.value = source.buffer.duration / (index ? cycle.outward : cycle.inward);
  gain.gain.value = Math.min(.82, cycle.depth * (.46 + cycle.strain * .39) * (index ? .74 : 1));
  source.connect(gain).connect(output);
  source.start(at);
  return source;
}

function configureEffectSound(button) {
  let context;
  let output;
  let heartSamples;
  let breathSamples;
  let active;
  let playing = false;
  let timer;
  let lastEvent = -1;
  let enabling = false;
  const sounds = new Set();

  function stop() {
    clearInterval(timer);
    timer = undefined;
    for (const sound of sounds) {
      try { sound.stop(); } catch { /* Already ended. */ }
    }
    sounds.clear();
    lastEvent = -1;
  }

  function tick() {
    const elapsed = Math.max(0, performance.now() - active.start) / 1000;
    const now = context.currentTime;
    const isBreath = active.effect === 'lungs';
    const segment = isBreath ? breathAt(active.profile, elapsed) : heartBeatAt(active.profile, elapsed);
    if (!segment) {
      clearInterval(timer);
      timer = undefined;
      return;
    }
    const ahead = elapsed + .13;
    const cues = isBreath ? [segment.from + .045, segment.exhale + .045] : [segment.close, segment.release];
    for (const [index, time] of cues.entries()) {
      if (time <= lastEvent || time < elapsed - .027 || time > ahead) continue;
      const at = now + Math.max(.002, time - elapsed);
      const source = isBreath
        ? scheduleBreathSound(context, output, breathSamples ??= makeBreathSamples(context), segment, index, at)
        : scheduleHeartSound(context, output, heartSamples ??= makeHeartSamples(context), segment, index, at);
      sounds.add(source);
      source.addEventListener('ended', () => sounds.delete(source), { once: true });
      lastEvent = time;
    }
  }

  function start() {
    if (!playing || !active) return;
    timer = setInterval(tick, 37);
    tick();
  }

  button.addEventListener('click', async () => {
    if (enabling) return;
    if (playing) {
      playing = false;
      stop();
    } else {
      enabling = true;
      try {
        if (!context) {
          context = new AudioContext();
          output = context.createGain();
          output.gain.value = .62;
          output.connect(context.destination);
        }
        await context.resume();
        playing = context.state === 'running';
        if (playing) start();
      } catch {
        playing = false;
      } finally {
        enabling = false;
      }
    }
    button.setAttribute('aria-pressed', String(playing));
    button.textContent = playing ? 'Выключить звук эффектов' : 'Включить звук эффектов';
  });

  window.addEventListener('pagehide', () => {
    active = undefined;
    stop();
  });

  return scene => {
    const isBreath = scene.effect === 'lungs';
    const next = scene.visible && (isBreath || scene.effect === 'heart')
      ? (isBreath ? breathProfile(scene.breath) : heartProfile(scene.pulse)) : null;
    const since = isBreath ? scene.breathSince : scene.heartSince;
    if (active && next === active.profile && since === active.since) return;
    stop();
    active = next ? {
      profile: next,
      effect: scene.effect,
      since,
      start: performance.now() - (since > 0 ? Math.max(0, Date.now() - since) : 0),
    } : undefined;
    start();
  };
}
