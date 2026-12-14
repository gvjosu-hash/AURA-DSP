/**
 * Main-thread façade over the timing worker. One persistent worker; a newer request supersedes the
 * previous one (the busy worker is replaced), so dragging a slider never queues stale work.
 */
import TimingWorker from './timing.worker.ts?worker';
import type { TimingParams, TimingResult } from '../../types/audio';
import type { TimingJob, TimingOut } from './timing.worker';

export interface TimedBuffers {
  identity: boolean;
  result: TimingResult;
  /** Rendered versions, in the order requested (empty when `identity`). */
  buffers: AudioBuffer[];
}

function mono(buffer: AudioBuffer): Float32Array {
  const n = buffer.length;
  const out = new Float32Array(n);
  const chs = buffer.numberOfChannels;
  for (let c = 0; c < chs; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / chs;
  }
  return out;
}

export class TimingProcessor {
  private worker: Worker | null = null;
  private seq = 0;
  private pending = new Map<number, { resolve: (r: TimedBuffers) => void; reject: (e: Error) => void; sr: number }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new TimingWorker();
    w.onmessage = (e: MessageEvent<TimingOut>) => {
      const m = e.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.type === 'error') return p.reject(new Error(m.message));
      const buffers = m.buffers.map((chs) => {
        const b = new AudioBuffer({ numberOfChannels: chs.length, length: chs[0].length, sampleRate: p.sr });
        chs.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
        return b;
      });
      p.resolve({ identity: m.identity, result: m.result, buffers });
    };
    w.onerror = (ev) => {
      for (const p of this.pending.values()) p.reject(new Error(ev.message || 'Error en el proceso de tiempo'));
      this.pending.clear();
      this.worker?.terminate();
      this.worker = null;
    };
    this.worker = w;
    return w;
  }

  /** Re-time `buffers` (all aligned with `guide`). Rejects with AbortError when superseded. */
  process(guide: AudioBuffer, buffers: AudioBuffer[], params: TimingParams, bpm: number): Promise<TimedBuffers> {
    const id = ++this.seq;
    if (this.pending.size) {
      // Stop the outdated job at once instead of letting the new one queue behind it.
      this.worker?.terminate();
      this.worker = null;
      for (const p of this.pending.values()) p.reject(new DOMException('Reemplazado', 'AbortError'));
      this.pending.clear();
    }
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, sr: guide.sampleRate });
      const g = mono(guide);
      const chs = buffers.map((b) => Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice()));
      const job: TimingJob = { id, sampleRate: guide.sampleRate, guide: g, buffers: chs, params, bpm };
      this.ensure().postMessage(job, [g.buffer, ...chs.flat().map((c) => c.buffer)]);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
