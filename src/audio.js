// Procedural aquarium ambience built with the Web Audio API — no audio files,
// so the tank stays a single self-contained page.
//
// Layers: a filtered water bed, a slow chord pad (optional music), and small
// bubble / feed / discovery effects. Audio only starts after a user gesture.

const PREF_KEY = "aquarium.audio.v1";

const audio = {
  ctx: null,
  master: null,
  bedGain: null,
  musicGain: null,
  fxGain: null,
  reverb: null,
  enabled: false,
  music: true,
  effects: true,
  volume: 0.55,
  timers: [],
  bed: null,
  chordStep: 0,
  lastFeed: 0,
  starting: false,
};

const CHORDS = [
  [110.0, 164.81, 220.0, 261.63], // A minor 7
  [87.31, 130.81, 174.61, 220.0], // F major 7
  [98.0, 146.83, 196.0, 246.94], // G major
  [130.81, 196.0, 261.63, 329.63], // C major 7
];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

function makeNoise(ctx, seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2;
  }
  return buffer;
}

function makeImpulse(ctx, seconds, decay) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
    }
  }
  return buffer;
}

function loadPrefs() {
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(PREF_KEY);
    if (!raw) return;
    const data = JSON.parse(raw);
    if (typeof data.music === "boolean") audio.music = data.music;
    if (typeof data.effects === "boolean") audio.effects = data.effects;
    if (Number.isFinite(data.volume)) audio.volume = clamp(data.volume, 0, 1);
    // Sound is never started until a gesture, but the button reflects intent.
    if (typeof data.enabled === "boolean") audio.enabled = data.enabled;
  } catch (err) {
    /* ignore */
  }
}

function savePrefs() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      PREF_KEY,
      JSON.stringify({
        enabled: audio.enabled,
        music: audio.music,
        effects: audio.effects,
        volume: audio.volume,
      })
    );
  } catch (err) {
    /* ignore */
  }
}

function buildGraph() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  const ctx = new Ctx();
  audio.ctx = ctx;

  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);
  audio.master = master;

  const reverb = ctx.createConvolver();
  reverb.buffer = makeImpulse(ctx, 2.8, 2.4);
  const wet = ctx.createGain();
  wet.gain.value = 0.42;
  reverb.connect(wet);
  wet.connect(master);
  audio.reverb = reverb;

  const music = ctx.createGain();
  music.gain.value = audio.music ? 1 : 0;
  music.connect(master);
  music.connect(reverb);
  audio.musicGain = music;

  const fx = ctx.createGain();
  fx.gain.value = audio.effects ? 1 : 0;
  fx.connect(master);
  fx.connect(reverb);
  audio.fxGain = fx;

  // Low water bed: brown noise through a slow, breathing low-pass.
  const bed = ctx.createBufferSource();
  bed.buffer = makeNoise(ctx, 4);
  bed.loop = true;
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 430;
  low.Q.value = 0.4;
  const bedGain = ctx.createGain();
  bedGain.gain.value = 0.16;
  bed.connect(low);
  low.connect(bedGain);
  bedGain.connect(master);
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.035;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 130;
  lfo.connect(lfoGain);
  lfoGain.connect(low.frequency);
  bed.start();
  lfo.start();
  audio.bed = bed;
  audio.bedGain = bedGain;

  audio.starting = false;
  return true;
}

function timer(fn, min, max) {
  const tick = () => {
    fn();
    const id = setTimeout(tick, min + Math.random() * (max - min));
    audio.timers.push(id);
  };
  const id = setTimeout(tick, min + Math.random() * (max - min));
  audio.timers.push(id);
}

function clearTimers() {
  for (const id of audio.timers) clearTimeout(id);
  audio.timers = [];
}

function playChord() {
  const ctx = audio.ctx;
  if (!ctx || !audio.musicGain) return;
  const chord = CHORDS[audio.chordStep % CHORDS.length];
  audio.chordStep += 1;
  const now = ctx.currentTime;
  const length = 14;

  for (const freq of chord) {
    for (const detune of [-4, 4]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.detune.value = detune;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.022, now + 4.5);
      gain.gain.setValueAtTime(0.022, now + length - 5);
      gain.gain.linearRampToValueAtTime(0, now + length);
      osc.connect(gain);
      gain.connect(audio.musicGain);
      osc.start(now);
      osc.stop(now + length + 0.2);
    }
  }

  // A quiet, high shimmer that drifts above the pad.
  const shimmer = ctx.createOscillator();
  shimmer.type = "triangle";
  shimmer.frequency.value = chord[3] * 3.98;
  const shimmerGain = ctx.createGain();
  shimmerGain.gain.setValueAtTime(0, now);
  shimmerGain.gain.linearRampToValueAtTime(0.006, now + 5);
  shimmerGain.gain.linearRampToValueAtTime(0, now + length);
  shimmer.connect(shimmerGain);
  shimmerGain.connect(audio.musicGain);
  shimmer.start(now);
  shimmer.stop(now + length + 0.2);
}

function startAmbience() {
  clearTimers();
  timer(playChord, 900, 1200);
  timer(() => {
    const ctx = audio.ctx;
    if (!ctx || !audio.enabled || !audio.effects) return;
    playBubble(0.7);
    if (Math.random() < 0.4) setTimeout(() => playBubble(0.5), 180 + Math.random() * 260);
  }, 1500, 5200);
}

export function enableAudio() {
  if (audio.enabled && audio.ctx) {
    if (audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
    return true;
  }
  if (!audio.ctx && !buildGraph()) return false;
  audio.ctx.resume().catch(() => {});
  audio.enabled = true;
  const now = audio.ctx.currentTime;
  audio.master.gain.cancelScheduledValues(now);
  audio.master.gain.setValueAtTime(audio.master.gain.value, now);
  audio.master.gain.linearRampToValueAtTime(audio.volume, now + 1.4);
  if (audio.musicGain) {
    audio.musicGain.gain.setTargetAtTime(audio.music ? 1 : 0, now, 0.4);
  }
  startAmbience();
  savePrefs();
  return true;
}

export function disableAudio() {
  audio.enabled = false;
  savePrefs();
  clearTimers();
  if (audio.ctx && audio.master) {
    const now = audio.ctx.currentTime;
    audio.master.gain.cancelScheduledValues(now);
    audio.master.gain.setValueAtTime(audio.master.gain.value, now);
    audio.master.gain.linearRampToValueAtTime(0, now + 0.5);
  }
}

export function toggleAudio() {
  if (audio.enabled) {
    disableAudio();
    return false;
  }
  return enableAudio();
}

export function resumeIfEnabled() {
  if (!audio.enabled) return;
  if (!audio.ctx) {
    enableAudio();
    return;
  }
  if (audio.ctx.state === "suspended") audio.ctx.resume().catch(() => {});
}

export function setMusic(on) {
  audio.music = !!on;
  if (audio.musicGain && audio.ctx) {
    audio.musicGain.gain.setTargetAtTime(audio.music ? 1 : 0, audio.ctx.currentTime, 0.5);
  }
  savePrefs();
}

export function setEffects(on) {
  audio.effects = !!on;
  if (audio.fxGain && audio.ctx) {
    audio.fxGain.gain.setTargetAtTime(audio.effects ? 1 : 0, audio.ctx.currentTime, 0.4);
  }
  savePrefs();
}

export function setVolume(value) {
  audio.volume = clamp(Number(value) || 0, 0, 1);
  if (audio.master && audio.ctx && audio.enabled) {
    audio.master.gain.setTargetAtTime(audio.volume, audio.ctx.currentTime, 0.2);
  }
  savePrefs();
}

export function playBubble(strength = 1) {
  const ctx = audio.ctx;
  if (!ctx || !audio.enabled || !audio.effects || !audio.fxGain) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = "sine";
  const start = 420 + Math.random() * 420;
  osc.frequency.setValueAtTime(start, now);
  osc.frequency.exponentialRampToValueAtTime(start * 2.6, now + 0.075);
  const gain = ctx.createGain();
  const peak = 0.05 * clamp(strength, 0.2, 1.4);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(peak, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
  osc.connect(gain);
  gain.connect(audio.fxGain);
  osc.start(now);
  osc.stop(now + 0.14);
}

export function playFeed() {
  const ctx = audio.ctx;
  if (!ctx || !audio.enabled || !audio.effects || !audio.fxGain) return;
  const now = ctx.currentTime;
  if (now - audio.lastFeed < 0.12) return;
  audio.lastFeed = now;

  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(120, now);
  osc.frequency.exponentialRampToValueAtTime(46, now + 0.26);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(0.12, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
  osc.connect(gain);
  gain.connect(audio.fxGain);
  osc.start(now);
  osc.stop(now + 0.34);

  const noise = ctx.createBufferSource();
  noise.buffer = makeNoise(ctx, 0.2);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 900;
  band.Q.value = 0.7;
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, now);
  noiseGain.gain.linearRampToValueAtTime(0.05, now + 0.015);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  noise.connect(band);
  band.connect(noiseGain);
  noiseGain.connect(audio.fxGain);
  noise.start(now);
  noise.stop(now + 0.22);

  setTimeout(() => playBubble(0.6), 90);
}

export function playChime() {
  const ctx = audio.ctx;
  if (!ctx || !audio.enabled || !audio.effects || !audio.fxGain) return;
  const now = ctx.currentTime;
  [660, 880, 1320].forEach((freq, index) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    const t = now + index * 0.09;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.045, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    osc.connect(gain);
    gain.connect(audio.fxGain);
    osc.start(t);
    osc.stop(t + 0.8);
  });
}

export function audioState() {
  return {
    enabled: audio.enabled,
    music: audio.music,
    effects: audio.effects,
    volume: audio.volume,
    running: !!audio.ctx && audio.ctx.state === "running",
  };
}

loadPrefs();

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => savePrefs());
}
