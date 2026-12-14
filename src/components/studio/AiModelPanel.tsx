import type { ReactNode } from 'react';
import { MODELS, modelBytes, type ModelId } from '../../audio/ai/modelStore';
import type { AiJobStatus } from '../../audio/engine/AudioEngine';
import { engine, useEngineSnapshot } from '../../hooks/useEngine';
import { CloseIcon, DownloadIcon, SparkIcon, SpinnerIcon } from '../ui/icons';
import type { Accent } from '../ui/ParamSlider';
import { ACCENT_HEX, ACCENT_LIGHT_HEX } from '../ui/ParamSlider';

const mb = (b: number) => `${Math.round(b / 1e6)} MB`;

/**
 * Download gate for an optional AI model: shows size, licence and a progress bar; once the model is cached
 * on the device it renders `children`.
 */
export function AiModelPanel({ id, accent = 'mint', children }: { id: ModelId; accent?: Accent; children: ReactNode }) {
  const { ai } = useEngineSnapshot();
  const m = ai.models[id];
  const spec = MODELS[id];
  const c = ACCENT_HEX[accent];

  if (m.status === 'ready') {
    return (
      <div className="flex flex-col gap-3">
        {children}
        <div className="flex items-center justify-between gap-2 text-[10px] text-aura-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-aura-mint shadow-[0_0_6px_#10B981]" />
            {spec.name} en el dispositivo · funciona sin conexión
          </span>
          <button type="button" className="shrink-0 whitespace-nowrap underline-offset-2 hover:text-aura-rose hover:underline" onClick={() => void engine.removeModel(id)}>
            Eliminar ({mb(modelBytes(id))})
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="aura-screen relative flex flex-col gap-3 overflow-hidden rounded-2xl p-4"
      style={{ boxShadow: `inset 0 0 0 1px ${c}55` }}
    >
      <div className="pointer-events-none absolute -top-10 right-0 h-24 w-40 rounded-full blur-3xl" style={{ background: `${c}22` }} />
      <div className="relative flex items-start gap-3">
        <span
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
          style={{ background: `${c}22`, color: ACCENT_LIGHT_HEX[accent], boxShadow: `inset 0 0 0 1px ${c}55` }}
        >
          <SparkIcon width={18} height={18} />
        </span>
        <div className="min-w-0">
          <div className="text-sm font-semibold">
            Motor IA · {spec.name}
          </div>
          <p className="text-xs text-aura-muted">{spec.description}.</p>
          <p className="mt-0.5 font-mono text-[10px] text-aura-muted/80">
            {mb(modelBytes(id))} · {spec.license}
          </p>
        </div>
      </div>

      {m.status === 'downloading' ? (
        <div className="relative flex items-center gap-3">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#0A0D12] ring-1 ring-aura-border">
            <div
              className="h-full rounded-full transition-[width] duration-200"
              style={{ width: `${m.progress * 100}%`, background: `linear-gradient(90deg, ${c}, ${ACCENT_LIGHT_HEX[accent]})`, boxShadow: `0 0 10px ${c}` }}
            />
          </div>
          <span className="w-20 text-right font-mono text-[11px] text-aura-text tabular">
            {mb(m.progress * modelBytes(id))}
          </span>
          <button
            type="button"
            onClick={() => engine.cancelDownload(id)}
            aria-label="Cancelar descarga"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-aura-muted ring-1 ring-aura-border hover:text-aura-text"
          >
            <CloseIcon width={14} height={14} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={m.status === 'checking'}
          onClick={() => void engine.downloadModel(id)}
          className="relative inline-flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white transition hover:brightness-110 active:scale-[0.98] disabled:opacity-50"
          style={{
            background: `linear-gradient(180deg, ${ACCENT_LIGHT_HEX[accent]}, ${c})`,
            boxShadow: `inset 0 1px 0 rgb(255 255 255 / 0.25), 0 8px 22px -10px ${c}`,
          }}
        >
          {m.status === 'checking' ? <SpinnerIcon width={16} height={16} /> : <DownloadIcon width={16} height={16} />}
          {m.status === 'error' ? 'Reintentar descarga' : `Descargar motor IA (${mb(modelBytes(id))})`}
        </button>
      )}
      <p className="relative text-[10px] text-aura-muted">
        Se descarga una sola vez y queda guardado en este dispositivo. Tu audio nunca sale de tu equipo.
      </p>
    </div>
  );
}

const JOB_TEXT: Record<AiJobStatus, string> = {
  idle: 'En espera',
  waiting: 'Esperando la voz aislada…',
  running: 'Procesando con IA…',
  ready: 'Listo',
  error: 'Error',
};

/** Progress of an AI pre-processing job over the current clip. */
export function AiJobBar({ status, progress, accent = 'mint', label, extra }: { status: AiJobStatus; progress: number; accent?: Accent; label?: string; extra?: string }) {
  const c = ACCENT_HEX[accent];
  const running = status === 'running' || status === 'waiting';
  return (
    <div className="aura-screen flex flex-col gap-2 rounded-xl p-3">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2 font-medium">
          {running ? (
            <SpinnerIcon width={14} height={14} className="text-aura-muted" />
          ) : (
            <span
              className="h-2 w-2 rounded-full"
              style={{ background: status === 'ready' ? '#10B981' : status === 'error' ? '#F43F5E' : '#30363D', boxShadow: status === 'ready' ? '0 0 6px #10B981' : 'none' }}
            />
          )}
          {label ?? JOB_TEXT[status]}
        </span>
        <span className="font-mono text-[11px] text-aura-muted tabular">
          {status === 'running' ? `${Math.round(progress * 100)}%` : extra ?? ''}
        </span>
      </div>
      {running && (
        <div className="h-1.5 overflow-hidden rounded-full bg-[#0A0D12] ring-1 ring-aura-border">
          <div
            className="h-full rounded-full transition-[width] duration-300"
            style={{ width: `${Math.max(3, progress * 100)}%`, background: `linear-gradient(90deg, ${c}, ${ACCENT_LIGHT_HEX[accent]})` }}
          />
        </div>
      )}
    </div>
  );
}
