/**
 * AdaptiveSpaceChain — dynamics + space processing whose starting point is derived mathematically from the
 * TimbreProfile (Módulo B). Two responsibilities:
 *
 *   1. computeAdaptiveParams(): timbre → parameter mapping (pure, unit-testable, explains its decisions)
 *   2. createAdaptiveSpaceInserts(): builds the Dynamics → Delay → Reverb inserts for a DSPChain
 */
import { scaleMask, type ChainParams, type TimbreProfile } from '../../types/audio';
import { DEFAULT_PARAMS } from './defaults';
import { DelayInsert } from './inserts/DelayInsert';
import { DynamicsInsert } from './inserts/DynamicsInsert';
import { ReverbInsert } from './inserts/ReverbInsert';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
const round = (v: number, step = 1) => Math.round(v / step) * step;

export interface AdaptiveResult {
  params: ChainParams;
  /** Human-readable reasons for each automatic decision (shown in the diagnostic card). */
  rationale: string[];
}

export function computeAdaptiveParams(profile: TimbreProfile, base: ChainParams): AdaptiveResult {
  const why: string[] = [];
  const f0 = profile.f0Median > 0 ? profile.f0Median : 180;
  const f0Low = profile.f0Low > 0 ? profile.f0Low : f0 * 0.8;

  // ── Noise reduction from the measured signal-to-noise ratio ──
  const snr = profile.snrDb;
  const denoise = {
    ...base.denoise,
    enabled: snr < 60,
    reductionDb: round(clamp(30 - snr * 0.45, 6, 24)),
    sensitivity: round(clamp(0.75 - (snr - 20) * 0.012, 0.3, 0.8), 0.05),
  };
  why.push(
    denoise.enabled
      ? `Ruido de fondo a ${profile.noiseFloorDb.toFixed(0)} dBFS (SNR ${snr.toFixed(0)} dB): reducción de ${denoise.reductionDb} dB${
          profile.noise ? ' con perfil aprendido de las pausas' : ' en modo adaptativo'
        }.`
      : `Grabación limpia (SNR ${snr.toFixed(0)} dB): reducción de ruido desactivada.`,
  );

  // ── High-pass: scales with F0, but always stays below the lowest sung fundamental ──
  const hpfHz = round(clamp(Math.min(60 + 0.3 * f0, 0.8 * f0Low), 70, 140));
  why.push(`HPF ${hpfHz} Hz: limpia rumble sin tocar la fundamental más grave (~${Math.round(f0Low)} Hz).`);

  // ── De-esser & brightness ──
  const deEsserHz = round(clamp(profile.sibilancePeakHz * 0.85, 5000, 7000), 50);
  let deEsserThresholdDb: number;
  let brightnessCutDb: number;
  let deEsserEnabled = true;
  if (profile.brightness === 'brillante') {
    deEsserThresholdDb = round(clamp(profile.loudRmsDb - 14, -42, -18));
    brightnessCutDb = -round(lerp(2, 5, (profile.highBandRatio - 0.08) / 0.12), 0.5);
    why.push(`Timbre brillante: de-esser a ${(deEsserHz / 1000).toFixed(1)} kHz y recorte suave de ${brightnessCutDb} dB.`);
  } else if (profile.brightness === 'balanceado') {
    deEsserThresholdDb = round(clamp(profile.loudRmsDb - 10, -36, -14));
    brightnessCutDb = -1;
    why.push(`Timbre balanceado: de-esser preventivo a ${(deEsserHz / 1000).toFixed(1)} kHz.`);
  } else {
    deEsserThresholdDb = -10;
    brightnessCutDb = 0;
    deEsserEnabled = false;
    why.push('Timbre oscuro/cálido: de-esser desactivado para conservar el brillo natural.');
  }

  // ── Vocal compressor from loudness statistics ──
  // Threshold below the average level so loud phrases get ~4–6 dB of gain reduction.
  const compThresholdDb = round(clamp(profile.rmsDb - 4, -42, -10));
  const compRatio = round(clamp(2 + (profile.dynamicRangeDb - 8) * 0.18, 2, 6), 0.5);
  const grAtLoud = Math.max(0, profile.loudRmsDb - compThresholdDb) * (1 - 1 / compRatio);
  const makeupDb = round(clamp(-14 - (profile.loudRmsDb - grAtLoud), 0, 18), 0.5);
  why.push(
    `Compresor ${compRatio}:1 @ ${compThresholdDb} dB (rango dinámico ${profile.dynamicRangeDb.toFixed(1)} dB), make-up +${makeupDb} dB.`,
  );

  // ── Space: tessitura & brightness shape delay filter and reverb ──
  const isLow = profile.tessitura === 'grave';
  const isBright = profile.brightness === 'brillante' || profile.tessitura === 'aguda';

  const filterHz = isBright ? 2800 : isLow ? 4200 : 3500;
  why.push(`Delay: filtro de realimentación a ${(filterHz / 1000).toFixed(1)} kHz para que las repeticiones no compitan.`);

  let decaySec: number;
  let dampingHz: number;
  let lowCutHz: number;
  let preDelayMs: number;
  if (isLow) {
    // Shorter tail for low voices; lower voices get even shorter.
    decaySec = round(lerp(1.1, 1.5, (f0 - 85) / 55), 0.05);
    lowCutHz = 250;
    dampingHz = 6000;
    preDelayMs = 18;
    why.push(`Voz grave: reverb corto (${decaySec.toFixed(2)} s) con corte de graves a 250 Hz contra el barro.`);
  } else if (isBright) {
    decaySec = round(lerp(1.6, 2.2, (f0 - 200) / 200), 0.05);
    dampingHz = 4500;
    lowCutHz = 200;
    preDelayMs = 32;
    why.push(`Voz aguda/brillante: reverb ${decaySec.toFixed(2)} s con damping a 4.5 kHz (sedoso, no metálico).`);
  } else {
    decaySec = round(lerp(1.4, 1.8, (f0 - 140) / 100), 0.05);
    dampingHz = 5500;
    lowCutHz = 220;
    preDelayMs = 25;
    why.push(`Voz media: reverb ${decaySec.toFixed(2)} s, damping 5.5 kHz.`);
  }

  // ── Key suggestion for the pitch corrector ──
  const pitch = { ...base.pitch };
  const autotune = { ...base.autotune };
  if (profile.keyConfidence > 0.35 && profile.voicedRatio > 0.2) {
    pitch.key = profile.suggestedKey;
    pitch.scale = profile.suggestedScale;
    // The Auto-Tune stays off (creative effect) but its notes follow the detected key.
    autotune.notes = scaleMask(profile.suggestedKey, profile.suggestedScale);
    why.push('Tonalidad sugerida a partir del histograma de notas cantadas.');
  }

  return {
    rationale: why,
    params: {
      ...base,
      denoise,
      pitch,
      autotune,
      dynamics: {
        ...base.dynamics,
        hpfHz,
        deEsserEnabled,
        deEsserHz,
        deEsserThresholdDb,
        brightnessCutDb,
        compThresholdDb,
        compRatio,
        compKneeDb: 6,
        compAttackMs: isLow ? 12 : 8,
        compReleaseMs: 140,
        makeupDb,
      },
      delay: { ...base.delay, filterHz },
      reverb: { ...base.reverb, decaySec, dampingHz, lowCutHz, preDelayMs },
    },
  };
}

// ───────────────────────────── Intensity ─────────────────────────────

export type Intensity = 'sutil' | 'equilibrado' | 'potente';

export const INTENSITY_LABEL: Record<Intensity, string> = {
  sutil: 'Sutil',
  equilibrado: 'Equilibrado',
  potente: 'Potente',
};

const INTENSITY_K: Record<Intensity, number> = { sutil: 0.7, equilibrado: 1.2, potente: 1.7 };

/**
 * Scale how hard the chain works (noise reduction, compression, retune speed, space) on top of a freshly
 * computed parameter set. Fields the adaptive mapping does not compute (mixes, feedback, retune) are scaled
 * from the reference defaults, so selecting a level twice never compounds.
 */
export function applyIntensity(p: ChainParams, level: Intensity, ref: ChainParams = DEFAULT_PARAMS): ChainParams {
  const k = INTENSITY_K[level];
  const d = p.dynamics;
  return {
    ...p,
    denoise: {
      ...p.denoise,
      reductionDb: round(clamp(p.denoise.reductionDb * k, 4, 36)),
      sensitivity: round(clamp(p.denoise.sensitivity + (k - 1) * 0.2, 0.2, 0.95), 0.05),
    },
    pitch: { ...p.pitch, retuneMs: round(clamp(ref.pitch.retuneMs / k, 0, 100)) },
    dynamics: {
      ...d,
      compRatio: round(clamp(1 + (d.compRatio - 1) * k, 1, 12), 0.1),
      compThresholdDb: round(clamp(d.compThresholdDb - (k - 1) * 6, -50, 0)),
      makeupDb: round(clamp(d.makeupDb + (k - 1) * 3, 0, 18), 0.5),
      deEsserThresholdDb: round(clamp(d.deEsserThresholdDb - (k - 1) * 4, -50, 0)),
    },
    delay: {
      ...p.delay,
      mix: round(clamp(ref.delay.mix * k, 0, 0.5), 0.01),
      feedback: round(clamp(ref.delay.feedback * (0.6 + 0.4 * k), 0, 0.7), 0.01),
    },
    reverb: {
      ...p.reverb,
      mix: round(clamp(ref.reverb.mix * k, 0, 0.6), 0.01),
      decaySec: round(clamp(p.reverb.decaySec * (0.7 + 0.3 * k), 0.3, 6), 0.05),
    },
  };
}

/** Restore the fields applyIntensity scales to their defaults (re-scaling without an analysed profile). */
export function resetIntensityFields(p: ChainParams, ref: ChainParams = DEFAULT_PARAMS): ChainParams {
  return {
    ...p,
    denoise: { ...p.denoise, reductionDb: ref.denoise.reductionDb, sensitivity: ref.denoise.sensitivity },
    dynamics: {
      ...p.dynamics,
      compRatio: ref.dynamics.compRatio,
      compThresholdDb: ref.dynamics.compThresholdDb,
      makeupDb: ref.dynamics.makeupDb,
      deEsserThresholdDb: ref.dynamics.deEsserThresholdDb,
    },
    reverb: { ...p.reverb, decaySec: ref.reverb.decaySec },
  };
}

export interface AdaptiveSpaceInserts {
  dynamics: DynamicsInsert;
  delay: DelayInsert;
  reverb: ReverbInsert;
}

/** Instantiate the adaptive Dynamics → Delay → Reverb inserts (works on any BaseAudioContext). */
export function createAdaptiveSpaceInserts(ctx: BaseAudioContext, params: ChainParams, bpm: number): AdaptiveSpaceInserts {
  return {
    dynamics: new DynamicsInsert(ctx, params.dynamics),
    delay: new DelayInsert(ctx, { ...params.delay, bpm }),
    reverb: new ReverbInsert(ctx, params.reverb),
  };
}
