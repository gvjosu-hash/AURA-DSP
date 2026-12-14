import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import type { DenoiseParams } from '../../types/audio';
import { ModuleCard } from '../ui/controls';
import { ParamSlider } from '../ui/ParamSlider';

interface Props {
  params: DenoiseParams;
  onChange: (patch: Partial<DenoiseParams>) => void;
}

/** Background-noise reduction (spectral, profile learned from the take's pauses). */
export function DenoiseModule({ params: p, onChange, bare }: Props & { bare?: boolean }) {
  const { profile } = useEngineSnapshot();
  const barRef = useRef<HTMLDivElement>(null);
  const txtRef = useRef<HTMLSpanElement>(null);
  const smooth = useRef(0);

  useAnimationFrame(() => {
    const playing = engine.getSnapshot().transport === 'playing';
    const target = playing && p.enabled ? Math.min(0, engine.denoiseReadout.reductionDb) : 0;
    smooth.current += (target - smooth.current) * 0.15;
    if (barRef.current) barRef.current.style.width = `${Math.min(1, -smooth.current / 30) * 100}%`;
    if (txtRef.current) txtRef.current.textContent = smooth.current.toFixed(1);
  });

  const learned = !!profile?.noise;

  return (
    <ModuleCard
      bare={bare}
      title="Reducción de Ruido"
      subtitle="Sustracción espectral · perfil aprendido del silencio"
      accent="blue"
      enabled={p.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2 rounded-xl bg-aura-bg/60 p-3 ring-1 ring-aura-border">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium tracking-wide text-aura-muted uppercase">Perfil de ruido</span>
            <span className={`font-mono ${learned ? 'text-aura-mint' : 'text-aura-muted'}`}>
              {profile
                ? learned
                  ? `aprendido · ${profile.noiseFloorDb.toFixed(0)} dBFS`
                  : 'adaptativo (sin pausas)'
                : '—'}
            </span>
          </div>
          {profile && (
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium tracking-wide text-aura-muted uppercase">Señal / ruido</span>
              <span className="font-mono text-aura-text">{profile.snrDb.toFixed(1)} dB</span>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="w-14 shrink-0 text-[11px] font-medium tracking-wide text-aura-muted uppercase">Atenúa</span>
            <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-aura-bg ring-1 ring-aura-border">
              <div ref={barRef} className="absolute top-0 right-0 h-full rounded-full bg-aura-mint" style={{ width: 0 }} />
            </div>
            <span className="w-12 text-right font-mono text-xs text-aura-text tabular">
              <span ref={txtRef}>0.0</span>
              <span className="text-aura-muted"> dB</span>
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <ParamSlider
            label="Reducción"
            value={p.reductionDb}
            min={0}
            max={30}
            step={0.5}
            unit="dB"
            defaultValue={12}
            format={(v) => v.toFixed(1)}
            onChange={(reductionDb) => onChange({ reductionDb })}
          />
          <ParamSlider
            label="Sensibilidad"
            value={p.sensitivity * 100}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={50}
            onChange={(v) => onChange({ sensitivity: v / 100 })}
          />
        </div>
        <p className="text-[11px] text-aura-muted">
          Más reducción = más silencio entre frases. Si la voz suena “acuosa”, baja la sensibilidad.
        </p>
      </div>
    </ModuleCard>
  );
}
