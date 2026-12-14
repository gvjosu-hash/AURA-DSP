/**
 * Poeta mode: spoken word / recitation. A handful of musical "macros" (Potencia, Claridad, Afinación,
 * Tiempo, Ambiente) mapped onto the same engine chain used for singing, tuned for the spoken voice and
 * adapted to the measured timbre profile.
 *
 * Pure: (settings, profile) → ChainParams + human-readable rationale.
 */
import type { ChainParams, DenoiseParams, TimbreProfile, TimingParams } from '../../types/audio';
import { DEFAULT_PARAMS, DEFAULT_TIMING } from './defaults';

export type AmbienceId = 'cabina' | 'sala' | 'teatro' | 'catedral';

export const AMBIENCES: Record<
  AmbienceId,
  { label: string; hint: string; decaySec: number; preDelayMs: number; mix: number }
> = {
  cabina: { label: 'Cabina', hint: 'Seca y cercana, de locutor', decaySec: 0.35, preDelayMs: 6, mix: 0.1 },
  sala: { label: 'Sala', hint: 'Habitación cálida, lectura íntima', decaySec: 0.9, preDelayMs: 14, mix: 0.16 },
  teatro: { label: 'Teatro', hint: 'Escenario, declamación', decaySec: 1.7, preDelayMs: 28, mix: 0.2 },
  catedral: { label: 'Catedral', hint: 'Enorme, solemne', decaySec: 3.4, preDelayMs: 40, mix: 0.24 },
};

/** Export loudness targets (integrated LUFS). */
export const LOUDNESS_TARGETS = [
  { value: 0, label: 'Original', lufs: null },
  { value: -19, label: 'Audiolibro −19', lufs: -19 },
  { value: -16, label: 'Podcast −16', lufs: -16 },
  { value: -14, label: 'Redes −14', lufs: -14 },
] as const;

export interface PoetSettings {
  potencia: {
    enabled: boolean;
    /** 0..100 macro: compression, density, presence of the voice. */
    amount: number;
    /** Chest / body (dB, −3…+8). */
    bodyDb: number;
    /** 0..100 warmth (parallel saturation). */
    warmth: number;
    /** Export loudness target (LUFS) or 0 for none. */
    loudness: number;
  };
  claridad: {
    enabled: boolean;
    /** 0..100 macro: presence, mud cut, high-pass. */
    amount: number;
    /** 0..100 air / brightness. */
    air: number;
    deEss: boolean;
    denoise: DenoiseParams;
  };
  afinacion: {
    enabled: boolean;
    semitones: number;
    expression: number;
  };
  tiempo: TimingParams;
  ambiente: {
    enabled: boolean;
    space: AmbienceId;
    /** 0..100 amount of the space. */
    amount: number;
  };
  /** User trims (Monitor sliders), on top of the automatic speech level. */
  inputTrimDb: number;
  outputGainDb: number;
}

export const DEFAULT_POET: PoetSettings = {
  potencia: { enabled: true, amount: 55, bodyDb: 2, warmth: 25, loudness: -16 },
  claridad: {
    enabled: true,
    amount: 55,
    air: 35,
    deEss: true,
    denoise: { ...DEFAULT_PARAMS.denoise, enabled: true, reductionDb: 14, sensitivity: 0.55 },
  },
  afinacion: { enabled: false, semitones: 0, expression: 1 },
  tiempo: { ...DEFAULT_TIMING, enabled: false },
  ambiente: { enabled: true, space: 'sala', amount: 50 },
  inputTrimDb: 0,
  outputGainDb: 0,
};

export type PoetStyleId = 'natural' | 'narrador' | 'slam' | 'intimo' | 'teatral';

/** One-tap starting points; every value stays editable afterwards. */
export const POET_STYLES: Record<
  PoetStyleId,
  { label: string; hint: string; apply: (s: PoetSettings) => PoetSettings }
> = {
  natural: {
    label: 'Natural',
    hint: 'Limpia y clara, sin cambiar tu voz',
    apply: (s) => ({
      ...s,
      potencia: { ...s.potencia, enabled: true, amount: 40, bodyDb: 1, warmth: 15 },
      claridad: { ...s.claridad, enabled: true, amount: 45, air: 30, deEss: true },
      afinacion: { enabled: false, semitones: 0, expression: 1 },
      ambiente: { enabled: true, space: 'sala', amount: 35 },
    }),
  },
  narrador: {
    label: 'Narrador',
    hint: 'Voz grave, cercana y con cuerpo',
    apply: (s) => ({
      ...s,
      potencia: { ...s.potencia, enabled: true, amount: 65, bodyDb: 5, warmth: 35 },
      claridad: { ...s.claridad, enabled: true, amount: 55, air: 30, deEss: true },
      afinacion: { enabled: true, semitones: -1.5, expression: 1.1 },
      ambiente: { enabled: true, space: 'cabina', amount: 60 },
    }),
  },
  slam: {
    label: 'Slam',
    hint: 'Potente y al frente, para spoken word',
    apply: (s) => ({
      ...s,
      potencia: { ...s.potencia, enabled: true, amount: 90, bodyDb: 3, warmth: 55 },
      claridad: { ...s.claridad, enabled: true, amount: 75, air: 45, deEss: true },
      afinacion: { enabled: true, semitones: 0, expression: 1.35 },
      ambiente: { enabled: true, space: 'sala', amount: 30 },
    }),
  },
  intimo: {
    label: 'Íntimo',
    hint: 'Suave, casi al oído',
    apply: (s) => ({
      ...s,
      potencia: { ...s.potencia, enabled: true, amount: 35, bodyDb: 3, warmth: 20 },
      claridad: { ...s.claridad, enabled: true, amount: 35, air: 55, deEss: true },
      afinacion: { enabled: true, semitones: -0.5, expression: 0.85 },
      ambiente: { enabled: true, space: 'cabina', amount: 40 },
    }),
  },
  teatral: {
    label: 'Teatral',
    hint: 'Declamación expresiva en escenario',
    apply: (s) => ({
      ...s,
      potencia: { ...s.potencia, enabled: true, amount: 60, bodyDb: 2, warmth: 30 },
      claridad: { ...s.claridad, enabled: true, amount: 60, air: 40, deEss: true },
      afinacion: { enabled: true, semitones: 0, expression: 1.5 },
      ambiente: { enabled: true, space: 'teatro', amount: 60 },
    }),
  },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, step = 0.5) => Math.round(v / step) * step;

/** Speech level the chain is calibrated for (loud passages, dBFS RMS). */
const SPEECH_REF_DB = -20;

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(hz / 440);
}

export interface PoetDerived {
  params: ChainParams;
  rationale: string[];
}

/** Map the Poeta macros onto the engine chain, adapted to the measured voice. */
export function derivePoetParams(s: PoetSettings, profile: TimbreProfile | null): PoetDerived {
  const why: string[] = [];
  const pot = s.potencia;
  const cla = s.claridad;
  const P = pot.enabled ? clamp(pot.amount, 0, 100) : 0;
  const C = cla.enabled ? clamp(cla.amount, 0, 100) : 0;

  // ── Level: loud passages to the reference, so every macro behaves the same on any recording ──
  const loud = profile?.loudRmsDb ?? SPEECH_REF_DB;
  const autoGain = profile ? clamp(SPEECH_REF_DB - loud, -12, 18) : 0;
  if (profile && Math.abs(autoGain) >= 1) {
    why.push(
      `Nivel: tu voz llega a ${loud.toFixed(0)} dBFS; se ${autoGain > 0 ? 'sube' : 'baja'} ${Math.abs(autoGain).toFixed(0)} dB para trabajar en su punto.`,
    );
  }

  // ── Potencia: compression + density + body ──
  const thr = SPEECH_REF_DB + 2 - 0.13 * P; // −18 … −31 dBFS
  const ratio = pot.enabled ? 1.8 + 0.042 * P : 1; // 1.8 … 6
  const gr = Math.max(0, SPEECH_REF_DB - thr) * (1 - 1 / ratio);
  const makeup = pot.enabled ? round(gr * 0.85 + 0.03 * P, 0.5) : 0;
  if (pot.enabled) {
    why.push(
      `Potencia ${Math.round(P)}%: compresión ${ratio.toFixed(1)}:1 desde ${thr.toFixed(0)} dBFS (+${makeup.toFixed(1)} dB), cuerpo ${pot.bodyDb >= 0 ? '+' : ''}${pot.bodyDb.toFixed(1)} dB.`,
    );
  }

  // ── Claridad: presence, mud, air, high-pass and de-esser ──
  const f0Low = profile && profile.f0Low > 0 ? profile.f0Low : 90;
  const hpf = cla.enabled ? round(clamp(Math.min(65 + 0.45 * C, 0.8 * f0Low), 55, 120), 1) : 40;
  const sib = profile?.sibilancePeakHz ?? 6500;
  const deEsserHz = round(clamp(sib * 0.85, 4500, 8000), 50);
  const harsh = profile ? profile.sibilanceRatio > 0.06 : false;
  if (cla.enabled) {
    why.push(
      `Claridad ${Math.round(C)}%: presencia +${(0.085 * C).toFixed(1)} dB a 3.2 kHz, −${(0.06 * C).toFixed(1)} dB de "caja" a 320 Hz, filtro bajo ${hpf} Hz${
        cla.deEss ? `, de-esser a ${(deEsserHz / 1000).toFixed(1)} kHz${harsh ? ' (eses marcadas)' : ''}` : ''
      }.`,
    );
  }

  // ── Afinación (tone and intonation of the spoken voice) ──
  const center = profile && profile.f0Median > 0 ? hzToMidi(profile.f0Median) : 50;
  const af = s.afinacion;
  if (af.enabled) {
    const tone = af.semitones === 0 ? 'mismo tono' : `${af.semitones > 0 ? '+' : ''}${af.semitones} semitonos`;
    why.push(
      `Afinación: ${tone}, entonación ${Math.round(af.expression * 100)}%${
        profile && profile.f0Median > 0 ? ` alrededor de tu tono medio (${Math.round(profile.f0Median)} Hz)` : ''
      }.`,
    );
  }

  // ── Ambiente ──
  const amb = AMBIENCES[s.ambiente.space];
  const k = clamp(s.ambiente.amount, 0, 100) / 50; // 50 % = preset
  if (s.ambiente.enabled)
    why.push(`Ambiente ${amb.label}: ${amb.decaySec.toFixed(1)} s, mezcla ${Math.round(amb.mix * k * 100)}%.`);
  if (s.tiempo.enabled) {
    why.push(
      `Tiempo: velocidad ${Math.round(s.tiempo.speed * 100)}%, pausas ${Math.round(s.tiempo.pauseScale * 100)}%${
        s.tiempo.beatSync ? ', frases al pulso' : ''
      }.`,
    );
  }

  const params: ChainParams = {
    inputGainDb: round(autoGain + s.inputTrimDb, 0.5),
    outputGainDb: s.outputGainDb,
    denoise: { ...cla.denoise, enabled: cla.enabled && cla.denoise.enabled },
    pitch: { ...DEFAULT_PARAMS.pitch, enabled: false },
    autotune: { ...DEFAULT_PARAMS.autotune, enabled: false },
    speech: { enabled: af.enabled, semitones: af.semitones, expression: af.expression, centerMidi: center },
    voice: {
      enabled: pot.enabled || cla.enabled,
      bodyDb: pot.enabled ? pot.bodyDb : 0,
      mudCutDb: -0.06 * C,
      presenceDb: 0.085 * C,
      airDb: cla.enabled ? 0.08 * clamp(cla.air, 0, 100) : 0,
      drive: pot.enabled ? clamp(pot.warmth, 0, 100) / 100 : 0,
      levelDb: SPEECH_REF_DB,
    },
    dynamics: {
      enabled: pot.enabled || cla.enabled,
      hpfHz: hpf,
      deEsserEnabled: cla.enabled && cla.deEss,
      deEsserHz,
      deEsserThresholdDb: -24 - 0.08 * C - (harsh ? 4 : 0),
      brightnessCutDb: 0,
      compThresholdDb: thr,
      compRatio: ratio,
      compAttackMs: 6,
      compReleaseMs: 110,
      compKneeDb: 8,
      makeupDb: makeup,
    },
    delay: { ...DEFAULT_PARAMS.delay, enabled: false },
    reverb: {
      enabled: s.ambiente.enabled,
      decaySec: amb.decaySec,
      preDelayMs: amb.preDelayMs,
      dampingHz: 6500,
      lowCutHz: 280,
      mix: clamp(amb.mix * k, 0, 0.6),
    },
  };
  return { params, rationale: why };
}

/** Export loudness (LUFS) chosen in Potencia, or null. */
export function poetLoudness(s: PoetSettings): number | null {
  return s.potencia.loudness < 0 ? s.potencia.loudness : null;
}
