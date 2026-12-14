/**
 * Downloadable AI models. Files are fetched once, with progress, into Cache Storage ("aura-ai-models"),
 * so after the first download every model works offline. Nothing is uploaded: the audio never leaves the
 * device.
 */
// The ONNX Runtime WebAssembly binary is emitted by Vite as a hashed asset (same file the runtime expects).
import ortWasmUrl from '../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url';

export type ModelId = 'denoise' | 'separate';

export interface ModelFile {
  url: string;
  bytes: number;
}

export interface ModelSpec {
  id: ModelId;
  name: string;
  description: string;
  license: string;
  files: ModelFile[];
}

const BASE = import.meta.env.BASE_URL;
const CACHE = 'aura-ai-models';

export const MODELS: Record<ModelId, ModelSpec> = {
  denoise: {
    id: 'denoise',
    name: 'DeepFilterNet3',
    description: 'Reducción de ruido con IA entrenada con voz humana',
    license: 'MIT / Apache-2.0 · Hendrik Schröter',
    files: [
      { url: `${BASE}models/deepfilternet/df_bg.wasm`, bytes: 14643565 },
      { url: `${BASE}models/deepfilternet/DeepFilterNet3_onnx.bin`, bytes: 7983136 },
    ],
  },
  separate: {
    id: 'separate',
    name: 'HT-Demucs',
    description: 'Separa la voz de la música de fondo',
    license: 'MIT · Meta AI (Demucs) · runtime ONNX (MIT, Microsoft)',
    files: [
      { url: 'https://huggingface.co/timcsy/demucs-web-onnx/resolve/main/htdemucs_embedded.onnx', bytes: 180534758 },
      { url: ortWasmUrl, bytes: 28747738 },
    ],
  },
};

export const modelBytes = (id: ModelId) => MODELS[id].files.reduce((n, f) => n + f.bytes, 0);

const memory = new Map<string, ArrayBuffer>(); // fallback when Cache Storage is unavailable

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches !== 'undefined' ? await caches.open(CACHE) : null;
  } catch {
    return null;
  }
}

export async function isModelReady(id: ModelId): Promise<boolean> {
  const cache = await openCache();
  for (const f of MODELS[id].files) {
    if (memory.has(f.url)) continue;
    if (!cache || !(await cache.match(f.url))) return false;
  }
  return true;
}

/** Download every missing file of a model; `onProgress` receives 0..1. */
export async function downloadModel(id: ModelId, onProgress: (p: number) => void, signal?: AbortSignal): Promise<void> {
  const cache = await openCache();
  const total = modelBytes(id);
  let loaded = 0;
  for (const f of MODELS[id].files) {
    if (memory.has(f.url) || (cache && (await cache.match(f.url)))) {
      loaded += f.bytes;
      onProgress(loaded / total);
      continue;
    }
    const res = await fetch(f.url, { signal, mode: 'cors' });
    if (!res.ok || !res.body) throw new Error(`Descarga fallida (${res.status}) de ${f.url.split('/').pop()}`);
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      onProgress(Math.min(1, (loaded + got) / total));
    }
    loaded += f.bytes;
    const blob = new Blob(chunks as BlobPart[], { type: 'application/octet-stream' });
    if (cache) await cache.put(f.url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } }));
    else memory.set(f.url, await blob.arrayBuffer());
  }
  onProgress(1);
}

/** Read a downloaded model file. */
export async function readModelFile(url: string): Promise<ArrayBuffer> {
  const mem = memory.get(url);
  if (mem) return mem;
  const cache = await openCache();
  const hit = cache ? await cache.match(url) : undefined;
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo leer ${url.split('/').pop()}`);
  return res.arrayBuffer();
}

export async function deleteModel(id: ModelId): Promise<void> {
  const cache = await openCache();
  for (const f of MODELS[id].files) {
    memory.delete(f.url);
    await cache?.delete(f.url);
  }
}
