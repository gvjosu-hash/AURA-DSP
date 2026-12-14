import { disconnectAll, setParam } from '../paramUtils';

/**
 * Contract every insert in a DSPChain fulfils. Inserts are context-agnostic: the very same class runs in
 * the real-time AudioContext and in the OfflineAudioContext used for export.
 */
export interface DSPInsert<P = unknown> {
  readonly id: string;
  readonly input: AudioNode;
  readonly output: AudioNode;
  readonly bypassed: boolean;
  setBypass(bypassed: boolean): void;
  applyParams(params: P): void;
  dispose(): void;
}

/**
 * Base class with a click-free bypass:
 *
 *   input ──► [processing graph] ──► wetPath ──┐
 *     └────────────► thru (bypass) ────────────┴──► output
 *
 * All nodes created through `node()` are tracked and disconnected on dispose() so a disposed insert
 * leaves no references in the audio graph (no leaks when tracks are rebuilt).
 */
export abstract class BaseInsert<P> implements DSPInsert<P> {
  readonly input: GainNode;
  readonly output: GainNode;
  protected readonly wetPath: GainNode;
  private readonly thru: GainNode;
  private readonly owned: AudioNode[] = [];
  private _bypassed = false;
  protected disposed = false;

  protected constructor(
    protected readonly ctx: BaseAudioContext,
    readonly id: string,
  ) {
    this.input = this.node(ctx.createGain());
    this.output = this.node(ctx.createGain());
    this.wetPath = this.node(ctx.createGain());
    this.thru = this.node(ctx.createGain());
    this.thru.gain.value = 0;
    this.input.connect(this.thru).connect(this.output);
    this.wetPath.connect(this.output);
  }

  get bypassed(): boolean {
    return this._bypassed;
  }

  /**
   * Route the bypass path through `nodes` (e.g. neutral compressors) so bypassing an insert never
   * changes its latency.
   */
  protected delayBypassPath(nodes: AudioNode[]): void {
    if (!nodes.length) return;
    this.input.disconnect(this.thru);
    let prev: AudioNode = this.input;
    for (const n of nodes) {
      this.node(n);
      prev.connect(n);
      prev = n;
    }
    prev.connect(this.thru);
  }

  /** Register a node for automatic disposal. */
  protected node<T extends AudioNode>(n: T): T {
    this.owned.push(n);
    return n;
  }

  protected set(param: AudioParam, value: number, timeConstant?: number): void {
    setParam(this.ctx, param, value, timeConstant);
  }

  setBypass(bypassed: boolean): void {
    if (this._bypassed === bypassed && this.ctx.currentTime > 0) return;
    this._bypassed = bypassed;
    this.set(this.thru.gain, bypassed ? 1 : 0, 0.008);
    this.set(this.wetPath.gain, bypassed ? 0 : 1, 0.008);
  }

  abstract applyParams(params: P): void;

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    disconnectAll(this.owned);
    this.owned.length = 0;
  }
}
