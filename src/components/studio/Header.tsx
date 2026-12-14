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
    <header className="safe-top sticky top-0 z-40 border-b border-aura-border/80 bg-aura-bg/75 shadow-[0_10px_30px_-20px_#000] backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="relative h-9 w-9 shrink-0" aria-hidden>
            <div
              className="absolute inset-0 rounded-xl opacity-70 blur-md"
              style={{ background: 'conic-gradient(from 210deg, #2563EB, #7C3AED, #2563EB)' }}
            />
            <div
              className="relative flex h-9 w-9 items-center justify-center rounded-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.35)]"
              style={{ background: 'conic-gradient(from 210deg, #2563EB, #7C3AED, #3B82F6, #2563EB)' }}
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="white"
                strokeWidth="2.2"
                strokeLinecap="round"
              >
                <path d="M4 12h1.5M8 8v8M12 5v14M16 9v6M19.5 12H20" />
              </svg>
            </div>
          </div>
          <h1 className="font-display text-lg font-bold tracking-tight whitespace-nowrap sm:text-xl">
            AURA <span className="bg-gradient-to-r from-[#60A5FA] to-[#A78BFA] bg-clip-text text-transparent">DSP</span>
          </h1>
        </div>

        <div
          className="hidden items-center gap-1.5 rounded-full bg-gradient-to-b from-aura-mint/15 to-aura-mint/5 px-3 py-1 font-mono text-[10px] font-semibold tracking-wider text-[#34D399] shadow-[0_0_20px_-8px_#10B981] ring-1 ring-aura-mint/40 min-[420px]:flex sm:text-[11px]"
          title="Todo el audio se procesa en tu dispositivo. Nada se sube a ningún servidor."
        >
          <span className="animate-aura-pulse h-1.5 w-1.5 rounded-full bg-aura-mint shadow-[0_0_6px_#10B981]" />
          <span className="whitespace-nowrap">LOCAL ENGINE • OFFLINE READY</span>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <div className="aura-screen hidden rounded-lg p-0.5 sm:flex" role="radiogroup" aria-label="Resolución">
            {([16, 24] as const).map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={bitDepth === b}
                onClick={() => onBitDepth(b)}
                className={`rounded-md px-2 py-1.5 font-mono text-[11px] font-semibold ${
                  bitDepth === b
                    ? 'bg-gradient-to-b from-[#2A3240] to-[#1E242E] text-aura-text shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] ring-1 ring-aura-border'
                    : 'text-aura-muted hover:text-aura-text'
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
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-gradient-to-b from-[#3B82F6] to-aura-blue px-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_8px_24px_-10px_#2563EB] ring-1 ring-[#60A5FA]/40 transition hover:brightness-110 active:scale-[0.98] disabled:opacity-40 sm:px-4"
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
