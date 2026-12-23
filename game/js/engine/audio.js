// audio.js — WebAudio synthesis only: engine, collision tiers, item effects, countdown,
// fanfare and simple music loops. Starts after the first user gesture; no audio files.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.musicVolume = 0.7;
    this.sfxVolume = 0.9;
    this.musicTimer = null;
    this.musicStep = 0;
    this.musicMode = null;
    this.lastHitAt = 0;
  }

  /** Create/resume the context. Call from a click or key press. */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain();
      this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain();
      this.musicGain.connect(this.master);
      // Engine: two detuned oscillators + filtered noise for drift/scrape.
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = "sawtooth";
      this.engineSub = this.ctx.createOscillator();
      this.engineSub.type = "square";
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = "lowpass";
      this.engineFilter.frequency.value = 700;
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      this.engineOsc.connect(this.engineFilter);
      this.engineSub.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);
      this.engineOsc.start();
      this.engineSub.start();
      const noiseLen = this.ctx.sampleRate;
      const buf = this.ctx.createBuffer(1, noiseLen, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < noiseLen; i++) data[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      this.scrapeSrc = this.ctx.createBufferSource();
      this.scrapeSrc.buffer = buf;
      this.scrapeSrc.loop = true;
      this.scrapeFilter = this.ctx.createBiquadFilter();
      this.scrapeFilter.type = "bandpass";
      this.scrapeFilter.frequency.value = 2400;
      this.scrapeGain = this.ctx.createGain();
      this.scrapeGain.gain.value = 0;
      this.scrapeSrc.connect(this.scrapeFilter);
      this.scrapeFilter.connect(this.scrapeGain);
      this.scrapeGain.connect(this.sfxGain);
      this.scrapeSrc.start();
    }
    if (this.ctx.state === "suspended") this.ctx.resume();
    this.applyVolumes();
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.sfxGain.gain.value = this.sfxVolume;
    this.musicGain.gain.value = this.musicVolume * 0.5;
  }

  /** Engine pitch follows speed; scrape noise follows wall rubbing / drifting. */
  setEngine(speedRatio, drifting, scraping, racing) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const freq = 55 + Math.abs(speedRatio) * 165;
    this.engineOsc.frequency.setTargetAtTime(freq, t, 0.05);
    this.engineSub.frequency.setTargetAtTime(freq * 0.5 + 2, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(500 + Math.abs(speedRatio) * 1500, t, 0.08);
    this.engineGain.gain.setTargetAtTime(racing ? 0.055 : 0, t, 0.1);
    this.scrapeGain.gain.setTargetAtTime(scraping ? 0.11 : drifting ? 0.05 : 0, t, 0.06);
  }

  tone(freq, dur, type = "sine", vol = 0.2, slideTo = null, delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise(dur, vol, filterFreq, type = "lowpass", delay = 0) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = filterFreq;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    src.onended = () => { src.disconnect(); filter.disconnect(); gain.disconnect(); };
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /** One sound per impact tier; two hits in the same frame collapse into one. */
  collision(tier) {
    if (!this.ctx) return;
    const now = performance.now();
    if (now - this.lastHitAt < 45) return;
    this.lastHitAt = now;
    if (tier === "light") {
      this.tone(1500, 0.07, "triangle", 0.1, 900);
    } else if (tier === "medium") {
      this.tone(620, 0.16, "square", 0.12, 240);
      this.noise(0.14, 0.14, 2600, "bandpass");
    } else if (tier === "heavy") {
      this.tone(180, 0.3, "sawtooth", 0.22, 55);
      this.noise(0.28, 0.24, 900);
      this.tone(70, 0.34, "sine", 0.3, 40);
    } else { // crash
      this.tone(120, 0.5, "sawtooth", 0.26, 34);
      this.noise(0.5, 0.32, 650);
      this.tone(52, 0.55, "sine", 0.38, 30);
    }
  }

  pickup() { this.tone(880, 0.1, "sine", 0.16); this.tone(1320, 0.16, "sine", 0.16, null, 0.08); }
  boost() { this.noise(0.45, 0.16, 1400, "bandpass"); this.tone(300, 0.45, "sawtooth", 0.08, 900); }
  missile() { this.noise(0.6, 0.14, 3000, "bandpass"); this.tone(900, 0.5, "sine", 0.07, 1600); }
  explosion() { this.collision("heavy"); this.noise(0.4, 0.26, 500); }
  shieldBreak() { this.tone(1900, 0.22, "triangle", 0.16, 500); this.noise(0.18, 0.12, 5200, "highpass"); }
  spin() { this.tone(700, 0.55, "sine", 0.14, 180); }
  countdown(final) { this.tone(final ? 1046 : 587, final ? 0.5 : 0.22, "square", 0.16); }
  lap() { this.tone(784, 0.14, "triangle", 0.16); this.tone(1046, 0.2, "triangle", 0.16, null, 0.12); }
  fanfare() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) =>
      this.tone(f, 0.34, "triangle", 0.18, null, i * 0.16));
  }
  click() { this.tone(660, 0.06, "triangle", 0.1); }
  coin() { this.tone(1568, 0.09, "square", 0.07); this.tone(2093, 0.18, "square", 0.07, null, 0.07); }
  star() {
    [784, 988, 1175, 1568, 1175, 1568, 2093].forEach((f, i) =>
      this.tone(f, 0.16, "triangle", 0.15, null, i * 0.09));
    this.noise(0.5, 0.08, 6000, "highpass");
  }
  lightning() {
    this.noise(0.42, 0.3, 3800, "highpass");
    this.tone(2400, 0.4, "sawtooth", 0.12, 180);
    this.tone(64, 0.5, "sine", 0.32, 34, 0.05);
  }
  magnet() {
    this.tone(392, 0.5, "sine", 0.14, 784);
    this.tone(587, 0.5, "triangle", 0.1, 1175, 0.12);
  }

  /** Tiny step sequencer: one loop per mode (title / race / results). */
  startMusic(mode) {
    if (!this.ctx || this.musicMode === mode) return;
    this.stopMusic();
    this.musicMode = mode;
    const scales = {
      title: [262, 330, 392, 523, 392, 330, 294, 392],
      race: [330, 392, 494, 587, 494, 392, 440, 494, 330, 392, 494, 659, 587, 494, 440, 392],
      results: [523, 659, 784, 659, 587, 659, 523, 440],
    };
    const notes = scales[mode] || scales.title;
    const stepMs = mode === "race" ? 215 : 330;
    this.musicStep = 0;
    this.musicTimer = setInterval(() => {
      if (!this.ctx) return;
      const f = notes[this.musicStep % notes.length];
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = mode === "race" ? "square" : "triangle";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.16, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + stepMs / 1000 * 0.92);
      osc.connect(gain);
      gain.connect(this.musicGain);
      osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      osc.start();
      osc.stop(this.ctx.currentTime + stepMs / 1000);
      if (this.musicStep % 4 === 0) { // bass pulse
        const b = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        b.type = "sine";
        b.frequency.value = f / 2;
        bg.gain.setValueAtTime(0.22, this.ctx.currentTime);
        bg.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.4);
        b.connect(bg);
        bg.connect(this.musicGain);
        b.onended = () => { b.disconnect(); bg.disconnect(); };
        b.start();
        b.stop(this.ctx.currentTime + 0.42);
      }
      this.musicStep++;
    }, stepMs);
  }

  stopMusic() {
    if (this.musicTimer) clearInterval(this.musicTimer);
    this.musicTimer = null;
    this.musicMode = null;
  }
}
