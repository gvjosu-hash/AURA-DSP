/**
 * AURA DSP — PitchCorrectorWorklet
 *
 * Real-time vocal pitch correction running on the audio rendering thread.
 *
 *   detection : YIN on a 2×/3×-decimated copy of the input (cheap enough for phones)
 *   mapping   : nearest allowed note of the selected key/scale with hysteresis
 *   smoothing : one-pole glide of the correction (Retune Speed, 0 ms = hard-tune), optional Humanize
 *               (slower retune on sustained notes) and Flex-Tune (only notes close to the target)
 *   creative  : optional transpose and synthetic vibrato on top of the correction (Auto-Tune insert)
 *   shifting  : streaming TD-PSOLA (pitch-synchronous overlap-add of 2-period Hann grains)
 *
 * The processor has a FIXED latency (pitchLatencySamples) (both wet and dry paths), so the offline renderer
 * can compensate it exactly. Mono in → mono out (vocal track).
 *
 * Bundled separately by Vite (`?worker&url`) and loaded with audioWorklet.addModule(); it may only import
 * dependency-free modules.
 */
import { YinDetector } from '../analysis/yin';
import {
  PITCH_MAX_F0 as MAX_F0,
  PITCH_MIN_F0 as MIN_F0,
  PITCH_PROCESSOR_NAME,
  pitchLatencySamples,
  type PitchProcessorMessage,
  type PitchProcessorOptions,
  type PitchProcessorSettings,
} from './pitchProtocol';

// ── AudioWorkletGlobalScope ambient declarations (module-local, no DOM lib pollution) ──
declare const sampleRate: number;
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor(options?: unknown);
}
declare function registerProcessor(
  name: string,
  ctor: new (options: { processorOptions?: PitchProcessorOptions }) => AudioWorkletProcessor,
): void;

const RING = 32768; // power of two, > latency + max grain (covers up to 192 kHz)
const MASK = RING - 1;
const HOP = 256; // detection hop (samples at host rate)
const UNVOICED_PERIOD = 256;

class PitchCorrectorProcessor extends AudioWorkletProcessor {
  private settings: PitchProcessorSettings;
  private readonly report: boolean;
  private alive = true;

  // Input history and overlap-add accumulators (absolute sample positions modulo RING).
  private readonly inBuf = new Float32Array(RING);
  private readonly acc = new Float32Array(RING);
  private readonly wsum = new Float32Array(RING);
  private inPos = 0; // absolute count of samples written

  // Detection
  private readonly dec: number;
  private readonly srD: number;
  private readonly yin: YinDetector;
  private readonly yinMinTau: number;
  private readonly decBuf: Float32Array;
  private readonly rawSpan: number;
  private sinceDetect = 0;
  private period = UNVOICED_PERIOD; // analysis period at host rate
  private voiced = false;
  private confidence = 0;
  private detectedMidi = 0;
  private targetMidi = 0;
  private hasTarget = false;
  private shiftSemis = 0; // smoothed correction actually applied
  private ratio = 1;
  private heldSec = 0; // how long the current target note has been held
  private vibPhase = 0;
  private extraSemis = 0; // transpose + vibrato currently applied

  // PSOLA marks
  private readonly maxPeriod: number;
  private readonly latency: number;
  private synthMark = 0;
  private anaMark = 0;
  private psolaRunning = false;

  // Clickless wet/dry crossfade (PSOLA vs. latency-matched dry)
  private wetGain = 0;

  private lastReport = 0;

  constructor(options: { processorOptions?: PitchProcessorOptions }) {
    super(options);
    const opts = options.processorOptions;
    this.settings = opts?.settings ?? { enabled: true, mask: 0xfff, retuneMs: 20, amount: 1 };
    this.report = opts?.report ?? true;
    this.wetGain = this.settings.enabled ? 1 : 0;

    this.dec = Math.max(1, Math.round(sampleRate / 16000));
    this.srD = sampleRate / this.dec;
    const maxTauD = Math.ceil(this.srD / MIN_F0);
    const winD = Math.round(this.srD * 0.02);
    this.yin = new YinDetector(winD, maxTauD);
    this.yinMinTau = Math.floor(this.srD / MAX_F0);
    this.decBuf = new Float32Array(winD + maxTauD + 2);
    this.rawSpan = (winD + maxTauD + 1) * this.dec;
    this.maxPeriod = Math.ceil(sampleRate / MIN_F0);
    this.latency = pitchLatencySamples(sampleRate);

    this.port.onmessage = (e: MessageEvent<PitchProcessorMessage>) => {
      const msg = e.data;
      if (msg.type === 'settings') this.settings = { ...this.settings, ...msg.settings };
      else if (msg.type === 'reset') this.reset();
      else if (msg.type === 'dispose') {
        this.alive = false;
        this.port.onmessage = null;
        this.port.close();
      }
    };
  }

  private reset(): void {
    this.inBuf.fill(0);
    this.acc.fill(0);
    this.wsum.fill(0);
    this.psolaRunning = false;
    this.shiftSemis = 0;
    this.voiced = false;
    this.hasTarget = false;
    this.heldSec = 0;
    this.vibPhase = 0;
    this.extraSemis = 0;
  }

  /** Nearest allowed MIDI note for a detected (fractional) MIDI value, with hysteresis. */
  private chooseTarget(midi: number): number {
    const mask = this.settings.mask & 0xfff || 0xfff;
    // Hysteresis: keep the current target while we stay within ~0.65 semitone of it.
    if (this.hasTarget && Math.abs(midi - this.targetMidi) < 0.65) {
      const pc = ((Math.round(this.targetMidi) % 12) + 12) % 12;
      if (mask & (1 << pc)) return this.targetMidi;
    }
    const base = Math.round(midi);
    let best = base;
    let bestDist = Infinity;
    for (let d = -6; d <= 6; d++) {
      const n = base + d;
      const pc = ((n % 12) + 12) % 12;
      if (!(mask & (1 << pc))) continue;
      const dist = Math.abs(n - midi);
      if (dist < bestDist) {
        bestDist = dist;
        best = n;
      }
    }
    return best;
  }

  private detect(): void {
    // Analyse the most recent rawSpan samples.
    const start = this.inPos - this.rawSpan;
    if (start < 0) return;
    // Unwrap ring into a contiguous decimated buffer.
    const need = this.decBuf.length - 1;
    const dec = this.dec;
    const inv = 1 / dec;
    for (let i = 0; i < need; i++) {
      let s = 0;
      const base = start + i * dec;
      for (let k = 0; k < dec; k++) s += this.inBuf[(base + k) & MASK];
      this.decBuf[i] = s * inv;
    }
    // Energy gate (avoid tracking noise floor).
    let e = 0;
    for (let i = 0; i < need; i++) e += this.decBuf[i] * this.decBuf[i];
    const rms = Math.sqrt(e / need);

    const r = rms > 0.003 ? this.yin.detect(this.decBuf, 0, this.yinMinTau, 0.12) : null;
    const hopSec = HOP / sampleRate;

    if (r && r.period > 0 && r.confidence > 0.7) {
      const f0 = this.srD / r.period;
      const midi = 69 + 12 * Math.log2(f0 / 440);
      this.voiced = true;
      this.confidence = r.confidence;
      this.detectedMidi = midi;
      this.period = sampleRate / f0;
      const st = this.settings;
      const prevTarget = this.hasTarget ? this.targetMidi : NaN;
      if (st.speech) {
        // Spoken voice: scale the intonation contour around the speaker's centre, never snap to notes.
        const c = st.centerMidi ?? midi;
        this.targetMidi = c + (midi - c) * (st.expression ?? 1);
      } else this.targetMidi = this.chooseTarget(midi);
      this.hasTarget = true;
      this.heldSec = this.targetMidi === prevTarget ? this.heldSec + hopSec : 0;

      let desired = (this.targetMidi - midi) * st.amount;
      // Flex-Tune: leave notes that are far from the target (slides, expressive bends) uncorrected.
      const flex = st.speech ? 0 : st.flex ?? 0;
      if (flex > 0) {
        const dev = Math.abs(this.targetMidi - midi);
        const thr = 0.5 - 0.42 * flex;
        desired *= dev <= thr ? 1 : Math.max(0, 1 - (dev - thr) / 0.12);
      }
      // Humanize: sustained notes get a progressively slower retune.
      const sustain = Math.min(1, Math.max(0, (this.heldSec - 0.08) / 0.25));
      const tau = st.retuneMs / 1000 + (st.humanize ?? 0) * 0.15 * sustain;
      const alpha = tau <= 0.0005 ? 1 : 1 - Math.exp(-hopSec / tau);
      this.shiftSemis += (desired - this.shiftSemis) * alpha;

      // Creative layer: transpose + vibrato (fades in after the note onset).
      const vibC = st.vibratoCents ?? 0;
      let vib = 0;
      if (vibC > 0) {
        this.vibPhase = (this.vibPhase + 2 * Math.PI * (st.vibratoHz ?? 5.5) * hopSec) % (2 * Math.PI);
        vib = (vibC / 100) * Math.sin(this.vibPhase) * Math.min(1, Math.max(0, (this.heldSec - 0.12) / 0.3));
      }
      this.extraSemis = (st.transpose ?? 0) + vib;
    } else {
      this.voiced = false;
      this.confidence = r ? r.confidence : 0;
      this.hasTarget = false;
      this.period = UNVOICED_PERIOD;
      this.heldSec = 0;
      // Relax correction towards zero during unvoiced segments.
      this.shiftSemis *= Math.exp(-hopSec / 0.03);
    }
    this.ratio = Math.pow(2, this.totalShift() / 12);
  }

  /** Correction (clamped to a musically sane window) + transpose/vibrato. */
  private totalShift(): number {
    const corr = Math.max(-7, Math.min(7, this.shiftSemis));
    return Math.max(-19, Math.min(19, corr + this.extraSemis));
  }

  /** Overlap-add a 2-period Hann grain centred on analysis mark `a`, placed at synthesis mark `s`. */
  private addGrain(a: number, s: number, T: number): void {
    const half = Math.max(16, Math.floor(T));
    const invHalf = Math.PI / half;
    for (let i = -half + 1; i < half; i++) {
      const w = 0.5 + 0.5 * Math.cos(i * invHalf);
      const sIdx = (s + i) & MASK;
      this.acc[sIdx] += this.inBuf[(a + i) & MASK] * w;
      this.wsum[sIdx] += w;
    }
  }

  /**
   * Pitch-synchronous marking: move a predicted analysis mark onto the waveform peak of its period, so each
   * grain is centred on one glottal pulse. Essential for large shifts (transpose / octave), where grains
   * barely overlap and an off-pulse grain would carry two pulses (no audible pitch change).
   */
  private snapMark(pred: number, T: number): number {
    const r = Math.floor(T * 0.3);
    const hi = Math.min(Math.round(pred) + r, this.inPos - Math.ceil(T) - 2);
    let best = Math.round(pred);
    let bestV = -Infinity;
    for (let i = Math.round(pred) - r; i <= hi; i++) {
      const v = this.inBuf[i & MASK];
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    }
    return best;
  }

  private runPsola(): void {
    // Grains may reach maxPeriod past their analysis mark, which itself may sit ~T/2 past the synthesis mark.
    const limit = this.inPos - Math.ceil(1.5 * this.maxPeriod) - 2;
    if (!this.psolaRunning) {
      // Start one period early so the first emitted samples already have full grain coverage.
      const start = this.inPos - this.latency - this.maxPeriod;
      this.synthMark = start;
      this.anaMark = start;
      this.psolaRunning = true;
    }
    while (this.synthMark <= limit) {
      const T = this.voiced ? this.period : UNVOICED_PERIOD;
      const ratio = this.voiced ? this.ratio : 1;
      // Pulse-aligned marks only pay off for large shifts; small corrections sound smoother without them.
      const snap = this.voiced && Math.abs(ratio - 1) > 0.09;
      // Advance analysis marks (period-spaced) to the one nearest the synthesis mark.
      while (this.anaMark + T * 0.5 < this.synthMark) this.anaMark = snap ? this.snapMark(this.anaMark + T, T) : this.anaMark + T;
      if (this.anaMark - this.synthMark > T) this.anaMark = this.synthMark;
      const a = Math.round(this.anaMark);
      const s = Math.round(this.synthMark);
      this.addGrain(a, s, T);
      this.synthMark += Math.max(8, T / ratio);
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    if (!this.alive) return false;
    const input = inputs[0];
    const output = outputs[0];
    const out = output && output[0];
    if (!out) return true;
    const n = out.length;

    // 1. Write input (mono mix-down) into the ring.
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

    // 2. Pitch detection every HOP samples.
    this.sinceDetect += n;
    if (this.sinceDetect >= HOP) {
      this.sinceDetect = 0;
      this.detect();
    }

    // 3. PSOLA synthesis (skipped entirely when fully bypassed to save CPU).
    const targetWet = this.settings.enabled && this.settings.amount > 0 ? 1 : 0;
    if (targetWet > 0 || this.wetGain > 0) this.runPsola();
    else this.psolaRunning = false;

    // 4. Output LATENCY samples behind the write head.
    const outStart = this.inPos - n - this.latency;
    const step = 1 / (0.02 * sampleRate);
    for (let i = 0; i < n; i++) {
      const p = outStart + i;
      const idx = p & MASK;
      const dry = p >= 0 ? this.inBuf[idx] : 0;
      let wet = dry;
      if (this.psolaRunning) {
        const w = this.wsum[idx];
        // Normalise only where grains overlap (upward shifts). Lowering the pitch spaces the grains further
        // apart than their windows: dividing by the small window sum there would "un-window" each grain and
        // bring back the original pulses, cancelling the shift.
        wet = this.acc[idx] / (w > 1 ? w : 1);
      }
      this.acc[idx] = 0;
      this.wsum[idx] = 0;
      if (this.wetGain < targetWet) this.wetGain = Math.min(targetWet, this.wetGain + step);
      else if (this.wetGain > targetWet) this.wetGain = Math.max(targetWet, this.wetGain - step);
      out[i] = dry + (wet - dry) * this.wetGain;
    }
    for (let c = 1; c < output.length; c++) output[c].set(out);

    // 5. Readout for the UI (~25 Hz).
    if (this.report && currentTime - this.lastReport > 0.04) {
      this.lastReport = currentTime;
      const corrected = this.voiced ? this.detectedMidi + this.totalShift() : null;
      this.port.postMessage({
        detectedMidi: this.voiced ? this.detectedMidi : null,
        targetMidi: this.voiced ? this.targetMidi + (this.settings.transpose ?? 0) : null,
        outputMidi: this.settings.enabled ? corrected : this.voiced ? this.detectedMidi : null,
        confidence: this.confidence,
      });
    }
    return true;
  }
}

registerProcessor(PITCH_PROCESSOR_NAME, PitchCorrectorProcessor);
