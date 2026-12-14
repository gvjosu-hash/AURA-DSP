import type { ReactNode } from 'react';
import { ACCENT_HEX, type Accent } from './ParamSlider';

// ───────────────────────────── Toggle ─────────────────────────────

interface ToggleProps {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
  accent?: Accent;
  disabled?: boolean;
}

export function Toggle({ checked, onChange, label, accent = 'blue', disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex min-h-9 items-center gap-2.5 text-sm text-aura-text disabled:opacity-40"
    >
      <span
        className="relative inline-block h-6 w-11 shrink-0 rounded-full ring-1 ring-aura-border transition-colors"
        style={{ background: checked ? ACCENT_HEX[accent] : '#0E1117' }}
      >
        <span
          className="absolute top-0.5 left-0 h-5 w-5 rounded-full bg-aura-text shadow transition-transform"
          style={{ transform: `translateX(${checked ? 22 : 2}px)` }}
        />
      </span>
      {label && <span className="text-left">{label}</span>}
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
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="flex w-full gap-1 rounded-lg bg-aura-bg p-1 ring-1 ring-aura-border"
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            className={`flex-1 rounded-md px-2 font-medium transition-colors ${
              size === 'sm' ? 'min-h-8 text-xs' : 'min-h-10 text-sm'
            } ${mono ? 'font-mono' : ''} ${active ? 'text-white' : 'text-aura-muted hover:text-aura-text'}`}
            style={active ? { background: ACCENT_HEX[accent] } : undefined}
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
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-all active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100';
  const styles: Record<string, string> = {
    primary: 'text-white shadow-lg hover:brightness-110',
    secondary: 'bg-aura-raised text-aura-text ring-1 ring-aura-border hover:bg-[#232a35]',
    ghost: 'text-aura-muted hover:text-aura-text hover:bg-aura-raised',
    danger: 'bg-aura-rose text-white hover:brightness-110',
  };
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
          ? { background: ACCENT_HEX[accent], boxShadow: `0 8px 24px -10px ${ACCENT_HEX[accent]}` }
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
  return (
    <section
      className={`relative overflow-hidden rounded-2xl border border-aura-border bg-aura-surface ${className}`}
      aria-label={title}
    >
      <div
        className="absolute inset-x-0 top-0 h-0.5 transition-opacity"
        style={{ background: `linear-gradient(90deg, ${ACCENT_HEX[accent]}, transparent)`, opacity: on ? 1 : 0.25 }}
      />
      <header className="flex items-center justify-between gap-3 border-b border-aura-border/60 px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="font-display flex items-center gap-2 text-base font-bold tracking-tight">
            <span
              className="inline-block h-2 w-2 shrink-0 rounded-full"
              style={{ background: on ? ACCENT_HEX[accent] : '#30363D', boxShadow: on ? `0 0 8px ${ACCENT_HEX[accent]}` : 'none' }}
            />
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 truncate text-xs text-aura-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {right}
          {onToggle && <Toggle checked={on} onChange={onToggle} accent={accent} />}
        </div>
      </header>
      <div className={`p-4 transition-opacity sm:p-5 ${on ? '' : 'opacity-50'}`}>{children}</div>
    </section>
  );
}

// ───────────────────────────── Stat ─────────────────────────────

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Accent }) {
  return (
    <div className="rounded-xl bg-aura-bg/70 p-3 ring-1 ring-aura-border">
      <div className="text-[11px] font-medium tracking-wide text-aura-muted uppercase">{label}</div>
      <div className="mt-1 font-mono text-lg leading-tight text-aura-text tabular" style={tone ? { color: ACCENT_HEX[tone] } : undefined}>
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-aura-muted">{hint}</div>}
    </div>
  );
}

export function Chip({ children, accent = 'blue' }: { children: ReactNode; accent?: Accent }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold"
      style={{ color: ACCENT_HEX[accent], background: `${ACCENT_HEX[accent]}1f`, boxShadow: `inset 0 0 0 1px ${ACCENT_HEX[accent]}55` }}
    >
      {children}
    </span>
  );
}
