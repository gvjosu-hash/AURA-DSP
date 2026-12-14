import { useEffect } from 'react';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import type { MonitorMode } from '../../types/audio';
import { PauseIcon, PlayIcon } from '../ui/icons';

const LABEL: Record<MonitorMode, string> = { original: 'Original', processed: 'Con efectos' };

/**
 * Play button bound to one monitor source. Pressing it plays (or keeps playing) while listening to
 * `mode`; pressing it again while that source is sounding pauses.
 */
export function PlayAsButton({ mode, label, className = '' }: { mode: MonitorMode; label: string; className?: string }) {
  const snap = useEngineSnapshot();
  const sounding = snap.transport === 'playing' && snap.monitor === mode;
  const color = mode === 'original' ? '#10B981' : '#7C3AED';
  return (
    <button
      type="button"
      disabled={snap.duration <= 0}
      onClick={() => engine.playAs(mode)}
      aria-pressed={sounding}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold ring-1 transition active:scale-[0.98] disabled:opacity-40 ${className}`}
      style={{
        color: sounding ? '#fff' : color,
        background: sounding ? color : `${color}14`,
        boxShadow: sounding ? `0 8px 24px -10px ${color}` : `inset 0 0 0 1px ${color}66`,
      }}
    >
      {sounding ? <PauseIcon width={16} height={16} /> : <PlayIcon width={16} height={16} />}
      {label}
    </button>
  );
}

/** A/B switch: flips the monitor instantly (sample-aligned crossfade) while playback continues. */
export function ABSwitch({ compact = false }: { compact?: boolean }) {
  const snap = useEngineSnapshot();
  return (
    <div
      role="radiogroup"
      aria-label="Comparar original y procesado"
      className="flex shrink-0 rounded-lg bg-aura-bg p-0.5 ring-1 ring-aura-border"
    >
      {(['original', 'processed'] as const).map((m) => {
        const active = snap.monitor === m;
        const color = m === 'original' ? '#10B981' : '#7C3AED';
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => engine.setMonitor(m)}
            className={`rounded-md font-mono font-semibold transition ${compact ? 'px-2 py-1 text-[10px]' : 'min-h-9 px-3 text-xs'}`}
            style={active ? { background: color, color: '#fff' } : { color: '#94A3B8' }}
          >
            {m === 'original' ? 'A · ' : 'B · '}
            {LABEL[m].toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}

/** Global shortcuts: Space = play/pause, B = flip A/B. Ignored while typing in inputs. */
export function useTransportShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (t?.getAttribute('role') === 'slider') return;
      if (e.code === 'Space' && !(t instanceof HTMLButtonElement)) {
        e.preventDefault();
        engine.toggle();
      } else if (e.key === 'b' || e.key === 'B') {
        const s = engine.getSnapshot();
        engine.setMonitor(s.monitor === 'original' ? 'processed' : 'original');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
