/**
 * AudioTrackChannel — one channel strip of the (future) DAW.
 *
 *   clip source ─► input gain ─► [DSPChain: Pitch → Dynamics → Delay → Reverb] ─► fader ─► output
 *                      └─► input analyser (pre-FX meter)
 *
 * Context-agnostic: instantiate it on an AudioContext for monitoring or on an OfflineAudioContext for
 * export. In Phase 2 a timeline instantiates N of these and routes them into buses.
 */
import type { ChainParams } from '../../types/audio';
import { createAdaptiveSpaceInserts } from './AdaptiveSpaceChain';
import { DSPChain } from './DSPChain';
import { PitchInsert } from './inserts/PitchInsert';
import type { DelayInsert } from './inserts/DelayInsert';
import type { DynamicsInsert } from './inserts/DynamicsInsert';
import type { ReverbInsert } from './inserts/ReverbInsert';
import { dbToGain, setParam } from './paramUtils';
import { ensureWorklets } from './WorkletRegistry';

export interface TrackOptions {
  /** Post live pitch readouts (real-time only). */
  report: boolean;
  bpm: number;
  name?: string;
}

export class AudioTrackChannel {
  readonly name: string;
  readonly input: GainNode;
  readonly output: GainNode;
  readonly inputAnalyser: AnalyserNode;
  readonly chain: DSPChain;
  readonly pitch: PitchInsert;
  readonly dynamics: DynamicsInsert;
  readonly delay: DelayInsert;
  readonly reverb: ReverbInsert;

  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private bpm: number;
  private disposed = false;

  private constructor(
    readonly ctx: BaseAudioContext,
    params: ChainParams,
    opts: TrackOptions,
  ) {
    this.name = opts.name ?? 'Vocal';
    this.bpm = opts.bpm;
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.inputAnalyser = ctx.createAnalyser();
    this.inputAnalyser.fftSize = 2048;
    this.chain = new DSPChain(ctx);

    this.pitch = new PitchInsert(ctx, params.pitch, opts.report);
    const space = createAdaptiveSpaceInserts(ctx, params, this.bpm);
    this.dynamics = space.dynamics;
    this.delay = space.delay;
    this.reverb = space.reverb;
    this.chain.add(this.pitch);
    this.chain.add(this.dynamics);
    this.chain.add(this.delay);
    this.chain.add(this.reverb);

    this.input.connect(this.inputAnalyser);
    this.input.connect(this.chain.input);
    this.chain.output.connect(this.output);
    this.applyParams(params);
  }

  /** Worklets must be registered on the context before the track can be built. */
  static async create(ctx: BaseAudioContext, params: ChainParams, opts: TrackOptions): Promise<AudioTrackChannel> {
    await ensureWorklets(ctx);
    return new AudioTrackChannel(ctx, params, opts);
  }

  /** Total processing latency of the strip (s). */
  get latencySeconds(): number {
    return this.pitch.latencySeconds;
  }

  get clip(): AudioBuffer | null {
    return this.buffer;
  }

  setClip(buffer: AudioBuffer | null): void {
    this.stopSource();
    this.buffer = buffer;
  }

  setBpm(bpm: number, params: ChainParams): void {
    this.bpm = bpm;
    this.delay.applyParams({ ...params.delay, bpm });
  }

  applyParams(p: ChainParams): void {
    setParam(this.ctx, this.input.gain, dbToGain(p.inputGainDb));
    setParam(this.ctx, this.output.gain, dbToGain(p.outputGainDb));
    this.pitch.applyParams(p.pitch);
    this.dynamics.applyParams(p.dynamics);
    this.delay.applyParams({ ...p.delay, bpm: this.bpm });
    this.reverb.applyParams(p.reverb);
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
    this.input.disconnect();
    this.inputAnalyser.disconnect();
    this.output.disconnect();
  }
}
