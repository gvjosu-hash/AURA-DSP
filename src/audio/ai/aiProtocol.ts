/** Messages between the main thread and the AI workers (side-effect free). */

export interface DenoiseJob {
  type: 'denoise';
  wasm: ArrayBuffer;
  model: ArrayBuffer;
  /** Channels at `sampleRate` (resampled to 48 kHz and back inside the worker). */
  channels: Float32Array[];
  sampleRate: number;
  attenLimDb: number;
}

export interface SeparateJob {
  type: 'separate';
  model: ArrayBuffer;
  /** onnxruntime-web WebAssembly binary. */
  ortWasm: ArrayBuffer;
  /** Channels at `sampleRate` (resampled to 44.1 kHz and back inside the worker). */
  channels: Float32Array[];
  sampleRate: number;
  threads: number;
}

export type AiWorkerOut =
  | { type: 'progress'; value: number; note?: string }
  | { type: 'done'; channels: Float32Array[]; backend?: string }
  | { type: 'error'; message: string };
