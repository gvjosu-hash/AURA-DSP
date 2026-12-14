/**
 * Loads AudioWorklet modules once per BaseAudioContext (real-time or offline).
 * Vite bundles each worklet (and its imports) into a standalone file via `?worker&url`.
 */
import pitchWorkletUrl from '../worklets/PitchCorrectorWorklet.ts?worker&url';
import recorderWorkletUrl from '../worklets/RecorderWorklet.ts?worker&url';
import denoiseWorkletUrl from '../worklets/DenoiseWorklet.ts?worker&url';

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();

export function ensureWorklets(ctx: BaseAudioContext): Promise<void> {
  let p = loaded.get(ctx);
  if (!p) {
    if (!ctx.audioWorklet) {
      return Promise.reject(new Error('AudioWorklet no está disponible en este navegador (requiere HTTPS).'));
    }
    p = Promise.all(
      [pitchWorkletUrl, denoiseWorkletUrl, recorderWorkletUrl].map((url) => ctx.audioWorklet.addModule(url)),
    ).then(() => undefined);
    p.catch(() => loaded.delete(ctx));
    loaded.set(ctx, p);
  }
  return p;
}
