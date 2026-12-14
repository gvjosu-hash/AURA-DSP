import type { VoiceParams } from '../../../types/audio';
import { dbToGain } from '../paramUtils';
import { BaseInsert } from './BaseInsert';

/** Soft-clip transfer curve with unity small-signal gain: y = tanh(k·x) / k. */
function saturationCurve(k: number, size = 2048): Float32Array<ArrayBuffer> {
  const c = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const x = (i / (size - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / k;
  }
  return c;
}

const SAT_K = 4;
/** Level the saturator works at: loud passages are brought to this RMS before the curve, then restored. */
const SAT_REF_DB = -14;

/**
 * Spoken-voice tone shaping (Poeta mode):
 *
 *   in ─► body (low shelf 150 Hz) ─► mud cut (peak 320 Hz) ─► presence (peak 3.2 kHz) ─► air (shelf 10 kHz) ─┬─► dry ──────────────┬─► out
 *                                                                                                           └─► pre ─► tanh ─► post ┘
 *
 * Biquads and a non-oversampled WaveShaper add no latency, so the parallel saturation sums in phase and
 * the track latency (and therefore the export alignment) is unchanged.
 */
export class VoiceInsert extends BaseInsert<VoiceParams> {
  private readonly body: BiquadFilterNode;
  private readonly mud: BiquadFilterNode;
  private readonly presence: BiquadFilterNode;
  private readonly air: BiquadFilterNode;
  private readonly dry: GainNode;
  private readonly pre: GainNode;
  private readonly post: GainNode;

  constructor(ctx: BaseAudioContext, params: VoiceParams) {
    super(ctx, 'voice');
    const biquad = (type: BiquadFilterType, freq: number, q: number) => {
      const f = this.node(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.gain.value = 0;
      return f;
    };
    this.body = biquad('lowshelf', 150, 0.7);
    this.mud = biquad('peaking', 320, 1.0);
    this.presence = biquad('peaking', 3200, 0.8);
    this.air = biquad('highshelf', 10000, 0.7);
    this.dry = this.node(ctx.createGain());
    this.pre = this.node(ctx.createGain());
    this.post = this.node(ctx.createGain());
    const shaper = this.node(ctx.createWaveShaper());
    shaper.curve = saturationCurve(SAT_K);
    shaper.oversample = 'none';

    this.input.connect(this.body).connect(this.mud).connect(this.presence).connect(this.air);
    this.air.connect(this.dry).connect(this.wetPath);
    this.air.connect(this.pre).connect(shaper).connect(this.post).connect(this.wetPath);
    this.applyParams(params);
  }

  applyParams(p: VoiceParams): void {
    this.setBypass(!p.enabled);
    this.set(this.body.gain, p.bodyDb);
    this.set(this.mud.gain, Math.min(0, p.mudCutDb));
    this.set(this.presence.gain, p.presenceDb);
    this.set(this.air.gain, p.airDb);
    const m = Math.max(0, Math.min(1, p.drive)) * 0.6;
    const g = dbToGain(Math.max(-12, Math.min(30, SAT_REF_DB - p.levelDb)));
    this.set(this.dry.gain, 1 - m);
    this.set(this.pre.gain, g);
    this.set(this.post.gain, m / g);
  }
}
