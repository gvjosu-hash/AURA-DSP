/**
 * YIN fundamental-frequency estimator (de Cheveigné & Kawahara, 2002).
 *
 * Dependency-free and allocation-free after construction so that the exact same code runs in:
 *  - the AudioWorklet (real-time pitch correction, src/audio/worklets),
 *  - the analysis Web Worker (TimbreAnalyzer).
 */

export interface YinResult {
  /** Fractional period in samples (0 when unvoiced). */
  period: number;
  /** 1 − CMND minimum, 0..1 (higher = more periodic). */
  confidence: number;
}

export class YinDetector {
  readonly windowSize: number;
  readonly maxTau: number;
  private readonly diff: Float32Array;
  private readonly cmnd: Float32Array;
  private readonly result: YinResult = { period: 0, confidence: 0 };

  /**
   * @param windowSize integration window W (samples)
   * @param maxTau     longest period searched (samples). The input slice must hold W + maxTau samples.
   */
  constructor(windowSize: number, maxTau: number) {
    this.windowSize = windowSize;
    this.maxTau = maxTau;
    this.diff = new Float32Array(maxTau + 2);
    this.cmnd = new Float32Array(maxTau + 2);
  }

  /**
   * Detect the period of `buf[start … start + W + maxTau)`.
   * The returned object is reused between calls — copy the fields if you need to keep them.
   */
  detect(buf: Float32Array, start: number, minTau: number, threshold = 0.12): YinResult {
    const W = this.windowSize;
    const maxTau = this.maxTau;
    const diff = this.diff;
    const cmnd = this.cmnd;

    // 1. Difference function d(τ).
    for (let tau = 1; tau <= maxTau; tau++) {
      let sum = 0;
      const o = start + tau;
      for (let j = 0; j < W; j++) {
        const d = buf[start + j] - buf[o + j];
        sum += d * d;
      }
      diff[tau] = sum;
    }

    // 2. Cumulative mean normalised difference d'(τ).
    cmnd[0] = 1;
    let running = 0;
    for (let tau = 1; tau <= maxTau; tau++) {
      running += diff[tau];
      cmnd[tau] = running > 0 ? (diff[tau] * tau) / running : 1;
    }

    // 3. Absolute threshold: first dip below threshold, then descend to its local minimum.
    let best = -1;
    for (let tau = Math.max(2, minTau); tau < maxTau; tau++) {
      if (cmnd[tau] < threshold) {
        while (tau + 1 < maxTau && cmnd[tau + 1] < cmnd[tau]) tau++;
        best = tau;
        break;
      }
    }
    // 4. Fallback: global minimum, accepted only if reasonably periodic.
    if (best < 0) {
      let minVal = Infinity;
      for (let tau = Math.max(2, minTau); tau < maxTau; tau++) {
        if (cmnd[tau] < minVal) {
          minVal = cmnd[tau];
          best = tau;
        }
      }
      if (minVal > 0.3) {
        this.result.period = 0;
        this.result.confidence = Math.max(0, 1 - minVal);
        return this.result;
      }
    }

    // 5. Parabolic interpolation for sub-sample precision.
    let period = best;
    if (best > 1 && best < maxTau) {
      const a = cmnd[best - 1];
      const b = cmnd[best];
      const c = cmnd[best + 1];
      const denom = a - 2 * b + c;
      if (Math.abs(denom) > 1e-12) period = best + (0.5 * (a - c)) / denom;
    }
    this.result.period = period;
    this.result.confidence = Math.max(0, Math.min(1, 1 - cmnd[best]));
    return this.result;
  }
}

/**
 * Boxcar-averaging decimator (cheap anti-alias for pitch tracking only).
 * Writes `count` samples into `dst` from `src` starting at `srcStart`.
 */
export function decimate(
  src: Float32Array,
  srcStart: number,
  factor: number,
  dst: Float32Array,
  count: number,
): void {
  const inv = 1 / factor;
  for (let i = 0; i < count; i++) {
    let s = 0;
    const base = srcStart + i * factor;
    for (let k = 0; k < factor; k++) s += src[base + k];
    dst[i] = s * inv;
  }
}
