// All sounds are synthesized with WebAudio. No audio files, no samples.
//
// Autoplay policy: browsers only let an AudioContext run after a user
// gesture. unlock() is called from every pointerdown (capture phase, so
// buttons that stopPropagation still count) and from session start, and
// ensure() resumes a context that is "suspended" OR "interrupted"
// (iOS parks the context in "interrupted" after a call, Siri, or a
// background trip; resuming only "suspended" left the game silent).
const MASTER_GAIN = 0.32;
export class Synth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;
  private ensure(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state !== "running") void this.ctx.resume().catch(() => { /* next gesture retries */ });
    return this.ctx;
  }
  unlock(): void {
    const ctx = this.ensure();
    if (!ctx) return;
    // A one-sample silent buffer inside the gesture is the reliable iOS
    // unlock; harmless everywhere else.
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, 22050);
      src.connect(ctx.destination);
      src.start(0);
    } catch { /* unlock is best-effort; ensure() already resumed */ }
  }
  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : MASTER_GAIN, this.ctx.currentTime);
  }
  private tone(freq: number, dur: number, type: OscillatorType, vol = 1, slideTo?: number): void {
    if (this.muted) return;
    const ctx = this.ensure(); if (!ctx || !this.master) return;
    const osc = ctx.createOscillator(); const g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, ctx.currentTime);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, ctx.currentTime + dur);
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(g); g.connect(this.master); osc.start(); osc.stop(ctx.currentTime + dur);
  }
  hit(): void { this.tone(880, 0.09, "square", 0.5, 1320); }
  miss(): void { this.tone(220, 0.06, "sine", 0.25); }
  fault(): void { this.tone(140, 0.22, "sawtooth", 0.6, 90); }
  tick(): void { this.tone(660, 0.07, "square", 0.4); }
  go(): void { this.tone(990, 0.16, "square", 0.6, 1480); }
  signal(): void { this.tone(1240, 0.14, "sine", 0.7); }
  sting(): void { [523, 659, 784, 1046].forEach((f, i) => window.setTimeout(() => this.tone(f, 0.22, "triangle", 0.6), i * 90)); }
  click(): void { this.tone(720, 0.05, "square", 0.35, 980); }

  // Background music: a quiet synth loop (bass pulse + arpeggio over
  // Am F C G), scheduled ahead on the audio clock. Starts only from a
  // user gesture via unlock(); mute silences it through the master gain.
  private musicTimer: number | null = null;
  private musicStep = 0;
  private nextNoteAt = 0;
  startMusic(): void {
    const ctx = this.ensure(); if (!ctx || this.musicTimer !== null) return;
    this.nextNoteAt = ctx.currentTime + 0.06;
    const chords = [[110, 220, 261.63, 329.63], [87.31, 174.61, 220, 261.63], [130.81, 261.63, 329.63, 392], [98, 196, 246.94, 293.66]];
    const stepDur = 60 / 112 / 2; // 112 BPM eighth notes
    const schedule = (): void => {
      if (!this.ctx || !this.master) return;
      while (this.nextNoteAt < this.ctx.currentTime + 0.25) {
        const chord = chords[Math.floor(this.musicStep / 8) % 4];
        const at = this.nextNoteAt;
        const mk = (freq: number, dur: number, type: OscillatorType, vol: number): void => {
          const o = this.ctx!.createOscillator(); const g = this.ctx!.createGain();
          o.type = type; o.frequency.setValueAtTime(freq, at);
          g.gain.setValueAtTime(0, at);
          g.gain.linearRampToValueAtTime(vol, at + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, at + dur);
          o.connect(g); g.connect(this.master!); o.start(at); o.stop(at + dur);
        };
        if (this.musicStep % 2 === 0) mk(chord[0], stepDur * 1.8, "triangle", 0.5); // bass pulse
        mk(chord[1 + (this.musicStep % 3)] * 2, stepDur * 0.95, "sine", 0.16); // arp sparkle
        if (this.musicStep % 8 === 0) mk(chord[1], stepDur * 8, "sine", 0.07); // pad root
        this.musicStep++;
        this.nextNoteAt += stepDur;
      }
    };
    schedule();
    this.musicTimer = window.setInterval(schedule, 90);
  }
}
