import { delayTimeSec } from '../../audio/engine/inserts/DelayInsert';
import { DELAY_DIVISIONS, type DelayDivision, type DelayParams, type ReverbParams } from '../../types/audio';
import { ModuleCard, Segmented, Toggle } from '../ui/controls';
import { ParamSlider } from '../ui/ParamSlider';

const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)}k` : v.toFixed(0));
const pct = (v: number) => `${Math.round(v * 100)}`;

const DIVISIONS = (Object.keys(DELAY_DIVISIONS) as DelayDivision[]).map((d) => ({ value: d, label: d }));

/** Módulo D.2: tempo-synced filtered delay. */
export function DelayModule({
  params: p,
  bpm,
  onChange,
  bare,
}: {
  params: DelayParams;
  bpm: number;
  onChange: (patch: Partial<DelayParams>) => void;
  bare?: boolean;
}) {
  const effectiveMs = delayTimeSec(p, bpm) * 1000;
  return (
    <ModuleCard
      bare={bare}
      title="Delay Adaptativo"
      subtitle={`Sync ${bpm} BPM · filtro en la realimentación`}
      accent="violet"
      enabled={p.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between gap-3">
          <Toggle checked={p.sync} onChange={(sync) => onChange({ sync })} label="Sync a BPM" accent="violet" />
          <span className="font-mono text-sm text-aura-text tabular">
            {effectiveMs.toFixed(0)}
            <span className="text-xs text-aura-muted"> ms</span>
          </span>
        </div>
        {p.sync ? (
          <Segmented
            options={DIVISIONS}
            value={p.division}
            onChange={(division) => onChange({ division })}
            accent="violet"
            mono
            ariaLabel="División rítmica"
          />
        ) : (
          <ParamSlider
            label="Time"
            value={p.timeMs}
            min={20}
            max={2000}
            log
            step={1}
            unit="ms"
            accent="violet"
            onChange={(timeMs) => onChange({ timeMs })}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <ParamSlider
            label="Feedback"
            value={p.feedback}
            min={0}
            max={0.9}
            step={0.01}
            unit="%"
            accent="violet"
            format={pct}
            defaultValue={0.32}
            onChange={(feedback) => onChange({ feedback })}
          />
          <ParamSlider
            label="Filtro FB (LPF)"
            value={p.filterHz}
            min={800}
            max={12000}
            log
            step={10}
            unit="Hz"
            accent="violet"
            format={hz}
            onChange={(filterHz) => onChange({ filterHz })}
          />
          <ParamSlider
            label="Mix"
            value={p.mix}
            min={0}
            max={1}
            step={0.01}
            unit="%"
            accent="violet"
            format={pct}
            defaultValue={0.16}
            onChange={(mix) => onChange({ mix })}
          />
        </div>
      </div>
    </ModuleCard>
  );
}

/** Módulo D.3: convolution reverb with procedurally generated IR. */
export function ReverbModule({
  params: p,
  onChange,
  bare,
}: {
  params: ReverbParams;
  onChange: (patch: Partial<ReverbParams>) => void;
  bare?: boolean;
}) {
  return (
    <ModuleCard
      bare={bare}
      title="Reverb Adaptativo"
      subtitle="IR estéreo generada en memoria · sin descargas"
      accent="violet"
      enabled={p.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ParamSlider
          label="Size / Decay"
          value={p.decaySec}
          min={0.3}
          max={6}
          log
          step={0.05}
          unit="s"
          accent="violet"
          format={(v) => v.toFixed(2)}
          onChange={(decaySec) => onChange({ decaySec })}
        />
        <ParamSlider
          label="Pre-Delay"
          value={p.preDelayMs}
          min={0}
          max={150}
          step={1}
          unit="ms"
          accent="violet"
          onChange={(preDelayMs) => onChange({ preDelayMs })}
        />
        <ParamSlider
          label="Damping (HF)"
          value={p.dampingHz}
          min={1500}
          max={14000}
          log
          step={50}
          unit="Hz"
          accent="violet"
          format={hz}
          onChange={(dampingHz) => onChange({ dampingHz })}
        />
        <ParamSlider
          label="Low Cut cola"
          value={p.lowCutHz}
          min={40}
          max={600}
          log
          step={5}
          unit="Hz"
          accent="violet"
          format={hz}
          onChange={(lowCutHz) => onChange({ lowCutHz })}
        />
        <ParamSlider
          label="Mix"
          value={p.mix}
          min={0}
          max={1}
          step={0.01}
          unit="%"
          accent="violet"
          format={pct}
          defaultValue={0.22}
          onChange={(mix) => onChange({ mix })}
        />
      </div>
    </ModuleCard>
  );
}
