/**
 * DeepFilterNet3 speech enhancement worker. Runs the whole clip (48 kHz) frame by frame, compensates the
 * model's algorithmic delay so the output is sample-aligned with the input, and reports progress.
 */
import type { AiWorkerOut, DenoiseJob } from './aiProtocol';
import { DF_DELAY_SAMPLES, DF_SAMPLE_RATE, loadDeepFilter } from './dfGlue';
import { resample, resampleTo } from './resample';

type Scope = { postMessage(msg: AiWorkerOut, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent<DenoiseJob>) => void) | null };
const scope = self as unknown as Scope;

/** libDF wants the gzip archive; if a server transparently decoded it, compress it again. */
async function ensureGzip(bytes: Uint8Array): Promise<Uint8Array> {
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return bytes;
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

scope.onmessage = async (e) => {
  const job = e.data;
  try {
    const df = await loadDeepFilter(job.wasm);
    const model = await ensureGzip(new Uint8Array(job.model));
    const total = job.channels.reduce((n, c) => n + Math.round((c.length * DF_SAMPLE_RATE) / job.sampleRate), 0);
    let done = 0;
    let lastPost = 0;
    const out: Float32Array[] = [];
    for (const src of job.channels) {
      const x = resample(src, job.sampleRate, DF_SAMPLE_RATE);
      const st = df.create(model, job.attenLimDb);
      const H = df.frameLength(st);
      // Pad: one extra delay worth of zeros flushes the tail out of the model.
      const padded = new Float32Array(Math.ceil((x.length + DF_DELAY_SAMPLES) / H) * H);
      padded.set(x);
      const y = new Float32Array(x.length);
      for (let i = 0; i < padded.length; i += H) {
        const frame = df.process(st, padded.subarray(i, i + H));
        // Output hop i corresponds to input position i - delay.
        for (let k = 0; k < H; k++) {
          const p = i + k - DF_DELAY_SAMPLES;
          if (p >= 0 && p < y.length) y[p] = frame[k];
        }
        done += H;
        const prog = Math.min(1, done / total);
        if (prog - lastPost > 0.01) {
          lastPost = prog;
          scope.postMessage({ type: 'progress', value: prog });
        }
      }
      df.free(st);
      out.push(resampleTo(y, DF_SAMPLE_RATE, job.sampleRate, src.length));
    }
    scope.postMessage({ type: 'done', channels: out }, out.map((c) => c.buffer));
  } catch (err) {
    scope.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
