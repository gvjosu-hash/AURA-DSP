declare module 'demucs-web' {
  type Stem = { left: Float32Array; right: Float32Array };
  export class DemucsProcessor {
    constructor(opts: {
      ort: unknown;
      onProgress?: (p: { progress: number; currentSegment: number; totalSegments: number }) => void;
      onLog?: (phase: string, msg: string) => void;
      sessionOptions?: Record<string, unknown>;
    });
    loadModel(model: ArrayBuffer | string): Promise<unknown>;
    separate(left: Float32Array, right: Float32Array): Promise<{ drums: Stem; bass: Stem; other: Stem; vocals: Stem }>;
  }
}
