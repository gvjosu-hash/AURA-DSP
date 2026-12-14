import { useEffect, useRef, useState, type DragEvent } from 'react';
import { MicRecorder } from '../../audio/engine/MicRecorder';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { formatTime } from '../../lib/music';
import { Button, ModuleCard, Toggle } from '../ui/controls';
import { PlayAsButton } from './ABMonitor';
import { AiJobBar, AiModelPanel } from './AiModelPanel';
import { MetronomeIcon, MicIcon, SparkIcon, SpinnerIcon, UploadIcon } from '../ui/icons';

const ACCEPT = '.wav,.mp3,.ogg,.m4a,.aac,.flac,.webm,audio/*';

interface SourcePanelProps {
  bpm: number;
  onBpm: (bpm: number) => void;
}

/** Módulo A: local file loading (drag & drop / picker), mic recording with metronome, test voice. */
export function SourcePanel({ bpm, onBpm }: SourcePanelProps) {
  const snap = useEngineSnapshot();
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState<'file' | 'test' | null>(null);
  const [metronome, setMetronome] = useState(false);
  const [countIn, setCountIn] = useState(true);
  const levelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<HTMLSpanElement>(null);
  const recStart = useRef(0);
  const buf = useRef(new Float32Array(1024));

  const recording = snap.record !== 'idle';

  // Reset the live meter when the rAF loop stops.
  useEffect(() => {
    if (!recording && levelRef.current) levelRef.current.style.width = '0%';
  }, [recording]);

  useAnimationFrame(() => {
    const an = engine.inputAnalyser;
    let level = 0;
    if (an && recording) {
      an.getFloatTimeDomainData(buf.current);
      let pk = 0;
      for (const v of buf.current) pk = Math.max(pk, Math.abs(v));
      const db = pk > 1e-5 ? 20 * Math.log10(pk) : -100;
      level = Math.max(0, Math.min(1, (db + 60) / 60));
    }
    if (levelRef.current) {
      levelRef.current.style.width = `${level * 100}%`;
      levelRef.current.style.boxShadow = `0 0 10px ${level > 0.97 ? '#F43F5E' : level > 0.8 ? '#FBBF24' : '#10B981'}88`;
    }
    if (timerRef.current) {
      timerRef.current.textContent =
        snap.record === 'recording' ? formatTime((performance.now() - recStart.current) / 1000) : '00:00.00';
    }
  }, recording);

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('file');
    try {
      await engine.loadFile(file);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(null);
    }
  };

  const loadTest = async () => {
    setBusy('test');
    try {
      await engine.loadTestVoice();
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(null);
    }
  };

  const toggleRecord = async () => {
    if (recording) {
      await engine.stopRecording();
      return;
    }
    try {
      await engine.startRecording({ metronome, countIn });
      recStart.current = performance.now() + (metronome && countIn ? (4 * 60 * 1000) / bpm : 0);
    } catch {
      /* surfaced through snapshot.error */
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    void loadFile(e.dataTransfer.files[0]);
  };

  return (
    <ModuleCard title="Fuente" subtitle="Archivo local, micrófono o voz sintetizada" accent="mint">
      <div className="flex flex-col gap-4">
        {/* Drop zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={`relative flex flex-col items-center gap-3 overflow-hidden rounded-2xl border border-dashed p-4 text-center transition-all duration-300 ${
            dragOver
              ? 'border-aura-blue bg-aura-blue/10 shadow-[0_0_0_4px_rgb(37_99_235/0.15),0_0_40px_-10px_#2563EB]'
              : 'border-[#3a424d] bg-[#0B0E13]/60'
          }`}
        >
          <div
            className="pointer-events-none absolute -top-12 left-1/2 h-24 w-2/3 -translate-x-1/2 rounded-full bg-aura-mint/10 blur-2xl"
            aria-hidden
          />
          <div className="relative flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-b from-[#232A35] to-[#161B22] shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] ring-1 ring-aura-border">
            <UploadIcon width={20} height={20} className={dragOver ? 'text-[#60A5FA]' : 'text-[#34D399]'} />
          </div>
          <p className="relative text-sm text-aura-muted">
            Arrastra un audio aquí <span className="font-mono text-xs">(.wav .mp3 .ogg .m4a)</span>
          </p>
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              void loadFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Button onClick={() => fileRef.current?.click()} disabled={busy !== null || recording} className="w-full">
            {busy === 'file' ? <SpinnerIcon width={16} height={16} /> : <UploadIcon width={16} height={16} />}
            Elegir archivo
          </Button>
        </div>

        <Button variant="primary" accent="violet" onClick={loadTest} disabled={busy !== null || recording}>
          {busy === 'test' ? <SpinnerIcon width={16} height={16} /> : <SparkIcon width={16} height={16} />}
          Cargar Voz de Prueba (Sintetizada)
        </Button>

        {/* Recorder */}
        <div className="aura-screen rounded-2xl p-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleRecord}
              disabled={!MicRecorder.supported || snap.record === 'finishing' || busy !== null}
              aria-label={recording ? 'Detener grabación' : 'Grabar'}
              className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 disabled:opacity-40 ${
                recording
                  ? 'bg-gradient-to-b from-[#FB7185] to-aura-rose shadow-[inset_0_1px_0_rgb(255_255_255/0.3),0_0_28px_#F43F5E88]'
                  : 'bg-gradient-to-b from-[#262E3A] to-[#161B22] shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_8px_18px_-10px_#000] ring-1 ring-aura-border hover:ring-aura-rose/50'
              }`}
            >
              {recording && (
                <>
                  <span className="aura-ring pointer-events-none absolute inset-0 rounded-full ring-2 ring-aura-rose/60" />
                  <span
                    className="aura-ring pointer-events-none absolute inset-0 rounded-full ring-2 ring-aura-rose/40"
                    style={{ animationDelay: '0.8s' }}
                  />
                </>
              )}
              {recording ? (
                <span className="h-5 w-5 rounded-sm bg-white" />
              ) : (
                <MicIcon className="text-aura-rose" width={24} height={24} />
              )}
              {snap.record === 'recording' && (
                <span className="animate-aura-pulse absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full bg-aura-rose ring-2 ring-aura-surface" />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold">
                  {snap.record === 'countin'
                    ? `Cuenta… ${snap.countInBeat}`
                    : snap.record === 'recording'
                      ? 'Grabando'
                      : snap.record === 'finishing'
                        ? 'Procesando…'
                        : 'Micrófono'}
                </span>
                <span ref={timerRef} className="font-mono text-xs text-aura-muted tabular">
                  00:00.00
                </span>
              </div>
              <div
                className="@container relative mt-2 h-2.5 overflow-hidden rounded-[3px] bg-[#0A0D12] ring-1 ring-aura-border"
                aria-hidden
              >
                <div
                  className="absolute inset-0 opacity-[0.12]"
                  style={{ background: 'linear-gradient(90deg, #10B981 0%, #10B981 78%, #FBBF24 80%, #FBBF24 95%, #F43F5E 97%)' }}
                />
                <div ref={levelRef} className="relative h-full w-0 overflow-hidden transition-[width] duration-75">
                  <div
                    className="h-full"
                    style={{
                      width: '100cqw',
                      background: 'linear-gradient(90deg, #10B981 0%, #10B981 78%, #FBBF24 80%, #FBBF24 95%, #F43F5E 97%)',
                    }}
                  />
                </div>
                <div
                  className="pointer-events-none absolute inset-0"
                  style={{ background: 'repeating-linear-gradient(90deg, transparent 0 4px, #0A0D12 4px 5px)' }}
                />
              </div>
              {!MicRecorder.supported && (
                <p className="mt-1 text-xs text-aura-rose">Micrófono no disponible (requiere HTTPS).</p>
              )}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 border-t border-aura-border/60 pt-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <Toggle checked={metronome} onChange={setMetronome} label="Metrónomo" accent="mint" disabled={recording} />
            <Toggle checked={countIn} onChange={setCountIn} label="Cuenta de 4" accent="mint" disabled={recording || !metronome} />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <MetronomeIcon width={16} height={16} className="text-aura-muted" />
            <span className="aura-label">BPM</span>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                className="h-9 w-9 rounded-lg bg-gradient-to-b from-[#232A35] to-[#1A2029] font-mono shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-aura-border transition hover:text-[#34D399]"
                onClick={() => onBpm(Math.max(40, bpm - 1))}
                aria-label="Bajar BPM"
              >
                −
              </button>
              <input
                type="number"
                inputMode="numeric"
                min={40}
                max={240}
                value={bpm}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v)) onBpm(Math.max(40, Math.min(240, Math.round(v))));
                }}
                className="h-9 w-16 rounded-lg bg-[#0A0D12] text-center font-mono text-sm text-[#34D399] ring-1 ring-aura-border"
                aria-label="BPM"
              />
              <button
                type="button"
                className="h-9 w-9 rounded-lg bg-gradient-to-b from-[#232A35] to-[#1A2029] font-mono shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-aura-border transition hover:text-[#34D399]"
                onClick={() => onBpm(Math.min(240, bpm + 1))}
                aria-label="Subir BPM"
              >
                +
              </button>
            </div>
          </div>
          {metronome && (
            <p className="mt-2 text-[11px] text-aura-muted">Usa auriculares para que el clic no se grabe en la toma.</p>
          )}
        </div>

        {snap.clipName && (
          <div className="aura-screen relative flex flex-col gap-2 overflow-hidden rounded-2xl p-3 !shadow-[inset_0_0_0_1px_rgb(16_185_129/0.4),0_14px_30px_-22px_#10B981]">
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-aura-mint shadow-[0_0_6px_#10B981]" />
                <span className="truncate">{snap.clipName}</span>
              </span>
              <span className="shrink-0 font-mono text-xs text-aura-muted">
                {formatTime(snap.duration)} · {(snap.sampleRate / 1000).toFixed(1)}k
              </span>
            </div>
            <PlayAsButton mode="original" label="Escuchar original (sin editar)" className="w-full" />
            <p className="text-[11px] text-aura-muted">
              La toma tal cual se cargó o grabó: sin limpieza, afinación ni efectos.
            </p>
          </div>
        )}

        {/* AI vocal isolation (HT-Demucs) */}
        <div className="aura-screen flex flex-col gap-3 rounded-2xl p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold">
                Aislar voz
                <span className="rounded bg-aura-violet/20 px-1.5 py-px font-mono text-[9px] font-bold tracking-wider text-[#C4B5FD] ring-1 ring-aura-violet/50">
                  IA
                </span>
              </div>
              <p className="text-[11px] text-aura-muted">Quita la música de fondo y deja solo la voz.</p>
            </div>
            <Toggle
              checked={snap.ai.isolate}
              onChange={(on) => engine.setIsolateVoice(on)}
              ariaLabel="Aislar voz con IA"
              accent="violet"
            />
          </div>
          {snap.ai.isolate && (
            <AiModelPanel id="separate" accent="violet">
              {snap.clipName ? (
                <AiJobBar
                  status={snap.ai.separate.status}
                  progress={snap.ai.separate.progress}
                  accent="violet"
                  label={
                    snap.ai.separate.status === 'ready'
                      ? 'Voz aislada · los efectos trabajan sobre ella'
                      : snap.ai.separate.status === 'running'
                        ? `Separando voz (${snap.ai.separate.backend === 'webgpu' ? 'GPU' : 'CPU'})…`
                        : undefined
                  }
                />
              ) : (
                <p className="text-xs text-aura-muted">Carga una canción o una toma con música: se aislará la voz.</p>
              )}
              {snap.ai.separate.status === 'running' && snap.ai.separate.backend !== 'webgpu' && (
                <p className="text-[10px] text-aura-muted">
                  Sin GPU disponible: en CPU tarda unas 2–3 veces la duración del audio. Puedes seguir usando la app.
                </p>
              )}
            </AiModelPanel>
          )}
        </div>
      </div>
    </ModuleCard>
  );
}

function alertError(e: unknown) {
  // Errors are surfaced in the global toast via the engine snapshot.
  engine.reportError(e instanceof Error ? e.message : String(e));
}
