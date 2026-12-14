/** Main-thread ⇄ DenoiseWorklet protocol (side-effect free, safe to import anywhere). */
import type { NoiseProfile } from '../../types/audio';

export const DENOISE_PROCESSOR_NAME = 'aura-denoiser';
export const DENOISE_FFT_SIZE = 1024;
export const DENOISE_HOP = 256;
/** Fixed latency (samples): one STFT frame + one hop. Independent of sample rate. */
export const DENOISE_LATENCY_SAMPLES = DENOISE_FFT_SIZE + DENOISE_HOP;

export interface DenoiseSettings {
  enabled: boolean;
  reductionDb: number;
  sensitivity: number;
}

export interface DenoiseProcessorOptions {
  settings: DenoiseSettings;
  profile: NoiseProfile | null;
  report: boolean;
}

export type DenoiseMessage =
  | { type: 'settings'; settings: Partial<DenoiseSettings> }
  | { type: 'profile'; profile: NoiseProfile | null }
  | { type: 'reset' }
  | { type: 'dispose' };

export interface DenoiseReadout {
  /** Average attenuation over the last frames (dB, ≤ 0). */
  reductionDb: number;
  /** True when the noise estimate comes from the learned profile. */
  learned: boolean;
}
