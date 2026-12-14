/**
 * Offline windowed-sinc resampler (Blackman window, table-driven), zero-phase: the output is time-aligned
 * with the input, so a round trip (44.1 → 48 → 44.1 kHz) adds no delay. Dependency-free (runs in workers).
 */
const HALF_TAPS = 24;
const PHASES = 512; // kernel table resolution per input sample

function kernelTable(half: number, fc: number): Float32Array {
  const n = 2 * half * PHASES + 1;
  const t = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const d = i / PHASES - half;
    const u = d / half;
    const w = 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u);
    const a = d === 0 ? fc : Math.sin(Math.PI * fc * d) / (Math.PI * d);
    t[i] = a * w;
  }
  return t;
}

export function resample(x: Float32Array, srIn: number, srOut: number): Float32Array {
  if (srIn === srOut) return x.slice();
  const ratio = srOut / srIn;
  const outLen = Math.round(x.length * ratio);
  const y = new Float32Array(outLen);
  const fc = 0.97 * Math.min(1, ratio); // cut-off just below the lower Nyquist
  const half = Math.ceil(HALF_TAPS / Math.min(1, ratio));
  const table = kernelTable(half, fc);
  const last = x.length - 1;
  for (let n = 0; n < outLen; n++) {
    const t = n / ratio;
    const i0 = Math.floor(t);
    let acc = 0;
    let wsum = 0;
    for (let k = i0 - half + 1; k <= i0 + half; k++) {
      // d = t - k ∈ (−half, half]
      const pos = (t - k + half) * PHASES;
      const j = pos | 0;
      const h = table[j] + (table[j + 1] - table[j]) * (pos - j);
      wsum += h;
      if (k >= 0 && k <= last) acc += x[k] * h;
    }
    y[n] = acc / wsum;
  }
  return y;
}

/** Resample and force an exact output length (pad / truncate). */
export function resampleTo(x: Float32Array, srIn: number, srOut: number, length: number): Float32Array {
  const y = resample(x, srIn, srOut);
  if (y.length === length) return y;
  const z = new Float32Array(length);
  z.set(y.subarray(0, Math.min(length, y.length)));
  return z;
}
