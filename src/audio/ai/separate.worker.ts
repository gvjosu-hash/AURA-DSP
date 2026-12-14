/**
 * Vocal isolation worker: HT-Demucs (Meta, MIT) through onnxruntime-web, WebGPU when available, otherwise
 * multi-threaded WebAssembly. Returns the "vocals" stem at the input sample rate and length.
 */
import * as ort from 'onnxruntime-web/webgpu';
import { DemucsProcessor } from 'demucs-web';
import type { AiWorkerOut, SeparateJob } from './aiProtocol';
import { resampleTo } from './resample';
// Emscripten glue served as its own file: ORT's pthreads must load it by URL (inside this bundled worker
// they would otherwise re-run this script and never start).
import ortMjsUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url';

type Scope = { postMessage(msg: AiWorkerOut, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<SeparateJob>) => void) | null };
const scope = self as unknown as Scope;
const SR = 44100;

scope.onmessage = async (e) => {
  const job = e.data;
  try {
    ort.env.wasm.wasmBinary = job.ortWasm;
    ort.env.wasm.numThreads = job.threads;
    if (job.threads > 1) ort.env.wasm.wasmPaths = { mjs: new URL(ortMjsUrl, self.location.href).href };
    const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
    const hasGpu = !!gpu && !!(await gpu.requestAdapter().catch(() => null));
    const backend = hasGpu ? 'webgpu' : 'wasm';
    scope.postMessage({ type: 'progress', value: 0, note: backend });
    const proc = new DemucsProcessor({
      ort,
      onProgress: ({ progress }) => scope.postMessage({ type: 'progress', value: progress, note: backend }),
      onLog: () => undefined,
      sessionOptions: { executionProviders: hasGpu ? ['webgpu', 'wasm'] : ['wasm'] },
    });
    await proc.loadModel(job.model);
    const n = Math.round((job.channels[0].length * SR) / job.sampleRate);
    const L = resampleTo(job.channels[0], job.sampleRate, SR, n);
    const R = job.channels[1] ? resampleTo(job.channels[1], job.sampleRate, SR, n) : L;
    const res = await proc.separate(L, R);
    const len = job.channels[0].length;
    const out = [resampleTo(res.vocals.left, SR, job.sampleRate, len), resampleTo(res.vocals.right, SR, job.sampleRate, len)];
    scope.postMessage({ type: 'done', channels: out, backend }, out.map((c) => c.buffer));
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
