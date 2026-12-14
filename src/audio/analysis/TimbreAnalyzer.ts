/**
 * TimbreAnalyzer — extracts the acoustic profile of a vocal take (F0 / tessitura, spectral brightness,
 * dynamics and key). Heavy lifting runs in a Web Worker so the UI never stalls; falls back to the main
 * thread when workers are unavailable.
 */
import type { TimbreProfile } from '../../types/audio';
import { analyzeTimbre } from './timbreCore';
import TimbreWorker from './timbre.worker.ts?worker';

function copyChannels(buffer: AudioBuffer): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) out.push(buffer.getChannelData(c).slice());
  return out;
}

interface Pending {
  resolve: (p: TimbreProfile) => void;
  reject: (e: Error) => void;
}

export class TimbreAnalyzer {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();

  private getWorker(): Worker | null {
    if (this.worker) return this.worker;
    try {
      const w = new TimbreWorker();
      w.onmessage = (e: MessageEvent<{ id: number; profile?: TimbreProfile; error?: string }>) => {
        const p = this.pending.get(e.data.id);
        if (!p) return;
        this.pending.delete(e.data.id);
        if (e.data.profile) p.resolve(e.data.profile);
        else p.reject(new Error(e.data.error ?? 'Analysis failed'));
      };
      w.onerror = (ev) => {
        for (const p of this.pending.values()) p.reject(new Error(ev.message || 'Worker error'));
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
      this.worker = w;
    } catch {
      this.worker = null;
    }
    return this.worker;
  }

  async analyze(buffer: AudioBuffer): Promise<TimbreProfile> {
    // Copies: the AudioBuffer must stay intact for playback, and copies can be transferred zero-cost.
    const channels = copyChannels(buffer);

    const worker = this.getWorker();
    if (!worker) return analyzeTimbre(channels, buffer.sampleRate);

    const id = this.nextId++;
    return new Promise<TimbreProfile>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage(
        { id, channels, sampleRate: buffer.sampleRate },
        channels.map((c) => c.buffer as ArrayBuffer),
      );
    }).catch(() => analyzeTimbre(copyChannels(buffer), buffer.sampleRate)); // transferred copies are detached
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
