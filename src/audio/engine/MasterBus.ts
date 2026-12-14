import { compressorAutoMakeupDb, dbToGain } from './paramUtils';

/**
 * Master bus: sum ─► safety limiter ─► destination, plus output meter/spectrum taps.
 * Shared by real-time playback and offline export so both sound identical.
 */
export class MasterBus {
  /** Compressor look-ahead stages on the master path (the safety limiter). */
  static readonly LOOKAHEAD_STAGES = 1;
  readonly input: GainNode;
  readonly output: GainNode;
  readonly meter: AnalyserNode;
  readonly spectrum: AnalyserNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly comp: GainNode;

  constructor(readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002;
    this.limiter.release.value = 0.12;
    this.comp = ctx.createGain();
    this.comp.gain.value = dbToGain(-compressorAutoMakeupDb(-1.5, 20));
    this.output = ctx.createGain();
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    this.spectrum = ctx.createAnalyser();
    this.spectrum.fftSize = 4096;
    this.spectrum.smoothingTimeConstant = 0.78;
    this.spectrum.minDecibels = -100;
    this.spectrum.maxDecibels = -10;

    this.input.connect(this.limiter).connect(this.comp).connect(this.output);
    this.output.connect(this.meter);
    this.output.connect(this.spectrum);
    this.output.connect(ctx.destination);
  }

  dispose(): void {
    for (const n of [this.input, this.limiter, this.comp, this.output, this.meter, this.spectrum]) n.disconnect();
  }
}
