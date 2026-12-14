import type { DSPInsert } from './inserts/BaseInsert';

/**
 * Ordered, re-wireable chain of inserts between a fixed input and output node.
 *
 *   input ─► insert[0] ─► insert[1] ─► … ─► output
 *
 * Re-ordering, adding or removing inserts only re-patches the edges; the inserts keep their state.
 * Phase 2 (multi-track DAW) re-uses this as the insert rack of every track and bus.
 */
export class DSPChain {
  readonly input: GainNode;
  readonly output: GainNode;
  private inserts: DSPInsert[] = [];
  private disposed = false;

  constructor(readonly ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.rewire();
  }

  get list(): readonly DSPInsert[] {
    return this.inserts;
  }

  get<T extends DSPInsert>(id: string): T | undefined {
    return this.inserts.find((i) => i.id === id) as T | undefined;
  }

  add(insert: DSPInsert, index = this.inserts.length): void {
    this.inserts.splice(index, 0, insert);
    this.rewire();
  }

  /** Remove and dispose an insert. */
  remove(id: string): void {
    const idx = this.inserts.findIndex((i) => i.id === id);
    if (idx < 0) return;
    const [ins] = this.inserts.splice(idx, 1);
    this.rewire();
    ins.dispose();
  }

  reorder(ids: string[]): void {
    const byId = new Map(this.inserts.map((i) => [i.id, i]));
    const next = ids.map((id) => byId.get(id)).filter((i): i is DSPInsert => !!i);
    for (const i of this.inserts) if (!next.includes(i)) next.push(i);
    this.inserts = next;
    this.rewire();
  }

  private rewire(): void {
    // Only the chain's own edges are torn down; inner insert graphs are untouched.
    this.input.disconnect();
    for (const ins of this.inserts) ins.output.disconnect();
    let prev: AudioNode = this.input;
    for (const ins of this.inserts) {
      prev.connect(ins.input);
      prev = ins.output;
    }
    prev.connect(this.output);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const ins of this.inserts) ins.dispose();
    this.inserts = [];
    this.input.disconnect();
    this.output.disconnect();
  }
}
