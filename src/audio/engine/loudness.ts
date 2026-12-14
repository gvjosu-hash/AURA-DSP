/**
 * Integrated loudness (ITU-R BS.1770-4 / EBU R128: K-weighting, 400 ms blocks, absolute −70 LUFS and
 * relative −10 LU gates) and loudness normalisation with a look-ahead peak limiter. Used by the Poeta
 * export so recitations land at a consistent, platform-ready level (e.g. −16 LUFS podcasts, −14 social).
 */

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** K-weighting filter pair for any sample rate (pre-filter shelf + RLB high-pass, as in BS.1770). */
function kWeighting(sr: number): [Biquad, Biquad] {
  // Stage 1: high shelf (+4 dB above ~1.5 kHz).
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  // Stage 2: RLB high-pass (~38 Hz).
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

function filter(x: Float32Array, f: Biquad): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = f.b0 * x[i] + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Integrated loudness in LUFS (−Infinity for silence). */
export function integratedLoudness(channels: Float32Array[], sr: number): number {
  const [shelf, hp] = kWeighting(sr);
  const weighted = channels.map((c) => filter(filter(c, shelf), hp));
  const n = weighted[0].length;
  const block = Math.round(0.4 * sr);
  const step = Math.round(0.1 * sr);
  if (n < block) return -Infinity;
  // Prefix sums of the summed channel power make every block O(1).
  const cum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    let p = 0;
    for (const w of weighted) p += w[i] * w[i];
    cum[i + 1] = cum[i] + p;
  }
  const powers: number[] = [];
  for (let s = 0; s + block <= n; s += step) powers.push((cum[s + block] - cum[s]) / block);
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => p > 0 && lufs(p) > -70);
  if (!abs.length) return -Infinity;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const rel = lufs(mean(abs)) - 10;
  const gated = abs.filter((p) => lufs(p) > rel);
  return lufs(mean(gated.length ? gated : abs));
}

/**
 * Bring the audio to `targetLufs`, then keep sample peaks under `ceilingDb` with a 5 ms look-ahead limiter
 * (smooth attack ramp, 80 ms release). Returns the applied gain and the resulting loudness.
 */
export function normalizeLoudness(
  channels: Float32Array[],
  sr: number,
  targetLufs: number,
  ceilingDb = -1.5,
): { gainDb: number; lufs: number } {
  const measured = integratedLoudness(channels, sr);
  if (!Number.isFinite(measured)) return { gainDb: 0, lufs: measured };
  const original = channels.map((c) => c.slice());
  // The limiter removes some loudness on peaky material: re-aim the gain a couple of times.
  let gainDb = targetLufs - measured;
  let lufs = measured;
  for (let pass = 0; pass < 3; pass++) {
    gainDb = Math.max(-20, Math.min(30, gainDb));
    channels.forEach((c, i) => c.set(original[i]));
    applyGainLimited(channels, sr, gainDb, ceilingDb);
    lufs = integratedLoudness(channels, sr);
    if (!Number.isFinite(lufs) || Math.abs(targetLufs - lufs) < 0.3) break;
    gainDb += targetLufs - lufs;
  }
  return { gainDb, lufs };
}

function applyGainLimited(channels: Float32Array[], sr: number, gainDb: number, ceilingDb: number): void {
  const g = Math.pow(10, gainDb / 20);
  const ceil = Math.pow(10, ceilingDb / 20);
  const n = channels[0].length;
  for (const c of channels) for (let i = 0; i < n; i++) c[i] *= g;
  // Required gain per sample, then a sliding minimum over the look-ahead window.
  const L = Math.max(1, Math.round(0.005 * sr));
  const req = new Float32Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    let pk = 0;
    for (const c of channels) pk = Math.max(pk, Math.abs(c[i]));
    req[i] = pk > ceil ? ceil / pk : 1;
    if (req[i] < 1) any = true;
  }
  if (any) {
    const minAhead = new Float32Array(n);
    const dq: number[] = [];
    let head = 0;
    for (let i = n - 1; i >= 0; i--) {
      while (dq.length > head && req[dq[dq.length - 1]] >= req[i]) dq.pop();
      dq.push(i);
      while (dq[head] > i + L) head++;
      minAhead[i] = req[dq[head]];
    }
    // Release: recover towards unity no faster than the release time.
    const rel = 1 - Math.exp(-1 / (0.08 * sr));
    let env = 1;
    for (let i = 0; i < n; i++) {
      env = Math.min(minAhead[i], env + (1 - env) * rel);
      minAhead[i] = env;
    }
    // Moving average over the look-ahead: a smooth ramp that still reaches the minimum at the peak.
    let sum = 0;
    const smooth = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      sum += minAhead[i];
      if (i >= L) sum -= minAhead[i - L];
      smooth[i] = sum / Math.min(i + 1, L);
    }
    for (const c of channels) for (let i = 0; i < n; i++) c[i] *= smooth[i];
  }
}
