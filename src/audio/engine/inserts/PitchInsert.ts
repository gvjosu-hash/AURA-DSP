import { scaleMask, type AutoTuneParams, type PitchParams, type PitchReadout, type SpeechToneParams } from '../../../types/audio';
import {
  PITCH_PROCESSOR_NAME,
  pitchLatencySamples,
  type PitchProcessorMessage,
  type PitchProcessorOptions,
  type PitchProcessorSettings,
} from '../../worklets/pitchProtocol';
import { BaseInsert } from './BaseInsert';

/** Automatic tuner: key/scale from the analysis, correction amount. Creative fields are explicitly neutral. */
export function pitchSettings(p: PitchParams): PitchProcessorSettings {
  return {
    enabled: p.enabled,
    mask: scaleMask(p.key, p.scale),
    retuneMs: p.retuneMs,
    amount: p.amount,
    humanize: 0,
    flex: 0,
    transpose: 0,
    vibratoCents: 0,
    vibratoHz: 5.5,
    speech: false,
    expression: 1,
    centerMidi: 60,
  };
}

/** Spoken voice (Poeta): tone shift + intonation scaling around the speaker's median pitch. */
export function speechSettings(p: SpeechToneParams): PitchProcessorSettings {
  return {
    enabled: p.enabled,
    mask: 0xfff,
    retuneMs: 35,
    amount: 1,
    humanize: 0,
    flex: 0,
    transpose: p.semitones,
    vibratoCents: 0,
    vibratoHz: 5.5,
    speech: true,
    expression: p.expression,
    centerMidi: p.centerMidi,
  };
}

/** Controllable Auto-Tune: hand-picked notes, humanize, flex-tune, transpose and vibrato. */
export function autoTuneSettings(p: AutoTuneParams): PitchProcessorSettings {
  return {
    enabled: p.enabled,
    mask: p.notes & 0xfff || 0xfff,
    retuneMs: p.retuneMs,
    amount: 1,
    humanize: p.humanize,
    flex: p.flex,
    transpose: p.transpose,
    vibratoCents: p.vibratoCents,
    vibratoHz: p.vibratoHz,
    speech: false,
    expression: 1,
    centerMidi: 60,
  };
}

export interface TuneParams {
  pitch: PitchParams;
  autotune: AutoTuneParams;
  speech: SpeechToneParams;
}

/**
 * The automatic tuner and the Auto-Tune share ONE worklet (one latency, one detector): running both in
 * series would only re-correct an already corrected voice. Priority: Auto-Tune, then the spoken-voice tone
 * (Poeta mode), then the automatic tuner.
 */
export function tuneSettings(t: TuneParams): PitchProcessorSettings {
  if (t.autotune.enabled) return autoTuneSettings(t.autotune);
  if (t.speech.enabled) return speechSettings(t.speech);
  return pitchSettings(t.pitch);
}

/**
 * Pitch insert wrapping the PitchCorrectorWorklet. The same class serves the automatic tuner ('pitch')
 * and the controllable Auto-Tune ('autotune'); only the parameter → settings mapping differs.
 * Bypass is handled INSIDE the worklet (latency-matched dry) so the track latency never changes —
 * the offline renderer can compensate it exactly.
 */
export class PitchInsert<P = PitchParams> extends BaseInsert<P> {
  private readonly worklet: AudioWorkletNode;
  private last: PitchProcessorSettings;
  private readout: ((r: PitchReadout) => void) | null = null;
  readonly latencySamples: number;

  private readonly toSettings: (p: P) => PitchProcessorSettings;

  constructor(
    ctx: BaseAudioContext,
    params: P,
    report: boolean,
    id = 'pitch',
    toSettings: (p: P) => PitchProcessorSettings = pitchSettings as unknown as (p: P) => PitchProcessorSettings,
  ) {
    super(ctx, id);
    this.toSettings = toSettings;
    this.last = toSettings(params);
    const options: PitchProcessorOptions = { settings: this.last, report };
    this.worklet = this.node(
      new AudioWorkletNode(ctx, PITCH_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        processorOptions: options,
      }),
    );
    this.latencySamples = pitchLatencySamples(ctx.sampleRate);
    this.input.connect(this.worklet).connect(this.wetPath);
    if (report) {
      this.worklet.port.onmessage = (e: MessageEvent<PitchReadout>) => this.readout?.(e.data);
    }
  }

  get latencySeconds(): number {
    return this.latencySamples / this.ctx.sampleRate;
  }

  onReadout(cb: ((r: PitchReadout) => void) | null): void {
    this.readout = cb;
  }

  private post(msg: PitchProcessorMessage): void {
    this.worklet.port.postMessage(msg);
  }

  /** Latency-preserving bypass (processed inside the worklet). */
  override setBypass(bypassed: boolean): void {
    this.post({ type: 'settings', settings: { enabled: !bypassed && this.last.enabled } });
  }

  applyParams(p: P): void {
    const next = this.toSettings(p);
    const changed: Partial<PitchProcessorSettings> = {};
    let dirty = false;
    for (const k of Object.keys(next) as (keyof PitchProcessorSettings)[]) {
      if (next[k] !== this.last[k]) {
        (changed as Record<string, unknown>)[k] = next[k];
        dirty = true;
      }
    }
    this.last = next;
    if (dirty) this.post({ type: 'settings', settings: changed });
  }

  /** Clear internal history (e.g. after a seek) so stale audio is not emitted. */
  reset(): void {
    this.post({ type: 'reset' });
  }

  override dispose(): void {
    if (this.disposed) return;
    this.readout = null;
    this.worklet.port.onmessage = null;
    this.post({ type: 'dispose' });
    super.dispose();
  }
}
