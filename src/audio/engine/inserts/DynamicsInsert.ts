import type { DynamicsParams } from '../../../types/audio';
import { createNeutralCompressor } from '../compressorLatency';
import { compressorAutoMakeupDb, dbToGain } from '../paramUtils';
import { BaseInsert } from './BaseInsert';

/**
 * Cleanup & dynamics:
 *
 *  in ─► HPF(12 dB/oct) ─┬─► LR4 low-pass ─► neutral comp (align) ─────────┬─► brightness cut ─► compressor ─► make-up ─► out
 *                        └─► LR4 high-pass ─► de-ess compressor ─► comp. ──┘   (peaking)         (vocal)
 *
 * The Linkwitz-Riley crossover sums flat, so with the de-esser idle the split is transparent. Only the
 * sibilant band (≥ deEsserHz) is compressed: a true split-band de-esser built from native nodes.
 * Compressors add a fixed look-ahead delay, so the low band passes through a neutral compressor to stay
 * phase-aligned with the high band, and the bypass path goes through two neutral compressors: the insert
 * has the same latency (2 × look-ahead) whether it is on or off.
 */
export class DynamicsInsert extends BaseInsert<DynamicsParams> {
  /** Number of compressor look-aheads on every path through this insert. */
  static readonly LOOKAHEAD_STAGES = 2;
  private readonly hpf: BiquadFilterNode;
  private readonly lp: BiquadFilterNode[];
  private readonly hp: BiquadFilterNode[];
  private readonly deEss: DynamicsCompressorNode;
  private readonly deEssComp: GainNode;
  private readonly brightness: BiquadFilterNode;
  private readonly comp: DynamicsCompressorNode;
  private readonly compComp: GainNode;
  private readonly makeup: GainNode;

  constructor(ctx: BaseAudioContext, params: DynamicsParams) {
    super(ctx, 'dynamics');
    const biquad = (type: BiquadFilterType, q = Math.SQRT1_2) => {
      const f = this.node(ctx.createBiquadFilter());
      f.type = type;
      f.Q.value = q;
      return f;
    };
    this.hpf = biquad('highpass');
    this.lp = [biquad('lowpass'), biquad('lowpass')];
    this.hp = [biquad('highpass'), biquad('highpass')];
    this.deEss = this.node(ctx.createDynamicsCompressor());
    this.deEss.attack.value = 0.001;
    this.deEss.release.value = 0.06;
    this.deEss.knee.value = 3;
    this.deEssComp = this.node(ctx.createGain());
    this.brightness = biquad('peaking', 1.1);
    this.comp = this.node(ctx.createDynamicsCompressor());
    this.compComp = this.node(ctx.createGain());
    this.makeup = this.node(ctx.createGain());

    const sum = this.node(ctx.createGain());
    this.input.connect(this.hpf);
    this.hpf.connect(this.lp[0]).connect(this.lp[1]).connect(this.node(createNeutralCompressor(ctx))).connect(sum);
    this.hpf.connect(this.hp[0]).connect(this.hp[1]).connect(this.deEss).connect(this.deEssComp).connect(sum);
    sum.connect(this.brightness).connect(this.comp).connect(this.compComp).connect(this.makeup).connect(this.wetPath);
    this.delayBypassPath([createNeutralCompressor(ctx), createNeutralCompressor(ctx)]);

    this.applyParams(params);
  }

  /** Current gain reduction of the vocal compressor (dB, ≤ 0). Real-time contexts only. */
  get reductionDb(): number {
    return this.comp.reduction;
  }

  get deEssReductionDb(): number {
    return this.deEss.reduction;
  }

  applyParams(p: DynamicsParams): void {
    this.setBypass(!p.enabled);
    this.set(this.hpf.frequency, p.hpfHz);
    for (const f of [...this.lp, ...this.hp]) this.set(f.frequency, p.deEsserHz);

    const deThr = p.deEsserEnabled ? p.deEsserThresholdDb : 0;
    const deRatio = p.deEsserEnabled ? 8 : 1;
    this.set(this.deEss.threshold, deThr);
    this.set(this.deEss.ratio, deRatio);
    this.set(this.deEssComp.gain, dbToGain(-compressorAutoMakeupDb(deThr, deRatio)));

    this.set(this.brightness.frequency, p.deEsserHz * 1.1);
    this.set(this.brightness.gain, p.deEsserEnabled ? p.brightnessCutDb : 0);

    this.set(this.comp.threshold, p.compThresholdDb);
    this.set(this.comp.ratio, p.compRatio);
    this.set(this.comp.knee, p.compKneeDb);
    this.set(this.comp.attack, p.compAttackMs / 1000);
    this.set(this.comp.release, p.compReleaseMs / 1000);
    this.set(this.compComp.gain, dbToGain(-compressorAutoMakeupDb(p.compThresholdDb, p.compRatio)));
    this.set(this.makeup.gain, dbToGain(p.makeupDb));
  }
}
