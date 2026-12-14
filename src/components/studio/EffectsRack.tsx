import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { delayTimeSec } from '../../audio/engine/inserts/DelayInsert';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine } from '../../hooks/useEngine';
import { TapDetector, doubleTap, singleTap } from '../../lib/fxTap';
import { NOTE_NAMES, SCALES, type ChainParams } from '../../types/audio';
import {
  CloseIcon,
  DelayIcon,
  DynamicsIcon,
  NoiseIcon,
  PowerIcon,
  ReverbIcon,
  TuneIcon,
} from '../ui/icons';
import { ACCENT_HEX, type Accent } from '../ui/ParamSlider';
import { DenoiseModule } from './DenoiseModule';
import { DynamicsModule } from './DynamicsModule';
import { PitchModule } from './PitchModule';
import { DelayModule, ReverbModule } from './SpaceModules';

type FxId = 'denoise' | 'pitch' | 'dynamics' | 'delay' | 'reverb';

interface FxDef {
  id: FxId;
  label: string;
  subtitle: string;
  accent: Accent;
  icon: ReactNode;
  value: string;
  /** 0..1 live activity (gain reduction, correction, mix…) drawn as the ring around the circle. */
  activity: () => number;
  panel: ReactNode;
}

interface EffectsRackProps {
  params: ChainParams;
  bpm: number;
  onPatch: <K extends FxId>(section: K, patch: Partial<ChainParams[K]>) => void;
}

const RING_R = 34;
const RING_C = 2 * Math.PI * RING_R;

/**
 * FX rack: one circle per insert, in signal-flow order, in a horizontally swipeable row under the track.
 * Tap grammar (see lib/fxTap.ts): 1 tap activates + opens · tap again closes · 2 taps deactivate.
 */
export function EffectsRack({ params, bpm, onPatch }: EffectsRackProps) {
  const [open, setOpen] = useState<FxId | null>(null);
  const ringRefs = useRef<Partial<Record<FxId, SVGCircleElement | null>>>({});
  const smooth = useRef<Record<FxId, number>>({ denoise: 0, pitch: 0, dynamics: 0, delay: 0, reverb: 0 });

  // Latest state for the (stable) tap detector callbacks.
  const live = useRef({ open, params, onPatch });
  live.current = { open, params, onPatch };

  const detector = useMemo(
    () =>
      new TapDetector(
        (id) => {
          const { open: o, params: p, onPatch: patch } = live.current;
          const fx = id as FxId;
          const r = singleTap(o, fx, p[fx].enabled);
          if (r.enable !== undefined) patch(fx, { enabled: r.enable } as Partial<ChainParams[FxId]>);
          setOpen(r.open as FxId | null);
        },
        (id) => {
          const { open: o, onPatch: patch } = live.current;
          const fx = id as FxId;
          const r = doubleTap(o, fx);
          patch(fx, { enabled: false } as Partial<ChainParams[FxId]>);
          setOpen(r.open as FxId | null);
        },
      ),
    [],
  );
  useEffect(() => () => detector.dispose(), [detector]);

  const playing = () => engine.getSnapshot().transport === 'playing' && engine.getSnapshot().monitor === 'processed';

  const defs: FxDef[] = [
    {
      id: 'denoise',
      label: 'Ruido',
      subtitle: 'Reducción espectral del ruido de fondo',
      accent: 'mint',
      icon: <NoiseIcon width={24} height={24} />,
      value: `−${params.denoise.reductionDb.toFixed(0)} dB`,
      activity: () => (playing() ? Math.min(1, -engine.denoiseReadout.reductionDb / 15) : 0),
      panel: <DenoiseModule bare params={params.denoise} onChange={(p) => onPatch('denoise', p)} />,
    },
    {
      id: 'pitch',
      label: 'Afinación',
      subtitle: 'YIN + TD-PSOLA en tiempo real',
      accent: 'blue',
      icon: <TuneIcon width={24} height={24} />,
      value: `${NOTE_NAMES[params.pitch.key]} ${SCALES[params.pitch.scale].label.split(' ')[0].slice(0, 5)}`,
      activity: () => {
        const r = engine.pitchReadout;
        if (!playing() || r.detectedMidi === null || r.outputMidi === null) return 0;
        return Math.min(1, (Math.abs(r.outputMidi - r.detectedMidi) * 100) / 50);
      },
      panel: <PitchModule bare params={params.pitch} onChange={(p) => onPatch('pitch', p)} />,
    },
    {
      id: 'dynamics',
      label: 'Dinámica',
      subtitle: 'HPF · De-esser multibanda · Compresor',
      accent: 'blue',
      icon: <DynamicsIcon width={24} height={24} />,
      value: `${params.dynamics.compRatio.toFixed(1)}:1`,
      activity: () => (playing() ? Math.min(1, -engine.compressorReductionDb / 12) : 0),
      panel: <DynamicsModule bare params={params.dynamics} onChange={(p) => onPatch('dynamics', p)} />,
    },
    {
      id: 'delay',
      label: 'Delay',
      subtitle: `Sync ${bpm} BPM · filtro en la realimentación`,
      accent: 'violet',
      icon: <DelayIcon width={24} height={24} />,
      value: params.delay.sync ? params.delay.division : `${Math.round(delayTimeSec(params.delay, bpm) * 1000)} ms`,
      activity: () => params.delay.mix,
      panel: <DelayModule bare params={params.delay} bpm={bpm} onChange={(p) => onPatch('delay', p)} />,
    },
    {
      id: 'reverb',
      label: 'Reverb',
      subtitle: 'IR estéreo generada en memoria',
      accent: 'violet',
      icon: <ReverbIcon width={24} height={24} />,
      value: `${params.reverb.decaySec.toFixed(1)} s`,
      activity: () => params.reverb.mix,
      panel: <ReverbModule bare params={params.reverb} onChange={(p) => onPatch('reverb', p)} />,
    },
  ];

  // Live activity rings (no React renders).
  useAnimationFrame(() => {
    for (const d of defs) {
      const el = ringRefs.current[d.id];
      if (!el) continue;
      const target = params[d.id].enabled ? Math.max(0, Math.min(1, d.activity())) : 0;
      const s = (smooth.current[d.id] += (target - smooth.current[d.id]) * 0.2);
      el.style.strokeDashoffset = String(RING_C * (1 - s));
    }
  });

  const tap = (id: FxId, el: HTMLElement) => {
    // Tactile "press" feedback right away; the action itself waits for the double-tap window.
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9)' }, { transform: 'scale(1)' }], {
      duration: 220,
      easing: 'ease-out',
    });
    detector.tap(id);
  };

  const openDef = defs.find((d) => d.id === open) ?? null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-aura-muted uppercase">Cadena de efectos</span>
        <span className="text-right text-[11px] text-aura-muted">
          <span className="text-aura-text">1 toque</span> activa/abre · <span className="text-aura-text">2 toques</span>{' '}
          desactiva
        </span>
      </div>

      {/* Swipeable row of FX circles */}
      <div className="relative -mx-4 sm:-mx-5">
        <div
          className="no-scrollbar flex snap-x snap-mandatory items-start gap-3 overflow-x-auto scroll-smooth px-4 pt-1 pb-2 sm:gap-5 sm:px-5"
          role="toolbar"
          aria-label="Efectos: un toque activa y abre la configuración, otro toque la cierra, doble toque desactiva"
        >
          <FlowTag label="IN" />
          {defs.map((d, i) => {
            const on = params[d.id].enabled;
            const isOpen = open === d.id;
            const color = ACCENT_HEX[d.accent];
            return (
              <div key={d.id} className="flex shrink-0 snap-start items-start">
                {i > 0 && (
                  <div
                    className="mt-[38px] mr-3 h-px w-4 sm:mr-5 sm:w-6"
                    style={{ background: on ? `${color}aa` : '#30363D' }}
                    aria-hidden
                  />
                )}
                <div className="flex w-[76px] flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={(e) => tap(d.id, e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.key === 'Delete' || e.key === 'Backspace') {
                        e.preventDefault();
                        onPatch(d.id, { enabled: false } as Partial<ChainParams[FxId]>);
                        if (open === d.id) setOpen(null);
                      }
                    }}
                    aria-pressed={on}
                    aria-expanded={isOpen}
                    aria-controls="fx-panel"
                    aria-label={`${d.label}: ${on ? 'activo' : 'apagado'}`}
                    className={`relative flex h-[76px] w-[76px] touch-manipulation items-center justify-center rounded-full transition-[transform,box-shadow,background] duration-200 select-none`}
                    style={{
                      background: on
                        ? `radial-gradient(circle at 50% 35%, ${color}40, ${color}12 60%, #0E1117 100%)`
                        : 'radial-gradient(circle at 50% 35%, #1C222B, #0E1117)',
                      boxShadow: isOpen
                        ? `0 0 0 2px #0E1117, 0 0 0 4px ${color}, 0 0 28px -4px ${color}`
                        : on
                          ? `0 0 22px -8px ${color}`
                          : 'inset 0 0 0 1px #30363D',
                    }}
                  >
                    {/* Activity ring */}
                    <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 76 76" aria-hidden>
                      <circle cx="38" cy="38" r={RING_R} fill="none" stroke={on ? `${color}33` : '#30363D'} strokeWidth="3" />
                      <circle
                        ref={(el) => {
                          ringRefs.current[d.id] = el;
                        }}
                        cx="38"
                        cy="38"
                        r={RING_R}
                        fill="none"
                        stroke={color}
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={RING_C}
                        strokeDashoffset={RING_C}
                        style={{ opacity: on ? 1 : 0 }}
                      />
                    </svg>
                    <span style={{ color: on ? color : '#94A3B8', opacity: on ? 1 : 0.6 }}>{d.icon}</span>
                    {/* State LED */}
                    <span
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full"
                      style={{ background: on ? '#10B981' : '#30363D', boxShadow: on ? '0 0 6px #10B981' : 'none' }}
                      aria-hidden
                    />
                  </button>
                  <span className={`text-xs font-semibold ${on ? 'text-aura-text' : 'text-aura-muted'}`}>{d.label}</span>
                  <span className="font-mono text-[10px] text-aura-muted tabular">{on ? d.value : 'OFF'}</span>
                  {isOpen && <span className="h-1 w-6 rounded-full" style={{ background: color }} aria-hidden />}
                </div>
              </div>
            );
          })}
          <div className="mt-[38px] h-px w-4 shrink-0 bg-aura-border sm:w-6" aria-hidden />
          <FlowTag label="OUT" />
        </div>
        {/* Edge fades hint that the row scrolls */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-aura-surface to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-aura-surface to-transparent" />
      </div>

      {/* Configuration panel of the open effect */}
      <div
        id="fx-panel"
        className="grid transition-[grid-template-rows,opacity] duration-300 ease-out"
        style={{ gridTemplateRows: openDef ? '1fr' : '0fr', opacity: openDef ? 1 : 0 }}
      >
        <div className="overflow-hidden">
          {openDef && (
            <section
              aria-label={`Configuración: ${openDef.label}`}
              className="rounded-2xl bg-aura-bg/60 ring-1"
              style={{ ['--tw-ring-color' as string]: `${ACCENT_HEX[openDef.accent]}66` }}
            >
              <header className="flex items-center justify-between gap-3 border-b border-aura-border/60 px-4 py-3">
                <div className="min-w-0">
                  <h3 className="font-display flex items-center gap-2 text-base font-bold">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: ACCENT_HEX[openDef.accent], boxShadow: `0 0 8px ${ACCENT_HEX[openDef.accent]}` }}
                    />
                    {openDef.label}
                  </h3>
                  <p className="truncate text-xs text-aura-muted">{openDef.subtitle}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onPatch(openDef.id, { enabled: false } as Partial<ChainParams[FxId]>);
                      setOpen(null);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-aura-muted ring-1 ring-aura-border hover:text-aura-rose"
                  >
                    <PowerIcon width={14} height={14} /> Apagar
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(null)}
                    aria-label="Cerrar configuración"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-aura-muted ring-1 ring-aura-border hover:text-aura-text"
                  >
                    <CloseIcon width={16} height={16} />
                  </button>
                </div>
              </header>
              <div className="p-4 sm:p-5">{openDef.panel}</div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function FlowTag({ label }: { label: string }) {
  return (
    <div className="mt-[28px] flex h-5 shrink-0 items-center rounded-md bg-aura-bg px-1.5 font-mono text-[9px] font-semibold tracking-wider text-aura-muted ring-1 ring-aura-border">
      {label}
    </div>
  );
}
