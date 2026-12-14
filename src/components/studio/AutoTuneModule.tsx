import { useRef } from 'react';
import { useAnimationFrame } from '../../hooks/useAnimationFrame';
import { useCanvas } from '../../hooks/useCanvas';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { midiToName } from '../../lib/music';
import { NOTE_NAMES, scaleMask, type AutoTuneParams } from '../../types/audio';
import { ModuleCard } from '../ui/controls';
import { ParamSlider } from '../ui/ParamSlider';

interface Props {
  params: AutoTuneParams;
  onChange: (patch: Partial<AutoTuneParams>) => void;
  /** Note mask of the automatic tuner (key + scale), for the "same as Afinación" shortcut. */
  tunerMask: number;
}

type PresetValues = Pick<AutoTuneParams, 'retuneMs' | 'humanize' | 'flex' | 'transpose' | 'vibratoCents' | 'vibratoHz'>;

const PRESETS: { id: string; label: string; hint: string; values: PresetValues }[] = [
  {
    id: 'robot',
    label: 'Robot',
    hint: 'Saltos instantáneos entre notas',
    values: { retuneMs: 0, humanize: 0, flex: 0, transpose: 0, vibratoCents: 0, vibratoHz: 5.5 },
  },
  {
    id: 'pop',
    label: 'Pop',
    hint: 'Afinado evidente pero musical',
    values: { retuneMs: 12, humanize: 0.35, flex: 0.15, transpose: 0, vibratoCents: 0, vibratoHz: 5.5 },
  },
  {
    id: 'natural',
    label: 'Natural',
    hint: 'Corrige sin que se note',
    values: { retuneMs: 45, humanize: 0.7, flex: 0.5, transpose: 0, vibratoCents: 0, vibratoHz: 5.5 },
  },
  {
    id: 'vibrato',
    label: 'Vibrato',
    hint: 'Afinado + vibrato sintético',
    values: { retuneMs: 8, humanize: 0.2, flex: 0, transpose: 0, vibratoCents: 35, vibratoHz: 5.5 },
  },
  {
    id: 'grave',
    label: 'Octava −',
    hint: 'Voz una octava más grave',
    values: { retuneMs: 6, humanize: 0, flex: 0, transpose: -12, vibratoCents: 0, vibratoHz: 5.5 },
  },
];

const HISTORY = 240; // frames of pitch history (~4 s at 60 fps)

/** Controllable Auto-Tune: hand-picked notes, retune speed, humanize, flex-tune, transpose and vibrato. */
export function AutoTuneModule({ params: p, onChange, tunerMask, bare }: Props & { bare?: boolean }) {
  const { profile } = useEngineSnapshot();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const size = useCanvas(canvasRef);
  const hist = useRef({ det: new Float32Array(HISTORY).fill(NaN), out: new Float32Array(HISTORY).fill(NaN), head: 0, center: 60 });
  const noteRef = useRef<HTMLSpanElement>(null);

  useAnimationFrame(() => {
    const r = engine.autotuneReadout;
    const snap = engine.getSnapshot();
    const live = snap.transport === 'playing' && snap.monitor === 'processed';
    const h = hist.current;
    // The voice is drawn transposed too, so both traces share the same lanes.
    const det = live && r.detectedMidi !== null ? r.detectedMidi + (p.enabled ? p.transpose : 0) : NaN;
    const out = live && p.enabled && r.outputMidi !== null ? r.outputMidi : NaN;
    h.det[h.head] = det;
    h.out[h.head] = out;
    h.head = (h.head + 1) % HISTORY;
    const ref = Number.isFinite(out) ? out : det;
    if (Number.isFinite(ref)) h.center += (ref - h.center) * 0.03;
    if (noteRef.current) noteRef.current.textContent = Number.isFinite(ref) ? midiToName(ref) : '—';

    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    const { width: w, height: ht, dpr } = size.current;
    if (!canvas || !g || w < 2) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);

    const span = 14; // semitones visible
    const lo = h.center - span / 2;
    const yOf = (m: number) => ht - ((m - lo) / span) * ht;
    const mask = p.notes & 0xfff || 0xfff;

    // Note lanes: chosen notes highlighted
    g.font = '9px "JetBrains Mono", monospace';
    g.textBaseline = 'middle';
    for (let m = Math.floor(lo); m <= Math.ceil(lo + span); m++) {
      const y = Math.round(yOf(m)) + 0.5;
      const pc = (((m - (p.enabled ? p.transpose : 0)) % 12) + 12) % 12;
      const on = (mask >> pc) & 1;
      g.fillStyle = on ? 'rgba(96,165,250,0.16)' : 'rgba(48,54,61,0.35)';
      g.fillRect(28, y, w - 28, 1);
      if (on) {
        g.fillStyle = 'rgba(96,165,250,0.75)';
        g.fillText(midiToName(m), 3, y);
      }
    }

    const step = (w - 28) / (HISTORY - 1);
    const trace = (arr: Float32Array, color: string, width: number, glow: boolean) => {
      g.beginPath();
      let pen = false;
      for (let i = 0; i < HISTORY; i++) {
        const v = arr[(h.head + i) % HISTORY];
        if (!Number.isFinite(v)) {
          pen = false;
          continue;
        }
        const x = 28 + i * step;
        const y = yOf(v);
        if (pen) g.lineTo(x, y);
        else g.moveTo(x, y);
        pen = true;
      }
      g.strokeStyle = color;
      g.lineWidth = width;
      g.lineJoin = 'round';
      if (glow) {
        g.shadowColor = '#3B82F6';
        g.shadowBlur = 10;
      }
      g.stroke();
      g.shadowBlur = 0;
    };
    trace(h.det, 'rgba(148,163,184,0.55)', 1.25, false);
    trace(h.out, '#60A5FA', 2.25, true);
  });

  const setNote = (i: number) => {
    const next = p.notes ^ (1 << i);
    if ((next & 0xfff) === 0) return; // keep at least one target note
    onChange({ notes: next });
  };

  const activePreset = PRESETS.find((pr) =>
    (Object.keys(pr.values) as (keyof PresetValues)[]).every((k) => Math.abs(pr.values[k] - p[k]) < 1e-6),
  );
  const detectedMask = profile ? scaleMask(profile.suggestedKey, profile.suggestedScale) : null;

  return (
    <ModuleCard
      bare={bare}
      title="Auto-Tune"
      subtitle="Efecto de afinación controlable a mano"
      accent="blue"
      enabled={p.enabled}
      onToggle={(enabled) => onChange({ enabled })}
    >
      <div className="flex flex-col gap-5">
        {/* Live pitch trail */}
        <div className="aura-screen relative h-36 overflow-hidden rounded-2xl sm:h-40">
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" role="img" aria-label="Trazo de afinación en vivo" />
          <div className="pointer-events-none absolute top-2 right-2.5 flex items-center gap-3 font-mono text-[10px] text-aura-muted">
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full bg-aura-muted" /> voz{p.transpose !== 0 && p.enabled ? ' (transp.)' : ''}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-0.5 w-3 rounded-full bg-[#60A5FA] shadow-[0_0_6px_#2563EB]" /> auto-tune
            </span>
            <span
              ref={noteRef}
              className="min-w-[3ch] rounded-md bg-aura-surface/80 px-1.5 py-0.5 text-right text-xs font-semibold text-aura-text ring-1 ring-aura-border"
            >
              —
            </span>
          </div>
        </div>

        {/* Presets */}
        <div>
          <div className="aura-label mb-2">Estilo</div>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Estilo de Auto-Tune">
            {PRESETS.map((pr) => {
              const active = activePreset?.id === pr.id;
              return (
                <button
                  key={pr.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={pr.hint}
                  onClick={() => onChange({ ...pr.values, enabled: true })}
                  className={`flex shrink-0 flex-col items-start rounded-xl px-3 py-2 text-left transition ${
                    active
                      ? 'bg-gradient-to-b from-[#3B82F6] to-aura-blue text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_6px_18px_-8px_#2563EB]'
                      : 'bg-gradient-to-b from-[#232A35] to-[#1A2029] text-aura-text ring-1 ring-aura-border hover:ring-aura-blue/50'
                  }`}
                >
                  <span className="text-sm font-semibold">{pr.label}</span>
                  <span className={`text-[10px] ${active ? 'text-white/80' : 'text-aura-muted'}`}>{pr.hint}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Target notes */}
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="aura-label">Notas destino</span>
            <div className="flex flex-wrap gap-1.5">
              <QuickButton onClick={() => onChange({ notes: tunerMask })} active={p.notes === tunerMask}>
                Igual que Afinación
              </QuickButton>
              {detectedMask !== null && (
                <QuickButton onClick={() => onChange({ notes: detectedMask })} active={p.notes === detectedMask}>
                  Tonalidad detectada
                </QuickButton>
              )}
              <QuickButton onClick={() => onChange({ notes: 0xfff })} active={(p.notes & 0xfff) === 0xfff}>
                Cromática
              </QuickButton>
            </div>
          </div>
          <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12" role="group" aria-label="Notas destino">
            {NOTE_NAMES.map((n, i) => {
              const on = ((p.notes >> i) & 1) === 1;
              const sharp = n.includes('#');
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setNote(i)}
                  className={`relative h-11 rounded-lg font-mono text-sm font-semibold transition ${
                    on
                      ? 'bg-gradient-to-b from-[#3B82F6] to-aura-blue text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_0_14px_-4px_#2563EB]'
                      : sharp
                        ? 'bg-gradient-to-b from-[#12161D] to-[#0B0E13] text-aura-muted/70 ring-1 ring-aura-border hover:text-aura-text'
                        : 'bg-gradient-to-b from-[#1E242E] to-[#161B22] text-aura-muted ring-1 ring-aura-border hover:text-aura-text'
                  }`}
                >
                  {n}
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-[11px] text-aura-muted">
            Toca una nota para permitirla o quitarla: la voz solo caerá en las notas encendidas.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ParamSlider
            label="Retune Speed"
            value={p.retuneMs}
            min={0}
            max={200}
            step={1}
            unit="ms"
            defaultValue={0}
            format={(v) => (v === 0 ? '0 · ROBOT' : v.toFixed(0))}
            onChange={(retuneMs) => onChange({ retuneMs })}
          />
          <ParamSlider
            label="Humanize"
            value={p.humanize * 100}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={0}
            onChange={(v) => onChange({ humanize: v / 100 })}
          />
          <ParamSlider
            label="Flex-Tune"
            value={p.flex * 100}
            min={0}
            max={100}
            step={1}
            unit="%"
            defaultValue={0}
            format={(v) => (v === 0 ? 'OFF' : v.toFixed(0))}
            onChange={(v) => onChange({ flex: v / 100 })}
          />
          <ParamSlider
            label="Transponer"
            value={p.transpose}
            min={-12}
            max={12}
            step={1}
            unit="st"
            defaultValue={0}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}`}
            onChange={(transpose) => onChange({ transpose })}
          />
          <ParamSlider
            label="Vibrato"
            value={p.vibratoCents}
            min={0}
            max={100}
            step={1}
            unit="¢"
            accent="violet"
            defaultValue={0}
            format={(v) => (v === 0 ? 'OFF' : v.toFixed(0))}
            onChange={(vibratoCents) => onChange({ vibratoCents })}
          />
          <ParamSlider
            label="Velocidad vibrato"
            value={p.vibratoHz}
            min={3}
            max={8}
            step={0.1}
            unit="Hz"
            accent="violet"
            defaultValue={5.5}
            disabled={p.vibratoCents === 0}
            format={(v) => v.toFixed(1)}
            onChange={(vibratoHz) => onChange({ vibratoHz })}
          />
        </div>
      </div>
    </ModuleCard>
  );
}

function QuickButton({ children, onClick, active }: { children: string; onClick: () => void; active: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`h-7 rounded-md px-2 text-[11px] font-semibold transition ${
        active
          ? 'bg-aura-blue/20 text-[#93C5FD] ring-1 ring-aura-blue/60'
          : 'bg-gradient-to-b from-[#232A35] to-[#1A2029] text-aura-muted ring-1 ring-aura-border hover:text-aura-text'
      }`}
    >
      {children}
    </button>
  );
}
