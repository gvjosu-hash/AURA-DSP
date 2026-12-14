import { useEffect, useRef, useState, type DragEvent } from 'react';
import { MicRecorder } from '../../audio/engine/MicRecorder';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { formatTime } from '../../lib/music';
import { Button, ModuleCard, Toggle } from '../ui/controls';
import { PlayAsButton } from './ABMonitor';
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
      levelRef.current.style.background = level > 0.97 ? '#F43F5E' : level > 0.8 ? '#EAB308' : '#10B981';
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
          className={`flex flex-col items-center gap-3 rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
            dragOver ? 'border-aura-blue bg-aura-blue/10' : 'border-aura-border bg-aura-bg/50'
          }`}
        >
          <UploadIcon className="text-aura-muted" />
          <p className="text-sm text-aura-muted">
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
        <div className="rounded-xl bg-aura-bg/60 p-3 ring-1 ring-aura-border">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleRecord}
              disabled={!MicRecorder.supported || snap.record === 'finishing' || busy !== null}
              aria-label={recording ? 'Detener grabación' : 'Grabar'}
              className={`relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white transition active:scale-95 disabled:opacity-40 ${
                recording ? 'bg-aura-rose shadow-[0_0_24px_#F43F5E88]' : 'bg-aura-raised ring-1 ring-aura-border'
              }`}
            >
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
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-aura-bg ring-1 ring-aura-border" aria-hidden>
                <div ref={levelRef} className="h-full w-0 rounded-full transition-[width] duration-75" />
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
            <span className="text-xs font-medium tracking-wide text-aura-muted uppercase">BPM</span>
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                className="h-9 w-9 rounded-lg bg-aura-raised font-mono ring-1 ring-aura-border"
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
                className="h-9 w-16 rounded-lg bg-aura-bg text-center font-mono text-sm ring-1 ring-aura-border"
                aria-label="BPM"
              />
              <button
                type="button"
                className="h-9 w-9 rounded-lg bg-aura-raised font-mono ring-1 ring-aura-border"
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
          <div className="flex flex-col gap-2 rounded-xl bg-aura-bg/60 p-3 ring-1 ring-aura-mint/40">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm">{snap.clipName}</span>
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
      </div>
    </ModuleCard>
  );
}

function alertError(e: unknown) {
  // Errors are surfaced in the global toast via the engine snapshot.
  engine.reportError(e instanceof Error ? e.message : String(e));
}
