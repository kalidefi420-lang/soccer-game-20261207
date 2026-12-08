// Sunset Showdown — synthesised sounds.
//
// Every sound is a few WebAudio oscillators and filtered noise, made
// at run time. No audio files, no network. All calls are safe before
// the audio context exists (first user gesture creates it) and safe
// when sound is off.
let ctx = null;
let muted = false;

export function unlockAudio() {
  if (!ctx) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      ctx = new AC();
    } catch (e) {
      ctx = null;
    }
  }
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

export function setMuted(m) {
  muted = m;
}

function tone(freq, dur, type, gain, slideTo) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type || 'sine';
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(gain || 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g);
  g.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(dur, gain, filterFreq, type) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = type || 'bandpass';
  filter.frequency.value = filterFreq || 1200;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain || 0.2, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  src.connect(filter);
  filter.connect(g);
  g.connect(ctx.destination);
  src.start(t0);
}

// A boot: low thump plus a short noise crack, louder with power.
export function kickSound(power) {
  tone(150, 0.12, 'sine', 0.25 + power * 0.25, 60);
  noise(0.08, 0.12 + power * 0.15, 900);
}

// A pass: one short bright blip.
export function passSound() {
  tone(620, 0.07, 'triangle', 0.14, 880);
}

// A save: a dull glove thud.
export function saveSound() {
  tone(110, 0.14, 'sine', 0.3, 55);
  noise(0.1, 0.16, 500, 'lowpass');
}

// A whistle: two-tone pea whistle, count = blows.
export function whistleSound(blows) {
  const n = blows || 1;
  for (let i = 0; i < n; i++) {
    setTimeout(() => tone(2350, 0.22, 'square', 0.06), i * 260);
    setTimeout(() => tone(2350, 0.22, 'square', 0.05), i * 260 + 130);
  }
}

// The crowd: a filtered-noise swell that rises and falls.
export function cheerSound(big) {
  noise(big ? 1.6 : 0.9, big ? 0.32 : 0.18, 1400);
  if (big) setTimeout(() => noise(1.0, 0.2, 1800), 250);
}

// A goal jingle: four rising notes.
export function goalSound() {
  const notes = [523, 659, 784, 1047];
  notes.forEach((f, i) => setTimeout(() => tone(f, 0.22, 'triangle', 0.2), i * 110));
  cheerSound(true);
}

// A foul: one sharp single blast.
export function foulSound() {
  tone(2350, 0.35, 'square', 0.07);
}
