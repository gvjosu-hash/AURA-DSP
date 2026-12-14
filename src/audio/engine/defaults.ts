import type { ChainParams, TimingParams } from '../../types/audio';

export const DEFAULT_BPM = 96;

export const DEFAULT_PARAMS: ChainParams = {
  inputGainDb: 0,
  outputGainDb: 0,
  denoise: { enabled: true, reductionDb: 12, sensitivity: 0.5, mode: 'espectral', aiMix: 1 },
  pitch: { enabled: true, key: 0, scale: 'major', retuneMs: 25, amount: 1 },
  autotune: {
    enabled: false,
    notes: 0xab5, // C major
    retuneMs: 0,
    humanize: 0,
    flex: 0,
    transpose: 0,
    vibratoCents: 0,
    vibratoHz: 5.5,
  },
  speech: { enabled: false, semitones: 0, expression: 1, centerMidi: 50 },
  voice: { enabled: false, bodyDb: 0, mudCutDb: 0, presenceDb: 0, airDb: 0, drive: 0, levelDb: -20 },
  dynamics: {
    enabled: true,
    hpfHz: 100,
    deEsserEnabled: true,
    deEsserHz: 6000,
    deEsserThresholdDb: -28,
    brightnessCutDb: -1,
    compThresholdDb: -22,
    compRatio: 3,
    compAttackMs: 8,
    compReleaseMs: 140,
    compKneeDb: 6,
    makeupDb: 4,
  },
  delay: { enabled: true, sync: true, division: '1/8.', timeMs: 320, feedback: 0.32, filterHz: 3500, mix: 0.16 },
  reverb: { enabled: true, decaySec: 1.6, preDelayMs: 25, dampingHz: 5500, lowCutHz: 220, mix: 0.22 },
};

export const DEFAULT_TIMING: TimingParams = {
  enabled: false,
  speed: 1,
  pauseScale: 1,
  maxPauseSec: 1.6,
  minPauseSec: 0.12,
  trimEdges: true,
  beatSync: false,
  beatDivision: 1,
};
