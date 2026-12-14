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
  const needleRef = useRef<HTMLDivElement>(null);
  const outNeedleRef = useRef<HTMLDivElement>(null);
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
    const pos = (c: number) => `${50 + Math.max(-50, Math.min(50, c))}%`;
    needleRef.current.style.left = pos(smooth.current.det);
    needleRef.current.style.opacity = show ? '1' : '0.25';
    outNeedleRef.current.style.left = pos(smooth.current.out);
    outNeedleRef.current.style.opacity = show && params.enabled ? '1' : '0';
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
        {/* Live readout */}
        <div className="rounded-xl bg-aura-bg p-4 ring-1 ring-aura-border">
          <div className="flex items-center justify-center gap-3 font-mono text-3xl font-semibold tabular sm:text-4xl">
            <span ref={detRef} className="min-w-[3ch] text-right text-aura-muted">
              —
            </span>
            <span className="text-xl text-aura-blue">→</span>
            <span ref={tgtRef} className="min-w-[3ch] text-aura-text">
              —
            </span>
            <span ref={centsRef} className="w-14 text-sm text-aura-muted" />
          </div>
          <div className="relative mt-4 h-6">
            <div className="absolute inset-x-0 top-1/2 h-px bg-aura-border" />
            {[-50, -25, 0, 25, 50].map((c) => (
              <div
                key={c}
                className={`absolute top-1/2 w-px -translate-y-1/2 ${c === 0 ? 'h-6 bg-aura-mint' : 'h-2.5 bg-aura-border'}`}
                style={{ left: `${50 + c}%` }}
              />
            ))}
            <div
              ref={needleRef}
              className="absolute top-1/2 h-4 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-aura-muted"
              style={{ left: '50%' }}
              title="Tono detectado"
            />
            <div
              ref={outNeedleRef}
              className="absolute top-1/2 h-5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-aura-blue shadow-[0_0_10px_#2563EB]"
              style={{ left: '50%' }}
              title="Tono corregido"
            />
          </div>
          <div className="mt-1 flex justify-between font-mono text-[10px] text-aura-muted">
            <span>−50¢</span>
            <span>detectado · corregido</span>
            <span>+50¢</span>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-aura-surface" aria-hidden>
            <div ref={confRef} className="h-full bg-aura-blue/60 transition-[width] duration-100" />
          </div>
        </div>

        {/* Key */}
        <div>
          <div className="mb-1.5 text-xs font-medium tracking-wide text-aura-muted uppercase">Tonalidad</div>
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
                      ? 'bg-aura-blue text-white shadow-[0_0_16px_-4px_#2563EB]'
                      : n.includes('#')
                        ? 'bg-aura-bg text-aura-muted ring-1 ring-aura-border hover:text-aura-text'
                        : 'bg-aura-raised text-aura-text ring-1 ring-aura-border hover:brightness-125'
                  }`}
                >
                  {n}
                  {inScale === 1 && !active && (
                    <span className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-aura-blue" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scale */}
        <div>
          <div className="mb-1.5 text-xs font-medium tracking-wide text-aura-muted uppercase">Escala</div>
          <div className="hidden sm:block">
            <Segmented options={SCALE_OPTIONS} value={params.scale} onChange={(scale) => onChange({ scale })} size="sm" />
          </div>
          <select
            className="h-11 w-full rounded-lg bg-aura-bg px-3 text-sm ring-1 ring-aura-border sm:hidden"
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
