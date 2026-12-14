import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine } from '../../hooks/useEngine';
import type { DynamicsParams } from '../../types/audio';
import { ModuleCard, Toggle } from '../ui/controls';
import { ParamSlider } from '../ui/ParamSlider';

interface Props {
  params: DynamicsParams;
  onChange: (patch: Partial<DynamicsParams>) => void;
}

const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)}k` : v.toFixed(0));

function GRMeter({ label, read }: { label: string; read: () => number }) {
  const barRef = useRef<HTMLDivElement>(null);
  const txtRef = useRef<HTMLSpanElement>(null);
  useAnimationFrame(() => {
    const gr = Math.min(0, read());
    if (barRef.current) barRef.current.style.width = `${Math.min(1, -gr / 20) * 100}%`;
    if (txtRef.current) txtRef.current.textContent = gr.toFixed(1);
  });
  return (
    <div className="flex items-center gap-2">
      <span className="w-14 shrink-0 text-[11px] font-medium tracking-wide text-aura-muted uppercase">{label}</span>
      <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-aura-bg ring-1 ring-aura-border">
        <div ref={barRef} className="absolute top-0 right-0 h-full rounded-full bg-[#EAB308]" style={{ width: 0 }} />
      </div>
      <span className="w-12 text-right font-mono text-xs text-aura-text tabular">
        <span ref={txtRef}>0.0</span>
        <span className="text-aura-muted"> dB</span>
      </span>
    </div>
  );
}

/** Módulo D.1: HPF, split-band de-esser and vocal compressor. */
export function DynamicsModule({ params: p, onChange, bare }: Props & { bare?: boolean }) {
  return (
    <ModuleCard
      bare={bare}
      title="Limpieza y Dinámica"
      subtitle="HPF · De-esser multibanda · Compresor vocal"
      accent="blue"
      enabled={p.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2 rounded-xl bg-aura-bg/60 p-3 ring-1 ring-aura-border">
          <GRMeter label="Comp GR" read={() => engine.compressorReductionDb} />
          <GRMeter label="De-ess" read={() => engine.deEsserReductionDb} />
        </div>

        <ParamSlider
          label="High-Pass"
          value={p.hpfHz}
          min={40}
          max={300}
          log
          step={1}
          unit="Hz"
          defaultValue={100}
          format={hz}
          onChange={(hpfHz) => onChange({ hpfHz })}
        />

        <div className="flex flex-col gap-4 rounded-xl border border-aura-border/70 p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">De-esser / Brillo</span>
            <Toggle checked={p.deEsserEnabled} onChange={(deEsserEnabled) => onChange({ deEsserEnabled })} />
          </div>
          <div className={`grid gap-4 sm:grid-cols-2 ${p.deEsserEnabled ? '' : 'pointer-events-none opacity-40'}`}>
            <ParamSlider
              label="Frecuencia"
              value={p.deEsserHz}
              min={4000}
              max={9000}
              step={50}
              unit="Hz"
              format={hz}
              onChange={(deEsserHz) => onChange({ deEsserHz })}
            />
            <ParamSlider
              label="Umbral"
              value={p.deEsserThresholdDb}
              min={-50}
              max={0}
              step={0.5}
              unit="dB"
              format={(v) => v.toFixed(1)}
              onChange={(deEsserThresholdDb) => onChange({ deEsserThresholdDb })}
            />
            <ParamSlider
              label="Recorte brillo"
              value={p.brightnessCutDb}
              min={-9}
              max={0}
              step={0.5}
              unit="dB"
              format={(v) => v.toFixed(1)}
              onChange={(brightnessCutDb) => onChange({ brightnessCutDb })}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ParamSlider
            label="Threshold"
            value={p.compThresholdDb}
            min={-50}
            max={0}
            step={0.5}
            unit="dB"
            format={(v) => v.toFixed(1)}
            onChange={(compThresholdDb) => onChange({ compThresholdDb })}
          />
          <ParamSlider
            label="Ratio"
            value={p.compRatio}
            min={1}
            max={12}
            step={0.5}
            format={(v) => `${v.toFixed(1)}:1`}
            onChange={(compRatio) => onChange({ compRatio })}
          />
          <ParamSlider
            label="Attack"
            value={p.compAttackMs}
            min={1}
            max={80}
            log
            step={0.5}
            unit="ms"
            format={(v) => v.toFixed(1)}
            onChange={(compAttackMs) => onChange({ compAttackMs })}
          />
          <ParamSlider
            label="Release"
            value={p.compReleaseMs}
            min={30}
            max={800}
            log
            step={1}
            unit="ms"
            onChange={(compReleaseMs) => onChange({ compReleaseMs })}
          />
          <ParamSlider
            label="Make-up"
            value={p.makeupDb}
            min={0}
            max={24}
            step={0.5}
            unit="dB"
            format={(v) => `+${v.toFixed(1)}`}
            onChange={(makeupDb) => onChange({ makeupDb })}
          />
        </div>
      </div>
    </ModuleCard>
  );
}
