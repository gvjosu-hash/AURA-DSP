/**
 * AURA DSP — DenoiseWorklet (background-noise reduction)
 *
 * STFT spectral noise suppressor running on the audio thread:
 *
 *   analysis  : 1024-pt sqrt-Hann frames, hop 256 (75 % overlap)
 *   noise PSD : learned profile from the take's pauses (TimbreAnalyzer) re-mapped by frequency,
 *               or — when the take has no pauses — minimum-statistics tracking (adapts in ~1.5 s)
 *   gain      : Ephraim-Malah "decision-directed" a-priori SNR + Wiener rule (low musical noise),
 *               3-tap frequency smoothing, floor = −Reduction dB, over-subtraction = Sensitivity
 *   synthesis : sqrt-Hann overlap-add
 *
 * Fixed latency DENOISE_LATENCY_SAMPLES for wet AND dry (bypass happens inside), so the track latency
 * never changes and the offline export can trim it exactly. Mono in → mono out.
 */
import { FFT } from '../analysis/fft';
import {
  DENOISE_FFT_SIZE as N,
  DENOISE_HOP as HOP,
  DENOISE_LATENCY_SAMPLES as LATENCY,
  DENOISE_PROCESSOR_NAME,
  type DenoiseMessage,
  type DenoiseProcessorOptions,
  type DenoiseSettings,
} from './denoiseProtocol';
import type { NoiseProfile } from '../../types/audio';

declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(
  name: string,
  ctor: new (options: { processorOptions?: DenoiseProcessorOptions }) => AudioWorkletProcessor,
): void;

const RING = 8192;
const MASK = RING - 1;
const BINS = N / 2 + 1;
const DD_ALPHA = 0.98;
const MIN_BIAS = 1.6; // minimum-statistics bias compensation

class DenoiseProcessor extends AudioWorkletProcessor {
  private settings: DenoiseSettings;
  private readonly report: boolean;
  private alive = true;

  private readonly inBuf = new Float32Array(RING);
  private readonly outAcc = new Float32Array(RING);
  private inPos = 0;
  private nextFrameEnd = N;

  private readonly fft = new FFT(N);
  private readonly re = new Float64Array(N);
  private readonly im = new Float64Array(N);
  private readonly win = new Float64Array(N);
  private readonly sumW2: number;

  // Per-bin state
  private readonly profileLambda = new Float64Array(BINS);
  private hasProfile = false;
  private readonly smoothP = new Float64Array(BINS);
  private readonly minCur = new Float64Array(BINS).fill(Infinity);
  private readonly minPrev = new Float64Array(BINS).fill(Infinity);
  private minFrames = 0;
  private readonly minWindow: number;
  private readonly prevGain = new Float64Array(BINS).fill(1);
  private readonly prevGamma = new Float64Array(BINS).fill(1);
  private readonly gain = new Float64Array(BINS);
  private readonly gainSm = new Float64Array(BINS);

  private wetGain: number;
  private redAcc = 0;
  private redCount = 0;
  private lastReport = 0;

  constructor(options: { processorOptions?: DenoiseProcessorOptions }) {
    super(options);
    const o = options.processorOptions;
    this.settings = o?.settings ?? { enabled: true, reductionDb: 12, sensitivity: 0.5 };
    this.report = o?.report ?? false;
    this.wetGain = this.settings.enabled ? 1 : 0;
    let s2 = 0;
    for (let i = 0; i < N; i++) {
      const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N); // periodic → exact COLA
      this.win[i] = Math.sqrt(hann);
      s2 += hann;
    }
    this.sumW2 = s2;
    this.minWindow = Math.max(20, Math.round((0.75 * sampleRate) / HOP));
    if (o?.profile) this.setProfile(o.profile);

    this.port.onmessage = (e: MessageEvent<DenoiseMessage>) => {
      const m = e.data;
      if (m.type === 'settings') this.settings = { ...this.settings, ...m.settings };
      else if (m.type === 'profile') this.setProfile(m.profile);
      else if (m.type === 'reset') this.reset();
      else if (m.type === 'dispose') {
        this.alive = false;
        this.port.onmessage = null;
        this.port.close();
      }
    };
  }

  /** Re-map a learned PSD (any FFT size / rate) onto this processor's bins by frequency. */
  private setProfile(p: NoiseProfile | null): void {
    if (!p || !p.psd || p.psd.length < 2) {
      this.hasProfile = false;
      return;
    }
    const last = p.psd.length - 1;
    for (let k = 0; k < BINS; k++) {
      const f = (k * sampleRate) / N;
      const j = Math.min(last, (f * p.fftSize) / p.sampleRate);
      const j0 = Math.floor(j);
      const j1 = Math.min(last, j0 + 1);
      const t = j - j0;
      const psd = p.psd[j0] * (1 - t) + p.psd[j1] * t;
      this.profileLambda[k] = Math.max(1e-14, psd * this.sumW2);
    }
    this.hasProfile = true;
  }

  private reset(): void {
    this.inBuf.fill(0);
    this.outAcc.fill(0);
    this.prevGain.fill(1);
    this.prevGamma.fill(1);
    this.minCur.fill(Infinity);
    this.minPrev.fill(Infinity);
    this.smoothP.fill(0);
    this.minFrames = 0;
  }

  private processFrame(end: number): void {
    const start = end - N;
    const re = this.re;
    const im = this.im;
    for (let i = 0; i < N; i++) {
      re[i] = this.inBuf[(start + i) & MASK] * this.win[i];
      im[i] = 0;
    }
    this.fft.transform(re, im);

    const s = this.settings;
    const overSub = 1 + 3 * Math.min(1, Math.max(0, s.sensitivity));
    const floor = Math.pow(10, -Math.max(0, s.reductionDb) / 20);

    // Minimum-statistics window rotation.
    this.minFrames++;
    const rotate = this.minFrames >= this.minWindow;
    if (rotate) this.minFrames = 0;

    let eIn = 0;
    let eOut = 0;
    for (let k = 0; k < BINS; k++) {
      const P = re[k] * re[k] + im[k] * im[k];

      // Adaptive noise tracker (always running so it is ready if the profile is cleared).
      const sp = (this.smoothP[k] = this.smoothP[k] === 0 ? P : 0.8 * this.smoothP[k] + 0.2 * P);
      if (sp < this.minCur[k]) this.minCur[k] = sp;
      const tracked = Math.min(this.minCur[k], this.minPrev[k]) * MIN_BIAS;
      if (rotate) {
        this.minPrev[k] = this.minCur[k];
        this.minCur[k] = sp;
      }

      const lambda = (this.hasProfile ? this.profileLambda[k] : Number.isFinite(tracked) ? tracked : P) * overSub;
      const gamma = P / Math.max(lambda, 1e-20);
      const xi = DD_ALPHA * this.prevGain[k] * this.prevGain[k] * this.prevGamma[k] + (1 - DD_ALPHA) * Math.max(gamma - 1, 0);
      this.gain[k] = xi / (1 + xi);
      this.prevGamma[k] = Math.min(gamma, 1e6);
    }
    // Frequency smoothing + floor.
    for (let k = 0; k < BINS; k++) {
      const a = this.gain[k > 0 ? k - 1 : k];
      const b = this.gain[k];
      const c = this.gain[k < BINS - 1 ? k + 1 : k];
      const g = Math.max(floor, 0.25 * a + 0.5 * b + 0.25 * c);
      this.gainSm[k] = g;
      this.prevGain[k] = g;
      const P = re[k] * re[k] + im[k] * im[k];
      eIn += P;
      eOut += P * g * g;
    }
    this.redAcc += eIn > 1e-12 ? 10 * Math.log10(Math.max(1e-12, eOut) / eIn) : 0;
    this.redCount++;

    // Apply gains (Hermitian symmetric) and inverse FFT via conjugation.
    for (let k = 0; k < N; k++) {
      const bin = k <= N / 2 ? k : N - k;
      const g = this.gainSm[bin];
      re[k] *= g;
      im[k] = -im[k] * g;
    }
    this.fft.transform(re, im);
    const norm = 0.5 / N; // 1/N for the IFFT, 0.5 for Hann² OLA at 75 % overlap
    for (let i = 0; i < N; i++) this.outAcc[(start + i) & MASK] += re[i] * norm * this.win[i];
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    const out = output && output[0];
    if (!out) return true;
    const n = out.length;

    if (input && input.length > 0) {
      const ch = input.length;
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let c = 0; c < ch; c++) v += input[c][i];
        this.inBuf[(this.inPos + i) & MASK] = ch > 1 ? v / ch : v;
      }
    } else {
      for (let i = 0; i < n; i++) this.inBuf[(this.inPos + i) & MASK] = 0;
    }
    this.inPos += n;

    const targetWet = this.settings.enabled ? 1 : 0;
    const running = targetWet > 0 || this.wetGain > 0;
    while (this.nextFrameEnd <= this.inPos) {
      if (running) this.processFrame(this.nextFrameEnd);
      this.nextFrameEnd += HOP;
    }

    const outStart = this.inPos - n - LATENCY;
    const step = 1 / (0.02 * sampleRate);
    for (let i = 0; i < n; i++) {
      const p = outStart + i;
      const idx = p & MASK;
      const dry = p >= 0 ? this.inBuf[idx] : 0;
      const wet = this.outAcc[idx];
      this.outAcc[idx] = 0;
      if (this.wetGain < targetWet) this.wetGain = Math.min(targetWet, this.wetGain + step);
      else if (this.wetGain > targetWet) this.wetGain = Math.max(targetWet, this.wetGain - step);
      out[i] = dry + (wet - dry) * this.wetGain;
    }
    for (let c = 1; c < output.length; c++) output[c].set(out);

    if (this.report && currentTime - this.lastReport > 0.1) {
      this.lastReport = currentTime;
      const red = this.redCount > 0 && running ? this.redAcc / this.redCount : 0;
      this.redAcc = 0;
      this.redCount = 0;
      this.port.postMessage({ reductionDb: red, learned: this.hasProfile });
    }
    return true;
  }
}

registerProcessor(DENOISE_PROCESSOR_NAME, DenoiseProcessor);
