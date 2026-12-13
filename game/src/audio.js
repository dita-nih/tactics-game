// audio.js — all sound is synthesized with WebAudio; no audio files ship.
//
// Short oscillator/noise recipes cover UI and combat (select, footsteps,
// sword, bow, storm magic, heal chime, death, phase horn, victory and
// defeat jingles). A gentle looping arpeggio plays under the battle. The
// context is created on the first user gesture, as browsers require, and
// everything can be muted with the M key or the speaker button.

let ctx = null;
let master = null;
let musicTimer = null;
let musicStep = 0;
export let muted = false;

function ensure() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  return true;
}

export function setMuted(value) {
  muted = value;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, vol = 0.15, freq = 1200, delay = 0) {
  if (!ensure()) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.12); },
  move() { noise(0.08, 0.06, 500); noise(0.08, 0.05, 420, 0.09); },
  sword() { noise(0.12, 0.2, 2400); tone(180, 0.1, 'square', 0.08, 70); },
  spear() { noise(0.1, 0.16, 1800); tone(240, 0.09, 'square', 0.07, 90); },
  bow() { tone(900, 0.12, 'sawtooth', 0.05, 300); noise(0.08, 0.1, 3000, 0.05); },
  magic() { tone(520, 0.22, 'sawtooth', 0.08, 1400); tone(1040, 0.18, 'triangle', 0.07, 260, 0.05); noise(0.2, 0.1, 900, 0.04); },
  hit() { tone(140, 0.12, 'square', 0.14, 60); noise(0.1, 0.14, 700); },
  miss() { noise(0.14, 0.08, 2600); },
  heal() { tone(523, 0.16, 'sine', 0.12); tone(784, 0.2, 'sine', 0.1, null, 0.09); tone(1046, 0.24, 'sine', 0.08, null, 0.18); },
  die() { tone(300, 0.4, 'triangle', 0.16, 50); noise(0.3, 0.1, 300); },
  levelup() { tone(523, 0.1, 'triangle', 0.12); tone(659, 0.1, 'triangle', 0.12, null, 0.08); tone(784, 0.18, 'triangle', 0.12, null, 0.16); },
  horn() { tone(196, 0.3, 'sawtooth', 0.1); tone(294, 0.3, 'sawtooth', 0.07, null, 0.02); },
  error() { tone(160, 0.12, 'square', 0.08); },
  victory() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.28, 'triangle', 0.14, null, i * 0.13)); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.34, 'triangle', 0.12, null, i * 0.16)); },
};

// A slow D-minor arpeggio loop, quiet enough to sit under the battle.
const MUSIC_NOTES = [146.8, 220, 293.7, 349.2, 293.7, 220, 174.6, 220, 130.8, 196, 261.6, 329.6, 261.6, 196, 146.8, 220];
export function startMusic() {
  if (!ensure() || musicTimer) return;
  const tick = () => {
    if (!muted) {
      tone(MUSIC_NOTES[musicStep % MUSIC_NOTES.length], 0.5, 'triangle', 0.045);
      if (musicStep % 4 === 0) tone(MUSIC_NOTES[musicStep % MUSIC_NOTES.length] / 2, 1.6, 'sine', 0.05);
    }
    musicStep += 1;
    musicTimer = setTimeout(tick, 340);
  };
  tick();
}

export function stopMusic() {
  if (musicTimer) clearTimeout(musicTimer);
  musicTimer = null;
}
