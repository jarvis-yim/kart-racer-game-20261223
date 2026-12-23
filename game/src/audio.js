// Synthesized WebAudio: engine hum, chiptune loop, and one-shot SFX.
// No audio files, no network. Everything is oscillators + filtered noise.

let ctx = null;
let master = null;
let muted = false;
let engineOsc = null;
let engineOsc2 = null;
let engineGain = null;
let engineFilter = null;
let musicTimer = null;
let musicStep = 0;
let musicOn = false;

export function audioInit() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);
}

export function audioToggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}
export function audioMuted() { return muted; }

function tone(freq, dur, type, vol, slideTo, delay) {
  if (!ctx) return;
  const t0 = ctx.currentTime + (delay || 0);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(vol || 0.15, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, vol, filterFreq, delay) {
  if (!ctx) return;
  const t0 = ctx.currentTime + (delay || 0);
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = filterFreq || 1200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol || 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t0);
}

export const sfx = {
  click() { tone(660, 0.07, 'square', 0.10); },
  countBeep() { tone(440, 0.18, 'square', 0.18); },
  goBeep() { tone(880, 0.45, 'square', 0.22); tone(1320, 0.45, 'square', 0.10); },
  pickup() { tone(784, 0.09, 'square', 0.14); tone(1047, 0.09, 'square', 0.14, null, 0.08); tone(1568, 0.16, 'square', 0.14, null, 0.16); },
  boost() { noiseBurst(0.55, 0.25, 2600); tone(220, 0.5, 'sawtooth', 0.10, 990); },
  shield() { tone(523, 0.25, 'sine', 0.18, 1047); },
  banana() { tone(392, 0.12, 'square', 0.13, 294); },
  spin() { tone(880, 0.6, 'square', 0.16, 110); noiseBurst(0.4, 0.14, 900); },
  bump() { noiseBurst(0.12, 0.28, 500); tone(90, 0.14, 'sine', 0.3, 55); },
  drift() { noiseBurst(0.25, 0.07, 3200); },
  lap() { tone(659, 0.12, 'square', 0.15); tone(988, 0.22, 'square', 0.15, null, 0.11); },
  finalLap() { tone(659, 0.12, 'square', 0.16); tone(784, 0.12, 'square', 0.16, null, 0.12); tone(1175, 0.3, 'square', 0.16, null, 0.24); },
  finish() {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((n, i) => tone(n, 0.22, 'square', 0.16, null, i * 0.14));
  },
  wrongWay() { tone(233, 0.16, 'square', 0.12); tone(233, 0.16, 'square', 0.12, null, 0.2); },
};

// Engine: two detuned saws through a lowpass; pitch follows speed ratio.
export function engineStart() {
  if (!ctx || engineOsc) return;
  engineOsc = ctx.createOscillator();
  engineOsc2 = ctx.createOscillator();
  engineFilter = ctx.createBiquadFilter();
  engineGain = ctx.createGain();
  engineOsc.type = 'sawtooth';
  engineOsc2.type = 'square';
  engineFilter.type = 'lowpass';
  engineFilter.frequency.value = 700;
  engineGain.gain.value = 0.0;
  engineOsc.connect(engineFilter);
  engineOsc2.connect(engineFilter);
  engineFilter.connect(engineGain);
  engineGain.connect(master);
  engineOsc.start(); engineOsc2.start();
}
export function engineUpdate(ratio, boosting) {
  if (!ctx || !engineOsc) return;
  const f = 55 + ratio * 190 + (boosting ? 45 : 0);
  const t = ctx.currentTime;
  engineOsc.frequency.setTargetAtTime(f, t, 0.05);
  engineOsc2.frequency.setTargetAtTime(f * 1.5 + 3, t, 0.05);
  engineFilter.frequency.setTargetAtTime(500 + ratio * 1600, t, 0.08);
  engineGain.gain.setTargetAtTime(0.045 + ratio * 0.05, t, 0.08);
}
export function engineStop() {
  if (!engineOsc) return;
  try { engineOsc.stop(); engineOsc2.stop(); } catch (e) { /* already stopped */ }
  engineOsc = null; engineOsc2 = null; engineGain = null; engineFilter = null;
}

// Tiny chiptune loop: bass line + lead arpeggio in C major, 8th notes.
const BASS = [131, 0, 131, 0, 175, 0, 175, 0, 147, 0, 147, 0, 196, 0, 196, 0];
const LEAD = [523, 659, 784, 659, 698, 880, 698, 659, 587, 740, 880, 740, 784, 988, 1175, 988];
export function musicStart() {
  if (!ctx || musicOn) return;
  musicOn = true;
  musicStep = 0;
  const tick = () => {
    if (!musicOn) return;
    const i = musicStep % 16;
    if (BASS[i]) tone(BASS[i], 0.16, 'triangle', 0.16);
    tone(LEAD[i], 0.13, 'square', 0.045);
    if (i % 4 === 2) noiseBurst(0.04, 0.05, 6000);
    musicStep++;
    musicTimer = setTimeout(tick, 168);
  };
  tick();
}
export function musicStop() {
  musicOn = false;
  if (musicTimer) { clearTimeout(musicTimer); musicTimer = null; }
}
