import { INTENSITY_LABEL, type Intensity } from '../../audio/engine/AdaptiveSpaceChain';
import { delayTimeSec } from '../../audio/engine/inserts/DelayInsert';
import { engine } from '../../hooks/useEngine';
import { NOTE_NAMES, SCALES, scaleMask, type ChainParams } from '../../types/audio';
import { AutoTuneIcon, DelayIcon, DynamicsIcon, NoiseIcon, ReverbIcon, TuneIcon } from '../ui/icons';
import { CircleRack, type CircleDef } from './CircleRack';
import { AutoTuneModule } from './AutoTuneModule';
import { DenoiseModule } from './DenoiseModule';
import { DynamicsModule } from './DynamicsModule';
import { PitchModule } from './PitchModule';
import { DelayModule, ReverbModule } from './SpaceModules';

type FxId = 'denoise' | 'pitch' | 'autotune' | 'dynamics' | 'delay' | 'reverb';

interface EffectsRackProps {
  intensity: Intensity;
  onIntensity: (level: Intensity) => void;
  params: ChainParams;
  bpm: number;
  onPatch: <K extends FxId>(section: K, patch: Partial<ChainParams[K]>) => void;
}

/**
 * FX rack: one circle per insert, in signal-flow order, in a horizontally swipeable row under the track.
 * Tap grammar (see lib/fxTap.ts): 1 tap activates + opens · tap again closes · 2 taps deactivate.
 */
export function EffectsRack({ params, bpm, onPatch, intensity, onIntensity }: EffectsRackProps) {
  const playing = () => engine.getSnapshot().transport === 'playing' && engine.getSnapshot().monitor === 'processed';

  const defs: CircleDef<FxId>[] = [
    {
      id: 'denoise',
      enabled: params.denoise.enabled,
      label: 'Ruido',
      subtitle:
        params.denoise.mode === 'ia'
          ? 'Reducción de ruido con IA (DeepFilterNet3)'
          : 'Reducción espectral del ruido de fondo',
      accent: 'mint',
      icon: <NoiseIcon width={24} height={24} />,
      value:
        params.denoise.mode === 'ia'
          ? `IA ${Math.round(params.denoise.aiMix * 100)}%`
          : `−${params.denoise.reductionDb.toFixed(0)} dB`,
      activity: () => {
        if (!playing()) return 0;
        if (params.denoise.mode === 'ia' && engine.getSnapshot().ai.denoise.status === 'ready')
          return params.denoise.aiMix;
        return Math.min(1, -engine.denoiseReadout.reductionDb / 15);
      },
      panel: <DenoiseModule bare params={params.denoise} onChange={(p) => onPatch('denoise', p)} />,
    },
    {
      id: 'pitch',
      enabled: params.pitch.enabled,
      label: 'Afinación',
      subtitle: params.autotune.enabled
        ? 'En pausa: el Auto-Tune está activo y tiene prioridad'
        : 'YIN + TD-PSOLA en tiempo real',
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
      id: 'autotune',
      enabled: params.autotune.enabled,
      label: 'Auto-Tune',
      subtitle: 'Notas a elección · humanize · flex-tune · transposición · vibrato',
      accent: 'blue',
      icon: <AutoTuneIcon width={24} height={24} />,
      value:
        (params.autotune.retuneMs === 0 ? 'Robot' : `${params.autotune.retuneMs.toFixed(0)} ms`) +
        (params.autotune.transpose ? ` ${params.autotune.transpose > 0 ? '+' : ''}${params.autotune.transpose}` : ''),
      activity: () => {
        const r = engine.autotuneReadout;
        if (!playing() || r.detectedMidi === null || r.outputMidi === null) return 0;
        return Math.min(1, Math.abs(r.outputMidi - r.detectedMidi) / 0.5);
      },
      panel: (
        <AutoTuneModule
          bare
          params={params.autotune}
          tunerMask={scaleMask(params.pitch.key, params.pitch.scale)}
          onChange={(p) => onPatch('autotune', p)}
        />
      ),
    },
    {
      id: 'dynamics',
      enabled: params.dynamics.enabled,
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
      enabled: params.delay.enabled,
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
      enabled: params.reverb.enabled,
      label: 'Reverb',
      subtitle: 'IR estéreo generada en memoria',
      accent: 'violet',
      icon: <ReverbIcon width={24} height={24} />,
      value: `${params.reverb.decaySec.toFixed(1)} s`,
      activity: () => params.reverb.mix,
      panel: <ReverbModule bare params={params.reverb} onChange={(p) => onPatch('reverb', p)} />,
    },
  ];

  return (
    <CircleRack
      title="Cadena de efectos"
      ariaLabel="Efectos: un toque activa y abre la configuración, otro toque la cierra, doble toque desactiva"
      defs={defs}
      onEnable={(id, enabled) => onPatch(id, { enabled } as Partial<ChainParams[FxId]>)}
      header={
        <div className="flex items-center gap-3">
          <span className="aura-label shrink-0">Intensidad</span>
          <div
            className="aura-screen flex flex-1 gap-1 rounded-xl p-1"
            role="radiogroup"
            aria-label="Intensidad de los efectos"
          >
            {(Object.keys(INTENSITY_LABEL) as Intensity[]).map((lv, i) => {
              const active = intensity === lv;
              return (
                <button
                  key={lv}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onIntensity(lv)}
                  className={`flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                    active ? 'text-white' : 'text-aura-muted hover:text-aura-text'
                  }`}
                  style={
                    active
                      ? {
                          background:
                            lv === 'potente'
                              ? 'linear-gradient(180deg, #A78BFA, #7C3AED)'
                              : 'linear-gradient(180deg, #60A5FA, #2563EB)',
                          boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 4px 14px -6px ${lv === 'potente' ? '#7C3AED' : '#2563EB'}`,
                        }
                      : undefined
                  }
                >
                  <span className="flex items-end gap-px" aria-hidden>
                    {[0, 1, 2].map((b) => (
                      <span
                        key={b}
                        className="w-[3px] rounded-sm"
                        style={{
                          height: 4 + b * 3,
                          background: b <= i ? 'currentColor' : 'rgb(148 163 184 / 0.3)',
                        }}
                      />
                    ))}
                  </span>
                  {INTENSITY_LABEL[lv]}
                </button>
              );
            })}
          </div>
        </div>
      }
    />
  );
}
