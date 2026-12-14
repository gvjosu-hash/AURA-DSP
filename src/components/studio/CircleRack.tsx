import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { TapDetector, doubleTap, singleTap } from '../../lib/fxTap';
import { CloseIcon, PowerIcon } from '../ui/icons';
import { ACCENT_HEX, ACCENT_LIGHT_HEX, type Accent } from '../ui/ParamSlider';

export interface CircleDef<Id extends string> {
  id: Id;
  label: string;
  subtitle: string;
  accent: Accent;
  icon: ReactNode;
  value: string;
  enabled: boolean;
  /** 0..1 live activity drawn as the ring around the circle (read every frame, no React renders). */
  activity: () => number;
  panel: ReactNode;
}

interface CircleRackProps<Id extends string> {
  title: string;
  /** Accessible name of the row. */
  ariaLabel: string;
  defs: CircleDef<Id>[];
  onEnable: (id: Id, enabled: boolean) => void;
  /** Extra controls between the title and the circles (e.g. intensity, styles). */
  header?: ReactNode;
}

const RING_R = 34;
const RING_C = 2 * Math.PI * RING_R;

/**
 * Swipeable row of effect circles under the track, in signal-flow order, with the configuration panel of
 * the open one below. Tap grammar (lib/fxTap.ts): 1 tap activates + opens · tap again closes · 2 taps
 * deactivate. Shared by the singing rack (Estudio) and the recitation rack (Poeta).
 */
export function CircleRack<Id extends string>({ title, ariaLabel, defs, onEnable, header }: CircleRackProps<Id>) {
  const [open, setOpen] = useState<Id | null>(null);
  const ringRefs = useRef<Partial<Record<Id, SVGCircleElement | null>>>({});
  const smooth = useRef<Partial<Record<Id, number>>>({});

  // Latest state for the (stable) tap detector callbacks.
  const live = useRef({ open, defs, onEnable });
  live.current = { open, defs, onEnable };

  // Panel state just before the first tap of a possible double tap (a double tap is resolved from it).
  const preTap = useRef<Partial<Record<Id, Id | null>>>({});

  const detector = useMemo(
    () =>
      new TapDetector(
        (raw) => {
          const { open: o, defs: ds, onEnable: enable } = live.current;
          const id = raw as Id;
          preTap.current[id] = o;
          const r = singleTap(o, id, !!ds.find((d) => d.id === id)?.enabled);
          if (r.enable !== undefined) enable(id, r.enable);
          setOpen(r.open as Id | null);
        },
        (raw) => {
          const id = raw as Id;
          const r = doubleTap(preTap.current[id] ?? null, id);
          live.current.onEnable(id, false);
          setOpen(r.open as Id | null);
        },
      ),
    [],
  );
  useEffect(() => () => detector.dispose(), [detector]);

  // Live activity rings (no React renders).
  useAnimationFrame(() => {
    for (const d of live.current.defs) {
      const el = ringRefs.current[d.id];
      if (!el) continue;
      const target = d.enabled ? Math.max(0, Math.min(1, d.activity())) : 0;
      const prev = smooth.current[d.id] ?? 0;
      const s = prev + (target - prev) * 0.2;
      smooth.current[d.id] = s;
      el.style.strokeDashoffset = String(RING_C * (1 - s));
    }
  });

  const tap = (id: Id, el: HTMLElement) => {
    // Tactile "press" feedback; the action is applied at once (see TapDetector).
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(0.9)' }, { transform: 'scale(1)' }], {
      duration: 220,
      easing: 'ease-out',
    });
    detector.tap(id);
  };

  const openDef = defs.find((d) => d.id === open) ?? null;
  const panelId = `fx-panel`;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="aura-label flex items-center gap-2">
          <span className="h-px w-3 bg-gradient-to-r from-transparent to-aura-muted/60" aria-hidden />
          {title}
        </span>
        <span className="text-right text-[11px] text-aura-muted">
          <span className="text-aura-text">1 toque</span> activa/abre · <span className="text-aura-text">2 toques</span>{' '}
          desactiva
        </span>
      </div>

      {header}

      {/* Swipeable row of FX circles */}
      <div className="relative -mx-4 sm:-mx-5">
        <div
          className="no-scrollbar flex snap-x snap-mandatory items-start gap-3 overflow-x-auto scroll-smooth px-4 pt-1 pb-2 sm:gap-5 sm:px-5"
          role="toolbar"
          aria-label={ariaLabel}
        >
          <FlowTag label="IN" />
          {defs.map((d, i) => {
            const on = d.enabled;
            const isOpen = open === d.id;
            const color = ACCENT_HEX[d.accent];
            return (
              <div key={d.id} className="flex shrink-0 snap-start items-start">
                {i > 0 && (
                  <div
                    className="mt-[37px] mr-3 h-[3px] w-4 rounded-full sm:mr-5 sm:w-6"
                    style={{
                      background: on ? `linear-gradient(90deg, ${color}44, ${color})` : '#30363D',
                      boxShadow: on ? `0 0 8px ${color}88` : 'none',
                    }}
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
                        onEnable(d.id, false);
                        if (open === d.id) setOpen(null);
                      }
                    }}
                    aria-pressed={on}
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    aria-label={`${d.label}: ${on ? 'activo' : 'apagado'}`}
                    className={`relative flex h-[76px] w-[76px] touch-manipulation items-center justify-center rounded-full transition-[transform,box-shadow,background] duration-200 select-none`}
                    style={{
                      background: on
                        ? `radial-gradient(circle at 50% 30%, ${color}55, ${color}18 55%, #0B0E13 100%)`
                        : 'radial-gradient(circle at 50% 30%, #252C37, #12161D 70%, #0B0E13)',
                      boxShadow: [
                        'inset 0 1px 0 rgb(255 255 255 / 0.08)',
                        'inset 0 -6px 14px rgb(0 0 0 / 0.45)',
                        isOpen
                          ? `0 0 0 2px #0E1117, 0 0 0 4px ${color}, 0 0 34px -4px ${color}`
                          : on
                            ? `0 0 0 1px ${color}55, 0 10px 28px -10px ${color}`
                            : '0 0 0 1px #30363D, 0 8px 18px -10px #000',
                      ].join(', '),
                    }}
                  >
                    {/* Activity ring */}
                    <svg className="pointer-events-none absolute inset-0 -rotate-90" viewBox="0 0 76 76" aria-hidden>
                      <defs>
                        <linearGradient id={`fx-ring-${d.id}`} x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0" stopColor={ACCENT_LIGHT_HEX[d.accent]} />
                          <stop offset="1" stopColor={color} />
                        </linearGradient>
                      </defs>
                      {/* Tick dial */}
                      <circle
                        cx="38"
                        cy="38"
                        r={RING_R}
                        fill="none"
                        stroke={on ? `${color}30` : '#2A313B'}
                        strokeWidth="3"
                        strokeDasharray={`1.2 ${(RING_C / 36 - 1.2).toFixed(3)}`}
                      />
                      <circle
                        ref={(el) => {
                          ringRefs.current[d.id] = el;
                        }}
                        cx="38"
                        cy="38"
                        r={RING_R}
                        fill="none"
                        stroke={`url(#fx-ring-${d.id})`}
                        strokeWidth="3.5"
                        strokeLinecap="round"
                        strokeDasharray={RING_C}
                        strokeDashoffset={RING_C}
                        style={{
                          opacity: on ? 1 : 0,
                          filter: `drop-shadow(0 0 3px ${color})`,
                        }}
                      />
                    </svg>
                    {/* Glass face */}
                    <span
                      className="pointer-events-none absolute inset-[9px] rounded-full"
                      style={{
                        background: 'linear-gradient(180deg, rgb(255 255 255 / 0.07), rgb(255 255 255 / 0) 55%)',
                        boxShadow: 'inset 0 0 0 1px rgb(255 255 255 / 0.04)',
                      }}
                      aria-hidden
                    />
                    <span
                      className="relative transition-[color,opacity,filter] duration-200"
                      style={{
                        color: on ? ACCENT_LIGHT_HEX[d.accent] : '#94A3B8',
                        opacity: on ? 1 : 0.55,
                        filter: on ? `drop-shadow(0 0 6px ${color})` : 'none',
                      }}
                    >
                      {d.icon}
                    </span>
                    {/* State LED */}
                    <span
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full"
                      style={{
                        background: on ? 'radial-gradient(circle at 35% 35%, #A7F3D0, #10B981 70%)' : '#2A313B',
                        boxShadow: on
                          ? '0 0 8px #10B981, 0 0 0 1.5px #0E1117'
                          : 'inset 0 1px 1px #000, 0 0 0 1.5px #0E1117',
                      }}
                      aria-hidden
                    />
                  </button>
                  <span className={`text-xs font-semibold ${on ? 'text-aura-text' : 'text-aura-muted'}`}>
                    {d.label}
                  </span>
                  <span
                    className="rounded px-1.5 py-px font-mono text-[10px] tabular"
                    style={{
                      color: on ? ACCENT_LIGHT_HEX[d.accent] : '#64748B',
                      background: on ? `${color}14` : 'transparent',
                    }}
                  >
                    {on ? d.value : 'OFF'}
                  </span>
                  {isOpen && (
                    <span
                      className="h-1 w-7 rounded-full"
                      style={{
                        background: `linear-gradient(90deg, ${ACCENT_LIGHT_HEX[d.accent]}, ${color})`,
                        boxShadow: `0 0 8px ${color}`,
                      }}
                      aria-hidden
                    />
                  )}
                </div>
              </div>
            );
          })}
          <div className="mt-[37px] h-[3px] w-4 shrink-0 rounded-full bg-aura-border sm:w-6" aria-hidden />
          <FlowTag label="OUT" />
        </div>
        {/* Edge fades hint that the row scrolls */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-aura-surface to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-aura-surface to-transparent" />
      </div>

      {/* Configuration panel of the open effect */}
      <div
        id={panelId}
        className="grid transition-[grid-template-rows,opacity] duration-300 ease-out"
        style={{
          gridTemplateRows: openDef ? '1fr' : '0fr',
          opacity: openDef ? 1 : 0,
        }}
      >
        <div className="overflow-hidden">
          {openDef && (
            <section
              aria-label={`Configuración: ${openDef.label}`}
              className="aura-screen relative overflow-hidden rounded-2xl"
              style={{
                boxShadow: `inset 0 0 0 1px ${ACCENT_HEX[openDef.accent]}55, 0 18px 40px -24px ${ACCENT_HEX[openDef.accent]}`,
              }}
            >
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-px"
                style={{
                  background: `linear-gradient(90deg, transparent, ${ACCENT_LIGHT_HEX[openDef.accent]}, transparent)`,
                }}
                aria-hidden
              />
              <div
                className="pointer-events-none absolute -top-16 left-1/2 h-32 w-2/3 -translate-x-1/2 rounded-full blur-3xl"
                style={{ background: `${ACCENT_HEX[openDef.accent]}22` }}
                aria-hidden
              />
              <header className="relative flex items-center justify-between gap-3 border-b border-aura-border/60 px-4 py-3">
                <div className="min-w-0">
                  <h3 className="font-display flex items-center gap-2 text-base font-bold">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{
                        background: ACCENT_HEX[openDef.accent],
                        boxShadow: `0 0 8px ${ACCENT_HEX[openDef.accent]}`,
                      }}
                    />
                    {openDef.label}
                  </h3>
                  <p className="truncate text-xs text-aura-muted">{openDef.subtitle}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onEnable(openDef.id, false);
                      setOpen(null);
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-b from-[#222936] to-[#1a2029] px-3 text-xs font-semibold text-aura-muted ring-1 ring-aura-border transition hover:text-aura-rose hover:ring-aura-rose/50"
                  >
                    <PowerIcon width={14} height={14} /> Apagar
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpen(null)}
                    aria-label="Cerrar configuración"
                    className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-b from-[#222936] to-[#1a2029] text-aura-muted ring-1 ring-aura-border transition hover:text-aura-text"
                  >
                    <CloseIcon width={16} height={16} />
                  </button>
                </div>
              </header>
              <div className="relative p-4 sm:p-5">{openDef.panel}</div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function FlowTag({ label }: { label: string }) {
  return (
    <div className="aura-screen mt-[28px] flex h-5 shrink-0 items-center gap-1 rounded-md px-1.5 font-mono text-[9px] font-semibold tracking-wider text-aura-muted">
      <span className="h-1 w-1 rounded-full bg-aura-muted/70" aria-hidden />
      {label}
    </div>
  );
}
