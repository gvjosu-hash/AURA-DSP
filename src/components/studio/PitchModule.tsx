import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine } from '../../hooks/useEngine';
import { midiToName } from '../../lib/music';
import { NOTE_NAMES, SCALES, scaleMask, type KeyIndex, type PitchParams, type ScaleId } from '../../types/audio';
import { ModuleCard, Segmented } from '../ui/controls';
import { ParamSlider } from '../ui/ParamSlider';

interface PitchModuleProps {
  params: PitchParams;
  onChange: (patch: Partial<PitchParams>) => void;
}

const SCALE_OPTIONS = (Object.keys(SCALES) as ScaleId[]).map((id) => ({
  value: id,
  label: SCALES[id].label,
}));

/** Módulo C: key/scale, retune speed, amount and the live "detected → corrected" readout. */
export function PitchModule({ params, onChange, bare }: PitchModuleProps & { bare?: boolean }) {
  const detRef = useRef<HTMLSpanElement>(null);
  const tgtRef = useRef<HTMLSpanElement>(null);
  const centsRef = useRef<HTMLSpanElement>(null);
  const needleRef = useRef<SVGGElement>(null);
  const outNeedleRef = useRef<SVGGElement>(null);
  const zoneRef = useRef<SVGPathElement>(null);
  const confRef = useRef<HTMLDivElement>(null);
  const smooth = useRef({ det: 0, out: 0, lastVoiced: 0 });
  const mask = scaleMask(params.key, params.scale);

  useAnimationFrame(() => {
    const r = engine.pitchReadout;
    const playing = engine.getSnapshot().transport === 'playing';
    const now = performance.now();
    const voiced = playing && r.detectedMidi !== null && r.targetMidi !== null;
    if (voiced) smooth.current.lastVoiced = now;
    const show = voiced || now - smooth.current.lastVoiced < 250;
    if (!detRef.current || !tgtRef.current || !centsRef.current || !needleRef.current || !outNeedleRef.current) return;
    if (voiced) {
      const det = r.detectedMidi!;
      const tgt = r.targetMidi!;
      const out = r.outputMidi ?? det;
      detRef.current.textContent = midiToName(det);
      tgtRef.current.textContent = params.enabled ? midiToName(tgt) : midiToName(det);
      const offset = (det - tgt) * 100;
      centsRef.current.textContent = `${offset >= 0 ? '+' : ''}${offset.toFixed(0)}¢`;
      smooth.current.det += ((det - tgt) * 100 - smooth.current.det) * 0.35;
      smooth.current.out += ((out - tgt) * 100 - smooth.current.out) * 0.35;
    }
    if (!show) {
      detRef.current.textContent = '—';
      tgtRef.current.textContent = '—';
      centsRef.current.textContent = '';
      smooth.current.det *= 0.85;
      smooth.current.out *= 0.85;
    }
    const rot = (c: number) => `rotate(${(Math.max(-50, Math.min(50, c)) / 50) * 80}deg)`;
    needleRef.current.style.transform = rot(smooth.current.det);
    needleRef.current.style.opacity = show ? '1' : '0.3';
    outNeedleRef.current.style.transform = rot(smooth.current.out);
    outNeedleRef.current.style.opacity = show && params.enabled ? '1' : '0';
    if (zoneRef.current) zoneRef.current.style.opacity = show && Math.abs(smooth.current.out) < 6 ? '1' : '0.25';
    if (confRef.current) confRef.current.style.width = `${(playing ? r.confidence : 0) * 100}%`;
  });

  return (
    <ModuleCard
      bare={bare}
      title="Afinación Vocal"
      subtitle="YIN + TD-PSOLA · en tiempo real en tu dispositivo"
      accent="blue"
      enabled={params.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="flex flex-col gap-5">
        {/* Live readout: semicircular tuner */}
        <div className="aura-screen relative overflow-hidden rounded-2xl px-4 pt-3 pb-4">
          <div
            className="pointer-events-none absolute -top-10 left-1/2 h-40 w-3/4 -translate-x-1/2 rounded-full bg-aura-blue/10 blur-3xl"
            aria-hidden
          />
          <svg viewBox="0 0 200 112" className="relative mx-auto block w-full max-w-[340px]" aria-hidden>
            <defs>
              <linearGradient id="tuner-arc" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0" stopColor="#F43F5E" stopOpacity="0.55" />
                <stop offset="0.38" stopColor="#2563EB" stopOpacity="0.55" />
                <stop offset="0.5" stopColor="#10B981" />
                <stop offset="0.62" stopColor="#2563EB" stopOpacity="0.55" />
                <stop offset="1" stopColor="#F43F5E" stopOpacity="0.55" />
              </linearGradient>
              <filter id="tuner-glow" x="-50%" y="-50%" width="200%" height="200%">
                <feGaussianBlur stdDeviation="2.2" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            {/* Track + coloured arc (−50¢ … +50¢ spans 160°) */}
            <path d={arcPath(84, -80, 80)} fill="none" stroke="#1C222B" strokeWidth="10" strokeLinecap="round" />
            <path d={arcPath(84, -80, 80)} fill="none" stroke="url(#tuner-arc)" strokeWidth="3" strokeLinecap="round" />
            <path
              ref={zoneRef}
              d={arcPath(84, -9.6, 9.6)}
              fill="none"
              stroke="#10B981"
              strokeWidth="10"
              strokeLinecap="round"
              opacity="0.25"
              filter="url(#tuner-glow)"
              style={{ transition: 'opacity 200ms' }}
            />
            {/* Ticks */}
            {Array.from({ length: 21 }, (_, i) => {
              const c = -50 + i * 5;
              const a = ((c / 50) * 80 * Math.PI) / 180;
              const major = c % 25 === 0;
              const r0 = major ? 70 : 74;
              return (
                <line
                  key={c}
                  x1={100 + Math.sin(a) * r0}
                  y1={100 - Math.cos(a) * r0}
                  x2={100 + Math.sin(a) * 77}
                  y2={100 - Math.cos(a) * 77}
                  stroke={c === 0 ? '#10B981' : major ? '#64748B' : '#30363D'}
                  strokeWidth={major ? 1.5 : 1}
                />
              );
            })}
            {[-50, -25, 25, 50].map((c) => {
              const a = ((c / 50) * 80 * Math.PI) / 180;
              return (
                <text
                  key={c}
                  x={100 + Math.sin(a) * 61}
                  y={100 - Math.cos(a) * 61 + 3}
                  textAnchor="middle"
                  fontSize="7"
                  fill="#64748B"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {c > 0 ? `+${c}` : c}
                </text>
              );
            })}
            {/* Detected needle (grey) */}
            <g ref={needleRef} style={{ transformOrigin: '100px 100px', transform: 'rotate(0deg)', opacity: 0.3 }}>
              <line x1="100" y1="100" x2="100" y2="24" stroke="#94A3B8" strokeWidth="1.5" strokeLinecap="round" />
            </g>
            {/* Corrected needle (blue, glowing) */}
            <g ref={outNeedleRef} style={{ transformOrigin: '100px 100px', transform: 'rotate(0deg)', opacity: 0 }}>
              <path d="M100 18 L103 100 L97 100 Z" fill="#60A5FA" filter="url(#tuner-glow)" />
            </g>
            <circle cx="100" cy="100" r="7" fill="#161B22" stroke="#30363D" strokeWidth="1.5" />
            <circle cx="100" cy="100" r="2.5" fill="#60A5FA" />
          </svg>

          <div className="relative -mt-1 flex items-center justify-center gap-3 font-mono text-3xl font-semibold tabular sm:text-4xl">
            <span ref={detRef} className="min-w-[3ch] text-right text-aura-muted">
              —
            </span>
            <span className="text-xl text-[#60A5FA]">→</span>
            <span ref={tgtRef} className="min-w-[3ch] text-aura-text" style={{ textShadow: '0 0 18px rgb(96 165 250 / 0.55)' }}>
              —
            </span>
            <span ref={centsRef} className="w-14 text-sm text-aura-muted" />
          </div>
          <div className="relative mt-2 flex items-center justify-center gap-4 font-mono text-[10px] text-aura-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full bg-aura-muted" /> detectado
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full bg-[#60A5FA] shadow-[0_0_6px_#2563EB]" /> corregido
            </span>
          </div>
          <div className="relative mt-3 flex items-center gap-2">
            <span className="aura-label !text-[9px]">Confianza</span>
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-aura-surface" aria-hidden>
              <div
                ref={confRef}
                className="h-full rounded-full bg-gradient-to-r from-aura-blue to-[#60A5FA] transition-[width] duration-100"
              />
            </div>
          </div>
        </div>

        {/* Key */}
        <div>
          <div className="aura-label mb-2">Tonalidad</div>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12" role="radiogroup" aria-label="Tonalidad">
            {NOTE_NAMES.map((n, i) => {
              const active = params.key === i;
              const inScale = (mask >> i) & 1;
              return (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onChange({ key: i as KeyIndex })}
                  className={`relative h-11 rounded-lg font-mono text-sm font-semibold transition ${
                    active
                      ? 'bg-gradient-to-b from-[#3B82F6] to-aura-blue text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_0_18px_-4px_#2563EB]'
                      : n.includes('#')
                        ? 'bg-gradient-to-b from-[#12161D] to-[#0B0E13] text-aura-muted ring-1 ring-aura-border hover:text-aura-text'
                        : 'bg-gradient-to-b from-[#232A35] to-[#1A2029] text-aura-text shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-aura-border hover:brightness-125'
                  }`}
                >
                  {n}
                  {inScale === 1 && !active && (
                    <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-[#60A5FA] shadow-[0_0_4px_#2563EB]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scale */}
        <div>
          <div className="aura-label mb-2">Escala</div>
          <div className="hidden sm:block">
            <Segmented options={SCALE_OPTIONS} value={params.scale} onChange={(scale) => onChange({ scale })} size="sm" />
          </div>
          <select
            className="aura-screen h-11 w-full rounded-lg px-3 text-sm sm:hidden"
            value={params.scale}
            onChange={(e) => onChange({ scale: e.target.value as ScaleId })}
            aria-label="Escala"
          >
            {SCALE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ParamSlider
            label="Retune Speed"
            value={params.retuneMs}
            min={0}
            max={100}
            step={1}
            unit="ms"
            defaultValue={25}
            format={(v) => (v === 0 ? '0 · ROBO' : v.toFixed(0))}
            onChange={(retuneMs) => onChange({ retuneMs })}
          />
          <ParamSlider
            label="Amount"
            value={params.amount * 100}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={100}
            onChange={(v) => onChange({ amount: v / 100 })}
          />
        </div>
      </div>
    </ModuleCard>
  );
}

/** SVG arc around (100,100) between two angles in degrees (0 = straight up, clockwise). */
function arcPath(r: number, fromDeg: number, toDeg: number): string {
  const p = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(100 + Math.sin(a) * r).toFixed(2)} ${(100 - Math.cos(a) * r).toFixed(2)}`;
  };
  return `M ${p(fromDeg)} A ${r} ${r} 0 0 1 ${p(toDeg)}`;
}
