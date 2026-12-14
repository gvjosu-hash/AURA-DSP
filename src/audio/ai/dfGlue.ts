/**
 * Minimal wasm-bindgen glue for libDF (DeepFilterNet compiled to WebAssembly).
 * The module needs only four imports; they are resolved by prefix so the glue keeps working when the hashed
 * import names change between builds.
 */
export interface DfApi {
  /** Create a DeepFilterNet state from the model archive (tar.gz of the ONNX graphs). */
  create(model: Uint8Array, attenLimDb: number): number;
  /** Hop size in samples (480 @ 48 kHz). */
  frameLength(state: number): number;
  /** Enhance one hop of 48 kHz mono audio. */
  process(state: number, frame: Float32Array): Float32Array;
  setAttenLim(state: number, db: number): void;
  free(state: number): void;
}

/** Algorithmic delay of DeepFilterNet3 at 48 kHz (measured: 3 hops). */
export const DF_DELAY_SAMPLES = 1440;
export const DF_SAMPLE_RATE = 48000;

type Wasm = {
  memory: WebAssembly.Memory;
  __wbindgen_start(): void;
  __wbindgen_malloc_command_export(size: number, align: number): number;
  __wbindgen_externrefs: WebAssembly.Table;
  __externref_table_alloc_command_export(): number;
  __wbindgen_exn_store_command_export(idx: number): void;
  __wbg_dfstate_free(ptr: number, flag: number): void;
  df_create(ptr: number, len: number, atten: number): number;
  df_get_frame_length(st: number): number;
  df_process_frame(st: number, ptr: number, len: number): Float32Array;
  df_set_atten_lim(st: number, db: number): void;
};

export async function loadDeepFilter(wasmBytes: ArrayBuffer): Promise<DfApi> {
  let wasm!: Wasm;
  let u8: Uint8Array | null = null;
  let f32: Float32Array | null = null;
  const U8 = () => (u8 && u8.byteLength ? u8 : (u8 = new Uint8Array(wasm.memory.buffer)));
  const F32 = () => (f32 && f32.byteLength ? f32 : (f32 = new Float32Array(wasm.memory.buffer)));
  const decoder = new TextDecoder();

  const mod = await WebAssembly.compile(wasmBytes);
  const env: Record<string, (...args: number[]) => unknown> = {};
  for (const imp of WebAssembly.Module.imports(mod)) {
    const n = imp.name;
    if (n.startsWith('__wbg_new_from_slice')) {
      env[n] = (p, l) => new Float32Array(F32().subarray(p >>> 2, (p >>> 2) + l));
    } else if (n.startsWith('__wbg_getRandomValues')) {
      env[n] = (p, l) => {
        try {
          crypto.getRandomValues(U8().subarray(p, p + l));
        } catch (e) {
          const i = wasm.__externref_table_alloc_command_export();
          wasm.__wbindgen_externrefs.set(i, e);
          wasm.__wbindgen_exn_store_command_export(i);
        }
      };
    } else if (n.includes('wbindgen_throw')) {
      env[n] = (p, l) => {
        throw new Error(decoder.decode(U8().slice(p, p + l)));
      };
    } else if (n === '__wbindgen_init_externref_table') {
      env[n] = () => {
        const t = wasm.__wbindgen_externrefs;
        const o = t.grow(4);
        t.set(0, undefined);
        t.set(o, undefined);
        t.set(o + 1, null);
        t.set(o + 2, true);
        t.set(o + 3, false);
      };
    } else {
      throw new Error(`DeepFilterNet: import desconocido ${n}`);
    }
  }
  const inst = await WebAssembly.instantiate(mod, { './df_bg.js': env });
  wasm = inst.exports as unknown as Wasm;
  wasm.__wbindgen_start();

  const pass = (a: Uint8Array | Float32Array): number => {
    const bytes = a.BYTES_PER_ELEMENT;
    const p = wasm.__wbindgen_malloc_command_export(a.length * bytes, bytes) >>> 0;
    if (bytes === 1) U8().set(a as Uint8Array, p);
    else F32().set(a as Float32Array, p >>> 2);
    return p;
  };

  return {
    create: (m, a) => wasm.df_create(pass(m), m.length, a) >>> 0,
    frameLength: (st) => wasm.df_get_frame_length(st) >>> 0,
    process: (st, fr) => wasm.df_process_frame(st, pass(fr), fr.length),
    setAttenLim: (st, db) => wasm.df_set_atten_lim(st, db),
    free: (st) => wasm.__wbg_dfstate_free(st, 1),
  };
}
