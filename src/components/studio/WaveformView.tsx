import { useEffect, useRef, type PointerEvent } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { computePeaks } from '../../lib/peaks';
import { formatTime } from '../../lib/music';
import { LoopIcon, PauseIcon, PlayIcon, StopIcon, WaveIcon } from '../ui/icons';
import { ABSwitch } from './ABMonitor';

const BLUE = '#2563EB';

/**
 * Interactive waveform: static envelope is rendered once per clip/size into an offscreen canvas;
 * the 60 fps loop only composites it with the played-region tint and the playhead.
 * Tap / click / drag anywhere to scrub.
 */
export function WaveformView() {
  const snap = useEngineSnapshot();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvas(canvasRef);
  const timeRef = useRef<HTMLSpanElement>(null);
  const cache = useRef<{ key: string; bmp: HTMLCanvasElement | null }>({ key: '', bmp: null });
  const scrub = useRef<number | null>(null);

  // Invalidate the cached envelope when the clip changes.
  useEffect(() => {
    cache.current.key = '';
  }, [snap.clipVersion]);

  const renderEnvelope = (w: number, h: number, dpr: number): HTMLCanvasElement | null => {
    const clip = engine.clip;
    if (!clip) return null;
    const key = `${snap.clipVersion}|${w}|${h}|${dpr}`;
    if (cache.current.key === key && cache.current.bmp) return cache.current.bmp;
    const bmp = document.createElement('canvas');
    bmp.width = Math.round(w * dpr);
    bmp.height = Math.round(h * dpr);
    const g = bmp.getContext('2d')!;
    const cols = Math.round(w * dpr);
    const peaks = computePeaks(clip, cols);
    const mid = bmp.height / 2;
    const amp = mid * 0.92;
    const grad = g.createLinearGradient(0, 0, 0, bmp.height);
    grad.addColorStop(0, '#60A5FA');
    grad.addColorStop(0.5, BLUE);
    grad.addColorStop(1, '#60A5FA');
    g.fillStyle = grad;
    for (let x = 0; x < cols; x++) {
      const mn = peaks[2 * x];
      const mx = peaks[2 * x + 1];
      const y0 = mid - mx * amp;
      const y1 = mid - mn * amp;
      g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
    cache.current = { key, bmp };
    return bmp;
  };

  useAnimationFrame(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width: w, height: h, dpr } = size.current;
    const g = canvas.getContext('2d');
    if (!g || w < 2) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.scale(dpr, dpr);

    // Grid
    g.strokeStyle = '#30363D55';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, h / 2 + 0.5);
    g.lineTo(w, h / 2 + 0.5);
    g.stroke();

    const dur = snap.duration;
    const bmp = renderEnvelope(w, h, dpr);
    const pos = scrub.current ?? engine.position;
    if (timeRef.current) timeRef.current.textContent = formatTime(pos);
    if (!bmp || dur <= 0) return;

    // Unplayed (dimmed) and played (full) regions.
    const px = (pos / dur) * w;
    g.globalAlpha = 0.38;
    g.drawImage(bmp, 0, 0, w, h);
    g.globalAlpha = 1;
    g.save();
    g.beginPath();
    g.rect(0, 0, px, h);
    g.clip();
    g.drawImage(bmp, 0, 0, w, h);
    g.restore();

    // Time ticks
    g.fillStyle = '#94A3B8';
    g.font = '10px "JetBrains Mono", monospace';
    const stepSec = dur > 120 ? 30 : dur > 40 ? 10 : dur > 12 ? 2 : 1;
    for (let t = stepSec; t < dur; t += stepSec) {
      const x = Math.round((t / dur) * w) + 0.5;
      g.fillStyle = '#30363D';
      g.fillRect(x, h - 6, 1, 6);
      g.fillStyle = '#94A3B899';
      if ((t / stepSec) % 2 === 0 || dur < 12) g.fillText(`${t}s`, x + 3, h - 3);
    }

    // Playhead
    g.fillStyle = '#F8FAFC';
    g.shadowColor = BLUE;
    g.shadowBlur = 10;
    g.fillRect(Math.round(px) - 1, 0, 2, h);
    g.shadowBlur = 0;
  });

  const posFromEvent = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * snap.duration;
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!snap.duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = posFromEvent(e);
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (scrub.current === null) return;
    scrub.current = posFromEvent(e);
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (scrub.current === null) return;
    const t = posFromEvent(e);
    scrub.current = null;
    engine.seek(t);
  };

  const hasClip = snap.duration > 0;
  const original = snap.monitor === 'original';
  const playing = snap.transport === 'playing';

  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-36 overflow-hidden rounded-xl bg-aura-bg ring-1 ring-aura-border sm:h-44">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none"
          style={{ cursor: hasClip ? 'pointer' : 'default' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={() => (scrub.current = null)}
          aria-label="Forma de onda: toca para saltar a una posición"
          role="img"
        />
        {!hasClip && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 text-aura-muted">
            <WaveIcon width={28} height={28} />
            <span className="text-sm">Carga, graba o genera una voz para empezar</span>
          </div>
        )}
        {hasClip && (
          <div
            className="pointer-events-none absolute top-2 left-2 rounded-md px-2 py-1 font-mono text-[10px] font-semibold tracking-wider"
            style={{
              color: original ? '#10B981' : '#A78BFA',
              background: original ? '#10B98119' : '#7C3AED22',
              boxShadow: `inset 0 0 0 1px ${original ? '#10B98166' : '#7C3AED66'}`,
            }}
          >
            {original ? 'A · ORIGINAL' : 'B · CON EFECTOS'}
          </div>
        )}
        {snap.analyzing && (
          <div className="absolute top-2 right-2 rounded-md bg-aura-surface/90 px-2 py-1 font-mono text-[11px] text-aura-muted ring-1 ring-aura-border">
            analizando…
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => engine.toggle()}
          disabled={!hasClip}
          aria-label={playing ? 'Pausa' : 'Reproducir'}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-aura-blue text-white shadow-[0_8px_24px_-8px_#2563EB] transition active:scale-95 disabled:opacity-40"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <button
          type="button"
          onClick={() => engine.stop()}
          disabled={!hasClip}
          aria-label="Detener"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-aura-raised text-aura-text ring-1 ring-aura-border disabled:opacity-40"
        >
          <StopIcon width={18} height={18} />
        </button>
        <button
          type="button"
          onClick={() => engine.setLoop(!snap.loop)}
          disabled={!hasClip}
          aria-pressed={snap.loop}
          aria-label="Loop"
          className={`flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 transition disabled:opacity-40 ${
            snap.loop ? 'bg-aura-blue/15 text-[#60A5FA] ring-aura-blue' : 'bg-aura-raised text-aura-muted ring-aura-border'
          }`}
        >
          <LoopIcon width={16} height={16} /> Loop
        </button>
        <ABSwitch compact />
        <div className="ml-auto text-right font-mono text-sm tabular">
          <span ref={timeRef} className="text-aura-text">
            00:00.00
          </span>
          <span className="text-aura-muted"> / {formatTime(snap.duration)}</span>
        </div>
      </div>
    </div>
  );
}
