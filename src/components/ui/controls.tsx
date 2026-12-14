import type { ReactNode } from 'react';
import { ACCENT_HEX, ACCENT_LIGHT_HEX, type Accent } from './ParamSlider';

/** Lighter tint of an accent for gradients (pure visual helper). */
export const ACCENT_LIGHT: Record<Accent, string> = ACCENT_LIGHT_HEX;

// ───────────────────────────── Toggle ─────────────────────────────

interface ToggleProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  accent?: Accent;
  disabled?: boolean;
  /** Accessible name when there is no visible label. */
  ariaLabel?: string;
}

export function Toggle({ checked, onChange, label, accent = 'blue', disabled, ariaLabel }: ToggleProps) {
  const c = ACCENT_HEX[accent];
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="group inline-flex min-h-9 items-center gap-2.5 text-sm text-aura-text disabled:opacity-40"
    >
      <span
        className="relative inline-block h-6 w-11 shrink-0 rounded-full transition-all duration-300"
        style={{
          background: checked ? `linear-gradient(180deg, ${ACCENT_LIGHT[accent]}, ${c})` : 'linear-gradient(180deg, #0b0e13, #141922)',
          boxShadow: checked
            ? `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 0 14px -2px ${c}aa`
            : 'inset 0 1px 3px rgb(0 0 0 / 0.6), inset 0 0 0 1px #30363D',
        }}
      >
        <span
          className="absolute top-0.5 left-0 h-5 w-5 rounded-full transition-transform duration-300 ease-[cubic-bezier(.3,1.4,.5,1)]"
          style={{
            transform: `translateX(${checked ? 22 : 2}px)`,
            background: 'radial-gradient(circle at 35% 30%, #ffffff, #dbe3ee 60%, #aab6c6)',
            boxShadow: '0 1px 3px rgb(0 0 0 / 0.5), 0 0 0 0.5px rgb(0 0 0 / 0.3)',
          }}
        />
      </span>
      {label && <span className="text-left transition-colors group-hover:text-white">{label}</span>}
    </button>
  );
}

// ───────────────────────────── Segmented ─────────────────────────────

interface SegmentedProps<T extends string | number> {
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  accent?: Accent;
  size?: 'sm' | 'md';
  ariaLabel?: string;
  mono?: boolean;
}

export function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  accent = 'blue',
  size = 'md',
  ariaLabel,
  mono,
}: SegmentedProps<T>) {
  const c = ACCENT_HEX[accent];
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="aura-screen flex w-full gap-1 rounded-xl p-1">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-lg px-2 font-medium transition-all duration-200 ${
              size === 'sm' ? 'min-h-8 text-xs' : 'min-h-10 text-sm'
            } ${mono ? 'font-mono' : ''} ${active ? 'text-white' : 'text-aura-muted hover:bg-white/[0.03] hover:text-aura-text'}`}
            style={
              active
                ? {
                    background: `linear-gradient(180deg, ${ACCENT_LIGHT[accent]}, ${c})`,
                    boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 4px 14px -6px ${c}`,
                    textShadow: '0 1px 1px rgb(0 0 0 / 0.3)',
                  }
                : undefined
            }
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

// ───────────────────────────── Button ─────────────────────────────

interface ButtonProps {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  accent?: Accent;
  disabled?: boolean;
  className?: string;
  title?: string;
  type?: 'button' | 'submit';
  ariaLabel?: string;
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  accent = 'blue',
  disabled,
  className = '',
  title,
  type = 'button',
  ariaLabel,
}: ButtonProps) {
  const base =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all duration-200 active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100';
  const styles: Record<string, string> = {
    primary: 'text-white hover:brightness-110 hover:-translate-y-px',
    secondary:
      'bg-gradient-to-b from-[#222936] to-[#1a2029] text-aura-text ring-1 ring-aura-border shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] hover:ring-[#3d4550] hover:from-[#262e3c]',
    ghost: 'text-aura-muted hover:text-aura-text hover:bg-aura-raised',
    danger: 'bg-aura-rose text-white hover:brightness-110',
  };
  const c = ACCENT_HEX[accent];
  return (
    <button
      type={type}
      title={title}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      className={`${base} ${styles[variant]} ${className}`}
      style={
        variant === 'primary'
          ? {
              background: `linear-gradient(180deg, ${ACCENT_LIGHT[accent]} -40%, ${c} 55%)`,
              boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.22), 0 10px 28px -12px ${c}`,
              textShadow: '0 1px 1px rgb(0 0 0 / 0.25)',
            }
          : undefined
      }
    >
      {children}
    </button>
  );
}

// ───────────────────────────── Module card ─────────────────────────────

interface ModuleCardProps {
  title: string;
  subtitle?: string;
  accent?: Accent;
  enabled?: boolean;
  onToggle?: (v: boolean) => void;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Render only the controls (used inside the FX rack's configuration panel, which draws its own frame). */
  bare?: boolean;
}

/** Hardware-style module: accent LED strip, title, optional power switch. */
export function ModuleCard({ title, subtitle, accent = 'blue', enabled, onToggle, right, children, className = '', bare }: ModuleCardProps) {
  const on = enabled ?? true;
  if (bare) return <div className={className}>{children}</div>;
  const c = ACCENT_HEX[accent];
  return (
    <section className={`aura-card aura-rise relative overflow-hidden rounded-[22px] ${className}`} aria-label={title}>
      {/* Accent edge light */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-px transition-opacity duration-500"
        style={{ background: `linear-gradient(90deg, transparent, ${c} 20%, ${ACCENT_LIGHT[accent]} 45%, transparent 85%)`, opacity: on ? 0.9 : 0.2 }}
      />
      <div
        className="pointer-events-none absolute -top-24 left-8 h-40 w-64 rounded-full blur-3xl transition-opacity duration-500"
        style={{ background: c, opacity: on ? 0.07 : 0 }}
      />
      <header className="relative flex items-center justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-display flex items-center gap-2.5 text-[15px] font-bold tracking-tight sm:text-base">
            <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
              <span
                className="absolute inset-0 rounded-full transition-all duration-500"
                style={{ background: on ? c : '#30363D', boxShadow: on ? `0 0 10px ${c}, 0 0 2px ${c}` : 'none' }}
              />
            </span>
            {title}
          </h2>
          {subtitle && <p className="mt-1 truncate pl-5 text-xs text-aura-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {right}
          {onToggle && <Toggle checked={on} onChange={onToggle} accent={accent} />}
        </div>
      </header>
      <div className="mx-4 h-px bg-gradient-to-r from-transparent via-aura-border to-transparent sm:mx-5" />
      <div className={`relative p-4 transition-opacity duration-300 sm:p-5 ${on ? '' : 'opacity-50'}`}>{children}</div>
    </section>
  );
}

// ───────────────────────────── Stat ─────────────────────────────

export function Stat({
  label,
  value,
  hint,
  tone,
  meter,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Accent;
  /** Optional 0..1 mini gauge under the value. */
  meter?: { value: number; accent?: Accent };
}) {
  return (
    <div className="aura-screen relative overflow-hidden rounded-xl p-3">
      <div className="aura-label">{label}</div>
      <div
        className="mt-1.5 font-mono text-lg leading-tight text-aura-text tabular"
        style={tone ? { color: ACCENT_HEX[tone], textShadow: `0 0 16px ${ACCENT_HEX[tone]}66` } : undefined}
      >
        {value}
      </div>
      {meter && (
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/[0.04]">
          <div
            className="h-full rounded-full transition-[width] duration-700"
            style={{
              width: `${Math.max(2, Math.min(1, meter.value) * 100)}%`,
              background: `linear-gradient(90deg, ${ACCENT_HEX[meter.accent ?? 'blue']}55, ${ACCENT_LIGHT[meter.accent ?? 'blue']})`,
              boxShadow: `0 0 8px ${ACCENT_HEX[meter.accent ?? 'blue']}88`,
            }}
          />
        </div>
      )}
      {hint && <div className="mt-1.5 text-xs text-aura-muted">{hint}</div>}
    </div>
  );
}

export function Chip({ children, accent = 'blue' }: { children: ReactNode; accent?: Accent }) {
  const c = ACCENT_HEX[accent];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={{ color: ACCENT_LIGHT[accent], background: `linear-gradient(180deg, ${c}26, ${c}12)`, boxShadow: `inset 0 0 0 1px ${c}55, 0 0 16px -8px ${c}` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: ACCENT_LIGHT[accent], boxShadow: `0 0 6px ${c}` }} />
      {children}
    </span>
  );
}
