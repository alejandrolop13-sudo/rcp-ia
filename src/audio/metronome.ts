/** Metrónomo con Web Audio, programado por adelantado para que no tenga saltos. */
export class Metronome {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  bpm: number;
  volume = 0.35;

  constructor(bpm = 110) {
    this.bpm = bpm;
  }

  get running() {
    return this.timer != null;
  }

  /** Debe llamarse desde un gesto del usuario la primera vez (política de audio de los navegadores). */
  unlock() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  start() {
    this.unlock();
    if (this.timer != null || !this.ctx) return;
    this.nextTime = this.ctx.currentTime + 0.05;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stop() {
    if (this.timer != null) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule() {
    const ctx = this.ctx!;
    const period = 60 / this.bpm;
    while (this.nextTime < ctx.currentTime + 0.1) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 1000;
      gain.gain.setValueAtTime(this.volume, this.nextTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.nextTime + 0.05);
      osc.connect(gain).connect(ctx.destination);
      osc.start(this.nextTime);
      osc.stop(this.nextTime + 0.06);
      this.nextTime += period;
    }
  }
}
