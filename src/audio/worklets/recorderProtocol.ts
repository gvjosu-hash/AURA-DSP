export const RECORDER_PROCESSOR_NAME = 'aura-recorder';

export type RecorderCommand = { type: 'flush' } | { type: 'dispose' };

export type RecorderChunk =
  | { type: 'chunk'; frame: number; data: Float32Array }
  | { type: 'flushed' };
