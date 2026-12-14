/**
 * Recitation timing (Poeta mode): phrase detection, a dst→src time map (speaking rate, pause lengths,
 * phrases on the beat) and a WSOLA grain plan that renders it.
 *
 * The grain plan is computed ONCE from the voice that drives the chain and then applied, grain for grain,
 * to every version of the take (original, AI-isolated voice, AI-cleaned voice), so they all stay
 * sample-aligned with each other. With neutral settings the plan is the identity and the audio is
 * reproduced bit-for-bit (Hann windows at 50 % overlap sum to one).
 *
 * Pure and dependency-free: runs in the timing worker and in Node tests.
 */
import type { TimingParams, TimingPhrase, TimingResult } from '../../types/audio';

export interface Segment {
  start: number; // s
  end: number; // s
}

/** One piece of the time map: dst [dstStart, dstEnd) reads src [srcStart, srcEnd) linearly. */
export interface MapPiece {
  srcStart: number;
  srcEnd: number;
  dstStart: number;
  dstEnd: number;
}

export interface GrainPlan {
  /** Grain length (samples) and hop between output grains (N / 2). */
  grain: number;
  hop: number;
  /** Source start of every output grain; grain k is written at dst k·hop − hop. */
  src: Int32Array;
  /** Output length in samples. */
  length: number;
}

const FRAME_SEC = 0.01;

/** Speech segments from frame energy, relative to the take's own noise floor and loudness. */
export function detectPhrases(x: Float32Array, sr: number): Segment[] {
  const hop = Math.max(1, Math.round(FRAME_SEC * sr));
  const frames = Math.floor(x.length / hop);
  if (frames < 3) return [];
  const db = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop, end = i + hop; i < end; i++) e += x[i] * x[i];
    db[f] = 10 * Math.log10(e / hop + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(frames * 0.1)];
  const loud = sorted[Math.floor(frames * 0.95)];
  const thr = Math.max(floor + 9, loud - 32, -70);

  // Raw active runs.
  const raw: [number, number][] = [];
  let s = -1;
  for (let f = 0; f < frames; f++) {
    const on = db[f] > thr;
    if (on && s < 0) s = f;
    if (!on && s >= 0) {
      raw.push([s, f]);
      s = -1;
    }
  }
  if (s >= 0) raw.push([s, frames]);

  // Merge gaps shorter than 180 ms (stops between syllables), drop blips under 60 ms.
  const merged: [number, number][] = [];
  const minGap = Math.round(0.18 / FRAME_SEC);
  for (const r of raw) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] < minGap) last[1] = r[1];
    else merged.push([r[0], r[1]]);
  }
  const minLen = Math.round(0.06 / FRAME_SEC);
  const dur = x.length / sr;
  const out: Segment[] = [];
  for (const [a, b] of merged) {
    if (b - a < minLen) continue;
    // Pad: soft onsets before, decays after.
    const start = Math.max(0, a * FRAME_SEC - 0.04);
    const end = Math.min(dur, b * FRAME_SEC + 0.08);
    const prev = out[out.length - 1];
    if (prev && start <= prev.end) prev.end = end;
    else out.push({ start, end });
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Build the time map for the phrases of a take of `srcDur` seconds. */
export function planMap(
  phrases: Segment[],
  srcDur: number,
  p: TimingParams,
  bpm: number,
): { pieces: MapPiece[]; result: TimingResult } {
  const speed = clamp(p.speed, 0.5, 2);
  const pieces: MapPiece[] = [];
  const out: TimingPhrase[] = [];
  let t = 0; // dst cursor
  const push = (srcStart: number, srcEnd: number, dstLen: number) => {
    if (dstLen <= 1e-6 && srcEnd - srcStart <= 1e-6) return;
    pieces.push({ srcStart, srcEnd, dstStart: t, dstEnd: t + dstLen });
    t += dstLen;
  };
  /** A pause of src [a, b) made `len` long: shortened by cutting its middle, lengthened by stretching. */
  const pause = (a: number, b: number, len: number) => {
    const g = b - a;
    if (len <= 0) return;
    if (len < g - 1e-6) {
      push(a, a + len / 2, len / 2);
      push(b - len / 2, b, len / 2);
    } else push(a, b, len);
  };

  if (!phrases.length) {
    push(0, srcDur, srcDur / speed);
    return { pieces, result: { phrases: [], srcDuration: srcDur, dstDuration: t } };
  }

  const step = p.beatSync ? (60 / clamp(bpm, 30, 300)) * clamp(p.beatDivision, 0.25, 8) : 0;
  let gridOrigin = 0;

  // Lead-in
  const lead = phrases[0].start;
  pause(0, lead, p.trimEdges ? Math.min(lead, 0.25) : lead);

  phrases.forEach((ph, i) => {
    if (i > 0) {
      const g = ph.start - phrases[i - 1].end;
      let len = clamp(g * p.pauseScale, Math.min(g, p.minPauseSec), Math.max(p.minPauseSec, p.maxPauseSec));
      if (step > 0) {
        // Phrase on the grid: the grid point nearest the natural start, never closer than minPause.
        const earliest = t + Math.min(g, p.minPauseSec);
        const want = t + len;
        let k = Math.round((want - gridOrigin) / step);
        if (gridOrigin + k * step < earliest - 1e-6) k = Math.ceil((earliest - gridOrigin) / step - 1e-9);
        len = gridOrigin + k * step - t;
      }
      pause(phrases[i - 1].end, ph.start, len);
    }
    if (i === 0) gridOrigin = t;
    const dstStart = t;
    push(ph.start, ph.end, (ph.end - ph.start) / speed);
    out.push({ srcStart: ph.start, srcEnd: ph.end, dstStart, dstEnd: t });
  });

  const lastEnd = phrases[phrases.length - 1].end;
  const tail = srcDur - lastEnd;
  pause(lastEnd, srcDur, p.trimEdges ? Math.min(tail, 0.4) : tail);
  return { pieces, result: { phrases: out, srcDuration: srcDur, dstDuration: t } };
}

/** True when the map reproduces the source unchanged. */
export function isIdentity(pieces: MapPiece[], srcDur: number): boolean {
  return pieces.every((q) => Math.abs(q.srcStart - q.dstStart) < 1e-9 && Math.abs(q.srcEnd - q.dstEnd) < 1e-9) &&
    Math.abs((pieces[pieces.length - 1]?.dstEnd ?? 0) - srcDur) < 1e-9;
}

/**
 * WSOLA grain plan. Every output grain reads the source near the map's nominal position, shifted (within
 * ±12 ms) to best continue the previous grain's waveform; where the map runs at the source's own rate the
 * natural continuation is taken directly, so untouched stretches are copied exactly.
 */
export function planGrains(x: Float32Array, sr: number, pieces: MapPiece[]): GrainPlan {
  const grain = 2 * Math.round((0.024 * sr) / 2);
  const hop = grain / 2;
  const dstDur = pieces.length ? pieces[pieces.length - 1].dstEnd : 0;
  const length = Math.round(dstDur * sr);
  const count = Math.ceil(length / hop) + 2;
  const src = new Int32Array(count);
  const tol = Math.round(0.012 * sr);
  const D = 4; // decimation of the similarity search
  const n = x.length;

  // Decimated copy for the coarse search.
  const xd = new Float32Array(Math.ceil(n / D));
  for (let i = 0; i < xd.length; i++) {
    let v = 0;
    for (let k = 0; k < D && i * D + k < n; k++) v += x[i * D + k];
    xd[i] = v / D;
  }

  let pi = 0;
  const map = (tSec: number): { s: number; rate1: boolean } => {
    while (pi < pieces.length - 1 && tSec >= pieces[pi].dstEnd) pi++;
    while (pi > 0 && tSec < pieces[pi].dstStart) pi--;
    const q = pieces[pi];
    const dl = q.dstEnd - q.dstStart;
    const sl = q.srcEnd - q.srcStart;
    const r = dl > 0 ? sl / dl : 1;
    return { s: q.srcStart + (tSec - q.dstStart) * r, rate1: Math.abs(r - 1) < 1e-9 };
  };

  const corr = (a: Float32Array, i: number, j: number, len: number) => {
    let s = 0;
    let ea = 0;
    let eb = 0;
    for (let k = 0; k < len; k++) {
      const u = i + k >= 0 && i + k < a.length ? a[i + k] : 0;
      const v = j + k >= 0 && j + k < a.length ? a[j + k] : 0;
      s += u * v;
      ea += u * u;
      eb += v * v;
    }
    return s / Math.sqrt(ea * eb + 1e-12);
  };

  let prev = -hop; // grain −1 sits one hop before the start
  for (let k = 0; k < count; k++) {
    const dstPos = (k - 1) * hop;
    const { s: nomSec, rate1 } = map(Math.max(0, dstPos) / sr);
    const nominal = Math.round(nomSec * sr) + (dstPos < 0 ? dstPos : 0);
    const natural = prev + hop;
    let best: number;
    if (k === 0) best = nominal;
    else if (rate1 && Math.abs(natural - nominal) <= tol) best = natural;
    else {
      // Coarse search on the decimated signal, then refine at full rate.
      const lenD = Math.floor(grain / D);
      const natD = Math.floor(natural / D);
      let bd = Math.round(nominal / D);
      let bc = -Infinity;
      for (let o = -Math.floor(tol / D); o <= Math.floor(tol / D); o++) {
        const c = corr(xd, Math.round(nominal / D) + o, natD, lenD);
        if (c > bc) {
          bc = c;
          bd = Math.round(nominal / D) + o;
        }
      }
      best = bd * D;
      let bf = -Infinity;
      for (let o = -D; o <= D; o++) {
        const c = corr(x, bd * D + o, natural, hop);
        if (c > bf) {
          bf = c;
          best = bd * D + o;
        }
      }
    }
    src[k] = best;
    prev = best;
  }
  return { grain, hop, src, length };
}

/** Periodic Hann: copies at 50 % overlap sum exactly to one. */
function hann(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** Render one channel through a grain plan. */
export function renderGrains(x: Float32Array, plan: GrainPlan): Float32Array {
  const { grain, hop, src, length } = plan;
  const w = hann(grain);
  const y = new Float32Array(length);
  const n = x.length;
  for (let k = 0; k < src.length; k++) {
    const d0 = (k - 1) * hop;
    const s0 = src[k];
    for (let i = 0; i < grain; i++) {
      const d = d0 + i;
      if (d < 0 || d >= length) continue;
      const s = s0 + i;
      if (s >= 0 && s < n) y[d] += x[s] * w[i];
    }
  }
  return y;
}
