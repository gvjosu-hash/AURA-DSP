import { useCallback, useId, useRef, type KeyboardEvent, type PointerEvent } from 'react';

export type Accent = 'blue' | 'violet' | 'mint' | 'rose';

export const ACCENT_HEX: Record<Accent, string> = {
  blue: '#2563EB',
  violet: '#7C3AED',
  mint: '#10B981',
  rose: '#F43F5E',
};

interface ParamSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Logarithmic mapping (frequencies, times). */
  log?: boolean;
  format?: (v: number) => string;
  unit?: string;
  accent?: Accent;
  defaultValue?: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Touch-first horizontal fader: the whole 44 px row is the hit area, drag anywhere, double-tap to reset,
 * full keyboard support (arrows, PageUp/Down, Home/End). Values render in JetBrains Mono.
 */
export function ParamSlider({
  label,
  value,
  min,
  max,
  step = 0,
  log = false,
  format,
  unit,
  accent = 'blue',
  defaultValue,
  disabled,
  onChange,
}: ParamSliderProps) {
  const id = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const lastTap = useRef(0);

  const toNorm = useCallback(
    (v: number) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)),
    [log, min, max],
  );
  const fromNorm = useCallback(
    (n: number) => {
      const c = clamp(n, 0, 1);
      let v = log ? min * Math.pow(max / min, c) : min + c * (max - min);
      if (step > 0) v = Math.round(v / step) * step;
      return clamp(v, min, max);
    },
    [log, min, max, step],
  );

  const norm = clamp(toNorm(value), 0, 1);

  const setFromPointer = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onChange(fromNorm((clientX - r.left) / r.width));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    const now = performance.now();
    if (defaultValue !== undefined && now - lastTap.current < 300) {
      onChange(defaultValue);
      lastTap.current = 0;
      return;
    }
    lastTap.current = now;
    e.currentTarget.setPointerCapture(e.pointerId);
    setFromPointer(e.clientX);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setFromPointer(e.clientX);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const fine = 0.01;
    const coarse = 0.1;
    let n = norm;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        n += e.shiftKey ? fine / 5 : fine;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        n -= e.shiftKey ? fine / 5 : fine;
        break;
      case 'PageUp':
        n += coarse;
        break;
      case 'PageDown':
        n -= coarse;
        break;
      case 'Home':
        n = 0;
        break;
      case 'End':
        n = 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    const next = fromNorm(n);
    // Guarantee movement even with coarse steps.
    if (next === value && step > 0) onChange(clamp(value + Math.sign(n - norm) * step, min, max));
    else onChange(next);
  };

  const text = format ? format(value) : `${Number.isInteger(step) && step >= 1 ? value.toFixed(0) : value.toFixed(2)}`;
  const color = ACCENT_HEX[accent];

  return (
    <div className={`select-none ${disabled ? 'opacity-40' : ''}`}>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label id={`${id}-l`} className="text-xs font-medium tracking-wide text-aura-muted uppercase">
          {label}
        </label>
        <span className="font-mono text-sm text-aura-text tabular">
          {text}
          {unit && <span className="ml-0.5 text-xs text-aura-muted">{unit}</span>}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-labelledby={`${id}-l`}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${text}${unit ?? ''}`}
        aria-disabled={disabled}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onKeyDown={onKeyDown}
        className="relative flex h-9 cursor-pointer touch-none items-center rounded-lg"
      >
        <div className="absolute inset-x-0 h-2 rounded-full bg-aura-bg ring-1 ring-aura-border" />
        <div
          className="absolute left-0 h-2 rounded-full"
          style={{ width: `${norm * 100}%`, background: `linear-gradient(90deg, ${color}66, ${color})` }}
        />
        <div
          className="absolute h-6 w-6 -translate-x-1/2 rounded-full border-2 bg-aura-text shadow-lg"
          style={{ left: `${norm * 100}%`, borderColor: color, boxShadow: `0 0 12px ${color}88` }}
        />
      </div>
    </div>
  );
}
