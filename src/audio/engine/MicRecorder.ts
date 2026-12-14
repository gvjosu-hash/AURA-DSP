/**
 * Microphone capture through the RecorderWorklet.
 * Raw processing is disabled (no AGC / noise suppression / echo cancellation): those would distort the
 * timbre analysis. The mic is released as soon as recording stops.
 */
import { RECORDER_PROCESSOR_NAME, type RecorderChunk } from '../worklets/recorderProtocol';
import { ensureWorklets } from './WorkletRegistry';

export class MicRecorder {
  private stream: MediaStream | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private node: AudioWorkletNode | null = null;
  private sink: GainNode | null = null;
  private chunks: { frame: number; data: Float32Array }[] = [];
  private startFrame = 0;
  private flushed: (() => void) | null = null;
  analyser: AnalyserNode | null = null;

  constructor(private readonly ctx: AudioContext) {}

  get active(): boolean {
    return this.stream !== null;
  }

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  /**
   * Open the mic and start capturing. Samples before `startTime` (context seconds, e.g. after a
   * count-in) are discarded.
   */
  async start(startTime: number): Promise<void> {
    if (this.stream) return;
    await ensureWorklets(this.ctx);
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
    this.chunks = [];
    this.startFrame = Math.round(startTime * this.ctx.sampleRate);
    this.source = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.node = new AudioWorkletNode(this.ctx, RECORDER_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    });
    this.node.port.onmessage = (e: MessageEvent<RecorderChunk>) => {
      if (e.data.type === 'chunk') this.chunks.push({ frame: e.data.frame, data: e.data.data });
      else if (e.data.type === 'flushed') this.flushed?.();
    };
    // A muted sink keeps the worklet pulled by the graph on every engine without audible monitoring.
    this.sink = this.ctx.createGain();
    this.sink.gain.value = 0;
    this.source.connect(this.analyser);
    this.source.connect(this.node).connect(this.sink).connect(this.ctx.destination);
  }

  /** Move the point (context seconds) from which captured samples are kept. */
  setStartTime(startTime: number): void {
    this.startFrame = Math.round(startTime * this.ctx.sampleRate);
  }

  /** Stop, release the mic and return the take (mono) — or null if nothing was captured. */
  async stop(): Promise<AudioBuffer | null> {
    if (!this.node) return null;
    const node = this.node;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 500);
      this.flushed = () => {
        clearTimeout(t);
        resolve();
      };
      node.port.postMessage({ type: 'flush' });
    });
    this.flushed = null;
    const buffer = this.assemble();
    this.release();
    return buffer;
  }

  private assemble(): AudioBuffer | null {
    let total = 0;
    for (const c of this.chunks) {
      const usable = c.frame + c.data.length - Math.max(c.frame, this.startFrame);
      if (usable > 0) total += usable;
    }
    if (total < this.ctx.sampleRate * 0.1) return null;
    const buf = this.ctx.createBuffer(1, total, this.ctx.sampleRate);
    const out = buf.getChannelData(0);
    let w = 0;
    for (const c of this.chunks) {
      const skip = Math.max(0, this.startFrame - c.frame);
      if (skip >= c.data.length) continue;
      out.set(c.data.subarray(skip), w);
      w += c.data.length - skip;
    }
    this.chunks = [];
    return buf;
  }

  /** Release mic + nodes (safe to call repeatedly). */
  release(): void {
    if (this.node) {
      this.node.port.onmessage = null;
      this.node.port.postMessage({ type: 'dispose' });
      this.node.disconnect();
    }
    this.source?.disconnect();
    this.analyser?.disconnect();
    this.sink?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.node = null;
    this.source = null;
    this.analyser = null;
    this.sink = null;
    this.stream = null;
    this.chunks = [];
  }
}
