import { useEffect, useRef, type PointerEvent } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { computeEnvelope } from '../../lib/peaks';
import { formatTime } from '../../lib/music';
import { LoopIcon, PauseIcon, PlayIcon, StopIcon, WaveIcon } from '../ui/icons';
import { ABSwitch } from './ABMonitor';

const RULER = 18; // CSS px reserved for the time ruler

/** Colour scheme of the played region: blue→violet for the processed chain, mint for the raw take. */
const SCHEMES = {
  processed: { a: '#2563EB', b: '#7C3AED', light: '#93C5FD', glow: '#3B82F6' },
  original: { a: '#059669', b: '#10B981', light: '#6EE7B7', glow: '#10B981' },
} as const;

type Scheme = (typeof SCHEMES)[keyof typeof SCHEMES];

/** Paint a smooth peak + RMS envelope into a bitmap (device pixels). */
function paintEnvelope(
  g: CanvasRenderingContext2D,
  env: ReturnType<typeof computeEnvelope>,
  top: number,
  height: number,
  width: number,
  scheme: Scheme | null,
): void {
  const mid = top + height / 2;
  const amp = (height / 2) * 0.9;
  const n = env.columns;
  const x = (i: number) => (i / Math.max(1, n - 1)) * width;

  // Peak body
  g.beginPath();
  g.moveTo(0, mid - env.max[0] * amp);
  for (let i = 1; i < n; i++) g.lineTo(x(i), mid - env.max[i] * amp);
  for (let i = n - 1; i >= 0; i--) g.lineTo(x(i), mid - env.min[i] * amp);
  g.closePath();
  if (scheme) {
    const v = g.createLinearGradient(0, top, 0, top + height);
    v.addColorStop(0, `${scheme.light}cc`);
    v.addColorStop(0.5, `${scheme.a}55`);
    v.addColorStop(1, `${scheme.light}cc`);
    g.fillStyle = v;
  } else {
    g.fillStyle = 'rgba(71, 85, 120, 0.45)';
  }
  g.fill();

  // RMS core (denser, brighter)
  g.beginPath();
  g.moveTo(0, mid - env.rms[0] * amp * 1.15);
  for (let i = 1; i < n; i++) g.lineTo(x(i), mid - Math.min(env.max[i], env.rms[i] * 1.15) * amp);
  for (let i = n - 1; i >= 0; i--) g.lineTo(x(i), mid + Math.min(-env.min[i], env.rms[i] * 1.15) * amp);
  g.closePath();
  if (scheme) {
    const hgrad = g.createLinearGradient(0, 0, width, 0);
    hgrad.addColorStop(0, scheme.a);
    hgrad.addColorStop(1, scheme.b);
    g.fillStyle = hgrad;
    g.shadowColor = scheme.glow;
    g.shadowBlur = 14;
  } else {
    g.fillStyle = 'rgba(100, 116, 155, 0.55)';
  }
  g.fill();
  g.shadowBlur = 0;
}

/**
 * Interactive waveform: the static envelope is rendered once per clip/size/monitor into offscreen
 * bitmaps; the 60 fps loop only composites them with the playhead, ruler and hover guide.
 * Tap / click / drag anywhere to scrub.
 */
export function WaveformView() {
  const snap = useEngineSnapshot();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvas(canvasRef);
  const timeRef = useRef<HTMLSpanElement>(null);
  const cache = useRef<{ key: string; dim: HTMLCanvasElement | null; lit: HTMLCanvasElement | null }>({
    key: '',
    dim: null,
    lit: null,
  });
  const scrub = useRef<number | null>(null);
  const hover = useRef<number | null>(null);

  // Invalidate the cached envelope when the clip changes.
  useEffect(() => {
    cache.current.key = '';
  }, [snap.clipVersion, snap.timelineVersion]);

  const bitmaps = (w: number, h: number, dpr: number, mode: 'processed' | 'original') => {
    const clip = engine.clip;
    if (!clip) return null;
    const key = `${snap.clipVersion}:${snap.timelineVersion}|${w}|${h}|${dpr}|${mode}`;
    if (cache.current.key === key && cache.current.dim && cache.current.lit) return cache.current;
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    const env = computeEnvelope(clip, Math.max(64, Math.round(W / 2)));
    const make = (scheme: Scheme | null) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      paintEnvelope(c.getContext('2d')!, env, (RULER + 6) * dpr, H - (RULER + 12) * dpr, W, scheme);
      return c;
    };
    cache.current = { key, dim: make(null), lit: make(SCHEMES[mode]) };
    return cache.current;
  };

  useAnimationFrame(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const { width: w, height: h, dpr } = size.current;
    const g = canvas.getContext('2d');
    if (!g || w < 2) return;
    const mode = engine.getSnapshot().monitor;
    const scheme = SCHEMES[mode];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.scale(dpr, dpr);

    const top = RULER + 6;
    const bodyH = h - RULER - 12;
    const mid = top + bodyH / 2;

    // Ruler strip
    g.fillStyle = 'rgba(255,255,255,0.025)';
    g.fillRect(0, 0, w, RULER);
    g.fillStyle = '#30363D';
    g.fillRect(0, RULER, w, 1);

    // Centre + quarter guides
    g.fillStyle = 'rgba(148,163,184,0.10)';
    g.fillRect(0, Math.round(mid), w, 1);
    g.setLineDash([2, 6]);
    g.strokeStyle = 'rgba(148,163,184,0.07)';
    g.beginPath();
    for (const f of [-0.5, 0.5]) {
      const y = Math.round(mid + f * bodyH * 0.45) + 0.5;
      g.moveTo(0, y);
      g.lineTo(w, y);
    }
    g.stroke();
    g.setLineDash([]);

    const dur = snap.duration;
    const pos = scrub.current ?? engine.position;
    if (timeRef.current) timeRef.current.textContent = formatTime(pos);
    if (dur <= 0) return;

    // Ruler ticks & labels
    const stepSec = dur > 120 ? 30 : dur > 40 ? 10 : dur > 12 ? 2 : 1;
    g.font = '500 9px "JetBrains Mono", monospace';
    g.textBaseline = 'middle';
    for (let t = 0; t <= dur + 1e-6; t += stepSec / 2) {
      const x = Math.round((t / dur) * w) + 0.5;
      const major = Math.abs((t / stepSec) % 1) < 1e-6;
      g.fillStyle = major ? '#475569' : '#30363D';
      g.fillRect(x, major ? RULER - 7 : RULER - 4, 1, major ? 7 : 4);
      if (major && t > 0 && t < dur - stepSec * 0.3) {
        g.fillStyle = '#94A3B8';
        g.fillText(`${t}s`, x + 3, RULER / 2 - 1);
      }
    }

    const bm = bitmaps(w, h, dpr, mode);
    if (!bm?.dim || !bm.lit) return;
    const px = Math.max(0, Math.min(w, (pos / dur) * w));

    g.drawImage(bm.dim, 0, 0, w, h);
    g.save();
    g.beginPath();
    g.rect(0, 0, px, h);
    g.clip();
    // Played region wash
    const wash = g.createLinearGradient(Math.max(0, px - 140), 0, px, 0);
    wash.addColorStop(0, 'rgba(0,0,0,0)');
    wash.addColorStop(1, `${scheme.glow}22`);
    g.fillStyle = wash;
    g.fillRect(0, RULER + 1, px, h - RULER - 1);
    g.drawImage(bm.lit, 0, 0, w, h);
    g.restore();

    // Hover guide
    if (hover.current !== null && scrub.current === null) {
      const hx = Math.round(hover.current * w) + 0.5;
      g.setLineDash([3, 4]);
      g.strokeStyle = 'rgba(248,250,252,0.35)';
      g.beginPath();
      g.moveTo(hx, RULER);
      g.lineTo(hx, h);
      g.stroke();
      g.setLineDash([]);
      const label = formatTime(hover.current * dur);
      g.font = '600 10px "JetBrains Mono", monospace';
      const tw = g.measureText(label).width + 10;
      const lx = Math.min(w - tw - 2, Math.max(2, hx - tw / 2));
      g.fillStyle = 'rgba(22,27,34,0.92)';
      g.beginPath();
      g.roundRect(lx, h - 20, tw, 16, 5);
      g.fill();
      g.fillStyle = '#F8FAFC';
      g.textBaseline = 'middle';
      g.fillText(label, lx + 5, h - 12);
    }

    // Playhead: glowing line + cap on the ruler
    const x = Math.round(px);
    const line = g.createLinearGradient(0, RULER, 0, h);
    line.addColorStop(0, '#F8FAFC');
    line.addColorStop(1, `${scheme.light}66`);
    g.shadowColor = scheme.glow;
    g.shadowBlur = 14;
    g.fillStyle = line;
    g.fillRect(x - 1, RULER - 2, 2, h - RULER + 2);
    g.beginPath();
    g.moveTo(x - 6, 1);
    g.lineTo(x + 6, 1);
    g.lineTo(x + 6, RULER - 8);
    g.lineTo(x, RULER - 2);
    g.lineTo(x - 6, RULER - 8);
    g.closePath();
    g.fillStyle = '#F8FAFC';
    g.fill();
    g.shadowBlur = 0;
  });

  const fracFromEvent = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
  };

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!snap.duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    scrub.current = fracFromEvent(e) * snap.duration;
  };
  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse') hover.current = snap.duration ? fracFromEvent(e) : null;
    if (scrub.current === null) return;
    scrub.current = fracFromEvent(e) * snap.duration;
  };
  const onUp = (e: PointerEvent<HTMLCanvasElement>) => {
    if (scrub.current === null) return;
    const t = fracFromEvent(e) * snap.duration;
    scrub.current = null;
    engine.seek(t);
  };

  const hasClip = snap.duration > 0;
  const playing = snap.transport === 'playing';
  const original = snap.monitor === 'original';

  return (
    <div className="flex flex-col gap-3">
      <div className="aura-screen relative h-40 overflow-hidden rounded-2xl sm:h-52">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 h-full w-full touch-none"
          style={{ cursor: hasClip ? 'pointer' : 'default' }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => (hover.current = null)}
          onPointerCancel={() => (scrub.current = null)}
          aria-label="Forma de onda: toca para saltar a una posición"
          role="img"
        />
        {!hasClip && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-aura-muted">
            <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-aura-blue/10 ring-1 ring-aura-blue/30">
              <span className="aura-ring absolute inset-0 rounded-full ring-1 ring-aura-blue/40" />
              <WaveIcon width={26} height={26} className="text-[#60A5FA]" />
            </div>
            <span className="text-sm">Carga, graba o genera una voz para empezar</span>
          </div>
        )}
        {hasClip && (
          <div
            className="pointer-events-none absolute top-[26px] left-2.5 flex items-center gap-1.5 rounded-md px-2 py-1 font-mono text-[10px] font-semibold tracking-wider backdrop-blur-sm"
            style={{
              color: original ? '#34D399' : '#A78BFA',
              background: original ? '#10B9811f' : '#7C3AED26',
              boxShadow: `inset 0 0 0 1px ${original ? '#10B98166' : '#7C3AED66'}`,
            }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: original ? '#10B981' : '#A78BFA' }} />
            {original ? 'A · ORIGINAL' : 'B · CON EFECTOS'}
          </div>
        )}
        {snap.analyzing && (
          <div className="absolute top-[26px] right-2.5 flex items-center gap-1.5 rounded-md bg-aura-surface/90 px-2 py-1 font-mono text-[10px] text-aura-muted ring-1 ring-aura-border">
            <span className="animate-aura-pulse h-1.5 w-1.5 rounded-full bg-aura-blue" />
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
          className="relative flex h-12 w-12 items-center justify-center rounded-full text-white transition hover:brightness-110 active:scale-95 disabled:opacity-40"
          style={{
            background: 'linear-gradient(180deg, #60A5FA -30%, #2563EB 60%)',
            boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 0.3), 0 0 0 4px rgb(37 99 235 / 0.15), 0 10px 26px -8px #2563EB',
          }}
        >
          {playing && <span className="aura-ring absolute inset-0 rounded-full ring-2 ring-aura-blue/50" />}
          {playing ? <PauseIcon /> : <PlayIcon className="translate-x-px" />}
        </button>
        <button
          type="button"
          onClick={() => engine.stop()}
          disabled={!hasClip}
          aria-label="Detener"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-b from-[#222936] to-[#1a2029] text-aura-text shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-aura-border transition hover:ring-[#3d4550] disabled:opacity-40"
        >
          <StopIcon width={16} height={16} />
        </button>
        <button
          type="button"
          onClick={() => engine.setLoop(!snap.loop)}
          disabled={!hasClip}
          aria-pressed={snap.loop}
          aria-label="Loop"
          className={`flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold ring-1 transition disabled:opacity-40 ${
            snap.loop
              ? 'bg-aura-blue/15 text-[#93C5FD] shadow-[0_0_18px_-6px_#2563EB] ring-aura-blue/70'
              : 'bg-gradient-to-b from-[#222936] to-[#1a2029] text-aura-muted ring-aura-border hover:text-aura-text'
          }`}
        >
          <LoopIcon width={16} height={16} /> Loop
        </button>
        <ABSwitch compact />
        <div className="aura-screen ml-auto rounded-lg px-3 py-1.5 text-right font-mono text-sm tabular">
          <span ref={timeRef} className="text-aura-text" style={{ textShadow: '0 0 12px rgb(96 165 250 / 0.45)' }}>
            00:00.00
          </span>
          <span className="text-aura-muted"> / {formatTime(snap.duration)}</span>
        </div>
      </div>
    </div>
  );
}
