import type { AppMode } from '../../types/audio';
import { FeatherIcon, NoteIcon } from '../ui/icons';

const MODES: { id: AppMode; label: string; hint: string; icon: typeof NoteIcon; from: string; to: string }[] = [
  {
    id: 'estudio',
    label: 'Canto',
    hint: 'Voz cantada · afinación y efectos',
    icon: NoteIcon,
    from: '#60A5FA',
    to: '#2563EB',
  },
  {
    id: 'poeta',
    label: 'Poeta',
    hint: 'Voz hablada · recitación y poesía',
    icon: FeatherIcon,
    from: '#FB7185',
    to: '#BE123C',
  },
];

/** App mode: sung vocals (Canto / Estudio) or spoken word (Poeta). */
export function ModeTabs({ mode, onMode }: { mode: AppMode; onMode: (m: AppMode) => void }) {
  return (
    <div>
      <div
        className="aura-screen mx-auto flex max-w-md gap-1 rounded-2xl p-1"
        role="tablist"
        aria-label="Modo de trabajo"
      >
        {MODES.map((m) => {
          const active = mode === m.id;
          const Icon = m.icon;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onMode(m.id)}
              title={m.hint}
              className={`flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-semibold transition ${
                active ? 'text-white' : 'text-aura-muted hover:text-aura-text'
              }`}
              style={
                active
                  ? {
                      background: `linear-gradient(180deg, ${m.from}, ${m.to})`,
                      boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 6px 18px -8px ${m.to}`,
                    }
                  : undefined
              }
            >
              <Icon width={16} height={16} />
              {m.label}
              <span
                className={`hidden text-[10px] font-normal sm:inline ${active ? 'text-white/75' : 'text-aura-muted'}`}
              >
                {m.id === 'estudio' ? 'voz cantada' : 'voz hablada'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
