/** Minimal inline icon set (no icon font download → offline friendly). */
import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({
  width: 20,
  height: 20,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  ...p,
});

export const PlayIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 4.5v15l12-7.5z" fill="currentColor" stroke="none" />
  </svg>
);
export const PauseIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
  </svg>
);
export const StopIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor" stroke="none" />
  </svg>
);
export const LoopIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M17 2l4 4-4 4" />
    <path d="M3 11v-1a4 4 0 0 1 4-4h14" />
    <path d="M7 22l-4-4 4-4" />
    <path d="M21 13v1a4 4 0 0 1-4 4H3" />
  </svg>
);
export const MicIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="9" y="2" width="6" height="12" rx="3" />
    <path d="M5 10a7 7 0 0 0 14 0" />
    <path d="M12 17v5" />
  </svg>
);
export const UploadIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 16V4" />
    <path d="M7 9l5-5 5 5" />
    <path d="M4 20h16" />
  </svg>
);
export const DownloadIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 4v12" />
    <path d="M7 11l5 5 5-5" />
    <path d="M4 20h16" />
  </svg>
);
export const WaveIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M2 12h2l2-6 3 12 3-15 3 15 3-9 2 3h2" />
  </svg>
);
export const SparkIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </svg>
);
export const MetronomeIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 3h6l4 18H5z" />
    <path d="M12 15l5-8" />
  </svg>
);
export const CloseIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const SpinnerIcon = (p: P) => (
  <svg {...base(p)} className={`animate-spin ${p.className ?? ''}`}>
    <path d="M21 12a9 9 0 1 1-6.2-8.6" />
  </svg>
);

// ── Effect glyphs (FX rack) ──
export const NoiseIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 12h2l1.5-3 2 6 2-8 2 10 2-7 1.5 4 1-2h4" opacity="0.45" />
    <path d="M4 20L20 4" />
  </svg>
);
export const TuneIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </svg>
);
export const DynamicsIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 21L12 12" />
    <path d="M12 12c3-1.5 6-2 9-2.5" />
    <path d="M3 3v18h18" opacity="0.45" />
  </svg>
);
export const DelayIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="5" cy="12" r="2.5" fill="currentColor" />
    <circle cx="12" cy="12" r="2" opacity="0.7" />
    <circle cx="18.5" cy="12" r="1.5" opacity="0.4" />
  </svg>
);
export const ReverbIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="6" cy="12" r="1.8" fill="currentColor" />
    <path d="M10 8a6 6 0 0 1 0 8" />
    <path d="M13.5 5a10 10 0 0 1 0 14" opacity="0.7" />
    <path d="M17 2.5a14 14 0 0 1 0 19" opacity="0.4" />
  </svg>
);
export const PowerIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v9" />
    <path d="M6.3 6.3a8 8 0 1 0 11.4 0" />
  </svg>
);
export const AutoTuneIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 18h4v-5h4V9h4V5h6" />
    <path d="M3 9c1.5-2 3-2 4.5 0S10.5 11 12 9" opacity="0.55" />
  </svg>
);
export const BoltIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M13 2L4.5 13.5H11L10 22l8.5-11.5H12z" />
  </svg>
);
export const ClarityIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3l1.8 4.6L18.5 9l-4.7 1.6L12 15l-1.8-4.4L5.5 9l4.7-1.4z" />
    <path d="M18.5 15.5l.8 2 2 .7-2 .8-.8 2-.8-2-2-.8 2-.7z" opacity="0.6" />
    <path d="M5 16.5l.6 1.4 1.4.6-1.4.6L5 20.5l-.6-1.4-1.4-.6 1.4-.6z" opacity="0.45" />
  </svg>
);
export const ToneIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M2 14c2.5 0 3-6 5.5-6S10 18 12.5 18 15 10 17.5 10 20 13 22 13" />
    <path d="M2 21h20" opacity="0.35" />
  </svg>
);
export const ClockIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="13" r="8" />
    <path d="M12 9v4l2.5 2.5" />
    <path d="M9.5 2.5h5" />
  </svg>
);
export const FeatherIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20.2 3.8c-4.5-.6-9.6 1.6-12 6l-2.7 5.4 3.3 3.3 5.4-2.7c4.4-2.4 6.6-7.5 6-12z" />
    <path d="M4 20l8.5-8.5" />
    <path d="M9 15h5" opacity="0.6" />
  </svg>
);
export const NoteIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </svg>
);
