import type { BitDepth } from '../../types/audio';
import { DownloadIcon, SpinnerIcon } from '../ui/icons';

interface HeaderProps {
  canExport: boolean;
  exporting: boolean;
  bitDepth: BitDepth;
  onBitDepth: (b: BitDepth) => void;
  onExport: () => void;
}

export function Header({ canExport, exporting, bitDepth, onBitDepth, onExport }: HeaderProps) {
  return (
    <header className="safe-top sticky top-0 z-40 border-b border-aura-border bg-aura-bg/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
            style={{ background: 'conic-gradient(from 210deg, #2563EB, #7C3AED, #2563EB)' }}
            aria-hidden
          >
            <div className="h-3.5 w-3.5 rounded-full bg-aura-bg ring-2 ring-white/80" />
          </div>
          <h1 className="font-display text-lg font-bold tracking-tight whitespace-nowrap sm:text-xl">
            AURA <span className="text-aura-blue">DSP</span>
          </h1>
        </div>

        <div
          className="hidden items-center gap-1.5 rounded-full bg-aura-mint/10 px-3 py-1 font-mono text-[10px] font-semibold tracking-wider text-aura-mint ring-1 ring-aura-mint/40 min-[420px]:flex sm:text-[11px]"
          title="Todo el audio se procesa en tu dispositivo. Nada se sube a ningún servidor."
        >
          <span className="animate-aura-pulse h-1.5 w-1.5 rounded-full bg-aura-mint shadow-[0_0_6px_#10B981]" />
          <span className="whitespace-nowrap">LOCAL ENGINE • OFFLINE READY</span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="hidden rounded-lg bg-aura-surface p-0.5 ring-1 ring-aura-border sm:flex" role="radiogroup" aria-label="Resolución">
            {([16, 24] as const).map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={bitDepth === b}
                onClick={() => onBitDepth(b)}
                className={`rounded-md px-2 py-1.5 font-mono text-[11px] font-semibold ${
                  bitDepth === b ? 'bg-aura-raised text-aura-text ring-1 ring-aura-border' : 'text-aura-muted'
                }`}
              >
                {b}-bit
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onExport}
            disabled={!canExport || exporting}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-aura-blue px-3 text-sm font-semibold text-white shadow-[0_8px_24px_-10px_#2563EB] transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 sm:px-4"
          >
            {exporting ? <SpinnerIcon width={16} height={16} /> : <DownloadIcon width={16} height={16} />}
            <span className="font-mono">.WAV</span>
          </button>
        </div>
      </div>
      {/* Mobile: badge always visible below the bar on very narrow screens */}
      <div className="flex justify-center pb-2 min-[420px]:hidden">
        <div className="flex items-center gap-1.5 rounded-full bg-aura-mint/10 px-3 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-aura-mint ring-1 ring-aura-mint/40">
          <span className="animate-aura-pulse h-1.5 w-1.5 rounded-full bg-aura-mint" />
          LOCAL ENGINE • OFFLINE READY
        </div>
      </div>
    </header>
  );
}
