import { useRef, type ReactNode } from 'react';
import {
  AMBIENCES,
  LOUDNESS_TARGETS,
  POET_STYLES,
  type AmbienceId,
  type PoetSettings,
  type PoetStyleId,
} from '../../audio/engine/PoetChain';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { hzToName, midiToHz } from '../../lib/music';
import type { TimingParams, TimingResult } from '../../types/audio';
import { Segmented, Toggle } from '../ui/controls';
import { BoltIcon, ClarityIcon, ClockIcon, ReverbIcon, ToneIcon } from '../ui/icons';
import { ParamSlider } from '../ui/ParamSlider';
import { CircleRack, type CircleDef } from './CircleRack';
import { DenoiseModule } from './DenoiseModule';

type PoetFx = 'potencia' | 'claridad' | 'afinacion' | 'tiempo' | 'ambiente';

interface PoetRackProps {
  settings: PoetSettings;
  onChange: (update: (prev: PoetSettings) => PoetSettings) => void;
  style: PoetStyleId | null;
  onStyle: (id: PoetStyleId) => void;
  bpm: number;
  onBpm: (bpm: number) => void;
}

const pct = (v: number) => `${Math.round(v)}%`;
const signed = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`;
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * Poeta rack: five circles for the spoken voice (same tap grammar as the singing rack) plus one-tap styles.
 */
export function PoetRack({ settings: s, onChange, style, onStyle, bpm, onBpm }: PoetRackProps) {
  const snap = useEngineSnapshot();
  const playing = () => engine.getSnapshot().transport === 'playing' && engine.getSnapshot().monitor === 'processed';

  const patch = <K extends PoetFx>(k: K, p: Partial<PoetSettings[K]>) =>
    onChange((prev) => ({ ...prev, [k]: { ...prev[k], ...p } }));

  const timing = snap.timing;
  const tiempoValue = (() => {
    const r = timing.result;
    if (s.tiempo.enabled && r && r.srcDuration > 0) {
      const d = Math.round((r.dstDuration / r.srcDuration - 1) * 100);
      return d === 0 ? '±0%' : `${d > 0 ? '+' : ''}${d}%`;
    }
    return `${Math.round(s.tiempo.speed * 100)}%`;
  })();

  const defs: CircleDef<PoetFx>[] = [
    {
      id: 'potencia',
      enabled: s.potencia.enabled,
      label: 'Potencia',
      subtitle: 'Presencia, cuerpo y densidad · volumen final al exportar',
      accent: 'rose',
      icon: <BoltIcon width={24} height={24} />,
      value: pct(s.potencia.amount),
      activity: () => (playing() ? Math.min(1, -engine.compressorReductionDb / 10) : 0),
      panel: <PotenciaPanel s={s.potencia} onChange={(p) => patch('potencia', p)} />,
    },
    {
      id: 'claridad',
      enabled: s.claridad.enabled,
      label: 'Claridad',
      subtitle: 'Inteligibilidad: presencia, aire, sin "caja" ni eses ni ruido',
      accent: 'mint',
      icon: <ClarityIcon width={24} height={24} />,
      value: pct(s.claridad.amount),
      activity: () => {
        if (!playing()) return 0;
        const dn = s.claridad.denoise;
        if (dn.enabled && dn.mode === 'ia' && engine.getSnapshot().ai.denoise.status === 'ready')
          return 0.4 + 0.6 * (s.claridad.amount / 100);
        return Math.min(
          1,
          0.3 * (s.claridad.amount / 100) - engine.denoiseReadout.reductionDb / 20 - engine.deEsserReductionDb / 12,
        );
      },
      panel: <ClaridadPanel s={s.claridad} onChange={(p) => patch('claridad', p)} />,
    },
    {
      id: 'afinacion',
      enabled: s.afinacion.enabled,
      label: 'Afinación',
      subtitle: 'Tono de la voz y entonación de la recitación (sin efecto robot)',
      accent: 'blue',
      icon: <ToneIcon width={24} height={24} />,
      value:
        s.afinacion.semitones === 0 && s.afinacion.expression === 1
          ? 'Natural'
          : `${s.afinacion.semitones !== 0 ? `${signed(s.afinacion.semitones)} st` : ''}${
              s.afinacion.expression !== 1
                ? `${s.afinacion.semitones !== 0 ? ' ' : ''}${Math.round(s.afinacion.expression * 100)}%`
                : ''
            }`,
      activity: () => {
        const r = engine.pitchReadout;
        if (!playing() || r.detectedMidi === null || r.outputMidi === null) return 0;
        return Math.min(1, Math.abs(r.outputMidi - r.detectedMidi) / 3);
      },
      panel: <AfinacionPanel s={s.afinacion} onChange={(p) => patch('afinacion', p)} />,
    },
    {
      id: 'tiempo',
      enabled: s.tiempo.enabled,
      label: 'Tiempo',
      subtitle: 'Ritmo de la recitación: velocidad, pausas y frases al pulso',
      accent: 'violet',
      icon: <ClockIcon width={24} height={24} />,
      value: tiempoValue,
      activity: () => {
        const r = engine.getSnapshot().timing.result;
        if (!r || r.srcDuration <= 0) return 0;
        return Math.min(1, Math.abs(1 - r.dstDuration / r.srcDuration) * 3 + (s.tiempo.beatSync ? 0.3 : 0));
      },
      panel: (
        <TiempoPanel
          s={s.tiempo}
          onChange={(p) => patch('tiempo', p)}
          bpm={bpm}
          onBpm={onBpm}
          status={timing.status}
          result={timing.result}
        />
      ),
    },
    {
      id: 'ambiente',
      enabled: s.ambiente.enabled,
      label: 'Ambiente',
      subtitle: 'El espacio donde suena tu voz',
      accent: 'violet',
      icon: <ReverbIcon width={24} height={24} />,
      value: AMBIENCES[s.ambiente.space].label,
      activity: () => (s.ambiente.amount / 100) * 0.8,
      panel: <AmbientePanel s={s.ambiente} onChange={(p) => patch('ambiente', p)} />,
    },
  ];

  return (
    <CircleRack
      title="Voz hablada"
      ariaLabel="Herramientas de recitación: un toque activa y abre, otro toque cierra, doble toque desactiva"
      defs={defs}
      onEnable={(id, enabled) => patch(id, { enabled } as Partial<PoetSettings[PoetFx]>)}
      header={
        <div className="flex flex-col gap-2">
          <span className="aura-label">Estilo de recitación</span>
          <div
            className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
            role="radiogroup"
            aria-label="Estilo de recitación"
          >
            {(Object.keys(POET_STYLES) as PoetStyleId[]).map((id) => {
              const active = style === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onStyle(id)}
                  title={POET_STYLES[id].hint}
                  className={`flex min-h-11 shrink-0 flex-col items-start justify-center rounded-xl px-3 py-1.5 text-left transition ${
                    active ? 'text-white' : 'aura-screen text-aura-muted hover:text-aura-text'
                  }`}
                  style={
                    active
                      ? {
                          background: 'linear-gradient(180deg, #FB7185, #BE123C)',
                          boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.25), 0 6px 18px -8px #F43F5E',
                        }
                      : undefined
                  }
                >
                  <span className="text-xs font-semibold">{POET_STYLES[id].label}</span>
                  <span className={`text-[10px] ${active ? 'text-white/80' : 'text-aura-muted'}`}>
                    {POET_STYLES[id].hint}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      }
    />
  );
}

// ───────────────────────────── Panels ─────────────────────────────

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-relaxed text-aura-muted">{children}</p>;
}

function PotenciaPanel({
  s,
  onChange,
}: {
  s: PoetSettings['potencia'];
  onChange: (p: Partial<PoetSettings['potencia']>) => void;
}) {
  const grRef = useRef<HTMLDivElement>(null);
  const grTxt = useRef<HTMLSpanElement>(null);
  const smooth = useRef(0);
  useAnimationFrame(() => {
    const playing = engine.getSnapshot().transport === 'playing';
    const target = playing ? Math.min(0, engine.compressorReductionDb) : 0;
    smooth.current += (target - smooth.current) * 0.2;
    if (grRef.current) grRef.current.style.width = `${Math.min(1, -smooth.current / 18) * 100}%`;
    if (grTxt.current) grTxt.current.textContent = smooth.current.toFixed(1);
  });
  return (
    <div className="flex flex-col gap-5">
      <ParamSlider
        label="Potencia"
        value={s.amount}
        min={0}
        max={100}
        step={1}
        accent="rose"
        defaultValue={55}
        format={(v) => `${Math.round(v)}`}
        unit="%"
        onChange={(amount) => onChange({ amount })}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        <ParamSlider
          label="Cuerpo (graves de pecho)"
          value={s.bodyDb}
          min={-3}
          max={8}
          step={0.5}
          unit="dB"
          accent="rose"
          defaultValue={2}
          format={(v) => signed(v)}
          onChange={(bodyDb) => onChange({ bodyDb })}
        />
        <ParamSlider
          label="Calidez / densidad"
          value={s.warmth}
          min={0}
          max={100}
          step={1}
          unit="%"
          accent="rose"
          defaultValue={25}
          format={(v) => `${Math.round(v)}`}
          onChange={(warmth) => onChange({ warmth })}
        />
      </div>
      <div className="flex items-center gap-3">
        <span className="aura-label w-24 shrink-0">Compresión</span>
        <div className="aura-screen relative h-2 flex-1 overflow-hidden rounded-full">
          <div
            ref={grRef}
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#FB7185] to-aura-rose"
            style={{ width: 0 }}
          />
        </div>
        <span className="w-16 text-right font-mono text-xs text-aura-muted tabular">
          <span ref={grTxt}>0.0</span> dB
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <span className="aura-label">Volumen final al exportar (LUFS)</span>
        <Segmented<number>
          ariaLabel="Volumen final al exportar"
          accent="rose"
          size="sm"
          value={s.loudness}
          onChange={(loudness) => onChange({ loudness })}
          options={LOUDNESS_TARGETS.map((t) => ({ value: t.value, label: t.label }))}
        />
        <Hint>
          El .WAV se normaliza al volumen estándar de cada plataforma (con limitador a −1.5 dBFS), así tu recitación
          suena igual de fuerte que el resto.
        </Hint>
      </div>
    </div>
  );
}

function ClaridadPanel({
  s,
  onChange,
}: {
  s: PoetSettings['claridad'];
  onChange: (p: Partial<PoetSettings['claridad']>) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <ParamSlider
        label="Claridad"
        value={s.amount}
        min={0}
        max={100}
        step={1}
        unit="%"
        accent="mint"
        defaultValue={55}
        format={(v) => `${Math.round(v)}`}
        onChange={(amount) => onChange({ amount })}
      />
      <div className="grid items-center gap-5 sm:grid-cols-2">
        <ParamSlider
          label="Aire / brillo"
          value={s.air}
          min={0}
          max={100}
          step={1}
          unit="%"
          accent="mint"
          defaultValue={35}
          format={(v) => `${Math.round(v)}`}
          onChange={(air) => onChange({ air })}
        />
        <Toggle
          checked={s.deEss}
          onChange={(deEss) => onChange({ deEss })}
          accent="mint"
          label="Suavizar las eses (de-esser)"
        />
      </div>
      <div className="aura-screen flex flex-col gap-4 rounded-2xl p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold">Quitar ruido de fondo</p>
            <p className="text-xs text-aura-muted">Ventiladores, tráfico, zumbidos y eco de la habitación</p>
          </div>
          <Toggle
            checked={s.denoise.enabled}
            onChange={(enabled) => onChange({ denoise: { ...s.denoise, enabled } })}
            accent="mint"
            ariaLabel="Quitar ruido de fondo"
          />
        </div>
        {s.denoise.enabled && (
          <DenoiseModule bare params={s.denoise} onChange={(p) => onChange({ denoise: { ...s.denoise, ...p } })} />
        )}
      </div>
    </div>
  );
}

const TONE_PRESETS: { label: string; semitones: number; expression: number }[] = [
  { label: 'Natural', semitones: 0, expression: 1 },
  { label: 'Más grave', semitones: -2, expression: 1 },
  { label: 'Más aguda', semitones: 1.5, expression: 1 },
  { label: 'Más expresiva', semitones: 0, expression: 1.5 },
  { label: 'Serena', semitones: -0.5, expression: 0.6 },
];

function AfinacionPanel({
  s,
  onChange,
}: {
  s: PoetSettings['afinacion'];
  onChange: (p: Partial<PoetSettings['afinacion']>) => void;
}) {
  const { profile } = useEngineSnapshot();
  const inRef = useRef<HTMLSpanElement>(null);
  const outRef = useRef<HTMLSpanElement>(null);
  useAnimationFrame(() => {
    const r = engine.pitchReadout;
    const live = engine.getSnapshot().transport === 'playing';
    if (inRef.current)
      inRef.current.textContent = live && r.detectedMidi !== null ? `${Math.round(midiToHz(r.detectedMidi))} Hz` : '—';
    if (outRef.current)
      outRef.current.textContent = live && r.outputMidi !== null ? `${Math.round(midiToHz(r.outputMidi))} Hz` : '—';
  });
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap gap-2">
        {TONE_PRESETS.map((p) => {
          const active = s.semitones === p.semitones && s.expression === p.expression;
          return (
            <button
              key={p.label}
              type="button"
              onClick={() => onChange({ semitones: p.semitones, expression: p.expression })}
              aria-pressed={active}
              className={`min-h-9 rounded-full px-3 text-xs font-semibold transition ${
                active
                  ? 'bg-aura-blue text-white shadow-[0_4px_14px_-6px_#2563EB]'
                  : 'aura-screen text-aura-muted hover:text-aura-text'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>
      <ParamSlider
        label="Tono de la voz"
        value={s.semitones}
        min={-6}
        max={6}
        step={0.5}
        unit="st"
        defaultValue={0}
        format={(v) => (v === 0 ? '0' : signed(v))}
        onChange={(semitones) => onChange({ semitones })}
      />
      <ParamSlider
        label="Entonación (melodía de la frase)"
        value={s.expression * 100}
        min={0}
        max={200}
        step={5}
        unit="%"
        defaultValue={100}
        format={(v) => `${Math.round(v)}`}
        onChange={(v) => onChange({ expression: v / 100 })}
      />
      <div className="aura-screen grid grid-cols-3 gap-2 rounded-2xl p-3 text-center">
        <div>
          <p className="aura-label">Tu tono medio</p>
          <p className="font-mono text-sm tabular">
            {profile && profile.f0Median > 0
              ? `${Math.round(profile.f0Median)} Hz · ${hzToName(profile.f0Median)}`
              : '—'}
          </p>
        </div>
        <div>
          <p className="aura-label">Entra</p>
          <p className="font-mono text-sm tabular">
            <span ref={inRef}>—</span>
          </p>
        </div>
        <div>
          <p className="aura-label">Sale</p>
          <p className="font-mono text-sm text-[#60A5FA] tabular">
            <span ref={outRef}>—</span>
          </p>
        </div>
      </div>
      <Hint>
        No corrige a notas musicales: mueve el tono de toda la voz (conservando su timbre) y hace la entonación más
        plana (0 %) o más expresiva (200 %) alrededor de tu tono medio.
      </Hint>
    </div>
  );
}

const DIVISIONS: { value: number; label: string }[] = [
  { value: 0.5, label: '½ pulso' },
  { value: 1, label: 'Pulso' },
  { value: 2, label: '2 pulsos' },
  { value: 4, label: 'Compás' },
];

function TiempoPanel({
  s,
  onChange,
  bpm,
  onBpm,
  status,
  result,
}: {
  s: TimingParams;
  onChange: (p: Partial<TimingParams>) => void;
  bpm: number;
  onBpm: (bpm: number) => void;
  status: 'off' | 'working' | 'ready' | 'error';
  result: TimingResult | null;
}) {
  return (
    <div className="flex flex-col gap-5">
      <PhraseMap result={s.enabled ? result : null} working={status === 'working'} />
      <div className="grid gap-5 sm:grid-cols-2">
        <ParamSlider
          label="Velocidad al hablar"
          value={s.speed * 100}
          min={75}
          max={130}
          step={1}
          unit="%"
          accent="violet"
          defaultValue={100}
          format={(v) => `${Math.round(v)}`}
          onChange={(v) => onChange({ speed: v / 100 })}
        />
        <ParamSlider
          label="Pausas entre frases"
          value={s.pauseScale * 100}
          min={40}
          max={200}
          step={5}
          unit="%"
          accent="violet"
          defaultValue={100}
          format={(v) => `${Math.round(v)}`}
          onChange={(v) => onChange({ pauseScale: v / 100 })}
        />
        <ParamSlider
          label="Pausa más larga"
          value={s.maxPauseSec}
          min={0.3}
          max={4}
          step={0.1}
          unit="s"
          accent="violet"
          defaultValue={1.6}
          format={(v) => v.toFixed(1)}
          onChange={(maxPauseSec) => onChange({ maxPauseSec })}
        />
        <ParamSlider
          label="Pausa más corta"
          value={s.minPauseSec}
          min={0.05}
          max={0.8}
          step={0.01}
          unit="s"
          accent="violet"
          defaultValue={0.12}
          format={(v) => v.toFixed(2)}
          onChange={(minPauseSec) => onChange({ minPauseSec: Math.min(minPauseSec, s.maxPauseSec) })}
        />
      </div>
      <Toggle
        checked={s.trimEdges}
        onChange={(trimEdges) => onChange({ trimEdges })}
        accent="violet"
        label="Recortar silencios al inicio y al final"
      />
      <div className="aura-screen flex flex-col gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Toggle
            checked={s.beatSync}
            onChange={(beatSync) => onChange({ beatSync })}
            accent="violet"
            label="Frases al pulso (BPM)"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Bajar BPM"
              onClick={() => onBpm(Math.max(40, bpm - 1))}
              className="aura-screen h-9 w-9 rounded-lg text-aura-muted hover:text-aura-text"
            >
              −
            </button>
            <span className="w-16 text-center font-mono text-sm tabular">{bpm} BPM</span>
            <button
              type="button"
              aria-label="Subir BPM"
              onClick={() => onBpm(Math.min(240, bpm + 1))}
              className="aura-screen h-9 w-9 rounded-lg text-aura-muted hover:text-aura-text"
            >
              +
            </button>
          </div>
        </div>
        {s.beatSync && (
          <Segmented<number>
            ariaLabel="Cada frase empieza cada"
            accent="violet"
            size="sm"
            value={s.beatDivision}
            onChange={(beatDivision) => onChange({ beatDivision })}
            options={DIVISIONS}
          />
        )}
        <Hint>
          Cada frase empieza en el pulso más cercano a su lugar natural: ideal para recitar sobre una base o con el
          metrónomo. La primera frase marca el pulso 1.
        </Hint>
      </div>
      <Hint>
        La velocidad cambia sin alterar el tono. Las pausas largas se acortan cortando su silencio (sin tocar las
        palabras); el original del monitor A/B sigue el mismo tiempo para comparar alineado.
      </Hint>
    </div>
  );
}

/** Original vs edited timeline of the detected phrases. */
function PhraseMap({ result, working }: { result: TimingResult | null; working: boolean }) {
  const { duration } = useEngineSnapshot();
  if (!result) {
    return (
      <div className="aura-screen rounded-2xl p-3 text-xs text-aura-muted">
        {working
          ? 'Analizando las frases…'
          : duration > 0
            ? 'Activa Tiempo para ver tus frases y pausas.'
            : 'Carga o graba una recitación.'}
      </div>
    );
  }
  const span = Math.max(result.srcDuration, result.dstDuration) || 1;
  const row = (label: string, total: number, segs: [number, number][], color: string) => (
    <div className="flex items-center gap-3">
      <span className="aura-label w-16 shrink-0">{label}</span>
      <div className="relative h-5 flex-1">
        <div
          className="aura-screen absolute inset-y-0 left-0 rounded-md"
          style={{ width: `${(total / span) * 100}%` }}
        />
        {segs.map(([a, b], i) => (
          <div
            key={i}
            className="absolute inset-y-1 rounded-sm"
            style={{
              left: `${(a / span) * 100}%`,
              width: `${Math.max(0.4, ((b - a) / span) * 100)}%`,
              background: color,
            }}
          />
        ))}
      </div>
      <span className="w-12 shrink-0 text-right font-mono text-xs text-aura-muted tabular">{fmtTime(total)}</span>
    </div>
  );
  const delta = Math.round((result.dstDuration / result.srcDuration - 1) * 100);
  return (
    <div className={`flex flex-col gap-2 transition-opacity ${working ? 'opacity-60' : ''}`}>
      {row(
        'Original',
        result.srcDuration,
        result.phrases.map((p) => [p.srcStart, p.srcEnd]),
        '#94A3B8',
      )}
      {row(
        'Editado',
        result.dstDuration,
        result.phrases.map((p) => [p.dstStart, p.dstEnd]),
        'linear-gradient(90deg,#A78BFA,#7C3AED)',
      )}
      <p className="font-mono text-[11px] text-aura-muted">
        {result.phrases.length} {result.phrases.length === 1 ? 'frase' : 'frases'} · {fmtTime(result.srcDuration)} →{' '}
        {fmtTime(result.dstDuration)} ({delta > 0 ? '+' : ''}
        {delta}%){working ? ' · ajustando…' : ''}
      </p>
    </div>
  );
}

function AmbientePanel({
  s,
  onChange,
}: {
  s: PoetSettings['ambiente'];
  onChange: (p: Partial<PoetSettings['ambiente']>) => void;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Espacio">
        {(Object.keys(AMBIENCES) as AmbienceId[]).map((id) => {
          const a = AMBIENCES[id];
          const active = s.space === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange({ space: id })}
              className={`flex min-h-14 flex-col items-start justify-center rounded-xl px-3 py-2 text-left transition ${
                active ? 'text-white' : 'aura-screen text-aura-muted hover:text-aura-text'
              }`}
              style={
                active
                  ? {
                      background: 'linear-gradient(180deg,#A78BFA,#7C3AED)',
                      boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.25), 0 6px 18px -8px #7C3AED',
                    }
                  : undefined
              }
            >
              <span className="text-sm font-semibold">{a.label}</span>
              <span className={`text-[10px] ${active ? 'text-white/80' : ''}`}>{a.hint}</span>
            </button>
          );
        })}
      </div>
      <ParamSlider
        label="Cantidad de ambiente"
        value={s.amount}
        min={0}
        max={100}
        step={1}
        unit="%"
        accent="violet"
        defaultValue={50}
        format={(v) => `${Math.round(v)}`}
        onChange={(amount) => onChange({ amount })}
      />
    </div>
  );
}
