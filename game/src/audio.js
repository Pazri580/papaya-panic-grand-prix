// Tiny WebAudio synth for Papaya Panic: no audio files, every sound is a few
// oscillators and filtered noise shaped on the fly. The context is created on
// the first user gesture (browser autoplay rules) and stays silent until then,
// which also keeps headless screenshot runs quiet.

export class IslandAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineNodes = null;
  }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  tone(freq, seconds, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + seconds);
    amp.gain.setValueAtTime(gain, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + seconds);
    osc.connect(amp).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + seconds + 0.02);
  }

  noise(seconds, { gain = 0.15, filterFreq = 1200, delay = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const length = Math.max(1, Math.floor(this.ctx.sampleRate * seconds));
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    const amp = this.ctx.createGain();
    amp.gain.value = gain;
    src.connect(filter).connect(amp).connect(this.master);
    src.start(t0);
  }

  // --- race events -------------------------------------------------------
  countBeep(final) { this.tone(final ? 880 : 440, final ? 0.45 : 0.18, { type: 'square', gain: 0.12 }); }
  pickup() { this.tone(660, 0.09, { type: 'triangle', gain: 0.18 }); this.tone(990, 0.14, { type: 'triangle', gain: 0.18, delay: 0.07 }); }
  itemReady() { this.tone(1175, 0.12, { type: 'triangle', gain: 0.16 }); this.tone(1568, 0.18, { type: 'triangle', gain: 0.14, delay: 0.09 }); }
  boost() { this.noise(0.5, { gain: 0.2, filterFreq: 900 }); this.tone(220, 0.5, { type: 'sawtooth', gain: 0.07, slideTo: 660 }); }
  shieldUp() { this.tone(523, 0.25, { type: 'sine', gain: 0.16, slideTo: 784 }); }
  peelDrop() { this.tone(392, 0.15, { type: 'triangle', gain: 0.14, slideTo: 262 }); }
  durianThrow() { this.tone(300, 0.3, { type: 'triangle', gain: 0.14, slideTo: 720 }); }
  spinOut() { this.tone(700, 0.55, { type: 'square', gain: 0.09, slideTo: 140 }); this.noise(0.35, { gain: 0.12, filterFreq: 600 }); }
  shieldPop() { this.noise(0.2, { gain: 0.18, filterFreq: 2400 }); this.tone(1047, 0.2, { type: 'sine', gain: 0.14, slideTo: 523 }); }
  bump() { this.noise(0.12, { gain: 0.16, filterFreq: 350 }); }
  lapJingle(finalLap) {
    const notes = finalLap ? [659, 784, 988, 1319] : [784, 988, 1175];
    notes.forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', gain: 0.17, delay: i * 0.11 }));
  }
  fanfare() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) =>
      this.tone(f, 0.34, { type: 'triangle', gain: 0.18, delay: i * 0.16 }));
  }
  click() { this.tone(740, 0.06, { type: 'triangle', gain: 0.12 }); }

  // A soft putt-putt engine loop whose pitch follows the player's speed.
  startEngine() {
    if (!this.ctx || this.engineNodes) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 70;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const amp = this.ctx.createGain();
    amp.gain.value = 0.0;
    osc.connect(filter).connect(amp).connect(this.master);
    osc.start();
    this.engineNodes = { osc, amp, filter };
  }

  engine(speedRatio, boosting) {
    if (!this.engineNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 65 + speedRatio * 165 + (boosting ? 35 : 0);
    this.engineNodes.osc.frequency.setTargetAtTime(freq, t, 0.06);
    this.engineNodes.filter.frequency.setTargetAtTime(380 + speedRatio * 900, t, 0.08);
    this.engineNodes.amp.gain.setTargetAtTime(this.muted ? 0 : 0.028 + speedRatio * 0.03, t, 0.1);
  }

  stopEngine() {
    if (!this.engineNodes) return;
    try { this.engineNodes.osc.stop(); } catch { /* already stopped */ }
    this.engineNodes = null;
  }
}
