import type { DenoiseParams, NoiseProfile } from '../../../types/audio';
import {
  DENOISE_LATENCY_SAMPLES,
  DENOISE_PROCESSOR_NAME,
  type DenoiseMessage,
  type DenoiseProcessorOptions,
  type DenoiseReadout,
  type DenoiseSettings,
} from '../../worklets/denoiseProtocol';
import { BaseInsert } from './BaseInsert';

/**
 * Background-noise reduction insert (DenoiseWorklet). First in the chain so the pitch tracker and the
 * compressor work on a clean signal. Latency-preserving bypass, like PitchInsert.
 */
export class DenoiseInsert extends BaseInsert<DenoiseParams> {
  private readonly worklet: AudioWorkletNode;
  private last: DenoiseSettings;
  private readout: ((r: DenoiseReadout) => void) | null = null;
  readonly latencySamples = DENOISE_LATENCY_SAMPLES;

  constructor(ctx: BaseAudioContext, params: DenoiseParams, profile: NoiseProfile | null, report: boolean) {
    super(ctx, 'denoise');
    this.last = { ...params };
    const processorOptions: DenoiseProcessorOptions = { settings: this.last, profile, report };
    this.worklet = this.node(
      new AudioWorkletNode(ctx, DENOISE_PROCESSOR_NAME, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCount: 1,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
        processorOptions,
      }),
    );
    this.input.connect(this.worklet).connect(this.wetPath);
    if (report) this.worklet.port.onmessage = (e: MessageEvent<DenoiseReadout>) => this.readout?.(e.data);
  }

  onReadout(cb: ((r: DenoiseReadout) => void) | null): void {
    this.readout = cb;
  }

  private post(msg: DenoiseMessage): void {
    this.worklet.port.postMessage(msg);
  }

  setNoiseProfile(profile: NoiseProfile | null): void {
    // Structured clone (copy) — the caller keeps its profile for later exports.
    this.post({ type: 'profile', profile });
  }

  override setBypass(bypassed: boolean): void {
    this.post({ type: 'settings', settings: { enabled: !bypassed && this.last.enabled } });
  }

  applyParams(p: DenoiseParams): void {
    if (p.enabled === this.last.enabled && p.reductionDb === this.last.reductionDb && p.sensitivity === this.last.sensitivity) return;
    this.last = { ...p };
    this.post({ type: 'settings', settings: this.last });
  }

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
