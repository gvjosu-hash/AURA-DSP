import type { ReverbParams } from '../../../types/audio';
import { generateImpulseResponse, irKey } from '../impulseResponse';
import { BaseInsert } from './BaseInsert';

/**
 * Convolution reverb with a procedurally generated IR.
 *
 *  in ─┬─► dry ─────────────────────────────────────┐
 *      └─► pre-delay ─┬─► convolver A ─► gain A ─┐   ├─► out
 *                     └─► convolver B ─► gain B ─┴─► wet
 *
 * Two convolvers are ping-ponged: a new IR is loaded into the idle one and cross-faded in, so dragging
 * the Size/Damping controls never glitches. IR regeneration is debounced on real-time contexts.
 */
export class ReverbInsert extends BaseInsert<ReverbParams> {
  private readonly dry: GainNode;
  private readonly wet: GainNode;
  private readonly preDelay: DelayNode;
  private readonly conv: [ConvolverNode, ConvolverNode];
  private readonly convGain: [GainNode, GainNode];
  private active = 0;
  private currentKey = '';
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly realtime: boolean;

  constructor(ctx: BaseAudioContext, params: ReverbParams) {
    super(ctx, 'reverb');
    this.realtime = typeof OfflineAudioContext === 'undefined' || !(ctx instanceof OfflineAudioContext);
    this.dry = this.node(ctx.createGain());
    this.wet = this.node(ctx.createGain());
    this.preDelay = this.node(ctx.createDelay(0.5));
    const mk = () => {
      const c = this.node(ctx.createConvolver());
      c.normalize = true;
      return c;
    };
    this.conv = [mk(), mk()];
    this.convGain = [this.node(ctx.createGain()), this.node(ctx.createGain())];
    this.convGain[1].gain.value = 0;

    this.input.connect(this.dry).connect(this.wetPath);
    this.input.connect(this.preDelay);
    for (let i = 0; i < 2; i++) {
      this.preDelay.connect(this.conv[i]).connect(this.convGain[i]).connect(this.wet);
    }
    this.wet.connect(this.wetPath);

    this.loadIR(params, true);
    this.applyParams(params);
  }

  private loadIR(p: ReverbParams, immediate: boolean): void {
    const key = irKey(p);
    if (key === this.currentKey) return;
    this.currentKey = key;
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    const run = () => {
      this.pendingTimer = null;
      if (this.disposed) return;
      const ir = generateImpulseResponse(this.ctx, p);
      const first = this.conv[this.active].buffer === null;
      const next = first ? this.active : 1 - this.active;
      this.conv[next].buffer = ir;
      if (!first) {
        this.set(this.convGain[next].gain, 1, 0.04);
        this.set(this.convGain[this.active].gain, 0, 0.04);
        this.active = next;
      }
    };
    if (immediate || !this.realtime) run();
    else this.pendingTimer = setTimeout(run, 120);
  }

  applyParams(p: ReverbParams): void {
    this.setBypass(!p.enabled);
    this.loadIR(p, false);
    this.set(this.preDelay.delayTime, p.preDelayMs / 1000, 0.03);
    const mix = Math.min(1, Math.max(0, p.mix));
    this.set(this.dry.gain, Math.cos((mix * Math.PI) / 2));
    this.set(this.wet.gain, Math.sin((mix * Math.PI) / 2));
  }

  override dispose(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    // Drop IR references so the (large) buffers can be garbage-collected.
    for (const c of this.conv) {
      try {
        c.buffer = null;
      } catch {
        /* some engines refuse null; the node is disconnected anyway */
      }
    }
    super.dispose();
  }
}
