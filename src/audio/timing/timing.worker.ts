/**
 * Timing worker (Poeta mode): detects phrases on the guide voice, plans the time map + WSOLA grains, and
 * renders every requested buffer through the same plan so they stay sample-aligned.
 */
import type { TimingParams, TimingResult } from '../../types/audio';
import { detectPhrases, isIdentity, planGrains, planMap, renderGrains } from './timeline';

export interface TimingJob {
  id: number;
  sampleRate: number;
  /** Mono guide (the voice the chain processes): phrases and grain alignment are computed on it. */
  guide: Float32Array;
  /** Buffers to render, each as a list of channels. */
  buffers: Float32Array[][];
  params: TimingParams;
  bpm: number;
}

export type TimingOut =
  | { id: number; type: 'done'; identity: boolean; result: TimingResult; buffers: Float32Array[][] }
  | { id: number; type: 'error'; message: string };

type Scope = { postMessage(msg: TimingOut, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<TimingJob>) => void) | null };
const scope = self as unknown as Scope;

scope.onmessage = (e) => {
  const job = e.data;
  try {
    const sr = job.sampleRate;
    const dur = job.guide.length / sr;
    const { pieces, result } = planMap(detectPhrases(job.guide, sr), dur, job.params, job.bpm);
    if (isIdentity(pieces, dur)) {
      scope.postMessage({ id: job.id, type: 'done', identity: true, result, buffers: [] });
      return;
    }
    const plan = planGrains(job.guide, sr, pieces);
    const buffers = job.buffers.map((chs) => chs.map((c) => renderGrains(c, plan)));
    scope.postMessage(
      { id: job.id, type: 'done', identity: false, result, buffers },
      buffers.flat().map((c) => c.buffer),
    );
  } catch (err) {
    scope.postMessage({ id: job.id, type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
