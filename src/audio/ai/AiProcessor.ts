/**
 * Main-thread façade over the AI workers. Each job runs in its own short-lived worker (terminated when done
 * or cancelled) so no model memory lingers after processing.
 */
import DenoiseWorker from './denoise.worker.ts?worker';
import SeparateWorker from './separate.worker.ts?worker';
import type { AiWorkerOut, DenoiseJob, SeparateJob } from './aiProtocol';
import { MODELS, readModelFile } from './modelStore';

export interface AiRun<T> {
  promise: Promise<T>;
  cancel(): void;
}

function channelsOf(buffer: AudioBuffer, max: number): Float32Array[] {
  const out: Float32Array[] = [];
  for (let c = 0; c < Math.min(max, buffer.numberOfChannels); c++) out.push(buffer.getChannelData(c).slice());
  return out;
}

function toBuffer(channels: Float32Array[], like: AudioBuffer): AudioBuffer {
  const buf = new AudioBuffer({ numberOfChannels: channels.length, length: like.length, sampleRate: like.sampleRate });
  channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return buf;
}

function run<J extends DenoiseJob | SeparateJob>(
  make: () => Worker,
  buildJob: () => Promise<{ job: J; transfer: Transferable[] }>,
  like: AudioBuffer,
  onProgress: (p: number, note?: string) => void,
): AiRun<{ buffer: AudioBuffer; backend?: string }> {
  let worker: Worker | null = null;
  let cancelled = false;
  let rejectFn: (e: Error) => void = () => undefined;
  const promise = new Promise<{ buffer: AudioBuffer; backend?: string }>((resolve, reject) => {
    rejectFn = reject;
    void buildJob()
      .then(({ job, transfer }) => {
        if (cancelled) return;
        worker = make();
        worker.onmessage = (e: MessageEvent<AiWorkerOut>) => {
          const m = e.data;
          if (m.type === 'progress') onProgress(m.value, m.note);
          else if (m.type === 'done') {
            worker?.terminate();
            worker = null;
            resolve({ buffer: toBuffer(m.channels, like), backend: m.backend });
          } else {
            worker?.terminate();
            worker = null;
            reject(new Error(m.message));
          }
        };
        worker.onerror = (ev) => {
          worker?.terminate();
          worker = null;
          reject(new Error(ev.message || 'Error en el proceso de IA'));
        };
        worker.postMessage(job, transfer);
      })
      .catch(reject);
  });
  return {
    promise,
    cancel() {
      cancelled = true;
      worker?.terminate();
      worker = null;
      rejectFn(new DOMException('Cancelado', 'AbortError'));
    },
  };
}

/** DeepFilterNet3 speech enhancement of a whole clip (output sample-aligned, same length/rate). */
export function denoiseWithAi(buffer: AudioBuffer, onProgress: (p: number) => void): AiRun<{ buffer: AudioBuffer }> {
  return run<DenoiseJob>(
    () => new DenoiseWorker(),
    async () => {
      const [wasm, model] = await Promise.all(MODELS.denoise.files.map((f) => readModelFile(f.url)));
      const channels = channelsOf(buffer, 2);
      return {
        job: { type: 'denoise', wasm, model, channels, sampleRate: buffer.sampleRate, attenLimDb: 100 },
        transfer: [wasm, model, ...channels.map((c) => c.buffer)],
      };
    },
    buffer,
    (p) => onProgress(p),
  );
}

/** HT-Demucs vocal isolation (returns the vocals stem, stereo, same length/rate). */
export function separateVoice(
  buffer: AudioBuffer,
  onProgress: (p: number, backend?: string) => void,
): AiRun<{ buffer: AudioBuffer; backend?: string }> {
  return run<SeparateJob>(
    () => new SeparateWorker(),
    async () => {
      const [model, ortWasm] = await Promise.all(MODELS.separate.files.map((f) => readModelFile(f.url)));
      const channels = channelsOf(buffer, 2);
      const threads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
      return {
        job: { type: 'separate', model, ortWasm, channels, sampleRate: buffer.sampleRate, threads },
        transfer: [model, ortWasm, ...channels.map((c) => c.buffer)],
      };
    },
    buffer,
    onProgress,
  );
}
