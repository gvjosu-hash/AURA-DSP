/**
 * AURA DSP — shared audio domain types.
 * These types are UI-agnostic: the engine (src/audio) and the UI (src/components) both depend on them,
 * never on each other's internals.
 */

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export type NoteName = (typeof NOTE_NAMES)[number];

/** Pitch class index 0 (C) … 11 (B). */
export type KeyIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;

export type ScaleId = 'chromatic' | 'major' | 'naturalMinor' | 'minorPentatonic';

export const SCALES: Record<ScaleId, { label: string; intervals: readonly number[] }> = {
  chromatic: { label: 'Cromática', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  major: { label: 'Mayor', intervals: [0, 2, 4, 5, 7, 9, 11] },
  naturalMinor: { label: 'Menor Natural', intervals: [0, 2, 3, 5, 7, 8, 10] },
  minorPentatonic: { label: 'Pentatónica Menor', intervals: [0, 3, 5, 7, 10] },
};

/** 12-bit mask of allowed pitch classes for a key + scale. */
export function scaleMask(key: number, scale: ScaleId): number {
  let mask = 0;
  for (const iv of SCALES[scale].intervals) mask |= 1 << ((key + iv) % 12);
  return mask;
}

// ───────────────────────────── Analysis ─────────────────────────────

export type Tessitura = 'grave' | 'media' | 'aguda';
export type Brightness = 'oscuro' | 'balanceado' | 'brillante';

/**
 * Background-noise power spectral density learned from the quietest frames of a take.
 * Normalised per sample (|X|² / Σw²) so any FFT size / sample rate can re-map it by frequency.
 */
export interface NoiseProfile {
  psd: Float32Array;
  fftSize: number;
  sampleRate: number;
}

export interface TimbreProfile {
  /** Seconds analysed. */
  duration: number;
  sampleRate: number;
  /** Median fundamental frequency over voiced frames (Hz). 0 when no voiced frames were found. */
  f0Median: number;
  /** 10th / 90th percentile of F0 (Hz): approximate sung range. */
  f0Low: number;
  f0High: number;
  /** Fraction of active frames classified as voiced (0..1). */
  voicedRatio: number;
  tessitura: Tessitura;
  /** Energy-weighted spectral centroid (Hz). */
  spectralCentroid: number;
  /** Energy above 3 kHz / total energy (0..1). */
  highBandRatio: number;
  /** Energy 5–9 kHz / total energy (0..1): sibilance indicator. */
  sibilanceRatio: number;
  /** Frequency (Hz) where sibilant energy peaks, 4–10 kHz. */
  sibilancePeakHz: number;
  brightness: Brightness;
  /** Sample peak in dBFS. */
  peakDb: number;
  /** Mean RMS of active (non-silent) frames in dBFS. */
  rmsDb: number;
  /** 95th percentile of frame RMS (loud passages), dBFS. */
  loudRmsDb: number;
  /** Frame-RMS spread p95 − p10 (dB). */
  dynamicRangeDb: number;
  /** Peak − mean RMS (dB). */
  crestFactorDb: number;
  /** RMS of the quietest frames (dBFS): background noise floor. */
  noiseFloorDb: number;
  /** rmsDb − noiseFloorDb. */
  snrDb: number;
  /** Learned noise spectrum, or null when the take has no usable pauses (denoiser then adapts on its own). */
  noise: NoiseProfile | null;
  /** Best-matching key from the pitch-class histogram (Krumhansl-Schmuckler). */
  suggestedKey: KeyIndex;
  suggestedScale: ScaleId;
  /** 0..1 confidence of the key estimate. */
  keyConfidence: number;
}

// ───────────────────────────── DSP parameters ─────────────────────────────

export interface DenoiseParams {
  enabled: boolean;
  /** Maximum attenuation applied to noise-only bins (dB). */
  reductionDb: number;
  /** 0..1: how aggressively bins are classified as noise (over-subtraction). */
  sensitivity: number;
  /** 'espectral' = classic worklet · 'ia' = DeepFilterNet3 (downloaded model, pre-processed clip). */
  mode: DenoiseMode;
  /** IA mode: blend between the untouched take (0) and the AI-cleaned one (1). Real-time. */
  aiMix: number;
}

export type DenoiseMode = 'espectral' | 'ia';

export interface PitchParams {
  enabled: boolean;
  key: KeyIndex;
  scale: ScaleId;
  /** 0 (instant / hard-tune) … 100 ms (natural). */
  retuneMs: number;
  /** Correction amount 0..1. */
  amount: number;
}

/** Controllable Auto-Tune (creative pitch effect, independent of the automatic tuner). */
export interface AutoTuneParams {
  enabled: boolean;
  /** 12-bit mask of target notes chosen by the user (bit 0 = C). */
  notes: number;
  /** 0 (robot / hard-tune) … 200 ms. */
  retuneMs: number;
  /** 0..1 — slower retune on sustained notes. */
  humanize: number;
  /** 0..1 — only notes sung close to the target are corrected. */
  flex: number;
  /** Semitones, −12…+12. */
  transpose: number;
  /** Synthetic vibrato depth (cents) and rate (Hz). */
  vibratoCents: number;
  vibratoHz: number;
}

/**
 * Spoken-voice tone (Poeta mode): shifts the whole voice and scales its intonation around the speaker's
 * median pitch. TD-PSOLA keeps the formants, so a lower tone sounds like a deeper voice, not a slowed tape.
 */
export interface SpeechToneParams {
  enabled: boolean;
  /** Constant shift in semitones (−6…+6, fractional). */
  semitones: number;
  /** Intonation scale: 0 = monotone, 1 = natural, 2 = twice as expressive. */
  expression: number;
  /** Centre of the intonation scaling (MIDI), normally the measured median F0. */
  centerMidi: number;
}

/** Voice tone shaping (Poeta mode): body, clarity and density. Zero-latency EQ + soft saturation. */
export interface VoiceParams {
  enabled: boolean;
  /** Low shelf ~150 Hz: chest / body (dB). */
  bodyDb: number;
  /** Peaking cut ~320 Hz: removes the "boxy" muddiness (dB, ≤ 0). */
  mudCutDb: number;
  /** Peaking ~3.2 kHz: presence / intelligibility (dB). */
  presenceDb: number;
  /** High shelf ~10 kHz: air (dB). */
  airDb: number;
  /** 0..1 parallel soft saturation (density, warmth). */
  drive: number;
  /** Measured loudness of the loud passages (dBFS RMS): drives the saturator at a consistent level. */
  levelDb: number;
}

export interface DynamicsParams {
  enabled: boolean;
  hpfHz: number;
  deEsserEnabled: boolean;
  /** Split frequency of the de-esser band and centre of the static brightness cut (Hz). */
  deEsserHz: number;
  /** De-esser band compressor threshold (dBFS). */
  deEsserThresholdDb: number;
  /** Static brightness cut (dB, ≤ 0). */
  brightnessCutDb: number;
  compThresholdDb: number;
  compRatio: number;
  compAttackMs: number;
  compReleaseMs: number;
  compKneeDb: number;
  makeupDb: number;
}

export type DelayDivision = '1/2' | '1/4' | '1/8.' | '1/8' | '1/16';

export const DELAY_DIVISIONS: Record<DelayDivision, number> = {
  // Expressed in quarter notes.
  '1/2': 2,
  '1/4': 1,
  '1/8.': 0.75,
  '1/8': 0.5,
  '1/16': 0.25,
};

export interface DelayParams {
  enabled: boolean;
  sync: boolean;
  division: DelayDivision;
  timeMs: number;
  feedback: number;
  /** Low-pass cutoff inside the feedback loop (Hz). */
  filterHz: number;
  mix: number;
}

export interface ReverbParams {
  enabled: boolean;
  decaySec: number;
  preDelayMs: number;
  /** HF damping cutoff in the tail (Hz). */
  dampingHz: number;
  /** Low cut applied to the tail (Hz). */
  lowCutHz: number;
  mix: number;
}

export interface ChainParams {
  inputGainDb: number;
  outputGainDb: number;
  denoise: DenoiseParams;
  pitch: PitchParams;
  autotune: AutoTuneParams;
  speech: SpeechToneParams;
  voice: VoiceParams;
  dynamics: DynamicsParams;
  delay: DelayParams;
  reverb: ReverbParams;
}

export interface PitchReadout {
  /** Detected MIDI note (fractional) or null when unvoiced. */
  detectedMidi: number | null;
  /** Target MIDI note from the scale. */
  targetMidi: number | null;
  /** MIDI note actually produced after retune smoothing / amount. */
  outputMidi: number | null;
  /** YIN confidence 0..1. */
  confidence: number;
}

export interface MeterReading {
  peak: number;
  rms: number;
}

export type BitDepth = 16 | 24;

/** What the app is editing: sung vocals (Estudio) or spoken word / recitation (Poeta). */
export type AppMode = 'estudio' | 'poeta';

/**
 * Timing edits of a recitation (Poeta mode), applied before the chain to the take and its AI versions
 * with one shared time map, so everything stays sample-aligned.
 */
export interface TimingParams {
  enabled: boolean;
  /** Speaking rate without changing the tone (0.75…1.3). */
  speed: number;
  /** Scale of the pauses between phrases (0.4…2). */
  pauseScale: number;
  /** Longest pause allowed after scaling (s). */
  maxPauseSec: number;
  /** Shortest pause kept between phrases (s). */
  minPauseSec: number;
  /** Trim leading / trailing silence to a short margin. */
  trimEdges: boolean;
  /** Start every phrase on the beat grid (BPM). */
  beatSync: boolean;
  /** Grid step in beats (0.5, 1, 2, 4). */
  beatDivision: number;
}

/** A detected phrase (speech between pauses) in seconds, on the original and the edited timeline. */
export interface TimingPhrase {
  srcStart: number;
  srcEnd: number;
  dstStart: number;
  dstEnd: number;
}

export interface TimingResult {
  phrases: TimingPhrase[];
  srcDuration: number;
  dstDuration: number;
}

/** What the monitor plays: the raw take or the processed chain (A/B comparison). */
export type MonitorMode = 'original' | 'processed';
