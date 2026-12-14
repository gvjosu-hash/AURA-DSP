/**
 * Pure, DOM-free implementation of the vocal timbre analysis.
 * Runs inside a Web Worker (timbre.worker.ts) but can also run on the main thread as a fallback.
 */
import type { Brightness, KeyIndex, NoiseProfile, ScaleId, Tessitura, TimbreProfile } from '../../types/audio';
import { FFT, hannWindow } from './fft';
import { YinDetector, decimate } from './yin';

const FFT_SIZE = 2048;
const MAX_FRAMES = 3000;
const MAX_PITCH_FRAMES = 1600;
const MIN_F0 = 60;
const MAX_F0 = 1100;

// Krumhansl-Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const toDb = (x: number): number => (x > 1e-10 ? 20 * Math.log10(x) : -200);

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))));
  return sorted[idx];
}

function pearson(a: readonly number[], b: readonly number[]): number {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0;
}

export function classifyTessitura(f0: number): Tessitura {
  if (f0 <= 0) return 'media';
  if (f0 < 140) return 'grave';
  if (f0 <= 240) return 'media';
  return 'aguda';
}

export function classifyBrightness(highBandRatio: number, sibilanceRatio: number, centroid: number): Brightness {
  // Primary cue: share of energy above 3 kHz; sibilance and centroid act as tie-breakers.
  if (highBandRatio > 0.09 || sibilanceRatio > 0.03 || (highBandRatio > 0.06 && centroid > 4200)) return 'brillante';
  if (highBandRatio < 0.025 || (highBandRatio < 0.035 && centroid < 1800)) return 'oscuro';
  return 'balanceado';
}

/** Mix every channel down to mono. */
export function mixToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const len = channels[0].length;
  const out = new Float32Array(len);
  const g = 1 / channels.length;
  for (const ch of channels) for (let i = 0; i < len; i++) out[i] += ch[i] * g;
  return out;
}

export function analyzeTimbre(channels: Float32Array[], sampleRate: number): TimbreProfile {
  const x = mixToMono(channels);
  const len = x.length;
  const duration = len / sampleRate;

  // ── Sample peak ──
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(x[i]);
    if (a > peak) peak = a;
  }

  // ── Frame plan ──
  const hop = Math.max(512, Math.floor(Math.max(0, len - FFT_SIZE) / MAX_FRAMES));
  const frameCount = len >= FFT_SIZE ? Math.floor((len - FFT_SIZE) / hop) + 1 : 0;

  const frameRms = new Float64Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    const s = f * hop;
    let acc = 0;
    for (let i = 0; i < FFT_SIZE; i++) acc += x[s + i] * x[s + i];
    frameRms[f] = Math.sqrt(acc / FFT_SIZE);
  }
  let maxRmsDb = -200;
  for (let f = 0; f < frameCount; f++) maxRmsDb = Math.max(maxRmsDb, toDb(frameRms[f]));
  // Activity gate: relative to the loudest frame AND clearly above the background-noise floor
  // (10th percentile of non-silent frames), so room tone never counts as singing.
  const nonSilent = Array.from(frameRms).filter((r) => r > 1e-6).map(toDb).sort((a, b) => a - b);
  const floorGuess = nonSilent.length ? percentile(nonSilent, 10) : -120;
  const gateDb = Math.max(-62, maxRmsDb - 45, Math.min(floorGuess + 10, maxRmsDb - 12));

  // ── Spectral + pitch analysis on active frames ──
  const fft = new FFT(FFT_SIZE);
  const win = hannWindow(FFT_SIZE);
  const re = new Float64Array(FFT_SIZE);
  const im = new Float64Array(FFT_SIZE);
  const binHz = sampleRate / FFT_SIZE;
  const kLow = Math.max(1, Math.floor(60 / binHz));
  const kNyq = Math.min(FFT_SIZE / 2, Math.floor(12000 / binHz)); // ignore > 12 kHz (noise floor / codecs)
  const k3k = Math.min(kNyq, Math.round(3000 / binHz));
  const k5k = Math.min(kNyq, Math.round(5000 / binHz));
  const k9k = Math.min(kNyq, Math.round(9000 / binHz));
  const k4k = Math.min(kNyq, Math.round(4000 / binHz));
  const k10k = Math.min(kNyq, Math.round(10000 / binHz));
  const sibSpectrum = new Float64Array(kNyq + 1);

  // Pitch detector on a decimated signal (~16 kHz) to keep YIN cheap.
  const dec = Math.max(1, Math.round(sampleRate / 16000));
  const srD = sampleRate / dec;
  const maxTau = Math.ceil(srD / MIN_F0);
  const minTau = Math.floor(srD / MAX_F0);
  const yinW = Math.min(Math.floor(FFT_SIZE / dec) - maxTau - 1, Math.round(srD * 0.025));
  const yin = new YinDetector(Math.max(64, yinW), maxTau);
  const decBuf = new Float32Array(yin.windowSize + maxTau + 2);

  let totalE = 0;
  let highE = 0;
  let sibE = 0;
  let centroidNum = 0;
  let centroidDen = 0;
  const activeDb: number[] = [];
  const f0s: number[] = [];
  const pcHist = new Float64Array(12);
  let activeFrames = 0;
  let voicedFrames = 0;

  const activeIdx: number[] = [];
  for (let f = 0; f < frameCount; f++) if (toDb(frameRms[f]) > gateDb) activeIdx.push(f);
  const pitchStride = Math.max(1, Math.ceil(activeIdx.length / MAX_PITCH_FRAMES));

  for (let n = 0; n < activeIdx.length; n++) {
    const f = activeIdx[n];
    const s = f * hop;
    const rms = frameRms[f];
    activeFrames++;
    activeDb.push(toDb(rms));

    for (let i = 0; i < FFT_SIZE; i++) {
      re[i] = x[s + i] * win[i];
      im[i] = 0;
    }
    fft.transform(re, im);
    let fe = 0;
    let fh = 0;
    let fs = 0;
    let cNum = 0;
    let cDen = 0;
    for (let k = kLow; k <= kNyq; k++) {
      const p = re[k] * re[k] + im[k] * im[k];
      const mag = Math.sqrt(p);
      fe += p;
      if (k >= k3k) fh += p;
      if (k >= k5k && k <= k9k) fs += p;
      if (k >= k4k && k <= k10k) sibSpectrum[k] += p;
      cNum += k * binHz * mag;
      cDen += mag;
    }
    totalE += fe;
    highE += fh;
    sibE += fs;
    if (cDen > 0) {
      centroidNum += (cNum / cDen) * rms;
      centroidDen += rms;
    }

    if (n % pitchStride === 0) {
      const need = yin.windowSize + maxTau + 1;
      if (s + need * dec <= len) {
        decimate(x, s, dec, decBuf, need);
        const r = yin.detect(decBuf, 0, minTau, 0.12);
        if (r.period > 0 && r.confidence > 0.75) {
          const f0 = srD / r.period;
          if (f0 >= MIN_F0 && f0 <= MAX_F0) {
            f0s.push(f0);
            voicedFrames++;
            const midi = 69 + 12 * Math.log2(f0 / 440);
            const pc = ((Math.round(midi) % 12) + 12) % 12;
            pcHist[pc] += r.confidence * rms;
          }
        }
      }
    }
  }

  // ── Pitch statistics ──
  f0s.sort((a, b) => a - b);
  const f0Median = percentile(f0s, 50);
  const f0Low = percentile(f0s, 10);
  const f0High = percentile(f0s, 90);
  const pitchFramesTried = Math.ceil(activeFrames / pitchStride);
  const voicedRatio = pitchFramesTried > 0 ? Math.min(1, voicedFrames / pitchFramesTried) : 0;

  // ── Key estimate ──
  let bestKey = 0;
  let bestScale: ScaleId = 'major';
  let bestR = -2;
  let secondR = -2;
  const hist = Array.from(pcHist);
  const histSum = hist.reduce((a, b) => a + b, 0);
  if (histSum > 0) {
    for (let k = 0; k < 12; k++) {
      const rotated = hist.map((_, i) => hist[(i + k) % 12]);
      for (const [profile, scale] of [
        [MAJOR_PROFILE, 'major'],
        [MINOR_PROFILE, 'naturalMinor'],
      ] as const) {
        const r = pearson(rotated, profile);
        if (r > bestR) {
          secondR = bestR;
          bestR = r;
          bestKey = k;
          bestScale = scale;
        } else if (r > secondR) {
          secondR = r;
        }
      }
    }
  }
  const keyConfidence = histSum > 0 ? Math.max(0, Math.min(1, bestR * 0.6 + (bestR - secondR) * 2)) : 0;

  // ── Spectral statistics ──
  const highBandRatio = totalE > 0 ? highE / totalE : 0;
  const sibilanceRatio = totalE > 0 ? sibE / totalE : 0;
  const spectralCentroid = centroidDen > 0 ? centroidNum / centroidDen : 0;
  let sibPeakK = k5k;
  let sibPeakVal = -1;
  for (let k = k4k + 1; k < k10k; k++) {
    const v = sibSpectrum[k - 1] + sibSpectrum[k] + sibSpectrum[k + 1];
    if (v > sibPeakVal) {
      sibPeakVal = v;
      sibPeakK = k;
    }
  }

  // ── Dynamics ──
  activeDb.sort((a, b) => a - b);
  let meanPow = 0;
  for (const db of activeDb) meanPow += Math.pow(10, db / 10);
  const rmsDb = activeDb.length ? 10 * Math.log10(meanPow / activeDb.length) : -90;
  const peakDb = toDb(peak);

  // ── Background noise: quietest non-digital-silence frames ──
  const noiseStats = estimateNoise(x, frameRms, hop, sampleRate, fft, win, re, im);
  const snrDb = rmsDb - noiseStats.floorDb;

  return {
    duration,
    sampleRate,
    f0Median,
    f0Low,
    f0High,
    voicedRatio,
    tessitura: classifyTessitura(f0Median),
    spectralCentroid,
    highBandRatio,
    sibilanceRatio,
    sibilancePeakHz: sibPeakK * binHz,
    brightness: classifyBrightness(highBandRatio, sibilanceRatio, spectralCentroid),
    peakDb,
    rmsDb,
    loudRmsDb: activeDb.length ? percentile(activeDb, 95) : -90,
    dynamicRangeDb: activeDb.length ? percentile(activeDb, 95) - percentile(activeDb, 10) : 0,
    crestFactorDb: peakDb - rmsDb,
    noiseFloorDb: noiseStats.floorDb,
    snrDb,
    // A profile is only trustworthy if the quiet frames are clearly below the singing level.
    noise: snrDb >= 12 ? noiseStats.profile : null,
    suggestedKey: bestKey as KeyIndex,
    suggestedScale: bestScale,
    keyConfidence,
  };
}

/**
 * Learn the background-noise PSD from the quietest 10 % of frames (digital silence excluded).
 * The PSD is normalised by Σw² so it can be re-mapped onto any FFT size.
 */
function estimateNoise(
  x: Float32Array,
  frameRms: Float64Array,
  hop: number,
  sampleRate: number,
  fft: FFT,
  win: Float64Array,
  re: Float64Array,
  im: Float64Array,
): { floorDb: number; profile: NoiseProfile | null } {
  const idx: number[] = [];
  for (let f = 0; f < frameRms.length; f++) if (frameRms[f] > 1e-6) idx.push(f);
  if (idx.length < 4) return { floorDb: -120, profile: null };
  idx.sort((a, b) => frameRms[a] - frameRms[b]);
  const take = idx.slice(0, Math.min(200, Math.max(4, Math.floor(idx.length * 0.1))));

  let pow = 0;
  for (const f of take) pow += frameRms[f] * frameRms[f];
  const floorDb = toDb(Math.sqrt(pow / take.length));

  const n = FFT_SIZE;
  const bins = n / 2 + 1;
  let sumW2 = 0;
  for (let i = 0; i < n; i++) sumW2 += win[i] * win[i];
  const psd = new Float32Array(bins);
  for (const f of take) {
    const s = f * hop;
    for (let i = 0; i < n; i++) {
      re[i] = x[s + i] * win[i];
      im[i] = 0;
    }
    fft.transform(re, im);
    for (let k = 0; k < bins; k++) psd[k] += (re[k] * re[k] + im[k] * im[k]) / sumW2;
  }
  for (let k = 0; k < bins; k++) psd[k] /= take.length;
  return { floorDb, profile: { psd, fftSize: n, sampleRate } };
}
