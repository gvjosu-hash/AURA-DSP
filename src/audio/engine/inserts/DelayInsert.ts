import { DELAY_DIVISIONS, type DelayParams } from '../../../types/audio';
import { BaseInsert } from './BaseInsert';

export const MAX_DELAY_SEC = 3;

/** Delay time in seconds for the given params and tempo. */
export function delayTimeSec(p: DelayParams, bpm: number): number {
  const t = p.sync ? (60 / Math.max(20, bpm)) * DELAY_DIVISIONS[p.division] : p.timeMs / 1000;
  return Math.min(MAX_DELAY_SEC, Math.max(0.001, t));
}

/**
 * Filtered feedback delay with a Haas-widened stereo return:
 *
 *  in ─┬─► dry ───────────────────────────────────────────────┐
 *      └─► delay ─► LPF ─► HPF ─┬─► feedback ─► (delay)        ├─► out
 *                               └─► wet ─► [L | R + 14 ms] ───┘
 *
 * The low-pass sits INSIDE the loop, so each repeat gets darker and stays out of the way of the lead vocal.
 */
export class DelayInsert extends BaseInsert<DelayParams & { bpm: number }> {
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly delay: DelayNode;
  private readonly lpf: BiquadFilterNode;
  private readonly hpf: BiquadFilterNode;
  private readonly fb: GainNode;

  constructor(ctx: BaseAudioContext, params: DelayParams & { bpm: number }) {
    super(ctx, 'delay');
    this.dry = this.node(ctx.createGain());
    this.wet = this.node(ctx.createGain());
    this.delay = this.node(ctx.createDelay(MAX_DELAY_SEC));
    this.lpf = this.node(ctx.createBiquadFilter());
    this.lpf.type = 'lowpass';
    this.lpf.Q.value = 0.5;
    this.hpf = this.node(ctx.createBiquadFilter());
    this.hpf.type = 'highpass';
    this.hpf.frequency.value = 160;
    this.hpf.Q.value = 0.5;
    this.fb = this.node(ctx.createGain());

    const haas = this.node(ctx.createDelay(0.05));
    haas.delayTime.value = 0.014;
    const merger = this.node(ctx.createChannelMerger(2));

    this.input.connect(this.dry).connect(this.wetPath);
    this.input.connect(this.delay).connect(this.lpf).connect(this.hpf);
    this.hpf.connect(this.fb).connect(this.delay);
    this.hpf.connect(this.wet);
    this.wet.connect(merger, 0, 0);
    this.wet.connect(haas).connect(merger, 0, 1);
    merger.connect(this.wetPath);

    this.applyParams(params);
  }

  applyParams(p: DelayParams & { bpm: number }): void {
    this.setBypass(!p.enabled);
    this.set(this.delay.delayTime, delayTimeSec(p, p.bpm), 0.05);
    this.set(this.fb.gain, Math.min(0.92, Math.max(0, p.feedback)));
    this.set(this.lpf.frequency, p.filterHz);
    const mix = Math.min(1, Math.max(0, p.mix));
    this.set(this.dry.gain, Math.cos((mix * Math.PI) / 2));
    this.set(this.wet.gain, Math.sin((mix * Math.PI) / 2));
  }
}
