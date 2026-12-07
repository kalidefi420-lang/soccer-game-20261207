// Sunset Showdown — synthesised sounds, no audio files. One job: turn
// match events into short WebAudio sounds (kick, pass, save, whistle,
// crowd cheer, goal jingle). Silent until the first user gesture wakes
// the audio context, and silent forever when audio is unavailable.
export function createAudio() {
  let ctx = null;
  let master = null;

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.35;
      master.connect(ctx.destination);
    } catch {
      ctx = null;
    }
    return ctx;
  }

  /** A short filtered-noise burst (crowd, thump, whistle breath). */
  function noiseBurst(seconds, filterFreq, gainValue, when = 0) {
    const ac = ensure();
    if (!ac) return;
    try {
      const dur = Math.max(0.05, seconds);
      const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = filterFreq;
      filter.Q.value = 0.8;
      const gain = ac.createGain();
      const t = ac.currentTime + when;
      gain.gain.setValueAtTime(gainValue, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      src.start(t);
      src.stop(t + dur);
    } catch {
      // Audio must never break the game.
    }
  }

  /** A plain oscillator tone with a pitch slide and a fade. */
  function tone(freqFrom, freqTo, seconds, type, gainValue, when = 0) {
    const ac = ensure();
    if (!ac) return;
    try {
      const osc = ac.createOscillator();
      osc.type = type;
      const t = ac.currentTime + when;
      osc.frequency.setValueAtTime(freqFrom, t);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqTo), t + seconds);
      const gain = ac.createGain();
      gain.gain.setValueAtTime(gainValue, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      osc.connect(gain);
      gain.connect(master);
      osc.start(t);
      osc.stop(t + seconds + 0.02);
    } catch {
      // Audio must never break the game.
    }
  }

  return {
    /** Wake the context from a user gesture (Enter, click, first key). */
    unlock() {
      ensure();
    },
    kick() {
      tone(150, 48, 0.12, 'sine', 0.9);
      noiseBurst(0.08, 900, 0.35);
    },
    pass() {
      tone(320, 210, 0.07, 'triangle', 0.35);
    },
    save() {
      noiseBurst(0.25, 1400, 0.4);
      tone(220, 140, 0.15, 'square', 0.18);
    },
    /** One blast, or three for full time. */
    whistle(fullTime) {
      const blasts = fullTime ? [0, 0.35, 0.7] : [0];
      for (const when of blasts) {
        tone(2350, 2250, 0.28, 'square', 0.12, when);
        noiseBurst(0.28, 2600, 0.1, when);
      }
    },
    /** The crowd swells for a second and a half. */
    cheer() {
      noiseBurst(1.5, 800, 0.55);
      noiseBurst(1.1, 1400, 0.3, 0.1);
    },
    /** Four rising notes after a goal. */
    goalJingle() {
      const notes = [523, 659, 784, 1047];
      notes.forEach((freq, i) => tone(freq, freq, 0.22, 'triangle', 0.3, i * 0.11));
    },
  };
}
