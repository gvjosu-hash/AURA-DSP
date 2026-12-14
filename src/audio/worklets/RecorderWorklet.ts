/**
 * AURA DSP — RecorderWorklet
 * Captures raw microphone samples losslessly (no MediaRecorder / codec round-trip, works the same on
 * iOS Safari, Android Chrome and desktop). Posts frame-stamped chunks so the main thread can trim the
 * count-in with sample accuracy.
 */
import { RECORDER_PROCESSOR_NAME, type RecorderChunk, type RecorderCommand } from './recorderProtocol';

declare const currentFrame: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

const CHUNK = 4096;

class RecorderProcessor extends AudioWorkletProcessor {
  private buf = new Float32Array(CHUNK);
  private fill = 0;
  private chunkFrame = 0;
  private alive = true;

  constructor() {
    super();
    this.port.onmessage = (e: MessageEvent<RecorderCommand>) => {
      if (e.data.type === 'flush') {
        this.flush();
        this.port.postMessage({ type: 'flushed' } satisfies RecorderChunk);
      } else if (e.data.type === 'dispose') {
        this.alive = false;
        this.port.onmessage = null;
        this.port.close();
      }
    };
  }

  private flush(): void {
    if (this.fill === 0) return;
    const data = this.buf.slice(0, this.fill);
    this.port.postMessage({ type: 'chunk', frame: this.chunkFrame, data } satisfies RecorderChunk, [data.buffer]);
    this.fill = 0;
  }

  process(inputs: Float32Array[][]): boolean {
    if (!this.alive) return false;
    const input = inputs[0];
    const n = input && input[0] ? input[0].length : 128;
    for (let i = 0; i < n; i++) {
      if (this.fill === 0) this.chunkFrame = currentFrame + i;
      let v = 0;
      if (input && input.length) {
        for (let c = 0; c < input.length; c++) v += input[c][i];
        v /= input.length;
      }
      this.buf[this.fill++] = v;
      if (this.fill === CHUNK) {
        this.port.postMessage({ type: 'chunk', frame: this.chunkFrame, data: this.buf } satisfies RecorderChunk, [
          this.buf.buffer,
        ]);
        this.buf = new Float32Array(CHUNK);
        this.fill = 0;
      }
    }
    return true;
  }
}

registerProcessor(RECORDER_PROCESSOR_NAME, RecorderProcessor);
