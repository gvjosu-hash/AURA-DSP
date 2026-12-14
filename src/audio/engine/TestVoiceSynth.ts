/**
 * Synthetic test vocal ("Cargar Voz de Prueba").
 *
 * Source-filter model: band-limited additive glottal source (−6 dB/oct after lip radiation) shaped by
 * vowel formants, with vibrato, portamento, breath noise and sibilant "s" bursts. The melody is in
 * C major but deliberately sung 25–45 cents off-pitch so pitch correction, the de-esser and the
 * analyser all have something to show. A light hiss + mains hum is added for the noise reducer. Fully deterministic and generated locally.
 */

type Vowel = 'a' | 'e' | 'i' | 'o' | 'u';

const FORMANTS: Record<Vowel, { f: number[]; b: number[] }> = {
  a: { f: [730, 1090, 2440, 3300], b: [90, 110, 170, 250] },
  e: { f: [530, 1840, 2480, 3400], b: [70, 100, 160, 250] },
  i: { f: [300, 2290, 3010, 3600], b: [60, 100, 160, 250] },
  o: { f: [570, 840, 2410, 3300], b: [80, 90, 170, 250] },
  u: { f: [320, 870, 2240, 3300], b: [70, 90, 170, 250] },
};
const FORMANT_GAIN = [1, 0.6, 0.42, 0.38]; // strong F3/F4 = "singer's formant" presence

interface Note {
  midi: number;
  dur: number;
  vowel: Vowel;
  cents: number;
  s?: boolean;
  restAfter?: number;
}

// "Do mayor" phrase, intentionally out of tune (cents) — median F0 ≈ 200 Hz (tesitura media).
const MELODY: Note[] = [
  { midi: 55, dur: 0.5, vowel: 'a', cents: 35, s: true },
  { midi: 57, dur: 0.45, vowel: 'e', cents: -40 },
  { midi: 59, dur: 0.45, vowel: 'i', cents: 30 },
  { midi: 60, dur: 1.0, vowel: 'a', cents: -32 },
  { midi: 59, dur: 0.4, vowel: 'o', cents: 38, s: true },
  { midi: 57, dur: 0.4, vowel: 'e', cents: -28 },
  { midi: 55, dur: 1.0, vowel: 'a', cents: 26, restAfter: 0.35 },
  { midi: 53, dur: 0.45, vowel: 'u', cents: -36, s: true },
  { midi: 55, dur: 0.45, vowel: 'o', cents: 30 },
  { midi: 57, dur: 0.45, vowel: 'a', cents: -42 },
  { midi: 52, dur: 0.6, vowel: 'e', cents: 34, s: true },
  { midi: 53, dur: 0.4, vowel: 'i', cents: -30 },
  { midi: 55, dur: 0.4, vowel: 'o', cents: 28 },
  { midi: 60, dur: 1.4, vowel: 'a', cents: -35, restAfter: 0.4 },
];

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

function formantEnvelope(freq: number, v: Vowel): number {
  const { f, b } = FORMANTS[v];
  let a = 0.02;
  for (let i = 0; i < 4; i++) {
    const x = (freq - f[i]) / (b[i] * 0.5);
    a += FORMANT_GAIN[i] / Math.sqrt(1 + x * x);
  }
  return a;
}

export function synthesizeTestVoice(sampleRate: number): Float32Array<ArrayBuffer> {
  const lead = 0.25;
  const total = lead + MELODY.reduce((s, n) => s + n.dur + (n.restAfter ?? 0.04), 0) + 0.4;
  const len = Math.ceil(total * sampleRate);
  const out = new Float32Array(len);
  const rand = mulberry32(1234);

  // Per-sample F0 curve (with portamento) and amplitude, plus vowel per sample.
  const f0 = new Float32Array(len);
  const amp = new Float32Array(len);
  const vowelAt: Vowel[] = new Array(len);
  let t = lead;
  let prevHz = 0;
  for (const n of MELODY) {
    const hz = 440 * Math.pow(2, (n.midi + n.cents / 100 - 69) / 12);
    const s0 = Math.floor(t * sampleRate);
    const s1 = Math.min(len, Math.floor((t + n.dur) * sampleRate));
    const glide = Math.floor(0.07 * sampleRate);
    for (let i = s0; i < s1; i++) {
      const k = i - s0;
      const tt = k / sampleRate;
      let base = hz;
      if (prevHz > 0 && k < glide) {
        const g = k / glide;
        base = prevHz * Math.pow(hz / prevHz, g * g * (3 - 2 * g));
      }
      const vibDepth = Math.min(1, Math.max(0, (tt - 0.25) / 0.3)) * 0.22; // semitones
      const vib = Math.sin(2 * Math.PI * 5.4 * tt) * vibDepth;
      f0[i] = base * Math.pow(2, vib / 12);
      const atk = Math.min(1, tt / 0.06);
      const rel = Math.min(1, (s1 - i) / (0.08 * sampleRate));
      amp[i] = atk * rel * (0.85 + 0.15 * Math.sin(Math.PI * Math.min(1, tt / n.dur)));
      vowelAt[i] = n.vowel;
    }
    // Sibilant burst right before the note.
    if (n.s) {
      const sLen = Math.floor(0.13 * sampleRate);
      const sStart = Math.max(0, s0 - Math.floor(0.1 * sampleRate));
      let hp1 = 0;
      let hp2 = 0;
      let x1 = 0;
      let x2 = 0;
      const a = Math.exp((-2 * Math.PI * 4800) / sampleRate);
      for (let k = 0; k < sLen && sStart + k < len; k++) {
        const x = rand() * 2 - 1;
        hp1 = a * (hp1 + x - x1);
        x1 = x;
        hp2 = a * (hp2 + hp1 - x2);
        x2 = hp1;
        const env = Math.sin((Math.PI * k) / sLen);
        out[sStart + k] += hp2 * env * 1.1;
      }
    }
    prevHz = hz;
    t += n.dur + (n.restAfter ?? 0.04);
    if (n.restAfter) prevHz = 0;
  }

  // Additive glottal source through the formant filter, harmonic amplitudes updated per block.
  const BLOCK = 64;
  const maxH = 64;
  const hAmp = new Float32Array(maxH + 1);
  let phase = 0;
  let breathLp = 0;
  for (let b = 0; b < len; b += BLOCK) {
    const mid = Math.min(len - 1, b + BLOCK / 2);
    const fm = f0[mid] || f0[b] || 0;
    const v = vowelAt[mid] ?? vowelAt[b] ?? 'a';
    const nh = fm > 0 ? Math.min(maxH, Math.floor((Math.min(9000, sampleRate * 0.45)) / fm)) : 0;
    for (let h = 1; h <= nh; h++) hAmp[h] = (formantEnvelope(h * fm, v) / h) * 1.0;
    const end = Math.min(len, b + BLOCK);
    for (let i = b; i < end; i++) {
      const f = f0[i];
      if (f <= 0 || amp[i] <= 0) {
        phase = 0;
        continue;
      }
      phase += (2 * Math.PI * f) / sampleRate;
      if (phase > 2 * Math.PI) phase -= 2 * Math.PI;
      let s = 0;
      for (let h = 1; h <= nh; h++) s += hAmp[h] * Math.sin(h * phase);
      // Breath noise, slightly low-passed, follows the voice envelope.
      breathLp = 0.7 * breathLp + 0.3 * (rand() * 2 - 1);
      out[i] += (s * 0.32 + breathLp * 0.025) * amp[i];
    }
  }

  // Normalise to −3 dBFS.
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  const g = peak > 0 ? 0.708 / peak : 1;
  for (let i = 0; i < len; i++) out[i] *= g;

  // Room tone so the noise reducer has something to remove: soft hiss (~−50 dBFS) + 50 Hz mains hum.
  const hissRand = mulberry32(777);
  let lp = 0;
  for (let i = 0; i < len; i++) {
    lp = 0.75 * lp + 0.25 * (hissRand() * 2 - 1);
    const t = i / sampleRate;
    const hum = 0.0016 * Math.sin(2 * Math.PI * 50 * t) + 0.0008 * Math.sin(2 * Math.PI * 150 * t + 0.4);
    out[i] += lp * 0.009 + hum;
  }
  return out;
}
