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
  /** Poeta mode: spoken-voice diagnosis (always adaptive, no musical key). */
  poet?: boolean;
}

/** Módulo B: diagnostic card of the vocal timbre profile. */
export function TimbreCard({ autoAdjust, onAutoAdjust, onApply, rationale, poet }: TimbreCardProps) {
  const { profile, analyzing } = useEngineSnapshot();

  return (
    <ModuleCard
      title={poet ? 'Diagnóstico de la Voz' : 'Analizador de Timbre'}
      subtitle={poet ? 'Tono medio · brillo · dinámica · ruido de fondo' : 'F0 · centroide espectral · dinámica · tonalidad'}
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
            <div key={i} className="aura-screen h-[82px] animate-pulse rounded-xl" />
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
              meter={
                profile.f0Median > 0
                  ? { value: Math.log(profile.f0Median / 70) / Math.log(1000 / 70), accent: TESSITURA[profile.tessitura].accent }
                  : undefined
              }
            />
            <Stat
              label="Centroide"
              value={`${(profile.spectralCentroid / 1000).toFixed(2)} kHz`}
              hint={<span className="font-mono">&gt;3 kHz: {(profile.highBandRatio * 100).toFixed(1)}%</span>}
              meter={{ value: profile.spectralCentroid / 5000, accent: BRIGHTNESS[profile.brightness].accent }}
            />
            <Stat
              label="Pico / RMS"
              value={`${profile.peakDb.toFixed(1)} dB`}
              hint={<span className="font-mono">RMS {profile.rmsDb.toFixed(1)} dBFS</span>}
              tone={profile.peakDb > -0.3 ? 'rose' : undefined}
              meter={{ value: (profile.peakDb + 60) / 60, accent: profile.peakDb > -0.3 ? 'rose' : 'mint' }}
            />
            <Stat
              label="Rango dinámico"
              value={`${profile.dynamicRangeDb.toFixed(1)} dB`}
              hint={<span className="font-mono">cresta {profile.crestFactorDb.toFixed(1)} dB</span>}
              meter={{ value: profile.dynamicRangeDb / 40, accent: 'blue' }}
            />
            <Stat
              label="Sibilancia"
              value={`${(profile.sibilanceRatio * 100).toFixed(2)}%`}
              hint={<span className="font-mono">pico {(profile.sibilancePeakHz / 1000).toFixed(1)} kHz</span>}
              meter={{ value: profile.sibilanceRatio / 0.08, accent: 'violet' }}
            />
            {poet ? (
              <Stat
                label="Ruido de fondo"
                value={`${profile.noiseFloorDb.toFixed(0)} dBFS`}
                hint={<span className="font-mono">SNR {profile.snrDb.toFixed(0)} dB</span>}
                tone={profile.snrDb < 25 ? 'rose' : undefined}
                meter={{ value: profile.snrDb / 60, accent: profile.snrDb < 25 ? 'rose' : 'mint' }}
              />
            ) : (
              <Stat
                label="Tonalidad"
                value={`${NOTE_NAMES[profile.suggestedKey]} ${profile.suggestedScale === 'major' ? 'Mayor' : 'menor'}`}
                hint={<span className="font-mono">confianza {(profile.keyConfidence * 100).toFixed(0)}%</span>}
                meter={{ value: profile.keyConfidence, accent: 'mint' }}
              />
            )}
          </div>

          <div className="relative flex flex-col gap-3 overflow-hidden rounded-2xl bg-gradient-to-b from-aura-blue/10 to-aura-violet/5 p-3.5 shadow-[0_14px_34px_-24px_#2563EB] ring-1 ring-aura-blue/30">
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#60A5FA]/70 to-transparent"
              aria-hidden
            />
            {poet ? (
              <p className="text-sm font-semibold">Cómo se adapta a tu voz</p>
            ) : (
              <>
                <Toggle checked={autoAdjust} onChange={onAutoAdjust} label="Auto-ajustar al cargar" accent="blue" />
                <Button variant="primary" accent="blue" onClick={onApply}>
                  <SparkIcon width={16} height={16} /> Auto-Ajustar Efectos al Timbre
                </Button>
              </>
            )}
            {rationale.length > 0 && (
              <ul className="flex flex-col gap-1.5 text-xs text-aura-muted">
                {rationale.map((r) => (
                  <li key={r} className="flex gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#60A5FA] shadow-[0_0_6px_#2563EB]" />
                    <span>{r}</span>
                  </li>
                ))}
              </ul>
            )}
            {poet ? (
              <p className="text-[11px] text-aura-muted/80">
                Nivel, filtro, de-esser y tono medio se calculan de tu grabación; los controles de la voz hablada
                siguen siendo tuyos.
              </p>
            ) : (
              <p className="text-[11px] text-aura-muted/80">
                Escala sugerida: <span className="font-mono">{SCALES[profile.suggestedScale].label}</span>. Todos los
                valores siguen siendo editables a mano.
              </p>
            )}
          </div>
        </div>
      )}
    </ModuleCard>
  );
}
