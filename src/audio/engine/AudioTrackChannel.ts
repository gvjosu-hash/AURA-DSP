/**
 * AudioTrackChannel — one channel strip of the (future) DAW.
 *
 *   clip source ─┬─► input gain ─► [DSPChain: Denoise → Pitch → Auto-Tune → Dynamics → Delay → Reverb] ─► fader ─► wet ─┐
 *                │       └─► input analyser (pre-FX meter)                                                  ├─► output
 *                └─► raw tap ─► latency-matched delay ─► dry (A/B "original") ──────────────────────────────┘
 *
 * The raw branch lets the user compare the untouched take against the processed one at any moment,
 * sample-aligned (it is delayed by exactly the chain's fixed latency), with a click-free crossfade.
 * Context-agnostic: real-time AudioContext for monitoring or OfflineAudioContext for export (where the
 * A/B branch is not built).
 */
import type { AutoTuneParams, ChainParams, MonitorMode, NoiseProfile } from '../../types/audio';
import { createAdaptiveSpaceInserts } from './AdaptiveSpaceChain';
import { DSPChain } from './DSPChain';
import { measureCompressorLatency } from './compressorLatency';
import { DenoiseInsert } from './inserts/DenoiseInsert';
import { DynamicsInsert } from './inserts/DynamicsInsert';
import { PitchInsert, autoTuneSettings } from './inserts/PitchInsert';
import type { DelayInsert } from './inserts/DelayInsert';
import type { ReverbInsert } from './inserts/ReverbInsert';
import { dbToGain, setParam } from './paramUtils';
import { ensureWorklets } from './WorkletRegistry';

export interface TrackOptions {
  /** Post live readouts (real-time only). */
  report: boolean;
  bpm: number;
  name?: string;
  /** Learned background-noise spectrum for the denoiser. */
  noiseProfile?: NoiseProfile | null;
  /** Build the A/B "original" monitor branch (real-time only). */
  abMonitor?: boolean;
}

export class AudioTrackChannel {
  readonly name: string;
  readonly input: GainNode;
  readonly output: GainNode;
  readonly inputAnalyser: AnalyserNode;
  readonly chain: DSPChain;
  readonly denoise: DenoiseInsert;
  readonly pitch: PitchInsert;
  readonly autotune: PitchInsert<AutoTuneParams>;
  readonly dynamics: DynamicsInsert;
  readonly delay: DelayInsert;
  readonly reverb: ReverbInsert;

  private readonly fader: GainNode;
  private readonly wet: GainNode;
  private readonly raw: { tap: GainNode; delay: DelayNode; dry: GainNode } | null = null;
  private _monitor: MonitorMode = 'processed';
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private bpm: number;
  private disposed = false;

  private constructor(
    readonly ctx: BaseAudioContext,
    params: ChainParams,
    opts: TrackOptions,
    /** Measured look-ahead of one DynamicsCompressorNode (samples). */
    readonly compressorLookahead: number,
  ) {
    this.name = opts.name ?? 'Vocal';
    this.bpm = opts.bpm;
    this.input = ctx.createGain();
    this.fader = ctx.createGain();
    this.wet = ctx.createGain();
    this.output = ctx.createGain();
    this.inputAnalyser = ctx.createAnalyser();
    this.inputAnalyser.fftSize = 2048;
    this.chain = new DSPChain(ctx);

    this.denoise = new DenoiseInsert(ctx, params.denoise, opts.noiseProfile ?? null, opts.report);
    this.pitch = new PitchInsert(ctx, params.pitch, opts.report);
    this.autotune = new PitchInsert(ctx, params.autotune, opts.report, 'autotune', autoTuneSettings);
    const space = createAdaptiveSpaceInserts(ctx, params, this.bpm);
    this.dynamics = space.dynamics;
    this.delay = space.delay;
    this.reverb = space.reverb;
    for (const ins of [this.denoise, this.pitch, this.autotune, this.dynamics, this.delay, this.reverb]) this.chain.add(ins);

    this.input.connect(this.inputAnalyser);
    this.input.connect(this.chain.input);
    this.chain.output.connect(this.fader).connect(this.wet).connect(this.output);

    if (opts.abMonitor) {
      const tap = ctx.createGain();
      const delay = ctx.createDelay(1);
      delay.delayTime.value = this.latencySeconds;
      const dry = ctx.createGain();
      dry.gain.value = 0;
      tap.connect(delay).connect(dry).connect(this.output);
      this.raw = { tap, delay, dry };
    }
    this.applyParams(params);
  }

  /** Worklets must be registered on the context before the track can be built. */
  static async create(ctx: BaseAudioContext, params: ChainParams, opts: TrackOptions): Promise<AudioTrackChannel> {
    const [, lookahead] = await Promise.all([ensureWorklets(ctx), measureCompressorLatency(ctx.sampleRate)]);
    return new AudioTrackChannel(ctx, params, opts, lookahead);
  }

  /**
   * Total fixed processing latency of the strip (samples / seconds): denoise + pitch + auto-tune worklets plus the
   * dynamics compressors' look-ahead. Constant whatever is bypassed.
   */
  get latencySamples(): number {
    return (
      this.denoise.latencySamples +
      this.pitch.latencySamples +
      this.autotune.latencySamples +
      DynamicsInsert.LOOKAHEAD_STAGES * this.compressorLookahead
    );
  }

  get latencySeconds(): number {
    return this.latencySamples / this.ctx.sampleRate;
  }

  get clip(): AudioBuffer | null {
    return this.buffer;
  }

  get monitor(): MonitorMode {
    return this._monitor;
  }

  /** A/B: hear the untouched take ('original') or the processed chain ('processed'). */
  setMonitor(mode: MonitorMode): void {
    this._monitor = mode;
    if (!this.raw) return;
    setParam(this.ctx, this.raw.dry.gain, mode === 'original' ? 1 : 0, 0.012);
    setParam(this.ctx, this.wet.gain, mode === 'original' ? 0 : 1, 0.012);
  }

  setClip(buffer: AudioBuffer | null): void {
    this.stopSource();
    this.buffer = buffer;
  }

  setNoiseProfile(profile: NoiseProfile | null): void {
    this.denoise.setNoiseProfile(profile);
  }

  setBpm(bpm: number, params: ChainParams): void {
    this.bpm = bpm;
    this.delay.applyParams({ ...params.delay, bpm });
  }

  applyParams(p: ChainParams): void {
    setParam(this.ctx, this.input.gain, dbToGain(p.inputGainDb));
    setParam(this.ctx, this.fader.gain, dbToGain(p.outputGainDb));
    this.denoise.applyParams(p.denoise);
    this.pitch.applyParams(p.pitch);
    this.autotune.applyParams(p.autotune);
    this.dynamics.applyParams(p.dynamics);
    this.delay.applyParams({ ...p.delay, bpm: this.bpm });
    this.reverb.applyParams(p.reverb);
  }

  /** Clear the history of the stateful worklets (after a seek) so stale audio is never emitted. */
  resetState(): void {
    this.denoise.reset();
    this.pitch.reset();
    this.autotune.reset();
  }

  /**
   * Start the clip at context time `when`, from `offset` seconds into the clip.
   * One-shot AudioBufferSourceNodes are created per start and fully released on stop.
   */
  startSource(when: number, offset: number, loop: boolean): void {
    if (!this.buffer || this.disposed) return;
    this.stopSource();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = loop;
    if (loop) {
      src.loopStart = 0;
      src.loopEnd = this.buffer.duration;
    }
    src.connect(this.input);
    if (this.raw) src.connect(this.raw.tap);
    src.onended = () => {
      src.disconnect();
      if (this.source === src) this.source = null;
    };
    src.start(when, Math.max(0, Math.min(offset, this.buffer.duration - 0.001)));
    this.source = src;
  }

  setSourceLoop(loop: boolean): void {
    if (this.source && this.buffer) {
      this.source.loop = loop;
      this.source.loopStart = 0;
      this.source.loopEnd = this.buffer.duration;
    }
  }

  stopSource(): void {
    const src = this.source;
    if (!src) return;
    this.source = null;
    src.onended = null;
    try {
      src.stop();
    } catch {
      /* not started */
    }
    src.disconnect();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSource();
    this.buffer = null;
    this.chain.dispose();
    for (const n of [this.input, this.inputAnalyser, this.fader, this.wet, this.output]) n.disconnect();
    if (this.raw) for (const n of Object.values(this.raw)) n.disconnect();
  }
}
