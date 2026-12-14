import { useEngineSnapshot } from '../../hooks/useEngine';
import { hzToName } from '../../lib/music';
import { NOTE_NAMES, SCALES, type Brightness, type Tessitura } from '../../types/audio';
import { Button, Chip, ModuleCard, Stat, Toggle } from '../ui/controls';
import { SparkIcon, SpinnerIcon } from '../ui/icons';
import type { Accent } from '../ui/ParamSlider';

const TESSITURA: Record<Tessitura, { label: string; accent: Accent }> = {
  grave: { label: 'Grave', accent: 'violet' },
  media: { label: 'Media', accent: 'blue' },
  aguda: { label: 'Aguda', accent: 'mint' },
};

const BRIGHTNESS: Record<Brightness, { label: string; accent: Accent }> = {
  oscuro: { label: 'Oscuro / Cálido', accent: 'violet' },
  balanceado: { label: 'Balanceado', accent: 'mint' },
  brillante: { label: 'Brillante / Sibilante', accent: 'rose' },
};

interface TimbreCardProps {
  autoAdjust: boolean;
  onAutoAdjust: (v: boolean) => void;
  onApply: () => void;
  rationale: string[];
}

/** Módulo B: diagnostic card of the vocal timbre profile. */
export function TimbreCard({ autoAdjust, onAutoAdjust, onApply, rationale }: TimbreCardProps) {
  const { profile, analyzing } = useEngineSnapshot();

  return (
    <ModuleCard
      title="Analizador de Timbre"
      subtitle="F0 · centroide espectral · dinámica · tonalidad"
      accent="blue"
      right={analyzing ? <SpinnerIcon width={16} height={16} className="text-aura-muted" /> : undefined}
    >
      {!profile && !analyzing && (
        <p className="py-6 text-center text-sm text-aura-muted">
          El diagnóstico aparece aquí al cargar o grabar una voz.
        </p>
      )}
      {analyzing && (
        <div className="grid grid-cols-2 gap-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-[74px] animate-pulse rounded-xl bg-aura-bg/70 ring-1 ring-aura-border" />
          ))}
        </div>
      )}
      {profile && !analyzing && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Chip accent={TESSITURA[profile.tessitura].accent}>Tesitura {TESSITURA[profile.tessitura].label}</Chip>
            <Chip accent={BRIGHTNESS[profile.brightness].accent}>{BRIGHTNESS[profile.brightness].label}</Chip>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Stat
              label="F0 promedio"
              value={profile.f0Median > 0 ? `${profile.f0Median.toFixed(1)} Hz` : '—'}
              hint={
                profile.f0Median > 0 ? (
                  <span className="font-mono">
                    {hzToName(profile.f0Median)} · {hzToName(profile.f0Low)}–{hzToName(profile.f0High)}
                  </span>
                ) : (
                  'sin voz detectada'
                )
              }
            />
            <Stat
              label="Centroide"
              value={`${(profile.spectralCentroid / 1000).toFixed(2)} kHz`}
              hint={<span className="font-mono">&gt;3 kHz: {(profile.highBandRatio * 100).toFixed(1)}%</span>}
            />
            <Stat
              label="Pico / RMS"
              value={`${profile.peakDb.toFixed(1)} dB`}
              hint={<span className="font-mono">RMS {profile.rmsDb.toFixed(1)} dBFS</span>}
              tone={profile.peakDb > -0.3 ? 'rose' : undefined}
            />
            <Stat
              label="Rango dinámico"
              value={`${profile.dynamicRangeDb.toFixed(1)} dB`}
              hint={<span className="font-mono">cresta {profile.crestFactorDb.toFixed(1)} dB</span>}
            />
            <Stat
              label="Sibilancia"
              value={`${(profile.sibilanceRatio * 100).toFixed(2)}%`}
              hint={<span className="font-mono">pico {(profile.sibilancePeakHz / 1000).toFixed(1)} kHz</span>}
            />
            <Stat
              label="Tonalidad"
              value={`${NOTE_NAMES[profile.suggestedKey]} ${profile.suggestedScale === 'major' ? 'Mayor' : 'menor'}`}
              hint={<span className="font-mono">confianza {(profile.keyConfidence * 100).toFixed(0)}%</span>}
            />
          </div>

          <div className="flex flex-col gap-3 rounded-xl bg-aura-blue/5 p-3 ring-1 ring-aura-blue/30">
            <Toggle checked={autoAdjust} onChange={onAutoAdjust} label="Auto-ajustar al cargar" accent="blue" />
            <Button variant="primary" accent="blue" onClick={onApply}>
              <SparkIcon width={16} height={16} /> Auto-Ajustar Efectos al Timbre
            </Button>
            {rationale.length > 0 && (
              <ul className="flex flex-col gap-1.5 text-xs text-aura-muted">
                {rationale.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-aura-blue" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-[11px] text-aura-muted/80">
              Escala sugerida: <span className="font-mono">{SCALES[profile.suggestedScale].label}</span>. Todos los
              valores siguen siendo editables a mano.
            </p>
          </div>
        </div>
      )}
    </ModuleCard>
  );
}
