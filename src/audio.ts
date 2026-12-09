
// All sounds are synthesized with WebAudio. No audio files, no samples.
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
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }
  unlock(): void { this.ensure(); }
  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.22, this.ctx.currentTime);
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
}
