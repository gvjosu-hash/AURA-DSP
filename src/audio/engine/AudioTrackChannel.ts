/**
 * AudioTrackChannel — one channel strip of the (future) DAW.
 *
 *   base source (take or AI-isolated voice) ─► baseIn ─┐
 *   AI-cleaned source (DeepFilterNet3) ───────► aiIn ───┴─► input gain ─► [DSPChain: Denoise → Pitch/Auto-Tune → Voice →
 *        Dynamics → Delay → Reverb] ─► fader ─► wet ─┐         └─► input analyser (pre-FX meter)          ├─► output
 *   original take ─► raw tap ─► latency-matched delay ─► dry (A/B "original") ─────────────────────────────┘
 *
 * All sources are started on the same sample, so the AI blend (baseIn/aiIn) is sample-aligned.
 *
 * The raw branch lets the user compare the untouched take against the processed one at any moment,
 * sample-aligned (it is delayed by exactly the chain's fixed latency), with a click-free crossfade.
 * Context-agnostic: real-time AudioContext for monitoring or OfflineAudioContext for export (where the
 * A/B branch is not built).
 */
import type { ChainParams, MonitorMode, NoiseProfile } from '../../types/audio';
import { createAdaptiveSpaceInserts } from './AdaptiveSpaceChain';
import { DSPChain } from './DSPChain';
import { measureCompressorLatency } from './compressorLatency';
import { DenoiseInsert } from './inserts/DenoiseInsert';
import { DynamicsInsert } from './inserts/DynamicsInsert';
import { PitchInsert, tuneSettings, type TuneParams } from './inserts/PitchInsert';
import { VoiceInsert } from './inserts/VoiceInsert';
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
  /** Automatic tuner + Auto-Tune (one shared worklet, see tuneSettings). */
  readonly pitch: PitchInsert<TuneParams>;
  /** Spoken-voice tone shaping (Poeta mode). */
  readonly voice: VoiceInsert;
  readonly dynamics: DynamicsInsert;
  readonly delay: DelayInsert;
  readonly reverb: ReverbInsert;

  private readonly fader: GainNode;
  private readonly wet: GainNode;
  private readonly raw: { tap: GainNode; delay: DelayNode; dry: GainNode } | null = null;
  private _monitor: MonitorMode = 'processed';
  private buffer: AudioBuffer | null = null;
  /** Processing base (AI-isolated voice) and AI-cleaned version, both aligned with `buffer`. */
  private baseBuffer: AudioBuffer | null = null;
  private aiBuffer: AudioBuffer | null = null;
  private readonly baseIn: GainNode;
  private readonly aiIn: GainNode;
  private sources: AudioBufferSourceNode[] = [];
  private params: ChainParams;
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
    this.baseIn = ctx.createGain();
    this.aiIn = ctx.createGain();
    this.aiIn.gain.value = 0;
    this.baseIn.connect(this.input);
    this.aiIn.connect(this.input);
    this.params = params;
    this.inputAnalyser = ctx.createAnalyser();
    this.inputAnalyser.fftSize = 2048;
    this.chain = new DSPChain(ctx);

    this.denoise = new DenoiseInsert(ctx, params.denoise, opts.noiseProfile ?? null, opts.report);
    this.pitch = new PitchInsert(ctx, { pitch: params.pitch, autotune: params.autotune, speech: params.speech }, opts.report, 'pitch', tuneSettings);
    this.voice = new VoiceInsert(ctx, params.voice);
    const space = createAdaptiveSpaceInserts(ctx, params, this.bpm);
    this.dynamics = space.dynamics;
    this.delay = space.delay;
    this.reverb = space.reverb;
    for (const ins of [this.denoise, this.pitch, this.voice, this.dynamics, this.delay, this.reverb]) this.chain.add(ins);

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
   * Total fixed processing latency of the strip (samples / seconds): denoise + pitch worklets plus the
   * dynamics compressors' look-ahead. Constant whatever is bypassed.
   */
  get latencySamples(): number {
    return (
      this.denoise.latencySamples +
      this.pitch.latencySamples +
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
    this.baseBuffer = null;
    this.aiBuffer = null;
    this.applyParams(this.params);
  }

  /**
   * AI pre-processing results for the current clip: `base` replaces the take as the chain's input
   * (e.g. isolated voice), `ai` is the DeepFilterNet3-cleaned version blended in by `denoise.aiMix`.
   * Takes effect on the next start (sources are one-shot).
   */
  setAiSources(base: AudioBuffer | null, ai: AudioBuffer | null): boolean {
    const changed = base !== this.baseBuffer || ai !== this.aiBuffer;
    this.baseBuffer = base;
    this.aiBuffer = ai;
    this.applyParams(this.params);
    return changed;
  }

  /** True when the AI-cleaned source is driving the chain (spectral denoiser bypassed). */
  get aiDenoiseActive(): boolean {
    const d = this.params.denoise;
    return !!this.aiBuffer && d.enabled && d.mode === 'ia';
  }

  setNoiseProfile(profile: NoiseProfile | null): void {
    this.denoise.setNoiseProfile(profile);
  }

  setBpm(bpm: number, params: ChainParams): void {
    this.bpm = bpm;
    this.delay.applyParams({ ...params.delay, bpm });
  }

  applyParams(p: ChainParams): void {
    this.params = p;
    setParam(this.ctx, this.input.gain, dbToGain(p.inputGainDb));
    setParam(this.ctx, this.fader.gain, dbToGain(p.outputGainDb));
    const ai = this.aiDenoiseActive;
    const mix = Math.max(0, Math.min(1, p.denoise.aiMix));
    setParam(this.ctx, this.baseIn.gain, ai ? 1 - mix : 1);
    setParam(this.ctx, this.aiIn.gain, ai ? mix : 0);
    // In IA mode the spectral worklet is bypassed (its latency is kept, so alignment never changes).
    this.denoise.applyParams({ ...p.denoise, enabled: p.denoise.enabled && !ai });
    this.pitch.applyParams({ pitch: p.pitch, autotune: p.autotune, speech: p.speech });
    this.voice.applyParams(p.voice);
    this.dynamics.applyParams(p.dynamics);
    this.delay.applyParams({ ...p.delay, bpm: this.bpm });
    this.reverb.applyParams(p.reverb);
  }

  /** Clear the history of the stateful worklets (after a seek) so stale audio is never emitted. */
  resetState(): void {
    this.denoise.reset();
    this.pitch.reset();
  }

  /**
   * Start the clip at context time `when`, from `offset` seconds into the clip.
   * One-shot AudioBufferSourceNodes are created per start and fully released on stop.
   */
  startSource(when: number, offset: number, loop: boolean): void {
    if (!this.buffer || this.disposed) return;
    this.stopSource();
    const dur = this.buffer.duration;
    const at = Math.max(0, Math.min(offset, dur - 0.001));
    const start = (buffer: AudioBuffer, dest: AudioNode[]) => {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = loop;
      if (loop) {
        src.loopStart = 0;
        src.loopEnd = dur;
      }
      for (const d of dest) src.connect(d);
      src.onended = () => {
        src.disconnect();
        this.sources = this.sources.filter((s) => s !== src);
      };
      src.start(when, at);
      this.sources.push(src);
    };
    const base = this.baseBuffer ?? this.buffer;
    if (base === this.buffer && this.raw) start(base, [this.baseIn, this.raw.tap]);
    else {
      start(base, [this.baseIn]);
      if (this.raw) start(this.buffer, [this.raw.tap]);
    }
    if (this.aiBuffer) start(this.aiBuffer, [this.aiIn]);
  }

  setSourceLoop(loop: boolean): void {
    if (!this.buffer) return;
    for (const s of this.sources) {
      s.loop = loop;
      s.loopStart = 0;
      s.loopEnd = this.buffer.duration;
    }
  }

  stopSource(): void {
    const list = this.sources;
    this.sources = [];
    for (const src of list) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* not started */
      }
      src.disconnect();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSource();
    this.buffer = null;
    this.baseBuffer = null;
    this.aiBuffer = null;
    this.chain.dispose();
    for (const n of [this.baseIn, this.aiIn, this.input, this.inputAnalyser, this.fader, this.wet, this.output]) n.disconnect();
    if (this.raw) for (const n of Object.values(this.raw)) n.disconnect();
  }
}
