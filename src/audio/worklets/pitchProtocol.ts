/**
 * Main-thread ⇄ PitchCorrectorWorklet protocol.
 * Kept in its own side-effect-free module: importing the worklet file itself on the main thread would
 * execute registerProcessor() outside an AudioWorkletGlobalScope.
 */

export const PITCH_PROCESSOR_NAME = 'aura-pitch-corrector';
export const PITCH_MIN_F0 = 70;
export const PITCH_MAX_F0 = 1000;

/**
 * Fixed processing latency (samples) for a given sample rate. Must exceed ~2.5 × the longest period so
 * every PSOLA grain touching an output sample has been overlap-added before that sample is emitted.
 */
export function pitchLatencySamples(sampleRate: number): number {
  return Math.ceil((2.6 * sampleRate) / PITCH_MIN_F0) + 64;
}

export interface PitchProcessorSettings {
  enabled: boolean;
  /** 12-bit mask of allowed pitch classes. */
  mask: number;
  retuneMs: number;
  amount: number;
  /** 0..1 — slows the retune on sustained notes so they keep their natural movement (Auto-Tune). */
  humanize?: number;
  /** 0..1 — only notes sung close to the target are corrected; expressive slides pass through. */
  flex?: number;
  /** Constant shift in semitones added after the correction (−12…+12). */
  transpose?: number;
  /** Synthetic vibrato depth in cents (0 = off) and rate in Hz. */
  vibratoCents?: number;
  vibratoHz?: number;
  /**
   * Spoken-voice mode (Poeta): no scale snapping. The intonation is scaled around `centerMidi` by
   * `expression` (0 = monotone, 1 = natural, 2 = exaggerated); `transpose` shifts the whole voice.
   */
  speech?: boolean;
  expression?: number;
  centerMidi?: number;
}

export interface PitchProcessorOptions {
  settings: PitchProcessorSettings;
  /** Post readouts (detected/target note) to the main thread. Disabled for offline rendering. */
  report: boolean;
}

export type PitchProcessorMessage =
  | { type: 'settings'; settings: Partial<PitchProcessorSettings> }
  | { type: 'reset' }
  | { type: 'dispose' };
