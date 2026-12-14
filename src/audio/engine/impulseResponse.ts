/**
 * Procedural stereo impulse-response generator for the adaptive reverb.
 * No IR files are downloaded: the room is synthesised in memory from decay / damping / low-cut.
 *
 *  - sparse early reflections (first ~70 ms)
 *  - decorrelated L/R diffuse tail with exponential RT60 envelope
 *  - time-varying one-pole low-pass: highs die faster than mids (air / wall absorption)
 *  - 12 dB/oct low cut on the tail: keeps low voices from getting muddy
 *
 * Deterministic (seeded PRNG) so the real-time preview and the offline export sound identical.
 */

export interface IRSpec {
  decaySec: number;
  dampingHz: number;
  lowCutHz: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function irKey(s: IRSpec): string {
  return `${s.decaySec.toFixed(2)}|${Math.round(s.dampingHz)}|${Math.round(s.lowCutHz)}`;
}

export function generateImpulseResponse(ctx: BaseAudioContext, spec: IRSpec): AudioBuffer {
  const sr = ctx.sampleRate;
  const decay = Math.max(0.2, Math.min(8, spec.decaySec));
  const length = Math.ceil(sr * (decay * 1.15 + 0.08));
  const buffer = ctx.createBuffer(2, length, sr);
  const ln1000 = Math.log(1000); // RT60: −60 dB

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    const rand = mulberry32(0xa0a + ch * 7919 + Math.round(decay * 100));

    // ── Early reflections ──
    const erCount = 12;
    for (let i = 0; i < erCount; i++) {
      const t = 0.006 + rand() * 0.065 + (ch ? 0.0013 : 0);
      const idx = Math.floor(t * sr);
      const amp = (0.55 * (1 - i / erCount) + 0.15) * (rand() > 0.5 ? 1 : -1);
      if (idx < length) data[idx] += amp;
    }

    // ── Diffuse tail with frequency-dependent damping ──
    const startHz = Math.min(sr * 0.45, Math.max(spec.dampingHz * 2.5, 9000));
    const endHz = Math.max(800, spec.dampingHz * 0.45);
    const fadeIn = Math.floor(0.012 * sr);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / sr;
      const env = Math.exp((-ln1000 * t) / decay);
      // Cutoff glides from bright to damped across the first half of the decay, then keeps falling.
      const prog = Math.min(1, t / (decay * 0.5));
      const fc = prog < 1 ? startHz + (spec.dampingHz - startHz) * prog : spec.dampingHz + (endHz - spec.dampingHz) * Math.min(1, (t - decay * 0.5) / (decay * 0.6));
      const a = Math.exp((-2 * Math.PI * fc) / sr);
      const noise = rand() * 2 - 1;
      lp = (1 - a) * noise + a * lp;
      const fi = i < fadeIn ? i / fadeIn : 1;
      data[i] += lp * env * fi * 0.9;
    }

    // ── Low cut (2 × one-pole HP = 12 dB/oct) ──
    const hpA = Math.exp((-2 * Math.PI * spec.lowCutHz) / sr);
    for (let pass = 0; pass < 2; pass++) {
      let xPrev = 0;
      let y = 0;
      for (let i = 0; i < length; i++) {
        const x = data[i];
        y = hpA * (y + x - xPrev);
        xPrev = x;
        data[i] = y;
      }
    }

    // ── Short fade-out to avoid a truncation click ──
    const fadeOut = Math.floor(0.05 * sr);
    for (let i = 0; i < fadeOut; i++) data[length - 1 - i] *= i / fadeOut;
  }
  return buffer;
}
