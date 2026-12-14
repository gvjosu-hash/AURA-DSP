import { useCallback, useEffect, useRef, useState } from 'react';
import {
  INTENSITY_LABEL,
  applyIntensity,
  computeAdaptiveParams,
  resetIntensityFields,
  type Intensity,
} from './audio/engine/AdaptiveSpaceChain';
import { DEFAULT_BPM, DEFAULT_PARAMS } from './audio/engine/defaults';
import { ABSwitch, PlayAsButton, useTransportShortcuts } from './components/studio/ABMonitor';
import { EffectsRack } from './components/studio/EffectsRack';
import { Header } from './components/studio/Header';
import { Meters } from './components/studio/Meters';
import { SourcePanel } from './components/studio/SourcePanel';
import { SpectrumView } from './components/studio/SpectrumView';
import { TimbreCard } from './components/studio/TimbreCard';
import { WaveformView } from './components/studio/WaveformView';
import { ModuleCard } from './components/ui/controls';
import { ParamSlider } from './components/ui/ParamSlider';
import { CloseIcon } from './components/ui/icons';
import { engine, useEngineSnapshot } from './hooks/useEngine';
import type { BitDepth, ChainParams } from './types/audio';

type Section = 'denoise' | 'pitch' | 'autotune' | 'dynamics' | 'delay' | 'reverb';

export default function App() {
  const snap = useEngineSnapshot();
  const [intensity, setIntensity] = useState<Intensity>('equilibrado');
  const [params, setParams] = useState<ChainParams>(() => applyIntensity(DEFAULT_PARAMS, 'equilibrado'));
  const intensityRef = useRef(intensity);
  intensityRef.current = intensity;
  const [bpm, setBpm] = useState(DEFAULT_BPM);
  const [autoAdjust, setAutoAdjust] = useState(true);
  const [rationale, setRationale] = useState<string[]>([]);
  const [bitDepth, setBitDepth] = useState<BitDepth>(24);
  const [notice, setNotice] = useState<string | null>(null);
  const autoRef = useRef(autoAdjust);
  autoRef.current = autoAdjust;
  useTransportShortcuts();
  const paramsRef = useRef(params);
  paramsRef.current = params;

  // Unlock audio on the first user gesture (autoplay policies / iOS).
  useEffect(() => {
    const unlock = () => void engine.init().catch(() => undefined);
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // Push parameter changes to the engine (the engine diffs internally).
  useEffect(() => engine.applyParams(params), [params]);
  useEffect(() => engine.setBpm(bpm), [bpm]);

  const applyAdaptive = useCallback(() => {
    const profile = engine.getSnapshot().profile;
    if (!profile) return;
    const res = computeAdaptiveParams(profile, paramsRef.current);
    const level = intensityRef.current;
    setRationale([...res.rationale, `Intensidad ${INTENSITY_LABEL[level]}: escala la limpieza, la compresión y el espacio.`]);
    setParams(applyIntensity(res.params, level));
  }, []);

  // Módulo B → D: auto-adjust the chain whenever a new profile arrives.
  useEffect(() => {
    if (snap.profile && autoRef.current) applyAdaptive();
    if (!snap.profile) setRationale([]);
  }, [snap.profile, applyAdaptive]);

  const changeIntensity = useCallback(
    (level: Intensity) => {
      setIntensity(level);
      intensityRef.current = level;
      if (engine.getSnapshot().profile) applyAdaptive();
      else setParams((prev) => applyIntensity(resetIntensityFields(prev), level));
    },
    [applyAdaptive],
  );

  const patch = useCallback(<K extends Section>(section: K, p: Partial<ChainParams[K]>) => {
    setParams((prev) => ({ ...prev, [section]: { ...prev[section], ...p } }));
  }, []);

  const onExport = async () => {
    const res = await engine.exportWav(bitDepth);
    if (res) {
      setNotice(
        `WAV exportado · 44.1 kHz / ${bitDepth}-bit · ${res.durationSec.toFixed(1)} s · pico ${res.peakDb.toFixed(1)} dBFS`,
      );
    }
  };

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  return (
    <div className="min-h-dvh">
      <Header
        canExport={snap.duration > 0}
        exporting={snap.exporting}
        bitDepth={bitDepth}
        onBitDepth={setBitDepth}
        onExport={onExport}
      />

      <main className="safe-bottom mx-auto grid max-w-7xl grid-cols-1 gap-4 px-3 py-4 sm:px-6 sm:py-6 lg:grid-cols-12">
        {/* Mobile: one column in workflow order (display:contents + order). Desktop: two independent stacks. */}
        <div className="contents lg:col-span-4 lg:flex lg:flex-col lg:gap-4">
          <div className="order-1">
            <SourcePanel bpm={bpm} onBpm={setBpm} />
          </div>
          <div className="order-4">
            <TimbreCard
              autoAdjust={autoAdjust}
              onAutoAdjust={setAutoAdjust}
              onApply={applyAdaptive}
              rationale={rationale}
            />
          </div>
        </div>

        <div className="contents lg:col-span-8 lg:flex lg:flex-col lg:gap-4">
          <div className="order-2">
            <ModuleCard title="Pista Vocal" subtitle={snap.clipName ?? 'Sin audio cargado'} accent="blue">
              <div className="flex flex-col gap-5">
                <WaveformView />
                <div className="relative pt-4">
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-aura-border to-transparent"
                    aria-hidden
                  />
                  <EffectsRack
                    params={params}
                    bpm={bpm}
                    onPatch={patch}
                    intensity={intensity}
                    onIntensity={changeIntensity}
                  />
                </div>
              </div>
            </ModuleCard>
          </div>
          <div className="order-3">
            <ModuleCard
              title="Monitor"
              subtitle={snap.monitor === 'original' ? 'Escuchando: original sin editar' : 'Escuchando: cadena con efectos'}
              accent="violet"
              right={<ABSwitch />}
            >
              <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
                <PlayAsButton mode="processed" label="Escuchar con efectos" className="sm:flex-1" />
                <PlayAsButton mode="original" label="Escuchar original" className="sm:flex-1" />
              </div>
              <div className="flex h-48 gap-3 sm:h-56">
                <div className="min-w-0 flex-1">
                  <SpectrumView />
                </div>
                <Meters />
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <ParamSlider
                  label="Ganancia de entrada"
                  value={params.inputGainDb}
                  min={-24}
                  max={24}
                  step={0.5}
                  unit="dB"
                  defaultValue={0}
                  format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
                  onChange={(inputGainDb) => setParams((prev) => ({ ...prev, inputGainDb }))}
                />
                <ParamSlider
                  label="Salida"
                  value={params.outputGainDb}
                  min={-24}
                  max={12}
                  step={0.5}
                  unit="dB"
                  accent="violet"
                  defaultValue={0}
                  format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
                  onChange={(outputGainDb) => setParams((prev) => ({ ...prev, outputGainDb }))}
                />
              </div>
            </ModuleCard>
          </div>
        </div>

        <p className="order-9 hidden text-center font-mono text-[11px] text-aura-muted lg:col-span-12 lg:block">
          Atajos: <span className="text-aura-text">Espacio</span> reproducir/pausa ·{' '}
          <span className="text-aura-text">B</span> alternar original / con efectos
        </p>
        <footer className="order-9 flex flex-wrap items-center justify-between gap-2 border-t border-aura-border/50 pt-4 pb-6 font-mono text-[11px] text-aura-muted lg:col-span-12">
          <span>
            Motor:{' '}
            <span className={snap.status === 'ready' ? 'text-aura-mint' : snap.status === 'error' ? 'text-aura-rose' : ''}>
              {snap.status === 'ready' ? 'listo' : snap.status === 'starting' ? 'iniciando…' : snap.status === 'error' ? 'error' : 'en espera (toca para activar)'}
            </span>
            {snap.sampleRate > 0 && ` · ${(snap.sampleRate / 1000).toFixed(1)} kHz`}
          </span>
          <span>Fase 1 · MVP Vocal · 0 bytes enviados a servidores</span>
        </footer>
      </main>

      {/* Toasts */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 safe-bottom">
        {snap.error && (
          <div
            role="alert"
            className="aura-rise pointer-events-auto flex max-w-md items-start gap-3 rounded-2xl bg-aura-surface/90 px-4 py-3 text-sm shadow-[0_20px_50px_-12px_#000,0_0_30px_-12px_#F43F5E] ring-1 ring-aura-rose/60 backdrop-blur-xl"
          >
            <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-aura-rose shadow-[0_0_8px_#F43F5E]" />
            <span className="flex-1">{snap.error}</span>
            <button type="button" onClick={() => engine.clearError()} aria-label="Cerrar" className="text-aura-muted">
              <CloseIcon width={16} height={16} />
            </button>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="aura-rise pointer-events-auto flex max-w-md items-center gap-3 rounded-2xl bg-aura-surface/90 px-4 py-3 font-mono text-xs shadow-[0_20px_50px_-12px_#000,0_0_30px_-12px_#10B981] ring-1 ring-aura-mint/60 backdrop-blur-xl"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-aura-mint shadow-[0_0_8px_#10B981]" />
            {notice}
          </div>
        )}
      </div>
    </div>
  );
}
