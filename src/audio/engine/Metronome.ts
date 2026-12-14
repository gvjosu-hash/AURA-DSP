/**
 * Look-ahead metronome (Chris Wilson "A Tale of Two Clocks" pattern): a coarse JS timer schedules
 * sample-accurate clicks slightly ahead on the audio clock. Click nodes self-release on `ended`.
 */
export class Metronome {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextBeat = 0;
  private beat = 0;
  private bpm = 96;
  private readonly out: GainNode;
  onBeat: ((beat: number, time: number) => void) | null = null;

  constructor(
    private readonly ctx: AudioContext,
    destination: AudioNode,
    private readonly beatsPerBar = 4,
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = 0.5;
    this.out.connect(destination);
  }

  get running(): boolean {
    return this.timer !== null;
  }

  setBpm(bpm: number): void {
    this.bpm = Math.max(30, Math.min(260, bpm));
  }

  setVolume(v: number): void {
    this.out.gain.value = v;
  }

  start(startTime = this.ctx.currentTime + 0.05): void {
    this.stop();
    this.nextBeat = startTime;
    this.beat = 0;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    const horizon = this.ctx.currentTime + 0.12;
    while (this.nextBeat < horizon) {
      this.click(this.nextBeat, this.beat % this.beatsPerBar === 0);
      const b = this.beat;
      const t = this.nextBeat;
      const delayMs = Math.max(0, (t - this.ctx.currentTime) * 1000);
      if (this.onBeat) setTimeout(() => this.onBeat?.(b, t), delayMs);
      this.beat++;
      this.nextBeat += 60 / this.bpm;
    }
  }

  private click(time: number, accent: boolean): void {
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = accent ? 1760 : 1175;
    env.gain.setValueAtTime(0.0001, time);
    env.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.55, time + 0.002);
    env.gain.exponentialRampToValueAtTime(0.0001, time + 0.045);
    osc.connect(env).connect(this.out);
    osc.onended = () => {
      osc.disconnect();
      env.disconnect();
    };
    osc.start(time);
    osc.stop(time + 0.05);
  }

  dispose(): void {
    this.stop();
    this.onBeat = null;
    this.out.disconnect();
  }
}
